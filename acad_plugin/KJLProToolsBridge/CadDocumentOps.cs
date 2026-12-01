using System.IO;
using System.Text.Json;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.Colors;
using Autodesk.AutoCAD.DatabaseServices;
using Autodesk.AutoCAD.EditorInput;
using Autodesk.AutoCAD.Geometry;
using AcadApp = Autodesk.AutoCAD.ApplicationServices.Core.Application;

namespace KJLProToolsBridge;

public sealed class CadDocumentOps
{
    private readonly BridgeRuntime _runtime;
    private string? _lastPolylineHandle;
    private List<double[]> _lastPolylinePoints = new();
    private readonly Dictionary<string, (double x, double y, double z)> _coordinateLabels = new();

    public CadDocumentOps(BridgeRuntime runtime)
    {
        _runtime = runtime;
    }

    public Task<object> ActivateDocumentAsync(JsonElement body)
    {
        var target = CadHelpers.GetString(body, "file").Trim();
        if (string.IsNullOrEmpty(target))
            throw new ApiException(400, "Nom de dessin manquant.");

        return _runtime.InvokeOnCadThreadAsync<object>(_ =>
        {
            var dm = AcadApp.DocumentManager;
            var targetKey = CadHelpers.NormalizePathKey(target);

            foreach (Document doc in dm)
            {
                var docName = Path.GetFileName(doc.Name);
                var docPath = doc.Database?.Filename ?? doc.Name ?? "";
                var docKey = CadHelpers.NormalizePathKey(docPath);

                bool matches = string.Equals(target, docName, StringComparison.OrdinalIgnoreCase)
                    || (!string.IsNullOrEmpty(docKey) && string.Equals(targetKey, docKey, StringComparison.OrdinalIgnoreCase));

                if (!matches) continue;

                dm.MdiActiveDocument = doc;
                _runtime.RefreshSnapshot();

                return new
                {
                    success = true,
                    active_document = docName,
                    document_path = docPath
                };
            }

            throw new ApiException(404, $"Dessin ouvert introuvable : {target}");
        }, requireDocument: false);
    }

