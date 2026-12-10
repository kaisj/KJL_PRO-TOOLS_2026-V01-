using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Text;
using System.Text.Json;
using Autodesk.AutoCAD.Colors;
using Autodesk.AutoCAD.DatabaseServices;
using Autodesk.AutoCAD.Geometry;

namespace KJLProToolsBridge;

public sealed class CadPreviewOps
{
    private readonly BridgeRuntime _runtime;

    private static readonly Dictionary<short, string> AciHexMap = new()
    {
        [1] = "#ef4444",
        [2] = "#eab308",
        [3] = "#22c55e",
        [4] = "#06b6d4",
        [5] = "#3b82f6",
        [6] = "#d946ef",
        [7] = "currentColor",
        [8] = "#64748b",
        [9] = "#94a3b8",
        [10] = "#dc2626",
        [20] = "#ea580c",
        [30] = "#f97316",
        [40] = "#f59e0b",
        [50] = "#ca8a04",
        [60] = "#84cc16",
        [70] = "#65a30d",
        [80] = "#16a34a",
        [90] = "#10b981",
        [100] = "#14b8a6",
        [110] = "#0d9488",
        [120] = "#0891b2",
        [130] = "#06b6d4",
        [140] = "#0284c7",
        [150] = "#2563eb",
        [160] = "#4f46e5",
        [170] = "#6366f1",
        [180] = "#7c3aed",
        [190] = "#9333ea",
        [200] = "#a855f7",
        [210] = "#c026d3",
        [220] = "#db2777",
        [230] = "#e11d48",
        [240] = "#f43f5e",
        [250] = "#475569",
        [251] = "#64748b",
        [252] = "#94a3b8",
        [253] = "#cbd5e1",
        [254] = "#e2e8f0",
        [255] = "currentColor",
    };

    public CadPreviewOps(BridgeRuntime runtime)
    {
        _runtime = runtime;
    }

    public Task<object> GetBlockPreviewsAsync(JsonElement body)
    {
        int maxPrimitives = CadHelpers.Clamp(CadHelpers.GetInt(body, "maxPrimitives", 360), 60, 600);
        var requests = new List<(string name, string knownSig)>();

        if (body.ValueKind == JsonValueKind.Object && body.TryGetProperty("items", out var itemsEl) && itemsEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var el in itemsEl.EnumerateArray())
            {
                if (requests.Count >= 24) break;
                if (el.ValueKind == JsonValueKind.String)
                {
                    var n = (el.GetString() ?? "").Trim();
                    if (!string.IsNullOrEmpty(n)) requests.Add((n, ""));
                }
                else if (el.ValueKind == JsonValueKind.Object)
                {
                    var n = CadHelpers.GetString(el, "name").Trim();
                    var sig = CadHelpers.GetString(el, "knownSig").Trim();
                    if (!string.IsNullOrEmpty(n)) requests.Add((n, sig));
                }
            }
        }
        else if (body.ValueKind == JsonValueKind.Object && body.TryGetProperty("names", out var namesEl) && namesEl.ValueKind == JsonValueKind.Array)
        {
            var knownMap = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            if (body.TryGetProperty("knownSignatures", out var sigObj) && sigObj.ValueKind == JsonValueKind.Object)
            {
                foreach (var prop in sigObj.EnumerateObject())
                {
                    if (prop.Value.ValueKind == JsonValueKind.String)
                        knownMap[prop.Name] = prop.Value.GetString() ?? "";
                }
            }

            foreach (var el in namesEl.EnumerateArray())
            {
                if (requests.Count >= 24) break;
                if (el.ValueKind != JsonValueKind.String) continue;
                var n = (el.GetString() ?? "").Trim();
                if (!string.IsNullOrEmpty(n))
                    requests.Add((n, knownMap.GetValueOrDefault(n, "")));
            }
        }

