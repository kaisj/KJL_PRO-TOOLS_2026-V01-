using System.IO;
using System.Globalization;
using System.Text.Json;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.Colors;
using Autodesk.AutoCAD.DatabaseServices;
using Autodesk.AutoCAD.EditorInput;
using Autodesk.AutoCAD.Geometry;
using AcadApp = Autodesk.AutoCAD.ApplicationServices.Core.Application;

namespace KJLProToolsBridge;

public sealed class CadBlockOps
{
    private readonly BridgeRuntime _runtime;
    private readonly object _scanLock = new();
    private List<object>? _lastDefinitionsResult;
    private int _scanProcessed;
    private int _scanTotal;
    private bool _scanRunning;

    public CadBlockOps(BridgeRuntime runtime)
    {
        _runtime = runtime;
    }

    public object GetScanStatus() => new
    {
        running = _scanRunning,
        processed = _scanProcessed,
        total = _scanTotal,
        elapsed_ms = 0,
        last_error = (string?)null
    };

    public object GetDefinitionsStatus() => new
    {
        running = _scanRunning,
        phase = _scanRunning ? "définitions" : "",
        processed = _scanProcessed,
        total = _scanTotal,
        elapsed_ms = 0,
        last_error = (string?)null
    };

    public object GetDefinitionsResult()
    {
        lock (_scanLock)
        {
            if (_scanRunning) throw new ApiException(409, "Le scan des définitions est toujours en cours.");
            if (_lastDefinitionsResult == null) throw new ApiException(404, "Aucun résultat de scan n'est disponible.");
            return new { blocks = _lastDefinitionsResult };
        }
    }

