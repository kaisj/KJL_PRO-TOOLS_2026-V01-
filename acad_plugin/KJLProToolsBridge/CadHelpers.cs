using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.DatabaseServices;
using Autodesk.AutoCAD.Geometry;
using AcadApp = Autodesk.AutoCAD.ApplicationServices.Core.Application;

namespace KJLProToolsBridge;

public static class CadHelpers
{
    private const string LibraryVersionRecordName = "KJL_PRO_LIBRARY_VERSION";
    public const string HighlightLayer = "KJL_BLOCK_HIGHLIGHT";
    public const string HighlightAppId = "KJL_BLOCK_HIGHLIGHT";
    public const string HighlightXDataMarker = "KJL_BLOCK_HIGHLIGHT_V1";
    public static readonly short[] HighlightColors = { 1, 3, 5, 2, 6, 4, 8, 30, 140, 210, 50, 20 };
    public static readonly int CurrentProcessId = ResolveCurrentProcessId();

    private static int ResolveCurrentProcessId()
    {
#if NETFRAMEWORK
        using var proc = Process.GetCurrentProcess();
        return proc.Id;
#else
        return Environment.ProcessId;
#endif
    }

    public static long GetTickCount64()
    {
#if NETFRAMEWORK
        return (Stopwatch.GetTimestamp() * 1000L) / Stopwatch.Frequency;
#else
        return Environment.TickCount64;
#endif
    }

    public static int Clamp(int value, int min, int max)
    {
        if (value < min) return min;
        if (value > max) return max;
        return value;
    }

    public static double Clamp(double value, double min, double max)
    {
        if (value < min) return min;
        if (value > max) return max;
        return value;
    }

    public static bool IsFinite(double value) => !double.IsNaN(value) && !double.IsInfinity(value);

    public static string Sha256Hex(byte[] data, int maxChars = 0)
    {
        using var sha = SHA256.Create();
        var hash = sha.ComputeHash(data);
        var hex = BitConverter.ToString(hash).Replace("-", string.Empty);
        return maxChars > 0 && hex.Length > maxChars ? hex.Substring(0, maxChars) : hex;
    }

    public static string Sha256Hex(Stream stream, int maxChars = 0)
    {
        using var sha = SHA256.Create();
        var hash = sha.ComputeHash(stream);
        var hex = BitConverter.ToString(hash).Replace("-", string.Empty);
        return maxChars > 0 && hex.Length > maxChars ? hex.Substring(0, maxChars) : hex;
    }

    public static Task WriteBytesAsync(Stream stream, byte[] bytes)
    {
        return stream.WriteAsync(bytes, 0, bytes.Length);
    }

    private static readonly DateTime UnixEpochUtc = new(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc);

    public static long GetUnixTimeMilliseconds()
    {
#if NET45
        return (long)(DateTime.UtcNow - UnixEpochUtc).TotalMilliseconds;
#else
        return DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
#endif
    }

    public static TaskCompletionSource<T> CreateAsyncTcs<T>()
    {
#if NET45
        return new TaskCompletionSource<T>();
#else
        return new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
#endif
    }

#if NET45
    private static class EmptyArrayHolder<T>
    {
        internal static readonly T[] Value = new T[0];
    }
#endif

    public static T[] EmptyArray<T>()
    {
#if NET45
        return EmptyArrayHolder<T>.Value;
#else
        return Array.Empty<T>();
#endif
    }

    public static string GetEffectiveBlockName(BlockReference br, Transaction tr, out string rawName)
    {
        rawName = br.Name ?? "";
        try
        {
            if (br.IsDynamicBlock && !br.DynamicBlockTableRecord.IsNull)
            {
                if (tr.GetObject(br.DynamicBlockTableRecord, OpenMode.ForRead) is BlockTableRecord dynBtr)
                {
                    if (!string.IsNullOrEmpty(dynBtr.Name))
                        return dynBtr.Name;
                }
            }
            if (!br.BlockTableRecord.IsNull)
            {
                if (tr.GetObject(br.BlockTableRecord, OpenMode.ForRead) is BlockTableRecord btr)
                {
                    if (!string.IsNullOrEmpty(btr.Name))
                        rawName = btr.Name;
                }
            }
        }
        catch
        {
            // Fallback to rawName
        }
        return rawName;
    }

