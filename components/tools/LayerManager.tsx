
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { 
  Eye, EyeOff, Lock, Unlock, Zap, Printer, 
  Palette, Save, Search, RefreshCw, Snowflake, 
  Trash2, Plus, Filter, CheckSquare, Square,
  MoreVertical, ShieldAlert, Loader2, ListFilter,
  FileSpreadsheet, Download, Info, Type, Settings2,
  X, Check, HelpCircle, Library
} from 'lucide-react';
import { CADService } from '../../bridge';
import { LayerData } from '../../types';

// --- Color Utilities ---
const hexToRgb = (hex: string) => {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result ? {
    r: parseInt(result[1], 16),
    g: parseInt(result[2], 16),
    b: parseInt(result[3], 16)
  } : { r: 255, g: 255, b: 255 };
};

const rgbToHex = (r: number, g: number, b: number) => {
  return "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1).toUpperCase();
};

const rgbToHsv = (r: number, g: number, b: number) => {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s, v = max;
  const d = max - min;
  s = max === 0 ? 0 : d / max;
  if (max !== min) {
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      case b: h = (r - g) / d + 4; break;
    }
    h /= 6;
  }
  return { h, s, v };
};

const hsvToRgb = (h: number, s: number, v: number) => {
  let r = 0, g = 0, b = 0;
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  switch (i % 6) {
    case 0: r = v; g = t; b = p; break;
    case 1: r = q; g = v; b = p; break;
    case 2: r = p; g = v; b = t; break;
    case 3: r = p; g = q; b = v; break;
    case 4: r = t; g = p; b = v; break;
    case 5: r = v; g = p; b = q; break;
  }
  return { r: Math.round(r * 255), g: Math.round(g * 255), b: Math.round(b * 255) };
};

// --- ACI Data ---
const ACI_STANDARDS = [
  { id: 1, hex: '#FF0000' }, { id: 2, hex: '#FFFF00' }, { id: 3, hex: '#00FF00' },
  { id: 4, hex: '#00FFFF' }, { id: 5, hex: '#0000FF' }, { id: 6, hex: '#FF00FF' },
  { id: 7, hex: '#FFFFFF' }, { id: 8, hex: '#808080' }, { id: 9, hex: '#C0C0C0' },
];

const generateACIPalette = () => {
  const colors = [];
  for (let i = 10; i <= 249; i++) {
    const col = (i - 10) % 24;
    const row = Math.floor((i - 10) / 24);
    const hue = (col * 360) / 24;
    const light = 20 + (row * 8);
    colors.push({ id: i, hex: `hsl(${hue}, 80%, ${light}%)` });
  }

  const grayscale = [];
  for (let i = 250; i <= 255; i++) {
    const l = 10 + (i - 250) * 15;
    grayscale.push({ id: i, hex: `hsl(0, 0%, ${l}%)` });
  }

  return { mainPalette: colors, grayscale };
};

const { mainPalette, grayscale } = generateACIPalette();

// --- Sub-Components ---

const ColorWheel: React.FC<{ color: string; onChange: (hex: string) => void }> = ({ color, onChange }) => {
  const wheelRef = useRef<HTMLDivElement>(null);
  const isDragging = useRef(false);

  const rgb = hexToRgb(color.startsWith('#') ? color : '#FFFFFF');
  const hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);

  const updateColorFromPoint = useCallback((clientX: number, clientY: number) => {
    if (!wheelRef.current) return;
    const rect = wheelRef.current.getBoundingClientRect();
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;
    const x = clientX - rect.left - centerX;
    const y = clientY - rect.top - centerY;

    const angle = Math.atan2(y, x);
    let h = angle / (2 * Math.PI);
    if (h < 0) h += 1;

    const dist = Math.sqrt(x * x + y * y);
    const s = Math.min(1, dist / centerX);

    const newRgb = hsvToRgb(h, s, 1);
    onChange(rgbToHex(newRgb.r, newRgb.g, newRgb.b));
  }, [onChange]);

  const onMouseDown = (e: React.MouseEvent) => {
    isDragging.current = true;
    updateColorFromPoint(e.clientX, e.clientY);
  };

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => { if (isDragging.current) updateColorFromPoint(e.clientX, e.clientY); };
    const onMouseUp = () => { isDragging.current = false; };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => { window.removeEventListener('mousemove', onMouseMove); window.removeEventListener('mouseup', onMouseUp); };
  }, [updateColorFromPoint]);

  const centerX = 100;
  const angle = hsv.h * 2 * Math.PI;
  const radius = hsv.s * centerX;
  const cursorX = centerX + radius * Math.cos(angle);
  const cursorY = centerX + radius * Math.sin(angle);

  return (
    <div ref={wheelRef} onMouseDown={onMouseDown} className="relative w-48 h-48 rounded-full shadow-inner cursor-crosshair border-4 border-slate-800"
      style={{ background: `radial-gradient(circle, #FFF 0%, transparent 100%), conic-gradient(from 0deg, #F00, #FF0, #0F0, #0FF, #00F, #F0F, #00F)` }}>
      <div className="absolute w-4 h-4 bg-white border-2 border-slate-900 rounded-full shadow-lg pointer-events-none -translate-x-1/2 -translate-y-1/2" style={{ left: cursorX, top: cursorY }} />
    </div>
  );
};

