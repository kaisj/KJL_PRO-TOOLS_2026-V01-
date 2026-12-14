using System.IO;
using System.Net;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Json;
using System.Windows.Threading;
using Autodesk.AutoCAD.Runtime;
using AcadApp = Autodesk.AutoCAD.ApplicationServices.Core.Application;

[assembly: ExtensionApplication(typeof(KJLProToolsBridge.PluginEntry))]
[assembly: CommandClass(typeof(KJLProToolsBridge.PluginCommands))]

namespace KJLProToolsBridge;

/// <summary>
/// Registers sibling assembly resolution before any class referencing System.Text.Json is JIT-compiled.
/// AutoCAD 2015/2023 (.NET Framework 4.8) does not read plugin .deps.json or apply NuGet binding redirects.
/// </summary>
internal static class BridgeAssemblyResolver
{
    private static int _registered;

    [ThreadStatic]
    private static bool _resolving;

#if NETFRAMEWORK
    [ModuleInitializer]
    internal static void ModuleInit()
    {
        EnsureRegistered();
    }
#endif

    internal static void EnsureRegistered()
    {
#if NETFRAMEWORK
        if (Interlocked.Exchange(ref _registered, 1) != 0)
            return;

        AppDomain.CurrentDomain.AssemblyResolve += ResolveSiblingAssembly;
#endif
    }

#if NETFRAMEWORK
    private static Assembly? ResolveSiblingAssembly(object? sender, ResolveEventArgs args)
    {
        if (_resolving || string.IsNullOrWhiteSpace(args.Name))
            return null;

        _resolving = true;
        try
        {
            var requested = new AssemblyName(args.Name);
            var simpleName = requested.Name;
            if (string.IsNullOrEmpty(simpleName))
                return null;

            // Return already-loaded matching assembly (covers version mismatches like System.Runtime.CompilerServices.Unsafe 4.0.4.1 -> 6.0.0.0)
            foreach (var loaded in AppDomain.CurrentDomain.GetAssemblies())
            {
                try
                {
                    if (string.Equals(loaded.GetName().Name, simpleName, StringComparison.OrdinalIgnoreCase))
                        return loaded;
                }
                catch
                {
                }
            }

            var pluginDir = Path.GetDirectoryName(typeof(BridgeAssemblyResolver).Assembly.Location);
            if (string.IsNullOrEmpty(pluginDir))
                return null;

            var candidate = Path.Combine(pluginDir, simpleName + ".dll");
            if (File.Exists(candidate))
            {
                return Assembly.LoadFrom(candidate);
            }
        }
        catch
        {
        }
        finally
        {
            _resolving = false;
        }
        return null;
    }
#endif
}

/// <summary>
/// Zero-NuGet-dependency AutoCAD entry point so CLR never fails to JIT/init PluginEntry before AssemblyResolve is hooked.
/// </summary>
public sealed class PluginEntry : IExtensionApplication
{
    public const int DefaultPort = 5055;
    public const int MaxPortScan = 16;

    internal static BridgeRuntime? Runtime { get; private set; }
    internal static int ActivePort { get; private set; } = DefaultPort;
    internal static string AuthToken { get; private set; } = string.Empty;
    internal static string? LastStartupError { get; private set; }

    private static int _initializedFlag;
    private static Action? _stopActiveHost;
    private Action? _stopOwnedHost;

    static PluginEntry()
    {
        BridgeAssemblyResolver.EnsureRegistered();
    }

