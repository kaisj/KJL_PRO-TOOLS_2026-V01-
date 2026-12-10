using Autodesk.AutoCAD.Colors;
using Autodesk.AutoCAD.DatabaseServices;
using Autodesk.AutoCAD.EditorInput;
using System.IO;
using System.Text.Json;

namespace KJLProToolsBridge;

public sealed class CadColorizerOps
{
    private const int HeatmapColumns = 32;
    private const int HeatmapRows = 20;
    private const int MaxHeatmapBlocks = 100000;
    private const int MaxXRayNodes = 1500;
    private const int MaxXRayDepth = 10;

    private readonly BridgeRuntime _runtime;

    public CadColorizerOps(BridgeRuntime runtime)
    {
        _runtime = runtime;
    }

    public Task<object> ApplyColorToSelectionAsync(JsonElement body)
    {
        var color = ParseColor(body);
        var mode = CadHelpers.GetString(body, "mode").Trim().ToLowerInvariant();
        var targetNames = ParseTargetNames(body);
        var expectedDocument = CadHelpers.GetString(body, "expectedDocument").Trim();

        return _runtime.ExecuteInCommandContextAsync<object>(doc =>
        {
            if (!string.IsNullOrEmpty(expectedDocument)
                && !Path.GetFileName(doc.Name).Equals(expectedDocument, StringComparison.OrdinalIgnoreCase))
            {
                throw new ApiException(409, "Le dessin actif a changé depuis le scan. Relancez le scan avant la coloration.");
            }

            var promptedSelection = targetNames is null
                ? SelectBlocks(doc.Editor, "\nSélectionnez les insertions de blocs à colorer : ")
                : null;
            int applied = 0;
            int skippedXrefs = 0;
            int modifiedEntities = 0;

            using (var tr = doc.Database.TransactionManager.StartTransaction())
            {
                var selectedIds = targetNames is null
                    ? promptedSelection!
                    : FindBlockReferencesByNames(doc.Database, tr, targetNames);
                var processedDefinitions = new HashSet<ObjectId>();
                foreach (var id in selectedIds)
                {
                    if (tr.GetObject(id, OpenMode.ForWrite) is not BlockReference blockReference)
                        continue;

                    if (blockReference.BlockTableRecord.IsNull
                        || tr.GetObject(blockReference.BlockTableRecord, OpenMode.ForRead) is not BlockTableRecord definition)
                        continue;

                    if (definition.IsFromExternalReference)
                    {
                        skippedXrefs++;
                        continue;
                    }

                    modifiedEntities += ApplyColorToDefinition(
                        blockReference.BlockTableRecord,
                        color,
                        tr,
                        processedDefinitions,
                        ref skippedXrefs);
                    blockReference.Color = color;
                    modifiedEntities++;
                    applied++;
                }

                if (applied == 0)
                    throw new ApiException(404, skippedXrefs > 0
                        ? "La sélection ne contient que des références externes (XRefs), qui ne peuvent pas être recolorées."
                        : "La sélection ne contient aucune insertion de bloc modifiable.");

                tr.Commit();
            }

            doc.Editor.Regen();
            return new
            {
                success = true,
                applied,
                modifiedEntities,
                skippedXrefs,
                targetNames = targetNames?.ToArray(),
                mode,
                colorIndex = mode == "aci" ? CadHelpers.GetInt(body, "aci") : (int?)null,
                rgb = mode == "rgb"
                    ? new
                    {
                        red = CadHelpers.GetInt(body, "red"),
                        green = CadHelpers.GetInt(body, "green"),
                        blue = CadHelpers.GetInt(body, "blue")
                    }
                    : null
            };
        }, timeoutMs: 180000);
    }

    private static HashSet<string>? ParseTargetNames(JsonElement body)
    {
        if (!body.TryGetProperty("names", out var namesElement))
            return null;
        if (namesElement.ValueKind != JsonValueKind.Array)
            throw new ApiException(400, "La liste des noms de blocs est invalide.");

        var names = namesElement.EnumerateArray()
            .Where(item => item.ValueKind == JsonValueKind.String)
            .Select(item => item.GetString()?.Trim() ?? "")
            .Where(name => !string.IsNullOrWhiteSpace(name))
            .ToHashSet(StringComparer.OrdinalIgnoreCase);
        if (names.Count == 0)
            throw new ApiException(400, "Sélectionnez au moins une ligne de bloc à colorer.");
        return names;
    }