    public static List<ObjectId> GetAllLayoutBlockIds(Database db, Transaction tr)
    {
        var ids = new List<ObjectId>();
        if (tr.GetObject(db.BlockTableId, OpenMode.ForRead) is not BlockTable bt)
            return ids;

        foreach (ObjectId btrId in bt)
        {
            if (tr.GetObject(btrId, OpenMode.ForRead) is BlockTableRecord btr && btr.IsLayout)
            {
                ids.Add(btrId);
            }
        }
        return ids;
    }

    public static bool TryResolveHandle(Database db, string handleStr, out ObjectId objectId)
    {
        objectId = ObjectId.Null;
        if (string.IsNullOrWhiteSpace(handleStr)) return false;
        if (!long.TryParse(handleStr.Trim(), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out long val))
            return false;
        return db.TryGetObjectId(new Handle(val), out objectId) && !objectId.IsNull && !objectId.IsErased;
    }

    public sealed record XrefPlacement(
        string XrefChainDisplay,
        string LeafXrefName,
        string XrefPath,
        string HostLayoutName,
        bool IsHostModelSpace,
        ObjectId HostLayoutId,
        Database XrefDatabase,
        Matrix3d WorldTransform,
        string[] XrefHandleChain,
        string[] XrefNameChain);

    public static string MakeXrefBlockKey(string xrefChainDisplay, string innerBlockName)
    {
        if (string.IsNullOrWhiteSpace(xrefChainDisplay)) return innerBlockName;
        return $"{xrefChainDisplay}|{innerBlockName}";
    }

    public static bool TrySplitXrefBlockKey(string qualifiedName, out string xrefChainDisplay, out string innerBlockName)
    {
        xrefChainDisplay = "";
        innerBlockName = qualifiedName;
        if (string.IsNullOrWhiteSpace(qualifiedName)) return false;
        int idx = qualifiedName.LastIndexOf('|');
        if (idx <= 0 || idx >= qualifiedName.Length - 1) return false;
        xrefChainDisplay = qualifiedName.Substring(0, idx).Trim();
        innerBlockName = qualifiedName.Substring(idx + 1).Trim();
        return !string.IsNullOrEmpty(xrefChainDisplay) && !string.IsNullOrEmpty(innerBlockName);
    }

    public static (Point3d Min, Point3d Max) TransformBounds(Extents3d ext, Matrix3d xform)
    {
        var minSrc = ext.MinPoint;
        var maxSrc = ext.MaxPoint;
        double minX = double.PositiveInfinity, minY = double.PositiveInfinity, minZ = double.PositiveInfinity;
        double maxX = double.NegativeInfinity, maxY = double.NegativeInfinity, maxZ = double.NegativeInfinity;

        for (int ix = 0; ix < 2; ix++)
        {
            double x = ix == 0 ? minSrc.X : maxSrc.X;
            for (int iy = 0; iy < 2; iy++)
            {
                double y = iy == 0 ? minSrc.Y : maxSrc.Y;
                for (int iz = 0; iz < 2; iz++)
                {
                    double z = iz == 0 ? minSrc.Z : maxSrc.Z;
                    var p = new Point3d(x, y, z).TransformBy(xform);
                    if (p.X < minX) minX = p.X;
                    if (p.Y < minY) minY = p.Y;
                    if (p.Z < minZ) minZ = p.Z;
                    if (p.X > maxX) maxX = p.X;
                    if (p.Y > maxY) maxY = p.Y;
                    if (p.Z > maxZ) maxZ = p.Z;
                }
            }
        }

        return (new Point3d(minX, minY, minZ), new Point3d(maxX, maxY, maxZ));
    }

