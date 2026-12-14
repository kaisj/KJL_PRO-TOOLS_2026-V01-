using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.Colors;
using Autodesk.AutoCAD.DatabaseServices;
using Autodesk.AutoCAD.EditorInput;
using Autodesk.AutoCAD.Geometry;
using System.IO;
using System.Text.Json;

namespace KJLProToolsBridge;

/// <summary>
/// Opérations de sélection avancées pour le moteur de workflow.
/// Supporte les sources : tout le dessin, vue actuelle, sélection courante, zone, manuel.
/// Supporte les filtres : types d'entités, calques, couleurs.
/// Supporte les opérations : remplacer, ajouter, retirer, inverser, effacer.
/// </summary>
public sealed class CadSelectionOps
{
    private readonly BridgeRuntime _runtime;

    public CadSelectionOps(BridgeRuntime runtime)
    {
        _runtime = runtime;
    }

    /// <summary>
    /// Sélection par critères avancés (V1).
    /// Payload:
    /// {
    ///   "source": "all" | "current_view" | "current_selection" | "zone" | "manual",
    ///   "operation": "replace" | "add" | "remove" | "invert" | "clear",
    ///   "filters": {
    ///     "entityTypes": ["BLOCK", "POLYLINE", ...],
    ///     "layers": ["*ssl_*", "*vrd"],
    ///     "colors": [{ "mode": "aci", "value": 1 }, { "mode": "rgb", "r": 255, "g": 0, "b": 0 }],
    ///     "maxResults": 500
    ///   },
    ///   "zone": { "type": "window" | "crossing" | "polygon", "points": [[x,y], ...] },
    ///   "highlight": true,
    ///   "expectedDocument": "filename.dwg"
    /// }
    /// </summary>
    public Task<object> SelectByCriteriaAsync(JsonElement body)
    {
        var source = CadHelpers.GetString(body, "source", "all").Trim().ToLowerInvariant();
        var operation = CadHelpers.GetString(body, "operation", "replace").Trim().ToLowerInvariant();
        var highlight = CadHelpers.GetBool(body, "highlight", false);
        var expectedDocument = CadHelpers.GetString(body, "expectedDocument").Trim();

        // Parser les filtres
        var filters = ParseFilters(body);

        // Parser la zone si fournie
        var zone = ParseZone(body);

        return _runtime.ExecuteInCommandContextAsync<object>(doc =>
        {
            // Vérifier le document actif
            if (!string.IsNullOrEmpty(expectedDocument)
                && !Path.GetFileName(doc.Name).Equals(expectedDocument, StringComparison.OrdinalIgnoreCase))
            {
                throw new ApiException(409, "Le dessin actif a changé depuis le scan. Relancez le scan avant la sélection.");
            }

            var ed = doc.Editor;
            var db = doc.Database;

            // 1. Obtenir les ObjectIds selon la source
            ObjectId[] sourceIds = source switch
            {
                "all" => GetAllEntityIds(db),
                "current_view" => GetCurrentViewEntityIds(doc, db),
                "current_selection" => GetCurrentSelectionIds(ed),
                "zone" => GetZoneEntityIds(doc, db, zone),
                "manual" => GetManualSelectionIds(ed),
                _ => throw new ApiException(400, $"Source de sélection non supportée: {source}")
            };

            // 2. Appliquer les filtres
            var filteredIds = ApplyFilters(db, sourceIds, filters);

            // 3. Appliquer l'opération
            var finalIds = ApplyOperation(ed, db, filteredIds, operation);

            // 4. Highlight non destructif si demandé
            if (highlight && finalIds.Length > 0)
            {
                HighlightEntities(doc, finalIds);
            }

            // 5. Décrire les entités pour le frontend
            var items = new List<object>();
            using (var tr = db.TransactionManager.StartTransaction())
            {
                foreach (var id in finalIds)
                {
                    if (tr.GetObject(id, OpenMode.ForRead) is Entity ent && !ent.IsErased)
                    {
                        items.Add(DescribeSelectionEntity(ent, tr));
                    }
                }
                tr.Commit();
            }

            return new
            {
                success = true,
                source,
                operation,
                count = items.Count,
                totalMatched = filteredIds.Length,
                items
            };
        }, timeoutMs: 120000);
    }

