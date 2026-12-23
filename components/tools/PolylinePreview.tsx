import { getErrorMessage } from '../../utils/errors';

import React, { useRef, useEffect, useState, useMemo } from 'react';
import { Maximize2, ZoomIn, ZoomOut, Ruler, RefreshCw, GripVertical, Layers, AlertOctagon, X } from 'lucide-react';
import { CADService } from '../../bridge';
import { useToast } from '../ToastContext';
import { readCachedJSON, writeCachedJSON } from '../../utils/localCache';
import { workspaceStore } from '../../utils/workspaceStore';
import {
  drawPolylineOnCanvas,
  getPolylineBounds,
  PolylineVertex,
  recalculatePolylineMetrics,
  SampledCurvePoint
} from '../../utils/polylineGeometry';

type Point = PolylineVertex;

interface PolylinePreviewProps {
  activeFile?: string;
  isActive?: boolean;
  isDarkMode: boolean;
}

const PolylinePreview: React.FC<PolylinePreviewProps> = ({ activeFile = '', isActive = false, isDarkMode }) => {
  const { addToast } = useToast();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayFrameRef = useRef<number | null>(null);
  const pointerInsideRef = useRef(false);
  const mousePosRef = useRef({ x: 0, y: 0 });
  const snapPointRef = useRef<Point | null>(null);
  const lastMouseRef = useRef({ x: 0, y: 0 });
  const [coords, setCoords] = useState<Point[]>([]);
  const [sampledPoints, setSampledPoints] = useState<SampledCurvePoint[]>([]);
  const [entityType, setEntityType] = useState<string>('Polyline');
  const [polylineHandle, setPolylineHandle] = useState<string>('');
  const [polylineLayer, setPolylineLayer] = useState<string>('0');
  const [polylineSignature, setPolylineSignature] = useState<string>('');
  const [trueLength, setTrueLength] = useState<number>(0);
  const [trueArea, setTrueArea] = useState<number>(0);
  const [isClosed, setIsClosed] = useState(false);
  const [showNumbers, setShowNumbers] = useState(true);
  const [measureMode, setMeasureMode] = useState(false);
  const [showToolbar, setShowToolbar] = useState(false);
  const [syncStatus, setSyncStatus] = useState<'synced' | 'modified' | 'none'>('none');
  const [isSyncing, setIsSyncing] = useState(false);

  const livePollInFlightRef = useRef(false);
  const isDeletedInCadRef = useRef(false);
  const modifiedAlertShownRef = useRef(false);

  const cacheKeyPolyline = useMemo(() => `kjl_opt_polyline_${activeFile || 'default'}`, [activeFile]);

  const applySyncedPayload = (rawParsed: unknown) => {
    if (!rawParsed || typeof rawParsed !== 'object') return;
    const parsed = rawParsed as Record<string, unknown>;
    if (Array.isArray(parsed.coords)) {
      setCoords(parsed.coords as Point[]);
    }
    if (Array.isArray(parsed.sampledPoints)) {
      setSampledPoints(parsed.sampledPoints as SampledCurvePoint[]);
    }
    if (typeof parsed.entityType === 'string') {
      setEntityType(parsed.entityType || 'Polyline');
    }
    if (typeof parsed.polylineHandle === 'string') {
      setPolylineHandle(parsed.polylineHandle || '');
    }
    if (typeof parsed.polylineLayer === 'string') {
      setPolylineLayer(parsed.polylineLayer || '0');
    }
    if (typeof parsed.polylineSignature === 'string') {
      setPolylineSignature(parsed.polylineSignature || '');
    }
    if (typeof parsed.trueLength === 'number') {
      setTrueLength(parsed.trueLength);
    }
    if (typeof parsed.trueArea === 'number') {
      setTrueArea(parsed.trueArea);
    }
    if (typeof parsed.isClosed === 'boolean') {
      setIsClosed(parsed.isClosed);
    }
    const rawStatus = parsed.syncStatus;
    const nextStatus: 'synced' | 'modified' | 'none' =
      rawStatus === 'modified' || rawStatus === 'none' || rawStatus === 'synced'
        ? rawStatus
        : parsed.polylineHandle
          ? 'synced'
          : 'none';
    setSyncStatus(nextStatus);
    if (nextStatus === 'synced') {
      modifiedAlertShownRef.current = false;
      isDeletedInCadRef.current = false;
    }
  };

  const persistAndBroadcast = (overrides: Record<string, unknown>) => {
    const existing = readCachedJSON<Record<string, unknown>>(cacheKeyPolyline) || {};
    const dataToSave = {
      ...existing,
      coords,
      sampledPoints,
      polylineHandle,
      polylineLayer,
      polylineSignature,
      entityType,
      trueLength,
      trueArea,
      isClosed,
      syncStatus,
      ...overrides,
    };
    workspaceStore.updateSection('polyline', dataToSave, activeFile);
    const write = writeCachedJSON(cacheKeyPolyline, dataToSave);
    if (!write.ok) {
      addToast(`Cache polyligne non enregistré : ${write.error}`, 'error');
      return;
    }
    window.dispatchEvent(
      new CustomEvent('kjl-polyline-sync', {
        detail: { cacheKey: cacheKeyPolyline, source: 'preview', data: dataToSave },
      })
    );
  };

  // Real-time synchronization from PolylineTools, workspace loads, or Nouveau
  useEffect(() => {
    const clearGeometry = () => {
      setCoords([]);
      setSampledPoints([]);
      setPolylineHandle('');
      setPolylineLayer('0');
      setPolylineSignature('');
      setEntityType('Polyline');
      setTrueLength(0);
      setTrueArea(0);
      setIsClosed(false);
      setSyncStatus('none');
    };
    const onSyncEvent = (ev: Event) => {
      const detail = (ev as CustomEvent).detail;
      if (!detail || detail.cacheKey !== cacheKeyPolyline || detail.source === 'preview') return;
      if (detail.data) {
        applySyncedPayload(detail.data);
      }
    };
    const onWorkspaceLoaded = (ev: Event) => {
      const detail = (ev as CustomEvent).detail;
      const poly = detail?.sections?.polyline;
      if (poly && Array.isArray(poly.coords)) {
        applySyncedPayload(poly);
      } else {
        clearGeometry();
      }
    };
    window.addEventListener('kjl-polyline-sync', onSyncEvent);
    window.addEventListener('kjl-workspace-loaded', onWorkspaceLoaded);
    window.addEventListener('kjl-workspace-cleared', clearGeometry);
    return () => {
      window.removeEventListener('kjl-polyline-sync', onSyncEvent);
      window.removeEventListener('kjl-workspace-loaded', onWorkspaceLoaded);
      window.removeEventListener('kjl-workspace-cleared', clearGeometry);
    };
  }, [cacheKeyPolyline]);

  // Real-time synchronization when tab becomes active
  useEffect(() => {
    if (isActive) {
      const wsState = workspaceStore.getState();
      const wsPoly =
        !activeFile || wsState.cadFileName === activeFile
          ? workspaceStore.getSection('polyline')
          : undefined;
      const parsed = wsPoly ?? readCachedJSON<Record<string, unknown>>(cacheKeyPolyline);
      if (parsed && Array.isArray(parsed.coords)) {
        applySyncedPayload(parsed);
      }
    }
  }, [isActive, activeFile, cacheKeyPolyline]);
  
  // Transform State
  const [scale, setScale] = useState(1.0);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  
  // Measurement State
  const [measureStart, setMeasureStart] = useState<{ screen: {x:number, y:number}, world: {x:number, y:number} } | null>(null);
  const [snapPoint, setSnapPoint] = useState<Point | null>(null);

  // Toolbar Drag State
  const [toolbarOffset, setToolbarOffset] = useState({ x: 0, y: 0 });
  const [isDraggingToolbar, setIsDraggingToolbar] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });

  useEffect(() => {
    const handleGlobalMouseMove = (e: MouseEvent) => {
      if (isDraggingToolbar) {
        setToolbarOffset({
          x: e.clientX - dragStart.x,
          y: e.clientY - dragStart.y
        });
      }
    };
    const handleGlobalMouseUp = () => {
      setIsDraggingToolbar(false);
    };

    if (isDraggingToolbar) {
      window.addEventListener('mousemove', handleGlobalMouseMove);
      window.addEventListener('mouseup', handleGlobalMouseUp);
    }

    return () => {
      window.removeEventListener('mousemove', handleGlobalMouseMove);
      window.removeEventListener('mouseup', handleGlobalMouseUp);
    };
  }, [isDraggingToolbar, dragStart]);

  const handleToolbarMouseDown = (e: React.MouseEvent) => {
    setIsDraggingToolbar(true);
    setDragStart({
      x: e.clientX - toolbarOffset.x,
      y: e.clientY - toolbarOffset.y
    });
    e.stopPropagation();
  };

  // Stats
  const totalLength = useMemo(() => {
    if (trueLength > 0) return trueLength;
    return recalculatePolylineMetrics(coords, isClosed).totalLength;
  }, [coords, isClosed, trueLength]);

  const applyCadSnapshotAndBroadcast = (rawData: unknown) => {
    const data: Record<string, unknown> = Array.isArray(rawData)
      ? {}
      : rawData && typeof rawData === 'object'
        ? (rawData as Record<string, unknown>)
        : {};
    const coordsList: Point[] = Array.isArray(rawData)
      ? (rawData as Point[])
      : Array.isArray(data.coords)
        ? (data.coords as Point[])
        : [];
    const closedStatus = Array.isArray(rawData) ? false : Boolean(data.isClosed);
    const sampled: SampledCurvePoint[] = Array.isArray(data.sampledPoints)
      ? (data.sampledPoints as SampledCurvePoint[])
      : [];
    const handle = typeof data.handle === 'string' ? data.handle : '';
    const layer = typeof data.layer === 'string' ? data.layer : '0';
    const sig = typeof data.signature === 'string' ? data.signature : '';
    const eType = typeof data.entityType === 'string' ? data.entityType : 'Polyline';
    const len = typeof data.trueLength === 'number' ? data.trueLength : 0;
    const area = typeof data.trueArea === 'number' ? data.trueArea : 0;

    modifiedAlertShownRef.current = false;
    isDeletedInCadRef.current = false;

    setCoords(coordsList);
    setSampledPoints(sampled);
    setPolylineHandle(handle);
    setPolylineLayer(layer);
    setPolylineSignature(sig);
    setEntityType(eType);
    setTrueLength(len);
    setTrueArea(area);
    setIsClosed(closedStatus);
    setSyncStatus('synced');

    persistAndBroadcast({
      coords: coordsList,
      sampledPoints: sampled,
      polylineHandle: handle,
      polylineLayer: layer,
      polylineSignature: sig,
      entityType: eType,
      trueLength: len,
      trueArea: area,
      isClosed: closedStatus,
      syncStatus: 'synced',
    });

    return { coordsList, closedStatus };
  };

  const fetchData = async () => {
    setIsSyncing(true);
    try {
      const data = await CADService.selectPolyline();
      if (!Array.isArray(data) && data?.error) {
        addToast(`Lecture de la polyligne impossible : ${data.error}`, "error");
        return;
      }
      const coordsList: Point[] = Array.isArray(data)
        ? (data as Point[])
        : Array.isArray(data?.coords)
          ? (data.coords as Point[])
          : [];
      if (!Array.isArray(coordsList) || coordsList.length === 0) {
        setCoords([]);
        setSampledPoints([]);
        setPolylineHandle('');
        setPolylineLayer('0');
        setPolylineSignature('');
        setTrueLength(0);
        setTrueArea(0);
        setSyncStatus('none');
        persistAndBroadcast({
          coords: [],
          sampledPoints: [],
          polylineHandle: '',
          polylineLayer: '0',
          polylineSignature: '',
          trueLength: 0,
          trueArea: 0,
          syncStatus: 'none',
        });
        addToast("Aucune polyligne sélectionnée dans AutoCAD.", "info");
        return;
      }

      const { coordsList: appliedCoords, closedStatus } = applyCadSnapshotAndBroadcast(data);
      const arcCount = appliedCoords.filter((c) => Math.abs(c.bulge || 0) > 1e-7).length;
      addToast(
        `Geometry Preview synchronisée (${appliedCoords.length} sommets${arcCount > 0 ? `, ${arcCount} arc(s)` : ''} • ${closedStatus ? 'Fermée' : 'Ouverte'}).`,
        "success"
      );
    } catch (e) {
      addToast(`Lecture de la polyligne impossible : ${getErrorMessage(e)}`, "error");
    } finally {
      setIsSyncing(false);
    }
  };

  useEffect(() => {
    const wsState = workspaceStore.getState();
    const wsPoly =
      !activeFile || wsState.cadFileName === activeFile
        ? workspaceStore.getSection('polyline')
        : undefined;
    const parsed = wsPoly ?? readCachedJSON<Record<string, unknown>>(cacheKeyPolyline);
    if (parsed && Array.isArray(parsed.coords)) {
      applySyncedPayload(parsed);
      return;
    }
    setCoords([]);
    setSampledPoints([]);
    setPolylineHandle('');
    setPolylineLayer('0');
    setPolylineSignature('');
    setEntityType('Polyline');
    setTrueLength(0);
    setTrueArea(0);
    setIsClosed(false);
    setSyncStatus('none');
  }, [activeFile, cacheKeyPolyline]);

  // Surveillance live de modification de la polyligne -> fait clignoter le bouton en rouge néon
  useEffect(() => {
    if (!isActive || !polylineHandle || syncStatus === 'none') return;

    const poll = async () => {
      if (livePollInFlightRef.current || isSyncing) return;
      livePollInFlightRef.current = true;
      try {
        const res = await CADService.getTrackedPolyline(polylineHandle, polylineSignature);
        if (!res) return;

        if (res.deleted || res.exists === false) {
          isDeletedInCadRef.current = true;
          if (syncStatus !== 'modified') {
            setSyncStatus('modified');
            persistAndBroadcast({ syncStatus: 'modified' });
          }
          if (!modifiedAlertShownRef.current) {
            modifiedAlertShownRef.current = true;
            addToast("Polyligne supprimée dans AutoCAD. Cliquez sur le bouton rouge pour resynchroniser.", "warning");
          }
          return;
        }

        if (res.modified) {
          isDeletedInCadRef.current = false;
          if (syncStatus !== 'modified') {
            setSyncStatus('modified');
            persistAndBroadcast({ syncStatus: 'modified' });
          }
          if (!modifiedAlertShownRef.current) {
            modifiedAlertShownRef.current = true;
            addToast("Polyligne modifiée dans AutoCAD — cliquez sur le bouton rouge pour actualiser toutes les vues.", "warning");
          }
        }
      } catch {
        // Ignore transient AutoCAD busy tick
      } finally {
        livePollInFlightRef.current = false;
      }
    };

    const interval = setInterval(poll, 1500);
    return () => clearInterval(interval);
  }, [isActive, syncStatus, polylineHandle, polylineSignature, isSyncing, addToast]);

  const bounds = useMemo(() => {
    const b = getPolylineBounds(coords, isClosed, sampledPoints);
    if (!b) return null;

    return {
      centerX: (b.minX + b.maxX) / 2,
      centerY: (b.minY + b.maxY) / 2,
      rangeX: b.maxX - b.minX || 1,
      rangeY: b.maxY - b.minY || 1
    };
  }, [coords, isClosed, sampledPoints]);

  const getViewTransform = () => {
    const cw = canvasRef.current?.width || 800;
    const ch = canvasRef.current?.height || 600;
    const baseScale = bounds
      ? Math.min((cw - 200) / bounds.rangeX, (ch - 200) / bounds.rangeY)
      : 1;

    return {
      cw,
      ch,
      centerX: bounds?.centerX || 0,
      centerY: bounds?.centerY || 0,
      finalScale: baseScale * scale
    };
  };

  const worldToScreen = (wx: number, wy: number) => {
    const { cw, ch, centerX, centerY, finalScale } = getViewTransform();
    if (!bounds) return { x: cw / 2, y: ch / 2 };

    return {
      x: (cw / 2) + (wx - centerX) * finalScale + offset.x,
      y: (ch / 2) - (wy - centerY) * finalScale + offset.y
    };
  };

  const screenToWorld = (sx: number, sy: number) => {
    const { cw, ch, centerX, centerY, finalScale } = getViewTransform();
    if (!bounds) return { x: 0, y: 0 };

    return {
      x: centerX + (sx - offset.x - cw / 2) / finalScale,
      y: centerY - (sy - offset.y - ch / 2) / finalScale
    };
  };

  const worldToScreenRef = useRef(worldToScreen);
  worldToScreenRef.current = worldToScreen;
  const coordsRef = useRef(coords);
  coordsRef.current = coords;

  const draw = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    // Background
    ctx.fillStyle = isDarkMode ? '#020202' : '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Minor Grid
    ctx.strokeStyle = isDarkMode ? '#0a0a0a' : '#e8ecef';
    ctx.lineWidth = 1;
    const minorStep = 10 * scale;
    ctx.beginPath();
    for(let x = (offset.x % minorStep) - minorStep; x < canvas.width; x += minorStep) {
      ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height);
    }
    for(let y = (offset.y % minorStep) - minorStep; y < canvas.height; y += minorStep) {
      ctx.moveTo(0, y); ctx.lineTo(canvas.width, y);
    }
    ctx.stroke();

    // Major Grid
    ctx.strokeStyle = isDarkMode ? '#141414' : '#d5dde3';
    ctx.lineWidth = 1;
    const majorStep = 50 * scale;
    ctx.beginPath();
    for(let x = (offset.x % majorStep) - majorStep; x < canvas.width; x += majorStep) {
      ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height);
    }
    for(let y = (offset.y % majorStep) - majorStep; y < canvas.height; y += majorStep) {
      ctx.moveTo(0, y); ctx.lineTo(canvas.width, y);
    }
    ctx.stroke();

    const ucsX = 60, ucsY = canvas.height - 120;
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ef4444';
    ctx.beginPath(); ctx.moveTo(ucsX, ucsY); ctx.lineTo(ucsX + 30, ucsY); ctx.stroke();
    ctx.fillStyle = '#ef4444'; ctx.font = 'bold 12px sans-serif'; ctx.fillText('X', ucsX + 35, ucsY + 5);
    ctx.strokeStyle = '#22c55e';
    ctx.beginPath(); ctx.moveTo(ucsX, ucsY); ctx.lineTo(ucsX, ucsY - 30); ctx.stroke();
    ctx.fillStyle = '#22c55e'; ctx.fillText('Y', ucsX - 5, ucsY - 40);
    ctx.strokeStyle = isDarkMode ? '#ffffff' : '#0f172a';
    ctx.strokeRect(ucsX - 3, ucsY - 3, 6, 6);

    if (coords.length > 0) {
      ctx.shadowBlur = 10;
      ctx.shadowColor = '#10b981';
      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      ctx.beginPath();
      drawPolylineOnCanvas(ctx, coords, isClosed, worldToScreen, sampledPoints, entityType);
      ctx.shadowBlur = 0;

      coords.forEach((p, i) => {
        const s = worldToScreen(p.x, p.y);
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 2;
        const r = 5;
        ctx.beginPath(); ctx.moveTo(s.x-r, s.y-r); ctx.lineTo(s.x+r, s.y+r); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s.x-r, s.y+r); ctx.lineTo(s.x+r, s.y-r); ctx.stroke();

        if (showNumbers) {
          ctx.fillStyle = isDarkMode ? '#ffffff' : '#0f172a';
          ctx.font = 'bold 10px Inter';
          ctx.fillText(`${i + 1}`, s.x + 10, s.y - 10);
        }
      });
    }

  };

  const drawOverlay = () => {
    const canvas = overlayCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const mousePos = mousePosRef.current;
    const currentSnapPoint = snapPointRef.current;

    if (measureMode) {
      if (currentSnapPoint) {
        const s = worldToScreen(currentSnapPoint.x, currentSnapPoint.y);
        ctx.strokeStyle = '#22c55e';
        ctx.lineWidth = 2;
        ctx.strokeRect(s.x - 8, s.y - 8, 16, 16);
      }

      if (measureStart) {
        const target = currentSnapPoint
          ? worldToScreen(currentSnapPoint.x, currentSnapPoint.y)
          : mousePos;
        ctx.setLineDash([5, 5]);
        ctx.strokeStyle = '#10b981';
        ctx.beginPath();
        ctx.moveTo(measureStart.screen.x, measureStart.screen.y);
        ctx.lineTo(target.x, target.y);
        ctx.stroke();
        ctx.setLineDash([]);

        const worldTarget = currentSnapPoint
          ? { x: currentSnapPoint.x, y: currentSnapPoint.y }
          : screenToWorld(mousePos.x, mousePos.y);
        const d = Math.hypot(
          worldTarget.x - measureStart.world.x,
          worldTarget.y - measureStart.world.y
        );
        const midX = (measureStart.screen.x + target.x) / 2;
        const midY = (measureStart.screen.y + target.y) / 2;

        ctx.fillStyle = isDarkMode ? '#0f172a' : '#ffffff';
        ctx.fillRect(midX - 30, midY - 10, 60, 20);
        ctx.strokeStyle = '#10b981';
        ctx.strokeRect(midX - 30, midY - 10, 60, 20);
        ctx.fillStyle = isDarkMode ? '#10b981' : '#047857';
        ctx.font = 'bold 10px JetBrains Mono';
        ctx.textAlign = 'center';
        ctx.fillText(d.toFixed(3), midX, midY + 4);
      }
    }

    if (!isPanning && mousePos.x > 0 && mousePos.y > 0) {
      ctx.strokeStyle = isDarkMode ? 'rgba(255, 255, 255, 0.15)' : 'rgba(15, 23, 42, 0.15)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(mousePos.x, 0);
      ctx.lineTo(mousePos.x, canvas.height);
      ctx.moveTo(0, mousePos.y);
      ctx.lineTo(canvas.width, mousePos.y);
      ctx.stroke();

      ctx.strokeStyle = isDarkMode ? 'rgba(255, 255, 255, 0.4)' : 'rgba(15, 23, 42, 0.4)';
      ctx.strokeRect(mousePos.x - 5, mousePos.y - 5, 10, 10);
    }
  };

  const drawOverlayRef = useRef(drawOverlay);
  drawOverlayRef.current = drawOverlay;

  const scheduleOverlayDraw = () => {
    if (overlayFrameRef.current !== null) return;

    overlayFrameRef.current = window.requestAnimationFrame(() => {
      overlayFrameRef.current = null;
      const { x, y } = mousePosRef.current;
      let closest: Point | null = null;
      let minDist = 20;

      if (pointerInsideRef.current) {
        coordsRef.current.forEach(point => {
          const screenPoint = worldToScreenRef.current(point.x, point.y);
          const distance = Math.hypot(screenPoint.x - x, screenPoint.y - y);
          if (distance < minDist) {
            minDist = distance;
            closest = point;
          }
        });
      }

      if (closest !== snapPointRef.current) {
        snapPointRef.current = closest;
        setSnapPoint(closest);
      }
      drawOverlayRef.current();
    });
  };

  useEffect(() => {
    const handleResize = () => {
      if (canvasRef.current && canvasRef.current.parentElement) {
        const parent = canvasRef.current.parentElement;
        const w = parent.clientWidth;
        const h = parent.clientHeight;
        if (w > 0 && h > 0) {
          canvasRef.current.width = w;
          canvasRef.current.height = h;
          if (overlayCanvasRef.current) {
            overlayCanvasRef.current.width = w;
            overlayCanvasRef.current.height = h;
          }
          draw();
          drawOverlay();
        }
      }
    };
    window.addEventListener('resize', handleResize);
    
    if (isActive) {
      const timer = setTimeout(handleResize, 60);
      return () => {
        clearTimeout(timer);
        window.removeEventListener('resize', handleResize);
      };
    } else {
      handleResize();
    }
    
    return () => window.removeEventListener('resize', handleResize);
  }, [coords, sampledPoints, entityType, isClosed, scale, offset, showNumbers, isActive, isDarkMode]);

  useEffect(() => {
    drawOverlay();
  }, [measureMode, measureStart, snapPoint, isPanning, isDarkMode]);

  useEffect(() => {
    return () => {
      if (overlayFrameRef.current !== null) {
        window.cancelAnimationFrame(overlayFrameRef.current);
      }
    };
  }, []);

  const handleMouseDown = (e: React.MouseEvent) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (measureMode) {
      const world = screenToWorld(x, y);
      const currentSnapPoint = snapPointRef.current;
      const targetWorld = currentSnapPoint ? {x: currentSnapPoint.x, y: currentSnapPoint.y} : world;
      const targetScreen = currentSnapPoint ? worldToScreen(currentSnapPoint.x, currentSnapPoint.y) : {x, y};

      if (!measureStart) {
        setMeasureStart({ screen: targetScreen, world: targetWorld });
      } else {
        setMeasureStart(null);
      }
    } else {
      setIsPanning(true);
      lastMouseRef.current = { x: e.clientX, y: e.clientY };
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    pointerInsideRef.current = true;
    mousePosRef.current = { x, y };

    if (isPanning) {
      setOffset(prev => ({
        x: prev.x + (e.clientX - lastMouseRef.current.x),
        y: prev.y + (e.clientY - lastMouseRef.current.y)
      }));
      lastMouseRef.current = { x: e.clientX, y: e.clientY };
    }

    scheduleOverlayDraw();
  };

  const handleMouseUp = () => setIsPanning(false);

  const handleMouseLeave = () => {
    handleMouseUp();
    pointerInsideRef.current = false;
    mousePosRef.current = { x: 0, y: 0 };
    scheduleOverlayDraw();
  };

  const handleWheel = (e: React.WheelEvent) => {
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    setScale(prev => Math.max(0.1, Math.min(prev * factor, 20)));
  };

  const resetView = () => {
    setScale(1.0);
    setOffset({ x: 0, y: 0 });
  };

  const handleSync = async () => {
    if (syncStatus === 'modified' && polylineHandle && !isDeletedInCadRef.current) {
      setIsSyncing(true);
      try {
        const res = await CADService.getTrackedPolyline(polylineHandle);
        if (res && res.exists && Array.isArray(res.coords) && res.coords.length > 0) {
          const { coordsList, closedStatus } = applyCadSnapshotAndBroadcast(res);
          const arcCount = coordsList.filter((c: Point) => Math.abs(c.bulge || 0) > 1e-7).length;
          addToast(
            `Polyligne actualisée dans toutes les vues (${coordsList.length} sommets${arcCount > 0 ? `, ${arcCount} arc(s)` : ''} • ${closedStatus ? 'Fermée' : 'Ouverte'}).`,
            'success'
          );
          return;
        }
        isDeletedInCadRef.current = true;
      } catch (e) {
        addToast(`Mise à jour impossible : ${getErrorMessage(e)}`, 'error');
        return;
      } finally {
        setIsSyncing(false);
      }
    }
    await fetchData();
  };

  return (
    <div className="relative w-full h-[calc(100vh-64px)] bg-white dark:bg-[#020202] overflow-hidden group/canvas">
      
      <div 
        className={`absolute top-6 left-1/2 flex items-center gap-1 p-1.5 bg-white/90 dark:bg-slate-900/80 backdrop-blur-xl border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl z-30 ${isDraggingToolbar ? '' : 'transition-all duration-500'} ${showToolbar ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'}`}
        style={{ 
          transform: `translate(calc(-50% + ${toolbarOffset.x}px), ${showToolbar ? toolbarOffset.y : toolbarOffset.y - 16}px)`
        }}
      >
        <div 
          className="px-2 text-slate-500 dark:text-slate-400 cursor-grab active:cursor-grabbing"
          onMouseDown={handleToolbarMouseDown}
        >
          <GripVertical size={16} />
        </div>
        <button onClick={() => setShowToolbar(false)} className="p-2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-all" title="Close Toolbar">
          <X size={16} />
        </button>
      </div>

      <canvas 
        ref={canvasRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseLeave}
        onWheel={handleWheel}
        className="absolute inset-0 w-full h-full cursor-none"
      />
      <canvas
        ref={overlayCanvasRef}
        aria-hidden="true"
        className="absolute inset-0 w-full h-full pointer-events-none"
      />

      <div className="absolute top-6 left-6 flex items-center gap-3 p-3 pl-4 bg-white/90 dark:bg-slate-900/80 backdrop-blur-xl border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl z-20">
        <div className={`w-2 h-2 rounded-full ${syncStatus === 'synced' ? 'bg-emerald-500 animate-pulse' : syncStatus === 'modified' ? 'bg-red-500' : 'bg-slate-500'}`} />
        <div className="flex flex-col">
          <span className="text-[10px] font-black text-slate-900 dark:text-slate-100 tracking-widest uppercase">Polyline.Engine</span>
          <span className={`text-[9px] font-mono uppercase tracking-tighter ${syncStatus === 'synced' ? 'text-emerald-400' : syncStatus === 'modified' ? 'text-red-400' : 'text-slate-400'}`}>
            {coords.length > 0 ? `Active: ${coords.length} pts | Closed: ${isClosed ? 'Yes' : 'No'}` : 'No Data Loaded'}
          </span>
        </div>
      </div>

      <div className="absolute top-6 left-1/2 -translate-x-1/2 z-20 w-[400px]">
        <button 
          onClick={() => setShowToolbar(!showToolbar)}
          className={`w-full py-2.5 rounded-2xl text-[10px] font-black transition-all border shadow-2xl tracking-widest ${showToolbar ? 'bg-emerald-500 text-slate-950 border-emerald-400' : 'bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl text-slate-900 dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:border-emerald-500/50'}`}
        >
          {showToolbar ? 'CLOSE TOOLBAR' : 'DRAWING TOOLBAR'}
        </button>
      </div>

      <div className="absolute top-6 right-6 w-56 p-5 bg-white/95 dark:bg-slate-900/80 backdrop-blur-xl border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl z-20 flex flex-col gap-5">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800/50 pb-3">
           <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">View Params</span>
           <Layers size={14} className="text-slate-400 dark:text-slate-600" />
        </div>
        
        <div className="flex items-center justify-between group">
          <span className="text-[11px] font-bold text-slate-600 dark:text-slate-400 group-hover:text-slate-900 dark:group-hover:text-slate-200 transition-colors">Show Numbers</span>
          <button 
            onClick={() => setShowNumbers(!showNumbers)}
            className={`w-10 h-5 rounded-full relative transition-all ${showNumbers ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-800'}`}
          >
            <div className={`absolute top-1 w-3 h-3 bg-white rounded-full transition-all ${showNumbers ? 'right-1' : 'left-1'}`} />
          </button>
        </div>

        <div className="flex items-center justify-between group">
          <span className="text-[11px] font-bold text-slate-600 dark:text-slate-400 group-hover:text-slate-900 dark:group-hover:text-slate-200 transition-colors">Polyligne Fermée</span>
          <button 
            onClick={() => {
              const newClosedStatus = !isClosed;
              setIsClosed(newClosedStatus);
              persistAndBroadcast({ isClosed: newClosedStatus });
            }}
            className={`w-10 h-5 rounded-full relative transition-all ${isClosed ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-800'}`}
          >
            <div className={`absolute top-1 w-3 h-3 bg-white rounded-full transition-all ${isClosed ? 'right-1' : 'left-1'}`} />
          </button>
        </div>

        <button 
          onClick={() => setMeasureMode(!measureMode)}
          className={`w-full py-2.5 rounded-xl text-[10px] font-black transition-all flex items-center justify-center gap-2 border ${measureMode ? 'bg-emerald-500 text-slate-950 border-emerald-400' : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:border-emerald-500/50 hover:text-slate-900 dark:hover:text-slate-200'}`}
        >
          <Ruler size={14} />
          {measureMode ? 'STOP MEASURE' : 'MEASURE TOOL'}
        </button>
      </div>

      <div className="absolute bottom-28 left-6 p-1 bg-white/90 dark:bg-slate-900/80 backdrop-blur-xl border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl z-20 flex divide-x divide-slate-200 dark:divide-slate-800">
        <div className="px-5 py-3 flex flex-col items-center">
          <span className="text-[8px] font-black text-slate-500 uppercase mb-1">Elements</span>
          <span className="text-sm font-black text-slate-900 dark:text-slate-100 mono">{coords.length.toString().padStart(2, '0')}</span>
        </div>
        <div className="px-5 py-3 flex flex-col items-center">
          <span className="text-[8px] font-black text-slate-500 uppercase mb-1">Total Length</span>
          <span className="text-sm font-black text-emerald-400 mono">{totalLength.toFixed(2)}</span>
        </div>
        <div className="px-5 py-3 flex flex-col items-center">
          <span className="text-[8px] font-black text-slate-500 uppercase mb-1">Source</span>
          <span className="text-[10px] font-black text-amber-500 tracking-tighter uppercase">
            {syncStatus === 'synced' ? 'AUTOCAD' : syncStatus === 'modified' ? 'MODIFIÉ' : 'CACHE LOCAL'}
          </span>
        </div>
      </div>

      <div className="absolute bottom-28 right-6 flex flex-col gap-2 z-20">
        <button onClick={() => setScale(prev => prev * 1.2)} className="p-3 bg-white/90 dark:bg-slate-900/80 backdrop-blur-xl border border-slate-200 dark:border-slate-800 rounded-xl text-slate-500 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:border-emerald-500 transition-all shadow-xl"><ZoomIn size={18} /></button>
        <button onClick={() => setScale(prev => prev * 0.8)} className="p-3 bg-white/90 dark:bg-slate-900/80 backdrop-blur-xl border border-slate-200 dark:border-slate-800 rounded-xl text-slate-500 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:border-emerald-500 transition-all shadow-xl"><ZoomOut size={18} /></button>
        <button onClick={resetView} className="p-3 bg-white/90 dark:bg-slate-900/80 backdrop-blur-xl border border-slate-200 dark:border-slate-800 rounded-xl text-slate-500 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:border-emerald-500 transition-all shadow-xl"><Maximize2 size={18} /></button>
      </div>

      <div className="absolute bottom-6 left-1/2 -translate-x-1/2 w-[90%] max-w-4xl p-3 bg-white/95 dark:bg-slate-900/90 backdrop-blur-xl border border-slate-200 dark:border-slate-700 rounded-3xl flex items-center justify-between gap-4 z-40 shadow-2xl">
        <div className="pl-3 text-[9px] font-mono text-slate-500 dark:text-slate-400 truncate">{activeFile || 'Aucun dessin actif'}</div>
        <button 
          onClick={handleSync}
          disabled={isSyncing}
          title={
            syncStatus === 'modified'
              ? 'La polyligne a changé dans AutoCAD : cliquez pour actualiser toutes les vues'
              : 'Lire ou actualiser la polyligne depuis AutoCAD'
          }
          className={`rounded-2xl font-black text-[11px] tracking-widest px-6 py-3 transition-all shadow-lg flex items-center gap-2 active:scale-95 border ${
            syncStatus === 'modified' 
              ? 'animate-neon-red-btn border-red-300 text-white' 
              : syncStatus === 'synced'
                ? 'bg-emerald-500 border-emerald-400 text-slate-950 shadow-emerald-500/20 hover:bg-emerald-400'
                : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-500/50'
          }`}
        >
          {syncStatus === 'modified' ? (
            <AlertOctagon size={16} />
          ) : (
            <RefreshCw size={16} className={isSyncing ? 'animate-spin' : ''} />
          )}
          {syncStatus === 'modified'
            ? 'POLYLIGNE MODIFIÉE • METTRE À JOUR'
            : syncStatus === 'synced'
              ? 'SYNCED WITH AUTOCAD'
              : 'READ POLYLINE FROM AUTOCAD'}
        </button>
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