    public static List<XrefPlacement> CollectXrefPlacements(
        Database hostDb,
        Transaction hostTr,
        string spaceScope = "all",
        int maxDepth = 6)
    {
        var placements = new List<XrefPlacement>();
        var scope = string.IsNullOrWhiteSpace(spaceScope) ? "all" : spaceScope.Trim().ToLowerInvariant();

        void TraverseXrefDb(
            Database parentDb,
            Transaction parentTr,
            BlockTableRecord containerBtr,
            Matrix3d parentTransform,
            string hostLayoutName,
            bool isHostModelSpace,
            ObjectId hostLayoutId,
            List<string> handleChain,
            List<string> nameChain,
            HashSet<string> activeDbKeys,
            int depth)
        {
            if (depth > maxDepth) return;

            foreach (ObjectId entId in containerBtr)
            {
                if (parentTr.GetObject(entId, OpenMode.ForRead) is not BlockReference br || br.IsErased)
                    continue;
                if (br.BlockTableRecord.IsNull)
                    continue;
                if (parentTr.GetObject(br.BlockTableRecord, OpenMode.ForRead) is not BlockTableRecord defBtr)
                    continue;
                if (!defBtr.IsFromExternalReference)
                    continue;

                Database? childDb = null;
                try
                {
                    childDb = defBtr.GetXrefDatabase(false);
                }
                catch
                {
                    childDb = null;
                }

                if (childDb == null)
                    continue;

                string xrefName = !string.IsNullOrWhiteSpace(defBtr.Name) ? defBtr.Name : (br.Name ?? "XREF");
                string xrefPath = "";
                try
                {
                    xrefPath = !string.IsNullOrWhiteSpace(defBtr.PathName) ? defBtr.PathName : (childDb.Filename ?? "");
                }
                catch
                {
                    xrefPath = defBtr.PathName ?? "";
                }

                string cycleKey = !string.IsNullOrEmpty(xrefPath)
                    ? NormalizePathKey(xrefPath)
                    : $"name:{xrefName.ToLowerInvariant()}";
                if (!activeDbKeys.Add(cycleKey))
                    continue;

                var nextHandles = new List<string>(handleChain) { br.Handle.ToString() };
                var nextNames = new List<string>(nameChain) { xrefName };
                Matrix3d nextTransform = parentTransform * br.BlockTransform;
                string chainDisplay = string.Join(" › ", nextNames);

                placements.Add(new XrefPlacement(
                    chainDisplay,
                    xrefName,
                    xrefPath,
                    hostLayoutName,
                    isHostModelSpace,
                    hostLayoutId,
                    childDb,
                    nextTransform,
                    nextHandles.ToArray(),
                    nextNames.ToArray()));

                try
                {
                    using var childTr = childDb.TransactionManager.StartTransaction();
                    if (childTr.GetObject(childDb.BlockTableId, OpenMode.ForRead) is BlockTable childBt
                        && childBt.Has(BlockTableRecord.ModelSpace)
                        && childTr.GetObject(childBt[BlockTableRecord.ModelSpace], OpenMode.ForRead) is BlockTableRecord childMs)
                    {
                        TraverseXrefDb(
                            childDb,
                            childTr,
                            childMs,
                            nextTransform,
                            hostLayoutName,
                            isHostModelSpace,
                            hostLayoutId,
                            nextHandles,
                            nextNames,
                            activeDbKeys,
                            depth + 1);
                    }
                    childTr.Commit();
                }
                catch
                {
                    // Skip unreadable nested XRef without aborting scan
                }
                finally
                {
                    activeDbKeys.Remove(cycleKey);
                }
            }
        }

        string hostKey = !string.IsNullOrWhiteSpace(hostDb.Filename) ? NormalizePathKey(hostDb.Filename) : "__host__";

        foreach (var layoutBtrId in GetAllLayoutBlockIds(hostDb, hostTr))
        {
            if (hostTr.GetObject(layoutBtrId, OpenMode.ForRead) is not BlockTableRecord layoutBtr)
                continue;

            bool isModel = layoutBtr.Name.Equals(BlockTableRecord.ModelSpace, StringComparison.OrdinalIgnoreCase);
            if (scope == "model" && !isModel) continue;
            if (scope == "layouts" && isModel) continue;

            string layoutName = isModel ? "Model" : layoutBtr.Name;
            if (!layoutBtr.LayoutId.IsNull && hostTr.GetObject(layoutBtr.LayoutId, OpenMode.ForRead) is Layout layoutObj)
            {
                if (!string.IsNullOrWhiteSpace(layoutObj.LayoutName))
                    layoutName = layoutObj.LayoutName;
            }

            var visited = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { hostKey };
            TraverseXrefDb(
                hostDb,
                hostTr,
                layoutBtr,
                Matrix3d.Identity,
                layoutName,
                isModel,
                layoutBtrId,
                new List<string>(),
                new List<string>(),
                visited,
                depth: 0);
        }

        return placements;
    }

