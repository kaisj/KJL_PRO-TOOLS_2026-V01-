import React, { useState, useMemo, useEffect, useRef } from 'react';
import { 
  MousePointer2, Plus, Download, Trash2, Settings2, Loader2, 
  Target, Layers, FileJson, Maximize, Type, AlignLeft, 
  Ruler, Layout, Box, Hash, Trash, CheckCircle2, ChevronDown,
  RefreshCw, FileSpreadsheet, AlertTriangle, Crosshair,
  AlertOctagon, Zap, Link, Unlink, GitMerge, Table
} from 'lucide-react';
import { CADService } from '../../bridge';
import { useToast } from '../ToastContext';

interface PolylineToolsProps {
  activeFile?: string;
  isActive?: boolean;
}

interface Point2D {
  x: number;
  y: number;
}

interface IntersectionResult {
  seg1: number;
  seg2: number;
  point: Point2D;
}

const getLineIntersection = (
  p1: Point2D, p2: Point2D, 
  p3: Point2D, p4: Point2D
): Point2D | null => {
  if (!p1 || !p2 || !p3 || !p4) return null;
  if (typeof p1.x !== 'number' || typeof p1.y !== 'number' ||
      typeof p2.x !== 'number' || typeof p2.y !== 'number' ||
      typeof p3.x !== 'number' || typeof p3.y !== 'number' ||
      typeof p4.x !== 'number' || typeof p4.y !== 'number') {
    return null;
  }
  const d = (p2.x - p1.x) * (p4.y - p3.y) - (p2.y - p1.y) * (p4.x - p3.x);
  if (Math.abs(d) < 1e-9) return null; // Parallel or collinear

  const u = ((p3.x - p1.x) * (p4.y - p3.y) - (p3.y - p1.y) * (p4.x - p3.x)) / d;
  const v = ((p3.x - p1.x) * (p2.y - p1.y) - (p3.y - p1.y) * (p2.x - p1.x)) / d;

  if (u >= 0 && u <= 1 && v >= 0 && v <= 1) {
    const intersectX = p1.x + u * (p2.x - p1.x);
    const intersectY = p1.y + u * (p2.y - p1.y);

    const checkNear = (pt: Point2D, x: number, y: number) => {
      return Math.hypot(pt.x - x, pt.y - y) < 1e-4;
    };

    const nearP1 = checkNear(p1, intersectX, intersectY);
    const nearP2 = checkNear(p2, intersectX, intersectY);
    const nearP3 = checkNear(p3, intersectX, intersectY);
    const nearP4 = checkNear(p4, intersectX, intersectY);

    if ((nearP1 || nearP2) && (nearP3 || nearP4)) {
      const shareEndpoint =
        Math.hypot(p1.x - p3.x, p1.y - p3.y) < 1e-4 ||
        Math.hypot(p1.x - p4.x, p1.y - p4.y) < 1e-4 ||
        Math.hypot(p2.x - p3.x, p2.y - p3.y) < 1e-4 ||
        Math.hypot(p2.x - p4.x, p2.y - p4.y) < 1e-4;
      if (shareEndpoint) {
        return null;
      }
    }

    return { x: intersectX, y: intersectY };
  }
  return null;
};

