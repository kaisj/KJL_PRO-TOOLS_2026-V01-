import { getErrorMessage } from '../../utils/errors';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search, Grid, List as ListIcon, Star, Folder,
  ChevronRight, HardDrive, Box, AlertTriangle,
  Trash2, ShieldCheck, Tag, Fingerprint, Database,
  FileCode, RefreshCw, Plus, CheckCircle2, Bookmark,
  GitMerge, FolderPlus, Check, X, FileText, Monitor, Eye,
  FileSpreadsheet, FileType, FileArchive, FolderOpen,
  GitBranch, Wand2, ShieldAlert, ExternalLink, HardDriveUpload,
  Pencil, FolderSearch, ArrowUp, AlertCircle
} from 'lucide-react';
import {
  CADService,
  LibraryFolderEntry,
  BrowseFsResponse,
} from '../../bridge';
import AssetVisualizer from './AssetVisualizer';
import DocumentVisualizer from './DocumentVisualizer';
import BlockThumbnail from '../BlockThumbnail';
import { useToast } from '../ToastContext';
import { matchesWildcard, matchesAnyWildcard } from '../../utils/wildcardMatch';
import { asRecord, normalizeAssets, normalizeBrowseFsResponse, normalizeCollections, responseArray } from '../../utils/libraryResponse';

interface Asset {
  id: string;
  name: string;
  path: string;
  fullPath?: string;
  relativePath?: string;
  storageKey?: string;
  libraryId?: string;
  libraryName?: string;
  tags?: string[];
  attributes: Record<string, string>;
  isFolder?: boolean;
  extension?: string;
  category?: string;
  mainCategory?: string;
  size?: string;
  modified?: string;
  isFavorite?: boolean;
  relativeDir?: string;
  hash?: string;
}

interface AuditItem {
  name: string;
  status?: string;
  current_version?: string;
  library_version?: string;
  count?: number | string;
}

interface DuplicateGroup {
  hash: string;
  items: Asset[];
}

interface TrashItem {
  id: string;
  name: string;
  path: string;
  trash_path: string;
  deleted_at: string;
  size: string;
  extension: string;
}

interface ConfirmDialogState {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<void>;
}

const normalizeComparePath = (p?: string) => (p || '').replace(/\\/g, '/').toLowerCase();