    public static bool TryResolveXrefChain(
        Database hostDb,
        IReadOnlyList<string> xrefHandleChain,
        out Database? leafDb,
        out Matrix3d worldTransform,
        out string? hostLayoutName,
        out bool isHostModelSpace,
        out string errorMessage)
    {
        leafDb = null;
        worldTransform = Matrix3d.Identity;
        hostLayoutName = null;
        isHostModelSpace = true;
        errorMessage = "";

        if (xrefHandleChain == null || xrefHandleChain.Count == 0)
        {
            errorMessage = "Chaîne XRef manquante.";
            return false;
        }

        Database currentDb = hostDb;
        for (int i = 0; i < xrefHandleChain.Count; i++)
        {
            string linkHandle = (xrefHandleChain[i] ?? "").Trim();
            if (string.IsNullOrEmpty(linkHandle))
            {
                errorMessage = "Handle de liaison XRef vide.";
                return false;
            }

            using var tr = currentDb.TransactionManager.StartTransaction();
            if (!TryResolveHandle(currentDb, linkHandle, out var brId))
            {
                errorMessage = $"L'insertion XRef #{linkHandle} est introuvable. Relancez le scan.";
                return false;
            }

            if (tr.GetObject(brId, OpenMode.ForRead) is not BlockReference br)
            {
                errorMessage = $"L'entité #{linkHandle} n'est plus une référence XRef valide.";
                return false;
            }

            if (i == 0 && !br.OwnerId.IsNull
                && tr.GetObject(br.OwnerId, OpenMode.ForRead) is BlockTableRecord ownerBtr
                && ownerBtr.IsLayout)
            {
                isHostModelSpace = ownerBtr.Name.Equals(BlockTableRecord.ModelSpace, StringComparison.OrdinalIgnoreCase);
                hostLayoutName = isHostModelSpace ? "Model" : ownerBtr.Name;
                if (!ownerBtr.LayoutId.IsNull && tr.GetObject(ownerBtr.LayoutId, OpenMode.ForRead) is Layout layoutObj)
                {
                    if (!string.IsNullOrWhiteSpace(layoutObj.LayoutName))
                        hostLayoutName = layoutObj.LayoutName;
                }
            }

            worldTransform = worldTransform * br.BlockTransform;

            if (br.BlockTableRecord.IsNull
                || tr.GetObject(br.BlockTableRecord, OpenMode.ForRead) is not BlockTableRecord btr
                || !btr.IsFromExternalReference)
            {
                errorMessage = $"La définition liée à #{linkHandle} n'est plus une XRef active.";
                return false;
            }

            Database? nextDb = null;
            try
            {
                nextDb = btr.GetXrefDatabase(false);
            }
            catch
            {
                nextDb = null;
            }

            tr.Commit();

            if (nextDb == null)
            {
                errorMessage = $"La XRef « {btr.Name} » est déchargée ou introuvable.";
                return false;
            }

            currentDb = nextDb;
        }

        leafDb = currentDb;
        return true;
    }