const ColorPickerModal: React.FC<{ currentValue: string; onSelect: (val: string) => void; onClose: () => void }> = ({ currentValue, onSelect, onClose }) => {
  const [tab, setTab] = useState<'aci' | 'rgb' | 'book'>('aci');
  const [selectedColor, setSelectedColor] = useState(currentValue);
  const [rgbInput, setRgbInput] = useState(currentValue.startsWith('#') ? hexToRgb(currentValue) : { r: 255, g: 255, b: 255 });

  const isACISelected = (id: number) => selectedColor === id.toString();

  const handleManualColorEntry = (val: string) => {
    setSelectedColor(val);
    if (val.startsWith('#')) setRgbInput(hexToRgb(val));
  };

  const getPreviewHex = () => {
    if (selectedColor === 'DuCalque') return '#3b82f6';
    if (selectedColor === 'DuBloc') return '#94a3b8';
    if (selectedColor.startsWith('#')) return selectedColor;
    const std = ACI_STANDARDS.find(s => s.id.toString() === selectedColor);
    if (std) return std.hex;
    const indexed = mainPalette.find(p => p.id.toString() === selectedColor) || grayscale.find(g => g.id.toString() === selectedColor);
    return indexed ? indexed.hex : '#CCC';
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-300">
      <div className="bg-slate-900 border border-slate-800 w-full max-w-[680px] rounded-2xl shadow-[0_0_80px_rgba(0,0,0,0.6)] overflow-hidden flex flex-col">
        <div className="p-3 bg-slate-950/60 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-5 h-5 bg-emerald-500 rounded-sm flex items-center justify-center text-slate-950 text-[10px] font-black">A</div>
            <h3 className="text-[11px] font-bold text-slate-200 uppercase tracking-tight">Sélectionner une couleur</h3>
          </div>
          <button onClick={onClose} className="p-1 hover:bg-slate-800 rounded text-slate-500 hover:text-white transition-all"><X size={16} /></button>
        </div>
        <div className="flex px-4 bg-slate-950/20 border-b border-slate-800">
          {['Couleur de l\'index', 'Couleurs vraies', 'Carnet de couleurs'].map((label, i) => {
            const types = ['aci', 'rgb', 'book'] as const;
            return (
              <button 
                key={types[i]}
                onClick={() => setTab(types[i])}
                className={`px-5 py-2.5 text-[10px] font-bold transition-all relative ${tab === types[i] ? 'text-emerald-400 bg-slate-900 border-x border-slate-800' : 'text-slate-500 hover:text-slate-300'}`}
              >
                {label}
                {tab === types[i] && <div className="absolute top-0 left-0 w-full h-0.5 bg-emerald-500" />}
              </button>
            );
          })}
        </div>
        <div className="p-6 bg-slate-900 overflow-y-auto max-h-[70vh] custom-scrollbar">
          {tab === 'aci' ? (
            <div className="space-y-6 animate-in fade-in slide-in-from-top-1 duration-200">
              <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Index des couleurs AutoCAD (ACI) :</p>
              <div className="border border-slate-950 bg-slate-950/40 p-1 rounded shadow-inner">
                <div className="grid grid-cols-[repeat(24,minmax(0,1fr))] gap-[1px]">
                  {mainPalette.map(c => (
                    <button 
                      key={c.id} 
                      onClick={() => handleManualColorEntry(c.id.toString())}
                      className={`w-full aspect-square transition-all hover:scale-150 hover:z-10 relative ${isACISelected(c.id) ? 'ring-1 ring-white z-20 shadow-lg' : ''}`}
                      style={{ backgroundColor: c.hex }}
                      title={`Index: ${c.id}`}
                    />
                  ))}
                </div>
              </div>
              <div className="flex items-start justify-between gap-4">
                 <div className="space-y-3 flex-1">
                    <div className="flex gap-[2px] bg-slate-950/40 p-1 rounded w-fit border border-slate-950">
                      {ACI_STANDARDS.map(s => (
                        <button key={s.id} onClick={() => handleManualColorEntry(s.id.toString())} className={`w-6 h-6 border transition-all ${isACISelected(s.id) ? 'border-white scale-110 z-10' : 'border-transparent'}`} style={{ backgroundColor: s.hex }} title={`Index: ${s.id}`} />
                      ))}
                    </div>
                    <div className="flex gap-[2px] bg-slate-950/40 p-1 rounded w-fit border border-slate-950">
                      {grayscale.map(c => (
                        <button key={c.id} onClick={() => handleManualColorEntry(c.id.toString())} className={`w-6 h-6 border transition-all ${isACISelected(c.id) ? 'border-white scale-110 z-10' : 'border-transparent'}`} style={{ backgroundColor: c.hex }} title={`Index: ${c.id}`} />
                      ))}
                    </div>
                 </div>
                 <div className="flex flex-col gap-2">
                    <button onClick={() => handleManualColorEntry('DuCalque')} className={`px-5 py-2 rounded border text-[10px] font-bold transition-all ${selectedColor === 'DuCalque' ? 'bg-emerald-500/10 border-emerald-500 text-emerald-400' : 'bg-slate-950 border-slate-800 text-slate-500 hover:border-slate-700'}`}>DuCalque</button>
                    <button onClick={() => handleManualColorEntry('DuBloc')} className={`px-5 py-2 rounded border text-[10px] font-bold transition-all ${selectedColor === 'DuBloc' ? 'bg-emerald-500/10 border-emerald-500 text-emerald-400' : 'bg-slate-950 border-slate-800 text-slate-500 hover:border-slate-700'}`}>DuBloc</button>
                 </div>
              </div>
              <div className="pt-4 border-t border-slate-800 flex items-center justify-between">
                <div className="space-y-1">
                  <label className="text-[9px] font-bold text-slate-500 uppercase">Couleur :</label>
                  <input type="text" value={selectedColor} onChange={(e) => handleManualColorEntry(e.target.value)} className="bg-slate-950 border border-slate-800 rounded px-3 py-1.5 w-44 text-[11px] font-mono text-emerald-400 outline-none focus:border-emerald-500/50" />
                </div>
                <div className="text-right">
                  <p className="text-right text-[8px] font-bold text-slate-600 uppercase mb-1">Aperçu</p>
                  <div className="w-24 h-16 border border-slate-800 bg-slate-950 rounded overflow-hidden shadow-inner">
                    <div className="w-full h-full" style={{ backgroundColor: getPreviewHex() }} />
                  </div>
                </div>
              </div>
            </div>
          ) : tab === 'rgb' ? (
            <div className="flex flex-col md:flex-row items-center gap-10 py-4 animate-in fade-in duration-200">
               <div className="flex flex-col items-center gap-4 shrink-0">
                 <ColorWheel color={selectedColor.startsWith('#') ? selectedColor : '#FFF'} onChange={handleManualColorEntry} />
                 <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Spectre RVB</span>
               </div>
               <div className="flex-1 w-full space-y-6">
                  <div className="grid grid-cols-3 gap-3">
                    {['r', 'g', 'b'].map((c) => (
                      <div key={c} className="space-y-1.5">
                        <label className="text-[9px] font-bold text-slate-500 uppercase text-center block">{c === 'r' ? 'Rouge' : c === 'g' ? 'Vert' : 'Bleu'}</label>
                        <input type="number" min="0" max="255" value={rgbInput[c as keyof typeof rgbInput]} onChange={(e) => {
                            const val = Math.min(255, Math.max(0, parseInt(e.target.value) || 0));
                            const newRgb = { ...rgbInput, [c]: val };
                            setRgbInput(newRgb);
                            handleManualColorEntry(rgbToHex(newRgb.r, newRgb.g, newRgb.b));
                          }} className="w-full bg-slate-950 border border-slate-800 rounded py-2 text-center text-xs font-mono text-slate-100 outline-none focus:border-emerald-500" />
                      </div>
                    ))}
                  </div>
                  <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 flex items-center gap-4">
                     <div className="w-12 h-12 rounded border border-slate-800 shadow-inner" style={{ backgroundColor: getPreviewHex() }} />
                     <div className="flex-1 space-y-1">
                        <label className="text-[9px] font-bold text-slate-600 uppercase">HEX Code</label>
                        <input type="text" value={selectedColor.startsWith('#') ? selectedColor : ''} onChange={(e) => handleManualColorEntry(e.target.value)} placeholder="#FFFFFF" className="w-full bg-transparent border-b border-slate-800 py-0.5 text-xs font-mono text-slate-100 uppercase outline-none focus:border-emerald-500" />
                     </div>
                  </div>
               </div>
            </div>
          ) : (
            <div className="py-20 flex flex-col items-center justify-center opacity-20 gap-3">
              <Library size={48} />
              <p className="text-[10px] font-bold uppercase tracking-widest">Carnet de couleurs vide</p>
            </div>
          )}
        </div>
        <div className="p-4 bg-slate-950/60 border-t border-slate-800 flex items-center justify-end gap-2">
          <button onClick={() => onSelect(selectedColor)} className="px-8 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded font-bold text-[11px] uppercase transition-all shadow-lg active:scale-95">OK</button>
          <button onClick={onClose} className="px-6 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded font-bold text-[11px] uppercase transition-all">Annuler</button>
          <div className="w-[1px] h-6 bg-slate-800 mx-2" />
          <button className="px-4 py-2 bg-slate-900 border border-slate-800 text-slate-500 hover:text-emerald-400 rounded text-[11px] flex items-center gap-2 transition-all"><HelpCircle size={14} /> Aide</button>
        </div>
      </div>
    </div>
  );
};

