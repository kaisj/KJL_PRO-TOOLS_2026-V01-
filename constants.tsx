
import React from 'react';
import { 
  Square, 
  Hash, 
  Layers, 
  Box, 
  Library, 
  Wrench, 
  Settings as SettingsIcon,
  Maximize2,
  Eye,
  Palette,
  Search,
  Zap,
  FileSpreadsheet,
  GitBranch
} from 'lucide-react';
import { ToolType } from './types';

export const NAV_ITEMS = [
  { id: 'polyline' as ToolType, label: 'Polyline Tools', icon: <Square size={20} />, description: 'Extract coordinates and label vertices' },
  { id: 'preview' as ToolType, label: 'Geometry Preview', icon: <Eye size={20} />, description: 'Interactive CAD canvas and measurement' },
  { id: 'counter' as ToolType, label: 'Block Counter', icon: <Hash size={20} />, description: 'Scan and count blocks in drawing' },
  { id: 'layers' as ToolType, label: 'Layer Manager', icon: <Layers size={20} />, description: 'Control and synchronize layers' },
  { id: 'blocks' as ToolType, label: 'Block Manager', icon: <Box size={20} />, description: 'WBlock export and renaming' },
  { id: 'batch' as ToolType, label: 'Batch Processing', icon: <Zap size={20} />, description: 'Apply modifications to multiple objects' },
  { id: 'workflows' as ToolType, label: 'Workflows Studio', icon: <GitBranch size={20} />, description: 'Automate CAD pipelines with an interactive node graph' },
  { id: 'excel' as ToolType, label: 'Excel/CSV', icon: <FileSpreadsheet size={20} />, description: 'Import/export data via Excel/CSV' },
  { id: 'colorizer' as ToolType, label: 'Block Colorizer', icon: <Palette size={20} />, description: 'Color selected blocks, inspect structure, and map density' },
  { id: 'search' as ToolType, label: 'Recherche Avancée', icon: <Search size={20} />, description: 'Rechercher texte, blocs, attributs et zoomer dans AutoCAD' },
  { id: 'library' as ToolType, label: 'Asset Library', icon: <Library size={20} />, description: 'Browse and insert DWG assets' },
  { id: 'advanced' as ToolType, label: 'Advanced', icon: <Maximize2 size={20} />, description: 'Auto-dimensions and cleaning' },
  { id: 'settings' as ToolType, label: 'Settings', icon: <SettingsIcon size={20} />, description: 'Configure application behavior' },
];
