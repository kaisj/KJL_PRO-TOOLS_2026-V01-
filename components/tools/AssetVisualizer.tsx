import React, { useRef, useEffect, useState } from 'react';
import { 
  Rotate3D, Maximize2, ZoomIn, ZoomOut, 
  Move, RefreshCw, ChevronDown, Layers
} from 'lucide-react';
import { CADService } from '../../bridge';

interface Point3D {
  x: number;
  y: number;
  z: number;
}

interface AssetVisualizerProps {
  assetId: string;
}

const AssetVisualizer: React.FC<AssetVisualizerProps> = ({ assetId }) => {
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

  const project = (p: Point3D, width: number, height: number) => {
    // Basic 3D Projection (Orthographic with rotation)
    const radX = rotation.x;
    const radY = rotation.y;

    // Rotate around Y
    let x = p.x * Math.cos(radY) - p.z * Math.sin(radY);
    let z = p.x * Math.sin(radY) + p.z * Math.cos(radY);
    
    // Rotate around X
    let y = p.y * Math.cos(radX) - z * Math.sin(radX);
    z = p.y * Math.sin(radX) + z * Math.cos(radX);

    const scale = (zoom * Math.min(width, height)) / 150;

    return {
      x: width / 2 + x * scale + pan.x,
      y: height / 2 - y * scale + pan.y
    };
  };

  const draw = () => {
    const canvas = canvasRef.current;
    if (!canvas || !geometry) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    // Grid simulate
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1;
    for(let i = -100; i <= 100; i += 20) {
       const p1 = project({x: i, y: 0, z: -100}, canvas.width, canvas.height);
       const p2 = project({x: i, y: 0, z: 100}, canvas.width, canvas.height);
       ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
       const p3 = project({x: -100, y: 0, z: i}, canvas.width, canvas.height);
       const p4 = project({x: 100, y: 0, z: i}, canvas.width, canvas.height);
       ctx.beginPath(); ctx.moveTo(p3.x, p3.y); ctx.lineTo(p4.x, p4.y); ctx.stroke();
    }

    // Draw Edges
    ctx.strokeStyle = selectedState === 'Standard' ? '#10b981' : '#3b82f6';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Mock state variation
    const pts = geometry.points.map(p => {
        if (selectedState !== 'Standard') {
            return { x: p.x * 1.2, y: p.y, z: p.z * 0.8 };
        }
        return p;
    });

    geometry.edges.forEach(edge => {
      const p1 = project(pts[edge[0]], canvas.width, canvas.height);
      const p2 = project(pts[edge[1]], canvas.width, canvas.height);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
    });

    // Draw Points
    ctx.fillStyle = '#ffffff';
    pts.forEach(p => {
        const s = project(p, canvas.width, canvas.height);
        ctx.beginPath();
        ctx.arc(s.x, s.y, 2, 0, Math.PI * 2);
        ctx.fill();
    });
  };

  useEffect(() => {
    const frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [geometry, rotation, zoom, pan, selectedState]);

  const handleMouseDown = (e: React.MouseEvent) => {
    setIsDragging(true);
    setLastMouse({ x: e.clientX, y: e.clientY });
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
    const delta = e.deltaY < 0 ? 1.1 : 0.9;
    setZoom(prev => Math.max(0.2, Math.min(prev * delta, 10)));
  };

  return (
    <div className="relative w-full aspect-video bg-slate-950 rounded-2xl border border-slate-800 overflow-hidden group/viz cursor-grab active:cursor-grabbing">
      <canvas 
        ref={canvasRef}
        width={400}
        height={225}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onWheel={handleWheel}
        className="w-full h-full"
      />

      {loading && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950/50 backdrop-blur-sm z-10">
           <RefreshCw size={24} className="text-emerald-500 animate-spin" />
        </div>
      )}

      {/* Overlay Controls */}
      <div className="absolute top-4 left-4 flex flex-col gap-2 opacity-0 group-hover/viz:opacity-100 transition-opacity">
         <div className="px-2 py-1 bg-slate-900/80 backdrop-blur-md rounded-lg border border-slate-800 flex items-center gap-2">
            <Rotate3D size={12} className="text-emerald-400" />
            <span className="text-[8px] font-black text-slate-400 uppercase tracking-widest">3D Orbit Active</span>
         </div>
      </div>

      <div className="absolute bottom-4 right-4 flex items-center gap-2">
         <button onClick={() => setZoom(z => z * 1.2)} className="p-2 bg-slate-900/80 backdrop-blur-md border border-slate-800 rounded-xl text-slate-400 hover:text-emerald-400 transition-all shadow-xl"><ZoomIn size={14}/></button>
         <button onClick={() => setZoom(z => z * 0.8)} className="p-2 bg-slate-900/80 backdrop-blur-md border border-slate-800 rounded-xl text-slate-400 hover:text-emerald-400 transition-all shadow-xl"><ZoomOut size={14}/></button>
         <button onClick={() => {setRotation({x:0.5, y:0.5}); setPan({x:0, y:0}); setZoom(1);}} className="p-2 bg-slate-900/80 backdrop-blur-md border border-slate-800 rounded-xl text-slate-400 hover:text-emerald-400 transition-all shadow-xl"><RefreshCw size={14}/></button>
      </div>

      {/* Visibility States Dropdown */}
      {geometry && geometry.states.length > 1 && (
        <div className="absolute bottom-4 left-4">
           <div className="relative">
              <div className="flex items-center gap-2 px-3 py-2 bg-slate-900/90 backdrop-blur-md border border-slate-800 rounded-xl shadow-2xl">
                 <Layers size={14} className="text-blue-400" />
                 <select 
                    value={selectedState} 
                    onChange={(e) => setSelectedState(e.target.value)}
                    className="bg-transparent text-[10px] font-black text-slate-200 uppercase outline-none cursor-pointer"
                 >
                    {geometry.states.map(s => <option key={s} value={s} className="bg-slate-900">{s}</option>)}
                 </select>
              </div>
           </div>
        </div>
      )}
      
      <div className="absolute top-4 right-4 text-[8px] font-black text-slate-600 bg-slate-950/40 px-2 py-1 rounded border border-slate-800/50 uppercase">
         L-CLICK: ORBIT | SHIFT+L: PAN | WHEEL: ZOOM
      </div>
    </div>
  );
};

export default AssetVisualizer;