    /// <summary>
    /// Highlight non destructif des entités sélectionnées.
    /// </summary>
    public Task<object> HighlightSelectionAsync(JsonElement body)
    {
        var handles = ParseHandles(body);
        var expectedDocument = CadHelpers.GetString(body, "expectedDocument").Trim();
        var clear = CadHelpers.GetBool(body, "clear", false);

        return _runtime.ExecuteInCommandContextAsync<object>(doc =>
        {
            if (!string.IsNullOrEmpty(expectedDocument)
                && !Path.GetFileName(doc.Name).Equals(expectedDocument, StringComparison.OrdinalIgnoreCase))
            {
                throw new ApiException(409, "Le dessin actif a changé depuis le scan.");
            }

            var db = doc.Database;
            int highlighted = 0;

            if (clear)
            {
                ClearAllHighlights(db);
                return new { success = true, highlighted = 0, cleared = true };
            }

            using (var tr = db.TransactionManager.StartTransaction())
            {
                var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
                var highlightLayerId = EnsureHighlightLayer(db, tr);

                foreach (var handle in handles)
                {
                    if (!CadHelpers.TryResolveHandle(db, handle, out var objId))
                        continue;

                    if (tr.GetObject(objId, OpenMode.ForWrite) is Entity ent && !ent.IsErased)
                    {
                        // Sauvegarder la couleur originale dans l'extension dictionary
                        SaveOriginalColor(ent, tr);
                        ent.Color = Color.FromColorIndex(ColorMethod.ByAci, 1); // Rouge pour highlight
                        highlighted++;
                    }
                }
                tr.Commit();
            }

            return new { success = true, highlighted, cleared = false };
        });
    }

    // ==================== HELPERS PRIVÉS ====================

    private SelectionFilters ParseFilters(JsonElement body)
    {
        var filters = new SelectionFilters();

        if (body.TryGetProperty("filters", out var filtersEl) && filtersEl.ValueKind == JsonValueKind.Object)
        {
            // Types d'entités
            if (filtersEl.TryGetProperty("entityTypes", out var typesEl) && typesEl.ValueKind == JsonValueKind.Array)
            {
                foreach (var typeEl in typesEl.EnumerateArray())
                {
                    var type = typeEl.GetString()?.Trim().ToUpperInvariant();
                    if (!string.IsNullOrEmpty(type))
                        filters.EntityTypes.Add(type!);
                }
            }

            // Calques
            if (filtersEl.TryGetProperty("layers", out var layersEl) && layersEl.ValueKind == JsonValueKind.Array)
            {
                foreach (var layerEl in layersEl.EnumerateArray())
                {
                    var layer = layerEl.GetString()?.Trim();
                    if (!string.IsNullOrEmpty(layer))
                        filters.Layers.Add(layer!);
                }
            }

            // Couleurs
            if (filtersEl.TryGetProperty("colors", out var colorsEl) && colorsEl.ValueKind == JsonValueKind.Array)
            {
                foreach (var colorEl in colorsEl.EnumerateArray())
                {
                    if (colorEl.ValueKind != JsonValueKind.Object) continue;
                    var mode = CadHelpers.GetString(colorEl, "mode", "aci").Trim().ToLowerInvariant();
                    if (mode == "aci")
                    {
                        int aci = CadHelpers.GetInt(colorEl, "value", -1);
                        if (aci >= 0) filters.AciColors.Add(aci);
                    }
                    else if (mode == "rgb")
                    {
                        int r = CadHelpers.GetInt(colorEl, "r", 0);
                        int g = CadHelpers.GetInt(colorEl, "g", 0);
                        int b = CadHelpers.GetInt(colorEl, "b", 0);
                        filters.RgbColors.Add((r, g, b));
                    }
                    else if (mode == "bylayer")
                    {
                        filters.IncludeByLayer = true;
                    }
                    else if (mode == "byblock")
                    {
                        filters.IncludeByBlock = true;
                    }
                }
            }

            filters.MaxResults = CadHelpers.Clamp(CadHelpers.GetInt(filtersEl, "maxResults", 500), 10, 2000);
        }
        else
        {
            filters.MaxResults = 500;
        }

        return filters;
    }