        if (requests.Count == 0)
            return Task.FromResult<object>(new { success = true, document = "", previews = CadHelpers.EmptyArray<object>() });

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            var docName = Path.GetFileName(doc.Name) ?? "";
            var docPath = db.Filename ?? doc.Name ?? "";
            var results = new List<object>(requests.Count);

            using var tr = db.TransactionManager.StartTransaction();
            var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
            var layerColors = LoadLayerColorMap(db, tr);
            var lookup = new Dictionary<string, ObjectId>(StringComparer.OrdinalIgnoreCase);
            foreach (ObjectId btrId in bt)
            {
                if (tr.GetObject(btrId, OpenMode.ForRead) is BlockTableRecord rec && !string.IsNullOrEmpty(rec.Name))
                    lookup.TryAdd(rec.Name, btrId);
            }

            List<CadHelpers.XrefPlacement>? cachedPlacements = null;

            foreach (var (name, knownSig) in requests)
            {
                if (CadHelpers.TrySplitXrefBlockKey(name, out var xrefChainKey, out var innerName))
                {
                    cachedPlacements ??= CadHelpers.CollectXrefPlacements(db, tr);
                    var placement = cachedPlacements.FirstOrDefault(p =>
                        string.Equals(p.XrefChainDisplay, xrefChainKey, StringComparison.OrdinalIgnoreCase)
                        || string.Equals(p.LeafXrefName, xrefChainKey, StringComparison.OrdinalIgnoreCase));

                    if (placement != null)
                    {
                        try
                        {
                            using var xTr = placement.XrefDatabase.TransactionManager.StartTransaction();
                            var xBt = (BlockTable)xTr.GetObject(placement.XrefDatabase.BlockTableId, OpenMode.ForRead);
                            ObjectId xBtrId = ObjectId.Null;
                            if (xBt.Has(innerName))
                            {
                                xBtrId = xBt[innerName];
                            }
                            else
                            {
                                foreach (ObjectId candId in xBt)
                                {
                                    if (xTr.GetObject(candId, OpenMode.ForRead) is BlockTableRecord cand
                                        && string.Equals(cand.Name, innerName, StringComparison.OrdinalIgnoreCase))
                                    {
                                        xBtrId = candId;
                                        break;
                                    }
                                }
                            }

                            if (!xBtrId.IsNull && xTr.GetObject(xBtrId, OpenMode.ForRead) is BlockTableRecord xBtr)
                            {
                                var sig = ComputeBlockSignature(xBtr, xTr);
                                if (!string.IsNullOrEmpty(knownSig) && string.Equals(knownSig, sig, StringComparison.Ordinal))
                                {
                                    results.Add(new
                                    {
                                        name,
                                        found = true,
                                        unchanged = true,
                                        sig,
                                        svg = "",
                                        entityCount = 0,
                                        truncated = false
                                    });
                                    xTr.Commit();
                                    continue;
                                }

                                var xLayerColors = LoadLayerColorMap(placement.XrefDatabase, xTr);
                                var renderedXref = RenderBlockToSvg(xBtr, xTr, xLayerColors, maxPrimitives, timeoutMs: 18);
                                results.Add(new
                                {
                                    name,
                                    found = true,
                                    unchanged = false,
                                    sig,
                                    svg = renderedXref.Svg,
                                    entityCount = renderedXref.EntityCount,
                                    primitiveCount = renderedXref.PrimitiveCount,
                                    truncated = renderedXref.Truncated,
                                    originX = renderedXref.OriginX,
                                    originY = renderedXref.OriginY
                                });
                                xTr.Commit();
                                continue;
                            }
                            xTr.Commit();
                        }
                        catch
                        {
                            // Fall through to host lookup / not found
                        }
                    }
                }

                ObjectId btrId = ObjectId.Null;
                if (bt.Has(name))
                    btrId = bt[name];
                else if (lookup.TryGetValue(name, out var foundId))
                    btrId = foundId;

                if (btrId.IsNull || tr.GetObject(btrId, OpenMode.ForRead) is not BlockTableRecord btr)
                {
                    results.Add(new
                    {
                        name,
                        found = false,
                        unchanged = false,
                        sig = "",
                        svg = "",
                        entityCount = 0,
                        truncated = false
                    });
                    continue;
                }

                var hostSig = ComputeBlockSignature(btr, tr);
                if (!string.IsNullOrEmpty(knownSig) && string.Equals(knownSig, hostSig, StringComparison.Ordinal))
                {
                    results.Add(new
                    {
                        name,
                        found = true,
                        unchanged = true,
                        sig = hostSig,
                        svg = "",
                        entityCount = 0,
                        truncated = false
                    });
                    continue;
                }

                var rendered = RenderBlockToSvg(btr, tr, layerColors, maxPrimitives, timeoutMs: 18);
                results.Add(new
                {
                    name,
                    found = true,
                    unchanged = false,
                    sig = hostSig,
                    svg = rendered.Svg,
                    entityCount = rendered.EntityCount,
                    primitiveCount = rendered.PrimitiveCount,
                    truncated = rendered.Truncated,
                    originX = rendered.OriginX,
                    originY = rendered.OriginY
                });
            }

