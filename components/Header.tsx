import { getErrorMessage } from '../utils/errors';
import React, { useState, useRef, useEffect } from 'react';
import {
  RefreshCw,
  FileText,
  ChevronDown,
  Search,
  Sun,
  Moon,
  Check,
  FolderOpen,
  Save,
  FilePlus2,
  SaveAll,
  Trash2,
  HardDrive,
  Clock,
  Loader2,
  Play,
  ExternalLink,
  AlertCircle,
  X,
  ArrowLeftRight,
  Layers,
  Stethoscope,
} from 'lucide-react';
import { CADService, CADHeartbeat } from '../bridge.ts';
import type { OpenDrawing, InstalledAutoCADVersion, CADInstanceInfo } from '../bridge.ts';
import type { WorkspaceStoreState } from '../utils/workspaceStore';
import CadBridgeDiagnosticsModal from './CadBridgeDiagnosticsModal';
import { fetchInstalledAutoCADVersions } from '../utils/autocadLauncher.ts';
import { matchesAnyWildcard } from '../utils/wildcardMatch.ts';

interface SwitchInstanceOptions {
  port?: number;
  pid?: number;
  exePath?: string;
  file?: string;
  focus?: boolean;
  label?: string;
}

interface HeaderProps {
  isConnected: boolean;
  activeFile: string;
  availableDrawings: OpenDrawing[];
  cadInstances: CADInstanceInfo[];
  activePluginPort: number;
  onFileChange: (file: string, port?: number) => void;
  onSwitchCADInstance: (opts: SwitchInstanceOptions) => Promise<void> | void;
  onReconnect: () => void;
  isDarkMode: boolean;
  toggleTheme: () => void;
  workspaceState: WorkspaceStoreState;
  onNewWorkspace: () => void;
  onOpenWorkspace: () => void;
  onOpenRecentWorkspace: (id: string) => void;
  onDeleteRecentWorkspace: (id: string) => void;
  onSaveWorkspace: () => void;
  onSaveWorkspaceAs: () => void;
  onLaunchAutoCAD: (version: InstalledAutoCADVersion) => Promise<void> | void;
}