    public void Initialize()
    {
        BridgeAssemblyResolver.EnsureRegistered();

        if (Interlocked.CompareExchange(ref _initializedFlag, 1, 0) != 0)
        {
            WriteBannerToEditor($"[KJL Pro Bridge .NET] Serveur déjà actif sur http://127.0.0.1:{ActivePort}/ (PID {CadHelpers.CurrentProcessId})");
            return;
        }

        try
        {
            StartBridgeNoInline();
            LastStartupError = null;
        }
        catch (System.Exception ex)
        {
            _initializedFlag = 0;
            try { Runtime?.DetachEvents(); } catch { }
            Runtime = null;
            LastStartupError = FormatExceptionDetails(ex);
            LogStartupError(LastStartupError);
            WriteBannerToEditor($"[KJL Pro Bridge .NET] Erreur d'initialisation : {ex.Message}");
        }
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    private void StartBridgeNoInline()
    {
        var portStr = Environment.GetEnvironmentVariable("KJL_CAD_PLUGIN_PORT");
        int preferredPort = int.TryParse(portStr, out int p) && p > 0 ? p : DefaultPort;

        var dispatcher = Dispatcher.CurrentDispatcher;
        var runtime = new BridgeRuntime(dispatcher);
        runtime.AttachEvents();
        Runtime = runtime;

        var host = new BridgeHttpHost(runtime);
        var bound = host.Start(preferredPort, DefaultPort, MaxPortScan);

        ActivePort = bound.port;
        AuthToken = bound.authToken;
        _stopOwnedHost = host.Stop;
        _stopActiveHost = host.Stop;

        runtime.SetActivePort(ActivePort);
        runtime.RefreshSnapshot();

        WriteBannerToEditor($"[KJL Pro Bridge .NET] Serveur in-process démarré sur http://127.0.0.1:{ActivePort}/ (PID {CadHelpers.CurrentProcessId} — Zéro COM)");
    }

    public void Terminate()
    {
        try
        {
            var stop = _stopOwnedHost ?? _stopActiveHost;
            stop?.Invoke();
            Runtime?.DetachEvents();

            if (!string.IsNullOrEmpty(AuthToken))
            {
                try
                {
                    var tokenPath = GetTokenFilePath(ActivePort);
                    if (File.Exists(tokenPath)) File.Delete(tokenPath);
                }
                catch { }
            }
        }
        catch
        {
            // Ignore shutdown errors
        }
    }

    private static string GetTokenFilePath(int port)
    {
        // Keep this aligned with cad_plugin_client.py, which uses LOCALAPPDATA first.
        var localAppData = Environment.GetEnvironmentVariable("LOCALAPPDATA");
        if (string.IsNullOrWhiteSpace(localAppData))
            localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        if (string.IsNullOrWhiteSpace(localAppData))
            throw new InvalidOperationException("LOCALAPPDATA est indisponible pour enregistrer le token du bridge.");

        return Path.Combine(localAppData, "KJLProTools", $"bridge_token_{port}.txt");
    }

    internal static void RefreshAuthTokenFile()
    {
        if (ActivePort <= 0 || string.IsNullOrWhiteSpace(AuthToken))
            throw new InvalidOperationException("Le bridge n'a pas de token actif à synchroniser.");

        RefreshAuthTokenFileForPort(ActivePort, AuthToken);
    }

    internal static void RefreshAuthTokenFileForPort(int port, string token)
    {
        if (port <= 0 || string.IsNullOrWhiteSpace(token))
            throw new InvalidOperationException("Port ou token du bridge invalide.");

        var tokenPath = GetTokenFilePath(port);
        Directory.CreateDirectory(Path.GetDirectoryName(tokenPath)!);
        File.WriteAllText(tokenPath, token, new UTF8Encoding(encoderShouldEmitUTF8Identifier: false));

        var persistedToken = File.ReadAllText(tokenPath, Encoding.UTF8).Trim();
        if (!string.Equals(persistedToken, token, StringComparison.Ordinal))
            throw new IOException("Le token écrit ne correspond pas au token actif du bridge.");
    }

    private static string FormatExceptionDetails(System.Exception ex)
    {
        var sb = new StringBuilder();
        sb.AppendLine(ex.ToString());
        if (ex is ReflectionTypeLoadException rtle && rtle.LoaderExceptions != null)
        {
            foreach (var le in rtle.LoaderExceptions)
            {
                if (le != null)
                    sb.AppendLine("LoaderException: " + le);
            }
        }
        return sb.ToString();
    }

    private static void LogStartupError(string details)
    {
        try
        {
            var dir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "KJLProTools");
            Directory.CreateDirectory(dir);
            var logPath = Path.Combine(dir, "bridge_startup.log");
            File.AppendAllText(
                logPath,
                $"[{DateTime.Now:yyyy-MM-dd HH:mm:ss}] PID={CadHelpers.CurrentProcessId}\n{details}\n---\n",
                Encoding.UTF8);
        }
        catch
        {
        }
    }