const LayerManager: React.FC = () => {
  // --- States ---
  const [layers, setLayers] = useState<LayerData[]>([]);
  const [linetypes, setLinetypes] = useState<string[]>(['Continuous', 'ByLayer', 'ByBlock']);
  const [loading, setLoading] = useState(false);
  const [refreshingLinetypes, setRefreshingLinetypes] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLayerNames, setSelectedLayerNames] = useState<string[]>([]);
  const [showColorPicker, setShowColorPicker] = useState(false);
  
  // --- Form States ---
  const [form, setForm] = useState<LayerData>({
    name: '',
    color: '7',
    linetype: 'Continuous',
    lineweight: 'Default',
    description: '',
    isPlottable: true,
    isFrozen: false,
    isLocked: false,
    visible: true
  });

  // --- Logic ---
  const fetchLayers = async () => {
    setLoading(true);
    try {
      const data = await CADService.fetchLayers();
      setLayers(data);
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  };

  const fetchLinetypes = async () => {
    setRefreshingLinetypes(true);
    try {
      const types = await CADService.getLinetypes();
      setLinetypes(types);
    } catch (e) { 
      console.error(e); 
    } finally {
      setRefreshingLinetypes(false);
    }
  };

  useEffect(() => { 
    fetchLayers(); 
    fetchLinetypes();
  }, []);

  const filteredLayers = useMemo(() => {
    return layers.filter(l => l.name.toLowerCase().includes(searchQuery.toLowerCase()));
  }, [layers, searchQuery]);

  const onSelectRow = (layer: LayerData) => { setForm(layer); };

  const handleAddUpdate = async () => {
    setLoading(true);
    await new Promise(r => setTimeout(r, 500));
    setLayers(prev => {
      const exists = prev.find(l => l.name === form.name);
      if (exists) return prev.map(l => l.name === form.name ? form : l);
      return [...prev, form];
    });
    setLoading(false);
  };

  const getColorDisplay = (color: string) => {
    if (color === 'DuCalque') return '#3b82f6';
    if (color === 'DuBloc') return '#94a3b8';
    if (color.startsWith('#')) return color;
    const std = ACI_STANDARDS.find(s => s.id.toString() === color);
    if (std) return std.hex;
    const indexed = mainPalette.find(p => p.id.toString() === color) || grayscale.find(g => g.id.toString() === color);
    return indexed ? indexed.hex : '#888';
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 h-[calc(100vh-160px)] animate-in fade-in slide-in-from-bottom-2 duration-500 relative">
      
      {showColorPicker && (
        <ColorPickerModal 
          currentValue={form.color} 
          onSelect={(val) => { setForm({...form, color: val}); setShowColorPicker(false); }}
          onClose={() => setShowColorPicker(false)}
        />
      )}

      {/* --- COLONNE GAUCHE --- */}
      <div className="lg:col-span-4 space-y-6 overflow-y-auto pr-2 custom-scrollbar">
        <section className="bg-slate-900 border border-slate-800 rounded-[2rem] p-6 shadow-xl space-y-6">
          <div className="flex items-center gap-3 border-b border-slate-800 pb-4">
            <div className="w-8 h-8 bg-emerald-500/10 rounded-lg flex items-center justify-center text-emerald-500">
              <Settings2 size={18} />
            </div>
            <h3 className="text-[10px] font-black text-slate-100 uppercase tracking-widest">Layer Properties</h3>
          </div>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-[9px] font-black text-slate-500 uppercase tracking-tighter px-1">Name</label>
              <div className="relative group">
                <Type size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-600 group-focus-within:text-emerald-500" />
                <input 
                  type="text" value={form.name} onChange={(e) => setForm({...form, name: e.target.value})}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl py-2.5 pl-10 pr-4 text-xs font-bold text-slate-200 focus:ring-1 focus:ring-emerald-500/50 outline-none transition-all"
                  placeholder="Layer name..."
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-[9px] font-black text-slate-500 uppercase tracking-tighter px-1">Color (ACI/RGB)</label>
                <div className="flex gap-2">
                  <div className="relative flex-1 group">
                    <div className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 rounded-sm border border-slate-800" style={{ backgroundColor: getColorDisplay(form.color) }} />
                    <input 
                      type="text" value={form.color} readOnly onClick={() => setShowColorPicker(true)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl py-2.5 pl-10 pr-4 text-xs font-mono text-slate-300 outline-none cursor-pointer hover:border-emerald-500/50 transition-colors"
                    />
                  </div>
                  <button onClick={() => setShowColorPicker(true)} className="p-2.5 bg-slate-800 hover:bg-emerald-500/10 border border-slate-700 hover:border-emerald-500/50 rounded-xl text-slate-400 hover:text-emerald-400 transition-all shadow-lg active:scale-95"><Palette size={16} /></button>
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="flex justify-between items-center px-1">
                  <label className="text-[9px] font-black text-slate-500 uppercase tracking-tighter">Linetype</label>
                  <button onClick={fetchLinetypes} className={`text-slate-500 hover:text-emerald-400 transition-all ${refreshingLinetypes ? 'animate-spin' : ''}`}>
                    <RefreshCw size={10} />
                  </button>
                </div>
                <select value={form.linetype} onChange={(e) => setForm({...form, linetype: e.target.value})} className="w-full bg-slate-950 border border-slate-800 rounded-xl py-2.5 px-4 text-xs text-slate-300 outline-none hover:border-slate-700 transition-all">
                  {linetypes.map(lt => (
                    <option key={lt} value={lt}>{lt}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-[9px] font-black text-slate-500 uppercase tracking-tighter px-1">Lineweight</label>
                <input type="text" value={form.lineweight} onChange={(e) => setForm({...form, lineweight: e.target.value})} className="w-full bg-slate-950 border border-slate-800 rounded-xl py-2.5 px-4 text-xs font-mono text-slate-300 outline-none" placeholder="Default" />
              </div>
              <div className="space-y-1.5">
                <label className="text-[9px] font-black text-slate-500 uppercase tracking-tighter px-1">Description</label>
                <input type="text" value={form.description || ''} onChange={(e) => setForm({...form, description: e.target.value})} className="w-full bg-slate-950 border border-slate-800 rounded-xl py-2.5 px-4 text-xs text-slate-400 outline-none italic" placeholder="Optional..." />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 bg-slate-950/50 p-3 rounded-2xl border border-slate-800/50">
               {[ { key: 'isPlottable', label: 'PLOT', icon: <Printer size={12} /> }, { key: 'isFrozen', label: 'FREEZE', icon: <Snowflake size={12} /> }, { key: 'isLocked', label: 'LOCK', icon: <Lock size={12} /> }, ].map((toggle) => (
                 <button key={toggle.key} onClick={() => setForm({...form, [toggle.key]: !form[toggle.key as keyof LayerData]})}
                  className={`flex flex-col items-center justify-center gap-1.5 py-3 rounded-xl border transition-all ${form[toggle.key as keyof LayerData] ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400' : 'bg-slate-900 border-slate-800 text-slate-600'}`}>
                   {toggle.icon}
                   <span className="text-[8px] font-black tracking-widest">{toggle.label}</span>
                 </button>
               ))}
            </div>

            <button onClick={handleAddUpdate} className="w-full py-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-2xl font-black text-xs uppercase tracking-[0.2em] shadow-xl shadow-emerald-500/10 transition-all flex items-center justify-center gap-2">
              <Zap size={16} className="fill-current" /> ADD / UPDATE LAYER
            </button>
          </div>
        </section>

        <section className="bg-slate-900 border border-slate-800 rounded-[2rem] p-6 shadow-xl space-y-4">
          <h4 className="text-[9px] font-black text-slate-500 uppercase tracking-widest px-1">Global Actions</h4>
          <div className="grid grid-cols-2 gap-3">
             <button onClick={fetchLayers} className="py-3 bg-slate-800 hover:bg-emerald-500/10 hover:text-emerald-400 text-slate-400 rounded-xl border border-slate-700 transition-all flex items-center justify-center gap-2 text-[10px] font-bold uppercase"><RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> SCAN</button>
             <button className="py-3 bg-slate-800 hover:bg-blue-500/10 hover:text-blue-400 text-slate-400 rounded-xl border border-slate-700 transition-all flex items-center justify-center gap-2 text-[10px] font-bold uppercase"><Download size={14} /> APPLY</button>
             <button className="py-3 bg-slate-950 border border-slate-800 hover:bg-slate-800 text-slate-500 rounded-xl transition-all flex items-center justify-center gap-2 text-[10px] font-bold uppercase"><FileSpreadsheet size={14} /> IMPORT</button>
             <button className="py-3 bg-slate-950 border border-slate-800 hover:bg-slate-800 text-slate-500 rounded-xl transition-all flex items-center justify-center gap-2 text-[10px] font-bold uppercase"><Save size={14} /> EXPORT</button>
             <button onClick={() => setLayers([])} className="py-3 col-span-2 bg-red-500/5 hover:bg-red-500 hover:text-slate-950 text-red-500 border border-red-500/20 rounded-xl transition-all flex items-center justify-center gap-2 text-[10px] font-black uppercase tracking-widest"><Trash2 size={14} /> CLEAR & PURGE LIST</button>
          </div>
        </section>
      </div>

      {/* --- COLONNE DROITE --- */}
      <div className="lg:col-span-8 flex flex-col bg-slate-900 border border-slate-800 rounded-[2.5rem] shadow-2xl overflow-hidden relative">
        <div className="p-6 border-b border-slate-800 flex items-center justify-between bg-slate-950/20 backdrop-blur-md sticky top-0 z-20">
          <div className="flex items-center gap-3">
            <h3 className="text-sm font-black text-slate-100 uppercase tracking-widest">Layers List</h3>
            <span className="px-2 py-0.5 bg-slate-800 rounded-md text-[10px] font-mono text-emerald-400">{filteredLayers.length} Items</span>
          </div>
          <div className="flex items-center gap-4">
             <div className="relative group w-48 xl:w-64">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-600 group-focus-within:text-emerald-500 transition-colors" />
                <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Filter name..." className="w-full bg-slate-950 border border-slate-800 rounded-xl py-2 pl-9 pr-4 text-[11px] font-bold text-slate-200 outline-none focus:ring-1 focus:ring-emerald-500/50" />
             </div>
             <button className="p-2 text-slate-500 hover:text-emerald-400 transition-all"><ListFilter size={18} /></button>
          </div>
        </div>

        <div className="flex-1 overflow-auto custom-scrollbar">
          <table className="w-full text-left border-separate border-spacing-0">
            <thead className="bg-slate-950/50 text-[10px] font-black text-slate-500 uppercase tracking-widest">
              <tr>
                <th className="px-6 py-4 border-b border-slate-800">Layer Name</th>
                <th className="px-6 py-4 border-b border-slate-800">Color</th>
                <th className="px-6 py-4 border-b border-slate-800 text-center">Status</th>
                <th className="px-6 py-4 border-b border-slate-800 text-center">Plot</th>
                <th className="px-6 py-4 border-b border-slate-800">Type</th>
                <th className="px-6 py-4 border-b border-slate-800 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/30">
              {filteredLayers.length > 0 ? filteredLayers.map((layer) => (
                <tr key={layer.name} onClick={() => onSelectRow(layer)} className={`group transition-all hover:bg-emerald-500/[0.03] cursor-pointer ${form.name === layer.name ? 'bg-emerald-500/[0.05]' : ''}`}>
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-3">
                      <Zap size={14} className={layer.isFrozen ? 'text-slate-700' : 'text-yellow-400 fill-yellow-400'} />
                      <span className={`text-sm font-black tracking-tight ${layer.isFrozen ? 'text-slate-600 italic' : 'text-slate-100'}`}>{layer.name}</span>
                    </div>
                    {layer.description && <p className="text-[9px] text-slate-600 mt-0.5 ml-7">{layer.description}</p>}
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-2">
                      <div className="w-6 h-3 rounded-sm shadow-inner ring-1 ring-slate-800" style={{ backgroundColor: getColorDisplay(layer.color) }} />
                      <span className="text-[10px] text-slate-500 font-mono tracking-tighter uppercase">{layer.color}</span>
                    </div>
                  </td>
                  <td className="px-6 py-4"><div className="flex items-center justify-center gap-2">{layer.isFrozen && <Snowflake size={14} className="text-sky-400" />}{layer.isLocked && <Lock size={14} className="text-amber-500" />}{!layer.isFrozen && !layer.isLocked && <CheckSquare size={14} className="text-emerald-500/50" />}</div></td>
                  <td className="px-6 py-4 text-center"><Printer size={16} className={layer.isPlottable ? 'text-slate-500' : 'text-red-500 opacity-50'} /></td>
                  <td className="px-6 py-4"><span className="text-[10px] font-bold text-slate-600 uppercase tracking-tighter">{layer.linetype}</span></td>
                  <td className="px-6 py-4 text-right"><button className="p-2 text-slate-700 hover:text-emerald-400 hover:bg-slate-800 rounded-lg transition-all opacity-0 group-hover:opacity-100"><MoreVertical size={16} /></button></td>
                </tr>
              )) : (
                <tr>
                  <td colSpan={6} className="py-24 text-center">{loading ? (<div className="flex flex-col items-center gap-3"><Loader2 size={32} className="text-emerald-500 animate-spin" /><span className="text-[10px] font-black text-slate-500 uppercase tracking-[0.3em]">Syncing Database</span></div>) : (<div className="opacity-20 flex flex-col items-center"><ShieldAlert size={48} className="mb-4" /><span className="text-xs font-black uppercase tracking-widest">No Layers in selection</span></div>)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className={`absolute bottom-6 left-1/2 -translate-x-1/2 flex items-center gap-4 p-4 bg-slate-900 border border-emerald-500/30 rounded-3xl shadow-2xl transition-all duration-500 z-30 ${selectedLayerNames.length > 0 ? 'translate-y-0 opacity-100' : 'translate-y-32 opacity-0'}`}>
          <span className="text-[10px] font-black text-emerald-500 uppercase px-3 border-r border-slate-800">{selectedLayerNames.length} SELECTED</span>
          <button className="p-2 text-slate-400 hover:text-sky-400"><Snowflake size={18} /></button>
          <button className="p-2 text-slate-400 hover:text-amber-500"><Lock size={18} /></button>
          <button className="p-2 text-slate-400 hover:text-red-500"><Trash2 size={18} /></button>
        </div>
      </div>
    </div>
  );
};

export default LayerManager;
