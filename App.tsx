
import React, { useState, useEffect } from 'react';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import ToolLayout from './components/ToolLayout';
import Dashboard from './components/tools/Dashboard';
import PolylineTools from './components/tools/PolylineTools';
import PolylinePreview from './components/tools/PolylinePreview';
import BlockCounter from './components/tools/BlockCounter';
import LayerManager from './components/tools/LayerManager';
import BlockManager from './components/tools/BlockManager';
import LibraryView from './components/tools/LibraryView';
import AdvancedTools from './components/tools/AdvancedTools';
import Settings from './components/tools/Settings';
import { ToolType } from './types';

const App: React.FC = () => {
  const [activeTool, setActiveTool] = useState<ToolType>('dashboard');
  const [isConnected, setIsConnected] = useState(false);
  const [activeFile, setActiveFile] = useState('JK_Docking_Station.dwg');

  // Simulate initial connection
  useEffect(() => {
    const timer = setTimeout(() => setIsConnected(true), 1500);
    return () => clearTimeout(timer);
  }, []);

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
    <div className="flex h-screen bg-slate-950 overflow-hidden">
      <Sidebar activeTool={activeTool} onNavigate={setActiveTool} />
      
      <div className="flex-1 flex flex-col min-w-0">
        <Header 
          isConnected={isConnected} 
          activeFile={activeFile} 
          onFileChange={setActiveFile}
          onReconnect={() => setIsConnected(!isConnected)}
        />
        
        <main className="flex-1 overflow-auto p-0">
          <ToolLayout title={activeTool === 'dashboard' ? 'MENU PRINCIPAL' : activeTool.toUpperCase()}>
            {renderTool()}
          </ToolLayout>
        </main>
      </div>
    </div>
  );
};

export default App;
