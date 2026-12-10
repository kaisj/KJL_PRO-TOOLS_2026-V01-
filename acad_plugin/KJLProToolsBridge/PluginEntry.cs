using System.IO;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Windows.Threading;
using Autodesk.AutoCAD.Runtime;
using AcadApp = Autodesk.AutoCAD.ApplicationServices.Core.Application;

[assembly: ExtensionApplication(typeof(KJLProToolsBridge.PluginEntry))]
[assembly: CommandClass(typeof(KJLProToolsBridge.PluginCommands))]

namespace KJLProToolsBridge;

public sealed class PluginEntry : IExtensionApplication
{
#if NETFRAMEWORK
    static PluginEntry()
    {
        AppDomain.CurrentDomain.AssemblyResolve += (_, args) =>
        {
            try
            {
                var asmName = new System.Reflection.AssemblyName(args.Name).Name;
                if (string.IsNullOrEmpty(asmName)) return null;
                var dir = Path.GetDirectoryName(typeof(PluginEntry).Assembly.Location);
                if (string.IsNullOrEmpty(dir)) return null;
                var candidate = Path.Combine(dir, asmName + ".dll");
                return File.Exists(candidate) ? System.Reflection.Assembly.LoadFrom(candidate) : null;
            }
            catch
            {
                return null;
            }
        };
    }
#endif

