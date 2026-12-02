using System.IO;
using System.Text.Json;
using Autodesk.AutoCAD.Colors;
using Autodesk.AutoCAD.DatabaseServices;
using Autodesk.AutoCAD.EditorInput;
using Autodesk.AutoCAD.Geometry;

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

    public async Task<object> ScanBlocksAsync()
    {
        return await _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            var counts = new Dictionary<string, int>(StringComparer.Ordinal);
            var isDynamic = new Dictionary<string, bool>(StringComparer.Ordinal);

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
                        bool dyn = rawName.StartsWith("*U", StringComparison.Ordinal) || br.IsDynamicBlock;
                        if (dyn || !isDynamic.ContainsKey(effName))
                            isDynamic[effName] = dyn;
                        _scanProcessed++;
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
                    count = kv.Value,
                    type = isDynamic.GetValueOrDefault(kv.Key) ? "Dynamic" : "Static"
                })
                .ToList();
        });
    }

    public async Task<object> ScanBlockDefinitionsAsync()
    {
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
                    if (name.StartsWith('*')) continue;

                    int cnt = refCounts.GetValueOrDefault(name);
                    bool xref = btr.IsFromExternalReference;
                    blocks.Add(new
                    {
                        name,
                        type = btr.IsDynamicBlock ? "Dynamic" : "Static",
                        count = cnt,
                        isUsed = cnt > 0,
                        isXRef = xref,
                        path = xref ? (btr.PathName ?? "") : "Internal"
                    });
                    _scanProcessed++;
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
        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var ed = doc.Editor;
            var sel = ed.SelectImplied();
            if (sel.Status != PromptStatus.OK || sel.Value == null || sel.Value.Count == 0)
                throw new ApiException(404, "Aucun bloc sélectionné dans AutoCAD.");

            var counts = new Dictionary<string, int>(StringComparer.Ordinal);
            var isDynamic = new Dictionary<string, bool>(StringComparer.Ordinal);

            using var tr = doc.Database.TransactionManager.StartTransaction();
            foreach (SelectedObject so in sel.Value)
            {
                if (so == null) continue;
                if (tr.GetObject(so.ObjectId, OpenMode.ForRead) is not BlockReference br) continue;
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
        });
    }

    public Task<object> GetBlockInsertionPointsAsync()
    {
        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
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
            tr.Commit();
            return points;
        });
    }

    public Task<object> GetBlockDetailsAsync(JsonElement body)
    {
        var name = CadHelpers.GetString(body, "name").Trim();
        if (string.IsNullOrEmpty(name))
            throw new ApiException(400, "Nom de bloc manquant.");
        int maxInstances = Math.Clamp(CadHelpers.GetInt(body, "maxInstances", 5000), 1, 20000);

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            using var tr = db.TransactionManager.StartTransaction();
            var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);

            BlockTableRecord? definition = null;
            if (bt.Has(name))
                definition = tr.GetObject(bt[name], OpenMode.ForRead) as BlockTableRecord;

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

                    instances.Add(new
                    {
                        handle = br.Handle.ToString(),
                        x = br.Position.X,
                        y = br.Position.Y,
                        z = br.Position.Z,
                        layer = br.Layer ?? "",
                        scaleX = br.ScaleFactors.X,
                        scaleY = br.ScaleFactors.Y,
                        rotation = br.Rotation,
                        dynamicName = raw.StartsWith("*U", StringComparison.Ordinal) ? raw : ""
                    });
                }
            }

            if (firstRef != null)
            {
                foreach (ObjectId attId in firstRef.AttributeCollection)
                {
                    if (tr.GetObject(attId, OpenMode.ForRead) is AttributeReference att)
                    {
                        attributes.Add(new
                        {
                            tag = att.Tag ?? "",
                            text = att.TextString ?? ""
                        });
                    }
                }

                try
                {
                    foreach (DynamicBlockReferenceProperty prop in firstRef.DynamicBlockReferencePropertyCollection)
                    {
                        properties.Add(new
                        {
                            name = prop.PropertyName ?? "",
                            value = prop.Value?.ToString()
                        });
                    }
                }
                catch
                {
                    // Non-dynamic block
                }
            }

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
                type = isDyn ? "Dynamic" : "Static",
                isXRef = isXref,
                path,
                instanceCount = matched,
                attributes,
                properties,
                instances,
                truncated = matched > instances.Count
            };
        });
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

        int maxFrames = Math.Clamp(CadHelpers.GetInt(body, "maxFrames", 2000), 1, 10000);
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

            var matching = new List<(BlockReference br, string name, ObjectId layoutId)>();
            foreach (var layoutBtrId in CadHelpers.GetAllLayoutBlockIds(db, tr))
            {
                var layoutBtr = (BlockTableRecord)tr.GetObject(layoutBtrId, OpenMode.ForRead);
                foreach (ObjectId entId in layoutBtr)
                {
                    if (tr.GetObject(entId, OpenMode.ForRead) is not BlockReference br) continue;
                    var name = CadHelpers.GetEffectiveBlockName(br, tr, out _);
                    if (colors.ContainsKey(name))
                        matching.Add((br, name, layoutBtrId));
                }
            }

            if (matching.Count == 0)
                throw new ApiException(404, "Aucune occurrence correspondant aux types choisis n'a été trouvée dans le dessin actif.");

            byte alpha = (byte)Math.Clamp((int)Math.Round((100 - transparency) * 2.55), 0, 255);
            int fallbackFrames = 0;

            foreach (var (br, name, layoutId) in matching)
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
                    var bounds = GetHighlightBounds(br);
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
            if (double.IsFinite(minX) && double.IsFinite(minY)
                && double.IsFinite(maxX) && double.IsFinite(maxY)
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

            var btr = (BlockTableRecord)tr.GetObject(bt[oldName], OpenMode.ForWrite);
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
            foreach (ObjectId id in bt)
            {
                if (tr.GetObject(id, OpenMode.ForRead) is BlockTableRecord btr)
                    existing.Add(btr.Name);
            }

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
}
