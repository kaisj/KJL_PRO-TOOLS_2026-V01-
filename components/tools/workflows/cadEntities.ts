/**
 * Catalogue complet des 26 familles d'entités AutoCAD DXF (alias FR/EN, noms DXF réels, catégories).
 * Inspiré du catalogue KJL_CADWORKFOLOW2_-ULTIMATE-2027_V4_GM, sans dépendance externe.
 */
export interface CadEntityMeta {
  value: string;
  label: string;
  dxf: string[];
  category: string;
  aliases: string[];
}

const E = (
  value: string,
  label: string,
  dxf: string[],
  category: string,
  aliases: string[]
): CadEntityMeta => ({ value, label, dxf, category, aliases });

export const CAD_ENTITY_CATALOG: CadEntityMeta[] = [
  E('ALL', 'Tous les objets (*)', ['*'], 'Tous', [
    'tout',
    'toutes les entites',
    'toutes entites',
    'entites',
    'entite',
    'objets',
    'objet',
  ]),
  E('POLYLINE', 'Polylignes (LWPOLYLINE)', ['LWPOLYLINE', 'POLYLINE'], 'Courbes & 2D', [
    'polyligne',
    'polylignes',
    'polyline',
    'polylines',
    'lwpolyline',
    'lwpolylines',
    'pline',
  ]),
  E('LINE', 'Lignes (LINE)', ['LINE'], 'Courbes & 2D', [
    'ligne',
    'lignes',
    'line',
    'lines',
    'segment',
    'segments',
  ]),
  E('CIRCLE', 'Cercles (CIRCLE)', ['CIRCLE'], 'Courbes & 2D', [
    'cercle',
    'cercles',
    'circle',
    'circles',
  ]),
  E('ARC', 'Arcs (ARC)', ['ARC'], 'Courbes & 2D', ['arc', 'arcs', 'arc de cercle']),
  E('ELLIPSE', 'Ellipses (ELLIPSE)', ['ELLIPSE'], 'Courbes & 2D', ['ellipse', 'ellipses']),
  E('SPLINE', 'Splines / NURBS (SPLINE)', ['SPLINE'], 'Courbes & 2D', [
    'spline',
    'splines',
    'splaine',
    'splaines',
    'nurbs',
  ]),
  E('BLOCK', 'Blocs / Références (INSERT)', ['INSERT'], 'Blocs & Références', [
    'bloc',
    'blocs',
    'block',
    'blocks',
    'insert',
    'symbole',
    'symboles',
  ]),
  E('ATTDEF', 'Définitions d’attribut (ATTDEF)', ['ATTDEF'], 'Blocs & Références', [
    'attdef',
    'attdefs',
    'definition d attribut',
    'definitions d attribut',
    'definition attribut',
  ]),
  E('TEXT', 'Textes simples (TEXT)', ['TEXT', 'MTEXT'], 'Annotations & Tableaux', [
    'texte',
    'textes',
    'text',
    'texts',
    'dbtext',
    'dtext',
  ]),
  E('MTEXT', 'Textes multilignes (MTEXT)', ['MTEXT'], 'Annotations & Tableaux', [
    'mtext',
    'mtexts',
    'mtexte',
    'mtextes',
    'texte multiligne',
    'textes multilignes',
  ]),
  E('DIMENSION', 'Cotations (DIMENSION)', ['DIMENSION'], 'Annotations & Tableaux', [
    'cotation',
    'cotations',
    'cote',
    'cotes',
    'dimension',
    'dimensions',
    'dim',
  ]),
  E('MLEADER', 'Repères multiples (MULTILEADER)', ['MULTILEADER'], 'Annotations & Tableaux', [
    'mleader',
    'mleaders',
    'multileader',
    'multirepere',
    'multireperes',
    'repere multiple',
    'reperes multiples',
    'repere',
    'reperes',
  ]),
  E('LEADER', 'Lignes de repère (LEADER)', ['LEADER'], 'Annotations & Tableaux', [
    'leader',
    'leaders',
    'ligne de repere',
    'lignes de repere',
    'qleader',
  ]),
  E('TABLE', 'Tableaux AutoCAD (ACAD_TABLE)', ['ACAD_TABLE'], 'Annotations & Tableaux', [
    'tableau autocad',
    'tableaux autocad',
    'acad_table',
    'acdbtable',
    'table autocad',
  ]),
  E('POINT', 'Points (POINT)', ['POINT'], 'Points & Construction', [
    'point topo',
    'points topo',
    'dbpoint',
    'acad_point',
    'point',
    'points',
  ]),
  E('XLINE', 'Droites de construction (XLINE)', ['XLINE', 'RAY'], 'Points & Construction', [
    'xline',
    'xlines',
    'droite infinie',
    'droites infinies',
    'droite de construction',
    'droites de construction',
    'ray',
  ]),
  E('HATCH', 'Hachures (HATCH)', ['HATCH', 'MPOLYGON'], 'Hachures & Masques', [
    'hachure',
    'hachures',
    'hatch',
    'hatches',
    'remplissage',
    'remplissages',
  ]),
  E('WIPEOUT', 'Masques (WIPEOUT)', ['WIPEOUT'], 'Hachures & Masques', [
    'wipeout',
    'wipeouts',
    'masque',
    'masques',
  ]),
  E('SOLID', 'Solides 2D (SOLID)', ['SOLID', 'TRACE'], 'Hachures & Masques', [
    'solide 2d',
    'solides 2d',
    'solid 2d',
    'trace',
  ]),
  E('REGION', 'Régions (REGION)', ['REGION'], '3D & Maillages', ['region', 'regions']),
  E('3DSOLID', 'Solides 3D (3DSOLID)', ['3DSOLID'], '3D & Maillages', [
    '3dsolid',
    '3dsolids',
    'solide 3d',
    'solides 3d',
    'volume 3d',
    'volumes 3d',
  ]),
  E(
    'SURFACE',
    'Surfaces 3D (SURFACE)',
    ['SURFACE', 'PLANESURFACE', 'EXTRUDEDSURFACE', 'LOFTEDSURFACE'],
    '3D & Maillages',
    ['surface 3d', 'surfaces 3d', 'surface nurbs']
  ),
  E('3DFACE', 'Faces 3D / Maillages (3DFACE)', ['3DFACE', 'MESH', 'POLYFACE'], '3D & Maillages', [
    '3dface',
    '3dfaces',
    'face 3d',
    'faces 3d',
    'maillage',
    'maillages',
    'mesh',
  ]),
  E('VIEWPORT', 'Fenêtres de présentation (VIEWPORT)', ['VIEWPORT'], 'Présentation & Raster', [
    'viewport',
    'viewports',
    'fenetre de presentation',
    'fenetres de presentation',
  ]),
  E('IMAGE', 'Images raster (IMAGE)', ['IMAGE'], 'Présentation & Raster', [
    'image',
    'images',
    'raster',
  ]),
];

