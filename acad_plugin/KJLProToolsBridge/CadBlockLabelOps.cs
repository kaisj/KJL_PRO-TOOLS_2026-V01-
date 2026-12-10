using System.Globalization;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.DatabaseServices;
using Autodesk.AutoCAD.Geometry;
using AcadApp = Autodesk.AutoCAD.ApplicationServices.Core.Application;

namespace KJLProToolsBridge;

public sealed class CadBlockLabelOps
{
    private const string RegAppName = "KJL_BLOCK_LABEL_V1";
    private const string LayerName = "KJL_AUTO_BLOCK_LABELS";
    private const string DictionaryName = "KJL_AUTO_BLOCK_LABELS";
    private static readonly JsonSerializerOptions ConfigJsonOptions = new()
    {
        PropertyNameCaseInsensitive = true
    };

    private readonly BridgeRuntime _runtime;
    private readonly object _followLock = new();
    private readonly HashSet<IntPtr> _hookedDatabases = new();
    private readonly Dictionary<IntPtr, WeakReference<Database>> _databases = new();
    private readonly Dictionary<IntPtr, HashSet<string>> _trackedSources = new();
    private readonly Dictionary<IntPtr, Dictionary<string, HashSet<string>>> _labelsBySource = new();
    private readonly Dictionary<IntPtr, HashSet<string>> _pendingSources = new();
    private readonly Dictionary<IntPtr, long> _followDueTicks = new();
    private bool _followEventsAttached;
    private bool _followUpdateRunning;

    public CadBlockLabelOps(BridgeRuntime runtime)
    {
        _runtime = runtime;
    }

    public void AttachFollowEvents()
    {
        if (_followEventsAttached)
            return;
        var documents = AcadApp.DocumentManager;
        documents.DocumentCreated += OnDocumentCreated;
        documents.DocumentActivated += OnDocumentActivated;
        AcadApp.Idle += OnApplicationIdle;
        _followEventsAttached = true;

        foreach (Document doc in documents)
            AttachDatabase(doc.Database);
    }

    public void DetachFollowEvents()
    {
        if (!_followEventsAttached)
            return;
        var documents = AcadApp.DocumentManager;
        documents.DocumentCreated -= OnDocumentCreated;
        documents.DocumentActivated -= OnDocumentActivated;
        AcadApp.Idle -= OnApplicationIdle;
        lock (_followLock)
        {
            foreach (var weakDatabase in _databases.Values)
            {
                if (!weakDatabase.TryGetTarget(out var db))
                    continue;
                db.ObjectModified -= OnDatabaseObjectModified;
                db.ObjectErased -= OnDatabaseObjectErased;
            }
            _databases.Clear();
            _hookedDatabases.Clear();
            _trackedSources.Clear();
            _labelsBySource.Clear();
            _pendingSources.Clear();
            _followDueTicks.Clear();
        }
        _followEventsAttached = false;
    }

