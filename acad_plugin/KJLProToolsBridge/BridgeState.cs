using System.Collections.Concurrent;
using System.Diagnostics;
using System.IO;
using System.Windows.Threading;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.DatabaseServices;
using AcadApp = Autodesk.AutoCAD.ApplicationServices.Core.Application;

namespace KJLProToolsBridge;

public sealed record OpenDrawingInfo(string name, string path, bool is_active);

public sealed record BridgeSnapshot(
    bool connected,
    string cad_state,
    string active_document,
    string document_path,
    string active_layer,
    int selection_count,
    List<OpenDrawingInfo> open_documents,
    List<string> active_commands,
    bool is_saving,
    string autocad_version,
    int process_id,
    int port,
    string exe_path,
    long updated_at_ms
);

public sealed class ApiException : Exception
{
    public int StatusCode { get; }
    public ApiException(int statusCode, string message) : base(message)
    {
        StatusCode = statusCode;
    }
}

public sealed class BridgeRuntime
{
    private readonly Dispatcher _uiDispatcher;
    private readonly ConcurrentQueue<Action<Document>> _cmdContextQueue = new();
    private readonly HashSet<IntPtr> _hookedDocs = new();
    private readonly HashSet<IntPtr> _hookedDbs = new();
    private readonly object _eventLock = new();
    private readonly HashSet<string> _activeCommands = new(StringComparer.OrdinalIgnoreCase);
    private readonly List<object> _recentCommands = new();
    private int _activeSaveCount;
    private int _refreshingSnapshot;
    private long _lastIdleRefreshTick;
    private int _activePort = PluginEntry.DefaultPort;
    private readonly string _exePath = ResolveExePath();
    private volatile BridgeSnapshot _snapshot;

    public BridgeRuntime(Dispatcher uiDispatcher)
    {
        _uiDispatcher = uiDispatcher;
        _snapshot = CreateEmptySnapshot("starting", _activePort, _exePath);
    }

    public void SetActivePort(int port)
    {
        if (port > 0)
            _activePort = port;
    }

    private static string ResolveExePath()
    {
        try
        {
            return Process.GetCurrentProcess().MainModule?.FileName ?? "";
        }
        catch
        {
            return "";
        }
    }

    public BridgeSnapshot GetSnapshot() => _snapshot;

    public List<object> GetRecentCommands()
    {
        lock (_eventLock)
        {
            return new List<object>(_recentCommands);
        }
    }

    public bool IsBusyOrSaving
    {
        get
        {
            lock (_eventLock)
            {
                return _activeSaveCount > 0 || _activeCommands.Count > 0;
            }
        }
    }

    public bool IsSaving
    {
        get
        {
            lock (_eventLock)
            {
                return _activeSaveCount > 0;
            }
        }
    }

    public void AttachEvents()
    {
        var dm = AcadApp.DocumentManager;
        dm.DocumentActivated += OnDocumentCollectionChanged;
        dm.DocumentBecameCurrent += OnDocumentCollectionChanged;
        dm.DocumentCreated += OnDocumentCreated;
        dm.DocumentDestroyed += OnDocumentDestroyed;
        AcadApp.Idle += OnApplicationIdle;

        foreach (Document doc in dm)
        {
            HookDocument(doc);
        }
        RefreshSnapshot();
    }

    public void DetachEvents()
    {
        try
        {
            var dm = AcadApp.DocumentManager;
            dm.DocumentActivated -= OnDocumentCollectionChanged;
            dm.DocumentBecameCurrent -= OnDocumentCollectionChanged;
            dm.DocumentCreated -= OnDocumentCreated;
            dm.DocumentDestroyed -= OnDocumentDestroyed;
            AcadApp.Idle -= OnApplicationIdle;
        }
        catch
        {
            // Ignore shutdown detach failures.
        }
    }

