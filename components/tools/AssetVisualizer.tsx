import { getErrorMessage } from '../../utils/errors';
import React, { useRef, useEffect, useState, useMemo } from 'react';
import {
  Rotate3D, ZoomIn, ZoomOut,
  RefreshCw, Layers, Play, Pause, AlertCircle
} from 'lucide-react';
import { CADService } from '../../bridge';
import { normalizeAssetGeometry } from '../../utils/assetGeometry';

interface Point3D {
  x: number;
  y: number;
  z: number;
}

interface AssetVisualizerProps {
  assetId: string;
  filePath?: string;
  autoRotateInit?: boolean;
  isDarkMode: boolean;
}

const AssetVisualizer: React.FC<AssetVisualizerProps> = ({
  assetId,
  filePath,
  autoRotateInit = false,
  isDarkMode,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [geometry, setGeometry] = useState<{ points: Point3D[]; edges: number[][]; states: string[] } | null>(null);
  const [selectedState, setSelectedState] = useState('Standard');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Interaction State
  const [rotation, setRotation] = useState({ x: 0.5, y: 0.5 });
  const [zoom, setZoom] = useState(1.0);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [lastMouse, setLastMouse] = useState({ x: 0, y: 0 });
  const [autoRotate, setAutoRotate] = useState(autoRotateInit);

  useEffect(() => {
    let alive = true;
    const loadGeometry = async () => {
      setLoading(true);
      setError(null);
      setGeometry(null);
      try {
        const data = await CADService.getAssetGeometry(assetId, filePath);
        if (!alive) return;
        const normalizedGeometry = normalizeAssetGeometry(data);
        setGeometry(normalizedGeometry);
        if (normalizedGeometry?.states.length) {
          setSelectedState(normalizedGeometry.states[0]);
        } else {
          setSelectedState('Standard');
        }
      } catch (e) {
        if (!alive) return;
        const msg = getErrorMessage(e);
        setError(msg || "Impossible de lire la géométrie CAO.");
      } finally {
        if (alive) setLoading(false);
      }
    };
    loadGeometry();
    return () => {
      alive = false;
    };
  }, [assetId, filePath]);

  // Normalize geometry coordinates to a centered [-65, +65] box so any CAD coordinate system fits cleanly.
  const normalizedPoints = useMemo(() => {
    if (!geometry || !geometry.points || geometry.points.length === 0) return [];
    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;
    for (const p of geometry.points) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const cz = (minZ + maxZ) / 2;
    const span = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 1e-6);
    const factor = 120 / span;
    return geometry.points.map((p) => ({
      x: (p.x - cx) * factor,
      y: (p.y - cy) * factor,
      z: (p.z - cz) * factor,
    }));
  }, [geometry]);

  // Auto-rotation effect
  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | undefined;
    if (autoRotate && !isDragging && geometry) {
      interval = setInterval(() => {
        setRotation((prev) => ({ ...prev, y: prev.y + 0.01 }));
      }, 16);
    }
    return () => {
      if (interval !== undefined) clearInterval(interval);
    };
  }, [autoRotate, isDragging, geometry]);

  const project = (p: Point3D, width: number, height: number) => {
    const radX = rotation.x;
    const radY = rotation.y;

    // Rotate around Y
    const x = p.x * Math.cos(radY) - p.z * Math.sin(radY);
    let z = p.x * Math.sin(radY) + p.z * Math.cos(radY);

    // Rotate around X
    const y = p.y * Math.cos(radX) - z * Math.sin(radX);
    z = p.y * Math.sin(radX) + z * Math.cos(radX);

    const perspective = 400;
    const fov = perspective / Math.max(40, perspective + z);
    const scale = ((zoom * Math.min(width, height)) / 180) * fov;

    return {
      x: width / 2 + x * scale + pan.x,
      y: height / 2 - y * scale + pan.y,
      z,
    };
  };

  const draw = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!geometry || normalizedPoints.length === 0) return;

    // Reference grid
    ctx.strokeStyle = isDarkMode ? '#0f172a' : '#d5dde3';
    ctx.lineWidth = 0.5;
    const gridSize = 120;
    const step = 30;
    for (let i = -gridSize; i <= gridSize; i += step) {
      const p1 = project({ x: i, y: 0, z: -gridSize }, canvas.width, canvas.height);
      const p2 = project({ x: i, y: 0, z: gridSize }, canvas.width, canvas.height);
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
      const p3 = project({ x: -gridSize, y: 0, z: i }, canvas.width, canvas.height);
      const p4 = project({ x: gridSize, y: 0, z: i }, canvas.width, canvas.height);
      ctx.beginPath(); ctx.moveTo(p3.x, p3.y); ctx.lineTo(p4.x, p4.y); ctx.stroke();
    }

    // Axes
    const origin = project({ x: 0, y: 0, z: 0 }, canvas.width, canvas.height);
    const ax = project({ x: 20, y: 0, z: 0 }, canvas.width, canvas.height);
    const ay = project({ x: 0, y: 20, z: 0 }, canvas.width, canvas.height);
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#ef4444'; ctx.beginPath(); ctx.moveTo(origin.x, origin.y); ctx.lineTo(ax.x, ax.y); ctx.stroke();
    ctx.strokeStyle = '#22c55e'; ctx.beginPath(); ctx.moveTo(origin.x, origin.y); ctx.lineTo(ay.x, ay.y); ctx.stroke();

    // Draw Edges
    ctx.strokeStyle = selectedState === 'Standard' ? '#10b981' : '#3b82f6';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    geometry.edges.forEach((edge) => {
      const a = normalizedPoints[edge[0]];
      const b = normalizedPoints[edge[1]];
      if (!a || !b) return;
      const p1 = project(a, canvas.width, canvas.height);
      const p2 = project(b, canvas.width, canvas.height);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
    });

    // Draw Points
    ctx.fillStyle = isDarkMode ? '#ffffff' : '#0f172a';
    normalizedPoints.forEach((p) => {
      const s = project(p, canvas.width, canvas.height);
      ctx.beginPath();
      ctx.arc(s.x, s.y, 1.4, 0, Math.PI * 2);
      ctx.fill();
    });
  };

  useEffect(() => {
    const frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [geometry, normalizedPoints, rotation, zoom, pan, selectedState, isDarkMode]);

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
      setPan((prev) => ({ x: prev.x + dx, y: prev.y + dy }));
    } else {
      setRotation((prev) => ({
        x: prev.x + dy * 0.01,
        y: prev.y + dx * 0.01,
      }));
    }
    setLastMouse({ x: e.clientX, y: e.clientY });
  };

  const handleMouseUp = () => setIsDragging(false);

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 1.1 : 0.9;
    setZoom((prev) => Math.max(0.1, Math.min(prev * delta, 20)));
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
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-white/75 dark:bg-slate-950/75 backdrop-blur-sm z-10">
          <RefreshCw size={24} className="text-emerald-500 animate-spin" />
          <span className="text-[9px] font-black uppercase tracking-widest text-slate-500">Lecture géométrie DWG/DXF...</span>
        </div>
      )}

      {!loading && error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-5 text-center bg-slate-950/90 z-10">
          <AlertCircle size={24} className="text-amber-500 shrink-0" />
          <span className="text-[10px] font-black uppercase tracking-wider text-slate-200">Aperçu 3D indisponible</span>
          <p className="text-[9px] text-slate-400 leading-relaxed max-w-[230px] break-words">{error}</p>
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
          <button onClick={() => setZoom((z) => z * 1.2)} className="p-2 text-slate-500 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-all"><ZoomIn size={14} /></button>
          <button onClick={() => setZoom((z) => z * 0.8)} className="p-2 text-slate-500 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-all"><ZoomOut size={14} /></button>
        </div>
        <button onClick={() => { setRotation({ x: 0.5, y: 0.5 }); setPan({ x: 0, y: 0 }); setZoom(1); }} className="p-2 bg-white/90 dark:bg-slate-900/80 backdrop-blur-md border border-slate-200 dark:border-slate-800 rounded-xl text-slate-500 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-all shadow-xl"><RefreshCw size={14} /></button>
      </div>

      {/* Sub-blocks / Visibility States */}
      {geometry && geometry.states.length > 1 && (
        <div className="absolute bottom-4 left-4">
          <div className="flex items-center gap-2 px-3 py-1.5 bg-white/95 dark:bg-slate-900/90 backdrop-blur-md border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl">
            <Layers size={12} className="text-blue-400" />
            <select
              value={selectedState}
              onChange={(e) => setSelectedState(e.target.value)}
              className="bg-transparent text-[9px] font-black text-slate-800 dark:text-slate-200 uppercase outline-none cursor-pointer"
            >
              {geometry.states.map((s) => <option key={s} value={s} className="bg-white dark:bg-slate-900">{s}</option>)}
            </select>
          </div>
        </div>
      )}
    </div>
  );
};

export default AssetVisualizer;