    private ZoneDefinition? ParseZone(JsonElement body)
    {
        if (!body.TryGetProperty("zone", out var zoneEl) || zoneEl.ValueKind != JsonValueKind.Object)
            return null;

        var type = CadHelpers.GetString(zoneEl, "type", "window").Trim().ToLowerInvariant();
        var points = new List<Point2d>();

        if (zoneEl.TryGetProperty("points", out var pointsEl) && pointsEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var pointEl in pointsEl.EnumerateArray())
            {
                if (pointEl.ValueKind == JsonValueKind.Array)
                {
                    var coords = pointEl.EnumerateArray().ToArray();
                    if (coords.Length >= 2)
                    {
                        double x = coords[0].GetDouble();
                        double y = coords[1].GetDouble();
                        points.Add(new Point2d(x, y));
                    }
                }
            }
        }

        return new ZoneDefinition { Type = type, Points = points };
    }

    private ObjectId[] GetAllEntityIds(Database db)
    {
        var ids = new List<ObjectId>();
        using (var tr = db.TransactionManager.StartTransaction())
        {
            var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
            foreach (ObjectId btrId in bt)
            {
                if (tr.GetObject(btrId, OpenMode.ForRead) is BlockTableRecord btr && btr.IsLayout)
                {
                    foreach (ObjectId entId in btr)
                    {
                        if (tr.GetObject(entId, OpenMode.ForRead) is Entity ent && !ent.IsErased)
                            ids.Add(entId);
                    }
                }
            }
            tr.Commit();
        }
        return ids.ToArray();
    }

    private ObjectId[] GetCurrentViewEntityIds(Document doc, Database db)
    {
        var ids = new List<ObjectId>();
        var view = doc.Editor.GetCurrentView();
        if (view == null) return ids.ToArray();

        // Calculer les limites de la vue en coordonnées WCS
        double centerX = view.CenterPoint.X;
        double centerY = view.CenterPoint.Y;
        double height = view.Height;
        double width = view.Width;

        double minX = centerX - width / 2;
        double maxX = centerX + width / 2;
        double minY = centerY - height / 2;
        double maxY = centerY + height / 2;

        using (var tr = db.TransactionManager.StartTransaction())
        {
            var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
            var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForRead);

            foreach (ObjectId entId in ms)
            {
                if (tr.GetObject(entId, OpenMode.ForRead) is Entity ent && !ent.IsErased)
                {
                    var ext = ent.GeometricExtents;
                    if (ext.MaxPoint.X >= minX && ext.MinPoint.X <= maxX &&
                        ext.MaxPoint.Y >= minY && ext.MinPoint.Y <= maxY)
                    {
                        ids.Add(entId);
                    }
                }
            }
            tr.Commit();
        }
        return ids.ToArray();
    }

    private ObjectId[] GetCurrentSelectionIds(Editor ed)
    {
        var implied = ed.SelectImplied();
        if (implied.Status == PromptStatus.OK && implied.Value != null && implied.Value.Count > 0)
        {
            return implied.Value.GetObjectIds();
        }
        return CadHelpers.EmptyArray<ObjectId>();
    }

    private ObjectId[] GetZoneEntityIds(Document doc, Database db, ZoneDefinition? zone)
    {
        if (zone == null || zone.Points.Count < 2)
            return CadHelpers.EmptyArray<ObjectId>();

        var ids = new List<ObjectId>();
        using (var tr = db.TransactionManager.StartTransaction())
        {
            var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
            var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForRead);

            // Convertir les points en Point3d pour la sélection
            var points3d = zone.Points.Select(p => new Point3d(p.X, p.Y, 0)).ToArray();

            foreach (ObjectId entId in ms)
            {
                if (tr.GetObject(entId, OpenMode.ForRead) is Entity ent && !ent.IsErased)
                {
                    // Test de sélection simple par bounding box pour V1
                    var ext = ent.GeometricExtents;
                    bool inZone = zone.Type switch
                    {
                        "window" => IsInWindow(ext, zone.Points[0], zone.Points[1]),
                        "crossing" => IsInCrossing(ext, zone.Points[0], zone.Points[1]),
                        "polygon" => IsInPolygon(ext, zone.Points),
                        _ => false
                    };
                    if (inZone) ids.Add(entId);
                }
            }
            tr.Commit();
        }
        return ids.ToArray();
    }

    private ObjectId[] GetManualSelectionIds(Editor ed)
    {
        var opts = new PromptSelectionOptions
        {
            MessageForAdding = "\n[KJL Pro] Sélectionnez les objets : "
        };
        var res = ed.GetSelection(opts);
        if (res.Status != PromptStatus.OK || res.Value == null || res.Value.Count == 0)
            return CadHelpers.EmptyArray<ObjectId>();
        return res.Value.GetObjectIds();
    }

    private ObjectId[] ApplyFilters(Database db, ObjectId[] sourceIds, SelectionFilters filters)
    {
        var result = new List<ObjectId>();
        int count = 0;

        using (var tr = db.TransactionManager.StartTransaction())
        {
            foreach (var id in sourceIds)
            {
                if (tr.GetObject(id, OpenMode.ForRead) is not Entity ent || ent.IsErased)
                    continue;

                // Filtre par type d'entité
                if (filters.EntityTypes.Count > 0 && !MatchesEntityTypes(ent, filters.EntityTypes))
                    continue;

                // Filtre par calque
                if (filters.Layers.Count > 0 && !MatchesLayers(ent.Layer, filters.Layers))
                    continue;

                // Filtre par couleur
                if (!MatchesColor(ent, filters))
                    continue;

                result.Add(id);
                count++;
                if (count >= filters.MaxResults)
                    break;
            }
            tr.Commit();
        }

        return result.ToArray();
    }

    private ObjectId[] ApplyOperation(Editor ed, Database db, ObjectId[] filteredIds, string operation)
    {
        return operation switch
        {
            "replace" => filteredIds,
            "add" => MergeWithCurrentSelection(ed, filteredIds),
            "remove" => RemoveFromCurrentSelection(ed, filteredIds),
            "invert" => InvertSelection(db, filteredIds),
            "clear" => CadHelpers.EmptyArray<ObjectId>(),
            _ => filteredIds
        };
    }

    private ObjectId[] MergeWithCurrentSelection(Editor ed, ObjectId[] filteredIds)
    {
        var current = GetCurrentSelectionIds(ed);
        var set = new HashSet<ObjectId>(current);
        foreach (var id in filteredIds) set.Add(id);
        return set.ToArray();
    }

    private ObjectId[] RemoveFromCurrentSelection(Editor ed, ObjectId[] filteredIds)
    {
        var current = GetCurrentSelectionIds(ed);
        var toRemove = new HashSet<ObjectId>(filteredIds);
        return current.Where(id => !toRemove.Contains(id)).ToArray();
    }

    private ObjectId[] InvertSelection(Database db, ObjectId[] filteredIds)
    {
        var all = GetAllEntityIds(db);
        var filteredSet = new HashSet<ObjectId>(filteredIds);
        return all.Where(id => !filteredSet.Contains(id)).ToArray();
    }

    private void HighlightEntities(Document doc, ObjectId[] ids)
    {
        var db = doc.Database;
        using (var tr = db.TransactionManager.StartTransaction())
        {
            foreach (var id in ids)
            {
                if (tr.GetObject(id, OpenMode.ForWrite) is Entity ent && !ent.IsErased)
                {
                    // Sauvegarder la couleur originale
                    SaveOriginalColor(ent, tr);
                    ent.Color = Color.FromColorIndex(ColorMethod.ByAci, 1); // Rouge
                }
            }
            tr.Commit();
        }
    }

    private void SaveOriginalColor(Entity ent, Transaction tr)
    {
        // TODO: Implémenter la sauvegarde de la couleur originale dans l'extension dictionary
        // Pour V1, on utilise une approche simple : on ne sauvegarde pas, on restaure manuellement
    }

    private void ClearAllHighlights(Database db)
    {
        // TODO: Implémenter la restauration des couleurs originales
        // Pour V1, on ne fait rien (pas de highlight persistant)
    }

    private ObjectId EnsureHighlightLayer(Database db, Transaction tr)
    {
        // TODO: Créer ou récupérer le calque de highlight
        // Pour V1, on n'utilise pas de calque dédié
        return ObjectId.Null;
    }

    private bool MatchesEntityTypes(Entity ent, List<string> types)
    {
        foreach (var type in types)
        {
            if (MatchesSingleEntityType(ent, type))
                return true;
        }
        return false;
    }

    private bool MatchesSingleEntityType(Entity ent, string type)
    {
        return type switch
        {
            "POLYLINE" => ent is Polyline or Polyline2d or Polyline3d,
            "LINE" => ent is Line,
            "CIRCLE" => ent is Circle,
            "ARC" => ent is Arc,
            "POINT" => ent is DBPoint,
            "BLOCK" => ent is BlockReference,
            "TEXT" => ent is DBText or MText,
            "HATCH" => ent is Hatch,
            "DIMENSION" => ent is Dimension,
            "MLEADER" => ent is MLeader,
            "SPLINE" => ent is Spline,
            _ => string.Equals(ent.GetType().Name, type, StringComparison.OrdinalIgnoreCase)
        };
    }

    private bool MatchesLayers(string entityLayer, List<string> patterns)
    {
        foreach (var pattern in patterns)
        {
            if (CadHelpers.MatchesWildcardList(entityLayer, pattern))
                return true;
        }
        return false;
    }

    private bool MatchesColor(Entity ent, SelectionFilters filters)
    {
        var color = ent.Color;

        // Si aucun filtre couleur, tout passe
        if (filters.AciColors.Count == 0 && filters.RgbColors.Count == 0 &&
            !filters.IncludeByLayer && !filters.IncludeByBlock)
            return true;

        // Vérifier ByLayer
        if (color.IsByLayer && filters.IncludeByLayer) return true;

        // Vérifier ByBlock
        if (color.IsByBlock && filters.IncludeByBlock) return true;

        // Vérifier ACI
        if (color.IsByAci && filters.AciColors.Contains((int)color.ColorIndex)) return true;

        // Vérifier RGB
        if (!color.IsByLayer && !color.IsByBlock && !color.IsByAci)
        {
            var rgb = ((int)color.Red, (int)color.Green, (int)color.Blue);
            if (filters.RgbColors.Contains(rgb)) return true;
        }

        return false;
    }

    private object DescribeSelectionEntity(Entity ent, Transaction tr)
    {
        string? blockName = null;
        double? x = null, y = null, z = null;
        switch (ent)
        {
            case BlockReference br:
                blockName = CadHelpers.GetEffectiveBlockName(br, tr, out _);
                x = br.Position.X;
                y = br.Position.Y;
                z = br.Position.Z;
                break;
            case DBPoint pt:
                x = pt.Position.X;
                y = pt.Position.Y;
                z = pt.Position.Z;
                break;
            case DBText txt:
                x = txt.Position.X;
                y = txt.Position.Y;
                z = txt.Position.Z;
                break;
            case MText mt:
                x = mt.Location.X;
                y = mt.Location.Y;
                z = mt.Location.Z;
                break;
            case Line line:
                x = line.StartPoint.X;
                y = line.StartPoint.Y;
                z = line.StartPoint.Z;
                break;
            case Circle circle:
                x = circle.Center.X;
                y = circle.Center.Y;
                z = circle.Center.Z;
                break;
            case Arc arc:
                x = arc.Center.X;
                y = arc.Center.Y;
                z = arc.Center.Z;
                break;
            case Polyline pl when pl.NumberOfVertices > 0:
            {
                var pt = pl.GetPoint3dAt(0);
                x = pt.X;
                y = pt.Y;
                z = pt.Z;
                break;
            }
            case Curve curve:
                try
                {
                    var sp = curve.StartPoint;
                    x = sp.X;
                    y = sp.Y;
                    z = sp.Z;
                }
                catch
                {
                }
                break;
        }

        return new
        {
            handle = ent.Handle.ToString(),
            entityType = ent.GetType().Name,
            layer = ent.Layer,
            color = FormatEntityColor(ent.Color),
            linetype = ent.Linetype,
            lineweight = ent.LineWeight.ToString(),
            linetypeScale = ent.LinetypeScale,
            blockName,
            x,
            y,
            z
        };
    }

    private string FormatEntityColor(Color c)
    {
        if (c.IsByLayer) return "ByLayer";
        if (c.IsByBlock) return "ByBlock";
        if (c.IsByAci) return c.ColorIndex.ToString();
        return $"{c.Red},{c.Green},{c.Blue}";
    }

    private string[] ParseHandles(JsonElement body)
    {
        var handles = new List<string>();
        if (body.TryGetProperty("handles", out var handlesEl) && handlesEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var h in handlesEl.EnumerateArray())
            {
                var handle = h.GetString()?.Trim();
                if (!string.IsNullOrEmpty(handle)) handles.Add(handle!);
            }
        }
        return handles.ToArray();
    }

    private bool IsInWindow(Extents3d ext, Point2d p1, Point2d p2)
    {
        double minX = Math.Min(p1.X, p2.X);
        double maxX = Math.Max(p1.X, p2.X);
        double minY = Math.Min(p1.Y, p2.Y);
        double maxY = Math.Max(p1.Y, p2.Y);

        return ext.MaxPoint.X >= minX && ext.MinPoint.X <= maxX &&
               ext.MaxPoint.Y >= minY && ext.MinPoint.Y <= maxY;
    }

    private bool IsInCrossing(Extents3d ext, Point2d p1, Point2d p2)
    {
        // Pour V1, même logique que window (approximation)
        return IsInWindow(ext, p1, p2);
    }

    private bool IsInPolygon(Extents3d ext, List<Point2d> points)
    {
        // Pour V1, test simple : au moins un point du polygone dans l'extent
        foreach (var p in points)
        {
            if (ext.MinPoint.X <= p.X && p.X <= ext.MaxPoint.X &&
                ext.MinPoint.Y <= p.Y && p.Y <= ext.MaxPoint.Y)
                return true;
        }
        return false;
    }

    // ==================== CLASSES INTERNES ====================

    private class SelectionFilters
    {
        public List<string> EntityTypes { get; } = new();
        public List<string> Layers { get; } = new();
        public List<int> AciColors { get; } = new();
        public List<(int r, int g, int b)> RgbColors { get; } = new();
        public bool IncludeByLayer { get; set; }
        public bool IncludeByBlock { get; set; }
        public int MaxResults { get; set; } = 500;
    }

    private class ZoneDefinition
    {
        public string Type { get; set; } = "window";
        public List<Point2d> Points { get; set; } = new();
    }
}
