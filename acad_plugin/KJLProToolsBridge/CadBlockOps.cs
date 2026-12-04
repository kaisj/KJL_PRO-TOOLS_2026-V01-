using System.IO;
using System.Globalization;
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
        string expectedDocument = CadHelpers.GetString(body, "expectedDocument").Trim();

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            CadHelpers.EnsureExpectedDocument(doc, expectedDocument);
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
                        scaleZ = br.ScaleFactors.Z,
                        rotation = br.Rotation,
                        dynamicName = raw.StartsWith("*U", StringComparison.Ordinal) ? raw : "",
                        attributes = ReadBlockAttributes(br, tr),
                        dynamicProperties = ReadDynamicBlockProperties(br)
                    });
                }
            }

            if (firstRef != null)
            {
                attributes.AddRange(ReadBlockAttributes(firstRef, tr));

                properties.AddRange(ReadDynamicBlockProperties(firstRef));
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

    public Task<object> ZoomBlockInstanceAsync(JsonElement body)
    {
        var name = CadHelpers.GetString(body, "name").Trim();
        var handle = CadHelpers.GetString(body, "handle").Trim();
        var expectedDocument = CadHelpers.GetString(body, "expectedDocument").Trim();
        if (string.IsNullOrEmpty(name) || string.IsNullOrEmpty(handle))
            throw new ApiException(400, "Le bloc et l'occurrence cible sont requis.");

        return _runtime.ExecuteInCommandContextAsync<object>(doc =>
        {
            CadHelpers.EnsureExpectedDocument(doc, expectedDocument, required: true);
            var db = doc.Database;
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
            doc.Editor.Command("_.ZOOM", "_W", minimum, maximum);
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

            var updatedInstance = new
            {
                handle = blockReference.Handle.ToString(),
                x = blockReference.Position.X,
                y = blockReference.Position.Y,
                z = blockReference.Position.Z,
                layer = blockReference.Layer ?? "",
                scaleX = blockReference.ScaleFactors.X,
                scaleY = blockReference.ScaleFactors.Y,
                scaleZ = blockReference.ScaleFactors.Z,
                rotation = blockReference.Rotation
            };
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

                updatedInstances.Add(new
                {
                    handle = blockReference.Handle.ToString(),
                    x = blockReference.Position.X,
                    y = blockReference.Position.Y,
                    z = blockReference.Position.Z,
                    layer = blockReference.Layer ?? "",
                    scaleX = blockReference.ScaleFactors.X,
                    scaleY = blockReference.ScaleFactors.Y,
                    scaleZ = blockReference.ScaleFactors.Z,
                    rotation = blockReference.Rotation
                });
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

    public Task<object> RenumberBlockAttributesAsync(JsonElement body)
    {
        var name = CadHelpers.GetString(body, "name").Trim();
        var expectedDocument = CadHelpers.GetString(body, "expectedDocument").Trim();
        var attributeTag = CadHelpers.GetString(body, "attributeTag").Trim();
        var format = CadHelpers.GetString(body, "format").Trim().ToLowerInvariant();
        var start = CadHelpers.GetString(body, "start").Trim();
        var prefix = CadHelpers.GetString(body, "prefix");
        var suffix = CadHelpers.GetString(body, "suffix");

        if (string.IsNullOrEmpty(name) || string.IsNullOrEmpty(attributeTag))
            throw new ApiException(400, "Le bloc et le tag d'attribut sont requis.");
        if (string.IsNullOrEmpty(start))
            throw new ApiException(400, "La valeur de départ est requise.");
        if (format is not ("numeric" or "alphabetic" or "alphanumeric"))
            throw new ApiException(400, "Le format de numérotation est invalide.");
        if (start.Length > 128 || prefix.Length > 128 || suffix.Length > 128)
            throw new ApiException(400, "Le départ, le préfixe et le suffixe sont limités à 128 caractères.");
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
                if (tr.GetObject(blockReference.BlockTableRecord, OpenMode.ForRead) is BlockTableRecord definition
                    && definition.IsFromExternalReference)
                    throw new ApiException(409, "Les attributs des occurrences de XRef ne peuvent pas être modifiés.");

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
                    skipped.Add(new { handle, reason = $"Le tag « {attributeTag} » est absent." });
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
                    handle,
                    tag = targetAttribute.Tag ?? attributeTag,
                    text = targetAttribute.TextString ?? ""
                });
            }

            public Task<object> UpdateBlockAttributesAsync(JsonElement body)
            {
                var name = CadHelpers.GetString(body, "name").Trim();
                var expectedDocument = CadHelpers.GetString(body, "expectedDocument").Trim();
                if (string.IsNullOrEmpty(name))
                    throw new ApiException(400, "Nom de bloc manquant.");
                if (!body.TryGetProperty("updates", out var updatesElement) || updatesElement.ValueKind != JsonValueKind.Array)
                    throw new ApiException(400, "Aucune mise à jour d'attribut fournie.");

                var requested = updatesElement.EnumerateArray()
                    .Where(item => item.ValueKind == JsonValueKind.Object)
                    .Select(item => new
                    {
                        Handle = CadHelpers.GetString(item, "handle").Trim(),
                        Tag = CadHelpers.GetString(item, "tag").Trim(),
                        Text = CadHelpers.GetString(item, "text")
                    })
                    .ToArray();
                if (requested.Length == 0 || requested.Length > 25000)
                    throw new ApiException(400, "L'import doit contenir entre 1 et 25 000 cellules d'attribut.");
                if (requested.Any(item => string.IsNullOrEmpty(item.Handle) || string.IsNullOrEmpty(item.Tag)))
                    throw new ApiException(400, "Chaque valeur importée doit contenir un Handle et un tag.");
                if (requested.Select(item => $"{item.Handle}\0{item.Tag}").Distinct(StringComparer.OrdinalIgnoreCase).Count() != requested.Length)
                    throw new ApiException(400, "Le fichier contient plusieurs valeurs pour le même Handle et le même tag.");

                return _runtime.InvokeOnCadThreadAsync<object>(doc =>
                {
                    CadHelpers.EnsureExpectedDocument(doc, expectedDocument, required: true);
                    var db = doc.Database;
                    using var tr = db.TransactionManager.StartTransaction();
                    var updates = new List<object>();
                    var skipped = new List<object>();

                    foreach (var item in requested)
                    {
                        if (!CadHelpers.TryResolveHandle(db, item.Handle, out var instanceId))
                            throw new ApiException(404, $"L'occurrence {item.Handle} n'existe plus. Vérifiez le dessin source.");
                        if (tr.GetObject(instanceId, OpenMode.ForRead) is not BlockReference blockReference)
                            throw new ApiException(409, $"L'entité {item.Handle} n'est plus une insertion de bloc.");
                        if (!string.Equals(CadHelpers.GetEffectiveBlockName(blockReference, tr, out _), name, StringComparison.Ordinal))
                            throw new ApiException(409, $"L'occurrence {item.Handle} n'appartient pas au bloc « {name} ».");
                        if (tr.GetObject(blockReference.BlockTableRecord, OpenMode.ForRead) is BlockTableRecord definition
                            && definition.IsFromExternalReference)
                            throw new ApiException(409, "Les attributs des occurrences de XRef ne peuvent pas être modifiés.");

                        ObjectId attributeId = ObjectId.Null;
                        foreach (ObjectId candidateId in blockReference.AttributeCollection)
                        {
                            if (tr.GetObject(candidateId, OpenMode.ForRead) is AttributeReference candidate
                                && string.Equals(candidate.Tag, item.Tag, StringComparison.OrdinalIgnoreCase))
                            {
                                attributeId = candidateId;
                                break;
                            }
                        }

                        if (attributeId.IsNull)
                        {
                            skipped.Add(new { handle = item.Handle, tag = item.Tag, reason = "Tag d'attribut absent." });
                            continue;
                        }

                        var attribute = (AttributeReference)tr.GetObject(attributeId, OpenMode.ForWrite);
                        attribute.TextString = item.Text;
                        updates.Add(new { handle = item.Handle, tag = attribute.Tag ?? item.Tag, text = attribute.TextString ?? "" });
                    }

                    tr.Commit();
                    doc.Editor.Regen();
                    return new { success = true, updated = updates.Count, updates, skipped };
                });
            }

            public Task<object> UpdateDynamicBlockPropertiesAsync(JsonElement body)
            {
                var name = CadHelpers.GetString(body, "name").Trim();
                var expectedDocument = CadHelpers.GetString(body, "expectedDocument").Trim();
                var propertyName = CadHelpers.GetString(body, "propertyName").Trim();
                var value = CadHelpers.GetString(body, "value");
                if (string.IsNullOrEmpty(name) || string.IsNullOrEmpty(propertyName))
                    throw new ApiException(400, "Le bloc et la propriété dynamique sont requis.");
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
                        if (!string.Equals(CadHelpers.GetEffectiveBlockName(blockReference, tr, out _), name, StringComparison.Ordinal))
                            throw new ApiException(409, $"L'occurrence {handle} ne correspond plus au bloc affiché.");
                        if (!blockReference.IsDynamicBlock)
                        {
                            skipped.Add(new { handle, reason = "L'occurrence n'est pas dynamique." });
                            continue;
                        }

                        DynamicBlockReferenceProperty? target = null;
                        foreach (DynamicBlockReferenceProperty property in blockReference.DynamicBlockReferencePropertyCollection)
                        {
                            if (string.Equals(property.PropertyName, propertyName, StringComparison.OrdinalIgnoreCase))
                            {
                                target = property;
                                break;
                            }
                        }
                        if (target == null)
                        {
                            skipped.Add(new { handle, reason = $"Propriété « {propertyName} » absente." });
                            continue;
                        }
                        if (target.ReadOnly)
                        {
                            skipped.Add(new { handle, reason = $"Propriété « {propertyName} » en lecture seule." });
                            continue;
                        }

                        var newValue = ConvertDynamicPropertyValue(target, value);
                        target.Value = newValue;
                        updates.Add(new { handle, name = target.PropertyName ?? propertyName, value = FormatDynamicPropertyValue(newValue) });
                    }

                    tr.Commit();
                    doc.Editor.Regen();
                    return new { success = true, updated = updates.Count, updates, skipped };
                });
            }

            public Task<object> OrderBlockHandlesAlongPolylineAsync(JsonElement body)
            {
                var name = CadHelpers.GetString(body, "name").Trim();
                var expectedDocument = CadHelpers.GetString(body, "expectedDocument").Trim();
                if (string.IsNullOrEmpty(name))
                    throw new ApiException(400, "Nom de bloc manquant.");
                if (!body.TryGetProperty("handles", out var handlesElement) || handlesElement.ValueKind != JsonValueKind.Array)
                    throw new ApiException(400, "Sélectionnez les occurrences à numéroter.");

                var handles = handlesElement.EnumerateArray()
                    .Where(item => item.ValueKind == JsonValueKind.String)
                    .Select(item => item.GetString()?.Trim() ?? "")
                    .Where(handle => !string.IsNullOrEmpty(handle))
                    .Distinct(StringComparer.OrdinalIgnoreCase)
                    .ToArray();
                if (handles.Length == 0 || handles.Length > 5000)
                    throw new ApiException(400, "La sélection doit contenir entre 1 et 5 000 occurrences.");

                return _runtime.ExecuteInCommandContextAsync<object>(doc =>
                {
                    CadHelpers.EnsureExpectedDocument(doc, expectedDocument, required: true);
                    var options = new PromptEntityOptions("\n[KJL Pro] Sélectionnez la polyligne de parcours : ");
                    options.SetRejectMessage("\nL'entité sélectionnée n'est pas une polyligne.");
                    options.AddAllowedClass(typeof(Polyline), true);
                    options.AddAllowedClass(typeof(Polyline2d), true);
                    options.AddAllowedClass(typeof(Polyline3d), true);
                    var selected = doc.Editor.GetEntity(options);
                    if (selected.Status != PromptStatus.OK)
                        throw new ApiException(400, "Sélection de la polyligne annulée.");

                    var ordered = new List<(string Handle, double Distance)>();
                    using (var tr = doc.Database.TransactionManager.StartTransaction())
                    {
                        if (tr.GetObject(selected.ObjectId, OpenMode.ForRead) is not Curve curve)
                            throw new ApiException(400, "L'entité choisie n'est pas une courbe exploitable.");

                        foreach (var handle in handles)
                        {
                            if (!CadHelpers.TryResolveHandle(doc.Database, handle, out var instanceId))
                                throw new ApiException(404, $"L'occurrence {handle} n'existe plus. Actualisez la liste.");
                            if (tr.GetObject(instanceId, OpenMode.ForRead) is not BlockReference blockReference)
                                throw new ApiException(409, $"L'entité {handle} n'est plus une insertion de bloc.");
                            if (!string.Equals(CadHelpers.GetEffectiveBlockName(blockReference, tr, out _), name, StringComparison.Ordinal))
                                throw new ApiException(409, $"L'occurrence {handle} ne correspond plus au bloc affiché.");

                            var closestPoint = curve.GetClosestPointTo(blockReference.Position, false);
                            ordered.Add((handle, curve.GetDistAtPoint(closestPoint)));
                        }
                        tr.Commit();
                    }

                    var sortedHandles = ordered
                        .OrderBy(item => item.Distance)
                        .ThenBy(item => item.Handle, StringComparer.OrdinalIgnoreCase)
                        .Select(item => item.Handle)
                        .ToArray();
                    return new { success = true, handles = sortedHandles };
                });
            }

            tr.Commit();
            doc.Editor.Regen();
            return new { success = true, updated = updates.Count, updates, skipped };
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
        if (!double.IsFinite(value))
            throw new ApiException(400, $"La valeur « {key} » doit être un nombre fini.");
        return value;
    }

    private static double? GetOptionalFiniteDouble(JsonElement body, string key)
    {
        if (!body.TryGetProperty(key, out var element))
            return null;
        var value = CadHelpers.GetDouble(body, key, double.NaN);
        if (!double.IsFinite(value))
            throw new ApiException(400, $"La valeur « {key} » doit être un nombre fini.");
        return value;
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