            tr.Commit();
            return new
            {
                success = true,
                document = docName,
                documentPath = docPath,
                previews = results
            };
        });
    }

    public Task<object> GetAssetPreviewAsync(JsonElement body)
    {
        var fullPath = CadHelpers.GetString(body, "fullPath").Trim();
        int maxPrimitives = CadHelpers.Clamp(CadHelpers.GetInt(body, "maxPrimitives", 420), 60, 800);

        if (string.IsNullOrEmpty(fullPath) || !File.Exists(fullPath))
            throw new ApiException(404, $"Fichier CAO introuvable : {fullPath}");

        // Side-database background read: never touches AutoCAD UI thread!
        return Task.Run<object>(() =>
        {
            using var sideDb = new Database(false, true);
            if (Path.GetExtension(fullPath).Equals(".dxf", StringComparison.OrdinalIgnoreCase))
                sideDb.DxfIn(fullPath, null);
            else
                sideDb.ReadDwgFile(fullPath, FileOpenMode.OpenForReadAndAllShare, true, "");

            using var tr = sideDb.TransactionManager.StartTransaction();
            var bt = (BlockTable)tr.GetObject(sideDb.BlockTableId, OpenMode.ForRead);
            var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForRead);
            var layerColors = LoadLayerColorMap(sideDb, tr);

            var rendered = RenderBlockToSvg(ms, tr, layerColors, maxPrimitives, timeoutMs: 120);
            if (rendered.PrimitiveCount == 0)
            {
                // Fallback to the first non-layout block definition if ModelSpace is empty
                foreach (ObjectId btrId in bt)
                {
                    if (tr.GetObject(btrId, OpenMode.ForRead) is BlockTableRecord candidate
                        && !candidate.IsLayout
                        && !candidate.Name.StartsWith('*'))
                    {
                        var fallback = RenderBlockToSvg(candidate, tr, layerColors, maxPrimitives, timeoutMs: 80);
                        if (fallback.PrimitiveCount > 0)
                        {
                            rendered = fallback;
                            break;
                        }
                    }
                }
            }

            tr.Commit();
            return new
            {
                success = true,
                svg = rendered.Svg,
                entityCount = rendered.EntityCount,
                primitiveCount = rendered.PrimitiveCount,
                truncated = rendered.Truncated,
                originX = rendered.OriginX,
                originY = rendered.OriginY,
                insbase = new
                {
                    x = Math.Round(sideDb.Insbase.X, 4),
                    y = Math.Round(sideDb.Insbase.Y, 4),
                    z = Math.Round(sideDb.Insbase.Z, 4)
                }
            };
        });
    }

    internal static Dictionary<ObjectId, Color> LoadLayerColorMap(Database db, Transaction tr)
    {
        var map = new Dictionary<ObjectId, Color>();
        if (tr.GetObject(db.LayerTableId, OpenMode.ForRead) is not LayerTable lt)
            return map;

        foreach (ObjectId lid in lt)
        {
            if (tr.GetObject(lid, OpenMode.ForRead) is LayerTableRecord ltr)
                map[lid] = ltr.Color;
        }
        return map;
    }

    private static string ComputeBlockSignature(BlockTableRecord btr, Transaction tr)
    {
        int count = 0;
        ulong hash = 14695981039346656037UL;
        void Mix(long v)
        {
            unchecked
            {
                hash ^= (ulong)v;
                hash *= 1099511628211UL;
            }
        }

        Mix((long)Math.Round(btr.Origin.X * 1000.0));
        Mix((long)Math.Round(btr.Origin.Y * 1000.0));
        Mix(btr.IsDynamicBlock ? 1 : 0);
        Mix(btr.IsFromExternalReference ? 1 : 0);

        foreach (ObjectId id in btr)
        {
            count++;
            if (count <= 48)
            {
                Mix(id.Handle.Value);
                try
                {
                    if (tr.GetObject(id, OpenMode.ForRead) is Entity ent && !ent.IsErased)
                    {
                        Mix(ent.ColorIndex);
                        Mix(ent.LayerId.Handle.Value);
                        var bounds = ent.Bounds;
                        if (bounds.HasValue)
                        {
                            var b = bounds.Value;
                            Mix((long)Math.Round(b.MinPoint.X * 100.0));
                            Mix((long)Math.Round(b.MinPoint.Y * 100.0));
                            Mix((long)Math.Round(b.MaxPoint.X * 100.0));
                            Mix((long)Math.Round(b.MaxPoint.Y * 100.0));
                        }
                    }
                }
                catch
                {
                    // Ignore transient bounds access error on sub-entity
                }
            }
        }

        return $"{count}:{btr.Origin.X.ToString("F2", CultureInfo.InvariantCulture)},{btr.Origin.Y.ToString("F2", CultureInfo.InvariantCulture)}:{hash:x16}";
    }

    internal sealed class SvgRenderResult
    {
        public string Svg { get; init; } = "";
        public int EntityCount { get; init; }
        public int PrimitiveCount { get; init; }
        public bool Truncated { get; init; }
        public double OriginX { get; init; } = 50.0;
        public double OriginY { get; init; } = 50.0;
    }

    private abstract record DrawPrim(string Stroke, bool Fill = false);
    private sealed record PolyPrim(List<Point2d> Points, bool Closed, string Stroke, bool Fill = false) : DrawPrim(Stroke, Fill);
    private sealed record CirclePrim(Point2d Center, double Radius, string Stroke) : DrawPrim(Stroke);

    internal static SvgRenderResult RenderBlockToSvg(
        BlockTableRecord rootBtr,
        Transaction tr,
        Dictionary<ObjectId, Color> layerColors,
        int maxPrimitives,
        int timeoutMs)
    {
        var sw = Stopwatch.StartNew();
        var prims = new List<DrawPrim>(Math.Min(maxPrimitives, 256));
        int entityCount = 0;
        bool truncated = false;

        void CollectBtr(BlockTableRecord btr, Matrix3d xform, string parentStroke, int depth)
        {
            if (depth > 3 || prims.Count >= maxPrimitives || sw.ElapsedMilliseconds > timeoutMs)
            {
                if (prims.Count >= maxPrimitives || sw.ElapsedMilliseconds > timeoutMs)
                    truncated = true;
                return;
            }

            foreach (ObjectId id in btr)
            {
                if (prims.Count >= maxPrimitives || sw.ElapsedMilliseconds > timeoutMs)
                {
                    truncated = true;
                    break;
                }

                Entity? ent;
                try
                {
                    ent = tr.GetObject(id, OpenMode.ForRead) as Entity;
                }
                catch
                {
                    continue;
                }

                if (ent == null || ent.IsErased || !ent.Visible) continue;
                if (depth == 0) entityCount++;

                string stroke = ResolveEntityStroke(ent, layerColors, parentStroke);

                try
                {
                    if (ent is Line ln)
                    {
                        var p0 = ln.StartPoint.TransformBy(xform);
                        var p1 = ln.EndPoint.TransformBy(xform);
                        prims.Add(new PolyPrim(new List<Point2d> { new(p0.X, p0.Y), new(p1.X, p1.Y) }, false, stroke));
                    }
                    else if (ent is Polyline pl)
                    {
                        int vCount = pl.NumberOfVertices;
                        if (vCount >= 2)
                        {
                            var pts = new List<Point2d>(vCount * 2);
                            for (int i = 0; i < vCount; i++)
                            {
                                var p3 = pl.GetPoint3dAt(i).TransformBy(xform);
                                pts.Add(new Point2d(p3.X, p3.Y));

                                bool hasNext = i < vCount - 1 || pl.Closed;
                                if (hasNext)
                                {
                                    double bulge = pl.GetBulgeAt(i);
                                    if (Math.Abs(bulge) > 1e-4)
                                    {
                                        int nextIdx = (i + 1) % vCount;
                                        var next3 = pl.GetPoint3dAt(nextIdx).TransformBy(xform);
                                        AppendBulgePoints(pts, new Point2d(p3.X, p3.Y), new Point2d(next3.X, next3.Y), bulge, segments: 6);
                                    }
                                }
                            }
                            prims.Add(new PolyPrim(pts, pl.Closed, stroke));
                        }
                    }
                    else if (ent is Polyline2d pl2d)
                    {
                        var pts = new List<Point2d>();
                        foreach (ObjectId vId in pl2d)
                        {
                            if (tr.GetObject(vId, OpenMode.ForRead) is Vertex2d v2)
                            {
                                var p3 = pl2d.VertexPosition(v2).TransformBy(xform);
                                pts.Add(new Point2d(p3.X, p3.Y));
                            }
                        }
                        if (pts.Count >= 2)
                            prims.Add(new PolyPrim(pts, pl2d.Closed, stroke));
                    }
                    else if (ent is Polyline3d pl3d)
                    {
                        var pts = new List<Point2d>();
                        foreach (ObjectId vId in pl3d)
                        {
                            if (tr.GetObject(vId, OpenMode.ForRead) is PolylineVertex3d v3)
                            {
                                var p3 = v3.Position.TransformBy(xform);
                                pts.Add(new Point2d(p3.X, p3.Y));
                            }
                        }
                        if (pts.Count >= 2)
                            prims.Add(new PolyPrim(pts, pl3d.Closed, stroke));
                    }
                    else if (ent is Circle cir)
                    {
                        var center = cir.Center.TransformBy(xform);
                        var u = cir.Normal.GetPerpendicularVector();
                        var v = cir.Normal.CrossProduct(u).GetNormal();
                        var edgeU = (cir.Center + u * cir.Radius).TransformBy(xform);
                        var edgeV = (cir.Center + v * cir.Radius).TransformBy(xform);
                        double d1 = (edgeU - center).Length;
                        double d2 = (edgeV - center).Length;
                        if (Math.Max(d1, d2) > 1e-9)
                        {
                            if (Math.Abs(d1 - d2) <= Math.Max(d1, d2) * 0.05)
                            {
                                prims.Add(new CirclePrim(new Point2d(center.X, center.Y), (d1 + d2) * 0.5, stroke));
                            }
                            else
                            {
                                var pts = SampleCurvePoints(cir, xform, 20, closed: true);
                                if (pts.Count >= 3) prims.Add(new PolyPrim(pts, true, stroke));
                            }
                        }
                    }
                    else if (ent is Arc arc)
                    {
                        var pts = SampleCurvePoints(arc, xform, 14, closed: false);
                        if (pts.Count >= 2) prims.Add(new PolyPrim(pts, false, stroke));
                    }
                    else if (ent is Ellipse ell)
                    {
                        var pts = SampleCurvePoints(ell, xform, 20, closed: ell.Closed);
                        if (pts.Count >= 2) prims.Add(new PolyPrim(pts, ell.Closed, stroke));
                    }
                    else if (ent is Spline spl)
                    {
                        var pts = SampleCurvePoints(spl, xform, 18, closed: spl.Closed);
                        if (pts.Count >= 2) prims.Add(new PolyPrim(pts, spl.Closed, stroke));
                    }
                    else if (ent is Solid sld)
                    {
                        var order = new short[] { 0, 1, 3, 2 };
                        var pts = new List<Point2d>(4);
                        foreach (short k in order)
                        {
                            var p = sld.GetPointAt(k).TransformBy(xform);
                            pts.Add(new Point2d(p.X, p.Y));
                        }
                        if (pts.Count >= 3) prims.Add(new PolyPrim(pts, true, stroke, Fill: true));
                    }
                    else if (ent is Face face)
                    {
                        var pts = new List<Point2d>(4);
                        for (short k = 0; k < 4; k++)
                        {
                            var p = face.GetVertexAt(k).TransformBy(xform);
                            pts.Add(new Point2d(p.X, p.Y));
                        }
                        if (pts.Count >= 3) prims.Add(new PolyPrim(pts, true, stroke));
                    }
                    else if (ent is BlockReference nestedBr)
                    {
                        ObjectId nestedId = nestedBr.IsDynamicBlock && !nestedBr.DynamicBlockTableRecord.IsNull
                            ? nestedBr.DynamicBlockTableRecord
                            : nestedBr.BlockTableRecord;

                        if (!nestedId.IsNull && tr.GetObject(nestedId, OpenMode.ForRead) is BlockTableRecord nestedBtr && !nestedBtr.IsLayout)
                        {
                            CollectBtr(nestedBtr, xform * nestedBr.BlockTransform, stroke, depth + 1);
                        }
                    }
                    else if (ent is AttributeDefinition or DBText or MText)
                    {
                        // Subtle text baseline/box indicator if present
                        var b = ent.Bounds;
                        if (b.HasValue)
                        {
                            var minP = b.Value.MinPoint.TransformBy(xform);
                            var maxP = b.Value.MaxPoint.TransformBy(xform);
                            double w = Math.Abs(maxP.X - minP.X);
                            double h = Math.Abs(maxP.Y - minP.Y);
                            if (w > 1e-6 || h > 1e-6)
                            {
                                double yMid = (minP.Y + maxP.Y) * 0.5;
                                prims.Add(new PolyPrim(new List<Point2d> { new(minP.X, yMid), new(maxP.X, yMid) }, false, stroke));
                            }
                        }
                    }
                }
                catch
                {
                    // Skip unreadable single entity and continue rendering
                }
            }
        }

        var rootTransform = Matrix3d.Displacement(Point3d.Origin - rootBtr.Origin);
        CollectBtr(rootBtr, rootTransform, "currentColor", 0);

        if (prims.Count == 0)
        {
            return new SvgRenderResult
            {
                Svg = "",
                EntityCount = entityCount,
                PrimitiveCount = 0,
                Truncated = truncated,
                OriginX = 50.0,
                OriginY = 50.0
            };
        }

        double minX = double.PositiveInfinity, minY = double.PositiveInfinity;
        double maxX = double.NegativeInfinity, maxY = double.NegativeInfinity;

        foreach (var prim in prims)
        {
            if (prim is PolyPrim pp)
            {
                foreach (var p in pp.Points)
                {
                    if (p.X < minX) minX = p.X;
                    if (p.Y < minY) minY = p.Y;
                    if (p.X > maxX) maxX = p.X;
                    if (p.Y > maxY) maxY = p.Y;
                }
            }
            else if (prim is CirclePrim cp)
            {
                minX = Math.Min(minX, cp.Center.X - cp.Radius);
                maxX = Math.Max(maxX, cp.Center.X + cp.Radius);
                minY = Math.Min(minY, cp.Center.Y - cp.Radius);
                maxY = Math.Max(maxY, cp.Center.Y + cp.Radius);
            }
        }

        if (!CadHelpers.IsFinite(minX) || !CadHelpers.IsFinite(maxX))
        {
            return new SvgRenderResult { Svg = "", EntityCount = entityCount, PrimitiveCount = 0, Truncated = truncated };
        }

        double spanX = maxX - minX;
        double spanY = maxY - minY;
        double maxSpan = Math.Max(spanX, spanY);
        if (maxSpan <= 1e-9) maxSpan = 1.0;

        double targetSize = 84.0;
        double scale = targetSize / maxSpan;
        double offsetX = (100.0 - spanX * scale) * 0.5;
        double offsetY = (100.0 - spanY * scale) * 0.5;

        double MapX(double x) => offsetX + (x - minX) * scale;
        double MapY(double y) => 100.0 - (offsetY + (y - minY) * scale);

        double originX = CadHelpers.Clamp(MapX(0.0), -20.0, 120.0);
        double originY = CadHelpers.Clamp(MapY(0.0), -20.0, 120.0);

        var inv = CultureInfo.InvariantCulture;
        var sb = new StringBuilder(1024);
        sb.Append("<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 100 100\" preserveAspectRatio=\"xMidYMid meet\">");

        foreach (var prim in prims)
        {
            if (prim is CirclePrim cp)
            {
                double cx = MapX(cp.Center.X);
                double cy = MapY(cp.Center.Y);
                double r = Math.Max(0.4, cp.Radius * scale);
                sb.Append("<circle cx=\"").Append(cx.ToString("F1", inv))
                  .Append("\" cy=\"").Append(cy.ToString("F1", inv))
                  .Append("\" r=\"").Append(r.ToString("F1", inv))
                  .Append("\" fill=\"none\" stroke=\"").Append(cp.Stroke)
                  .Append("\" stroke-width=\"1.45\" vector-effect=\"non-scaling-stroke\"/>");
            }
            else if (prim is PolyPrim pp)
            {
                if (pp.Points.Count == 2 && !pp.Closed && !pp.Fill)
                {
                    var p0 = pp.Points[0];
                    var p1 = pp.Points[1];
                    sb.Append("<line x1=\"").Append(MapX(p0.X).ToString("F1", inv))
                      .Append("\" y1=\"").Append(MapY(p0.Y).ToString("F1", inv))
                      .Append("\" x2=\"").Append(MapX(p1.X).ToString("F1", inv))
                      .Append("\" y2=\"").Append(MapY(p1.Y).ToString("F1", inv))
                      .Append("\" stroke=\"").Append(pp.Stroke)
                      .Append("\" stroke-width=\"1.45\" stroke-linecap=\"round\" vector-effect=\"non-scaling-stroke\"/>");
                }
                else if (pp.Points.Count >= 2)
                {
                    sb.Append(pp.Closed ? "<polygon points=\"" : "<polyline points=\"");
                    for (int i = 0; i < pp.Points.Count; i++)
                    {
                        if (i > 0) sb.Append(' ');
                        sb.Append(MapX(pp.Points[i].X).ToString("F1", inv))
                          .Append(',')
                          .Append(MapY(pp.Points[i].Y).ToString("F1", inv));
                    }
                    if (pp.Fill)
                    {
                        sb.Append("\" fill=\"").Append(pp.Stroke)
                          .Append("\" fill-opacity=\"0.22\" stroke=\"").Append(pp.Stroke)
                          .Append("\" stroke-width=\"1.2\" stroke-linejoin=\"round\" vector-effect=\"non-scaling-stroke\"/>");
                    }
                    else
                    {
                        sb.Append("\" fill=\"none\" stroke=\"").Append(pp.Stroke)
                          .Append("\" stroke-width=\"1.45\" stroke-linecap=\"round\" stroke-linejoin=\"round\" vector-effect=\"non-scaling-stroke\"/>");
                    }
                }
            }
        }

        sb.Append("</svg>");

        return new SvgRenderResult
        {
            Svg = sb.ToString(),
            EntityCount = entityCount,
            PrimitiveCount = prims.Count,
            Truncated = truncated,
            OriginX = Math.Round(originX, 2),
            OriginY = Math.Round(originY, 2)
        };
    }

    private static List<Point2d> SampleCurvePoints(Curve curve, Matrix3d xform, int segments, bool closed)
    {
        var pts = new List<Point2d>(segments + 1);
        double startParam = curve.StartParam;
        double endParam = curve.EndParam;
        if (!CadHelpers.IsFinite(startParam) || !CadHelpers.IsFinite(endParam) || Math.Abs(endParam - startParam) < 1e-9)
            return pts;

        int limit = closed ? segments : segments;
        for (int i = 0; i <= limit; i++)
        {
            double param = startParam + (endParam - startParam) * i / segments;
            var p3 = curve.GetPointAtParameter(param).TransformBy(xform);
            pts.Add(new Point2d(p3.X, p3.Y));
        }
        return pts;
    }

    private static void AppendBulgePoints(List<Point2d> target, Point2d p1, Point2d p2, double bulge, int segments)
    {
        double dx = p2.X - p1.X;
        double dy = p2.Y - p1.Y;
        double chord = Math.Sqrt(dx * dx + dy * dy);
        if (chord <= 1e-8) return;

        double theta = 4.0 * Math.Atan(bulge);
        double radius = chord / (2.0 * Math.Sin(Math.Abs(theta) * 0.5));
        double sagitta = Math.Abs(bulge) * chord * 0.5;
        double apothem = radius - sagitta;
        double midX = (p1.X + p2.X) * 0.5;
        double midY = (p1.Y + p2.Y) * 0.5;

        double nx = -dy / chord;
        double ny = dx / chord;
        double sign = bulge >= 0 ? 1.0 : -1.0;

        double cx = midX + sign * apothem * nx;
        double cy = midY + sign * apothem * ny;

        double a1 = Math.Atan2(p1.Y - cy, p1.X - cx);
        for (int s = 1; s < segments; s++)
        {
            double ang = a1 + theta * s / segments;
            target.Add(new Point2d(cx + radius * Math.Cos(ang), cy + radius * Math.Sin(ang)));
        }
    }

    private static string ResolveEntityStroke(Entity ent, Dictionary<ObjectId, Color> layerColors, string parentStroke)
    {
        try
        {
            var c = ent.Color;
            if (c.IsByBlock)
                return string.IsNullOrEmpty(parentStroke) ? "currentColor" : parentStroke;

            if (c.IsByLayer && layerColors.TryGetValue(ent.LayerId, out var layerCol))
                c = layerCol;

            if (c.ColorMethod == ColorMethod.ByColor)
            {
                if ((c.Red >= 245 && c.Green >= 245 && c.Blue >= 245) || (c.Red <= 12 && c.Green <= 12 && c.Blue <= 12))
                    return "currentColor";
                return $"#{c.Red:x2}{c.Green:x2}{c.Blue:x2}";
            }

            short aci = c.ColorIndex;
            if (aci == 0) return string.IsNullOrEmpty(parentStroke) ? "currentColor" : parentStroke;
            if (aci == 7 || aci == 255 || aci == 256) return "currentColor";
            if (AciHexMap.TryGetValue(aci, out var hex)) return hex;
            return "currentColor";
        }
        catch
        {
            return "currentColor";
        }
    }
}
