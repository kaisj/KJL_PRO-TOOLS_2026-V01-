using System.Globalization;
using System.Text.Json;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.DatabaseServices;
using Autodesk.AutoCAD.EditorInput;
using Autodesk.AutoCAD.Geometry;
using AcadApp = Autodesk.AutoCAD.ApplicationServices.Core.Application;

namespace KJLProToolsBridge;

public sealed class CadTakeoffOps
{
    private const string RegAppName = "KJL_TAKEOFF_MLEADER_V1";
    private const string DefaultMLeaderLayer = "KJL_METRE_CALQUES";
    private static readonly JsonSerializerOptions JsonOpts = new() { PropertyNameCaseInsensitive = true };

    private readonly BridgeRuntime _runtime;
    private readonly object _syncLock = new();
    private readonly HashSet<IntPtr> _hookedDatabases = new();
    private readonly Dictionary<IntPtr, WeakReference<Database>> _databases = new();
    // databasePtr -> set of target layer names that currently have linked MLeaders
    private readonly Dictionary<IntPtr, HashSet<string>> _trackedLayers = new();
    // databasePtr -> targetLayer -> set of MLeader handles
    private readonly Dictionary<IntPtr, Dictionary<string, HashSet<string>>> _leadersByLayer = new();
    // databasePtr -> pending layers to recalculate on Idle
    private readonly Dictionary<IntPtr, HashSet<string>> _pendingLayers = new();
    private readonly Dictionary<IntPtr, long> _dueTicks = new();
    private bool _eventsAttached;
    private bool _isUpdating;

    public CadTakeoffOps(BridgeRuntime runtime)
    {
        _runtime = runtime;
    }

    public void AttachEvents()
    {
        if (_eventsAttached) return;
        var documents = AcadApp.DocumentManager;
        documents.DocumentCreated += OnDocumentCreated;
        documents.DocumentActivated += OnDocumentActivated;
        AcadApp.Idle += OnApplicationIdle;
        _eventsAttached = true;

        foreach (Document doc in documents)
            AttachDatabase(doc.Database);
    }

    public void DetachEvents()
    {
        if (!_eventsAttached) return;
        var documents = AcadApp.DocumentManager;
        documents.DocumentCreated -= OnDocumentCreated;
        documents.DocumentActivated -= OnDocumentActivated;
        AcadApp.Idle -= OnApplicationIdle;
        lock (_syncLock)
        {
            foreach (var weakDb in _databases.Values)
            {
                if (!weakDb.TryGetTarget(out var db)) continue;
                db.ObjectAppended -= OnDatabaseObjectChanged;
                db.ObjectModified -= OnDatabaseObjectChanged;
                db.ObjectErased -= OnDatabaseObjectErased;
            }
            _databases.Clear();
            _hookedDatabases.Clear();
            _trackedLayers.Clear();
            _leadersByLayer.Clear();
            _pendingLayers.Clear();
            _dueTicks.Clear();
        }
        _eventsAttached = false;
    }

