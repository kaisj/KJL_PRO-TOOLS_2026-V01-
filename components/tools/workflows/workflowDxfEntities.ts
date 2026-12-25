import {
  CAD_ENTITY_CATALOG,
  CAD_ENTITY_CATEGORIES,
  getCadEntityDetails,
  type CadEntityMeta,
  type DxfGroupCode,
} from './cadEntities';

export type WorkflowDxfEntityFamily = string;

export interface WorkflowDxfEntityDefinition {
  id: string;
  value: string;
  label: string;
  family: WorkflowDxfEntityFamily;
  dxfNames: string[];
  aliases: string[];
  /** Entity filter accepted by the current CAD bridge. */
  queryType: string;
  className: string;
  description: string;
  geometry: string;
  inspectFields: string[];
  configurationTip: string;
  dxfGroups: DxfGroupCode[];
}

/**
 * Bridge query filters are mostly AutoCAD .NET class names, with a few grouped
 * filters (such as POLYLINE and TEXT) implemented explicitly by the bridge.
 * The DXF26 catalog remains the source of truth for the displayed families.
 */
const BRIDGE_QUERY_TYPE: Record<string, string> = {
  ALL: 'ALL',
  POLYLINE: 'POLYLINE',
  LINE: 'Line',
  CIRCLE: 'Circle',
  ARC: 'Arc',
  ELLIPSE: 'Ellipse',
  SPLINE: 'SPLINE',
  BLOCK: 'BLOCK',
  ATTDEF: 'AttributeDefinition',
  TEXT: 'TEXT',
  MTEXT: 'MText',
  DIMENSION: 'DIMENSION',
  MLEADER: 'MLEADER',
  LEADER: 'Leader',
  TABLE: 'Table',
  POINT: 'POINT',
  XLINE: 'Xline',
  HATCH: 'HATCH',
  WIPEOUT: 'Wipeout',
  SOLID: 'Solid',
  REGION: 'Region',
  '3DSOLID': 'Solid3d',
  SURFACE: 'Surface',
  '3DFACE': 'Face',
  VIEWPORT: 'Viewport',
  IMAGE: 'RasterImage',
};

const BRIDGE_CLASS_NAME: Record<string, string> = {
  ALL: 'Entity',
  POLYLINE: 'Polyline / Polyline2d / Polyline3d',
  LINE: 'Line',
  CIRCLE: 'Circle',
  ARC: 'Arc',
  ELLIPSE: 'Ellipse',
  SPLINE: 'Spline',
  BLOCK: 'BlockReference',
  ATTDEF: 'AttributeDefinition',
  TEXT: 'DBText',
  MTEXT: 'MText',
  DIMENSION: 'Dimension',
  MLEADER: 'MLeader',
  LEADER: 'Leader',
  TABLE: 'Table',
  POINT: 'DBPoint',
  XLINE: 'Xline',
  HATCH: 'Hatch',
  WIPEOUT: 'Wipeout',
  SOLID: 'Solid',
  REGION: 'Region',
  '3DSOLID': 'Solid3d',
  SURFACE: 'Surface / PlaneSurface / NURBS Surface',
  '3DFACE': 'Face / Mesh',
  VIEWPORT: 'Viewport',
  IMAGE: 'RasterImage',
};

function toWorkflowDefinition(meta: CadEntityMeta): WorkflowDxfEntityDefinition {
  const details = getCadEntityDetails(meta.value);
  return {
    id: meta.value.toLowerCase(),
    value: meta.value,
    label: meta.label,
    family: meta.category,
    dxfNames: meta.dxf,
    aliases: meta.aliases,
    queryType: BRIDGE_QUERY_TYPE[meta.value] || meta.value,
    className: BRIDGE_CLASS_NAME[meta.value] || meta.dxf[0],
    description: details.description,
    geometry: details.properties.join(' · '),
    inspectFields: details.properties,
    configurationTip: details.promptExample,
    dxfGroups: details.dxfGroups,
  };
}

/** Exactly the 26 catalog records from the DXF26 source, including ALL. */
export const WORKFLOW_DXF_ENTITIES: WorkflowDxfEntityDefinition[] =
  CAD_ENTITY_CATALOG.map(toWorkflowDefinition);

export const WORKFLOW_DXF_ENTITY_FAMILIES: WorkflowDxfEntityFamily[] =
  CAD_ENTITY_CATEGORIES.filter(({ category }) => category !== 'Tous').map(({ category }) => category);

const DXF_FILTER_LABEL_OVERRIDES: Record<string, string> = {
  ALL: 'Tous les objets',
  AttributeDefinition: 'Définitions d’attribut',
  BLOCK: 'Blocs / Insertion',
  DIMENSION: 'Cotations',
  POLYLINE: 'Polylignes 2D / 3D',
  TEXT: 'Textes (TEXT / MTEXT)',
};

export const DXF_ENTITY_FILTER_OPTIONS = Array.from(
  new Set(WORKFLOW_DXF_ENTITIES.map((entity) => entity.queryType)),
  (value) => ({
    value,
    label:
      DXF_FILTER_LABEL_OVERRIDES[value] ||
      WORKFLOW_DXF_ENTITIES.find((entity) => entity.queryType === value)?.label ||
      value,
  })
).sort((a, b) => a.label.localeCompare(b.label, 'fr'));
