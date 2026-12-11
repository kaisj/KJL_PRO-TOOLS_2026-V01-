import React, { useState, useRef } from 'react';
import { 
  FileSpreadsheet, Upload, Download, FileText, Loader2, 
  CheckCircle2, AlertTriangle, X, Eye, Settings2, Plus, Trash2,
  ChevronDown, ChevronUp, Play, Save, RotateCcw
} from 'lucide-react';
import { CADService } from '../../bridge';
import { useToast } from '../ToastContext';
import * as XLSX from 'xlsx';

interface ExcelRow {
  id: string;
  data: Record<string, any>;
  action: 'none' | 'point' | 'block' | 'text' | 'layer';
  config: {
    blockName?: string;
    layer?: string;
    color?: string;
    rotation?: number;
    scale?: number;
    text?: string;
    height?: number;
    x?: number;
    y?: number;
    z?: number;
  };
  useGlobalConfig?: boolean; // Utiliser la configuration globale
}

interface GlobalConfig {
  layer?: string;
  color?: string;
  rotation?: number;
  scale?: number;
  height?: number;
  blockName?: string;
  text?: string;
}

interface ExcelInteractiveProcessorProps {
  onClose?: () => void;
}

const ExcelInteractiveProcessor: React.FC<ExcelInteractiveProcessorProps> = ({ onClose }) => {
  const [activeTab, setActiveTab] = useState<'import' | 'export'>('import');
  const [isProcessing, setIsProcessing] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [rows, setRows] = useState<ExcelRow[]>([]);
  const [columns, setColumns] = useState<string[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [availableBlocks, setAvailableBlocks] = useState<any[]>([]);
  const [availableLayers, setAvailableLayers] = useState<any[]>([]);
  const [globalConfigs, setGlobalConfigs] = useState<Record<string, GlobalConfig>>({});
  const [activeGlobalConfig, setActiveGlobalConfig] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { showToast } = useToast();

  // Charger les blocs et calques disponibles
  const loadAutoCADData = async () => {
    try {
      const [blocksRes, layersRes] = await Promise.all([
        CADService.scanBlocks(),
        CADService.fetchLayers()
      ]);
      
      if (blocksRes?.success && blocksRes.data) {
        setAvailableBlocks(blocksRes.data);
      }
      if (layersRes?.success && layersRes.data) {
        setAvailableLayers(layersRes.data);
      }
    } catch (error) {
      console.error('Error loading AutoCAD data:', error);
    }
  };

  // Parser le fichier Excel
  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;

    setFile(selectedFile);
    setIsParsing(true);

    try {
      const reader = new FileReader();
      const data = await new Promise<ArrayBuffer>((resolve, reject) => {
        reader.onload = (e) => resolve(e.target.result as ArrayBuffer);
        reader.onerror = reject;
        reader.readAsArrayBuffer(selectedFile);
      });

      const workbook = XLSX.read(data, { type: 'array' });
      const sheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[sheetName];
      const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1 });

      if (jsonData.length > 0) {
        // Première ligne = en-têtes
        const headers = jsonData[0] as string[];
        setColumns(headers);

        // Convertir les données en lignes
        const excelRows: ExcelRow[] = jsonData.slice(1).map((row: any[], index: number) => {
          const rowData: Record<string, any> = {};
          headers.forEach((header, i) => {
            rowData[header] = row[i] !== undefined ? row[i] : '';
          });
          
          return {
            id: `row_${index}`,
            data: rowData,
            action: 'none',
            config: {
              layer: '0',
              color: '7',
              rotation: 0,
              scale: 1.0,
              height: 2.5,
            }
          };
        });

        setRows(excelRows);
        showToast(`${excelRows.length} lignes importées depuis ${selectedFile.name}`, 'success');
      }
    } catch (error) {
      console.error('Error parsing Excel file:', error);
      showToast('Erreur lors du parsing du fichier Excel', 'error');
    } finally {
      setIsParsing(false);
    }
  };

  // Mettre à jour une ligne
  const updateRow = (id: string, updates: Partial<ExcelRow>) => {
    setRows(rows.map(row => 
      row.id === id ? { ...row, ...updates } : row
    ));
  };

  // Mettre à jour la configuration d'une ligne
  const updateRowConfig = (id: string, configUpdates: Partial<ExcelRow['config']>) => {
    setRows(rows.map(row => 
      row.id === id ? { ...row, config: { ...row.config, ...configUpdates } } : row
    ));
  };

  // Supprimer une ligne
  const deleteRow = (id: string) => {
    setRows(rows.filter(row => row.id !== id));
  };

  // Ajouter une ligne vide
  const addEmptyRow = () => {
    const newRow: ExcelRow = {
      id: `row_${Date.now()}`,
      data: {},
      action: 'none',
      config: {
        layer: '0',
        color: '7',
        rotation: 0,
        scale: 1.0,
        height: 2.5,
      }
    };
    setRows([...rows, newRow]);
  };

  // Créer une configuration globale pour un type d'action
  const createGlobalConfig = (action: string) => {
    const configName = `${action}_config_${Date.now()}`;
    const defaultConfig: GlobalConfig = {
      layer: '0',
      color: '7',
      rotation: 0,
      scale: 1.0,
      height: 2.5,
    };
    
    // Ajouter des propriétés spécifiques selon le type
    if (action === 'block') {
      defaultConfig.blockName = '';
    } else if (action === 'text') {
      defaultConfig.text = '';
    }
    
    setGlobalConfigs(prev => ({
      ...prev,
      [configName]: defaultConfig
    }));
    setActiveGlobalConfig(configName);
    showToast(`Configuration globale créée pour ${action}`, 'success');
  };

  // Appliquer une configuration globale à toutes les lignes d'un type
  const applyGlobalConfigToRows = (action: string, configName: string) => {
    const config = globalConfigs[configName];
    if (!config) return;

    setRows(rows.map(row => {
      if (row.action === action) {
        return {
          ...row,
          config: { ...config },
          useGlobalConfig: true
        };
      }
      return row;
    }));

    showToast(`Configuration appliquée à toutes les lignes ${action}`, 'success');
  };

  // Mettre à jour une configuration globale
  const updateGlobalConfig = (configName: string, updates: Partial<GlobalConfig>) => {
    setGlobalConfigs(prev => ({
      ...prev,
      [configName]: { ...prev[configName], ...updates }
    }));
  };

  // Supprimer une configuration globale
  const deleteGlobalConfig = (configName: string) => {
    setGlobalConfigs(prev => {
      const newConfigs = { ...prev };
      delete newConfigs[configName];
      return newConfigs;
    });
    if (activeGlobalConfig === configName) {
      setActiveGlobalConfig('');
    }
    showToast('Configuration globale supprimée', 'info');
  };

  // Appliquer les actions à AutoCAD
  const applyToAutoCAD = async () => {
    if (rows.length === 0) {
      showToast('Aucune donnée à traiter', 'warning');
      return;
    }

    setIsProcessing(true);
    try {
      const results = {
        points: 0,
        blocks: 0,
        texts: 0,
        layers: 0,
        errors: [] as string[]
      };

      // Fonction pour obtenir la configuration effective (globale ou individuelle)
      const getEffectiveConfig = (row: ExcelRow) => {
        if (row.useGlobalConfig) {
          const globalConfig = globalConfigs[`${row.action}_config`];
          return globalConfig || row.config;
        }
        return row.config;
      };

      // Grouper par type d'action
      const points = rows.filter(r => r.action === 'point');
      const blocks = rows.filter(r => r.action === 'block');
      const texts = rows.filter(r => r.action === 'text');
      const layers = rows.filter(r => r.action === 'layer');

      // Créer les points
      if (points.length > 0) {
        const pointData = points.map(p => {
          const config = getEffectiveConfig(p);
          return {
            x: parseFloat(p.data.X || p.data.x || 0),
            y: parseFloat(p.data.Y || p.data.y || 0),
            z: parseFloat(p.data.Z || p.data.z || 0),
            layer: config.layer || '0',
            color: config.color || '7'
          };
        });

        const res = await CADService.createPoints(pointData);
        if (res?.success) {
          results.points = pointData.length;
        } else {
          results.errors.push(`Points: ${res?.error || 'Erreur inconnue'}`);
        }
      }

      // Insérer les blocs
      for (const block of blocks) {
        const config = getEffectiveConfig(block);
        const blockData = {
          name: config.blockName || block.data.BLOC || block.data.block || '',
          x: parseFloat(block.data.X || block.data.x || 0),
          y: parseFloat(block.data.Y || block.data.y || 0),
          z: parseFloat(block.data.Z || block.data.z || 0),
          layer: config.layer || '0',
          color: config.color || '7',
          rotation: config.rotation || 0,
          scale: config.scale || 1.0
        };

        const res = await CADService.insertBlock(blockData);
        if (res?.success) {
          results.blocks++;
        } else {
          results.errors.push(`Bloc ${blockData.name}: ${res?.error || 'Erreur inconnue'}`);
        }
      }

      // Créer les textes
      for (const text of texts) {
        const config = getEffectiveConfig(text);
        const textData = {
          text: config.text || text.data.TEXTE || text.data.text || '',
          x: parseFloat(text.data.X || text.data.x || 0),
          y: parseFloat(text.data.Y || text.data.y || 0),
          z: parseFloat(text.data.Z || text.data.z || 0),
          layer: config.layer || '0',
          height: config.height || 2.5,
          color: config.color || '7'
        };

        const res = await CADService.createText(textData);
        if (res?.success) {
          results.texts++;
        } else {
          results.errors.push(`Texte: ${res?.error || 'Erreur inconnue'}`);
        }
      }

      // Appliquer les calques
      if (layers.length > 0) {
        const layerData = layers.map(l => {
          const config = getEffectiveConfig(l);
          return {
            name: l.data.CALQUE || l.data.layer || l.data.name || '',
            color: config.color || '7',
            linetype: 'CONTINUOUS',
            visible: true
          };
        });

        const res = await CADService.applyLayers(layerData);
        if (res?.success) {
          results.layers = layerData.length;
        } else {
          results.errors.push(`Calques: ${res?.error || 'Erreur inconnue'}`);
        }
      }

      // Afficher les résultats
      const successCount = results.points + results.blocks + results.texts + results.layers;
      if (successCount > 0) {
        showToast(
          `Import réussi : ${successCount} éléments créés (Points: ${results.points}, Blocs: ${results.blocks}, Textes: ${results.texts}, Calques: ${results.layers})`,
          'success'
        );
      }

      if (results.errors.length > 0) {
        showToast(`${results.errors.length} erreurs : ${results.errors[0]}`, 'warning');
      }

    } catch (error) {
      console.error('Error applying to AutoCAD:', error);
      showToast(`Erreur lors de l'application à AutoCAD : ${error}`, 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  // Exporter les données
  const handleExport = async () => {
    if (rows.length === 0) {
      showToast('Aucune donnée à exporter', 'warning');
      return;
    }

    setIsProcessing(true);
    try {
      // Convertir les données en format Excel
      const exportData = rows.map(row => ({
        ...row.data,
        _action: row.action,
        _blockName: row.config.blockName,
        _layer: row.config.layer,
        _color: row.config.color,
        _rotation: row.config.rotation,
        _scale: row.config.scale,
        _text: row.config.text,
        _height: row.config.height,
      }));

      const ws = XLSX.utils.json_to_sheet(exportData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'AutoCAD_Import');
      XLSX.writeFile(wb, `autocad_import_${new Date().toISOString().split('T')[0]}.xlsx`);

      showToast('Export Excel réussi', 'success');
    } catch (error) {
      console.error('Export error:', error);
      showToast(`Erreur d'export : ${error}`, 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  // Rendu de l'onglet Import
  const renderImportTab = () => (
    <div className="space-y-6">
      {/* File Upload */}
      <div className="bg-white dark:bg-gray-800 rounded-lg p-6 shadow-sm border border-gray-200 dark:border-gray-700">
        <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-200 mb-4 flex items-center">
          <Upload className="w-5 h-5 mr-2 text-blue-500" />
          Sélectionner un fichier Excel/CSV
        </h3>
        
        <div className="border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-lg p-8 text-center hover:border-green-500 transition-colors">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={handleFileSelect}
            className="hidden"
          />
          <FileText className="w-12 h-12 text-gray-400 mx-auto mb-4" />
          <p className="text-gray-600 dark:text-gray-400 mb-2">
            Glissez-déposez votre fichier ici ou cliquez pour sélectionner
          </p>
          <p className="text-sm text-gray-500 dark:text-gray-500">
            Formats supportés : .xlsx, .xls, .csv
          </p>
          <button
            onClick={() => fileInputRef.current?.click()}
            className="mt-4 px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 transition-colors"
          >
            Choisir un fichier
          </button>
          {file && (
            <div className="mt-4 flex items-center justify-center gap-2 text-green-600 dark:text-green-400">
              <CheckCircle2 className="w-4 h-4" />
              {file.name} ({rows.length} lignes)
            </div>
          )}
        </div>
      </div>

      {/* Global Configuration Panel */}
      {rows.length > 0 && (
        <div className="bg-white dark:bg-gray-800 rounded-lg p-6 shadow-sm border border-gray-200 dark:border-gray-700">
          <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-200 mb-4 flex items-center">
            <Settings2 className="w-5 h-5 mr-2 text-purple-500" />
            Configurations globales
          </h3>
          
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
            {['point', 'block', 'text', 'layer'].map((action) => {
              const configName = `${action}_config`;
              const hasConfig = globalConfigs[configName];
              const rowCount = rows.filter(r => r.action === action).length;
              
              return (
                <div key={action} className="border border-gray-200 dark:border-gray-600 rounded-lg p-3">
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-medium text-sm text-gray-700 dark:text-gray-300 capitalize">
                      {action} ({rowCount})
                    </span>
                    <button
                      onClick={() => createGlobalConfig(action)}
                      className="text-xs text-blue-500 hover:text-blue-600"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                  
                  {hasConfig && (
                    <div className="space-y-2">
                      <select
                        value={globalConfigs[configName]?.layer || '0'}
                        onChange={(e) => updateGlobalConfig(configName, { layer: e.target.value })}
                        className="w-full px-2 py-1 border border-gray-300 dark:border-gray-600 rounded text-xs bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                      >
                        <option value="0">Calque 0</option>
                        {availableLayers.map((layer, idx) => (
                          <option key={idx} value={layer.name || layer}>
                            {layer.name || layer}
                          </option>
                        ))}
                      </select>
                      
                      <input
                        type="text"
                        placeholder="Couleur"
                        value={globalConfigs[configName]?.color || '7'}
                        onChange={(e) => updateGlobalConfig(configName, { color: e.target.value })}
                        className="w-full px-2 py-1 border border-gray-300 dark:border-gray-600 rounded text-xs bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                      />
                      
                      {action === 'block' && (
                        <select
                          value={globalConfigs[configName]?.blockName || ''}
                          onChange={(e) => updateGlobalConfig(configName, { blockName: e.target.value })}
                          className="w-full px-2 py-1 border border-gray-300 dark:border-gray-600 rounded text-xs bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                        >
                          <option value="">Sélectionner un bloc...</option>
                          {availableBlocks.map((block, idx) => (
                            <option key={idx} value={block.name || block}>
                              {block.name || block}
                            </option>
                          ))}
                        </select>
                      )}
                      
                      {action === 'text' && (
                        <input
                          type="text"
                          placeholder="Texte..."
                          value={globalConfigs[configName]?.text || ''}
                          onChange={(e) => updateGlobalConfig(configName, { text: e.target.value })}
                          className="w-full px-2 py-1 border border-gray-300 dark:border-gray-600 rounded text-xs bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                        />
                      )}
                      
                      <div className="grid grid-cols-2 gap-1">
                        <input
                          type="number"
                          placeholder="Rotation"
                          value={globalConfigs[configName]?.rotation || 0}
                          onChange={(e) => updateGlobalConfig(configName, { rotation: parseFloat(e.target.value) || 0 })}
                          className="px-2 py-1 border border-gray-300 dark:border-gray-600 rounded text-xs bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                        />
                        <input
                          type="number"
                          placeholder="Échelle"
                          value={globalConfigs[configName]?.scale || 1.0}
                          onChange={(e) => updateGlobalConfig(configName, { scale: parseFloat(e.target.value) || 1.0 })}
                          className="px-2 py-1 border border-gray-300 dark:border-gray-600 rounded text-xs bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                        />
                      </div>
                      
                      <button
                        onClick={() => applyGlobalConfigToRows(action, configName)}
                        className="w-full px-2 py-1 bg-green-500 text-white rounded text-xs hover:bg-green-600"
                      >
                        Appliquer à tous
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Interactive Table */}
      {rows.length > 0 && (
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700">
          <div className="p-4 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
            <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-200 flex items-center">
              <Settings2 className="w-5 h-5 mr-2 text-purple-500" />
              Configuration des insertions ({rows.length} lignes)
            </h3>
            <div className="flex gap-2">
              <button
                onClick={addEmptyRow}
                className="px-3 py-1 bg-green-500 text-white rounded text-sm hover:bg-green-600 flex items-center gap-1"
              >
                <Plus className="w-4 h-4" />
                Ajouter ligne
              </button>
              <button
                onClick={() => setShowPreview(!showPreview)}
                className="px-3 py-1 bg-gray-500 text-white rounded text-sm hover:bg-gray-600 flex items-center gap-1"
              >
                <Eye className="w-4 h-4" />
                {showPreview ? 'Masquer' : 'Aperçu'}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50 dark:bg-gray-700">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                    Action
                  </th>
                  {columns.map((col, idx) => (
                    <th key={idx} className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                      {col}
                    </th>
                  ))}
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                    Configuration
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                {rows.map((row) => (
                  <tr key={row.id} className="hover:bg-gray-50 dark:hover:bg-gray-700">
                    {/* Action Dropdown */}
                    <td className="px-4 py-3">
                      <select
                        value={row.action}
                        onChange={(e) => updateRow(row.id, { action: e.target.value as ExcelRow['action'] })}
                        className="px-2 py-1 border border-gray-300 dark:border-gray-600 rounded text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                      >
                        <option value="none">Aucune</option>
                        <option value="point">Point</option>
                        <option value="block">Bloc</option>
                        <option value="text">Texte</option>
                        <option value="layer">Calque</option>
                      </select>
                    </td>

                    {/* Data Columns */}
                    {columns.map((col, idx) => (
                      <td key={idx} className="px-4 py-3 text-sm text-gray-900 dark:text-gray-100">
                        {row.data[col] !== undefined ? String(row.data[col]) : ''}
                      </td>
                    ))}

                    {/* Configuration */}
                    <td className="px-4 py-3">
                      <div className="space-y-2">
                        {/* Use Global Config Toggle */}
                        <label className="flex items-center gap-2 text-xs">
                          <input
                            type="checkbox"
                            checked={row.useGlobalConfig || false}
                            onChange={(e) => updateRow(row.id, { useGlobalConfig: e.target.checked })}
                            className="rounded"
                          />
                          <span className="text-gray-600 dark:text-gray-400">Config globale</span>
                        </label>
                        
                        {!row.useGlobalConfig && (
                          <>
                            {/* Layer */}
                            <select
                              value={row.config.layer || '0'}
                              onChange={(e) => updateRowConfig(row.id, { layer: e.target.value })}
                              className="w-full px-2 py-1 border border-gray-300 dark:border-gray-600 rounded text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                            >
                              <option value="0">Calque 0</option>
                              {availableLayers.map((layer, idx) => (
                                <option key={idx} value={layer.name || layer}>
                                  {layer.name || layer}
                                </option>
                              ))}
                            </select>

                            {/* Action-specific config */}
                            {row.action === 'block' && (
                              <select
                                value={row.config.blockName || ''}
                                onChange={(e) => updateRowConfig(row.id, { blockName: e.target.value })}
                                className="w-full px-2 py-1 border border-gray-300 dark:border-gray-600 rounded text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                              >
                                <option value="">Sélectionner un bloc...</option>
                                {availableBlocks.map((block, idx) => (
                                  <option key={idx} value={block.name || block}>
                                    {block.name || block}
                                  </option>
                                ))}
                              </select>
                            )}

                            {row.action === 'text' && (
                              <input
                                type="text"
                                placeholder="Texte..."
                                value={row.config.text || ''}
                                onChange={(e) => updateRowConfig(row.id, { text: e.target.value })}
                                className="w-full px-2 py-1 border border-gray-300 dark:border-gray-600 rounded text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                              />
                            )}

                            {/* Common configs */}
                            <div className="grid grid-cols-2 gap-2">
                              <input
                                type="number"
                                placeholder="Rotation"
                                value={row.config.rotation || 0}
                                onChange={(e) => updateRowConfig(row.id, { rotation: parseFloat(e.target.value) || 0 })}
                                className="px-2 py-1 border border-gray-300 dark:border-gray-600 rounded text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                              />
                              <input
                                type="number"
                                placeholder="Échelle"
                                value={row.config.scale || 1.0}
                                onChange={(e) => updateRowConfig(row.id, { scale: parseFloat(e.target.value) || 1.0 })}
                                className="px-2 py-1 border border-gray-300 dark:border-gray-600 rounded text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                              />
                            </div>
                          </>
                        )}
                        
                        {row.useGlobalConfig && (
                          <div className="text-xs text-gray-500 dark:text-gray-400 italic">
                            Utilise la configuration globale
                          </div>
                        )}
                      </div>
                    </td>

                    {/* Actions */}
                    <td className="px-4 py-3">
                      <button
                        onClick={() => deleteRow(row.id)}
                        className="text-red-500 hover:text-red-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Action Buttons */}
      {rows.length > 0 && (
        <div className="flex justify-center gap-4">
          <button
            onClick={applyToAutoCAD}
            disabled={isProcessing}
            className="px-6 py-3 bg-green-500 text-white rounded-lg hover:bg-green-600 disabled:opacity-50 flex items-center gap-2"
          >
            {isProcessing ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <Play className="w-5 h-5" />
            )}
            Appliquer à AutoCAD
          </button>
          <button
            onClick={handleExport}
            disabled={isProcessing}
            className="px-6 py-3 bg-blue-500 text-white rounded-lg hover:bg-blue-600 disabled:opacity-50 flex items-center gap-2"
          >
            <Download className="w-5 h-5" />
            Exporter Excel
          </button>
        </div>
      )}
    </div>
  );

  // Rendu de l'onglet Export
  const renderExportTab = () => (
    <div className="space-y-6">
      <div className="bg-white dark:bg-gray-800 rounded-lg p-6 shadow-sm border border-gray-200 dark:border-gray-700">
        <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-200 mb-4 flex items-center">
          <Download className="w-5 h-5 mr-2 text-green-500" />
          Exporter vers Excel/CSV
        </h3>
        
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              Type de données
            </label>
            <select
              value={activeTab}
              onChange={(e) => setActiveTab(e.target.value as 'import' | 'export')}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
            >
              <option value="coordinates">Coordonnées</option>
              <option value="layers">Calques</option>
              <option value="blocks">Blocs</option>
              <option value="texts">Textes</option>
              <option value="all">Toutes les données</option>
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              Format de fichier
            </label>
            <select
              value="xlsx"
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
            >
              <option value="xlsx">Excel (.xlsx)</option>
              <option value="csv">CSV (.csv)</option>
            </select>
          </div>

          <button
            onClick={handleExport}
            disabled={isProcessing || rows.length === 0}
            className="w-full px-4 py-3 bg-green-500 text-white rounded-lg hover:bg-green-600 disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {isProcessing ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <Download className="w-5 h-5" />
            )}
            Exporter
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-gray-800 dark:text-gray-200 flex items-center gap-2">
            <FileSpreadsheet className="w-6 h-6 text-green-500" />
            Excel/CSV Interactif
          </h2>
          <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
            Importez et configurez des données Excel pour AutoCAD
          </p>
        </div>
        {onClose && (
          <button
            onClick={onClose}
            className="p-2 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-gray-200 dark:border-gray-700">
        <button
          onClick={() => setActiveTab('import')}
          className={`px-4 py-2 font-medium transition-colors ${
            activeTab === 'import'
              ? 'text-green-600 dark:text-green-400 border-b-2 border-green-500'
              : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
          }`}
        >
          <Upload className="w-4 h-4 inline mr-2" />
          Importer
        </button>
        <button
          onClick={() => setActiveTab('export')}
          className={`px-4 py-2 font-medium transition-colors ${
            activeTab === 'export'
              ? 'text-green-600 dark:text-green-400 border-b-2 border-green-500'
              : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
          }`}
        >
          <Download className="w-4 h-4 inline mr-2" />
          Exporter
        </button>
      </div>

      {activeTab === 'import' ? renderImportTab() : renderExportTab()}
    </div>
  );
};

export default ExcelInteractiveProcessor;
