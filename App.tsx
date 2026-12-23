import React, { useState, useEffect, useRef } from 'react';
import Sidebar from './components/Sidebar.tsx';
import Header from './components/Header.tsx';
import RightSidebar from './components/RightSidebar.tsx';
import LogDrawer from './components/LogDrawer.tsx';
import QuickSettingsDrawer from './components/QuickSettingsDrawer.tsx';
import ToolLayout from './components/ToolLayout.tsx';
import Dashboard from './components/tools/Dashboard.tsx';
import PolylineTools from './components/tools/PolylineTools.tsx';
import PolylinePreview from './components/tools/PolylinePreview.tsx';
import BlockCounter from './components/tools/BlockCounter.tsx';
import LayerManager from './components/tools/LayerManager.tsx';
import BlockManager from './components/tools/BlockManager.tsx';
import BatchProcessor from './components/tools/BatchProcessor.tsx';
import WorkflowStudio from './components/tools/workflows/WorkflowStudio.tsx';
import ExcelInteractiveProcessor from './components/tools/ExcelInteractiveProcessor.tsx';
import BlockColorizer from './components/tools/block-colorizer/index.tsx';
import AdvancedSearch from './components/tools/AdvancedSearch.tsx';
import LibraryView from './components/tools/LibraryView.tsx';
import AdvancedTools from './components/tools/AdvancedTools.tsx';
import Settings from './components/tools/Settings.tsx';
import { CADService, CADHeartbeat } from './bridge.ts';
import type { OpenDrawing, InstalledAutoCADVersion, CADInstanceInfo } from './bridge.ts';
import { launchInstalledAutoCAD } from './utils/autocadLauncher.ts';

// Importation des types et du ToastContext
import { ToolType } from './types.ts';
import { useToast } from './components/ToastContext.tsx';
import { ColorManagerProvider } from './components/shared/ColorManagerContext.tsx';
import { useTheme } from './useTheme.ts';
import { workspaceStore, WorkspaceStoreState } from './utils/workspaceStore.ts';
import type { LogEntry } from './components/LogDrawer.tsx';

