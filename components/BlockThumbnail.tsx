import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Box } from 'lucide-react';
import {
  getCachedAssetPreview,
  getCachedBlockPreview,
  PreviewData,
  requestAssetPreview,
  requestBlockPreview,
  subscribePreviewInvalidation,
} from '../utils/blockPreviewLoader';

type ParsedShape =
  | { tag: 'line'; x1: string; y1: string; x2: string; y2: string; stroke: string; strokeWidth: string }
  | { tag: 'circle'; cx: string; cy: string; r: string; stroke: string; strokeWidth: string }
  | { tag: 'polyline'; points: string; stroke: string; strokeWidth: string }
  | {
      tag: 'polygon';
      points: string;
      stroke: string;
      strokeWidth: string;
      fill: string;
      fillOpacity?: string;
    };

const PARSED_SVG_CACHE = new Map<string, ParsedShape[]>();

function parsePreviewSvgShapes(svgMarkup: string): ParsedShape[] {
  if (!svgMarkup) return [];
  const cached = PARSED_SVG_CACHE.get(svgMarkup);
  if (cached) return cached;

  const shapes: ParsedShape[] = [];
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgMarkup, 'image/svg+xml');
    const root = doc.documentElement;
    if (!root || root.nodeName.toLowerCase() !== 'svg') return [];

    for (const child of Array.from(root.children)) {
      const tag = child.tagName.toLowerCase();
      const stroke = child.getAttribute('stroke') || 'currentColor';
      const strokeWidth = child.getAttribute('stroke-width') || '1.45';

      if (tag === 'line') {
        shapes.push({
          tag: 'line',
          x1: child.getAttribute('x1') || '0',
          y1: child.getAttribute('y1') || '0',
          x2: child.getAttribute('x2') || '0',
          y2: child.getAttribute('y2') || '0',
          stroke,
          strokeWidth,
        });
      } else if (tag === 'circle') {
        shapes.push({
          tag: 'circle',
          cx: child.getAttribute('cx') || '50',
          cy: child.getAttribute('cy') || '50',
          r: child.getAttribute('r') || '1',
          stroke,
          strokeWidth,
        });
      } else if (tag === 'polyline') {
        const points = child.getAttribute('points') || '';
        if (points) shapes.push({ tag: 'polyline', points, stroke, strokeWidth });
      } else if (tag === 'polygon') {
        const points = child.getAttribute('points') || '';
        if (points) {
          shapes.push({
            tag: 'polygon',
            points,
            stroke,
            strokeWidth,
            fill: child.getAttribute('fill') || 'none',
            fillOpacity: child.getAttribute('fill-opacity') || undefined,
          });
        }
      }
    }
  } catch {
    return [];
  }

  if (PARSED_SVG_CACHE.size > 600) {
    const firstKey = PARSED_SVG_CACHE.keys().next().value;
    if (firstKey) PARSED_SVG_CACHE.delete(firstKey);
  }
  PARSED_SVG_CACHE.set(svgMarkup, shapes);
  return shapes;
}

interface BlockThumbnailProps {
  mode?: 'block' | 'asset';
  blockName?: string;
  docKey?: string;
  asset?: {
    key: string;
    id?: string;
    filePath?: string;
    path?: string;
  };
  className?: string;
  iconSize?: number;
  showOriginCrosshair?: boolean;
  fallback?: React.ReactNode;
  eager?: boolean;
  inlinePreview?: { svg: string; originX?: number; originY?: number } | null;
}