    public Task<object> GetStylesAsync(JsonElement body)
    {
        var styleType = CadHelpers.GetString(body, "type", "texts").Trim().ToLowerInvariant();

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            var names = new SortedSet<string>(StringComparer.OrdinalIgnoreCase);

            using var tr = db.TransactionManager.StartTransaction();
            if (styleType is "blocks" or "block")
            {
                var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
                foreach (ObjectId id in bt)
                {
                    if (tr.GetObject(id, OpenMode.ForRead) is BlockTableRecord btr && !btr.Name.StartsWith('*'))
                        names.Add(btr.Name);
                }
            }
            else if (styleType is "mleaders" or "mleader" or "mleader_styles" or "mleaderstyles")
            {
                var dict = (DBDictionary)tr.GetObject(db.MLeaderStyleDictionaryId, OpenMode.ForRead);
                foreach (DBDictionaryEntry entry in dict)
                    names.Add(entry.Key);
            }
            else if (styleType is "dims" or "dim" or "dim_styles" or "dimstyles")
            {
                var dst = (DimStyleTable)tr.GetObject(db.DimStyleTableId, OpenMode.ForRead);
                foreach (ObjectId id in dst)
                {
                    if (tr.GetObject(id, OpenMode.ForRead) is DimStyleTableRecord r && !r.Name.StartsWith('*'))
                        names.Add(r.Name);
                }
            }
            else if (styleType is "layers" or "layer")
            {
                var lt = (LayerTable)tr.GetObject(db.LayerTableId, OpenMode.ForRead);
                foreach (ObjectId id in lt)
                {
                    if (tr.GetObject(id, OpenMode.ForRead) is LayerTableRecord r)
                        names.Add(r.Name);
                }
            }
            else
            {
                var tst = (TextStyleTable)tr.GetObject(db.TextStyleTableId, OpenMode.ForRead);
                foreach (ObjectId id in tst)
                {
                    if (tr.GetObject(id, OpenMode.ForRead) is TextStyleTableRecord r && !r.Name.StartsWith('*'))
                        names.Add(r.Name);
                }
            }
            tr.Commit();
            return names.ToList();
        });
    }

    public Task<object> FetchMLeaderStylesAsync()
    {
        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            var names = new SortedSet<string>(StringComparer.OrdinalIgnoreCase);
            using var tr = db.TransactionManager.StartTransaction();
            var dict = (DBDictionary)tr.GetObject(db.MLeaderStyleDictionaryId, OpenMode.ForRead);
            foreach (DBDictionaryEntry entry in dict)
                names.Add(entry.Key);
            tr.Commit();
            return names.ToList();
        });
    }

    public Task<object> FetchLayersAsync()
    {
        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            var layers = new List<object>();

            using var tr = db.TransactionManager.StartTransaction();
            var lt = (LayerTable)tr.GetObject(db.LayerTableId, OpenMode.ForRead);
            foreach (ObjectId id in lt)
            {
                if (tr.GetObject(id, OpenMode.ForRead) is not LayerTableRecord ltr) continue;
                string linetypeName = "Continuous";
                if (!ltr.LinetypeObjectId.IsNull && tr.GetObject(ltr.LinetypeObjectId, OpenMode.ForRead) is LinetypeTableRecord ltt)
                {
                    linetypeName = ltt.Name;
                }

                layers.Add(new
                {
                    name = ltr.Name,
                    color = ltr.Color.ColorIndex.ToString(),
                    linetype = linetypeName,
                    lineweight = "Default",
                    isPlottable = ltr.IsPlottable,
                    isFrozen = ltr.IsFrozen,
                    isLocked = ltr.IsLocked,
                    visible = !ltr.IsOff
                });
            }
            tr.Commit();
            return layers;
        });
    }

    public Task<object> GetLinetypesAsync()
    {
        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            var list = new List<string>();
            using var tr = db.TransactionManager.StartTransaction();
            var ltt = (LinetypeTable)tr.GetObject(db.LinetypeTableId, OpenMode.ForRead);
            foreach (ObjectId id in ltt)
            {
                if (tr.GetObject(id, OpenMode.ForRead) is LinetypeTableRecord rec)
                    list.Add(rec.Name);
            }
            tr.Commit();
            return list;
        });
    }

    public Task<object> ApplyLayersAsync(JsonElement body)
    {
        if (!body.TryGetProperty("layers", out var layersEl) || layersEl.ValueKind != JsonValueKind.Array || layersEl.GetArrayLength() == 0)
            throw new ApiException(400, "Aucun calque fourni.");

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            var applied = new List<string>();

            using var tr = db.TransactionManager.StartTransaction();
            var lt = (LayerTable)tr.GetObject(db.LayerTableId, OpenMode.ForWrite);
            var ltt = (LinetypeTable)tr.GetObject(db.LinetypeTableId, OpenMode.ForRead);

            foreach (var layDef in layersEl.EnumerateArray())
            {
                var name = CadHelpers.GetString(layDef, "name").Trim();
                if (string.IsNullOrEmpty(name)) continue;

                LayerTableRecord ltr;
                if (lt.Has(name))
                {
                    ltr = (LayerTableRecord)tr.GetObject(lt[name], OpenMode.ForWrite);
                }
                else
                {
                    ltr = new LayerTableRecord { Name = name };
                    lt.Add(ltr);
                    tr.AddNewlyCreatedDBObject(ltr, true);
                }

                if (layDef.TryGetProperty("color", out _))
                {
                    int colorIdx = CadHelpers.GetInt(layDef, "color", 7);
                    ltr.Color = Color.FromColorIndex(ColorMethod.ByAci, (short)Math.Clamp(colorIdx, 1, 255));
                }

                var ltype = CadHelpers.GetString(layDef, "linetype");
                if (!string.IsNullOrEmpty(ltype) && ltt.Has(ltype))
                {
                    ltr.LinetypeObjectId = ltt[ltype];
                }

                if (layDef.TryGetProperty("isFrozen", out _) && ltr.ObjectId != db.Clayer)
                    ltr.IsFrozen = CadHelpers.GetBool(layDef, "isFrozen");
                if (layDef.TryGetProperty("isLocked", out _))
                    ltr.IsLocked = CadHelpers.GetBool(layDef, "isLocked");
                if (layDef.TryGetProperty("visible", out _))
                    ltr.IsOff = !CadHelpers.GetBool(layDef, "visible", true);
                if (layDef.TryGetProperty("isPlottable", out _))
                    ltr.IsPlottable = CadHelpers.GetBool(layDef, "isPlottable", true);

                applied.Add(name);
            }

            tr.Commit();
            return new { success = true, applied };
        });
    }

    public Task<object> SelectPolylineAsync()
    {
        return _runtime.ExecuteInCommandContextAsync<object>(doc =>
        {
            var ed = doc.Editor;
            var opts = new PromptEntityOptions("\n[KJL Pro] Sélectionnez une Polyligne : ");
            opts.SetRejectMessage("\nL'entité sélectionnée n'est pas une polyligne.");
            opts.AddAllowedClass(typeof(Polyline), true);
            opts.AddAllowedClass(typeof(Polyline2d), true);
            opts.AddAllowedClass(typeof(Polyline3d), true);

            var res = ed.GetEntity(opts);
            if (res.Status != PromptStatus.OK)
            {
                return new
                {
                    coords = Array.Empty<object>(),
                    isClosed = false,
                    error = "Aucune polyligne sélectionnée."
                };
            }

            using var tr = doc.Database.TransactionManager.StartTransaction();
            var ent = tr.GetObject(res.ObjectId, OpenMode.ForRead);
            var pts = ExtractPolylineVertices(ent, tr, out bool isClosed);

            if (pts.Count == 0)
            {
                return new
                {
                    coords = Array.Empty<object>(),
                    isClosed = false,
                    error = "L'entité sélectionnée ne contient aucun sommet exploitable."
                };
            }

            _lastPolylineHandle = res.ObjectId.Handle.ToString();
            _lastPolylinePoints = pts.Select(p => new[] { p.X, p.Y, p.Z }).ToList();

            var coords = new List<object>();
            double total = 0.0;
            for (int i = 0; i < pts.Count; i++)
            {
                if (i > 0)
                {
                    total += pts[i].DistanceTo(pts[i - 1]);
                }
                coords.Add(new
                {
                    id = i + 1,
                    x = pts[i].X,
                    y = pts[i].Y,
                    z = pts[i].Z,
                    dist = total
                });
            }

            tr.Commit();
            return new { coords, isClosed };
        });
    }

    public Task<object> CheckPolylineModifiedAsync()
    {
        if (string.IsNullOrEmpty(_lastPolylineHandle))
            throw new ApiException(400, "Aucune polyligne suivie par le bridge.");

        var handle = _lastPolylineHandle;
        var prevPts = _lastPolylinePoints;

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            if (!CadHelpers.TryResolveHandle(doc.Database, handle, out var id))
                return true;

            using var tr = doc.Database.TransactionManager.StartTransaction();
            var ent = tr.GetObject(id, OpenMode.ForRead);
            var currentPts = ExtractPolylineVertices(ent, tr, out _);
            tr.Commit();

            if (currentPts.Count != prevPts.Count) return true;
            for (int i = 0; i < currentPts.Count; i++)
            {
                var p = currentPts[i];
                var prev = prevPts[i];
                if (Math.Abs(p.X - prev[0]) > 0.0001
                    || Math.Abs(p.Y - prev[1]) > 0.0001
                    || Math.Abs(p.Z - prev[2]) > 0.0001)
                {
                    return true;
                }
            }
            return false;
        });
    }

    private static List<Point3d> ExtractPolylineVertices(DBObject ent, Transaction tr, out bool isClosed)
    {
        var pts = new List<Point3d>();
        isClosed = false;

        if (ent is Polyline pl)
        {
            isClosed = pl.Closed;
            for (int i = 0; i < pl.NumberOfVertices; i++)
                pts.Add(pl.GetPoint3dAt(i));
        }
        else if (ent is Polyline2d pl2)
        {
            isClosed = pl2.Closed;
            foreach (ObjectId vId in pl2)
            {
                if (tr.GetObject(vId, OpenMode.ForRead) is Vertex2d v)
                    pts.Add(v.Position);
            }
        }
        else if (ent is Polyline3d pl3)
        {
            isClosed = pl3.Closed;
            foreach (ObjectId vId in pl3)
            {
                if (tr.GetObject(vId, OpenMode.ForRead) is PolylineVertex3d v)
                    pts.Add(v.Position);
            }
        }

        return pts;
    }

    public Task<object> CheckObjectsAsync()
    {
        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            int blocks = 0, texts = 0, mleaders = 0, dims = 0;

            using var tr = db.TransactionManager.StartTransaction();
            var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
            var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForRead);

            foreach (ObjectId entId in ms)
            {
                var ent = tr.GetObject(entId, OpenMode.ForRead);
                switch (ent)
                {
                    case BlockReference: blocks++; break;
                    case DBText:
                    case MText: texts++; break;
                    case MLeader: mleaders++; break;
                    case Dimension: dims++; break;
                }
            }
            tr.Commit();
            return new { blocks, texts, mleaders, dims };
        });
    }

    public Task<object> DeleteObjectsAsync(JsonElement body)
    {
        var entityType = CadHelpers.GetString(body, "type").Trim().ToLowerInvariant();
        if (entityType is not ("blocks" or "texts" or "mleaders" or "dims"))
            throw new ApiException(400, "Type d'entité inconnu.");

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            int deleted = 0;

            using var tr = db.TransactionManager.StartTransaction();
            foreach (var btrId in CadHelpers.GetAllLayoutBlockIds(db, tr))
            {
                var btr = (BlockTableRecord)tr.GetObject(btrId, OpenMode.ForRead);
                foreach (ObjectId entId in btr)
                {
                    var ent = tr.GetObject(entId, OpenMode.ForRead);
                    bool match = entityType switch
                    {
                        "blocks" => ent is BlockReference,
                        "texts" => ent is DBText || ent is MText,
                        "mleaders" => ent is MLeader,
                        "dims" => ent is Dimension,
                        _ => false
                    };
                    if (!match) continue;
                    ent.UpgradeOpen();
                    ent.Erase();
                    deleted++;
                }
            }
            tr.Commit();
            return new { success = true, deleted };
        });
    }

    public Task<object> InsertCadBlockAsync(JsonElement body)
    {
        var filepath = CadHelpers.GetString(body, "filepath").Trim();
        if (string.IsNullOrEmpty(filepath))
            throw new ApiException(400, "Chemin de bloc manquant.");

        if (!File.Exists(filepath))
            throw new ApiException(404, $"Fichier introuvable : {filepath}");

        bool interactive = CadHelpers.GetBool(body, "interactive", false);
        double scale = CadHelpers.GetDouble(body, "scale", 1.0);
        double rotDeg = CadHelpers.GetDouble(body, "rotation", 0.0);
        double tx = 0, ty = 0, tz = 0;
        if (body.TryGetProperty("coords", out var coordsEl) && coordsEl.ValueKind == JsonValueKind.Object)
        {
            tx = CadHelpers.GetDouble(coordsEl, "x", 0.0);
            ty = CadHelpers.GetDouble(coordsEl, "y", 0.0);
            tz = CadHelpers.GetDouble(coordsEl, "z", 0.0);
        }

        var blockName = Path.GetFileNameWithoutExtension(filepath).ToUpperInvariant();

        if (interactive)
        {
            return _runtime.InvokeOnCadThreadAsync<object>(doc =>
            {
                var abs = Path.GetFullPath(filepath).Replace('\\', '/');
                doc.SendStringToExecute($"_-INSERT \"{abs}\" ", true, false, false);
                return new
                {
                    success = true,
                    error = (string?)null,
                    blockName,
                    path = filepath,
                    handle = "",
                    strategy = "SendStringToExecute_Interactive",
                    message = $"Commande d'insertion interactive envoyée pour '{blockName}'."
                };
            });
        }

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            string handle;
            using var tr = db.TransactionManager.StartTransaction();
            var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);

            ObjectId blockId;
            if (bt.Has(blockName))
            {
                blockId = bt[blockName];
            }
            else
            {
                using var extDb = new Database(false, true);
                if (Path.GetExtension(filepath).Equals(".dxf", StringComparison.OrdinalIgnoreCase))
                    extDb.DxfIn(filepath, null);
                else
                    extDb.ReadDwgFile(filepath, FileOpenMode.OpenForReadAndAllShare, true, "");
                blockId = db.Insert(blockName, extDb, true);
                var importedBlock = (BlockTableRecord)tr.GetObject(blockId, OpenMode.ForWrite);
                CadHelpers.SetLibraryVersion(importedBlock, tr, filepath);
            }

            var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForWrite);
            var br = new BlockReference(new Point3d(tx, ty, tz), blockId)
            {
                ScaleFactors = new Scale3d(scale),
                Rotation = rotDeg * Math.PI / 180.0
            };
            ms.AppendEntity(br);
            tr.AddNewlyCreatedDBObject(br, true);
            CreateAttributesForBlockReference(br, blockId, tr);
            handle = br.Handle.ToString();
            tr.Commit();

            return new
            {
                success = true,
                error = (string?)null,
                blockName,
                path = filepath,
                handle,
                strategy = "InProcess_Transaction_InsertBlock",
                message = $"Bloc '{blockName}' inséré via InProcess Transaction."
            };
        });
    }

    public Task<object> InsertEntitiesWithHandlesAsync(JsonElement body)
    {
        var entType = CadHelpers.GetString(body, "type").Trim().ToLowerInvariant();
        if (!body.TryGetProperty("config", out var config) || config.ValueKind != JsonValueKind.Object)
            throw new ApiException(400, "Configuration manquante.");
        if (!config.TryGetProperty("coords", out var coordsEl) || coordsEl.ValueKind != JsonValueKind.Array || coordsEl.GetArrayLength() == 0)
            throw new ApiException(400, "Aucune coordonnée fournie.");

        var points = new List<Point3d>();
        foreach (var pt in coordsEl.EnumerateArray())
        {
            points.Add(new Point3d(
                CadHelpers.GetDouble(pt, "x", 0.0),
                CadHelpers.GetDouble(pt, "y", 0.0),
                CadHelpers.GetDouble(pt, "z", 0.0)
            ));
        }

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            var handles = new List<string>();
            var errors = new List<string>();

            using var tr = db.TransactionManager.StartTransaction();
            var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
            var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForWrite);

            if (entType is "blocks" or "block")
            {
                var blockName = CadHelpers.GetString(config, "blockName").Trim().ToUpperInvariant();
                if (string.IsNullOrEmpty(blockName))
                    throw new ApiException(400, "Nom de bloc manquant.");

                ObjectId blockDefId;
                if (bt.Has(blockName))
                {
                    blockDefId = bt[blockName];
                }
                else if (CadHelpers.GetBool(config, "autoCreateBlock", false))
                {
                    bt.UpgradeOpen();
                    var bdef = new BlockTableRecord { Name = blockName, Origin = Point3d.Origin };
                    blockDefId = bt.Add(bdef);
                    tr.AddNewlyCreatedDBObject(bdef, true);
                    var c = new Circle(Point3d.Origin, Vector3d.ZAxis, 1.5);
                    bdef.AppendEntity(c);
                    tr.AddNewlyCreatedDBObject(c, true);
                    var attTagDef = CadHelpers.GetString(config, "attrTag", "NUM").ToUpperInvariant();
                    var ad = new AttributeDefinition(Point3d.Origin, "1", attTagDef, "Numéro", db.Textstyle) { Height = 1.5 };
                    bdef.AppendEntity(ad);
                    tr.AddNewlyCreatedDBObject(ad, true);
                }
                else
                {
                    throw new ApiException(404, $"Définition de bloc '{blockName}' introuvable dans le dessin actif.");
                }

                double scale = CadHelpers.GetDouble(config, "blockScale", 1.0);
                double rot = CadHelpers.GetDouble(config, "blockRotation", 0.0) * Math.PI / 180.0;
                string attrTag = CadHelpers.GetString(config, "attrTag", "NUM").ToUpperInvariant();
                bool autoNumber = CadHelpers.GetBool(config, "autoNumber", false);

                for (int i = 0; i < points.Count; i++)
                {
                    try
                    {
                        var br = new BlockReference(points[i], blockDefId)
                        {
                            ScaleFactors = new Scale3d(scale),
                            Rotation = rot
                        };
                        ms.AppendEntity(br);
                        tr.AddNewlyCreatedDBObject(br, true);
                        CreateAttributesForBlockReference(br, blockDefId, tr, autoNumber ? (attrTag, (i + 1).ToString()) : null);
                        handles.Add(br.Handle.ToString());
                    }
                    catch (Exception ex)
                    {
                        errors.Add($"bloc #{i + 1}: {ex.Message}");
                    }
                }
            }
            else if (entType is "texts" or "text")
            {
                double height = CadHelpers.GetDouble(config, "textHeight", 2.5);
                string layerName = CadHelpers.GetString(config, "textLayer", "0");
                double rot = CadHelpers.GetDouble(config, "textRotation", 0.0) * Math.PI / 180.0;
                double ox = CadHelpers.GetDouble(config, "offsetX", 0.0);
                double oy = CadHelpers.GetDouble(config, "offsetY", 0.0);
                string template = CadHelpers.GetString(config, "textContent");
                if (string.IsNullOrEmpty(template))
                    template = CadHelpers.GetString(config, "textTemplate", "PT-{n}");
                if (string.IsNullOrEmpty(template))
                    template = "PT-{n}";

                var layerId = EnsureLayer(db, tr, layerName);

                for (int i = 0; i < points.Count; i++)
                {
                    try
                    {
                        var pt = points[i];
                        var mt = new MText
                        {
                            Location = new Point3d(pt.X + ox, pt.Y + oy, pt.Z),
                            Contents = template.Replace("{n}", (i + 1).ToString()),
                            TextHeight = height,
                            Rotation = rot,
                            LayerId = layerId
                        };
                        ms.AppendEntity(mt);
                        tr.AddNewlyCreatedDBObject(mt, true);
                        handles.Add(mt.Handle.ToString());
                    }
                    catch (Exception ex)
                    {
                        errors.Add($"texte #{i + 1}: {ex.Message}");
                    }
                }
            }
            else if (entType is "mleaders" or "mleader")
            {
                double scale = CadHelpers.GetDouble(config, "mleaderScale", 2.5);
                string layerName = CadHelpers.GetString(config, "mleaderLayer", "0");
                string styleName = CadHelpers.GetString(config, "selectedMLeaderStyle");
                if (string.IsNullOrEmpty(styleName))
                    styleName = CadHelpers.GetString(config, "mleaderStyle");
                string template = CadHelpers.GetString(config, "textContent");
                if (string.IsNullOrEmpty(template))
                    template = CadHelpers.GetString(config, "textTemplate", "PT-{n}");
                if (string.IsNullOrEmpty(template))
                    template = "PT-{n}";

                var ends = new List<Point3d>();
                if (config.TryGetProperty("leaderEnds", out var endsEl) && endsEl.ValueKind == JsonValueKind.Array)
                {
                    foreach (var pt in endsEl.EnumerateArray())
                    {
                        ends.Add(new Point3d(
                            CadHelpers.GetDouble(pt, "x", 0.0),
                            CadHelpers.GetDouble(pt, "y", 0.0),
                            CadHelpers.GetDouble(pt, "z", 0.0)
                        ));
                    }
                }

                var layerId = EnsureLayer(db, tr, layerName);
                ObjectId styleId = db.MLeaderstyle;
                if (!string.IsNullOrEmpty(styleName) && !styleName.Equals("Standard", StringComparison.OrdinalIgnoreCase))
                {
                    var dict = (DBDictionary)tr.GetObject(db.MLeaderStyleDictionaryId, OpenMode.ForRead);
                    if (dict.Contains(styleName))
                        styleId = dict.GetAt(styleName);
                }

                for (int i = 0; i < points.Count; i++)
                {
                    try
                    {
                        var start = points[i];
                        Point3d end;
                        if (i < ends.Count) end = ends[i];
                        else if (i + 1 < points.Count) end = points[i + 1];
                        else if (i > 0) end = points[i - 1];
                        else throw new InvalidOperationException("Point d'ancrage du leader non défini.");

                        var ml = new MLeader();
                        ml.SetDatabaseDefaults(db);
                        ml.MLeaderStyle = styleId;
                        ml.LayerId = layerId;
                        ml.Scale = scale;
                        ml.ContentType = ContentType.MTextContent;
                        var mt = new MText();
                        mt.SetDatabaseDefaults(db);
                        mt.Contents = template.Replace("{n}", (i + 1).ToString());
                        ml.MText = mt;

                        int leaderIdx = ml.AddLeader();
                        int lineIdx = ml.AddLeaderLine(leaderIdx);
                        ml.AddFirstVertex(lineIdx, start);
                        ml.AddLastVertex(lineIdx, end);

                        ms.AppendEntity(ml);
                        tr.AddNewlyCreatedDBObject(ml, true);
                        handles.Add(ml.Handle.ToString());
                    }
                    catch (Exception ex)
                    {
                        errors.Add($"leader #{i + 1}: {ex.Message}");
                    }
                }
            }
            else if (entType is "dims" or "dim")
            {
                double offset = CadHelpers.GetDouble(config, "dimOffset", 2.0);
                string styleName = CadHelpers.GetString(config, "selectedDimStyle", "Standard");
                ObjectId dimStyleId = db.Dimstyle;
                var dst = (DimStyleTable)tr.GetObject(db.DimStyleTableId, OpenMode.ForRead);
                if (!string.IsNullOrEmpty(styleName) && dst.Has(styleName))
                    dimStyleId = dst[styleName];

                for (int i = 0; i < points.Count - 1; i++)
                {
                    try
                    {
                        var p1 = points[i];
                        var p2 = points[i + 1];
                        double dx = p2.X - p1.X;
                        double dy = p2.Y - p1.Y;
                        double length = Math.Sqrt(dx * dx + dy * dy);
                        if (length <= 0.001)
                            throw new InvalidOperationException("Segments de cotation de longueur nulle.");

                        double tx = (p1.X + p2.X) / 2.0 - (dy / length) * offset;
                        double ty = (p1.Y + p2.Y) / 2.0 + (dx / length) * offset;
                        var dim = new AlignedDimension(p1, p2, new Point3d(tx, ty, p1.Z), null, dimStyleId);
                        ms.AppendEntity(dim);
                        tr.AddNewlyCreatedDBObject(dim, true);
                        handles.Add(dim.Handle.ToString());
                    }
                    catch (Exception ex)
                    {
                        errors.Add($"cotation #{i + 1}: {ex.Message}");
                    }
                }
            }
            else
            {
                throw new ApiException(400, $"Type d'entité non pris en charge : {entType}");
            }

            tr.Commit();

            if (errors.Count > 0)
            {
                return new
                {
                    success = false,
                    error = string.Join("; ", errors),
                    handles,
                    count = handles.Count,
                    strategy = "InProcess_NET"
                };
            }

            return new
            {
                success = handles.Count > 0,
                error = handles.Count > 0 ? (string?)null : "Aucune entité créée.",
                handles,
                count = handles.Count,
                strategy = "InProcess_NET"
            };
        });
    }

    public Task<object> UpdateEntitiesLiveAsync(JsonElement body)
    {
        if (!body.TryGetProperty("handles", out var handlesEl) || handlesEl.ValueKind != JsonValueKind.Array || handlesEl.GetArrayLength() == 0)
            throw new ApiException(400, "Aucun handle à mettre à jour.");

        body.TryGetProperty("params", out var p);
        var handlesList = handlesEl.EnumerateArray().Select(x => x.GetString() ?? "").Where(s => !string.IsNullOrEmpty(s)).ToList();

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            var updated = new List<string>();
            var failed = new List<object>();

            using var tr = db.TransactionManager.StartTransaction();
            foreach (var handle in handlesList)
            {
                try
                {
                    if (!CadHelpers.TryResolveHandle(db, handle, out var id))
                        throw new InvalidOperationException("Handle introuvable.");

                    var obj = tr.GetObject(id, OpenMode.ForWrite);
                    if (obj is BlockReference br)
                    {
                        double scale = CadHelpers.GetDouble(p, "blockScale", 1.0);
                        double rot = CadHelpers.GetDouble(p, "blockRotation", 0.0) * Math.PI / 180.0;
                        br.ScaleFactors = new Scale3d(scale);
                        br.Rotation = rot;
                    }
                    else if (obj is MText mt)
                    {
                        mt.TextHeight = CadHelpers.GetDouble(p, "textHeight", 2.5);
                        mt.Rotation = CadHelpers.GetDouble(p, "textRotation", 0.0) * Math.PI / 180.0;
                    }
                    else if (obj is MLeader ml)
                    {
                        ml.Scale = CadHelpers.GetDouble(p, "mleaderScale", 2.5);
                    }
                    updated.Add(handle);
                }
                catch (Exception ex)
                {
                    failed.Add(new { handle, error = ex.Message });
                }
            }
            tr.Commit();
            doc.Editor.Regen();

            return new
            {
                success = failed.Count == 0,
                error = failed.Count == 0 ? (string?)null : $"{failed.Count} entité(s) non mise(s) à jour.",
                updated,
                failed
            };
        });
    }

    public Task<object> CreateCadTableAsync(JsonElement body)
    {
        if (!body.TryGetProperty("data", out var dataEl) || dataEl.ValueKind != JsonValueKind.Array)
            throw new ApiException(400, "Données de table manquantes.");

        body.TryGetProperty("settings", out var settings);
        string title = CadHelpers.GetString(settings, "title", "Rapport de Comptage de Blocs");
        string hName = CadHelpers.GetString(settings, "headerName", "Nom du Bloc");
        string hCount = CadHelpers.GetString(settings, "headerCount", "Quantité");
        string hType = CadHelpers.GetString(settings, "headerType", "Type");
        var rows = dataEl.EnumerateArray().ToList();

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            Point3d insertion = Point3d.Origin;
            try
            {
                using var view = doc.Editor.GetCurrentView();
                insertion = new Point3d(view.CenterPoint.X, view.CenterPoint.Y, 0.0);
            }
            catch
            {
                insertion = Point3d.Origin;
            }

            using var tr = db.TransactionManager.StartTransaction();
            var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
            var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForWrite);

            var table = new Table();
            table.SetDatabaseDefaults(db);
            table.SetSize(2 + rows.Count, 3);
            table.SetRowHeight(10.0);
            table.SetColumnWidth(40.0);
            table.Position = insertion;
            table.Cells[0, 0].TextString = title;
            table.Cells[1, 0].TextString = hName;
            table.Cells[1, 1].TextString = hCount;
            table.Cells[1, 2].TextString = hType;

            for (int i = 0; i < rows.Count; i++)
            {
                int r = i + 2;
                table.Cells[r, 0].TextString = CadHelpers.GetString(rows[i], "name");
                table.Cells[r, 1].TextString = CadHelpers.GetString(rows[i], "count", "0");
                table.Cells[r, 2].TextString = CadHelpers.GetString(rows[i], "type", "Static");
            }

            table.GenerateLayout();
            ms.AppendEntity(table);
            tr.AddNewlyCreatedDBObject(table, true);
            tr.Commit();

            return new { success = true, error = (string?)null };
        });
    }

    public Task<object> GetDrawingStatsAsync()
    {
        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            int entities = 0;
            var xrefs = new List<object>();

            using var tr = db.TransactionManager.StartTransaction();
            var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
            foreach (ObjectId btrId in bt)
            {
                if (tr.GetObject(btrId, OpenMode.ForRead) is not BlockTableRecord btr) continue;
                if (btr.IsLayout)
                {
                    foreach (ObjectId _ in btr) entities++;
                }
                if (btr.IsFromExternalReference)
                {
                    xrefs.Add(new { name = btr.Name, path = btr.PathName ?? "" });
                }
            }
            int blockCount = 0;
            foreach (ObjectId _ in bt) blockCount++;
            tr.Commit();

            return new
            {
                success = true,
                drawing = Path.GetFileName(doc.Name),
                entities,
                blocks = blockCount,
                xrefs
            };
        });
    }

    public Task<object> GetAssetGeometryAsync(JsonElement body)
    {
        var fullPath = CadHelpers.GetString(body, "fullPath").Trim();
        var relSource = CadHelpers.GetString(body, "source").Trim();
        if (string.IsNullOrEmpty(fullPath) || !File.Exists(fullPath))
            throw new ApiException(404, $"Fichier CAO introuvable : {fullPath}");

        // Pure in-memory side Database read: never opens a visible drawing tab or touches ActiveDocument!
        using var sideDb = new Database(false, true);
        if (Path.GetExtension(fullPath).Equals(".dxf", StringComparison.OrdinalIgnoreCase))
            sideDb.DxfIn(fullPath, null);
        else
            sideDb.ReadDwgFile(fullPath, FileOpenMode.OpenForReadAndAllShare, true, "");

        var points = new List<object>();
        var edges = new List<int[]>();
        var states = new SortedSet<string>(StringComparer.OrdinalIgnoreCase);

        int? AddPoint(double x, double y, double z)
        {
            if (points.Count >= 400) return null;
            points.Add(new { x, y, z });
            return points.Count - 1;
        }

        using var tr = sideDb.TransactionManager.StartTransaction();
        var bt = (BlockTable)tr.GetObject(sideDb.BlockTableId, OpenMode.ForRead);
        var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForRead);

        foreach (ObjectId id in ms)
        {
            var ent = tr.GetObject(id, OpenMode.ForRead);
            if (ent is Polyline or Polyline2d or Polyline3d)
            {
                var pts = ExtractPolylineVertices(ent, tr, out bool closed);
                var indices = new List<int>();
                foreach (var p in pts)
                {
                    var idx = AddPoint(p.X, p.Y, p.Z);
                    if (idx.HasValue) indices.Add(idx.Value);
                }
                for (int i = 0; i < indices.Count - 1; i++)
                    edges.Add(new[] { indices[i], indices[i + 1] });
                if (closed && indices.Count > 2)
                    edges.Add(new[] { indices[^1], indices[0] });
            }
            else if (ent is Line line)
            {
                var a = AddPoint(line.StartPoint.X, line.StartPoint.Y, line.StartPoint.Z);
                var b = AddPoint(line.EndPoint.X, line.EndPoint.Y, line.EndPoint.Z);
                if (a.HasValue && b.HasValue) edges.Add(new[] { a.Value, b.Value });
            }
            else if (ent is Circle circle)
            {
                var centerIdx = AddPoint(circle.Center.X, circle.Center.Y, circle.Center.Z);
                for (int angle = 0; angle < 360; angle += 45)
                {
                    double rad = angle * Math.PI / 180.0;
                    var other = AddPoint(
                        circle.Center.X + circle.Radius * Math.Cos(rad),
                        circle.Center.Y + circle.Radius * Math.Sin(rad),
                        circle.Center.Z
                    );
                    if (centerIdx.HasValue && other.HasValue)
                        edges.Add(new[] { centerIdx.Value, other.Value });
                }
            }
            else if (ent is Arc arc)
            {
                var centerIdx = AddPoint(arc.Center.X, arc.Center.Y, arc.Center.Z);
                for (int angle = 0; angle < 360; angle += 45)
                {
                    double rad = angle * Math.PI / 180.0;
                    var other = AddPoint(
                        arc.Center.X + arc.Radius * Math.Cos(rad),
                        arc.Center.Y + arc.Radius * Math.Sin(rad),
                        arc.Center.Z
                    );
                    if (centerIdx.HasValue && other.HasValue)
                        edges.Add(new[] { centerIdx.Value, other.Value });
                }
            }
            else if (ent is BlockReference br)
            {
                AddPoint(br.Position.X, br.Position.Y, br.Position.Z);
                var eff = CadHelpers.GetEffectiveBlockName(br, tr, out _);
                if (!string.IsNullOrEmpty(eff)) states.Add(eff);
            }
        }
        tr.Commit();

        if (points.Count == 0)
            throw new ApiException(404, "Aucune géométrie exploitable dans ce dessin.");

        return Task.FromResult<object>(new
        {
            points,
            edges,
            states = states.ToList(),
            source = string.IsNullOrEmpty(relSource) ? Path.GetFileName(fullPath) : relSource
        });
    }

    public Task<object> RunVersionAuditAsync()
    {
        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            var counts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
            var versions = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

            using var tr = db.TransactionManager.StartTransaction();
            var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
            var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForRead);

            foreach (ObjectId id in ms)
            {
                if (tr.GetObject(id, OpenMode.ForRead) is not BlockReference br) continue;
                var name = CadHelpers.GetEffectiveBlockName(br, tr, out _).ToUpperInvariant();
                if (string.IsNullOrEmpty(name)) continue;

                counts[name] = counts.GetValueOrDefault(name) + 1;
                if (!versions.ContainsKey(name))
                {
                    var definitionId = br.IsDynamicBlock && !br.DynamicBlockTableRecord.IsNull
                        ? br.DynamicBlockTableRecord
                        : br.BlockTableRecord;
                    var definition = (BlockTableRecord)tr.GetObject(definitionId, OpenMode.ForRead);
                    versions[name] = CadHelpers.GetLibraryVersion(definition, tr);
                }
            }
            tr.Commit();

            return counts.OrderBy(kv => kv.Key)
                .Select(kv => new
                {
                    name = kv.Key,
                    count = kv.Value,
                    current_version = versions.GetValueOrDefault(kv.Key, "")
                })
                .ToList();
        });
    }

    public Task<object> UpdateAssetAsync(JsonElement body)
    {
        var blockName = CadHelpers.GetString(body, "blockName").Trim().ToUpperInvariant();
        var sourcePath = CadHelpers.GetString(body, "sourcePath").Trim();
        if (string.IsNullOrEmpty(blockName) || string.IsNullOrEmpty(sourcePath) || !File.Exists(sourcePath))
            throw new ApiException(404, "Asset bibliothèque introuvable.");

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            using var tr = db.TransactionManager.StartTransaction();
            var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
            var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForWrite);

            var oldRefs = new List<BlockReference>();
            foreach (ObjectId id in ms)
            {
                if (tr.GetObject(id, OpenMode.ForRead) is not BlockReference br) continue;
                var name = CadHelpers.GetEffectiveBlockName(br, tr, out _).ToUpperInvariant();
                if (name == blockName) oldRefs.Add(br);
            }

            if (oldRefs.Count == 0)
                throw new ApiException(404, "Aucune occurrence de ce bloc dans le dessin actif.");

            using var extDb = new Database(false, true);
            if (Path.GetExtension(sourcePath).Equals(".dxf", StringComparison.OrdinalIgnoreCase))
                extDb.DxfIn(sourcePath, null);
            else
                extDb.ReadDwgFile(sourcePath, FileOpenMode.OpenForReadAndAllShare, true, "");
            ObjectId newBlockId = db.Insert(blockName, extDb, true);
            var updatedBlock = (BlockTableRecord)tr.GetObject(newBlockId, OpenMode.ForWrite);
            CadHelpers.SetLibraryVersion(updatedBlock, tr, sourcePath);

            foreach (var oldBr in oldRefs)
            {
                var newBr = new BlockReference(oldBr.Position, newBlockId)
                {
                    ScaleFactors = oldBr.ScaleFactors,
                    Rotation = oldBr.Rotation,
                    LayerId = oldBr.LayerId
                };
                ms.AppendEntity(newBr);
                tr.AddNewlyCreatedDBObject(newBr, true);
                CreateAttributesForBlockReference(newBr, newBlockId, tr);
                oldBr.UpgradeOpen();
                oldBr.Erase();
            }

            tr.Commit();
            doc.Editor.Regen();
            return new { success = true, replaced = oldRefs.Count };
        });
    }

    public Task<object> StartCoordinateLabelingAsync(JsonElement body)
    {
        if (!body.TryGetProperty("coords", out var coordsEl) || coordsEl.ValueKind != JsonValueKind.Array || coordsEl.GetArrayLength() == 0)
            throw new ApiException(400, "Aucune coordonnée pour l'étiquetage.");

        var pts = coordsEl.EnumerateArray().Select(pt => (
            x: CadHelpers.GetDouble(pt, "x", 0.0),
            y: CadHelpers.GetDouble(pt, "y", 0.0),
            z: CadHelpers.GetDouble(pt, "z", 0.0)
        )).ToList();

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            _coordinateLabels.Clear();
            var handles = new List<string>();
            var db = doc.Database;

            using var tr = db.TransactionManager.StartTransaction();
            var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
            var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForWrite);

            foreach (var (x, y, z) in pts)
            {
                var mt = new MText
                {
                    Location = new Point3d(x, y, z),
                    Contents = $"{x:F2} / {y:F2}"
                };
                ms.AppendEntity(mt);
                tr.AddNewlyCreatedDBObject(mt, true);
                var h = mt.Handle.ToString();
                handles.Add(h);
                _coordinateLabels[h] = (x, y, z);
            }
            tr.Commit();

            return new { success = true, handles };
        });
    }

    public Task<object> UpdateLabelLiveAsync(JsonElement body)
    {
        var handle = CadHelpers.GetString(body, "handle").Trim();
        if (string.IsNullOrEmpty(handle) || !_coordinateLabels.TryGetValue(handle, out var pt))
            throw new ApiException(404, "Étiquette suivie introuvable.");

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            if (!CadHelpers.TryResolveHandle(doc.Database, handle, out var id))
                throw new ApiException(404, "Entité introuvable dans le dessin.");

            using var tr = doc.Database.TransactionManager.StartTransaction();
            if (tr.GetObject(id, OpenMode.ForWrite) is MText mt)
            {
                mt.Contents = $"{pt.x:F2} / {pt.y:F2}";
            }
            tr.Commit();
            return new { success = true };
        });
    }

    private static ObjectId EnsureLayer(Database db, Transaction tr, string layerName)
    {
        if (string.IsNullOrWhiteSpace(layerName)) return db.Clayer;
        var lt = (LayerTable)tr.GetObject(db.LayerTableId, OpenMode.ForRead);
        if (lt.Has(layerName)) return lt[layerName];
        lt.UpgradeOpen();
        var rec = new LayerTableRecord { Name = layerName };
        var id = lt.Add(rec);
        tr.AddNewlyCreatedDBObject(rec, true);
        return id;
    }

    private static void CreateAttributesForBlockReference(
        BlockReference br,
        ObjectId blockDefId,
        Transaction tr,
        (string tag, string value)? autoNum = null)
    {
        if (tr.GetObject(blockDefId, OpenMode.ForRead) is not BlockTableRecord btr || !btr.HasAttributeDefinitions)
            return;

        foreach (ObjectId id in btr)
        {
            if (tr.GetObject(id, OpenMode.ForRead) is not AttributeDefinition attDef || attDef.Constant)
                continue;
            var attRef = new AttributeReference();
            attRef.SetAttributeFromBlock(attDef, br.BlockTransform);
            attRef.Position = attDef.Position.TransformBy(br.BlockTransform);
            if (autoNum.HasValue && attRef.Tag.Equals(autoNum.Value.tag, StringComparison.OrdinalIgnoreCase))
            {
                attRef.TextString = autoNum.Value.value;
            }
            br.AttributeCollection.AppendAttribute(attRef);
            tr.AddNewlyCreatedDBObject(attRef, true);
        }
    }
}