    public static void EnsureExpectedDocument(Document doc, string expectedDocument, bool required = false)
    {
        if (string.IsNullOrWhiteSpace(expectedDocument))
        {
            if (required)
                throw new ApiException(400, "Le dessin cible est manquant. Actualisez le Block Manager.");
            return;
        }

        var actualPath = doc.Database.Filename;
        var hasExpectedPath = Path.IsPathRooted(expectedDocument)
            || expectedDocument.Contains(Path.DirectorySeparatorChar)
            || expectedDocument.Contains(Path.AltDirectorySeparatorChar);
        var matches = hasExpectedPath
            ? NormalizePathKey(actualPath).Equals(
                NormalizePathKey(expectedDocument), StringComparison.OrdinalIgnoreCase)
            : Path.GetFileName(doc.Name).Equals(
                Path.GetFileName(expectedDocument), StringComparison.OrdinalIgnoreCase);
        if (!matches)
            throw new ApiException(409, "Le dessin actif a changé. Sélectionnez de nouveau le bloc cible.");
    }

    public static string ComputeLibraryVersion(string path)
    {
        using var stream = File.OpenRead(path);
        return Sha256Hex(stream, 12);
    }

    public static void SetLibraryVersion(BlockTableRecord block, Transaction tr, string path)
    {
        block.UpgradeOpen();
        if (block.ExtensionDictionary.IsNull)
            block.CreateExtensionDictionary();

        var dictionary = (DBDictionary)tr.GetObject(block.ExtensionDictionary, OpenMode.ForWrite);
        Xrecord record;
        if (dictionary.Contains(LibraryVersionRecordName))
        {
            record = (Xrecord)tr.GetObject(dictionary.GetAt(LibraryVersionRecordName), OpenMode.ForWrite);
        }
        else
        {
            record = new Xrecord();
            dictionary.SetAt(LibraryVersionRecordName, record);
            tr.AddNewlyCreatedDBObject(record, true);
        }

        record.Data = new ResultBuffer(new TypedValue((int)DxfCode.Text, ComputeLibraryVersion(path)));
    }

    public static string GetLibraryVersion(BlockTableRecord block, Transaction tr)
    {
        if (block.ExtensionDictionary.IsNull)
            return "";

        var dictionary = (DBDictionary)tr.GetObject(block.ExtensionDictionary, OpenMode.ForRead);
        if (!dictionary.Contains(LibraryVersionRecordName))
            return "";

        var record = (Xrecord)tr.GetObject(dictionary.GetAt(LibraryVersionRecordName), OpenMode.ForRead);
        using var data = record.Data;
        var values = data?.AsArray();
        return values is { Length: > 0 }
            ? Convert.ToString(values[0].Value, CultureInfo.InvariantCulture) ?? ""
            : "";
    }

    public static string NormalizePathKey(string? path)
    {
        if (string.IsNullOrWhiteSpace(path)) return "";
        try
        {
            return Path.GetFullPath(path.Trim()).TrimEnd('\\', '/').ToLowerInvariant();
        }
        catch
        {
            return path.Trim().Replace('/', '\\').ToLowerInvariant();
        }
    }

    public static bool MatchesWildcard(
        string? candidate,
        string? pattern,
        bool caseSensitive = false,
        bool exactWithoutWildcard = false)
    {
        if (string.IsNullOrWhiteSpace(pattern)) return true;
        if (candidate == null) return false;

        string q = pattern.Trim();
        string target = candidate;

        bool hasWildcard = q.Contains('*') || q.Contains('?');
        if (!hasWildcard)
        {
            var comparison = caseSensitive ? StringComparison.Ordinal : StringComparison.OrdinalIgnoreCase;
            return exactWithoutWildcard
                ? string.Equals(target.Trim(), q, comparison)
                : target.Contains(q, comparison);
        }

        string regexPattern = "^" + Regex.Escape(q).Replace("\\*", ".*").Replace("\\?", ".") + "$";
        var options = RegexOptions.Singleline | (caseSensitive ? RegexOptions.None : RegexOptions.IgnoreCase);
        return Regex.IsMatch(target, regexPattern, options);
    }

