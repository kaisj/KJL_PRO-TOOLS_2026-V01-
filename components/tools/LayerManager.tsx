import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Eye, EyeOff, Lock, Unlock, Printer, 
  Search, RefreshCw, Snowflake, Sun,
  Trash2, Plus, Settings2, Download,
  X, Check, Upload, Palette, Type as TypeIcon, Layers
} from 'lucide-react';
import { CADService } from '../../bridge';
import { LayerData } from '../../types';
import { Tooltip } from '../Tooltip';
import { useToast } from '../ToastContext';
import { readCachedJSON, writeCachedJSON } from '../../utils/localCache';

// Generate the standard AutoCAD ACI palette (255 colors)
const generateACI = () => {
  const colors = [];
  // 1-9 Standard
  const standards = ['#FF0000', '#FFFF00', '#00FF00', '#00FFFF', '#0000FF', '#FF00FF', '#FFFFFF', '#808080', '#C0C0C0'];
  colors.push(...standards);
  // 10-249 (Hue variations)
  for (let i = 10; i <= 249; i++) {
    const hue = Math.floor(((i - 10) / 240) * 360);
    const sat = 50 + (i % 50);
    const light = 30 + (i % 40);
    colors.push(`hsl(${hue}, ${sat}%, ${light}%)`);
  }
  // 250-255 (Grays)
  for (let i = 250; i <= 255; i++) {
    const gray = Math.floor(255 - ((i - 250) / 5) * 200);
    colors.push(`rgb(${gray},${gray},${gray})`);
  }
  return colors;
};
const ACI_PALETTE = generateACI();

// Utility for robust color parsing converting any CSS/ACI color string to RGB
const hexToRgb = (color: string): { r: number; g: number; b: number } => {
  if (!color) return { r: 255, g: 255, b: 255 };
  
  // 1) ACI Index
  const index = parseInt(color);
  if (!isNaN(index) && index >= 1 && index <= 255) {
    const paletted = ACI_PALETTE[index - 1];
    return hexToRgb(paletted);
  }
  
  const cleanColor = color.trim().toLowerCase();
  
  // 2) Hex (shorthand and longhand)
  if (cleanColor.startsWith('#')) {
    const shorthandRegex = /^#?([a-f\d])([a-f\d])([a-f\d])$/i;
    const fullHex = cleanColor.replace(shorthandRegex, (_, r, g, b) => r + r + g + g + b + b);
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(fullHex);
    return result ? {
      r: parseInt(result[1], 16),
      g: parseInt(result[2], 16),
      b: parseInt(result[3], 16)
    } : { r: 255, g: 255, b: 255 };
  }
  
  // 3) RGB style
  if (cleanColor.startsWith('rgb')) {
    const match = cleanColor.match(/rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/i);
    if (match) {
      return { r: parseInt(match[1]), g: parseInt(match[2]), b: parseInt(match[3]) };
    }
  }
  
  // 4) HSL style
  if (cleanColor.startsWith('hsl')) {
    const match = cleanColor.match(/hsl\(\s*(\d+)\s*,\s*(\d+)%\s*,\s*(\d+)%\s*\)/i);
    if (match) {
      const h = parseInt(match[1]);
      const s = parseInt(match[2]) / 100;
      const l = parseInt(match[3]) / 100;
      const k = (n: number) => (n + h / 30) % 12;
      const a = s * Math.min(l, 1 - l);
      const f = (n: number) => {
        const col = l - a * Math.max(Math.min(k(n) - 3, 9 - k(n), 1), -1);
        return Math.round(255 * col);
      };
      return { r: f(0), g: f(8), b: f(4) };
    }
  }
  
  return { r: 255, g: 255, b: 255 };
};

interface LayerManagerProps {
  activeFile?: string;
}