    internal static void WriteBannerToEditor(string message)
    {
        try
        {
            var doc = AcadApp.DocumentManager.MdiActiveDocument;
            doc?.Editor.WriteMessage($"\n{message}\n");
        }
        catch
        {
            // Document may not be open yet during startup
        }
    }
}

internal sealed class BridgeHttpHost
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = null,
        WriteIndented = false
    };

    private readonly BridgeRuntime _runtime;
    private readonly CadDocumentOps _docOps;
    private readonly CadBlockOps _blockOps;
    private readonly CadColorizerOps _colorizerOps;
    private readonly CadBlockLabelOps _blockLabelOps;
    private readonly CadTakeoffOps _takeoffOps;
    private readonly CadPreviewOps _previewOps;
    private readonly CadSelectionOps _selectionOps;

    private HttpListener? _listener;
    private CancellationTokenSource? _cts;
    private string _authToken = string.Empty;

    public BridgeHttpHost(BridgeRuntime runtime)
    {
        _runtime = runtime;
        _docOps = new CadDocumentOps(runtime);
        _blockOps = new CadBlockOps(runtime);
        _colorizerOps = new CadColorizerOps(runtime);
        _blockLabelOps = new CadBlockLabelOps(runtime);
        _blockLabelOps.AttachFollowEvents();
        _takeoffOps = new CadTakeoffOps(runtime);
        _takeoffOps.AttachEvents();
        _previewOps = new CadPreviewOps(runtime);
        _selectionOps = new CadSelectionOps(runtime);
    }

    public (int port, string authToken) Start(int preferredPort, int defaultPort, int maxPortScan)
    {
        var candidatePorts = new List<int> { preferredPort };
        for (int offset = 0; offset < maxPortScan; offset++)
        {
            int candidate = defaultPort + offset;
            if (!candidatePorts.Contains(candidate))
                candidatePorts.Add(candidate);
        }

        HttpListener? boundListener = null;
        int boundPort = preferredPort;
        System.Exception? lastBindError = null;

        foreach (int candidatePort in candidatePorts)
        {
            var attempt = new HttpListener();
            try
            {
                attempt.Prefixes.Add($"http://127.0.0.1:{candidatePort}/");
                attempt.Start();
                boundListener = attempt;
                boundPort = candidatePort;
                break;
            }
            catch (System.Exception bindEx)
            {
                lastBindError = bindEx;
                try { attempt.Close(); } catch { }
            }
        }

        if (boundListener == null)
        {
            throw lastBindError ?? new InvalidOperationException("Aucun port disponible entre 5055 et 5070 pour KJLProToolsBridge.");
        }

        _listener = boundListener;
        _authToken = Guid.NewGuid().ToString("N");

        try
        {
            PluginEntry.RefreshAuthTokenFileForPort(boundPort, _authToken);
        }
        catch (System.Exception ex)
        {
            try { boundListener.Stop(); } catch { }
            try { boundListener.Close(); } catch { }
            _listener = null;
            throw new InvalidOperationException("Impossible d'écrire le fichier d'authentification du bridge AutoCAD.", ex);
        }

        _cts = new CancellationTokenSource();
        Task.Run(() => AcceptLoopAsync(_cts.Token));
        return (boundPort, _authToken);
    }

    public void Stop()
    {
        try { _cts?.Cancel(); } catch { }
        try { _listener?.Stop(); } catch { }
        try { _listener?.Close(); } catch { }
        try { _blockLabelOps.DetachFollowEvents(); } catch { }
        try { _takeoffOps.DetachEvents(); } catch { }
    }

    private async Task AcceptLoopAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested && _listener != null && _listener.IsListening)
        {
            HttpListenerContext ctx;
            try
            {
                ctx = await _listener.GetContextAsync();
            }
            catch (HttpListenerException) when (ct.IsCancellationRequested)
            {
                break;
            }
            catch (ObjectDisposedException)
            {
                break;
            }
            catch
            {
                continue;
            }

            _ = Task.Run(() => HandleRequestAsync(ctx), ct);
        }
    }

    private async Task HandleRequestAsync(HttpListenerContext ctx)
    {
        var req = ctx.Request;
        var res = ctx.Response;
        res.ContentType = "application/json; charset=utf-8";
        res.Headers["Cache-Control"] = "no-store";

        var providedToken = req.Headers["X-KJL-Token"];
        if (!string.IsNullOrEmpty(_authToken) && providedToken != _authToken)
        {
            await WriteJsonAsync(res, 401, new { success = false, error = "Unauthorized: missing or invalid X-KJL-Token header." });
            return;
        }

        try
        {
            var path = (req.Url?.AbsolutePath ?? "/").TrimEnd('/').ToLowerInvariant();
            if (string.IsNullOrEmpty(path)) path = "/";

            if (path is "/cad/state" or "/cad/health" or "/cad/watchdog")
            {
                var snap = _runtime.GetSnapshot();
                await WriteJsonAsync(res, 200, snap);
                return;
            }

            JsonElement body = default;
            if (req.HasEntityBody)
            {
                using var reader = new StreamReader(req.InputStream, req.ContentEncoding ?? Encoding.UTF8);
                var raw = await reader.ReadToEndAsync();
                if (!string.IsNullOrWhiteSpace(raw))
                {
                    using var doc = JsonDocument.Parse(raw);
                    body = doc.RootElement.Clone();
                }
            }

            object result = path switch
            {
                "/cad/activate_document" => await _docOps.ActivateDocumentAsync(body),
                "/cad/focus_window" => await _docOps.FocusWindowAsync(body),
                "/cad/get_styles" => await _docOps.GetStylesAsync(body),
                "/cad/fetch_mleader_styles" => await _docOps.FetchMLeaderStylesAsync(),
                "/cad/fetch_layers" => await _docOps.FetchLayersAsync(),
                "/cad/get_linetypes" => await _docOps.GetLinetypesAsync(),
                "/cad/apply_layers" => await _docOps.ApplyLayersAsync(body),
                "/cad/batch_process_objects" => await _docOps.BatchProcessObjectsAsync(body),
                "/cad/select_batch_objects" => await _docOps.SelectBatchObjectsAsync(),
                "/cad/query_batch_objects" => await _docOps.QueryBatchObjectsAsync(body),
                "/cad/select_by_criteria" => await _selectionOps.SelectByCriteriaAsync(body),
                "/cad/highlight_selection" => await _selectionOps.HighlightSelectionAsync(body),
                "/cad/execute_cad_command" => await _docOps.ExecuteCadCommandAsync(body),
                "/cad/get_recent_commands" => await _docOps.GetRecentCommandsAsync(),
                "/cad/batch_edit_attributes" => await _docOps.BatchEditAttributesAsync(body),
                "/cad/create_points" => await _docOps.CreatePointsAsync(body),
                "/cad/insert_block_items" => await _docOps.InsertBlockItemsAsync(body),
                "/cad/create_texts" => await _docOps.CreateTextsAsync(body),
                "/cad/sync_excel_entities" => await _docOps.SyncExcelEntitiesAsync(body),
                "/cad/delete_handles" => await _docOps.DeleteHandlesAsync(body),
                "/cad/transform_handles" => await _docOps.TransformHandlesAsync(body),
                "/cad/get_polylines" => await _docOps.GetPolylinesAsync(),
                "/cad/select_polyline" => await _docOps.SelectPolylineAsync(),
                "/cad/check_polyline_modified" => await _docOps.CheckPolylineModifiedAsync(),
                "/cad/get_tracked_polyline" => await _docOps.GetTrackedPolylineAsync(body),
                "/cad/zoom_polyline" => await _docOps.ZoomPolylineAsync(body),
                "/cad/reverse_polyline" => await _docOps.ReversePolylineAsync(body),
                "/cad/draw_polyline" => await _docOps.DrawPolylineAsync(body),
                "/cad/check_objects" => await _docOps.CheckObjectsAsync(),
                "/cad/delete_objects" => await _docOps.DeleteObjectsAsync(body),
                "/cad/insert_cad_block" => await _docOps.InsertCadBlockAsync(body),
                "/cad/insert_entities_with_handles" => await _docOps.InsertEntitiesWithHandlesAsync(body),
                "/cad/update_entities_live" => await _docOps.UpdateEntitiesLiveAsync(body),
                "/cad/create_cad_table" => await _docOps.CreateCadTableAsync(body),
                "/cad/create_implantation_table" => await _docOps.CreateImplantationTableAsync(body),
                "/cad/distribute_blocks_polyline" => await _docOps.DistributeBlocksOnPolylineAsync(body),
                "/cad/get_layer_takeoff" => await _takeoffOps.GetLayerTakeoffAsync(body),
                "/cad/place_takeoff_mleader" => await _takeoffOps.PlaceTakeoffMLeaderAsync(body),
                "/cad/sync_takeoff_mleaders" => await _takeoffOps.SyncTakeoffMLeadersAsync(body),
                "/cad/delete_takeoff_mleaders" => await _takeoffOps.DeleteTakeoffMLeadersAsync(body),
                "/cad/get_drawing_stats" => await _docOps.GetDrawingStatsAsync(),
                "/cad/search_drawing" => await _docOps.SearchDrawingAsync(body),
                "/cad/zoom_entity" => await _docOps.ZoomEntityAsync(body),
                "/cad/get_asset_geometry" => await _docOps.GetAssetGeometryAsync(body),
                "/cad/run_version_audit" => await _docOps.RunVersionAuditAsync(),
                "/cad/update_asset" => await _docOps.UpdateAssetAsync(body),
                "/cad/start_coordinate_labeling" => await _docOps.StartCoordinateLabelingAsync(body),
                "/cad/update_label_live" => await _docOps.UpdateLabelLiveAsync(body),
                "/cad/get_block_label_set" => await _blockLabelOps.GetLabelSetAsync(body),
                "/cad/create_block_labels" => await _blockLabelOps.CreateOrUpdateAsync(body),
                "/cad/update_block_labels_live" => await _blockLabelOps.UpdateLiveAsync(body),
                "/cad/delete_block_label_set" => await _blockLabelOps.DeleteGroupAsync(body),

                "/cad/scan_blocks" => await _blockOps.ScanBlocksAsync(body),
                "/cad/scan_status" => _blockOps.GetScanStatus(),
                "/cad/scan_block_definitions" => await _blockOps.ScanBlockDefinitionsAsync(body),
                "/cad/scan_definitions_status" => _blockOps.GetDefinitionsStatus(),
                "/cad/scan_definitions_result" => _blockOps.GetDefinitionsResult(),
                "/cad/run_block_count_selection" => await _blockOps.RunBlockCountSelectionAsync(),
                "/cad/get_block_insertion_points" => await _blockOps.GetBlockInsertionPointsAsync(body),
                "/cad/get_block_details" => await _blockOps.GetBlockDetailsAsync(body),
                "/cad/zoom_block_instance" => await _blockOps.ZoomBlockInstanceAsync(body),
                "/cad/update_block_instance" => await _blockOps.UpdateBlockInstanceAsync(body),
                "/cad/update_block_instances" => await _blockOps.UpdateBlockInstancesAsync(body),
                "/cad/renumber_block_attributes" => await _blockOps.RenumberBlockAttributesAsync(body),
                "/cad/pick_renumber_polyline" => await _blockOps.PickRenumberPolylineAsync(),
                "/cad/sort_instances_along_polyline" => await _blockOps.SortInstancesAlongPolylineAsync(body),
                "/cad/realign_block_attributes" => await _blockOps.RealignBlockAttributesAsync(body),
                "/cad/update_dynamic_properties" => await _blockOps.UpdateDynamicPropertiesAsync(body),
                "/cad/batch_import_block_instances" => await _blockOps.BatchImportBlockInstancesAsync(body),
                "/cad/color_block_instance" => await _blockOps.ColorBlockInstanceAsync(body),
                "/cad/highlight_blocks" => await _blockOps.HighlightBlocksAsync(body),
                "/cad/clear_block_highlights" => await _blockOps.ClearBlockHighlightsAsync(body),
                "/cad/colorize_selected_blocks" => await _colorizerOps.ApplyColorToSelectionAsync(body),
                "/cad/scan_block_xray" => await _colorizerOps.ScanXRaySelectionAsync(),
                "/cad/get_block_heatmap" => await _colorizerOps.GetHeatmapAsync(),
                "/cad/preview_purge_blocks" => await _blockOps.PreviewPurgeBlocksAsync(),
                "/cad/purge_unused_blocks" => await _blockOps.PurgeUnusedBlocksAsync(body),
                "/cad/run_deep_purge" => await _blockOps.RunDeepPurgeAsync(),
                "/cad/run_drawing_cleanup" => await _blockOps.RunDeepDrawingCleanupAsync(body),
                "/cad/rename_block" => await _blockOps.RenameBlockAsync(body),
                "/cad/batch_rename_blocks" => await _blockOps.BatchRenameBlocksAsync(body),
                "/cad/export_wblock" => await _blockOps.ExportWBlockAsync(body),
                "/cad/batch_export_wblocks" => await _blockOps.BatchExportWBlocksAsync(body),
                "/cad/inspect_external_drawing" => await _blockOps.InspectExternalDrawingBlocksAsync(body),
                "/cad/replace_blocks" => await _blockOps.ReplaceBlocksAsync(body),
                "/cad/get_block_previews" => await _previewOps.GetBlockPreviewsAsync(body),
                "/cad/get_asset_preview" => await _previewOps.GetAssetPreviewAsync(body),

                _ => throw new ApiException(404, $"Route plugin inconnue : {path}")
            };

            await WriteJsonAsync(res, 200, result);
        }
        catch (ApiException apiEx)
        {
            await WriteJsonAsync(res, apiEx.StatusCode, new { success = false, error = apiEx.Message });
        }
        catch (JsonException jsonEx)
        {
            await WriteJsonAsync(res, 400, new { success = false, error = $"JSON invalide : {jsonEx.Message}" });
        }
        catch (System.Exception ex)
        {
            await WriteJsonAsync(res, 500, new { success = false, error = ex.Message });
        }
        finally
        {
            try { res.Close(); } catch { }
        }
    }

    private static async Task WriteJsonAsync(HttpListenerResponse res, int statusCode, object payload)
    {
        res.StatusCode = statusCode;
        var json = JsonSerializer.Serialize(payload, JsonOptions);
        var bytes = Encoding.UTF8.GetBytes(json);
        res.ContentLength64 = bytes.Length;
        await CadHelpers.WriteBytesAsync(res.OutputStream, bytes);
    }
}