    public static bool MatchesWildcardList(
        string? candidate,
        string? patternList,
        bool caseSensitive = false)
    {
        if (string.IsNullOrWhiteSpace(patternList)) return true;
        if (candidate == null) return false;

        var tokens = Regex.Split(patternList.Trim(), @"\s*(?:[,;|]|\s+(?:ou|or)\s+)\s*", RegexOptions.IgnoreCase);
        bool anyNonEmpty = false;
        foreach (var raw in tokens)
        {
            var token = raw.Trim();
            if (string.IsNullOrEmpty(token)) continue;
            anyNonEmpty = true;
            if (MatchesWildcard(candidate, token, caseSensitive))
                return true;
        }

        return !anyNonEmpty || MatchesWildcard(candidate, patternList, caseSensitive);
    }

    public static string GetString(JsonElement obj, string key, string fallback = "")
    {
        if (obj.ValueKind != JsonValueKind.Object) return fallback;
        if (!obj.TryGetProperty(key, out var prop)) return fallback;
        return prop.ValueKind switch
        {
            JsonValueKind.String => prop.GetString() ?? fallback,
            JsonValueKind.Number => prop.GetRawText(),
            JsonValueKind.True => "true",
            JsonValueKind.False => "false",
            _ => fallback
        };
    }

    public static double GetDouble(JsonElement obj, string key, double fallback = 0.0)
    {
        if (obj.ValueKind != JsonValueKind.Object) return fallback;
        if (!obj.TryGetProperty(key, out var prop)) return fallback;
        if (prop.ValueKind == JsonValueKind.Number && prop.TryGetDouble(out double val)) return val;
        if (prop.ValueKind == JsonValueKind.String && double.TryParse(prop.GetString(), NumberStyles.Float, CultureInfo.InvariantCulture, out double parsed))
            return parsed;
        return fallback;
    }

    public static int GetInt(JsonElement obj, string key, int fallback = 0)
    {
        if (obj.ValueKind != JsonValueKind.Object) return fallback;
        if (!obj.TryGetProperty(key, out var prop)) return fallback;
        if (prop.ValueKind == JsonValueKind.Number && prop.TryGetInt32(out int val)) return val;
        if (prop.ValueKind == JsonValueKind.String && int.TryParse(prop.GetString(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsed))
            return parsed;
        return fallback;
    }

    public static bool GetBool(JsonElement obj, string key, bool fallback = false)
    {
        if (obj.ValueKind != JsonValueKind.Object) return fallback;
        if (!obj.TryGetProperty(key, out var prop)) return fallback;
        return prop.ValueKind switch
        {
            JsonValueKind.True => true,
            JsonValueKind.False => false,
            JsonValueKind.String => bool.TryParse(prop.GetString(), out var b) ? b : fallback,
            _ => fallback
        };
    }

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("kernel32.dll")]
    private static extern uint GetCurrentThreadId();

    [DllImport("user32.dll")]
    private static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