const LayerManager: React.FC<LayerManagerProps> = ({ activeFile = '' }) => {
  const { addToast } = useToast();
  const [layers, setLayers] = useState<LayerData[]>([]);
  const [linetypes, setLinetypes] = useState<string[]>([]);
  const localLinetypesRef = useRef<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortConfig, setSortConfig] = useState<{ key: keyof LayerData; order: 'asc' | 'desc' | null }>({ key: 'name', order: 'asc' });
  const [form, setForm] = useState<LayerData>({
    name: '', color: '7', linetype: 'Continuous', lineweight: 'Default',
    description: '', isPlottable: true, isFrozen: false, isLocked: false, visible: true
  });
  
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [colorTab, setColorTab] = useState<'aci' | 'rgb'>('aci');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const csvInputRef = useRef<HTMLInputElement>(null);

  const cacheKeyLayers = useMemo(() => `kjl_opt_layers_${activeFile || 'default'}`, [activeFile]);

  const fetchLayers = async (forceFresh = false): Promise<boolean> => {
    if (!activeFile) {
      addToast("Ouvrez un dessin AutoCAD avant de lancer le scan des calques.", "info");
      return false;
    }
    setLoading(true);
    if (!forceFresh) {
      const cached = readCachedJSON<LayerData[]>(cacheKeyLayers);
      if (Array.isArray(cached) && cached.length > 0) {
        setLayers(cached);
        setLoading(false);
        addToast(`Calques de [${activeFile || 'default'}] chargés du cache local !`, "info");
        return true;
      }
    }

    try {
      const data = await CADService.fetchLayers();
      if (Array.isArray(data)) {
        setLayers(data);
        return true;
      } else if (data?.error) {
        addToast(`Lecture des calques impossible : ${data.error}`, "error");
      }
    }
    catch (e: any) {
      console.error(e);
      addToast(`Lecture des calques impossible : ${e?.message || String(e)}`, "error");
    }
    finally { setLoading(false); }
    return false;
  };

  // Linetypes come from the active AutoCAD document; .lin imports stay local.
  const loadLinetypes = async () => {
    try {
      const data = await CADService.getLinetypes();
      const real = Array.isArray(data)
        ? data.filter((lt): lt is string => typeof lt === 'string')
        : [];
      setLinetypes(Array.from(new Set([...real, ...localLinetypesRef.current])));
    } catch (e: any) {
      addToast(`Lecture des types de ligne impossible : ${e?.message || String(e)}`, "error");
    }
  };

  const handleScanCAD = async () => {
    if (await fetchLayers(true)) {
      await loadLinetypes();
    }
  };

  useEffect(() => {
    setLayers([]);
    setLinetypes([...localLinetypesRef.current]);
  }, [activeFile]);

  // Persist layers whenever they change (safe against quota errors)
  useEffect(() => {
    if (layers.length > 0) {
      const write = writeCachedJSON(cacheKeyLayers, layers);
      if (!write.ok) {
        addToast(`Cache des calques non enregistré : ${write.error}`, "error");
      }
    }
  }, [layers, cacheKeyLayers, addToast]);

  const filteredAndSortedLayers = useMemo(() => {
    let result = layers.filter(l => l.name.toLowerCase().includes(searchQuery.toLowerCase()));
    if (sortConfig.order) {
      result.sort((a, b) => {
        const valA = a[sortConfig.key];
        const valB = b[sortConfig.key];
        if (typeof valA === 'string' && typeof valB === 'string') return sortConfig.order === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
        return 0;
      });
    }
    return result;
  }, [layers, searchQuery, sortConfig]);

  const getColorDisplay = (color: string) => {
    if (color.startsWith('#') || color.startsWith('rgb') || color.startsWith('hsl')) return color;
    const index = parseInt(color);
    if (!isNaN(index) && index >= 1 && index <= 255) {
      return ACI_PALETTE[index - 1];
    }
    return '#FFFFFF';
  };

  const handleLoadLinFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      const lines = content.split('\n');
      const newLinetypes: string[] = [];
      for (const line of lines) {
        if (line.startsWith('*') && !line.startsWith('**')) {
          const name = line.substring(1).split(',')[0].trim();
          if (name) newLinetypes.push(name);
        }
      }
      if (newLinetypes.length > 0) {
        localLinetypesRef.current = Array.from(new Set([...localLinetypesRef.current, ...newLinetypes]));
        setLinetypes(prev => Array.from(new Set([...prev, ...newLinetypes])));
      }
    };
    reader.readAsText(file);
  };

  const toggleLayerProp = async (layerName: string, prop: keyof LayerData) => {
    const updated = layers.map(l => l.name === layerName ? { ...l, [prop]: !l[prop] } : l);
    setLayers(updated);
    try {
      await CADService.applyLayers(updated);
    } catch (err) {
      console.error("Failed to apply layers to CAD:", err);
    }
  };

  const handleAddUpdateLayer = async () => {
    if (!form.name.trim()) return;
    const existingIndex = layers.findIndex(l => l.name.toLowerCase() === form.name.toLowerCase());
    let updatedLayers: LayerData[] = [];
    if (existingIndex >= 0) {
      updatedLayers = [...layers];
      updatedLayers[existingIndex] = { ...form };
    } else {
      updatedLayers = [...layers, { ...form }];
    }
    setLayers(updatedLayers);
    try {
      await CADService.applyLayers(updatedLayers);
    } catch (err) {
      console.error("Failed to apply added/updated layer to CAD:", err);
    }
  };

  const handleExportCSV = async () => {
    const headers = ['Name', 'Color', 'Linetype', 'Lineweight', 'Visible', 'Frozen', 'Locked', 'Plottable'];
    const csvContent = [
      headers.join(','),
      ...layers.map(l => [
        l.name, l.color, l.linetype, l.lineweight, 
        l.visible !== false, l.isFrozen, l.isLocked, l.isPlottable !== false
      ].join(','))
    ].join('\n');
    
    // 1) Direct browser download
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.setAttribute('download', 'layers.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    // 2) Native CAD service local file write
    try {
      const heartbeat = await CADService.getWatchdogStatus();
      const drawingName = activeFile || heartbeat.active_document || '';
      await CADService.exportLayersCSV(drawingName, layers);
    } catch (e) {
      console.error("Local CAD folder export failed:", e);
    }
  };

  const handleImportCSV = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    const reader = new FileReader();
    reader.onload = async (event) => {
      const content = event.target?.result as string;
      const lines = content.split('\n');
      if (lines.length < 2) return;
      
      const newLayers: LayerData[] = [];
      for (let i = 1; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line) continue;
        const parts = line.split(',');
        if (parts.length >= 4) {
          newLayers.push({
            name: parts[0]?.trim() || '',
            color: parts[1]?.trim() || '7',
            linetype: parts[2]?.trim() || 'Continuous',
            lineweight: parts[3]?.trim() || 'Default',
            visible: parts[4] === undefined ? true : parts[4]?.toLowerCase()?.trim() !== 'false',
            isFrozen: parts[5] === undefined ? false : parts[5]?.toLowerCase()?.trim() === 'true',
            isLocked: parts[6] === undefined ? false : parts[6]?.toLowerCase()?.trim() === 'true',
            isPlottable: parts[7] === undefined ? true : parts[7]?.toLowerCase()?.trim() !== 'false',
            description: ''
          });
        }
      }
      
      if (newLayers.length > 0) {
        const merged = [...layers];
        newLayers.forEach(nl => {
          const idx = merged.findIndex(l => l.name.toLowerCase() === nl.name.toLowerCase());
          if (idx >= 0) merged[idx] = nl;
          else merged.push(nl);
        });
        setLayers(merged);
        try {
          await CADService.applyLayers(merged);
        } catch (err) {
          console.error("Failed to sync imported layers to CAD:", err);
        }
      }
    };
    reader.readAsText(file);
    if (csvInputRef.current) csvInputRef.current.value = '';
  };

  const handleColorWheelClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left - rect.width / 2;
    const y = e.clientY - rect.top - rect.height / 2;
    const radius = Math.sqrt(x * x + y * y);
    const maxRadius = rect.width / 2;
    
    if (radius <= maxRadius) {
      let angle = Math.atan2(y, x) * (180 / Math.PI) + 90;
      if (angle < 0) angle += 360;
      
      const saturation = Math.min(100, (radius / maxRadius) * 100);
      const h = angle;
      const s = saturation;
      const l = 50 + (100 - saturation) / 2;
      
      const l1 = l / 100;
      const a = s * Math.min(l1, 1 - l1) / 100;
      const f = (n: number) => {
        const k = (n + h / 30) % 12;
        const color = l1 - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
        return Math.round(255 * color).toString(16).padStart(2, '0');
      };
      const hex = `#${f(0)}${f(8)}${f(4)}`;
      setForm({ ...form, color: hex });
    }
  };

  const inputClass = "w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl py-2.5 pl-10 pr-4 text-xs font-bold text-slate-800 dark:text-slate-200 outline-none focus:ring-1 focus:ring-emerald-500/50 transition-all";
  const labelClass = "text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase px-1";

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 h-[calc(100vh-160px)] animate-in fade-in duration-500">
      <div className="lg:col-span-4 space-y-6 overflow-y-auto pr-2 custom-scrollbar">
        {/* Layer properties configuration */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] p-6 shadow-xl space-y-6">
          <div className="flex items-center gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="w-8 h-8 bg-emerald-500/10 rounded-lg flex items-center justify-center text-emerald-600 dark:text-emerald-500">
              <Settings2 size={18} />
            </div>
            <h3 className="text-[10px] font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest">LAYER PROPERTIES</h3>
          </div>
          
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className={labelClass}>Name</label>
              <div className="relative group">
                <TypeIcon size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-emerald-500" />
                <input type="text" value={form.name} onChange={(e) => setForm({...form, name: e.target.value})} className={inputClass} placeholder="Layer name..." />
              </div>
            </div>
            
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className={labelClass}>Color (ACI/RGB)</label>
                <div className="relative group cursor-pointer" onClick={() => setShowColorPicker(!showColorPicker)}>
                   <div className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 rounded-sm border border-slate-200" style={{ backgroundColor: getColorDisplay(form.color) }} />
                   <input type="text" value={form.color} readOnly className={`${inputClass} cursor-pointer`} />
                   <Palette size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
                </div>
              </div>
              <div className="space-y-1.5">
                <label className={labelClass}>Linetype</label>
                <div className="relative">
                  <select value={form.linetype} onChange={(e) => setForm({...form, linetype: e.target.value})} className={inputClass}>
                     {linetypes.map(lt => <option key={lt} value={lt}>{lt}</option>)}
                  </select>
                  <button onClick={() => fileInputRef.current?.click()} className="absolute right-8 top-1/2 -translate-y-1/2 p-1 hover:bg-slate-200 dark:hover:bg-slate-800 rounded text-slate-400" title="Load .lin file">
                    <RefreshCw size={12} />
                  </button>
                  <input type="file" ref={fileInputRef} accept=".lin" className="hidden" onChange={handleLoadLinFile} />
                </div>
              </div>
            </div>

            {/* Inline dynamic color selector (replaces modal window) */}
            {showColorPicker && (
              <div className="bg-slate-50 dark:bg-slate-950 p-4 rounded-2xl border border-slate-150 dark:border-slate-805 space-y-4 animate-in slide-in-from-top-2 duration-200">
                <div className="flex items-center justify-between border-b border-slate-200/50 dark:border-slate-800 pb-2">
                  <span className="text-[10px] font-black text-slate-600 dark:text-slate-350 uppercase tracking-widest">Select Layer Color</span>
                  <button 
                    type="button"
                    onClick={() => setShowColorPicker(false)} 
                    className="text-slate-400 hover:text-red-500 p-0.5 rounded-lg transition-colors"
                  >
                    <X size={14} />
                  </button>
                </div>
                
                {/* Selector Mode Tabs */}
                <div className="flex bg-slate-200/50 dark:bg-slate-900 border border-slate-300/40 dark:border-slate-800 p-0.5 rounded-xl text-[9px] font-black uppercase">
                  <button 
                    type="button" 
                    onClick={() => setColorTab('aci')}
                    className={`flex-1 py-1.5 rounded-lg text-center transition-all ${colorTab === 'aci' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-450 hover:text-slate-750 dark:hover:text-slate-300'}`}
                  >
                    ACI Index
                  </button>
                  <button 
                    type="button" 
                    onClick={() => setColorTab('rgb')}
                    className={`flex-1 py-1.5 rounded-lg text-center transition-all ${colorTab === 'rgb' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-450 hover:text-slate-750 dark:hover:text-slate-300'}`}
                  >
                    True Color
                  </button>
                </div>

                {colorTab === 'aci' ? (
                  <div className="space-y-3">
                    <div className="flex justify-between items-center px-1">
                      <span className="text-[8px] font-black text-slate-400 uppercase tracking-wider">AutoCAD Color Index</span>
                      <span className="text-[9px] font-black text-emerald-500 font-mono">Index: {form.color}</span>
                    </div>

                    {/* Standard colors block (1-9) */}
                    <div className="flex gap-1 bg-slate-100 dark:bg-slate-900 p-1.5 rounded-xl border border-slate-200/60 dark:border-slate-850 justify-between">
                      {ACI_PALETTE.slice(0, 9).map((color, i) => (
                        <div 
                          key={i} 
                          onClick={() => setForm({...form, color: (i + 1).toString()})}
                          className={`w-6 h-6 rounded cursor-pointer hover:scale-115 hover:-translate-y-0.5 transition-all ${form.color === (i + 1).toString() ? 'ring-2 ring-emerald-500 scale-105 shadow-sm' : 'border border-slate-300 dark:border-slate-700'}`}
                          style={{ backgroundColor: color }}
                          title={`Standard Color ${i + 1}`}
                        />
                      ))}
                    </div>

                    {/* Dense scrollable grid of index colors */}
                    <div className="bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded-xl p-2 max-h-36 overflow-y-auto custom-scrollbar">
                      <div className="grid grid-cols-12 gap-1.5">
                        {ACI_PALETTE.slice(9, 249).map((color, i) => {
                          const indexStr = (i + 10).toString();
                          return (
                            <div 
                              key={i + 9} 
                              onClick={() => setForm({...form, color: indexStr})}
                              className={`w-full pt-[100%] rounded-sm cursor-pointer hover:scale-125 transition-all ${form.color === indexStr ? 'ring-2 ring-emerald-500 scale-110 z-10' : ''}`}
                              style={{ backgroundColor: color }}
                              title={`Index ${indexStr}`}
                            />
                          );
                        })}
                      </div>
                    </div>

                    {/* Grayscale index colors */}
                    <div className="flex gap-1.5 bg-slate-100 dark:bg-slate-900 p-1.5 rounded-xl border border-slate-200/60 dark:border-slate-850 justify-between">
                      {ACI_PALETTE.slice(249, 255).map((color, i) => {
                        const indexStr = (i + 250).toString();
                        return (
                          <div 
                            key={i + 249} 
                            onClick={() => setForm({...form, color: indexStr})}
                            className={`flex-1 h-5 rounded cursor-pointer hover:scale-110 transition-all ${form.color === indexStr ? 'ring-2 ring-emerald-500 scale-105' : 'border border-slate-300 dark:border-slate-700'}`}
                            style={{ backgroundColor: color }}
                            title={`Gray Index ${indexStr}`}
                          />
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* Compact circular canvas picker */}
                    <div className="flex flex-col items-center gap-2">
                      <div 
                        className="relative w-40 h-40 rounded-full overflow-hidden shadow-md border-4 border-slate-100 dark:border-slate-850 cursor-crosshair"
                        style={{ background: 'conic-gradient(from 90deg, red, yellow, lime, aqua, blue, magenta, red)' }}
                        onClick={handleColorWheelClick}
                      >
                        <div className="absolute inset-0 rounded-full" style={{ background: 'radial-gradient(circle, white 0%, transparent 100%)' }} />
                      </div>
                      <span className="text-[8px] font-black text-slate-400 uppercase tracking-widest">Tap Spectrum Wheel</span>
                    </div>

                    {/* RGB manual feedback fields and sliders */}
                    <div className="space-y-2">
                      <div className="grid grid-cols-3 gap-2">
                        <div className="bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded-xl p-1.5 text-center">
                          <span className="text-[7px] font-black text-slate-400 block uppercase">Red</span>
                          <span className="text-xs font-mono font-black text-slate-800 dark:text-slate-100">{hexToRgb(form.color).r}</span>
                        </div>
                        <div className="bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded-xl p-1.5 text-center">
                          <span className="text-[7px] font-black text-slate-400 block uppercase">Green</span>
                          <span className="text-xs font-mono font-black text-slate-800 dark:text-slate-100">{hexToRgb(form.color).g}</span>
                        </div>
                        <div className="bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded-xl p-1.5 text-center">
                          <span className="text-[7px] font-black text-slate-500 block uppercase">Blue</span>
                          <span className="text-xs font-mono font-black text-slate-800 dark:text-slate-100">{hexToRgb(form.color).b}</span>
                        </div>
                      </div>

                      {/* Manual Hex color input */}
                      <div className="flex bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded-xl px-3 py-2 items-center justify-between">
                        <span className="text-[8px] font-black text-slate-450 uppercase">Hex Color</span>
                        <input 
                          type="text" 
                          value={form.color.startsWith('#') ? form.color : '#ffffff'} 
                          onChange={(e) => setForm({...form, color: e.target.value})}
                          className="bg-transparent text-right outline-none font-mono text-xs font-black text-slate-800 dark:text-slate-100 w-24 uppercase focus:text-emerald-500"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Instant Inline applier */}
                <div className="flex items-center gap-3 pt-3 border-t border-slate-200/60 dark:border-slate-800">
                  <div className="w-10 h-7 rounded-lg border border-slate-300 dark:border-slate-705 shadow-sm" style={{ backgroundColor: getColorDisplay(form.color) }} />
                  <button 
                    type="button"
                    onClick={() => {
                      const updatedLayers = layers.map(l => l.name === form.name ? { ...l, color: form.color } : l);
                      setLayers(updatedLayers);
                      CADService.applyLayers(updatedLayers);
                      setShowColorPicker(false);
                    }}
                    className="flex-1 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-slate-950 rounded-lg text-[9px] font-black tracking-widest uppercase transition-all"
                  >
                    Set Dynamic Color
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2 bg-slate-50 dark:bg-slate-950/50 p-3 rounded-2xl border border-slate-100 dark:border-slate-800">
               {[ 
                 { key: 'isPlottable', label: 'PLOT', icon: <Printer size={12} />, tooltip: 'Toggle play / print viability' }, 
                 { key: 'isFrozen', label: 'FREEZE', icon: <Snowflake size={12} />, tooltip: 'Freeze layer speed optimizing' }, 
                 { key: 'isLocked', label: 'LOCK', icon: <Lock size={12} />, tooltip: 'Lock or protect graphics data' }, 
               ].map((toggle) => (
                 <Tooltip key={toggle.key} content={toggle.tooltip} position="top" className="w-full">
                   <button 
                     onClick={() => setForm({...form, [toggle.key]: !form[toggle.key as keyof LayerData]})} 
                     className={`flex flex-col items-center justify-center gap-1.5 py-3 w-full rounded-xl border transition-all ${form[toggle.key as keyof LayerData] ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400' : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-600'}`}
                   >
                     {toggle.icon}
                     <span className="text-[8px] font-black tracking-widest">{toggle.label}</span>
                   </button>
                 </Tooltip>
               ))}
            </div>
            
            <button 
              onClick={handleAddUpdateLayer} 
              className="w-full py-4 bg-emerald-500 hover:bg-emerald-600 dark:hover:bg-emerald-400 text-white dark:text-slate-950 rounded-2xl font-black text-xs uppercase tracking-[0.2em] shadow-xl transition-all"
            >
              ADD / UPDATE LAYER
            </button>
          </div>
        </section>

        {/* Global actions dashboard widget */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] p-6 shadow-xl space-y-6">
           <h3 className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-4">Global Actions</h3>
           <div className="grid grid-cols-2 gap-3">
             <Tooltip content="Scan & query active CAD drawing layers" position="top">
               <button onClick={handleScanCAD} disabled={loading} className="w-full py-3 bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 text-slate-600 dark:text-slate-300 rounded-xl border border-slate-200 dark:border-slate-700 transition-all flex items-center justify-center gap-2 text-[10px] font-bold uppercase animate-button disabled:opacity-50">
                 <RefreshCw size={14} /> SCAN CAD
               </button>
             </Tooltip>
             <Tooltip content="Save and output changes back to AutoCAD" position="top">
               <button 
                 onClick={async () => {
                    try {
                      const result = await CADService.applyLayers(layers);
                      if (result?.error) {
                        addToast(`Application impossible : ${result.error}`, "error");
                      } else {
                        addToast(`${result?.applied?.length || 0} calque(s) appliqué(s) dans AutoCAD.`, "success");
                      }
                    } catch (err: any) {
                      console.error(err);
                      addToast(`Application impossible : ${err?.message || String(err)}`, "error");
                    }
                  }}
               >
                 <Download size={14} /> APPLY CAD
               </button>
             </Tooltip>
             <Tooltip content="Upload layer table from CSV/Excel" position="top">
               <button onClick={() => csvInputRef.current?.click()} className="w-full py-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-600 dark:text-slate-300 rounded-xl border border-slate-200 dark:border-slate-700 transition-all flex items-center justify-center gap-2 text-[10px] font-bold uppercase">
                 <Upload size={14} /> IMPORT EXCEL
               </button>
             </Tooltip>
             <input type="file" ref={csvInputRef} accept=".csv" className="hidden" onChange={handleImportCSV} />
             <Tooltip content="Download current layers table as CSV spreadsheet" position="top">
               <button onClick={handleExportCSV} className="w-full py-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-600 dark:text-slate-300 rounded-xl border border-slate-200 dark:border-slate-700 transition-all flex items-center justify-center gap-2 text-[10px] font-bold uppercase">
                 <Download size={14} /> EXPORT CSV
               </button>
             </Tooltip>
           </div>
           <Tooltip content="Effacer tous les calques de la liste" position="top" className="w-full">
             <button onClick={() => { setLayers([]); CADService.applyLayers([]); }} className="w-full py-3 mt-2 bg-red-500/10 hover:bg-red-500/20 text-red-500 rounded-xl border border-red-500/20 transition-all flex items-center justify-center gap-2 text-[10px] font-bold uppercase">
               <Trash2 size={14} /> CLEAR & PURGE LIST
             </button>
           </Tooltip>
        </section>
      </div>

      {/* Main Layers Table view */}
      <div className="lg:col-span-8 flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2.5rem] shadow-2xl overflow-hidden">
        <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-950/20 sticky top-0 z-20">
          <div className="flex items-center gap-3">
            <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest">Layers List</h3>
            <span className="px-2 py-0.5 bg-emerald-500/10 text-emerald-500 rounded text-[10px] font-bold">{layers.length} Items</span>
          </div>
          <div className="relative group w-64">
             <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
             <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Filter name..." className="w-full bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl py-2 pl-9 pr-4 text-xs font-bold text-slate-800 dark:text-slate-200 outline-none" />
          </div>
        </div>

        {/* AutoCAD Style Layer Manager table list */}
        <div className="flex-1 overflow-auto custom-scrollbar">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-50 dark:bg-slate-950/50 text-slate-500 dark:text-slate-400 sticky top-0 z-10 shadow-sm text-[10px] font-black uppercase tracking-widest">
              <tr>
                <th className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 w-8 text-center">St</th>
                <th className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">Name</th>
                <th className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 w-12 text-center">On</th>
                <th className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 w-12 text-center">Freeze</th>
                <th className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 w-12 text-center">Lock</th>
                <th className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 w-24">Color</th>
                <th className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 w-32">Linetype</th>
                <th className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 w-12 text-center">Plot</th>
              </tr>
            </thead>
            <tbody className="text-slate-800 dark:text-slate-200 divide-y divide-slate-100 dark:divide-slate-800/50">
              {filteredAndSortedLayers.map((layer, idx) => (
                <tr key={layer.name} className={`hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer transition-colors ${form.name.toLowerCase() === layer.name.toLowerCase() ? 'bg-emerald-500/5 dark:bg-emerald-500/5 border-l-2 border-l-emerald-500' : ''}`} onClick={() => setForm(layer)}>
                  <td className="px-4 py-2 text-center">
                    {idx === 0 && <Check size={14} className="text-emerald-500 mx-auto" />}
                  </td>
                  <td className="px-4 py-2 font-bold text-slate-900 dark:text-slate-100">{layer.name}</td>
                  <td className="px-4 py-2 text-center" onClick={(e) => { e.stopPropagation(); toggleLayerProp(layer.name, 'visible'); }}>
                    <Tooltip content={layer.visible !== false ? "Hide layer (turn Off)" : "Show layer (turn On)"} position="bottom">
                      <div className="flex items-center justify-center min-h-[20px]">
                        {layer.visible !== false ? <Sun size={14} className="text-amber-400 hover:scale-110 transition-transform" /> : <Snowflake size={14} className="text-slate-500 hover:scale-110 transition-transform" />}
                      </div>
                    </Tooltip>
                  </td>
                  <td className="px-4 py-2 text-center" onClick={(e) => { e.stopPropagation(); toggleLayerProp(layer.name, 'isFrozen'); }}>
                    <Tooltip content={layer.isFrozen ? "Thaw layer in viewport" : "Freeze layer in viewport"} position="bottom">
                      <div className="flex items-center justify-center min-h-[20px]">
                        {layer.isFrozen ? <Snowflake size={14} className="text-blue-400 hover:scale-110 transition-transform" /> : <Sun size={14} className="text-amber-400 hover:scale-110 transition-transform" />}
                      </div>
                    </Tooltip>
                  </td>
                  <td className="px-4 py-2 text-center" onClick={(e) => { e.stopPropagation(); toggleLayerProp(layer.name, 'isLocked'); }}>
                    <Tooltip content={layer.isLocked ? "Unlock layer for editing" : "Lock layer to protect data"} position="bottom">
                      <div className="flex items-center justify-center min-h-[20px]">
                        {layer.isLocked ? <Lock size={14} className="text-slate-500 hover:scale-110 transition-transform" /> : <Unlock size={14} className="text-slate-400 hover:scale-110 transition-transform" />}
                      </div>
                    </Tooltip>
                  </td>
                  <td className="px-4 py-2" onClick={(e) => { e.stopPropagation(); setForm(layer); setShowColorPicker(true); }}>
                    <div className="flex items-center gap-2 hover:bg-slate-200 dark:hover:bg-slate-705 p-1 rounded transition-colors">
                      <div className="w-4 h-4 rounded-sm border border-slate-300 dark:border-slate-605 shadow-sm" style={{ backgroundColor: getColorDisplay(layer.color) }} />
                      <span className="truncate text-[11px] font-medium">{layer.color.startsWith('#') ? 'RGB' : `Index ${layer.color}`}</span>
                    </div>
                  </td>
                  <td className="px-4 py-2">
                    <select 
                      value={layer.linetype || 'Continuous'} 
                      onChange={async (e) => {
                        const newLayers = [...layers];
                        newLayers[idx].linetype = e.target.value;
                        setLayers(newLayers);
                        try {
                          await CADService.applyLayers(newLayers);
                        } catch (err) {
                          console.error("Failed to update linetype for layer in CAD:", err);
                        }
                      }}
                      onClick={(e) => e.stopPropagation()}
                      className="w-full bg-transparent outline-none cursor-pointer text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-emerald-500 transition-colors"
                    >
                      {linetypes.map(lt => <option key={lt} value={lt} className="bg-white dark:bg-slate-800">{lt}</option>)}
                    </select>
                  </td>
                  <td className="px-4 py-2 text-center" onClick={(e) => { e.stopPropagation(); toggleLayerProp(layer.name, 'isPlottable'); }}>
                    <Tooltip content={layer.isPlottable !== false ? "Disable print/plot visibility" : "Enable print/plot visibility"} position="bottom">
                      <div className="flex items-center justify-center min-h-[20px]">
                        <Printer size={14} className={`hover:scale-110 transition-transform ${layer.isPlottable !== false ? 'text-slate-600 dark:text-slate-300' : 'text-red-400 opacity-50'}`} />
                      </div>
                    </Tooltip>
                  </td>
                </tr>
              ))}
              {layers.length === 0 && !loading && (
                <tr>
                  <td colSpan={8} className="px-6 py-12 text-center">
                    <div className="flex flex-col items-center justify-center text-slate-400 dark:text-slate-500">
                      <Layers size={32} className="mb-3 opacity-50" />
                      <p className="text-sm font-bold">NO LAYERS IN MEMORY</p>
                      <p className="text-xs mt-1">Click "Scan CAD" to load layers</p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default LayerManager;