    /// <summary>
    /// Marshals a CAD operation onto AutoCAD's main UI thread safely.
    /// Never fails on transient AutoSave or DocumentLock contention:
    /// waits until AutoCAD finishes saving / idle and executes cleanly.
    /// </summary>
    public Task<T> InvokeOnCadThreadAsync<T>(Func<Document, T> work, bool requireDocument = true, int timeoutMs = 60000)
    {
        var tcs = CadHelpers.CreateAsyncTcs<T>();
        var deadline = CadHelpers.GetTickCount64() + timeoutMs;

        void TryExecute()
        {
            if (tcs.Task.IsCompleted) return;
            if (CadHelpers.GetTickCount64() > deadline)
            {
                tcs.TrySetException(new ApiException(504, "Délai d'attente dépassé : AutoCAD est occupé par une opération longue."));
                return;
            }

            if (IsSaving)
            {
                ScheduleRetry(TryExecute, 60);
                return;
            }

            try
            {
                var doc = AcadApp.DocumentManager.MdiActiveDocument;
                if (requireDocument && doc == null)
                {
                    tcs.TrySetException(new ApiException(503, "Aucun dessin AutoCAD actif. Ouvrez un dessin puis réessayez."));
                    return;
                }

                if (doc != null)
                {
                    using (doc.LockDocument())
                    {
                        var result = work(doc);
                        tcs.TrySetResult(result);
                    }
                }
                else
                {
                    var result = work(null!);
                    tcs.TrySetResult(result);
                }
                RefreshSnapshot();
            }
            catch (Autodesk.AutoCAD.Runtime.Exception acadEx) when (IsTransientLockOrBusy(acadEx))
            {
                ScheduleRetry(TryExecute, 120);
            }
            catch (ApiException apiEx)
            {
                tcs.TrySetException(apiEx);
            }
            catch (Exception ex)
            {
                tcs.TrySetException(ex);
            }
        }

        _uiDispatcher.BeginInvoke(DispatcherPriority.Normal, new Action(TryExecute));
        return tcs.Task;
    }

    /// <summary>
    /// Executes an interactive operation (e.g. Editor.GetEntity) in AutoCAD's official command context.
    /// Never blocks /cad/state or other background status reads.
    /// </summary>
    public async Task<T> ExecuteInCommandContextAsync<T>(Func<Document, T> work, int timeoutMs = 120000, bool bringToFront = false)
    {
        var tcs = CadHelpers.CreateAsyncTcs<T>();
        using var cts = new CancellationTokenSource(timeoutMs);
        using var reg = cts.Token.Register(() =>
            tcs.TrySetException(new ApiException(504, "Délai d'attente dépassé lors de la commande interactive AutoCAD.")));

        var doc = await InvokeOnCadThreadAsync(d =>
        {
            if (bringToFront)
                CadHelpers.BringAutoCADToFrontMaximized();
            return d;
        }, requireDocument: true, timeoutMs: 10000);
        if (doc == null)
        {
            throw new ApiException(503, "Aucun dessin AutoCAD actif.");
        }

#if ACAD2015
        _cmdContextQueue.Enqueue(activeDoc =>
        {
            try
            {
                if (bringToFront)
                    CadHelpers.BringAutoCADToFrontMaximized();
                var result = work(activeDoc);
                tcs.TrySetResult(result);
                RefreshSnapshot();
            }
            catch (Exception ex)
            {
                tcs.TrySetException(ex);
            }
        });

        await InvokeOnCadThreadAsync(d =>
        {
            d.SendStringToExecute("_.KJL_EXEC_CMD ", true, false, false);
            return true;
        }, requireDocument: true, timeoutMs: 10000);

        return await tcs.Task;
#else
        await AcadApp.DocumentManager.ExecuteInCommandContextAsync(
            _ =>
            {
                try
                {
                    if (bringToFront)
                        CadHelpers.BringAutoCADToFrontMaximized();
                    var active = AcadApp.DocumentManager.MdiActiveDocument ?? doc;
                    var result = work(active);
                    tcs.TrySetResult(result);
                    RefreshSnapshot();
                }
                catch (Exception ex)
                {
                    tcs.TrySetException(ex);
                }
                return Task.FromResult(0);
            },
            null);

        return await tcs.Task;
#endif
    }

    public void DrainCommandContextQueue()
    {
        var active = AcadApp.DocumentManager.MdiActiveDocument;
        if (active == null) return;
        var batch = new List<Action<Document>>();
        while (_cmdContextQueue.TryDequeue(out var action))
        {
            batch.Add(action);
        }
        foreach (var action in batch)
        {
            action(active);
        }
    }

    public Task<T> EnqueueAfterSentCommandsAsync<T>(Document doc, Func<Document, T> work, int timeoutMs = 120000)
    {
        var tcs = CadHelpers.CreateAsyncTcs<T>();
        var cts = new CancellationTokenSource(timeoutMs);
        var reg = cts.Token.Register(() =>
            tcs.TrySetException(new ApiException(504, "Délai d'attente dépassé après exécution du script AutoLISP.")));

        _cmdContextQueue.Enqueue(activeDoc =>
        {
            try
            {
                var result = work(activeDoc);
                tcs.TrySetResult(result);
                RefreshSnapshot();
            }
            catch (Exception ex)
            {
                tcs.TrySetException(ex);
            }
            finally
            {
                reg.Dispose();
                cts.Dispose();
            }
        });

        doc.SendStringToExecute("_.KJL_EXEC_CMD ", true, false, false);
        return tcs.Task;
    }