public sealed class PluginCommands
{
    static PluginCommands()
    {
        BridgeAssemblyResolver.EnsureRegistered();
    }

    [CommandMethod("KJLBRIDGE")]
    public void ShowBridgeStatus()
    {
        if (PluginEntry.Runtime == null)
        {
            new PluginEntry().Initialize();
        }

        var doc = AcadApp.DocumentManager.MdiActiveDocument;
        if (doc == null) return;

        if (PluginEntry.Runtime == null && !string.IsNullOrEmpty(PluginEntry.LastStartupError))
        {
            doc.Editor.WriteMessage($"\n[KJL Pro Bridge .NET] Echec : {PluginEntry.LastStartupError}\n");
            return;
        }

        try
        {
            PluginEntry.RefreshAuthTokenFile();
        }
        catch (System.Exception ex)
        {
            doc.Editor.WriteMessage($"\n[KJL Pro Bridge .NET] Synchronisation du token impossible : {ex.Message}\n");
            return;
        }

        var snap = PluginEntry.Runtime?.GetSnapshot();
        doc.Editor.WriteMessage(
            $"\n[KJL Pro Bridge .NET] Port={PluginEntry.ActivePort} | Etat={snap?.cad_state ?? "?"} | Dessin={snap?.active_document ?? "Aucun"} | PID={CadHelpers.CurrentProcessId}\n"
        );
    }

    [CommandMethod("KJL_EXEC_CMD", CommandFlags.Modal | CommandFlags.NoHistory)]
    public void ExecuteQueuedCommandWork()
    {
        PluginEntry.Runtime?.DrainCommandContextQueue();
    }
}
