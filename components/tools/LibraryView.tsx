import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Search, Grid, List as ListIcon, Star, Filter, Folder, 
  ChevronRight, HardDrive, Box, Info, AlertTriangle, 
  Trash2, ShieldCheck, Tag, Fingerprint, Database,
  ArrowRight, FileCode, RefreshCw, Briefcase,
  History, Plus, User, Clock, CheckCircle2, Bookmark,
  GitMerge, ArrowLeftRight, Sparkles, TrendingUp, ArrowUpCircle,
  FolderPlus, Check, X, FileText, Monitor, Eye, 
  FileSpreadsheet, FileDigit, FileType, FileArchive, FolderOpen,
  ChevronLeft, HardDriveDownload, Rotate3d as Rotate3D, GitBranch,
  Wand2, BrainCircuit, ShieldAlert, Zap, Sparkle, Brain,
  Layers, ExternalLink, HardDriveUpload
} from 'lucide-react';
import { CADService } from '../../bridge';
import AssetVisualizer from './AssetVisualizer';
import DocumentVisualizer from './DocumentVisualizer';
import { useToast } from '../ToastContext';

interface Asset {
  id: string;
  name: string;
  path: string;
  tags?: string[];
  attributes: Record<string, string>;
  isFolder?: boolean;
  extension?: string;
  category?: string;
  mainCategory?: string; // e.g. CAO, Documents, Tableurs...
  size?: string;
  modified?: string;
  isFavorite?: boolean;
  relativeDir?: string;
  hash?: string; // MD5 content signature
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

const LibraryView: React.FC<{ isDarkMode: boolean }> = ({ isDarkMode }) => {
  const { addToast } = useToast();
  
  // Navigation & Tabs
  const [activeTab, setActiveTab] = useState<'cloud' | 'local' | 'history' | 'duplicates' | 'trash'>('cloud');
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('table');

  // Cloud lists
  const [assets, setAssets] = useState<Asset[]>([]);
  const [selectedAsset, setSelectedAsset] = useState<Asset | null>(null);

  // Dynamic Virtual Collections State
  const [virtualCollections, setVirtualCollections] = useState<Record<string, string[]>>({});
  const [activeCollectionName, setActiveCollectionName] = useState<string | null>(null);

  // Local Explorer lists
  const [localPath, setLocalPath] = useState('library_source');
  const [localItems, setLocalItems] = useState<Asset[]>([]);
  const [selectedLocalAsset, setSelectedLocalAsset] = useState<Asset | null>(null);
  const [recursive, setRecursive] = useState(true);
  const [localCategoryFilter, setLocalCategoryFilter] = useState<string>('ALL'); // ALL, CAD, DOC, TABLEUR, ZIP, IMAGE

  // Multi-selection for Mass Actions
  const [selectedLocalIds, setSelectedLocalIds] = useState<string[]>([]);
  
  // Smarts: Duplicate Groups state
  const [duplicateGroups, setDuplicateGroups] = useState<DuplicateGroup[]>([]);
  const [selectedDuplicateHash, setSelectedDuplicateHash] = useState<string | null>(null);
  const [duplicateAlgo, setDuplicateAlgo] = useState<'sha256' | 'md5'>('sha256');

  // Smarts: Smart Trash list
  const [trashItems, setTrashItems] = useState<TrashItem[]>([]);
  const [selectedTrashIds, setSelectedTrashIds] = useState<string[]>([]);

  // Version Control & Audits
  const [auditItems, setAuditItems] = useState<any[]>([]);

  // Batch action popover inputs
  const [batchTagsInput, setBatchTagsInput] = useState('');
  const [batchCollAssign, setBatchCollAssign] = useState('');
  const [visualizingFile, setVisualizingFile] = useState<Asset | null>(null);

  // 1. Fetch Cloud Assets
  const fetchCloudAssets = async () => {
    setLoading(true);
    try {
      const data = await CADService.getLibraryAssets();
      setAssets(data);
    } catch (e) { 
      console.error(e);
      addToast("Erreur lors de la récupération des blocs Cloud.", "error");
    } finally { 
      setLoading(false); 
    }
  };

  // 2. Fetch Local Explorer Contents
  const fetchLocalLibraryContents = async () => {
    setLoading(true);
    try {
      const data = await CADService.getLocalLibraryContent(localPath, recursive);
      setLocalItems(data);
    } catch (e) {
      console.error(e);
      addToast(`Échec du scan du dossier "${localPath}".`, "error");
    } finally {
      setLoading(false);
    }
  };

  // 3. Fetch Audit Items
  const fetchAuditData = async () => {
    setLoading(true);
    try {
      const data = await CADService.runVersionAudit();
      setAuditItems(data || []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  // 4. Fetch Duplicates
  const fetchDuplicates = async () => {
    setLoading(true);
    try {
      const groups = await CADService.getAllDuplicates(localPath, duplicateAlgo);
      setDuplicateGroups(groups || []);
      if (groups && groups.length > 0) {
        setSelectedDuplicateHash(groups[0].hash);
      } else {
        setSelectedDuplicateHash(null);
      }
    } catch (e) {
      console.error(e);
      addToast("Erreur lors de l'analyse des doublons binaire.", "error");
    } finally {
      setLoading(false);
    }
  };

  // 5. Fetch Smart Trash
  const fetchTrashItems = async () => {
    setLoading(true);
    try {
      const items = await CADService.getTrashItems();
      setTrashItems(items || []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  // 6. Fetch Virtual Collections
  const fetchVirtualCollections = async () => {
    try {
      const colls = await CADService.getVirtualCollections();
      setVirtualCollections(colls || {});
    } catch (e) {
      console.error(e);
    }
  };

  // Central Sync Loader
  const syncAllData = () => {
    fetchVirtualCollections();
    if (activeTab === 'cloud') {
      fetchCloudAssets();
    } else if (activeTab === 'local') {
      fetchLocalLibraryContents();
    } else if (activeTab === 'history') {
      fetchAuditData();
    } else if (activeTab === 'duplicates') {
      fetchDuplicates();
    } else if (activeTab === 'trash') {
      fetchTrashItems();
    }
    // Reset selection lists
    setSelectedAsset(null);
    setSelectedLocalAsset(null);
    setSelectedLocalIds([]);
    setSelectedTrashIds([]);
  };

  // Trigger effect on navigations
  useEffect(() => {
    syncAllData();
  }, [activeTab, localPath, recursive, duplicateAlgo]);

  // Browse local workspace directories using eel
  const handleBrowseSystemFolder = async () => {
    try {
      const path = await CADService.browseLocalFolder();
      if (path) {
        setLocalPath(path);
        addToast(`Dossier actif configuré : ${path}`, "info");
      }
    } catch (e) {
      console.error(e);
      addToast("Sélection de dossier système active.", "info");
    }
  };

  // Process Inserting block to AutoCAD
  const handleInsertCADAsset = async (asset: Asset) => {
    setLoading(true);
    try {
      const res = await CADService.insertCADBlock(asset.path);
      if (res.success) {
        addToast(`[Contrôle AutoCAD] Fichier inséré comme bloc '${res.blockName}' !`, "success");
        await CADService.logInsertion(res.blockName);
      } else {
        addToast("Impossible d'insérer le bloc dans AutoCAD.", "error");
      }
    } catch (e) {
      console.error(e);
      addToast(`Insertion AutoCAD impossible : ${e instanceof Error ? e.message : String(e)}`, "error");
    } finally {
      setLoading(false);
    }
  };

  // Process opening with default Windows Application
  const handleOpenFileNatively = async (asset: Asset) => {
    setLoading(true);
    try {
      const res = await CADService.openFileDefault(asset.path);
      if (res.success) {
        addToast(`Ouverture système réussie pour '${asset.name}' !`, "success");
      } else {
        addToast(`Erreur système : ${res.error || "Fichier inaccessible"}`, "error");
      }
    } catch (e: any) {
      console.error(e);
      addToast(`Ouverture impossible : ${e?.message || String(e)}`, "error");
    } finally {
      setLoading(false);
    }
  };

  // Process block update inside drawing sessions
  const handleUpdateDrawingBlock = async (name: string) => {
    setLoading(true);
    try {
      const res = await CADService.updateAsset(name);
      if (res.success) {
        addToast(`[AutoCAD] Tous les blocs '${name}' ont été rafraîchis à la version standard !`, "success");
        fetchAuditData();
      } else {
        addToast(`Mise à jour impossible : ${res.error || 'réponse inattendue du bridge AutoCAD'}`, "error");
      }
    } catch (e: any) {
      console.error(e);
      addToast(`Mise à jour impossible : ${e?.message || String(e)}`, "error");
    } finally {
      setLoading(false);
    }
  };

  // Collections triggers
  const handleCreateCollection = async () => {
    const name = prompt("Saisissez le nom de la nouvelle collection virtuelle :");
    if (name && name.trim()) {
      const colls = await CADService.createVirtualCollection(name.trim());
      setVirtualCollections(colls);
      addToast(`Collection virtuelle "${name}" créée avec succès.`, "success");
    }
  };

  const handleDeleteCollection = async (name: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (confirm(`Voulez-vous supprimer la collection virtuelle "${name}" ? (Aucun fichier ne sera supprimé du disque)`)) {
      const colls = await CADService.deleteVirtualCollection(name);
      setVirtualCollections(colls);
      if (activeCollectionName === name) {
        setActiveCollectionName(null);
      }
      addToast(`Collection "${name}" supprimée.`, "info");
    }
  };

  // Smart Trash Actions
  const handleMoveToTrashSingle = async (asset: Asset, e: React.MouseEvent) => {
    e.stopPropagation();
    if (confirm(`Mettre ${asset.name} à la Corbeille KJL sécurisée ?`)) {
      setLoading(true);
      const res = await CADService.moveToTrash([asset.path]);
      if (res.success) {
        addToast(`"${asset.name}" déplacé dans la corbeille intelligente (.kjl_trash). Restauration possible en un clic.`, "success");
        syncAllData();
      } else {
        addToast("Erreur lors de la suppression.", "error");
      }
      setLoading(false);
    }
  };

  const handleEmptyTrash = async () => {
    if (confirm("Êtes-vous sûr de vouloir vider définitivement la corbeille ? Cette action est irréversible et supprimera physiquement les fichiers du disque.")) {
      setLoading(true);
      await CADService.emptyTrash();
      addToast("La corbeille a été vidée définitivement.", "success");
      syncAllData();
    }
  };

  const handleRestoreSelectedTrash = async () => {
    if (selectedTrashIds.length === 0) return;
    setLoading(true);
    const res = await CADService.restoreFromTrash(selectedTrashIds);
    if (res.success) {
      addToast(`${res.count} fichiers restaurés à leur emplacement d'origine avec succès.`, "success");
      syncAllData();
    } else {
      addToast("Erreur de restauration.", "error");
    }
    setLoading(false);
  };

  // Batch actions on local files
  const getSelectedFilesPaths = (): string[] => {
    return localItems.filter(item => selectedLocalIds.includes(item.id)).map(item => item.path);
  };

  const handleBatchAddTags = async () => {
    if (!batchTagsInput.trim() || selectedLocalIds.length === 0) return;
    const cleanTags = batchTagsInput.split(',').map(t => t.trim()).filter(Boolean);
    if (cleanTags.length === 0) return;

    setLoading(true);
    const paths = getSelectedFilesPaths();
    const res = await CADService.batchAddTags(paths, cleanTags);
    if (res.success) {
      addToast(`Tags ajoutés à ${paths.length} fichiers simultanément.`, "success");
      setBatchTagsInput('');
      setSelectedLocalIds([]);
      syncAllData();
    } else {
      addToast("Erreur lors de l'attribution des tags.", "error");
    }
    setLoading(false);
  };

  const handleBatchAddToCollection = async () => {
    if (!batchCollAssign || selectedLocalIds.length === 0) return;
    setLoading(true);
    const paths = getSelectedFilesPaths();
    const colls = await CADService.addToVirtualCollection(batchCollAssign, paths);
    setVirtualCollections(colls);
    addToast(`${paths.length} fichiers ajoutés virtuellement dans la collection "${batchCollAssign}".`, "success");
    setBatchCollAssign('');
    setSelectedLocalIds([]);
    syncAllData();
    setLoading(false);
  };

  const handleBatchMoveToTrash = async () => {
    if (selectedLocalIds.length === 0) return;
    if (confirm(`Déplacer les ${selectedLocalIds.length} fichiers sélectionnés vers la corbeille intelligente ?`)) {
      setLoading(true);
      const paths = getSelectedFilesPaths();
      const res = await CADService.moveToTrash(paths);
      if (res.success) {
        addToast(`${res.count} fichiers transférés à la Corbeille KJL sécurisée (.kjl_trash).`, "success");
        setSelectedLocalIds([]);
        syncAllData();
      } else {
        addToast("Erreur lors du déplacement global.", "error");
      }
      setLoading(false);
    }
  };

  const toggleSelectAllLocal = () => {
    if (selectedLocalIds.length === filteredLocalAssets.length) {
      setSelectedLocalIds([]);
    } else {
      setSelectedLocalIds(filteredLocalAssets.map(item => item.id));
    }
  };

  const toggleSelectLocalId = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (selectedLocalIds.includes(id)) {
      setSelectedLocalIds(selectedLocalIds.filter(item => item !== id));
    } else {
      setSelectedLocalIds([...selectedLocalIds, id]);
    }
  };

  // Filter Cloud Assets
  const filteredCloudAssets = useMemo(() => {
    let result = assets;
    if (activeCollectionName) {
      const allowedPaths = virtualCollections[activeCollectionName] || [];
      result = assets.filter(a => allowedPaths.includes(a.path) || a.name.toLowerCase().includes(activeCollectionName.toLowerCase()) || (a.tags && a.tags.some(t => activeCollectionName.toLowerCase().includes(t.toLowerCase()))));
    }
    return result.filter(a => a.name.toLowerCase().includes(searchQuery.toLowerCase()));
  }, [assets, searchQuery, activeCollectionName, virtualCollections]);

  // Filter Local Assets
  const filteredLocalAssets = useMemo(() => {
    let result = localItems;

    // Filter by collection if sidebar active
    if (activeCollectionName) {
      const allowedPaths = virtualCollections[activeCollectionName] || [];
      // Normalize comparison path relative to library_source
      result = result.filter(item => {
        const normalizedItemPath = item.path.replace(/\\/g, '/');
        return allowedPaths.some(ap => {
          const normAp = ap.replace(/\\/g, '/');
          return normalizedItemPath.endsWith(normAp) || item.path.includes(ap);
        });
      });
    }

    // Filter by category
    if (localCategoryFilter !== 'ALL') {
      result = result.filter(item => {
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

    // Filter by text search query
    return result.filter(a => a.name.toLowerCase().includes(searchQuery.toLowerCase()) || (a.relativeDir && a.relativeDir.toLowerCase().includes(searchQuery.toLowerCase())));
  }, [localItems, searchQuery, localCategoryFilter, activeCollectionName, virtualCollections]);

  // Split selected group items for the duplicates view
  const activeDuplicateGroupItems = useMemo(() => {
    if (!selectedDuplicateHash) return [];
    const group = duplicateGroups.find(g => g.hash === selectedDuplicateHash);
    return group ? group.items : [];
  }, [duplicateGroups, selectedDuplicateHash]);

  // Translate extensions to color themes and icons
  const getFileCategorySpecs = (asset: { extension?: string; isFolder?: boolean; category?: string }) => {
    if (asset.isFolder) {
      return {
        icon: <Folder className="text-amber-400 fill-amber-400/20" size={24} />,
        color: 'border-amber-500/20 bg-amber-500/5 text-amber-600 dark:text-amber-400',
        label: 'DOSSIER'
      };
    }
    
    const ext = asset.extension?.toLowerCase() || '';
    if (['.dwg', '.dxf', '.dwf'].includes(ext)) {
      return {
        icon: <Box className="text-emerald-500" size={24} />,
        color: 'border-emerald-500/20 bg-emerald-500/5 text-emerald-600 dark:text-emerald-400',
        label: 'CAO CAD'
      };
    }
    if (ext === '.pdf') {
      return {
        icon: <FileText className="text-rose-500" size={24} />,
        color: 'border-rose-500/20 bg-rose-500/5 text-rose-600 dark:text-rose-400',
        label: 'PDF DOCUMENT'
      };
    }
    if (['.docx', '.doc', '.txt'].includes(ext)) {
      return {
        icon: <FileType className="text-blue-500" size={24} />,
        color: 'border-blue-500/20 bg-blue-500/5 text-blue-600 dark:text-blue-400',
        label: 'TEXTE WRITER'
      };
    }
    if (['.xlsx', '.xls', '.csv'].includes(ext)) {
      return {
        icon: <FileSpreadsheet className="text-teal-500" size={24} />,
        color: 'border-teal-500/20 bg-teal-500/5 text-teal-600 dark:text-teal-400',
        label: 'TABLEUR EXCEL'
      };
    }
    if (['.zip', '.rar', '.7z'].includes(ext)) {
      return {
        icon: <FileArchive className="text-orange-500" size={24} />,
        color: 'border-orange-500/20 bg-orange-500/5 text-orange-600 dark:text-orange-400',
        label: 'ARCHIVE ZIP'
      };
    }
    if (['.png', '.jpg', '.jpeg', '.bmp'].includes(ext)) {
      return {
        icon: <Monitor className="text-indigo-500" size={24} />,
        color: 'border-indigo-500/20 bg-indigo-500/5 text-indigo-600 dark:text-indigo-400',
        label: 'ILLUSTRATION'
      };
    }

    return {
      icon: <FileCode className="text-slate-400" size={24} />,
      color: 'border-slate-500/10 bg-slate-500/5 text-slate-500 dark:text-slate-400',
      label: 'DOCUMENT'
    };
  };

  const handleFolderClick = (path: string) => {
    setLocalPath(path);
  };

  // Compute directory crumbs
  const breadcrumbs = useMemo(() => {
    const parts = localPath.split(/[/\\]/);
    let cumulative = '';
    return parts.filter(Boolean).map((p, idx) => {
      cumulative += (idx === 0 ? '' : '/') + p;
      return { name: p, path: cumulative };
    });
  }, [localPath]);

  // Navigate back
  const handleGoUpDir = () => {
    const parts = localPath.split(/[/\\]/);
    if (parts.length > 1) {
      parts.pop();
      setLocalPath(parts.join('/'));
    } else {
      setLocalPath('library_source');
    }
  };

  return (
    <div className="flex h-full gap-6 animate-in fade-in duration-300">
      
      {/* 1. Left Sidebar: Navigator & Intelligent Tabs */}
      <div className="w-64 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden flex flex-col shadow-xl shrink-0">
        <div className="p-5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/20">
          <span className="text-[10px] font-black text-rose-500 dark:text-rose-400 uppercase tracking-widest block mb-1">PRO TOOL SYSTEM</span>
          <h2 className="text-xs font-black text-slate-800 dark:text-slate-100 uppercase tracking-wider">KJL Navigator v5.0</h2>
        </div>
        
        <div className="flex-1 p-4 space-y-1.5 overflow-y-auto custom-scrollbar">
          <button 
            onClick={() => { setActiveTab('cloud'); setActiveCollectionName(null); }}
            className={`w-full flex items-center gap-3 p-3 rounded-2xl text-xs font-bold transition-all border ${activeTab === 'cloud' && !activeCollectionName ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20' : 'text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 border-transparent'}`}
          >
            <Database size={15} /> All Cloud Assets
          </button>
          
          <button 
            onClick={() => { setActiveTab('local'); setActiveCollectionName(null); }}
            className={`w-full flex items-center gap-3 p-3 rounded-2xl text-xs font-bold transition-all border ${activeTab === 'local' && !activeCollectionName ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20' : 'text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 border-transparent'}`}
          >
            <HardDrive size={15} /> Expl. Dossier (Walk)
          </button>
          
          <button 
            onClick={() => { setActiveTab('history'); setActiveCollectionName(null); }}
            className={`w-full flex items-center gap-3 p-3 rounded-2xl text-xs font-bold transition-all border ${activeTab === 'history' ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20' : 'text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 border-transparent'}`}
          >
            <GitMerge size={15} /> Contrôle Version (Audit)
          </button>

          {/* New Smarts: Duplicate Fingerprint Hashing */}
          <button 
            onClick={() => { setActiveTab('duplicates'); setActiveCollectionName(null); }}
            className={`w-full flex items-center gap-3 p-3 rounded-2xl text-xs font-bold transition-all border ${activeTab === 'duplicates' ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20' : 'text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 border-transparent'}`}
          >
            <Fingerprint size={15} className="text-rose-500" /> Doublons par Empreinte
          </button>

          {/* New Smarts: Smart Trash */}
          <button 
            onClick={() => { setActiveTab('trash'); setActiveCollectionName(null); }}
            className={`w-full flex items-center justify-between p-3 rounded-2xl text-xs font-bold transition-all border ${activeTab === 'trash' ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20' : 'text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 border-transparent'}`}
          >
            <div className="flex items-center gap-3">
              <Trash2 size={15} className="text-amber-500 animate-pulse" /> <span>Corbeille Sécurisée</span>
            </div>
            {trashItems.length > 0 && (
              <span className="text-[9px] bg-amber-500/20 text-amber-600 dark:text-amber-400 px-1.5 py-0.5 rounded-full font-black">{trashItems.length}</span>
            )}
          </button>

          {/* Collections List */}
          <div className="mt-8 pt-6 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center justify-between mb-3 px-2">
              <span className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest flex items-center gap-1">
                <Bookmark size={10} className="text-emerald-500" /> Collections Virtuelles
              </span>
              <button 
                onClick={handleCreateCollection} 
                className="text-emerald-500 hover:text-emerald-600 p-1 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors" 
                title="Créer une collection virtuelle"
              >
                <Plus size={14} />
              </button>
            </div>

            <div className="space-y-1">
              <button 
                onClick={() => { setActiveCollectionName(null); }}
                className={`w-full flex items-center gap-3 p-2.5 rounded-xl text-xs font-semibold transition-all ${activeCollectionName === null ? 'bg-slate-100 dark:bg-slate-800/50 text-slate-900 dark:text-white' : 'text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800'}`}
              >
                <Grid size={13} /> Tous les composants
              </button>
              
              {Object.keys(virtualCollections).map(name => (
                <button 
                  key={name}
                  onClick={() => { setActiveCollectionName(name); if (activeTab === 'cloud' || activeTab === 'history') { } else { setActiveTab('local'); } }}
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
        <div className="p-4 bg-slate-50 dark:bg-slate-950/40 border-t border-slate-100 dark:border-slate-800 flex items-center gap-3">
          <div className={`w-2.5 h-2.5 rounded-full ${assets.length > 0 ? 'bg-emerald-500' : 'bg-slate-400'}`} />
          <span className="text-[9px] font-bold text-slate-500 uppercase">BIBLIOTHÈQUE LOCALE : {assets.length} FICHIER(S) INDEXÉ(S)</span>
        </div>
      </div>

      {/* 2. Center Panel: Listing and Operations */}
      <div className="flex-1 flex flex-col gap-6 overflow-hidden relative">
        <div className="flex-grow flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] shadow-2xl overflow-hidden relative">
          
          {/* Header Actions & Search Bar */}
          <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex flex-col gap-4 bg-slate-50/50 dark:bg-slate-950/10">
            <div className="flex items-center justify-between gap-4">
              <div className="relative flex-1 group">
                <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-emerald-500 transition-colors" />
                <input 
                  type="text" 
                  placeholder={
                    activeTab === 'duplicates' 
                      ? "Filtrer les doublons..." 
                      : activeTab === 'trash'
                        ? "Rechercher dans la corbeille..."
                        : activeTab === 'local' 
                          ? "Rechercher dans tous les sous-dossiers..." 
                          : "Filtrer les blocs de la bibliothèque..."
                  } 
                  value={searchQuery} 
                  onChange={(e) => setSearchQuery(e.target.value)} 
                  className="w-full bg-slate-100/50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl py-3 pl-11 pr-4 text-xs font-bold text-slate-800 dark:text-slate-200 outline-none focus:ring-1 focus:ring-emerald-500/50 transition-all" 
                />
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
                
                {/* Path Selector UI */}
                <div className="flex items-center gap-3">
                  <button 
                    onClick={handleBrowseSystemFolder} 
                    className="flex items-center gap-2 py-2 px-3.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 rounded-xl border border-slate-200 dark:border-slate-700 text-[10px] font-black uppercase transition-all shadow-sm shrink-0"
                  >
                    <FolderOpen size={13} className="text-emerald-500" /> PARCOURIR DOSSIER
                  </button>

                  <div className="flex-1 bg-slate-100/30 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 flex items-center gap-1.5 overflow-x-auto min-w-0 text-[10px] font-bold text-slate-500 custom-scrollbar">
                    <span className="text-emerald-500 shrink-0 uppercase">ACCÈS :</span>
                    {breadcrumbs.map((crumb, index) => (
                      <React.Fragment key={index}>
                        {index > 0 && <ChevronRight size={12} className="text-slate-300 dark:text-slate-700" />}
                        <button 
                          onClick={() => handleFolderClick(crumb.path)} 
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

                {/* Local Category Pill Selectors */}
                <div className="flex items-center gap-2 overflow-x-auto py-1 shrink-0 scrollbar-none">
                  <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest mr-1">Formats :</span>
                  {[
                    { id: 'ALL', label: 'Tout explorer' },
                    { id: 'CAD', label: 'Dessins CAO (DWG, DXF)' },
                    { id: 'DOC', label: 'Documents (PDF, Word, TXT)' },
                    { id: 'TABLEUR', label: 'Tableurs (Excel, CSV)' },
                    { id: 'ZIP', label: 'Archives (Zip, Rar)' },
                    { id: 'IMAGE', label: 'Images (PNG, JPG)' }
                  ].map(f => (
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
                  className="text-[9px] bg-slate-100 border hover:bg-slate-200 text-slate-500 px-2 py-0.5 rounded-md font-bold text-[9px] transition uppercase tracking-wider"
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
                {/* 1. CLOUD TAB LIST */}
                {activeTab === 'cloud' && (
                  viewMode === 'grid' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
                      {filteredCloudAssets.map(asset => {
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
                            className={`group relative bg-white dark:bg-slate-950 border rounded-2xl p-4 transition-all hover:translate-y-[-2px] cursor-pointer shadow-sm ${isSelected ? 'border-emerald-500 bg-emerald-55/10 dark:bg-emerald-500/[0.02]' : 'border-slate-200 dark:border-slate-800 hover:border-emerald-500/30'}`}
                          >
                            <div className="aspect-square bg-slate-50 dark:bg-slate-900/60 rounded-xl mb-3 flex items-center justify-center relative shadow-inner">
                              {specs.icon}
                              {asset.isFavorite && (
                                <Star className="absolute top-2.5 right-2.5 text-amber-500 fill-amber-500" size={13} />
                              )}
                            </div>
                            <div>
                              <div className="flex items-start justify-between gap-1">
                                <h5 className="text-[11px] font-extrabold text-slate-800 dark:text-slate-200 truncate uppercase tracking-tight group-hover:text-emerald-500 transition-colors w-full">{asset.name}</h5>
                              </div>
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
                    /* Table View for Cloud */
                    <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                            <th className="p-3 text-[10px] font-black text-slate-400 uppercase tracking-wider">Asset Nom</th>
                            <th className="p-3 text-[10px] font-black text-slate-400 uppercase tracking-wider">Format</th>
                            <th className="p-3 text-[10px] font-black text-slate-400 uppercase tracking-wider">Taille</th>
                            <th className="p-3 text-[10px] font-black text-slate-400 uppercase tracking-wider">Classification</th>
                            <th className="p-3 text-[10px] font-black text-slate-400 uppercase tracking-wider text-right">Insertion</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredCloudAssets.map(asset => {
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
                                className={`border-b last:border-0 border-slate-150 dark:border-slate-850 hover:bg-slate-50/50 dark:hover:bg-slate-950/20 cursor-pointer text-[11px] ${isSelected ? 'bg-emerald-50/25 dark:bg-emerald-500/[0.02]' : ''}`}
                              >
                                <td className="p-3 font-semibold text-slate-800 dark:text-slate-200 uppercase flex items-center gap-2">
                                  {specs.icon} <span>{asset.name}</span>
                                </td>
                                <td className="p-3 font-mono text-slate-500">{asset.extension || '.dwg'}</td>
                                <td className="p-3 text-slate-500">{asset.size}</td>
                                <td className="p-3">
                                  <span className={`px-2 py-0.5 rounded text-[8px] font-black uppercase border ${specs.color}`}>
                                    {specs.label}
                                  </span>
                                </td>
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

                {/* 2. LOCAL TAB LIST (WITH REAL DYNAMIC os.walk AND BATCH SELECTION) */}
                {activeTab === 'local' && (
                  filteredLocalAssets.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-16 text-slate-400">
                      <FolderOpen size={40} className="mb-3 opacity-20" />
                      <span className="text-[10px] font-bold uppercase tracking-widest">Aucun fichier trouvé</span>
                      <p className="text-[9px] text-slate-400 mt-1 max-w-xs text-center uppercase tracking-tighter">Vérifiez les critères ou le scanner récursif.</p>
                    </div>
                  ) : (
                    viewMode === 'grid' ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
                        {filteredLocalAssets.map(asset => {
                          const specs = getFileCategorySpecs(asset);
                          const isSelected = selectedLocalAsset?.id === asset.id;
                          const isChecked = selectedLocalIds.includes(asset.id);
                          return (
                            <div 
                              key={asset.id} 
                              onClick={() => setSelectedLocalAsset(asset)}
                              onDoubleClick={() => {
                                if (['.dwg', '.dxf', '.dwf'].includes(asset.extension || '')) {
                                  handleInsertCADAsset(asset);
                                } else {
                                  setVisualizingFile(asset);
                                }
                              }}
                              className={`group relative bg-white dark:bg-slate-950 border rounded-2xl p-4 transition-all hover:translate-y-[-2px] cursor-pointer shadow-sm ${isChecked ? 'border-emerald-500 bg-emerald-550/[0.03] ring-1 ring-emerald-500' : isSelected ? 'border-indigo-400 bg-slate-50 dark:bg-slate-900/40' : 'border-slate-200 dark:border-slate-800 hover:border-emerald-500/30'}`}
                            >
                              {/* Checkbox Overlay for multi-selection */}
                              <div className="absolute top-3 left-3 z-10" onClick={(e) => toggleSelectLocalId(asset.id, e)}>
                                <div className={`w-4 h-4 rounded border flex items-center justify-center transition-all ${isChecked ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'}`}>
                                  {isChecked && <Check size={11} strokeWidth={3} />}
                                </div>
                              </div>

                              <div className="aspect-square bg-slate-50 dark:bg-slate-900/60 rounded-xl mb-3 flex items-center justify-center relative shadow-inner pt-4">
                                {specs.icon}
                              </div>
                              <div className="space-y-1">
                                <h5 className="text-[11px] font-extrabold text-slate-800 dark:text-slate-200 truncate uppercase mt-1 group-hover:text-emerald-500 transition-colors" title={asset.name}>
                                  {asset.name}
                                </h5>
                                
                                {asset.tags && asset.tags.length > 0 && (
                                  <div className="flex flex-wrap gap-1 py-1">
                                    {asset.tags.map((t, i) => (
                                      <span key={i} className="text-[7px] bg-slate-100 dark:bg-slate-850 px-1 py-0.2 rounded font-black text-slate-400 uppercase tracking-tighter">#{t}</span>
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
                                  <span className={`px-1.5 py-0.5 rounded text-[7px] font-black uppercase border border-box leading-none ${specs.color}`}>
                                    {specs.label}
                                  </span>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      /* Table View for Local (Realistic file systems manager with multiple select checkboxes) */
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
                            {filteredLocalAssets.map(asset => {
                              const specs = getFileCategorySpecs(asset);
                              const isSelected = selectedLocalAsset?.id === asset.id;
                              const isChecked = selectedLocalIds.includes(asset.id);
                              
                              return (
                                <tr 
                                  key={asset.id} 
                                  onClick={() => setSelectedLocalAsset(asset)}
                                  onDoubleClick={() => {
                                    if (['.dwg', '.dxf', '.dwf'].includes(asset.extension || '')) handleInsertCADAsset(asset);
                                    else setVisualizingFile(asset);
                                  }}
                                  className={`border-b last:border-0 border-slate-150 dark:border-slate-850 hover:bg-slate-50/50 dark:hover:bg-slate-950/20 cursor-pointer text-[11px] ${isChecked ? 'bg-emerald-500/[0.03]' : isSelected ? 'bg-slate-55' : ''}`}
                                >
                                  <td className="p-3 text-center" onClick={(e) => e.stopPropagation()}>
                                    <input 
                                      type="checkbox"
                                      checked={isChecked}
                                      onChange={(e) => toggleSelectLocalId(asset.id, e as any)}
                                      className="rounded border-slate-300 text-emerald-500 focus:ring-emerald-500 h-3 w-3 accent-emerald-500 cursor-pointer"
                                    />
                                  </td>
                                  <td className="p-3 font-semibold text-slate-800 dark:text-slate-200 uppercase flex items-center gap-2">
                                    {specs.icon} <span className="truncate max-w-[160px]" title={asset.name}>{asset.name}</span>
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
                                        {asset.tags.map((t, idx) => (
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
                                  <td className="p-3 font-mono text-slate-450">{asset.modified || 'Inconnu'}</td>
                                  <td className="p-3 text-right" onClick={(e) => e.stopPropagation()}>
                                    <button 
                                      onClick={(e) => handleMoveToTrashSingle(asset, e)} 
                                      className="p-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-rose-500/15 text-slate-400 hover:text-rose-500 rounded-lg transition"
                                      title="Placer dans la Smart trash (.kjl_trash)"
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )
                  )
                )}

                {/* 3. NEW SMARTS: DUPLICATE BY BINARY FINGERPRINT FOLDER ANALYZER */}
                {activeTab === 'duplicates' && (
                  <div className="space-y-6">
                    {/* Hashing Algorithm Selection Bar */}
                    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-sm gap-4 transition-all">
                      <div className="space-y-1">
                        <h4 className="text-xs font-black text-slate-800 dark:text-white uppercase tracking-wider flex items-center gap-2">
                          <Fingerprint size={16} className="text-rose-500 animate-pulse" />
                          ALGORITHME DE SIGNATURE BINAIRE
                        </h4>
                        <p className="text-[10px] text-slate-400 dark:text-slate-550 uppercase font-black">
                          Compare le contenu binaire réel des fichiers indépendamment du nom ou de l'emplacement.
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

                    {duplicateGroups.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-20 text-slate-400 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded-3xl p-8 shadow-sm">
                        <ShieldCheck size={48} className="text-emerald-500 mb-3 animate-bounce" />
                        <span className="text-sm font-black uppercase tracking-wider text-slate-800 dark:text-white">Aucun doublon trouvé !</span>
                        <p className="text-xs text-slate-500 uppercase tracking-tight text-center max-w-xs mt-2">Votre dossier est parfaitement sain en utilisant l'algorithme {duplicateAlgo.toUpperCase()}.</p>
                        
                        <button 
                          onClick={fetchDuplicates}
                          className="mt-6 px-4 py-2 bg-slate-900 dark:bg-slate-100 dark:text-slate-950 font-bold rounded-2xl text-[10px] uppercase tracking-wider flex items-center gap-2 hover:opacity-85 transition"
                        >
                          <RefreshCw size={12} /> RE-LANCER L'AUDIT ({duplicateAlgo.toUpperCase()})
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        
                        {/* Left Column: List of grouped fingerprints hashes */}
                        <div className="lg:col-span-1 space-y-3">
                          <div className="p-4 bg-rose-500/5 border border-rose-500/10 rounded-2xl">
                            <h4 className="text-[10px] font-black text-rose-500 uppercase tracking-widest mb-1">DOUBLONS CONFIRMÉS : {duplicateGroups.length} groupes</h4>
                            <span className="text-[9px] text-slate-400 uppercase font-black">Empreinte ({duplicateAlgo.toUpperCase()}) rigoureusement identique. Même contenu binaire, noms différents possibles.</span>
                          </div>

                          <div className="space-y-1.5 max-h-[350px] overflow-y-auto custom-scrollbar pr-1">
                            {duplicateGroups.map((group, idx) => (
                              <div 
                                key={group.hash}
                                onClick={() => setSelectedDuplicateHash(group.hash)}
                                className={`p-3 border rounded-xl cursor-pointer transition flex items-center justify-between ${selectedDuplicateHash === group.hash ? 'border-rose-500 bg-rose-500/[0.02] text-rose-500 dark:text-rose-400' : 'border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500 bg-white dark:bg-slate-950'}`}
                              >
                                <div className="space-y-1 min-w-0 pr-2">
                                  <h6 className="text-[11px] font-black uppercase truncate text-slate-800 dark:text-slate-200 leading-none">
                                    {group.items[0]?.name || "Fichier"}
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

                        {/* Right Column: List of files sharing this exact hash signature */}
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
                                      <span className="text-[9px] text-slate-450 block font-mono truncate">{f.path}</span>
                                      {f.relativeDir && (
                                        <span className="text-[8px] uppercase tracking-tighter bg-slate-100 dark:bg-slate-850 text-slate-400 px-1 py-0.2 rounded font-black">
                                          📁 {f.relativeDir}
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
                                        onClick={(e) => handleMoveToTrashSingle(f, e as any)}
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

                {/* 4. NEW SMARTS: THE SMART TRASH BIN (.kjl_trash SECURE DELETIONS) */}
                {activeTab === 'trash' && (
                  trashItems.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-20 text-slate-400">
                      <ShieldCheck size={48} className="text-emerald-500 mb-3 animate-pulse" />
                      <span className="text-sm font-black uppercase tracking-wider text-slate-800 dark:text-white">La corbeille est vide</span>
                      <p className="text-xs text-slate-500 uppercase tracking-tight text-center max-w-xs mt-2">Aucun fichier n'a été placé dans la smart trash (.kjl_trash). Vos suppressions futures y logeront.</p>
                      
                      <button 
                        onClick={fetchTrashItems}
                        className="mt-6 px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 font-black rounded-2xl text-[10px] uppercase tracking-widest text-slate-600 dark:text-slate-350"
                      >
                        RECHARGER LA CORBEILLE
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      
                      {/* Trash Controls */}
                      <div className="flex justify-between items-center bg-amber-500/5 border border-amber-500/10 p-4 rounded-2xl gap-4">
                        <div className="flex items-center gap-3">
                          <Trash2 className="text-amber-500" size={20} />
                          <div>
                            <h4 className="text-xs font-black text-amber-600 dark:text-amber-500 uppercase leading-none mb-1">SMART TRASH : {trashItems.length} Fichier(s) temporisé(s)</h4>
                            <p className="text-[9px] text-slate-400 uppercase font-black">Ces fichiers sont déplacés dans un dossier .kjl_trash masqué. Restaurez-les à tout moment ou videz la corbeille pour libérer de l'espace.</p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button 
                            onClick={handleRestoreSelectedTrash}
                            disabled={selectedTrashIds.length === 0}
                            className={`px-4 py-2 rounded-xl text-[9px] font-black uppercase tracking-wider flex items-center gap-1.5 transition ${selectedTrashIds.length > 0 ? 'bg-emerald-500 text-white hover:bg-emerald-600' : 'bg-slate-100 text-slate-400 cursor-not-allowed'}`}
                          >
                            <RefreshCw size={11} className="animate-spin" /> RESTAURER SELECTION ({selectedTrashIds.length})
                          </button>
                          <button 
                            onClick={handleEmptyTrash}
                            className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-[9px] font-black uppercase tracking-wider flex items-center gap-1.5 transition"
                          >
                            <Trash2 size={11} /> VIDER DÉFINITIVEMENT
                          </button>
                        </div>
                      </div>

                      {/* Trash Table */}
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
                                    else setSelectedTrashIds(trashItems.map(item => item.id));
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
                            {trashItems.map(item => {
                              const specs = getFileCategorySpecs(item);
                              const isChecked = selectedTrashIds.includes(item.id);
                              return (
                                <tr 
                                  key={item.id} 
                                  onClick={() => {
                                    if (isChecked) setSelectedTrashIds(selectedTrashIds.filter(id => id !== item.id));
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
                                        if (isChecked) setSelectedTrashIds(selectedTrashIds.filter(id => id !== item.id));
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
                                  <td className="p-3 font-mono text-slate-450">{item.deleted_at}</td>
                                  <td className="p-3 font-mono text-slate-500">{item.size}</td>
                                  <td className="p-3 text-right" onClick={(e) => e.stopPropagation()}>
                                    <button 
                                      onClick={async () => {
                                        setLoading(true);
                                        await CADService.restoreFromTrash([item.id]);
                                        addToast(`"${item.name}" restauré avec succès à son emplacement d'origine.`, "success");
                                        syncAllData();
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
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">Les empreintes des blocs suivis sont comparées à la bibliothèque KJL. Les blocs anciens sans empreinte sont marqués « non suivis » ; synchronisez-les pour démarrer leur suivi.</p>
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
                                <GitBranch size={13} className="text-rose-500" />  {item.name}
                              </td>
                              <td className={`p-3 font-mono font-bold ${item.status === 'outdated' ? 'text-rose-500' : item.status === 'current' ? 'text-emerald-500' : 'text-slate-400'}`}>
                                {item.current_version || (item.status === 'untracked' ? 'Non suivi' : '—')}
                              </td>
                              <td className="p-3 font-mono text-emerald-500 font-bold">{item.library_version}</td>
                              <td className="p-3 font-semibold text-slate-600 dark:text-slate-300">{item.count} fois</td>
                              <td className="p-3 text-right">
                                {item.status === 'current' ? (
                                  <span className="text-emerald-500 font-black uppercase">À jour</span>
                                ) : item.status === 'unavailable' ? (
                                  <span className="text-slate-400 font-bold uppercase">Source absente</span>
                                ) : (
                                  <button
                                    onClick={() => handleUpdateDrawingBlock(item.name)}
                                    className="py-1 px-2.5 rounded bg-amber-500 hover:bg-amber-600 text-slate-900 font-black text-[8px] uppercase tracking-wider transition-all flex items-center gap-1.5 ml-auto text-xs"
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
                                <span className="text-[10px] font-black uppercase tracking-widest text-slate-500">Tous les blocs de vos dessins CAO actuels sont à jour !</span>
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
            <div className="absolute bottom-4 left-4 right-4 bg-slate-950/95 dark:bg-slate-900/95 text-white border border-slate-850 p-4 rounded-2xl shadow-2xl flex flex-col md:flex-row items-center justify-between gap-4 animate-in slide-in-from-bottom duration-300 z-50">
              
              <div className="flex items-center gap-3 shrink-0">
                <div className="w-8 h-8 rounded-full bg-emerald-500 flex items-center justify-center text-white font-black text-xs">
                  {selectedLocalIds.length}
                </div>
                <div>
                  <h6 className="text-[11px] font-black uppercase tracking-wider text-slate-100">Batch selection active</h6>
                  <span className="text-[9px] text-slate-400 uppercase tracking-tighter block">{selectedLocalIds.length} fichier(s) prêt(s) pour modifications synchrones.</span>
                </div>
              </div>

              {/* Action Fields */}
              <div className="flex-1 flex flex-wrap items-center justify-end gap-3 w-full">
                
                {/* 1. Batch Tagging Input */}
                <div className="flex items-center bg-slate-900 border border-slate-800 rounded-xl px-2 py-1 max-w-xs w-full">
                  <Tag size={12} className="text-slate-400 mr-2 shrink-0" />
                  <input 
                    type="text" 
                    placeholder="tag, tag-premium, caout..." 
                    value={batchTagsInput}
                    onChange={(e) => setBatchTagsInput(e.target.value)}
                    className="bg-transparent text-[10px] text-white outline-none w-full font-bold pt-1 pb-1"
                  />
                  <button 
                    onClick={handleBatchAddTags}
                    disabled={!batchTagsInput.trim()}
                    className="px-2.5 py-1 text-[8px] bg-emerald-500 text-white font-black uppercase rounded hover:bg-emerald-600 shrink-0 transition"
                  >
                    TAGUER
                  </button>
                </div>

                {/* 2. Batch Collection Assignment Selection */}
                <div className="flex items-center bg-slate-900 border border-slate-800 rounded-xl px-2 py-1.5 shrink-0">
                  <Bookmark size={12} className="text-amber-500 mr-2 shrink-0" />
                  <select 
                    value={batchCollAssign}
                    onChange={(e) => setBatchCollAssign(e.target.value)}
                    className="bg-transparent text-[10px] text-white outline-none font-bold pr-2 focus:ring-0 leading-tight"
                  >
                    <option value="" className="text-slate-800 font-bold bg-white">Ajouter à une Collection...</option>
                    {Object.keys(virtualCollections).map(colName => (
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

                {/* 3. Batch Trashing Deletion */}
                <button 
                  onClick={handleBatchMoveToTrash}
                  className="px-3.5 py-2 hover:bg-rose-600/15 text-[10px] font-black uppercase tracking-wider text-rose-500 hover:text-white rounded-xl border border-rose-500/20 transition flex items-center justify-center gap-1.5"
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
          
          {/* Active Preview Selection */}
          {(() => {
            const current = activeTab === 'local' ? selectedLocalAsset : selectedAsset;
            if (!current) {
              return (
                <div className="h-full flex flex-col justify-center items-center text-center text-slate-400 py-16">
                  <Wand2 className="text-slate-300 dark:text-slate-700 animate-pulse mb-3" size={36} />
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">Aucun fichier sélectionné</span>
                  <p className="text-[9px] text-slate-450 mt-2 max-w-[190px] leading-relaxed uppercase tracking-normal">Sélectionnez ou double-cliquez sur un dessin ou document pour lancer le scanner d'informations et l'orbite 3D CAO.</p>
                </div>
              );
            }

            const specs = getFileCategorySpecs(current);
            const isCAD = current.extension ? ['.dwg', '.dxf', '.dwf'].includes(current.extension.toLowerCase()) : (current.category === 'CAD');

            return (
              <div className="space-y-6 animate-in fade-in zoom-in-95 duration-250">
                
                {/* Real interactive Preview Box */}
                <div className="aspect-square bg-slate-950 rounded-2xl border border-slate-850 relative shadow-inner overflow-hidden flex items-center justify-center">
                  {isCAD ? (
                    /* Real dynamic 3D geometry engine */
                    <AssetVisualizer assetId={current.id} autoRotateInit={true} isDarkMode={isDarkMode} />
                  ) : (
                    /* Elegant description match real documents preview metadata panels */
                    <div className="p-6 w-full h-full flex flex-col justify-between text-left">
                      <div className="flex justify-between items-start">
                        <span className={`px-2 py-0.5 rounded text-[8px] font-black uppercase border leading-none ${specs.color}`}>
                          {specs.label}
                        </span>
                        {specs.icon}
                      </div>

                      <div className="space-y-2">
                        <p className="text-[10px] font-black uppercase tracking-widest ml-0.5 text-slate-500">Métadonnées du fichier réel</p>
                        <div className="bg-slate-900 border border-slate-850 rounded-xl p-3 text-[9px] font-bold text-slate-300 leading-relaxed font-mono space-y-1">
                          <div>NOM : {current.name || '—'}</div>
                          <div className="break-all">CHEMIN : {current.path || '—'}</div>
                          <div>FORMAT : {current.extension || '—'}</div>
                          <div>TAILLE : {current.size || '—'}</div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 text-[9px] font-extrabold text-slate-500 tracking-wider">
                        <Clock size={11} className="text-emerald-500" /> FICHIER INDEXÉ DEPUIS LE DISQUE LOCAL
                      </div>
                    </div>
                  )}
                </div>

                {/* Real file metadata */}
                <div className="space-y-4">
                  <div>
                    <span className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest block mb-1">Détails réels</span>
                    <h4 className="text-sm font-black text-slate-900 dark:text-white uppercase leading-tight select-all">{current.name}</h4>
                  </div>

                  {/* Inline Single File Tagging */}
                  {current.tags && (
                    <div className="space-y-1">
                      <span className="text-[8px] font-black uppercase tracking-widest text-slate-400">Section Tags</span>
                      <div className="flex flex-wrap gap-1.5">
                        {current.tags.map((t, i) => (
                          <span key={i} className="text-[9px] font-bold bg-slate-100 dark:bg-slate-850 border border-slate-200/50 dark:border-slate-800/50 text-slate-600 dark:text-slate-350 px-2 py-0.5 rounded-full uppercase tracking-tighter">
                            #{t}
                          </span>
                        ))}
                        <button 
                          onClick={async () => {
                            const newTag = prompt(`Ajouter un tag pour "${current.name}" :`);
                            if (newTag && newTag.trim()) {
                              await CADService.batchAddTags([current.path], [newTag.trim()]);
                              addToast(`Tag #${newTag.trim()} ajouté.`, "success");
                              syncAllData();
                            }
                          }}
                          className="text-[9px] font-black hover:text-emerald-500 border border-dashed rounded-full px-2 py-0.5 text-slate-400 transition"
                        >
                          + TAG
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="space-y-2 text-[10px] font-bold">
                    <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-850 rounded-xl flex justify-between items-center">
                      <span className="font-bold text-slate-450 uppercase text-[8px] tracking-wider">Taille Fichier</span>
                      <span className="text-slate-800 dark:text-slate-200 font-mono select-all text-xs">{current.size || '—'}</span>
                    </div>

                    <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-850 rounded-xl flex justify-between items-center">
                      <span className="font-bold text-slate-450 uppercase text-[8px] tracking-wider">Modifié le</span>
                      <span className="text-slate-700 dark:text-slate-300 font-mono select-all text-xs">{current.modified || '—'}</span>
                    </div>

                    <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-850 rounded-xl flex justify-between items-center">
                      <span className="font-bold text-slate-450 uppercase text-[8px] tracking-wider">Format Extension</span>
                      <span className="text-slate-700 dark:text-slate-300 font-mono select-all uppercase text-xs">{current.extension || '—'}</span>
                    </div>

                    {current.hash && (
                      <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-850 rounded-xl flex flex-col gap-1 items-start">
                        <span className="font-bold text-slate-450 uppercase text-[8px] tracking-wider">Empreinte Binaire MD5</span>
                        <span className="text-[9px] text-slate-500 font-mono select-all break-all leading-tight tracking-wider uppercase bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-1.5 rounded w-full">{current.hash}</span>
                      </div>
                    )}

                    <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-850 rounded-xl flex flex-col gap-1.5 items-start">
                      <span className="font-bold text-slate-450 uppercase text-[8px] tracking-wider">Chemin d'Accès local</span>
                      <span className="text-[9px] text-slate-500 font-mono select-all break-all selection:bg-emerald-500/20">{current.path}</span>
                    </div>
                  </div>
                </div>

                {/* Exploit Intelligent buttons */}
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
                        className="w-full py-3 bg-emerald-500 hover:bg-emerald-600 text-white dark:text-slate-950 rounded-2xl font-black text-xs uppercase tracking-widest shadow-lg shadow-emerald-555/10 hover:shadow-emerald-555/20 active:scale-[0.98] transition-all flex items-center justify-center gap-2"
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
                    {isCAD ? "L'application l'insère directement dans AutoCAD" : "Ouvre le fichier via l'application Windows por défaut"}
                  </p>
                </div>

              </div>
            );
          })()}

        </div>
      </div>

      {visualizingFile && (
        <DocumentVisualizer 
          fileName={visualizingFile.name} 
          filePath={visualizingFile.path} 
          fileExtension={visualizingFile.extension || ''} 
          fileSize={visualizingFile.size}
          onClose={() => setVisualizingFile(null)} 
        />
      )}
    </div>
  );
};

export default LibraryView;
