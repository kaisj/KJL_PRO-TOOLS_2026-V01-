import React, { useState, useEffect } from 'react';
import Sidebar from './components/Sidebar.tsx';
import Header from './components/Header.tsx';
import RightSidebar from './components/RightSidebar.tsx';
import LogDrawer from './components/LogDrawer.tsx';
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

// Importation des types
import { ToolType } from './types.ts';

function App() {
  const [activeTool, setActiveTool] = useState<ToolType>('dashboard');
  const [isConnected, setIsConnected] = useState(false);
  const [activeFile, setActiveFile] = useState('JK_Docking_Station.dwg');
  const [showLogs, setShowLogs] = useState(false);
  const [logs, setLogs] = useState<any[]>([]);
  const [isDarkMode, setIsDarkMode] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => {
      setIsConnected(true);
      addLog("Système KJL Pro 2026 connecté.", "success");
    }, 1200);
    return () => clearTimeout(timer);
  }, []);

  const addLog = (message: string, type: any = 'info') => {
    setLogs(prev => [...prev, { id: Date.now().toString(), timestamp: new Date().toLocaleTimeString(), message, type }]);
  };

  const renderTool = () => {
    switch (activeTool) {
      case 'dashboard': return <Dashboard onNavigate={setActiveTool} />;
      case 'polyline': return <PolylineTools />;
      case 'preview': return <PolylinePreview />;
      case 'counter': return <BlockCounter />;
      case 'layers': return <LayerManager />;
      case 'blocks': return <BlockManager />;
      case 'library': return <LibraryView />;
      case 'advanced': return <AdvancedTools />;
      case 'settings': return <Settings />;
      default: return <Dashboard onNavigate={setActiveTool} />;
    }
  };

  return (
    <div className={`${isDarkMode ? 'dark' : ''} flex h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden font-sans`}>
      <Sidebar activeTool={activeTool} onNavigate={setActiveTool} />
      
      <div className="flex-1 flex flex-col min-w-0">
        <Header 
          isConnected={isConnected} 
          activeFile={activeFile} 
          onFileChange={setActiveFile}
          onReconnect={() => setIsConnected(!isConnected)}
          isDarkMode={isDarkMode}
          toggleTheme={() => setIsDarkMode(!isDarkMode)}
        />
        
        <div className="flex-1 flex overflow-hidden relative">
          <main className="flex-1 overflow-auto p-8 custom-scrollbar bg-slate-50 dark:bg-slate-950">
            <ToolLayout title={activeTool.toUpperCase()}>
              {renderTool()}
            </ToolLayout>
          </main>

          <LogDrawer 
            isOpen={showLogs} 
            onClose={() => setShowLogs(false)} 
            logs={logs} 
            onClear={() => setLogs([])}
          />

          <RightSidebar 
            onToggleLogs={() => setShowLogs(!showLogs)} 
            onToggleConfig={() => addLog("Accès configuration rapide...", "info")}
            logsActive={showLogs}
          />
        </div>
      </div>
    </div>
  );
}

export default App;