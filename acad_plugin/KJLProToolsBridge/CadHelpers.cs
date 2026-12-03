using System.Globalization;
using System.IO;
using System.Security.Cryptography;
using System.Text.Json;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.DatabaseServices;

namespace KJLProToolsBridge;

public static class CadHelpers
{
    private const string LibraryVersionRecordName = "KJL_PRO_LIBRARY_VERSION";
    public const string HighlightLayer = "KJL_BLOCK_HIGHLIGHT";
    public const string HighlightAppId = "KJL_BLOCK_HIGHLIGHT";
    public const string HighlightXDataMarker = "KJL_BLOCK_HIGHLIGHT_V1";
    public static readonly short[] HighlightColors = { 1, 3, 5, 2, 6, 4, 8, 30, 140, 210, 50, 20 };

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
        return Convert.ToHexString(SHA256.HashData(stream))[..12];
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
}
