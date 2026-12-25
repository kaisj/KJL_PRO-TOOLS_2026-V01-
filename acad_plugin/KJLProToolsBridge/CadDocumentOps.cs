using System.Globalization;
using System.IO;
using System.Security.Cryptography;
using System.Text;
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
    private string? _lastPolylineSignature;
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

    public Task<object> FocusWindowAsync(JsonElement body)
    {
        bool maximize = CadHelpers.GetBool(body, "maximize", false);
        return _runtime.InvokeOnCadThreadAsync<object>(_ =>
        {
            CadHelpers.BringAutoCADToFront(maximize: maximize);
            return new
            {
                success = true,
                pid = CadHelpers.CurrentProcessId,
                port = PluginEntry.ActivePort
            };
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
                    if (tr.GetObject(id, OpenMode.ForRead) is BlockTableRecord btr
                        && !btr.IsLayout
                        && !btr.IsAnonymous
                        && !btr.IsFromExternalReference
                        && !btr.IsFromOverlayReference
                        && !btr.IsDependent
                        && !btr.Name.StartsWith('*'))
                    {
                        names.Add(btr.Name);
                    }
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
                    var layColorStr = CadHelpers.GetString(layDef, "color");
                    var parsedLayerColor = ParseCadEntityColor(layColorStr);
                    if (parsedLayerColor != null)
                    {
                        ltr.Color = parsedLayerColor;
                    }
                    else
                    {
                        int colorIdx = CadHelpers.GetInt(layDef, "color", 7);
                        ltr.Color = Color.FromColorIndex(ColorMethod.ByAci, (short)CadHelpers.Clamp(colorIdx, 1, 255));
                    }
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
            var opts = new PromptEntityOptions("\n[KJL Pro] Sélectionnez une Polyligne ou Courbe : ");
            opts.SetRejectMessage("\nL'entité sélectionnée n'est pas une polyligne ou courbe prise en charge.");
            opts.AddAllowedClass(typeof(Polyline), true);
            opts.AddAllowedClass(typeof(Polyline2d), true);
            opts.AddAllowedClass(typeof(Polyline3d), true);
            opts.AddAllowedClass(typeof(Spline), true);
            opts.AddAllowedClass(typeof(Arc), true);
            opts.AddAllowedClass(typeof(Line), true);

            var res = ed.GetEntity(opts);
            if (res.Status != PromptStatus.OK)
            {
                return new
                {
                    coords = CadHelpers.EmptyArray<object>(),
                    sampledPoints = CadHelpers.EmptyArray<object>(),
                    isClosed = false,
                    error = "Aucune polyligne sélectionnée."
                };
            }

            using var tr = doc.Database.TransactionManager.StartTransaction();
            var ent = tr.GetObject(res.ObjectId, OpenMode.ForRead);
            var snapshot = BuildPolylineSnapshot(ent, tr);
            tr.Commit();

            if (snapshot == null || snapshot.Coords.Count == 0)
            {
                return new
                {
                    coords = CadHelpers.EmptyArray<object>(),
                    sampledPoints = CadHelpers.EmptyArray<object>(),
                    isClosed = false,
                    error = "L'entité sélectionnée ne contient aucun sommet exploitable."
                };
            }

            _lastPolylineHandle = snapshot.Handle;
            _lastPolylineSignature = snapshot.Signature;

            return ToPolylinePayload(snapshot, modified: false, tracked: true, exists: true);
        }, bringToFront: true);
    }

    public Task<object> CheckPolylineModifiedAsync()
    {
        if (string.IsNullOrEmpty(_lastPolylineHandle))
            throw new ApiException(400, "Aucune polyligne suivie par le bridge.");

        var handle = _lastPolylineHandle;
        var prevSig = _lastPolylineSignature ?? "";

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            if (!CadHelpers.TryResolveHandle(doc.Database, handle, out var id))
                return true;

            using var tr = doc.Database.TransactionManager.StartTransaction();
            var ent = tr.GetObject(id, OpenMode.ForRead);
            var snapshot = BuildPolylineSnapshot(ent, tr);
            tr.Commit();

            if (snapshot == null) return true;
            return !string.Equals(snapshot.Signature, prevSig, StringComparison.Ordinal);
        });
    }

    public Task<object> GetTrackedPolylineAsync(JsonElement body)
    {
        var requestedHandle = CadHelpers.GetString(body, "handle").Trim();
        var clientSig = CadHelpers.GetString(body, "lastSignature").Trim();
        var handle = !string.IsNullOrEmpty(requestedHandle) ? requestedHandle : _lastPolylineHandle;

        if (string.IsNullOrEmpty(handle))
        {
            return Task.FromResult<object>(new
            {
                tracked = false,
                exists = false,
                modified = false
            });
        }

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            if (!CadHelpers.TryResolveHandle(doc.Database, handle, out var id))
            {
                if (string.Equals(_lastPolylineHandle, handle, StringComparison.OrdinalIgnoreCase))
                {
                    _lastPolylineHandle = null;
                    _lastPolylineSignature = null;
                }
                return new
                {
                    tracked = true,
                    exists = false,
                    deleted = true,
                    modified = true,
                    handle
                };
            }

            using var tr = doc.Database.TransactionManager.StartTransaction();
            var ent = tr.GetObject(id, OpenMode.ForRead);
            var snapshot = BuildPolylineSnapshot(ent, tr);
            tr.Commit();

            if (snapshot == null)
            {
                return new
                {
                    tracked = true,
                    exists = false,
                    deleted = true,
                    modified = true,
                    handle
                };
            }

            var baseline = !string.IsNullOrEmpty(clientSig)
                ? clientSig
                : (string.Equals(_lastPolylineHandle, handle, StringComparison.OrdinalIgnoreCase)
                    ? (_lastPolylineSignature ?? "")
                    : "");

            bool changed = !string.Equals(snapshot.Signature, baseline, StringComparison.Ordinal);
            _lastPolylineHandle = snapshot.Handle;
            _lastPolylineSignature = snapshot.Signature;

            return ToPolylinePayload(snapshot, modified: changed, tracked: true, exists: true);
        });
    }

    public Task<object> ZoomPolylineAsync(JsonElement body)
    {
        var requestedHandle = CadHelpers.GetString(body, "handle").Trim();
        var handle = !string.IsNullOrEmpty(requestedHandle) ? requestedHandle : _lastPolylineHandle;
        if (string.IsNullOrEmpty(handle))
            throw new ApiException(400, "Aucune polyligne active à cadrer dans AutoCAD.");

        return _runtime.ExecuteInCommandContextAsync<object>(doc =>
        {
            var db = doc.Database;
            ObjectId entId;
            Extents3d? extents = null;
            Point3d fallbackCenter = Point3d.Origin;

            using (var tr = db.TransactionManager.StartTransaction())
            {
                if (!CadHelpers.TryResolveHandle(db, handle, out entId))
                    throw new ApiException(404, "La polyligne ciblée n'existe plus dans le dessin actif.");
                if (tr.GetObject(entId, OpenMode.ForRead) is not Entity ent)
                    throw new ApiException(409, "L'entité ciblée n'est pas un objet graphique.");

                try
                {
                    extents = ent.GeometricExtents;
                }
                catch
                {
                    var pts = ExtractPolylineVertices(ent, tr, out _);
                    if (pts.Count > 0)
                    {
                        double minX = pts.Min(p => p.X), maxX = pts.Max(p => p.X);
                        double minY = pts.Min(p => p.Y), maxY = pts.Max(p => p.Y);
                        double minZ = pts.Min(p => p.Z), maxZ = pts.Max(p => p.Z);
                        extents = new Extents3d(new Point3d(minX, minY, minZ), new Point3d(maxX, maxY, maxZ));
                    }
                }
                tr.Commit();
            }

            var center = extents.HasValue
                ? new Point3d(
                    (extents.Value.MinPoint.X + extents.Value.MaxPoint.X) * 0.5,
                    (extents.Value.MinPoint.Y + extents.Value.MaxPoint.Y) * 0.5,
                    (extents.Value.MinPoint.Z + extents.Value.MaxPoint.Z) * 0.5)
                : fallbackCenter;
            double width = extents.HasValue ? Math.Abs(extents.Value.MaxPoint.X - extents.Value.MinPoint.X) : 10.0;
            double height = extents.HasValue ? Math.Abs(extents.Value.MaxPoint.Y - extents.Value.MinPoint.Y) : 10.0;
            double halfW = Math.Max(width * 0.65, 2.0);
            double halfH = Math.Max(height * 0.65, 2.0);

            var minimum = new Point3d(center.X - halfW, center.Y - halfH, center.Z);
            var maximum = new Point3d(center.X + halfW, center.Y + halfH, center.Z);

            doc.Editor.SetImpliedSelection(new[] { entId });
            CadHelpers.ZoomDocumentToWindow(doc, minimum, maximum);
            doc.Editor.Regen();
            return new { success = true, handle };
        }, bringToFront: true);
    }

    public Task<object> ReversePolylineAsync(JsonElement body)
    {
        var requestedHandle = CadHelpers.GetString(body, "handle").Trim();
        var handle = !string.IsNullOrEmpty(requestedHandle) ? requestedHandle : _lastPolylineHandle;
        if (string.IsNullOrEmpty(handle))
            throw new ApiException(400, "Aucune polyligne active à inverser.");

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            using var tr = db.TransactionManager.StartTransaction();
            if (!CadHelpers.TryResolveHandle(db, handle, out var entId))
                throw new ApiException(404, "La polyligne ciblée n'existe plus dans le dessin actif.");

            var obj = tr.GetObject(entId, OpenMode.ForWrite);
            if (obj is Polyline pl)
            {
                int n = pl.NumberOfVertices;
                if (n < 2)
                    throw new ApiException(400, "La polyligne doit contenir au moins 2 sommets.");

                var verts = new List<(Point2d pos, double bulge, double sw, double ew)>(n);
                for (int i = 0; i < n; i++)
                {
                    verts.Add((pl.GetPoint2dAt(i), pl.GetBulgeAt(i), pl.GetStartWidthAt(i), pl.GetEndWidthAt(i)));
                }

                bool closed = pl.Closed;
                for (int k = 0; k < n; k++)
                {
                    int srcVertIdx = n - 1 - k;
                    pl.SetPointAt(k, verts[srcVertIdx].pos);

                    int segIdx = k < n - 1 ? (n - 2 - k) : (closed ? n - 1 : -1);
                    if (segIdx >= 0)
                    {
                        pl.SetBulgeAt(k, -verts[segIdx].bulge);
                        pl.SetStartWidthAt(k, verts[segIdx].ew);
                        pl.SetEndWidthAt(k, verts[segIdx].sw);
                    }
                    else
                    {
                        pl.SetBulgeAt(k, 0.0);
                        pl.SetStartWidthAt(k, 0.0);
                        pl.SetEndWidthAt(k, 0.0);
                    }
                }
            }
            else if (obj is Polyline2d pl2)
            {
                var vObjs = new List<Vertex2d>();
                foreach (ObjectId vId in pl2)
                {
                    if (tr.GetObject(vId, OpenMode.ForWrite) is Vertex2d v &&
                        (pl2.PolyType == Poly2dType.SimplePoly || v.VertexType != Vertex2dType.SplineControlVertex))
                    {
                        vObjs.Add(v);
                    }
                }
                int n = vObjs.Count;
                if (n < 2)
                    throw new ApiException(400, "La polyligne 2D doit contenir au moins 2 sommets.");

                var orig = vObjs.Select(v => (pos: v.Position, bulge: v.Bulge)).ToList();
                bool closed = pl2.Closed;
                for (int k = 0; k < n; k++)
                {
                    vObjs[k].Position = orig[n - 1 - k].pos;
                    int segIdx = k < n - 1 ? (n - 2 - k) : (closed ? n - 1 : -1);
                    vObjs[k].Bulge = segIdx >= 0 ? -orig[segIdx].bulge : 0.0;
                }
            }
            else if (obj is Polyline3d pl3)
            {
                var vObjs = new List<PolylineVertex3d>();
                foreach (ObjectId vId in pl3)
                {
                    if (tr.GetObject(vId, OpenMode.ForWrite) is PolylineVertex3d v &&
                        (pl3.PolyType == Poly3dType.SimplePoly || v.VertexType != Vertex3dType.ControlVertex))
                    {
                        vObjs.Add(v);
                    }
                }
                int n = vObjs.Count;
                if (n < 2)
                    throw new ApiException(400, "La polyligne 3D doit contenir au moins 2 sommets.");

                var origPos = vObjs.Select(v => v.Position).ToList();
                for (int k = 0; k < n; k++)
                    vObjs[k].Position = origPos[n - 1 - k];
            }
            else if (obj is Line line)
            {
                var s = line.StartPoint;
                line.StartPoint = line.EndPoint;
                line.EndPoint = s;
            }
            else
            {
                throw new ApiException(400, $"L'inversion directe n'est pas prise en charge pour le type '{obj.GetType().Name}'.");
            }

            var snapshot = BuildPolylineSnapshot(obj, tr);
            tr.Commit();
            doc.Editor.Regen();

            if (snapshot == null)
                throw new ApiException(500, "Impossible de relire la polyligne inversée.");

            _lastPolylineHandle = snapshot.Handle;
            _lastPolylineSignature = snapshot.Signature;

            return ToPolylinePayload(snapshot, modified: false, tracked: true, exists: true, success: true, extraMessage: "Sens de la polyligne inversé.");
        });
    }

    public Task<object> DrawPolylineAsync(JsonElement body)
    {
        if (!body.TryGetProperty("coords", out var coordsEl) || coordsEl.ValueKind != JsonValueKind.Array || coordsEl.GetArrayLength() < 2)
            throw new ApiException(400, "Au moins 2 sommets sont requis pour tracer une polyligne dans AutoCAD.");

        var vertices = new List<(double x, double y, double z, double bulge)>();
        foreach (var pt in coordsEl.EnumerateArray())
        {
            double x = CadHelpers.GetDouble(pt, "x", double.NaN);
            double y = CadHelpers.GetDouble(pt, "y", double.NaN);
            double z = CadHelpers.GetDouble(pt, "z", 0.0);
            double bulge = CadHelpers.GetDouble(pt, "bulge", 0.0);
            if (CadHelpers.IsFinite(x) && CadHelpers.IsFinite(y))
                vertices.Add((x, y, CadHelpers.IsFinite(z) ? z : 0.0, CadHelpers.IsFinite(bulge) ? bulge : 0.0));
        }

        if (vertices.Count < 2)
            throw new ApiException(400, "Coordonnées invalides : au moins 2 points XY valides sont requis.");

        bool isClosed = CadHelpers.GetBool(body, "isClosed", false);
        var requestedLayer = CadHelpers.GetString(body, "layer", "").Trim();

        return _runtime.ExecuteInCommandContextAsync<object>(doc =>
        {
            var db = doc.Database;
            PolylineSnapshot? snapshot;
            ObjectId newId;

            using (var tr = db.TransactionManager.StartTransaction())
            {
                var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
                var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForWrite);

                var pl = new Polyline(vertices.Count)
                {
                    Closed = isClosed,
                    Elevation = vertices[0].z
                };
                if (!string.IsNullOrEmpty(requestedLayer) && requestedLayer != "0")
                {
                    pl.LayerId = EnsureLayer(db, tr, requestedLayer);
                }

                for (int i = 0; i < vertices.Count; i++)
                {
                    pl.AddVertexAt(i, new Point2d(vertices[i].x, vertices[i].y), vertices[i].bulge, 0.0, 0.0);
                }

                newId = ms.AppendEntity(pl);
                tr.AddNewlyCreatedDBObject(pl, true);
                snapshot = BuildPolylineSnapshot(pl, tr);
                tr.Commit();
            }

            if (snapshot == null)
                throw new ApiException(500, "Impossible de lire la polyligne créée.");

            double minX = vertices.Min(v => v.x), maxX = vertices.Max(v => v.x);
            double minY = vertices.Min(v => v.y), maxY = vertices.Max(v => v.y);
            double cx = (minX + maxX) * 0.5, cy = (minY + maxY) * 0.5;
            double halfW = Math.Max((maxX - minX) * 0.65, 2.0);
            double halfH = Math.Max((maxY - minY) * 0.65, 2.0);

            doc.Editor.SetImpliedSelection(new[] { newId });
            CadHelpers.ZoomDocumentToWindow(
                doc,
                new Point3d(cx - halfW, cy - halfH, vertices[0].z),
                new Point3d(cx + halfW, cy + halfH, vertices[0].z)
            );
            doc.Editor.Regen();

            _lastPolylineHandle = snapshot.Handle;
            _lastPolylineSignature = snapshot.Signature;

            return ToPolylinePayload(snapshot, modified: false, tracked: true, exists: true, success: true, extraMessage: $"Polyligne créée (#{snapshot.Handle}).");
        });
    }

    private static object ToPolylinePayload(
        PolylineSnapshot snapshot,
        bool modified,
        bool tracked,
        bool exists,
        bool success = true,
        string? extraMessage = null) => new
    {
        success,
        message = extraMessage,
        tracked,
        exists,
        modified,
        handle = snapshot.Handle,
        layer = snapshot.Layer,
        entityType = snapshot.EntityType,
        isClosed = snapshot.IsClosed,
        hasCurves = snapshot.HasCurves,
        trueLength = snapshot.TrueLength,
        trueArea = snapshot.TrueArea,
        signature = snapshot.Signature,
        coords = snapshot.Coords.Select(c => new
        {
            id = c.Id,
            x = c.X,
            y = c.Y,
            z = c.Z,
            dist = c.Dist,
            bulge = c.Bulge,
            segmentType = c.SegmentType,
            radius = c.Radius
        }).ToList(),
        sampledPoints = snapshot.SampledPoints.Select(p => new
        {
            x = p.X,
            y = p.Y,
            z = p.Z,
            dist = p.Dist
        }).ToList()
    };

    private static PolylineSnapshot? BuildPolylineSnapshot(DBObject obj, Transaction tr)
    {
        if (obj is not Entity ent) return null;

        var handle = ent.Handle.ToString();
        var layer = string.IsNullOrEmpty(ent.Layer) ? "0" : ent.Layer;
        var coords = new List<PolylineVertexInfo>();
        var sampled = new List<SampledCurvePoint>();
        bool isClosed = false;
        bool hasCurves = false;
        double trueLength = 0.0;
        double trueArea = 0.0;
        string entityType = ent.GetType().Name;

        if (ent is Curve curve)
        {
            isClosed = curve.Closed;
            try
            {
                trueLength = Math.Abs(curve.GetDistanceAtParameter(curve.EndParam) - curve.GetDistanceAtParameter(curve.StartParam));
                if (!CadHelpers.IsFinite(trueLength)) trueLength = 0.0;
            }
            catch
            {
                trueLength = 0.0;
            }

            if (isClosed)
            {
                try
                {
                    trueArea = Math.Abs(curve.Area);
                    if (!CadHelpers.IsFinite(trueArea)) trueArea = 0.0;
                }
                catch
                {
                    trueArea = 0.0;
                }
            }
        }

        if (ent is Polyline pl)
        {
            entityType = "Polyline";
            isClosed = pl.Closed;
            int count = pl.NumberOfVertices;
            double accum = 0.0;

            for (int i = 0; i < count; i++)
            {
                var p = pl.GetPoint3dAt(i);
                double bulge = pl.GetBulgeAt(i);
                if (Math.Abs(bulge) > 1e-7) hasCurves = true;

                double dist = accum;
                try
                {
                    dist = pl.GetDistanceAtParameter(i);
                }
                catch
                {
                    dist = accum;
                }

                double? radius = null;
                string segType = "Line";
                int nextIdx = (i + 1) % count;
                if (i < count - 1 || isClosed)
                {
                    var pNext = pl.GetPoint3dAt(nextIdx);
                    double chord = Hypot2D(pNext.X - p.X, pNext.Y - p.Y);
                    if (Math.Abs(bulge) > 1e-7 && chord > 1e-9)
                    {
                        segType = "Arc";
                        double theta = 4.0 * Math.Atan(bulge);
                        double r = chord * (1.0 + bulge * bulge) / (4.0 * Math.Abs(bulge));
                        radius = r;
                        accum += r * Math.Abs(theta);
                    }
                    else
                    {
                        accum += p.DistanceTo(pNext);
                    }
                }

                coords.Add(new PolylineVertexInfo(i + 1, p.X, p.Y, p.Z, dist, bulge, segType, radius));
            }

            if (trueLength <= 0.0 && accum > 0.0) trueLength = accum;
            sampled = SampleBulgePolylinePoints(coords, isClosed);
        }
        else if (ent is Polyline2d pl2)
        {
            entityType = "Polyline2d";
            isClosed = pl2.Closed;
            var rawVerts = new List<(Point3d pt, double bulge)>();
            foreach (ObjectId vId in pl2)
            {
                if (tr.GetObject(vId, OpenMode.ForRead) is Vertex2d v)
                {
                    if (pl2.PolyType != Poly2dType.SimplePoly && v.VertexType == Vertex2dType.SplineControlVertex)
                        continue;
                    rawVerts.Add((v.Position, v.Bulge));
                    if (Math.Abs(v.Bulge) > 1e-7) hasCurves = true;
                }
            }
            if (pl2.PolyType != Poly2dType.SimplePoly) hasCurves = true;

            double accum = 0.0;
            for (int i = 0; i < rawVerts.Count; i++)
            {
                var (p, bulge) = rawVerts[i];
                double? radius = null;
                string segType = Math.Abs(bulge) > 1e-7 ? "Arc" : "Line";
                double segLen = 0.0;
                if (i < rawVerts.Count - 1 || isClosed)
                {
                    var pNext = rawVerts[(i + 1) % rawVerts.Count].pt;
                    double chord = Hypot2D(pNext.X - p.X, pNext.Y - p.Y);
                    if (Math.Abs(bulge) > 1e-7 && chord > 1e-9)
                    {
                        double theta = 4.0 * Math.Atan(bulge);
                        double r = chord * (1.0 + bulge * bulge) / (4.0 * Math.Abs(bulge));
                        radius = r;
                        segLen = r * Math.Abs(theta);
                    }
                    else
                    {
                        segLen = p.DistanceTo(pNext);
                    }
                }
                coords.Add(new PolylineVertexInfo(i + 1, p.X, p.Y, p.Z, accum, bulge, segType, radius));
                accum += segLen;
            }
            if (trueLength <= 0.0 && accum > 0.0) trueLength = accum;
            sampled = pl2.PolyType == Poly2dType.SimplePoly
                ? SampleBulgePolylinePoints(coords, isClosed)
                : SampleCurveByDistance(pl2, trueLength, 96);
        }
        else if (ent is Polyline3d pl3)
        {
            entityType = "Polyline3d";
            isClosed = pl3.Closed;
            var pts = new List<Point3d>();
            foreach (ObjectId vId in pl3)
            {
                if (tr.GetObject(vId, OpenMode.ForRead) is PolylineVertex3d v)
                {
                    if (pl3.PolyType != Poly3dType.SimplePoly && v.VertexType == Vertex3dType.ControlVertex)
                        continue;
                    pts.Add(v.Position);
                }
            }
            if (pl3.PolyType != Poly3dType.SimplePoly) hasCurves = true;
            double accum = 0.0;
            for (int i = 0; i < pts.Count; i++)
            {
                if (i > 0) accum += pts[i].DistanceTo(pts[i - 1]);
                coords.Add(new PolylineVertexInfo(i + 1, pts[i].X, pts[i].Y, pts[i].Z, accum, 0.0, "Line", null));
            }
            sampled = pl3.PolyType == Poly3dType.SimplePoly
                ? coords.Select(c => new SampledCurvePoint(c.X, c.Y, c.Z, c.Dist)).ToList()
                : SampleCurveByDistance(pl3, trueLength, 96);
        }
        else if (ent is Arc arc)
        {
            entityType = "Arc";
            hasCurves = true;
            isClosed = false;
            double sweep = arc.EndAngle - arc.StartAngle;
            if (sweep < 0) sweep += 2.0 * Math.PI;
            double bulge = Math.Tan(sweep / 4.0);
            coords.Add(new PolylineVertexInfo(1, arc.StartPoint.X, arc.StartPoint.Y, arc.StartPoint.Z, 0.0, bulge, "Arc", arc.Radius));
            coords.Add(new PolylineVertexInfo(2, arc.EndPoint.X, arc.EndPoint.Y, arc.EndPoint.Z, trueLength, 0.0, "Line", null));
            sampled = SampleCurveByDistance(arc, trueLength, 48);
        }
        else if (ent is Spline spline)
        {
            entityType = "Spline";
            hasCurves = true;
            isClosed = spline.Closed;
            if (spline.NumFitPoints > 0)
            {
                for (int i = 0; i < spline.NumFitPoints; i++)
                {
                    var fp = spline.GetFitPointAt(i);
                    double dist = 0.0;
                    try { dist = spline.GetDistAtPoint(spline.GetClosestPointTo(fp, false)); } catch { }
                    coords.Add(new PolylineVertexInfo(i + 1, fp.X, fp.Y, fp.Z, dist, 0.0, "Spline", null));
                }
            }
            else
            {
                sampled = SampleCurveByDistance(spline, trueLength, 72);
                for (int i = 0; i < Math.Min(sampled.Count, 24); i++)
                {
                    int idx = sampled.Count <= 24 ? i : (int)Math.Round(i * (sampled.Count - 1) / 23.0);
                    var sp = sampled[idx];
                    coords.Add(new PolylineVertexInfo(i + 1, sp.X, sp.Y, sp.Z, sp.Dist, 0.0, "Spline", null));
                }
            }
            if (sampled.Count == 0)
                sampled = SampleCurveByDistance(spline, trueLength, 96);
        }
        else if (ent is Line line)
        {
            entityType = "Line";
            coords.Add(new PolylineVertexInfo(1, line.StartPoint.X, line.StartPoint.Y, line.StartPoint.Z, 0.0, 0.0, "Line", null));
            coords.Add(new PolylineVertexInfo(2, line.EndPoint.X, line.EndPoint.Y, line.EndPoint.Z, trueLength, 0.0, "Line", null));
            sampled.Add(new SampledCurvePoint(line.StartPoint.X, line.StartPoint.Y, line.StartPoint.Z, 0.0));
            sampled.Add(new SampledCurvePoint(line.EndPoint.X, line.EndPoint.Y, line.EndPoint.Z, trueLength));
        }

        var sigBuilder = new StringBuilder();
        var inv = CultureInfo.InvariantCulture;
        double constWidth = ent is Polyline polyW ? polyW.ConstantWidth : 0.0;
        sigBuilder.Append(entityType).Append('|').Append(layer).Append('|').Append(isClosed ? '1' : '0')
            .Append('|').Append(ent.ColorIndex)
            .Append('|').Append(ent.Linetype ?? "")
            .Append('|').Append(constWidth.ToString("F4", inv))
            .Append('|').Append(trueLength.ToString("F5", inv))
            .Append('|').Append(trueArea.ToString("F5", inv));
        foreach (var c in coords)
        {
            sigBuilder.Append(';').Append(c.X.ToString("F5", inv))
                .Append(',').Append(c.Y.ToString("F5", inv))
                .Append(',').Append(c.Z.ToString("F5", inv))
                .Append(',').Append(c.Bulge.ToString("F6", inv));
        }
        if (entityType == "Spline")
        {
            foreach (var sp in sampled)
            {
                sigBuilder.Append('#').Append(sp.X.ToString("F4", inv)).Append(',').Append(sp.Y.ToString("F4", inv));
            }
        }
        var sigHash = CadHelpers.Sha256Hex(Encoding.UTF8.GetBytes(sigBuilder.ToString()), 24);

        return new PolylineSnapshot(
            handle,
            layer,
            entityType,
            isClosed,
            hasCurves,
            trueLength,
            trueArea,
            sigHash,
            coords,
            sampled);
    }

    private static List<SampledCurvePoint> SampleBulgePolylinePoints(List<PolylineVertexInfo> coords, bool isClosed)
    {
        var pts = new List<SampledCurvePoint>();
        if (coords.Count == 0) return pts;

        int segCount = isClosed && coords.Count >= 2 ? coords.Count : Math.Max(0, coords.Count - 1);
        double accum = 0.0;

        for (int i = 0; i < segCount; i++)
        {
            var p1 = coords[i];
            var p2 = coords[(i + 1) % coords.Count];
            if (i == 0) pts.Add(new SampledCurvePoint(p1.X, p1.Y, p1.Z, 0.0));

            double dx = p2.X - p1.X;
            double dy = p2.Y - p1.Y;
            double chord = Math.Sqrt(dx * dx + dy * dy);
            double b = p1.Bulge;

            if (Math.Abs(b) > 1e-7 && chord > 1e-9)
            {
                double theta = 4.0 * Math.Atan(b);
                double r = chord * (1.0 + b * b) / (4.0 * Math.Abs(b));
                double d = chord * (1.0 - b * b) / (4.0 * b);
                double ux = dx / chord;
                double uy = dy / chord;
                double nx = -uy;
                double ny = ux;
                double cx = (p1.X + p2.X) * 0.5 + d * nx;
                double cy = (p1.Y + p2.Y) * 0.5 + d * ny;
                double a1 = Math.Atan2(p1.Y - cy, p1.X - cx);
                double arcLen = r * Math.Abs(theta);
                int steps = CadHelpers.Clamp((int)Math.Ceiling(Math.Abs(theta) / (Math.PI / 24.0)), 8, 48);

                for (int s = 1; s <= steps; s++)
                {
                    double t = (double)s / steps;
                    double ang = a1 + t * theta;
                    double x = s == steps ? p2.X : cx + r * Math.Cos(ang);
                    double y = s == steps ? p2.Y : cy + r * Math.Sin(ang);
                    double z = p1.Z + t * (p2.Z - p1.Z);
                    pts.Add(new SampledCurvePoint(x, y, z, accum + t * arcLen));
                }
                accum += arcLen;
            }
            else
            {
                double dz = p2.Z - p1.Z;
                accum += Math.Sqrt(dx * dx + dy * dy + dz * dz);
                pts.Add(new SampledCurvePoint(p2.X, p2.Y, p2.Z, accum));
            }
        }
        return pts;
    }

    private static List<SampledCurvePoint> SampleCurveByDistance(Curve curve, double totalLength, int segments)
    {
        var pts = new List<SampledCurvePoint>();
        if (totalLength <= 1e-9)
        {
            pts.Add(new SampledCurvePoint(curve.StartPoint.X, curve.StartPoint.Y, curve.StartPoint.Z, 0.0));
            return pts;
        }
        int n = CadHelpers.Clamp(segments, 8, 120);
        for (int i = 0; i <= n; i++)
        {
            double dist = CadHelpers.Clamp(totalLength * i / n, 0.0, totalLength);
            try
            {
                var p = curve.GetPointAtDist(dist);
                pts.Add(new SampledCurvePoint(p.X, p.Y, p.Z, dist));
            }
            catch
            {
                // Skip degenerate end rounding
            }
        }
        return pts;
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
                CadHelpers.BringAutoCADToFrontMaximized();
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
                string styleName = CadHelpers.GetString(config, "selectedMleaderStyle");
                if (string.IsNullOrEmpty(styleName))
                    styleName = CadHelpers.GetString(config, "selectedMLeaderStyle");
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

        var coordsList = new List<Point3d>();
        if (p.ValueKind == JsonValueKind.Object && p.TryGetProperty("coords", out var coordsEl) && coordsEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var pt in coordsEl.EnumerateArray())
            {
                coordsList.Add(new Point3d(
                    CadHelpers.GetDouble(pt, "x", 0.0),
                    CadHelpers.GetDouble(pt, "y", 0.0),
                    CadHelpers.GetDouble(pt, "z", 0.0)
                ));
            }
        }

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            var updated = new List<string>();
            var failed = new List<object>();

            using var tr = db.TransactionManager.StartTransaction();
            for (int i = 0; i < handlesList.Count; i++)
            {
                var handle = handlesList[i];
                try
                {
                    if (!CadHelpers.TryResolveHandle(db, handle, out var id))
                        throw new InvalidOperationException("Handle introuvable.");

                    var obj = tr.GetObject(id, OpenMode.ForWrite);
                    if (obj is BlockReference br)
                    {
                        double scale = Math.Max(1e-4, CadHelpers.GetDouble(p, "blockScale", 1.0));
                        double rot = CadHelpers.GetDouble(p, "blockRotation", 0.0) * Math.PI / 180.0;
                        br.ScaleFactors = new Scale3d(scale);
                        br.Rotation = rot;

                        bool autoNumber = CadHelpers.GetBool(p, "autoNumber", false);
                        string attrTag = CadHelpers.GetString(p, "attrTag", "NUM").ToUpperInvariant();
                        if (autoNumber && br.AttributeCollection.Count > 0)
                        {
                            foreach (ObjectId attId in br.AttributeCollection)
                            {
                                if (tr.GetObject(attId, OpenMode.ForWrite) is AttributeReference attRef && !attRef.IsErased)
                                {
                                    if (string.IsNullOrEmpty(attrTag) || attRef.Tag.Equals(attrTag, StringComparison.OrdinalIgnoreCase))
                                    {
                                        attRef.TextString = (i + 1).ToString();
                                        attRef.RecordGraphicsModified(true);
                                    }
                                }
                            }
                        }

                        br.RecordGraphicsModified(true);
                    }
                    else if (obj is MText mt)
                    {
                        mt.TextHeight = Math.Max(1e-4, CadHelpers.GetDouble(p, "textHeight", 2.5));
                        mt.Rotation = CadHelpers.GetDouble(p, "textRotation", 0.0) * Math.PI / 180.0;

                        string textLayerName = CadHelpers.GetString(p, "textLayer");
                        if (!string.IsNullOrWhiteSpace(textLayerName))
                            mt.LayerId = EnsureLayer(db, tr, textLayerName);

                        if (i < coordsList.Count)
                        {
                            double ox = CadHelpers.GetDouble(p, "offsetX", 0.0);
                            double oy = CadHelpers.GetDouble(p, "offsetY", 0.0);
                            var pt = coordsList[i];
                            mt.Location = new Point3d(pt.X + ox, pt.Y + oy, pt.Z);
                        }

                        mt.RecordGraphicsModified(true);
                    }
                    else if (obj is MLeader ml)
                    {
                        string styleName = CadHelpers.GetString(p, "selectedMleaderStyle");
                        if (string.IsNullOrEmpty(styleName))
                            styleName = CadHelpers.GetString(p, "selectedMLeaderStyle");
                        if (string.IsNullOrEmpty(styleName))
                            styleName = CadHelpers.GetString(p, "mleaderStyle");

                        if (!string.IsNullOrEmpty(styleName))
                        {
                            var dict = (DBDictionary)tr.GetObject(db.MLeaderStyleDictionaryId, OpenMode.ForRead);
                            if (dict.Contains(styleName))
                            {
                                var targetStyleId = dict.GetAt(styleName);
                                if (ml.MLeaderStyle != targetStyleId)
                                    ml.MLeaderStyle = targetStyleId;
                            }
                        }

                        ml.Scale = Math.Max(1e-4, CadHelpers.GetDouble(p, "mleaderScale", 2.5));

                        string mlLayerName = CadHelpers.GetString(p, "mleaderLayer");
                        if (!string.IsNullOrWhiteSpace(mlLayerName))
                            ml.LayerId = EnsureLayer(db, tr, mlLayerName);

                        ml.RecordGraphicsModified(true);
                    }
                    else if (obj is AlignedDimension dim)
                    {
                        string dimStyleName = CadHelpers.GetString(p, "selectedDimStyle");
                        if (!string.IsNullOrEmpty(dimStyleName))
                        {
                            var dst = (DimStyleTable)tr.GetObject(db.DimStyleTableId, OpenMode.ForRead);
                            if (dst.Has(dimStyleName) && dim.DimensionStyle != dst[dimStyleName])
                                dim.DimensionStyle = dst[dimStyleName];
                        }

                        if (i + 1 < coordsList.Count)
                        {
                            double offset = CadHelpers.GetDouble(p, "dimOffset", 2.0);
                            var p1 = coordsList[i];
                            var p2 = coordsList[i + 1];
                            double dx = p2.X - p1.X;
                            double dy = p2.Y - p1.Y;
                            double length = Math.Sqrt(dx * dx + dy * dy);
                            if (length > 0.001)
                            {
                                double tx = (p1.X + p2.X) / 2.0 - (dy / length) * offset;
                                double ty = (p1.Y + p2.Y) / 2.0 + (dx / length) * offset;
                                dim.DimLinePoint = new Point3d(tx, ty, p1.Z);
                            }
                        }

                        dim.RecordGraphicsModified(true);
                    }
                    updated.Add(handle);
                }
                catch (Exception ex)
                {
                    failed.Add(new { handle, error = ex.Message });
                }
            }
            tr.Commit();
            try
            {
                doc.Editor.Regen();
            }
            catch
            {
                // Ignore transient regen issues
            }

            return new
            {
                success = failed.Count == 0,
                error = failed.Count == 0 ? (string?)null : $"{failed.Count} entité(s) non mise(s) à jour.",
                updated,
                failed
            };
        });
    }

    private static string ResolveSpaceDisplayName(BlockTableRecord space, Transaction tr)
    {
        if (space.Name.Equals(BlockTableRecord.ModelSpace, StringComparison.OrdinalIgnoreCase))
            return "Model";
        try
        {
            if (!space.LayoutId.IsNull && tr.GetObject(space.LayoutId, OpenMode.ForRead) is Layout layout && !string.IsNullOrWhiteSpace(layout.LayoutName))
                return layout.LayoutName;
        }
        catch { }
        return "PaperSpace";
    }

    private static bool TryParseTablePlacementPoint(JsonElement primary, JsonElement secondary, out Point3d point)
    {
        point = Point3d.Origin;
        JsonElement[] containers = { primary, secondary };
        foreach (var src in containers)
        {
            if (src.ValueKind != JsonValueKind.Object) continue;
            if (src.TryGetProperty("insertionPoint", out var ptEl) && ptEl.ValueKind == JsonValueKind.Object)
            {
                double px = CadHelpers.GetDouble(ptEl, "x", double.NaN);
                double py = CadHelpers.GetDouble(ptEl, "y", double.NaN);
                double pz = CadHelpers.GetDouble(ptEl, "z", 0.0);
                if (CadHelpers.IsFinite(px) && CadHelpers.IsFinite(py))
                {
                    point = new Point3d(px, py, CadHelpers.IsFinite(pz) ? pz : 0.0);
                    return true;
                }
            }
            double x = CadHelpers.GetDouble(src, "x", CadHelpers.GetDouble(src, "insertX", double.NaN));
            double y = CadHelpers.GetDouble(src, "y", CadHelpers.GetDouble(src, "insertY", double.NaN));
            double z = CadHelpers.GetDouble(src, "z", CadHelpers.GetDouble(src, "insertZ", 0.0));
            if (CadHelpers.IsFinite(x) && CadHelpers.IsFinite(y))
            {
                point = new Point3d(x, y, CadHelpers.IsFinite(z) ? z : 0.0);
                return true;
            }
        }
        return false;
    }

    private static void FocusDocumentViewOnEntity(Document doc, Extents3d? extents, Point3d fallbackPoint)
    {
        try
        {
            var center = extents.HasValue
                ? new Point3d(
                    (extents.Value.MinPoint.X + extents.Value.MaxPoint.X) * 0.5,
                    (extents.Value.MinPoint.Y + extents.Value.MaxPoint.Y) * 0.5,
                    (extents.Value.MinPoint.Z + extents.Value.MaxPoint.Z) * 0.5)
                : fallbackPoint;
            double entityW = extents.HasValue ? Math.Abs(extents.Value.MaxPoint.X - extents.Value.MinPoint.X) : 0.0;
            double entityH = extents.HasValue ? Math.Abs(extents.Value.MaxPoint.Y - extents.Value.MinPoint.Y) : 0.0;
            using var view = doc.Editor.GetCurrentView();
            double currentAspect = view.Height > 1e-9 ? (view.Width / view.Height) : 1.6;
            double safeAspect = Math.Max(currentAspect, 0.25);
            double targetH = Math.Max(entityH * 3.5, (entityW * 3.5) / safeAspect);
            targetH = Math.Max(targetH, 5.0);
            view.Target = center;
            view.CenterPoint = Point2d.Origin;
            view.Height = targetH;
            view.Width = targetH * safeAspect;
            doc.Editor.SetCurrentView(view);
        }
        catch { }
    }

    public Task<object> CreateCadTableAsync(JsonElement body)
    {
        if (!body.TryGetProperty("data", out var dataEl) || dataEl.ValueKind != JsonValueKind.Array)
            throw new ApiException(400, "Données de table manquantes.");

        body.TryGetProperty("settings", out var settings);
        string title = CadHelpers.GetString(settings, "title", "Rapport de Comptage de Blocs").Trim();
        if (string.IsNullOrEmpty(title)) title = "Rapport de Comptage de Blocs";
        string hName = CadHelpers.GetString(settings, "headerName", "Nom du Bloc");
        string hCount = CadHelpers.GetString(settings, "headerCount", "Quantité");
        string hType = CadHelpers.GetString(settings, "headerType", "Type");
        bool includePreview = CadHelpers.GetBool(settings, "includePreview", CadHelpers.GetBool(body, "includePreview", false));
        string hPreview = CadHelpers.GetString(
            settings,
            "headerPreview",
            CadHelpers.GetString(settings, "previewHeader", "Aperçu")
        ).Trim();
        if (string.IsNullOrEmpty(hPreview)) hPreview = "Aperçu";
        string layerName = CadHelpers.GetString(settings, "layer", CadHelpers.GetString(body, "layer", "KJL_TABLEAUX")).Trim();
        if (string.IsNullOrEmpty(layerName)) layerName = "KJL_TABLEAUX";
        double textHeight = CadHelpers.Clamp(
            CadHelpers.GetDouble(settings, "textHeight", CadHelpers.GetDouble(body, "textHeight", 2.5)),
            0.1,
            1000.0
        );
        bool zoomAfterInsert = CadHelpers.GetBool(settings, "zoomAfterInsert", CadHelpers.GetBool(body, "zoomAfterInsert", false));
        string expectedDocument = CadHelpers.GetString(settings, "expectedDocument", CadHelpers.GetString(body, "expectedDocument")).Trim();

        bool hasExplicitCoords = TryParseTablePlacementPoint(settings, body, out var explicitPoint);
        string rawMode = CadHelpers.GetString(settings, "placementMode", CadHelpers.GetString(body, "placementMode")).Trim().ToLowerInvariant();
        string placementMode;
        if (rawMode is "interactive" or "coordinates" or "view_center")
        {
            placementMode = rawMode;
        }
        else if (hasExplicitCoords)
        {
            placementMode = "coordinates";
        }
        else
        {
            bool interactiveFlag = CadHelpers.GetBool(settings, "interactivePlacement", CadHelpers.GetBool(body, "interactivePlacement", true));
            placementMode = interactiveFlag ? "interactive" : "view_center";
        }

        if (placementMode == "coordinates" && !hasExplicitCoords)
            throw new ApiException(400, "Coordonnées d'insertion (X, Y) invalides ou manquantes.");

        var customColumns = new List<(string Key, string Header, double WidthFactor, string Align)>();
        if (settings.ValueKind == JsonValueKind.Object
            && settings.TryGetProperty("columns", out var customColsEl)
            && customColsEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var colEl in customColsEl.EnumerateArray())
            {
                if (colEl.ValueKind != JsonValueKind.Object) continue;
                string key = CadHelpers.GetString(colEl, "key").Trim();
                if (string.IsNullOrEmpty(key)) continue;
                string header = CadHelpers.GetString(colEl, "header", key).Trim();
                if (string.IsNullOrEmpty(header)) header = key;
                double widthFactor = CadHelpers.Clamp(CadHelpers.GetDouble(colEl, "widthFactor", 10.0), 2.0, 100.0);
                string align = CadHelpers.GetString(colEl, "align", "left").Trim().ToLowerInvariant();
                customColumns.Add((key, header, widthFactor, align));
            }
        }
        bool useCustomColumns = customColumns.Count > 0;

        var rows = dataEl.EnumerateArray().ToList();

        Func<Document, object> buildTable = doc =>
        {
            if (!string.IsNullOrEmpty(expectedDocument))
                CadHelpers.EnsureExpectedDocument(doc, expectedDocument, required: false);

            var db = doc.Database;
            Point3d insertion = Point3d.Origin;
            if (placementMode == "interactive")
            {
                var pOpts = new PromptPointOptions("\n[KJL Tableau] Point d'insertion du tableau : ")
                {
                    AllowNone = true
                };
                var pRes = doc.Editor.GetPoint(pOpts);
                if (pRes.Status == PromptStatus.Cancel)
                {
                    return new
                    {
                        success = false,
                        cancelled = true,
                        placementMode,
                        error = "Insertion du tableau annulée dans AutoCAD."
                    };
                }
                if (pRes.Status == PromptStatus.OK)
                {
                    insertion = pRes.Value;
                }
                else
                {
                    try
                    {
                        using var view = doc.Editor.GetCurrentView();
                        insertion = new Point3d(view.CenterPoint.X, view.CenterPoint.Y, 0.0);
                    }
                    catch { insertion = Point3d.Origin; }
                }
            }
            else if (placementMode == "coordinates")
            {
                insertion = explicitPoint;
            }
            else
            {
                try
                {
                    using var view = doc.Editor.GetCurrentView();
                    insertion = new Point3d(view.CenterPoint.X, view.CenterPoint.Y, 0.0);
                }
                catch
                {
                    insertion = Point3d.Origin;
                }
            }

            string tableHandle;
            string spaceName;
            ObjectId tableId;
            Extents3d? tableExtents = null;

            using (var tr = db.TransactionManager.StartTransaction())
            {
                var layerId = EnsureLayer(db, tr, layerName);
                var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
                var spaceId = db.CurrentSpaceId.IsNull ? bt[BlockTableRecord.ModelSpace] : db.CurrentSpaceId;
                var space = (BlockTableRecord)tr.GetObject(spaceId, OpenMode.ForWrite);
                spaceName = ResolveSpaceDisplayName(space, tr);

                var table = new Table();
                table.SetDatabaseDefaults(db);
                table.LayerId = layerId;
                int baseCol = includePreview ? 1 : 0;
                int dataColCount = useCustomColumns ? customColumns.Count : 3;
                int colCount = baseCol + dataColCount;
                int nameCol = baseCol;
                int countCol = baseCol + 1;
                int typeCol = baseCol + 2;
                double headerRowHeight = textHeight * 2.4;
                double previewRowHeight = textHeight * 4.8;
                table.SetSize(2 + rows.Count, colCount);
                table.SetRowHeight(headerRowHeight);
                if (includePreview)
                {
                    table.Columns[0].Width = textHeight * 12.0;
                    if (rows.Count > 0)
                    {
                        table.Rows[0].Height = headerRowHeight;
                        table.Rows[1].Height = headerRowHeight;
                        for (int i = 0; i < rows.Count; i++)
                            table.Rows[i + 2].Height = previewRowHeight;
                    }
                }
                if (useCustomColumns)
                {
                    for (int c = 0; c < customColumns.Count; c++)
                        table.Columns[baseCol + c].Width = textHeight * customColumns[c].WidthFactor;
                }
                else
                {
                    table.Columns[nameCol].Width = textHeight * 18.0;
                    table.Columns[countCol].Width = textHeight * 8.0;
                    table.Columns[typeCol].Width = textHeight * 10.0;
                }
                table.Position = insertion;

                var titleRange = CellRange.Create(table, 0, 0, 0, colCount - 1);
                table.MergeCells(titleRange);
                table.Cells[0, 0].TextString = title;
                table.Cells[0, 0].TextHeight = textHeight * 1.25;
                table.Cells[0, 0].Alignment = CellAlignment.MiddleCenter;
                try
                {
                    table.Cells[0, 0].BackgroundColor = Color.FromColorIndex(ColorMethod.ByAci, 8);
                    table.Cells[0, 0].ContentColor = Color.FromColorIndex(ColorMethod.ByAci, 7);
                }
                catch { }

                string[] headers;
                if (useCustomColumns)
                {
                    headers = new string[colCount];
                    if (includePreview) headers[0] = hPreview;
                    for (int c = 0; c < customColumns.Count; c++)
                        headers[baseCol + c] = customColumns[c].Header;
                }
                else
                {
                    headers = includePreview
                        ? new[] { hPreview, hName, hCount, hType }
                        : new[] { hName, hCount, hType };
                }
                for (int c = 0; c < colCount; c++)
                {
                    table.Cells[1, c].TextString = headers[c];
                    table.Cells[1, c].TextHeight = textHeight;
                    table.Cells[1, c].Alignment = CellAlignment.MiddleCenter;
                    try
                    {
                        table.Cells[1, c].BackgroundColor = Color.FromColorIndex(ColorMethod.ByAci, 9);
                    }
                    catch { }
                }

                for (int i = 0; i < rows.Count; i++)
                {
                    int r = i + 2;
                    if (includePreview)
                    {
                        string previewName = CadHelpers.GetString(rows[i], "previewName");
                        if (string.IsNullOrWhiteSpace(previewName))
                            previewName = CadHelpers.GetString(rows[i], "name");
                        previewName = previewName.Trim();
                        bool previewApplied = false;
                        if (!string.IsNullOrEmpty(previewName) && !previewName.StartsWith("*"))
                        {
                            try
                            {
                                ObjectId previewBtrId = ObjectId.Null;
                                if (bt.Has(previewName))
                                {
                                    previewBtrId = bt[previewName];
                                    if (!previewBtrId.IsNull
                                        && tr.GetObject(previewBtrId, OpenMode.ForRead) is BlockTableRecord previewBtr
                                        && !previewBtr.IsErased
                                        && !previewBtr.IsLayout)
                                    {
                                        table.SetCellType(r, 0, TableCellType.BlockCell);
                                        table.SetBlockTableRecordId(r, 0, previewBtrId, true);
                                        previewApplied = true;
                                    }
                                }
                            }
                            catch
                            {
                                previewApplied = false;
                            }
                        }
                        if (!previewApplied)
                        {
                            try
                            {
                                table.SetCellType(r, 0, TableCellType.TextCell);
                                table.Cells[r, 0].TextString = "—";
                                table.Cells[r, 0].Alignment = CellAlignment.MiddleCenter;
                                table.Cells[r, 0].TextHeight = textHeight * 0.9;
                            }
                            catch { }
                        }
                    }
                    if (useCustomColumns)
                    {
                        for (int c = 0; c < customColumns.Count; c++)
                        {
                            var col = customColumns[c];
                            var cell = table.Cells[r, baseCol + c];
                            cell.TextString = CadHelpers.GetString(rows[i], col.Key, "");
                            cell.Alignment = col.Align switch
                            {
                                "right" => CellAlignment.MiddleRight,
                                "center" => CellAlignment.MiddleCenter,
                                _ => CellAlignment.MiddleLeft,
                            };
                            cell.TextHeight = textHeight * 0.9;
                        }
                    }
                    else
                    {
                        table.Cells[r, nameCol].TextString = CadHelpers.GetString(rows[i], "name");
                        table.Cells[r, nameCol].Alignment = CellAlignment.MiddleLeft;
                        table.Cells[r, countCol].TextString = CadHelpers.GetString(rows[i], "count", "0");
                        table.Cells[r, countCol].Alignment = CellAlignment.MiddleRight;
                        table.Cells[r, typeCol].TextString = CadHelpers.GetString(rows[i], "type", "Static");
                        table.Cells[r, typeCol].Alignment = CellAlignment.MiddleCenter;
                        for (int c = baseCol; c < colCount; c++)
                            table.Cells[r, c].TextHeight = textHeight * 0.9;
                    }
                }

                table.GenerateLayout();
                space.AppendEntity(table);
                tr.AddNewlyCreatedDBObject(table, true);
                tableHandle = table.Handle.ToString();
                tableId = table.ObjectId;
                if (TryGetSearchEntityExtents(table, out var ext))
                    tableExtents = ext;
                tr.Commit();
            }

            doc.Editor.Regen();
            try
            {
                doc.Editor.SetImpliedSelection(new[] { tableId });
            }
            catch { }

            if (zoomAfterInsert)
                FocusDocumentViewOnEntity(doc, tableExtents, insertion);

            doc.Editor.UpdateScreen();
            _runtime.RefreshSnapshot();

            return new
            {
                success = true,
                cancelled = false,
                handle = tableHandle,
                rowCount = rows.Count,
                layer = layerName,
                space = spaceName,
                title,
                placementMode,
                previewColumn = includePreview,
                insertionPoint = new { x = insertion.X, y = insertion.Y, z = insertion.Z },
                error = (string?)null
            };
        };

        if (placementMode == "interactive")
            return _runtime.ExecuteInCommandContextAsync(buildTable, bringToFront: true);

        return _runtime.InvokeOnCadThreadAsync(buildTable);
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
            if (points.Count >= 1200) return null;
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
                    edges.Add(new[] { indices[indices.Count - 1], indices[0] });
            }
            else if (ent is Line line)
            {
                var a = AddPoint(line.StartPoint.X, line.StartPoint.Y, line.StartPoint.Z);
                var b = AddPoint(line.EndPoint.X, line.EndPoint.Y, line.EndPoint.Z);
                if (a.HasValue && b.HasValue) edges.Add(new[] { a.Value, b.Value });
            }
            else if (ent is Circle circle)
            {
                const int segments = 24;
                var ring = new List<int>();
                for (int s = 0; s < segments; s++)
                {
                    double rad = s * (2.0 * Math.PI / segments);
                    var ptIdx = AddPoint(
                        circle.Center.X + circle.Radius * Math.Cos(rad),
                        circle.Center.Y + circle.Radius * Math.Sin(rad),
                        circle.Center.Z
                    );
                    if (ptIdx.HasValue) ring.Add(ptIdx.Value);
                }
                for (int s = 0; s < ring.Count - 1; s++)
                    edges.Add(new[] { ring[s], ring[s + 1] });
                if (ring.Count > 2)
                    edges.Add(new[] { ring[ring.Count - 1], ring[0] });
            }
            else if (ent is Arc arc)
            {
                const int segments = 16;
                double start = arc.StartAngle;
                double end = arc.EndAngle;
                if (end <= start) end += 2.0 * Math.PI;
                var arcPts = new List<int>();
                for (int s = 0; s <= segments; s++)
                {
                    double rad = start + (end - start) * s / segments;
                    var ptIdx = AddPoint(
                        arc.Center.X + arc.Radius * Math.Cos(rad),
                        arc.Center.Y + arc.Radius * Math.Sin(rad),
                        arc.Center.Z
                    );
                    if (ptIdx.HasValue) arcPts.Add(ptIdx.Value);
                }
                for (int s = 0; s < arcPts.Count - 1; s++)
                    edges.Add(new[] { arcPts[s], arcPts[s + 1] });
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

    public Task<object> CreateImplantationTableAsync(JsonElement body)
    {
        var polylineHandle = CadHelpers.GetString(body, "polylineHandle").Trim();
        string title = CadHelpers.GetString(body, "title", "TABLEAU D'IMPLANTATION").Trim();
        if (string.IsNullOrEmpty(title)) title = "TABLEAU D'IMPLANTATION";
        string prefix = CadHelpers.GetString(body, "prefix", "PT-");
        int precision = CadHelpers.Clamp(CadHelpers.GetInt(body, "precision", 3), 0, 6);
        string layerName = CadHelpers.GetString(body, "layer", "KJL_IMPLANTATION").Trim();
        if (string.IsNullOrEmpty(layerName)) layerName = "KJL_IMPLANTATION";
        double textHeight = CadHelpers.Clamp(CadHelpers.GetDouble(body, "textHeight", 2.5), 0.1, 1000.0);
        bool includeSegmentInfo = CadHelpers.GetBool(body, "includeSegmentInfo", true);
        bool zoomAfterInsert = CadHelpers.GetBool(body, "zoomAfterInsert", false);
        bool isClosed = CadHelpers.GetBool(body, "isClosed", false);

        bool hasExplicitCoords = TryParseTablePlacementPoint(body, default, out var explicitPoint);
        string rawMode = CadHelpers.GetString(body, "placementMode").Trim().ToLowerInvariant();
        string placementMode;
        if (rawMode is "interactive" or "coordinates" or "view_center")
        {
            placementMode = rawMode;
        }
        else if (hasExplicitCoords)
        {
            placementMode = "coordinates";
        }
        else
        {
            bool interactivePlacement = CadHelpers.GetBool(body, "interactivePlacement", true);
            placementMode = interactivePlacement ? "interactive" : "view_center";
        }

        if (placementMode == "coordinates" && !hasExplicitCoords)
            throw new ApiException(400, "Coordonnées d'insertion (X, Y) invalides ou manquantes.");

        var inputPoints = ParseInputVertices(body);

        Func<Document, object> buildTable = doc =>
        {
            var db = doc.Database;
            List<PolylineVertexInfo> rows = inputPoints;
            double totalLength = 0.0;
            double totalArea = 0.0;

            using (var readTr = db.TransactionManager.StartTransaction())
            {
                if (!string.IsNullOrEmpty(polylineHandle) && CadHelpers.TryResolveHandle(db, polylineHandle, out var polyId))
                {
                    var ent = readTr.GetObject(polyId, OpenMode.ForRead);
                    var snap = BuildPolylineSnapshot(ent, readTr);
                    if (snap != null && snap.Coords.Count > 0)
                    {
                        rows = snap.Coords;
                        isClosed = snap.IsClosed;
                        totalLength = snap.TrueLength;
                        totalArea = snap.TrueArea;
                    }
                }
                readTr.Commit();
            }

            if (rows.Count == 0)
                throw new ApiException(400, "Aucun sommet disponible pour générer le tableau d'implantation.");

            if (totalLength <= 0.0 && rows.Count > 1)
            {
                totalLength = rows[rows.Count - 1].Dist;
                if (isClosed)
                {
                    var pLast = rows[rows.Count - 1];
                    var pFirst = rows[0];
                    totalLength += Hypot2D(pFirst.X - pLast.X, pFirst.Y - pLast.Y);
                }
            }

            Point3d insertion = Point3d.Origin;
            if (placementMode == "interactive")
            {
                var pOpts = new PromptPointOptions("\n[KJL Implantation] Point d'insertion du tableau : ")
                {
                    AllowNone = true
                };
                var pRes = doc.Editor.GetPoint(pOpts);
                if (pRes.Status == PromptStatus.Cancel)
                    return new { success = false, cancelled = true, placementMode, error = "Insertion annulée." };
                if (pRes.Status == PromptStatus.OK)
                    insertion = pRes.Value;
                else
                {
                    try
                    {
                        using var view = doc.Editor.GetCurrentView();
                        insertion = new Point3d(view.CenterPoint.X, view.CenterPoint.Y, 0.0);
                    }
                    catch { insertion = Point3d.Origin; }
                }
            }
            else if (placementMode == "coordinates")
            {
                insertion = explicitPoint;
            }
            else
            {
                try
                {
                    using var view = doc.Editor.GetCurrentView();
                    insertion = new Point3d(view.CenterPoint.X, view.CenterPoint.Y, 0.0);
                }
                catch { insertion = Point3d.Origin; }
            }

            string tableHandle;
            string spaceName;
            ObjectId tableId;
            Extents3d? tableExtents = null;

            using (var tr = db.TransactionManager.StartTransaction())
            {
                var layerId = EnsureLayer(db, tr, layerName);
                var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
                var spaceId = db.CurrentSpaceId.IsNull ? bt[BlockTableRecord.ModelSpace] : db.CurrentSpaceId;
                var space = (BlockTableRecord)tr.GetObject(spaceId, OpenMode.ForWrite);
                spaceName = ResolveSpaceDisplayName(space, tr);

                int colCount = includeSegmentInfo ? 6 : 5;
                int totalRows = 2 + rows.Count + 1; // title + headers + points + summary
                var table = new Table();
                table.SetDatabaseDefaults(db);
                table.LayerId = layerId;
                table.Position = insertion;
                table.SetSize(totalRows, colCount);

                double rowH = textHeight * 2.4;
                table.SetRowHeight(rowH);
                double[] widths = includeSegmentInfo
                    ? new[] { textHeight * 8.0, textHeight * 11.0, textHeight * 11.0, textHeight * 9.0, textHeight * 11.0, textHeight * 13.0 }
                    : new[] { textHeight * 8.0, textHeight * 11.0, textHeight * 11.0, textHeight * 9.0, textHeight * 11.0 };

                for (int c = 0; c < colCount; c++)
                    table.Columns[c].Width = widths[c];

                var inv = CultureInfo.InvariantCulture;
                var fmt = $"F{precision}";

                // Title row
                var titleRange = CellRange.Create(table, 0, 0, 0, colCount - 1);
                table.MergeCells(titleRange);
                table.Cells[0, 0].TextString = title;
                table.Cells[0, 0].TextHeight = textHeight * 1.25;
                table.Cells[0, 0].Alignment = CellAlignment.MiddleCenter;
                try
                {
                    table.Cells[0, 0].BackgroundColor = Color.FromColorIndex(ColorMethod.ByAci, 8);
                    table.Cells[0, 0].ContentColor = Color.FromColorIndex(ColorMethod.ByAci, 7);
                }
                catch { }

                // Header row
                string[] headers = includeSegmentInfo
                    ? new[] { "Point", "X", "Y", "Z", "Cumul", "Segment / Rayon" }
                    : new[] { "Point", "X", "Y", "Z", "Cumul" };

                for (int c = 0; c < colCount; c++)
                {
                    table.Cells[1, c].TextString = headers[c];
                    table.Cells[1, c].TextHeight = textHeight;
                    table.Cells[1, c].Alignment = CellAlignment.MiddleCenter;
                    try
                    {
                        table.Cells[1, c].BackgroundColor = Color.FromColorIndex(ColorMethod.ByAci, 9);
                    }
                    catch { }
                }

                // Data rows
                for (int i = 0; i < rows.Count; i++)
                {
                    int r = i + 2;
                    var v = rows[i];
                    table.Cells[r, 0].TextString = $"{prefix}{v.Id}";
                    table.Cells[r, 0].Alignment = CellAlignment.MiddleCenter;
                    table.Cells[r, 1].TextString = v.X.ToString(fmt, inv);
                    table.Cells[r, 1].Alignment = CellAlignment.MiddleRight;
                    table.Cells[r, 2].TextString = v.Y.ToString(fmt, inv);
                    table.Cells[r, 2].Alignment = CellAlignment.MiddleRight;
                    table.Cells[r, 3].TextString = v.Z.ToString(fmt, inv);
                    table.Cells[r, 3].Alignment = CellAlignment.MiddleRight;
                    table.Cells[r, 4].TextString = v.Dist.ToString(fmt, inv);
                    table.Cells[r, 4].Alignment = CellAlignment.MiddleRight;

                    if (includeSegmentInfo)
                    {
                        string segText;
                        if (i == rows.Count - 1 && !isClosed)
                            segText = "Fin";
                        else if (Math.Abs(v.Bulge) > 1e-7 && v.Radius.HasValue)
                            segText = $"Arc R={v.Radius.Value.ToString(fmt, inv)}";
                        else if (string.Equals(v.SegmentType, "Spline", StringComparison.OrdinalIgnoreCase))
                            segText = "Spline";
                        else
                            segText = "Droite";

                        table.Cells[r, 5].TextString = segText;
                        table.Cells[r, 5].Alignment = CellAlignment.MiddleCenter;
                    }

                    for (int c = 0; c < colCount; c++)
                        table.Cells[r, c].TextHeight = textHeight * 0.9;
                }

                // Summary footer row
                int footerRow = 2 + rows.Count;
                var footerRange = CellRange.Create(table, footerRow, 0, footerRow, colCount - 1);
                table.MergeCells(footerRange);
                string summaryText = isClosed && totalArea > 0
                    ? $"Total: {rows.Count} sommets | L = {totalLength.ToString(fmt, inv)} | S = {totalArea.ToString(fmt, inv)}"
                    : $"Total: {rows.Count} sommets | Longueur cumulée = {totalLength.ToString(fmt, inv)}";
                table.Cells[footerRow, 0].TextString = summaryText;
                table.Cells[footerRow, 0].TextHeight = textHeight * 0.9;
                table.Cells[footerRow, 0].Alignment = CellAlignment.MiddleCenter;

                table.GenerateLayout();
                space.AppendEntity(table);
                tr.AddNewlyCreatedDBObject(table, true);
                tableHandle = table.Handle.ToString();
                tableId = table.ObjectId;
                if (TryGetSearchEntityExtents(table, out var ext))
                    tableExtents = ext;
                tr.Commit();
            }

            doc.Editor.Regen();
            try
            {
                doc.Editor.SetImpliedSelection(new[] { tableId });
            }
            catch { }

            if (zoomAfterInsert)
                FocusDocumentViewOnEntity(doc, tableExtents, insertion);

            doc.Editor.UpdateScreen();
            _runtime.RefreshSnapshot();

            return new
            {
                success = true,
                cancelled = false,
                handle = tableHandle,
                rowCount = rows.Count,
                layer = layerName,
                space = spaceName,
                title,
                placementMode,
                totalLength,
                totalArea,
                insertionPoint = new { x = insertion.X, y = insertion.Y, z = insertion.Z }
            };
        };

        if (placementMode == "interactive")
            return _runtime.ExecuteInCommandContextAsync(buildTable, bringToFront: true);

        return _runtime.InvokeOnCadThreadAsync(buildTable);
    }

    public Task<object> DistributeBlocksOnPolylineAsync(JsonElement body)
    {
        var polylineHandle = CadHelpers.GetString(body, "polylineHandle").Trim();
        var mode = CadHelpers.GetString(body, "mode", "fixed_step").Trim().ToLowerInvariant();
        if (mode is not ("fixed_step" or "equal_division" or "segment_midpoints"))
            mode = "fixed_step";

        double step = CadHelpers.GetDouble(body, "step", 5.0);
        int count = CadHelpers.Clamp(CadHelpers.GetInt(body, "count", 10), 1, 5000);
        double startOffset = Math.Max(0.0, CadHelpers.GetDouble(body, "startOffset", 0.0));
        double endMargin = Math.Max(0.0, CadHelpers.GetDouble(body, "endMargin", 0.0));
        bool includeStart = CadHelpers.GetBool(body, "includeStart", true);
        bool includeEnd = CadHelpers.GetBool(body, "includeEnd", true);
        bool alignTangent = CadHelpers.GetBool(body, "alignTangent", true);
        double angleOffsetDeg = CadHelpers.GetDouble(body, "angleOffsetDeg", 0.0);
        double lateralOffset = CadHelpers.GetDouble(body, "lateralOffset", 0.0);

        bool dryRun = CadHelpers.GetBool(body, "dryRun", false);
        string blockName = CadHelpers.GetString(body, "blockName", "PT").Trim().ToUpperInvariant();
        double blockScale = CadHelpers.GetDouble(body, "scale", 1.0);
        if (!CadHelpers.IsFinite(blockScale) || blockScale <= 0) blockScale = 1.0;
        string layerName = CadHelpers.GetString(body, "layer", "KJL_CALEPINAGE").Trim();
        if (string.IsNullOrEmpty(layerName)) layerName = "KJL_CALEPINAGE";
        bool autoCreateBlock = CadHelpers.GetBool(body, "autoCreateBlock", true);
        bool autoNumber = CadHelpers.GetBool(body, "autoNumber", true);
        string attrTag = CadHelpers.GetString(body, "attrTag", "NUM").Trim().ToUpperInvariant();
        int startNumber = CadHelpers.GetInt(body, "startNumber", 1);
        int padding = CadHelpers.Clamp(CadHelpers.GetInt(body, "padding", 2), 1, 6);
        string numberPrefix = CadHelpers.GetString(body, "numberPrefix", "");
        bool isClosed = CadHelpers.GetBool(body, "isClosed", false);

        var inputCoords = ParseInputVertices(body);

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            using var tr = db.TransactionManager.StartTransaction();

            Curve? targetCurve = null;
            Polyline? ownedTempPoly = null;

            try
            {
                if (!string.IsNullOrEmpty(polylineHandle) && CadHelpers.TryResolveHandle(db, polylineHandle, out var polyId))
                {
                    targetCurve = tr.GetObject(polyId, OpenMode.ForRead) as Curve;
                }

                if (targetCurve == null)
                {
                    if (inputCoords.Count < 2)
                        throw new ApiException(400, "Sélectionnez ou fournissez une polyligne d'au moins 2 points.");

                    ownedTempPoly = new Polyline();
                    for (int i = 0; i < inputCoords.Count; i++)
                    {
                        var v = inputCoords[i];
                        ownedTempPoly.AddVertexAt(i, new Point2d(v.X, v.Y), v.Bulge, 0.0, 0.0);
                    }
                    ownedTempPoly.Elevation = inputCoords[0].Z;
                    ownedTempPoly.Closed = isClosed && inputCoords.Count >= 2;
                    targetCurve = ownedTempPoly;
                }

                double totalLength = Math.Abs(targetCurve.GetDistanceAtParameter(targetCurve.EndParam) - targetCurve.GetDistanceAtParameter(targetCurve.StartParam));
                if (!CadHelpers.IsFinite(totalLength) || totalLength <= 1e-7)
                    throw new ApiException(400, "La polyligne a une longueur nulle.");

                var distances = ComputeDistributionDistances(
                    targetCurve,
                    totalLength,
                    mode,
                    step,
                    count,
                    startOffset,
                    endMargin,
                    includeStart,
                    includeEnd);

                if (distances.Count == 0)
                    throw new ApiException(400, "Aucun point de répartition calculé avec ces paramètres.");

                var inv = CultureInfo.InvariantCulture;
                var placements = new List<CalepinagePlacement>();

                for (int i = 0; i < distances.Count; i++)
                {
                    double d = CadHelpers.Clamp(distances[i], 0.0, totalLength);
                    var basePt = targetCurve.GetPointAtDist(d);
                    var tangentVec = SafeTangentAtDist(targetCurve, d, totalLength);
                    double tangentRad = Math.Atan2(tangentVec.Y, tangentVec.X);
                    double nx = -Math.Sin(tangentRad);
                    double ny = Math.Cos(tangentRad);

                    var insertPt = new Point3d(
                        basePt.X + nx * lateralOffset,
                        basePt.Y + ny * lateralOffset,
                        basePt.Z);

                    double finalRotRad = (alignTangent ? tangentRad : 0.0) + angleOffsetDeg * Math.PI / 180.0;
                    double finalRotDeg = finalRotRad * 180.0 / Math.PI;
                    double tangentDeg = tangentRad * 180.0 / Math.PI;
                    string label = autoNumber
                        ? $"{numberPrefix}{(startNumber + i).ToString($"D{padding}", inv)}"
                        : "";

                    placements.Add(new CalepinagePlacement(
                        i + 1,
                        insertPt.X,
                        insertPt.Y,
                        insertPt.Z,
                        basePt.X,
                        basePt.Y,
                        d,
                        tangentDeg,
                        finalRotDeg,
                        finalRotRad,
                        label));
                }

                if (dryRun)
                {
                    tr.Commit();
                    return new
                    {
                        success = true,
                        dryRun = true,
                        totalLength,
                        count = placements.Count,
                        placements = placements.Select(p => new
                        {
                            index = p.Index,
                            x = p.X,
                            y = p.Y,
                            z = p.Z,
                            baseX = p.BaseX,
                            baseY = p.BaseY,
                            dist = p.Dist,
                            tangentDeg = p.TangentDeg,
                            angleDeg = p.AngleDeg,
                            label = p.Label
                        }).ToList()
                    };
                }

                if (string.IsNullOrEmpty(blockName))
                    throw new ApiException(400, "Nom de bloc manquant.");

                var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
                var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForWrite);
                ObjectId blockDefId;
                if (bt.Has(blockName))
                {
                    blockDefId = bt[blockName];
                }
                else if (autoCreateBlock)
                {
                    bt.UpgradeOpen();
                    var bdef = new BlockTableRecord { Name = blockName, Origin = Point3d.Origin };
                    blockDefId = bt.Add(bdef);
                    tr.AddNewlyCreatedDBObject(bdef, true);
                    var c = new Circle(Point3d.Origin, Vector3d.ZAxis, 1.0);
                    bdef.AppendEntity(c);
                    tr.AddNewlyCreatedDBObject(c, true);
                    var arrow = new Line(Point3d.Origin, new Point3d(1.6, 0.0, 0.0));
                    bdef.AppendEntity(arrow);
                    tr.AddNewlyCreatedDBObject(arrow, true);
                    if (!string.IsNullOrEmpty(attrTag))
                    {
                        var ad = new AttributeDefinition(new Point3d(0.0, 1.4, 0.0), "1", attrTag, "Numéro", db.Textstyle) { Height = 1.0 };
                        bdef.AppendEntity(ad);
                        tr.AddNewlyCreatedDBObject(ad, true);
                    }
                }
                else
                {
                    throw new ApiException(404, $"Définition de bloc '{blockName}' introuvable dans le dessin actif.");
                }

                var targetLayerId = EnsureLayer(db, tr, layerName);
                var handles = new List<string>();

                foreach (var p in placements)
                {
                    var br = new BlockReference(new Point3d(p.X, p.Y, p.Z), blockDefId)
                    {
                        ScaleFactors = new Scale3d(blockScale),
                        Rotation = p.AngleRad,
                        LayerId = targetLayerId
                    };
                    ms.AppendEntity(br);
                    tr.AddNewlyCreatedDBObject(br, true);
                    CreateAttributesForBlockReference(
                        br,
                        blockDefId,
                        tr,
                        autoNumber && !string.IsNullOrEmpty(attrTag) ? (attrTag, p.Label) : null);
                    handles.Add(br.Handle.ToString());
                }

                tr.Commit();
                doc.Editor.Regen();

                return new
                {
                    success = true,
                    dryRun = false,
                    totalLength,
                    count = handles.Count,
                    handles,
                    blockName,
                    layer = layerName,
                    placements = placements.Select(p => new
                    {
                        index = p.Index,
                        x = p.X,
                        y = p.Y,
                        z = p.Z,
                        baseX = p.BaseX,
                        baseY = p.BaseY,
                        dist = p.Dist,
                        tangentDeg = p.TangentDeg,
                        angleDeg = p.AngleDeg,
                        label = p.Label
                    }).ToList()
                };
            }
            finally
            {
                ownedTempPoly?.Dispose();
            }
        });
    }

    private static List<double> ComputeDistributionDistances(
        Curve curve,
        double totalLength,
        string mode,
        double step,
        int count,
        double startOffset,
        double endMargin,
        bool includeStart,
        bool includeEnd)
    {
        var distances = new List<double>();
        double usableEnd = Math.Max(0.0, totalLength - endMargin);

        if (mode == "segment_midpoints")
        {
            if (curve is Polyline pl && pl.NumberOfVertices > 1)
            {
                int segs = pl.Closed ? pl.NumberOfVertices : pl.NumberOfVertices - 1;
                for (int i = 0; i < segs; i++)
                {
                    double d0 = 0.0;
                    double d1 = totalLength;
                    try { d0 = pl.GetDistanceAtParameter(i); } catch { }
                    try { d1 = i + 1 < pl.NumberOfVertices ? pl.GetDistanceAtParameter(i + 1) : totalLength; } catch { d1 = totalLength; }
                    if (d1 > d0 + 1e-7)
                        distances.Add(0.5 * (d0 + d1));
                }
                return distances;
            }
            // Fallback for non-LWPolyline curves: divide into `count` midpoints
            int segCount = Math.Max(1, count);
            for (int i = 0; i < segCount; i++)
                distances.Add(totalLength * (i + 0.5) / segCount);
            return distances;
        }

        if (mode == "equal_division")
        {
            if (includeStart && includeEnd)
            {
                if (count == 1)
                {
                    distances.Add(totalLength * 0.5);
                }
                else
                {
                    for (int i = 0; i < count; i++)
                        distances.Add(totalLength * i / (count - 1));
                }
            }
            else
            {
                for (int i = 0; i < count; i++)
                    distances.Add(totalLength * (i + 0.5) / count);
            }
            return distances;
        }

        // fixed_step
        if (step <= 1e-6)
            throw new ApiException(400, "Le pas de répartition doit être strictement positif.");

        double cursor = includeStart ? startOffset : startOffset + step;
        int guard = 0;
        while (cursor <= usableEnd + 1e-6 && guard < 5000)
        {
            distances.Add(Math.Min(cursor, totalLength));
            cursor += step;
            guard++;
        }

        if (includeEnd && usableEnd > startOffset + 1e-6)
        {
            if (distances.Count == 0 || Math.Abs(distances[distances.Count - 1] - usableEnd) > 1e-4)
                distances.Add(usableEnd);
        }

        return distances;
    }

    private static Vector3d SafeTangentAtDist(Curve curve, double dist, double totalLength)
    {
        try
        {
            var deriv = curve.GetFirstDerivative(dist);
            if (deriv.Length > 1e-9)
                return deriv.GetNormal();
        }
        catch { }

        double dA = Math.Max(0.0, dist - Math.Min(0.01, totalLength * 0.001));
        double dB = Math.Min(totalLength, dist + Math.Min(0.01, totalLength * 0.001));
        if (dB > dA + 1e-9)
        {
            try
            {
                var pA = curve.GetPointAtDist(dA);
                var pB = curve.GetPointAtDist(dB);
                var diff = pB - pA;
                if (diff.Length > 1e-9) return diff.GetNormal();
            }
            catch { }
        }
        return Vector3d.XAxis;
    }

    private static List<PolylineVertexInfo> ParseInputVertices(JsonElement body)
    {
        var list = new List<PolylineVertexInfo>();
        if (!body.TryGetProperty("coords", out var coordsEl) || coordsEl.ValueKind != JsonValueKind.Array)
            return list;

        int idx = 1;
        foreach (var pt in coordsEl.EnumerateArray())
        {
            double x = CadHelpers.GetDouble(pt, "x", 0.0);
            double y = CadHelpers.GetDouble(pt, "y", 0.0);
            double z = CadHelpers.GetDouble(pt, "z", 0.0);
            double dist = CadHelpers.GetDouble(pt, "dist", 0.0);
            double bulge = CadHelpers.GetDouble(pt, "bulge", 0.0);
            string segType = CadHelpers.GetString(pt, "segmentType", Math.Abs(bulge) > 1e-7 ? "Arc" : "Line");
            double? radius = null;
            if (pt.TryGetProperty("radius", out var rEl) && rEl.ValueKind == JsonValueKind.Number && rEl.TryGetDouble(out var rVal))
                radius = rVal;

            list.Add(new PolylineVertexInfo(idx++, x, y, z, dist, bulge, segType, radius));
        }
        return list;
    }

    private static double Hypot2D(double dx, double dy) => Math.Sqrt(dx * dx + dy * dy);

    private static ObjectId EnsureLayer(Database db, Transaction tr, string layerName)
    {
        if (string.IsNullOrWhiteSpace(layerName)) return db.Clayer;
        var lt = (LayerTable)tr.GetObject(db.LayerTableId, OpenMode.ForRead);
        if (lt.Has(layerName)) return lt[layerName];
        if (!lt.IsWriteEnabled) lt.UpgradeOpen();
        var rec = new LayerTableRecord { Name = layerName };
        var id = lt.Add(rec);
        tr.AddNewlyCreatedDBObject(rec, true);
        return id;
    }

    private static Color? ParseCadEntityColor(string rawColor)
    {
        var trimmed = (rawColor ?? string.Empty).Trim();
        if (string.IsNullOrEmpty(trimmed))
            return null;
        if (trimmed.Equals("ByLayer", StringComparison.OrdinalIgnoreCase) || trimmed.Equals("DuCalque", StringComparison.OrdinalIgnoreCase))
            return Color.FromColorIndex(ColorMethod.ByLayer, 256);
        if (trimmed.Equals("ByBlock", StringComparison.OrdinalIgnoreCase) || trimmed.Equals("DuBloc", StringComparison.OrdinalIgnoreCase))
            return Color.FromColorIndex(ColorMethod.ByBlock, 0);
        if (trimmed.StartsWith("#") && trimmed.Length == 7 &&
            byte.TryParse(trimmed.Substring(1, 2), System.Globalization.NumberStyles.HexNumber, System.Globalization.CultureInfo.InvariantCulture, out var hr) &&
            byte.TryParse(trimmed.Substring(3, 2), System.Globalization.NumberStyles.HexNumber, System.Globalization.CultureInfo.InvariantCulture, out var hg) &&
            byte.TryParse(trimmed.Substring(5, 2), System.Globalization.NumberStyles.HexNumber, System.Globalization.CultureInfo.InvariantCulture, out var hb))
        {
            return Color.FromRgb(hr, hg, hb);
        }
        var rgbParts = trimmed.Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries);
        if (rgbParts.Length == 3 &&
            byte.TryParse(rgbParts[0].Trim(), out var pr) &&
            byte.TryParse(rgbParts[1].Trim(), out var pg) &&
            byte.TryParse(rgbParts[2].Trim(), out var pb))
        {
            return Color.FromRgb(pr, pg, pb);
        }
        if (int.TryParse(trimmed, out var aci) && aci >= 1 && aci <= 255)
            return Color.FromColorIndex(ColorMethod.ByAci, (short)aci);
        return null;
    }

    private static AttachmentPoint ParseMTextAttachment(string alignName)
    {
        return (alignName ?? string.Empty).Trim().ToLowerInvariant() switch
        {
            "center" or "topcenter" => AttachmentPoint.TopCenter,
            "middlecenter" or "middle" => AttachmentPoint.MiddleCenter,
            "middleleft" => AttachmentPoint.MiddleLeft,
            "bottomleft" => AttachmentPoint.BottomLeft,
            "right" or "topright" => AttachmentPoint.TopRight,
            _ => AttachmentPoint.TopLeft
        };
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

    public Task<object> SearchDrawingAsync(JsonElement body)
    {
        var query = CadHelpers.GetString(body, "query").Trim();
        if (string.IsNullOrEmpty(query))
            throw new ApiException(400, "Veuillez saisir un texte à rechercher.");

        bool caseSensitive = CadHelpers.GetBool(body, "caseSensitive", false);
        bool exactMatch = CadHelpers.GetBool(body, "exactMatch", false);
        bool includeXrefs = CadHelpers.GetBool(body, "includeXrefs", false);
        string spaceScope = CadHelpers.GetString(body, "spaceScope", "all").Trim().ToLowerInvariant();
        string layerFilter = CadHelpers.GetString(body, "layerFilter").Trim();
        int maxResults = CadHelpers.Clamp(CadHelpers.GetInt(body, "maxResults", 500), 10, 2000);

        var enabledCategories = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (body.TryGetProperty("categories", out var catEl) && catEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in catEl.EnumerateArray())
            {
                var cat = item.GetString()?.Trim();
                if (!string.IsNullOrEmpty(cat))
                    enabledCategories.Add(cat);
            }
        }
        bool allCategories = enabledCategories.Count == 0;
        bool HasCategory(string cat) => allCategories || enabledCategories.Contains(cat);

        bool IsMatch(string? candidate)
        {
            if (string.IsNullOrWhiteSpace(candidate)) return false;
            var normalized = candidate.Replace('\r', ' ').Replace('\n', ' ').Trim();
            return CadHelpers.MatchesWildcard(normalized, query, caseSensitive, exactMatch);
        }

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            var results = new List<object>();
            var categoryCounts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
            var availableLayers = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            bool truncated = false;
            int totalScanned = 0;

            static List<(string text, string path, string entityKind)> GetNestedMatches(
                ObjectId blockDefId,
                Transaction tr,
                Dictionary<ObjectId, List<(string text, string path, string entityKind)>> nestedCache,
                Func<string?, bool> isMatch,
                int depth,
                HashSet<ObjectId> ancestors)
            {
                if (depth > 4 || blockDefId.IsNull || ancestors.Contains(blockDefId))
                    return new List<(string, string, string)>();

                if (nestedCache.TryGetValue(blockDefId, out var cached))
                    return cached;

                var list = new List<(string text, string path, string entityKind)>();
                if (tr.GetObject(blockDefId, OpenMode.ForRead) is not BlockTableRecord btr || btr.IsLayout || btr.IsFromExternalReference)
                {
                    nestedCache[blockDefId] = list;
                    return list;
                }

                ancestors.Add(blockDefId);
                foreach (ObjectId childId in btr)
                {
                    if (tr.GetObject(childId, OpenMode.ForRead) is not Entity childEnt || childEnt.IsErased)
                        continue;

                    if (childEnt is DBText subTxt)
                    {
                        if (isMatch(subTxt.TextString))
                            list.Add((subTxt.TextString, btr.Name, "Texte imbriqué"));
                    }
                    else if (childEnt is MText subMtxt)
                    {
                        var mtText = !string.IsNullOrWhiteSpace(subMtxt.Text) ? subMtxt.Text : subMtxt.Contents;
                        if (isMatch(mtText))
                            list.Add((mtText.Replace('\r', ' ').Replace('\n', ' ').Trim(), btr.Name, "MText imbriqué"));
                    }
                    else if (childEnt is BlockReference subBr)
                    {
                        var subName = CadHelpers.GetEffectiveBlockName(subBr, tr, out _);
                        if (isMatch(subName))
                            list.Add((subName, btr.Name, "Sous-bloc"));

                        foreach (ObjectId attId in subBr.AttributeCollection)
                        {
                            if (tr.GetObject(attId, OpenMode.ForRead) is AttributeReference subAtt && !subAtt.IsErased)
                            {
                                if (isMatch(subAtt.TextString) || isMatch(subAtt.Tag))
                                    list.Add(($"{subAtt.Tag}: {subAtt.TextString}", $"{btr.Name} › {subName}", "Attribut imbriqué"));
                            }
                        }

                        var deeper = GetNestedMatches(subBr.BlockTableRecord, tr, nestedCache, isMatch, depth + 1, ancestors);
                        foreach (var item in deeper)
                        {
                            list.Add((item.text, $"{btr.Name} › {item.path}", item.entityKind));
                            if (list.Count >= 25) break;
                        }
                    }

                    if (list.Count >= 25) break;
                }
                ancestors.Remove(blockDefId);
                nestedCache[blockDefId] = list;
                return list;
            }

            void AddResult(
                string handle,
                string category,
                string categoryLabel,
                string matchedText,
                string context,
                string entityType,
                string layer,
                string layoutName,
                bool isModelSpace,
                Point3d worldCenter,
                (Point3d Min, Point3d Max)? worldBounds,
                string blockName = "",
                bool isXref = false,
                string xrefName = "",
                string[]? xrefHandleChain = null,
                string? blockPreviewKey = null)
            {
                if (results.Count >= maxResults)
                {
                    truncated = true;
                    return;
                }
                categoryCounts[category] = categoryCounts.GetValueOrDefault(category) + 1;
                string chainKey = xrefHandleChain is { Length: > 0 } ? string.Join(">", xrefHandleChain) : "host";
                results.Add(new
                {
                    id = $"{(isXref ? "xref" : "host")}:{chainKey}:{handle}:{category}:{results.Count}",
                    handle,
                    category,
                    categoryLabel,
                    matchedText = matchedText.Length > 240 ? matchedText.Substring(0, 240) + "…" : matchedText,
                    context,
                    entityType,
                    layer,
                    layoutName,
                    isModelSpace,
                    x = Math.Round(worldCenter.X, 3),
                    y = Math.Round(worldCenter.Y, 3),
                    z = Math.Round(worldCenter.Z, 3),
                    blockName = string.IsNullOrEmpty(blockName) ? null : blockName,
                    blockPreviewKey = string.IsNullOrEmpty(blockPreviewKey) ? null : blockPreviewKey,
                    isXref,
                    xrefName = string.IsNullOrEmpty(xrefName) ? null : xrefName,
                    xrefHandleChain = xrefHandleChain is { Length: > 0 } ? xrefHandleChain : null,
                    bounds = worldBounds.HasValue
                        ? new
                        {
                            minX = Math.Round(worldBounds.Value.Min.X, 4),
                            minY = Math.Round(worldBounds.Value.Min.Y, 4),
                            minZ = Math.Round(worldBounds.Value.Min.Z, 4),
                            maxX = Math.Round(worldBounds.Value.Max.X, 4),
                            maxY = Math.Round(worldBounds.Value.Max.Y, 4),
                            maxZ = Math.Round(worldBounds.Value.Max.Z, 4),
                        }
                        : null,
                });
            }

            void ScanContainer(
                BlockTableRecord containerBtr,
                Transaction containerTr,
                Matrix3d worldTransform,
                string layoutName,
                bool isModel,
                bool isXref,
                string xrefChainDisplay,
                string leafXrefName,
                string[]? xrefHandleChain)
            {
                var nestedCache = new Dictionary<ObjectId, List<(string text, string path, string entityKind)>>();

                (Point3d worldCenter, (Point3d Min, Point3d Max)? worldBounds) ComputeWorldGeometry(Entity targetEnt, Point3d localFallback)
                {
                    var localCenter = GetSearchEntityCenter(targetEnt, localFallback);
                    var worldCenter = isXref ? localCenter.TransformBy(worldTransform) : localCenter;
                    (Point3d Min, Point3d Max)? worldBounds = null;
                    if (TryGetSearchEntityExtents(targetEnt, out var localExt))
                    {
                        worldBounds = isXref
                            ? CadHelpers.TransformBounds(localExt, worldTransform)
                            : (localExt.MinPoint, localExt.MaxPoint);
                        worldCenter = new Point3d(
                            (worldBounds.Value.Min.X + worldBounds.Value.Max.X) * 0.5,
                            (worldBounds.Value.Min.Y + worldBounds.Value.Max.Y) * 0.5,
                            (worldBounds.Value.Min.Z + worldBounds.Value.Max.Z) * 0.5);
                    }
                    return (worldCenter, worldBounds);
                }

                foreach (ObjectId entId in containerBtr)
                {
                    if (truncated) break;
                    if (containerTr.GetObject(entId, OpenMode.ForRead) is not Entity ent || ent.IsErased)
                        continue;

                    totalScanned++;
                    string rawLayer = string.IsNullOrWhiteSpace(ent.Layer) ? "0" : ent.Layer;
                    string displayLayer = isXref ? $"{leafXrefName}|{rawLayer}" : rawLayer;
                    availableLayers.Add(displayLayer);

                    if (!string.IsNullOrEmpty(layerFilter))
                    {
                        bool matchesLayer = CadHelpers.MatchesWildcardList(displayLayer, layerFilter)
                            || (isXref && CadHelpers.MatchesWildcardList(rawLayer, layerFilter));
                        if (!matchesLayer) continue;
                    }

                    string handle = ent.Handle.ToString();
                    string xrefPrefix = isXref ? $"[XRef {xrefChainDisplay}] " : "";

                    if (ent is DBText dbText)
                    {
                        if (HasCategory("text") && IsMatch(dbText.TextString))
                        {
                            var (center, bounds) = ComputeWorldGeometry(ent, dbText.Position);
                            AddResult(handle, "text", "Texte", dbText.TextString.Trim(), $"{xrefPrefix}Texte simple (DBText)", "DBText", displayLayer, layoutName, isModel, center, bounds, "", isXref, xrefChainDisplay, xrefHandleChain);
                        }
                    }
                    else if (ent is MText mtext)
                    {
                        if (HasCategory("mtext"))
                        {
                            var rawText = !string.IsNullOrWhiteSpace(mtext.Text) ? mtext.Text : mtext.Contents;
                            if (IsMatch(rawText))
                            {
                                var (center, bounds) = ComputeWorldGeometry(ent, mtext.Location);
                                AddResult(handle, "mtext", "MText", rawText.Replace('\r', ' ').Replace('\n', ' ').Trim(), $"{xrefPrefix}Texte multiligne (MText)", "MText", displayLayer, layoutName, isModel, center, bounds, "", isXref, xrefChainDisplay, xrefHandleChain);
                            }
                        }
                    }
                    else if (ent is Table table)
                    {
                        if (HasCategory("table"))
                        {
                            try
                            {
                                int rows = table.Rows.Count;
                                int cols = table.Columns.Count;
                                for (int r = 0; r < rows && !truncated; r++)
                                {
                                    for (int c = 0; c < cols && !truncated; c++)
                                    {
                                        string cellText = table.Cells[r, c].TextString ?? "";
                                        if (IsMatch(cellText))
                                        {
                                            var (center, bounds) = ComputeWorldGeometry(ent, table.Position);
                                            AddResult(
                                                handle,
                                                "table",
                                                "Tableau",
                                                cellText.Replace('\r', ' ').Replace('\n', ' ').Trim(),
                                                $"{xrefPrefix}Cellule L{r + 1}:C{c + 1}",
                                                "Table",
                                                displayLayer,
                                                layoutName,
                                                isModel,
                                                center,
                                                bounds,
                                                "",
                                                isXref,
                                                xrefChainDisplay,
                                                xrefHandleChain);
                                        }
                                    }
                                }
                            }
                            catch
                            {
                                // Ignore unreadable merged/corrupt table cells
                            }
                        }
                    }
                    else if (ent is BlockReference br)
                    {
                        string blockName = CadHelpers.GetEffectiveBlockName(br, containerTr, out string rawBlockName);
                        bool brIsXrefAttachment = false;
                        if (!br.BlockTableRecord.IsNull
                            && containerTr.GetObject(br.BlockTableRecord, OpenMode.ForRead) is BlockTableRecord defBtr)
                        {
                            brIsXrefAttachment = defBtr.IsFromExternalReference;
                        }

                        var (center, bounds) = ComputeWorldGeometry(ent, br.Position);
                        string? previewKey = isXref && !brIsXrefAttachment && !string.IsNullOrEmpty(blockName)
                            ? CadHelpers.MakeXrefBlockKey(xrefChainDisplay, blockName)
                            : null;

                        if (HasCategory("block") && (IsMatch(blockName) || (!string.IsNullOrEmpty(rawBlockName) && IsMatch(rawBlockName))))
                        {
                            string ctx = brIsXrefAttachment
                                ? $"{xrefPrefix}Référence externe (XRef)"
                                : !string.Equals(blockName, rawBlockName, StringComparison.Ordinal) && !string.IsNullOrEmpty(rawBlockName)
                                    ? $"{xrefPrefix}Bloc dynamique ({rawBlockName})"
                                    : $"{xrefPrefix}Insertion de bloc";
                            AddResult(handle, "block", "Bloc", blockName, ctx, "BlockReference", displayLayer, layoutName, isModel, center, bounds, blockName, isXref, xrefChainDisplay, xrefHandleChain, previewKey);
                        }

                        if (!brIsXrefAttachment && HasCategory("attribute"))
                        {
                            foreach (ObjectId attId in br.AttributeCollection)
                            {
                                if (truncated) break;
                                if (containerTr.GetObject(attId, OpenMode.ForRead) is not AttributeReference attRef || attRef.IsErased)
                                    continue;

                                if (IsMatch(attRef.TextString) || IsMatch(attRef.Tag))
                                {
                                    var (attCenter, attBounds) = ComputeWorldGeometry(attRef, attRef.Position);
                                    var rawAttLayer = string.IsNullOrWhiteSpace(attRef.Layer) ? rawLayer : attRef.Layer;
                                    var attLayer = isXref ? $"{leafXrefName}|{rawAttLayer}" : rawAttLayer;
                                    AddResult(
                                        attRef.Handle.ToString(),
                                        "attribute",
                                        "Attribut",
                                        string.IsNullOrEmpty(attRef.TextString) ? attRef.Tag : attRef.TextString,
                                        $"{xrefPrefix}Bloc {blockName} · Tag [{attRef.Tag}]",
                                        "AttributeReference",
                                        attLayer,
                                        layoutName,
                                        isModel,
                                        attCenter,
                                        attBounds,
                                        blockName,
                                        isXref,
                                        xrefChainDisplay,
                                        xrefHandleChain,
                                        previewKey);
                                }
                            }
                        }

                        if (!brIsXrefAttachment && HasCategory("nested") && !truncated)
                        {
                            var nestedMatches = GetNestedMatches(br.BlockTableRecord, containerTr, nestedCache, IsMatch, 0, new HashSet<ObjectId>());
                            foreach (var nested in nestedMatches)
                            {
                                if (truncated) break;
                                AddResult(
                                    handle,
                                    "nested",
                                    "Dans bloc",
                                    nested.text,
                                    $"{xrefPrefix}{nested.entityKind} · {nested.path}",
                                    "BlockReference",
                                    displayLayer,
                                    layoutName,
                                    isModel,
                                    center,
                                    bounds,
                                    blockName,
                                    isXref,
                                    xrefChainDisplay,
                                    xrefHandleChain,
                                    previewKey);
                            }
                        }
                    }
                    else if (ent is MLeader ml)
                    {
                        if (HasCategory("mleader"))
                        {
                            string? mlText = null;
                            Point3d fallback = Point3d.Origin;
                            if (ml.ContentType == ContentType.MTextContent && ml.MText != null)
                            {
                                mlText = !string.IsNullOrWhiteSpace(ml.MText.Text) ? ml.MText.Text : ml.MText.Contents;
                                fallback = ml.MText.Location;
                            }
                            else if (ml.ContentType == ContentType.BlockContent && !ml.BlockContentId.IsNull)
                            {
                                if (containerTr.GetObject(ml.BlockContentId, OpenMode.ForRead) is BlockTableRecord mlBtr)
                                    mlText = mlBtr.Name;
                                fallback = ml.BlockPosition;
                            }

                            if (IsMatch(mlText))
                            {
                                var (center, bounds) = ComputeWorldGeometry(ent, fallback);
                                AddResult(handle, "mleader", "Repère", mlText!.Replace('\r', ' ').Replace('\n', ' ').Trim(), $"{xrefPrefix}Ligne de repère (MLeader)", "MLeader", displayLayer, layoutName, isModel, center, bounds, "", isXref, xrefChainDisplay, xrefHandleChain);
                            }
                        }
                    }
                    else if (ent is Dimension dim)
                    {
                        if (HasCategory("dimension"))
                        {
                            string measured = Math.Round(dim.Measurement, 3).ToString(CultureInfo.InvariantCulture);
                            string rawDim = dim.DimensionText ?? "";
                            string displayDim = string.IsNullOrWhiteSpace(rawDim)
                                ? measured
                                : rawDim.Replace("<>", measured);

                            if (IsMatch(displayDim) || IsMatch(rawDim))
                            {
                                var (center, bounds) = ComputeWorldGeometry(ent, dim.TextPosition);
                                AddResult(handle, "dimension", "Cotation", displayDim, $"{xrefPrefix}Cotation ({ent.GetType().Name})", ent.GetType().Name, displayLayer, layoutName, isModel, center, bounds, "", isXref, xrefChainDisplay, xrefHandleChain);
                            }
                        }
                    }
                }
            }

            using var tr = db.TransactionManager.StartTransaction();
            var layoutIds = CadHelpers.GetAllLayoutBlockIds(db, tr);

            foreach (var layoutBtrId in layoutIds)
            {
                if (truncated) break;
                if (tr.GetObject(layoutBtrId, OpenMode.ForRead) is not BlockTableRecord layoutBtr)
                    continue;

                bool isModel = layoutBtr.Name.Equals(BlockTableRecord.ModelSpace, StringComparison.OrdinalIgnoreCase);
                if (spaceScope == "model" && !isModel) continue;
                if (spaceScope == "layouts" && isModel) continue;

                string layoutName = isModel ? "Model" : layoutBtr.Name;
                if (!layoutBtr.LayoutId.IsNull && tr.GetObject(layoutBtr.LayoutId, OpenMode.ForRead) is Layout layoutObj)
                {
                    if (!string.IsNullOrWhiteSpace(layoutObj.LayoutName))
                        layoutName = layoutObj.LayoutName;
                }

                ScanContainer(
                    layoutBtr,
                    tr,
                    Matrix3d.Identity,
                    layoutName,
                    isModel,
                    isXref: false,
                    xrefChainDisplay: "",
                    leafXrefName: "",
                    xrefHandleChain: null);
            }

            int xrefsScanned = 0;
            if (includeXrefs && !truncated)
            {
                var xrefPlacements = CadHelpers.CollectXrefPlacements(db, tr, spaceScope);
                var distinctXrefs = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach (var placement in xrefPlacements)
                {
                    if (truncated) break;
                    distinctXrefs.Add(placement.XrefChainDisplay);
                    try
                    {
                        using var xTr = placement.XrefDatabase.TransactionManager.StartTransaction();
                        if (xTr.GetObject(placement.XrefDatabase.BlockTableId, OpenMode.ForRead) is BlockTable xBt
                            && xBt.Has(BlockTableRecord.ModelSpace)
                            && xTr.GetObject(xBt[BlockTableRecord.ModelSpace], OpenMode.ForRead) is BlockTableRecord xMs)
                        {
                            ScanContainer(
                                xMs,
                                xTr,
                                placement.WorldTransform,
                                placement.HostLayoutName,
                                placement.IsHostModelSpace,
                                isXref: true,
                                xrefChainDisplay: placement.XrefChainDisplay,
                                leafXrefName: placement.LeafXrefName,
                                xrefHandleChain: placement.XrefHandleChain);
                        }
                        xTr.Commit();
                    }
                    catch
                    {
                        // Ignore unreadable/unloaded XRef without aborting host results
                    }
                }
                xrefsScanned = distinctXrefs.Count;
            }

            tr.Commit();

            return new
            {
                success = true,
                query,
                document = Path.GetFileName(doc.Name),
                includeXrefs,
                xrefsScanned,
                totalScanned,
                totalMatches = results.Count,
                truncated,
                categoryCounts,
                layers = availableLayers.OrderBy(l => l, StringComparer.OrdinalIgnoreCase).ToList(),
                results,
            };
        });
    }

    public Task<object> ZoomEntityAsync(JsonElement body)
    {
        var handle = CadHelpers.GetString(body, "handle").Trim();
        var expectedDocument = CadHelpers.GetString(body, "expectedDocument").Trim();
        bool bringToFront = CadHelpers.GetBool(body, "bringToFront", true);
        bool isXref = CadHelpers.GetBool(body, "isXref", false);
        string requestedLayout = CadHelpers.GetString(body, "layoutName").Trim();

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

        if (string.IsNullOrEmpty(handle))
            throw new ApiException(400, "Handle de l'entité manquant.");

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            if (!string.IsNullOrEmpty(expectedDocument))
                CadHelpers.EnsureExpectedDocument(doc, expectedDocument, required: false);

            var db = doc.Database;
            ObjectId selectId = ObjectId.Null;
            string? targetLayoutName = string.IsNullOrWhiteSpace(requestedLayout) ? null : requestedLayout;
            bool isTargetModelSpace = true;
            (Point3d Min, Point3d Max)? resolvedBounds = null;
            Point3d fallbackCenter = Point3d.Origin;
            string entityType = "";

            if (isXref || xrefHandleChain.Count > 0)
            {
                if (xrefHandleChain.Count > 0)
                {
                    if (!CadHelpers.TryResolveXrefChain(
                        db,
                        xrefHandleChain,
                        out var leafDb,
                        out var worldTransform,
                        out var resolvedLayoutName,
                        out var resolvedIsModel,
                        out var chainError) || leafDb == null)
                    {
                        throw new ApiException(404, string.IsNullOrEmpty(chainError) ? "XRef introuvable." : chainError);
                    }

                    if (!string.IsNullOrWhiteSpace(resolvedLayoutName))
                    {
                        targetLayoutName = resolvedLayoutName;
                        isTargetModelSpace = resolvedIsModel;
                    }

                    using var xTr = leafDb.TransactionManager.StartTransaction();
                    if (!CadHelpers.TryResolveHandle(leafDb, handle, out var xEntId))
                        throw new ApiException(404, "Cet élément n'existe plus dans l'XRef. Relancez l'analyse.");
                    if (xTr.GetObject(xEntId, OpenMode.ForRead) is not Entity xEnt)
                        throw new ApiException(409, "L'objet XRef ciblé n'est pas une entité graphique.");

                    entityType = xEnt.GetType().Name;
                    fallbackCenter = GetSearchFallbackPoint(xEnt).TransformBy(worldTransform);
                    if (TryGetSearchEntityExtents(xEnt, out var localExt))
                    {
                        resolvedBounds = CadHelpers.TransformBounds(localExt, worldTransform);
                    }
                    xTr.Commit();
                }

                // Fallback to payload bounds if XRef bounds were unavailable or chain omitted
                if (!resolvedBounds.HasValue
                    && body.ValueKind == JsonValueKind.Object
                    && body.TryGetProperty("bounds", out var bEl)
                    && bEl.ValueKind == JsonValueKind.Object)
                {
                    double minX = CadHelpers.GetDouble(bEl, "minX", double.NaN);
                    double minY = CadHelpers.GetDouble(bEl, "minY", double.NaN);
                    double minZ = CadHelpers.GetDouble(bEl, "minZ", 0.0);
                    double maxX = CadHelpers.GetDouble(bEl, "maxX", double.NaN);
                    double maxY = CadHelpers.GetDouble(bEl, "maxY", double.NaN);
                    double maxZ = CadHelpers.GetDouble(bEl, "maxZ", 0.0);
                    if (CadHelpers.IsFinite(minX) && CadHelpers.IsFinite(minY) && CadHelpers.IsFinite(maxX) && CadHelpers.IsFinite(maxY))
                    {
                        resolvedBounds = (
                            new Point3d(Math.Min(minX, maxX), Math.Min(minY, maxY), Math.Min(minZ, maxZ)),
                            new Point3d(Math.Max(minX, maxX), Math.Max(minY, maxY), Math.Max(minZ, maxZ)));
                    }
                }
            }
            else
            {
                using var tr = db.TransactionManager.StartTransaction();
                if (!CadHelpers.TryResolveHandle(db, handle, out var entId))
                    throw new ApiException(404, "Cet élément n'existe plus dans le dessin actif. Relancez la recherche.");

                if (tr.GetObject(entId, OpenMode.ForRead) is not Entity ent)
                    throw new ApiException(409, "L'objet ciblé n'est pas une entité graphique.");

                entityType = ent.GetType().Name;
                selectId = entId;

                // Determine owning layout so PaperSpace/ModelSpace auto-activates cleanly.
                var ownerId = ent.OwnerId;
                if (ent is AttributeReference && !ent.OwnerId.IsNull)
                {
                    if (tr.GetObject(ent.OwnerId, OpenMode.ForRead) is BlockReference parentBr)
                    {
                        ownerId = parentBr.OwnerId;
                        selectId = parentBr.ObjectId;
                    }
                }

                if (!ownerId.IsNull && tr.GetObject(ownerId, OpenMode.ForRead) is BlockTableRecord ownerBtr && ownerBtr.IsLayout)
                {
                    isTargetModelSpace = ownerBtr.Name.Equals(BlockTableRecord.ModelSpace, StringComparison.OrdinalIgnoreCase);
                    if (!ownerBtr.LayoutId.IsNull && tr.GetObject(ownerBtr.LayoutId, OpenMode.ForRead) is Layout layout)
                        targetLayoutName = layout.LayoutName;
                }

                fallbackCenter = GetSearchFallbackPoint(ent);
                if (TryGetSearchEntityExtents(ent, out var ext))
                {
                    resolvedBounds = (ext.MinPoint, ext.MaxPoint);
                }

                tr.Commit();
            }

            if (!string.IsNullOrWhiteSpace(targetLayoutName))
            {
                try
                {
                    if (!string.Equals(LayoutManager.Current.CurrentLayout, targetLayoutName, StringComparison.OrdinalIgnoreCase))
                    {
                        LayoutManager.Current.CurrentLayout = targetLayoutName;
                    }
                    if (!isTargetModelSpace && !db.TileMode)
                    {
                        try { doc.Editor.SwitchToPaperSpace(); } catch { }
                    }
                }
                catch
                {
                    // Continue zooming even if layout switch is rejected
                }
            }

            var center = resolvedBounds.HasValue
                ? new Point3d(
                    (resolvedBounds.Value.Min.X + resolvedBounds.Value.Max.X) * 0.5,
                    (resolvedBounds.Value.Min.Y + resolvedBounds.Value.Max.Y) * 0.5,
                    (resolvedBounds.Value.Min.Z + resolvedBounds.Value.Max.Z) * 0.5)
                : fallbackCenter;

            double entityW = resolvedBounds.HasValue ? Math.Abs(resolvedBounds.Value.Max.X - resolvedBounds.Value.Min.X) : 0.0;
            double entityH = resolvedBounds.HasValue ? Math.Abs(resolvedBounds.Value.Max.Y - resolvedBounds.Value.Min.Y) : 0.0;

            using (var view = doc.Editor.GetCurrentView())
            {
                double currentAspect = view.Height > 1e-9 ? (view.Width / view.Height) : 1.6;
                double safeAspect = Math.Max(currentAspect, 0.25);
                double targetH = Math.Max(entityH * 3.5, (entityW * 3.5) / safeAspect);
                targetH = Math.Max(targetH, 5.0);

                view.Target = center;
                view.CenterPoint = Point2d.Origin;
                view.Height = targetH;
                view.Width = targetH * safeAspect;
                doc.Editor.SetCurrentView(view);
            }

            try
            {
                // Never pass an ObjectId belonging to an XRef database to SetImpliedSelection (throws eWrongDatabase).
                doc.Editor.SetImpliedSelection(!selectId.IsNull ? new[] { selectId } : CadHelpers.EmptyArray<ObjectId>());
            }
            catch
            {
                // Continue even if implied selection is unsupported for this entity
            }

            doc.Editor.UpdateScreen();
            if (bringToFront)
                CadHelpers.BringAutoCADToFront(maximize: false);

            return new
            {
                success = true,
                handle,
                isXref = isXref || xrefHandleChain.Count > 0,
                entityType,
                layoutName = targetLayoutName ?? LayoutManager.Current.CurrentLayout,
            };
        });
    }

    private static bool TryGetSearchEntityExtents(Entity ent, out Extents3d extents)
    {
        try
        {
            extents = ent.GeometricExtents;
            return CadHelpers.IsFinite(extents.MinPoint.X)
                && CadHelpers.IsFinite(extents.MinPoint.Y)
                && CadHelpers.IsFinite(extents.MaxPoint.X)
                && CadHelpers.IsFinite(extents.MaxPoint.Y);
        }
        catch
        {
            extents = default;
            return false;
        }
    }

    private static Point3d GetSearchFallbackPoint(Entity ent) => ent switch
    {
        AttributeReference att => att.Position,
        DBText t => t.Position,
        MText mt => mt.Location,
        Table tbl => tbl.Position,
        BlockReference br => br.Position,
        Dimension dim => dim.TextPosition,
        MLeader ml => ml.MText != null ? ml.MText.Location : ml.BlockPosition,
        _ => Point3d.Origin,
    };

    private static Point3d GetSearchEntityCenter(Entity ent, Point3d fallback)
    {
        try
        {
            var ext = ent.GeometricExtents;
            return new Point3d(
                (ext.MinPoint.X + ext.MaxPoint.X) * 0.5,
                (ext.MinPoint.Y + ext.MaxPoint.Y) * 0.5,
                (ext.MinPoint.Z + ext.MaxPoint.Z) * 0.5);
        }
        catch
        {
            return fallback;
        }
    }

    private sealed record PolylineVertexInfo(
        int Id,
        double X,
        double Y,
        double Z,
        double Dist,
        double Bulge,
        string SegmentType,
        double? Radius);

    private sealed record SampledCurvePoint(double X, double Y, double Z, double Dist);

    private sealed record PolylineSnapshot(
        string Handle,
        string Layer,
        string EntityType,
        bool IsClosed,
        bool HasCurves,
        double TrueLength,
        double TrueArea,
        string Signature,
        List<PolylineVertexInfo> Coords,
        List<SampledCurvePoint> SampledPoints);

    private sealed record CalepinagePlacement(
        int Index,
        double X,
        double Y,
        double Z,
        double BaseX,
        double BaseY,
        double Dist,
        double TangentDeg,
        double AngleDeg,
        double AngleRad,
        string Label);

    /// <summary>
    /// Applique des modifications à plusieurs objets simultanément (Batch Processing).
    /// </summary>
    /// <param name="body">JSON contenant :
    /// - handles: Array de handles d'objets à modifier
    /// - layer: Nom du calque à appliquer (optionnel)
    /// - color: Couleur ACI à appliquer (optionnel)
    /// - linetype: Nom du type de ligne à appliquer (optionnel)
    /// - lineweight: Épaisseur de ligne à appliquer (optionnel)
    /// </param>
    /// <returns>Résultat de l'opération batch</returns>
    public Task<object> BatchProcessObjectsAsync(JsonElement body)
    {
        var handlesEl = body.TryGetProperty("handles", out var h) ? h : default;
        if (handlesEl.ValueKind != JsonValueKind.Array || handlesEl.GetArrayLength() == 0)
            throw new ApiException(400, "Aucun handle d'objet fourni.");

        var layerName = CadHelpers.GetString(body, "layer").Trim();
        var newLayerColorStr = CadHelpers.GetString(body, "newLayerColor").Trim();
        var colorStr = CadHelpers.GetString(body, "color").Trim();
        var linetypeName = CadHelpers.GetString(body, "linetype").Trim();
        var lineweightStr = CadHelpers.GetString(body, "lineweight").Trim();
        double? targetLinetypeScale = null;
        if (body.TryGetProperty("linetypeScale", out var ltsEl) && ltsEl.ValueKind == JsonValueKind.Number)
        {
            var lts = ltsEl.GetDouble();
            if (CadHelpers.IsFinite(lts) && lts > 0)
                targetLinetypeScale = lts;
        }

        var hasLayer = !string.IsNullOrEmpty(layerName);
        var hasColor = !string.IsNullOrEmpty(colorStr);
        var hasLinetype = !string.IsNullOrEmpty(linetypeName);
        var hasLineweight = !string.IsNullOrEmpty(lineweightStr);
        var hasLinetypeScale = targetLinetypeScale.HasValue;

        if (!hasLayer && !hasColor && !hasLinetype && !hasLineweight && !hasLinetypeScale)
            throw new ApiException(400, "Aucune modification à appliquer.");

        Color? parsedColor = null;
        if (hasColor)
        {
            parsedColor = ParseCadEntityColor(colorStr);
            if (parsedColor == null)
            {
                throw new ApiException(400, $"Couleur invalide « {colorStr} » (utilisez ByLayer, ByBlock, ACI 1..255 ou #RRGGBB).");
            }
        }

        LineWeight? targetLineweight = null;
        if (hasLineweight)
        {
            if (Enum.TryParse<LineWeight>(lineweightStr, true, out var lw))
            {
                targetLineweight = lw;
            }
            else
            {
                throw new ApiException(400, $"Épaisseur de ligne AutoCAD non reconnue : {lineweightStr}");
            }
        }

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            var results = new List<object>();
            var errorList = new List<object>();

            using var tr = db.TransactionManager.StartTransaction();
            var lt = (LayerTable)tr.GetObject(db.LayerTableId, OpenMode.ForRead);

            LayerTableRecord? targetLayer = null;
            if (hasLayer)
            {
                if (lt.Has(layerName))
                {
                    targetLayer = (LayerTableRecord)tr.GetObject(lt[layerName], OpenMode.ForRead);
                }
                else
                {
                    lt.UpgradeOpen();
                    targetLayer = new LayerTableRecord { Name = layerName };
                    if (int.TryParse(newLayerColorStr, out var layAci) && layAci >= 1 && layAci <= 255)
                    {
                        targetLayer.Color = Color.FromColorIndex(ColorMethod.ByAci, (short)layAci);
                    }
                    lt.Add(targetLayer);
                    tr.AddNewlyCreatedDBObject(targetLayer, true);
                }
            }

            ObjectId? targetLinetypeId = null;
            if (hasLinetype)
            {
                var ltt = (LinetypeTable)tr.GetObject(db.LinetypeTableId, OpenMode.ForRead);
                if (!ltt.Has(linetypeName))
                {
                    try { db.LoadLineTypeFile(linetypeName, "acadiso.lin"); } catch { }
                    if (!ltt.Has(linetypeName))
                    {
                        try { db.LoadLineTypeFile(linetypeName, "acad.lin"); } catch { }
                    }
                }
                if (!ltt.Has(linetypeName))
                {
                    throw new ApiException(404, $"Type de ligne « {linetypeName} » introuvable dans le dessin.");
                }
                targetLinetypeId = ltt[linetypeName];
            }

            foreach (var handleEl in handlesEl.EnumerateArray())
            {
                var handle = handleEl.GetString()?.Trim() ?? "";
                if (string.IsNullOrEmpty(handle)) continue;

                try
                {
                    if (!CadHelpers.TryResolveHandle(db, handle, out var objectId))
                    {
                        errorList.Add(new { handle, error = "Handle non trouvé" });
                        continue;
                    }

                    var ent = tr.GetObject(objectId, OpenMode.ForWrite) as Entity;
                    if (ent == null || ent.IsErased)
                    {
                        errorList.Add(new { handle, error = "Objet non trouvé ou supprimé" });
                        continue;
                    }

                    var modifications = new List<string>();

                    if (targetLayer != null && ent.LayerId != targetLayer.ObjectId)
                    {
                        ent.LayerId = targetLayer.ObjectId;
                        modifications.Add($"calque: {layerName}");
                    }

                    if (parsedColor != null)
                    {
                        ent.Color = parsedColor;
                        modifications.Add($"couleur: {colorStr}");
                    }

                    if (targetLinetypeId.HasValue && ent.LinetypeId != targetLinetypeId.Value)
                    {
                        ent.LinetypeId = targetLinetypeId.Value;
                        modifications.Add($"type de ligne: {linetypeName}");
                    }

                    if (targetLineweight.HasValue && ent.LineWeight != targetLineweight.Value)
                    {
                        ent.LineWeight = targetLineweight.Value;
                        modifications.Add($"épaisseur: {lineweightStr}");
                    }

                    if (targetLinetypeScale.HasValue && Math.Abs(ent.LinetypeScale - targetLinetypeScale.Value) > 1e-6)
                    {
                        ent.LinetypeScale = targetLinetypeScale.Value;
                        modifications.Add($"échelle ligne: {targetLinetypeScale.Value:0.###}");
                    }

                    string? resBlockName = null;
                    if (ent is BlockReference resBr)
                    {
                        resBlockName = CadHelpers.GetEffectiveBlockName(resBr, tr, out _);
                    }
                    var (resX, resY, resZ) = ExtractEntityAnchor(ent);

                    results.Add(new
                    {
                        handle,
                        entityType = ent.GetType().Name,
                        layer = ent.Layer,
                        color = FormatEntityColor(ent.Color),
                        linetype = ent.Linetype,
                        lineweight = ent.LineWeight.ToString(),
                        linetypeScale = ent.LinetypeScale,
                        blockName = resBlockName,
                        x = resX,
                        y = resY,
                        z = resZ,
                        modifications,
                        message = modifications.Count == 0 ? "Déjà conforme (aucun changement)" : null
                    });
                }
                catch (Exception ex)
                {
                    errorList.Add(new { handle, error = ex.Message });
                }
            }

            tr.Commit();
            _runtime.RefreshSnapshot();

            return new
            {
                success = results.Count > 0 || errorList.Count == 0,
                processed = results.Count,
                errorCount = errorList.Count,
                results,
                errors = errorList
            };
        });
    }

    private static string FormatEntityColor(Color c)
    {
        if (c.IsByLayer) return "ByLayer";
        if (c.IsByBlock) return "ByBlock";
        if (c.IsByAci) return c.ColorIndex.ToString();
        return $"{c.Red},{c.Green},{c.Blue}";
    }

    private static (double? x, double? y, double? z) ExtractEntityAnchor(Entity ent)
    {
        switch (ent)
        {
            case BlockReference br:
                return (br.Position.X, br.Position.Y, br.Position.Z);
            case DBPoint pt:
                return (pt.Position.X, pt.Position.Y, pt.Position.Z);
            case DBText txt:
                return (txt.Position.X, txt.Position.Y, txt.Position.Z);
            case MText mt:
                return (mt.Location.X, mt.Location.Y, mt.Location.Z);
            case Line line:
                return (line.StartPoint.X, line.StartPoint.Y, line.StartPoint.Z);
            case Circle circle:
                return (circle.Center.X, circle.Center.Y, circle.Center.Z);
            case Arc arc:
                return (arc.Center.X, arc.Center.Y, arc.Center.Z);
            case Polyline pl when pl.NumberOfVertices > 0:
            {
                var pt = pl.GetPoint3dAt(0);
                return (pt.X, pt.Y, pt.Z);
            }
            case Curve curve:
                try
                {
                    var sp = curve.StartPoint;
                    return (sp.X, sp.Y, sp.Z);
                }
                catch
                {
                    return (null, null, null);
                }
            default:
                return (null, null, null);
        }
    }

    private static object DescribeBatchEntity(Entity ent, Transaction tr)
    {
        string? blockName = ent is BlockReference br
            ? CadHelpers.GetEffectiveBlockName(br, tr, out _)
            : null;
        var (x, y, z) = ExtractEntityAnchor(ent);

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

    public Task<object> SelectBatchObjectsAsync()
    {
        return _runtime.ExecuteInCommandContextAsync<object>(doc =>
        {
            var ed = doc.Editor;
            ObjectId[] selectedIds = CadHelpers.EmptyArray<ObjectId>();

            var implied = ed.SelectImplied();
            if (implied.Status == PromptStatus.OK && implied.Value != null && implied.Value.Count > 0)
            {
                selectedIds = implied.Value.GetObjectIds();
            }

            if (selectedIds.Length == 0)
            {
                CadHelpers.BringAutoCADToFrontMaximized();
                var opts = new PromptSelectionOptions
                {
                    MessageForAdding = "\n[KJL Pro] Sélectionnez les objets pour le traitement batch : "
                };
                var res = ed.GetSelection(opts);
                if (res.Status != PromptStatus.OK || res.Value == null || res.Value.Count == 0)
                    throw new ApiException(400, "Sélection AutoCAD annulée ou vide.");

                selectedIds = res.Value.GetObjectIds();
            }

            var items = new List<object>();
            using var tr = doc.Database.TransactionManager.StartTransaction();
            foreach (var objId in selectedIds)
            {
                if (tr.GetObject(objId, OpenMode.ForRead) is Entity ent && !ent.IsErased)
                {
                    items.Add(DescribeBatchEntity(ent, tr));
                }
            }
            tr.Commit();

            return new
            {
                success = true,
                count = items.Count,
                items
            };
        }, timeoutMs: 180000);
    }

    public Task<object> QueryBatchObjectsAsync(JsonElement body)
    {
        string layerFilter = CadHelpers.GetString(body, "layer").Trim();
        string typeFilter = CadHelpers.GetString(body, "entityType", "ALL").Trim().ToUpperInvariant();
        string blockFilter = CadHelpers.GetString(body, "blockName").Trim();
        int maxResults = CadHelpers.Clamp(CadHelpers.GetInt(body, "maxResults", 500), 10, 2000);

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            var items = new List<object>();
            int totalMatched = 0;

            using var tr = db.TransactionManager.StartTransaction();
            var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
            var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForRead);

            foreach (ObjectId entId in ms)
            {
                if (tr.GetObject(entId, OpenMode.ForRead) is not Entity ent || ent.IsErased)
                    continue;

                if (!string.IsNullOrEmpty(layerFilter) && !CadHelpers.MatchesWildcardList(ent.Layer, layerFilter))
                    continue;

                if (!MatchesBatchEntityType(ent, typeFilter))
                    continue;

                if (!string.IsNullOrEmpty(blockFilter))
                {
                    if (ent is not BlockReference br)
                        continue;
                    var effective = CadHelpers.GetEffectiveBlockName(br, tr, out _);
                    if (!CadHelpers.MatchesWildcardList(effective, blockFilter))
                        continue;
                }

                totalMatched++;
                if (items.Count < maxResults)
                {
                    items.Add(DescribeBatchEntity(ent, tr));
                }
            }

            tr.Commit();
            return new
            {
                success = true,
                count = items.Count,
                totalMatched,
                truncated = totalMatched > items.Count,
                items
            };
        });
    }

    private static bool MatchesBatchEntityType(Entity ent, string typeFilter)
    {
        if (string.IsNullOrEmpty(typeFilter) || typeFilter == "ALL") return true;
        return typeFilter switch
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
            _ => string.Equals(ent.GetType().Name, typeFilter, StringComparison.OrdinalIgnoreCase)
        };
    }

    public Task<object> CreatePointsAsync(JsonElement body)
    {
        if (!body.TryGetProperty("coordinates", out var coordsEl) || coordsEl.ValueKind != JsonValueKind.Array || coordsEl.GetArrayLength() == 0)
            throw new ApiException(400, "Aucune coordonnée fournie.");

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            var handles = new List<string>();
            var items = new List<object>();
            using var tr = db.TransactionManager.StartTransaction();
            var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
            var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForWrite);

            foreach (var item in coordsEl.EnumerateArray())
            {
                string rowId = CadHelpers.GetString(item, "rowId").Trim();
                double x = CadHelpers.GetDouble(item, "x", 0.0);
                double y = CadHelpers.GetDouble(item, "y", 0.0);
                double z = CadHelpers.GetDouble(item, "z", 0.0);
                string layerName = CadHelpers.GetString(item, "layer", "0").Trim();
                if (string.IsNullOrEmpty(layerName)) layerName = "0";

                var pt = new DBPoint(new Point3d(x, y, z))
                {
                    LayerId = EnsureLayer(db, tr, layerName)
                };

                var parsedColor = ParseCadEntityColor(CadHelpers.GetString(item, "color"));
                if (parsedColor != null)
                {
                    pt.Color = parsedColor;
                }

                ms.AppendEntity(pt);
                tr.AddNewlyCreatedDBObject(pt, true);
                var h = pt.Handle.ToString();
                handles.Add(h);
                items.Add(new { rowId, handle = h });
            }

            tr.Commit();
            try { doc.Editor.Regen(); } catch { }
            _runtime.RefreshSnapshot();
            return new { success = true, created = handles.Count, handles, items };
        });
    }

    public Task<object> InsertBlockItemsAsync(JsonElement body)
    {
        if (!body.TryGetProperty("blocks", out var blocksEl) || blocksEl.ValueKind != JsonValueKind.Array || blocksEl.GetArrayLength() == 0)
            throw new ApiException(400, "Aucun bloc fourni.");

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            var handles = new List<string>();
            var items = new List<object>();
            var errors = new List<string>();
            using var tr = db.TransactionManager.StartTransaction();
            var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
            var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForWrite);

            foreach (var item in blocksEl.EnumerateArray())
            {
                string rowId = CadHelpers.GetString(item, "rowId").Trim();
                string blockName = CadHelpers.GetString(item, "name").Trim();
                if (string.IsNullOrEmpty(blockName))
                {
                    errors.Add("Nom de bloc manquant.");
                    continue;
                }
                if (!bt.Has(blockName))
                {
                    errors.Add($"Définition de bloc introuvable : {blockName}");
                    continue;
                }

                double x = CadHelpers.GetDouble(item, "x", 0.0);
                double y = CadHelpers.GetDouble(item, "y", 0.0);
                double z = CadHelpers.GetDouble(item, "z", 0.0);
                double rot = CadHelpers.GetDouble(item, "rotation", 0.0) * Math.PI / 180.0;
                double scale = CadHelpers.GetDouble(item, "scale", 1.0);
                if (!CadHelpers.IsFinite(scale) || Math.Abs(scale) < 1e-6) scale = 1.0;

                string layerName = CadHelpers.GetString(item, "layer", "0").Trim();
                if (string.IsNullOrEmpty(layerName)) layerName = "0";

                var blockDefId = bt[blockName];
                var br = new BlockReference(new Point3d(x, y, z), blockDefId)
                {
                    ScaleFactors = new Scale3d(scale),
                    Rotation = rot,
                    LayerId = EnsureLayer(db, tr, layerName)
                };

                var parsedColor = ParseCadEntityColor(CadHelpers.GetString(item, "color"));
                if (parsedColor != null)
                {
                    br.Color = parsedColor;
                }

                ms.AppendEntity(br);
                tr.AddNewlyCreatedDBObject(br, true);
                CreateAttributesForBlockReference(br, blockDefId, tr, null);
                var h = br.Handle.ToString();
                handles.Add(h);
                items.Add(new { rowId, handle = h });
            }

            tr.Commit();
            try { doc.Editor.Regen(); } catch { }
            _runtime.RefreshSnapshot();
            return new { success = handles.Count > 0 || errors.Count == 0, created = handles.Count, handles, items, errors };
        });
    }

    public Task<object> CreateTextsAsync(JsonElement body)
    {
        if (!body.TryGetProperty("texts", out var textsEl) || textsEl.ValueKind != JsonValueKind.Array || textsEl.GetArrayLength() == 0)
            throw new ApiException(400, "Aucun texte fourni.");

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            var handles = new List<string>();
            var items = new List<object>();
            using var tr = db.TransactionManager.StartTransaction();
            var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
            var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForWrite);
            var tst = (TextStyleTable)tr.GetObject(db.TextStyleTableId, OpenMode.ForRead);

            foreach (var item in textsEl.EnumerateArray())
            {
                string rowId = CadHelpers.GetString(item, "rowId").Trim();
                string content = CadHelpers.GetString(item, "text", "");
                double x = CadHelpers.GetDouble(item, "x", 0.0);
                double y = CadHelpers.GetDouble(item, "y", 0.0);
                double z = CadHelpers.GetDouble(item, "z", 0.0);
                double height = CadHelpers.GetDouble(item, "height", 2.5);
                if (!CadHelpers.IsFinite(height) || height <= 0) height = 2.5;
                double rot = CadHelpers.GetDouble(item, "rotation", 0.0) * Math.PI / 180.0;
                if (!CadHelpers.IsFinite(rot)) rot = 0.0;
                string layerName = CadHelpers.GetString(item, "layer", "0").Trim();
                if (string.IsNullOrEmpty(layerName)) layerName = "0";
                string styleName = CadHelpers.GetString(item, "style", "").Trim();
                string alignName = CadHelpers.GetString(item, "alignment", "Left").Trim();

                var mt = new MText
                {
                    Location = new Point3d(x, y, z),
                    Contents = content,
                    TextHeight = height,
                    Rotation = rot,
                    LayerId = EnsureLayer(db, tr, layerName),
                    Attachment = ParseMTextAttachment(alignName)
                };

                if (!string.IsNullOrEmpty(styleName) && tst.Has(styleName))
                {
                    mt.TextStyleId = tst[styleName];
                }

                var parsedColor = ParseCadEntityColor(CadHelpers.GetString(item, "color"));
                if (parsedColor != null)
                {
                    mt.Color = parsedColor;
                }

                ms.AppendEntity(mt);
                tr.AddNewlyCreatedDBObject(mt, true);
                var h = mt.Handle.ToString();
                handles.Add(h);
                items.Add(new { rowId, handle = h });
            }

            tr.Commit();
            try { doc.Editor.Regen(); } catch { }
            _runtime.RefreshSnapshot();
            return new { success = true, created = handles.Count, handles, items };
        });
    }

    public Task<object> DeleteHandlesAsync(JsonElement body)
    {
        if (!body.TryGetProperty("handles", out var handlesEl) || handlesEl.ValueKind != JsonValueKind.Array || handlesEl.GetArrayLength() == 0)
            throw new ApiException(400, "Aucun handle fourni pour la suppression.");

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            var deleted = new List<string>();
            var notFound = new List<string>();

            using var tr = db.TransactionManager.StartTransaction();
            foreach (var hEl in handlesEl.EnumerateArray())
            {
                var handle = hEl.GetString()?.Trim() ?? "";
                if (string.IsNullOrEmpty(handle)) continue;

                if (CadHelpers.TryResolveHandle(db, handle, out var id))
                {
                    if (tr.GetObject(id, OpenMode.ForWrite) is Entity ent && !ent.IsErased)
                    {
                        ent.Erase();
                        deleted.Add(handle);
                        continue;
                    }
                }
                notFound.Add(handle);
            }

            tr.Commit();
            try { doc.Editor.Regen(); } catch { }
            _runtime.RefreshSnapshot();

            return new
            {
                success = true,
                deletedCount = deleted.Count,
                deleted,
                notFoundCount = notFound.Count,
                notFound
            };
        });
    }

    public Task<object> TransformHandlesAsync(JsonElement body)
    {
        if (!body.TryGetProperty("handles", out var handlesEl) || handlesEl.ValueKind != JsonValueKind.Array || handlesEl.GetArrayLength() == 0)
            throw new ApiException(400, "Aucun handle fourni pour la transformation.");

        var mode = CadHelpers.GetString(body, "mode", "move").Trim().ToLowerInvariant();
        if (mode is not ("erase" or "move" or "copy" or "mirror" or "rotate" or "scale"))
            throw new ApiException(400, $"Mode de transformation invalide: {mode}");

        double dx = CadHelpers.GetDouble(body, "dx", 0);
        double dy = CadHelpers.GetDouble(body, "dy", 0);
        double dz = CadHelpers.GetDouble(body, "dz", 0);
        double baseX = CadHelpers.GetDouble(body, "baseX", 0);
        double baseY = CadHelpers.GetDouble(body, "baseY", 0);
        double baseZ = CadHelpers.GetDouble(body, "baseZ", 0);
        double toX = CadHelpers.GetDouble(body, "toX", baseX + dx);
        double toY = CadHelpers.GetDouble(body, "toY", baseY + dy);
        double toZ = CadHelpers.GetDouble(body, "toZ", baseZ + dz);
        bool useDestinationPoint = CadHelpers.GetBool(body, "useDestinationPoint", false);
        double axisP1X = CadHelpers.GetDouble(body, "axisP1X", 0);
        double axisP1Y = CadHelpers.GetDouble(body, "axisP1Y", 0);
        double axisP1Z = CadHelpers.GetDouble(body, "axisP1Z", 0);
        double axisP2X = CadHelpers.GetDouble(body, "axisP2X", 0);
        double axisP2Y = CadHelpers.GetDouble(body, "axisP2Y", 1000);
        double axisP2Z = CadHelpers.GetDouble(body, "axisP2Z", 0);
        bool eraseSource = CadHelpers.GetBool(body, "eraseSource", mode == "erase");
        int copyCount = Math.Max(1, CadHelpers.Clamp(CadHelpers.GetInt(body, "copyCount", 1), 1, 200));
        double angleDeg = CadHelpers.GetDouble(body, "angleDeg", 0);
        double scaleFactor = CadHelpers.GetDouble(body, "scaleFactor", 1.0);
        if (!CadHelpers.IsFinite(scaleFactor) || Math.Abs(scaleFactor) < 1e-9) scaleFactor = 1.0;

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            var affected = new List<object>();
            var createdHandles = new List<string>();
            var modifiedHandles = new List<string>();
            var deletedHandles = new List<string>();
            var notFound = new List<string>();
            int processed = 0;

            Point3d basePt = new Point3d(baseX, baseY, baseZ);
            Point3d toPt = new Point3d(toX, toY, toZ);
            Vector3d disp = useDestinationPoint ? (toPt - basePt) : new Vector3d(dx, dy, dz);
            Point3d axisP1 = new Point3d(axisP1X, axisP1Y, axisP1Z);
            Point3d axisP2 = new Point3d(axisP2X, axisP2Y, axisP2Z);
            if (axisP1.DistanceTo(axisP2) < 1e-9)
                axisP2 = new Point3d(axisP1X, axisP1Y + 1.0, axisP1Z);

            Matrix3d matrix = Matrix3d.Identity;
            if (mode == "move") matrix = Matrix3d.Displacement(disp);
            else if (mode == "rotate") matrix = Matrix3d.Rotation(angleDeg * Math.PI / 180.0, Vector3d.ZAxis, basePt);
            else if (mode == "scale") matrix = Matrix3d.Scaling(scaleFactor, basePt);
            else if (mode == "mirror") matrix = Matrix3d.Mirroring(new Line3d(axisP1, axisP2));

            using var tr = db.TransactionManager.StartTransaction();
            foreach (var hEl in handlesEl.EnumerateArray())
            {
                var handle = hEl.GetString()?.Trim() ?? "";
                if (string.IsNullOrEmpty(handle)) continue;

                if (!CadHelpers.TryResolveHandle(db, handle, out var id))
                {
                    notFound.Add(handle);
                    continue;
                }

                if (tr.GetObject(id, OpenMode.ForWrite) is not Entity ent || ent.IsErased)
                {
                    notFound.Add(handle);
                    continue;
                }

                processed++;

                if (mode == "erase")
                {
                    ent.Erase();
                    deletedHandles.Add(handle);
                    continue;
                }

                if (mode == "copy")
                {
                    var owner = (BlockTableRecord)tr.GetObject(ent.OwnerId, OpenMode.ForWrite);
                    for (int i = 1; i <= copyCount; i++)
                    {
                        if (ent.Clone() is not Entity clone) continue;
                        var stepMatrix = Matrix3d.Displacement(new Vector3d(disp.X * i, disp.Y * i, disp.Z * i));
                        clone.TransformBy(stepMatrix);
                        owner.AppendEntity(clone);
                        tr.AddNewlyCreatedDBObject(clone, true);
                        var ch = clone.Handle.ToString();
                        createdHandles.Add(ch);
                        affected.Add(BuildEntitySnapshot(clone));
                    }
                    continue;
                }

                if (mode == "mirror")
                {
                    if (eraseSource)
                    {
                        ent.TransformBy(matrix);
                        modifiedHandles.Add(handle);
                        affected.Add(BuildEntitySnapshot(ent));
                    }
                    else
                    {
                        var owner = (BlockTableRecord)tr.GetObject(ent.OwnerId, OpenMode.ForWrite);
                        if (ent.Clone() is Entity mirrored)
                        {
                            mirrored.TransformBy(matrix);
                            owner.AppendEntity(mirrored);
                            tr.AddNewlyCreatedDBObject(mirrored, true);
                            var ch = mirrored.Handle.ToString();
                            createdHandles.Add(ch);
                            affected.Add(BuildEntitySnapshot(mirrored));
                        }
                    }
                    continue;
                }

                // move / rotate / scale
                ent.TransformBy(matrix);
                modifiedHandles.Add(handle);
                affected.Add(BuildEntitySnapshot(ent));
            }

            tr.Commit();
            try { doc.Editor.Regen(); } catch { }
            _runtime.RefreshSnapshot();

            var resultHandles = createdHandles.Count > 0 ? createdHandles : modifiedHandles;
            return new
            {
                success = true,
                mode,
                processed,
                count = resultHandles.Count > 0 ? resultHandles.Count : (mode == "erase" ? deletedHandles.Count : 0),
                handles = resultHandles,
                createdHandles,
                modifiedHandles,
                deletedHandles,
                notFound,
                items = affected
            };
        });
    }

    private static object BuildEntitySnapshot(Entity ent)
    {
        string entityType = ent.GetType().Name;
        string layer = "";
        string blockName = "";
        try { layer = ent.Layer; } catch { }
        try
        {
            if (ent is BlockReference br)
            {
                blockName = br.Name ?? "";
                entityType = "BlockReference";
            }
        }
        catch { }

        return new
        {
            handle = ent.Handle.ToString(),
            entityType,
            layer,
            blockName
        };
    }

    public Task<object> SyncExcelEntitiesAsync(JsonElement body)
    {
        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            int updatedCount = 0;
            int createdCount = 0;
            int deletedCount = 0;
            var blockResults = new List<object>();
            var textResults = new List<object>();
            var pointResults = new List<object>();
            var errors = new List<string>();

            using var tr = db.TransactionManager.StartTransaction();
            var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
            var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForWrite);
            var lt = (LayerTable)tr.GetObject(db.LayerTableId, OpenMode.ForRead);
            var tst = (TextStyleTable)tr.GetObject(db.TextStyleTableId, OpenMode.ForRead);

            // 1. Ensure any requested layers exist with requested ACI color
            if (body.TryGetProperty("layers", out var layersEl) && layersEl.ValueKind == JsonValueKind.Array)
            {
                foreach (var layDef in layersEl.EnumerateArray())
                {
                    var lName = CadHelpers.GetString(layDef, "name").Trim();
                    if (string.IsNullOrEmpty(lName)) continue;

                    if (!lt.Has(lName))
                    {
                        if (!lt.IsWriteEnabled) lt.UpgradeOpen();
                        var rec = new LayerTableRecord { Name = lName };
                        var parsedLayColor = ParseCadEntityColor(CadHelpers.GetString(layDef, "color"));
                        if (parsedLayColor != null && parsedLayColor.IsByAci)
                        {
                            rec.Color = parsedLayColor;
                        }
                        lt.Add(rec);
                        tr.AddNewlyCreatedDBObject(rec, true);
                    }
                }
            }

            // 2. Erase obsolete handles (unchecked/deleted rows or disabled entity types)
            if (body.TryGetProperty("deleteHandles", out var delEl) && delEl.ValueKind == JsonValueKind.Array)
            {
                foreach (var hEl in delEl.EnumerateArray())
                {
                    var handle = hEl.GetString()?.Trim() ?? "";
                    if (string.IsNullOrEmpty(handle)) continue;
                    if (CadHelpers.TryResolveHandle(db, handle, out var delId))
                    {
                        if (tr.GetObject(delId, OpenMode.ForWrite) is Entity delEnt && !delEnt.IsErased)
                        {
                            delEnt.Erase();
                            deletedCount++;
                        }
                    }
                }
            }

            // 3. Sync blocks (update in-place, replace definition cleanly if block changed, or create if missing)
            if (body.TryGetProperty("blocks", out var blocksEl) && blocksEl.ValueKind == JsonValueKind.Array)
            {
                foreach (var item in blocksEl.EnumerateArray())
                {
                    string rowId = CadHelpers.GetString(item, "rowId").Trim();
                    string handle = CadHelpers.GetString(item, "handle").Trim();
                    string blockName = CadHelpers.GetString(item, "name").Trim();
                    if (string.IsNullOrEmpty(blockName))
                    {
                        errors.Add($"Ligne {rowId} : nom de bloc manquant.");
                        continue;
                    }
                    if (!bt.Has(blockName))
                    {
                        errors.Add($"Définition de bloc introuvable : {blockName}");
                        continue;
                    }

                    double x = CadHelpers.GetDouble(item, "x", 0.0);
                    double y = CadHelpers.GetDouble(item, "y", 0.0);
                    double z = CadHelpers.GetDouble(item, "z", 0.0);
                    double rot = CadHelpers.GetDouble(item, "rotation", 0.0) * Math.PI / 180.0;
                    if (!CadHelpers.IsFinite(rot)) rot = 0.0;
                    double scale = CadHelpers.GetDouble(item, "scale", 1.0);
                    if (!CadHelpers.IsFinite(scale) || Math.Abs(scale) < 1e-6) scale = 1.0;

                    string layerName = CadHelpers.GetString(item, "layer", "0").Trim();
                    if (string.IsNullOrEmpty(layerName)) layerName = "0";
                    var layerId = EnsureLayer(db, tr, layerName);
                    var parsedColor = ParseCadEntityColor(CadHelpers.GetString(item, "color"))
                        ?? Color.FromColorIndex(ColorMethod.ByLayer, 256);

                    var blockDefId = bt[blockName];
                    BlockReference? existingBr = null;
                    if (!string.IsNullOrEmpty(handle) && CadHelpers.TryResolveHandle(db, handle, out var existingId))
                    {
                        if (tr.GetObject(existingId, OpenMode.ForWrite) is BlockReference br && !br.IsErased)
                        {
                            existingBr = br;
                        }
                    }

                    if (existingBr != null)
                    {
                        var currentName = CadHelpers.GetEffectiveBlockName(existingBr, tr, out _);
                        if (!string.Equals(currentName, blockName, StringComparison.OrdinalIgnoreCase))
                        {
                            existingBr.Erase();
                            var replacement = new BlockReference(new Point3d(x, y, z), blockDefId)
                            {
                                ScaleFactors = new Scale3d(scale),
                                Rotation = rot,
                                LayerId = layerId,
                                Color = parsedColor
                            };
                            ms.AppendEntity(replacement);
                            tr.AddNewlyCreatedDBObject(replacement, true);
                            CreateAttributesForBlockReference(replacement, blockDefId, tr, null);
                            updatedCount++;
                            blockResults.Add(new { rowId, handle = replacement.Handle.ToString(), action = "replaced" });
                        }
                        else
                        {
                            existingBr.Position = new Point3d(x, y, z);
                            existingBr.ScaleFactors = new Scale3d(scale);
                            existingBr.Rotation = rot;
                            existingBr.LayerId = layerId;
                            existingBr.Color = parsedColor;
                            existingBr.RecordGraphicsModified(true);
                            updatedCount++;
                            blockResults.Add(new { rowId, handle = existingBr.Handle.ToString(), action = "updated" });
                        }
                    }
                    else
                    {
                        var createdBr = new BlockReference(new Point3d(x, y, z), blockDefId)
                        {
                            ScaleFactors = new Scale3d(scale),
                            Rotation = rot,
                            LayerId = layerId,
                            Color = parsedColor
                        };
                        ms.AppendEntity(createdBr);
                        tr.AddNewlyCreatedDBObject(createdBr, true);
                        CreateAttributesForBlockReference(createdBr, blockDefId, tr, null);
                        createdCount++;
                        blockResults.Add(new { rowId, handle = createdBr.Handle.ToString(), action = "created" });
                    }
                }
            }

            // 4. Sync texts
            if (body.TryGetProperty("texts", out var textsEl) && textsEl.ValueKind == JsonValueKind.Array)
            {
                foreach (var item in textsEl.EnumerateArray())
                {
                    string rowId = CadHelpers.GetString(item, "rowId").Trim();
                    string handle = CadHelpers.GetString(item, "handle").Trim();
                    string content = CadHelpers.GetString(item, "text", "");
                    double x = CadHelpers.GetDouble(item, "x", 0.0);
                    double y = CadHelpers.GetDouble(item, "y", 0.0);
                    double z = CadHelpers.GetDouble(item, "z", 0.0);
                    double height = CadHelpers.GetDouble(item, "height", 2.5);
                    if (!CadHelpers.IsFinite(height) || height <= 0) height = 2.5;
                    double rot = CadHelpers.GetDouble(item, "rotation", 0.0) * Math.PI / 180.0;
                    if (!CadHelpers.IsFinite(rot)) rot = 0.0;

                    string layerName = CadHelpers.GetString(item, "layer", "0").Trim();
                    if (string.IsNullOrEmpty(layerName)) layerName = "0";
                    var layerId = EnsureLayer(db, tr, layerName);

                    string styleName = CadHelpers.GetString(item, "style", "").Trim();
                    string alignName = CadHelpers.GetString(item, "alignment", "Left").Trim();
                    var attachment = ParseMTextAttachment(alignName);
                    var parsedColor = ParseCadEntityColor(CadHelpers.GetString(item, "color"))
                        ?? Color.FromColorIndex(ColorMethod.ByLayer, 256);

                    MText? existingMt = null;
                    if (!string.IsNullOrEmpty(handle) && CadHelpers.TryResolveHandle(db, handle, out var existingId))
                    {
                        if (tr.GetObject(existingId, OpenMode.ForWrite) is MText mt && !mt.IsErased)
                        {
                            existingMt = mt;
                        }
                    }

                    if (existingMt != null)
                    {
                        existingMt.Location = new Point3d(x, y, z);
                        existingMt.Contents = content;
                        existingMt.TextHeight = height;
                        existingMt.Rotation = rot;
                        existingMt.LayerId = layerId;
                        existingMt.Attachment = attachment;
                        existingMt.Color = parsedColor;
                        if (!string.IsNullOrEmpty(styleName) && tst.Has(styleName))
                        {
                            existingMt.TextStyleId = tst[styleName];
                        }
                        existingMt.RecordGraphicsModified(true);
                        updatedCount++;
                        textResults.Add(new { rowId, handle = existingMt.Handle.ToString(), action = "updated" });
                    }
                    else
                    {
                        var createdMt = new MText
                        {
                            Location = new Point3d(x, y, z),
                            Contents = content,
                            TextHeight = height,
                            Rotation = rot,
                            LayerId = layerId,
                            Attachment = attachment,
                            Color = parsedColor
                        };
                        if (!string.IsNullOrEmpty(styleName) && tst.Has(styleName))
                        {
                            createdMt.TextStyleId = tst[styleName];
                        }
                        ms.AppendEntity(createdMt);
                        tr.AddNewlyCreatedDBObject(createdMt, true);
                        createdCount++;
                        textResults.Add(new { rowId, handle = createdMt.Handle.ToString(), action = "created" });
                    }
                }
            }

            // 5. Sync points
            if (body.TryGetProperty("points", out var pointsEl) && pointsEl.ValueKind == JsonValueKind.Array)
            {
                foreach (var item in pointsEl.EnumerateArray())
                {
                    string rowId = CadHelpers.GetString(item, "rowId").Trim();
                    string handle = CadHelpers.GetString(item, "handle").Trim();
                    double x = CadHelpers.GetDouble(item, "x", 0.0);
                    double y = CadHelpers.GetDouble(item, "y", 0.0);
                    double z = CadHelpers.GetDouble(item, "z", 0.0);
                    string layerName = CadHelpers.GetString(item, "layer", "0").Trim();
                    if (string.IsNullOrEmpty(layerName)) layerName = "0";
                    var layerId = EnsureLayer(db, tr, layerName);
                    var parsedColor = ParseCadEntityColor(CadHelpers.GetString(item, "color"))
                        ?? Color.FromColorIndex(ColorMethod.ByLayer, 256);

                    DBPoint? existingPt = null;
                    if (!string.IsNullOrEmpty(handle) && CadHelpers.TryResolveHandle(db, handle, out var existingId))
                    {
                        if (tr.GetObject(existingId, OpenMode.ForWrite) is DBPoint pt && !pt.IsErased)
                        {
                            existingPt = pt;
                        }
                    }

                    if (existingPt != null)
                    {
                        existingPt.Position = new Point3d(x, y, z);
                        existingPt.LayerId = layerId;
                        existingPt.Color = parsedColor;
                        existingPt.RecordGraphicsModified(true);
                        updatedCount++;
                        pointResults.Add(new { rowId, handle = existingPt.Handle.ToString(), action = "updated" });
                    }
                    else
                    {
                        var createdPt = new DBPoint(new Point3d(x, y, z))
                        {
                            LayerId = layerId,
                            Color = parsedColor
                        };
                        ms.AppendEntity(createdPt);
                        tr.AddNewlyCreatedDBObject(createdPt, true);
                        createdCount++;
                        pointResults.Add(new { rowId, handle = createdPt.Handle.ToString(), action = "created" });
                    }
                }
            }

            tr.Commit();
            try { doc.Editor.Regen(); } catch { }
            _runtime.RefreshSnapshot();

            return new
            {
                success = (updatedCount + createdCount + deletedCount > 0) || errors.Count == 0,
                updatedCount,
                createdCount,
                deletedCount,
                blocks = blockResults,
                texts = textResults,
                points = pointResults,
                errors
            };
        });
    }

    public Task<object> GetPolylinesAsync()
    {
        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            var rows = new List<object>();
            using var tr = db.TransactionManager.StartTransaction();
            var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
            var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForRead);

            foreach (ObjectId entId in ms)
            {
                if (tr.GetObject(entId, OpenMode.ForRead) is not Entity ent || ent.IsErased)
                    continue;

                if (ent is Polyline pl)
                {
                    string handle = pl.Handle.ToString();
                    for (int i = 0; i < pl.NumberOfVertices; i++)
                    {
                        var pt = pl.GetPoint3dAt(i);
                        rows.Add(new
                        {
                            handle,
                            entityType = "Polyline",
                            layer = pl.Layer,
                            vertex = i + 1,
                            x = pt.X,
                            y = pt.Y,
                            z = pt.Z,
                            closed = pl.Closed,
                            length = pl.Length
                        });
                    }
                }
                else if (ent is Polyline2d pl2)
                {
                    string handle = pl2.Handle.ToString();
                    int idx = 0;
                    foreach (ObjectId vId in pl2)
                    {
                        if (tr.GetObject(vId, OpenMode.ForRead) is not Vertex2d v) continue;
                        if (pl2.PolyType != Poly2dType.SimplePoly && v.VertexType == Vertex2dType.SplineControlVertex)
                            continue;
                        idx++;
                        rows.Add(new
                        {
                            handle,
                            entityType = "Polyline2d",
                            layer = pl2.Layer,
                            vertex = idx,
                            x = v.Position.X,
                            y = v.Position.Y,
                            z = v.Position.Z,
                            closed = pl2.Closed,
                            length = pl2.Length
                        });
                    }
                }
                else if (ent is Polyline3d pl3)
                {
                    string handle = pl3.Handle.ToString();
                    int idx = 0;
                    foreach (ObjectId vId in pl3)
                    {
                        if (tr.GetObject(vId, OpenMode.ForRead) is not PolylineVertex3d v) continue;
                        if (pl3.PolyType != Poly3dType.SimplePoly && v.VertexType == Vertex3dType.ControlVertex)
                            continue;
                        idx++;
                        rows.Add(new
                        {
                            handle,
                            entityType = "Polyline3d",
                            layer = pl3.Layer,
                            vertex = idx,
                            x = v.Position.X,
                            y = v.Position.Y,
                            z = v.Position.Z,
                            closed = pl3.Closed,
                            length = pl3.Length
                        });
                    }
                }
            }

            tr.Commit();
            return rows;
        });
    }

    public Task<object> GetRecentCommandsAsync()
    {
        return Task.FromResult<object>(new
        {
            success = true,
            commands = _runtime.GetRecentCommands()
        });
    }

    public async Task<object> ExecuteCadCommandAsync(JsonElement body)
    {
        string command = CadHelpers.GetString(body, "command").Trim();
        string selectionMode = CadHelpers.GetString(body, "selectionMode", "pickfirst").Trim().ToLowerInvariant();
        if (selectionMode is not ("pickfirst" or "none"))
            selectionMode = "pickfirst";

        bool suppressDialogs = CadHelpers.GetBool(body, "suppressDialogs", true);
        bool bringToFront = CadHelpers.GetBool(body, "bringToFront", false);
        string outputCaptureMode = CadHelpers.GetString(body, "outputCaptureMode", "created").Trim().ToLowerInvariant();
        if (outputCaptureMode is not ("created" or "modified" or "merged" or "upstream"))
            outputCaptureMode = "created";

        int maxCaptured = CadHelpers.Clamp(CadHelpers.GetInt(body, "maxCaptured", 1000), 10, 5000);
        int timeoutMs = CadHelpers.Clamp(CadHelpers.GetInt(body, "timeoutMs", 60000), 3000, 180000);

        var argList = new List<string>();
        if (body.TryGetProperty("args", out var argsEl) && argsEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in argsEl.EnumerateArray())
            {
                if (item.ValueKind == JsonValueKind.String)
                    argList.Add(item.GetString() ?? "");
                else if (item.ValueKind != JsonValueKind.Null && item.ValueKind != JsonValueKind.Undefined)
                    argList.Add(item.GetRawText());
            }
        }

        var scriptLines = new List<string>();
        if (body.TryGetProperty("scriptLines", out var scriptEl) && scriptEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in scriptEl.EnumerateArray())
            {
                if (item.ValueKind == JsonValueKind.String)
                {
                    var line = (item.GetString() ?? "").Trim();
                    if (!string.IsNullOrEmpty(line))
                        scriptLines.Add(line);
                }
            }
        }

        var handleList = new List<string>();
        if (body.TryGetProperty("handles", out var handlesEl) && handlesEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in handlesEl.EnumerateArray())
            {
                if (item.ValueKind == JsonValueKind.String)
                {
                    var h = (item.GetString() ?? "").Trim();
                    if (!string.IsNullOrEmpty(h))
                        handleList.Add(h);
                }
            }
        }

        if (string.IsNullOrEmpty(command) && scriptLines.Count == 0)
            throw new ApiException(400, "Spécifiez une commande AutoCAD ou un script à exécuter.");

        bool hasLisp = scriptLines.Count > 0
            ? scriptLines.Any(l => l.StartsWith("("))
            : command.StartsWith("(");

        var createdIds = new List<ObjectId>();
        var createdSet = new HashSet<ObjectId>();
        var modifiedIds = new List<ObjectId>();
        var modifiedSet = new HashSet<ObjectId>();
        var upstreamIds = new List<ObjectId>();
        int lispLinesSent = 0;

        object? prevFiledia = null;
        object? prevCmddia = null;
        object? prevCmdecho = null;
        object? prevPickfirst = null;
        Database? hookedDb = null;
        bool cleanedUp = false;

        void OnObjectAppended(object? sender, ObjectEventArgs e)
        {
            if (e.DBObject is Entity ent && !ent.IsErased && createdSet.Add(ent.ObjectId))
            {
                createdIds.Add(ent.ObjectId);
            }
        }

        void OnObjectModified(object? sender, ObjectEventArgs e)
        {
            if (e.DBObject is Entity ent && !ent.IsErased && !createdSet.Contains(ent.ObjectId) && modifiedSet.Add(ent.ObjectId))
            {
                modifiedIds.Add(ent.ObjectId);
            }
        }

        void CleanupHooksAndVars()
        {
            if (cleanedUp) return;
            cleanedUp = true;
            if (hookedDb != null)
            {
                try { hookedDb.ObjectAppended -= OnObjectAppended; } catch { }
                try { hookedDb.ObjectModified -= OnObjectModified; } catch { }
            }
            if (prevFiledia != null) try { AcadApp.SetSystemVariable("FILEDIA", prevFiledia); } catch { }
            if (prevCmddia != null) try { AcadApp.SetSystemVariable("CMDDIA", prevCmddia); } catch { }
            if (prevCmdecho != null) try { AcadApp.SetSystemVariable("CMDECHO", prevCmdecho); } catch { }
            if (prevPickfirst != null) try { AcadApp.SetSystemVariable("PICKFIRST", prevPickfirst); } catch { }
        }

        object BuildCapturedResult(Document targetDoc)
        {
            var targetDb = targetDoc.Database;
            var finalIds = new List<ObjectId>();
            var seenOut = new HashSet<ObjectId>();
            void AddRangeUnique(IEnumerable<ObjectId> source)
            {
                foreach (var oid in source)
                {
                    if (finalIds.Count >= maxCaptured) break;
                    if (!oid.IsNull && !oid.IsErased && seenOut.Add(oid))
                        finalIds.Add(oid);
                }
            }

            if (outputCaptureMode == "created")
            {
                AddRangeUnique(createdIds);
            }
            else if (outputCaptureMode == "modified")
            {
                AddRangeUnique(modifiedIds);
                if (finalIds.Count == 0) AddRangeUnique(upstreamIds);
            }
            else if (outputCaptureMode == "merged")
            {
                AddRangeUnique(createdIds);
                AddRangeUnique(modifiedIds);
                AddRangeUnique(upstreamIds);
            }
            else
            {
                AddRangeUnique(upstreamIds);
            }

            var items = new List<object>();
            var createdHandles = new List<string>();
            var modifiedHandles = new List<string>();

            using (var readTr = targetDb.TransactionManager.StartTransaction())
            {
                foreach (var cid in createdIds)
                {
                    if (cid.IsNull || cid.IsErased) continue;
                    if (readTr.GetObject(cid, OpenMode.ForRead) is Entity ent && !ent.IsErased)
                        createdHandles.Add(ent.Handle.ToString());
                }
                foreach (var mid in modifiedIds)
                {
                    if (mid.IsNull || mid.IsErased) continue;
                    if (readTr.GetObject(mid, OpenMode.ForRead) is Entity ent && !ent.IsErased)
                        modifiedHandles.Add(ent.Handle.ToString());
                }
                foreach (var fid in finalIds)
                {
                    if (fid.IsNull || fid.IsErased) continue;
                    if (readTr.GetObject(fid, OpenMode.ForRead) is Entity ent && !ent.IsErased)
                        items.Add(DescribeBatchEntity(ent, readTr));
                }
                readTr.Commit();
            }

            return new
            {
                success = true,
                command = scriptLines.Count > 0 ? $"SCRIPT({scriptLines.Count})" : command,
                selectionInjected = selectionMode == "pickfirst" ? upstreamIds.Count : 0,
                outputCaptureMode,
                createdCount = createdHandles.Count,
                modifiedCount = modifiedHandles.Count,
                lispLinesSent,
                createdHandles,
                modifiedHandles,
                count = items.Count,
                items
            };
        }

        if (!hasLisp)
        {
            return await _runtime.ExecuteInCommandContextAsync<object>(doc =>
            {
                var db = doc.Database;
                var ed = doc.Editor;

                if (handleList.Count > 0)
                {
                    using var resolveTr = db.TransactionManager.StartTransaction();
                    foreach (var h in handleList)
                    {
                        if (CadHelpers.TryResolveHandle(db, h, out var oid) && !oid.IsNull && !oid.IsErased)
                        {
                            if (resolveTr.GetObject(oid, OpenMode.ForRead) is Entity ent && !ent.IsErased)
                                upstreamIds.Add(oid);
                        }
                    }
                    resolveTr.Commit();
                }

                if (selectionMode == "pickfirst" && upstreamIds.Count > 0)
                    ed.SetImpliedSelection(upstreamIds.ToArray());
                else
                    ed.SetImpliedSelection(CadHelpers.EmptyArray<ObjectId>());

                try
                {
                    if (suppressDialogs)
                    {
                        try { prevFiledia = AcadApp.GetSystemVariable("FILEDIA"); AcadApp.SetSystemVariable("FILEDIA", 0); } catch { }
                        try { prevCmddia = AcadApp.GetSystemVariable("CMDDIA"); AcadApp.SetSystemVariable("CMDDIA", 0); } catch { }
                        try { prevCmdecho = AcadApp.GetSystemVariable("CMDECHO"); AcadApp.SetSystemVariable("CMDECHO", 0); } catch { }
                    }
                    if (selectionMode == "pickfirst")
                    {
                        try { prevPickfirst = AcadApp.GetSystemVariable("PICKFIRST"); AcadApp.SetSystemVariable("PICKFIRST", 1); } catch { }
                    }

                    hookedDb = db;
                    db.ObjectAppended += OnObjectAppended;
                    db.ObjectModified += OnObjectModified;

                    if (scriptLines.Count > 0)
                    {
                        foreach (var line in scriptLines)
                        {
                            var tokens = ParseCadCommandTokens(line, upstreamIds);
                            if (tokens.Count > 0)
                                ed.Command(tokens.ToArray());
                        }
                    }
                    else
                    {
                        var tokens = new List<object> { command };
                        foreach (var rawArg in argList)
                        {
                            var trimmedArg = rawArg.Trim();
                            if (string.Equals(trimmedArg, "<ENTER>", StringComparison.OrdinalIgnoreCase))
                                tokens.Add("");
                            else if (string.Equals(trimmedArg, "<SELECTION>", StringComparison.OrdinalIgnoreCase))
                            {
                                if (upstreamIds.Count > 0)
                                    tokens.Add(upstreamIds.ToArray());
                            }
                            else
                                tokens.Add(rawArg);
                        }
                        ed.Command(tokens.ToArray());
                    }

                    return BuildCapturedResult(doc);
                }
                finally
                {
                    CleanupHooksAndVars();
                }
            }, timeoutMs: timeoutMs, bringToFront: bringToFront);
        }

        // LISP path: queue commands via SendStringToExecute while hooks stay attached,
        // then wait for _.KJL_EXEC_CMD sentinel in FIFO command-line order before collecting diffs.
        Task<object> pendingLispTask = await _runtime.ExecuteInCommandContextAsync<Task<object>>(doc =>
        {
            var db = doc.Database;
            var ed = doc.Editor;

            if (handleList.Count > 0)
            {
                using var resolveTr = db.TransactionManager.StartTransaction();
                foreach (var h in handleList)
                {
                    if (CadHelpers.TryResolveHandle(db, h, out var oid) && !oid.IsNull && !oid.IsErased)
                    {
                        if (resolveTr.GetObject(oid, OpenMode.ForRead) is Entity ent && !ent.IsErased)
                            upstreamIds.Add(oid);
                    }
                }
                resolveTr.Commit();
            }

            if (selectionMode == "pickfirst" && upstreamIds.Count > 0)
                ed.SetImpliedSelection(upstreamIds.ToArray());
            else
                ed.SetImpliedSelection(CadHelpers.EmptyArray<ObjectId>());

            if (suppressDialogs)
            {
                try { prevFiledia = AcadApp.GetSystemVariable("FILEDIA"); AcadApp.SetSystemVariable("FILEDIA", 0); } catch { }
                try { prevCmddia = AcadApp.GetSystemVariable("CMDDIA"); AcadApp.SetSystemVariable("CMDDIA", 0); } catch { }
                try { prevCmdecho = AcadApp.GetSystemVariable("CMDECHO"); AcadApp.SetSystemVariable("CMDECHO", 0); } catch { }
            }
            if (selectionMode == "pickfirst")
            {
                try { prevPickfirst = AcadApp.GetSystemVariable("PICKFIRST"); AcadApp.SetSystemVariable("PICKFIRST", 1); } catch { }
            }

            hookedDb = db;
            db.ObjectAppended += OnObjectAppended;
            db.ObjectModified += OnObjectModified;

            try
            {
                if (scriptLines.Count > 0)
                {
                    bool queuedToPrompt = false;
                    foreach (var line in scriptLines)
                    {
                        if (line.StartsWith("(") || queuedToPrompt)
                        {
                            doc.SendStringToExecute(line + "\n", true, false, false);
                            queuedToPrompt = true;
                            if (line.StartsWith("(")) lispLinesSent++;
                        }
                        else
                        {
                            var tokens = ParseCadCommandTokens(line, upstreamIds);
                            if (tokens.Count > 0)
                                ed.Command(tokens.ToArray());
                        }
                    }
                }
                else
                {
                    doc.SendStringToExecute(command + "\n", true, false, false);
                    lispLinesSent++;
                }

                return _runtime.EnqueueAfterSentCommandsAsync<object>(doc, finalDoc =>
                {
                    try
                    {
                        return BuildCapturedResult(finalDoc);
                    }
                    finally
                    {
                        CleanupHooksAndVars();
                    }
                }, timeoutMs);
            }
            catch
            {
                CleanupHooksAndVars();
                throw;
            }
        }, timeoutMs: timeoutMs, bringToFront: bringToFront);

        try
        {
            return await pendingLispTask;
        }
        finally
        {
            if (!cleanedUp)
            {
                try
                {
                    await _runtime.InvokeOnCadThreadAsync(_ =>
                    {
                        CleanupHooksAndVars();
                        return true;
                    }, requireDocument: false, timeoutMs: 5000);
                }
                catch { }
            }
        }
    }

    private static List<object> ParseCadCommandTokens(string line, List<ObjectId> upstreamIds)
    {
        var tokens = new List<object>();
        if (string.IsNullOrWhiteSpace(line)) return tokens;

        var current = new System.Text.StringBuilder();
        bool inQuotes = false;
        for (int i = 0; i < line.Length; i++)
        {
            char ch = line[i];
            if (ch == '"')
            {
                inQuotes = !inQuotes;
                continue;
            }
            if (!inQuotes && char.IsWhiteSpace(ch))
            {
                if (current.Length > 0)
                {
                    AddParsedToken(tokens, current.ToString(), upstreamIds);
                    current.Clear();
                }
                continue;
            }
            current.Append(ch);
        }
        if (current.Length > 0)
            AddParsedToken(tokens, current.ToString(), upstreamIds);

        return tokens;
    }

    private static void AddParsedToken(List<object> tokens, string raw, List<ObjectId> upstreamIds)
    {
        if (string.Equals(raw, "<ENTER>", StringComparison.OrdinalIgnoreCase) || raw == ";")
        {
            tokens.Add("");
        }
        else if (string.Equals(raw, "<SELECTION>", StringComparison.OrdinalIgnoreCase))
        {
            if (upstreamIds.Count > 0)
                tokens.Add(upstreamIds.ToArray());
        }
        else
        {
            tokens.Add(raw);
        }
    }

    public Task<object> BatchEditAttributesAsync(JsonElement body)
    {
        string attributeTag = CadHelpers.GetString(body, "attributeTag").Trim().ToUpperInvariant();
        string mode = CadHelpers.GetString(body, "mode", "set").Trim().ToLowerInvariant();
        if (mode is not ("set" or "renumber" or "prefix_suffix"))
            mode = "set";

        string value = CadHelpers.GetString(body, "value");
        string prefix = CadHelpers.GetString(body, "prefix");
        string suffix = CadHelpers.GetString(body, "suffix");
        int startNumber = CadHelpers.GetInt(body, "startNumber", 1);
        int step = CadHelpers.GetInt(body, "step", 1);
        if (step == 0) step = 1;
        int padDigits = CadHelpers.Clamp(CadHelpers.GetInt(body, "padDigits", 2), 1, 8);
        string sortMode = CadHelpers.GetString(body, "sortMode", "left_right").Trim().ToLowerInvariant();

        var handles = new List<string>();
        if (body.TryGetProperty("handles", out var handlesEl) && handlesEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var h in handlesEl.EnumerateArray())
            {
                if (h.ValueKind == JsonValueKind.String)
                {
                    var s = (h.GetString() ?? "").Trim();
                    if (!string.IsNullOrEmpty(s))
                        handles.Add(s);
                }
            }
        }

        if (handles.Count == 0)
            throw new ApiException(400, "Aucun handle de bloc transmis pour l'édition des attributs.");

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            var blockRefs = new List<(BlockReference br, double x, double y)>();

            using var tr = db.TransactionManager.StartTransaction();
            foreach (var h in handles)
            {
                if (!CadHelpers.TryResolveHandle(db, h, out var oid) || oid.IsNull || oid.IsErased)
                    continue;
                if (tr.GetObject(oid, OpenMode.ForRead) is BlockReference br && !br.IsErased)
                {
                    blockRefs.Add((br, br.Position.X, br.Position.Y));
                }
            }

            if (sortMode == "left_right")
            {
                blockRefs.Sort((a, b) =>
                {
                    int cx = a.x.CompareTo(b.x);
                    return cx != 0 ? cx : b.y.CompareTo(a.y);
                });
            }
            else if (sortMode == "top_bottom")
            {
                blockRefs.Sort((a, b) =>
                {
                    int cy = b.y.CompareTo(a.y);
                    return cy != 0 ? cy : a.x.CompareTo(b.x);
                });
            }

            int updatedBlocks = 0;
            int updatedAttrs = 0;
            int currentNumber = startNumber;
            var items = new List<object>();

            foreach (var (br, _, _) in blockRefs)
            {
                bool changedThisBlock = false;
                string formattedNum = currentNumber.ToString().PadLeft(padDigits, '0');
                string computedNumberText = $"{prefix}{formattedNum}{suffix}";

                foreach (ObjectId attId in br.AttributeCollection)
                {
                    if (attId.IsNull || attId.IsErased) continue;
                    if (tr.GetObject(attId, OpenMode.ForWrite) is not AttributeReference attRef || attRef.IsErased)
                        continue;

                    if (!string.IsNullOrEmpty(attributeTag) &&
                        !string.Equals(attRef.Tag?.Trim(), attributeTag, StringComparison.OrdinalIgnoreCase))
                    {
                        continue;
                    }

                    string nextText = mode switch
                    {
                        "renumber" => computedNumberText,
                        "prefix_suffix" => $"{prefix}{attRef.TextString}{suffix}",
                        _ => value
                    };

                    attRef.TextString = nextText;
                    attRef.RecordGraphicsModified(true);
                    updatedAttrs++;
                    changedThisBlock = true;
                }

                if (changedThisBlock)
                {
                    updatedBlocks++;
                    if (mode == "renumber")
                        currentNumber += step;
                }
                items.Add(DescribeBatchEntity(br, tr));
            }

            tr.Commit();
            try { doc.Editor.Regen(); } catch { }
            _runtime.RefreshSnapshot();

            return new
            {
                success = true,
                updatedBlocks,
                updatedAttributes = updatedAttrs,
                count = items.Count,
                items
            };
        });
    }
}