    private static ObjectId[] FindBlockReferencesByNames(
        Database database,
        Transaction transaction,
        HashSet<string> targetNames)
    {
        var matches = new List<ObjectId>();
        foreach (var layoutBtrId in CadHelpers.GetAllLayoutBlockIds(database, transaction))
        {
            var layout = (BlockTableRecord)transaction.GetObject(layoutBtrId, OpenMode.ForRead);
            foreach (ObjectId entityId in layout)
            {
                if (transaction.GetObject(entityId, OpenMode.ForRead) is not BlockReference blockReference)
                    continue;

                var effectiveName = CadHelpers.GetEffectiveBlockName(blockReference, transaction, out var rawName);
                if (targetNames.Contains(effectiveName) || targetNames.Contains(rawName))
                    matches.Add(entityId);
            }
        }

        return matches.ToArray();
    }

    public Task<object> ScanXRaySelectionAsync()
    {
        return _runtime.ExecuteInCommandContextAsync<object>(doc =>
        {
            var selectedId = SelectSingleBlock(doc.Editor);
            using var tr = doc.Database.TransactionManager.StartTransaction();
            var budget = new XRayBudget();
            if (tr.GetObject(selectedId, OpenMode.ForRead) is not BlockReference blockReference)
                throw new ApiException(400, "L’objet sélectionné n’est pas une insertion de bloc.");

            var name = CadHelpers.GetEffectiveBlockName(blockReference, tr, out _);
            var root = BuildXRayNode(
                blockReference.BlockTableRecord,
                string.IsNullOrWhiteSpace(name) ? "(bloc sans nom)" : name,
                0,
                tr,
                new HashSet<ObjectId>(),
                budget);

            tr.Commit();
            return new
            {
                success = true,
                selectedCount = 1,
                nodeCount = budget.NodeCount,
                truncated = budget.Truncated,
                roots = new[] { root }
            };
        }, timeoutMs: 180000);
    }

