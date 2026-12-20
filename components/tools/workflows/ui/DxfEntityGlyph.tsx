import React from 'react';

interface DxfEntityGlyphProps {
  entityType: string;
  size?: number;
  className?: string;
}

/**
 * Glyphes filaires SVG vectoriels inspirés du dessin technique AutoCAD
 * pour représenter chacune des 26 familles d'entités DXF.
 */
export const DxfEntityGlyph: React.FC<DxfEntityGlyphProps> = ({
  entityType,
  size = 20,
  className = '',
}) => {
  const key = String(entityType || 'ALL').trim().toUpperCase();

  const renderShape = () => {
    switch (key) {
      case 'POLYLINE':
        return (
          <>
            <polyline points="4,18 9,8 16,13 20,6" />
            <circle cx="4" cy="18" r="1.4" fill="currentColor" />
            <circle cx="9" cy="8" r="1.4" fill="currentColor" />
            <circle cx="16" cy="13" r="1.4" fill="currentColor" />
            <circle cx="20" cy="6" r="1.4" fill="currentColor" />
          </>
        );
      case 'LINE':
        return (
          <>
            <line x1="4" y1="19" x2="20" y2="5" />
            <circle cx="4" cy="19" r="1.3" fill="currentColor" />
            <circle cx="20" cy="5" r="1.3" fill="currentColor" />
          </>
        );
      case 'CIRCLE':
        return (
          <>
            <circle cx="12" cy="12" r="7.5" />
            <line x1="12" y1="10.2" x2="12" y2="13.8" />
            <line x1="10.2" y1="12" x2="13.8" y2="12" />
          </>
        );
      case 'ARC':
        return (
          <>
            <path d="M5 17 A 8.5 8.5 0 0 1 19 8" />
            <line x1="12" y1="16" x2="12" y2="18" opacity="0.45" />
            <line x1="11" y1="17" x2="13" y2="17" opacity="0.45" />
          </>
        );
      case 'ELLIPSE':
        return (
          <>
            <ellipse cx="12" cy="12" rx="8.5" ry="5" transform="rotate(-18 12 12)" />
            <circle cx="12" cy="12" r="1" fill="currentColor" />
          </>
        );
      case 'SPLINE':
        return (
          <>
            <path d="M3 16 C 7 4, 15 21, 21 7" />
            <circle cx="7" cy="9" r="1" fill="currentColor" opacity="0.6" />
            <circle cx="16" cy="15" r="1" fill="currentColor" opacity="0.6" />
          </>
        );
      case 'BLOCK':
        return (
          <>
            <rect x="4" y="4" width="16" height="16" rx="1.5" strokeDasharray="2.5 1.8" />
            <rect x="8.5" y="8.5" width="7" height="7" />
            <circle cx="12" cy="12" r="1.2" fill="currentColor" />
          </>
        );
      case 'ATTDEF':
        return (
          <>
            <rect x="3.5" y="6.5" width="17" height="11" rx="1.5" />
            <line x1="6.5" y1="10.5" x2="14" y2="10.5" />
            <line x1="6.5" y1="14" x2="17.5" y2="14" opacity="0.65" />
            <circle cx="17.5" cy="10.5" r="1" fill="currentColor" />
          </>
        );
      case 'TEXT':
        return (
          <>
            <line x1="5" y1="6.5" x2="19" y2="6.5" />
            <line x1="12" y1="6.5" x2="12" y2="18.5" />
            <line x1="9" y1="18.5" x2="15" y2="18.5" />
          </>
        );
      case 'MTEXT':
        return (
          <>
            <rect x="3.5" y="5" width="17" height="14" rx="1.2" strokeDasharray="2 2" opacity="0.55" />
            <line x1="6.5" y1="9" x2="17.5" y2="9" />
            <line x1="6.5" y1="12.5" x2="16" y2="12.5" />
            <line x1="6.5" y1="16" x2="12.5" y2="16" />
          </>
        );
      case 'DIMENSION':
        return (
          <>
            <line x1="5" y1="6" x2="5" y2="18" />
            <line x1="19" y1="6" x2="19" y2="18" />
            <line x1="5" y1="12" x2="19" y2="12" />
            <polyline points="8,9.5 5,12 8,14.5" />
            <polyline points="16,9.5 19,12 16,14.5" />
          </>
        );
      case 'MLEADER':
        return (
          <>
            <polyline points="4,18 10,8 20,8" />
            <polyline points="4,14 4,18 8,17" />
            <line x1="12.5" y1="11.5" x2="19" y2="11.5" opacity="0.7" />
          </>
        );
      case 'LEADER':
        return (
          <>
            <polyline points="5,18 12,8 19,8" />
            <polygon points="5,18 9,15.5 6.5,13.5" fill="currentColor" stroke="none" />
          </>
        );
      case 'TABLE':
        return (
          <>
            <rect x="3.5" y="4.5" width="17" height="15" rx="1" />
            <line x1="3.5" y1="9" x2="20.5" y2="9" />
            <line x1="3.5" y1="14" x2="20.5" y2="14" />
            <line x1="10" y1="9" x2="10" y2="19.5" />
            <line x1="15.5" y1="9" x2="15.5" y2="19.5" />
          </>
        );
      case 'POINT':
        return (
          <>
            <line x1="7" y1="7" x2="17" y2="17" />
            <line x1="17" y1="7" x2="7" y2="17" />
            <circle cx="12" cy="12" r="2.2" />
          </>
        );
      case 'XLINE':
        return (
          <>
            <line x1="2" y1="18" x2="22" y2="6" strokeDasharray="3 2" />
            <circle cx="12" cy="12" r="1.6" fill="currentColor" />
            <line x1="3" y1="6" x2="21" y2="18" strokeDasharray="3 2" opacity="0.4" />
          </>
        );
      case 'HATCH':
        return (
          <>
            <rect x="4" y="4" width="16" height="16" rx="1" />
            <line x1="4" y1="10" x2="10" y2="4" />
            <line x1="4" y1="16" x2="16" y2="4" />
            <line x1="8" y1="20" x2="20" y2="8" />
            <line x1="14" y1="20" x2="20" y2="14" />
          </>
        );
      case 'WIPEOUT':
        return (
          <>
            <line x1="3" y1="6" x2="21" y2="18" opacity="0.35" />
            <line x1="3" y1="18" x2="21" y2="6" opacity="0.35" />
            <rect x="6" y="7" width="12" height="10" rx="1" fill="currentColor" fillOpacity="0.16" />
          </>
        );
      case 'SOLID':
        return <polygon points="4,18 9,6 20,6 16,18" fill="currentColor" fillOpacity="0.28" />;
      case 'REGION':
        return (
          <>
            <path d="M5 7 L14 4 L20 10 L17 19 L6 17 Z" fill="currentColor" fillOpacity="0.12" />
            <circle cx="12" cy="12" r="2.5" strokeDasharray="1.8 1.5" />
          </>
        );
      case '3DSOLID':
        return (
          <>
            <polygon points="12,3 20,7.5 20,16.5 12,21 4,16.5 4,7.5" />
            <polyline points="4,7.5 12,12 20,7.5" />
            <line x1="12" y1="12" x2="12" y2="21" />
          </>
        );
      case 'SURFACE':
        return (
          <>
            <path d="M3 16 Q 9 10, 12 13 T 21 9" />
            <path d="M3 11 Q 9 5, 12 8 T 21 4" opacity="0.7" />
            <line x1="3" y1="11" x2="3" y2="16" />
            <line x1="12" y1="8" x2="12" y2="13" opacity="0.7" />
            <line x1="21" y1="4" x2="21" y2="9" />
          </>
        );
      case '3DFACE':
        return (
          <>
            <polygon points="4,17 10,6 20,8 17,19" />
            <line x1="10" y1="6" x2="17" y2="19" strokeDasharray="2 1.8" opacity="0.75" />
          </>
        );
      case 'VIEWPORT':
        return (
          <>
            <rect x="3.5" y="5" width="17" height="14" rx="1" />
            <rect x="6" y="7.5" width="12" height="9" strokeDasharray="2 1.5" opacity="0.7" />
            <circle cx="12" cy="12" r="1.8" />
          </>
        );
      case 'IMAGE':
        return (
          <>
            <rect x="3.5" y="5" width="17" height="14" rx="1.2" />
            <polyline points="4.5,16 9.5,11 13.5,15 16.5,12 19.5,15.5" />
            <circle cx="8.5" cy="9" r="1.3" fill="currentColor" stroke="none" />
          </>
        );
      default:
        // ALL
        return (
          <>
            <rect x="4" y="4" width="7" height="7" rx="1" />
            <circle cx="16.5" cy="7.5" r="3.5" />
            <polygon points="7.5,13 11,20 4,20" />
            <line x1="13.5" y1="19" x2="20" y2="14" />
          </>
        );
    }
  };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {renderShape()}
    </svg>
  );
};
