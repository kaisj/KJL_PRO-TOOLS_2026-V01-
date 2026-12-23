
import React, { useState, useEffect } from 'react';
import { 
  Target, Crosshair, Ruler, Type, 
  Settings, Loader2, Play, RefreshCw, 
  RotateCcw, Sliders, ChevronRight, X,
  Trash2, CheckCircle2,
  Box, Hash, Info
} from 'lucide-react';
import { CADService } from '../../bridge';

const CoordinateLabeler: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [mode, setMode] = useState<'MANUEL' | 'BLOCS'>('MANUEL');
  const [format, setFormat] = useState<'XY' | 'XYZ'>('XY');
  const [precision, setPrecision] = useState(3);
  const [prefix, setPrefix] = useState('');
  const [activeLayer, setActiveLayer] = useState('COORDINATES');
  const [mleaderStyle, setMleaderStyle] = useState('Standard');
  const [mleaderStyles, setMleaderStyles] = useState<string[]>([]);
  
  // Live Adjustments
  const [dist, setDist] = useState(10);
  const [scale, setScale] = useState(1.0);
  const [rotation, setRotation] = useState(0);
  const [pivot, setPivot] = useState(0);

  const [handles, setHandles] = useState<string[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);

  useEffect(() => {
    const fetchStyles = async () => {
      const styles = await CADService.fetchMLeaderStyles();
      setMleaderStyles(styles);
    };
    fetchStyles();
  }, []);

  const handleStart = async () => {
    setIsProcessing(true);
    try {
      const res = await CADService.startCoordinateLabeling({
        mode, format, precision, prefix, activeLayer, mleaderStyle, dist
      });
      if (res.success) {
        setHandles(Array.isArray(res.handles) ? res.handles : []);
      }
    } catch (e) {
      console.warn(e);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleLiveUpdate = async (params: Record<string, unknown>) => {
    if (handles.length === 0) return;
    await CADService.updateLabelLive(handles, params);
  };

  const resetParams = () => {
    setDist(10); setScale(1.0); setRotation(0); setPivot(0);
    handleLiveUpdate({ dist: 10, scale: 1.0, rotation: 0, pivot: 0 });
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-end p-6 bg-slate-900/20 dark:bg-slate-950/40 backdrop-blur-sm animate-in fade-in duration-300">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-full max-w-lg h-full rounded-[2.5rem] shadow-2xl flex flex-col overflow-hidden animate-in slide-in-from-right-8 duration-500">
        
        {/* Header */}
        <div className="p-8 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950/20">
          <div>
            <div className="flex items-center gap-3 mb-1">
              <div className="w-8 h-8 bg-emerald-500/10 rounded-lg flex items-center justify-center text-emerald-500">
                <Crosshair size={20} />
              </div>
              <h2 className="text-lg font-black text-slate-900 dark:text-white uppercase tracking-widest">Coordinate Labeler Pro</h2>
            </div>
            <p className="text-[10px] text-slate-500 font-bold uppercase tracking-tighter">Extraction & Live Adjustment v2.6</p>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full transition-colors text-slate-500 hover:text-slate-900 dark:hover:text-white">
            <X size={24} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-8 custom-scrollbar space-y-8">
          
          {/* Mode & Target */}
          <section className="space-y-4">
             <div className="flex items-center gap-2 mb-2">
                <Target size={14} className="text-emerald-500" />
                <h4 className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest">1. Drawing Mode</h4>
             </div>
             <div className="grid grid-cols-2 gap-2 p-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl">
                <button 
                  onClick={() => setMode('MANUEL')}
                  className={`py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${mode === 'MANUEL' ? 'bg-emerald-500 text-slate-950' : 'text-slate-500 hover:text-slate-600 dark:text-slate-300'}`}
                >
                  MANUAL PICK
                </button>
                <button 
                  onClick={() => setMode('BLOCS')}
                  className={`py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${mode === 'BLOCS' ? 'bg-emerald-500 text-slate-950' : 'text-slate-500 hover:text-slate-600 dark:text-slate-300'}`}
                >
                  BLOCK SCAN
                </button>
             </div>
          </section>

          {/* Properties */}
          <section className="space-y-6">
             <div className="flex items-center gap-2 mb-2">
                <Settings size={14} className="text-emerald-500" />
                <h4 className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest">2. Parameters</h4>
             </div>
             
             <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                   <label className="text-[9px] font-bold text-slate-500 uppercase px-1">Format</label>
                   <select value={format} onChange={(e) => setFormat(e.target.value as 'XY' | 'XYZ')} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl py-2.5 px-4 text-xs font-bold text-slate-700 dark:text-slate-200 outline-none">
                      <option value="XY">XY ONLY</option>
                      <option value="XYZ">XYZ (3D)</option>
                   </select>
                </div>
                <div className="space-y-1.5">
                   <label className="text-[9px] font-bold text-slate-500 uppercase px-1">Precision</label>
                   <input type="number" min="0" max="6" value={precision} onChange={(e) => setPrecision(parseInt(e.target.value))} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl py-2 px-4 text-xs font-mono text-emerald-600 dark:text-emerald-400" />
                </div>
                <div className="space-y-1.5">
                   <label className="text-[9px] font-bold text-slate-500 uppercase px-1">Prefix</label>
                   <input type="text" placeholder="Pt: " value={prefix} onChange={(e) => setPrefix(e.target.value)} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl py-2 px-4 text-xs font-mono text-slate-600 dark:text-slate-300" />
                </div>
                <div className="space-y-1.5">
                   <label className="text-[9px] font-bold text-slate-500 uppercase px-1">MLeader Style</label>
                   <select value={mleaderStyle} onChange={(e) => setMleaderStyle(e.target.value)} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl py-2.5 px-4 text-xs font-bold text-slate-700 dark:text-slate-200 outline-none">
                      {mleaderStyles.map(s => <option key={s} value={s}>{s}</option>)}
                   </select>
                </div>
             </div>

             <div className="p-6 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-3xl relative overflow-hidden">
                <div className="flex items-center gap-2 mb-4 text-[9px] font-black text-slate-600 uppercase tracking-widest border-b border-slate-200 dark:border-slate-900 pb-2">
                   <Info size={12} /> Label Preview
                </div>
                <div className="space-y-1 mono text-[11px]">
                   <p className="text-slate-500">{prefix}X= <span className="text-emerald-600 dark:text-emerald-400 font-bold">—</span></p>
                   <p className="text-slate-500">{prefix}Y= <span className="text-emerald-600 dark:text-emerald-400 font-bold">—</span></p>
                   {format === 'XYZ' && <p className="text-slate-500">{prefix}Z= <span className="text-emerald-600 dark:text-emerald-400 font-bold">—</span></p>}
                </div>
                 <p className="mt-3 text-[9px] font-black uppercase tracking-widest text-slate-600">Aucun point sélectionné</p>
             </div>
          </section>

          {/* Action Trigger */}
          <button 
            onClick={handleStart}
            disabled={isProcessing}
            className="w-full py-5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-2xl font-black text-xs uppercase tracking-[0.2em] shadow-2xl transition-all flex items-center justify-center gap-3 active:scale-95"
          >
            {isProcessing ? <Loader2 className="animate-spin" size={20} /> : <Play size={20} />}
            {mode === 'MANUEL' ? 'PICK POINTS IN CAD' : 'SELECT TARGET BLOCKS'}
          </button>

          {/* Live Adjustments */}
          <section className={`space-y-8 pt-8 border-t border-slate-200 dark:border-slate-800 transition-opacity duration-500 ${handles.length > 0 ? 'opacity-100' : 'opacity-30 pointer-events-none'}`}>
             <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                   <Sliders size={14} className="text-amber-500" />
                   <h4 className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest">3. Live Adjustments</h4>
                </div>
                <button onClick={resetParams} className="text-[9px] font-black text-slate-500 hover:text-slate-900 dark:hover:text-white uppercase flex items-center gap-1"><RotateCcw size={10} /> Reset</button>
             </div>

             <div className="space-y-6">
                <div className="space-y-2">
                   <div className="flex justify-between px-1"><span className="text-[10px] font-bold text-slate-500 uppercase">Distance</span><span className="text-xs font-mono text-emerald-600 dark:text-emerald-400">{dist}</span></div>
                   <input type="range" min="1" max="200" value={dist} onChange={(e) => { const v = parseInt(e.target.value); setDist(v); handleLiveUpdate({ dist: v, scale, rotation, pivot }); }} className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-lg appearance-none accent-emerald-500" />
                </div>
                <div className="space-y-2">
                   <div className="flex justify-between px-1"><span className="text-[10px] font-bold text-slate-500 uppercase">Text Scale</span><span className="text-xs font-mono text-emerald-600 dark:text-emerald-400">{scale.toFixed(1)}x</span></div>
                   <input type="range" min="0.1" max="10" step="0.1" value={scale} onChange={(e) => { const v = parseFloat(e.target.value); setScale(v); handleLiveUpdate({ dist, scale: v, rotation, pivot }); }} className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-lg appearance-none accent-emerald-500" />
                </div>
                <div className="space-y-2">
                   <div className="flex justify-between px-1"><span className="text-[10px] font-bold text-slate-500 uppercase">Text Rotation</span><span className="text-xs font-mono text-emerald-600 dark:text-emerald-400">{rotation}°</span></div>
                   <input type="range" min="0" max="360" value={rotation} onChange={(e) => { const v = parseInt(e.target.value); setRotation(v); handleLiveUpdate({ dist, scale, rotation: v, pivot }); }} className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-lg appearance-none accent-emerald-500" />
                </div>
                <div className="space-y-2">
                   <div className="flex justify-between px-1"><span className="text-[10px] font-bold text-slate-500 uppercase">MLeader Pivot</span><span className="text-xs font-mono text-emerald-600 dark:text-emerald-400">{pivot}°</span></div>
                   <input type="range" min="0" max="360" value={pivot} onChange={(e) => { const v = parseInt(e.target.value); setPivot(v); handleLiveUpdate({ dist, scale, rotation, pivot: v }); }} className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-lg appearance-none accent-emerald-500" />
                </div>
             </div>
          </section>

        </div>

        {/* Footer */}
        <div className="p-6 bg-slate-50 dark:bg-slate-950/50 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between px-10">
           <div className="flex items-center gap-3">
              <div className={`w-2 h-2 rounded-full ${handles.length > 0 ? 'bg-emerald-500 animate-pulse' : 'bg-slate-200 dark:bg-slate-700'}`} />
              <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">{handles.length} Objects Live</span>
           </div>
        </div>
      </div>
    </div>
  );
};

export default CoordinateLabeler;
