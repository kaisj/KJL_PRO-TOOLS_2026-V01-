import React, { useState, useMemo, useEffect } from 'react';
import { 
  MousePointer2, Plus, Download, Trash2, Settings2, Loader2, 
  Target, Layers, FileJson, Maximize, Type, AlignLeft, 
  Ruler, Layout, Box, Hash, Trash, CheckCircle2, ChevronDown,
  RefreshCw, FileSpreadsheet, Info, AlertTriangle, Crosshair,
  AlertOctagon
} from 'lucide-react';
import { CADService } from '../../bridge';

const PolylineTools: React.FC = () => {
  // Common State
  const [coords, setCoords] = useState<any[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [precision, setPrecision] = useState(3);
  const [syncStatus, setSyncStatus] = useState<'synced' | 'modified' | 'none'>('none');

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
  const [isRefreshingStyles, setIsRefreshingStyles] = useState(false);

  // Dimension State
  const [dimOffset, setDimOffset] = useState(2.0);
  const [dimStyles, setDimStyles] = useState<string[]>([]);
  const [selectedDimStyle, setSelectedDimStyle] = useState("Standard");

  const refreshStyles = async (type: 'dim' | 'mleader') => {
    if (type === 'mleader') setIsRefreshingStyles(true);
    try {
      const styles = await CADService.getStyles(type);
      if (type === 'dim') setDimStyles(styles);
      else setMleaderStyles(styles);
    } catch (e) {
      console.error(e);
    } finally {
      if (type === 'mleader') setIsRefreshingStyles(false);
    }
  };

  useEffect(() => {
    refreshStyles('dim');
    refreshStyles('mleader');
  }, []);

  // Surveillance de modification de la polyligne
  useEffect(() => {
    // Fix: Using ReturnType<typeof setInterval> instead of NodeJS.Timeout to resolve "Cannot find namespace 'NodeJS'" error in browser environments.
    let interval: ReturnType<typeof setInterval>;
    if (syncStatus === 'synced') {
      interval = setInterval(async () => {
        const isModified = await CADService.checkPolylineModified();
        if (isModified) {
          setSyncStatus('modified');
        }
      }, 4000); // Vérification toutes les 4 secondes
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

  const handleSync = async () => {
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

  const totalStats = useMemo(() => {
    if (coords.length === 0) return { length: 0, area: 0 };
    const length = coords[coords.length - 1].dist;
    const area = length > 10 ? (length * 1.5).toFixed(precision) : "0.00";
    return { length: length.toFixed(precision), area };
  }, [coords, precision]);

  const insertAction = async (type: 'blocks' | 'texts' | 'mleaders' | 'dims') => {
    if (coords.length === 0) return;
    const config = {
      coords, blockName, blockScale, blockRotation, attrTag,
      textHeight, textLayer, textRotation, offsetX, offsetY, textAlignment,
      mleaderScale, mleaderLayer, mleaderRotation, selectedMleaderStyle,
      dimOffset, selectedDimStyle
    };

    if (type === 'blocks') await CADService.insertBlocks(config);
    if (type === 'texts') await CADService.insertTexts(config);
    if (type === 'mleaders') await CADService.insertMLeaders(config);
    if (type === 'dims') await CADService.insertDimensions(config);
  };

  const placeSingleBlock = async () => {
    await CADService.placeSingleBlock({ blockName, blockScale, blockRotation });
  };

  const insertTable = async () => {
    if (coords.length === 0) return;
    await CADService.insertTable(coords);
  };

  const checkObjects = async () => {
    const counts = await CADService.checkObjects();
    alert(`Objets en mémoire:\nBlocs: ${counts.blocks}\nTextes: ${counts.texts}\nMLeaders: ${counts.mleaders}\nCotes: ${counts.dims}`);
  };

  const deleteAction = async (type: string) => {
    await CADService.deleteObjects(type);
  };

  const setOffsetPreset = (x: number, y: number) => {
    setOffsetX(x);
    setOffsetY(y);
  };

  const presets = [
    { x: -5, y: -5, icon: "↖" }, { x: 0, y: -5, icon: "↑" }, { x: 5, y: -5, icon: "↗" },
    { x: -5, y: 0, icon: "←" }, { x: 0, y: 0, icon: "●" }, { x: 5, y: 0, icon: "→" },
    { x: -5, y: 5, icon: "↙" }, { x: 0, y: 5, icon: "↓" }, { x: 5, y: 5, icon: "↘" }
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-in fade-in slide-in-from-bottom-4 duration-700">
      
      {/* Colonne Gauche: Configuration (Panels) */}
      <div className="lg:col-span-4 space-y-6">
        
        {/* BLOCK CONFIG */}
        <section className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl">
          <div className="flex items-center gap-2 mb-6 text-emerald-400">
            <Box size={18} />
            <h3 className="font-bold text-slate-100 uppercase text-[10px] tracking-widest">Block Config</h3>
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
            <div className="space-y-1">
              <label className="text-[9px] font-bold text-slate-500 uppercase px-1">Attr Tag</label>
              <input value={attrTag} onChange={(e) => setAttrTag(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs font-mono text-slate-300 outline-none" />
            </div>
          </div>
          <button onClick={() => insertAction('blocks')} className="w-full py-3 bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-black rounded-xl transition-all border border-slate-700 uppercase tracking-widest">Insert Blocks</button>
        </section>

        {/* TEXT & NUMBERING */}
        <section className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl">
          <div className="flex items-center gap-2 mb-6 text-emerald-400">
            <Type size={18} />
            <h3 className="font-bold text-slate-100 uppercase text-[10px] tracking-widest">Text & Numbering</h3>
          </div>
          <div className="grid grid-cols-2 gap-4 mb-6">
            <div className="space-y-1">
              <label className="text-[9px] font-bold text-slate-500 uppercase px-1">Height</label>
              <input type="number" step="0.1" value={textHeight} onChange={(e) => setTextHeight(parseFloat(e.target.value))} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs font-mono text-slate-300 outline-none focus:border-emerald-500" />
            </div>
            <div className="space-y-1">
              <label className="text-[9px] font-bold text-slate-500 uppercase px-1">Layer</label>
              <input value={textLayer} onChange={(e) => setTextLayer(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs font-mono text-slate-300 outline-none focus:border-emerald-500" />
            </div>
            <div className="space-y-1">
              <label className="text-[9px] font-bold text-slate-500 uppercase px-1">Rotation (°)</label>
              <input type="number" value={textRotation} onChange={(e) => setTextRotation(parseFloat(e.target.value))} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs font-mono text-slate-300 outline-none focus:border-emerald-500" />
            </div>
            <div className="space-y-1">
              <label className="text-[9px] font-bold text-slate-500 uppercase px-1">Alignment</label>
              <select value={textAlignment} onChange={(e) => setTextAlignment(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs text-slate-300 outline-none focus:border-emerald-500">
                <option value="Left">Left</option>
                <option value="Center">Center</option>
                <option value="Right">Right</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[9px] font-bold text-slate-500 uppercase px-1">Offset X</label>
              <input type="number" value={offsetX} onChange={(e) => setOffsetX(parseFloat(e.target.value))} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs font-mono text-slate-300 outline-none focus:border-emerald-500" />
            </div>
            <div className="space-y-1">
              <label className="text-[9px] font-bold text-slate-500 uppercase px-1">Offset Y</label>
              <input type="number" value={offsetY} onChange={(e) => setOffsetY(parseFloat(e.target.value))} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs font-mono text-slate-300 outline-none focus:border-emerald-500" />
            </div>
          </div>
          
          <label className="text-[9px] font-bold text-slate-500 uppercase px-1 block mb-3 text-center">Position Presets</label>
          <div className="grid grid-cols-3 gap-1 w-fit mx-auto mb-6 bg-slate-950 p-1 rounded-xl border border-slate-800">
            {presets.map((p, i) => (
              <button 
                key={i} 
                onClick={() => setOffsetPreset(p.x, p.y)}
                className={`w-10 h-10 flex items-center justify-center rounded-lg text-sm transition-all ${offsetX === p.x && offsetY === p.y ? 'bg-emerald-500 text-slate-950 font-bold' : 'text-slate-500 hover:text-slate-300 hover:bg-slate-900'}`}
              >
                {p.icon}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => insertAction('texts')} className="py-3 bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-black rounded-xl transition-all border border-slate-700 uppercase tracking-widest">Place texts</button>
            <button onClick={() => deleteAction('texts')} className="py-3 bg-red-500/10 hover:bg-red-500/20 text-red-500 text-[10px] font-black rounded-xl transition-all border border-red-500/20 uppercase tracking-widest">Clear texts</button>
          </div>
        </section>

        {/* MLEADER CONFIG */}
        <section className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl">
          <div className="flex items-center gap-2 mb-6 text-emerald-400">
            <AlignLeft size={18} />
            <h3 className="font-bold text-slate-100 uppercase text-[10px] tracking-widest">MLeader Config</h3>
          </div>
          <div className="space-y-4 mb-6">
            <div className="space-y-1">
              <div className="flex justify-between items-center px-1">
                <label className="text-[9px] font-bold text-slate-500 uppercase">Style</label>
                <button 
                  onClick={() => refreshStyles('mleader')} 
                  className={`p-1 text-slate-500 hover:text-emerald-400 transition-all ${isRefreshingStyles ? 'animate-spin' : ''}`}
                >
                  <RefreshCw size={12} />
                </button>
              </div>
              <select value={selectedMleaderStyle} onChange={(e) => setSelectedMleaderStyle(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs text-slate-300 outline-none focus:border-emerald-500">
                {mleaderStyles.length > 0 ? mleaderStyles.map(s => <option key={s} value={s}>{s}</option>) : <option value="Standard">Standard</option>}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-[9px] font-bold text-slate-500 uppercase px-1">Scale</label>
                <input type="number" step="0.5" value={mleaderScale} onChange={(e) => setMleaderScale(parseFloat(e.target.value))} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs text-slate-300 outline-none focus:border-emerald-500" />
              </div>
              <div className="space-y-1">
                <label className="text-[9px] font-bold text-slate-500 uppercase px-1">Layer</label>
                <input value={mleaderLayer} onChange={(e) => setMleaderLayer(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs text-slate-300 outline-none focus:border-emerald-500" />
              </div>
              <div className="space-y-1 col-span-2">
                <label className="text-[9px] font-bold text-slate-500 uppercase px-1">Rotation (°)</label>
                <input type="number" value={mleaderRotation} onChange={(e) => setMleaderRotation(parseFloat(e.target.value))} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs font-mono text-slate-300 outline-none focus:border-emerald-500" />
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => insertAction('mleaders')} className="py-3 bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-black rounded-xl transition-all border border-slate-700 uppercase tracking-widest">Place Leaders</button>
            <button onClick={() => deleteAction('mleaders')} className="py-3 bg-red-500/10 hover:bg-red-500/20 text-red-500 text-[10px] font-black rounded-xl transition-all border border-red-500/20 uppercase tracking-widest">Clear Leaders</button>
          </div>
        </section>

        {/* AUTO DIMENSION */}
        <section className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl">
          <div className="flex items-center gap-2 mb-6 text-emerald-400">
            <Ruler size={18} />
            <h3 className="font-bold text-slate-100 uppercase text-[10px] tracking-widest">Auto Dimension</h3>
          </div>
          <div className="space-y-4 mb-6">
            <div className="space-y-1">
              <div className="flex justify-between items-center px-1">
                <label className="text-[9px] font-bold text-slate-500 uppercase">Dim Style</label>
                <button 
                  onClick={() => refreshStyles('dim')} 
                  className="p-1 text-slate-500 hover:text-emerald-400 transition-all"
                >
                  <RefreshCw size={12} />
                </button>
              </div>
              <select value={selectedDimStyle} onChange={(e) => setSelectedDimStyle(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs text-slate-300 outline-none focus:border-emerald-500">
                {dimStyles.length > 0 ? dimStyles.map(s => <option key={s} value={s}>{s}</option>) : <option value="Standard">Standard</option>}
              </select>
            </div>
            <div className="space-y-1">
              <div className="flex justify-between items-center px-1">
                <label className="text-[9px] font-bold text-slate-500 uppercase">Offset</label>
                <span className="text-[10px] font-mono text-emerald-400">{dimOffset.toFixed(2)}</span>
              </div>
              <input 
                type="range" min="-20" max="20" step="0.5" 
                value={dimOffset} 
                onChange={(e) => setDimOffset(parseFloat(e.target.value))} 
                className="w-full accent-emerald-500 bg-slate-950 h-1.5 rounded-lg appearance-none cursor-pointer mt-2" 
              />
            </div>
          </div>
          <button onClick={() => insertAction('dims')} className="w-full py-3 bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-black rounded-xl transition-all border border-slate-700 uppercase tracking-widest">Add Dimensions</button>
        </section>
      </div>

      {/* Colonne Droite: Actions, Table, Gestion */}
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
              onClick={handleSync}
              disabled={coords.length === 0 || isScanning}
              className={`px-6 py-3.5 rounded-2xl font-bold flex items-center justify-center gap-2 transition-all border shadow-lg ${
                syncStatus === 'modified' 
                  ? 'bg-red-600 border-red-500 text-white animate-pulse shadow-[0_0_20px_rgba(220,38,38,0.5)]' 
                  : syncStatus === 'synced' 
                    ? 'bg-slate-900 border-slate-800 text-emerald-500' 
                    : 'bg-amber-500 border-amber-400 text-slate-950'
              } disabled:opacity-50`}
            >
              {syncStatus === 'modified' ? <AlertOctagon size={18} className="text-white" /> : syncStatus === 'synced' ? <CheckCircle2 size={18} /> : <RefreshCw size={18} />}
              {syncStatus === 'modified' ? 'RE-SYNC REQUIRED' : syncStatus === 'synced' ? 'SYNCED' : 'SYNC'}
            </button>
          </div>
          <div className="flex gap-2">
            <button 
              onClick={() => insertAction('blocks')}
              disabled={coords.length === 0}
              className="flex-1 bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-600 text-slate-950 font-black py-3.5 rounded-2xl flex items-center justify-center gap-2 transition-all shadow-lg"
            >
              INSERT BLOCKS TO CAD ▶
            </button>
            <button 
              onClick={placeSingleBlock}
              className="bg-sky-500 hover:bg-sky-400 text-white font-bold px-4 rounded-2xl flex items-center justify-center gap-2 transition-all shadow-lg"
              title="Place unique block"
            >
              <Crosshair size={18} />
            </button>
          </div>
        </div>

        {/* PANEL TABLE (COORDINATES DATA) */}
        <section className="bg-slate-900 border border-slate-800 rounded-3xl flex-1 flex flex-col shadow-xl overflow-hidden min-h-[400px]">
          <div className="p-5 flex items-center justify-between bg-slate-950/30">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 bg-emerald-500/10 rounded-lg flex items-center justify-center text-emerald-500">
                <Layout size={16} />
              </div>
              <h3 className="font-bold text-slate-100 uppercase text-[10px] tracking-widest">Coordinates Data</h3>
            </div>
            
            <div className="flex items-center gap-1">
              <button className="p-2 text-slate-400 hover:text-emerald-400 hover:bg-emerald-400/5 rounded-lg transition-all" title="Export Excel"><FileSpreadsheet size={18} /></button>
              <button onClick={() => setCoords([])} className="p-2 text-slate-400 hover:text-red-400 hover:bg-red-400/5 rounded-lg transition-all" title="Clear Table"><Trash2 size={18} /></button>
            </div>
          </div>
          
          <div className="flex-1 overflow-auto">
            {coords.length > 0 ? (
              <table className="w-full border-collapse">
                <thead className="sticky top-0 z-20">
                  <tr className="bg-slate-950 border-y border-slate-800">
                    <th className="px-5 py-3 text-left text-[10px] font-bold text-slate-500 uppercase tracking-widest">No</th>
                    <th className="px-5 py-3 text-left text-[10px] font-bold text-slate-500 uppercase tracking-widest">X-Coord</th>
                    <th className="px-5 py-3 text-left text-[10px] font-bold text-slate-500 uppercase tracking-widest">Y-Coord</th>
                    <th className="px-5 py-3 text-left text-[10px] font-bold text-slate-500 uppercase tracking-widest">Z-Coord</th>
                    <th className="px-5 py-3 text-right text-[10px] font-bold text-slate-500 uppercase tracking-widest">Dist.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/30">
                  {coords.map((c, i) => (
                    <tr key={c.id} className="hover:bg-slate-800/40 transition-all group">
                      <td className="px-5 py-4 text-xs font-bold text-emerald-400 mono">{c.id}</td>
                      <td className="px-5 py-4 text-sm text-slate-300 mono">{c.x.toFixed(precision)}</td>
                      <td className="px-5 py-4 text-sm text-slate-300 mono">{c.y.toFixed(precision)}</td>
                      <td className="px-5 py-4 text-sm text-slate-500 mono">{c.z.toFixed(precision)}</td>
                      <td className="px-5 py-4 text-right text-xs text-slate-500 font-mono">
                         {c.dist.toFixed(precision)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-slate-700 p-12 text-center h-full">
                <div className="w-20 h-20 bg-slate-950 rounded-full flex items-center justify-center mb-6 border border-slate-800 shadow-inner">
                  <Maximize size={32} className="opacity-10 text-emerald-500" />
                </div>
                <h4 className="text-slate-200 font-bold mb-2">Inventory empty</h4>
                <p className="text-xs max-w-xs leading-relaxed opacity-50">Please select a polyline in your AutoCAD drawing to extract geometry.</p>
              </div>
            )}
          </div>
        </section>

        {/* PANEL GESTION & STATS */}
        <section className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-6">
            <div className="flex gap-8">
              <div className="flex flex-col">
                <span className="text-[9px] font-bold text-slate-500 uppercase">Length</span>
                <span className="text-lg font-black text-slate-200 mono">{totalStats.length || 'N/A'}</span>
              </div>
              <div className="flex flex-col">
                <span className="text-[9px] font-bold text-slate-500 uppercase">Area</span>
                <span className="text-lg font-black text-slate-200 mono">{totalStats.area || 'N/A'}</span>
              </div>
              <div className="flex flex-col">
                <span className="text-[9px] font-bold text-slate-500 uppercase">Objects</span>
                <span className="text-lg font-black text-slate-500 mono">0</span>
              </div>
            </div>

            <div className="flex flex-col items-end">
              <span className="text-[9px] font-bold text-slate-500 uppercase mb-2">Precision Control</span>
              <div className="flex gap-1">
                {[0, 1, 2, 3, 4].map(p => (
                  <button key={p} onClick={() => setPrecision(p)} className={`w-8 h-8 rounded-lg text-xs font-bold transition-all ${precision === p ? 'bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/20' : 'bg-slate-950 text-slate-500 hover:text-slate-200 border border-slate-800'}`}>{p}</button>
                ))}
              </div>
            </div>
          </div>

          <button 
            onClick={insertTable}
            disabled={coords.length === 0}
            className="w-full bg-sky-500 hover:bg-sky-400 disabled:bg-slate-800 disabled:text-slate-600 text-white font-black py-4 rounded-2xl flex items-center justify-center gap-3 transition-all shadow-xl uppercase tracking-widest text-xs"
          >
            <Layout size={18} />
            Placer tableau des nœuds dans AutoCAD
          </button>

          <div className="grid grid-cols-3 gap-3">
            <button 
              onClick={checkObjects}
              className="bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold py-3 rounded-xl flex items-center justify-center gap-2 transition-all border border-slate-700 text-[10px] uppercase tracking-wider"
            >
              <Info size={14} /> Check Objects
            </button>
            <button 
              onClick={() => deleteAction('blocks')}
              className="bg-red-500/10 hover:bg-red-500/20 text-red-500 font-bold py-3 rounded-xl flex items-center justify-center gap-2 transition-all border border-red-500/20 text-[10px] uppercase tracking-wider"
            >
              <Trash size={14} /> Delete Blocks
            </button>
            <button 
              onClick={() => deleteAction('all')}
              className="bg-red-500 hover:bg-red-600 text-white font-bold py-3 rounded-xl flex items-center justify-center gap-2 transition-all shadow-lg text-[10px] uppercase tracking-wider"
            >
              <AlertTriangle size={14} /> Delete All
            </button>
          </div>
        </section>

      </div>
    </div>
  );
};

export default PolylineTools;