const PolylineTools: React.FC<PolylineToolsProps> = ({ activeFile = '', isActive = false }) => {
  const { addToast } = useToast();
  const [coords, setCoords] = useState<any[]>([]);
  const [isClosed, setIsClosed] = useState<boolean>(false);
  const [isScanning, setIsScanning] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [precision, setPrecision] = useState(3);
  const [syncStatus, setSyncStatus] = useState<'synced' | 'modified' | 'none'>('none');
  const [activeHandles, setActiveHandles] = useState<string[]>([]);
  const [activeType, setActiveType] = useState<'blocks' | 'texts' | 'mleaders' | 'dims' | null>(null);

  const cacheKeyPolyline = useMemo(() => `kjl_opt_polyline_${activeFile || 'default'}`, [activeFile]);

  // Real-time synchronization when tab becomes active
  useEffect(() => {
    if (isActive) {
      const saved = localStorage.getItem(cacheKeyPolyline);
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          setCoords(Array.isArray(parsed.coords) ? parsed.coords : []);
          setIsClosed(!!parsed.isClosed);
          setActiveHandles(Array.isArray(parsed.activeHandles) ? parsed.activeHandles : []);
          setActiveType(parsed.activeType || null);
          setSyncStatus(parsed.syncStatus || 'none');
        } catch (e) {
          console.error("Polyline cache parse error on activate", e);
        }
      }
    }
  }, [isActive, cacheKeyPolyline]);

  // Real-time self-intersection validation
  const intersections = useMemo<IntersectionResult[]>(() => {
    if (!coords || !Array.isArray(coords) || coords.length < 3) return [];
    const results: IntersectionResult[] = [];
    
    // Create segments list
    const segments: { p1: Point2D, p2: Point2D, index: number }[] = [];
    for (let i = 0; i < coords.length - 1; i++) {
      if (coords[i] && coords[i+1]) {
        segments.push({ p1: coords[i], p2: coords[i+1], index: i });
      }
    }
    if (isClosed && coords.length > 2 && coords[coords.length - 1] && coords[0]) {
      segments.push({ p1: coords[coords.length - 1], p2: coords[0], index: coords.length - 1 });
    }

    for (let i = 0; i < segments.length; i++) {
      for (let j = i + 2; j < segments.length; j++) {
        // Exclude adjacent segments in closed loop (0 and N-1 are adjacent)
         if (i === 0 && j === segments.length - 1) continue;
         
         const inter = getLineIntersection(segments[i].p1, segments[i].p2, segments[j].p1, segments[j].p2);
         if (inter) {
           results.push({
             seg1: segments[i].index,
             seg2: segments[j].index,
             point: inter
           });
         }
      }
    }
    return results;
  }, [coords, isClosed]);

  const intersectingNodeIndices = useMemo<Set<number>>(() => {
    const indices = new Set<number>();
    intersections.forEach(inter => {
      indices.add(inter.seg1);
      indices.add(inter.seg1 + 1);
      indices.add(inter.seg2);
      indices.add(inter.seg2 + 1);
    });
    return indices;
  }, [intersections]);

  useEffect(() => {
    const saved = localStorage.getItem(cacheKeyPolyline);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        setCoords(Array.isArray(parsed.coords) ? parsed.coords : []);
        setIsClosed(!!parsed.isClosed);
        setActiveHandles(Array.isArray(parsed.activeHandles) ? parsed.activeHandles : []);
        setActiveType(parsed.activeType || null);
        setSyncStatus(parsed.syncStatus || 'none');
      } catch (e) {
        console.error("Polyline cache parse error", e);
      }
    } else {
      // No cached geometry: start empty. Real coordinates come from AutoCAD
      // (select polyline) or from explicit user input.
      setCoords([]);
      setIsClosed(false);
      setActiveHandles([]);
      setActiveType(null);
      setSyncStatus('none');
    }
  }, [cacheKeyPolyline]);

  useEffect(() => {
    // Only save if there is an active file
    const dataToSave = {
      coords,
      isClosed,
      activeHandles,
      activeType,
      syncStatus
    };
    localStorage.setItem(cacheKeyPolyline, JSON.stringify(dataToSave));
  }, [coords, isClosed, activeHandles, activeType, syncStatus, cacheKeyPolyline]);

  const [blockName, setBlockName] = useState("PT");
  const [scannedBlocks, setScannedBlocks] = useState<string[]>([]);
  const [blockScale, setBlockScale] = useState(1.0);
  const [blockRotation, setBlockRotation] = useState(0.0);
  const [attrTag, setAttrTag] = useState("NUM");
  const [autoNumber, setAutoNumber] = useState(false);
  const [autoCreateBlock, setAutoCreateBlock] = useState(true);

  const [textHeight, setTextHeight] = useState(2.5);
  const [textLayer, setTextLayer] = useState("KJL_TEXTE");
  const [textRotation, setTextRotation] = useState(0.0);
  const [offsetX, setOffsetX] = useState(5.0);
  const [offsetY, setOffsetY] = useState(5.0);
  const [textAlignment, setTextAlignment] = useState("Center");

  const [mleaderScale, setMleaderScale] = useState(2.5);
  const [mleaderLayer, setMleaderLayer] = useState("KJL_LEADERS");
  const [mleaderRotation, setMleaderRotation] = useState(0.0);
  const [selectedMleaderStyle, setSelectedMleaderStyle] = useState("Standard");
  const [mleaderStyles, setMleaderStyles] = useState<string[]>([]);

  const [dimOffset, setDimOffset] = useState(2.0);
  const [selectedDimStyle, setSelectedDimStyle] = useState("Standard");
  const [dimStyles, setDimStyles] = useState<string[]>([]);
  const [isLiveModeEnabled, setIsLiveModeEnabled] = useState(true);

  const [importText, setImportText] = useState("");
  const [isImportOpen, setIsImportOpen] = useState(false);

  const handleCoordinateChange = (index: number, field: 'x' | 'y' | 'z', value: number) => {
    const updated = [...coords];
    if (updated[index]) {
      updated[index] = {
        ...updated[index],
        [field]: value
      };
      
      let totalDist = 0;
      const finalCoords = updated.map((p, i) => {
        if (i === 0) return { ...p, dist: 0 };
        const prev = updated[i - 1];
        const dx = p.x - prev.x;
        const dy = p.y - prev.y;
        const dz = (p.z || 0) - (prev.z || 0);
        totalDist += Math.sqrt(dx * dx + dy * dy + dz * dz);
        return { ...p, dist: totalDist };
      });
      setCoords(finalCoords);
    }
  };

  const handleAddPoint = () => {
    const lastPoint = coords[coords.length - 1] || { x: 0, y: 0, z: 0 };
    const newPoint = {
      id: coords.length + 1,
      x: lastPoint.x + 20,
      y: lastPoint.y + 20,
      z: 0,
      dist: 0
    };
    const newCoords = [...coords, newPoint];
    
    let totalDist = 0;
    const finalCoords = newCoords.map((p, i) => {
      if (i === 0) return { ...p, dist: 0 };
      const prev = newCoords[i - 1];
      const dx = p.x - prev.x;
      const dy = p.y - prev.y;
      const dz = (p.z || 0) - (prev.z || 0);
      totalDist += Math.sqrt(dx * dx + dy * dy + dz * dz);
      return { ...p, dist: totalDist };
    });
    setCoords(finalCoords);
    addToast("Point ajouté à la polyligne.", "success");
  };

  const handleDeletePoint = (index: number) => {
    const newCoords = coords.filter((_, i) => i !== index);
    let totalDist = 0;
    const finalCoords = newCoords.map((p, i) => {
      if (i === 0) return { ...p, id: i + 1, dist: 0 };
      const prev = newCoords[i - 1];
      const dx = p.x - prev.x;
      const dy = p.y - prev.y;
      const dz = (p.z || 0) - (prev.z || 0);
      totalDist += Math.sqrt(dx * dx + dy * dy + dz * dz);
      return { ...p, id: i + 1, dist: totalDist };
    });
    setCoords(finalCoords);
    addToast("Point supprimé de la polyligne.", "info");
  };

  const handleImportPoints = () => {
    if (!importText.trim()) return;
    try {
      const lines = importText.trim().split(/[\n;]/);
      const parsedPoints: any[] = [];
      lines.forEach((line) => {
        const cleaned = line.replace(/[()\[\]]/g, '').trim();
        if (!cleaned) return;
        const parts = cleaned.split(/[\s,]+/);
        if (parts.length >= 2) {
          const x = parseFloat(parts[0]);
          const y = parseFloat(parts[1]);
          const z = parts[2] ? parseFloat(parts[2]) : 0;
          if (!isNaN(x) && !isNaN(y)) {
            parsedPoints.push({ x, y, z });
          }
        }
      });
      if (parsedPoints.length === 0) {
        addToast("Aucun point valide trouvé. Format attendu: X, Y (ex: 120, 80)", "error");
        return;
      }
      
      let totalDist = 0;
      const finalCoords = parsedPoints.map((p, i) => {
        if (i === 0) return { ...p, id: i + 1, dist: 0 };
        const prev = parsedPoints[i - 1];
        const dx = p.x - prev.x;
        const dy = p.y - prev.y;
        const dz = (p.z || 0) - (prev.z || 0);
        totalDist += Math.sqrt(dx * dx + dy * dy + dz * dz);
        return { ...p, id: i + 1, dist: totalDist };
      });
      setCoords(finalCoords);
      setIsImportOpen(false);
      setImportText("");
      addToast(`${finalCoords.length} points importés avec succès !`, "success");
    } catch (err) {
      addToast("Erreur lors de l'importation.", "error");
    }
  };

  const refreshMLeaderStyles = async () => {
    try {
      const styles = await CADService.getStyles('mleaders');
      if (Array.isArray(styles) && styles.length > 0) {
        setMleaderStyles(styles);
      }
    } catch (e) {
      console.error("Error refreshing mleader styles:", e);
    }
  };

  const refreshDimStyles = async () => {
    try {
      const styles = await CADService.getStyles('dims');
      if (Array.isArray(styles) && styles.length > 0) {
        setDimStyles(styles);
      }
    } catch (e) {
      console.error("Error refreshing dimension styles:", e);
    }
  };

  const refreshScannedBlocks = async () => {
    try {
      const blocks = await CADService.getStyles('blocks');
      if (Array.isArray(blocks) && blocks.length > 0) {
        setScannedBlocks(blocks);
      }
    } catch (e) {
      console.error("Error refreshing scanned blocks:", e);
    }
  };

  // Synchronize AutoCAD blocks/styles in real-time when the tab becomes active
  useEffect(() => {
    if (isActive) {
      refreshScannedBlocks();
      refreshMLeaderStyles();
      refreshDimStyles();
    }
  }, [isActive]);

  useEffect(() => {
    if (isLiveModeEnabled && activeHandles.length > 0 && activeType) {
      const config = {
        blockName, blockScale, blockRotation, attrTag, autoNumber, autoCreateBlock,
        textHeight, textLayer, textRotation, offsetX, offsetY, textAlignment,
        mleaderScale, mleaderLayer, mleaderRotation, selectedMleaderStyle,
        dimOffset, selectedDimStyle,
        precision
      };
      const timer = setTimeout(() => {
        CADService.updateEntitiesLive(activeHandles, config);
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [blockName, blockScale, blockRotation, attrTag, autoNumber, autoCreateBlock, textHeight, textLayer, textRotation, offsetX, offsetY, textAlignment, mleaderScale, mleaderLayer, mleaderRotation, selectedMleaderStyle, dimOffset, selectedDimStyle, precision, activeHandles, activeType, isLiveModeEnabled]);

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
      if (data && !data.error) {
        const coordsList = Array.isArray(data) ? data : (data.coords || []);
        const closedStatus = Array.isArray(data) ? false : !!data.isClosed;
        setCoords(coordsList);
        setIsClosed(closedStatus);
        setSyncStatus('synced');
        addToast(`Polyligne sélectionnée avec succès (${coordsList.length} sommets d'insertion | ${closedStatus ? 'Fermée' : 'Ouverte'}).`, "success");
      } else {
        addToast(`Échec de sélection: ${data?.error || "Aucune donnee de polyligne reçue de l'appli AutoCAD"}`, "error");
      }
    } catch (e: any) {
      console.error(e);
      addToast(`Erreur réseau: impossible de communiquer avec AutoCAD. Vérifiez que la liaison Python s'exécute localement.`, "error");
    } finally {
      setIsScanning(false);
    }
  };

  const handleAction = async (type: 'blocks' | 'texts' | 'mleaders' | 'dims') => {
    if (coords.length === 0) {
      addToast("Sélectionnez d'abord une polyligne contenant des sommets.", "info");
      return;
    }
    setIsScanning(true);
    const config = {
      coords, blockName, blockScale, blockRotation, attrTag, autoNumber, autoCreateBlock,
      textHeight, textLayer, textRotation, offsetX, offsetY, textAlignment,
      mleaderScale, mleaderLayer, mleaderRotation, selectedMleaderStyle,
      dimOffset, selectedDimStyle
    };
    try {
      const res = await CADService.insertWithLiveLink(type, config);
      if (res && res.success) {
        setActiveHandles(res.handles || []);
        setActiveType(type);
        addToast(`Insertion des entités '${type}' effectuée (${(res.handles || []).length} créations).`, "success");
      } else {
        addToast(`Échec de l'insertion d'entité AutoCAD: ${res?.error || "La connexion AutoCAD est indisponible"}`, "error");
      }
    } catch (e: any) {
      console.error(e);
      addToast(`Erreur de transmission: ${e.message || "Impossible de joindre le pont AutoCAD"}`, "error");
    } finally {
      setIsScanning(false);
    }
  };

  const handleDeleteIndividual = async (type: string) => {
    if (!window.confirm(`Confirmer la suppression de toutes les entités de type '${type}' ?`)) return;
    setIsScanning(true);
    try {
      const res = await CADService.deleteObjects(type);
      if (res && res.success) {
        if (activeType === type) {
          setActiveHandles([]);
          setActiveType(null);
        }
        addToast(`Toutes les entités de type '${type}' rattachées ont été supprimées d'AutoCAD.`, "success");
      } else {
        addToast(`Échec de suppression d'entités: ${res?.error || "La connexion AutoCAD est indisponible"}`, "error");
      }
    } catch (e: any) {
      console.error(e);
      addToast(`Erreur réseau: ${e.message || e}`, "error");
    } finally {
      setIsScanning(false);
    }
  };

  const handleClearInterface = () => {
    setCoords([]);
    setSyncStatus('none');
    setActiveHandles([]);
    setActiveType(null);
  };

  const loadSelfIntersectingTemplate = () => {
    const butterfly = [
      { id: 1, x: 10.0, y: 10.0, z: 0.0, dist: 0.0 },
      { id: 2, x: 90.0, y: 90.0, z: 0.0, dist: 113.137 },
      { id: 3, x: 90.0, y: 10.0, z: 0.0, dist: 193.137 },
      { id: 4, x: 10.0, y: 90.0, z: 0.0, dist: 306.274 }
    ];
    setCoords(butterfly);
    setSyncStatus('none');
    addToast("Gabarit local chargé (géométrie saisie, non synchronisée avec AutoCAD).", "warning");
  };

  const svgBounds = useMemo(() => {
    const validCoords = (coords || []).filter(c => c && typeof c.x === 'number' && typeof c.y === 'number');
    if (validCoords.length === 0) return { viewBox: "0 0 100 100", strokeWidth: 1, textScale: 1, dotRadius: 2 };
    
    const xs = validCoords.map(c => c.x);
    const ys = validCoords.map(c => -c.y); // Invert Y coordinates so AutoCAD coordinate system matches screen space orientations
    
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    
    const dx = maxX - minX || 10;
    const dy = maxY - minY || 10;
    
    // 15% padding around geometry elements
    const padX = dx * 0.15 || 5;
    const padY = dy * 0.15 || 5;
    
    const scaleFactor = Math.max(dx, dy) || 100;
    const strokeWidth = Math.max(0.2, Math.min(6, scaleFactor * 0.008));
    const textScale = Math.max(1, Math.min(12, scaleFactor * 0.03));
    const dotRadius = Math.max(0.6, Math.min(8, scaleFactor * 0.015));
    
    return {
      viewBox: `${minX - padX} ${minY - padY} ${dx + padX * 2} ${dy + padY * 2}`,
      strokeWidth,
      textScale,
      dotRadius
    };
  }, [coords]);

  const svgPathData = useMemo(() => {
    const validCoords = (coords || []).filter(c => c && typeof c.x === 'number' && typeof c.y === 'number');
    if (validCoords.length < 2) return "";
    let pVal = validCoords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x} ${-c.y}`).join(" ");
    if (isClosed) {
      pVal += " Z";
    }
    return pVal;
  }, [coords, isClosed]);

  const handleExportExcel = async () => {
    if (coords.length === 0) return;
    setIsExporting(true);
    try {
      const formattedData = coords.map((c, i) => ({
        point: i + 1,
        x: c.x.toFixed(precision),
        y: c.y.toFixed(precision),
        distance: c.dist.toFixed(precision)
      }));
      await CADService.exportToExcel(formattedData);
    } catch (e) { console.error(e); }
    finally { setIsExporting(false); }
  };

  const handleInsertTableInCAD = async () => {
    if (coords.length === 0) return;
    setIsScanning(true);
    try {
      const settings = { title: "Tableau Coordonnées", headerName: "Point", headerCount: "Distance", headerType: "Coord. X/Y", sortBy: 'name', sortOrder: 'asc' };
      const formattedData = coords.map((c, i) => ({ name: `PT-${i+1}`, count: c.dist.toFixed(precision), type: `X:${c.x.toFixed(precision)} Y:${c.y.toFixed(precision)}` }));
      await CADService.createCADTable(formattedData, settings);
    } catch (e) { console.error(e); }
    finally { setIsScanning(false); }
  };

  const totalStats = useMemo(() => {
    if (coords.length === 0) return { length: "0.000", area: "0.000" };
    let length = coords[coords.length - 1].dist;
    let area = 0;
    if (isClosed && coords.length > 2) {
      const first = coords[0];
      const last = coords[coords.length - 1];
      const dx = first.x - last.x;
      const dy = first.y - last.y;
      const dz = (first.z || 0) - (last.z || 0);
      const closingSegment = Math.sqrt(dx * dx + dy * dy + dz * dz);
      length += closingSegment;

      // Shoelace formula on the real XY vertices of the closed polyline.
      for (let i = 0; i < coords.length; i += 1) {
        const current = coords[i];
        const next = coords[(i + 1) % coords.length];
        area += current.x * next.y - next.x * current.y;
      }
      area = Math.abs(area) / 2;
    }
    return { length: length.toFixed(precision), area: area.toFixed(precision) };
  }, [coords, isClosed, precision]);

  const LiveBadge = ({ type }: { type: string }) => (
    <div className="flex items-center gap-2 px-3 py-1 bg-emerald-500/10 border border-emerald-500/30 rounded-full animate-pulse">
       <Link size={12} className="text-emerald-600 dark:text-emerald-400" />
       <span className="text-[9px] font-black text-emerald-600 dark:text-emerald-400 uppercase tracking-widest">Live Link: {type}</span>
    </div>
  );

  const inputClass = "w-full bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2 text-xs font-mono text-slate-800 dark:text-slate-300 outline-none focus:border-emerald-500 transition-all";
  const labelClass = "text-[9px] font-bold text-slate-500 dark:text-slate-500 uppercase px-1";
  const sectionClass = (type: string) => `bg-white dark:bg-slate-900 border rounded-3xl p-6 shadow-xl transition-all ${activeType === type ? 'border-emerald-500 ring-1 ring-emerald-500/20' : 'border-slate-200 dark:border-slate-800'}`;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-in fade-in slide-in-from-bottom-4 duration-700">
      <div className="lg:col-span-4 space-y-6 overflow-y-auto max-h-[calc(100vh-200px)] pr-2 custom-scrollbar">
        <section className={sectionClass('blocks')}>
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
              <Box size={18} />
              <h3 className="font-bold text-slate-800 dark:text-slate-100 uppercase text-[10px] tracking-widest">Block Config</h3>
            </div>
            {activeType === 'blocks' && <LiveBadge type="Blocks" />}
          </div>
          <div className="grid grid-cols-2 gap-4 mb-6">
            <div className="space-y-1">
              <label className={labelClass}>Name</label>
              <div className="flex gap-2">
                <input 
                  list="scanned-blocks"
                  value={blockName} 
                  onChange={(e) => setBlockName(e.target.value)} 
                  className={inputClass} 
                  placeholder="Type or select..."
                />
                <datalist id="scanned-blocks">
                  {scannedBlocks.map(block => (
                    <option key={block} value={block} />
                  ))}
                </datalist>
                <button onClick={refreshScannedBlocks} className="p-2 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl hover:text-emerald-500 hover:border-emerald-500 transition-all" title="Refresh Blocks">
                  <RefreshCw size={16} />
                </button>
              </div>
            </div>
            <div className="space-y-1">
              <label className={labelClass}>Scale</label>
              <input type="number" step="0.1" value={blockScale} onChange={(e) => setBlockScale(parseFloat(e.target.value))} className={inputClass} />
            </div>
            <div className="space-y-1">
              <label className={labelClass}>Rotation (Deg)</label>
              <input type="number" step="1" value={blockRotation} onChange={(e) => setBlockRotation(parseFloat(e.target.value))} className={inputClass} />
            </div>
            <div className="space-y-1">
              <label className={labelClass}>Tag</label>
              <input value={attrTag} onChange={(e) => setAttrTag(e.target.value)} className={inputClass} />
            </div>
          </div>
          <div className="flex items-center gap-4 mb-6">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={autoNumber} onChange={(e) => setAutoNumber(e.target.checked)} className="accent-emerald-500 w-4 h-4" />
              <span className={labelClass}>Auto Numbering</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={autoCreateBlock} onChange={(e) => setAutoCreateBlock(e.target.checked)} className="accent-emerald-500 w-4 h-4" />
              <span className={labelClass}>Create If Missing</span>
            </label>
          </div>
          <div className="flex gap-2 mb-2">
            <button onClick={() => handleAction('blocks')} className="flex-1 py-3 bg-emerald-500/10 hover:bg-emerald-500 hover:text-white dark:hover:text-slate-950 text-emerald-600 dark:text-emerald-400 text-[10px] font-black rounded-xl transition-all border border-emerald-500/20 uppercase tracking-widest">
              {activeType === 'blocks' ? 'Update Blocks' : 'Insert Blocks'}
            </button>
            <button onClick={() => handleDeleteIndividual('blocks')} className="p-3 bg-red-500/10 hover:bg-red-500 text-red-600 dark:text-red-500 hover:text-white rounded-xl transition-all border border-red-500/20">
               <Trash2 size={16} />
            </button>
          </div>
          <button onClick={() => {}} className="w-full py-2.5 bg-cyan-500/10 hover:bg-cyan-500 hover:text-white text-cyan-600 dark:text-cyan-400 text-[10px] font-black rounded-xl transition-all border border-cyan-500/20 uppercase tracking-widest">
            Placer Bloc Unique 🎯
          </button>
        </section>

        <section className={sectionClass('texts')}>
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
              <Type size={18} />
              <h3 className="font-bold text-slate-800 dark:text-slate-100 uppercase text-[10px] tracking-widest">Text & Numbering</h3>
            </div>
            {activeType === 'texts' && <LiveBadge type="Texts" />}
          </div>
          <div className="grid grid-cols-2 gap-4 mb-4">
            <div className="space-y-1">
              <label className={labelClass}>Height</label>
              <input type="number" step="0.1" value={textHeight} onChange={(e) => setTextHeight(parseFloat(e.target.value))} className={inputClass} />
            </div>
            <div className="space-y-1">
              <label className={labelClass}>Layer</label>
              <input value={textLayer} onChange={(e) => setTextLayer(e.target.value)} className={inputClass} />
            </div>
            <div className="space-y-1">
              <label className={labelClass}>Rotation (Deg)</label>
              <input type="number" step="1" value={textRotation} onChange={(e) => setTextRotation(parseFloat(e.target.value))} className={inputClass} />
            </div>
            <div className="space-y-1">
              <label className={labelClass}>Alignment</label>
              <select value={textAlignment} onChange={(e) => setTextAlignment(e.target.value)} className={inputClass}>
                <option value="Center">Center</option>
                <option value="Left">Left</option>
                <option value="Right">Right</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className={labelClass}>Offset X</label>
              <input type="number" value={offsetX} onChange={(e) => setOffsetX(parseFloat(e.target.value))} className={inputClass} />
            </div>
            <div className="space-y-1">
              <label className={labelClass}>Offset Y</label>
              <input type="number" value={offsetY} onChange={(e) => setOffsetY(parseFloat(e.target.value))} className={inputClass} />
            </div>
          </div>
          
          <div className="mb-6">
            <span className={labelClass}>Position Presets</span>
            <div className="grid grid-cols-3 gap-1 mt-2 w-32">
              {[
                {dx: -5, dy: -5, sym: '↖'}, {dx: 0, dy: -5, sym: '↑'}, {dx: 5, dy: -5, sym: '↗'},
                {dx: -5, dy: 0, sym: '←'}, {dx: 0, dy: 0, sym: '●'}, {dx: 5, dy: 0, sym: '→'},
                {dx: -5, dy: 5, sym: '↙'}, {dx: 0, dy: 5, sym: '↓'}, {dx: 5, dy: 5, sym: '↘'}
              ].map((p, i) => (
                <button key={i} onClick={() => { setOffsetX(p.dx); setOffsetY(p.dy); }} className="w-8 h-8 flex items-center justify-center bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg hover:border-emerald-500 hover:text-emerald-500 transition-all text-xs">
                  {p.sym}
                </button>
              ))}
            </div>
          </div>

          <div className="flex gap-2">
            <button onClick={() => handleAction('texts')} className="flex-1 py-3 bg-emerald-500/10 hover:bg-emerald-500 hover:text-white dark:hover:text-slate-950 text-emerald-600 dark:text-emerald-400 text-[10px] font-black rounded-xl transition-all border border-emerald-500/20 uppercase tracking-widest">
               {activeType === 'texts' ? 'Update Texts' : 'Insert Texts'}
            </button>
            <button onClick={() => handleDeleteIndividual('texts')} className="p-3 bg-red-500/10 hover:bg-red-500 text-red-600 dark:text-red-500 hover:text-white rounded-xl transition-all border border-red-500/20">
               <Trash2 size={16} />
            </button>
          </div>
        </section>

        <section className={sectionClass('mleaders')}>
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
              <AlignLeft size={18} />
              <h3 className="font-bold text-slate-800 dark:text-slate-100 uppercase text-[10px] tracking-widest">MLeader Config</h3>
            </div>
            {activeType === 'mleaders' && <LiveBadge type="MLeaders" />}
          </div>
          <div className="grid grid-cols-2 gap-4 mb-6">
             <div className="space-y-1">
                <label className={labelClass}>Scale</label>
                <input type="number" step="0.1" value={mleaderScale} onChange={(e) => setMleaderScale(parseFloat(e.target.value))} className={inputClass} />
             </div>
             <div className="space-y-1">
                <label className={labelClass}>Layer</label>
                <input value={mleaderLayer} onChange={(e) => setMleaderLayer(e.target.value)} className={inputClass} />
             </div>
             <div className="space-y-1">
                <label className={labelClass}>Rotation (Deg)</label>
                <input type="number" step="1" value={mleaderRotation} onChange={(e) => setMleaderRotation(parseFloat(e.target.value))} className={inputClass} />
             </div>
             <div className="space-y-1">
                <label className={labelClass}>Style</label>
                <div className="flex gap-2">
                  <select value={selectedMleaderStyle} onChange={(e) => setSelectedMleaderStyle(e.target.value)} className={inputClass}>
                    {mleaderStyles.map(style => (
                      <option key={style} value={style}>{style}</option>
                    ))}
                  </select>
                  <button onClick={refreshMLeaderStyles} className="p-2 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl hover:text-emerald-500 hover:border-emerald-500 transition-all" title="Refresh Styles">
                    <RefreshCw size={16} />
                  </button>
                </div>
             </div>
          </div>
          <div className="flex gap-2">
            <button onClick={() => handleAction('mleaders')} className="flex-1 py-3 bg-emerald-500/10 hover:bg-emerald-500 hover:text-white dark:hover:text-slate-950 text-emerald-600 dark:text-emerald-400 text-[10px] font-black rounded-xl transition-all border border-emerald-500/20 uppercase tracking-widest">
               {activeType === 'mleaders' ? 'Update Leaders' : 'Insert Leaders'}
            </button>
            <button onClick={() => handleDeleteIndividual('mleaders')} className="p-3 bg-red-500/10 hover:bg-red-500 text-red-600 dark:text-red-500 hover:text-white rounded-xl transition-all border border-red-500/20">
               <Trash2 size={16} />
            </button>
          </div>
        </section>

        <section className={sectionClass('dims')}>
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
              <Ruler size={18} />
              <h3 className="font-bold text-slate-800 dark:text-slate-100 uppercase text-[10px] tracking-widest">Auto Dimension</h3>
            </div>
            {activeType === 'dims' && <LiveBadge type="Dims" />}
          </div>
          <div className="grid grid-cols-2 gap-4 mb-6">
             <div className="space-y-1">
                <label className={labelClass}>Style</label>
                <div className="flex gap-2">
                  <select value={selectedDimStyle} onChange={(e) => setSelectedDimStyle(e.target.value)} className={inputClass}>
                    {dimStyles.map(style => (
                      <option key={style} value={style}>{style}</option>
                    ))}
                  </select>
                  <button onClick={refreshDimStyles} className="p-2 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl hover:text-emerald-500 hover:border-emerald-500 transition-all" title="Refresh Styles">
                    <RefreshCw size={16} />
                  </button>
                </div>
             </div>
             <div className="space-y-1">
                <label className={labelClass}>Offset Value</label>
                <input type="number" step="0.5" value={dimOffset} onChange={(e) => setDimOffset(parseFloat(e.target.value))} className={inputClass} />
             </div>
             <div className="col-span-2 space-y-1">
                <label className={labelClass}>Adjust Offset</label>
                <input type="range" min="-20" max="20" step="0.5" value={dimOffset} onChange={(e) => setDimOffset(parseFloat(e.target.value))} className="w-full accent-emerald-500" />
             </div>
          </div>
          <div className="flex gap-2">
            <button onClick={() => handleAction('dims')} className="flex-1 py-3 bg-emerald-500/10 hover:bg-emerald-500 hover:text-white dark:hover:text-slate-950 text-emerald-600 dark:text-emerald-400 text-[10px] font-black rounded-xl transition-all border border-emerald-500/20 uppercase tracking-widest">
              {activeType === 'dims' ? 'Update Dims' : 'Add Dimensions'}
            </button>
            <button onClick={() => handleDeleteIndividual('dims')} className="p-3 bg-red-500/10 hover:bg-red-500 text-red-600 dark:text-red-500 hover:text-white rounded-xl transition-all border border-red-500/20">
               <Trash2 size={16} />
            </button>
          </div>
        </section>

        {activeHandles.length > 0 && (
          <button onClick={() => setActiveHandles([])} className="w-full py-4 bg-emerald-100 dark:bg-emerald-500/10 hover:bg-emerald-500 text-emerald-700 dark:text-emerald-400 hover:text-white border border-emerald-500/20 rounded-2xl font-black text-xs uppercase tracking-widest transition-all flex items-center justify-center gap-2">
            <CheckCircle2 size={16} /> Terminer l'édition Live
          </button>
        )}
      </div>

      <div className="lg:col-span-8 space-y-6 flex flex-col h-full">
        {/* Top Control Panel */}
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <div className="flex gap-2">
            <button onClick={handleSelectPolyline} className="flex-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold py-3 rounded-2xl flex items-center justify-center gap-2 transition-all shadow-md active:scale-95 text-xs uppercase tracking-wider">
              <Target size={16} className="text-emerald-500" /> AutoCAD Scan
            </button>
            <button
              onClick={handleSelectPolyline}
              title="Relire la polyligne réellement sélectionnée dans AutoCAD"
              className={`px-4 py-3 rounded-2xl font-bold flex items-center justify-center gap-2 transition-all border shadow-md text-xs tracking-wider ${syncStatus === 'modified' ? 'bg-red-500 border-red-400 text-white animate-pulse' : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-emerald-600 dark:text-emerald-500'}`}
            >
              {syncStatus === 'modified' ? <AlertOctagon size={16} /> : syncStatus === 'synced' ? <CheckCircle2 size={16} /> : <Target size={16} />}
              {syncStatus === 'modified' ? 'RE-SYNC' : syncStatus === 'synced' ? 'SYNCED' : 'LIRE POLYLIGNE'}
            </button>
          </div>
          
          <div className="flex items-center justify-between px-5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm">
             <div className="flex flex-col">
               <span className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase">Live CAD Link</span>
               <span className={`text-[11px] font-bold ${activeHandles.length > 0 && isLiveModeEnabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-600'}`}>
                 {activeHandles.length > 0 ? `${activeHandles.length} OBJS IN SYNC` : 'IDLE'}
               </span>
             </div>
             <button 
               onClick={() => setIsLiveModeEnabled(!isLiveModeEnabled)}
               className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${isLiveModeEnabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'}`}
             >
               <span className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${isLiveModeEnabled ? 'translate-x-5' : 'translate-x-1'}`} />
             </button>
          </div>

          <button onClick={loadSelfIntersectingTemplate} className="px-5 py-3 bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-400 hover:bg-amber-500 hover:text-white dark:hover:text-slate-950 font-bold rounded-2xl flex items-center justify-center gap-2 transition-all shadow-sm text-xs uppercase tracking-wider">
            <GitMerge size={16} /> Gabarit croisé ⚠️
          </button>
        </div>

        {/* Real-time Geometry Integrity Checker Dashboard */}
        {coords.length > 0 && (
          <div className={`p-5 rounded-3xl border transition-all ${
            intersections.length > 0 
              ? 'bg-rose-50/50 dark:bg-rose-950/25 border-rose-200 dark:border-rose-900/40 text-rose-900 dark:text-rose-200 shadow-rose-100/20 dark:shadow-none' 
              : 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/30 text-emerald-900 dark:text-emerald-200 shadow-emerald-100/10'
          } border shadow-lg flex flex-col md:flex-row gap-4 justify-between items-start md:items-center`}>
            <div className="flex gap-3.5 items-start">
              <div className={`p-3 rounded-2xl mt-0.5 ${
                intersections.length > 0 
                  ? 'bg-rose-500/20 text-rose-600 dark:text-rose-400 animate-pulse' 
                  : 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400'
              }`}>
                {intersections.length > 0 ? <AlertTriangle size={20} /> : <CheckCircle2 size={20} />}
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] uppercase font-black tracking-widest bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 px-2 py-0.5 rounded">
                    Polyline Integrity check
                  </span>
                  {intersections.length > 0 ? (
                    <span className="text-[10px] uppercase font-bold text-rose-600 dark:text-rose-400 px-2 py-0.5 bg-rose-500/10 rounded animate-bounce">
                      Self-intersecting
                    </span>
                  ) : (
                    <span className="text-[10px] uppercase font-bold text-emerald-600 dark:text-emerald-400 px-2 py-0.5 bg-emerald-500/10 rounded">
                      Passed (Simple)
                    </span>
                  )}
                </div>
                <h4 className="font-extrabold text-sm tracking-tight text-slate-800 dark:text-slate-100">
                  {intersections.length > 0 
                    ? `Self-Intersection detected at ${intersections.length} point(s)` 
                    : "Geometric Integrity validation passed"
                  }
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed font-medium">
                  {intersections.length > 0 
                    ? `Warning: crossings detected between segments [${intersections.map(i => `${i.seg1 + 1}➔${i.seg1 + 2} & ${i.seg2 + 1}➔${i.seg2 + 2}`).join(", ")}]. Check the nodes tab and review red highlights.` 
                    : "This polyline is simple, with non-adjacent bounds that never cross each other. All segment transitions are topologically sound."
                  }
                </p>
              </div>
            </div>
            {intersections.length > 0 && (
              <div className="text-right flex flex-col items-end shrink-0 gap-1.5 p-3 bg-rose-500/5 rounded-2xl border border-rose-500/10 self-stretch justify-center">
                <span className="text-[9px] font-black text-rose-500 dark:text-rose-400 uppercase tracking-widest">Crossing point coords</span>
                {intersections.map((inter, idx) => (
                  <span key={idx} className="font-mono text-xs font-bold text-rose-600 dark:text-rose-400">
                     X: {inter.point.x.toFixed(precision)}, Y: {inter.point.y.toFixed(precision)}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Dynamic Split Visualizer Container */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl flex-1 flex flex-col shadow-xl overflow-hidden min-h-[420px]">
          <div className="p-5 flex items-center justify-between bg-slate-50/50 dark:bg-slate-950/30 border-b border-slate-100 dark:border-slate-900">
            <div className="flex items-center gap-3">
              <Layout size={16} className="text-emerald-500" />
              <h3 className="font-bold text-slate-800 dark:text-slate-100 uppercase text-[10px] tracking-widest">Geometry Data & Realtime Plotter</h3>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={() => {}} className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-lg text-[10px] font-black uppercase transition-all">Check Objects</button>
              <button onClick={handleInsertTableInCAD} disabled={coords.length === 0} className="px-3 py-1.5 bg-emerald-500/10 hover:bg-emerald-500 text-emerald-600 dark:text-emerald-400 hover:text-white border border-emerald-500/30 rounded-lg text-[10px] font-black uppercase transition-all">Table CAD</button>
              <button onClick={handleExportExcel} disabled={coords.length === 0} className="px-3 py-1.5 bg-emerald-500/10 hover:bg-emerald-500 text-emerald-600 dark:text-emerald-400 hover:text-white border border-emerald-500/30 rounded-lg text-[10px] font-black uppercase transition-all">Excel</button>
              <button onClick={handleClearInterface} className="p-1.5 bg-red-500/10 hover:bg-red-500 text-red-600 dark:text-red-500 hover:text-white rounded-lg transition-all" title="Delete All"><Trash size={14} /></button>
            </div>
          </div>
          <div className="flex-1 flex flex-col md:flex-row divide-y md:divide-y-0 md:divide-x divide-slate-100 dark:divide-slate-800/60 overflow-hidden">
            {/* Left side: Interactive SVG Geometry trace plotting */}
            <div className="flex-1 bg-slate-950 flex flex-col min-h-[250px] relative p-4 group justify-center">
              <div className="absolute top-4 left-4 z-10 bg-slate-900/80 backdrop-blur border border-slate-800 rounded-xl px-3 py-2 flex items-center gap-2 pointer-events-none">
                <Crosshair size={12} className="text-emerald-400 animate-spin" style={{ animationDuration: '8s' }} />
                <span className="text-[9px] font-black text-slate-300 tracking-wider uppercase">Visual Geometry Canvas</span>
              </div>
              
              {coords.length > 0 ? (
                <div className="w-full h-full flex items-center justify-center relative p-3">
                  <svg 
                    viewBox={svgBounds.viewBox}
                    className="w-full h-full max-h-[350px] transition-all duration-300"
                  >
                    {/* Dark Engineering Grids */}
                    <defs>
                      <pattern id="canvas-grid" width="10" height="10" patternUnits="userSpaceOnUse">
                        <path d="M 10 0 L 0 0 0 10" fill="none" stroke="rgba(255,255,255,0.02)" strokeWidth="0.5"/>
                      </pattern>
                    </defs>
                    
                    {/* Grid Background */}
                    <rect width="1000%" height="1000%" x="-500%" y="-500%" fill="url(#canvas-grid)" />
                    
                    {/* Polyline Segment Trace */}
                    <path 
                      d={svgPathData}
                      fill="none"
                      stroke={intersections.length > 0 ? "#f43f5e" : "#10b981"}
                      strokeWidth={svgBounds.strokeWidth}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="drop-shadow-[0_0_15px_rgba(16,185,129,0.3)] transition-all"
                    />
                    
                    {/* Segments crossing connector arrows or highlights */}
                    {intersections.map((inter, idx) => {
                      // Highlight crossing lines
                      const seg1_start = coords[inter.seg1];
                      const seg1_end = coords[inter.seg1 + 1];
                      const seg2_start = coords[inter.seg2];
                      const seg2_end = coords[inter.seg2 + 1];
                      return (
                        <g key={`hl-${idx}`} className="opacity-80">
                          <line 
                            x1={seg1_start.x} y1={-seg1_start.y}
                            x2={seg1_end.x} y2={-seg1_end.y}
                            stroke="#ef4444" strokeWidth={svgBounds.strokeWidth * 1.5}
                            strokeDasharray={`${svgBounds.strokeWidth * 2} ${svgBounds.strokeWidth * 1.5}`}
                          />
                          <line 
                            x1={seg2_start.x} y1={-seg2_start.y}
                            x2={seg2_end.x} y2={-seg2_end.y}
                            stroke="#ef4444" strokeWidth={svgBounds.strokeWidth * 1.5}
                            strokeDasharray={`${svgBounds.strokeWidth * 2} ${svgBounds.strokeWidth * 1.5}`}
                          />
                        </g>
                      );
                    })}
                    
                    {/* Node points */}
                    {coords.map((c, i) => {
                      const isIntersecting = intersectingNodeIndices.has(i);
                      return (
                        <g key={`pt-${i}`}>
                          <circle 
                            cx={c.x} 
                            cy={-c.y} 
                            r={svgBounds.dotRadius * 1.4}
                            className={`transition-all duration-300 ${
                              isIntersecting 
                                ? "fill-rose-500 shadow shadow-rose-500/50" 
                                : "fill-emerald-400 group-hover:fill-amber-400"
                            }`}
                          />
                          <circle 
                            cx={c.x} 
                            cy={-c.y} 
                            r={svgBounds.dotRadius * 0.7}
                            className="fill-slate-950"
                          />
                          <text 
                            x={c.x + svgBounds.textScale * 1.5} 
                            y={-c.y - svgBounds.textScale * 1.5} 
                            style={{ fontSize: `${svgBounds.textScale}px` }}
                            className="fill-slate-300 font-extrabold select-none pointer-events-none drop-shadow"
                          >
                            P{i + 1}
                          </text>
                        </g>
                      );
                    })}
                    
                    {/* Intersection Point Ring Markers */}
                    {intersections.map((inter, idx) => (
                      <g key={`inter-${idx}`}>
                        <circle 
                          cx={inter.point.x} 
                          cy={-inter.point.y} 
                          r={svgBounds.dotRadius * 2.5} 
                          className="fill-none stroke-rose-500 stroke-2 animate-pulse"
                          style={{ strokeWidth: svgBounds.strokeWidth * 0.5 }}
                        />
                        <circle 
                          cx={inter.point.x} 
                          cy={-inter.point.y} 
                          r={svgBounds.dotRadius * 1.1} 
                          className="fill-rose-600 stroke-white"
                          style={{ strokeWidth: svgBounds.strokeWidth * 0.2 }}
                        />
                        <text 
                          x={inter.point.x + svgBounds.textScale * 1.8} 
                          y={-inter.point.y + svgBounds.textScale * 2.2} 
                          style={{ fontSize: `${svgBounds.textScale * 0.8}px` }}
                          className="fill-rose-400 font-black tracking-wider select-none pointer-events-none paint-order bg-slate-950 font-mono"
                        >
                          CROSS #{idx + 1}
                        </text>
                      </g>
                    ))}
                  </svg>
                  
                  {/* Legend Overlay inside visualizer */}
                  <div className="absolute bottom-4 right-4 bg-slate-900/90 backdrop-blur border border-slate-800 rounded-xl px-3 py-2 flex flex-col gap-1 text-[8px] tracking-wide uppercase font-black">
                    <div className="flex items-center gap-1.5">
                      <div className="w-2 h-2 rounded-full bg-emerald-400" />
                      <span className="text-slate-400">Regular Node</span>
                    </div>
                    {intersections.length > 0 && (
                      <>
                        <div className="flex items-center gap-1.5">
                          <div className="w-2 h-2 rounded-full bg-rose-500" />
                          <span className="text-slate-400">Crossing Node</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <div className="w-2 h-2 rounded-full bg-rose-600 animate-ping" />
                          <span className="text-rose-400">Intersection Pnt</span>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center opacity-30 h-full py-12">
                  <Maximize size={32} className="mb-3 text-slate-400" />
                  <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 leading-none">Aucune géométrie chargée</p>
                  <p className="text-[9px] text-slate-500 mt-1">Sélectionnez une polyligne dans AutoCAD ou saisissez des coordonnées.</p>
                </div>
              )}
            </div>

            {/* Right side: Interactive Coordinates Table list with responsive status badges for each entry */}
            <div className="flex-1 flex flex-col overflow-auto h-[400px]">
              {/* Table Toolbar */}
              <div className="p-3 bg-slate-50 dark:bg-slate-950/40 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center gap-2">
                <span className="text-[9px] font-black uppercase text-slate-400 dark:text-slate-500 tracking-wider">Canevas de sommets ({coords.length})</span>
                <div className="flex gap-1">
                  <button 
                    onClick={() => {
                      setIsClosed(!isClosed);
                      addToast(isClosed ? "Polyligne définie comme OUVERTE." : "Polyligne définie comme FERMÉE (tracé bouclé).", "info");
                    }}
                    className={`px-2 py-1 text-[10px] font-black rounded-lg transition-all flex items-center gap-1 uppercase tracking-wider ${
                      isClosed 
                        ? 'bg-emerald-500 text-white dark:text-slate-950' 
                        : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                    title={isClosed ? "Polyligne Fermée (Tracé Bouclé)" : "Polyligne Ouverte"}
                  >
                    {isClosed ? <Link size={12} /> : <Unlink size={12} />}
                    {isClosed ? 'Fermée' : 'Ouverte'}
                  </button>
                  <button 
                    onClick={handleAddPoint}
                    className="px-2 py-1 bg-emerald-500/10 hover:bg-emerald-500 text-emerald-600 dark:text-emerald-400 hover:text-white dark:hover:text-slate-950 text-[10px] font-black rounded-lg transition-all flex items-center gap-1 uppercase tracking-wider"
                  >
                    <Plus size={12} /> Ajouter
                  </button>
                  <button 
                    onClick={() => setIsImportOpen(!isImportOpen)}
                    className="px-2 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-[10px] font-black rounded-lg transition-all flex items-center gap-1 uppercase tracking-wider"
                  >
                    <FileJson size={12} /> Importer
                  </button>
                </div>
              </div>

              {/* Point Import Panel Toggle */}
              {isImportOpen && (
                <div className="p-4 bg-slate-100/50 dark:bg-slate-950/80 border-b border-slate-200 dark:border-slate-800 transition-all">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1 block">Coller vos coordonnées</span>
                  <p className="text-[10px] text-slate-400 mb-2">Entrez un point par ligne, séparé par une virgule ou un espace (ex: X,Y).</p>
                  <textarea
                    rows={3}
                    value={importText}
                    onChange={(e) => setImportText(e.target.value)}
                    placeholder="10, 15&#10;45, 15&#10;45, -20&#10;-10, -20"
                    className="w-full text-xs font-mono p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl focus:border-emerald-500 mb-2.5 text-slate-800 dark:text-slate-100 focus:outline-none"
                  />
                  <div className="flex gap-2 justify-end">
                    <button onClick={() => setIsImportOpen(false)} className="px-2.5 py-1 text-slate-500 text-[10px] uppercase font-bold">Annuler</button>
                    <button onClick={handleImportPoints} className="px-3 py-1 bg-emerald-500 text-white dark:text-slate-950 rounded-lg text-[10px] font-black uppercase hover:bg-emerald-600">Valider</button>
                  </div>
                </div>
              )}

              {coords.length > 0 ? (
                <table className="w-full border-collapse">
                  <thead className="sticky top-0 z-20">
                    <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="px-4 py-3 text-left text-[9px] font-black uppercase tracking-widest">Node</th>
                      <th className="px-3 py-3 text-left text-[9px] font-black uppercase tracking-widest">Coordonnée X</th>
                      <th className="px-3 py-3 text-left text-[9px] font-black uppercase tracking-widest">Coordonnée Y</th>
                      <th className="px-3 py-3 text-left text-[9px] font-black uppercase tracking-widest">Validation</th>
                      <th className="px-3 py-3 text-right text-[9px] font-black uppercase tracking-widest">Dist.</th>
                      <th className="px-4 py-3 text-right text-[9px] font-black uppercase tracking-widest">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/30">
                    {coords.map((c, i) => {
                      const isCrossingNode = intersectingNodeIndices.has(i);
                      return (
                        <tr key={i} className={`group/row transition-all ${
                          isCrossingNode 
                            ? 'bg-rose-500/[0.04] dark:bg-rose-500/[0.02] hover:bg-rose-500/[0.1] dark:hover:bg-rose-500/[0.06]' 
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/30'
                        }`}>
                          <td className="px-4 py-2 text-xs font-black mono flex items-center gap-1.5 min-h-[50px]">
                            <span className={`w-1.5 h-1.5 rounded-full ${isCrossingNode ? "bg-rose-500 animate-pulse" : "bg-emerald-400"}`} />
                            <span className={isCrossingNode ? "text-rose-600 dark:text-rose-400 font-extrabold" : "text-emerald-600 dark:text-emerald-400"}>
                              PT-{i+1}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-xs">
                            <input 
                              type="number"
                              step="any"
                              value={Number(c.x)}
                              onChange={(e) => handleCoordinateChange(i, 'x', parseFloat(e.target.value) || 0)}
                              className="w-24 bg-slate-100 dark:bg-slate-950 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800 focus:border-emerald-500 rounded px-2 py-1 font-mono font-semibold"
                            />
                          </td>
                          <td className="px-3 py-2 text-xs font-semibold">
                            <input 
                              type="number"
                              step="any"
                              value={Number(c.y)}
                              onChange={(e) => handleCoordinateChange(i, 'y', parseFloat(e.target.value) || 0)}
                              className="w-24 bg-slate-100 dark:bg-slate-950 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800 focus:border-emerald-500 rounded px-2 py-1 font-mono font-semibold"
                            />
                          </td>
                          <td className="px-3 py-2">
                            {isCrossingNode ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[9px] font-bold bg-rose-100 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-900/30 uppercase tracking-wider animate-pulse">
                                <AlertTriangle size={10} className="stroke-[3px]" /> crossing
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[9px] font-bold bg-emerald-100 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/20 uppercase tracking-wider">
                                <CheckCircle2 size={10} className="stroke-[3px]" /> passed
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right text-xs text-slate-400 dark:text-slate-500 mono font-semibold">{c.dist.toFixed(precision)}</td>
                          <td className="px-4 py-2 text-right">
                            <button
                              onClick={() => handleDeletePoint(i)}
                              disabled={coords.length <= 2}
                              className="p-1 text-slate-400 hover:text-rose-500 dark:text-slate-600 dark:hover:text-rose-400 rounded hover:bg-slate-100 dark:hover:bg-slate-800 transition-all disabled:opacity-25"
                              title="Supprimer ce point"
                            >
                              <Trash2 size={13} />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center opacity-30 h-full py-12">
                  <Maximize size={48} className="mb-4" />
                  <p className="text-xs font-black uppercase tracking-widest text-slate-900 dark:text-white">Aucun point déclaré</p>
                  <button onClick={handleAddPoint} className="mt-3 px-3 py-1.5 bg-emerald-500 text-white dark:text-slate-950 font-black text-[10px] rounded-lg flex items-center gap-1 uppercase tracking-wider"><Plus size={12} /> Ajouter un point initiateur</button>
                </div>
              )}
            </div>
          </div>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-xl grid grid-cols-3 gap-6 items-center">
          <div className="flex flex-col">
            <span className="text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase">Length</span>
            <span className="text-lg font-black text-slate-900 dark:text-slate-100 mono">{totalStats.length}</span>
          </div>
          <div className="flex flex-col">
            <span className="text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase">Area (XY, fermée)</span>
            <span className="text-lg font-black text-slate-900 dark:text-slate-100 mono">{totalStats.area}</span>
          </div>
          <div className="flex gap-1 justify-end">
             {[0,1,2,3].map(p => (
               <button key={p} onClick={() => setPrecision(p)} className={`w-7 h-7 rounded-lg text-[10px] font-bold transition-all ${precision === p ? 'bg-emerald-500 text-white dark:text-slate-950' : 'bg-slate-100 dark:bg-slate-950 text-slate-400 dark:text-slate-500'}`}>{p}</button>
             ))}
          </div>
        </section>
      </div>
    </div>
  );
};

export default PolylineTools;