    private void ScheduleRetry(Action action, int delayMs)
    {
        var timer = new DispatcherTimer(DispatcherPriority.Background, _uiDispatcher)
        {
            Interval = TimeSpan.FromMilliseconds(Math.Max(50, delayMs))
        };
        timer.Tick += (_, _) =>
        {
            timer.Stop();
            action();
        };
        timer.Start();
    }

    private static bool IsTransientLockOrBusy(Autodesk.AutoCAD.Runtime.Exception ex)
    {
        var status = ex.ErrorStatus;
        return status == Autodesk.AutoCAD.Runtime.ErrorStatus.LockViolation
            || status == Autodesk.AutoCAD.Runtime.ErrorStatus.LockConflict
            || status == Autodesk.AutoCAD.Runtime.ErrorStatus.Vetoed;
    }

    private void OnDocumentCreated(object? sender, DocumentCollectionEventArgs e)
    {
        if (e.Document != null) HookDocument(e.Document);
        RefreshSnapshot();
    }

    private void OnDocumentDestroyed(object? sender, DocumentDestroyedEventArgs e)
    {
        RefreshSnapshot();
    }

    private void OnDocumentCollectionChanged(object? sender, DocumentCollectionEventArgs e)
    {
        if (e.Document != null) HookDocument(e.Document);
        RefreshSnapshot();
    }

    private void OnApplicationIdle(object? sender, EventArgs e)
    {
        if (IsBusyOrSaving)
            return;

        var now = CadHelpers.GetTickCount64();
        if (now - _lastIdleRefreshTick >= 1000)
        {
            _lastIdleRefreshTick = now;
            RefreshSnapshot();
        }
    }

    private void HookDocument(Document doc)
    {
        if (doc == null) return;
        lock (_eventLock)
        {
            if (_hookedDocs.Add(doc.UnmanagedObject))
            {
                doc.CommandWillStart += (_, args) =>
                {
                    lock (_eventLock)
                    {
                        if (!string.IsNullOrWhiteSpace(args.GlobalCommandName))
                            _activeCommands.Add(args.GlobalCommandName);
                    }
                    RefreshSnapshot();
                };
                doc.CommandEnded += (_, args) => RemoveCommandAndRefresh(args.GlobalCommandName);
                doc.CommandCancelled += (_, args) => RemoveCommandAndRefresh(args.GlobalCommandName);
                doc.CommandFailed += (_, args) => RemoveCommandAndRefresh(args.GlobalCommandName);
                doc.ImpliedSelectionChanged += (_, _) => RefreshSnapshot();
            }

            var db = doc.Database;
            if (db != null && _hookedDbs.Add(db.UnmanagedObject))
            {
                db.BeginSave += (_, _) =>
                {
                    lock (_eventLock) { _activeSaveCount++; }
                    RefreshSnapshot();
                };
                db.SaveComplete += (_, _) => EndSaveAndRefresh();
                db.AbortSave += (_, _) => EndSaveAndRefresh();
            }
        }
    }

    private void RemoveCommandAndRefresh(string? cmd)
    {
        lock (_eventLock)
        {
            if (!string.IsNullOrWhiteSpace(cmd))
            {
                _activeCommands.Remove(cmd);
                var trimmed = cmd.Trim();
                if (!trimmed.StartsWith("KJL_", StringComparison.OrdinalIgnoreCase) &&
                    !trimmed.StartsWith("KJLBRIDGE", StringComparison.OrdinalIgnoreCase))
                {
                    var activeDoc = AcadApp.DocumentManager.MdiActiveDocument;
                    var docName = "";
                    var layerName = "";
                    try
                    {
                        docName = activeDoc != null ? Path.GetFileName(activeDoc.Name) : "";
                        layerName = activeDoc?.Database != null
                            ? (AcadApp.GetSystemVariable("CLAYER")?.ToString() ?? "")
                            : "";
                    }
                    catch { }

                    _recentCommands.Insert(0, new
                    {
                        command = trimmed,
                        document = docName,
                        layer = layerName,
                        timestampMs = CadHelpers.GetUnixTimeMilliseconds()
                    });
                    if (_recentCommands.Count > 25)
                    {
                        _recentCommands.RemoveRange(25, _recentCommands.Count - 25);
                    }
                }
            }
        }
        RefreshSnapshot();
    }