export const BlockThumbnail: React.FC<BlockThumbnailProps> = ({
  mode = 'block',
  blockName = '',
  docKey = '',
  asset,
  className = '',
  iconSize = 18,
  showOriginCrosshair = false,
  fallback,
  eager = false,
  inlinePreview = null,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [isVisible, setIsVisible] = useState(eager || !!inlinePreview);
  const [refreshTick, setRefreshTick] = useState(0);

  const initialCached = useMemo(() => {
    if (inlinePreview) {
      return {
        svg: inlinePreview.svg || '',
        originX: inlinePreview.originX ?? 50,
        originY: inlinePreview.originY ?? 50,
        entityCount: 0,
        truncated: false,
        source: 'inline',
      };
    }
    if (mode === 'asset') {
      return asset?.key ? getCachedAssetPreview(asset.key) : null;
    }
    return blockName ? getCachedBlockPreview(docKey, blockName) : null;
  }, [inlinePreview, mode, asset?.key, docKey, blockName, refreshTick]);

  const [preview, setPreview] = useState<PreviewData | null>(initialCached);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setPreview(initialCached);
  }, [initialCached]);

  useEffect(() => {
    return subscribePreviewInvalidation(() => setRefreshTick((t) => t + 1));
  }, []);

  useEffect(() => {
    if (eager) {
      setIsVisible(true);
      return;
    }
    const el = hostRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setIsVisible(true);
          obs.disconnect();
        }
      },
      { rootMargin: '120px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [eager, blockName, asset?.key, docKey]);

  useEffect(() => {
    if (inlinePreview) return;
    if (!isVisible) return;
    if (mode === 'block' && !blockName.trim()) return;
    if (mode === 'asset' && !asset?.key) return;

    const cachedNow =
      mode === 'asset'
        ? asset?.key
          ? getCachedAssetPreview(asset.key)
          : null
        : getCachedBlockPreview(docKey, blockName);

    if (cachedNow) {
      setPreview(cachedNow);
      return;
    }

    let alive = true;
    setLoading(true);
    const promise =
      mode === 'asset' && asset
        ? requestAssetPreview(asset)
        : requestBlockPreview(docKey, blockName);

    promise
      .then((res) => {
        if (!alive) return;
        setPreview(res);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [isVisible, mode, docKey, blockName, asset?.key, asset?.id, asset?.filePath, asset?.path, refreshTick]);

  const shapes = useMemo(() => (preview?.svg ? parsePreviewSvgShapes(preview.svg) : []), [preview?.svg]);

  return (
    <div
      ref={hostRef}
      className={`relative flex items-center justify-center overflow-hidden select-none ${className}`}
    >
      {shapes.length > 0 ? (
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="xMidYMid meet"
          className="h-full w-full text-slate-700 dark:text-slate-200"
          aria-hidden="true"
        >
          {shapes.map((shape, idx) => {
            if (shape.tag === 'line') {
              return (
                <line
                  key={idx}
                  x1={shape.x1}
                  y1={shape.y1}
                  x2={shape.x2}
                  y2={shape.y2}
                  stroke={shape.stroke}
                  strokeWidth={shape.strokeWidth}
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              );
            }
            if (shape.tag === 'circle') {
              return (
                <circle
                  key={idx}
                  cx={shape.cx}
                  cy={shape.cy}
                  r={shape.r}
                  fill="none"
                  stroke={shape.stroke}
                  strokeWidth={shape.strokeWidth}
                  vectorEffect="non-scaling-stroke"
                />
              );
            }
            if (shape.tag === 'polyline') {
              return (
                <polyline
                  key={idx}
                  points={shape.points}
                  fill="none"
                  stroke={shape.stroke}
                  strokeWidth={shape.strokeWidth}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              );
            }
            return (
              <polygon
                key={idx}
                points={shape.points}
                fill={shape.fill}
                fillOpacity={shape.fillOpacity}
                stroke={shape.stroke}
                strokeWidth={shape.strokeWidth}
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
          {showOriginCrosshair && preview && (
            <g opacity="0.85">
              <circle
                cx={preview.originX}
                cy={preview.originY}
                r="4"
                fill="none"
                stroke="#06b6d4"
                strokeWidth="1.25"
                vectorEffect="non-scaling-stroke"
              />
              <line
                x1={preview.originX - 7}
                y1={preview.originY}
                x2={preview.originX + 7}
                y2={preview.originY}
                stroke="#06b6d4"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
              <line
                x1={preview.originX}
                y1={preview.originY - 7}
                x2={preview.originX}
                y2={preview.originY + 7}
                stroke="#06b6d4"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
            </g>
          )}
        </svg>
      ) : loading ? (
        <div className="h-3/5 w-3/5 rounded-md bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
      ) : (
        fallback ?? <Box size={iconSize} className="opacity-45" />
      )}
    </div>
  );
};

export default BlockThumbnail;
