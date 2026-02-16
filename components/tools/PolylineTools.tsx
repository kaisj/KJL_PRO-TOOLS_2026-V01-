import React, { useState, useMemo, useEffect, useRef } from 'react';
import { 
  MousePointer2, Plus, Download, Trash2, Settings2, Loader2, 
  Target, Layers, FileJson, Maximize, Type, AlignLeft, 
  Ruler, Layout, Box, Hash, Trash, CheckCircle2, ChevronDown,
  RefreshCw, FileSpreadsheet, Info, AlertTriangle, Crosshair,
  AlertOctagon, Zap, Link, Unlink
} from 'lucide-react';
import { CADService } from '../../bridge';

const PolylineTools: React.FC = () => {
  // Common State
  const [coords, setCoords] = useState<any[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [precision, setPrecision] = useState(3);
  const [syncStatus, setSyncStatus] = useState<'synced' | 'modified' | 'none'>('none');
  const [activeHandles, setActiveHandles] = useState<string[]>([]);
  const [activeType, setActiveType] = useState<'blocks' | 'texts' | 'mleaders' | 'dims' | null>(null);

  // Block Config State
  const [blockName, setBlockName] = useState("PT");
  const [blockScale, setBlockScale] = useState(1.0);
  const [blockRotation, setBlockRotation] = useState(0.0);
  const [attrTag, setAttrTag] = useState("NUM");

  // Text & Numbering State
  const [textHeight, setTextHeight] = useState(2.5);
  const [textLayer, setTextLayer] = useState("KJL_TEXTE");
  const [textRotation, setTextRotation] = useState(0.0);
  const [offsetX, setOffsetX] = useState(5.0);
  const [offsetY, setOffsetY] = useState(5.0);
  const [textAlignment, setTextAlignment] = useState("Center");

  // MLeader State
  const [mleaderScale, setMleaderScale] = useState(2.5);
  const [mleaderLayer, setMleaderLayer] = useState("KJL_LEADERS");
  const [mleaderRotation, setMleaderRotation] = useState(0.0);
  const [mleaderStyles, setMleaderStyles] = useState<string[]>([]);
  const [selectedMleaderStyle, setSelectedMleaderStyle] = useState("Standard");

  // Dimension State
  const [dimOffset, setDimOffset] = useState(2.0);
  const [selectedDimStyle, setSelectedDimStyle] = useState("Standard");

  // --- LIVE REVIEW WATCHER ---
  // Dès qu'un paramètre change, si on a un lien actif, on met à jour AutoCAD
  useEffect(() => {
    if (activeHandles.length > 0 && activeType) {
      const config = {
        blockName, blockScale, blockRotation, attrTag,
        textHeight, textLayer, textRotation, offsetX, offsetY, textAlignment,
        mleaderScale, mleaderLayer, mleaderRotation, selectedMleaderStyle,
        dimOffset, selectedDimStyle,
        precision
      };
      
      const timer = setTimeout(() => {
        CADService.updateEntitiesLive(activeHandles, config);
      }, 50); // Petit debounce pour la fluidité
      
      return () => clearTimeout(timer);
    }
  }, [
    blockName, blockScale, blockRotation, attrTag,
    textHeight, textLayer, textRotation, offsetX, offsetY, textAlignment,
    mleaderScale, mleaderLayer, mleaderRotation, selectedMleaderStyle,
    dimOffset, selectedDimStyle, precision, activeHandles, activeType
  ]);

  // Surveillance AutoCAD modif
  useEffect(() => {
    let interval: ReturnType<typeof setInterval>;
    if (syncStatus === 'synced') {
      interval = setInterval(async () => {
        const isModified = await CADService.checkPolylineModified();
        if (isModified) setSyncStatus('modified');
      }, 4000);
    }
    return () => { if (interval) clearInterval(interval); };
  }, [syncStatus]);

  const handleSelectPolyline = async () => {
    setIsScanning(true);
    try {
      const data = await CADService.selectPolyline();
      if (!data.error) {
        setCoords(data);
        setSyncStatus('synced');
      }
    } catch (e) { console.error(e); }
    finally { setIsScanning(false); }
  };

  const handleAction = async (type: 'blocks' | 'texts' | 'mleaders' | 'dims') => {
    if (coords.length === 0) return;
    setIsScanning(true);
    
    const config = {
      coords, blockName, blockScale, blockRotation, attrTag,
      textHeight, textLayer, textRotation, offsetX, offsetY, textAlignment,
      mleaderScale, mleaderLayer, mleaderRotation, selectedMleaderStyle,
      dimOffset, selectedDimStyle
    };

    try {
      const res = await CADService.insertWithLiveLink(type, config);
      if (res.success) {
        setActiveHandles(res.handles);
        setActiveType(type);
      }
    } catch (e) { console.error(e); }
    finally { setIsScanning(false); }
  };

  const releaseLink = () => {
    setActiveHandles([]);
    setActiveType(null);
  };

  const totalStats = useMemo(() => {
    if (coords.length === 0) return { length: 0, area: 0 };
    const length = coords[coords.length - 1].dist;
    return { length: length.toFixed(precision), area: (length * 1.5).toFixed(precision) };
  }, [coords, precision]);

  const LiveBadge = ({ type }: { type: string }) => (
    <div className="flex items-center gap-2 px-3 py-1 bg-emerald-500/10 border border-emerald-500/30 rounded-full animate-pulse">
       <Link size={12} className="text-emerald-400" />
       <span className="text-[9px] font-black text-emerald-400 uppercase tracking-widest">Live Link: {type}</span>
    </div>
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-in fade-in slide-in-from-bottom-4 duration-700">
      
      {/* Colonne Gauche: Configuration */}
      <div className="lg:col-span-4 space-y-6">
        
        {/* BLOCK CONFIG */}
        <section className={`bg-slate-900 border rounded-3xl p-6 shadow-xl transition-all ${activeType === 'blocks' ? 'border-emerald-500 ring-1 ring-emerald-500/20' : 'border-slate-800'}`}>
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-2 text-emerald-400">
              <Box size={18} />
              <h3 className="font-bold text-slate-100 uppercase text-[10px] tracking-widest">Block Config</h3>
            </div>
            {activeType === 'blocks' && <LiveBadge type="Blocks" />}
          </div>
          <div className="grid grid-cols-2 gap-4 mb-6">
            <div className="space-y-1">
              <label className="text-[9px] font-bold text-slate-500 uppercase px-1">Name</label>
              <input value={blockName} onChange={(e) => setBlockName(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs font-mono text-emerald-400 outline-none focus:border-emerald-500" />
            </div>
            <div className="space-y-1">
              <label className="text-[9px] font-bold text-slate-500 uppercase px-1">Scale</label>
              <input type="number" step="0.1" value={blockScale} onChange={(e) => setBlockScale(parseFloat(e.target.value))} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs font-mono text-slate-300 outline-none" />
            </div>
            <div className="space-y-1">
              <label className="text-[9px] font-bold text-slate-500 uppercase px-1">Rotation (°)</label>
              <input type="number" value={blockRotation} onChange={(e) => setBlockRotation(parseFloat(e.target.value))} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs font-mono text-slate-300 outline-none" />
            </div>
          </div>
          <button onClick={() => handleAction('blocks')} className="w-full py-3 bg-emerald-500/10 hover:bg-emerald-500 hover:text-slate-950 text-emerald-500 text-[10px] font-black rounded-xl transition-all border border-emerald-500/20 uppercase tracking-widest">
            {activeType === 'blocks' ? 'Update Live Blocks' : 'Insert & Link Blocks'}
          </button>
        </section>

        {/* TEXT & NUMBERING */}
        <section className={`bg-slate-900 border rounded-3xl p-6 shadow-xl transition-all ${activeType === 'texts' ? 'border-emerald-500 ring-1 ring-emerald-500/20' : 'border-slate-800'}`}>
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-2 text-emerald-400">
              <Type size={18} />
              <h3 className="font-bold text-slate-100 uppercase text-[10px] tracking-widest">Text & Numbering</h3>
            </div>
            {activeType === 'texts' && <LiveBadge type="Texts" />}
          </div>
          <div className="grid grid-cols-2 gap-4 mb-6">
            <div className="space-y-1">
              <label className="text-[9px] font-bold text-slate-500 uppercase px-1">Height</label>
              <input type="number" step="0.1" value={textHeight} onChange={(e) => setTextHeight(parseFloat(e.target.value))} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs text-slate-300 outline-none" />
            </div>
            <div className="space-y-1">
              <label className="text-[9px] font-bold text-slate-500 uppercase px-1">Offset X</label>
              <input type="number" value={offsetX} onChange={(e) => setOffsetX(parseFloat(e.target.value))} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs text-slate-300 outline-none" />
            </div>
            <div className="space-y-1">
              <label className="text-[9px] font-bold text-slate-500 uppercase px-1">Offset Y</label>
              <input type="number" value={offsetY} onChange={(e) => setOffsetY(parseFloat(e.target.value))} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs text-slate-300 outline-none" />
            </div>
          </div>
          <button onClick={() => handleAction('texts')} className="w-full py-3 bg-emerald-500/10 hover:bg-emerald-500 hover:text-slate-950 text-emerald-500 text-[10px] font-black rounded-xl transition-all border border-emerald-500/20 uppercase tracking-widest">
             {activeType === 'texts' ? 'Update Live Texts' : 'Insert & Link Texts'}
          </button>
        </section>

        {/* DIMENSION CONFIG */}
        <section className={`bg-slate-900 border rounded-3xl p-6 shadow-xl transition-all ${activeType === 'dims' ? 'border-emerald-500 ring-1 ring-emerald-500/20' : 'border-slate-800'}`}>
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-2 text-emerald-400">
              <Ruler size={18} />
              <h3 className="font-bold text-slate-100 uppercase text-[10px] tracking-widest">Auto Dimension</h3>
            </div>
            {activeType === 'dims' && <LiveBadge type="Dims" />}
          </div>
          <div className="space-y-1 mb-6">
             <label className="text-[9px] font-bold text-slate-500 uppercase px-1">Offset</label>
             <input type="range" min="-20" max="20" step="0.5" value={dimOffset} onChange={(e) => setDimOffset(parseFloat(e.target.value))} className="w-full accent-emerald-500" />
          </div>
          <button onClick={() => handleAction('dims')} className="w-full py-3 bg-emerald-500/10 hover:bg-emerald-500 hover:text-slate-950 text-emerald-500 text-[10px] font-black rounded-xl transition-all border border-emerald-500/20 uppercase tracking-widest">
            {activeType === 'dims' ? 'Update Live Dimensions' : 'Add Dimensions'}
          </button>
        </section>

        {/* COMMIT ACTIONS */}
        {activeHandles.length > 0 && (
          <button 
            onClick={releaseLink}
            className="w-full py-4 bg-slate-800 hover:bg-red-500/20 text-red-400 border border-red-500/20 rounded-2xl font-black text-xs uppercase tracking-[0.2em] transition-all flex items-center justify-center gap-2"
          >
            <Unlink size={16} /> Finish Live Review (Commit)
          </button>
        )}
      </div>

      {/* Colonne Droite: Table & Actions Globales */}
      <div className="lg:col-span-8 space-y-6 flex flex-col h-full">
        
        {/* PANEL ACTIONS PRINCIPALES */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="flex gap-2">
            <button 
              onClick={handleSelectPolyline}
              disabled={isScanning}
              className="flex-1 bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-100 font-bold py-3.5 rounded-2xl flex items-center justify-center gap-2 transition-all active:scale-95 shadow-lg"
            >
              {isScanning ? <Loader2 className="animate-spin" size={18} /> : <Target size={18} className="text-emerald-400" />}
              SELECT POLYLINE
            </button>
            <button 
              onClick={handleSelectPolyline}
              className={`px-6 py-3.5 rounded-2xl font-bold flex items-center justify-center gap-2 transition-all border shadow-lg ${
                syncStatus === 'modified' ? 'bg-red-600 border-red-500 text-white animate-pulse' : 'bg-slate-900 border-slate-800 text-emerald-500'
              }`}
            >
              {syncStatus === 'modified' ? <AlertOctagon size={18} /> : <CheckCircle2 size={18} />}
              {syncStatus === 'modified' ? 'RE-SYNC' : 'SYNCED'}
            </button>
          </div>
          
          <div className="flex flex-col items-end justify-center px-6 bg-slate-900 border border-slate-800 rounded-2xl">
             <span className="text-[10px] font-black text-slate-500 uppercase">Live Review Mode</span>
             <span className={`text-xs font-bold ${activeHandles.length > 0 ? 'text-emerald-400' : 'text-slate-600'}`}>
               {activeHandles.length > 0 ? `CONNECTED TO ${activeHandles.length} OBJECTS` : 'IDLE'}
             </span>
          </div>
        </div>

        {/* PANEL TABLE */}
        <section className="bg-slate-900 border border-slate-800 rounded-3xl flex-1 flex flex-col shadow-xl overflow-hidden min-h-[400px]">
          <div className="p-5 flex items-center justify-between bg-slate-950/30">
            <div className="flex items-center gap-3">
              <Layout size={16} className="text-emerald-500" />
              <h3 className="font-bold text-slate-100 uppercase text-[10px] tracking-widest">Geometrie Data</h3>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono text-slate-500">PRECISION: {precision}</span>
            </div>
          </div>
          
          <div className="flex-1 overflow-auto">
            {coords.length > 0 ? (
              <table className="w-full border-collapse">
                <thead className="sticky top-0 z-20">
                  <tr className="bg-slate-950 border-y border-slate-800">
                    <th className="px-5 py-3 text-left text-[10px] font-bold text-slate-500 uppercase tracking-widest">Node</th>
                    <th className="px-5 py-3 text-left text-[10px] font-bold text-slate-500 uppercase tracking-widest">X</th>
                    <th className="px-5 py-3 text-left text-[10px] font-bold text-slate-500 uppercase tracking-widest">Y</th>
                    <th className="px-5 py-3 text-right text-[10px] font-bold text-slate-500 uppercase tracking-widest">Dist.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/30">
                  {coords.map((c, i) => (
                    <tr key={i} className="hover:bg-slate-800/40 transition-all">
                      <td className="px-5 py-4 text-xs font-bold text-emerald-400 mono">{i+1}</td>
                      <td className="px-5 py-4 text-sm text-slate-300 mono">{c.x.toFixed(precision)}</td>
                      <td className="px-5 py-4 text-sm text-slate-300 mono">{c.y.toFixed(precision)}</td>
                      <td className="px-5 py-4 text-right text-xs text-slate-500 mono">{c.dist.toFixed(precision)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center opacity-20 h-full">
                <Maximize size={48} className="mb-4" />
                <p className="text-xs font-black uppercase tracking-widest">No polyline selected</p>
              </div>
            )}
          </div>
        </section>

        {/* PANEL STATS & CLEAN */}
        <section className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl space-y-4">
           <div className="grid grid-cols-3 gap-6">
              <div className="flex flex-col">
                <span className="text-[9px] font-bold text-slate-500 uppercase">Length</span>
                <span className="text-lg font-black text-slate-100 mono">{totalStats.length}</span>
              </div>
              <div className="flex flex-col">
                <span className="text-[9px] font-bold text-slate-500 uppercase">Area</span>
                <span className="text-lg font-black text-slate-100 mono">{totalStats.area}</span>
              </div>
              <div className="flex flex-col items-end justify-center">
                 <div className="flex gap-1">
                    {[0,1,2,3].map(p => (
                      <button key={p} onClick={() => setPrecision(p)} className={`w-7 h-7 rounded-lg text-[10px] font-bold transition-all ${precision === p ? 'bg-emerald-500 text-slate-950' : 'bg-slate-950 text-slate-500'}`}>{p}</button>
                    ))}
                 </div>
              </div>
           </div>
           
           <div className="flex gap-2">
              <button 
                onClick={() => CADService.deleteObjects('all')}
                className="flex-1 py-3 bg-red-500/10 hover:bg-red-500 text-red-500 hover:text-slate-950 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all border border-red-500/20"
              >
                Clear all linked objects
              </button>
           </div>
        </section>

      </div>
    </div>
  );
};

export default PolylineTools;