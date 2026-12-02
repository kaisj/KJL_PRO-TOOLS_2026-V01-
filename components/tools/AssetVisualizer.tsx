import React, { useRef, useEffect, useState } from 'react';
import { 
  Rotate3D, Maximize2, ZoomIn, ZoomOut, 
  Move, RefreshCw, ChevronDown, Layers, Play, Pause
} from 'lucide-react';
import { CADService } from '../../bridge';

interface Point3D {
  x: number;
  y: number;
  z: number;
}

interface AssetVisualizerProps {
  assetId: string;
  autoRotateInit?: boolean;
  isDarkMode: boolean;
}

const AssetVisualizer: React.FC<AssetVisualizerProps> = ({ assetId, autoRotateInit = false, isDarkMode }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [geometry, setGeometry] = useState<{points: Point3D[], edges: number[][], states: string[]} | null>(null);
  const [selectedState, setSelectedState] = useState('Standard');
  const [loading, setLoading] = useState(false);
  
  // Interaction State
  const [rotation, setRotation] = useState({ x: 0.5, y: 0.5 });
  const [zoom, setZoom] = useState(1.0);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [lastMouse, setLastMouse] = useState({ x: 0, y: 0 });
  const [autoRotate, setAutoRotate] = useState(autoRotateInit);

  useEffect(() => {
    const loadGeometry = async () => {
      setLoading(true);
      try {
        const data = await CADService.getAssetGeometry(assetId);
        setGeometry(data);
        if (data.states && data.states.length > 0) setSelectedState(data.states[0]);
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    };
    loadGeometry();
  }, [assetId]);

  // Auto-rotation effect
  useEffect(() => {
    let interval: any;
    if (autoRotate && !isDragging) {
      interval = setInterval(() => {
        setRotation(prev => ({ ...prev, y: prev.y + 0.01 }));
      }, 16);
    }
    return () => clearInterval(interval);
  }, [autoRotate, isDragging]);

  const project = (p: Point3D, width: number, height: number) => {
    const radX = rotation.x;
    const radY = rotation.y;

    // Rotate around Y
    let x = p.x * Math.cos(radY) - p.z * Math.sin(radY);
    let z = p.x * Math.sin(radY) + p.z * Math.cos(radY);
    
    // Rotate around X
    let y = p.y * Math.cos(radX) - z * Math.sin(radX);
    z = p.y * Math.sin(radX) + z * Math.cos(radX);

    const perspective = 400;
    const fov = perspective / (perspective + z);
    const scale = (zoom * Math.min(width, height)) / 150 * fov;

    return {
      x: width / 2 + x * scale + pan.x,
      y: height / 2 - y * scale + pan.y,
      z: z // used for depth sorting if we had faces
    };
  };

  const draw = () => {
    const canvas = canvasRef.current;
    if (!canvas || !geometry) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    // Reference grid
    ctx.strokeStyle = isDarkMode ? '#0f172a' : '#d5dde3';
    ctx.lineWidth = 0.5;
    const gridSize = 120;
    const step = 30;
    for(let i = -gridSize; i <= gridSize; i += step) {
       const p1 = project({x: i, y: 0, z: -gridSize}, canvas.width, canvas.height);
       const p2 = project({x: i, y: 0, z: gridSize}, canvas.width, canvas.height);
       ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
       const p3 = project({x: -gridSize, y: 0, z: i}, canvas.width, canvas.height);
       const p4 = project({x: gridSize, y: 0, z: i}, canvas.width, canvas.height);
       ctx.beginPath(); ctx.moveTo(p3.x, p3.y); ctx.lineTo(p4.x, p4.y); ctx.stroke();
    }

    // Axes
    const origin = project({x:0, y:0, z:0}, canvas.width, canvas.height);
    const ax = project({x:20, y:0, z:0}, canvas.width, canvas.height);
    const ay = project({x:0, y:20, z:0}, canvas.width, canvas.height);
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#ef4444'; ctx.beginPath(); ctx.moveTo(origin.x, origin.y); ctx.lineTo(ax.x, ax.y); ctx.stroke();
    ctx.strokeStyle = '#22c55e'; ctx.beginPath(); ctx.moveTo(origin.x, origin.y); ctx.lineTo(ay.x, ay.y); ctx.stroke();

    // Draw Edges
    ctx.strokeStyle = selectedState === 'Standard' ? '#10b981' : '#3b82f6';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const pts = geometry.points;

    geometry.edges.forEach(edge => {
      const p1 = project(pts[edge[0]], canvas.width, canvas.height);
      const p2 = project(pts[edge[1]], canvas.width, canvas.height);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
    });

    // Draw Points
    ctx.fillStyle = isDarkMode ? '#ffffff' : '#0f172a';
    pts.forEach(p => {
        const s = project(p, canvas.width, canvas.height);
        ctx.beginPath();
        ctx.arc(s.x, s.y, 1.5, 0, Math.PI * 2);
        ctx.fill();
    });
  };

  useEffect(() => {
    const frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [geometry, rotation, zoom, pan, selectedState, isDarkMode]);

  const handleMouseDown = (e: React.MouseEvent) => {
    setIsDragging(true);
    setLastMouse({ x: e.clientX, y: e.clientY });
    setAutoRotate(false);
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging) return;
    const dx = e.clientX - lastMouse.x;
    const dy = e.clientY - lastMouse.y;

    if (e.shiftKey) {
        setPan(prev => ({ x: prev.x + dx, y: prev.y + dy }));
    } else {
        setRotation(prev => ({
            x: prev.x + dy * 0.01,
            y: prev.y + dx * 0.01
        }));
    }
    setLastMouse({ x: e.clientX, y: e.clientY });
  };

  const handleMouseUp = () => setIsDragging(false);

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 1.1 : 0.9;
    setZoom(prev => Math.max(0.1, Math.min(prev * delta, 20)));
  };

  return (
    <div className="relative w-full h-full bg-white dark:bg-slate-950 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden group/viz cursor-grab active:cursor-grabbing">
      <canvas 
        ref={canvasRef}
        width={600}
        height={400}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onWheel={handleWheel}
        className="w-full h-full block"
      />

      {loading && (
        <div className="absolute inset-0 flex items-center justify-center bg-white/70 dark:bg-slate-950/50 backdrop-blur-sm z-10">
           <RefreshCw size={24} className="text-emerald-500 animate-spin" />
        </div>
      )}

      {/* Overlays */}
      <div className="absolute top-4 left-4 flex flex-col gap-2">
         <div className="px-2 py-1 bg-white/90 dark:bg-slate-900/80 backdrop-blur-md rounded-lg border border-slate-200 dark:border-slate-800 flex items-center gap-2">
            <Rotate3D size={12} className="text-emerald-600 dark:text-emerald-400" />
            <span className="text-[8px] font-black text-slate-600 dark:text-slate-400 uppercase tracking-widest">3D Orbit Mode</span>
         </div>
      </div>

      <div className="absolute top-4 right-4 flex gap-2 opacity-0 group-hover/viz:opacity-100 transition-opacity">
        <button 
          onClick={() => setAutoRotate(!autoRotate)} 
          className={`p-2 rounded-xl border border-slate-200 dark:border-slate-800 transition-all ${autoRotate ? 'bg-emerald-500 text-slate-950' : 'bg-white/90 dark:bg-slate-900/80 text-slate-600 dark:text-slate-400'}`}
        >
          {autoRotate ? <Pause size={14} /> : <Play size={14} />}
        </button>
      </div>

      <div className="absolute bottom-4 right-4 flex items-center gap-2">
         <div className="flex bg-white/90 dark:bg-slate-900/80 backdrop-blur-md border border-slate-200 dark:border-slate-800 rounded-xl p-1">
            <button onClick={() => setZoom(z => z * 1.2)} className="p-2 text-slate-500 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-all"><ZoomIn size={14}/></button>
            <button onClick={() => setZoom(z => z * 0.8)} className="p-2 text-slate-500 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-all"><ZoomOut size={14}/></button>
         </div>
         <button onClick={() => {setRotation({x:0.5, y:0.5}); setPan({x:0, y:0}); setZoom(1);}} className="p-2 bg-white/90 dark:bg-slate-900/80 backdrop-blur-md border border-slate-200 dark:border-slate-800 rounded-xl text-slate-500 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-all shadow-xl"><RefreshCw size={14}/></button>
      </div>

      {/* Visibility States */}
      {geometry && geometry.states.length > 1 && (
        <div className="absolute bottom-4 left-4">
           <div className="flex items-center gap-2 px-3 py-1.5 bg-white/95 dark:bg-slate-900/90 backdrop-blur-md border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl">
              <Layers size={12} className="text-blue-400" />
              <select 
                value={selectedState} 
                onChange={(e) => setSelectedState(e.target.value)}
                className="bg-transparent text-[9px] font-black text-slate-800 dark:text-slate-200 uppercase outline-none cursor-pointer"
              >
                {geometry.states.map(s => <option key={s} value={s} className="bg-white dark:bg-slate-900">{s}</option>)}
              </select>
           </div>
        </div>
      )}
      
      <div className="absolute top-1/2 right-4 -translate-y-1/2 flex flex-col gap-1 opacity-0 group-hover/viz:opacity-40 transition-opacity pointer-events-none">
         <div className="px-1 py-4 bg-slate-200 dark:bg-slate-800 rounded-full border border-slate-300 dark:border-slate-700 flex flex-col items-center gap-2">
            <div className="w-1 h-1 rounded-full bg-slate-400 dark:bg-slate-500" />
            <div className="w-1 h-1 rounded-full bg-slate-400 dark:bg-slate-500" />
            <div className="w-1 h-1 rounded-full bg-slate-400 dark:bg-slate-500" />
         </div>
      </div>
    </div>
  );
};

export default AssetVisualizer;