export const VALID_CAD_ENTITY_VALUES = new Set<string>(
  CAD_ENTITY_CATALOG.map((e) => e.value)
);

export const CAD_ENTITY_CATEGORIES: Array<{
  category: string;
  items: CadEntityMeta[];
}> = (() => {
  const map = new Map<string, CadEntityMeta[]>();
  for (const meta of CAD_ENTITY_CATALOG) {
    if (!map.has(meta.category)) map.set(meta.category, []);
    map.get(meta.category)!.push(meta);
  }
  return Array.from(map.entries()).map(([category, items]) => ({ category, items }));
})();

function foldText(s: string): string {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface DetectedCadEntity {
  value: string;
  dxf: string;
  meta: CadEntityMeta;
  alias: string;
}

/**
 * Détecte le type d'entité AutoCAD mentionné dans une phrase FR/EN (accents ignorés, mots entiers).
 * L'alias le plus long gagne ; « ALL » n'est jamais retenu si une famille précise est présente.
 * Ignore les tournures « point(s) d'insertion / de base » qui décrivent les coordonnées d'un bloc.
 */
export function detectCadEntityType(text: string): DetectedCadEntity | null {
  const t = foldText(text)
    // Strip geometric phrases that mention "point" without targeting POINT entities
    .replace(/\bpoints?\s+d['’ ]?insertion\b/g, ' ')
    .replace(/\bpoints?\s+de\s+base\b/g, ' ')
    .replace(/\bpoints?\s+d['’ ]?accrochage\b/g, ' ')
    .replace(/\blignes?\s+de\s+tableau\b/g, ' ');

  let best: DetectedCadEntity | null = null;
  for (const meta of CAD_ENTITY_CATALOG) {
    if (meta.value === 'ALL') continue;
    for (const alias of meta.aliases) {
      const re = new RegExp(`(^|[^a-z0-9_])${escapeRe(alias)}(?![a-z0-9_])`);
      if (!re.test(t)) continue;
      if (!best || alias.length > best.alias.length) {
        best = { value: meta.value, dxf: meta.dxf[0], meta, alias };
      }
    }
  }
  return best;
}

export function getCadEntityMeta(value: string): CadEntityMeta | undefined {
  const upper = String(value || '').trim().toUpperCase();
  return CAD_ENTITY_CATALOG.find((e) => e.value === upper);
}

/** Renvoie la liste DXF (séparée par virgules) utilisée par ssget `(0 . "...")`. */
export function entityTypeToDxf(value: string): string {
  const upper = String(value || '').trim().toUpperCase();
  if (!upper || upper === 'ALL') return '*';
  const meta = getCadEntityMeta(upper);
  if (meta) return meta.dxf.join(',');
  return upper;
}

/** Nom lisible AutoCAD _QSELECT pour une famille d'entités. */
export function entityTypeToQSelectName(value: string): string {
  const meta = getCadEntityMeta(value);
  if (!meta || meta.value === 'ALL') return 'Multiple';
  return meta.dxf[0] === 'INSERT'
    ? 'Block Reference'
    : meta.dxf[0] === 'LWPOLYLINE'
      ? 'Polyline'
      : meta.dxf[0] === 'ACAD_TABLE'
        ? 'Table'
        : meta.label.replace(/\s*\([^)]*\)\s*$/, '');
}

export interface DxfGroupCode {
  code: number;
  label: string;
  example: string;
}

export interface CadEntityDetails {
  description: string;
  dxfGroups: DxfGroupCode[];
  properties: string[];
  promptExample: string;
  patternLabel?: string;
  patternPlaceholder?: string;
  patternDxfCode?: number;
}

const COMMON_BASE_GROUPS: DxfGroupCode[] = [
  { code: 8, label: 'Calque', example: 'VRD_EU' },
  { code: 62, label: 'Couleur ACI', example: '1 (Rouge)' },
  { code: 6, label: 'Type de ligne', example: 'ByLayer' },
];

const ENTITY_DETAILS_MAP: Record<string, CadEntityDetails> = {
  ALL: {
    description:
      'Cible toutes les entités géométriques, textuelles et références du dessin actif sans restriction de classe DXF.',
    dxfGroups: [
      { code: 0, label: 'Type d’entité', example: '*' },
      { code: 5, label: 'Handle hexadécimal', example: '2B4F' },
      ...COMMON_BASE_GROUPS,
    ],
    properties: ['Calque', 'Couleur ACI', 'Type de ligne', 'Épaisseur', 'Handle'],
    promptExample: 'chercher tout sur le calque *VRD* et colorer en jaune',
    patternLabel: 'Nom ou motif générique',
    patternPlaceholder: 'Ex: *PT*, VRD_* (vide = tout)',
  },
  POLYLINE: {
    description:
      'Polylignes 2D légères et classiques constituées de segments droits et arcs reliés, utilisées pour réseaux, axes et contours de surface.',
    dxfGroups: [
      { code: 0, label: 'Type DXF', example: 'LWPOLYLINE' },
      { code: 90, label: 'Nombre de sommets', example: '12' },
      { code: 70, label: 'Drapeau fermée', example: '1 (Fermée)' },
      { code: 43, label: 'Largeur globale', example: '0.25' },
      ...COMMON_BASE_GROUPS,
    ],
    properties: ['Longueur', 'Surface', 'Fermée / Ouverte', 'Épaisseur globale', 'Sommets', 'Calque'],
    promptExample: 'chercher les polylignes sur le calque *AEP* et colorer en cyan',
  },
  LINE: {
    description:
      'Segments rectilignes simples définis par un point de départ et un point d’arrivée en coordonnées 3D.',
    dxfGroups: [
      { code: 0, label: 'Type DXF', example: 'LINE' },
      { code: 10, label: 'Point de départ', example: '(X, Y, Z)' },
      { code: 11, label: 'Point d’arrivée', example: '(X, Y, Z)' },
      ...COMMON_BASE_GROUPS,
    ],
    properties: ['Longueur', 'Angle', 'Delta X/Y/Z', 'Calque', 'Type de ligne'],
    promptExample: 'sélectionner les lignes sur le calque AXES et passer en rouge',
  },
  CIRCLE: {
    description:
      'Cercles plans définis par un centre et un rayon, courants pour regards, percements et repères circulaires.',
    dxfGroups: [
      { code: 0, label: 'Type DXF', example: 'CIRCLE' },
      { code: 10, label: 'Centre', example: '(X, Y, Z)' },
      { code: 40, label: 'Rayon', example: '0.50' },
      ...COMMON_BASE_GROUPS,
    ],
    properties: ['Rayon', 'Diamètre', 'Circonférence', 'Surface', 'Centre X/Y', 'Calque'],
    promptExample: 'chercher les cercles et exporter un rapport récapitulatif',
  },
  ARC: {
    description:
      'Portions de cercle définies par un centre, un rayon, un angle de départ et un angle de fin.',
    dxfGroups: [
      { code: 0, label: 'Type DXF', example: 'ARC' },
      { code: 10, label: 'Centre', example: '(X, Y, Z)' },
      { code: 40, label: 'Rayon', example: '2.00' },
      { code: 50, label: 'Angle de départ', example: '0°' },
      { code: 51, label: 'Angle de fin', example: '90°' },
      ...COMMON_BASE_GROUPS,
    ],
    properties: ['Rayon', 'Angle total', 'Longueur d’arc', 'Calque', 'Couleur ACI'],
    promptExample: 'chercher les arcs sur le calque *VOIRIE* et surligner',
  },
  ELLIPSE: {
    description:
      'Ellipses complètes ou arcs elliptiques définis par un centre, le grand axe et le rapport petit/grand axe.',
    dxfGroups: [
      { code: 0, label: 'Type DXF', example: 'ELLIPSE' },
      { code: 10, label: 'Centre', example: '(X, Y, Z)' },
      { code: 11, label: 'Vecteur grand axe', example: '(5.0, 0.0, 0.0)' },
      { code: 40, label: 'Ratio petit/grand', example: '0.50' },
      ...COMMON_BASE_GROUPS,
    ],
    properties: ['Grand rayon', 'Petit rayon', 'Ratio', 'Surface', 'Calque'],
    promptExample: 'chercher les ellipses et zoomer sur les résultats',
  },
  SPLINE: {
    description:
      'Courbes lisses NURBS passant par des points de contrôle ou d’ajustement, utilisées pour courbes de niveau et tracés organiques.',
    dxfGroups: [
      { code: 0, label: 'Type DXF', example: 'SPLINE' },
      { code: 71, label: 'Degré de la courbe', example: '3' },
      { code: 73, label: 'Points de contrôle', example: '8' },
      ...COMMON_BASE_GROUPS,
    ],
    properties: ['Degré', 'Longueur', 'Fermée', 'Points de contrôle', 'Calque'],
    promptExample: 'chercher les splines sur le calque *TOPO* et colorer en vert',
  },
  BLOCK: {
    description:
      'Références de blocs insérées dans le dessin (statiques ou dynamiques), supportant nom exact, jokers et attributs.',
    dxfGroups: [
      { code: 0, label: 'Type DXF', example: 'INSERT' },
      { code: 2, label: 'Nom du bloc', example: 'PT_ECLAIRAGE' },
      { code: 10, label: 'Point d’insertion', example: '(X, Y, Z)' },
      { code: 41, label: 'Échelle X / Y / Z', example: '1.0' },
      { code: 50, label: 'Rotation', example: '45°' },
      ...COMMON_BASE_GROUPS,
    ],
    properties: ['Nom du bloc', 'Point X/Y/Z', 'Échelle', 'Rotation', 'Attributs', 'Calque'],
    promptExample: 'chercher bloc "*PT*" et colorer en rouge',
    patternLabel: 'Nom de bloc (jokers * ?)',
    patternPlaceholder: 'Ex: *PT*, VANNE_*, *door*',
    patternDxfCode: 2,
  },
  ATTDEF: {
    description:
      'Définitions d’attributs contenues dans les blocs, précisant l’étiquette, l’invite et la valeur par défaut.',
    dxfGroups: [
      { code: 0, label: 'Type DXF', example: 'ATTDEF' },
      { code: 2, label: 'Étiquette (Tag)', example: 'CODE_ELEM' },
      { code: 1, label: 'Valeur par défaut', example: 'N/A' },
      { code: 3, label: 'Invite utilisateur', example: 'Saisir code' },
      ...COMMON_BASE_GROUPS,
    ],
    properties: ['Étiquette', 'Valeur par défaut', 'Hauteur texte', 'Visible / Caché', 'Calque'],
    promptExample: 'chercher les définitions d’attribut sur le calque 0',
    patternLabel: 'Étiquette d’attribut',
    patternPlaceholder: 'Ex: CODE*, REP, REF*',
    patternDxfCode: 2,
  },
  TEXT: {
    description:
      'Textes simples monolignes (DTEXT / TEXT) pour étiquettes, repères courts et annotations rapides.',
    dxfGroups: [
      { code: 0, label: 'Type DXF', example: 'TEXT' },
      { code: 1, label: 'Contenu texte', example: 'LOT 04' },
      { code: 7, label: 'Style de texte', example: 'Standard' },
      { code: 40, label: 'Hauteur', example: '0.25' },
      ...COMMON_BASE_GROUPS,
    ],
    properties: ['Contenu', 'Hauteur', 'Style', 'Rotation', 'Justification', 'Calque'],
    promptExample: 'chercher texte "PROJET" et surligner dans AutoCAD',
    patternLabel: 'Contenu texte (jokers * ?)',
    patternPlaceholder: 'Ex: *LOT*, PROJET, DN*',
    patternDxfCode: 1,
  },
  MTEXT: {
    description:
      'Textes multilignes enrichis avec mise en forme, largeur de colonne et sauts de ligne automatiques.',
    dxfGroups: [
      { code: 0, label: 'Type DXF', example: 'MTEXT' },
      { code: 1, label: 'Contenu texte', example: 'Note technique...' },
      { code: 40, label: 'Hauteur caractère', example: '2.5' },
      { code: 41, label: 'Largeur colonne', example: '60.0' },
      ...COMMON_BASE_GROUPS,
    ],
    properties: ['Contenu', 'Hauteur', 'Largeur', 'Style', 'Justification', 'Calque'],
    promptExample: 'chercher mtext "*NOTE*" et déplacer sur le calque ANNO',
    patternLabel: 'Contenu MText',
    patternPlaceholder: 'Ex: *NOTE*, PHASE*',
    patternDxfCode: 1,
  },
  DIMENSION: {
    description:
      'Cotations linéaires, alignées, angulaires ou radiales portant une mesure géométrique et éventuellement un texte forcé.',
    dxfGroups: [
      { code: 0, label: 'Type DXF', example: 'DIMENSION' },
      { code: 1, label: 'Texte forcé', example: '2.50 m' },
      { code: 3, label: 'Style de cote', example: 'ISO-25' },
      { code: 42, label: 'Valeur mesurée', example: '2.50' },
      ...COMMON_BASE_GROUPS,
    ],
    properties: ['Valeur mesurée', 'Texte forcé', 'Style de cote', 'Calque', 'Couleur ACI'],
    promptExample: 'chercher les cotations sur le calque *COTE* et colorer en bleu',
    patternLabel: 'Valeur ou texte forcé',
    patternPlaceholder: 'Ex: 2.50, *ISO*, <> m',
    patternDxfCode: 1,
  },
  MLEADER: {
    description:
      'Repères multiples (MLeader) associant une ou plusieurs flèches à un texte ou un bloc d’annotation.',
    dxfGroups: [
      { code: 0, label: 'Type DXF', example: 'MULTILEADER' },
      { code: 304, label: 'Texte associé', example: 'REGARD EU-12' },
      { code: 340, label: 'Style MLeader', example: 'Standard' },
      ...COMMON_BASE_GROUPS,
    ],
    properties: ['Contenu texte', 'Style', 'Flèches', 'Hauteur texte', 'Calque'],
    promptExample: 'chercher les repères multiples "*EU*" et exporter en Excel',
    patternLabel: 'Texte du repère',
    patternPlaceholder: 'Ex: *EU*, REF*, R-*',
    patternDxfCode: 1,
  },
  LEADER: {
    description:
      'Lignes de repère classiques (QLeader / Leader) composées d’une flèche et de segments brisés.',
    dxfGroups: [
      { code: 0, label: 'Type DXF', example: 'LEADER' },
      { code: 3, label: 'Style de cote', example: 'Standard' },
      { code: 76, label: 'Nombre de sommets', example: '3' },
      ...COMMON_BASE_GROUPS,
    ],
    properties: ['Style', 'Flèche', 'Sommets', 'Annotation liée', 'Calque'],
    promptExample: 'chercher les lignes de repère et sélectionner dans AutoCAD',
  },
  TABLE: {
    description:
      'Tableaux natifs AutoCAD (ACAD_TABLE) organisés en lignes et colonnes pour nomenclatures et métrés intégrés au DWG.',
    dxfGroups: [
      { code: 0, label: 'Type DXF', example: 'ACAD_TABLE' },
      { code: 91, label: 'Lignes', example: '15' },
      { code: 92, label: 'Colonnes', example: '5' },
      { code: 342, label: 'Style de tableau', example: 'Standard' },
      ...COMMON_BASE_GROUPS,
    ],
    properties: ['Lignes', 'Colonnes', 'Style de tableau', 'Titre', 'Calque'],
    promptExample: 'chercher les tableaux autocad et exporter le récapitulatif',
  },
  POINT: {
    description:
      'Points géométriques isolés (DBPOINT), utilisés notamment pour levés topographiques, cotes altimétriques et jalons.',
    dxfGroups: [
      { code: 0, label: 'Type DXF', example: 'POINT' },
      { code: 10, label: 'Coordonnées X/Y/Z', example: '(102.4, 48.1, 12.3)' },
      ...COMMON_BASE_GROUPS,
    ],
    properties: ['Coordonnée X', 'Coordonnée Y', 'Altitude Z', 'Calque', 'Couleur ACI'],
    promptExample: 'chercher les points topo sur le calque *TOPO* et exporter en Excel',
  },
  XLINE: {
    description:
      'Droites infinies (XLINE) et demi-droites (RAY) utilisées comme guides d’alignement et de construction.',
    dxfGroups: [
      { code: 0, label: 'Type DXF', example: 'XLINE' },
      { code: 10, label: 'Point de base', example: '(0.0, 0.0, 0.0)' },
      { code: 11, label: 'Vecteur directeur', example: '(1.0, 0.0, 0.0)' },
      ...COMMON_BASE_GROUPS,
    ],
    properties: ['Point de base', 'Direction', 'Calque', 'Type de ligne'],
    promptExample: 'chercher les droites de construction sur le calque *CONST*',
  },
  HATCH: {
    description:
      'Hachures et remplissages unis (HATCH / MPOLYGON) associés à des contours fermés, avec motif, angle et échelle.',
    dxfGroups: [
      { code: 0, label: 'Type DXF', example: 'HATCH' },
      { code: 2, label: 'Nom du motif', example: 'ANSI31' },
      { code: 41, label: 'Échelle motif', example: '1.0' },
      { code: 52, label: 'Angle motif', example: '0°' },
      ...COMMON_BASE_GROUPS,
    ],
    properties: ['Motif', 'Échelle', 'Angle', 'Surface', 'Associativité', 'Calque'],
    promptExample: 'chercher les hachures "ANSI31" et colorer en gris',
    patternLabel: 'Nom du motif (jokers * ?)',
    patternPlaceholder: 'Ex: ANSI31, SOLID, AR-*',
    patternDxfCode: 2,
  },
  WIPEOUT: {
    description:
      'Masques opaques polygonaux qui occultent la géométrie située en arrière-plan selon l’ordre de tracé.',
    dxfGroups: [
      { code: 0, label: 'Type DXF', example: 'WIPEOUT' },
      { code: 91, label: 'Nombre de sommets', example: '4' },
      ...COMMON_BASE_GROUPS,
    ],
    properties: ['Contour', 'Ordre de tracé', 'Visibilité du cadre', 'Calque'],
    promptExample: 'chercher les masques wipeout et mettre en surbrillance',
  },
  SOLID: {
    description:
      'Faces 2D remplies à 3 ou 4 sommets (SOLID / TRACE), historiquement utilisées pour flèches et zones pleines.',
    dxfGroups: [
      { code: 0, label: 'Type DXF', example: 'SOLID' },
      { code: 10, label: 'Premier sommet', example: '(X, Y, Z)' },
      { code: 13, label: 'Quatrième sommet', example: '(X, Y, Z)' },
      ...COMMON_BASE_GROUPS,
    ],
    properties: ['Sommets', 'Surface', 'Calque', 'Couleur ACI'],
    promptExample: 'chercher les solides 2d sur le calque 0',
  },
  REGION: {
    description:
      'Zones planes 2D fermées supportant les opérations booléennes (union, soustraction, intersection) et propriétés mécaniques.',
    dxfGroups: [
      { code: 0, label: 'Type DXF', example: 'REGION' },
      { code: 70, label: 'Format ACIS', example: '1' },
      ...COMMON_BASE_GROUPS,
    ],
    properties: ['Surface', 'Périmètre', 'Centre de gravité', 'Calque'],
    promptExample: 'chercher les régions et exporter le bilan',
  },
  '3DSOLID': {
    description:
      'Volumes solides 3D paramétriques ACIS (extrusions, révolutions, booléens) pour modélisation mécanique et BIM.',
    dxfGroups: [
      { code: 0, label: 'Type DXF', example: '3DSOLID' },
      { code: 70, label: 'Version ACIS', example: '1' },
      ...COMMON_BASE_GROUPS,
    ],
    properties: ['Volume', 'Boîte englobante', 'Matériau', 'Calque', 'Couleur ACI'],
    promptExample: 'chercher les solides 3d sur le calque *STRUCT*',
  },
  SURFACE: {
    description:
      'Surfaces 3D analytiques ou NURBS sans épaisseur (planes, extrudées, lissées).',
    dxfGroups: [
      { code: 0, label: 'Type DXF', example: 'SURFACE' },
      { code: 71, label: 'Degré U/V', example: '3' },
      ...COMMON_BASE_GROUPS,
    ],
    properties: ['Aire', 'Maillage U/V', 'Matériau', 'Calque'],
    promptExample: 'chercher les surfaces 3d et zoomer sur les entités',
  },
  '3DFACE': {
    description:
      'Facettes triangulaires ou quadrilatères 3D et maillages polyfaces utilisés pour MNT et modélisation topographique.',
    dxfGroups: [
      { code: 0, label: 'Type DXF', example: '3DFACE' },
      { code: 10, label: 'Sommet 1', example: '(X, Y, Z)' },
      { code: 70, label: 'Arêtes masquées', example: '0' },
      ...COMMON_BASE_GROUPS,
    ],
    properties: ['Sommets', 'Aire facette', 'Visibilité arêtes', 'Calque'],
    promptExample: 'chercher les maillages et faces 3d sur le calque *MNT*',
  },
  VIEWPORT: {
    description:
      'Fenêtres de présentation en espace papier affichant l’espace objet à une échelle et un cadrage précis.',
    dxfGroups: [
      { code: 0, label: 'Type DXF', example: 'VIEWPORT' },
      { code: 69, label: 'ID fenêtre', example: '2' },
      { code: 40, label: 'Largeur', example: '297.0' },
      { code: 41, label: 'Hauteur', example: '210.0' },
      ...COMMON_BASE_GROUPS,
    ],
    properties: ['Échelle', 'Verrouillée', 'Dimensions', 'Calques gelés', 'Calque'],
    promptExample: 'chercher les viewports et vérifier le calque',
  },
  IMAGE: {
    description:
      'Images raster référencées (orthophotos, scans de plans, fonds cartographiques) avec position et rotation.',
    dxfGroups: [
      { code: 0, label: 'Type DXF', example: 'IMAGE' },
      { code: 10, label: 'Point d’insertion', example: '(X, Y, Z)' },
      { code: 13, label: 'Taille en pixels', example: '(4096, 2160)' },
      ...COMMON_BASE_GROUPS,
    ],
    properties: ['Fichier lié', 'Résolution', 'Échelle', 'Transparence', 'Calque'],
    promptExample: 'chercher les images raster et lister leurs calques',
  },
};

export function getCadEntityDetails(value: string): CadEntityDetails {
  const upper = String(value || 'ALL').trim().toUpperCase();
  return ENTITY_DETAILS_MAP[upper] || ENTITY_DETAILS_MAP.ALL;
}

/** Cible `source_search_cad` la plus adaptée pour une famille DXF donnée. */
export function getEntityDefaultSearchTarget(value: string): string {
  const upper = String(value || 'ALL').trim().toUpperCase();
  switch (upper) {
    case 'ALL':
      return 'all';
    case 'BLOCK':
      return 'block';
    case 'TEXT':
    case 'MTEXT':
      return 'text';
    case 'DIMENSION':
      return 'dimension';
    case 'MLEADER':
      return 'mleader';
    case 'HATCH':
      return 'hatch';
    case 'POLYLINE':
      return 'polyline';
    case 'LINE':
      return 'line';
    case 'CIRCLE':
      return 'circle';
    case 'ARC':
      return 'arc';
    default:
      return 'entity';
  }
}

/** Génère un extrait AutoLISP `(ssget "_X" ...)` prêt à copier pour une famille DXF configurée. */
export function buildEntityLispSnippet(
  value: string,
  options: { layer?: string; pattern?: string; color?: string } = {}
): string {
  const upper = String(value || 'ALL').trim().toUpperCase();
  const dxf = entityTypeToDxf(upper);
  const details = getCadEntityDetails(upper);
  const sanitize = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').trim();

  const clauses: string[] = [];
  if (dxf && dxf !== '*') {
    clauses.push(`(0 . "${sanitize(dxf)}")`);
  }
  const pat = (options.pattern || '').trim();
  if (pat && details.patternDxfCode) {
    const normalized = pat.includes('*') || pat.includes('?') ? pat : `*${pat}*`;
    clauses.push(`(${details.patternDxfCode} . "${sanitize(normalized)}")`);
  }
  const layer = (options.layer || '').trim();
  if (layer && layer !== '*') {
    clauses.push(`(8 . "${sanitize(layer)}")`);
  }
  const color = (options.color || '').trim();
  const colorInt = Number.parseInt(color, 10);
  if (Number.isFinite(colorInt) && colorInt >= 1 && colorInt <= 255) {
    clauses.push(`(62 . ${colorInt})`);
  }

  const ssget =
    clauses.length === 0 ? '(ssget "_X")' : `(ssget "_X" '(${clauses.join(' ')}))`;

  if (Number.isFinite(colorInt) && colorInt >= 1 && colorInt <= 255) {
    return [
      `(setq ss ${ssget})`,
      `(if ss (command "_.CHPROP" ss "" "_C" "${colorInt}" ""))`,
    ].join('\n');
  }
  return `(setq ss ${ssget})\n(if ss (sssetfirst nil ss))`;
}