const LibraryView: React.FC<{ isDarkMode: boolean }> = ({ isDarkMode }) => {
  const { addToast } = useToast();

  // Navigation & Tabs
  const [activeTab, setActiveTab] = useState<'library' | 'local' | 'history' | 'duplicates' | 'trash'>('library');
  const [loading, setLoadingState] = useState(false);
  const loadingCountRef = useRef(0);
  const beginLoading = () => {
    loadingCountRef.current += 1;
    setLoadingState(true);
  };
  const endLoading = () => {
    loadingCountRef.current = Math.max(0, loadingCountRef.current - 1);
    if (loadingCountRef.current === 0) setLoadingState(false);
  };
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('table');

  // Persistent Saved PC Library Folders
  const [libraries, setLibraries] = useState<LibraryFolderEntry[]>([]);
  const [activeLibrary, setActiveLibrary] = useState<LibraryFolderEntry | null>(null);
  const [foldersInitialized, setFoldersInitialized] = useState(false);

  // Library CAD list
  const [assets, setAssets] = useState<Asset[]>([]);
  const [selectedAsset, setSelectedAsset] = useState<Asset | null>(null);

  // Dynamic Virtual Collections State
  const [virtualCollections, setVirtualCollections] = useState<Record<string, string[]>>({});
  const [activeCollectionName, setActiveCollectionName] = useState<string | null>(null);

  // Local Explorer lists
  const [localPath, setLocalPath] = useState('');
  const [localItems, setLocalItems] = useState<Asset[]>([]);
  const [localError, setLocalError] = useState<string | null>(null);
  const [selectedLocalAsset, setSelectedLocalAsset] = useState<Asset | null>(null);
  const [recursive, setRecursive] = useState(true);
  const [localCategoryFilter, setLocalCategoryFilter] = useState<string>('ALL');

  // Multi-selection for Mass Actions
  const [selectedLocalIds, setSelectedLocalIds] = useState<string[]>([]);

  // Duplicate Groups state
  const [duplicateGroups, setDuplicateGroups] = useState<DuplicateGroup[]>([]);
  const [selectedDuplicateHash, setSelectedDuplicateHash] = useState<string | null>(null);
  const [duplicateAlgo, setDuplicateAlgo] = useState<'sha256' | 'md5'>('sha256');
  const [duplicatesError, setDuplicatesError] = useState<string | null>(null);

  // Smart Trash list
  const [trashItems, setTrashItems] = useState<TrashItem[]>([]);
  const [selectedTrashIds, setSelectedTrashIds] = useState<string[]>([]);

  // Version Control & Audits
  const [auditItems, setAuditItems] = useState<AuditItem[]>([]);

  // Batch action popover inputs
  const [batchTagsInput, setBatchTagsInput] = useState('');
  const [batchCollAssign, setBatchCollAssign] = useState('');
  const [visualizingFile, setVisualizingFile] = useState<Asset | null>(null);

  // Folder Picker / Relocate Modal State
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [folderModalMode, setFolderModalMode] = useState<'add' | 'edit'>('add');
  const [editingLibrary, setEditingLibrary] = useState<LibraryFolderEntry | null>(null);
  const [modalPathInput, setModalPathInput] = useState('');
  const [modalNameInput, setModalNameInput] = useState('');
  const [modalSaving, setModalSaving] = useState(false);
  const [modalPickingNative, setModalPickingNative] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [fsBrowser, setFsBrowser] = useState<BrowseFsResponse | null>(null);
  const [fsLoading, setFsLoading] = useState(false);
  const [fsError, setFsError] = useState<string | null>(null);

  // Clean inline modals (replaces window.prompt / window.confirm)
  const [collectionModalOpen, setCollectionModalOpen] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [tagModalAsset, setTagModalAsset] = useState<Asset | null>(null);
  const [newSingleTag, setNewSingleTag] = useState('');
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);

  // Load saved library folder configuration on mount
  const loadLibraryFolders = async (syncLocalPath: boolean = false) => {
    try {
      const state = await CADService.getLibraryFolders();
      setLibraries(Array.isArray(state.libraries) ? state.libraries : []);
      setActiveLibrary(state.activeLibrary || null);
      if (state.activeLibrary?.path && (syncLocalPath || !localPath)) {
        setLocalPath(state.activeLibrary.path);
      }
      setFoldersInitialized(true);
      return state;
    } catch (e) {
      console.warn(e);
      setFoldersInitialized(true);
      addToast(`Impossible de charger la configuration des bibliothèques : ${getErrorMessage(e)}`, 'error');
      return null;
    }
  };

  useEffect(() => {
    loadLibraryFolders(true);
    fetchTrashItems();
  }, []);

  // 1. Fetch CAD Library Assets for active configured folder
  const fetchLibraryAssets = async (targetLib?: LibraryFolderEntry | null) => {
    const lib = targetLib !== undefined ? targetLib : activeLibrary;
    if (lib && !lib.exists) {
      setAssets([]);
      return;
    }
    beginLoading();
    try {
      const data = await CADService.getLibraryAssets(lib?.id);
      const list = Array.isArray(data)
        ? data
        : Array.isArray(data?.assets)
          ? data.assets
          : [];
      setAssets(list);
    } catch (e) {
      console.warn(e);
      addToast("Erreur lors de l'indexation des fichiers CAO de la bibliothèque.", 'error');
    } finally {
      endLoading();
    }
  };

  // 2. Fetch Local Explorer Contents
  const fetchLocalLibraryContents = async (overridePath?: string) => {
    const targetPath = overridePath ?? (localPath || activeLibrary?.path || '');
    beginLoading();
    setLocalError(null);
    try {
      const data = await CADService.getLocalLibraryContent(targetPath, recursive);
      const list = Array.isArray(data)
        ? data
        : Array.isArray(data?.content)
          ? data.content
          : [];
      setLocalItems(list);
    } catch (e) {
      console.warn(e);
      const msg = getErrorMessage(e) || `Échec de lecture du dossier "${targetPath}".`;
      setLocalItems([]);
      setLocalError(msg);
    } finally {
      endLoading();
    }
  };

  // 3. Fetch Audit Items
  const fetchAuditData = async () => {
    beginLoading();
    try {
      const data = await CADService.runVersionAudit();
      setAuditItems(Array.isArray(data) ? (data as AuditItem[]) : []);
    } catch (e) {
      console.warn(e);
    } finally {
      endLoading();
    }
  };

  // 4. Fetch Duplicates
  const fetchDuplicates = async (overridePath?: string) => {
    const targetPath = overridePath ?? (activeLibrary?.path || localPath || '');
    beginLoading();
    setDuplicatesError(null);
    try {
      const data = await CADService.getAllDuplicates(targetPath, duplicateAlgo);
      const groups: DuplicateGroup[] = Array.isArray(data) ? data : [];
      setDuplicateGroups(groups);
      if (groups.length > 0) {
        setSelectedDuplicateHash(groups[0].hash);
      } else {
        setSelectedDuplicateHash(null);
      }
    } catch (e) {
      console.warn(e);
      setDuplicateGroups([]);
      setSelectedDuplicateHash(null);
      setDuplicatesError(getErrorMessage(e, "Erreur lors de l'analyse des doublons."));
    } finally {
      endLoading();
    }
  };

  // 5. Fetch Smart Trash
  const fetchTrashItems = async () => {
    beginLoading();
    try {
      const items = await CADService.getTrashItems();
      setTrashItems(Array.isArray(items) ? items : []);
    } catch (e) {
      console.warn(e);
    } finally {
      endLoading();
    }
  };

  // 6. Fetch Virtual Collections
  const fetchVirtualCollections = async () => {
    try {
      const colls = await CADService.getVirtualCollections();
      setVirtualCollections(normalizeCollections(colls));
    } catch (e) {
      console.warn(e);
    }
  };

  // Central Sync Loader
  const syncAllData = (libOverride?: LibraryFolderEntry | null, pathOverride?: string) => {
    fetchVirtualCollections();
    if (activeTab === 'library') {
      fetchLibraryAssets(libOverride);
    } else if (activeTab === 'local') {
      fetchLocalLibraryContents(pathOverride);
    } else if (activeTab === 'history') {
      fetchAuditData();
    } else if (activeTab === 'duplicates') {
      fetchDuplicates(pathOverride);
    } else if (activeTab === 'trash') {
      fetchTrashItems();
    }
    setSelectedAsset(null);
    setSelectedLocalAsset(null);
    setSelectedLocalIds([]);
    setSelectedTrashIds([]);
  };

  useEffect(() => {
    if (!foldersInitialized) return;
    syncAllData();
  }, [foldersInitialized, activeTab, localPath, recursive, duplicateAlgo, activeLibrary?.id, activeLibrary?.path, activeLibrary?.exists]);

  // Switch active saved library folder
  const handleSelectSavedLibrary = async (lib: LibraryFolderEntry) => {
    try {
      const state = await CADService.activateLibraryFolder(lib.id);
      setLibraries(Array.isArray(state.libraries) ? state.libraries : []);
      setActiveLibrary(state.activeLibrary || lib);
      setLocalPath(state.activeLibrary?.path || lib.path);
      setActiveCollectionName(null);
      if (state.activeLibrary && !state.activeLibrary.exists) {
        addToast(`Dossier introuvable : "${state.activeLibrary.path}". Vous pouvez modifier son chemin.`, 'error');
      }
    } catch (e) {
      addToast(`Impossible d'activer ce dossier : ${getErrorMessage(e)}`, 'error');
    }
  };

  const formatFolderApiError = (err: unknown, fallback: string) => {
    const msg = err instanceof Error ? err.message : String(err || fallback);
    if (msg.includes('HTTP 404') || msg.includes('Endpoint API inconnu')) {
      return `${msg} — Le serveur Python (main_interface.py) actif sur le port 5000 est une ancienne version en mémoire : arrêtez puis relancez "npm run dev" (Ctrl+C puis npm run dev).`;
    }
    return msg || fallback;
  };

  // Open Folder Browser / Relocate Modal
  const loadFsDirectory = async (pathToOpen: string) => {
    setFsLoading(true);
    setFsError(null);
    try {
      const res = await CADService.browseFileSystem(pathToOpen);
      setFsBrowser(res);
    } catch (e) {
      setFsError(formatFolderApiError(e, 'Impossible de lister ce dossier.'));
    } finally {
      setFsLoading(false);
    }
  };

  const openFolderModal = (mode: 'add' | 'edit', targetLib?: LibraryFolderEntry | null) => {
    setFolderModalMode(mode);
    setEditingLibrary(targetLib || null);
    const initialPath = mode === 'edit' && targetLib ? targetLib.path : (activeLibrary?.exists ? activeLibrary.path : '');
    setModalPathInput(initialPath);
    setModalNameInput(mode === 'edit' && targetLib ? targetLib.name : '');
    setModalError(null);
    setFsError(null);
    setFolderModalOpen(true);
    loadFsDirectory(mode === 'edit' && targetLib && !targetLib.exists ? '' : initialPath);
  };

  const handleNativePickFolder = async () => {
    setModalPickingNative(true);
    setModalError(null);
    try {
      const res = await CADService.pickLocalFolder(
        modalPathInput || activeLibrary?.path || '',
        folderModalMode === 'edit' ? 'Localiser le nouveau dossier bibliothèque' : 'Choisir un dossier bibliothèque sur ce PC'
      );
      if (res.headless) {
        setModalError(res.error || "La fenêtre système n'est pas disponible ici. Utilisez l'explorateur PC ci-dessous ou collez le chemin.");
        return;
      }
      if (!res.cancelled && res.path) {
        setModalPathInput(res.path);
        if (!modalNameInput.trim()) {
          const base = res.path.split(/[/\\]/).filter(Boolean).pop() || '';
          if (base) setModalNameInput(base);
        }
        loadFsDirectory(res.path);
      }
    } catch (e) {
      setModalError(formatFolderApiError(e, 'Erreur lors de la sélection du dossier.'));
    } finally {
      setModalPickingNative(false);
    }
  };

  const handleSaveFolderModal = async () => {
    const cleanPath = modalPathInput.trim();
    if (!cleanPath) {
      setModalError('Veuillez saisir ou sélectionner un chemin de dossier valide.');
      return;
    }
    setModalSaving(true);
    setModalError(null);
    try {
      if (folderModalMode === 'add') {
        const res = await CADService.addLibraryFolder(cleanPath, modalNameInput.trim() || undefined, true);
        setLibraries(Array.isArray(res.libraries) ? res.libraries : []);
        setActiveLibrary(res.activeLibrary || null);
        if (res.activeLibrary?.path) {
          setLocalPath(res.activeLibrary.path);
        }
        setFolderModalOpen(false);
        addToast(
          res.alreadyExists
            ? `Bibliothèque activée : "${res.activeLibrary?.name || cleanPath}".`
            : `Répertoire "${res.activeLibrary?.name || cleanPath}" ajouté et sauvegardé !`,
          'success'
        );
      } else if (editingLibrary) {
        const res = await CADService.updateLibraryFolder(editingLibrary.id, {
          path: cleanPath,
          name: modalNameInput.trim() || undefined,
        });
        setLibraries(Array.isArray(res.libraries) ? res.libraries : []);
        setActiveLibrary(res.activeLibrary || null);
        if (res.activeLibrary?.id === editingLibrary.id && res.activeLibrary.path) {
          setLocalPath(res.activeLibrary.path);
        }
        setFolderModalOpen(false);
        const migratedNote = res.remappedCount ? ` (${res.remappedCount} tag(s)/collection(s) migré(s))` : '';
        addToast(`Chemin mis à jour et sauvegardé${migratedNote}.`, 'success');
      }
    } catch (e) {
      setModalError(formatFolderApiError(e, 'Impossible de valider ce dossier.'));
    } finally {
      setModalSaving(false);
    }
  };

  const handleRequestRemoveLibrary = (lib: LibraryFolderEntry, e: React.MouseEvent) => {
    e.stopPropagation();
    if (libraries.length <= 1) {
      addToast('Au moins un répertoire bibliothèque doit rester configuré.', 'error');
      return;
    }
    setConfirmDialog({
      title: 'Retirer ce répertoire ?',
      message: `Retirer "${lib.name}" (${lib.path}) de la liste sauvegardée ? Aucun fichier ne sera supprimé de votre disque.`,
      confirmLabel: 'Retirer de la liste',
      onConfirm: async () => {
        const state = await CADService.removeLibraryFolder(lib.id);
        setLibraries(Array.isArray(state.libraries) ? state.libraries : []);
        setActiveLibrary(state.activeLibrary || null);
        if (state.activeLibrary?.path) {
          setLocalPath(state.activeLibrary.path);
        }
        addToast(`Répertoire "${lib.name}" retiré de la configuration.`, 'info');
      },
    });
  };

  // Process Inserting block to AutoCAD
  const handleInsertCADAsset = async (asset: Asset) => {
    beginLoading();
    try {
      const res = await CADService.insertCADBlock(asset.path);
      if (res.success) {
        addToast(`[Contrôle AutoCAD] Fichier inséré comme bloc '${res.blockName}' !`, 'success');
        try {
          await CADService.logInsertion(res.path || asset.path, res.blockName || asset.name);
        } catch (logErr) {
          console.warn('Historique insertion non enregistré.', logErr);
        }
      } else {
        addToast("Impossible d'insérer le bloc dans AutoCAD.", 'error');
      }
    } catch (e) {
      console.warn(e);
      addToast(`Insertion AutoCAD impossible : ${getErrorMessage(e)}`, 'error');
    } finally {
      endLoading();
    }
  };

  // Process opening with default OS Application
  const handleOpenFileNatively = async (asset: Asset) => {
    beginLoading();
    try {
      const res = await CADService.openFileDefault(asset.path);
      if (res.success) {
        addToast(`Ouverture système réussie pour '${asset.name}' !`, 'success');
      } else {
        addToast(`Erreur système : ${res.error || 'Fichier inaccessible'}`, 'error');
      }
    } catch (e) {
      console.warn(e);
      addToast(`Ouverture impossible : ${getErrorMessage(e)}`, 'error');
    } finally {
      endLoading();
    }
  };

  // Process block update inside drawing sessions
  const handleUpdateDrawingBlock = async (name: string) => {
    beginLoading();
    try {
      const res = await CADService.updateAsset(name);
      if (res.success) {
        addToast(`[AutoCAD] Tous les blocs '${name}' ont été rafraîchis à la version standard !`, 'success');
        await fetchAuditData();
      } else {
        addToast(`Mise à jour impossible : ${res.error || 'réponse inattendue du bridge AutoCAD'}`, 'error');
      }
    } catch (e) {
      console.warn(e);
      addToast(`Mise à jour impossible : ${getErrorMessage(e)}`, 'error');
    } finally {
      endLoading();
    }
  };

  // Virtual Collections triggers (modal-based, no prompt/confirm)
  const handleConfirmCreateCollection = async () => {
    const trimmed = newCollectionName.trim();
    if (!trimmed) return;
    try {
      const colls = await CADService.createVirtualCollection(trimmed);
      setVirtualCollections(normalizeCollections(colls));
      setNewCollectionName('');
      setCollectionModalOpen(false);
      addToast(`Collection virtuelle "${trimmed}" créée.`, 'success');
    } catch (e) {
      addToast(`Création impossible : ${getErrorMessage(e)}`, 'error');
    }
  };

  const handleDeleteCollection = (name: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setConfirmDialog({
      title: 'Supprimer la collection virtuelle ?',
      message: `Supprimer "${name}" ? Aucun fichier ne sera supprimé du disque.`,
      confirmLabel: 'Supprimer',
      danger: true,
      onConfirm: async () => {
        const colls = await CADService.deleteVirtualCollection(name);
        setVirtualCollections(normalizeCollections(colls));
        if (activeCollectionName === name) {
          setActiveCollectionName(null);
        }
        addToast(`Collection "${name}" supprimée.`, 'info');
      },
    });
  };

  // Smart Trash Actions (safe try/finally)
  const handleMoveToTrashSingle = (asset: Asset, e: React.MouseEvent) => {
    e.stopPropagation();
    setConfirmDialog({
      title: 'Mettre à la Corbeille KJL ?',
      message: `Déplacer "${asset.name}" vers la corbeille sécurisée (.kjl_trash) ? Vous pourrez le restaurer ultérieurement.`,
      confirmLabel: 'Mettre à la corbeille',
      danger: true,
      onConfirm: async () => {
        beginLoading();
        try {
          const res = await CADService.moveToTrash([asset.path]);
          if (res.success) {
            addToast(`"${asset.name}" déplacé dans la corbeille sécurisée.`, 'success');
            await fetchTrashItems();
            syncAllData();
          } else {
            addToast(res.errors?.[0] || 'Erreur lors de la suppression.', 'error');
          }
        } finally {
          endLoading();
        }
      },
    });
  };

  const handleEmptyTrash = () => {
    setConfirmDialog({
      title: 'Vider définitivement la corbeille ?',
      message: 'Cette action est irréversible et supprimera physiquement les fichiers de la corbeille.',
      confirmLabel: 'Vider définitivement',
      danger: true,
      onConfirm: async () => {
        beginLoading();
        try {
          const res = await CADService.emptyTrash();
          if (res && res.success === false) {
            addToast('Vidage définitivement impossible : erreur du serveur local.', 'error');
            return;
          }
          addToast('La corbeille a été vidée définitivement.', 'success');
          syncAllData();
        } catch (e) {
          addToast(`Vidage impossible : ${getErrorMessage(e)}`, 'error');
        } finally {
          endLoading();
        }
      },
    });
  };

  const handleRestoreSelectedTrash = async () => {
    if (selectedTrashIds.length === 0) return;
    beginLoading();
    try {
      const res = await CADService.restoreFromTrash(selectedTrashIds);
      if (res.success) {
        addToast(`${res.count} fichier(s) restauré(s) à leur emplacement d'origine.`, 'success');
        syncAllData();
      } else {
        addToast(res.errors?.[0] || 'Erreur de restauration.', 'error');
      }
    } catch (e) {
      addToast(`Restauration impossible : ${getErrorMessage(e)}`, 'error');
    } finally {
      endLoading();
    }
  };

  // Batch actions on local files
  const getSelectedFilesPaths = (): string[] => {
    return localItems.filter((item) => selectedLocalIds.includes(item.id)).map((item) => item.path);
  };

  const handleBatchAddTags = async () => {
    if (!batchTagsInput.trim() || selectedLocalIds.length === 0) return;
    const cleanTags = batchTagsInput.split(',').map((t) => t.trim()).filter(Boolean);
    if (cleanTags.length === 0) return;

    beginLoading();
    try {
      const paths = getSelectedFilesPaths();
      const res = await CADService.batchAddTags(paths, cleanTags);
      if (res.success) {
        addToast(`Tags ajoutés à ${paths.length} fichier(s).`, 'success');
        setBatchTagsInput('');
        setSelectedLocalIds([]);
        syncAllData();
      } else {
        addToast(res.error || "Erreur lors de l'attribution des tags.", 'error');
      }
    } catch (e) {
      addToast(`Erreur tags : ${getErrorMessage(e)}`, 'error');
    } finally {
      endLoading();
    }
  };

  const handleBatchAddToCollection = async () => {
    if (!batchCollAssign || selectedLocalIds.length === 0) return;
    beginLoading();
    try {
      const paths = getSelectedFilesPaths();
      const colls = await CADService.addToVirtualCollection(batchCollAssign, paths);
      setVirtualCollections(normalizeCollections(colls));
      addToast(`${paths.length} fichier(s) ajouté(s) à "${batchCollAssign}".`, 'success');
      setBatchCollAssign('');
      setSelectedLocalIds([]);
      syncAllData();
    } catch (e) {
      addToast(`Erreur collection : ${getErrorMessage(e)}`, 'error');
    } finally {
      endLoading();
    }
  };

  const handleBatchMoveToTrash = () => {
    if (selectedLocalIds.length === 0) return;
    setConfirmDialog({
      title: 'Déplacer vers la corbeille ?',
      message: `Déplacer les ${selectedLocalIds.length} fichier(s) sélectionné(s) vers .kjl_trash ?`,
      confirmLabel: 'Déplacer',
      danger: true,
      onConfirm: async () => {
        beginLoading();
        try {
          const paths = getSelectedFilesPaths();
          const res = await CADService.moveToTrash(paths);
          if (res.success) {
            addToast(`${res.count} fichier(s) transféré(s) à la Corbeille KJL.`, 'success');
            setSelectedLocalIds([]);
            await fetchTrashItems();
            syncAllData();
          } else {
            addToast(res.errors?.[0] || 'Erreur lors du déplacement global.', 'error');
          }
        } finally {
          endLoading();
        }
      },
    });
  };

  const handleConfirmSingleTag = async () => {
    if (!tagModalAsset || !newSingleTag.trim()) return;
    const tag = newSingleTag.trim();
    try {
      const res = await CADService.batchAddTags([tagModalAsset.path], [tag]);
      if (res.success) {
        addToast(`Tag #${tag} ajouté.`, 'success');
        setNewSingleTag('');
        setTagModalAsset(null);
        syncAllData();
      } else {
        addToast(res.error || "Impossible d'ajouter le tag.", 'error');
      }
    } catch (e) {
      addToast(`Erreur tag : ${getErrorMessage(e)}`, 'error');
    }
  };

  const toggleSelectAllLocal = () => {
    if (selectedLocalIds.length === filteredLocalAssets.length) {
      setSelectedLocalIds([]);
    } else {
      setSelectedLocalIds(filteredLocalAssets.map((item) => item.id));
    }
  };

  const toggleSelectLocalId = (id: string, e: React.SyntheticEvent) => {
    e.stopPropagation();
    if (selectedLocalIds.includes(id)) {
      setSelectedLocalIds(selectedLocalIds.filter((item) => item !== id));
    } else {
      setSelectedLocalIds([...selectedLocalIds, id]);
    }
  };

  const assetMatchesCollection = (asset: Asset, allowedPaths: string[]) => {
    const candidates = [asset.path, asset.fullPath, asset.relativePath, asset.storageKey]
      .map(normalizeComparePath)
      .filter(Boolean);
    return allowedPaths.some((ap) => {
      const normAp = normalizeComparePath(ap);
      return candidates.some((c) => c === normAp || c.endsWith('/' + normAp));
    });
  };

  // Filter Library CAD Assets
  const filteredLibraryAssets = useMemo(() => {
    let result = assets;
    if (activeCollectionName) {
      const allowedPaths = virtualCollections[activeCollectionName] || [];
      result = assets.filter((a) => assetMatchesCollection(a, allowedPaths));
    }
    return result.filter((a) => matchesWildcard(a.name, searchQuery));
  }, [assets, searchQuery, activeCollectionName, virtualCollections]);

  // Filter Local Assets
  const filteredLocalAssets = useMemo(() => {
    let result = localItems;

    if (activeCollectionName) {
      const allowedPaths = virtualCollections[activeCollectionName] || [];
      result = result.filter((item) => assetMatchesCollection(item, allowedPaths));
    }

    if (localCategoryFilter !== 'ALL') {
      result = result.filter((item) => {
        if (!item.extension) return false;
        const ext = item.extension.toLowerCase();
        if (localCategoryFilter === 'CAD') return ['.dwg', '.dxf', '.dwf'].includes(ext);
        if (localCategoryFilter === 'DOC') return ['.pdf', '.docx', '.doc', '.txt'].includes(ext);
        if (localCategoryFilter === 'TABLEUR') return ['.xlsx', '.xls', '.csv'].includes(ext);
        if (localCategoryFilter === 'ZIP') return ['.zip', '.rar', '.7z'].includes(ext);
        if (localCategoryFilter === 'IMAGE') return ['.png', '.jpg', '.jpeg', '.bmp'].includes(ext);
        return false;
      });
    }

    return result.filter((a) => matchesAnyWildcard([a.name, a.relativeDir], searchQuery));
  }, [localItems, searchQuery, localCategoryFilter, activeCollectionName, virtualCollections]);

  // Split selected group items for the duplicates view
  const activeDuplicateGroupItems = useMemo(() => {
    if (!selectedDuplicateHash) return [];
    const group = duplicateGroups.find((g) => g.hash === selectedDuplicateHash);
    return group ? group.items : [];
  }, [duplicateGroups, selectedDuplicateHash]);

  // Translate extensions to color themes and icons
  const getFileCategorySpecs = (asset: { extension?: string; isFolder?: boolean; category?: string }) => {
    if (asset.isFolder) {
      return {
        icon: <Folder className="text-amber-400 fill-amber-400/20" size={24} />,
        color: 'border-amber-500/20 bg-amber-500/5 text-amber-600 dark:text-amber-400',
        label: 'DOSSIER',
      };
    }

    const ext = asset.extension?.toLowerCase() || '';
    if (['.dwg', '.dxf', '.dwf'].includes(ext)) {
      return {
        icon: <Box className="text-emerald-500" size={24} />,
        color: 'border-emerald-500/20 bg-emerald-500/5 text-emerald-600 dark:text-emerald-400',
        label: 'CAO CAD',
      };
    }
    if (ext === '.pdf') {
      return {
        icon: <FileText className="text-rose-500" size={24} />,
        color: 'border-rose-500/20 bg-rose-500/5 text-rose-600 dark:text-rose-400',
        label: 'PDF DOCUMENT',
      };
    }
    if (['.docx', '.doc', '.txt'].includes(ext)) {
      return {
        icon: <FileType className="text-blue-500" size={24} />,
        color: 'border-blue-500/20 bg-blue-500/5 text-blue-600 dark:text-blue-400',
        label: 'TEXTE WRITER',
      };
    }
    if (['.xlsx', '.xls', '.csv'].includes(ext)) {
      return {
        icon: <FileSpreadsheet className="text-teal-500" size={24} />,
        color: 'border-teal-500/20 bg-teal-500/5 text-teal-600 dark:text-teal-400',
        label: 'TABLEUR EXCEL',
      };
    }
    if (['.zip', '.rar', '.7z'].includes(ext)) {
      return {
        icon: <FileArchive className="text-orange-500" size={24} />,
        color: 'border-orange-500/20 bg-orange-500/5 text-orange-600 dark:text-orange-400',
        label: 'ARCHIVE ZIP',
      };
    }
    if (['.png', '.jpg', '.jpeg', '.bmp'].includes(ext)) {
      return {
        icon: <Monitor className="text-indigo-500" size={24} />,
        color: 'border-indigo-500/20 bg-indigo-500/5 text-indigo-600 dark:text-indigo-400',
        label: 'ILLUSTRATION',
      };
    }

    return {
      icon: <FileCode className="text-slate-400" size={24} />,
      color: 'border-slate-500/10 bg-slate-500/5 text-slate-500 dark:text-slate-400',
      label: 'DOCUMENT',
    };
  };

  // Compute directory crumbs safely for Windows/UNC/POSIX paths
  const breadcrumbs = useMemo(() => {
    if (!localPath) return [];
    const normalized = localPath.replace(/\\/g, '/');
    const isUnc = normalized.startsWith('//');
    const isUnixRoot = !isUnc && normalized.startsWith('/');
    const parts = normalized.split('/').filter(Boolean);
    let cumulative = isUnc ? '//' : isUnixRoot ? '/' : '';
    return parts.map((part, idx) => {
      if (idx === 0) {
        if (/^[A-Za-z]:$/.test(part)) {
          cumulative = part + '/';
        } else {
          cumulative = cumulative + part;
        }
      } else {
        cumulative = (cumulative.endsWith('/') ? cumulative : cumulative + '/') + part;
      }
      return { name: part, path: cumulative };
    });
  }, [localPath]);

  return (
    <div className="flex h-full gap-6 animate-in fade-in duration-300">
      {/* 1. Left Sidebar: Navigator & Saved PC Libraries */}
      <div className="w-68 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden flex flex-col shadow-xl shrink-0">
        <div className="p-5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/20">
          <span className="text-[10px] font-black text-rose-500 dark:text-rose-400 uppercase tracking-widest block mb-1">PRO TOOL SYSTEM</span>
          <h2 className="text-xs font-black text-slate-800 dark:text-slate-100 uppercase tracking-wider">KJL Navigator v5.0</h2>
        </div>

        <div className="flex-1 p-4 space-y-1.5 overflow-y-auto custom-scrollbar">
          <button
            onClick={() => { setActiveTab('library'); setActiveCollectionName(null); }}
            className={`w-full flex items-center gap-3 p-3 rounded-2xl text-xs font-bold transition-all border ${activeTab === 'library' && !activeCollectionName ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20' : 'text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 border-transparent'}`}
          >
            <Database size={15} /> Bibliothèque CAO
          </button>

          <button
            onClick={() => { setActiveTab('local'); setActiveCollectionName(null); }}
            className={`w-full flex items-center gap-3 p-3 rounded-2xl text-xs font-bold transition-all border ${activeTab === 'local' && !activeCollectionName ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20' : 'text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 border-transparent'}`}
          >
            <HardDrive size={15} /> Expl. Dossier (PC)
          </button>

          <button
            onClick={() => { setActiveTab('history'); setActiveCollectionName(null); }}
            className={`w-full flex items-center gap-3 p-3 rounded-2xl text-xs font-bold transition-all border ${activeTab === 'history' ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20' : 'text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 border-transparent'}`}
          >
            <GitMerge size={15} /> Contrôle Version (Audit)
          </button>

          <button
            onClick={() => { setActiveTab('duplicates'); setActiveCollectionName(null); }}
            className={`w-full flex items-center gap-3 p-3 rounded-2xl text-xs font-bold transition-all border ${activeTab === 'duplicates' ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20' : 'text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 border-transparent'}`}
          >
            <Fingerprint size={15} className="text-rose-500" /> Doublons par Empreinte
          </button>

          <button
            onClick={() => { setActiveTab('trash'); setActiveCollectionName(null); }}
            className={`w-full flex items-center justify-between p-3 rounded-2xl text-xs font-bold transition-all border ${activeTab === 'trash' ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20' : 'text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 border-transparent'}`}
          >
            <div className="flex items-center gap-3">
              <Trash2 size={15} className="text-amber-500" /> <span>Corbeille Sécurisée</span>
            </div>
            {trashItems.length > 0 && (
              <span className="text-[9px] bg-amber-500/20 text-amber-600 dark:text-amber-400 px-1.5 py-0.5 rounded-full font-black">{trashItems.length}</span>
            )}
          </button>

          {/* Saved PC Library Folders */}
          <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center justify-between mb-2.5 px-2">
              <span className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest flex items-center gap-1">
                <FolderSearch size={10} className="text-emerald-500" /> Bibliothèques PC
              </span>
              <button
                onClick={() => openFolderModal('add')}
                className="text-emerald-500 hover:text-emerald-600 p-1 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                title="Ajouter un dossier du PC"
              >
                <Plus size={14} />
              </button>
            </div>

            <div className="space-y-1.5">
              {libraries.map((lib) => {
                const isActive = activeLibrary?.id === lib.id;
                return (
                  <div
                    key={lib.id}
                    onClick={() => handleSelectSavedLibrary(lib)}
                    title={lib.path}
                    className={`group w-full flex items-center justify-between p-2.5 rounded-xl text-xs cursor-pointer transition-all border ${
                      !lib.exists
                        ? isActive
                          ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30'
                          : 'bg-rose-500/5 text-rose-500 border-rose-500/15 hover:border-rose-500/30'
                        : isActive
                          ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 border-transparent'
                    }`}
                  >
                    <div className="min-w-0 flex-1 pr-1.5">
                      <div className="flex items-center gap-1.5">
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${lib.exists ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                        <span className="font-bold truncate text-[11px]">{lib.name}</span>
                      </div>
                      <span className="block text-[9px] font-mono text-slate-400 truncate pl-3">
                        {lib.exists ? lib.path : `Introuvable : ${lib.path}`}
                      </span>
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        onClick={(e) => { e.stopPropagation(); openFolderModal('edit', lib); }}
                        className="p-1 text-slate-400 hover:text-emerald-500 rounded transition"
                        title="Modifier le chemin / Renommer"
                      >
                        <Pencil size={11} />
                      </button>
                      {libraries.length > 1 && (
                        <button
                          onClick={(e) => handleRequestRemoveLibrary(lib, e)}
                          className="p-1 text-slate-400 hover:text-rose-500 rounded transition"
                          title="Retirer de la configuration"
                        >
                          <X size={11} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              <button
                onClick={() => openFolderModal('add')}
                className="w-full flex items-center justify-center gap-1.5 p-2 rounded-xl text-[10px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400 bg-emerald-500/5 hover:bg-emerald-500/10 border border-dashed border-emerald-500/30 transition"
              >
                <FolderPlus size={12} /> Lier un dossier PC
              </button>
            </div>
          </div>

          {/* Virtual Collections List */}
          <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center justify-between mb-3 px-2">
              <span className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest flex items-center gap-1">
                <Bookmark size={10} className="text-emerald-500" /> Collections Virtuelles
              </span>
              <button
                onClick={() => { setNewCollectionName(''); setCollectionModalOpen(true); }}
                className="text-emerald-500 hover:text-emerald-600 p-1 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                title="Créer une collection virtuelle"
              >
                <Plus size={14} />
              </button>
            </div>

            <div className="space-y-1">
              <button
                onClick={() => setActiveCollectionName(null)}
                className={`w-full flex items-center gap-3 p-2.5 rounded-xl text-xs font-semibold transition-all ${activeCollectionName === null ? 'bg-slate-100 dark:bg-slate-800/50 text-slate-900 dark:text-white' : 'text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800'}`}
              >
                <Grid size={13} /> Tous les composants
              </button>

              {Object.keys(virtualCollections).map((name) => (
                <button
                  key={name}
                  onClick={() => {
                    setActiveCollectionName(name);
                    if (activeTab !== 'library' && activeTab !== 'local') {
                      setActiveTab('local');
                    }
                  }}
                  className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-semibold transition-all border ${activeCollectionName === name ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20' : 'text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800 border-transparent'}`}
                >
                  <div className="flex items-center gap-2 max-w-[140px] truncate">
                    <FolderOpen size={13} className="shrink-0 text-amber-500" /> <span>{name}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="text-[9px] bg-slate-100 dark:bg-slate-850 px-1.5 py-0.5 rounded-md font-bold text-slate-500">
                      {(virtualCollections[name] || []).length}
                    </span>
                    <span
                      onClick={(e) => handleDeleteCollection(name, e)}
                      className="p-0.5 text-slate-400 hover:text-rose-500 rounded transition"
                      title="Supprimer la collection"
                    >
                      <X size={10} />
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Quick Footer */}
        <div className="p-4 bg-slate-50 dark:bg-slate-950/40 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2.5">
          <div className={`w-2.5 h-2.5 rounded-full shrink-0 ${activeLibrary?.exists ? (assets.length > 0 ? 'bg-emerald-500' : 'bg-amber-400') : 'bg-rose-500'}`} />
          <span className="text-[9px] font-bold text-slate-500 uppercase truncate" title={activeLibrary?.path}>
            {activeLibrary
              ? `${activeLibrary.name} : ${assets.length} BLOC(S) CAO`
              : `BIBLIOTHÈQUE : ${assets.length} FICHIER(S)`}
          </span>
        </div>
      </div>

      {/* 2. Center Panel: Listing and Operations */}
      <div className="flex-1 flex flex-col gap-6 overflow-hidden relative">
        <div className="flex-grow flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] shadow-2xl overflow-hidden relative">

          {/* Missing/Moved Active Library Alert Banner */}
          {activeLibrary && !activeLibrary.exists && (
            <div className="mx-5 mt-5 p-4 bg-rose-500/10 border border-rose-500/30 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <AlertCircle size={20} className="text-rose-500 shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-xs font-black text-rose-600 dark:text-rose-400 uppercase tracking-wider">
                    Dossier bibliothèque introuvable : {activeLibrary.name}
                  </h4>
                  <p className="text-[10px] font-mono text-slate-600 dark:text-slate-300 mt-0.5 break-all">
                    Chemin sauvegardé absent ou déplacé : {activeLibrary.path}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => openFolderModal('edit', activeLibrary)}
                  className="px-3.5 py-2 bg-rose-500 hover:bg-rose-600 text-white rounded-xl text-[10px] font-black uppercase tracking-wider transition flex items-center gap-1.5"
                >
                  <Pencil size={12} /> Modifier le chemin
                </button>
              </div>
            </div>
          )}

          {/* Header Actions & Search Bar */}
          <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex flex-col gap-4 bg-slate-50/50 dark:bg-slate-950/10">
            <div className="flex items-center justify-between gap-4">
              <div className="relative flex-1 group">
                <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-emerald-500 transition-colors" />
                <input
                  type="text"
                  placeholder={
                    activeTab === 'duplicates'
                      ? 'Filtrer les doublons (n*, *n, *n*)...'
                      : activeTab === 'trash'
                        ? 'Rechercher dans la corbeille (n*, *n, *n*)...'
                        : activeTab === 'local'
                          ? 'Rechercher dans le dossier (n*, *n, *n*)...'
                          : 'Filtrer les blocs CAO (n*, *n, *n*)...'
                  }
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-slate-100/50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl py-3 pl-11 pr-10 text-xs font-bold text-slate-800 dark:text-slate-200 outline-none focus:ring-1 focus:ring-emerald-500/50 transition-all"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Effacer la recherche"
                    className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition-colors"
                  >
                    <X size={15} />
                  </button>
                )}
              </div>

              <div className="flex bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-1 shrink-0">
                <button
                  onClick={() => setViewMode('grid')}
                  className={`p-2 rounded-lg transition-all ${viewMode === 'grid' ? 'bg-white dark:bg-slate-800 text-emerald-500 dark:text-emerald-400 shadow-md' : 'text-slate-400'}`}
                  title="Grille"
                >
                  <Grid size={15} />
                </button>
                <button
                  onClick={() => setViewMode('table')}
                  className={`p-2 rounded-lg transition-all ${viewMode === 'table' ? 'bg-white dark:bg-slate-800 text-emerald-500 dark:text-emerald-400 shadow-md' : 'text-slate-400'}`}
                  title="Tableau des détails"
                >
                  <ListIcon size={15} />
                </button>
              </div>
            </div>

            {/* Local Context Bar - Walks & Category filters */}
            {activeTab === 'local' && (
              <div className="flex flex-col gap-3 pt-2 border-t border-slate-200/50 dark:border-slate-800/50">
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => openFolderModal(activeLibrary ? 'edit' : 'add', activeLibrary)}
                    className="flex items-center gap-2 py-2 px-3.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl border border-slate-200 dark:border-slate-700 text-[10px] font-black uppercase transition-all shadow-sm shrink-0"
                  >
                    <FolderOpen size={13} className="text-emerald-500" /> PARCOURIR / MODIFIER CHEMIN
                  </button>

                  <div className="flex-1 bg-slate-100/30 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 flex items-center gap-1.5 overflow-x-auto min-w-0 text-[10px] font-bold text-slate-500 custom-scrollbar">
                    <span className="text-emerald-500 shrink-0 uppercase">CHEMIN :</span>
                    {breadcrumbs.map((crumb, index) => (
                      <React.Fragment key={crumb.path}>
                        {index > 0 && <ChevronRight size={12} className="text-slate-300 dark:text-slate-700 shrink-0" />}
                        <button
                          onClick={() => setLocalPath(crumb.path)}
                          className="hover:text-emerald-500 hover:underline transition-all whitespace-nowrap"
                        >
                          {crumb.name}
                        </button>
                      </React.Fragment>
                    ))}
                  </div>

                  <div className="flex items-center gap-2 bg-slate-100/60 dark:bg-slate-950/40 rounded-xl border border-slate-200/50 dark:border-slate-800/50 px-3 py-1.5 shrink-0">
                    <input
                      type="checkbox"
                      id="recursive_walk"
                      checked={recursive}
                      onChange={(e) => setRecursive(e.target.checked)}
                      className="rounded border-slate-300 text-emerald-500 focus:ring-emerald-500 accent-emerald-500 h-3 w-3"
                    />
                    <label htmlFor="recursive_walk" className="text-[10px] font-black text-slate-500 uppercase tracking-wider cursor-pointer">Scan Récursif Complet</label>
                  </div>
                </div>

                {/* Local Category Filters */}
                <div className="flex items-center gap-2 overflow-x-auto py-1 shrink-0 scrollbar-none">
                  <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest mr-1">Formats :</span>
                  {[
                    { id: 'ALL', label: 'Tout explorer' },
                    { id: 'CAD', label: 'Dessins CAO (DWG, DXF)' },
                    { id: 'DOC', label: 'Documents (PDF, Word, TXT)' },
                    { id: 'TABLEUR', label: 'Tableurs (Excel, CSV)' },
                    { id: 'ZIP', label: 'Archives (Zip, Rar)' },
                    { id: 'IMAGE', label: 'Images (PNG, JPG)' },
                  ].map((f) => (
                    <button
                      key={f.id}
                      onClick={() => setLocalCategoryFilter(f.id)}
                      className={`px-3 py-1.5 rounded-full text-[9px] font-extrabold uppercase tracking-widest border transition-all ${localCategoryFilter === f.id ? 'bg-slate-900 border-slate-900 text-white dark:bg-white dark:border-white dark:text-slate-900 shadow-sm' : 'bg-white border-slate-200 text-slate-500 hover:border-slate-300 dark:bg-slate-950 dark:border-slate-800'}`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Category title for sidebar selection */}
            {activeCollectionName && (
              <div className="flex items-center gap-2 px-1 pt-1">
                <Bookmark size={14} className="text-emerald-500 shrink-0" />
                <span className="text-[10px] font-black uppercase text-slate-500 tracking-wider">
                  Filtre Collection Actif : <strong className="text-emerald-600 dark:text-emerald-400 select-all font-black">{activeCollectionName}</strong>
                </span>
                <button
                  onClick={() => setActiveCollectionName(null)}
                  className="text-[9px] bg-slate-100 border hover:bg-slate-200 text-slate-500 px-2 py-0.5 rounded-md font-bold transition uppercase tracking-wider"
                >
                  Désactiver le filtre
                </button>
              </div>
            )}
          </div>

          {/* Primary List/Content Grid Area */}
          <div className="flex-grow overflow-auto p-6 custom-scrollbar pb-32">
            {loading && (
              <div className="flex flex-col items-center justify-center h-64 text-slate-400">
                <RefreshCw size={24} className="animate-spin text-emerald-500 mb-3" />
                <span className="text-[10px] font-bold uppercase tracking-widest">Opération en cours...</span>
              </div>
            )}

            {!loading && (
              <>
                {/* 1. CAD LIBRARY TAB LIST */}
                {activeTab === 'library' && (
                  filteredLibraryAssets.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-16 text-center text-slate-400">
                      <Box size={40} className="mb-3 opacity-25 text-emerald-500" />
                      <span className="text-xs font-black uppercase tracking-widest text-slate-600 dark:text-slate-300">
                        {activeLibrary && !activeLibrary.exists
                          ? 'Dossier bibliothèque inaccessible'
                          : 'Aucun fichier CAO (.dwg, .dxf, .dwf) dans ce dossier'}
                      </span>
                      <p className="text-[10px] text-slate-400 mt-2 max-w-md leading-relaxed">
                        {activeLibrary && !activeLibrary.exists
                          ? 'Modifiez le chemin sauvegardé pour pointer vers le nouvel emplacement du dossier.'
                          : `Dossier actif : ${activeLibrary?.path || localPath}. Ajoutez-y de vrais plans/blocs AutoCAD ou liez un répertoire existant de votre PC.`}
                      </p>
                      <div className="flex items-center gap-3 mt-5">
                        <button
                          onClick={() => openFolderModal(activeLibrary && !activeLibrary.exists ? 'edit' : 'add', activeLibrary)}
                          className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl text-[10px] font-black uppercase tracking-wider transition flex items-center gap-1.5"
                        >
                          <FolderPlus size={13} />
                          {activeLibrary && !activeLibrary.exists ? 'Relocaliser ce dossier' : 'Lier un dossier du PC'}
                        </button>
                        <button
                          onClick={() => setActiveTab('local')}
                          className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-[10px] font-black uppercase tracking-wider transition"
                        >
                          Voir tous les fichiers (PDF, Excel...)
                        </button>
                      </div>
                    </div>
                  ) : viewMode === 'grid' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
                      {filteredLibraryAssets.map((asset) => {
                        const specs = getFileCategorySpecs(asset);
                        const isSelected = selectedAsset?.id === asset.id;
                        return (
                          <div
                            key={asset.id}
                            onClick={() => setSelectedAsset(asset)}
                            onDoubleClick={() => {
                              if (['.dwg', '.dxf', '.dwf'].includes(asset.extension || '')) {
                                handleInsertCADAsset(asset);
                              } else {
                                setVisualizingFile(asset);
                              }
                            }}
                            className={`group relative bg-white dark:bg-slate-950 border rounded-2xl p-4 transition-all hover:translate-y-[-2px] cursor-pointer shadow-sm ${isSelected ? 'border-emerald-500 bg-emerald-50/10 dark:bg-emerald-500/[0.03]' : 'border-slate-200 dark:border-slate-800 hover:border-emerald-500/30'}`}
                          >
                            <div className="aspect-square bg-slate-50 dark:bg-slate-900/60 rounded-xl mb-3 flex items-center justify-center relative shadow-inner p-2">
                              {['.dwg', '.dxf'].includes((asset.extension || '').toLowerCase()) ? (
                                <BlockThumbnail
                                  mode="asset"
                                  asset={{
                                    key: asset.fullPath || asset.path || asset.id,
                                    id: asset.id,
                                    filePath: asset.fullPath || asset.path,
                                    path: asset.path,
                                  }}
                                  fallback={specs.icon}
                                  className="w-full h-full"
                                />
                              ) : (
                                specs.icon
                              )}
                              {asset.isFavorite && (
                                <Star className="absolute top-2.5 right-2.5 text-amber-500 fill-amber-500" size={13} />
                              )}
                            </div>
                            <div>
                              <h5 className="text-[11px] font-extrabold text-slate-800 dark:text-slate-200 truncate uppercase tracking-tight group-hover:text-emerald-500 transition-colors w-full">
                                {asset.name}
                              </h5>
                              {asset.relativePath && (
                                <span className="text-[8px] font-mono text-slate-400 truncate block mt-0.5">{asset.relativePath}</span>
                              )}
                              <div className="flex items-center justify-between mt-2 pt-2 border-t border-slate-100 dark:border-slate-900">
                                <span className="text-[8px] font-black text-slate-400 uppercase">{asset.size}</span>
                                <span className={`px-1.5 py-0.5 rounded text-[7px] font-black uppercase border leading-none ${specs.color}`}>
                                  {specs.label}
                                </span>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                            <th className="p-3 text-[10px] font-black text-slate-400 uppercase tracking-wider">Asset Nom</th>
                            <th className="p-3 text-[10px] font-black text-slate-400 uppercase tracking-wider">Sous-dossier</th>
                            <th className="p-3 text-[10px] font-black text-slate-400 uppercase tracking-wider">Format</th>
                            <th className="p-3 text-[10px] font-black text-slate-400 uppercase tracking-wider">Taille</th>
                            <th className="p-3 text-[10px] font-black text-slate-400 uppercase tracking-wider text-right">Insertion</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredLibraryAssets.map((asset) => {
                            const specs = getFileCategorySpecs(asset);
                            const isSelected = selectedAsset?.id === asset.id;
                            return (
                              <tr
                                key={asset.id}
                                onClick={() => setSelectedAsset(asset)}
                                onDoubleClick={() => {
                                  if (['.dwg', '.dxf', '.dwf'].includes(asset.extension || '')) {
                                    handleInsertCADAsset(asset);
                                  } else {
                                    setVisualizingFile(asset);
                                  }
                                }}
                                className={`border-b last:border-0 border-slate-150 dark:border-slate-850 hover:bg-slate-50/50 dark:hover:bg-slate-950/20 cursor-pointer text-[11px] ${isSelected ? 'bg-emerald-50/25 dark:bg-emerald-500/[0.03]' : ''}`}
                              >
                                <td className="p-2.5 font-semibold text-slate-800 dark:text-slate-200 uppercase flex items-center gap-2.5">
                                  {['.dwg', '.dxf'].includes((asset.extension || '').toLowerCase()) ? (
                                    <div className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-1 shrink-0">
                                      <BlockThumbnail
                                        mode="asset"
                                        asset={{
                                          key: asset.fullPath || asset.path || asset.id,
                                          id: asset.id,
                                          filePath: asset.fullPath || asset.path,
                                          path: asset.path,
                                        }}
                                        fallback={specs.icon}
                                        className="w-full h-full"
                                      />
                                    </div>
                                  ) : (
                                    specs.icon
                                  )}
                                  <span>{asset.name}</span>
                                </td>
                                <td className="p-3 font-mono text-[10px] text-slate-400 truncate max-w-[160px]">{asset.relativePath || '--'}</td>
                                <td className="p-3 font-mono text-slate-500">{asset.extension || '.dwg'}</td>
                                <td className="p-3 text-slate-500">{asset.size}</td>
                                <td className="p-3 text-right">
                                  <button onClick={(e) => { e.stopPropagation(); handleInsertCADAsset(asset); }} className="px-2.5 py-1 text-[8px] font-black uppercase tracking-widest bg-emerald-500 text-white rounded hover:bg-emerald-600">
                                    Insérer
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )
                )}

                {/* 2. LOCAL TAB LIST */}
                {activeTab === 'local' && (
                  localError ? (
                    <div className="flex flex-col items-center justify-center py-16 text-center text-rose-500">
                      <AlertCircle size={40} className="mb-3 opacity-80" />
                      <span className="text-xs font-black uppercase tracking-widest">Dossier inaccessible</span>
                      <p className="text-[10px] text-slate-500 mt-2 max-w-md">{localError}</p>
                      <button
                        onClick={() => openFolderModal(activeLibrary ? 'edit' : 'add', activeLibrary)}
                        className="mt-4 px-4 py-2 bg-rose-500 hover:bg-rose-600 text-white rounded-xl text-[10px] font-black uppercase tracking-wider transition"
                      >
                        Modifier / Relocaliser le chemin
                      </button>
                    </div>
                  ) : filteredLocalAssets.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-16 text-slate-400">
                      <FolderOpen size={40} className="mb-3 opacity-20" />
                      <span className="text-[10px] font-bold uppercase tracking-widest">Aucun fichier trouvé</span>
                      <p className="text-[9px] text-slate-400 mt-1 max-w-xs text-center uppercase tracking-tighter">
                        Ajoutez des fichiers dans ce répertoire ou sélectionnez un autre dossier PC.
                      </p>
                    </div>
                  ) : viewMode === 'grid' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
                      {filteredLocalAssets.map((asset) => {
                        const specs = getFileCategorySpecs(asset);
                        const isSelected = selectedLocalAsset?.id === asset.id;
                        const isChecked = selectedLocalIds.includes(asset.id);
                        return (
                          <div
                            key={asset.id}
                            onClick={() => asset.isFolder ? setLocalPath(asset.path) : setSelectedLocalAsset(asset)}
                            onDoubleClick={() => {
                              if (asset.isFolder) return;
                              if (['.dwg', '.dxf', '.dwf'].includes(asset.extension || '')) {
                                handleInsertCADAsset(asset);
                              } else {
                                setVisualizingFile(asset);
                              }
                            }}
                            className={`group relative bg-white dark:bg-slate-950 border rounded-2xl p-4 transition-all hover:translate-y-[-2px] cursor-pointer shadow-sm ${isChecked ? 'border-emerald-500 bg-emerald-50/10 ring-1 ring-emerald-500' : isSelected ? 'border-indigo-400 bg-slate-50 dark:bg-slate-900/40' : 'border-slate-200 dark:border-slate-800 hover:border-emerald-500/30'}`}
                          >
                            {!asset.isFolder && (
                              <div className="absolute top-3 left-3 z-10" onClick={(e) => toggleSelectLocalId(asset.id, e)}>
                                <div className={`w-4 h-4 rounded border flex items-center justify-center transition-all ${isChecked ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'}`}>
                                  {isChecked && <Check size={11} strokeWidth={3} />}
                                </div>
                              </div>
                            )}

                            <div className="aspect-square bg-slate-50 dark:bg-slate-900/60 rounded-xl mb-3 flex items-center justify-center relative shadow-inner p-2">
                              {!asset.isFolder && ['.dwg', '.dxf'].includes((asset.extension || '').toLowerCase()) ? (
                                <BlockThumbnail
                                  mode="asset"
                                  asset={{
                                    key: asset.fullPath || asset.path || asset.id,
                                    id: asset.id,
                                    filePath: asset.fullPath || asset.path,
                                    path: asset.path,
                                  }}
                                  fallback={specs.icon}
                                  className="w-full h-full"
                                />
                              ) : (
                                specs.icon
                              )}
                            </div>
                            <div className="space-y-1">
                              <h5 className="text-[11px] font-extrabold text-slate-800 dark:text-slate-200 truncate uppercase mt-1 group-hover:text-emerald-500 transition-colors" title={asset.name}>
                                {asset.name}
                              </h5>

                              {asset.tags && asset.tags.length > 0 && (
                                <div className="flex flex-wrap gap-1 py-1">
                                  {(asset.tags || []).map((t, i) => (
                                    <span key={i} className="text-[7px] bg-slate-100 dark:bg-slate-850 px-1 py-0.5 rounded font-black text-slate-400 uppercase tracking-tighter">#{t}</span>
                                  ))}
                                </div>
                              )}

                              {recursive && asset.relativeDir && (
                                <div className="flex items-center gap-1 text-[8px] font-bold text-slate-500 tracking-tight">
                                  <FolderOpen size={10} className="text-amber-500" />
                                  <span className="truncate max-w-[140px]">{asset.relativeDir}</span>
                                </div>
                              )}
                              <div className="flex items-center justify-between mt-2 pt-2 border-t border-slate-100 dark:border-slate-900/60">
                                <span className="text-[8px] font-black text-slate-400 block uppercase">{asset.size}</span>
                                <span className={`px-1.5 py-0.5 rounded text-[7px] font-black uppercase border leading-none ${specs.color}`}>
                                  {specs.label}
                                </span>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                            <th className="p-3 w-10 text-center">
                              <input
                                type="checkbox"
                                checked={selectedLocalIds.length > 0 && selectedLocalIds.length === filteredLocalAssets.length}
                                onChange={toggleSelectAllLocal}
                                className="rounded border-slate-300 text-emerald-500 focus:ring-emerald-500 h-3 w-3 accent-emerald-500 cursor-pointer"
                              />
                            </th>
                            <th className="p-3 text-[10px] font-black text-slate-400 uppercase tracking-wider">Fichier local</th>
                            <th className="p-3 text-[10px] font-black text-slate-400 uppercase tracking-wider">Sous-Dossier</th>
                            <th className="p-3 text-[10px] font-black text-slate-400 uppercase tracking-wider">Tags persistants</th>
                            <th className="p-3 text-[10px] font-black text-slate-400 uppercase tracking-wider">Taille</th>
                            <th className="p-3 text-[10px] font-black text-slate-400 uppercase tracking-wider">Modifié le</th>
                            <th className="p-3 text-[10px] font-black text-slate-400 uppercase tracking-wider text-right">Smart-Corbeille</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredLocalAssets.map((asset) => {
                            const specs = getFileCategorySpecs(asset);
                            const isSelected = selectedLocalAsset?.id === asset.id;
                            const isChecked = selectedLocalIds.includes(asset.id);

                            return (
                              <tr
                                key={asset.id || asset.path}
                                onClick={() => asset.isFolder ? setLocalPath(asset.path) : setSelectedLocalAsset(asset)}
                                onDoubleClick={() => {
                                  if (asset.isFolder) return;
                                  if (['.dwg', '.dxf', '.dwf'].includes(asset.extension || '')) handleInsertCADAsset(asset);
                                  else setVisualizingFile(asset);
                                }}
                                className={`border-b last:border-0 border-slate-150 dark:border-slate-850 hover:bg-slate-50/50 dark:hover:bg-slate-950/20 cursor-pointer text-[11px] ${isChecked ? 'bg-emerald-500/[0.03]' : isSelected ? 'bg-slate-50 dark:bg-slate-950/40' : ''}`}
                              >
                                <td className="p-3 text-center" onClick={(e) => e.stopPropagation()}>
                                  {!asset.isFolder && (
                                    <input
                                      type="checkbox"
                                      checked={isChecked}
                                      onChange={(e) => toggleSelectLocalId(asset.id, e)}
                                      className="rounded border-slate-300 text-emerald-500 focus:ring-emerald-500 h-3 w-3 accent-emerald-500 cursor-pointer"
                                    />
                                  )}
                                </td>
                                <td className="p-2.5 font-semibold text-slate-800 dark:text-slate-200 uppercase flex items-center gap-2.5">
                                  {!asset.isFolder && ['.dwg', '.dxf'].includes((asset.extension || '').toLowerCase()) ? (
                                    <div className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-1 shrink-0">
                                      <BlockThumbnail
                                        mode="asset"
                                        asset={{
                                          key: asset.fullPath || asset.path || asset.id,
                                          id: asset.id,
                                          filePath: asset.fullPath || asset.path,
                                          path: asset.path,
                                        }}
                                        fallback={specs.icon}
                                        className="w-full h-full"
                                      />
                                    </div>
                                  ) : (
                                    specs.icon
                                  )}
                                  <span className="truncate max-w-[160px]" title={asset.name}>{asset.name}</span>
                                </td>
                                <td className="p-3 text-slate-500 max-w-[110px] truncate">
                                  {asset.relativeDir ? (
                                    <span className="flex items-center gap-1">
                                      <Folder size={11} className="text-amber-400" /> {asset.relativeDir}
                                    </span>
                                  ) : '--'}
                                </td>
                                <td className="p-3 max-w-[120px] truncate">
                                  {asset.tags && asset.tags.length > 0 ? (
                                    <div className="flex gap-1 overflow-x-auto scrollbar-none">
                                      {(asset.tags || []).map((t, idx) => (
                                        <span key={idx} className="bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-300 font-extrabold text-[7px] uppercase tracking-tighter px-1 rounded">
                                          #{t}
                                        </span>
                                      ))}
                                    </div>
                                  ) : (
                                    <span className="text-[10px] text-slate-400 font-bold tracking-tight italic">--</span>
                                  )}
                                </td>
                                <td className="p-3 font-mono text-slate-500">{asset.size}</td>
                                <td className="p-3 font-mono text-slate-400">{asset.modified || 'Inconnu'}</td>
                                <td className="p-3 text-right" onClick={(e) => e.stopPropagation()}>
                                  {!asset.isFolder && (
                                    <button
                                      onClick={(e) => handleMoveToTrashSingle(asset, e)}
                                      className="p-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-rose-500/15 text-slate-400 hover:text-rose-500 rounded-lg transition"
                                      title="Placer dans la Smart trash (.kjl_trash)"
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )
                )}

                {/* 3. DUPLICATE BY BINARY FINGERPRINT FOLDER ANALYZER */}
                {activeTab === 'duplicates' && (
                  <div className="space-y-6">
                    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-sm gap-4 transition-all">
                      <div className="space-y-1">
                        <h4 className="text-xs font-black text-slate-800 dark:text-white uppercase tracking-wider flex items-center gap-2">
                          <Fingerprint size={16} className="text-rose-500" />
                          ALGORITHME DE SIGNATURE BINAIRE
                        </h4>
                        <p className="text-[10px] text-slate-400 dark:text-slate-500 uppercase font-black">
                          Analyse le répertoire actif ({activeLibrary?.name || localPath}) indépendamment du nom des fichiers.
                        </p>
                      </div>

                      <div className="flex p-1 bg-slate-100 dark:bg-slate-950 rounded-2xl border dark:border-slate-800 shrink-0">
                        <button
                          onClick={() => setDuplicateAlgo('sha256')}
                          className={`px-4 py-1.5 text-[9px] font-black uppercase tracking-wider rounded-xl transition-all ${duplicateAlgo === 'sha256' ? 'bg-rose-500 text-white dark:text-slate-950 shadow-md shadow-rose-500/15' : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-300'}`}
                        >
                          SHA-256 (Sécurisé)
                        </button>
                        <button
                          onClick={() => setDuplicateAlgo('md5')}
                          className={`px-4 py-1.5 text-[9px] font-black uppercase tracking-wider rounded-xl transition-all ${duplicateAlgo === 'md5' ? 'bg-rose-500 text-white dark:text-slate-950 shadow-md shadow-rose-500/15' : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-300'}`}
                        >
                          MD5 (Fast)
                        </button>
                      </div>
                    </div>

                    {duplicatesError ? (
                      <div className="flex flex-col items-center justify-center py-16 text-center text-rose-500 bg-white dark:bg-slate-900 border border-rose-500/20 rounded-3xl p-8">
                        <AlertCircle size={40} className="mb-3" />
                        <span className="text-xs font-black uppercase">Analyse impossible</span>
                        <p className="text-[10px] text-slate-500 mt-1">{duplicatesError}</p>
                      </div>
                    ) : duplicateGroups.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-20 text-slate-400 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded-3xl p-8 shadow-sm">
                        <ShieldCheck size={48} className="text-emerald-500 mb-3" />
                        <span className="text-sm font-black uppercase tracking-wider text-slate-800 dark:text-white">Aucun doublon trouvé !</span>
                        <p className="text-xs text-slate-500 uppercase tracking-tight text-center max-w-xs mt-2">Votre dossier est sain selon {duplicateAlgo.toUpperCase()}.</p>

                        <button
                          onClick={() => fetchDuplicates()}
                          className="mt-6 px-4 py-2 bg-slate-900 dark:bg-slate-100 dark:text-slate-950 font-bold rounded-2xl text-[10px] uppercase tracking-wider flex items-center gap-2 hover:opacity-85 transition"
                        >
                          <RefreshCw size={12} /> RE-LANCER L'AUDIT ({duplicateAlgo.toUpperCase()})
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        <div className="lg:col-span-1 space-y-3">
                          <div className="p-4 bg-rose-500/5 border border-rose-500/10 rounded-2xl">
                            <h4 className="text-[10px] font-black text-rose-500 uppercase tracking-widest mb-1">DOUBLONS CONFIRMÉS : {duplicateGroups.length} groupe(s)</h4>
                            <span className="text-[9px] text-slate-400 uppercase font-black">Empreinte ({duplicateAlgo.toUpperCase()}) rigoureusement identique.</span>
                          </div>

                          <div className="space-y-1.5 max-h-[350px] overflow-y-auto custom-scrollbar pr-1">
                            {duplicateGroups.map((group) => (
                              <div
                                key={group.hash}
                                onClick={() => setSelectedDuplicateHash(group.hash)}
                                className={`p-3 border rounded-xl cursor-pointer transition flex items-center justify-between ${selectedDuplicateHash === group.hash ? 'border-rose-500 bg-rose-500/[0.02] text-rose-500 dark:text-rose-400' : 'border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500 bg-white dark:bg-slate-950'}`}
                              >
                                <div className="space-y-1 min-w-0 pr-2">
                                  <h6 className="text-[11px] font-black uppercase truncate text-slate-800 dark:text-slate-200 leading-none">
                                    {group.items[0]?.name || 'Fichier'}
                                  </h6>
                                  <span className="text-[8px] font-mono select-all text-slate-400 uppercase block truncate">{duplicateAlgo.toUpperCase()}: {group.hash}</span>
                                </div>
                                <span className="text-[9px] font-black bg-rose-500/10 text-rose-600 dark:text-rose-400 px-2 py-0.5 rounded-full shrink-0">
                                  {group.items.length} ver.
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>

                        <div className="lg:col-span-2 bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 flex flex-col min-h-[300px]">
                          <div className="flex items-center justify-between border-b pb-3 mb-4">
                            <div>
                              <span className="text-[9px] font-black text-rose-500 uppercase block tracking-wider">CONTENU DOUBLE DÉTECTÉ</span>
                              <span className="text-[10px] font-mono text-slate-500 select-all uppercase">SIGN ({duplicateAlgo.toUpperCase()}): {selectedDuplicateHash}</span>
                            </div>

                            <div className="flex items-center gap-1.5 text-[9px] bg-amber-500/10 border border-amber-500/20 text-amber-600 px-2.5 py-1 rounded-xl font-bold uppercase shrink-0">
                              <ShieldAlert size={12} /> ALERTE NETTOYAGE
                            </div>
                          </div>

                          <div className="flex-1 space-y-2.5 max-h-[300px] overflow-y-auto custom-scrollbar">
                            {activeDuplicateGroupItems.map((f, idx) => {
                              const specs = getFileCategorySpecs(f);
                              return (
                                <div key={idx} className="p-4 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-850 rounded-2xl flex items-center justify-between gap-4 transition hover:shadow-sm">
                                  <div className="flex items-center gap-3 min-w-0">
                                    {specs.icon}
                                    <div className="min-w-0 space-y-1">
                                      <h6 className="text-[11px] font-black uppercase text-slate-800 dark:text-slate-100 truncate">{f.name}</h6>
                                      <span className="text-[9px] text-slate-400 block font-mono truncate">{f.path}</span>
                                      {f.relativeDir && (
                                        <span className="text-[8px] uppercase tracking-tighter bg-slate-100 dark:bg-slate-850 text-slate-400 px-1 py-0.5 rounded font-black">
                                          {f.relativeDir}
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-2 shrink-0">
                                    <div className="text-right">
                                      <span className="text-[10px] font-mono font-bold text-slate-600 dark:text-slate-400 uppercase block">{f.size}</span>
                                      <span className="text-[8px] text-slate-400 font-bold block">{f.modified || 'Inconnu'}</span>
                                    </div>

                                    <div className="flex bg-slate-100 dark:bg-slate-850 p-1 rounded-xl">
                                      <button
                                        onClick={() => handleOpenFileNatively(f)}
                                        className="p-1 hover:bg-slate-200 dark:hover:bg-slate-700 text-blue-500 rounded"
                                        title="Ouvrir le fichier pour confirmer"
                                      >
                                        <ExternalLink size={13} />
                                      </button>
                                      <button
                                        onClick={(e) => handleMoveToTrashSingle(f, e)}
                                        className="p-1 hover:bg-rose-500/10 text-rose-500 rounded"
                                        title="Mettre à la corbeille ce doublon"
                                      >
                                        <Trash2 size={13} />
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* 4. SMART TRASH BIN */}
                {activeTab === 'trash' && (
                  trashItems.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-20 text-slate-400">
                      <ShieldCheck size={48} className="text-emerald-500 mb-3" />
                      <span className="text-sm font-black uppercase tracking-wider text-slate-800 dark:text-white">La corbeille est vide</span>
                      <p className="text-xs text-slate-500 uppercase tracking-tight text-center max-w-xs mt-2">Aucun fichier n'a été placé dans .kjl_trash.</p>

                      <button
                        onClick={fetchTrashItems}
                        className="mt-6 px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 font-black rounded-2xl text-[10px] uppercase tracking-widest text-slate-600 dark:text-slate-300"
                      >
                        RECHARGER LA CORBEILLE
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="flex justify-between items-center bg-amber-500/5 border border-amber-500/10 p-4 rounded-2xl gap-4">
                        <div className="flex items-center gap-3">
                          <Trash2 className="text-amber-500" size={20} />
                          <div>
                            <h4 className="text-xs font-black text-amber-600 dark:text-amber-500 uppercase leading-none mb-1">SMART TRASH : {trashItems.length} Fichier(s) temporisé(s)</h4>
                            <p className="text-[9px] text-slate-400 uppercase font-black">Restaurez-les à leur emplacement d'origine ou videz définitivement.</p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            onClick={handleRestoreSelectedTrash}
                            disabled={selectedTrashIds.length === 0}
                            className={`px-4 py-2 rounded-xl text-[9px] font-black uppercase tracking-wider flex items-center gap-1.5 transition ${selectedTrashIds.length > 0 ? 'bg-emerald-500 text-white hover:bg-emerald-600' : 'bg-slate-100 text-slate-400 cursor-not-allowed'}`}
                          >
                            <RefreshCw size={11} /> RESTAURER SELECTION ({selectedTrashIds.length})
                          </button>
                          <button
                            onClick={handleEmptyTrash}
                            className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-[9px] font-black uppercase tracking-wider flex items-center gap-1.5 transition"
                          >
                            <Trash2 size={11} /> VIDER DÉFINITIVEMENT
                          </button>
                        </div>
                      </div>

                      <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm bg-white dark:bg-slate-900">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                              <th className="p-3 w-10 text-center">
                                <input
                                  type="checkbox"
                                  checked={selectedTrashIds.length > 0 && selectedTrashIds.length === trashItems.length}
                                  onChange={() => {
                                    if (selectedTrashIds.length === trashItems.length) setSelectedTrashIds([]);
                                    else setSelectedTrashIds(trashItems.map((item) => item.id));
                                  }}
                                  className="rounded border-slate-300 text-amber-500 focus:ring-amber-500 h-3 w-3 accent-amber-500 cursor-pointer"
                                />
                              </th>
                              <th className="p-3 text-[10px] font-black text-slate-400 uppercase tracking-wider">Fichier supprimé</th>
                              <th className="p-3 text-[10px] font-black text-slate-400 uppercase tracking-wider">Emplacement d'origine</th>
                              <th className="p-3 text-[10px] font-black text-slate-400 uppercase tracking-wider">Supprimé le</th>
                              <th className="p-3 text-[10px] font-black text-slate-400 uppercase tracking-wider">Taille</th>
                              <th className="p-3 text-[10px] font-black text-slate-400 uppercase tracking-wider text-right">Restauration</th>
                            </tr>
                          </thead>
                          <tbody>
                            {trashItems.map((item) => {
                              const specs = getFileCategorySpecs(item);
                              const isChecked = selectedTrashIds.includes(item.id);
                              return (
                                <tr
                                  key={item.id}
                                  onClick={() => {
                                    if (isChecked) setSelectedTrashIds(selectedTrashIds.filter((id) => id !== item.id));
                                    else setSelectedTrashIds([...selectedTrashIds, item.id]);
                                  }}
                                  className={`border-b last:border-0 border-slate-150 dark:border-slate-850 hover:bg-slate-50/50 dark:hover:bg-slate-950/20 cursor-pointer text-[11px] ${isChecked ? 'bg-amber-500/[0.02]' : ''}`}
                                >
                                  <td className="p-3 text-center" onClick={(e) => e.stopPropagation()}>
                                    <input
                                      type="checkbox"
                                      checked={isChecked}
                                      onChange={(e) => {
                                        e.stopPropagation();
                                        if (isChecked) setSelectedTrashIds(selectedTrashIds.filter((id) => id !== item.id));
                                        else setSelectedTrashIds([...selectedTrashIds, item.id]);
                                      }}
                                      className="rounded border-slate-300 text-amber-500 focus:ring-amber-500 h-3 w-3 accent-amber-500 cursor-pointer"
                                    />
                                  </td>
                                  <td className="p-3 font-semibold text-slate-800 dark:text-slate-200 uppercase flex items-center gap-2">
                                    {specs.icon} <span className="truncate max-w-[160px]" title={item.name}>{item.name}</span>
                                  </td>
                                  <td className="p-3 text-slate-500 font-mono text-[9px] select-all max-w-[200px] truncate" title={item.path}>
                                    {item.path}
                                  </td>
                                  <td className="p-3 font-mono text-slate-400">{item.deleted_at}</td>
                                  <td className="p-3 font-mono text-slate-500">{item.size}</td>
                                  <td className="p-3 text-right" onClick={(e) => e.stopPropagation()}>
                                    <button
                                      onClick={async () => {
                                        beginLoading();
                                        try {
                                          const res = await CADService.restoreFromTrash([item.id]);
                                          if (res.success) {
                                            addToast(`"${item.name}" restauré à son emplacement d'origine.`, 'success');
                                          } else {
                                            addToast(res.errors?.[0] || 'Erreur de restauration.', 'error');
                                          }
                                          syncAllData();
                                        } catch (e) {
                                          addToast(`Restauration impossible : ${getErrorMessage(e)}`, 'error');
                                        } finally {
                                          endLoading();
                                        }
                                      }}
                                      className="py-1 px-2.5 rounded bg-amber-500 hover:bg-amber-600 text-slate-900 font-black text-[8px] uppercase tracking-wider transition-all"
                                    >
                                      RESTAURER
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )
                )}

                {/* 5. HISTORY & VERSION AUDITS TAB */}
                {activeTab === 'history' && (
                  <div className="space-y-6">
                    <div className="p-5 bg-amber-500/5 border border-amber-500/20 rounded-2xl flex gap-4">
                      <AlertTriangle className="text-amber-500 shrink-0" size={20} />
                      <div>
                        <h4 className="text-xs font-black text-amber-600 dark:text-amber-400 uppercase mb-1">AUDIT TECHNIQUE : Blocs hors-version</h4>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">Les empreintes des blocs du dessin actif sont comparées à tous vos répertoires bibliothèque enregistrés.</p>
                      </div>
                    </div>

                    <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm text-xs">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                            <th className="p-3 text-[10px] font-black text-slate-400 uppercase tracking-wider">Composant de Bloc</th>
                            <th className="p-3 text-[10px] font-black text-slate-400 uppercase tracking-wider">Version Dessin</th>
                            <th className="p-3 text-[10px] font-black text-slate-400 uppercase tracking-wider">Version Standard KJL</th>
                            <th className="p-3 text-[10px] font-black text-slate-400 uppercase tracking-wider">Occurrences actives</th>
                            <th className="p-3 text-[10px] font-black text-slate-400 uppercase tracking-wider text-right">Etat</th>
                          </tr>
                        </thead>
                        <tbody>
                          {auditItems.map((item, idx) => (
                            <tr key={idx} className="border-b last:border-0 border-slate-150 dark:border-slate-850 hover:bg-slate-50/50 dark:hover:bg-slate-950/20 text-[11px]">
                              <td className="p-3 font-black text-slate-800 dark:text-slate-100 uppercase flex items-center gap-2">
                                <GitBranch size={13} className="text-rose-500" /> {item.name}
                              </td>
                              <td className={`p-3 font-mono font-bold ${item.status === 'outdated' ? 'text-rose-500' : item.status === 'current' ? 'text-emerald-500' : 'text-slate-400'}`}>
                                {item.current_version || (item.status === 'untracked' ? 'Non suivi' : '—')}
                              </td>
                              <td className="p-3 font-mono text-emerald-500 font-bold">{item.library_version || '—'}</td>
                              <td className="p-3 font-semibold text-slate-600 dark:text-slate-300">{item.count} fois</td>
                              <td className="p-3 text-right">
                                {item.status === 'current' ? (
                                  <span className="text-emerald-500 font-black uppercase">À jour</span>
                                ) : item.status === 'unavailable' ? (
                                  <span className="text-slate-400 font-bold uppercase">Source absente</span>
                                ) : (
                                  <button
                                    onClick={() => handleUpdateDrawingBlock(item.name)}
                                    className="py-1 px-2.5 rounded bg-amber-500 hover:bg-amber-600 text-slate-900 font-black text-[8px] uppercase tracking-wider transition-all flex items-center gap-1.5 ml-auto"
                                  >
                                    <RefreshCw size={10} /> {item.status === 'untracked' ? 'SUIVRE' : 'SYNCHRONISER'}
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                          {auditItems.length === 0 && (
                            <tr>
                              <td colSpan={5} className="p-8 text-center text-slate-400">
                                <CheckCircle2 className="mx-auto text-emerald-500 mb-2" size={24} />
                                <span className="text-[10px] font-black uppercase tracking-widest text-slate-500">Aucun bloc à auditer ou AutoCAD hors ligne</span>
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Mass Action Sliding Bar for local batch editing */}
          {activeTab === 'local' && selectedLocalIds.length > 0 && (
            <div className="absolute bottom-4 left-4 right-4 bg-slate-950/95 dark:bg-slate-900/95 text-white border border-slate-800 p-4 rounded-2xl shadow-2xl flex flex-col md:flex-row items-center justify-between gap-4 animate-in slide-in-from-bottom duration-300 z-40">
              <div className="flex items-center gap-3 shrink-0">
                <div className="w-8 h-8 rounded-full bg-emerald-500 flex items-center justify-center text-white font-black text-xs">
                  {selectedLocalIds.length}
                </div>
                <div>
                  <h6 className="text-[11px] font-black uppercase tracking-wider text-slate-100">Sélection groupée</h6>
                  <span className="text-[9px] text-slate-400 uppercase tracking-tighter block">{selectedLocalIds.length} fichier(s) sélectionné(s)</span>
                </div>
              </div>

              <div className="flex-1 flex flex-wrap items-center justify-end gap-3 w-full">
                <div className="flex items-center bg-slate-900 border border-slate-800 rounded-xl px-2 py-1 max-w-xs w-full">
                  <Tag size={12} className="text-slate-400 mr-2 shrink-0" />
                  <input
                    type="text"
                    placeholder="tag1, tag2..."
                    value={batchTagsInput}
                    onChange={(e) => setBatchTagsInput(e.target.value)}
                    className="bg-transparent text-[10px] text-white outline-none w-full font-bold py-1"
                  />
                  <button
                    onClick={handleBatchAddTags}
                    disabled={!batchTagsInput.trim()}
                    className="px-2.5 py-1 text-[8px] bg-emerald-500 text-white font-black uppercase rounded hover:bg-emerald-600 shrink-0 transition"
                  >
                    TAGUER
                  </button>
                </div>

                <div className="flex items-center bg-slate-900 border border-slate-800 rounded-xl px-2 py-1.5 shrink-0">
                  <Bookmark size={12} className="text-amber-500 mr-2 shrink-0" />
                  <select
                    value={batchCollAssign}
                    onChange={(e) => setBatchCollAssign(e.target.value)}
                    className="bg-transparent text-[10px] text-white outline-none font-bold pr-2 focus:ring-0 leading-tight"
                  >
                    <option value="" className="text-slate-800 font-bold bg-white">Ajouter à une Collection...</option>
                    {Object.keys(virtualCollections).map((colName) => (
                      <option key={colName} value={colName} className="text-slate-800 font-bold bg-white">{colName}</option>
                    ))}
                  </select>
                  <button
                    onClick={handleBatchAddToCollection}
                    disabled={!batchCollAssign}
                    className="px-2.5 py-1 text-[8px] bg-emerald-500 text-white font-black uppercase rounded hover:bg-emerald-600 shrink-0 transition leading-none h-full ml-1"
                  >
                    ASSIGNER
                  </button>
                </div>

                <button
                  onClick={handleBatchMoveToTrash}
                  className="px-3.5 py-2 hover:bg-rose-600/20 text-[10px] font-black uppercase tracking-wider text-rose-500 hover:text-white rounded-xl border border-rose-500/20 transition flex items-center justify-center gap-1.5"
                >
                  <Trash2 size={12} /> SUPPRIMER
                </button>

                <button
                  onClick={() => setSelectedLocalIds([])}
                  className="text-[10px] text-slate-400 hover:text-white font-black uppercase tracking-widest pl-2 shrink-0"
                >
                  ANNULER
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 3. Right Sidebar: Inspector and 3D Orbit */}
      <div className="w-80 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] flex flex-col shadow-2xl shrink-0">
        <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">KJL Inspecteur</h3>
          {(selectedAsset || selectedLocalAsset) && (
            <button
              onClick={() => { setSelectedAsset(null); setSelectedLocalAsset(null); }}
              className="text-slate-400 hover:text-slate-900 dark:hover:text-white p-1 rounded hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <X size={18} />
            </button>
          )}
        </div>

        <div className="flex-1 p-6 space-y-6 overflow-y-auto custom-scrollbar">
          {(() => {
            const current = activeTab === 'local' ? selectedLocalAsset : selectedAsset;
            if (!current) {
              return (
                <div className="h-full flex flex-col justify-center items-center text-center text-slate-400 py-16">
                  <Wand2 className="text-slate-300 dark:text-slate-700 mb-3" size={36} />
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">Aucun fichier sélectionné</span>
                  <p className="text-[9px] text-slate-400 mt-2 max-w-[190px] leading-relaxed uppercase tracking-normal">Sélectionnez un dessin ou document pour afficher ses propriétés réelles ou l'orbite 3D CAO.</p>
                </div>
              );
            }

            const specs = getFileCategorySpecs(current);
            const isCAD = current.extension ? ['.dwg', '.dxf', '.dwf'].includes(current.extension.toLowerCase()) : current.category === 'CAD';

            return (
              <div className="space-y-6 animate-in fade-in zoom-in-95 duration-250">
                <div className="aspect-square bg-slate-950 rounded-2xl border border-slate-800 relative shadow-inner overflow-hidden flex items-center justify-center">
                  {isCAD ? (
                    <AssetVisualizer assetId={current.id} filePath={current.path} autoRotateInit={true} isDarkMode={isDarkMode} />
                  ) : (
                    <div className="p-6 w-full h-full flex flex-col justify-between text-left">
                      <div className="flex justify-between items-start">
                        <span className={`px-2 py-0.5 rounded text-[8px] font-black uppercase border leading-none ${specs.color}`}>
                          {specs.label}
                        </span>
                        {specs.icon}
                      </div>

                      <div className="space-y-2">
                        <p className="text-[10px] font-black uppercase tracking-widest ml-0.5 text-slate-500">Métadonnées du fichier réel</p>
                        <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 text-[9px] font-bold text-slate-300 leading-relaxed font-mono space-y-1">
                          <div>NOM : {current.name || '—'}</div>
                          <div className="break-all">CHEMIN : {current.path || '—'}</div>
                          <div>FORMAT : {current.extension || '—'}</div>
                          <div>TAILLE : {current.size || '—'}</div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 text-[9px] font-extrabold text-slate-500 tracking-wider">
                        <FolderOpen size={11} className="text-emerald-500" /> FICHIER INDEXÉ SUR DISQUE LOCAL
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-4">
                  <div>
                    <span className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest block mb-1">Détails réels</span>
                    <h4 className="text-sm font-black text-slate-900 dark:text-white uppercase leading-tight select-all">{current.name}</h4>
                  </div>

                  <div className="space-y-1">
                    <span className="text-[8px] font-black uppercase tracking-widest text-slate-400">Section Tags</span>
                    <div className="flex flex-wrap gap-1.5">
                      {(current.tags || []).map((t, i) => (
                        <span key={i} className="text-[9px] font-bold bg-slate-100 dark:bg-slate-850 border border-slate-200/50 dark:border-slate-800/50 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded-full uppercase tracking-tighter">
                          #{t}
                        </span>
                      ))}
                      <button
                        onClick={() => { setTagModalAsset(current); setNewSingleTag(''); }}
                        className="text-[9px] font-black hover:text-emerald-500 border border-dashed rounded-full px-2 py-0.5 text-slate-400 transition"
                      >
                        + TAG
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2 text-[10px] font-bold">
                    <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-850 rounded-xl flex justify-between items-center">
                      <span className="font-bold text-slate-400 uppercase text-[8px] tracking-wider">Taille Fichier</span>
                      <span className="text-slate-800 dark:text-slate-200 font-mono select-all text-xs">{current.size || '—'}</span>
                    </div>

                    <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-850 rounded-xl flex justify-between items-center">
                      <span className="font-bold text-slate-400 uppercase text-[8px] tracking-wider">Modifié le</span>
                      <span className="text-slate-700 dark:text-slate-300 font-mono select-all text-xs">{current.modified || '—'}</span>
                    </div>

                    <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-850 rounded-xl flex justify-between items-center">
                      <span className="font-bold text-slate-400 uppercase text-[8px] tracking-wider">Format Extension</span>
                      <span className="text-slate-700 dark:text-slate-300 font-mono select-all uppercase text-xs">{current.extension || '—'}</span>
                    </div>

                    {current.hash && (
                      <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-850 rounded-xl flex flex-col gap-1 items-start">
                        <span className="font-bold text-slate-400 uppercase text-[8px] tracking-wider">Empreinte Binaire MD5</span>
                        <span className="text-[9px] text-slate-500 font-mono select-all break-all leading-tight tracking-wider uppercase bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-1.5 rounded w-full">{current.hash}</span>
                      </div>
                    )}

                    <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-850 rounded-xl flex flex-col gap-1.5 items-start">
                      <span className="font-bold text-slate-400 uppercase text-[8px] tracking-wider">Chemin d'Accès local</span>
                      <span className="text-[9px] text-slate-500 font-mono select-all break-all selection:bg-emerald-500/20">{current.path}</span>
                    </div>
                  </div>
                </div>

                <div className="space-y-2 pt-4 border-t border-slate-150 dark:border-slate-800">
                  {isCAD ? (
                    <button
                      onClick={() => handleInsertCADAsset(current)}
                      className="w-full py-3.5 bg-emerald-500 hover:bg-emerald-600 text-white dark:text-slate-950 rounded-2xl font-black text-xs uppercase tracking-widest shadow-lg shadow-emerald-500/10 hover:shadow-emerald-500/20 active:scale-[0.98] transition-all flex items-center justify-center gap-2"
                    >
                      <HardDriveUpload size={14} /> INSÉRER BLOC CAD
                    </button>
                  ) : (
                    <div className="space-y-2">
                      <button
                        onClick={() => setVisualizingFile(current)}
                        className="w-full py-3 bg-emerald-500 hover:bg-emerald-600 text-white dark:text-slate-950 rounded-2xl font-black text-xs uppercase tracking-widest shadow-lg active:scale-[0.98] transition-all flex items-center justify-center gap-2"
                      >
                        <Eye size={13} /> APERÇU INTERACTIF (PRO)
                      </button>
                      <button
                        onClick={() => handleOpenFileNatively(current)}
                        className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-white rounded-2xl font-black text-[10px] uppercase tracking-widest active:scale-[0.98] transition-all flex items-center justify-center gap-2 border dark:border-slate-800/80 shadow-sm"
                      >
                        <ExternalLink size={12} /> OUVRIR LE FICHIER
                      </button>
                    </div>
                  )}
                  <p className="text-[8px] font-black text-slate-400 text-center uppercase tracking-widest leading-normal">
                    {isCAD ? "L'application l'insère directement dans AutoCAD" : "Ouvre le fichier via l'application système par défaut"}
                  </p>
                </div>
              </div>
            );
          })()}
        </div>
      </div>

      {/* Document Preview Modal */}
      {visualizingFile && (
        <DocumentVisualizer
          fileName={visualizingFile.name}
          filePath={visualizingFile.path}
          fileExtension={visualizingFile.extension || ''}
          fileSize={visualizingFile.size}
          onClose={() => setVisualizingFile(null)}
        />
      )}

      {/* Modal: Browse PC / Add or Relocate Library Folder */}
      {folderModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div>
                <span className="text-[9px] font-black uppercase tracking-widest text-emerald-500">
                  {folderModalMode === 'edit' ? 'RELOCALISER / MODIFIER' : 'AJOUTER UN RÉPERTOIRE DU PC'}
                </span>
                <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase">
                  {folderModalMode === 'edit' ? `Modifier "${editingLibrary?.name}"` : 'Configurer un dossier bibliothèque'}
                </h3>
              </div>
              <button onClick={() => setFolderModalOpen(false)} className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg">
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto custom-scrollbar flex-1">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="md:col-span-1">
                  <label className="text-[9px] font-black uppercase tracking-wider text-slate-400 block mb-1">Nom affiché</label>
                  <input
                    type="text"
                    value={modalNameInput}
                    onChange={(e) => setModalNameInput(e.target.value)}
                    placeholder="Ex: Blocs Entreprise"
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-200 outline-none focus:border-emerald-500"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="text-[9px] font-black uppercase tracking-wider text-slate-400 block mb-1">Chemin complet sur le PC</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={modalPathInput}
                      onChange={(e) => setModalPathInput(e.target.value)}
                      placeholder="Ex: D:\CAO\Bibliotheque_2026"
                      className="flex-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-mono text-slate-800 dark:text-slate-200 outline-none focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={handleNativePickFolder}
                      disabled={modalPickingNative}
                      className="px-3.5 py-2 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-60 text-white rounded-xl text-[10px] font-black uppercase tracking-wider shrink-0 flex items-center gap-1.5 transition"
                    >
                      {modalPickingNative ? <RefreshCw size={12} className="animate-spin" /> : <FolderSearch size={13} />}
                      Parcourir le PC
                    </button>
                  </div>
                </div>
              </div>

              {modalError && (
                <div className="p-3 bg-rose-500/10 border border-rose-500/25 rounded-xl text-[11px] font-bold text-rose-600 dark:text-rose-400 flex items-center gap-2">
                  <AlertCircle size={14} className="shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}

              {/* Integrated PC Filesystem Explorer */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden bg-slate-50/50 dark:bg-slate-950/60">
                <div className="p-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[9px] font-black uppercase tracking-widest text-slate-500">Explorateur PC intégré</span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {(fsBrowser?.drives || []).map((d) => (
                      <button
                        key={d.path}
                        type="button"
                        onClick={() => { setModalPathInput(d.path); loadFsDirectory(d.path); }}
                        className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-mono font-bold text-slate-700 dark:text-slate-300 hover:border-emerald-500"
                      >
                        {d.name}
                      </button>
                    ))}
                    {(fsBrowser?.quickPlaces || []).map((qp) => (
                      <button
                        key={qp.path}
                        type="button"
                        onClick={() => { setModalPathInput(qp.path); loadFsDirectory(qp.path); }}
                        className="px-2 py-0.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-[9px] font-bold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/20"
                      >
                        {qp.name}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-white dark:bg-slate-900">
                  <span className="text-[10px] font-mono text-slate-600 dark:text-slate-300 truncate">
                    {fsBrowser?.currentPath || 'Racine des lecteurs'}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    {fsBrowser?.currentPath && (
                      <button
                        type="button"
                        onClick={() => loadFsDirectory(fsBrowser.parentPath || '')}
                        className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded-lg text-[9px] font-black uppercase text-slate-600 dark:text-slate-300 flex items-center gap-1"
                      >
                        <ArrowUp size={11} /> Parent
                      </button>
                    )}
                    {fsBrowser?.currentPath && (
                      <button
                        type="button"
                        onClick={() => setModalPathInput(fsBrowser.currentPath)}
                        className="px-2.5 py-1 bg-emerald-500/15 hover:bg-emerald-500/25 rounded-lg text-[9px] font-black uppercase text-emerald-600 dark:text-emerald-400"
                      >
                        Sélectionner ce dossier
                      </button>
                    )}
                  </div>
                </div>

                <div className="max-h-52 overflow-y-auto custom-scrollbar divide-y divide-slate-100 dark:divide-slate-800/60">
                  {fsLoading ? (
                    <div className="p-6 text-center text-slate-400 text-xs flex items-center justify-center gap-2">
                      <RefreshCw size={14} className="animate-spin text-emerald-500" /> Chargement...
                    </div>
                  ) : fsError ? (
                    <div className="p-4 text-center text-[10px] font-bold text-rose-500 space-y-1">
                      <p>{fsError}</p>
                    </div>
                  ) : (fsBrowser?.directories || []).length === 0 ? (
                    <div className="p-6 text-center text-[10px] font-bold uppercase text-slate-400">
                      Aucun sous-dossier visible ici
                    </div>
                  ) : (
                    (fsBrowser?.directories || []).map((dir) => (
                      <button
                        key={dir.path}
                        type="button"
                        onClick={() => {
                          setModalPathInput(dir.path);
                          if (!modalNameInput.trim() && folderModalMode === 'add') {
                            setModalNameInput(dir.name);
                          }
                          loadFsDirectory(dir.path);
                        }}
                        className="w-full px-3.5 py-2 text-left hover:bg-emerald-500/5 flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200 transition"
                      >
                        <span className="flex items-center gap-2 truncate">
                          <Folder size={14} className="text-amber-400 shrink-0" />
                          <span className="truncate">{dir.name}</span>
                        </span>
                        <ChevronRight size={13} className="text-slate-400 shrink-0" />
                      </button>
                    ))
                  )}
                </div>
              </div>
            </div>

            <div className="p-5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30 flex items-center justify-between gap-3">
              <span className="text-[9px] font-bold text-slate-400 uppercase">
                {folderModalMode === 'edit'
                  ? 'Les tags, favoris et collections associés seront migrés automatiquement.'
                  : 'Ce chemin restera sauvegardé entre vos sessions.'}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setFolderModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-wider bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={handleSaveFolderModal}
                  disabled={modalSaving || !modalPathInput.trim()}
                  className="px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-wider bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white flex items-center gap-1.5"
                >
                  {modalSaving ? <RefreshCw size={12} className="animate-spin" /> : <Check size={13} />}
                  {folderModalMode === 'edit' ? 'Mettre à jour le chemin' : 'Enregistrer et ouvrir'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Create Virtual Collection */}
      {collectionModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-md p-6 space-y-4 shadow-2xl">
            <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-white">Nouvelle collection virtuelle</h4>
            <input
              type="text"
              autoFocus
              value={newCollectionName}
              onChange={(e) => setNewCollectionName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleConfirmCreateCollection(); }}
              placeholder="Ex: Mobilier Bureau, Électricité..."
              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5 text-xs font-bold text-slate-800 dark:text-white outline-none focus:border-emerald-500"
            />
            <div className="flex justify-end gap-2">
              <button onClick={() => setCollectionModalOpen(false)} className="px-4 py-2 rounded-xl text-[10px] font-black uppercase bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">Annuler</button>
              <button onClick={handleConfirmCreateCollection} disabled={!newCollectionName.trim()} className="px-4 py-2 rounded-xl text-[10px] font-black uppercase bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white">Créer</button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Add Tag to Single Asset */}
      {tagModalAsset && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-md p-6 space-y-4 shadow-2xl">
            <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-white">Ajouter un tag à "{tagModalAsset.name}"</h4>
            <input
              type="text"
              autoFocus
              value={newSingleTag}
              onChange={(e) => setNewSingleTag(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleConfirmSingleTag(); }}
              placeholder="Ex: standard-2026, mobilier..."
              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5 text-xs font-bold text-slate-800 dark:text-white outline-none focus:border-emerald-500"
            />
            <div className="flex justify-end gap-2">
              <button onClick={() => setTagModalAsset(null)} className="px-4 py-2 rounded-xl text-[10px] font-black uppercase bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">Annuler</button>
              <button onClick={handleConfirmSingleTag} disabled={!newSingleTag.trim()} className="px-4 py-2 rounded-xl text-[10px] font-black uppercase bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white">Ajouter</button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Reusable Confirmation */}
      {confirmDialog && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-md p-6 space-y-4 shadow-2xl">
            <h4 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">{confirmDialog.title}</h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{confirmDialog.message}</p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirmDialog(null)} className="px-4 py-2 rounded-xl text-[10px] font-black uppercase bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">Annuler</button>
              <button
                onClick={async () => {
                  const fn = confirmDialog.onConfirm;
                  setConfirmDialog(null);
                  try {
                    await fn();
                  } catch (e) {
                    addToast(getErrorMessage(e, 'Erreur lors de la confirmation.'), 'error');
                  }
                }}
                className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase text-white ${confirmDialog.danger ? 'bg-rose-600 hover:bg-rose-700' : 'bg-emerald-500 hover:bg-emerald-600'}`}
              >
                {confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default LibraryView;