    private void EndSaveAndRefresh()
    {
        lock (_eventLock)
        {
            if (_activeSaveCount > 0) _activeSaveCount--;
        }
        RefreshSnapshot();
    }

    public void RefreshSnapshot()
    {
        if (Interlocked.CompareExchange(ref _refreshingSnapshot, 1, 0) != 0)
            return;

        try
        {
            List<string> cmds;
            bool saving;
            lock (_eventLock)
            {
                cmds = _activeCommands.ToList();
                saving = _activeSaveCount > 0;
            }
            bool busy = saving || cmds.Count > 0;

            var prev = _snapshot;
            var dm = AcadApp.DocumentManager;
            var activeDoc = dm.MdiActiveDocument;
            var openDocs = new List<OpenDrawingInfo>();

            string activeName = "";
            string activePath = "";
            string activeLayer = "";
            int selectionCount = 0;

            if (activeDoc != null)
            {
                activeName = Path.GetFileName(activeDoc.Name);
                activePath = activeDoc.Database?.Filename ?? activeDoc.Name ?? "";
                bool sameActiveDoc = string.Equals(prev.document_path, activePath, StringComparison.OrdinalIgnoreCase)
                    && string.Equals(prev.active_document, activeName, StringComparison.OrdinalIgnoreCase);

                if (saving)
                {
                    activeLayer = sameActiveDoc ? prev.active_layer : "0";
                }
                else
                {
                    try
                    {
                        var db = activeDoc.Database;
                        if (db != null)
                        {
                            using var tr = db.TransactionManager.StartOpenCloseTransaction();
                            if (tr.GetObject(db.Clayer, OpenMode.ForRead) is LayerTableRecord ltr)
                            {
                                activeLayer = ltr.Name ?? "0";
                            }
                            tr.Commit();
                        }
                    }
                    catch
                    {
                        activeLayer = sameActiveDoc && !string.IsNullOrEmpty(prev.active_layer) ? prev.active_layer : "0";
                    }
                }

                // Never call Editor.SelectImplied() while a command or save is active.
                if (busy)
                {
                    selectionCount = sameActiveDoc ? prev.selection_count : 0;
                }
                else
                {
                    try
                    {
                        var sel = activeDoc.Editor?.SelectImplied();
                        if (sel != null && sel.Status == Autodesk.AutoCAD.EditorInput.PromptStatus.OK && sel.Value != null)
                        {
                            selectionCount = sel.Value.Count;
                        }
                    }
                    catch
                    {
                        selectionCount = 0;
                    }
                }
            }

            foreach (Document doc in dm)
            {
                var docName = Path.GetFileName(doc.Name) ?? "";
                var docPath = doc.Database?.Filename ?? doc.Name ?? "";
                bool isActive = activeDoc != null && doc.UnmanagedObject == activeDoc.UnmanagedObject;
                openDocs.Add(new OpenDrawingInfo(docName, docPath, isActive));
            }

            string cadState = saving
                ? "saving"
                : cmds.Count > 0
                    ? "busy"
                    : activeDoc == null
                        ? "no_document"
                        : "ready";

            _snapshot = new BridgeSnapshot(
                connected: true,
                cad_state: cadState,
                active_document: activeName,
                document_path: activePath,
                active_layer: activeLayer,
                selection_count: selectionCount,
                open_documents: openDocs,
                active_commands: cmds,
                is_saving: saving,
                autocad_version: AcadApp.Version?.ToString() ?? "",
                process_id: CadHelpers.CurrentProcessId,
                port: _activePort,
                exe_path: _exePath,
                updated_at_ms: CadHelpers.GetUnixTimeMilliseconds()
            );
        }
        catch
        {
            // Keep last valid snapshot if AutoCAD is transiently mid-transition.
        }
        finally
        {
            Interlocked.Exchange(ref _refreshingSnapshot, 0);
        }
    }

    private static BridgeSnapshot CreateEmptySnapshot(string state, int port, string exePath) => new(
        connected: true,
        cad_state: state,
        active_document: "",
        document_path: "",
        active_layer: "",
        selection_count: 0,
        open_documents: new List<OpenDrawingInfo>(),
        active_commands: new List<string>(),
        is_saving: false,
        autocad_version: AcadApp.Version?.ToString() ?? "",
        process_id: CadHelpers.CurrentProcessId,
        port: port,
        exe_path: exePath,
        updated_at_ms: CadHelpers.GetUnixTimeMilliseconds()
    );
}