    public Task<object> GetLayerTakeoffAsync(JsonElement body)
    {
        double unitScale = CadHelpers.GetDouble(body, "unitScale", 1.0);
        if (!CadHelpers.IsFinite(unitScale) || unitScale <= 0) unitScale = 1.0;

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            using var tr = db.TransactionManager.StartTransaction();
            var summaries = ComputeLayerTakeoffs(db, tr, unitScale);
            var linkedLeaders = ReadAllLinkedMLeaders(db, tr);
            tr.Commit();

            RefreshTrackedCache(db, linkedLeaders);

            var leadersByLayer = linkedLeaders
                .GroupBy(l => l.Config.TargetLayer, StringComparer.OrdinalIgnoreCase)
                .ToDictionary(
                    g => g.Key,
                    g => g.Select(x => x.Entity.Handle.ToString()).ToList(),
                    StringComparer.OrdinalIgnoreCase);

            var rows = summaries.Select(s => new
            {
                layer = s.LayerName,
                colorIndex = s.ColorIndex,
                visible = s.Visible,
                isFrozen = s.IsFrozen,
                entityCount = s.EntityCount,
                curveCount = s.CurveCount,
                closedCount = s.ClosedCount,
                hatchCount = s.HatchCount,
                linearLength = s.LinearLength,
                curveArea = s.CurveArea,
                hatchArea = s.HatchArea,
                effectiveArea = s.EffectiveArea,
                linkedLeaders = leadersByLayer.TryGetValue(s.LayerName, out var hs) ? hs : new List<string>()
            }).ToList();

            return new
            {
                success = true,
                layers = rows,
                linkedLeaderCount = linkedLeaders.Count,
                totalLinear = rows.Sum(r => r.linearLength),
                totalArea = rows.Sum(r => r.effectiveArea)
            };
        });
    }

    public Task<object> PlaceTakeoffMLeaderAsync(JsonElement body)
    {
        var targetLayer = CadHelpers.GetString(body, "layerName").Trim();
        if (string.IsNullOrEmpty(targetLayer))
            throw new ApiException(400, "Nom du calque cible manquant.");

        double unitScale = CadHelpers.GetDouble(body, "unitScale", 1.0);
        if (!CadHelpers.IsFinite(unitScale) || unitScale <= 0) unitScale = 1.0;

        int precision = CadHelpers.Clamp(CadHelpers.GetInt(body, "precision", 2), 0, 6);
        bool showLength = CadHelpers.GetBool(body, "showLength", true);
        bool showArea = CadHelpers.GetBool(body, "showArea", true);
        string unitLabelLength = CadHelpers.GetString(body, "unitLabelLength", "ml").Trim();
        string unitLabelArea = CadHelpers.GetString(body, "unitLabelArea", "m²").Trim();
        string areaMode = CadHelpers.GetString(body, "areaMode", "auto").Trim().ToLowerInvariant();
        if (areaMode is not ("auto" or "curves" or "hatch" or "sum")) areaMode = "auto";

        double mleaderScale = CadHelpers.GetDouble(body, "mleaderScale", 2.5);
        if (!CadHelpers.IsFinite(mleaderScale) || mleaderScale <= 0) mleaderScale = 2.5;
        string mleaderLayer = CadHelpers.GetString(body, "mleaderLayer", DefaultMLeaderLayer).Trim();
        if (string.IsNullOrEmpty(mleaderLayer)) mleaderLayer = DefaultMLeaderLayer;
        string mleaderStyle = CadHelpers.GetString(body, "mleaderStyle", "Standard").Trim();
        bool interactive = CadHelpers.GetBool(body, "interactive", true);

        Point3d? explicitArrow = null;
        if (body.TryGetProperty("arrowPoint", out var apEl) && apEl.ValueKind == JsonValueKind.Object)
        {
            explicitArrow = new Point3d(
                CadHelpers.GetDouble(apEl, "x", 0.0),
                CadHelpers.GetDouble(apEl, "y", 0.0),
                CadHelpers.GetDouble(apEl, "z", 0.0));
        }
        Point3d? explicitLanding = null;
        if (body.TryGetProperty("landingPoint", out var lpEl) && lpEl.ValueKind == JsonValueKind.Object)
        {
            explicitLanding = new Point3d(
                CadHelpers.GetDouble(lpEl, "x", 0.0),
                CadHelpers.GetDouble(lpEl, "y", 0.0),
                CadHelpers.GetDouble(lpEl, "z", 0.0));
        }

        var config = new TakeoffLeaderConfig(
            TargetLayer: targetLayer,
            UnitScale: unitScale,
            Precision: precision,
            ShowLength: showLength,
            ShowArea: showArea,
            UnitLabelLength: string.IsNullOrEmpty(unitLabelLength) ? "ml" : unitLabelLength,
            UnitLabelArea: string.IsNullOrEmpty(unitLabelArea) ? "m²" : unitLabelArea,
            AreaMode: areaMode
        );

        if (interactive && !explicitArrow.HasValue)
        {
            return _runtime.ExecuteInCommandContextAsync<object>(doc =>
            {
                var ed = doc.Editor;
                var p1Opts = new PromptPointOptions($"\n[KJL Métré] Point de flèche pour le calque « {targetLayer} » : ")
                {
                    AllowNone = false
                };
                var p1Res = ed.GetPoint(p1Opts);
                if (p1Res.Status != PromptStatus.OK)
                {
                    return new { success = false, cancelled = true, error = "Placement annulé par l'utilisateur." };
                }

                var p2Opts = new PromptPointOptions("\n[KJL Métré] Point de placement du texte MLeader : ")
                {
                    BasePoint = p1Res.Value,
                    UseBasePoint = true,
                    AllowNone = false
                };
                var p2Res = ed.GetPoint(p2Opts);
                if (p2Res.Status != PromptStatus.OK)
                {
                    return new { success = false, cancelled = true, error = "Placement annulé par l'utilisateur." };
                }

                return CreateTakeoffMLeaderCore(doc, config, mleaderScale, mleaderLayer, mleaderStyle, p1Res.Value, p2Res.Value);
            }, bringToFront: true);
        }

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            Point3d arrowPt;
            Point3d landingPt;

            if (explicitArrow.HasValue)
            {
                arrowPt = explicitArrow.Value;
                landingPt = explicitLanding ?? new Point3d(arrowPt.X + 10.0 * mleaderScale, arrowPt.Y + 6.0 * mleaderScale, arrowPt.Z);
            }
            else
            {
                Point3d center = Point3d.Origin;
                try
                {
                    using var view = doc.Editor.GetCurrentView();
                    center = new Point3d(view.CenterPoint.X, view.CenterPoint.Y, 0.0);
                }
                catch { }
                arrowPt = center;
                landingPt = new Point3d(center.X + 10.0 * mleaderScale, center.Y + 6.0 * mleaderScale, 0.0);
            }

            return CreateTakeoffMLeaderCore(doc, config, mleaderScale, mleaderLayer, mleaderStyle, arrowPt, landingPt);
        });
    }

    public Task<object> SyncTakeoffMLeadersAsync(JsonElement body)
    {
        var filterLayer = CadHelpers.GetString(body, "layerName").Trim();
        double? overrideScale = body.TryGetProperty("unitScale", out _) ? CadHelpers.GetDouble(body, "unitScale", 1.0) : null;

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            int updated = 0;
            int unchanged = 0;
            var handles = new List<string>();

            using var tr = db.TransactionManager.StartTransaction();
            var linked = ReadAllLinkedMLeaders(db, tr);
            var cache = new Dictionary<double, Dictionary<string, LayerTakeoffSummary>>();

            foreach (var item in linked)
            {
                if (!string.IsNullOrEmpty(filterLayer)
                    && !item.Config.TargetLayer.Equals(filterLayer, StringComparison.OrdinalIgnoreCase))
                {
                    continue;
                }

                var effectiveConfig = overrideScale.HasValue && overrideScale.Value > 0
                    ? item.Config with { UnitScale = overrideScale.Value }
                    : item.Config;

                if (!cache.TryGetValue(effectiveConfig.UnitScale, out var byLayer))
                {
                    byLayer = ComputeLayerTakeoffs(db, tr, effectiveConfig.UnitScale)
                        .ToDictionary(s => s.LayerName, StringComparer.OrdinalIgnoreCase);
                    cache[effectiveConfig.UnitScale] = byLayer;
                }

                byLayer.TryGetValue(effectiveConfig.TargetLayer, out var summary);
                var newText = FormatTakeoffText(effectiveConfig, summary);

                var currentText = item.Entity.MText?.Contents ?? "";
                if (!string.Equals(currentText, newText, StringComparison.Ordinal)
                    || overrideScale.HasValue)
                {
                    item.Entity.UpgradeOpen();
                    var mt = item.Entity.MText ?? new MText();
                    if (mt.Database == null) mt.SetDatabaseDefaults(db);
                    mt.Contents = newText;
                    item.Entity.MText = mt;
                    if (overrideScale.HasValue)
                        WriteLeaderConfig(item.Entity, effectiveConfig);
                    updated++;
                }
                else
                {
                    unchanged++;
                }
                handles.Add(item.Entity.Handle.ToString());
            }

            RefreshTrackedCache(db, linked);
            tr.Commit();
            doc.Editor.Regen();

            return new
            {
                success = true,
                updated,
                unchanged,
                total = linked.Count,
                handles
            };
        });
    }

    public Task<object> DeleteTakeoffMLeadersAsync(JsonElement body)
    {
        var filterLayer = CadHelpers.GetString(body, "layerName").Trim();

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            int deleted = 0;

            using var tr = db.TransactionManager.StartTransaction();
            var linked = ReadAllLinkedMLeaders(db, tr);
            foreach (var item in linked)
            {
                if (!string.IsNullOrEmpty(filterLayer)
                    && !item.Config.TargetLayer.Equals(filterLayer, StringComparison.OrdinalIgnoreCase))
                {
                    continue;
                }
                item.Entity.UpgradeOpen();
                item.Entity.Erase();
                deleted++;
            }
            var remaining = ReadAllLinkedMLeaders(db, tr);
            RefreshTrackedCache(db, remaining);
            tr.Commit();
            doc.Editor.Regen();

            return new { success = true, deleted };
        });
    }

    private object CreateTakeoffMLeaderCore(
        Document doc,
        TakeoffLeaderConfig config,
        double mleaderScale,
        string mleaderLayer,
        string mleaderStyle,
        Point3d arrowPt,
        Point3d landingPt)
    {
        var db = doc.Database;
        using var tr = db.TransactionManager.StartTransaction();
        EnsureRegApp(db, tr);
        var layerId = EnsureLayer(db, tr, mleaderLayer);

        var summary = ComputeLayerTakeoffs(db, tr, config.UnitScale)
            .FirstOrDefault(s => s.LayerName.Equals(config.TargetLayer, StringComparison.OrdinalIgnoreCase));

        ObjectId styleId = db.MLeaderstyle;
        if (!string.IsNullOrEmpty(mleaderStyle) && !mleaderStyle.Equals("Standard", StringComparison.OrdinalIgnoreCase))
        {
            var dict = (DBDictionary)tr.GetObject(db.MLeaderStyleDictionaryId, OpenMode.ForRead);
            if (dict.Contains(mleaderStyle))
                styleId = dict.GetAt(mleaderStyle);
        }

        var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
        var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForWrite);

        var formattedText = FormatTakeoffText(config, summary);
        var ml = new MLeader();
        ml.SetDatabaseDefaults(db);
        ml.MLeaderStyle = styleId;
        ml.LayerId = layerId;
        ml.Scale = mleaderScale;
        ml.ContentType = ContentType.MTextContent;

        var mt = new MText();
        mt.SetDatabaseDefaults(db);
        mt.Contents = formattedText;
        ml.MText = mt;

        int leaderIdx = ml.AddLeader();
        int lineIdx = ml.AddLeaderLine(leaderIdx);
        ml.AddFirstVertex(lineIdx, arrowPt);
        ml.AddLastVertex(lineIdx, landingPt);

        ms.AppendEntity(ml);
        tr.AddNewlyCreatedDBObject(ml, true);
        WriteLeaderConfig(ml, config);

        var handle = ml.Handle.ToString();
        var allLinked = ReadAllLinkedMLeaders(db, tr);
        RefreshTrackedCache(db, allLinked);
        tr.Commit();
        doc.Editor.Regen();

        return new
        {
            success = true,
            handle,
            layerName = config.TargetLayer,
            text = formattedText,
            linearLength = summary?.LinearLength ?? 0.0,
            effectiveArea = summary?.EffectiveArea ?? 0.0,
            arrowPoint = new { x = arrowPt.X, y = arrowPt.Y, z = arrowPt.Z },
            landingPoint = new { x = landingPt.X, y = landingPt.Y, z = landingPt.Z }
        };
    }

    private static List<LayerTakeoffSummary> ComputeLayerTakeoffs(Database db, Transaction tr, double unitScale)
    {
        var map = new Dictionary<string, LayerAccumulator>(StringComparer.OrdinalIgnoreCase);

        var lt = (LayerTable)tr.GetObject(db.LayerTableId, OpenMode.ForRead);
        foreach (ObjectId lId in lt)
        {
            if (tr.GetObject(lId, OpenMode.ForRead) is not LayerTableRecord ltr) continue;
            map[ltr.Name] = new LayerAccumulator(
                ltr.Name,
                ltr.Color.ColorIndex,
                !ltr.IsOff,
                ltr.IsFrozen
            );
        }

        var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
        var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForRead);

        foreach (ObjectId entId in ms)
        {
            if (tr.GetObject(entId, OpenMode.ForRead) is not Entity ent) continue;
            // Skip our own takeoff annotation layer MLeaders to avoid noise, though MLeaders aren't Curves anyway
            var layerName = string.IsNullOrEmpty(ent.Layer) ? "0" : ent.Layer;
            if (!map.TryGetValue(layerName, out var acc))
            {
                acc = new LayerAccumulator(layerName, 7, true, false);
                map[layerName] = acc;
            }

            if (ent is Curve curve)
            {
                acc.EntityCount++;
                acc.CurveCount++;

                double len = 0.0;
                try
                {
                    len = Math.Abs(curve.GetDistanceAtParameter(curve.EndParam) - curve.GetDistanceAtParameter(curve.StartParam));
                }
                catch
                {
                    len = 0.0;
                }
                if (CadHelpers.IsFinite(len) && len > 0)
                    acc.LinearLength += len * unitScale;

                bool isClosedCurve = curve.Closed
                    || curve is Circle
                    || (curve is Ellipse ell && ell.Closed);

                if (isClosedCurve)
                {
                    acc.ClosedCount++;
                    try
                    {
                        double a = Math.Abs(curve.Area);
                        if (CadHelpers.IsFinite(a) && a > 0)
                            acc.CurveArea += a * unitScale * unitScale;
                    }
                    catch
                    {
                        // Non-planar or self-intersecting curve
                    }
                }
            }
            else if (ent is Hatch hatch)
            {
                acc.EntityCount++;
                acc.HatchCount++;
                try
                {
                    double a = Math.Abs(hatch.Area);
                    if (CadHelpers.IsFinite(a) && a > 0)
                        acc.HatchArea += a * unitScale * unitScale;
                }
                catch
                {
                    // Boundary unresolved
                }
            }
        }

        return map.Values
            .Where(v => v.EntityCount > 0 || v.CurveCount > 0 || v.HatchCount > 0)
            .Select(v => new LayerTakeoffSummary(
                v.LayerName,
                v.ColorIndex,
                v.Visible,
                v.IsFrozen,
                v.EntityCount,
                v.CurveCount,
                v.ClosedCount,
                v.HatchCount,
                v.LinearLength,
                v.CurveArea,
                v.HatchArea,
                v.CurveArea > 0 ? v.CurveArea : v.HatchArea
            ))
            .OrderByDescending(s => s.LinearLength + s.EffectiveArea)
            .ThenBy(s => s.LayerName, StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    private static string FormatTakeoffText(TakeoffLeaderConfig cfg, LayerTakeoffSummary? summary)
    {
        var inv = CultureInfo.InvariantCulture;
        double len = summary?.LinearLength ?? 0.0;
        double area = cfg.AreaMode switch
        {
            "curves" => summary?.CurveArea ?? 0.0,
            "hatch" => summary?.HatchArea ?? 0.0,
            "sum" => (summary?.CurveArea ?? 0.0) + (summary?.HatchArea ?? 0.0),
            _ => (summary?.CurveArea ?? 0.0) > 0 ? summary!.CurveArea : (summary?.HatchArea ?? 0.0)
        };

        var lines = new List<string> { $"CALQUE : {cfg.TargetLayer}" };
        if (cfg.ShowLength)
            lines.Add($"Linéaire : {len.ToString($"F{cfg.Precision}", inv)} {cfg.UnitLabelLength}");
        if (cfg.ShowArea)
            lines.Add($"Surface : {area.ToString($"F{cfg.Precision}", inv)} {cfg.UnitLabelArea}");
        return string.Join("\\P", lines);
    }

    private void OnDocumentCreated(object? sender, DocumentCollectionEventArgs e)
    {
        if (e.Document != null) AttachDatabase(e.Document.Database);
    }

    private void OnDocumentActivated(object? sender, DocumentCollectionEventArgs e)
    {
        if (e.Document != null) AttachDatabase(e.Document.Database);
    }

    private void AttachDatabase(Database db)
    {
        if (db == null) return;
        var key = db.UnmanagedObject;
        lock (_syncLock)
        {
            if (_hookedDatabases.Add(key))
            {
                _databases[key] = new WeakReference<Database>(db);
                db.ObjectAppended += OnDatabaseObjectChanged;
                db.ObjectModified += OnDatabaseObjectChanged;
                db.ObjectErased += OnDatabaseObjectErased;
            }
            if (_trackedLayers.ContainsKey(key)) return;
        }

        try
        {
            using var tr = db.TransactionManager.StartTransaction();
            var linked = ReadAllLinkedMLeaders(db, tr);
            RefreshTrackedCache(db, linked);
            tr.Commit();
        }
        catch
        {
            // Ignore startup scan issues
        }
    }

    private void OnDatabaseObjectChanged(object sender, ObjectEventArgs e)
    {
        if (sender is not Database db || e.DBObject is not Entity ent) return;
        if (ent is not Curve && ent is not Hatch) return;
        QueueLayerUpdate(db, ent.Layer);
    }

    private void OnDatabaseObjectErased(object sender, ObjectErasedEventArgs e)
    {
        if (sender is not Database db || e.DBObject is not Entity ent) return;
        if (ent is MLeader ml && ReadLeaderConfig(ml) is { } cfg)
        {
            // Update tracked leader cache on next idle or removal
            lock (_syncLock)
            {
                var key = db.UnmanagedObject;
                if (_leadersByLayer.TryGetValue(key, out var map)
                    && map.TryGetValue(cfg.TargetLayer, out var set))
                {
                    if (e.Erased) set.Remove(ml.Handle.ToString());
                    else set.Add(ml.Handle.ToString());
                    if (set.Count == 0)
                    {
                        map.Remove(cfg.TargetLayer);
                        if (_trackedLayers.TryGetValue(key, out var layers))
                            layers.Remove(cfg.TargetLayer);
                    }
                }
            }
            return;
        }
        if (ent is Curve || ent is Hatch)
            QueueLayerUpdate(db, ent.Layer);
    }

    private void QueueLayerUpdate(Database db, string layerName)
    {
        if (string.IsNullOrWhiteSpace(layerName)) return;
        var key = db.UnmanagedObject;
        lock (_syncLock)
        {
            if (!_trackedLayers.TryGetValue(key, out var tracked) || !tracked.Contains(layerName))
                return;
            if (!_pendingLayers.TryGetValue(key, out var pending))
            {
                pending = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                _pendingLayers[key] = pending;
            }
            pending.Add(layerName);
            _dueTicks[key] = CadHelpers.GetTickCount64() + 180;
        }
    }

    private void OnApplicationIdle(object? sender, EventArgs e)
    {
        if (_runtime.IsBusyOrSaving) return;

        List<(IntPtr key, string[] layers)> ready;
        lock (_syncLock)
        {
            if (_isUpdating) return;
            var now = CadHelpers.GetTickCount64();
            ready = _pendingLayers
                .Where(kv => _dueTicks.TryGetValue(kv.Key, out var due) && due <= now)
                .Select(kv => (kv.Key, kv.Value.ToArray()))
                .ToList();
            foreach (var item in ready)
            {
                _pendingLayers.Remove(item.key);
                _dueTicks.Remove(item.key);
            }
            if (ready.Count == 0) return;
            _isUpdating = true;
        }

        try
        {
            foreach (var item in ready)
                ProcessLayerSync(item.key, item.layers);
        }
        finally
        {
            lock (_syncLock) _isUpdating = false;
        }
    }

    private void ProcessLayerSync(IntPtr dbKey, string[] layers)
    {
        Database? db = null;
        lock (_syncLock)
        {
            if (_databases.TryGetValue(dbKey, out var weak))
                weak.TryGetTarget(out db);
        }
        if (db == null) return;

        Document? doc = null;
        foreach (Document cand in AcadApp.DocumentManager)
        {
            if (cand.Database.UnmanagedObject == dbKey)
            {
                doc = cand;
                break;
            }
        }
        if (doc == null) return;

        try
        {
            var layerSet = new HashSet<string>(layers, StringComparer.OrdinalIgnoreCase);
            int updatedCount = 0;

            using (doc.LockDocument())
            using (var tr = db.TransactionManager.StartTransaction())
            {
                var linked = ReadAllLinkedMLeaders(db, tr);
                var cache = new Dictionary<double, Dictionary<string, LayerTakeoffSummary>>();

                foreach (var item in linked)
                {
                    if (!layerSet.Contains(item.Config.TargetLayer)) continue;
                    if (!cache.TryGetValue(item.Config.UnitScale, out var byLayer))
                    {
                        byLayer = ComputeLayerTakeoffs(db, tr, item.Config.UnitScale)
                            .ToDictionary(s => s.LayerName, StringComparer.OrdinalIgnoreCase);
                        cache[item.Config.UnitScale] = byLayer;
                    }
                    byLayer.TryGetValue(item.Config.TargetLayer, out var summary);
                    var nextText = FormatTakeoffText(item.Config, summary);
                    var currText = item.Entity.MText?.Contents ?? "";
                    if (!string.Equals(currText, nextText, StringComparison.Ordinal))
                    {
                        item.Entity.UpgradeOpen();
                        var mt = item.Entity.MText ?? new MText();
                        if (mt.Database == null) mt.SetDatabaseDefaults(db);
                        mt.Contents = nextText;
                        item.Entity.MText = mt;
                        updatedCount++;
                    }
                }
                RefreshTrackedCache(db, linked);
                tr.Commit();
            }

            if (updatedCount > 0)
                doc.Editor.Regen();
        }
        catch
        {
            // Keep AutoCAD idle loop resilient
        }
    }

    private void RefreshTrackedCache(Database db, List<LinkedLeaderItem> linked)
    {
        var layers = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var byLayer = new Dictionary<string, HashSet<string>>(StringComparer.OrdinalIgnoreCase);
        foreach (var item in linked)
        {
            layers.Add(item.Config.TargetLayer);
            if (!byLayer.TryGetValue(item.Config.TargetLayer, out var set))
            {
                set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                byLayer[item.Config.TargetLayer] = set;
            }
            set.Add(item.Entity.Handle.ToString());
        }

        lock (_syncLock)
        {
            var key = db.UnmanagedObject;
            _trackedLayers[key] = layers;
            _leadersByLayer[key] = byLayer;
        }
    }

    private static List<LinkedLeaderItem> ReadAllLinkedMLeaders(Database db, Transaction tr)
    {
        var results = new List<LinkedLeaderItem>();
        foreach (var layoutId in CadHelpers.GetAllLayoutBlockIds(db, tr))
        {
            var layout = (BlockTableRecord)tr.GetObject(layoutId, OpenMode.ForRead);
            foreach (ObjectId entId in layout)
            {
                if (tr.GetObject(entId, OpenMode.ForRead) is not MLeader ml) continue;
                var cfg = ReadLeaderConfig(ml);
                if (cfg != null)
                    results.Add(new LinkedLeaderItem(ml, cfg));
            }
        }
        return results;
    }

    private static TakeoffLeaderConfig? ReadLeaderConfig(DBObject entity)
    {
        using var buffer = entity.GetXDataForApplication(RegAppName);
        var values = buffer?.AsArray();
        if (values == null || values.Length < 2) return null;
        var sb = new System.Text.StringBuilder();
        for (int i = 1; i < values.Length; i++)
        {
            var chunk = Convert.ToString(values[i].Value, CultureInfo.InvariantCulture);
            if (!string.IsNullOrEmpty(chunk)) sb.Append(chunk);
        }
        var json = sb.ToString();
        if (string.IsNullOrWhiteSpace(json)) return null;
        try
        {
            return JsonSerializer.Deserialize<TakeoffLeaderConfig>(json, JsonOpts);
        }
        catch
        {
            return null;
        }
    }

    private static void WriteLeaderConfig(MLeader ml, TakeoffLeaderConfig config)
    {
        var json = JsonSerializer.Serialize(config);
        var tvs = new List<TypedValue>
        {
            new((int)DxfCode.ExtendedDataRegAppName, RegAppName)
        };
        for (int offset = 0; offset < json.Length; offset += 200)
        {
            int len = Math.Min(200, json.Length - offset);
            tvs.Add(new TypedValue((int)DxfCode.ExtendedDataAsciiString, json.Substring(offset, len)));
        }
        using var data = new ResultBuffer(tvs.ToArray());
        ml.XData = data;
    }

    private static void EnsureRegApp(Database db, Transaction tr)
    {
        var table = (RegAppTable)tr.GetObject(db.RegAppTableId, OpenMode.ForRead);
        if (table.Has(RegAppName)) return;
        table.UpgradeOpen();
        var rec = new RegAppTableRecord { Name = RegAppName };
        table.Add(rec);
        tr.AddNewlyCreatedDBObject(rec, true);
    }

    private static ObjectId EnsureLayer(Database db, Transaction tr, string layerName)
    {
        if (string.IsNullOrWhiteSpace(layerName)) return db.Clayer;
        var lt = (LayerTable)tr.GetObject(db.LayerTableId, OpenMode.ForRead);
        if (lt.Has(layerName)) return lt[layerName];
        lt.UpgradeOpen();
        var rec = new LayerTableRecord { Name = layerName, IsPlottable = true };
        var id = lt.Add(rec);
        tr.AddNewlyCreatedDBObject(rec, true);
        return id;
    }

    private sealed class LayerAccumulator
    {
        public string LayerName { get; }
        public short ColorIndex { get; }
        public bool Visible { get; }
        public bool IsFrozen { get; }
        public int EntityCount { get; set; }
        public int CurveCount { get; set; }
        public int ClosedCount { get; set; }
        public int HatchCount { get; set; }
        public double LinearLength { get; set; }
        public double CurveArea { get; set; }
        public double HatchArea { get; set; }

        public LayerAccumulator(string layerName, short colorIndex, bool visible, bool isFrozen)
        {
            LayerName = layerName;
            ColorIndex = colorIndex;
            Visible = visible;
            IsFrozen = isFrozen;
        }
    }

    private sealed record LayerTakeoffSummary(
        string LayerName,
        short ColorIndex,
        bool Visible,
        bool IsFrozen,
        int EntityCount,
        int CurveCount,
        int ClosedCount,
        int HatchCount,
        double LinearLength,
        double CurveArea,
        double HatchArea,
        double EffectiveArea);

    private sealed record TakeoffLeaderConfig(
        string TargetLayer,
        double UnitScale,
        int Precision,
        bool ShowLength,
        bool ShowArea,
        string UnitLabelLength,
        string UnitLabelArea,
        string AreaMode);

    private sealed record LinkedLeaderItem(MLeader Entity, TakeoffLeaderConfig Config);
}