const normalizeExePath = (p?: string) => (p || '').trim().replace(/\//g, '\\').toLowerCase();

const Header: React.FC<HeaderProps> = ({
  isConnected,
  activeFile,
  availableDrawings,
  cadInstances,
  activePluginPort,
  onFileChange,
  onSwitchCADInstance,
  onReconnect,
  isDarkMode,
  toggleTheme,
  workspaceState,
  onNewWorkspace,
  onOpenWorkspace,
  onOpenRecentWorkspace,
  onDeleteRecentWorkspace,
  onSaveWorkspace,
  onSaveWorkspaceAs,
  onLaunchAutoCAD,
}) => {
  const [showDropdown, setShowDropdown] = useState(false);
  const [showFileMenu, setShowFileMenu] = useState(false);
  const [showAcadLauncher, setShowAcadLauncher] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [acadVersions, setAcadVersions] = useState<InstalledAutoCADVersion[]>([]);
  const [liveInstances, setLiveInstances] = useState<CADInstanceInfo[]>([]);
  const [isDetectingAcad, setIsDetectingAcad] = useState(false);
  const [acadDetectError, setAcadDetectError] = useState<string | null>(null);
  const [launchingId, setLaunchingId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const dropdownRef = useRef<HTMLDivElement>(null);
  const fileMenuRef = useRef<HTMLDivElement>(null);
  const acadLauncherRef = useRef<HTMLDivElement>(null);

  const effectiveInstances = liveInstances.length > 0 ? liveInstances : cadInstances;
  const activeInstance =
    cadInstances.find((inst) => inst.is_selected || inst.port === activePluginPort) ||
    cadInstances[0] ||
    null;

  const detectInstalledAutoCAD = async () => {
    setIsDetectingAcad(true);
    setAcadDetectError(null);
    try {
      const [versionsRes, instancesRes] = await Promise.all([
        fetchInstalledAutoCADVersions(),
        CADService.getCADInstances().catch(() => null),
      ]);
      if (versionsRes?.success) {
        setAcadVersions(Array.isArray(versionsRes.versions) ? versionsRes.versions : []);
      } else {
        setAcadVersions([]);
        setAcadDetectError(versionsRes?.error || 'Impossible de détecter les versions AutoCAD.');
      }
      if (instancesRes?.success && Array.isArray(instancesRes.instances)) {
        setLiveInstances(instancesRes.instances);
      }
    } catch (err) {
      setAcadVersions([]);
      setAcadDetectError(getErrorMessage(err, 'Pont local indisponible.'));
    } finally {
      setIsDetectingAcad(false);
    }
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowDropdown(false);
      }
      if (fileMenuRef.current && !fileMenuRef.current.contains(event.target as Node)) {
        setShowFileMenu(false);
      }
      if (acadLauncherRef.current && !acadLauncherRef.current.contains(event.target as Node)) {
        setShowAcadLauncher(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const filteredDrawings = availableDrawings.filter((drawing) =>
    matchesAnyWildcard([drawing.name, drawing.path], search)
  );

  const formatSavedTime = (iso: string | null) => {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleTimeString('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  };

  const formatRecentDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleString('fr-FR', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  };

  return (
    <header className="h-20 bg-white dark:bg-slate-950 border-b border-slate-200 dark:border-slate-900 px-6 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-[50] transition-colors">
      <div className="flex items-center gap-4 lg:gap-6 flex-1 min-w-0">
        {/* Menu Fichier (Nouveau / Ouvrir / Enregistrer / Enregistrer sous / Projets CAD récents) */}
        <div className="relative shrink-0" ref={fileMenuRef}>
          <button
            type="button"
            onClick={() => setShowFileMenu((prev) => !prev)}
            className={`px-3.5 py-2.5 rounded-xl border text-xs font-black uppercase tracking-wider flex items-center gap-2 transition-all shadow-sm ${
              showFileMenu
                ? 'bg-emerald-500 text-white dark:text-slate-950 border-emerald-500'
                : 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-emerald-500/50'
            }`}
          >
            <FolderOpen size={15} className={showFileMenu ? '' : 'text-emerald-500'} />
            <span>Fichier</span>
            <ChevronDown size={13} className={`transition-transform ${showFileMenu ? 'rotate-180' : ''}`} />
          </button>

          {showFileMenu && (
            <div className="absolute top-14 left-0 w-80 bg-white/98 dark:bg-slate-950/98 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-2.5 z-[9999] backdrop-blur-xl animate-in fade-in slide-in-from-top-2 duration-150 font-sans">
              <div className="px-2.5 py-1.5 mb-1 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between">
                <span className="text-[9px] font-black uppercase tracking-widest text-slate-400">
                  Espace de travail CAD
                </span>
                <span className="text-[9px] font-mono text-emerald-600 dark:text-emerald-400 truncate max-w-[150px]">
                  {workspaceState.projectName || 'Aucun projet'}
                </span>
              </div>

              <div className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setShowFileMenu(false);
                    onNewWorkspace();
                  }}
                  className="w-full px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900 flex items-center justify-between transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <FilePlus2 size={14} className="text-slate-500" />
                    Nouveau
                  </span>
                  <span className="text-[10px] font-mono text-slate-400">Ctrl+N</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowFileMenu(false);
                    onOpenWorkspace();
                  }}
                  className="w-full px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900 flex items-center justify-between transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <FolderOpen size={14} className="text-cyan-500" />
                    Ouvrir (.kjlproj)...
                  </span>
                  <span className="text-[10px] font-mono text-slate-400">Ctrl+O</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowFileMenu(false);
                    onSaveWorkspace();
                  }}
                  className="w-full px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-emerald-500/10 hover:text-emerald-700 dark:hover:text-emerald-400 flex items-center justify-between transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <Save size={14} className="text-emerald-500" />
                    Enregistrer
                  </span>
                  <span className="text-[10px] font-mono text-slate-400">Ctrl+S</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowFileMenu(false);
                    onSaveWorkspaceAs();
                  }}
                  className="w-full px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900 flex items-center justify-between transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <SaveAll size={14} className="text-amber-500" />
                    Enregistrer sous...
                  </span>
                  <span className="text-[10px] font-mono text-slate-400">Ctrl+Maj+S</span>
                </button>
              </div>

              <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                <div className="px-2.5 py-1 flex items-center justify-between text-[9px] font-black uppercase tracking-widest text-slate-400">
                  <span className="flex items-center gap-1.5">
                    <HardDrive size={11} className="text-emerald-500" />
                    Projets CAD sauvegardés ({workspaceState.recentWorkspaces.length})
                  </span>
                </div>

                {workspaceState.recentWorkspaces.length === 0 ? (
                  <p className="px-3 py-2 text-[11px] text-slate-400">
                    Aucune sauvegarde disque enregistrée pour le moment.
                  </p>
                ) : (
                  <div className="max-h-56 overflow-y-auto space-y-1 mt-1 pr-0.5">
                    {workspaceState.recentWorkspaces.map((item) => {
                      const isCurrent = item.id && item.id === workspaceState.workspaceId;
                      const blocks = item.stats?.blocks ?? 0;
                      const layers = item.stats?.layers ?? 0;
                      const pts = item.stats?.polylineVertices ?? 0;
                      return (
                        <div
                          key={item.id}
                          className={`group flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-xl border transition-colors ${
                            isCurrent
                              ? 'bg-emerald-500/10 border-emerald-500/30'
                              : 'border-transparent hover:bg-slate-100 dark:hover:bg-slate-900'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setShowFileMenu(false);
                              onOpenRecentWorkspace(item.id);
                            }}
                            className="flex-1 min-w-0 text-left"
                            title={item.cadFilePath || item.targetPath || item.cadFileName}
                          >
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                                {item.cadFileName || item.projectName}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 text-[10px] text-slate-400 font-mono mt-0.5">
                              <span>{blocks} blc</span>
                              <span>•</span>
                              <span>{layers} calq</span>
                              {pts > 0 && (
                                <>
                                  <span>•</span>
                                  <span>{pts} pts</span>
                                </>
                              )}
                              <span className="ml-auto text-[9px]">{formatRecentDate(item.savedAt)}</span>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteRecentWorkspace(item.id);
                            }}
                            title="Supprimer cette sauvegarde"
                            className="p-1.5 text-slate-400 hover:text-rose-500 opacity-0 group-hover:opacity-100 transition-opacity rounded-lg"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="relative group max-w-xs w-full hidden xl:block">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500" size={16} />
          <input
            type="text"
            placeholder="Filtrer dessins (n*, *n, *n*)..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl py-2 pl-10 pr-8 text-sm text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500/50 transition-all"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Effacer le filtre"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div className="flex items-center gap-3 relative min-w-0" ref={dropdownRef}>
          <div className="bg-slate-100 dark:bg-slate-900 p-2 rounded-lg text-slate-500 dark:text-slate-400 shrink-0">
            <FileText size={18} />
          </div>
          <div className="flex flex-col min-w-0">
            <div className="flex items-center gap-2">
              <p className="text-[10px] text-slate-500 dark:text-slate-500 font-bold uppercase tracking-wider">
                {workspaceState.isManualOffline && !isConnected ? 'Projet Chargé (Hors ligne)' : 'Active Project'}
              </p>
              {isConnected && activeInstance && (
                <span
                  title={`Session connectée sur le port ${activeInstance.port} (PID ${activeInstance.pid || '?'})`}
                  className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 border border-cyan-500/20"
                >
                  {activeInstance.label}
                  {cadInstances.length > 1 ? ` • :${activeInstance.port}` : ''}
                </span>
              )}
              {workspaceState.isSaving ? (
                <span className="inline-flex items-center gap-1 text-[9px] font-bold text-cyan-600 dark:text-cyan-400">
                  <Loader2 size={10} className="animate-spin" /> Sauvegarde...
                </span>
              ) : workspaceState.lastSavedAt ? (
                <span className="inline-flex items-center gap-1 text-[9px] font-bold text-emerald-600 dark:text-emerald-400">
                  <Clock size={10} /> Sauvé {formatSavedTime(workspaceState.lastSavedAt)}
                </span>
              ) : workspaceState.isDirty ? (
                <button
                  type="button"
                  onClick={onSaveWorkspace}
                  className="text-[9px] font-bold text-amber-600 dark:text-amber-400 hover:underline"
                >
                  Non enregistré • Cliquer
                </button>
              ) : null}
            </div>
            <button
              onClick={() => {
                const next = !showDropdown;
                setShowDropdown(next);
                if (next) {
                  CADService.getCADInstances()
                    .then((res) => {
                      if (res?.success && Array.isArray(res.instances)) {
                        setLiveInstances(res.instances);
                      }
                    })
                    .catch(() => {});
                  CADHeartbeat.checkOnce().catch(() => {});
                }
              }}
              className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors focus:outline-none"
            >
              <span className="text-sm font-semibold truncate max-w-[220px]">
                {activeFile || workspaceState.projectName || 'Aucun dessin actif'}
              </span>
              <ChevronDown
                size={14}
                className={`transition-transform duration-200 shrink-0 ${showDropdown ? 'rotate-180 text-emerald-500' : ''}`}
              />
            </button>
          </div>

          {showDropdown && (
            <div className="absolute top-14 left-0 w-80 sm:w-96 bg-white/95 dark:bg-slate-950/95 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-3 z-[9999] backdrop-blur-xl animate-in fade-in slide-in-from-top-2 duration-150 font-sans">
              <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800/60 mb-1.5 flex items-center justify-between gap-2">
                <p className="text-[9px] font-black tracking-widest text-slate-500 uppercase">
                  DESSINS OUVERTS DANS AUTOCAD
                </p>
                {cadInstances.length > 1 && (
                  <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-600 dark:text-cyan-300">
                    {cadInstances.length} sessions
                  </span>
                )}
              </div>
              <div className="space-y-1 max-h-80 overflow-y-auto pr-0.5">
                {!isConnected && (
                  <p className="px-3 py-2 text-[10px] font-bold text-rose-400">
                    AutoCAD hors ligne — utilisez le menu « Fichier » pour ouvrir une sauvegarde locale.
                  </p>
                )}

                {isConnected && cadInstances.length > 1 ? (
                  cadInstances.map((inst) => {
                    const instDocs = (inst.open_documents || []).filter((dwg) =>
                      matchesAnyWildcard([dwg.name, dwg.path], search)
                    );
                    const isSessionSelected = inst.is_selected || inst.port === activePluginPort;
                    return (
                      <div
                        key={`inst-${inst.port}-${inst.pid}`}
                        className={`rounded-xl border p-1.5 space-y-1 ${
                          isSessionSelected
                            ? 'border-emerald-500/30 bg-emerald-500/5'
                            : 'border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 px-2 py-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <Layers size={12} className={isSessionSelected ? 'text-emerald-500 shrink-0' : 'text-cyan-500 shrink-0'} />
                            <span className="text-[11px] font-black text-slate-700 dark:text-slate-200 truncate">
                              {inst.label}
                            </span>
                            <span className="text-[9px] font-mono text-slate-400 shrink-0">
                              :{inst.port}
                            </span>
                          </div>
                          {isSessionSelected ? (
                            <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
                              Actif
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={async () => {
                                setShowDropdown(false);
                                await onSwitchCADInstance({
                                  port: inst.port,
                                  pid: inst.pid,
                                  exePath: inst.exe_path,
                                  label: inst.label,
                                  focus: true,
                                });
                              }}
                              className="inline-flex items-center gap-1 text-[9px] font-black uppercase px-2 py-0.5 rounded bg-cyan-500/15 hover:bg-cyan-500 text-cyan-700 dark:text-cyan-300 hover:text-white transition-colors shrink-0"
                            >
                              <ArrowLeftRight size={10} />
                              Basculer
                            </button>
                          )}
                        </div>

                        {instDocs.length === 0 ? (
                          <p className="px-2.5 py-1 text-[10px] text-slate-400">
                            {search.trim() ? 'Aucun résultat dans cette session.' : 'Aucun dessin ouvert.'}
                          </p>
                        ) : (
                          <div className="space-y-0.5">
                            {instDocs.map((dwg) => {
                              const isCurrentGlobal = isSessionSelected && dwg.is_active;
                              return (
                                <button
                                  key={`${inst.port}-${dwg.path || dwg.name}`}
                                  onClick={() => {
                                    onFileChange(dwg.path || dwg.name, inst.port);
                                    setShowDropdown(false);
                                  }}
                                  className={`w-full text-left px-2.5 py-2 rounded-lg text-xs font-semibold flex items-center justify-between gap-2 transition-all ${
                                    isCurrentGlobal
                                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25'
                                      : 'text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800/80 border border-transparent'
                                  }`}
                                >
                                  <span className="truncate" title={dwg.path || dwg.name}>
                                    {dwg.name}
                                  </span>
                                  {isCurrentGlobal ? (
                                    <Check size={13} className="text-emerald-500 shrink-0" />
                                  ) : dwg.is_active ? (
                                    <span className="text-[9px] font-mono text-cyan-600 dark:text-cyan-400 shrink-0">
                                      ouvert
                                    </span>
                                  ) : null}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })
                ) : (
                  <>
                    {isConnected && filteredDrawings.length === 0 && (
                      <p className="px-3 py-2 text-[10px] font-bold text-slate-400">
                        Aucun dessin ouvert ou aucun résultat.
                      </p>
                    )}
                    {isConnected &&
                      filteredDrawings.map((dwg) => {
                        const isActive = dwg.is_active;
                        return (
                          <button
                            key={dwg.path || dwg.name}
                            onClick={() => {
                              onFileChange(dwg.path || dwg.name, activePluginPort);
                              setShowDropdown(false);
                            }}
                            className={`w-full text-left px-3 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between transition-all ${
                              isActive
                                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25'
                                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-white border border-transparent'
                            }`}
                          >
                            <span className="truncate" title={dwg.path || dwg.name}>
                              {dwg.name}
                            </span>
                            {isActive && <Check size={14} className="text-emerald-400 shrink-0" />}
                          </button>
                        );
                      })}
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        {/* Bouton Ouvrir AutoCAD avec détection automatique des versions installées */}
        <div className="relative" ref={acadLauncherRef}>
          <button
            type="button"
            onClick={() => {
              const next = !showAcadLauncher;
              setShowAcadLauncher(next);
              if (next) {
                detectInstalledAutoCAD();
              }
            }}
            title="Détecter les versions d'AutoCAD installées sur ce PC et lancer la version choisie"
            className={`inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl border text-xs font-black uppercase tracking-wider transition-all shadow-sm ${
              showAcadLauncher
                ? 'bg-cyan-500 text-white dark:text-slate-950 border-cyan-500'
                : !isConnected
                ? 'bg-cyan-500/15 hover:bg-cyan-500 text-cyan-700 dark:text-cyan-300 hover:text-white dark:hover:text-slate-950 border-cyan-500/40'
                : 'bg-slate-100 dark:bg-slate-900 hover:border-cyan-500/50 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800'
            }`}
          >
            {launchingId ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Play size={14} className={showAcadLauncher ? '' : 'text-cyan-500'} />
            )}
            <span className="hidden md:inline">Ouvrir AutoCAD</span>
            {cadInstances.length > 1 && (
              <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 text-[10px] font-mono font-bold text-cyan-700 dark:text-cyan-300">
                {cadInstances.length}
              </span>
            )}
            <ChevronDown
              size={13}
              className={`transition-transform duration-200 ${showAcadLauncher ? 'rotate-180' : ''}`}
            />
          </button>

          {showAcadLauncher && (
            <div className="absolute top-14 right-0 w-80 sm:w-[420px] bg-white/98 dark:bg-slate-950/98 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-2.5 z-[9999] backdrop-blur-xl animate-in fade-in slide-in-from-top-2 duration-150 font-sans">
              <div className="px-2.5 py-1.5 mb-1.5 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between">
                <span className="text-[9px] font-black uppercase tracking-widest text-slate-400">
                  Versions AutoCAD ({acadVersions.length})
                  {effectiveInstances.length > 0 ? ` • ${effectiveInstances.length} connectée(s)` : ''}
                </span>
                <button
                  type="button"
                  onClick={detectInstalledAutoCAD}
                  disabled={isDetectingAcad}
                  title="Re-scanner les installations et sessions AutoCAD"
                  className="inline-flex items-center gap-1 text-[10px] font-bold text-cyan-600 dark:text-cyan-400 hover:underline disabled:opacity-50"
                >
                  <RefreshCw size={11} className={isDetectingAcad ? 'animate-spin' : ''} />
                  Actualiser
                </button>
              </div>

              {isDetectingAcad ? (
                <div className="px-3 py-5 flex items-center justify-center gap-2.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <Loader2 size={16} className="animate-spin text-cyan-500" />
                  <span>Détection des versions et sessions actives...</span>
                </div>
              ) : acadDetectError ? (
                <div className="px-3 py-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-600 dark:text-rose-400 flex items-start gap-2">
                  <AlertCircle size={15} className="shrink-0 mt-0.5" />
                  <span>{acadDetectError}</span>
                </div>
              ) : acadVersions.length === 0 && effectiveInstances.length === 0 ? (
                <div className="px-3 py-4 text-center space-y-1">
                  <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Aucune installation AutoCAD détectée.
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Vérifiez le registre Windows ou le dossier Autodesk dans Program Files.
                  </p>
                </div>
              ) : (
                <div className="max-h-80 overflow-y-auto space-y-1 pr-0.5">
                  {acadVersions.map((ver) => {
                    const normVerExe = normalizeExePath(ver.exePath);
                    const matchedInstances = effectiveInstances.filter(
                      (inst) => inst.exe_path && normalizeExePath(inst.exe_path) === normVerExe
                    );

                    if (matchedInstances.length > 0) {
                      return matchedInstances.map((inst, idx) => {
                        const rowKey = `${ver.id}-${inst.port}-${inst.pid}`;
                        const isLaunching = launchingId === rowKey;
                        const isSelected = inst.is_selected || inst.port === activePluginPort;
                        const docCount = (inst.open_documents || []).length;
                        return (
                          <button
                            key={rowKey}
                            type="button"
                            disabled={Boolean(launchingId)}
                            onClick={async () => {
                              setLaunchingId(rowKey);
                              try {
                                await onSwitchCADInstance({
                                  port: inst.port,
                                  pid: inst.pid,
                                  exePath: ver.exePath,
                                  label: ver.name,
                                  focus: true,
                                });
                                setShowAcadLauncher(false);
                              } finally {
                                setLaunchingId(null);
                              }
                            }}
                            title={`${ver.exePath} (Port ${inst.port}, PID ${inst.pid})`}
                            className={`w-full text-left px-3 py-2.5 rounded-xl border transition-all flex items-center justify-between gap-2.5 group disabled:opacity-60 ${
                              isSelected
                                ? 'border-emerald-500/35 bg-emerald-500/10'
                                : 'border-cyan-500/20 hover:border-cyan-500/40 bg-cyan-500/5 hover:bg-cyan-500/10'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                                  {ver.name}
                                  {matchedInstances.length > 1 ? ` #${idx + 1}` : ''}
                                </span>
                                <span
                                  className={`text-[9px] font-mono font-black uppercase px-1.5 py-0.5 rounded shrink-0 ${
                                    isSelected
                                      ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                                      : 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-300'
                                  }`}
                                >
                                  {isSelected ? `Actif • :${inst.port}` : `Bridge • :${inst.port}`}
                                </span>
                              </div>
                              <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                {inst.active_document
                                  ? `Dessin : ${inst.active_document}${docCount > 1 ? ` (+${docCount - 1})` : ''}`
                                  : `Aucun dessin ouvert • PID ${inst.pid || '?'}`}
                              </p>
                            </div>
                            <span
                              className={`shrink-0 inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider ${
                                isSelected
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-cyan-600 dark:text-cyan-400'
                              }`}
                            >
                              {isLaunching ? (
                                <Loader2 size={13} className="animate-spin" />
                              ) : isSelected ? (
                                <>
                                  Au 1er plan
                                  <ExternalLink size={12} />
                                </>
                              ) : (
                                <>
                                  Basculer
                                  <ArrowLeftRight size={12} />
                                </>
                              )}
                            </span>
                          </button>
                        );
                      });
                    }

                    const isLaunching = launchingId === ver.id;
                    return (
                      <button
                        key={ver.id}
                        type="button"
                        disabled={Boolean(launchingId)}
                        onClick={async () => {
                          setLaunchingId(ver.id);
                          try {
                            await onLaunchAutoCAD(ver);
                            setShowAcadLauncher(false);
                          } finally {
                            setLaunchingId(null);
                          }
                        }}
                        title={ver.exePath}
                        className="w-full text-left px-3 py-2.5 rounded-xl border border-transparent hover:border-cyan-500/30 hover:bg-cyan-500/10 transition-all flex items-center justify-between gap-2.5 group disabled:opacity-60"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                              {ver.name}
                            </span>
                            {ver.release && (
                              <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 shrink-0">
                                {ver.release}
                              </span>
                            )}
                            {ver.isRunning && (
                              <span
                                title="Processus ouvert sans bridge détecté sur ce port (déployez le plugin et relancez cette fenêtre)"
                                className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400 shrink-0"
                              >
                                Ouvert (sans bridge)
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] font-mono text-slate-400 truncate mt-0.5">
                            {ver.exePath}
                          </p>
                        </div>
                        <span className="shrink-0 inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider text-cyan-600 dark:text-cyan-400 opacity-80 group-hover:opacity-100">
                          {isLaunching ? (
                            <Loader2 size={13} className="animate-spin" />
                          ) : (
                            <>
                              {ver.isRunning ? 'Activer' : 'Ouvrir'}
                              <ExternalLink size={12} />
                            </>
                          )}
                        </span>
                      </button>
                    );
                  })}

                  {/* Fallback for any live bridge instance whose exe_path wasn't matched in acadVersions */}
                  {effectiveInstances
                    .filter(
                      (inst) =>
                        !inst.exe_path ||
                        !acadVersions.some((ver) => normalizeExePath(ver.exePath) === normalizeExePath(inst.exe_path))
                    )
                    .map((inst) => {
                      const rowKey = `extra-${inst.port}-${inst.pid}`;
                      const isLaunching = launchingId === rowKey;
                      const isSelected = inst.is_selected || inst.port === activePluginPort;
                      return (
                        <button
                          key={rowKey}
                          type="button"
                          disabled={Boolean(launchingId)}
                          onClick={async () => {
                            setLaunchingId(rowKey);
                            try {
                              await onSwitchCADInstance({
                                port: inst.port,
                                pid: inst.pid,
                                exePath: inst.exe_path,
                                label: inst.label,
                                focus: true,
                              });
                              setShowAcadLauncher(false);
                            } finally {
                              setLaunchingId(null);
                            }
                          }}
                          className={`w-full text-left px-3 py-2.5 rounded-xl border transition-all flex items-center justify-between gap-2.5 ${
                            isSelected
                              ? 'border-emerald-500/35 bg-emerald-500/10'
                              : 'border-cyan-500/20 hover:border-cyan-500/40 bg-cyan-500/5 hover:bg-cyan-500/10'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                                {inst.label}
                              </span>
                              <span className="text-[9px] font-mono font-black uppercase px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                                :{inst.port}
                              </span>
                            </div>
                            <p className="text-[10px] font-mono text-slate-400 truncate mt-0.5">
                              {inst.active_document || `PID ${inst.pid}`}
                            </p>
                          </div>
                          <span className="shrink-0 inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
                            {isLaunching ? <Loader2 size={13} className="animate-spin" /> : 'Basculer'}
                          </span>
                        </button>
                      );
                    })}
                </div>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onSaveWorkspace}
          title="Enregistrer les données du fichier CAD actif sur disque (Ctrl+S)"
          className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500 text-emerald-700 dark:text-emerald-400 hover:text-white dark:hover:text-slate-950 border border-emerald-500/30 text-xs font-black uppercase tracking-wider transition-all"
        >
          <Save size={14} />
          <span className="hidden md:inline">Enregistrer</span>
        </button>

        <button
          onClick={toggleTheme}
          className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:text-emerald-500 dark:hover:text-emerald-400 border border-slate-200 dark:border-slate-800 transition-all"
          title={isDarkMode ? 'Passer au mode clair' : 'Passer au mode sombre'}
        >
          {isDarkMode ? <Sun size={18} /> : <Moon size={18} />}
        </button>

        <div className="h-10 w-[1px] bg-slate-200 dark:bg-slate-800 mx-1" />

        <div
          className={`flex items-center gap-4 px-4 py-2 rounded-2xl border transition-all duration-500 bg-white dark:bg-slate-900/40 ${
            !isConnected
              ? 'border-red-500/30 animate-border-pulse-red'
              : !activeFile
              ? 'border-orange-500/30 dark:shadow-orange-500/10 shadow-md'
              : 'border-emerald-500/30 dark:shadow-emerald-500/15 shadow-md'
          }`}
        >
          <div className="text-right hidden sm:block">
            <p className="text-[8px] text-slate-400 dark:text-slate-500 font-extrabold uppercase tracking-widest leading-none mb-1">
              Status
            </p>
            <p
              className={`text-xs font-black uppercase tracking-wider transition-all duration-500 ${
                !isConnected
                  ? 'text-red-500 animate-neon-pulse-red'
                  : !activeFile
                  ? 'text-orange-500 glow-neon-orange'
                  : 'text-emerald-500 glow-neon-green'
              }`}
            >
              {!isConnected
                ? 'AUTOCAD HORS LIGNE'
                : !activeFile
                ? 'ABSENCE DE DOCUMENT'
                : 'AUTOCAD PRÊT'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowDiagnostics(true)}
            className="p-2 rounded-xl transition-all border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 hover:border-emerald-400/50"
            title="Diagnostic Bridge CAD (port 5055, plugin .NET, conflits de bundles)"
            aria-label="Ouvrir le diagnostic Bridge CAD"
          >
            <Stethoscope size={14} />
          </button>
          <button
            onClick={onReconnect}
            className={`p-2 rounded-xl transition-all border duration-500 ${
              !isConnected
                ? 'bg-red-500 border-red-400 text-white animate-pulse shadow-lg shadow-red-500/20'
                : !activeFile
                ? 'bg-orange-500/10 border-orange-500/30 text-orange-500 hover:bg-orange-500/20'
                : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-500 hover:bg-emerald-500/20'
            }`}
            title="Actualiser la connexion réelle à AutoCAD"
          >
            <RefreshCw size={14} className={!isConnected ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>
      <CadBridgeDiagnosticsModal
        isOpen={showDiagnostics}
        onClose={() => setShowDiagnostics(false)}
      />
    </header>
  );
};

export default Header;
