
import React, { useRef, useEffect, useState, useMemo } from 'react';
import { 
  Maximize2, ZoomIn, ZoomOut, Target, Ruler, 
  Trash2, RefreshCw, Eye, EyeOff, 
  MousePointer2, Circle, Square, Minus, 
  ChevronRight, GripVertical, AlertCircle, Info,
  CheckCircle2, Box, Layers, AlertOctagon
} from 'lucide-react';
import { CADService } from '../../bridge';

interface Point {
  x: number;
  y: number;
  z: number;
  id: number;
  dist: number;
}

const PolylinePreview: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [coords, setCoords] = useState<Point[]>([]);
  const [showNumbers, setShowNumbers] = useState(true);
  const [measureMode, setMeasureMode] = useState(false);
  const [showToolbar, setShowToolbar] = useState(false);
  const [syncStatus, setSyncStatus] = useState<'synced' | 'modified' | 'none'>('none');
  
  // Transform State
  const [scale, setScale] = useState(1.0);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [lastMouse, setLastMouse] = useState({ x: 0, y: 0 });
  
  // Measurement State
  const [measureStart, setMeasureStart] = useState<{ screen: {x:number, y:number}, world: {x:number, y:number} } | null>(null);
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
  const [snapPoint, setSnapPoint] = useState<Point | null>(null);

  // Stats
  const totalLength = useMemo(() => {
    if (coords.length < 2) return 0;
    return coords[coords.length - 1].dist;
  }, [coords]);

  const fetchData = async () => {
    const data = await CADService.selectPolyline();
    if (!data.error) {
      setCoords(data);
      setSyncStatus('synced');
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // Surveillance de modification de la polyligne (Polling)
  useEffect(() => {
    let interval: ReturnType<typeof setInterval>;
    if (syncStatus === 'synced' && coords.length > 0) {
      interval = setInterval(async () => {
        const isModified = await CADService.checkPolylineModified();
        if (isModified) {
          setSyncStatus('modified');
        }
      }, 4000);
    }
    return () => { if (interval) clearInterval(interval); };
  }, [syncStatus, coords]);

  const worldToScreen = (wx: number, wy: number) => {
    const cw = canvasRef.current?.width || 800;
    const ch = canvasRef.current?.height || 600;
    
    if (coords.length === 0) return { x: cw/2, y: ch/2 };
    
    const minX = Math.min(...coords.map(p => p.x));
    const maxX = Math.max(...coords.map(p => p.x));
    const minY = Math.min(...coords.map(p => p.y));
    const maxY = Math.max(...coords.map(p => p.y));
    
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    
    const baseScale = Math.min(
      (cw - 200) / (maxX - minX || 1),
      (ch - 200) / (maxY - minY || 1)
    );

    const finalScale = baseScale * scale;
    
    return {
      x: (cw / 2) + (wx - centerX) * finalScale + offset.x,
      y: (ch / 2) - (wy - centerY) * finalScale + offset.y
    };
  };

  const screenToWorld = (sx: number, sy: number) => {
    const cw = canvasRef.current?.width || 800;
    const ch = canvasRef.current?.height || 600;
    
    if (coords.length === 0) return { x: 0, y: 0 };
    
    const minX = Math.min(...coords.map(p => p.x));
    const maxX = Math.max(...coords.map(p => p.x));
    const minY = Math.min(...coords.map(p => p.y));
    const maxY = Math.max(...coords.map(p => p.y));
    
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    
    const baseScale = Math.min(
      (cw - 200) / (maxX - minX || 1),
      (ch - 200) / (maxY - minY || 1)
    );
    const finalScale = baseScale * scale;

    return {
      x: centerX + (sx - offset.x - cw / 2) / finalScale,
      y: centerY - (sy - offset.y - ch / 2) / finalScale
    };
  };

  const draw = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1;
    const step = 50 * scale;
    for(let x = offset.x % step; x < canvas.width; x += step) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height); ctx.stroke();
    }
    for(let y = offset.y % step; y < canvas.height; y += step) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke();
    }

    const ucsX = 60, ucsY = canvas.height - 180;
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ef4444';
    ctx.beginPath(); ctx.moveTo(ucsX, ucsY); ctx.lineTo(ucsX + 30, ucsY); ctx.stroke();
    ctx.fillStyle = '#ef4444'; ctx.fillText('X', ucsX + 35, ucsY + 5);
    ctx.strokeStyle = '#22c55e';
    ctx.beginPath(); ctx.moveTo(ucsX, ucsY); ctx.lineTo(ucsX, ucsY - 30); ctx.stroke();
    ctx.fillStyle = '#22c55e'; ctx.fillText('Y', ucsX - 5, ucsY - 40);

    if (coords.length < 1) return;

    ctx.shadowBlur = 10;
    ctx.shadowColor = '#10b981';
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.beginPath();
    coords.forEach((p, i) => {
      const s = worldToScreen(p.x, p.y);
      if (i === 0) ctx.moveTo(s.x, s.y);
      else ctx.lineTo(s.x, s.y);
    });
    ctx.stroke();
    ctx.shadowBlur = 0;

    coords.forEach((p, i) => {
      const s = worldToScreen(p.x, p.y);
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2;
      const r = 5;
      ctx.beginPath(); ctx.moveTo(s.x-r, s.y-r); ctx.lineTo(s.x+r, s.y+r); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(s.x-r, s.y+r); ctx.lineTo(s.x+r, s.y-r); ctx.stroke();

      if (showNumbers) {
        ctx.fillStyle = 'white';
        ctx.font = 'bold 10px Inter';
        ctx.fillText(`${i + 1}`, s.x + 10, s.y - 10);
      }
    });

    if (measureMode) {
      if (snapPoint) {
        const s = worldToScreen(snapPoint.x, snapPoint.y);
        ctx.strokeStyle = '#22c55e';
        ctx.lineWidth = 2;
        ctx.strokeRect(s.x - 8, s.y - 8, 16, 16);
      }

      if (measureStart) {
        const target = snapPoint ? worldToScreen(snapPoint.x, snapPoint.y) : mousePos;
        ctx.setLineDash([5, 5]);
        ctx.strokeStyle = '#10b981';
        ctx.beginPath(); ctx.moveTo(measureStart.screen.x, measureStart.screen.y); ctx.lineTo(target.x, target.y); ctx.stroke();
        ctx.setLineDash([]);

        const worldTarget = snapPoint ? {x: snapPoint.x, y: snapPoint.y} : screenToWorld(mousePos.x, mousePos.y);
        const d = Math.sqrt(Math.pow(worldTarget.x - measureStart.world.x, 2) + Math.pow(worldTarget.y - measureStart.world.y, 2));
        
        const midX = (measureStart.screen.x + target.x) / 2;
        const midY = (measureStart.screen.y + target.y) / 2;
        
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(midX - 30, midY - 10, 60, 20);
        ctx.strokeStyle = '#10b981';
        ctx.strokeRect(midX - 30, midY - 10, 60, 20);
        ctx.fillStyle = '#10b981';
        ctx.font = 'bold 10px JetBrains Mono';
        ctx.textAlign = 'center';
        ctx.fillText(d.toFixed(3), midX, midY + 4);
      }
    }
  };

  useEffect(() => {
    const handleResize = () => {
      if (canvasRef.current) {
        canvasRef.current.width = canvasRef.current.parentElement?.clientWidth || 800;
        canvasRef.current.height = canvasRef.current.parentElement?.clientHeight || 600;
        draw();
      }
    };
    window.addEventListener('resize', handleResize);
    handleResize();
    return () => window.removeEventListener('resize', handleResize);
  }, [coords, scale, offset, showNumbers, measureMode, measureStart, snapPoint, mousePos]);

  const handleMouseDown = (e: React.MouseEvent) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (measureMode) {
      const world = screenToWorld(x, y);
      const targetWorld = snapPoint ? {x: snapPoint.x, y: snapPoint.y} : world;
      const targetScreen = snapPoint ? worldToScreen(snapPoint.x, snapPoint.y) : {x, y};

      if (!measureStart) {
        setMeasureStart({ screen: targetScreen, world: targetWorld });
      } else {
        setMeasureStart(null);
      }
    } else {
      setIsPanning(true);
      setLastMouse({ x: e.clientX, y: e.clientY });
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    setMousePos({ x, y });

    if (isPanning) {
      setOffset(prev => ({
        x: prev.x + (e.clientX - lastMouse.x),
        y: prev.y + (e.clientY - lastMouse.y)
      }));
      setLastMouse({ x: e.clientX, y: e.clientY });
    }

    let closest: Point | null = null;
    let minDist = 20;
    coords.forEach(p => {
      const s = worldToScreen(p.x, p.y);
      const d = Math.sqrt(Math.pow(s.x - x, 2) + Math.pow(s.y - y, 2));
      if (d < minDist) {
        minDist = d;
        closest = p;
      }
    });
    setSnapPoint(closest);
  };

  const handleMouseUp = () => setIsPanning(false);

  const handleWheel = (e: React.WheelEvent) => {
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    setScale(prev => Math.max(0.1, Math.min(prev * factor, 20)));
  };

  const resetView = () => {
    setScale(1.0);
    setOffset({ x: 0, y: 0 });
  };

  const handleSync = async () => {
    await fetchData();
  };

  return (
    <div className="relative w-full h-[calc(100vh-160px)] bg-slate-950 overflow-hidden cursor-crosshair group/canvas">
      
      <div className={`absolute top-6 left-1/2 -translate-x-1/2 flex items-center gap-1 p-1.5 bg-slate-900/80 backdrop-blur-xl border border-slate-800 rounded-2xl shadow-2xl transition-all duration-500 z-30 ${showToolbar ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-4 pointer-events-none'}`}>
        <div className="px-2 text-slate-500"><GripVertical size={16} /></div>
        <button className="p-2.5 text-slate-400 hover:text-emerald-400 hover:bg-emerald-400/10 rounded-xl transition-all"><Minus size={18} /></button>
        <button className="p-2.5 text-slate-400 hover:text-emerald-400 hover:bg-emerald-400/10 rounded-xl transition-all"><Circle size={18} /></button>
        <button className="p-2.5 text-slate-400 hover:text-emerald-400 hover:bg-emerald-400/10 rounded-xl transition-all"><Square size={18} /></button>
        <button className="p-2.5 text-slate-400 hover:text-emerald-400 hover:bg-emerald-400/10 rounded-xl transition-all"><MousePointer2 size={18} /></button>
        <div className="w-[1px] h-6 bg-slate-800 mx-1" />
        <button onClick={() => setShowToolbar(false)} className="p-2.5 text-red-400 hover:bg-red-400/10 rounded-xl transition-all"><Trash2 size={18} /></button>
      </div>

      <canvas 
        ref={canvasRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onWheel={handleWheel}
        className="w-full h-full"
      />

      <div className="absolute top-6 left-6 flex items-center gap-3 p-3 pl-4 bg-slate-900/80 backdrop-blur-xl border border-slate-800 rounded-2xl shadow-2xl z-20">
        <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
        <div className="flex flex-col">
          <span className="text-[10px] font-black text-slate-100 tracking-widest uppercase">Polyline.Engine</span>
          <span className="text-[9px] font-mono text-emerald-400 uppercase tracking-tighter">
            {coords.length > 0 ? `Active: ${coords.length} pts | Closed: No` : 'No Data Loaded'}
          </span>
        </div>
      </div>

      <div className="absolute top-6 left-1/2 -translate-x-1/2 z-20">
        <button 
          onClick={() => setShowToolbar(!showToolbar)}
          className={`px-6 py-2 rounded-2xl text-[10px] font-black transition-all border shadow-2xl ${showToolbar ? 'bg-emerald-500 text-slate-950 border-emerald-400' : 'bg-slate-900/80 backdrop-blur-xl text-slate-100 border-slate-800 hover:border-emerald-500/50'}`}
        >
          {showToolbar ? 'CLOSE TOOLBAR' : 'DRAWING TOOLBAR'}
        </button>
      </div>

      <div className="absolute top-6 right-6 w-56 p-5 bg-slate-900/80 backdrop-blur-xl border border-slate-800 rounded-3xl shadow-2xl z-20 flex flex-col gap-5">
        <div className="flex items-center justify-between border-b border-slate-800/50 pb-3">
           <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">View Params</span>
           <Layers size={14} className="text-slate-600" />
        </div>
        
        <div className="flex items-center justify-between group">
          <span className="text-[11px] font-bold text-slate-400 group-hover:text-slate-200 transition-colors">Show Numbers</span>
          <button 
            onClick={() => setShowNumbers(!showNumbers)}
            className={`w-10 h-5 rounded-full relative transition-all ${showNumbers ? 'bg-emerald-500' : 'bg-slate-800'}`}
          >
            <div className={`absolute top-1 w-3 h-3 bg-white rounded-full transition-all ${showNumbers ? 'right-1' : 'left-1'}`} />
          </button>
        </div>

        <button 
          onClick={() => setMeasureMode(!measureMode)}
          className={`w-full py-2.5 rounded-xl text-[10px] font-black transition-all flex items-center justify-center gap-2 border ${measureMode ? 'bg-emerald-500 text-slate-950 border-emerald-400' : 'bg-slate-950 text-slate-400 border-slate-800 hover:border-emerald-500/50 hover:text-slate-200'}`}
        >
          <Ruler size={14} />
          {measureMode ? 'STOP MEASURE' : 'MEASURE TOOL'}
        </button>
      </div>

      <div className="absolute bottom-28 left-6 p-1 bg-slate-900/80 backdrop-blur-xl border border-slate-800 rounded-2xl shadow-2xl z-20 flex divide-x divide-slate-800">
        <div className="px-5 py-3 flex flex-col items-center">
          <span className="text-[8px] font-black text-slate-500 uppercase mb-1">Elements</span>
          <span className="text-sm font-black text-slate-100 mono">{coords.length.toString().padStart(2, '0')}</span>
        </div>
        <div className="px-5 py-3 flex flex-col items-center">
          <span className="text-[8px] font-black text-slate-500 uppercase mb-1">Total Length</span>
          <span className="text-sm font-black text-emerald-400 mono">{totalLength.toFixed(2)}</span>
        </div>
        <div className="px-5 py-3 flex flex-col items-center">
          <span className="text-[8px] font-black text-slate-500 uppercase mb-1">Profile</span>
          <span className="text-[10px] font-black text-amber-500 tracking-tighter uppercase">DYNAMIC_P01</span>
        </div>
      </div>

      <div className="absolute bottom-28 right-6 flex flex-col gap-2 z-20">
        <button onClick={() => setScale(prev => prev * 1.2)} className="p-3 bg-slate-900/80 backdrop-blur-xl border border-slate-800 rounded-xl text-slate-400 hover:text-emerald-400 hover:border-emerald-500 transition-all shadow-xl"><ZoomIn size={18} /></button>
        <button onClick={() => setScale(prev => prev * 0.8)} className="p-3 bg-slate-900/80 backdrop-blur-xl border border-slate-800 rounded-xl text-slate-400 hover:text-emerald-400 hover:border-emerald-500 transition-all shadow-xl"><ZoomOut size={18} /></button>
        <button onClick={resetView} className="p-3 bg-slate-900/80 backdrop-blur-xl border border-slate-800 rounded-xl text-slate-400 hover:text-emerald-400 hover:border-emerald-500 transition-all shadow-xl"><Maximize2 size={18} /></button>
      </div>

      <div className="absolute bottom-0 left-0 w-full p-6 bg-slate-950 border-t border-slate-900 flex items-center justify-between gap-6 z-40">
        <button className="p-4 bg-slate-900 border border-slate-800 rounded-2xl text-slate-500 hover:text-red-400 hover:border-red-500/50 transition-all">
          <Trash2 size={24} />
        </button>

        <div className="flex-1 flex gap-3 h-14">
          <button className="flex-1 bg-slate-900 border border-slate-800 text-slate-400 rounded-2xl font-black text-xs tracking-widest hover:bg-slate-800 transition-all">
            BATCH APPLY
          </button>
          <button 
            onClick={handleSync} 
            className={`flex-[2] rounded-2xl font-black text-sm tracking-widest transition-all shadow-lg flex items-center justify-center gap-3 active:scale-95 border ${
              syncStatus === 'modified' 
                ? 'bg-red-600 border-red-500 text-white animate-pulse shadow-[0_0_30px_rgba(220,38,38,0.5)]' 
                : 'bg-emerald-500 border-emerald-400 text-slate-950 shadow-emerald-500/20 hover:bg-emerald-400'
            }`}
          >
             {syncStatus === 'modified' ? <AlertOctagon size={20} /> : <RefreshCw size={18} className={syncStatus === 'none' ? 'animate-spin' : ''} />}
             {syncStatus === 'modified' ? 'RE-SYNC REQUIRED (MODIFIED)' : syncStatus === 'synced' ? 'SYNCED WITH AUTOCAD' : 'SYNC WITH AUTOCAD ▶'}
          </button>
        </div>
      </div>

      {snapPoint && (
        <div 
          className="absolute bg-emerald-500 text-slate-950 px-2 py-1 rounded text-[10px] font-black z-50 pointer-events-none shadow-lg"
          style={{ 
            left: worldToScreen(snapPoint.x, snapPoint.y).x + 15, 
            top: worldToScreen(snapPoint.x, snapPoint.y).y - 15 
          }}
        >
          ENDPOINT
        </div>
      )}

    </div>
  );
};

export default PolylinePreview;