    public Task<object> GetHeatmapAsync()
    {
        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var positions = new List<(double X, double Y)>();
            var blockCounts = new Dictionary<string, int>(StringComparer.Ordinal);
            double minX = double.PositiveInfinity;
            double minY = double.PositiveInfinity;
            double maxX = double.NegativeInfinity;
            double maxY = double.NegativeInfinity;
            bool limitReached = false;

            using var tr = doc.Database.TransactionManager.StartTransaction();
            foreach (var layoutBtrId in CadHelpers.GetAllLayoutBlockIds(doc.Database, tr))
            {
                if (limitReached) break;
                var layout = (BlockTableRecord)tr.GetObject(layoutBtrId, OpenMode.ForRead);
                foreach (ObjectId entityId in layout)
                {
                    if (tr.GetObject(entityId, OpenMode.ForRead) is not BlockReference blockReference)
                        continue;

                    if (positions.Count >= MaxHeatmapBlocks)
                    {
                        limitReached = true;
                        break;
                    }

                    var name = CadHelpers.GetEffectiveBlockName(blockReference, tr, out _);
                    if (string.IsNullOrWhiteSpace(name) || name.StartsWith('*'))
                        continue;

                    var x = blockReference.Position.X;
                    var y = blockReference.Position.Y;
                    positions.Add((x, y));
                    blockCounts[name] = blockCounts.GetValueOrDefault(name) + 1;
                    minX = Math.Min(minX, x);
                    minY = Math.Min(minY, y);
                    maxX = Math.Max(maxX, x);
                    maxY = Math.Max(maxY, y);
                }
            }

            if (positions.Count == 0)
                throw new ApiException(404, "Aucune insertion de bloc exploitable dans le dessin actif.");

            var grid = new int[HeatmapColumns, HeatmapRows];
            var width = maxX - minX;
            var height = maxY - minY;
            foreach (var position in positions)
            {
                var column = width <= 0
                    ? 0
                    : CadHelpers.Clamp((int)((position.X - minX) / width * HeatmapColumns), 0, HeatmapColumns - 1);
                var row = height <= 0
                    ? 0
                    : CadHelpers.Clamp((int)((position.Y - minY) / height * HeatmapRows), 0, HeatmapRows - 1);
                grid[column, row]++;
            }

            var cells = new List<object>();
            for (var row = 0; row < HeatmapRows; row++)
            {
                for (var column = 0; column < HeatmapColumns; column++)
                {
                    if (grid[column, row] == 0) continue;
                    cells.Add(new { column, row, count = grid[column, row] });
                }
            }

            tr.Commit();
            return new
            {
                success = true,
                analyzedBlocks = positions.Count,
                limitReached,
                columns = HeatmapColumns,
                rows = HeatmapRows,
                bounds = new { minX, minY, maxX, maxY },
                cells,
                topBlocks = blockCounts
                    .OrderByDescending(entry => entry.Value)
                    .ThenBy(entry => entry.Key, StringComparer.OrdinalIgnoreCase)
                    .Take(12)
                    .Select(entry => new { name = entry.Key, count = entry.Value })
                    .ToList()
            };
        }, timeoutMs: 120000);
    }

    private static Color ParseColor(JsonElement body)
    {
        var mode = CadHelpers.GetString(body, "mode").Trim().ToLowerInvariant();
        if (mode == "aci")
        {
            var index = CadHelpers.GetInt(body, "aci", -1);
            if (index is < 1 or > 255)
                throw new ApiException(400, "L’index ACI doit être compris entre 1 et 255.");
            return Color.FromColorIndex(ColorMethod.ByAci, (short)index);
        }

        if (mode == "rgb")
        {
            var red = CadHelpers.GetInt(body, "red", -1);
            var green = CadHelpers.GetInt(body, "green", -1);
            var blue = CadHelpers.GetInt(body, "blue", -1);
            if (red is < 0 or > 255 || green is < 0 or > 255 || blue is < 0 or > 255)
                throw new ApiException(400, "Chaque composante RGB doit être comprise entre 0 et 255.");
            return Color.FromRgb((byte)red, (byte)green, (byte)blue);
        }

        throw new ApiException(400, "Mode de couleur invalide. Choisissez ACI ou RGB.");
    }

    private static ObjectId[] SelectBlocks(Editor editor, string prompt)
    {
        var implied = editor.SelectImplied();
        if (implied.Status == PromptStatus.OK && implied.Value is { Count: > 0 })
        {
            var impliedBlockIds = implied.Value.GetObjectIds()
                .Where(id => string.Equals(id.ObjectClass?.DxfName, "INSERT", StringComparison.OrdinalIgnoreCase))
                .ToArray();
            if (impliedBlockIds.Length > 0)
                return impliedBlockIds;
        }

        CadHelpers.BringAutoCADToFrontMaximized();
        var options = new PromptSelectionOptions { MessageForAdding = prompt };
        var filter = new SelectionFilter(new[]
        {
            new TypedValue((int)DxfCode.Start, "INSERT")
        });
        var result = editor.GetSelection(options, filter);
        if (result.Status != PromptStatus.OK || result.Value == null || result.Value.Count == 0)
            throw new ApiException(400, "Sélection AutoCAD annulée ou vide.");

        return result.Value.GetObjectIds();
    }

    private static ObjectId SelectSingleBlock(Editor editor)
    {
        var implied = editor.SelectImplied();
        if (implied.Status == PromptStatus.OK && implied.Value is { Count: > 0 })
        {
            var impliedBlockIds = implied.Value.GetObjectIds()
                .Where(id => string.Equals(id.ObjectClass?.DxfName, "INSERT", StringComparison.OrdinalIgnoreCase))
                .ToArray();
            if (impliedBlockIds.Length > 1)
                throw new ApiException(400, "L’X-Ray analyse un seul bloc à la fois. Désélectionnez les autres blocs.");
            if (impliedBlockIds.Length == 1)
                return impliedBlockIds[0];
        }

        CadHelpers.BringAutoCADToFrontMaximized();
        var options = new PromptEntityOptions("\nSélectionnez UN bloc à analyser avec X-Ray : ");
        options.SetRejectMessage("\nL’objet sélectionné doit être une insertion de bloc.");
        options.AddAllowedClass(typeof(BlockReference), false);
        var result = editor.GetEntity(options);
        if (result.Status != PromptStatus.OK)
            throw new ApiException(400, "Sélection X-Ray annulée ou vide.");
        return result.ObjectId;
    }

    private static int ApplyColorToDefinition(
        ObjectId definitionId,
        Color color,
        Transaction tr,
        HashSet<ObjectId> processedDefinitions,
        ref int skippedXrefs)
    {
        if (definitionId.IsNull || !processedDefinitions.Add(definitionId))
            return 0;
        if (tr.GetObject(definitionId, OpenMode.ForRead) is not BlockTableRecord definition)
            return 0;
        if (definition.IsFromExternalReference)
        {
            skippedXrefs++;
            return 0;
        }

        int modified = 0;
        foreach (ObjectId entityId in definition)
        {
            if (tr.GetObject(entityId, OpenMode.ForWrite) is not Entity entity)
                continue;

            if (entity is BlockReference nestedReference)
            {
                if (nestedReference.BlockTableRecord.IsNull)
                    continue;

                if (tr.GetObject(nestedReference.BlockTableRecord, OpenMode.ForRead) is BlockTableRecord nestedDefinition
                    && nestedDefinition.IsFromExternalReference)
                {
                    skippedXrefs++;
                    continue;
                }

                modified += ApplyColorToDefinition(
                    nestedReference.BlockTableRecord,
                    color,
                    tr,
                    processedDefinitions,
                    ref skippedXrefs);
            }

            entity.Color = color;
            modified++;
        }

        return modified;
    }

    private static object BuildXRayNode(
        ObjectId definitionId,
        string name,
        int depth,
        Transaction tr,
        HashSet<ObjectId> ancestors,
        XRayBudget budget)
    {
        if (ancestors.Contains(definitionId))
            return new
            {
                name,
                depth,
                entityCount = 0,
                entityTypes = CadHelpers.EmptyArray<object>(),
                layers = CadHelpers.EmptyArray<object>(),
                children = CadHelpers.EmptyArray<object>(),
                cycle = true,
                truncated = false,
                xref = false
            };

        if (budget.NodeCount >= MaxXRayNodes)
        {
            budget.Truncated = true;
            return new
            {
                name,
                depth,
                entityCount = 0,
                entityTypes = CadHelpers.EmptyArray<object>(),
                layers = CadHelpers.EmptyArray<object>(),
                children = CadHelpers.EmptyArray<object>(),
                cycle = false,
                truncated = true,
                xref = false
            };
        }

        budget.NodeCount++;
        if (tr.GetObject(definitionId, OpenMode.ForRead) is not BlockTableRecord definition)
            return new
            {
                name,
                depth,
                entityCount = 0,
                entityTypes = CadHelpers.EmptyArray<object>(),
                layers = CadHelpers.EmptyArray<object>(),
                children = CadHelpers.EmptyArray<object>(),
                cycle = false,
                truncated = false,
                xref = false
            };

        if (definition.IsFromExternalReference)
            return new
            {
                name,
                depth,
                entityCount = 0,
                entityTypes = CadHelpers.EmptyArray<object>(),
                layers = CadHelpers.EmptyArray<object>(),
                children = CadHelpers.EmptyArray<object>(),
                cycle = false,
                truncated = false,
                xref = true
            };

        ancestors.Add(definitionId);
        var entityTypes = new Dictionary<string, int>(StringComparer.Ordinal);
        var layers = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        var children = new List<object>();
        int entityCount = 0;
        bool nodeTruncated = false;

        foreach (ObjectId entityId in definition)
        {
            if (tr.GetObject(entityId, OpenMode.ForRead) is not Entity entity)
                continue;

            entityCount++;
            var typeName = entity.GetType().Name;
            entityTypes[typeName] = entityTypes.GetValueOrDefault(typeName) + 1;
            var layer = string.IsNullOrWhiteSpace(entity.Layer) ? "(sans calque)" : entity.Layer;
            layers[layer] = layers.GetValueOrDefault(layer) + 1;

            if (entity is not BlockReference nestedReference)
                continue;

            var childName = CadHelpers.GetEffectiveBlockName(nestedReference, tr, out _);
            if (depth >= MaxXRayDepth)
            {
                budget.Truncated = true;
                nodeTruncated = true;
                continue;
            }

            children.Add(BuildXRayNode(
                nestedReference.BlockTableRecord,
                string.IsNullOrWhiteSpace(childName) ? "(bloc sans nom)" : childName,
                depth + 1,
                tr,
                ancestors,
                budget));
            if (budget.NodeCount >= MaxXRayNodes)
            {
                budget.Truncated = true;
                nodeTruncated = true;
                break;
            }
        }

        ancestors.Remove(definitionId);
        return new
        {
            name,
            depth,
            entityCount,
            entityTypes = entityTypes
                .OrderByDescending(entry => entry.Value)
                .ThenBy(entry => entry.Key, StringComparer.Ordinal)
                .Select(entry => new { name = entry.Key, count = entry.Value })
                .ToList(),
            layers = layers
                .OrderByDescending(entry => entry.Value)
                .ThenBy(entry => entry.Key, StringComparer.OrdinalIgnoreCase)
                .Take(12)
                .Select(entry => new { name = entry.Key, count = entry.Value })
                .ToList(),
            children,
            cycle = false,
            truncated = nodeTruncated,
            xref = false
        };
    }

    private sealed class XRayBudget
    {
        public int NodeCount { get; set; }
        public bool Truncated { get; set; }
    }
}