    public async Task<object> ScanBlocksAsync(JsonElement body)
    {
        bool includeXrefs = CadHelpers.GetBool(body, "includeXrefs", false);

        return await _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            var counts = new Dictionary<string, int>(StringComparer.Ordinal);
            var displayNames = new Dictionary<string, string>(StringComparer.Ordinal);
            var isDynamic = new Dictionary<string, bool>(StringComparer.Ordinal);
            var isXrefMap = new Dictionary<string, bool>(StringComparer.Ordinal);
            var isXrefContentMap = new Dictionary<string, bool>(StringComparer.Ordinal);
            var xrefNameMap = new Dictionary<string, string>(StringComparer.Ordinal);

            _scanRunning = true;
            _scanProcessed = 0;
            _scanTotal = 0;

            try
            {
                using var tr = db.TransactionManager.StartTransaction();
                foreach (var layoutBtrId in CadHelpers.GetAllLayoutBlockIds(db, tr))
                {
                    var layoutBtr = (BlockTableRecord)tr.GetObject(layoutBtrId, OpenMode.ForRead);
                    foreach (ObjectId entId in layoutBtr)
                    {
                        if (tr.GetObject(entId, OpenMode.ForRead) is not BlockReference br) continue;
                        var effName = CadHelpers.GetEffectiveBlockName(br, tr, out var rawName);
                        if (string.IsNullOrEmpty(effName) || effName.StartsWith('*')) continue;

                        counts[effName] = counts.GetValueOrDefault(effName) + 1;
                        displayNames.TryAdd(effName, effName);
                        bool dyn = rawName.StartsWith("*U", StringComparison.Ordinal) || br.IsDynamicBlock;
                        if (dyn || !isDynamic.ContainsKey(effName))
                            isDynamic[effName] = dyn;
                        if (!isXrefMap.ContainsKey(effName))
                        {
                            bool xref = false;
                            if (!br.BlockTableRecord.IsNull &&
                                tr.GetObject(br.BlockTableRecord, OpenMode.ForRead) is BlockTableRecord defBtr)
                            {
                                xref = defBtr.IsFromExternalReference || defBtr.IsFromOverlayReference;
                            }
                            isXrefMap[effName] = xref;
                            isXrefContentMap[effName] = false;
                            if (xref)
                                xrefNameMap[effName] = effName;
                        }
                        _scanProcessed++;
                    }
                }

                if (includeXrefs)
                {
                    var placements = CadHelpers.CollectXrefPlacements(db, tr);
                    foreach (var placement in placements)
                    {
                        try
                        {
                            using var xTr = placement.XrefDatabase.TransactionManager.StartTransaction();
                            if (xTr.GetObject(placement.XrefDatabase.BlockTableId, OpenMode.ForRead) is BlockTable xBt
                                && xBt.Has(BlockTableRecord.ModelSpace)
                                && xTr.GetObject(xBt[BlockTableRecord.ModelSpace], OpenMode.ForRead) is BlockTableRecord xMs)
                            {
                                foreach (ObjectId xEntId in xMs)
                                {
                                    if (xTr.GetObject(xEntId, OpenMode.ForRead) is not BlockReference xBr || xBr.IsErased)
                                        continue;
                                    if (!xBr.BlockTableRecord.IsNull
                                        && xTr.GetObject(xBr.BlockTableRecord, OpenMode.ForRead) is BlockTableRecord xDefBtr
                                        && xDefBtr.IsFromExternalReference)
                                    {
                                        continue;
                                    }

                                    var effName = CadHelpers.GetEffectiveBlockName(xBr, xTr, out var rawName);
                                    if (string.IsNullOrEmpty(effName) || effName.StartsWith('*')) continue;

                                    string key = CadHelpers.MakeXrefBlockKey(placement.XrefChainDisplay, effName);
                                    counts[key] = counts.GetValueOrDefault(key) + 1;
                                    displayNames.TryAdd(key, effName);
                                    bool dyn = rawName.StartsWith("*U", StringComparison.Ordinal) || xBr.IsDynamicBlock;
                                    if (dyn || !isDynamic.ContainsKey(key))
                                        isDynamic[key] = dyn;
                                    isXrefMap[key] = true;
                                    isXrefContentMap[key] = true;
                                    xrefNameMap[key] = placement.XrefChainDisplay;
                                    _scanProcessed++;
                                }
                            }
                            xTr.Commit();
                        }
                        catch
                        {
                            // Skip unloaded/unreadable XRef
                        }
                    }
                }

                _scanTotal = _scanProcessed;
                tr.Commit();
            }
            finally
            {
                _scanRunning = false;
            }

            return counts.OrderBy(kv => kv.Key, StringComparer.Ordinal)
                .Select(kv => new
                {
                    name = kv.Key,
                    displayName = displayNames.GetValueOrDefault(kv.Key, kv.Key),
                    count = kv.Value,
                    type = isDynamic.GetValueOrDefault(kv.Key) ? "Dynamic" : "Static",
                    isXref = isXrefMap.GetValueOrDefault(kv.Key),
                    isXrefContent = isXrefContentMap.GetValueOrDefault(kv.Key),
                    xrefName = xrefNameMap.GetValueOrDefault(kv.Key)
                })
                .ToList();
        });
    }

    public async Task<object> ScanBlockDefinitionsAsync(JsonElement body)
    {
        bool includeXrefs = CadHelpers.GetBool(body, "includeXrefs", false);

        var result = await _runtime.InvokeOnCadThreadAsync<List<object>>(doc =>
        {
            var db = doc.Database;
            var refCounts = new Dictionary<string, int>(StringComparer.Ordinal);

            _scanRunning = true;
            _scanProcessed = 0;
            _scanTotal = 0;

            try
            {
                using var tr = db.TransactionManager.StartTransaction();
                foreach (var layoutBtrId in CadHelpers.GetAllLayoutBlockIds(db, tr))
                {
                    var layoutBtr = (BlockTableRecord)tr.GetObject(layoutBtrId, OpenMode.ForRead);
                    foreach (ObjectId entId in layoutBtr)
                    {
                        if (tr.GetObject(entId, OpenMode.ForRead) is not BlockReference br) continue;
                        var effName = CadHelpers.GetEffectiveBlockName(br, tr, out _);
                        if (!string.IsNullOrEmpty(effName) && !effName.StartsWith('*'))
                            refCounts[effName] = refCounts.GetValueOrDefault(effName) + 1;
                    }
                }

                var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
                var blocks = new List<object>();
                foreach (ObjectId btrId in bt)
                {
                    if (tr.GetObject(btrId, OpenMode.ForRead) is not BlockTableRecord btr) continue;
                    var name = btr.Name ?? "";
                    if (name.StartsWith('*') || btr.IsDependent) continue;

                    int cnt = refCounts.GetValueOrDefault(name);
                    bool xref = btr.IsFromExternalReference;
                    blocks.Add(new
                    {
                        name,
                        displayName = name,
                        type = btr.IsDynamicBlock ? "Dynamic" : "Static",
                        count = cnt,
                        isUsed = cnt > 0,
                        isXRef = xref,
                        isXrefContent = false,
                        xrefName = xref ? name : (string?)null,
                        path = xref ? (btr.PathName ?? "") : "Internal"
                    });
                    _scanProcessed++;
                }

                if (includeXrefs)
                {
                    var placements = CadHelpers.CollectXrefPlacements(db, tr);
                    var xrefCounts = new Dictionary<string, int>(StringComparer.Ordinal);
                    var xrefDefs = new Dictionary<string, (string displayName, string type, string xrefName, string path)>(StringComparer.Ordinal);

                    foreach (var placement in placements)
                    {
                        try
                        {
                            using var xTr = placement.XrefDatabase.TransactionManager.StartTransaction();
                            var xBt = (BlockTable)xTr.GetObject(placement.XrefDatabase.BlockTableId, OpenMode.ForRead);
                            if (xBt.Has(BlockTableRecord.ModelSpace)
                                && xTr.GetObject(xBt[BlockTableRecord.ModelSpace], OpenMode.ForRead) is BlockTableRecord xMs)
                            {
                                foreach (ObjectId xEntId in xMs)
                                {
                                    if (xTr.GetObject(xEntId, OpenMode.ForRead) is not BlockReference xBr || xBr.IsErased)
                                        continue;
                                    if (!xBr.BlockTableRecord.IsNull
                                        && xTr.GetObject(xBr.BlockTableRecord, OpenMode.ForRead) is BlockTableRecord xDefBtr
                                        && xDefBtr.IsFromExternalReference)
                                    {
                                        continue;
                                    }

                                    var effName = CadHelpers.GetEffectiveBlockName(xBr, xTr, out _);
                                    if (string.IsNullOrEmpty(effName) || effName.StartsWith('*')) continue;

                                    string key = CadHelpers.MakeXrefBlockKey(placement.XrefChainDisplay, effName);
                                    xrefCounts[key] = xrefCounts.GetValueOrDefault(key) + 1;
                                }
                            }

                            foreach (ObjectId xBtrId in xBt)
                            {
                                if (xTr.GetObject(xBtrId, OpenMode.ForRead) is not BlockTableRecord xBtr) continue;
                                var innerName = xBtr.Name ?? "";
                                if (xBtr.IsLayout || innerName.StartsWith('*') || xBtr.IsDependent || xBtr.IsFromExternalReference)
                                    continue;

                                string key = CadHelpers.MakeXrefBlockKey(placement.XrefChainDisplay, innerName);
                                if (!xrefDefs.ContainsKey(key))
                                {
                                    xrefDefs[key] = (
                                        innerName,
                                        xBtr.IsDynamicBlock ? "Dynamic" : "Static",
                                        placement.XrefChainDisplay,
                                        string.IsNullOrWhiteSpace(placement.XrefPath) ? $"XRef:{placement.XrefChainDisplay}" : placement.XrefPath);
                                }
                            }

                            xTr.Commit();
                        }
                        catch
                        {
                            // Skip unreadable XRef database
                        }
                    }

                    foreach (var kv in xrefDefs.OrderBy(item => item.Key, StringComparer.Ordinal))
                    {
                        int cnt = xrefCounts.GetValueOrDefault(kv.Key);
                        blocks.Add(new
                        {
                            name = kv.Key,
                            displayName = kv.Value.displayName,
                            type = kv.Value.type,
                            count = cnt,
                            isUsed = cnt > 0,
                            isXRef = true,
                            isXrefContent = true,
                            xrefName = kv.Value.xrefName,
                            path = kv.Value.path
                        });
                        _scanProcessed++;
                    }
                }

                _scanTotal = blocks.Count;
                tr.Commit();
                return blocks;
            }
            finally
            {
                _scanRunning = false;
            }
        });

        lock (_scanLock)
        {
            _lastDefinitionsResult = result;
        }
        return result;
    }

    public Task<object> RunBlockCountSelectionAsync()
    {
        return _runtime.ExecuteInCommandContextAsync<object>(doc =>
        {
            var ed = doc.Editor;
            ObjectId[] selectedIds = CadHelpers.EmptyArray<ObjectId>();

            var implied = ed.SelectImplied();
            if (implied.Status == PromptStatus.OK && implied.Value != null && implied.Value.Count > 0)
            {
                selectedIds = implied.Value.GetObjectIds()
                    .Where(id => string.Equals(id.ObjectClass?.DxfName, "INSERT", StringComparison.OrdinalIgnoreCase))
                    .ToArray();
            }

            if (selectedIds.Length == 0)
            {
                CadHelpers.BringAutoCADToFrontMaximized();
                var options = new PromptSelectionOptions
                {
                    MessageForAdding = "\n[KJL Pro] Sélectionnez les blocs à compter : "
                };
                var filter = new SelectionFilter(new[]
                {
                    new TypedValue((int)DxfCode.Start, "INSERT")
                });
                var res = ed.GetSelection(options, filter);
                if (res.Status != PromptStatus.OK || res.Value == null || res.Value.Count == 0)
                    throw new ApiException(400, "Sélection AutoCAD annulée ou vide.");

                selectedIds = res.Value.GetObjectIds();
            }

            var counts = new Dictionary<string, int>(StringComparer.Ordinal);
            var isDynamic = new Dictionary<string, bool>(StringComparer.Ordinal);

            using var tr = doc.Database.TransactionManager.StartTransaction();
            foreach (var objId in selectedIds)
            {
                if (tr.GetObject(objId, OpenMode.ForRead) is not BlockReference br) continue;
                var name = CadHelpers.GetEffectiveBlockName(br, tr, out _);
                if (string.IsNullOrEmpty(name)) continue;

                counts[name] = counts.GetValueOrDefault(name) + 1;
                if (!isDynamic.ContainsKey(name))
                    isDynamic[name] = br.IsDynamicBlock;
            }
            tr.Commit();

            if (counts.Count == 0)
                throw new ApiException(404, "Aucun bloc sélectionné dans AutoCAD.");

            return counts.OrderBy(kv => kv.Key, StringComparer.Ordinal)
                .Select(kv => new
                {
                    name = kv.Key,
                    count = kv.Value,
                    type = isDynamic.GetValueOrDefault(kv.Key) ? "Dynamic" : "Static"
                })
                .ToList();
        }, timeoutMs: 180000);
    }

    public Task<object> GetBlockInsertionPointsAsync(JsonElement body)
    {
        bool includeXrefs = CadHelpers.GetBool(body, "includeXrefs", false);
        bool allInstances = CadHelpers.GetBool(body, "allInstances", false);

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            if (allInstances)
            {
                var instances = new List<object>();
                using var instancesTr = db.TransactionManager.StartTransaction();
                foreach (var layoutBtrId in CadHelpers.GetAllLayoutBlockIds(db, instancesTr))
                {
                    var layoutBtr = (BlockTableRecord)instancesTr.GetObject(layoutBtrId, OpenMode.ForRead);
                    foreach (ObjectId entId in layoutBtr)
                    {
                        if (instancesTr.GetObject(entId, OpenMode.ForRead) is not BlockReference br || br.IsErased) continue;
                        var name = CadHelpers.GetEffectiveBlockName(br, instancesTr, out _);
                        if (string.IsNullOrEmpty(name)) continue;
                        var position = br.Position;
                        var layer = instancesTr.GetObject(br.LayerId, OpenMode.ForRead) as LayerTableRecord;
                        instances.Add(new
                        {
                            handle = br.Handle.ToString(),
                            name,
                            blockName = name,
                            layer = layer?.Name ?? string.Empty,
                            type = br.IsDynamicBlock ? "Dynamic" : "Static",
                            isXRef = false,
                            x = position.X,
                            y = position.Y,
                            z = position.Z
                        });
                    }
                }

                if (includeXrefs)
                {
                    var placements = CadHelpers.CollectXrefPlacements(db, instancesTr);
                    foreach (var placement in placements)
                    {
                        try
                        {
                            using var xTr = placement.XrefDatabase.TransactionManager.StartTransaction();
                            if (xTr.GetObject(placement.XrefDatabase.BlockTableId, OpenMode.ForRead) is BlockTable xBt
                                && xBt.Has(BlockTableRecord.ModelSpace)
                                && xTr.GetObject(xBt[BlockTableRecord.ModelSpace], OpenMode.ForRead) is BlockTableRecord xMs)
                            {
                                foreach (ObjectId xEntId in xMs)
                                {
                                    if (xTr.GetObject(xEntId, OpenMode.ForRead) is not BlockReference xBr || xBr.IsErased)
                                        continue;
                                    if (!xBr.BlockTableRecord.IsNull
                                        && xTr.GetObject(xBr.BlockTableRecord, OpenMode.ForRead) is BlockTableRecord xDefBtr
                                        && xDefBtr.IsFromExternalReference)
                                    {
                                        continue;
                                    }

                                    var innerName = CadHelpers.GetEffectiveBlockName(xBr, xTr, out _);
                                    if (string.IsNullOrEmpty(innerName)) continue;

                                    string key = CadHelpers.MakeXrefBlockKey(placement.XrefChainDisplay, innerName);
                                    var worldPos = xBr.Position.TransformBy(placement.WorldTransform);
                                    instances.Add(new
                                    {
                                        handle = xBr.Handle.ToString(),
                                        name = key,
                                        displayName = innerName,
                                        blockName = key,
                                        layer = xBr.Layer ?? string.Empty,
                                        type = xBr.IsDynamicBlock ? "Dynamic" : "Static",
                                        isXRef = true,
                                        x = worldPos.X,
                                        y = worldPos.Y,
                                        z = worldPos.Z
                                    });
                                }
                            }
                            xTr.Commit();
                        }
                        catch
                        {
                            // Ignore unreadable XRef
                        }
                    }
                }

                instancesTr.Commit();
                return instances;
            }

            var points = new Dictionary<string, object>(StringComparer.Ordinal);

            using var tr = db.TransactionManager.StartTransaction();
            foreach (var layoutBtrId in CadHelpers.GetAllLayoutBlockIds(db, tr))
            {
                var layoutBtr = (BlockTableRecord)tr.GetObject(layoutBtrId, OpenMode.ForRead);
                foreach (ObjectId entId in layoutBtr)
                {
                    if (tr.GetObject(entId, OpenMode.ForRead) is not BlockReference br) continue;
                    var name = CadHelpers.GetEffectiveBlockName(br, tr, out _);
                    if (string.IsNullOrEmpty(name) || points.ContainsKey(name)) continue;

                    points[name] = new
                    {
                        x = br.Position.X,
                        y = br.Position.Y,
                        z = br.Position.Z
                    };
                }
            }

            if (includeXrefs)
            {
                var placements = CadHelpers.CollectXrefPlacements(db, tr);
                foreach (var placement in placements)
                {
                    try
                    {
                        using var xTr = placement.XrefDatabase.TransactionManager.StartTransaction();
                        if (xTr.GetObject(placement.XrefDatabase.BlockTableId, OpenMode.ForRead) is BlockTable xBt
                            && xBt.Has(BlockTableRecord.ModelSpace)
                            && xTr.GetObject(xBt[BlockTableRecord.ModelSpace], OpenMode.ForRead) is BlockTableRecord xMs)
                        {
                            foreach (ObjectId xEntId in xMs)
                            {
                                if (xTr.GetObject(xEntId, OpenMode.ForRead) is not BlockReference xBr || xBr.IsErased)
                                    continue;
                                if (!xBr.BlockTableRecord.IsNull
                                    && xTr.GetObject(xBr.BlockTableRecord, OpenMode.ForRead) is BlockTableRecord xDefBtr
                                    && xDefBtr.IsFromExternalReference)
                                {
                                    continue;
                                }

                                var innerName = CadHelpers.GetEffectiveBlockName(xBr, xTr, out _);
                                if (string.IsNullOrEmpty(innerName)) continue;

                                string key = CadHelpers.MakeXrefBlockKey(placement.XrefChainDisplay, innerName);
                                if (points.ContainsKey(key)) continue;

                                var worldPos = xBr.Position.TransformBy(placement.WorldTransform);
                                points[key] = new
                                {
                                    x = worldPos.X,
                                    y = worldPos.Y,
                                    z = worldPos.Z
                                };
                            }
                        }
                        xTr.Commit();
                    }
                    catch
                    {
                        // Ignore unreadable XRef
                    }
                }
            }

            tr.Commit();
            return points;
        });
    }

    public Task<object> GetBlockDetailsAsync(JsonElement body)
    {
        var name = CadHelpers.GetString(body, "name").Trim();
        if (string.IsNullOrEmpty(name))
            throw new ApiException(400, "Nom de bloc manquant.");
        int maxInstances = CadHelpers.Clamp(CadHelpers.GetInt(body, "maxInstances", 5000), 1, 20000);
        string expectedDocument = CadHelpers.GetString(body, "expectedDocument").Trim();

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            CadHelpers.EnsureExpectedDocument(doc, expectedDocument);
            var db = doc.Database;
            using var tr = db.TransactionManager.StartTransaction();
            var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);

            BlockTableRecord? hostDef = null;
            if (bt.Has(name))
                hostDef = tr.GetObject(bt[name], OpenMode.ForRead) as BlockTableRecord;

            // Resolve XRef-internal blocks cleanly when qualified as XrefChain|BlockName and absent as non-dependent host block.
            bool isXrefInternalLookup = CadHelpers.TrySplitXrefBlockKey(name, out var xrefChainKey, out var innerBlockName)
                && (hostDef == null || hostDef.IsDependent);

            if (isXrefInternalLookup)
            {
                var placements = CadHelpers.CollectXrefPlacements(db, tr)
                    .Where(p => string.Equals(p.XrefChainDisplay, xrefChainKey, StringComparison.OrdinalIgnoreCase)
                             || string.Equals(p.LeafXrefName, xrefChainKey, StringComparison.OrdinalIgnoreCase))
                    .ToList();

                var xAttributes = new List<object>();
                var xProperties = new List<object>();
                var xInstances = new List<object>();
                int xMatched = 0;
                bool xFoundDef = false;
                bool xIsDyn = false;
                string xPath = placements.FirstOrDefault()?.XrefPath ?? "";
                var xSeenProps = new Dictionary<string, Dictionary<string, object?>>(StringComparer.OrdinalIgnoreCase);
                bool capturedAttributes = false;

                foreach (var placement in placements)
                {
                    try
                    {
                        using var xTr = placement.XrefDatabase.TransactionManager.StartTransaction();
                        var xBt = (BlockTable)xTr.GetObject(placement.XrefDatabase.BlockTableId, OpenMode.ForRead);
                        if (xBt.Has(innerBlockName)
                            && xTr.GetObject(xBt[innerBlockName], OpenMode.ForRead) is BlockTableRecord xDefBtr)
                        {
                            xFoundDef = true;
                            if (xDefBtr.IsDynamicBlock) xIsDyn = true;
                        }

                        if (xBt.Has(BlockTableRecord.ModelSpace)
                            && xTr.GetObject(xBt[BlockTableRecord.ModelSpace], OpenMode.ForRead) is BlockTableRecord xMs)
                        {
                            foreach (ObjectId xEntId in xMs)
                            {
                                if (xTr.GetObject(xEntId, OpenMode.ForRead) is not BlockReference xBr || xBr.IsErased)
                                    continue;
                                var eff = CadHelpers.GetEffectiveBlockName(xBr, xTr, out var raw);
                                if (!string.Equals(innerBlockName, eff, StringComparison.Ordinal)
                                    && !string.Equals(innerBlockName, raw, StringComparison.Ordinal))
                                {
                                    continue;
                                }

                                xMatched++;
                                if (!capturedAttributes)
                                {
                                    xAttributes.AddRange(ReadBlockAttributes(xBr, xTr));
                                    capturedAttributes = true;
                                }
                                if (xSeenProps.Count == 0)
                                {
                                    foreach (var prop in ReadDynamicProperties(xBr))
                                    {
                                        var pName = prop["name"]?.ToString() ?? "";
                                        if (!string.IsNullOrEmpty(pName) && !xSeenProps.ContainsKey(pName))
                                            xSeenProps[pName] = prop;
                                    }
                                    if (xSeenProps.Count > 0 || raw.StartsWith("*U", StringComparison.Ordinal))
                                        xIsDyn = true;
                                }
                                if (xInstances.Count < maxInstances)
                                    xInstances.Add(BuildXrefInstanceDto(xBr, xTr, raw, placement));
                            }
                        }
                        xTr.Commit();
                    }
                    catch
                    {
                        // Ignore unreadable XRef
                    }
                }

                if (!xFoundDef && xMatched == 0)
                    throw new ApiException(404, $"Définition XRef introuvable : {name}");

                foreach (var prop in xSeenProps.Values)
                    xProperties.Add(prop);

                tr.Commit();
                return new
                {
                    success = true,
                    name,
                    displayName = innerBlockName,
                    type = xIsDyn ? "Dynamic" : "Static",
                    isXRef = true,
                    isXrefContent = true,
                    xrefName = xrefChainKey,
                    readOnly = true,
                    path = string.IsNullOrWhiteSpace(xPath) ? $"XRef:{xrefChainKey}" : xPath,
                    instanceCount = xMatched,
                    attributes = xAttributes,
                    properties = xProperties,
                    instances = xInstances,
                    truncated = xMatched > xInstances.Count
                };
            }

            BlockTableRecord? definition = hostDef;

            var attributes = new List<object>();
            var properties = new List<object>();
            var instances = new List<object>();
            int matched = 0;
            BlockReference? firstRef = null;
            string firstRaw = "";

            foreach (var layoutBtrId in CadHelpers.GetAllLayoutBlockIds(db, tr))
            {
                var layoutBtr = (BlockTableRecord)tr.GetObject(layoutBtrId, OpenMode.ForRead);
                foreach (ObjectId entId in layoutBtr)
                {
                    if (tr.GetObject(entId, OpenMode.ForRead) is not BlockReference br) continue;
                    var effective = CadHelpers.GetEffectiveBlockName(br, tr, out var raw);
                    if (!string.Equals(name, effective, StringComparison.Ordinal)
                        && !string.Equals(name, raw, StringComparison.Ordinal))
                        continue;

                    matched++;
                    if (firstRef == null)
                    {
                        firstRef = br;
                        firstRaw = raw;
                    }
                    if (instances.Count >= maxInstances) continue;

                    instances.Add(BuildInstanceDto(br, tr, raw));
                }
            }

            if (firstRef != null)
            {
                attributes.AddRange(ReadBlockAttributes(firstRef, tr));
            }

            var seenProps = new Dictionary<string, Dictionary<string, object?>>(StringComparer.OrdinalIgnoreCase);
            void CollectProps(BlockReference brRef)
            {
                foreach (var prop in ReadDynamicProperties(brRef))
                {
                    var propName = prop["name"]?.ToString() ?? "";
                    if (!string.IsNullOrEmpty(propName) && !seenProps.ContainsKey(propName))
                        seenProps[propName] = prop;
                }
            }
            if (firstRef != null) CollectProps(firstRef);
            foreach (var layoutBtrId in CadHelpers.GetAllLayoutBlockIds(db, tr))
            {
                if (seenProps.Count > 0) break;
                var layoutBtr = (BlockTableRecord)tr.GetObject(layoutBtrId, OpenMode.ForRead);
                foreach (ObjectId entId in layoutBtr)
                {
                    if (tr.GetObject(entId, OpenMode.ForRead) is not BlockReference br) continue;
                    var effective = CadHelpers.GetEffectiveBlockName(br, tr, out var raw);
                    if (!string.Equals(name, effective, StringComparison.Ordinal)
                        && !string.Equals(name, raw, StringComparison.Ordinal))
                        continue;
                    CollectProps(br);
                    if (seenProps.Count > 0) break;
                }
            }
            foreach (var prop in seenProps.Values)
                properties.Add(prop);

            if (definition == null && matched == 0)
                throw new ApiException(404, $"Définition de bloc introuvable : {name}");

            bool isDyn = definition != null
                ? definition.IsDynamicBlock
                : properties.Count > 0 || firstRaw.StartsWith("*U", StringComparison.Ordinal);
            bool isXref = definition?.IsFromExternalReference ?? false;
            string path = isXref ? (definition?.PathName ?? "") : "Internal";

            tr.Commit();
            return new
            {
                success = true,
                name,
                displayName = name,
                type = isDyn ? "Dynamic" : "Static",
                isXRef = isXref,
                isXrefContent = false,
                xrefName = isXref ? name : (string?)null,
                readOnly = isXref,
                path,
                instanceCount = matched,
                attributes,
                properties,
                instances,
                truncated = matched > instances.Count
            };
        });
    }

    public Task<object> ZoomBlockInstanceAsync(JsonElement body)
    {
        var name = CadHelpers.GetString(body, "name").Trim();
        var handle = CadHelpers.GetString(body, "handle").Trim();
        var expectedDocument = CadHelpers.GetString(body, "expectedDocument").Trim();
        bool isXref = CadHelpers.GetBool(body, "isXref", false);
        var xrefHandleChain = new List<string>();
        if (body.ValueKind == JsonValueKind.Object
            && body.TryGetProperty("xrefHandleChain", out var chainEl)
            && chainEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in chainEl.EnumerateArray())
            {
                var h = item.GetString()?.Trim();
                if (!string.IsNullOrEmpty(h))
                    xrefHandleChain.Add(h);
            }
        }

        if (string.IsNullOrEmpty(name) || string.IsNullOrEmpty(handle))
            throw new ApiException(400, "Le bloc et l'occurrence cible sont requis.");

        return _runtime.ExecuteInCommandContextAsync<object>(doc =>
        {
            CadHelpers.EnsureExpectedDocument(doc, expectedDocument, required: true);
            var db = doc.Database;

            if (isXref || xrefHandleChain.Count > 0)
            {
                if (xrefHandleChain.Count == 0)
                    throw new ApiException(400, "Chaîne XRef manquante pour zoomer sur cette occurrence.");

                if (!CadHelpers.TryResolveXrefChain(
                    db,
                    xrefHandleChain,
                    out var leafDb,
                    out var worldTransform,
                    out var hostLayoutName,
                    out _,
                    out var chainError) || leafDb == null)
                {
                    throw new ApiException(404, string.IsNullOrEmpty(chainError) ? "XRef introuvable." : chainError);
                }

                string expectedInnerName = CadHelpers.TrySplitXrefBlockKey(name, out _, out var splitInner)
                    ? splitInner
                    : name;

                Point3d worldPos;
                (Point3d Min, Point3d Max)? worldBounds = null;
                using (var xTr = leafDb.TransactionManager.StartTransaction())
                {
                    if (!CadHelpers.TryResolveHandle(leafDb, handle, out var xInstanceId))
                        throw new ApiException(404, "Cette occurrence XRef n'existe plus. Actualisez la liste.");
                    if (xTr.GetObject(xInstanceId, OpenMode.ForRead) is not BlockReference xBr)
                        throw new ApiException(409, "L'entité ciblée dans l'XRef n'est plus une insertion de bloc.");

                    var effectiveName = CadHelpers.GetEffectiveBlockName(xBr, xTr, out var rawName);
                    if (!string.Equals(effectiveName, expectedInnerName, StringComparison.Ordinal)
                        && !string.Equals(rawName, expectedInnerName, StringComparison.Ordinal))
                        throw new ApiException(409, "Cette occurrence XRef ne correspond plus au type de bloc affiché.");

                    worldPos = xBr.Position.TransformBy(worldTransform);
                    try
                    {
                        var ext = xBr.GeometricExtents;
                        worldBounds = CadHelpers.TransformBounds(ext, worldTransform);
                    }
                    catch (Autodesk.AutoCAD.Runtime.Exception)
                    {
                    }
                    xTr.Commit();
                }

                if (!string.IsNullOrWhiteSpace(hostLayoutName))
                {
                    try
                    {
                        if (!string.Equals(LayoutManager.Current.CurrentLayout, hostLayoutName, StringComparison.OrdinalIgnoreCase))
                            LayoutManager.Current.CurrentLayout = hostLayoutName;
                    }
                    catch
                    {
                    }
                }

                var centerX = worldBounds.HasValue
                    ? new Point3d(
                        (worldBounds.Value.Min.X + worldBounds.Value.Max.X) / 2,
                        (worldBounds.Value.Min.Y + worldBounds.Value.Max.Y) / 2,
                        (worldBounds.Value.Min.Z + worldBounds.Value.Max.Z) / 2)
                    : worldPos;
                var widthX = worldBounds.HasValue ? Math.Abs(worldBounds.Value.Max.X - worldBounds.Value.Min.X) : 0;
                var heightX = worldBounds.HasValue ? Math.Abs(worldBounds.Value.Max.Y - worldBounds.Value.Min.Y) : 0;
                var halfSizeX = Math.Max(Math.Max(widthX, heightX) * 0.7, 1.0);
                var minX = new Point3d(centerX.X - halfSizeX, centerX.Y - halfSizeX, centerX.Z);
                var maxX = new Point3d(centerX.X + halfSizeX, centerX.Y + halfSizeX, centerX.Z);

                doc.Editor.SetImpliedSelection(CadHelpers.EmptyArray<ObjectId>());
                CadHelpers.ZoomDocumentToWindow(doc, minX, maxX);
                doc.Editor.Regen();
                return new { success = true, handle, isXref = true };
            }

            ObjectId instanceId;
            Point3d position;
            Extents3d? extents = null;
            using (var tr = db.TransactionManager.StartTransaction())
            {
                if (!CadHelpers.TryResolveHandle(db, handle, out instanceId))
                    throw new ApiException(404, "Cette occurrence n'existe plus. Actualisez la liste.");
                if (tr.GetObject(instanceId, OpenMode.ForRead) is not BlockReference blockReference)
                    throw new ApiException(409, "L'entité ciblée n'est plus une insertion de bloc.");
                var effectiveName = CadHelpers.GetEffectiveBlockName(blockReference, tr, out _);
                if (!string.Equals(effectiveName, name, StringComparison.Ordinal))
                    throw new ApiException(409, "Cette occurrence ne correspond plus au type de bloc affiché.");

                position = blockReference.Position;
                try
                {
                    extents = blockReference.GeometricExtents;
                }
                catch (Autodesk.AutoCAD.Runtime.Exception)
                {
                    // Some valid references have no computable extents; zoom around their insertion point.
                }
                tr.Commit();
            }

            var center = extents.HasValue
                ? new Point3d(
                    (extents.Value.MinPoint.X + extents.Value.MaxPoint.X) / 2,
                    (extents.Value.MinPoint.Y + extents.Value.MaxPoint.Y) / 2,
                    (extents.Value.MinPoint.Z + extents.Value.MaxPoint.Z) / 2)
                : position;
            var width = extents.HasValue ? extents.Value.MaxPoint.X - extents.Value.MinPoint.X : 0;
            var height = extents.HasValue ? extents.Value.MaxPoint.Y - extents.Value.MinPoint.Y : 0;
            var halfSize = Math.Max(Math.Max(width, height) * 0.7, 1.0);
            var minimum = new Point3d(center.X - halfSize, center.Y - halfSize, center.Z);
            var maximum = new Point3d(center.X + halfSize, center.Y + halfSize, center.Z);

            doc.Editor.SetImpliedSelection(new[] { instanceId });
            CadHelpers.ZoomDocumentToWindow(doc, minimum, maximum);
            doc.Editor.Regen();
            return new { success = true, handle };
        });
    }

    public Task<object> UpdateBlockInstanceAsync(JsonElement body)
    {
        var name = CadHelpers.GetString(body, "name").Trim();
        var handle = CadHelpers.GetString(body, "handle").Trim();
        var expectedDocument = CadHelpers.GetString(body, "expectedDocument").Trim();
        var layerName = CadHelpers.GetString(body, "layer").Trim();
        if (string.IsNullOrEmpty(name) || string.IsNullOrEmpty(handle))
            throw new ApiException(400, "Le bloc et l'occurrence cible sont requis.");
        if (string.IsNullOrEmpty(layerName))
            throw new ApiException(400, "Le calque de l'occurrence ne peut pas être vide.");

        var x = GetRequiredFiniteDouble(body, "x");
        var y = GetRequiredFiniteDouble(body, "y");
        var z = GetRequiredFiniteDouble(body, "z");
        var rotationDegrees = GetRequiredFiniteDouble(body, "rotationDegrees");
        var scaleX = GetRequiredFiniteDouble(body, "scaleX");
        var scaleY = GetRequiredFiniteDouble(body, "scaleY");
        var scaleZ = GetRequiredFiniteDouble(body, "scaleZ");
        if (Math.Abs(scaleX) < 1e-12 || Math.Abs(scaleY) < 1e-12 || Math.Abs(scaleZ) < 1e-12)
            throw new ApiException(400, "Les facteurs d'échelle doivent être différents de zéro.");

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            CadHelpers.EnsureExpectedDocument(doc, expectedDocument, required: true);
            var db = doc.Database;
            using var tr = db.TransactionManager.StartTransaction();
            if (!CadHelpers.TryResolveHandle(db, handle, out var instanceId))
                throw new ApiException(404, "Cette occurrence n'existe plus. Actualisez la liste.");
            if (tr.GetObject(instanceId, OpenMode.ForWrite) is not BlockReference blockReference)
                throw new ApiException(409, "L'entité ciblée n'est plus une insertion de bloc.");

            var effectiveName = CadHelpers.GetEffectiveBlockName(blockReference, tr, out _);
            if (!string.Equals(effectiveName, name, StringComparison.Ordinal))
                throw new ApiException(409, "Cette occurrence ne correspond plus au type de bloc affiché.");
            if (tr.GetObject(blockReference.BlockTableRecord, OpenMode.ForRead) is BlockTableRecord definition
                && definition.IsFromExternalReference)
                throw new ApiException(409, "Les occurrences de XRef ne peuvent pas être modifiées.");
            var layers = (LayerTable)tr.GetObject(db.LayerTableId, OpenMode.ForRead);
            if (!layers.Has(layerName))
                throw new ApiException(400, $"Le calque « {layerName} » n'existe pas dans ce dessin.");

            var oldPosition = blockReference.Position;
            var oldRotation = blockReference.Rotation;
            var oldScale = blockReference.ScaleFactors;
            var oldBlockTransform = blockReference.BlockTransform;
            var newPosition = new Point3d(x, y, z);
            var newRotation = rotationDegrees * Math.PI / 180.0;
            var newScale = new Scale3d(scaleX, scaleY, scaleZ);
            var transformChanged = oldPosition.DistanceTo(newPosition) > 1e-9
                || Math.Abs(oldRotation - newRotation) > 1e-12
                || Math.Abs(oldScale.X - newScale.X) > 1e-12
                || Math.Abs(oldScale.Y - newScale.Y) > 1e-12
                || Math.Abs(oldScale.Z - newScale.Z) > 1e-12;

            blockReference.Layer = layerName;
            blockReference.Position = newPosition;
            blockReference.Rotation = newRotation;
            blockReference.ScaleFactors = newScale;
            if (transformChanged)
                TransformAttachedAttributes(tr, blockReference, oldBlockTransform, oldScale);

            var updatedInstance = BuildInstanceDto(blockReference, tr);
            tr.Commit();
            doc.Editor.Regen();
            return new { success = true, instance = updatedInstance };
        });
    }

    public Task<object> UpdateBlockInstancesAsync(JsonElement body)
    {
        var name = CadHelpers.GetString(body, "name").Trim();
        var expectedDocument = CadHelpers.GetString(body, "expectedDocument").Trim();
        if (string.IsNullOrEmpty(name))
            throw new ApiException(400, "Nom de bloc manquant.");
        if (!body.TryGetProperty("handles", out var handlesElement) || handlesElement.ValueKind != JsonValueKind.Array)
            throw new ApiException(400, "Sélectionnez les occurrences à modifier.");

        var handles = handlesElement.EnumerateArray()
            .Where(item => item.ValueKind == JsonValueKind.String)
            .Select(item => item.GetString()?.Trim() ?? "")
            .Where(handle => !string.IsNullOrEmpty(handle))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToArray();
        if (handles.Length == 0 || handles.Length > 5000)
            throw new ApiException(400, "La sélection doit contenir entre 1 et 5 000 occurrences.");

        var rotationDegrees = GetOptionalFiniteDouble(body, "rotationDegrees");
        var scaleX = GetOptionalFiniteDouble(body, "scaleX");
        var scaleY = GetOptionalFiniteDouble(body, "scaleY");
        var scaleZ = GetOptionalFiniteDouble(body, "scaleZ");
        if (rotationDegrees is null && scaleX is null && scaleY is null && scaleZ is null)
            throw new ApiException(400, "Indiquez au moins une rotation ou une échelle à appliquer.");
        if (new[] { scaleX, scaleY, scaleZ }.Any(value => value.HasValue && Math.Abs(value.Value) < 1e-12))
            throw new ApiException(400, "Les facteurs d'échelle doivent être différents de zéro.");

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            CadHelpers.EnsureExpectedDocument(doc, expectedDocument, required: true);
            var db = doc.Database;
            var updatedInstances = new List<object>(handles.Length);
            using var tr = db.TransactionManager.StartTransaction();
            foreach (var handle in handles)
            {
                if (!CadHelpers.TryResolveHandle(db, handle, out var instanceId))
                    throw new ApiException(404, $"L'occurrence {handle} n'existe plus. Actualisez la liste.");
                if (tr.GetObject(instanceId, OpenMode.ForWrite) is not BlockReference blockReference)
                    throw new ApiException(409, $"L'entité {handle} n'est plus une insertion de bloc.");
                var effectiveName = CadHelpers.GetEffectiveBlockName(blockReference, tr, out _);
                if (!string.Equals(effectiveName, name, StringComparison.Ordinal))
                    throw new ApiException(409, $"L'occurrence {handle} ne correspond plus au type affiché.");
                if (tr.GetObject(blockReference.BlockTableRecord, OpenMode.ForRead) is BlockTableRecord definition
                    && definition.IsFromExternalReference)
                    throw new ApiException(409, "Les occurrences de XRef ne peuvent pas être modifiées.");

                var oldBlockTransform = blockReference.BlockTransform;
                var oldRotation = blockReference.Rotation;
                var oldScale = blockReference.ScaleFactors;
                var transformChanged = rotationDegrees.HasValue
                        && Math.Abs(oldRotation - rotationDegrees.Value * Math.PI / 180.0) > 1e-12
                    || (scaleX.HasValue && Math.Abs(oldScale.X - scaleX.Value) > 1e-12)
                    || (scaleY.HasValue && Math.Abs(oldScale.Y - scaleY.Value) > 1e-12)
                    || (scaleZ.HasValue && Math.Abs(oldScale.Z - scaleZ.Value) > 1e-12);

                if (rotationDegrees.HasValue)
                    blockReference.Rotation = rotationDegrees.Value * Math.PI / 180.0;
                if (scaleX.HasValue || scaleY.HasValue || scaleZ.HasValue)
                {
                    var currentScale = blockReference.ScaleFactors;
                    blockReference.ScaleFactors = new Scale3d(
                        scaleX ?? currentScale.X,
                        scaleY ?? currentScale.Y,
                        scaleZ ?? currentScale.Z);
                }
                if (transformChanged)
                    TransformAttachedAttributes(tr, blockReference, oldBlockTransform, oldScale);

                updatedInstances.Add(BuildInstanceDto(blockReference, tr));
            }

            tr.Commit();
            doc.Editor.Regen();
            return new { success = true, updated = updatedInstances.Count, instances = updatedInstances };
        });
    }

    public Task<object> ColorBlockInstanceAsync(JsonElement body)
    {
        var name = CadHelpers.GetString(body, "name").Trim();
        var handle = CadHelpers.GetString(body, "handle").Trim();
        var expectedDocument = CadHelpers.GetString(body, "expectedDocument").Trim();
        var red = CadHelpers.GetInt(body, "red", -1);
        var green = CadHelpers.GetInt(body, "green", -1);
        var blue = CadHelpers.GetInt(body, "blue", -1);
        if (string.IsNullOrEmpty(name) || string.IsNullOrEmpty(handle))
            throw new ApiException(400, "Le bloc et l'occurrence cible sont requis.");
        if (red is < 0 or > 255 || green is < 0 or > 255 || blue is < 0 or > 255)
            throw new ApiException(400, "Chaque composante RGB doit être comprise entre 0 et 255.");

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            CadHelpers.EnsureExpectedDocument(doc, expectedDocument, required: true);
            var db = doc.Database;
            using var tr = db.TransactionManager.StartTransaction();
            if (!CadHelpers.TryResolveHandle(db, handle, out var instanceId))
                throw new ApiException(404, "Cette occurrence n'existe plus. Actualisez la liste.");
            if (tr.GetObject(instanceId, OpenMode.ForWrite) is not BlockReference blockReference)
                throw new ApiException(409, "L'entité ciblée n'est plus une insertion de bloc.");
            var effectiveName = CadHelpers.GetEffectiveBlockName(blockReference, tr, out _);
            if (!string.Equals(effectiveName, name, StringComparison.Ordinal))
                throw new ApiException(409, "Cette occurrence ne correspond plus au type de bloc affiché.");
            if (tr.GetObject(blockReference.BlockTableRecord, OpenMode.ForRead) is BlockTableRecord definition
                && definition.IsFromExternalReference)
                throw new ApiException(409, "Les occurrences de XRef ne peuvent pas être modifiées.");

            var color = Color.FromRgb((byte)red, (byte)green, (byte)blue);
            blockReference.Color = color;

            tr.Commit();
            doc.Editor.Regen();
            return new { success = true, handle, red, green, blue };
        });
    }

    public Task<object> RealignBlockAttributesAsync(JsonElement body)
    {
        var name = CadHelpers.GetString(body, "name").Trim();
        var expectedDocument = CadHelpers.GetString(body, "expectedDocument").Trim();
        var attributeTag = CadHelpers.GetString(body, "attributeTag").Trim();
        if (string.IsNullOrEmpty(name) || string.IsNullOrEmpty(attributeTag))
            throw new ApiException(400, "Le bloc et le tag d'attribut sont requis.");
        if (!body.TryGetProperty("handles", out var handlesElement) || handlesElement.ValueKind != JsonValueKind.Array)
            throw new ApiException(400, "Sélectionnez les occurrences à réaligner.");

        var seenHandles = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var handles = handlesElement.EnumerateArray()
            .Where(item => item.ValueKind == JsonValueKind.String)
            .Select(item => item.GetString()?.Trim() ?? "")
            .Where(handle => !string.IsNullOrEmpty(handle) && seenHandles.Add(handle))
            .ToArray();
        if (handles.Length == 0 || handles.Length > 5000)
            throw new ApiException(400, "La sélection doit contenir entre 1 et 5 000 occurrences.");

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            CadHelpers.EnsureExpectedDocument(doc, expectedDocument, required: true);
            var db = doc.Database;
            using var tr = db.TransactionManager.StartTransaction();
            var updates = new List<object>();
            var skipped = new List<object>();

            foreach (var handle in handles)
            {
                if (!CadHelpers.TryResolveHandle(db, handle, out var instanceId))
                    throw new ApiException(404, $"L'occurrence {handle} n'existe plus. Actualisez la liste.");
                if (tr.GetObject(instanceId, OpenMode.ForRead) is not BlockReference blockReference)
                    throw new ApiException(409, $"L'entité {handle} n'est plus une insertion de bloc.");

                var effectiveName = CadHelpers.GetEffectiveBlockName(blockReference, tr, out _);
                if (!string.Equals(effectiveName, name, StringComparison.Ordinal))
                    throw new ApiException(409, $"L'occurrence {handle} ne correspond plus au type de bloc affiché.");
                if (tr.GetObject(blockReference.BlockTableRecord, OpenMode.ForRead) is BlockTableRecord refDefinition
                    && refDefinition.IsFromExternalReference)
                    throw new ApiException(409, "Les attributs des occurrences de XRef ne peuvent pas être modifiés.");

                var definitionId = blockReference.IsDynamicBlock && !blockReference.DynamicBlockTableRecord.IsNull
                    ? blockReference.DynamicBlockTableRecord
                    : blockReference.BlockTableRecord;
                if (tr.GetObject(definitionId, OpenMode.ForRead) is not BlockTableRecord definition
                    || !definition.HasAttributeDefinitions)
                {
                    skipped.Add(new { handle, reason = "La définition ne contient pas d'attributs." });
                    continue;
                }

                AttributeDefinition? targetDefinition = null;
                foreach (ObjectId definitionEntityId in definition)
                {
                    if (tr.GetObject(definitionEntityId, OpenMode.ForRead) is AttributeDefinition attributeDefinition
                        && !attributeDefinition.Constant
                        && string.Equals(attributeDefinition.Tag, attributeTag, StringComparison.OrdinalIgnoreCase))
                    {
                        targetDefinition = attributeDefinition;
                        break;
                    }
                }
                if (targetDefinition == null)
                {
                    skipped.Add(new { handle, reason = $"Le tag « {attributeTag} » est absent de la définition." });
                    continue;
                }

                ObjectId targetAttributeId = ObjectId.Null;
                foreach (ObjectId attributeId in blockReference.AttributeCollection)
                {
                    if (tr.GetObject(attributeId, OpenMode.ForRead) is AttributeReference attribute
                        && string.Equals(attribute.Tag, attributeTag, StringComparison.OrdinalIgnoreCase))
                    {
                        targetAttributeId = attributeId;
                        break;
                    }
                }
                if (targetAttributeId.IsNull)
                {
                    skipped.Add(new { handle, reason = $"L'occurrence ne possède pas le tag « {attributeTag} »." });
                    continue;
                }

                var targetAttribute = (AttributeReference)tr.GetObject(targetAttributeId, OpenMode.ForWrite);
                var text = targetAttribute.TextString ?? "";
                var color = targetAttribute.Color;
                var layer = targetAttribute.Layer ?? "";
                var invisible = targetAttribute.Invisible;
                var visible = targetAttribute.Visible;
                var transform = blockReference.BlockTransform;

                targetAttribute.SetAttributeFromBlock(targetDefinition, transform);
                targetAttribute.Position = targetDefinition.Position.TransformBy(transform);
                targetAttribute.TextString = text;
                targetAttribute.Color = color;
                targetAttribute.Layer = layer;
                targetAttribute.Invisible = invisible;
                targetAttribute.Visible = visible;
                updates.Add(new { handle, tag = targetAttribute.Tag ?? attributeTag });
            }

            tr.Commit();
            doc.Editor.Regen();
            return new { success = true, updated = updates.Count, updates, skipped };
        });
    }

    public Task<object> PickRenumberPolylineAsync()
    {
        return _runtime.ExecuteInCommandContextAsync<object>(doc =>
        {
            var ed = doc.Editor;
            var opts = new PromptEntityOptions("\n[KJL Pro] Sélectionnez une polyligne, ligne, arc ou spline pour ordonner la numérotation : ");
            opts.SetRejectMessage("\nL'entité sélectionnée n'est pas une courbe exploitable (Polyligne, Ligne, Arc ou Spline).");
            opts.AddAllowedClass(typeof(Polyline), true);
            opts.AddAllowedClass(typeof(Polyline2d), true);
            opts.AddAllowedClass(typeof(Polyline3d), true);
            opts.AddAllowedClass(typeof(Line), true);
            opts.AddAllowedClass(typeof(Arc), true);
            opts.AddAllowedClass(typeof(Spline), true);

            var res = ed.GetEntity(opts);
            if (res.Status != PromptStatus.OK)
            {
                return new
                {
                    success = false,
                    cancelled = true,
                    error = "Sélection annulée."
                };
            }

            using var tr = doc.Database.TransactionManager.StartTransaction();
            if (tr.GetObject(res.ObjectId, OpenMode.ForRead) is not Curve curve)
                throw new ApiException(409, "L'entité sélectionnée n'est pas une courbe exploitable.");

            double length = 0;
            try
            {
                length = curve.GetDistanceAtParameter(curve.EndParam);
            }
            catch
            {
                // Fallback if distance cannot be queried
            }

            var dto = new
            {
                success = true,
                cancelled = false,
                handle = curve.Handle.ToString(),
                entityType = curve.GetRXClass().DxfName ?? "CURVE",
                layer = curve.Layer ?? "",
                length,
                closed = curve.Closed
            };
            tr.Commit();
            return dto;
        }, bringToFront: true);
    }

    public Task<object> SortInstancesAlongPolylineAsync(JsonElement body)
    {
        var name = CadHelpers.GetString(body, "name").Trim();
        var expectedDocument = CadHelpers.GetString(body, "expectedDocument").Trim();
        var polylineHandle = CadHelpers.GetString(body, "polylineHandle").Trim();
        var reverseOrder = CadHelpers.GetBool(body, "reverseOrder", false);

        if (string.IsNullOrEmpty(name) || string.IsNullOrEmpty(polylineHandle))
            throw new ApiException(400, "Le bloc et la polyligne cible sont requis.");
        if (!body.TryGetProperty("handles", out var handlesElement) || handlesElement.ValueKind != JsonValueKind.Array)
            throw new ApiException(400, "Sélectionnez les occurrences à ordonner.");

        var seenHandles = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var handles = handlesElement.EnumerateArray()
            .Where(item => item.ValueKind == JsonValueKind.String)
            .Select(item => item.GetString()?.Trim() ?? "")
            .Where(handle => !string.IsNullOrEmpty(handle) && seenHandles.Add(handle))
            .ToArray();
        if (handles.Length == 0 || handles.Length > 5000)
            throw new ApiException(400, "La sélection doit contenir entre 1 et 5 000 occurrences.");

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            CadHelpers.EnsureExpectedDocument(doc, expectedDocument, required: true);
            var db = doc.Database;
            using var tr = db.TransactionManager.StartTransaction();

            if (!CadHelpers.TryResolveHandle(db, polylineHandle, out var curveId))
                throw new ApiException(404, $"La polyligne {polylineHandle} n'existe plus.");
            if (tr.GetObject(curveId, OpenMode.ForRead) is not Curve curve)
                throw new ApiException(409, $"L'entité {polylineHandle} n'est pas une courbe.");

            double length = 0;
            try
            {
                length = curve.GetDistanceAtParameter(curve.EndParam);
            }
            catch
            {
            }

            var items = new List<(string handle, double dist, double offset)>(handles.Length);
            foreach (var handle in handles)
            {
                if (!CadHelpers.TryResolveHandle(db, handle, out var instanceId))
                    throw new ApiException(404, $"L'occurrence {handle} n'existe plus. Actualisez la liste.");
                if (tr.GetObject(instanceId, OpenMode.ForRead) is not BlockReference br)
                    throw new ApiException(409, $"L'entité {handle} n'est plus une insertion de bloc.");

                var (dist, offset) = MeasureAlongCurve(curve, br.Position);
                items.Add((handle, dist, offset));
            }

            var ordered = items
                .OrderBy(x => x.dist)
                .ThenBy(x => x.handle, StringComparer.OrdinalIgnoreCase)
                .ToList();
            if (reverseOrder)
                ordered.Reverse();

            tr.Commit();
            return new
            {
                success = true,
                polylineHandle,
                length,
                ordered = ordered.Select(x => new
                {
                    handle = x.handle,
                    dist = x.dist,
                    offset = x.offset
                }).ToList()
            };
        });
    }

    public Task<object> RenumberBlockAttributesAsync(JsonElement body)
    {
        var name = CadHelpers.GetString(body, "name").Trim();
        var expectedDocument = CadHelpers.GetString(body, "expectedDocument").Trim();
        var attributeTag = CadHelpers.GetString(body, "attributeTag").Trim();
        var format = CadHelpers.GetString(body, "format").Trim().ToLowerInvariant();
        var start = CadHelpers.GetString(body, "start").Trim();
        var prefix = CadHelpers.GetString(body, "prefix");
        var suffix = CadHelpers.GetString(body, "suffix");
        var sortMode = CadHelpers.GetString(body, "sortMode", "selection").Trim().ToLowerInvariant();
        if (string.IsNullOrEmpty(sortMode)) sortMode = "selection";
        var rowTolerance = CadHelpers.GetDouble(body, "rowTolerance", 0.5);
        if (!CadHelpers.IsFinite(rowTolerance) || rowTolerance < 0)
            rowTolerance = 0.5;
        var polylineHandle = CadHelpers.GetString(body, "polylineHandle").Trim();
        var reverseOrder = CadHelpers.GetBool(body, "reverseOrder", false);

        if (string.IsNullOrEmpty(name) || string.IsNullOrEmpty(attributeTag))
            throw new ApiException(400, "Le bloc et le tag d'attribut sont requis.");
        if (string.IsNullOrEmpty(start))
            throw new ApiException(400, "La valeur de départ est requise.");
        if (format is not ("numeric" or "alphabetic" or "alphanumeric"))
            throw new ApiException(400, "Le format de numérotation est invalide.");
        if (start.Length > 128 || prefix.Length > 128 || suffix.Length > 128)
            throw new ApiException(400, "Le départ, le préfixe et le suffixe sont limités à 128 caractères.");
        if (sortMode == "polyline" && string.IsNullOrEmpty(polylineHandle))
            throw new ApiException(400, "Sélectionnez d'abord une polyligne dans AutoCAD.");
        if (!body.TryGetProperty("handles", out var handlesElement) || handlesElement.ValueKind != JsonValueKind.Array)
            throw new ApiException(400, "Sélectionnez les occurrences à numéroter.");

        var seenHandles = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var handles = handlesElement.EnumerateArray()
            .Where(item => item.ValueKind == JsonValueKind.String)
            .Select(item => item.GetString()?.Trim() ?? "")
            .Where(handle => !string.IsNullOrEmpty(handle) && seenHandles.Add(handle))
            .ToArray();
        if (handles.Length == 0 || handles.Length > 5000)
            throw new ApiException(400, "La sélection doit contenir entre 1 et 5 000 occurrences.");

        var stepText = CadHelpers.GetString(body, "step").Trim();
        if (!decimal.TryParse(stepText, NumberStyles.Float, CultureInfo.InvariantCulture, out var decimalStep)
            || decimalStep == 0)
            throw new ApiException(400, "Le pas doit être un nombre valide différent de zéro.");

        decimal numericStart = 0;
        long integerStep = 0;
        if (format == "numeric")
        {
            if (!decimal.TryParse(start, NumberStyles.Float, CultureInfo.InvariantCulture, out numericStart))
                throw new ApiException(400, "Le départ numérique doit être un nombre valide.");
        }
        else
        {
            if (decimalStep != decimal.Truncate(decimalStep)
                || decimalStep < long.MinValue
                || decimalStep > long.MaxValue)
                throw new ApiException(400, "Pour les formats alphabétiques, le pas doit être un nombre entier.");
            integerStep = decimal.ToInt64(decimalStep);
            if (format == "alphabetic" && !TryParseAlphabetic(start, out _))
                throw new ApiException(400, "Le départ alphabétique doit contenir uniquement des lettres A à Z.");
            if (format == "alphanumeric" && !HasAlphanumericEnding(start))
                throw new ApiException(400, "Le départ alphanumérique doit se terminer par des lettres A à Z ou des chiffres.");
        }

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            CadHelpers.EnsureExpectedDocument(doc, expectedDocument, required: true);
            var db = doc.Database;
            using var tr = db.TransactionManager.StartTransaction();

            Curve? guideCurve = null;
            if (sortMode == "polyline")
            {
                if (!CadHelpers.TryResolveHandle(db, polylineHandle, out var curveId))
                    throw new ApiException(404, $"La polyligne {polylineHandle} n'existe plus.");
                guideCurve = tr.GetObject(curveId, OpenMode.ForRead) as Curve
                    ?? throw new ApiException(409, $"L'entité {polylineHandle} n'est pas une courbe exploitable.");
            }

            var resolved = new List<(string handle, BlockReference br, double x, double y, double curveDist)>(handles.Length);
            foreach (var handle in handles)
            {
                if (!CadHelpers.TryResolveHandle(db, handle, out var instanceId))
                    throw new ApiException(404, $"L'occurrence {handle} n'existe plus. Actualisez la liste.");
                if (tr.GetObject(instanceId, OpenMode.ForRead) is not BlockReference blockReference)
                    throw new ApiException(409, $"L'entité {handle} n'est plus une insertion de bloc.");

                var effectiveName = CadHelpers.GetEffectiveBlockName(blockReference, tr, out _);
                if (!string.Equals(effectiveName, name, StringComparison.Ordinal))
                    throw new ApiException(409, $"L'occurrence {handle} ne correspond plus au type de bloc affiché.");
                if (tr.GetObject(blockReference.BlockTableRecord, OpenMode.ForRead) is BlockTableRecord definition
                    && definition.IsFromExternalReference)
                    throw new ApiException(409, "Les attributs des occurrences de XRef ne peuvent pas être modifiés.");

                double curveDist = 0;
                if (guideCurve != null)
                    (curveDist, _) = MeasureAlongCurve(guideCurve, blockReference.Position);

                resolved.Add((handle, blockReference, blockReference.Position.X, blockReference.Position.Y, curveDist));
            }

            var ordered = OrderInstancesSpatially(resolved, sortMode, rowTolerance, reverseOrder);
            var updates = new List<object>();
            var skipped = new List<object>();

            foreach (var item in ordered)
            {
                var blockReference = item.br;
                ObjectId targetAttributeId = ObjectId.Null;
                foreach (ObjectId attributeId in blockReference.AttributeCollection)
                {
                    if (tr.GetObject(attributeId, OpenMode.ForRead) is AttributeReference attribute
                        && string.Equals(attribute.Tag, attributeTag, StringComparison.OrdinalIgnoreCase))
                    {
                        targetAttributeId = attributeId;
                        break;
                    }
                }

                if (targetAttributeId.IsNull)
                {
                    skipped.Add(new { handle = item.handle, reason = $"Le tag « {attributeTag} » est absent." });
                    continue;
                }

                string sequenceValue;
                try
                {
                    sequenceValue = BuildAttributeSequenceValue(
                        format,
                        start,
                        numericStart,
                        decimalStep,
                        integerStep,
                        updates.Count);
                }
                catch (OverflowException)
                {
                    throw new ApiException(400, "La séquence dépasse la plage de valeurs autorisée.");
                }

                var targetAttribute = (AttributeReference)tr.GetObject(targetAttributeId, OpenMode.ForWrite);
                targetAttribute.TextString = prefix + sequenceValue + suffix;
                updates.Add(new
                {
                    handle = item.handle,
                    tag = targetAttribute.Tag ?? attributeTag,
                    text = targetAttribute.TextString ?? ""
                });
            }

            tr.Commit();
            doc.Editor.Regen();
            return new { success = true, updated = updates.Count, updates, skipped };
        });
    }

    public Task<object> UpdateDynamicPropertiesAsync(JsonElement body)
    {
        var name = CadHelpers.GetString(body, "name").Trim();
        var expectedDocument = CadHelpers.GetString(body, "expectedDocument").Trim();
        if (string.IsNullOrEmpty(name))
            throw new ApiException(400, "Nom de bloc manquant.");
        if (!body.TryGetProperty("handles", out var handlesElement) || handlesElement.ValueKind != JsonValueKind.Array)
            throw new ApiException(400, "Sélectionnez les occurrences à modifier.");
        if (!body.TryGetProperty("updates", out var updatesElement) || updatesElement.ValueKind != JsonValueKind.Array || updatesElement.GetArrayLength() == 0)
            throw new ApiException(400, "Indiquez au moins un paramètre dynamique à modifier.");

        var seenHandles = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var handles = handlesElement.EnumerateArray()
            .Where(item => item.ValueKind == JsonValueKind.String)
            .Select(item => item.GetString()?.Trim() ?? "")
            .Where(handle => !string.IsNullOrEmpty(handle) && seenHandles.Add(handle))
            .ToArray();
        if (handles.Length == 0 || handles.Length > 5000)
            throw new ApiException(400, "La sélection doit contenir entre 1 et 5 000 occurrences.");

        var requestedUpdates = new List<(string propName, JsonElement value)>();
        foreach (var item in updatesElement.EnumerateArray())
        {
            var propName = CadHelpers.GetString(item, "name").Trim();
            if (string.IsNullOrEmpty(propName)) continue;
            if (!item.TryGetProperty("value", out var valueEl)) continue;
            requestedUpdates.Add((propName, valueEl.Clone()));
        }
        if (requestedUpdates.Count == 0)
            throw new ApiException(400, "Aucun paramètre dynamique valide fourni.");

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            CadHelpers.EnsureExpectedDocument(doc, expectedDocument, required: true);
            var db = doc.Database;
            using var tr = db.TransactionManager.StartTransaction();

            var updatedInstances = new List<object>();
            var skipped = new List<object>();
            int propertiesUpdated = 0;

            foreach (var handle in handles)
            {
                if (!CadHelpers.TryResolveHandle(db, handle, out var instanceId))
                    throw new ApiException(404, $"L'occurrence {handle} n'existe plus. Actualisez la liste.");
                if (tr.GetObject(instanceId, OpenMode.ForWrite) is not BlockReference br)
                    throw new ApiException(409, $"L'entité {handle} n'est plus une insertion de bloc.");

                var effectiveName = CadHelpers.GetEffectiveBlockName(br, tr, out _);
                if (!string.Equals(effectiveName, name, StringComparison.Ordinal))
                    throw new ApiException(409, $"L'occurrence {handle} ne correspond plus au type de bloc affiché.");
                if (tr.GetObject(br.BlockTableRecord, OpenMode.ForRead) is BlockTableRecord definition
                    && definition.IsFromExternalReference)
                    throw new ApiException(409, "Les occurrences de XRef ne peuvent pas être modifiées.");

                var propMap = new Dictionary<string, DynamicBlockReferenceProperty>(StringComparer.OrdinalIgnoreCase);
                try
                {
                    foreach (DynamicBlockReferenceProperty prop in br.DynamicBlockReferencePropertyCollection)
                    {
                        var pName = prop.PropertyName ?? "";
                        if (!string.IsNullOrEmpty(pName) && !propMap.ContainsKey(pName))
                            propMap[pName] = prop;
                    }
                }
                catch
                {
                    // Non-dynamic instance
                }

                int instanceApplied = 0;
                foreach (var (propName, valueEl) in requestedUpdates)
                {
                    if (!propMap.TryGetValue(propName, out var prop))
                    {
                        skipped.Add(new { handle, reason = $"Paramètre dynamique « {propName} » absent." });
                        continue;
                    }
                    if (prop.ReadOnly)
                    {
                        skipped.Add(new { handle, reason = $"Paramètre « {propName} » en lecture seule." });
                        continue;
                    }
                    SetDynamicPropertyValue(prop, valueEl);
                    instanceApplied++;
                    propertiesUpdated++;
                }

                if (instanceApplied > 0)
                {
                    br.RecordGraphicsModified(true);
                    updatedInstances.Add(BuildInstanceDto(br, tr));
                }
            }

            tr.Commit();
            doc.Editor.Regen();
            return new
            {
                success = true,
                updated = updatedInstances.Count,
                propertiesUpdated,
                skipped,
                instances = updatedInstances
            };
        });
    }

    public Task<object> BatchImportBlockInstancesAsync(JsonElement body)
    {
        var name = CadHelpers.GetString(body, "name").Trim();
        var expectedDocument = CadHelpers.GetString(body, "expectedDocument").Trim();
        var applyGeometry = CadHelpers.GetBool(body, "applyGeometry", true);
        var applyAttributes = CadHelpers.GetBool(body, "applyAttributes", true);
        var applyDynamicProperties = CadHelpers.GetBool(body, "applyDynamicProperties", true);

        if (string.IsNullOrEmpty(name))
            throw new ApiException(400, "Nom de bloc manquant.");
        if (!body.TryGetProperty("rows", out var rowsEl) || rowsEl.ValueKind != JsonValueKind.Array || rowsEl.GetArrayLength() == 0)
            throw new ApiException(400, "Aucune ligne Excel à importer.");
        if (rowsEl.GetArrayLength() > 5000)
            throw new ApiException(400, "L'import groupé est limité à 5 000 occurrences par lot.");

        var rowList = new List<JsonElement>();
        foreach (var item in rowsEl.EnumerateArray())
        {
            if (item.ValueKind == JsonValueKind.Object)
                rowList.Add(item.Clone());
        }
        if (rowList.Count == 0)
            throw new ApiException(400, "Aucune ligne valide détectée.");

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            CadHelpers.EnsureExpectedDocument(doc, expectedDocument, required: true);
            var db = doc.Database;
            using var tr = db.TransactionManager.StartTransaction();
            var layers = (LayerTable)tr.GetObject(db.LayerTableId, OpenMode.ForRead);

            var updatedInstances = new List<object>();
            var skipped = new List<object>();
            int attributesUpdated = 0;
            int dynamicPropsUpdated = 0;

            foreach (var row in rowList)
            {
                var handle = CadHelpers.GetString(row, "handle").Trim();
                if (string.IsNullOrEmpty(handle))
                {
                    skipped.Add(new { handle = "?", reason = "Handle manquant." });
                    continue;
                }
                if (!CadHelpers.TryResolveHandle(db, handle, out var instanceId))
                {
                    skipped.Add(new { handle, reason = "Handle introuvable dans ce dessin." });
                    continue;
                }
                if (tr.GetObject(instanceId, OpenMode.ForWrite) is not BlockReference br)
                {
                    skipped.Add(new { handle, reason = "L'entité n'est plus une insertion de bloc." });
                    continue;
                }

                var effectiveName = CadHelpers.GetEffectiveBlockName(br, tr, out _);
                if (!string.Equals(effectiveName, name, StringComparison.Ordinal))
                {
                    skipped.Add(new { handle, reason = $"Type différent (« {effectiveName} » au lieu de « {name} »)." });
                    continue;
                }
                if (tr.GetObject(br.BlockTableRecord, OpenMode.ForRead) is BlockTableRecord definition
                    && definition.IsFromExternalReference)
                {
                    skipped.Add(new { handle, reason = "Occurrence XRef en lecture seule." });
                    continue;
                }

                bool modifiedThisRow = false;

                if (applyGeometry)
                {
                    var layerName = CadHelpers.GetString(row, "layer").Trim();
                    if (!string.IsNullOrEmpty(layerName) && !string.Equals(br.Layer, layerName, StringComparison.Ordinal))
                    {
                        if (!layers.Has(layerName))
                            throw new ApiException(400, $"Le calque « {layerName} » (Handle {handle}) n'existe pas dans ce dessin.");
                        br.Layer = layerName;
                        modifiedThisRow = true;
                    }

                    var optX = GetOptionalFiniteDouble(row, "x");
                    var optY = GetOptionalFiniteDouble(row, "y");
                    var optZ = GetOptionalFiniteDouble(row, "z");
                    var optRotDeg = GetOptionalFiniteDouble(row, "rotationDegrees");
                    var optScaleX = GetOptionalFiniteDouble(row, "scaleX");
                    var optScaleY = GetOptionalFiniteDouble(row, "scaleY");
                    var optScaleZ = GetOptionalFiniteDouble(row, "scaleZ");

                    if (new[] { optScaleX, optScaleY, optScaleZ }.Any(s => s.HasValue && Math.Abs(s.Value) < 1e-12))
                        throw new ApiException(400, $"Les facteurs d'échelle doivent être non nuls (Handle {handle}).");

                    var oldPosition = br.Position;
                    var oldRotation = br.Rotation;
                    var oldScale = br.ScaleFactors;
                    var oldBlockTransform = br.BlockTransform;

                    var newPos = new Point3d(optX ?? oldPosition.X, optY ?? oldPosition.Y, optZ ?? oldPosition.Z);
                    var newRot = optRotDeg.HasValue ? optRotDeg.Value * Math.PI / 180.0 : oldRotation;
                    var newScale = new Scale3d(optScaleX ?? oldScale.X, optScaleY ?? oldScale.Y, optScaleZ ?? oldScale.Z);

                    bool transformChanged = oldPosition.DistanceTo(newPos) > 1e-9
                        || Math.Abs(oldRotation - newRot) > 1e-12
                        || Math.Abs(oldScale.X - newScale.X) > 1e-12
                        || Math.Abs(oldScale.Y - newScale.Y) > 1e-12
                        || Math.Abs(oldScale.Z - newScale.Z) > 1e-12;

                    if (transformChanged)
                    {
                        br.Position = newPos;
                        br.Rotation = newRot;
                        br.ScaleFactors = newScale;
                        TransformAttachedAttributes(tr, br, oldBlockTransform, oldScale);
                        modifiedThisRow = true;
                    }
                }

                if (applyAttributes && row.TryGetProperty("attributes", out var attrsEl) && attrsEl.ValueKind == JsonValueKind.Object)
                {
                    var attrMap = new Dictionary<string, AttributeReference>(StringComparer.OrdinalIgnoreCase);
                    foreach (ObjectId attrId in br.AttributeCollection)
                    {
                        if (tr.GetObject(attrId, OpenMode.ForRead) is AttributeReference attr && !string.IsNullOrEmpty(attr.Tag))
                            attrMap[attr.Tag] = attr;
                    }

                    foreach (var prop in attrsEl.EnumerateObject())
                    {
                        if (!attrMap.TryGetValue(prop.Name, out var attr)) continue;
                        var nextText = prop.Value.ValueKind switch
                        {
                            JsonValueKind.String => prop.Value.GetString() ?? "",
                            JsonValueKind.Null => "",
                            _ => prop.Value.GetRawText()
                        };
                        if (!string.Equals(attr.TextString ?? "", nextText, StringComparison.Ordinal))
                        {
                            attr.UpgradeOpen();
                            attr.TextString = nextText;
                            attributesUpdated++;
                            modifiedThisRow = true;
                        }
                    }
                }

                if (applyDynamicProperties && row.TryGetProperty("dynamicProperties", out var dynEl) && dynEl.ValueKind == JsonValueKind.Object)
                {
                    var propMap = new Dictionary<string, DynamicBlockReferenceProperty>(StringComparer.OrdinalIgnoreCase);
                    try
                    {
                        foreach (DynamicBlockReferenceProperty p in br.DynamicBlockReferencePropertyCollection)
                        {
                            var pName = p.PropertyName ?? "";
                            if (!string.IsNullOrEmpty(pName) && !propMap.ContainsKey(pName))
                                propMap[pName] = p;
                        }
                    }
                    catch
                    {
                    }

                    bool anyDynChanged = false;
                    foreach (var kv in dynEl.EnumerateObject())
                    {
                        if (!propMap.TryGetValue(kv.Name, out var dynProp) || dynProp.ReadOnly) continue;
                        var currentFormatted = FormatDynamicValue(dynProp.Value, dynProp.UnitsType.ToString());
                        var incomingText = ExtractJsonScalarText(kv.Value);
                        if (!string.Equals(currentFormatted ?? "", incomingText, StringComparison.Ordinal))
                        {
                            SetDynamicPropertyValue(dynProp, kv.Value);
                            dynamicPropsUpdated++;
                            anyDynChanged = true;
                            modifiedThisRow = true;
                        }
                    }
                    if (anyDynChanged)
                        br.RecordGraphicsModified(true);
                }

                if (modifiedThisRow)
                    updatedInstances.Add(BuildInstanceDto(br, tr));
            }

            tr.Commit();
            doc.Editor.Regen();
            return new
            {
                success = true,
                updated = updatedInstances.Count,
                attributesUpdated,
                dynamicPropsUpdated,
                skipped,
                instances = updatedInstances
            };
        });
    }

    private static string BuildAttributeSequenceValue(
        string format,
        string start,
        decimal numericStart,
        decimal decimalStep,
        long integerStep,
        int index)
    {
        if (format == "numeric")
        {
            var value = checked(numericStart + decimalStep * index);
            return value.ToString("0.############################", CultureInfo.InvariantCulture);
        }

        if (format == "alphabetic")
        {
            if (!TryParseAlphabetic(start, out var startIndex))
                throw new ApiException(400, "Le départ alphabétique doit contenir uniquement des lettres A à Z.");
            var value = checked(startIndex + integerStep * index);
            return ToAlphabetic(value, char.IsLower(start[0]));
        }

        var digitStart = start.Length;
        while (digitStart > 0 && start[digitStart - 1] >= '0' && start[digitStart - 1] <= '9')
            digitStart--;
        if (digitStart < start.Length)
        {
            if (!long.TryParse(start.Substring(digitStart), NumberStyles.None, CultureInfo.InvariantCulture, out var number))
                throw new ApiException(400, "La partie numérique du départ alphanumérique est trop grande.");
            var value = checked(number + integerStep * index);
            if (value < 0)
                throw new ApiException(400, "La séquence alphanumérique ne peut pas devenir négative.");
            return start.Substring(0, digitStart)
                + value.ToString($"D{start.Length - digitStart}", CultureInfo.InvariantCulture);
        }

        var letterStart = start.Length;
        while (letterStart > 0 && IsAsciiLetter(start[letterStart - 1]))
            letterStart--;
        var alphaStart = start.Substring(letterStart);
        if (!TryParseAlphabetic(alphaStart, out var alphaIndex))
            throw new ApiException(400, "Le départ alphanumérique doit se terminer par des lettres A à Z ou des chiffres.");
        var alphaValue = checked(alphaIndex + integerStep * index);
        return start.Substring(0, letterStart) + ToAlphabetic(alphaValue, char.IsLower(alphaStart[0]));
    }

    private static bool HasAlphanumericEnding(string value)
    {
        if (value.Length == 0) return false;
        var index = value.Length;
        while (index > 0 && value[index - 1] >= '0' && value[index - 1] <= '9')
            index--;
        if (index < value.Length) return true;
        while (index > 0 && IsAsciiLetter(value[index - 1]))
            index--;
        return index < value.Length;
    }

    private static bool IsAsciiLetter(char value) =>
        value is >= 'A' and <= 'Z' or >= 'a' and <= 'z';

    private static void TransformAttachedAttributes(
        Transaction tr,
        BlockReference blockReference,
        Matrix3d oldBlockTransform,
        Scale3d oldScale)
    {
        if (Math.Abs(oldScale.X) < 1e-12
            || Math.Abs(oldScale.Y) < 1e-12
            || Math.Abs(oldScale.Z) < 1e-12)
            throw new ApiException(409, "L'échelle actuelle du bloc est nulle; les attributs ne peuvent pas être transformés de façon fiable.");

        var newBlockTransform = blockReference.BlockTransform;
        var worldToOldBlock = oldBlockTransform.Inverse();
        foreach (ObjectId attributeId in blockReference.AttributeCollection)
        {
            if (tr.GetObject(attributeId, OpenMode.ForWrite) is not AttributeReference attribute)
                continue;
            attribute.TransformBy(worldToOldBlock);
            attribute.TransformBy(newBlockTransform);
        }
    }

    private static bool TryParseAlphabetic(string value, out long result)
    {
        result = 0;
        if (string.IsNullOrEmpty(value)) return false;
        foreach (var character in value)
        {
            var upper = char.ToUpperInvariant(character);
            if (upper is < 'A' or > 'Z') return false;
            var digit = upper - 'A' + 1;
            if (result > (long.MaxValue - digit) / 26) return false;
            result = result * 26 + digit;
        }
        return true;
    }

    private static string ToAlphabetic(long value, bool lowercase)
    {
        if (value < 1)
            throw new ApiException(400, "La séquence alphabétique ne peut pas descendre sous A.");
        var characters = new Stack<char>();
        while (value > 0)
        {
            value--;
            characters.Push((char)('A' + value % 26));
            value /= 26;
        }

        var result = new string(characters.ToArray());
        return lowercase ? result.ToLowerInvariant() : result;
    }

    private static double GetRequiredFiniteDouble(JsonElement body, string key)
    {
        var value = CadHelpers.GetDouble(body, key, double.NaN);
        if (!CadHelpers.IsFinite(value))
            throw new ApiException(400, $"La valeur « {key} » doit être un nombre fini.");
        return value;
    }

    private static double? GetOptionalFiniteDouble(JsonElement body, string key)
    {
        if (!body.TryGetProperty(key, out var element))
            return null;
        if (element.ValueKind == JsonValueKind.Null)
            return null;
        if (element.ValueKind == JsonValueKind.String && string.IsNullOrWhiteSpace(element.GetString()))
            return null;
        var value = CadHelpers.GetDouble(body, key, double.NaN);
        if (!CadHelpers.IsFinite(value))
            throw new ApiException(400, $"La valeur « {key} » doit être un nombre fini.");
        return value;
    }

    private static object BuildInstanceDto(BlockReference br, Transaction tr, string? rawNameOverride = null)
    {
        string raw = rawNameOverride ?? "";
        if (string.IsNullOrEmpty(raw))
            CadHelpers.GetEffectiveBlockName(br, tr, out raw);

        return new
        {
            handle = br.Handle.ToString(),
            x = br.Position.X,
            y = br.Position.Y,
            z = br.Position.Z,
            layer = br.Layer ?? "",
            scaleX = br.ScaleFactors.X,
            scaleY = br.ScaleFactors.Y,
            scaleZ = br.ScaleFactors.Z,
            rotation = br.Rotation,
            dynamicName = raw.StartsWith("*U", StringComparison.Ordinal) ? raw : "",
            isXref = false,
            attributes = ReadBlockAttributes(br, tr),
            dynamicProperties = ReadDynamicProperties(br)
        };
    }

    private static object BuildXrefInstanceDto(
        BlockReference br,
        Transaction xTr,
        string? rawNameOverride,
        CadHelpers.XrefPlacement placement)
    {
        string raw = rawNameOverride ?? "";
        if (string.IsNullOrEmpty(raw))
            CadHelpers.GetEffectiveBlockName(br, xTr, out raw);

        var worldPos = br.Position.TransformBy(placement.WorldTransform);
        var xUnit = Vector3d.XAxis.TransformBy(placement.WorldTransform);
        var yUnit = Vector3d.YAxis.TransformBy(placement.WorldTransform);
        var zUnit = Vector3d.ZAxis.TransformBy(placement.WorldTransform);
        double parentRot = Math.Atan2(xUnit.Y, xUnit.X);
        double worldRot = br.Rotation + parentRot;

        object? worldBoundsObj = null;
        try
        {
            var tb = CadHelpers.TransformBounds(br.GeometricExtents, placement.WorldTransform);
            worldBoundsObj = new
            {
                minX = tb.Min.X,
                minY = tb.Min.Y,
                minZ = tb.Min.Z,
                maxX = tb.Max.X,
                maxY = tb.Max.Y,
                maxZ = tb.Max.Z
            };
        }
        catch
        {
        }

        string handle = br.Handle.ToString();
        string rawLayer = string.IsNullOrWhiteSpace(br.Layer) ? "0" : br.Layer;

        return new
        {
            instanceKey = $"{string.Join(">", placement.XrefHandleChain)}:{handle}",
            handle,
            x = worldPos.X,
            y = worldPos.Y,
            z = worldPos.Z,
            layer = $"{placement.LeafXrefName}|{rawLayer}",
            layoutName = placement.HostLayoutName,
            scaleX = br.ScaleFactors.X * xUnit.Length,
            scaleY = br.ScaleFactors.Y * yUnit.Length,
            scaleZ = br.ScaleFactors.Z * zUnit.Length,
            rotation = worldRot,
            dynamicName = raw.StartsWith("*U", StringComparison.Ordinal) ? raw : "",
            isXref = true,
            xrefName = placement.XrefChainDisplay,
            xrefHandleChain = placement.XrefHandleChain,
            bounds = worldBoundsObj,
            attributes = ReadBlockAttributes(br, xTr),
            dynamicProperties = ReadDynamicProperties(br)
        };
    }

    private static List<Dictionary<string, object?>> ReadDynamicProperties(BlockReference br)
    {
        var list = new List<Dictionary<string, object?>>();
        try
        {
            foreach (DynamicBlockReferenceProperty prop in br.DynamicBlockReferencePropertyCollection)
            {
                var unitsType = prop.UnitsType.ToString();
                var formatted = FormatDynamicValue(prop.Value, unitsType);
                var allowed = new List<string>();
                try
                {
                    var allowedRaw = prop.GetAllowedValues();
                    if (allowedRaw != null)
                    {
                        foreach (var item in allowedRaw)
                        {
                            var text = FormatDynamicValue(item, unitsType);
                            if (text != null && !allowed.Contains(text, StringComparer.Ordinal))
                                allowed.Add(text);
                        }
                    }
                }
                catch
                {
                }

                list.Add(new Dictionary<string, object?>
                {
                    ["name"] = prop.PropertyName ?? "",
                    ["value"] = formatted,
                    ["unitsType"] = unitsType,
                    ["description"] = prop.Description ?? "",
                    ["readOnly"] = prop.ReadOnly,
                    ["show"] = prop.Show,
                    ["allowedValues"] = allowed
                });
            }
        }
        catch
        {
            // Non-dynamic block
        }
        return list;
    }

    private static string? FormatDynamicValue(object? rawValue, string unitsType)
    {
        if (rawValue == null) return null;
        if (rawValue is double d)
        {
            if (string.Equals(unitsType, "Angular", StringComparison.OrdinalIgnoreCase))
                d = Math.Round(d * 180.0 / Math.PI, 6);
            else
                d = Math.Round(d, 6);
            return d.ToString("0.######", CultureInfo.InvariantCulture);
        }
        if (rawValue is float f)
        {
            double df = f;
            if (string.Equals(unitsType, "Angular", StringComparison.OrdinalIgnoreCase))
                df = Math.Round(df * 180.0 / Math.PI, 6);
            return df.ToString("0.######", CultureInfo.InvariantCulture);
        }
        if (rawValue is IFormattable formattable)
            return formattable.ToString(null, CultureInfo.InvariantCulture);
        return rawValue.ToString();
    }

    private static string ExtractJsonScalarText(JsonElement el) => el.ValueKind switch
    {
        JsonValueKind.String => el.GetString() ?? "",
        JsonValueKind.Number => el.GetRawText(),
        JsonValueKind.True => "1",
        JsonValueKind.False => "0",
        JsonValueKind.Null => "",
        _ => el.GetRawText()
    };

    private static void SetDynamicPropertyValue(DynamicBlockReferenceProperty prop, JsonElement valueEl)
    {
        var unitsType = prop.UnitsType.ToString();
        var isAngular = string.Equals(unitsType, "Angular", StringComparison.OrdinalIgnoreCase);
        var incomingText = ExtractJsonScalarText(valueEl).Trim();

        object?[]? allowed = null;
        try
        {
            allowed = prop.GetAllowedValues();
        }
        catch
        {
        }

        if (allowed is { Length: > 0 })
        {
            foreach (var candidate in allowed)
            {
                var candidateText = FormatDynamicValue(candidate, unitsType) ?? "";
                if (string.Equals(candidateText, incomingText, StringComparison.OrdinalIgnoreCase))
                {
                    prop.Value = candidate;
                    return;
                }
                if (double.TryParse(incomingText.Replace(',', '.'), NumberStyles.Float, CultureInfo.InvariantCulture, out var parsedNum)
                    && double.TryParse(candidateText, NumberStyles.Float, CultureInfo.InvariantCulture, out var candNum)
                    && Math.Abs(parsedNum - candNum) < 1e-5)
                {
                    prop.Value = candidate;
                    return;
                }
            }

            var validList = allowed.Select(a => FormatDynamicValue(a, unitsType) ?? "").Where(s => s.Length > 0);
            throw new ApiException(400, $"Valeur « {incomingText} » non autorisée pour « {prop.PropertyName} ». Autorisées : {string.Join(", ", validList)}");
        }

        var currentType = prop.Value?.GetType();
        if (currentType == typeof(double) || currentType == typeof(float)
            || isAngular
            || string.Equals(unitsType, "Distance", StringComparison.OrdinalIgnoreCase)
            || string.Equals(unitsType, "Area", StringComparison.OrdinalIgnoreCase))
        {
            if (!double.TryParse(incomingText.Replace(',', '.'), NumberStyles.Float, CultureInfo.InvariantCulture, out var num) || !CadHelpers.IsFinite(num))
                throw new ApiException(400, $"La valeur de « {prop.PropertyName} » doit être un nombre valide.");
            if (isAngular)
                num = num * Math.PI / 180.0;
            prop.Value = currentType == typeof(float) ? (float)num : num;
            return;
        }

        if (currentType == typeof(short))
        {
            if (!short.TryParse(incomingText, NumberStyles.Integer, CultureInfo.InvariantCulture, out var sVal))
                throw new ApiException(400, $"La valeur de « {prop.PropertyName} » doit être un entier.");
            prop.Value = sVal;
            return;
        }

        if (currentType == typeof(int))
        {
            if (!int.TryParse(incomingText, NumberStyles.Integer, CultureInfo.InvariantCulture, out var iVal))
                throw new ApiException(400, $"La valeur de « {prop.PropertyName} » doit être un entier.");
            prop.Value = iVal;
            return;
        }

        if (currentType == typeof(bool))
        {
            bool bVal = incomingText.Equals("true", StringComparison.OrdinalIgnoreCase) || incomingText == "1";
            prop.Value = bVal;
            return;
        }

        prop.Value = incomingText;
    }

    private static (double dist, double offset) MeasureAlongCurve(Curve curve, Point3d point)
    {
        var closest = curve.GetClosestPointTo(point, false);
        double dist;
        try
        {
            dist = curve.GetDistAtPoint(closest);
        }
        catch
        {
            try
            {
                dist = curve.GetParameterAtPoint(closest);
            }
            catch
            {
                dist = curve.StartPoint.DistanceTo(closest);
            }
        }
        return (dist, point.DistanceTo(closest));
    }

    private static List<(string handle, BlockReference br, double x, double y, double curveDist)> OrderInstancesSpatially(
        List<(string handle, BlockReference br, double x, double y, double curveDist)> items,
        string sortMode,
        double tolerance,
        bool reverseOrder)
    {
        List<(string handle, BlockReference br, double x, double y, double curveDist)> ordered;
        switch (sortMode)
        {
            case "polyline":
                ordered = items
                    .OrderBy(i => i.curveDist)
                    .ThenBy(i => i.handle, StringComparer.OrdinalIgnoreCase)
                    .ToList();
                break;

            case "left_right_top_bottom":
            case "serpentine_lr":
            {
                bool serpentine = sortMode == "serpentine_lr";
                var byY = items.OrderByDescending(i => i.y).ThenBy(i => i.x).ToList();
                ordered = new List<(string handle, BlockReference br, double x, double y, double curveDist)>(items.Count);
                var rows = new List<List<(string handle, BlockReference br, double x, double y, double curveDist)>>();
                foreach (var item in byY)
                {
                    if (rows.Count == 0 || Math.Abs(rows[rows.Count - 1][0].y - item.y) > tolerance)
                        rows.Add(new List<(string, BlockReference, double, double, double)> { item });
                    else
                        rows[rows.Count - 1].Add(item);
                }
                for (int r = 0; r < rows.Count; r++)
                {
                    var row = rows[r];
                    var sortedRow = (serpentine && r % 2 == 1)
                        ? row.OrderByDescending(i => i.x).ThenByDescending(i => i.y)
                        : row.OrderBy(i => i.x).ThenByDescending(i => i.y);
                    ordered.AddRange(sortedRow);
                }
                break;
            }

            case "top_bottom_left_right":
            case "serpentine_tb":
            {
                bool serpentine = sortMode == "serpentine_tb";
                var byX = items.OrderBy(i => i.x).ThenByDescending(i => i.y).ToList();
                ordered = new List<(string handle, BlockReference br, double x, double y, double curveDist)>(items.Count);
                var cols = new List<List<(string handle, BlockReference br, double x, double y, double curveDist)>>();
                foreach (var item in byX)
                {
                    if (cols.Count == 0 || Math.Abs(cols[cols.Count - 1][0].x - item.x) > tolerance)
                        cols.Add(new List<(string, BlockReference, double, double, double)> { item });
                    else
                        cols[cols.Count - 1].Add(item);
                }
                for (int c = 0; c < cols.Count; c++)
                {
                    var col = cols[c];
                    var sortedCol = (serpentine && c % 2 == 1)
                        ? col.OrderBy(i => i.y).ThenBy(i => i.x)
                        : col.OrderByDescending(i => i.y).ThenBy(i => i.x);
                    ordered.AddRange(sortedCol);
                }
                break;
            }

            default:
                ordered = new List<(string handle, BlockReference br, double x, double y, double curveDist)>(items);
                break;
        }

        if (reverseOrder)
            ordered.Reverse();
        return ordered;
    }

    private static List<object> ReadBlockAttributes(BlockReference blockReference, Transaction tr)
    {
        var attributes = new List<object>();
        foreach (ObjectId attributeId in blockReference.AttributeCollection)
        {
            if (tr.GetObject(attributeId, OpenMode.ForRead) is AttributeReference attribute)
            {
                attributes.Add(new
                {
                    tag = attribute.Tag ?? "",
                    text = attribute.TextString ?? ""
                });
            }
        }
        return attributes;
    }

    public Task<object> HighlightBlocksAsync(JsonElement body)
    {
        if (!body.TryGetProperty("names", out var namesEl) || namesEl.ValueKind != JsonValueKind.Array)
            throw new ApiException(400, "Sélectionnez au moins un bloc à surligner.");

        var wanted = namesEl.EnumerateArray()
            .Where(x => x.ValueKind == JsonValueKind.String)
            .Select(x => x.GetString()?.Trim() ?? "")
            .Where(s => !string.IsNullOrEmpty(s))
            .Distinct(StringComparer.Ordinal)
            .ToList();

        if (wanted.Count == 0)
            throw new ApiException(400, "Sélectionnez au moins un bloc à surligner.");

        int maxFrames = CadHelpers.Clamp(CadHelpers.GetInt(body, "maxFrames", 2000), 1, 10000);
        double paddingPercent = CadHelpers.GetDouble(body, "paddingPercent", 5.0);
        int transparency = CadHelpers.GetInt(body, "transparency", 65);
        if (paddingPercent is < 0 or > 25)
            throw new ApiException(400, "La marge doit être comprise entre 0 et 25 %.");
        if (transparency is < 0 or > 90)
            throw new ApiException(400, "La transparence doit être comprise entre 0 et 90 %.");

        bool fillHatch = CadHelpers.GetBool(body, "fillHatch", false);
        string expectedDoc = CadHelpers.GetString(body, "expectedDocument").Trim();

        var sortedWanted = wanted.OrderBy(s => s, StringComparer.OrdinalIgnoreCase).ToList();
        var colors = new Dictionary<string, short>(StringComparer.Ordinal);
        for (int i = 0; i < sortedWanted.Count; i++)
            colors[sortedWanted[i]] = CadHelpers.HighlightColors[i % CadHelpers.HighlightColors.Length];

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            if (!string.IsNullOrEmpty(expectedDoc)
                && !Path.GetFileName(doc.Name).Equals(expectedDoc, StringComparison.OrdinalIgnoreCase))
            {
                throw new ApiException(409, "Le dessin actif a changé depuis le scan. Relancez le scan avant le surlignage.");
            }

            var db = doc.Database;
            int framed = 0, skipped = 0, hatchCreated = 0, hatchSkipped = 0;
            bool truncated = false;
            var errors = new List<string>();

            // Atomic Transaction: zero orphan hatches possible!
            using var tr = db.TransactionManager.StartTransaction();
            EnsureRegApp(db, tr);
            var layerId = EnsureHighlightLayer(db, tr);
            var cleanup = ClearHighlightFramesInTx(db, tr);

            var matching = new List<(string name, ObjectId layoutId, (double minX, double minY, double maxX, double maxY, bool usedFallback, string? fallbackReason) bounds)>();
            foreach (var layoutBtrId in CadHelpers.GetAllLayoutBlockIds(db, tr))
            {
                var layoutBtr = (BlockTableRecord)tr.GetObject(layoutBtrId, OpenMode.ForRead);
                foreach (ObjectId entId in layoutBtr)
                {
                    if (tr.GetObject(entId, OpenMode.ForRead) is not BlockReference br) continue;
                    var name = CadHelpers.GetEffectiveBlockName(br, tr, out _);
                    if (colors.ContainsKey(name))
                        matching.Add((name, layoutBtrId, GetHighlightBounds(br)));
                }
            }

            if (colors.Keys.Any(k => CadHelpers.TrySplitXrefBlockKey(k, out _, out _)))
            {
                var placements = CadHelpers.CollectXrefPlacements(db, tr);
                foreach (var placement in placements)
                {
                    try
                    {
                        using var xTr = placement.XrefDatabase.TransactionManager.StartTransaction();
                        if (xTr.GetObject(placement.XrefDatabase.BlockTableId, OpenMode.ForRead) is BlockTable xBt
                            && xBt.Has(BlockTableRecord.ModelSpace)
                            && xTr.GetObject(xBt[BlockTableRecord.ModelSpace], OpenMode.ForRead) is BlockTableRecord xMs)
                        {
                            foreach (ObjectId xEntId in xMs)
                            {
                                if (xTr.GetObject(xEntId, OpenMode.ForRead) is not BlockReference xBr || xBr.IsErased)
                                    continue;
                                var effName = CadHelpers.GetEffectiveBlockName(xBr, xTr, out _);
                                if (string.IsNullOrEmpty(effName)) continue;

                                string key = CadHelpers.MakeXrefBlockKey(placement.XrefChainDisplay, effName);
                                if (!colors.ContainsKey(key)) continue;

                                (double minX, double minY, double maxX, double maxY, bool usedFallback, string? fallbackReason) xBounds;
                                try
                                {
                                    var tb = CadHelpers.TransformBounds(xBr.GeometricExtents, placement.WorldTransform);
                                    xBounds = (tb.Min.X, tb.Min.Y, tb.Max.X, tb.Max.Y, false, null);
                                }
                                catch (Exception ex)
                                {
                                    var wp = xBr.Position.TransformBy(placement.WorldTransform);
                                    xBounds = (wp.X, wp.Y, wp.X, wp.Y, true, ex.Message);
                                }
                                matching.Add((key, placement.HostLayoutId, xBounds));
                            }
                        }
                        xTr.Commit();
                    }
                    catch
                    {
                        // Skip unreadable XRef
                    }
                }
            }

            if (matching.Count == 0)
                throw new ApiException(404, "Aucune occurrence correspondant aux types choisis n'a été trouvée dans le dessin actif.");

            byte alpha = (byte)CadHelpers.Clamp((int)Math.Round((100 - transparency) * 2.55), 0, 255);
            int fallbackFrames = 0;

            foreach (var (name, layoutId, bounds) in matching)
            {
                if (framed >= maxFrames)
                {
                    truncated = true;
                    continue;
                }

                Polyline? frame = null;
                BlockTableRecord? targetLayout = null;
                try
                {
                    double minX = bounds.minX, minY = bounds.minY;
                    double maxX = bounds.maxX, maxY = bounds.maxY;
                    double width = maxX - minX;
                    double height = maxY - minY;
                    double span = Math.Max(width, height);
                    double minSpan = Math.Max(span * 0.01, 0.01);
                    bool usedFallback = bounds.usedFallback;
                    if (width < minSpan)
                    {
                        double centerX = (minX + maxX) / 2;
                        minX = centerX - minSpan / 2;
                        maxX = centerX + minSpan / 2;
                        usedFallback = true;
                    }
                    if (height < minSpan)
                    {
                        double centerY = (minY + maxY) / 2;
                        minY = centerY - minSpan / 2;
                        maxY = centerY + minSpan / 2;
                        usedFallback = true;
                    }

                    if (usedFallback) fallbackFrames++;
                    if (bounds.fallbackReason is not null && errors.Count < 10)
                        errors.Add($"Étendues de bloc approximées : {bounds.fallbackReason}");
                    double pad = Math.Max(Math.Max(maxX - minX, maxY - minY) * (paddingPercent / 100.0), minSpan * 0.1);
                    frame = new Polyline(4) { Closed = true, LayerId = layerId, ColorIndex = colors[name] };
                    frame.AddVertexAt(0, new Point2d(minX - pad, minY - pad), 0, 0, 0);
                    frame.AddVertexAt(1, new Point2d(maxX + pad, minY - pad), 0, 0, 0);
                    frame.AddVertexAt(2, new Point2d(maxX + pad, maxY + pad), 0, 0, 0);
                    frame.AddVertexAt(3, new Point2d(minX - pad, maxY + pad), 0, 0, 0);
                    TagHighlightEntity(frame);

                    targetLayout = (BlockTableRecord)tr.GetObject(layoutId, OpenMode.ForWrite);
                    targetLayout.AppendEntity(frame);
                    tr.AddNewlyCreatedDBObject(frame, true);
                }
                catch (Exception ex)
                {
                    skipped++;
                    if (errors.Count < 10) errors.Add(ex.Message);
                    continue;
                }

                if (fillHatch && frame != null && targetLayout != null)
                {
                    try
                    {
                        var hatch = new Hatch
                        {
                            LayerId = layerId,
                            ColorIndex = colors[name],
                            Transparency = new Transparency(alpha),
                            Associative = false
                        };
                        hatch.SetHatchPattern(HatchPatternType.PreDefined, "SOLID");
                        TagHighlightEntity(hatch);
                        targetLayout.AppendEntity(hatch);
                        tr.AddNewlyCreatedDBObject(hatch, true);
                        hatch.AppendLoop(HatchLoopTypes.Outermost, new ObjectIdCollection { frame.ObjectId });
                        hatch.EvaluateHatch(true);
                        hatchCreated++;
                    }
                    catch (Exception ex)
                    {
                        hatchSkipped++;
                        if (errors.Count < 10) errors.Add(ex.Message);
                    }
                }
                framed++;
            }

            if (framed == 0)
            {
                var reason = errors.Count > 0 ? $" Détail : {errors[0]}" : "";
                throw new ApiException(422, $"Aucun cadre n'a pu être créé sur {matching.Count} occurrence(s).{reason}");
            }

            tr.Commit();
            doc.Editor.Regen();

            return new
            {
                success = true,
                layer = CadHelpers.HighlightLayer,
                framed,
                matched = matching.Count,
                colors,
                skipped,
                fallbackFrames,
                hatchCreated,
                hatchSkipped,
                truncated,
                unmanagedExisting = cleanup.unmanaged,
                cleanupErrors = cleanup.errors,
                errors
            };
        });
    }

    private static (double minX, double minY, double maxX, double maxY, bool usedFallback, string? fallbackReason) GetHighlightBounds(BlockReference blockReference)
    {
        string? fallbackReason = null;
        try
        {
            var extents = blockReference.GeometricExtents;
            var minX = extents.MinPoint.X;
            var minY = extents.MinPoint.Y;
            var maxX = extents.MaxPoint.X;
            var maxY = extents.MaxPoint.Y;
            if (CadHelpers.IsFinite(minX) && CadHelpers.IsFinite(minY)
                && CadHelpers.IsFinite(maxX) && CadHelpers.IsFinite(maxY)
                && maxX >= minX && maxY >= minY)
            {
                return (minX, minY, maxX, maxY, false, null);
            }
            fallbackReason = "Les étendues géométriques retournées sont invalides.";
        }
        catch (Autodesk.AutoCAD.Runtime.Exception ex)
        {
            fallbackReason = ex.Message;
        }

        var position = blockReference.Position;
        var scale = Math.Max(Math.Abs(blockReference.ScaleFactors.X), Math.Abs(blockReference.ScaleFactors.Y));
        var halfSize = Math.Max(scale, 1.0) / 2;
        return (
            position.X - halfSize,
            position.Y - halfSize,
            position.X + halfSize,
            position.Y + halfSize,
            true,
            fallbackReason);
    }

    public Task<object> ClearBlockHighlightsAsync(JsonElement body)
    {
        string expectedDoc = CadHelpers.GetString(body, "expectedDocument").Trim();

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            if (!string.IsNullOrEmpty(expectedDoc)
                && !Path.GetFileName(doc.Name).Equals(expectedDoc, StringComparison.OrdinalIgnoreCase))
            {
                throw new ApiException(409, "Le dessin actif a changé. Aucun élément de surlignage n'a été effacé.");
            }

            using var tr = doc.Database.TransactionManager.StartTransaction();
            var res = ClearHighlightFramesInTx(doc.Database, tr);
            tr.Commit();
            doc.Editor.Regen();

            return new
            {
                success = true,
                removed = res.removed,
                unmanaged = res.unmanaged,
                errors = res.errors
            };
        });
    }

    public Task<object> PreviewPurgeBlocksAsync()
    {
        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            using var tr = doc.Database.TransactionManager.StartTransaction();
            var names = GetPurgeableBlockNames(doc.Database, tr);
            tr.Commit();
            return new { success = true, names, count = names.Count };
        });
    }

    public Task<object> PurgeUnusedBlocksAsync(JsonElement body)
    {
        List<string>? requested = null;
        if (body.TryGetProperty("names", out var namesEl) && namesEl.ValueKind != JsonValueKind.Null)
        {
            if (namesEl.ValueKind != JsonValueKind.Array)
                throw new ApiException(400, "La liste des blocs à purger doit être un tableau.");
            requested = namesEl.EnumerateArray()
                .Select(x => x.GetString()?.Trim() ?? "")
                .Where(s => !string.IsNullOrEmpty(s))
                .ToList();
        }

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            using var tr = db.TransactionManager.StartTransaction();
            var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
            var purgeable = GetPurgeableBlockMap(db, tr);

            List<string> targets;
            if (requested == null)
            {
                targets = purgeable.Keys.OrderBy(s => s, StringComparer.Ordinal).ToList();
            }
            else
            {
                var invalid = requested.Where(n => !purgeable.ContainsKey(n)).Take(20).ToList();
                if (invalid.Count > 0)
                    throw new ApiException(400, "Blocs non purgeables (utilisés, anonymes ou absents) : " + string.Join(", ", invalid));
                targets = requested;
            }

            var purged = new List<string>();
            var failed = new List<string>();
            foreach (var name in targets)
            {
                if (!purgeable.TryGetValue(name, out var id))
                {
                    failed.Add(name);
                    continue;
                }
                try
                {
                    var obj = tr.GetObject(id, OpenMode.ForWrite);
                    obj.Erase();
                    purged.Add(name);
                }
                catch
                {
                    failed.Add(name);
                }
            }
            tr.Commit();
            doc.Editor.Regen();

            return new
            {
                success = failed.Count == 0,
                purgedCount = purged.Count,
                purged,
                error = failed.Count > 0 ? "Purge non effectuée : " + string.Join(", ", failed) : (string?)null
            };
        });
    }

    public Task<object> RunDeepPurgeAsync()
    {
        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            int totalPurged = 0;

            using var tr = db.TransactionManager.StartTransaction();
            for (int pass = 0; pass < 5; pass++)
            {
                var candidates = new ObjectIdCollection();
                CollectSymbolTableIds<BlockTable, BlockTableRecord>(db.BlockTableId, tr, candidates, btr => !btr.IsLayout && !btr.Name.StartsWith('*'));
                CollectSymbolTableIds<LayerTable, LayerTableRecord>(db.LayerTableId, tr, candidates, ltr => ltr.Name != "0");
                CollectSymbolTableIds<LinetypeTable, LinetypeTableRecord>(db.LinetypeTableId, tr, candidates, _ => true);
                CollectSymbolTableIds<TextStyleTable, TextStyleTableRecord>(db.TextStyleTableId, tr, candidates, r => !r.Name.Equals("Standard", StringComparison.OrdinalIgnoreCase));
                CollectSymbolTableIds<DimStyleTable, DimStyleTableRecord>(db.DimStyleTableId, tr, candidates, _ => true);
                CollectSymbolTableIds<RegAppTable, RegAppTableRecord>(db.RegAppTableId, tr, candidates, r => !r.Name.Equals("ACAD", StringComparison.OrdinalIgnoreCase));

                if (candidates.Count == 0) break;
                db.Purge(candidates);
                if (candidates.Count == 0) break;

                foreach (ObjectId id in candidates)
                {
                    try
                    {
                        var obj = tr.GetObject(id, OpenMode.ForWrite);
                        obj.Erase();
                        totalPurged++;
                    }
                    catch
                    {
                        // Ignore locked/protected symbol
                    }
                }
            }
            tr.Commit();
            doc.Editor.Regen();

            return new { success = true, purged = totalPurged };
        });
    }

    public async Task<object> RunDeepDrawingCleanupAsync(JsonElement body)
    {
        bool runAudit = CadHelpers.GetBool(body, "audit", true);
        bool fixAuditErrors = CadHelpers.GetBool(body, "fixErrors", true);
        bool runOverkill = CadHelpers.GetBool(body, "overkill", true);
        bool runPurge = CadHelpers.GetBool(body, "purge", true);
        bool purgeEmpty = CadHelpers.GetBool(body, "purgeEmpty", true);
        bool ignoreLayer = CadHelpers.GetBool(body, "ignoreLayer", false);
        bool ignoreColor = CadHelpers.GetBool(body, "ignoreColor", false);
        double tolerance = CadHelpers.Clamp(CadHelpers.GetDouble(body, "tolerance", 0.001), 1e-6, 100.0);

        var sw = System.Diagnostics.Stopwatch.StartNew();
        bool auditRan = false;
        string? auditError = null;

        // Phase 1: Initial Database Audit in AutoCAD command context
        if (runAudit)
        {
            try
            {
                await _runtime.ExecuteInCommandContextAsync(doc =>
                {
                    doc.Editor.Command("_.AUDIT", fixAuditErrors ? "_Y" : "_N");
                    return true;
                }, timeoutMs: 120000, bringToFront: false);
                auditRan = true;
            }
            catch (Exception ex)
            {
                auditError = ex.Message;
            }
        }

        // Phase 2 & 3: Empty Entity Cleanup + Overkill + Deep Multi-Pass Purge
        var stats = await _runtime.InvokeOnCadThreadAsync(doc =>
        {
            var db = doc.Database;
            int emptyRemoved = 0;
            int verticesCleaned = 0;
            int duplicatesRemoved = 0;
            int linesMerged = 0;
            int blocksPurged = 0;
            int layersPurged = 0;
            int stylesPurged = 0;
            int regAppsPurged = 0;
            int otherPurged = 0;
            int lockedLayerSkipped = 0;
            using (var tr = db.TransactionManager.StartTransaction())
            {
                var lockedLayers = new HashSet<ObjectId>();
                if (tr.GetObject(db.LayerTableId, OpenMode.ForRead) is LayerTable lt)
                {
                    foreach (ObjectId lid in lt)
                    {
                        if (tr.GetObject(lid, OpenMode.ForRead) is LayerTableRecord ltr && ltr.IsLocked)
                            lockedLayers.Add(lid);
                    }
                }

                if (purgeEmpty || runOverkill)
                {
                    long Q(double v) => (long)Math.Round(v / tolerance);
                    string PtKey(Point3d p) => $"{Q(p.X)},{Q(p.Y)},{Q(p.Z)}";
                    string Pt2Key(Point2d p) => $"{Q(p.X)},{Q(p.Y)}";

                    string StyleKey(Entity e) =>
                        $"{(ignoreLayer ? "*" : e.LayerId.ToString())}|{(ignoreColor ? "*" : e.Color.ToString())}|{e.LinetypeId}";

                    var layoutIds = CadHelpers.GetAllLayoutBlockIds(db, tr);
                    foreach (var layoutId in layoutIds)
                    {
                        if (tr.GetObject(layoutId, OpenMode.ForRead) is not BlockTableRecord layoutBtr)
                            continue;

                        var seenSignatures = new HashSet<string>(StringComparer.Ordinal);
                        var lineGroups = new Dictionary<string, List<(Line line, Vector3d dir, Vector3d perp, double t0, double t1)>>(StringComparer.Ordinal);

                        foreach (ObjectId entId in layoutBtr)
                        {
                            if (tr.GetObject(entId, OpenMode.ForRead) is not Entity ent || ent.IsErased)
                                continue;

                            if (lockedLayers.Contains(ent.LayerId))
                            {
                                lockedLayerSkipped++;
                                continue;
                            }

                            // 2a. Zero-length / Empty entity removal
                            if (purgeEmpty)
                            {
                                bool isEmpty = false;
                                try
                                {
                                    isEmpty = ent switch
                                    {
                                        Line ln => ln.Length <= tolerance,
                                        Polyline pl => pl.NumberOfVertices < 2 || pl.Length <= tolerance,
                                        Circle cir => cir.Radius <= tolerance,
                                        Arc arc => arc.Radius <= tolerance || arc.Length <= tolerance,
                                        DBText txt when ent is not AttributeReference => string.IsNullOrWhiteSpace(txt.TextString),
                                        MText mt => string.IsNullOrWhiteSpace(mt.Text) && string.IsNullOrWhiteSpace(mt.Contents),
                                        _ => false,
                                    };
                                }
                                catch
                                {
                                    isEmpty = false;
                                }

                                if (isEmpty)
                                {
                                    try
                                    {
                                        ent.UpgradeOpen();
                                        ent.Erase();
                                        emptyRemoved++;
                                        continue;
                                    }
                                    catch
                                    {
                                        // Skip unerasable entity
                                    }
                                }
                            }

                            if (!runOverkill) continue;

                            // 2b. Polyline duplicate & collinear vertex cleanup
                            if (ent is Polyline poly && poly.NumberOfVertices > 2)
                            {
                                try
                                {
                                    bool upgraded = false;
                                    for (int i = poly.NumberOfVertices - 1; i >= 1 && poly.NumberOfVertices > 2; i--)
                                    {
                                        var curr = poly.GetPoint2dAt(i);
                                        var prev = poly.GetPoint2dAt(i - 1);
                                        if (curr.GetDistanceTo(prev) <= tolerance && Math.Abs(poly.GetBulgeAt(i - 1)) <= 1e-6)
                                        {
                                            if (!upgraded) { poly.UpgradeOpen(); upgraded = true; }
                                            poly.RemoveVertexAt(i);
                                            verticesCleaned++;
                                        }
                                    }

                                    for (int i = poly.NumberOfVertices - 2; i >= 1 && poly.NumberOfVertices > 2; i--)
                                    {
                                        if (Math.Abs(poly.GetBulgeAt(i - 1)) > 1e-6 || Math.Abs(poly.GetBulgeAt(i)) > 1e-6)
                                            continue;

                                        var a = poly.GetPoint2dAt(i - 1);
                                        var b = poly.GetPoint2dAt(i);
                                        var c = poly.GetPoint2dAt(i + 1);
                                        var ac = c - a;
                                        double len = ac.Length;
                                        if (len <= tolerance) continue;

                                        double proj = (b - a).DotProduct(ac) / len;
                                        if (proj >= -tolerance && proj <= len + tolerance)
                                        {
                                            double crossDist = Math.Abs(ac.X * (b.Y - a.Y) - ac.Y * (b.X - a.X)) / len;
                                            if (crossDist <= tolerance)
                                            {
                                                if (!upgraded) { poly.UpgradeOpen(); upgraded = true; }
                                                poly.RemoveVertexAt(i);
                                                verticesCleaned++;
                                            }
                                        }
                                    }
                                }
                                catch
                                {
                                    // Skip vertex optimization on constrained polylines
                                }
                            }

                            // 2c. Exact duplicate entity removal
                            string? sig = null;
                            try
                            {
                                if (ent is Line lineEnt)
                                {
                                    var a = PtKey(lineEnt.StartPoint);
                                    var b = PtKey(lineEnt.EndPoint);
                                    sig = string.CompareOrdinal(a, b) <= 0
                                        ? $"L|{StyleKey(ent)}|{a}|{b}"
                                        : $"L|{StyleKey(ent)}|{b}|{a}";
                                }
                                else if (ent is Polyline plEnt)
                                {
                                    var fwd = new List<string>(plEnt.NumberOfVertices);
                                    var rev = new List<string>(plEnt.NumberOfVertices);
                                    for (int i = 0; i < plEnt.NumberOfVertices; i++)
                                        fwd.Add($"{Pt2Key(plEnt.GetPoint2dAt(i))}:{Math.Round(plEnt.GetBulgeAt(i), 4)}");
                                    for (int i = plEnt.NumberOfVertices - 1; i >= 0; i--)
                                    {
                                        double revBulge = i > 0 ? -plEnt.GetBulgeAt(i - 1) : 0.0;
                                        rev.Add($"{Pt2Key(plEnt.GetPoint2dAt(i))}:{Math.Round(revBulge, 4)}");
                                    }
                                    var sFwd = string.Join(";", fwd);
                                    var sRev = string.Join(";", rev);
                                    var geom = string.CompareOrdinal(sFwd, sRev) <= 0 ? sFwd : sRev;
                                    sig = $"PL|{StyleKey(ent)}|{plEnt.Closed}|{Q(plEnt.Elevation)}|{geom}";
                                }
                                else if (ent is Circle cirEnt)
                                {
                                    sig = $"C|{StyleKey(ent)}|{PtKey(cirEnt.Center)}|{Q(cirEnt.Radius)}|{Math.Round(cirEnt.Normal.X, 3)},{Math.Round(cirEnt.Normal.Y, 3)},{Math.Round(cirEnt.Normal.Z, 3)}";
                                }
                                else if (ent is Arc arcEnt)
                                {
                                    sig = $"A|{StyleKey(ent)}|{PtKey(arcEnt.Center)}|{Q(arcEnt.Radius)}|{Math.Round(arcEnt.StartAngle, 4)}|{Math.Round(arcEnt.EndAngle, 4)}";
                                }
                                else if (ent is DBPoint ptEnt)
                                {
                                    sig = $"PT|{StyleKey(ent)}|{PtKey(ptEnt.Position)}";
                                }
                                else if (ent is DBText txtEnt && ent is not AttributeReference)
                                {
                                    sig = $"T|{StyleKey(ent)}|{PtKey(txtEnt.Position)}|{Q(txtEnt.Height)}|{txtEnt.TextString.Trim()}";
                                }
                                else if (ent is MText mtEnt)
                                {
                                    var txt = (!string.IsNullOrWhiteSpace(mtEnt.Text) ? mtEnt.Text : mtEnt.Contents).Trim();
                                    sig = $"MT|{StyleKey(ent)}|{PtKey(mtEnt.Location)}|{Q(mtEnt.TextHeight)}|{txt}";
                                }
                                else if (ent is not Table && ent is BlockReference brEnt)
                                {
                                    var attParts = new List<string>();
                                    foreach (ObjectId attId in brEnt.AttributeCollection)
                                    {
                                        if (tr.GetObject(attId, OpenMode.ForRead) is AttributeReference att && !att.IsErased)
                                            attParts.Add($"{att.Tag}={att.TextString}");
                                    }
                                    attParts.Sort(StringComparer.Ordinal);
                                    sig = $"BR|{StyleKey(ent)}|{brEnt.BlockTableRecord}|{PtKey(brEnt.Position)}|{Math.Round(brEnt.Rotation, 4)}|{Math.Round(brEnt.ScaleFactors.X, 4)},{Math.Round(brEnt.ScaleFactors.Y, 4)},{Math.Round(brEnt.ScaleFactors.Z, 4)}|{string.Join(";", attParts)}";
                                }
                            }
                            catch
                            {
                                sig = null;
                            }

                            if (sig != null && !seenSignatures.Add(sig))
                            {
                                try
                                {
                                    ent.UpgradeOpen();
                                    ent.Erase();
                                    duplicatesRemoved++;
                                    continue;
                                }
                                catch
                                {
                                    // Skip unerasable entity
                                }
                            }

                            // Track surviving lines for collinear overlap merging
                            if (ent is Line survivingLine && (survivingLine.EndPoint - survivingLine.StartPoint).Length > tolerance)
                            {
                                var dir = (survivingLine.EndPoint - survivingLine.StartPoint).GetNormal();
                                if (dir.X < -1e-7
                                    || (Math.Abs(dir.X) <= 1e-7 && dir.Y < -1e-7)
                                    || (Math.Abs(dir.X) <= 1e-7 && Math.Abs(dir.Y) <= 1e-7 && dir.Z < 0))
                                {
                                    dir = -dir;
                                }

                                var sVec = survivingLine.StartPoint.GetAsVector();
                                double tStart = sVec.DotProduct(dir);
                                double tEnd = survivingLine.EndPoint.GetAsVector().DotProduct(dir);
                                var perp = sVec - dir * tStart;

                                string gKey = $"{StyleKey(survivingLine)}|{Math.Round(dir.X, 4)},{Math.Round(dir.Y, 4)},{Math.Round(dir.Z, 4)}|{Q(perp.X)},{Q(perp.Y)},{Q(perp.Z)}";
                                if (!lineGroups.TryGetValue(gKey, out var group))
                                {
                                    group = new List<(Line, Vector3d, Vector3d, double, double)>();
                                    lineGroups[gKey] = group;
                                }
                                group.Add((survivingLine, dir, perp, Math.Min(tStart, tEnd), Math.Max(tStart, tEnd)));
                            }
                        }

                        // 2d. Merge collinear overlapping / touching lines
                        if (runOverkill)
                        {
                            foreach (var group in lineGroups.Values)
                            {
                                if (group.Count < 2) continue;
                                group.Sort((a, b) => a.t0.CompareTo(b.t0));

                                var anchor = group[0];
                                double curStart = anchor.t0;
                                double curEnd = anchor.t1;
                                var curLine = anchor.line;
                                bool curModified = false;

                                for (int i = 1; i < group.Count; i++)
                                {
                                    var next = group[i];
                                    if (next.t0 <= curEnd + tolerance)
                                    {
                                        if (next.t1 > curEnd)
                                        {
                                            curEnd = next.t1;
                                            curModified = true;
                                        }
                                        try
                                        {
                                            next.line.UpgradeOpen();
                                            next.line.Erase();
                                            linesMerged++;
                                        }
                                        catch
                                        {
                                            // Ignore unerasable line
                                        }
                                    }
                                    else
                                    {
                                        if (curModified)
                                        {
                                            ApplyMergedLineSpan(curLine, anchor.perp, anchor.dir, curStart, curEnd);
                                        }
                                        anchor = next;
                                        curLine = next.line;
                                        curStart = next.t0;
                                        curEnd = next.t1;
                                        curModified = false;
                                    }
                                }

                                if (curModified)
                                {
                                    ApplyMergedLineSpan(curLine, anchor.perp, anchor.dir, curStart, curEnd);
                                }
                            }
                        }
                    }
                }

                // 3. Multi-pass deep purge across all symbol tables and dictionaries
                if (runPurge)
                {
                    var protectedLinetypes = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { "ByLayer", "ByBlock", "Continuous" };
                    var protectedStyles = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { "Standard" };
                    var protectedMaterials = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { "Global", "ByLayer", "ByBlock" };

                    for (int pass = 0; pass < 10; pass++)
                    {
                        var candidates = new ObjectIdCollection();
                        CollectSymbolTableIds<BlockTable, BlockTableRecord>(db.BlockTableId, tr, candidates, btr => !btr.IsLayout && !btr.Name.StartsWith('*'));
                        CollectSymbolTableIds<LayerTable, LayerTableRecord>(db.LayerTableId, tr, candidates, ltr => !ltr.Name.Equals("0", StringComparison.OrdinalIgnoreCase) && !ltr.Name.Equals("Defpoints", StringComparison.OrdinalIgnoreCase));
                        CollectSymbolTableIds<LinetypeTable, LinetypeTableRecord>(db.LinetypeTableId, tr, candidates, r => !protectedLinetypes.Contains(r.Name));
                        CollectSymbolTableIds<TextStyleTable, TextStyleTableRecord>(db.TextStyleTableId, tr, candidates, r => !protectedStyles.Contains(r.Name));
                        CollectSymbolTableIds<DimStyleTable, DimStyleTableRecord>(db.DimStyleTableId, tr, candidates, r => !protectedStyles.Contains(r.Name));
                        CollectSymbolTableIds<RegAppTable, RegAppTableRecord>(db.RegAppTableId, tr, candidates, r => !r.Name.Equals("ACAD", StringComparison.OrdinalIgnoreCase));
                        CollectDictionaryIds(db.MLeaderStyleDictionaryId, tr, candidates, protectedStyles);
                        CollectDictionaryIds(db.TableStyleDictionaryId, tr, candidates, protectedStyles);
                        CollectDictionaryIds(db.MaterialDictionaryId, tr, candidates, protectedMaterials);
                        CollectDictionaryIds(db.GroupDictionaryId, tr, candidates);

                        if (candidates.Count == 0) break;
                        db.Purge(candidates);
                        if (candidates.Count == 0) break;

                        int erasedThisPass = 0;
                        foreach (ObjectId id in candidates)
                        {
                            try
                            {
                                var obj = tr.GetObject(id, OpenMode.ForWrite);
                                switch (obj)
                                {
                                    case BlockTableRecord: blocksPurged++; break;
                                    case LayerTableRecord: layersPurged++; break;
                                    case RegAppTableRecord: regAppsPurged++; break;
                                    case LinetypeTableRecord:
                                    case TextStyleTableRecord:
                                    case DimStyleTableRecord:
                                    case MLeaderStyle:
                                    case TableStyle:
                                        stylesPurged++;
                                        break;
                                    default:
                                        otherPurged++;
                                        break;
                                }
                                obj.Erase();
                                erasedThisPass++;
                            }
                            catch
                            {
                                // Ignore locked or protected object
                            }
                        }

                        if (erasedThisPass == 0) break;
                    }
                }

                tr.Commit();
            }

            doc.Editor.Regen();
            doc.Editor.UpdateScreen();

            return new
            {
                document = Path.GetFileName(doc.Name),
                emptyRemoved,
                verticesCleaned,
                duplicatesRemoved,
                linesMerged,
                lockedLayerSkipped,
                blocksPurged,
                layersPurged,
                stylesPurged,
                regAppsPurged,
                otherPurged,
            };
        });

        // Phase 4: Final verification audit pass if entities were altered
        if (runAudit && auditRan && (stats.duplicatesRemoved > 0 || stats.linesMerged > 0 || stats.emptyRemoved > 0))
        {
            try
            {
                await _runtime.ExecuteInCommandContextAsync(doc =>
                {
                    doc.Editor.Command("_.AUDIT", fixAuditErrors ? "_Y" : "_N");
                    return true;
                }, timeoutMs: 120000, bringToFront: false);
            }
            catch
            {
                // Keep primary audit status
            }
        }

        sw.Stop();

        int totalPurged = stats.blocksPurged + stats.layersPurged + stats.stylesPurged + stats.regAppsPurged + stats.otherPurged;
        return new
        {
            success = true,
            document = stats.document,
            elapsedMs = sw.ElapsedMilliseconds,
            auditRan,
            auditError,
            emptyRemoved = stats.emptyRemoved,
            verticesCleaned = stats.verticesCleaned,
            duplicatesRemoved = stats.duplicatesRemoved,
            linesMerged = stats.linesMerged,
            lockedLayerSkipped = stats.lockedLayerSkipped,
            totalPurged,
            purged = totalPurged,
            breakdown = new
            {
                blocks = stats.blocksPurged,
                layers = stats.layersPurged,
                styles = stats.stylesPurged,
                regApps = stats.regAppsPurged,
                other = stats.otherPurged,
            }
        };
    }

    private static void ApplyMergedLineSpan(Line line, Vector3d perp, Vector3d dir, double tStart, double tEnd)
    {
        try
        {
            line.UpgradeOpen();
            line.StartPoint = Point3d.Origin + perp + dir * tStart;
            line.EndPoint = Point3d.Origin + perp + dir * tEnd;
        }
        catch
        {
            // Ignore unmodifiable line
        }
    }

    private static void CollectDictionaryIds(
        ObjectId dictId,
        Transaction tr,
        ObjectIdCollection target,
        HashSet<string>? protectedNames = null)
    {
        if (dictId.IsNull || tr.GetObject(dictId, OpenMode.ForRead) is not DBDictionary dict) return;
        foreach (DBDictionaryEntry entry in dict)
        {
            if (protectedNames != null && protectedNames.Contains(entry.Key))
                continue;
            if (!entry.Value.IsNull && !entry.Value.IsErased)
                target.Add(entry.Value);
        }
    }

    public Task<object> RenameBlockAsync(JsonElement body)
    {
        var oldName = CadHelpers.GetString(body, "oldName").Trim();
        var newName = CadHelpers.GetString(body, "newName").Trim();
        if (string.IsNullOrEmpty(oldName) || string.IsNullOrEmpty(newName))
            throw new ApiException(400, "Noms de bloc manquants.");

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            using var tr = db.TransactionManager.StartTransaction();
            var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
            if (!bt.Has(oldName))
                throw new ApiException(404, $"Bloc introuvable : {oldName}");
            if (bt.Has(newName) && !oldName.Equals(newName, StringComparison.Ordinal))
                throw new ApiException(409, $"Nom de bloc déjà utilisé : {newName}");

            var btr = (BlockTableRecord)tr.GetObject(bt[oldName], OpenMode.ForRead);
            if (btr.IsFromExternalReference || btr.IsDependent)
                throw new ApiException(409, "Les blocs provenant d'une référence externe (XRef) ne peuvent pas être renommés.");
            btr.UpgradeOpen();
            btr.Name = newName;
            tr.Commit();
            return new { success = true };
        });
    }

    public Task<object> BatchRenameBlocksAsync(JsonElement body)
    {
        if (!body.TryGetProperty("items", out var itemsEl) || itemsEl.ValueKind != JsonValueKind.Array || itemsEl.GetArrayLength() == 0)
            throw new ApiException(400, "Aucun renommage à appliquer.");
        bool dryRun = CadHelpers.GetBool(body, "dryRun", false);

        var pairs = new List<(string oldName, string newName)>();
        foreach (var item in itemsEl.EnumerateArray())
        {
            var oldName = CadHelpers.GetString(item, "oldName").Trim();
            var newName = CadHelpers.GetString(item, "newName").Trim();
            if (string.IsNullOrEmpty(oldName) || string.IsNullOrEmpty(newName))
                throw new ApiException(400, "Noms de bloc manquants.");
            pairs.Add((oldName, newName));
        }

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            using var tr = db.TransactionManager.StartTransaction();
            var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);

            var existing = new HashSet<string>(StringComparer.Ordinal);
            var protectedXrefs = new HashSet<string>(StringComparer.Ordinal);
            foreach (ObjectId id in bt)
            {
                if (tr.GetObject(id, OpenMode.ForRead) is BlockTableRecord btr)
                {
                    existing.Add(btr.Name);
                    if (btr.IsFromExternalReference || btr.IsDependent)
                        protectedXrefs.Add(btr.Name);
                }
            }

            var xrefBlocked = pairs.Where(p => protectedXrefs.Contains(p.oldName) || CadHelpers.TrySplitXrefBlockKey(p.oldName, out _, out _))
                .Select(p => p.oldName).Take(20).ToList();
            if (xrefBlocked.Count > 0)
                throw new ApiException(409, "Les blocs provenant d'une XRef ne peuvent pas être renommés : " + string.Join(", ", xrefBlocked));

            var sources = pairs.Where(p => p.oldName != p.newName).Select(p => p.oldName).ToHashSet(StringComparer.Ordinal);
            var missing = pairs.Where(p => !existing.Contains(p.oldName)).Select(p => p.oldName).Take(20).ToList();
            if (missing.Count > 0)
                throw new ApiException(404, "Définitions introuvables : " + string.Join(", ", missing));

            var planned = new List<object>();
            var plannedPairs = new List<(string oldName, string newName)>();
            var seenTargets = new HashSet<string>(StringComparer.Ordinal);

            foreach (var (oldName, newName) in pairs)
            {
                if (oldName == newName) continue;
                if (!seenTargets.Add(newName))
                    throw new ApiException(400, $"Nom cible dupliqué : {newName}");
                if (existing.Contains(newName) && !sources.Contains(newName))
                    throw new ApiException(409, $"Nom de bloc déjà utilisé : {newName}");
                if (sources.Contains(newName))
                    throw new ApiException(400, $"Renommage en chaîne non pris en charge ({oldName} -> {newName}).");

                planned.Add(new { oldName, newName });
                plannedPairs.Add((oldName, newName));
            }

            if (dryRun)
            {
                tr.Commit();
                return new { success = true, dryRun = true, planned, count = planned.Count, applied = 0 };
            }

            // Transaction guarantees full rollback if any rename fails!
            foreach (var (oldName, newName) in plannedPairs)
            {
                var btr = (BlockTableRecord)tr.GetObject(bt[oldName], OpenMode.ForWrite);
                btr.Name = newName;
            }
            tr.Commit();

            return new { success = true, dryRun = false, planned, count = planned.Count, applied = planned.Count };
        });
    }

    public Task<object> ExportWBlockAsync(JsonElement body)
    {
        var blockName = CadHelpers.GetString(body, "blockName").Trim();
        if (string.IsNullOrEmpty(blockName))
            blockName = CadHelpers.GetString(body, "name").Trim();
        var outputPath = CadHelpers.GetString(body, "outputPath").Trim();

        if (string.IsNullOrEmpty(blockName) || string.IsNullOrEmpty(outputPath))
            throw new ApiException(400, "Nom de bloc ou chemin d'export manquant.");

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            ExportSingleBlock(doc.Database, blockName, outputPath);
            return new { success = true, path = outputPath };
        });
    }

    public Task<object> BatchExportWBlocksAsync(JsonElement body)
    {
        if (!body.TryGetProperty("items", out var itemsEl) || itemsEl.ValueKind != JsonValueKind.Array || itemsEl.GetArrayLength() == 0)
            throw new ApiException(400, "Aucun bloc à exporter.");
        var exportDir = CadHelpers.GetString(body, "exportDir").Trim();

        var items = new List<(string name, string outputPath)>();
        foreach (var item in itemsEl.EnumerateArray())
        {
            items.Add((CadHelpers.GetString(item, "name"), CadHelpers.GetString(item, "outputPath")));
        }

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var exported = new List<string>();
            var errors = new List<string>();
            foreach (var (name, outputPath) in items)
            {
                try
                {
                    ExportSingleBlock(doc.Database, name, outputPath);
                    exported.Add(outputPath);
                }
                catch (Exception ex)
                {
                    errors.Add($"{name}: {ex.Message}");
                }
            }
            return new
            {
                success = errors.Count == 0,
                exported,
                exportDir,
                error = errors.Count > 0 ? string.Join("; ", errors) : (string?)null
            };
        });
    }

    private static void ExportSingleBlock(Database db, string blockName, string outputPath)
    {
        using var tr = db.TransactionManager.StartTransaction();
        var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
        if (!bt.Has(blockName))
            throw new ApiException(404, $"Bloc introuvable : {blockName}");
        ObjectId btrId = bt[blockName];
        tr.Commit();

        using var outDb = db.Wblock(btrId);
        outDb.SaveAs(outputPath, DwgVersion.Current);
    }

    private static void CollectSymbolTableIds<TTable, TRecord>(
        ObjectId tableId,
        Transaction tr,
        ObjectIdCollection target,
        Func<TRecord, bool> predicate)
        where TTable : SymbolTable
        where TRecord : SymbolTableRecord
    {
        if (tr.GetObject(tableId, OpenMode.ForRead) is not TTable table) return;
        foreach (ObjectId id in table)
        {
            if (tr.GetObject(id, OpenMode.ForRead) is TRecord rec && predicate(rec))
                target.Add(id);
        }
    }

    private static Dictionary<string, ObjectId> GetPurgeableBlockMap(Database db, Transaction tr)
    {
        var candidates = new ObjectIdCollection();
        var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
        foreach (ObjectId id in bt)
        {
            if (tr.GetObject(id, OpenMode.ForRead) is BlockTableRecord btr
                && !btr.IsLayout
                && !btr.IsFromExternalReference
                && !btr.Name.StartsWith('*'))
            {
                candidates.Add(id);
            }
        }
        db.Purge(candidates);

        var result = new Dictionary<string, ObjectId>(StringComparer.Ordinal);
        foreach (ObjectId id in candidates)
        {
            if (tr.GetObject(id, OpenMode.ForRead) is BlockTableRecord btr)
                result[btr.Name] = id;
        }
        return result;
    }

    private static List<string> GetPurgeableBlockNames(Database db, Transaction tr)
        => GetPurgeableBlockMap(db, tr).Keys.OrderBy(s => s, StringComparer.Ordinal).ToList();

    private static void EnsureRegApp(Database db, Transaction tr)
    {
        var rat = (RegAppTable)tr.GetObject(db.RegAppTableId, OpenMode.ForRead);
        if (rat.Has(CadHelpers.HighlightAppId)) return;
        rat.UpgradeOpen();
        var rec = new RegAppTableRecord { Name = CadHelpers.HighlightAppId };
        rat.Add(rec);
        tr.AddNewlyCreatedDBObject(rec, true);
    }

    private static ObjectId EnsureHighlightLayer(Database db, Transaction tr)
    {
        var lt = (LayerTable)tr.GetObject(db.LayerTableId, OpenMode.ForRead);
        LayerTableRecord rec;
        if (lt.Has(CadHelpers.HighlightLayer))
        {
            rec = (LayerTableRecord)tr.GetObject(lt[CadHelpers.HighlightLayer], OpenMode.ForWrite);
        }
        else
        {
            lt.UpgradeOpen();
            rec = new LayerTableRecord { Name = CadHelpers.HighlightLayer };
            lt.Add(rec);
            tr.AddNewlyCreatedDBObject(rec, true);
        }
        rec.IsPlottable = false;
        return rec.ObjectId;
    }

    private static void TagHighlightEntity(DBObject obj)
    {
        obj.XData = new ResultBuffer(
            new TypedValue((int)DxfCode.ExtendedDataRegAppName, CadHelpers.HighlightAppId),
            new TypedValue((int)DxfCode.ExtendedDataAsciiString, CadHelpers.HighlightXDataMarker)
        );
    }

    private static (int removed, int unmanaged, List<string> errors) ClearHighlightFramesInTx(Database db, Transaction tr)
    {
        int removed = 0, unmanaged = 0;
        var errors = new List<string>();
        var toErase = new List<(Entity ent, bool isHatch)>();

        foreach (var layoutBtrId in CadHelpers.GetAllLayoutBlockIds(db, tr))
        {
            var layoutBtr = (BlockTableRecord)tr.GetObject(layoutBtrId, OpenMode.ForRead);
            foreach (ObjectId id in layoutBtr)
            {
                if (tr.GetObject(id, OpenMode.ForRead) is not Entity ent) continue;
                if (!string.Equals(ent.Layer, CadHelpers.HighlightLayer, StringComparison.OrdinalIgnoreCase))
                    continue;

                bool isManaged = false;
                var rb = ent.GetXDataForApplication(CadHelpers.HighlightAppId);
                if (rb != null)
                {
                    foreach (TypedValue tv in rb)
                    {
                        if (tv.TypeCode == (int)DxfCode.ExtendedDataAsciiString
                            && string.Equals(tv.Value?.ToString(), CadHelpers.HighlightXDataMarker, StringComparison.Ordinal))
                        {
                            isManaged = true;
                            break;
                        }
                    }
                    rb.Dispose();
                }

                if (isManaged)
                    toErase.Add((ent, ent is Hatch));
                else
                    unmanaged++;
            }
        }

        // Erase hatches before frames
        foreach (var item in toErase.OrderByDescending(x => x.isHatch))
        {
            try
            {
                item.ent.UpgradeOpen();
                item.ent.Erase();
                removed++;
            }
            catch (Exception ex)
            {
                if (errors.Count < 10) errors.Add(ex.Message);
            }
        }

        return (removed, unmanaged, errors);
    }

    public Task<object> InspectExternalDrawingBlocksAsync(JsonElement body)
    {
        string sourceType = CadHelpers.GetString(body, "sourceType").Trim().ToLowerInvariant();
        string drawing = CadHelpers.GetString(body, "drawing").Trim();
        if (string.IsNullOrEmpty(drawing))
            drawing = CadHelpers.GetString(body, "filePath").Trim();
        if (string.IsNullOrEmpty(drawing))
            drawing = CadHelpers.GetString(body, "drawingName").Trim();

        if (string.IsNullOrEmpty(drawing))
            throw new ApiException(400, "Veuillez indiquer un dessin ouvert ou un fichier DWG/DXF à inspecter.");

        bool includePreviews = CadHelpers.GetBool(body, "includePreviews", true);
        int maxPreviewCount = CadHelpers.Clamp(CadHelpers.GetInt(body, "maxPreviewCount", 60), 0, 120);
        string filter = CadHelpers.GetString(body, "filter").Trim();

        // Check lock-free snapshot first: if it's a closed file on disk, read off-thread without touching CAD UI.
        var snap = _runtime.GetSnapshot();
        var normQuery = CadHelpers.NormalizePathKey(drawing);
        var fileNameQuery = Path.GetFileName(drawing);
        bool matchesOpenDoc = snap.open_documents.Any(d =>
            (!string.IsNullOrEmpty(d.path) && CadHelpers.NormalizePathKey(d.path) == normQuery)
            || (!string.IsNullOrEmpty(d.name) && d.name.Equals(fileNameQuery, StringComparison.OrdinalIgnoreCase)));

        if (sourceType != "open_document" && !matchesOpenDoc && File.Exists(drawing))
        {
            return Task.Run<object>(() =>
            {
                using var sideDb = new Database(false, true);
                if (Path.GetExtension(drawing).Equals(".dxf", StringComparison.OrdinalIgnoreCase))
                    sideDb.DxfIn(drawing, null);
                else
                    sideDb.ReadDwgFile(drawing, FileOpenMode.OpenForReadAndAllShare, true, "");

                return ExtractDrawingBlocksSummary(
                    sideDb,
                    Path.GetFileName(drawing),
                    Path.GetFullPath(drawing),
                    includePreviews,
                    maxPreviewCount,
                    filter);
            });
        }

        return _runtime.InvokeOnCadThreadAsync<object>(activeDoc =>
        {
            var openDoc = FindOpenDocument(drawing, excludeDoc: null);
            if (openDoc != null)
            {
                var docPath = openDoc.Database?.Filename ?? openDoc.Name ?? drawing;
                return ExtractDrawingBlocksSummary(
                    openDoc.Database!,
                    Path.GetFileName(openDoc.Name),
                    docPath,
                    includePreviews,
                    maxPreviewCount,
                    filter);
            }

            if (File.Exists(drawing))
            {
                using var sideDb = new Database(false, true);
                if (Path.GetExtension(drawing).Equals(".dxf", StringComparison.OrdinalIgnoreCase))
                    sideDb.DxfIn(drawing, null);
                else
                    sideDb.ReadDwgFile(drawing, FileOpenMode.OpenForReadAndAllShare, true, "");

                return ExtractDrawingBlocksSummary(
                    sideDb,
                    Path.GetFileName(drawing),
                    Path.GetFullPath(drawing),
                    includePreviews,
                    maxPreviewCount,
                    filter);
            }

            throw new ApiException(404, $"Dessin ou fichier introuvable : {drawing}");
        });
    }

    private static object ExtractDrawingBlocksSummary(
        Database targetDb,
        string drawingName,
        string drawingPath,
        bool includePreviews,
        int maxPreviewCount,
        string filter)
    {
        var items = new List<(string name, bool isDyn, bool hasAtts, int entCount, Point3d origin, ObjectId btrId)>();

        using var tr = targetDb.TransactionManager.StartTransaction();
        var bt = (BlockTable)tr.GetObject(targetDb.BlockTableId, OpenMode.ForRead);
        var layerColors = includePreviews ? CadPreviewOps.LoadLayerColorMap(targetDb, tr) : new Dictionary<ObjectId, Color>();

        foreach (ObjectId btrId in bt)
        {
            if (tr.GetObject(btrId, OpenMode.ForRead) is not BlockTableRecord btr)
                continue;
            if (btr.IsLayout || btr.IsFromExternalReference || btr.IsAnonymous || string.IsNullOrWhiteSpace(btr.Name) || btr.Name.StartsWith('*'))
                continue;
            if (!string.IsNullOrEmpty(filter) && !CadHelpers.MatchesWildcardList(btr.Name, filter))
                continue;

            int entCount = 0;
            foreach (ObjectId _ in btr) entCount++;

            items.Add((btr.Name, btr.IsDynamicBlock, btr.HasAttributeDefinitions, entCount, btr.Origin, btrId));
        }

        items.Sort((a, b) => string.Compare(a.name, b.name, StringComparison.OrdinalIgnoreCase));

        var blocks = new List<object>(items.Count);
        int previewed = 0;
        for (int i = 0; i < items.Count; i++)
        {
            var item = items[i];
            string svg = "";
            double previewOriginX = 50.0;
            double previewOriginY = 50.0;

            if (includePreviews && previewed < maxPreviewCount)
            {
                try
                {
                    if (tr.GetObject(item.btrId, OpenMode.ForRead) is BlockTableRecord btr)
                    {
                        var rendered = CadPreviewOps.RenderBlockToSvg(btr, tr, layerColors, maxPrimitives: 220, timeoutMs: 15);
                        svg = rendered.Svg;
                        previewOriginX = rendered.OriginX;
                        previewOriginY = rendered.OriginY;
                        previewed++;
                    }
                }
                catch
                {
                    svg = "";
                }
            }

            blocks.Add(new
            {
                name = item.name,
                type = item.isDyn ? "Dynamic" : "Static",
                hasAttributes = item.hasAtts,
                entityCount = item.entCount,
                originX = Math.Round(item.origin.X, 4),
                originY = Math.Round(item.origin.Y, 4),
                originZ = Math.Round(item.origin.Z, 4),
                svg,
                previewOriginX,
                previewOriginY
            });
        }

        tr.Commit();
        return new
        {
            success = true,
            drawingName,
            drawingPath,
            totalCount = blocks.Count,
            previewCount = previewed,
            blocks
        };
    }

    public Task<object> ReplaceBlocksAsync(JsonElement body)
    {
        var expectedDoc = CadHelpers.GetString(body, "expectedDocument").Trim();
        var sourceMode = CadHelpers.GetString(body, "sourceMode", "drawing").Trim().ToLowerInvariant();
        var targetBlockName = CadHelpers.GetString(body, "targetBlockName").Trim();
        var sourceDrawing = CadHelpers.GetString(body, "sourceDrawing").Trim();
        var sourceBlockInDrawing = CadHelpers.GetString(body, "sourceBlockInDrawing").Trim();
        var sourceFilePath = CadHelpers.GetString(body, "sourceFilePath").Trim();

        bool overwriteExisting = CadHelpers.GetBool(body, "overwriteExisting", true);
        string scope = CadHelpers.GetString(body, "scope", "all_layouts").Trim().ToLowerInvariant();
        bool includeNested = CadHelpers.GetBool(body, "includeNested", false);
        bool preserveLayer = CadHelpers.GetBool(body, "preserveLayer", true);
        bool preserveRotation = CadHelpers.GetBool(body, "preserveRotation", true);
        bool preserveScale = CadHelpers.GetBool(body, "preserveScale", true);
        bool preserveAttributes = CadHelpers.GetBool(body, "preserveAttributes", true);
        bool purgeOldBlocks = CadHelpers.GetBool(body, "purgeOldBlocks", false);
        bool dryRun = CadHelpers.GetBool(body, "dryRun", false);

        var sourceNames = new List<string>();
        if (body.ValueKind == JsonValueKind.Object && body.TryGetProperty("sourceBlockNames", out var srcArr) && srcArr.ValueKind == JsonValueKind.Array)
        {
            foreach (var el in srcArr.EnumerateArray())
            {
                if (el.ValueKind != JsonValueKind.String) continue;
                var n = (el.GetString() ?? "").Trim();
                if (!string.IsNullOrEmpty(n) && !sourceNames.Contains(n, StringComparer.OrdinalIgnoreCase))
                    sourceNames.Add(n);
            }
        }
        if (sourceNames.Count == 0)
        {
            var single = CadHelpers.GetString(body, "sourceBlockName").Trim();
            if (!string.IsNullOrEmpty(single))
                sourceNames.Add(single);
        }

        if (sourceNames.Count == 0)
            throw new ApiException(400, "Sélectionnez au moins un bloc source à remplacer.");

        if (sourceMode == "drawing")
        {
            if (string.IsNullOrEmpty(targetBlockName))
                throw new ApiException(400, "Sélectionnez le bloc cible dans le dessin.");
        }
        else if (sourceMode == "other_drawing")
        {
            if (string.IsNullOrEmpty(sourceDrawing))
                throw new ApiException(400, "Sélectionnez le dessin source.");
            if (string.IsNullOrEmpty(sourceBlockInDrawing))
                throw new ApiException(400, "Sélectionnez la définition de bloc à importer depuis le dessin source.");
        }
        else if (sourceMode == "disk_file")
        {
            if (string.IsNullOrEmpty(sourceFilePath))
                throw new ApiException(400, "Sélectionnez un fichier bloc (.dwg / .dxf) sur le disque.");
            if (!File.Exists(sourceFilePath))
                throw new ApiException(404, $"Fichier bloc introuvable : {sourceFilePath}");
        }
        else
        {
            throw new ApiException(400, $"Mode source inconnu : {sourceMode}");
        }

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            CadHelpers.EnsureExpectedDocument(doc, expectedDoc, required: false);

            var db = doc.Database;
            var sourceSet = new HashSet<string>(sourceNames, StringComparer.OrdinalIgnoreCase);

            if (dryRun)
            {
                using var dryTr = db.TransactionManager.StartTransaction();
                var dryBt = (BlockTable)dryTr.GetObject(db.BlockTableId, OpenMode.ForRead);
                var containerIds = GetReplaceTargetContainers(db, dryBt, dryTr, scope, includeNested, excludedBtrId: ObjectId.Null);
                var perBlock = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
                int totalMatches = 0;

                foreach (var cid in containerIds)
                {
                    if (dryTr.GetObject(cid, OpenMode.ForRead) is not BlockTableRecord ownerBtr) continue;
                    foreach (ObjectId entId in ownerBtr)
                    {
                        if (dryTr.GetObject(entId, OpenMode.ForRead) is not Entity ent || ent is Table || ent is not BlockReference br)
                            continue;
                        var effName = CadHelpers.GetEffectiveBlockName(br, dryTr, out _);
                        if (!sourceSet.Contains(effName)) continue;
                        totalMatches++;
                        perBlock[effName] = perBlock.GetValueOrDefault(effName, 0) + 1;
                    }
                }
                dryTr.Commit();

                return new
                {
                    success = true,
                    dryRun = true,
                    document = Path.GetFileName(doc.Name),
                    matchedCount = totalMatches,
                    sourceCounts = perBlock
                };
            }

            // Step 1: Resolve or import target BlockTableRecord in active Database
            ObjectId targetBtrId = ObjectId.Null;
            string resolvedTargetName = targetBlockName;
            bool imported = false;

            if (sourceMode == "drawing")
            {
                using var resolveTr = db.TransactionManager.StartTransaction();
                var bt = (BlockTable)resolveTr.GetObject(db.BlockTableId, OpenMode.ForRead);
                if (!TryFindBlockTableRecord(bt, resolveTr, targetBlockName, out targetBtrId, out resolvedTargetName))
                    throw new ApiException(404, $"Bloc de remplacement introuvable dans le dessin : {targetBlockName}");

                if (sourceSet.Contains(resolvedTargetName))
                    throw new ApiException(400, $"Le bloc cible '{resolvedTargetName}' fait partie des blocs source à remplacer.");

                resolveTr.Commit();
            }
            else if (sourceMode == "other_drawing")
            {
                var desiredName = string.IsNullOrWhiteSpace(targetBlockName) ? sourceBlockInDrawing : targetBlockName;
                var openSrcDoc = FindOpenDocument(sourceDrawing, excludeDoc: null);

                // If user actually picked the currently active drawing, treat as internal drawing replacement
                if (openSrcDoc != null && ReferenceEquals(openSrcDoc, doc))
                {
                    using var resolveTr = db.TransactionManager.StartTransaction();
                    var bt = (BlockTable)resolveTr.GetObject(db.BlockTableId, OpenMode.ForRead);
                    if (!TryFindBlockTableRecord(bt, resolveTr, sourceBlockInDrawing, out targetBtrId, out resolvedTargetName))
                        throw new ApiException(404, $"Bloc introuvable dans le dessin actif : {sourceBlockInDrawing}");
                    if (sourceSet.Contains(resolvedTargetName))
                        throw new ApiException(400, $"Le bloc '{resolvedTargetName}' est déjà le bloc source dans ce dessin.");
                    resolveTr.Commit();
                }
                else
                {
                    Database? sideDb = null;
                    try
                    {
                        Database srcDb;
                        if (openSrcDoc != null)
                        {
                            srcDb = openSrcDoc.Database;
                        }
                        else
                        {
                            if (!File.Exists(sourceDrawing))
                                throw new ApiException(404, $"Dessin source introuvable : {sourceDrawing}");
                            sideDb = new Database(false, true);
                            if (Path.GetExtension(sourceDrawing).Equals(".dxf", StringComparison.OrdinalIgnoreCase))
                                sideDb.DxfIn(sourceDrawing, null);
                            else
                                sideDb.ReadDwgFile(sourceDrawing, FileOpenMode.OpenForReadAndAllShare, true, "");
                            srcDb = sideDb;
                        }

                        ObjectId srcBtrId = ObjectId.Null;
                        string actualSrcName = sourceBlockInDrawing;
                        using (var srcTr = srcDb.TransactionManager.StartTransaction())
                        {
                            var srcBt = (BlockTable)srcTr.GetObject(srcDb.BlockTableId, OpenMode.ForRead);
                            if (!TryFindBlockTableRecord(srcBt, srcTr, sourceBlockInDrawing, out srcBtrId, out actualSrcName))
                                throw new ApiException(404, $"Bloc '{sourceBlockInDrawing}' introuvable dans le dessin source.");
                            srcTr.Commit();
                        }

                        bool targetExists;
                        ObjectId existingTargetId = ObjectId.Null;
                        using (var chkTr = db.TransactionManager.StartTransaction())
                        {
                            var bt = (BlockTable)chkTr.GetObject(db.BlockTableId, OpenMode.ForRead);
                            targetExists = TryFindBlockTableRecord(bt, chkTr, desiredName, out existingTargetId, out _);
                            chkTr.Commit();
                        }

                        if (targetExists && !overwriteExisting)
                        {
                            targetBtrId = existingTargetId;
                            resolvedTargetName = desiredName;
                        }
                        else if (!desiredName.Equals(actualSrcName, StringComparison.OrdinalIgnoreCase))
                        {
                            // User requested a distinct target block name in active drawing:
                            // Wblock the source definition (preserves Origin) and insert under desiredName.
                            using var isolatedDb = srcDb.Wblock(srcBtrId);
                            targetBtrId = db.Insert(desiredName, isolatedDb, true);
                            resolvedTargetName = desiredName;
                            imported = true;
                        }
                        else
                        {
                            // Clone exact BlockTableRecord (preserves Origin, attributes, dynamic authoring!)
                            var idsToClone = new ObjectIdCollection { srcBtrId };
                            using var idMap = new IdMapping();
                            var cloning = overwriteExisting ? DuplicateRecordCloning.Replace : DuplicateRecordCloning.Ignore;
                            srcDb.WblockCloneObjects(idsToClone, db.BlockTableId, idMap, cloning, false);

                            if (idMap.Contains(srcBtrId))
                            {
                                targetBtrId = idMap[srcBtrId].Value;
                            }

                            if (targetBtrId.IsNull)
                            {
                                using var lookupTr = db.TransactionManager.StartTransaction();
                                var bt = (BlockTable)lookupTr.GetObject(db.BlockTableId, OpenMode.ForRead);
                                TryFindBlockTableRecord(bt, lookupTr, actualSrcName, out targetBtrId, out resolvedTargetName);
                                lookupTr.Commit();
                            }
                            else
                            {
                                resolvedTargetName = actualSrcName;
                            }
                            imported = true;
                        }
                    }
                    finally
                    {
                        sideDb?.Dispose();
                    }
                }
            }
            else if (sourceMode == "disk_file")
            {
                var rawBaseName = string.IsNullOrWhiteSpace(targetBlockName)
                    ? Path.GetFileNameWithoutExtension(sourceFilePath)
                    : targetBlockName;
                var safeName = SanitizeBlockName(rawBaseName);
                if (string.IsNullOrEmpty(safeName))
                    throw new ApiException(400, "Nom de bloc importé invalide.");

                bool targetExists = false;
                ObjectId existingId = ObjectId.Null;
                string existingExactName = safeName;
                using (var chkTr = db.TransactionManager.StartTransaction())
                {
                    var bt = (BlockTable)chkTr.GetObject(db.BlockTableId, OpenMode.ForRead);
                    targetExists = TryFindBlockTableRecord(bt, chkTr, safeName, out existingId, out existingExactName);
                    chkTr.Commit();
                }

                if (targetExists && !overwriteExisting)
                {
                    targetBtrId = existingId;
                    resolvedTargetName = existingExactName;
                }
                else
                {
                    using var extDb = new Database(false, true);
                    if (Path.GetExtension(sourceFilePath).Equals(".dxf", StringComparison.OrdinalIgnoreCase))
                        extDb.DxfIn(sourceFilePath, null);
                    else
                        extDb.ReadDwgFile(sourceFilePath, FileOpenMode.OpenForReadAndAllShare, true, "");

                    targetBtrId = db.Insert(safeName, extDb, true);
                    resolvedTargetName = safeName;
                    imported = true;
                }
            }

            if (targetBtrId.IsNull)
                throw new ApiException(500, "Impossible de résoudre la définition du bloc de remplacement.");

            // Step 2: Replace all matching occurrences (base point -> base point)
            int replacedCount = 0;
            int matchedCount = 0;
            int lockedSkipped = 0;
            int failedCount = 0;
            var errors = new List<string>();
            var sourceCounts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
            var purgedOld = new List<string>();
            Point3d targetOrigin = Point3d.Origin;

            using (var tr = db.TransactionManager.StartTransaction())
            {
                var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
                var targetBtr = (BlockTableRecord)tr.GetObject(targetBtrId, OpenMode.ForRead);
                resolvedTargetName = targetBtr.Name;
                targetOrigin = targetBtr.Origin;

                if (sourceMode == "disk_file" && imported)
                {
                    try
                    {
                        CadHelpers.SetLibraryVersion(targetBtr, tr, sourceFilePath);
                    }
                    catch
                    {
                        // Library version metadata is optional
                    }
                }

                var lockedLayers = new HashSet<ObjectId>();
                if (tr.GetObject(db.LayerTableId, OpenMode.ForRead) is LayerTable lt)
                {
                    foreach (ObjectId lid in lt)
                    {
                        if (tr.GetObject(lid, OpenMode.ForRead) is LayerTableRecord ltr && ltr.IsLocked)
                            lockedLayers.Add(lid);
                    }
                }

                var targetAttDefs = new List<AttributeDefinition>();
                if (targetBtr.HasAttributeDefinitions)
                {
                    foreach (ObjectId defId in targetBtr)
                    {
                        if (tr.GetObject(defId, OpenMode.ForRead) is AttributeDefinition attDef && !attDef.IsErased && !attDef.Constant)
                            targetAttDefs.Add(attDef);
                    }
                }

                var containerIds = GetReplaceTargetContainers(db, bt, tr, scope, includeNested, excludedBtrId: targetBtrId);
                var toReplace = new List<(ObjectId ownerId, BlockReference oldBr, string effName)>();

                foreach (var cid in containerIds)
                {
                    if (tr.GetObject(cid, OpenMode.ForRead) is not BlockTableRecord ownerBtr) continue;
                    foreach (ObjectId entId in ownerBtr)
                    {
                        if (tr.GetObject(entId, OpenMode.ForRead) is not Entity ent || ent.IsErased || ent is Table || ent is not BlockReference br)
                            continue;
                        var effName = CadHelpers.GetEffectiveBlockName(br, tr, out _);
                        if (!sourceSet.Contains(effName)) continue;

                        matchedCount++;
                        sourceCounts[effName] = sourceCounts.GetValueOrDefault(effName, 0) + 1;

                        if (lockedLayers.Contains(br.LayerId))
                        {
                            lockedSkipped++;
                            continue;
                        }
                        toReplace.Add((cid, br, effName));
                    }
                }

                foreach (var (ownerId, oldBr, _) in toReplace)
                {
                    try
                    {
                        var ownerBtr = (BlockTableRecord)tr.GetObject(ownerId, OpenMode.ForWrite);

                        // Capture existing attributes before erasing
                        var oldAttrs = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                        if (preserveAttributes && oldBr.AttributeCollection.Count > 0)
                        {
                            foreach (ObjectId attId in oldBr.AttributeCollection)
                            {
                                if (tr.GetObject(attId, OpenMode.ForRead) is AttributeReference oldAtt && !oldAtt.IsErased)
                                    oldAttrs.TryAdd(oldAtt.Tag, oldAtt.TextString ?? "");
                            }
                        }

                        // Exact base point -> base point placement:
                        // In AutoCAD, BlockReference.Position is the host coordinate where targetBtr.Origin is placed.
                        Point3d basePoint = oldBr.Position;
                        var newBr = new BlockReference(basePoint, targetBtrId)
                        {
                            Normal = oldBr.Normal,
                            LayerId = preserveLayer ? oldBr.LayerId : db.Clayer,
                            Rotation = preserveRotation ? oldBr.Rotation : 0.0,
                            ScaleFactors = preserveScale ? oldBr.ScaleFactors : new Scale3d(1.0),
                            Color = oldBr.Color,
                            LinetypeId = oldBr.LinetypeId,
                            LinetypeScale = oldBr.LinetypeScale,
                            LineWeight = oldBr.LineWeight,
                            Transparency = oldBr.Transparency,
                            Visible = oldBr.Visible
                        };

                        ownerBtr.AppendEntity(newBr);
                        tr.AddNewlyCreatedDBObject(newBr, true);

                        foreach (var attDef in targetAttDefs)
                        {
                            var attRef = new AttributeReference();
                            attRef.SetAttributeFromBlock(attDef, newBr.BlockTransform);
                            attRef.Position = attDef.Position.TransformBy(newBr.BlockTransform);
                            if (preserveAttributes && oldAttrs.TryGetValue(attDef.Tag, out var preservedVal))
                            {
                                attRef.TextString = preservedVal;
                                if (attRef.IsMTextAttribute)
                                    attRef.UpdateMTextAttribute();
                            }
                            newBr.AttributeCollection.AppendAttribute(attRef);
                            tr.AddNewlyCreatedDBObject(attRef, true);
                        }

                        oldBr.UpgradeOpen();
                        oldBr.Erase();
                        replacedCount++;
                    }
                    catch (Exception ex)
                    {
                        failedCount++;
                        if (errors.Count < 10)
                            errors.Add(ex.Message);
                    }
                }

                if (purgeOldBlocks)
                {
                    var purgeCandidates = new ObjectIdCollection();
                    foreach (var sName in sourceNames)
                    {
                        if (sName.Equals(resolvedTargetName, StringComparison.OrdinalIgnoreCase))
                            continue;
                        if (TryFindBlockTableRecord(bt, tr, sName, out var oldBtrId, out var exactOldName))
                        {
                            if (oldBtrId != targetBtrId && tr.GetObject(oldBtrId, OpenMode.ForRead) is BlockTableRecord oldBtr
                                && !oldBtr.IsLayout && !oldBtr.IsFromExternalReference && !oldBtr.Name.StartsWith('*'))
                            {
                                purgeCandidates.Add(oldBtrId);
                            }
                        }
                    }

                    if (purgeCandidates.Count > 0)
                    {
                        db.Purge(purgeCandidates);
                        foreach (ObjectId pid in purgeCandidates)
                        {
                            try
                            {
                                if (tr.GetObject(pid, OpenMode.ForWrite) is BlockTableRecord pBtr)
                                {
                                    var pName = pBtr.Name;
                                    pBtr.Erase();
                                    purgedOld.Add(pName);
                                }
                            }
                            catch
                            {
                                // Skip referenced/protected block
                            }
                        }
                    }
                }

                tr.Commit();
            }

            doc.Editor.Regen();
            doc.Editor.UpdateScreen();

            return new
            {
                success = failedCount == 0,
                dryRun = false,
                document = Path.GetFileName(doc.Name),
                targetBlockName = resolvedTargetName,
                targetOrigin = new
                {
                    x = Math.Round(targetOrigin.X, 4),
                    y = Math.Round(targetOrigin.Y, 4),
                    z = Math.Round(targetOrigin.Z, 4)
                },
                imported,
                matchedCount,
                replacedCount,
                lockedSkipped,
                failedCount,
                purgedOldBlocks = purgedOld,
                sourceCounts,
                errors,
                error = failedCount > 0 && errors.Count > 0 ? errors[0] : (string?)null
            };
        }, timeoutMs: 180000);
    }

    private static Document? FindOpenDocument(string query, Document? excludeDoc)
    {
        if (string.IsNullOrWhiteSpace(query)) return null;
        var normQuery = CadHelpers.NormalizePathKey(query);
        var queryFileName = Path.GetFileName(query.Trim());
        foreach (Document openDoc in AcadApp.DocumentManager)
        {
            if (excludeDoc != null && ReferenceEquals(openDoc, excludeDoc)) continue;
            var openPath = openDoc.Database?.Filename ?? openDoc.Name ?? "";
            var normOpen = CadHelpers.NormalizePathKey(openPath);
            if (!string.IsNullOrEmpty(normOpen) && normOpen == normQuery)
                return openDoc;
            if (!string.IsNullOrEmpty(queryFileName)
                && (Path.GetFileName(openDoc.Name).Equals(queryFileName, StringComparison.OrdinalIgnoreCase)
                    || Path.GetFileName(openPath).Equals(queryFileName, StringComparison.OrdinalIgnoreCase)))
            {
                return openDoc;
            }
        }
        return null;
    }

    private static bool TryFindBlockTableRecord(
        BlockTable bt,
        Transaction tr,
        string requestedName,
        out ObjectId btrId,
        out string exactName)
    {
        btrId = ObjectId.Null;
        exactName = requestedName;
        if (string.IsNullOrWhiteSpace(requestedName)) return false;

        if (bt.Has(requestedName))
        {
            btrId = bt[requestedName];
            if (tr.GetObject(btrId, OpenMode.ForRead) is BlockTableRecord rec && !rec.IsLayout)
            {
                exactName = rec.Name;
                return true;
            }
            btrId = ObjectId.Null;
            return false;
        }

        foreach (ObjectId id in bt)
        {
            if (tr.GetObject(id, OpenMode.ForRead) is BlockTableRecord rec
                && !rec.IsLayout
                && rec.Name.Equals(requestedName, StringComparison.OrdinalIgnoreCase))
            {
                btrId = id;
                exactName = rec.Name;
                return true;
            }
        }
        return false;
    }

    private static List<ObjectId> GetReplaceTargetContainers(
        Database db,
        BlockTable bt,
        Transaction tr,
        string scope,
        bool includeNested,
        ObjectId excludedBtrId)
    {
        var containers = new List<ObjectId>();
        if (scope == "model_only")
        {
            containers.Add(bt[BlockTableRecord.ModelSpace]);
        }
        else
        {
            containers.AddRange(CadHelpers.GetAllLayoutBlockIds(db, tr));
        }

        if (includeNested)
        {
            foreach (ObjectId id in bt)
            {
                if (id == excludedBtrId) continue;
                if (tr.GetObject(id, OpenMode.ForRead) is BlockTableRecord btr
                    && !btr.IsLayout
                    && !btr.IsFromExternalReference
                    && !btr.Name.StartsWith('*'))
                {
                    containers.Add(id);
                }
            }
        }

        return containers;
    }

    private static string SanitizeBlockName(string raw)
    {
        var cleaned = new string(raw.Trim().Select(ch => "<>/\\\":;?*|,=`".Contains(ch) ? '_' : ch).ToArray());
        return cleaned.Trim();
    }
}