    [DllImport("user32.dll")]
    private static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    private static extern bool BringWindowToTop(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern IntPtr SetFocus(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern void SwitchToThisWindow(IntPtr hWnd, bool fAltTab);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool SetWindowPos(
        IntPtr hWnd,
        IntPtr hWndInsertAfter,
        int X,
        int Y,
        int cx,
        int cy,
        uint uFlags);

    private const int SW_RESTORE = 9;
    private const int SW_MAXIMIZE = 3;
    private static readonly IntPtr HWND_TOPMOST = new(-1);
    private static readonly IntPtr HWND_NOTOPMOST = new(-2);
    private const uint SWP_NOMOVE = 0x0002;
    private const uint SWP_NOSIZE = 0x0001;
    private const uint SWP_SHOWWINDOW = 0x0040;

    /// <summary>
    /// Restores AutoCAD if minimized, maximizes it to full screen, and forces it
    /// to the foreground ahead of browser/IDE windows on AutoCAD's UI thread.
    /// </summary>
    public static void BringAutoCADToFrontMaximized() => BringAutoCADToFront(maximize: true);

    public static void BringAutoCADToFront(bool maximize = false)
    {
        try
        {
            IntPtr hwnd = IntPtr.Zero;
            try
            {
                hwnd = AcadApp.MainWindow?.Handle ?? IntPtr.Zero;
            }
            catch
            {
                hwnd = IntPtr.Zero;
            }

            if (hwnd == IntPtr.Zero)
                hwnd = Process.GetCurrentProcess().MainWindowHandle;

            if (hwnd == IntPtr.Zero) return;

            IntPtr fgHwnd = GetForegroundWindow();
            uint currentThread = GetCurrentThreadId();
            uint fgThread = fgHwnd != IntPtr.Zero ? GetWindowThreadProcessId(fgHwnd, out _) : 0;
            uint targetThread = GetWindowThreadProcessId(hwnd, out _);

            bool fgAttached = false;
            bool targetAttached = false;
            try
            {
                if (fgThread != 0 && fgThread != currentThread)
                    fgAttached = AttachThreadInput(currentThread, fgThread, true);
                if (targetThread != 0 && targetThread != currentThread && targetThread != fgThread)
                    targetAttached = AttachThreadInput(currentThread, targetThread, true);

                if (IsIconic(hwnd))
                    ShowWindow(hwnd, SW_RESTORE);

                if (maximize)
                    ShowWindow(hwnd, SW_MAXIMIZE);

                BringWindowToTop(hwnd);
                SetForegroundWindow(hwnd);

                if (GetForegroundWindow() != hwnd)
                {
                    SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW);
                    SetWindowPos(hwnd, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW);
                    SwitchToThisWindow(hwnd, true);
                    if (maximize)
                        ShowWindow(hwnd, SW_MAXIMIZE);
                    SetForegroundWindow(hwnd);
                }

                SetFocus(hwnd);
            }
            finally
            {
                if (targetAttached)
                    AttachThreadInput(currentThread, targetThread, false);
                if (fgAttached)
                    AttachThreadInput(currentThread, fgThread, false);
            }

            try
            {
                AcadApp.MainWindow?.Focus();
            }
            catch
            {
                // Ignore transient main window focus errors
            }
        }
        catch
        {
            // Never abort a CAD command due to focus management
        }
    }

    /// <summary>
    /// Zooms the active viewport to the given window bounds using ViewTableRecord
    /// so it works safely from application context without calling Editor.Command("_.ZOOM").
    /// </summary>
    public static void ZoomDocumentToWindow(Document doc, Point3d minPt, Point3d maxPt)
    {
        try
        {
            var center = new Point3d(
                (minPt.X + maxPt.X) * 0.5,
                (minPt.Y + maxPt.Y) * 0.5,
                (minPt.Z + maxPt.Z) * 0.5);
            double width = Math.Abs(maxPt.X - minPt.X);
            double height = Math.Abs(maxPt.Y - minPt.Y);
            using var view = doc.Editor.GetCurrentView();
            double currentAspect = view.Height > 1e-9 ? (view.Width / view.Height) : 1.6;
            double safeAspect = Math.Max(currentAspect, 0.25);
            double targetH = Math.Max(height, width / safeAspect);
            targetH = Math.Max(targetH, 1.0);
            view.Target = center;
            view.CenterPoint = Point2d.Origin;
            view.Height = targetH;
            view.Width = targetH * safeAspect;
            doc.Editor.SetCurrentView(view);
        }
        catch
        {
            // Keep bridge resilient if view cannot be updated transiently.
        }
    }
}