    public Task<object> GetLabelSetAsync(JsonElement body)
    {
        var blockName = RequireBlockName(body);
        var expectedDocument = CadHelpers.GetString(body, "expectedDocument").Trim();
        var groupId = GetGroupId(blockName);

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            EnsureExpectedDocument(doc, expectedDocument);
            using var tr = doc.Database.TransactionManager.StartTransaction();
            var config = ReadConfig(doc.Database, tr, groupId);
            var labels = ReadGroupLabels(doc.Database, tr, groupId)
                .Select(label => new
                {
                    labelHandle = label.Entity.Handle.ToString(),
                    sourceHandle = label.Link.SourceHandle,
                    sequence = label.Link.Sequence,
                    text = label.Entity.Text,
                    x = label.Entity.Location.X,
                    y = label.Entity.Location.Y,
                    z = label.Entity.Location.Z
                })
                .ToArray();
            tr.Commit();

            return new
            {
                success = true,
                exists = config != null,
                groupId,
                blockName,
                config = config == null ? null : ToClientConfig(config),
                labels,
                count = labels.Length
            };
        });
    }

    public Task<object> CreateOrUpdateAsync(JsonElement body)
    {
        var blockName = RequireBlockName(body);
        var expectedDocument = CadHelpers.GetString(body, "expectedDocument").Trim();
        var groupId = GetGroupId(blockName);

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            EnsureExpectedDocument(doc, expectedDocument);
            var db = doc.Database;
            using var tr = db.TransactionManager.StartTransaction();

            var previousConfig = ReadConfig(db, tr, groupId);
            var config = ParseConfig(body, blockName, previousConfig);
            EnsureRegApp(db, tr);
            var labelLayerId = EnsureLabelLayer(db, tr);
            var targets = FindTargets(db, tr, blockName);
            if (targets.references.Count == 0)
                throw new ApiException(404, $"Aucune occurrence modifiable trouvée pour « {blockName} ».");

            var existing = ReadGroupLabels(db, tr, groupId)
                .GroupBy(label => label.Link.SourceHandle, StringComparer.OrdinalIgnoreCase)
                .ToDictionary(group => group.Key, group => group.ToList(), StringComparer.OrdinalIgnoreCase);
            var liveSourceHandles = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var liveLabelsBySource = new Dictionary<string, HashSet<string>>(StringComparer.OrdinalIgnoreCase);
            int created = 0;
            int updated = 0;
            int removed = 0;
            int nextSequence = existing.Values
                .SelectMany(labels => labels)
                .Select(label => label.Link.Sequence)
                .DefaultIfEmpty(config.StartIndex - config.Increment)
                .Max();

            foreach (var target in targets.references
                         .OrderBy(item => item.layoutName, StringComparer.OrdinalIgnoreCase)
                         .ThenBy(item => item.reference.Position.X)
                         .ThenBy(item => item.reference.Position.Y)
                         .ThenBy(item => item.reference.Handle.ToString(), StringComparer.OrdinalIgnoreCase))
            {
                var sourceHandle = target.reference.Handle.ToString();
                liveSourceHandles.Add(sourceHandle);
                MText label;
                int sequence;

                if (existing.TryGetValue(sourceHandle, out var existingLabels) && existingLabels.Count > 0)
                {
                    label = existingLabels[0].Entity;
                    sequence = existingLabels[0].Link.Sequence;
                    for (int i = 1; i < existingLabels.Count; i++)
                    {
                        existingLabels[i].Entity.UpgradeOpen();
                        existingLabels[i].Entity.Erase();
                        removed++;
                    }
                    label.UpgradeOpen();
                    updated++;
                }
                else
                {
                    try
                    {
                        nextSequence = checked(nextSequence + config.Increment);
                    }
                    catch (OverflowException)
                    {
                        throw new ApiException(400, "La numérotation dépasse la limite prise en charge.");
                    }
                    sequence = nextSequence;
                    label = new MText();
                    label.SetDatabaseDefaults(db);
                    label.LayerId = labelLayerId;
                    target.layout.UpgradeOpen();
                    target.layout.AppendEntity(label);
                    tr.AddNewlyCreatedDBObject(label, true);
                    created++;
                }

                ApplyLabel(label, target.reference, config, sequence);
                SetLabelLink(label, groupId, sourceHandle, sequence);
                liveLabelsBySource[sourceHandle] = new HashSet<string>(
                    new[] { label.Handle.ToString() },
                    StringComparer.OrdinalIgnoreCase);
            }

            foreach (var label in ReadGroupLabels(db, tr, groupId))
            {
                if (liveSourceHandles.Contains(label.Link.SourceHandle))
                    continue;
                label.Entity.UpgradeOpen();
                label.Entity.Erase();
                removed++;
            }

            WriteConfig(db, tr, groupId, config);
            tr.Commit();
            ReplaceTrackedSourceLabels(
                db,
                liveLabelsBySource,
                existing.Keys.Where(handle => !liveSourceHandles.Contains(handle)));
            doc.Editor.Regen();

            return new
            {
                success = true,
                groupId,
                blockName,
                created,
                updated,
                removed,
                skippedXrefs = targets.skippedXrefs,
                skippedHiddenLayers = targets.skippedHiddenLayers,
                count = created + updated
            };
        });
    }

    public Task<object> UpdateLiveAsync(JsonElement body)
    {
        var blockName = RequireBlockName(body);
        var expectedDocument = CadHelpers.GetString(body, "expectedDocument").Trim();
        var groupId = GetGroupId(blockName);

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            EnsureExpectedDocument(doc, expectedDocument);
            var db = doc.Database;
            using var tr = db.TransactionManager.StartTransaction();
            var previousConfig = ReadConfig(db, tr, groupId);
            if (previousConfig == null)
                throw new ApiException(404, $"Aucun groupe de libellés n'existe pour « {blockName} ».");

            var config = ParseConfig(body, blockName, previousConfig);
            int updated = 0;
            int orphaned = 0;
            foreach (var label in ReadGroupLabels(db, tr, groupId))
            {
                if (!CadHelpers.TryResolveHandle(db, label.Link.SourceHandle, out var sourceId)
                    || tr.GetObject(sourceId, OpenMode.ForRead) is not BlockReference source)
                {
                    orphaned++;
                    continue;
                }

                label.Entity.UpgradeOpen();
                ApplyLabel(label.Entity, source, config, label.Link.Sequence);
                SetLabelLink(label.Entity, groupId, label.Link.SourceHandle, label.Link.Sequence);
                updated++;
            }

            WriteConfig(db, tr, groupId, config);
            tr.Commit();
            doc.Editor.Regen();

            return new { success = true, groupId, updated, orphaned, config = ToClientConfig(config) };
        });
    }

    public Task<object> DeleteGroupAsync(JsonElement body)
    {
        var blockName = RequireBlockName(body);
        var expectedDocument = CadHelpers.GetString(body, "expectedDocument").Trim();
        var groupId = GetGroupId(blockName);

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            EnsureExpectedDocument(doc, expectedDocument);
            var db = doc.Database;
            using var tr = db.TransactionManager.StartTransaction();
            int removed = 0;
            var sourceHandles = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var label in ReadGroupLabels(db, tr, groupId))
            {
                sourceHandles.Add(label.Link.SourceHandle);
                label.Entity.UpgradeOpen();
                label.Entity.Erase();
                removed++;
            }
            ClearConfig(db, tr, groupId);
            tr.Commit();
            RemoveTrackedSourceHandles(db, sourceHandles);
            doc.Editor.Regen();
            return new { success = true, groupId, removed };
        });
    }

    private static string RequireBlockName(JsonElement body)
    {
        var blockName = CadHelpers.GetString(body, "blockName").Trim();
        if (string.IsNullOrWhiteSpace(blockName))
            throw new ApiException(400, "Sélectionnez un type de bloc.");
        return blockName;
    }

    private void OnDocumentCreated(object? sender, DocumentCollectionEventArgs e)
    {
        if (e.Document != null)
            AttachDatabase(e.Document.Database);
    }

    private void OnDocumentActivated(object? sender, DocumentCollectionEventArgs e)
    {
        if (e.Document != null)
            AttachDatabase(e.Document.Database);
    }

    private void AttachDatabase(Database db)
    {
        if (db == null)
            return;
        var key = db.UnmanagedObject;
        lock (_followLock)
        {
            if (_hookedDatabases.Add(key))
            {
                _databases[key] = new WeakReference<Database>(db);
                db.ObjectModified += OnDatabaseObjectModified;
                db.ObjectErased += OnDatabaseObjectErased;
            }
            if (_trackedSources.ContainsKey(key))
                return;
        }

        try
        {
            RefreshTrackedSourceHandles(db);
        }
        catch (System.Exception ex)
        {
            ReportFollowError(null, $"Impossible de charger les liens de libellés : {ex.Message}");
        }
    }

    private void OnDatabaseObjectModified(object sender, ObjectEventArgs e) =>
        QueueFollowUpdate(sender as Database, e.DBObject);

    private void OnDatabaseObjectErased(object sender, ObjectErasedEventArgs e)
    {
        if (sender is not Database db)
            return;
        if (e.DBObject is MText label && ReadLabelLink(label) is { } link)
        {
            UpdateTrackedLabelHandle(db, link.SourceHandle, label.Handle.ToString(), e.Erased);
            return;
        }
        QueueFollowUpdate(db, e.DBObject);
    }

    private void QueueFollowUpdate(Database? db, DBObject? changedObject)
    {
        if (db == null || changedObject is not BlockReference reference)
            return;
        var databaseKey = db.UnmanagedObject;
        var handle = reference.Handle.ToString();
        lock (_followLock)
        {
            if (!_trackedSources.TryGetValue(databaseKey, out var tracked)
                || !tracked.Contains(handle))
                return;
            if (!_pendingSources.TryGetValue(databaseKey, out var pending))
            {
                pending = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                _pendingSources[databaseKey] = pending;
            }
            pending.Add(handle);
            _followDueTicks[databaseKey] = Environment.TickCount64 + 120;
        }
    }

    private void OnApplicationIdle(object? sender, EventArgs e)
    {
        if (_runtime.IsBusyOrSaving)
            return;

        List<(IntPtr databaseKey, string[] sourceHandles)> ready;
        lock (_followLock)
        {
            if (_followUpdateRunning)
                return;
            var now = Environment.TickCount64;
            ready = _pendingSources
                .Where(entry => _followDueTicks.TryGetValue(entry.Key, out var due) && due <= now)
                .Select(entry => (databaseKey: entry.Key, sourceHandles: entry.Value.ToArray()))
                .ToList();
            foreach (var item in ready)
            {
                _pendingSources.Remove(item.databaseKey);
                _followDueTicks.Remove(item.databaseKey);
            }
            if (ready.Count == 0)
                return;
            _followUpdateRunning = true;
        }

        try
        {
            foreach (var item in ready)
                ProcessFollowUpdate(item.databaseKey, item.sourceHandles);
        }
        finally
        {
            lock (_followLock)
                _followUpdateRunning = false;
        }
    }

    private void ProcessFollowUpdate(IntPtr databaseKey, string[] sourceHandles)
    {
        Database? db = null;
        lock (_followLock)
        {
            if (_databases.TryGetValue(databaseKey, out var weakDatabase))
                weakDatabase.TryGetTarget(out db);
        }
        if (db == null)
            return;

        Document? document = null;
        foreach (Document candidate in AcadApp.DocumentManager)
        {
            if (candidate.Database.UnmanagedObject == databaseKey)
            {
                document = candidate;
                break;
            }
        }
        if (document == null)
            return;

        try
        {
            int orphaned = 0;
            Dictionary<string, string[]> labelsBySource;
            lock (_followLock)
            {
                labelsBySource = sourceHandles
                    .Where(handle => _labelsBySource.TryGetValue(databaseKey, out var map) && map.ContainsKey(handle))
                    .ToDictionary(
                        handle => handle,
                        handle => _labelsBySource[databaseKey][handle].ToArray(),
                        StringComparer.OrdinalIgnoreCase);
            }
            using (document.LockDocument())
            using (var tr = db.TransactionManager.StartTransaction())
            {
                var modifiedSources = new HashSet<string>(sourceHandles, StringComparer.OrdinalIgnoreCase);
                var references = new Dictionary<string, BlockReference>(StringComparer.OrdinalIgnoreCase);
                foreach (var sourceHandle in sourceHandles)
                {
                    if (CadHelpers.TryResolveHandle(db, sourceHandle, out var sourceId)
                        && tr.GetObject(sourceId, OpenMode.ForRead) is BlockReference source)
                        references[sourceHandle] = source;
                }

                var configs = new Dictionary<string, LabelConfig?>(StringComparer.OrdinalIgnoreCase);
                var keptSources = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach (var sourceHandle in sourceHandles)
                {
                    if (!labelsBySource.TryGetValue(sourceHandle, out var labelHandles))
                        continue;
                    foreach (var labelHandle in labelHandles)
                    {
                        if (!CadHelpers.TryResolveHandle(db, labelHandle, out var labelId)
                            || tr.GetObject(labelId, OpenMode.ForRead) is not MText label)
                            continue;
                        var link = ReadLabelLink(label);
                        if (link == null || !link.SourceHandle.Equals(sourceHandle, StringComparison.OrdinalIgnoreCase))
                            continue;

                        if (!configs.TryGetValue(link.GroupId, out var config))
                        {
                            config = ReadConfig(db, tr, link.GroupId);
                            configs[link.GroupId] = config;
                        }
                        if (config == null)
                        {
                            keptSources.Add(sourceHandle);
                            continue;
                        }
                        if (!references.TryGetValue(sourceHandle, out var source))
                        {
                            keptSources.Add(sourceHandle);
                            orphaned++;
                            continue;
                        }

                        label.UpgradeOpen();
                        ApplyLabel(label, source, config, link.Sequence);
                        SetLabelLink(label, link.GroupId, sourceHandle, link.Sequence);
                        keptSources.Add(sourceHandle);
                    }
                }

                tr.Commit();
                lock (_followLock)
                {
                    if (_trackedSources.TryGetValue(databaseKey, out var tracked))
                        tracked.ExceptWith(modifiedSources);
                    else
                        tracked = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                    tracked.UnionWith(keptSources);
                    _trackedSources[databaseKey] = tracked;
                }
            }
            document.Editor.Regen();
            if (orphaned > 0)
                ReportFollowNotice(document, $"{orphaned} libellé(s) sans insertion source ont été conservés pour permettre UNDO; utilisez Synchroniser pour les nettoyer.");
            else if (sourceHandles.Length > 0)
                ReportFollowNotice(document, $"{sourceHandles.Length} insertion(s) suivie(s) modifiée(s); les libellés correspondants ont été synchronisés.");
        }
        catch (System.Exception ex)
        {
            ReportFollowError(document, $"Échec de la mise à jour des libellés liés : {ex.Message}");
        }
    }

    private void RefreshTrackedSourceHandles(Database db)
    {
        var handles = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var labelsBySource = new Dictionary<string, HashSet<string>>(StringComparer.OrdinalIgnoreCase);
        using var tr = db.TransactionManager.StartTransaction();
        foreach (var layoutId in CadHelpers.GetAllLayoutBlockIds(db, tr))
        {
            var layout = (BlockTableRecord)tr.GetObject(layoutId, OpenMode.ForRead);
            foreach (ObjectId entityId in layout)
            {
                if (tr.GetObject(entityId, OpenMode.ForRead) is MText label
                    && ReadLabelLink(label) is { } link)
                {
                    handles.Add(link.SourceHandle);
                    if (!labelsBySource.TryGetValue(link.SourceHandle, out var labelHandles))
                    {
                        labelHandles = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                        labelsBySource[link.SourceHandle] = labelHandles;
                    }
                    labelHandles.Add(label.Handle.ToString());
                }
            }
        }
        tr.Commit();
        lock (_followLock)
        {
            _trackedSources[db.UnmanagedObject] = handles;
            _labelsBySource[db.UnmanagedObject] = labelsBySource;
        }
    }

    private void ReplaceTrackedSourceLabels(
        Database db,
        Dictionary<string, HashSet<string>> labelsBySource,
        IEnumerable<string> staleSources)
    {
        lock (_followLock)
        {
            if (!_trackedSources.TryGetValue(db.UnmanagedObject, out var tracked))
            {
                tracked = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                _trackedSources[db.UnmanagedObject] = tracked;
            }
            if (!_labelsBySource.TryGetValue(db.UnmanagedObject, out var labelMap))
            {
                labelMap = new Dictionary<string, HashSet<string>>(StringComparer.OrdinalIgnoreCase);
                _labelsBySource[db.UnmanagedObject] = labelMap;
            }
            foreach (var sourceHandle in staleSources)
            {
                tracked.Remove(sourceHandle);
                labelMap.Remove(sourceHandle);
            }
            foreach (var pair in labelsBySource)
            {
                tracked.Add(pair.Key);
                labelMap[pair.Key] = pair.Value;
            }
        }
    }

    private void RemoveTrackedSourceHandles(Database db, IEnumerable<string> handles)
    {
        lock (_followLock)
        {
            if (_trackedSources.TryGetValue(db.UnmanagedObject, out var tracked))
                tracked.ExceptWith(handles);
            if (_labelsBySource.TryGetValue(db.UnmanagedObject, out var labelMap))
            {
                foreach (var handle in handles)
                    labelMap.Remove(handle);
            }
        }
    }

    private void UpdateTrackedLabelHandle(Database db, string sourceHandle, string labelHandle, bool erased)
    {
        lock (_followLock)
        {
            var databaseKey = db.UnmanagedObject;
            if (!_labelsBySource.TryGetValue(databaseKey, out var labelMap))
            {
                labelMap = new Dictionary<string, HashSet<string>>(StringComparer.OrdinalIgnoreCase);
                _labelsBySource[databaseKey] = labelMap;
            }
            if (!labelMap.TryGetValue(sourceHandle, out var labelHandles))
            {
                labelHandles = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                labelMap[sourceHandle] = labelHandles;
            }
            if (erased)
            {
                labelHandles.Remove(labelHandle);
                if (labelHandles.Count == 0)
                {
                    labelMap.Remove(sourceHandle);
                    if (_trackedSources.TryGetValue(databaseKey, out var tracked))
                        tracked.Remove(sourceHandle);
                }
            }
            else
            {
                labelHandles.Add(labelHandle);
                if (!_trackedSources.TryGetValue(databaseKey, out var tracked))
                {
                    tracked = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                    _trackedSources[databaseKey] = tracked;
                }
                tracked.Add(sourceHandle);
            }
        }
    }

    private static void ReportFollowError(Document? document, string message)
    {
        try
        {
            document?.Editor.WriteMessage($"\n[KJL Pro] {message}");
        }
        catch (System.Exception ex)
        {
            System.Diagnostics.Debug.WriteLine($"[KJL Pro] {message} ({ex.Message})");
        }
    }

    private static void ReportFollowNotice(Document document, string message)
    {
        try
        {
            document.Editor.WriteMessage($"\n[KJL Pro] {message}");
        }
        catch (System.Exception ex)
        {
            System.Diagnostics.Debug.WriteLine($"[KJL Pro] {message} ({ex.Message})");
        }
    }

    private static void EnsureExpectedDocument(Document doc, string expectedDocument)
    {
        if (string.IsNullOrWhiteSpace(expectedDocument))
            return;
        var actualPath = doc.Database.Filename;
        var hasExpectedPath = Path.IsPathRooted(expectedDocument)
            || expectedDocument.Contains(Path.DirectorySeparatorChar)
            || expectedDocument.Contains(Path.AltDirectorySeparatorChar);
        var matches = hasExpectedPath
            ? CadHelpers.NormalizePathKey(actualPath).Equals(
                CadHelpers.NormalizePathKey(expectedDocument), StringComparison.OrdinalIgnoreCase)
            : Path.GetFileName(doc.Name).Equals(
                Path.GetFileName(expectedDocument), StringComparison.OrdinalIgnoreCase);
        if (!matches)
        {
            throw new ApiException(409, "Le dessin actif a changé. Sélectionnez de nouveau le bloc cible.");
        }
    }

    private static string GetGroupId(string blockName)
    {
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(blockName.Trim().ToUpperInvariant()));
        return Convert.ToHexString(hash.AsSpan(0, 12));
    }

    private static LabelConfig ParseConfig(JsonElement body, string blockName, LabelConfig? previous)
    {
        var config = new LabelConfig(
            BlockName: blockName,
            Prefix: CadHelpers.GetString(body, "prefix", previous?.Prefix ?? ""),
            Suffix: CadHelpers.GetString(body, "suffix", previous?.Suffix ?? ""),
            Separator: CadHelpers.GetString(body, "separator", previous?.Separator ?? "_"),
            StartIndex: CadHelpers.GetInt(body, "startIndex", previous?.StartIndex ?? 1),
            Increment: CadHelpers.GetInt(body, "increment", previous?.Increment ?? 1),
            Padding: CadHelpers.GetInt(body, "padding", previous?.Padding ?? 2),
            IncludeBlockName: CadHelpers.GetBool(body, "includeBlockName", previous?.IncludeBlockName ?? true),
            BaseHeight: CadHelpers.GetDouble(body, "baseHeight", previous?.BaseHeight ?? 2.5),
            Scale: CadHelpers.GetDouble(body, "scale", previous?.Scale ?? 1.0),
            RotationDegrees: CadHelpers.GetDouble(body, "rotation", previous?.RotationDegrees ?? 0),
            OffsetX: CadHelpers.GetDouble(body, "offsetX", previous?.OffsetX ?? 10),
            OffsetY: CadHelpers.GetDouble(body, "offsetY", previous?.OffsetY ?? 0),
            OffsetZ: CadHelpers.GetDouble(body, "offsetZ", previous?.OffsetZ ?? 0),
            FollowBlockRotation: CadHelpers.GetBool(body, "followBlockRotation", previous?.FollowBlockRotation ?? true)
        );

        if (config.Prefix.Length > 80 || config.Suffix.Length > 80 || config.Separator.Length > 16)
            throw new ApiException(400, "Le préfixe, suffixe ou séparateur est trop long.");
        if (config.StartIndex < 0 || config.Increment < 1 || config.Padding is < 1 or > 8)
            throw new ApiException(400, "Vérifiez l'index de départ, l'incrément et le remplissage numérique.");
        if (!double.IsFinite(config.BaseHeight) || config.BaseHeight is < 0.01 or > 10000
            || !double.IsFinite(config.Scale) || config.Scale is < 0.01 or > 100
            || !double.IsFinite(config.RotationDegrees)
            || !double.IsFinite(config.OffsetX) || !double.IsFinite(config.OffsetY) || !double.IsFinite(config.OffsetZ))
        {
            throw new ApiException(400, "Les paramètres de taille, rotation ou position sont invalides.");
        }
        if (config.BaseHeight * config.Scale > 10000)
            throw new ApiException(400, "La hauteur finale du libellé dépasse la limite autorisée.");

        return config;
    }

    private static object ToClientConfig(LabelConfig config) => new
    {
        blockName = config.BlockName,
        prefix = config.Prefix,
        suffix = config.Suffix,
        separator = config.Separator,
        startIndex = config.StartIndex,
        increment = config.Increment,
        padding = config.Padding,
        includeBlockName = config.IncludeBlockName,
        baseHeight = config.BaseHeight,
        scale = config.Scale,
        rotation = config.RotationDegrees,
        offsetX = config.OffsetX,
        offsetY = config.OffsetY,
        offsetZ = config.OffsetZ,
        followBlockRotation = config.FollowBlockRotation
    };

    private static void ApplyLabel(MText label, BlockReference source, LabelConfig config, int sequence)
    {
        label.Contents = EscapeMText(FormatLabel(config, sequence));
        label.TextHeight = config.BaseHeight * config.Scale;
        label.Location = GetLabelPosition(source, config);
        label.Rotation = (config.FollowBlockRotation ? source.Rotation : 0) + config.RotationDegrees * Math.PI / 180.0;
        label.Attachment = AttachmentPoint.MiddleLeft;
        label.Width = 0;
    }

    private static Point3d GetLabelPosition(BlockReference source, LabelConfig config)
    {
        var localOffset = new Vector3d(config.OffsetX, config.OffsetY, config.OffsetZ);
        return source.Position + localOffset.TransformBy(source.BlockTransform);
    }

    private static string FormatLabel(LabelConfig config, int sequence)
    {
        var number = sequence.ToString($"D{config.Padding}", CultureInfo.InvariantCulture);
        var blockName = config.IncludeBlockName ? $"{config.Separator}{config.BlockName}" : "";
        return $"{config.Prefix}{number}{blockName}{config.Suffix}";
    }

    private static string EscapeMText(string value) =>
        value.Replace("\\", "\\\\", StringComparison.Ordinal)
            .Replace("{", "\\{", StringComparison.Ordinal)
            .Replace("}", "\\}", StringComparison.Ordinal);

    private static (List<TargetReference> references, int skippedXrefs, int skippedHiddenLayers) FindTargets(
        Database db,
        Transaction tr,
        string blockName)
    {
        var references = new List<TargetReference>();
        int skippedXrefs = 0;
        int skippedHiddenLayers = 0;
        foreach (var layoutId in CadHelpers.GetAllLayoutBlockIds(db, tr))
        {
            var layout = (BlockTableRecord)tr.GetObject(layoutId, OpenMode.ForRead);
            var layoutName = layout.Name;
            foreach (ObjectId entityId in layout)
            {
                if (tr.GetObject(entityId, OpenMode.ForRead) is not BlockReference blockReference)
                    continue;
                var effectiveName = CadHelpers.GetEffectiveBlockName(blockReference, tr, out _);
                if (!effectiveName.Equals(blockName, StringComparison.OrdinalIgnoreCase))
                    continue;

                if (!blockReference.BlockTableRecord.IsNull
                    && tr.GetObject(blockReference.BlockTableRecord, OpenMode.ForRead) is BlockTableRecord definition
                    && definition.IsFromExternalReference)
                {
                    skippedXrefs++;
                    continue;
                }

                if (tr.GetObject(blockReference.LayerId, OpenMode.ForRead) is LayerTableRecord sourceLayer
                    && (sourceLayer.IsOff || sourceLayer.IsFrozen))
                {
                    skippedHiddenLayers++;
                    continue;
                }

                references.Add(new TargetReference(blockReference, layout, layoutName));
            }
        }
        return (references, skippedXrefs, skippedHiddenLayers);
    }

    private static List<LabelEntity> ReadGroupLabels(Database db, Transaction tr, string groupId)
    {
        var labels = new List<LabelEntity>();
        foreach (var layoutId in CadHelpers.GetAllLayoutBlockIds(db, tr))
        {
            var layout = (BlockTableRecord)tr.GetObject(layoutId, OpenMode.ForRead);
            foreach (ObjectId entityId in layout)
            {
                if (tr.GetObject(entityId, OpenMode.ForRead) is not MText text)
                    continue;
                var link = ReadLabelLink(text);
                if (link != null && link.GroupId.Equals(groupId, StringComparison.OrdinalIgnoreCase))
                    labels.Add(new LabelEntity(text, link));
            }
        }
        return labels;
    }

    private static LabelLink? ReadLabelLink(DBObject entity)
    {
        using var buffer = entity.GetXDataForApplication(RegAppName);
        var values = buffer?.AsArray();
        if (values == null || values.Length < 4)
            return null;

        var groupId = Convert.ToString(values[1].Value, CultureInfo.InvariantCulture) ?? "";
        var sourceHandle = Convert.ToString(values[2].Value, CultureInfo.InvariantCulture) ?? "";
        if (!int.TryParse(Convert.ToString(values[3].Value, CultureInfo.InvariantCulture), out int sequence))
            return null;
        return string.IsNullOrWhiteSpace(groupId) || string.IsNullOrWhiteSpace(sourceHandle)
            ? null
            : new LabelLink(groupId, sourceHandle, sequence);
    }

    private static void SetLabelLink(MText label, string groupId, string sourceHandle, int sequence)
    {
        using var data = new ResultBuffer(
            new TypedValue((int)DxfCode.ExtendedDataRegAppName, RegAppName),
            new TypedValue((int)DxfCode.ExtendedDataAsciiString, groupId),
            new TypedValue((int)DxfCode.ExtendedDataAsciiString, sourceHandle),
            new TypedValue((int)DxfCode.ExtendedDataInteger32, sequence)
        );
        label.XData = data;
    }

    private static void EnsureRegApp(Database db, Transaction tr)
    {
        var table = (RegAppTable)tr.GetObject(db.RegAppTableId, OpenMode.ForRead);
        if (table.Has(RegAppName))
            return;
        table.UpgradeOpen();
        var record = new RegAppTableRecord { Name = RegAppName };
        table.Add(record);
        tr.AddNewlyCreatedDBObject(record, true);
    }

    private static ObjectId EnsureLabelLayer(Database db, Transaction tr)
    {
        var table = (LayerTable)tr.GetObject(db.LayerTableId, OpenMode.ForRead);
        if (!table.Has(LayerName))
        {
            table.UpgradeOpen();
            var created = new LayerTableRecord { Name = LayerName, IsPlottable = true };
            var createdId = table.Add(created);
            tr.AddNewlyCreatedDBObject(created, true);
            return createdId;
        }

        var layer = (LayerTableRecord)tr.GetObject(table[LayerName], OpenMode.ForRead);
        if (layer.IsLocked || layer.IsFrozen || layer.IsOff)
            throw new ApiException(409, $"Le calque géré « {LayerName} » est verrouillé, gelé ou éteint.");
        if (!layer.IsPlottable)
        {
            layer.UpgradeOpen();
            layer.IsPlottable = true;
        }
        return layer.ObjectId;
    }

    private static LabelConfig? ReadConfig(Database db, Transaction tr, string groupId)
    {
        var nod = (DBDictionary)tr.GetObject(db.NamedObjectsDictionaryId, OpenMode.ForRead);
        if (!nod.Contains(DictionaryName))
            return null;
        var groups = (DBDictionary)tr.GetObject(nod.GetAt(DictionaryName), OpenMode.ForRead);
        if (!groups.Contains(groupId))
            return null;
        var record = (Xrecord)tr.GetObject(groups.GetAt(groupId), OpenMode.ForRead);
        using var data = record.Data;
        var value = data?.AsArray();
        if (value == null || value.Length == 0)
            return null;
        var json = Convert.ToString(value[0].Value, CultureInfo.InvariantCulture);
        return string.IsNullOrWhiteSpace(json) ? null : JsonSerializer.Deserialize<LabelConfig>(json, ConfigJsonOptions);
    }

    private static void WriteConfig(Database db, Transaction tr, string groupId, LabelConfig config)
    {
        var nod = (DBDictionary)tr.GetObject(db.NamedObjectsDictionaryId, OpenMode.ForRead);
        DBDictionary groups;
        if (nod.Contains(DictionaryName))
        {
            groups = (DBDictionary)tr.GetObject(nod.GetAt(DictionaryName), OpenMode.ForWrite);
        }
        else
        {
            nod.UpgradeOpen();
            groups = new DBDictionary();
            nod.SetAt(DictionaryName, groups);
            tr.AddNewlyCreatedDBObject(groups, true);
        }

        Xrecord record;
        if (groups.Contains(groupId))
        {
            record = (Xrecord)tr.GetObject(groups.GetAt(groupId), OpenMode.ForWrite);
        }
        else
        {
            record = new Xrecord();
            groups.SetAt(groupId, record);
            tr.AddNewlyCreatedDBObject(record, true);
        }
        using var data = new ResultBuffer(new TypedValue((int)DxfCode.Text, JsonSerializer.Serialize(config)));
        record.Data = data;
    }

    private static void ClearConfig(Database db, Transaction tr, string groupId)
    {
        var nod = (DBDictionary)tr.GetObject(db.NamedObjectsDictionaryId, OpenMode.ForRead);
        if (!nod.Contains(DictionaryName))
            return;
        var groups = (DBDictionary)tr.GetObject(nod.GetAt(DictionaryName), OpenMode.ForWrite);
        if (!groups.Contains(groupId))
            return;
        var record = (Xrecord)tr.GetObject(groups.GetAt(groupId), OpenMode.ForWrite);
        using var data = new ResultBuffer(new TypedValue((int)DxfCode.Text, ""));
        record.Data = data;
    }

    private sealed record LabelConfig(
        string BlockName,
        string Prefix,
        string Suffix,
        string Separator,
        int StartIndex,
        int Increment,
        int Padding,
        bool IncludeBlockName,
        double BaseHeight,
        double Scale,
        double RotationDegrees,
        double OffsetX,
        double OffsetY,
        double OffsetZ,
        bool FollowBlockRotation);

    private sealed record LabelLink(string GroupId, string SourceHandle, int Sequence);
    private sealed record LabelEntity(MText Entity, LabelLink Link);
    private sealed record TargetReference(BlockReference reference, BlockTableRecord layout, string layoutName);
}