    public const int DefaultPort = 5055;
    public const int MaxPortScan = 16;
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = null,
        WriteIndented = false
    };

    internal static BridgeRuntime? Runtime { get; private set; }
    internal static int ActivePort { get; private set; } = DefaultPort;
    internal static string AuthToken { get; private set; } = string.Empty;

    private HttpListener? _listener;
    private CancellationTokenSource? _cts;
    private CadDocumentOps? _docOps;
    private CadBlockOps? _blockOps;
    private CadColorizerOps? _colorizerOps;
    private CadBlockLabelOps? _blockLabelOps;
    private CadTakeoffOps? _takeoffOps;
    private CadPreviewOps? _previewOps;

    public void Initialize()
    {
        try
        {
            var portStr = Environment.GetEnvironmentVariable("KJL_CAD_PLUGIN_PORT");
            int preferredPort = int.TryParse(portStr, out int p) && p > 0 ? p : DefaultPort;

            var dispatcher = Dispatcher.CurrentDispatcher;
            Runtime = new BridgeRuntime(dispatcher);
            Runtime.AttachEvents();

            _docOps = new CadDocumentOps(Runtime);
            _blockOps = new CadBlockOps(Runtime);
            _colorizerOps = new CadColorizerOps(Runtime);
            _blockLabelOps = new CadBlockLabelOps(Runtime);
            _blockLabelOps.AttachFollowEvents();
            _takeoffOps = new CadTakeoffOps(Runtime);
            _takeoffOps.AttachEvents();
            _previewOps = new CadPreviewOps(Runtime);

            var candidatePorts = new List<int> { preferredPort };
            for (int offset = 0; offset < MaxPortScan; offset++)
            {
                int candidate = DefaultPort + offset;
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

            ActivePort = boundPort;
            _listener = boundListener;
            Runtime.SetActivePort(ActivePort);
            Runtime.RefreshSnapshot();

            // Generate a random auth token and persist it for the local Flask backend.
            AuthToken = Guid.NewGuid().ToString("N");
            try
            {
                var tokenDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "KJLProTools");
                Directory.CreateDirectory(tokenDir);
                var tokenPath = Path.Combine(tokenDir, $"bridge_token_{ActivePort}.txt");
                File.WriteAllText(tokenPath, AuthToken);
            }
            catch
            {
                // Token file is best-effort; bridge still works if write fails on exotic setups.
            }

            _cts = new CancellationTokenSource();
            Task.Run(() => AcceptLoopAsync(_cts.Token));

            WriteBannerToEditor($"[KJL Pro Bridge .NET] Serveur in-process démarré sur http://127.0.0.1:{ActivePort}/ (PID {CadHelpers.CurrentProcessId} — Zéro COM)");
        }
        catch (System.Exception ex)
        {
            WriteBannerToEditor($"[KJL Pro Bridge .NET] Erreur d'initialisation : {ex.Message}");
        }
    }

    public void Terminate()
    {
        try
        {
            _cts?.Cancel();
            _listener?.Stop();
            _listener?.Close();
            _blockLabelOps?.DetachFollowEvents();
            _takeoffOps?.DetachEvents();
            Runtime?.DetachEvents();

            // Remove the auth token file so stale credentials are not reused.
            if (!string.IsNullOrEmpty(AuthToken))
            {
                try
                {
                    var tokenDir = Path.Combine(
                        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                        "KJLProTools");
                    var tokenPath = Path.Combine(tokenDir, $"bridge_token_{ActivePort}.txt");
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

        // Require shared-secret header to prevent unauthorized local commands.
        var providedToken = req.Headers["X-KJL-Token"];
        if (!string.IsNullOrEmpty(AuthToken) && providedToken != AuthToken)
        {
            await WriteJsonAsync(res, 401, new { success = false, error = "Unauthorized: missing or invalid X-KJL-Token header." });
            return;
        }

        try
        {
            var path = (req.Url?.AbsolutePath ?? "/").TrimEnd('/').ToLowerInvariant();
            if (string.IsNullOrEmpty(path)) path = "/";

            // Fast lock-free snapshot endpoint (never touches AutoCAD thread)
            if (path is "/cad/state" or "/cad/health" or "/cad/watchdog")
            {
                var snap = Runtime!.GetSnapshot();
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
                "/cad/activate_document" => await _docOps!.ActivateDocumentAsync(body),
                "/cad/focus_window" => await _docOps!.FocusWindowAsync(body),
                "/cad/get_styles" => await _docOps!.GetStylesAsync(body),
                "/cad/fetch_mleader_styles" => await _docOps!.FetchMLeaderStylesAsync(),
                "/cad/fetch_layers" => await _docOps!.FetchLayersAsync(),
                "/cad/get_linetypes" => await _docOps!.GetLinetypesAsync(),
                "/cad/apply_layers" => await _docOps!.ApplyLayersAsync(body),
                "/cad/select_polyline" => await _docOps!.SelectPolylineAsync(),
                "/cad/check_polyline_modified" => await _docOps!.CheckPolylineModifiedAsync(),
                "/cad/get_tracked_polyline" => await _docOps!.GetTrackedPolylineAsync(body),
                "/cad/zoom_polyline" => await _docOps!.ZoomPolylineAsync(body),
                "/cad/reverse_polyline" => await _docOps!.ReversePolylineAsync(body),
                "/cad/draw_polyline" => await _docOps!.DrawPolylineAsync(body),
                "/cad/check_objects" => await _docOps!.CheckObjectsAsync(),
                "/cad/delete_objects" => await _docOps!.DeleteObjectsAsync(body),
                "/cad/insert_cad_block" => await _docOps!.InsertCadBlockAsync(body),
                "/cad/insert_entities_with_handles" => await _docOps!.InsertEntitiesWithHandlesAsync(body),
                "/cad/update_entities_live" => await _docOps!.UpdateEntitiesLiveAsync(body),
                "/cad/create_cad_table" => await _docOps!.CreateCadTableAsync(body),
                "/cad/create_implantation_table" => await _docOps!.CreateImplantationTableAsync(body),
                "/cad/distribute_blocks_polyline" => await _docOps!.DistributeBlocksOnPolylineAsync(body),
                "/cad/get_layer_takeoff" => await _takeoffOps!.GetLayerTakeoffAsync(body),
                "/cad/place_takeoff_mleader" => await _takeoffOps!.PlaceTakeoffMLeaderAsync(body),
                "/cad/sync_takeoff_mleaders" => await _takeoffOps!.SyncTakeoffMLeadersAsync(body),
                "/cad/delete_takeoff_mleaders" => await _takeoffOps!.DeleteTakeoffMLeadersAsync(body),
                "/cad/get_drawing_stats" => await _docOps!.GetDrawingStatsAsync(),
                "/cad/search_drawing" => await _docOps!.SearchDrawingAsync(body),
                "/cad/zoom_entity" => await _docOps!.ZoomEntityAsync(body),
                "/cad/get_asset_geometry" => await _docOps!.GetAssetGeometryAsync(body),
                "/cad/run_version_audit" => await _docOps!.RunVersionAuditAsync(),
                "/cad/update_asset" => await _docOps!.UpdateAssetAsync(body),
                "/cad/start_coordinate_labeling" => await _docOps!.StartCoordinateLabelingAsync(body),
                "/cad/update_label_live" => await _docOps!.UpdateLabelLiveAsync(body),
                "/cad/get_block_label_set" => await _blockLabelOps!.GetLabelSetAsync(body),
                "/cad/create_block_labels" => await _blockLabelOps!.CreateOrUpdateAsync(body),
                "/cad/update_block_labels_live" => await _blockLabelOps!.UpdateLiveAsync(body),
                "/cad/delete_block_label_set" => await _blockLabelOps!.DeleteGroupAsync(body),

                "/cad/scan_blocks" => await _blockOps!.ScanBlocksAsync(body),
                "/cad/scan_status" => _blockOps!.GetScanStatus(),
                "/cad/scan_block_definitions" => await _blockOps!.ScanBlockDefinitionsAsync(body),
                "/cad/scan_definitions_status" => _blockOps!.GetDefinitionsStatus(),
                "/cad/scan_definitions_result" => _blockOps!.GetDefinitionsResult(),
                "/cad/run_block_count_selection" => await _blockOps!.RunBlockCountSelectionAsync(),
                "/cad/get_block_insertion_points" => await _blockOps!.GetBlockInsertionPointsAsync(body),
                "/cad/get_block_details" => await _blockOps!.GetBlockDetailsAsync(body),
                "/cad/zoom_block_instance" => await _blockOps!.ZoomBlockInstanceAsync(body),
                "/cad/update_block_instance" => await _blockOps!.UpdateBlockInstanceAsync(body),
                "/cad/update_block_instances" => await _blockOps!.UpdateBlockInstancesAsync(body),
                "/cad/renumber_block_attributes" => await _blockOps!.RenumberBlockAttributesAsync(body),
                "/cad/pick_renumber_polyline" => await _blockOps!.PickRenumberPolylineAsync(),
                "/cad/sort_instances_along_polyline" => await _blockOps!.SortInstancesAlongPolylineAsync(body),
                "/cad/realign_block_attributes" => await _blockOps!.RealignBlockAttributesAsync(body),
                "/cad/update_dynamic_properties" => await _blockOps!.UpdateDynamicPropertiesAsync(body),
                "/cad/batch_import_block_instances" => await _blockOps!.BatchImportBlockInstancesAsync(body),
                "/cad/color_block_instance" => await _blockOps!.ColorBlockInstanceAsync(body),
                "/cad/highlight_blocks" => await _blockOps!.HighlightBlocksAsync(body),
                "/cad/clear_block_highlights" => await _blockOps!.ClearBlockHighlightsAsync(body),
                "/cad/colorize_selected_blocks" => await _colorizerOps!.ApplyColorToSelectionAsync(body),
                "/cad/scan_block_xray" => await _colorizerOps!.ScanXRaySelectionAsync(),
                "/cad/get_block_heatmap" => await _colorizerOps!.GetHeatmapAsync(),
                "/cad/preview_purge_blocks" => await _blockOps!.PreviewPurgeBlocksAsync(),
                "/cad/purge_unused_blocks" => await _blockOps!.PurgeUnusedBlocksAsync(body),
                "/cad/run_deep_purge" => await _blockOps!.RunDeepPurgeAsync(),
                "/cad/run_drawing_cleanup" => await _blockOps!.RunDeepDrawingCleanupAsync(body),
                "/cad/rename_block" => await _blockOps!.RenameBlockAsync(body),
                "/cad/batch_rename_blocks" => await _blockOps!.BatchRenameBlocksAsync(body),
                "/cad/export_wblock" => await _blockOps!.ExportWBlockAsync(body),
                "/cad/batch_export_wblocks" => await _blockOps!.BatchExportWBlocksAsync(body),
                "/cad/inspect_external_drawing" => await _blockOps!.InspectExternalDrawingBlocksAsync(body),
                "/cad/replace_blocks" => await _blockOps!.ReplaceBlocksAsync(body),
                "/cad/get_block_previews" => await _previewOps!.GetBlockPreviewsAsync(body),
                "/cad/get_asset_preview" => await _previewOps!.GetAssetPreviewAsync(body),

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

    private static void WriteBannerToEditor(string message)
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

public sealed class PluginCommands
{
    [CommandMethod("KJLBRIDGE")]
    public void ShowBridgeStatus()
    {
        var doc = AcadApp.DocumentManager.MdiActiveDocument;
        if (doc == null) return;
        var snap = PluginEntry.Runtime?.GetSnapshot();
        doc.Editor.WriteMessage(
            $"\n[KJL Pro Bridge .NET] Port={PluginEntry.ActivePort} | Etat={snap?.cad_state ?? "?"} | Dessin={snap?.active_document ?? "Aucun"} | PID={CadHelpers.CurrentProcessId}\n"
        );
    }

#if ACAD2015
    [CommandMethod("KJL_EXEC_CMD", CommandFlags.Modal | CommandFlags.NoHistory)]
    public void ExecuteQueuedCommandWork()
    {
        PluginEntry.Runtime?.DrainCommandContextQueue();
    }
#endif
}
