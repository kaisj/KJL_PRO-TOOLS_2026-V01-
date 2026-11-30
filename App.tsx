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
import LibraryView from './components/tools/LibraryView.tsx';
import AdvancedTools from './components/tools/AdvancedTools.tsx';
import Settings from './components/tools/Settings.tsx';
import { CADService, CADHeartbeat } from './bridge.ts';

// Importation des types et du ToastContext
import { ToolType } from './types.ts';
import { useToast } from './components/ToastContext.tsx';

function App() {
  const [activeTool, setActiveTool] = useState<ToolType>('dashboard');
  const [isConnected, setIsConnected] = useState(false);
  const [activeFile, setActiveFile] = useState('');
  const [availableDrawings, setAvailableDrawings] = useState<string[]>([]);
  const [showLogs, setShowLogs] = useState(false);
  const [showQuickSettings, setShowQuickSettings] = useState(false);
  const [logs, setLogs] = useState<any[]>([]);
  const [isDarkMode, setIsDarkMode] = useState(true);

  const { addToast } = useToast();
  const isFirstRender = useRef(true);
  const prevConnected = useRef(isConnected);
  const prevFile = useRef(activeFile);

  useEffect(() => {
    addLog("Lancement du système KJL Pro v2026...", "info", "system");
    addLog("Démarrage du Heartbeat de communication AutoCAD Class-based...", "info", "backend");
    
    // Start background heartbeat polling
    CADHeartbeat.start(3000);

    // Subscribe to class-based resilient heartbeat updates
    const unsubscribe = CADHeartbeat.subscribe((state) => {
      setIsConnected(state.connected);
      if (state.connected && state.active_document) {
        setActiveFile(state.active_document);
      } else {
        setActiveFile('');
      }

      if (state.error) {
        addLog(`Watchdog: ${state.error}`, "warning", "backend");
      }
    });

    return () => {
      unsubscribe();
      CADHeartbeat.stop();
    };
  }, []);

  // List the documents really open in AutoCAD while the bridge is connected.
  useEffect(() => {
    if (!isConnected) {
      setAvailableDrawings([]);
      return;
    }
    let alive = true;
    const refreshDrawings = () => {
      CADService.getOpenDocuments()
        .then((docs: any) => {
          if (!alive || !Array.isArray(docs)) return;
          setAvailableDrawings(docs
            .map((item: any) => (typeof item === 'string' ? item : item?.name))
            .filter((name: any): name is string => typeof name === 'string' && name.length > 0));
        })
        .catch((err: any) => {
          if (alive) addLog(`Lecture des dessins ouverts impossible : ${err?.message || String(err)}`, "warning", "backend");
        });
    };
    refreshDrawings();
    const timer = window.setInterval(refreshDrawings, 10000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [isConnected]);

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
    setLogs(prev => [...prev, { id: Date.now().toString() + Math.random().toString(36).substring(7), timestamp: new Date().toLocaleTimeString(), message, type, source }]);
  };

  const handleFileChange = async (file: string) => {
    addLog(`Activation du dessin ouvert : ${file}`, "info", "system");
    try {
      const result = await CADService.activateDocument(file);
      if (result?.success !== true) {
        const message = result?.error || 'réponse inattendue du bridge AutoCAD';
        addToast(`Activation impossible : ${message}`, "error");
        addLog(`Activation impossible : ${message}`, "error", "backend");
        return;
      }
      addToast(`Dessin actif dans AutoCAD : ${result.active_document || file}`, "success");
      CADHeartbeat.forceReconnect();
    } catch (err: any) {
      const message = err?.message || String(err);
      addToast(`Activation impossible : ${message}`, "error");
      addLog(`Activation impossible : ${message}`, "error", "backend");
    }
  };

  const handleReconnect = () => {
    addLog("Tentative de reconnexion au bridge AutoCAD...", "info", "system");
    if (isConnected) {
      CADHeartbeat.forceDisconnect();
      addLog("Déconnecté manuellement du bridge AutoCAD.", "warning", "system");
      return;
    }

    CADHeartbeat.forceReconnect().then((state) => {
      if (state.connected) {
        addLog("Reconnexion réussie au serveur AutoCAD !", "success", "backend");
      } else {
        addLog(`Serveur AutoCAD indisponible : ${state.error || 'erreur inconnue'}`, "error", "backend");
      }
    });
  };

  return (
    <div className={`${isDarkMode ? 'dark' : ''} flex h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden font-sans`}>
      <Sidebar activeTool={activeTool} onNavigate={setActiveTool} />
      
      <div className="flex-1 flex flex-col min-w-0">
        <Header
          isConnected={isConnected}
          activeFile={activeFile}
          availableDrawings={availableDrawings}
          onFileChange={handleFileChange}
          onReconnect={handleReconnect}
          isDarkMode={isDarkMode}
          toggleTheme={() => setIsDarkMode(!isDarkMode)}
        />
        
        <div className="flex-1 flex overflow-hidden relative">
          <main className={`flex-1 overflow-auto custom-scrollbar bg-slate-50 dark:bg-slate-950 ${activeTool === 'preview' ? 'p-0' : 'p-8'}`}>
            {/* Polyline Preview Container */}
            <div className={activeTool === 'preview' ? "w-full h-full flex flex-col" : "hidden"}>
              <div className="flex-1 relative">
                <PolylinePreview activeFile={activeFile} isActive={activeTool === 'preview'} />
              </div>
            </div>

            {/* Standard Dashboard and CAD Operations Layout */}
            <div className={activeTool !== 'preview' ? "" : "hidden"}>
              <ToolLayout title={activeTool.toUpperCase()}>
                <div className={activeTool === 'dashboard' ? "" : "hidden"}>
                  <Dashboard onNavigate={setActiveTool} />
                </div>
                <div className={activeTool === 'polyline' ? "" : "hidden"}>
                  <PolylineTools activeFile={activeFile} isActive={activeTool === 'polyline'} />
                </div>
                <div className={activeTool === 'counter' ? "" : "hidden"}>
                  <BlockCounter activeFile={activeFile} />
                </div>
                <div className={activeTool === 'layers' ? "" : "hidden"}>
                  <LayerManager activeFile={activeFile} />
                </div>
                <div className={activeTool === 'blocks' ? "" : "hidden"}>
                  <BlockManager activeFile={activeFile} />
                </div>
                <div className={activeTool === 'library' ? "" : "hidden"}>
                  <LibraryView />
                </div>
                <div className={activeTool === 'advanced' ? "" : "hidden"}>
                  <AdvancedTools />
                </div>
                <div className={activeTool === 'settings' ? "" : "hidden"}>
                  <Settings />
                </div>
              </ToolLayout>
            </div>
          </main>

          <LogDrawer 
            isOpen={showLogs} 
            onClose={() => setShowLogs(false)} 
            logs={logs} 
            onClear={() => setLogs([])}
          />

          <QuickSettingsDrawer
            isOpen={showQuickSettings}
            onClose={() => setShowQuickSettings(false)}
            isDarkMode={isDarkMode}
            toggleTheme={() => {
              setIsDarkMode(!isDarkMode);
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
  );
}

export default App;