function App() {
  const [activeTool, setActiveTool] = useState<ToolType>('dashboard');
  const [isConnected, setIsConnected] = useState(false);
  const [activeFile, setActiveFile] = useState('');
  const [documentPath, setDocumentPath] = useState('');
  const [availableDrawings, setAvailableDrawings] = useState<OpenDrawing[]>([]);
  const [cadInstances, setCadInstances] = useState<CADInstanceInfo[]>([]);
  const [activePluginPort, setActivePluginPort] = useState<number>(5055);
  const [showLogs, setShowLogs] = useState(false);
  const [showQuickSettings, setShowQuickSettings] = useState(false);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [workspaceState, setWorkspaceState] = useState<WorkspaceStoreState>(() => workspaceStore.getState());
  const { isDarkMode, toggleTheme, setTheme } = useTheme();

  const { addToast } = useToast();
  const isFirstRender = useRef(true);
  const prevConnected = useRef(isConnected);
  const prevFile = useRef(activeFile);
  const watchdogIssueLogged = useRef(false);
  const restoredOfflineRef = useRef(false);
  const activeFileRef = useRef('');

  useEffect(() => {
    addLog("Lancement du système KJL Pro v2026...", "info", "system");
    addLog("Démarrage du Heartbeat de communication AutoCAD Class-based...", "info", "backend");
    
    // Start background heartbeat polling
    CADHeartbeat.start(2000);

    // Subscribe to class-based resilient heartbeat updates
    const unsubscribe = CADHeartbeat.subscribe((state) => {
      setIsConnected(state.connected);
      if (state.connected && state.active_document) {
        setActiveFile(state.active_document);
        setDocumentPath(state.document_path || '');
      } else {
        setActiveFile('');
        setDocumentPath('');
      }
      setAvailableDrawings(state.connected ? state.open_documents : []);
      setActivePluginPort(state.active_plugin_port || 5055);
      setCadInstances(Array.isArray(state.cad_instances) ? state.cad_instances : []);

      if (state.connected) {
        watchdogIssueLogged.current = false;
      } else if (state.error && !watchdogIssueLogged.current) {
        addLog(`Watchdog: ${state.error}`, "warning", "backend");
        watchdogIssueLogged.current = true;
      }
    });

    const unsubWorkspace = workspaceStore.subscribe(setWorkspaceState);
    workspaceStore.refreshRecentList();

    return () => {
      unsubscribe();
      unsubWorkspace();
      CADHeartbeat.stop();
    };
  }, []);

  // Auto-load persisted CAD workspace when AutoCAD opens/switches drawing, or restore last session offline
  useEffect(() => {
    if (activeFile) {
      workspaceStore.loadForCadDrawing(activeFile, documentPath);
      return;
    }
    if (!restoredOfflineRef.current) {
      restoredOfflineRef.current = true;
      workspaceStore.restoreLastSessionIfDisconnected().then((restored) => {
        if (restored) {
          const st = workspaceStore.getState();
          addLog(`Session restaurée depuis le disque : ${st.projectName}`, "info", "system");
        }
      });
    }
  }, [activeFile, documentPath]);

  // Monitor connection states
  useEffect(() => {
    if (isFirstRender.current) {
      prevConnected.current = isConnected;
      return;
    }
    
    if (prevConnected.current !== isConnected) {
      if (isConnected) {
        addToast("Connexion au serveur AutoCAD établie avec succès !", "success");
      } else {
        addToast("Connexion AutoCAD perdue. Veuillez vérifier votre poste de travail.", "error");
      }
      prevConnected.current = isConnected;
    }
  }, [isConnected, addToast]);

  // Monitor document/file changes
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      prevFile.current = activeFile;
      return;
    }

    if (prevFile.current !== activeFile) {
      if (activeFile) {
        addToast(`Dessin actif chargé avec succès : ${activeFile}`, "success");
      } else {
        addToast("Information : Aucun document/dessin actif dans AutoCAD.", "info");
      }
      prevFile.current = activeFile;
    }
  }, [activeFile, addToast]);


  const addLog = (message: string, type: 'info' | 'success' | 'error' | 'warning' = 'info', source: 'frontend' | 'backend' | 'system' | 'ui' = 'system') => {
    const now = new Date();
    setLogs(prev => [
      ...prev,
      {
        id: Date.now().toString() + Math.random().toString(36).substring(7),
        timestamp: now.toLocaleTimeString(),
        isoTimestamp: now.toISOString(),
        documentName: activeFileRef.current || undefined,
        message,
        type,
        source,
      },
    ]);
  };

  const handleSwitchCADInstance = async (opts: {
    port?: number;
    pid?: number;
    exePath?: string;
    file?: string;
    focus?: boolean;
    label?: string;
  }) => {
    const label = opts.label || (opts.port ? `AutoCAD :${opts.port}` : 'AutoCAD');
    addLog(`Basculement vers la session ${label}...`, "info", "system");
    try {
      const res = await CADService.switchCADInstance({
        port: opts.port,
        pid: opts.pid,
        exePath: opts.exePath,
        file: opts.file,
        focus: opts.focus ?? true,
      });
      if (!res?.success) {
        const message = res?.error || "Impossible de basculer vers cette session AutoCAD.";
        addToast(message, "error");
        addLog(message, "error", "backend");
        return;
      }
      const state = await CADHeartbeat.forceReconnect();
      const instLabel = res.instance?.label || label;
      const activeDoc = state.active_document || res.instance?.active_document || opts.file || '';
      addToast(
        activeDoc
          ? `Session active : ${instLabel} — ${activeDoc}`
          : `Session active : ${instLabel} (aucun dessin ouvert)`,
        "success"
      );
      addLog(
        `Session active basculée vers ${instLabel} (port ${res.instance?.port ?? state.active_plugin_port}).`,
        "success",
        "backend"
      );
    } catch (err: unknown) {
      const message = (err instanceof Error ? (err instanceof Error ? err.message : String(err)) : String(err));
      addToast(`Basculement impossible : ${message}`, "error");
      addLog(`Basculement impossible : ${message}`, "error", "backend");
    }
  };

  const handleFileChange = async (file: string, targetPort?: number) => {
    if (targetPort !== undefined && targetPort !== activePluginPort) {
      const targetInst = cadInstances.find(inst => inst.port === targetPort);
      await handleSwitchCADInstance({
        port: targetPort,
        pid: targetInst?.pid,
        exePath: targetInst?.exe_path,
        file,
        focus: true,
        label: targetInst?.label,
      });
      return;
    }

    addLog(`Activation du dessin ouvert : ${file}`, "info", "system");
    try {
      const requestedDrawing = availableDrawings.find(
        drawing => drawing.path === file || drawing.name === file
      );
      const expectedName = requestedDrawing?.name || file;
      const expectedPath = requestedDrawing?.path || '';
      const result = await CADService.activateDocument(file, targetPort);
      if (result?.success !== true) {
        const message = result?.error || 'réponse inattendue du bridge AutoCAD';
        addToast(`Activation impossible : ${message}`, "error");
        addLog(`Activation impossible : ${message}`, "error", "backend");
        return;
      }
      const state = await CADHeartbeat.forceReconnect();
      const normalizePath = (path: string) => path.replace(/\//g, '\\').toLocaleLowerCase();
      const selectedDrawingIsActive = expectedPath
        ? normalizePath(String(result.document_path || '')) === normalizePath(expectedPath)
        : result.active_document === expectedName;
      const watchdogMatchesActivation = result.document_path && state.document_path
        ? normalizePath(state.document_path) === normalizePath(result.document_path)
        : state.active_document === result.active_document;
      const isConfirmed = state.connected && selectedDrawingIsActive && watchdogMatchesActivation;
      if (!isConfirmed) {
        const message = `AutoCAD n'a pas activé « ${expectedName} ». Dessin actif : ${state.active_document || 'indisponible'}.`;
        addToast(message, "error");
        addLog(message, "error", "backend");
        return;
      }
    } catch (err: unknown) {
      const message = (err instanceof Error ? (err instanceof Error ? err.message : String(err)) : String(err));
      addToast(`Activation impossible : ${message}`, "error");
      addLog(`Activation impossible : ${message}`, "error", "backend");
    }
  };

  const handleReconnect = () => {
    addLog("Tentative de reconnexion au bridge AutoCAD...", "info", "system");
    CADHeartbeat.forceReconnect().then((state) => {
      if (state.connected) {
        addLog("Reconnexion réussie au serveur AutoCAD !", "success", "backend");
      } else {
        addLog(`Serveur AutoCAD indisponible : ${state.error || 'erreur inconnue'}`, "error", "backend");
      }
    });
  };

  const handleSaveWorkspace = async () => {
    try {
      const saved = await workspaceStore.saveNow({ silent: false });
      if (saved) {
        addToast(`Projet « ${saved.projectName} » enregistré sur disque.`, "success");
      }
    } catch (err: unknown) {
      addToast(`Enregistrement impossible : ${(err instanceof Error ? (err instanceof Error ? err.message : String(err)) : String(err))}`, "error");
    }
  };

  const handleSaveWorkspaceAs = async () => {
    try {
      const res = await workspaceStore.saveAsDialog();
      if (!res.cancelled && res.targetPath) {
        addToast(`Projet enregistré sous : ${res.targetPath}`, "success");
      }
    } catch (err: unknown) {
      addToast(`Enregistrement sous impossible : ${(err instanceof Error ? (err instanceof Error ? err.message : String(err)) : String(err))}`, "error");
    }
  };

  const handleOpenWorkspace = async () => {
    try {
      const res = await workspaceStore.openFromDialog();
      if (!res.cancelled && res.snapshot) {
        addToast(`Projet « ${res.snapshot.projectName} » ouvert.`, "success");
      }
    } catch (err: unknown) {
      addToast(`Ouverture du projet impossible : ${(err instanceof Error ? (err instanceof Error ? err.message : String(err)) : String(err))}`, "error");
    }
  };

  const handleOpenRecentWorkspace = async (id: string) => {
    try {
      const snap = await workspaceStore.openById(id);
      if (snap) {
        addToast(`Données CAD restaurées : ${snap.cadFileName || snap.projectName}`, "success");
      } else {
        addToast("Sauvegarde introuvable sur le disque.", "error");
      }
    } catch (err: unknown) {
      addToast(`Chargement impossible : ${(err instanceof Error ? (err instanceof Error ? err.message : String(err)) : String(err))}`, "error");
    }
  };

  const handleDeleteRecentWorkspace = async (id: string) => {
    try {
      await workspaceStore.deleteRecent(id);
      addToast("Sauvegarde supprimée.", "info");
    } catch (err: unknown) {
      addToast(`Suppression impossible : ${(err instanceof Error ? (err instanceof Error ? err.message : String(err)) : String(err))}`, "error");
    }
  };

  const handleNewWorkspace = () => {
    workspaceStore.createNewWorkspace();
    addToast("Nouvel espace de travail initialisé.", "info");
  };

  const handleLaunchAutoCAD = async (version: InstalledAutoCADVersion) => {
    const normalizeExe = (p: string) => p.replace(/\//g, '\\').toLowerCase();
    const matchedLive = cadInstances.find(
      inst => inst.exe_path && normalizeExe(inst.exe_path) === normalizeExe(version.exePath)
    );
    if (matchedLive) {
      await handleSwitchCADInstance({
        port: matchedLive.port,
        pid: matchedLive.pid,
        exePath: version.exePath,
        label: version.name,
        focus: true,
      });
      return;
    }

    addLog(`Ouverture de ${version.name} (${version.exePath})...`, "info", "system");
    try {
      const res = await launchInstalledAutoCAD(version.id);
      if (res?.success) {
        if (res.action === 'focused') {
          await CADHeartbeat.forceReconnect();
          if (res.bridgeConnected) {
            addToast(`Basculé vers ${version.name} — fenêtre mise au premier plan.`, "success");
            addLog(`${version.name} activé et mis au premier plan.`, "success", "backend");
          } else {
            addToast(
              `${version.name} mis au premier plan, mais son bridge n'a pas répondu (déployez le plugin et redémarrez AutoCAD).`,
              "warning"
            );
            addLog(`${version.name} mis au premier plan (bridge non détecté sur cette session).`, "warning", "backend");
          }
        } else {
          addToast(`Lancement de ${version.name} en cours...`, "success");
          addLog(`${version.name} démarré (PID ${res.pid ?? '?'}).`, "success", "backend");
          setTimeout(() => {
            CADHeartbeat.forceReconnect();
          }, 4000);
        }
      } else {
        const msg = res?.error || "Impossible d'ouvrir AutoCAD.";
        addToast(msg, "error");
        addLog(msg, "error", "backend");
      }
    } catch (err: unknown) {
      const msg = (err instanceof Error ? (err instanceof Error ? err.message : String(err)) : String(err));
      addToast(`Lancement AutoCAD impossible : ${msg}`, "error");
      addLog(`Lancement AutoCAD impossible : ${msg}`, "error", "backend");
    }
  };

  // Global CAD workspace shortcuts (Ctrl+S, Ctrl+Shift+S, Ctrl+O)
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (!(ev.ctrlKey || ev.metaKey)) return;
      const key = ev.key.toLowerCase();
      if (key === 's' && ev.shiftKey) {
        ev.preventDefault();
        handleSaveWorkspaceAs();
      } else if (key === 's') {
        ev.preventDefault();
        handleSaveWorkspace();
      } else if (key === 'o') {
        ev.preventDefault();
        handleOpenWorkspace();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const effectiveActiveFile = activeFile || workspaceState.cadFileName || '';

  useEffect(() => {
    activeFileRef.current = effectiveActiveFile;
  }, [effectiveActiveFile]);

  return (
    <ColorManagerProvider>
    <div className="flex h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden font-sans">
      <Sidebar activeTool={activeTool} onNavigate={setActiveTool} />
      
      <div className="flex-1 flex flex-col min-w-0">
        <Header
          isConnected={isConnected}
          activeFile={effectiveActiveFile}
          availableDrawings={availableDrawings}
          cadInstances={cadInstances}
          activePluginPort={activePluginPort}
          onFileChange={handleFileChange}
          onSwitchCADInstance={handleSwitchCADInstance}
          onReconnect={handleReconnect}
          isDarkMode={isDarkMode}
          toggleTheme={toggleTheme}
          workspaceState={workspaceState}
          onNewWorkspace={handleNewWorkspace}
          onOpenWorkspace={handleOpenWorkspace}
          onOpenRecentWorkspace={handleOpenRecentWorkspace}
          onDeleteRecentWorkspace={handleDeleteRecentWorkspace}
          onSaveWorkspace={handleSaveWorkspace}
          onSaveWorkspaceAs={handleSaveWorkspaceAs}
          onLaunchAutoCAD={handleLaunchAutoCAD}
        />
        
        <div className="flex-1 flex overflow-hidden relative">
          <main className={`flex-1 overflow-auto custom-scrollbar bg-slate-50 dark:bg-slate-950 ${activeTool === 'preview' || activeTool === 'workflows' ? 'p-0' : 'p-8'}`}>
            {/* Polyline Preview Container */}
            <div className={activeTool === 'preview' ? "w-full h-full flex flex-col" : "hidden"}>
              <div className="flex-1 relative">
                <PolylinePreview
                  activeFile={effectiveActiveFile}
                  isActive={activeTool === 'preview'}
                  isDarkMode={isDarkMode}
                />
              </div>
            </div>

            {/* Workflows Studio Container */}
            <div className={activeTool === 'workflows' ? "w-full h-full flex flex-col" : "hidden"}>
              <WorkflowStudio
                activeFile={effectiveActiveFile}
                isConnected={isConnected}
                isActive={activeTool === 'workflows'}
              />
            </div>

            {/* Standard Dashboard and CAD Operations Layout */}
            <div className={activeTool !== 'preview' && activeTool !== 'workflows' ? "" : "hidden"}>
              <ToolLayout title={activeTool === 'search' ? 'RECHERCHE AVANCÉE' : activeTool.toUpperCase()}>
                <div className={activeTool === 'dashboard' ? "" : "hidden"}>
                  <Dashboard onNavigate={setActiveTool} />
                </div>
                <div className={activeTool === 'polyline' ? "" : "hidden"}>
                  <PolylineTools activeFile={effectiveActiveFile} isActive={activeTool === 'polyline'} />
                </div>
                <div className={activeTool === 'counter' ? "" : "hidden"}>
                  <BlockCounter activeFile={effectiveActiveFile} />
                </div>
                <div className={activeTool === 'layers' ? "" : "hidden"}>
                  <LayerManager activeFile={effectiveActiveFile} />
                </div>
                <div className={activeTool === 'blocks' ? "" : "hidden"}>
                  <BlockManager activeFile={effectiveActiveFile} />
                </div>
                <div className={activeTool === 'batch' ? "" : "hidden"}>
                  <BatchProcessor
                    activeFile={effectiveActiveFile}
                    isConnected={isConnected}
                    isActive={activeTool === 'batch'}
                  />
                </div>
                <div className={activeTool === 'excel' ? "" : "hidden"}>
                  <ExcelInteractiveProcessor
                    activeFile={effectiveActiveFile}
                    isConnected={isConnected}
                    isActive={activeTool === 'excel'}
                  />
                </div>
                <div className={activeTool === 'colorizer' ? "" : "hidden"}>
                  <BlockColorizer activeFile={effectiveActiveFile} isConnected={isConnected} />
                </div>
                <div className={activeTool === 'search' ? "" : "hidden"}>
                  <AdvancedSearch activeFile={effectiveActiveFile} isConnected={isConnected} />
                </div>
                <div className={activeTool === 'library' ? "" : "hidden"}>
                  <LibraryView isDarkMode={isDarkMode} />
                </div>
                <div className={activeTool === 'advanced' ? "" : "hidden"}>
                  <AdvancedTools />
                </div>
                <div className={activeTool === 'settings' ? "" : "hidden"}>
                  <Settings isDarkMode={isDarkMode} onSetTheme={setTheme} />
                </div>
              </ToolLayout>
            </div>
          </main>

          <LogDrawer 
            isOpen={showLogs} 
            onClose={() => setShowLogs(false)} 
            logs={logs} 
            onClear={() => setLogs([])}
            activeFile={effectiveActiveFile}
          />

          <QuickSettingsDrawer
            isOpen={showQuickSettings}
            onClose={() => setShowQuickSettings(false)}
            isDarkMode={isDarkMode}
            toggleTheme={() => {
              toggleTheme();
              addLog(`Thème changé vers ${!isDarkMode ? 'Sombre' : 'Clair'}`, 'info', 'ui');
            }}
          />

          <RightSidebar 
            onToggleLogs={() => {
              setShowLogs(!showLogs);
              if (!showLogs) setShowQuickSettings(false);
            }} 
            onToggleConfig={() => {
              setShowQuickSettings(!showQuickSettings);
              if (!showQuickSettings) setShowLogs(false);
              addLog("Accès configuration rapide...", "info", "ui");
            }}
            logsActive={showLogs}
            configActive={showQuickSettings}
          />
        </div>
      </div>
    </div>
    </ColorManagerProvider>
  );
}

export default App;