import React, { useState, useRef } from 'react';
import { 
  FileSpreadsheet, Upload, Download, FileText, Loader2, 
  CheckCircle2, AlertTriangle, X, Eye, Settings2, Plus, Trash2
} from 'lucide-react';
import { CADService } from '../../bridge';
import { useToast } from '../ToastContext';

interface ExcelImportData {
  coordinates?: Array<{ x: number; y: number; z?: number; layer?: string; color?: string }>;
  layers?: Array<{ name: string; color?: string; linetype?: string; visible?: boolean }>;
  blocks?: Array<{ name: string; x: number; y: number; z?: number; layer?: string; scale?: number }>;
  texts?: Array<{ text: string; x: number; y: number; z?: number; layer?: string; height?: number }>;
}

interface ExcelExportData {
  type: 'coordinates' | 'layers' | 'blocks' | 'texts' | 'all';
  format: 'xlsx' | 'csv';
  includeHandles: boolean;
}

const ExcelProcessor: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'import' | 'export'>('import');
  const [isProcessing, setIsProcessing] = useState(false);
  const [importData, setImportData] = useState<ExcelImportData>({});
  const [exportData, setExportData] = useState<ExcelExportData>({
    type: 'all',
    format: 'xlsx',
    includeHandles: true,
  });
  const [previewData, setPreviewData] = useState<any>(null);
  const [file, setFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { showToast } = useToast();

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile) {
      setFile(selectedFile);
      // Simuler la lecture du fichier (à implémenter avec une vraie lib)
      showToast(`Fichier sélectionné : ${selectedFile.name}`, 'info');
    }
  };

  const handleImport = async () => {
    if (!file) {
      showToast('Veuillez sélectionner un fichier', 'warning');
      return;
    }

    setIsProcessing(true);
    try {
      // Créer FormData pour l'upload
      const formData = new FormData();
      formData.append('file', file);
      formData.append('data', JSON.stringify(importData));

      // Appeler l'API d'import (à implémenter)
      const response = await fetch('/api/import_excel', {
        method: 'POST',
        body: formData,
      });

      const result = await response.json();
      
      if (result.success) {
        showToast(`Import réussi : ${result.imported} éléments créés`, 'success');
        setPreviewData(result);
      } else {
        showToast(`Erreur d'import : ${result.error}`, 'error');
      }
    } catch (error) {
      console.error('Import error:', error);
      showToast(`Erreur : ${error}`, 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleExport = async () => {
    setIsProcessing(true);
    try {
      const response = await fetch('/api/export_excel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(exportData),
      });

      if (response.ok) {
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `autocad_export_${new Date().toISOString().split('T')[0]}.${exportData.format}`;
        document.body.appendChild(a);
        a.click();
        window.URL.revokeObjectURL(url);
        document.body.removeChild(a);
        showToast('Export réussi', 'success');
      } else {
        const error = await response.json();
        showToast(`Erreur d'export : ${error.error}`, 'error');
      }
    } catch (error) {
      console.error('Export error:', error);
      showToast(`Erreur : ${error}`, 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const addCoordinate = () => {
    setImportData({
      ...importData,
      coordinates: [
        ...(importData.coordinates || []),
        { x: 0, y: 0, z: 0, layer: '0', color: '7' }
      ]
    });
  };

  const addLayer = () => {
    setImportData({
      ...importData,
      layers: [
        ...(importData.layers || []),
        { name: 'NOUVEAU_CALQUE', color: '7', linetype: 'CONTINUOUS', visible: true }
      ]
    });
  };

  const addBlock = () => {
    setImportData({
      ...importData,
      blocks: [
        ...(importData.blocks || []),
        { name: 'BLOC', x: 0, y: 0, z: 0, layer: '0', scale: 1.0 }
      ]
    });
  };

  const addText = () => {
    setImportData({
      ...importData,
      texts: [
        ...(importData.texts || []),
        { text: 'Texte', x: 0, y: 0, z: 0, layer: '0', height: 2.5 }
      ]
    });
  };

  const removeItem = (type: keyof ExcelImportData, index: number) => {
    setImportData({
      ...importData,
      [type]: (importData[type] as any[]).filter((_, i) => i !== index)
    });
  };

  return (
    <div className="p-6 space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-gray-800 dark:text-gray-200 flex items-center gap-2">
            <FileSpreadsheet className="w-6 h-6 text-green-500" />
            Excel/CSV Processor
          </h2>
          <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
            Importez et exportez des données AutoCAD via Excel/CSV
          </p>
        </div>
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

      {activeTab === 'import' ? (
        <div className="space-y-6">
          {/* File Upload */}
          <div className="bg-white dark:bg-gray-800 rounded-lg p-6 shadow-sm border border-gray-200 dark:border-gray-700">
            <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-200 mb-4 flex items-center">
              <Upload className="w-5 h-5 mr-2 text-blue-500" />
              Sélectionner un fichier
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
                  {file.name}
                </div>
              )}
            </div>
          </div>

          {/* Data Configuration */}
          <div className="bg-white dark:bg-gray-800 rounded-lg p-6 shadow-sm border border-gray-200 dark:border-gray-700">
            <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-200 mb-4 flex items-center">
              <Settings2 className="w-5 h-5 mr-2 text-purple-500" />
              Configuration des données
            </h3>

            <div className="space-y-6">
              {/* Coordinates */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h4 className="font-medium text-gray-700 dark:text-gray-300">Coordonnées</h4>
                  <button
                    onClick={addCoordinate}
                    className="text-sm text-blue-500 hover:text-blue-600 flex items-center gap-1"
                  >
                    <Plus className="w-4 h-4" />
                    Ajouter
                  </button>
                </div>
                {(importData.coordinates || []).map((coord, index) => (
                  <div key={index} className="flex gap-2 mb-2 items-center">
                    <input
                      type="number"
                      placeholder="X"
                      value={coord.x}
                      onChange={(e) => {
                        const newCoords = [...(importData.coordinates || [])];
                        newCoords[index] = { ...newCoords[index], x: parseFloat(e.target.value) || 0 };
                        setImportData({ ...importData, coordinates: newCoords });
                      }}
                      className="w-20 px-2 py-1 border border-gray-300 dark:border-gray-600 rounded text-sm"
                    />
                    <input
                      type="number"
                      placeholder="Y"
                      value={coord.y}
                      onChange={(e) => {
                        const newCoords = [...(importData.coordinates || [])];
                        newCoords[index] = { ...newCoords[index], y: parseFloat(e.target.value) || 0 };
                        setImportData({ ...importData, coordinates: newCoords });
                      }}
                      className="w-20 px-2 py-1 border border-gray-300 dark:border-gray-600 rounded text-sm"
                    />
                    <input
                      type="number"
                      placeholder="Z"
                      value={coord.z || 0}
                      onChange={(e) => {
                        const newCoords = [...(importData.coordinates || [])];
                        newCoords[index] = { ...newCoords[index], z: parseFloat(e.target.value) || 0 };
                        setImportData({ ...importData, coordinates: newCoords });
                      }}
                      className="w-20 px-2 py-1 border border-gray-300 dark:border-gray-600 rounded text-sm"
                    />
                    <input
                      type="text"
                      placeholder="Calque"
                      value={coord.layer || '0'}
                      onChange={(e) => {
                        const newCoords = [...(importData.coordinates || [])];
                        newCoords[index] = { ...newCoords[index], layer: e.target.value };
                        setImportData({ ...importData, coordinates: newCoords });
                      }}
                      className="flex-1 px-2 py-1 border border-gray-300 dark:border-gray-600 rounded text-sm"
                    />
                    <button
                      onClick={() => removeItem('coordinates', index)}
                      className="text-red-500 hover:text-red-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>

              {/* Layers */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h4 className="font-medium text-gray-700 dark:text-gray-300">Calques</h4>
                  <button
                    onClick={addLayer}
                    className="text-sm text-blue-500 hover:text-blue-600 flex items-center gap-1"
                  >
                    <Plus className="w-4 h-4" />
                    Ajouter
                  </button>
                </div>
                {(importData.layers || []).map((layer, index) => (
                  <div key={index} className="flex gap-2 mb-2 items-center">
                    <input
                      type="text"
                      placeholder="Nom du calque"
                      value={layer.name}
                      onChange={(e) => {
                        const newLayers = [...(importData.layers || [])];
                        newLayers[index] = { ...newLayers[index], name: e.target.value };
                        setImportData({ ...importData, layers: newLayers });
                      }}
                      className="flex-1 px-2 py-1 border border-gray-300 dark:border-gray-600 rounded text-sm"
                    />
                    <input
                      type="text"
                      placeholder="Couleur"
                      value={layer.color || '7'}
                      onChange={(e) => {
                        const newLayers = [...(importData.layers || [])];
                        newLayers[index] = { ...newLayers[index], color: e.target.value };
                        setImportData({ ...importData, layers: newLayers });
                      }}
                      className="w-20 px-2 py-1 border border-gray-300 dark:border-gray-600 rounded text-sm"
                    />
                    <button
                      onClick={() => removeItem('layers', index)}
                      className="text-red-500 hover:text-red-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>

              {/* Blocks */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h4 className="font-medium text-gray-700 dark:text-gray-300">Blocs</h4>
                  <button
                    onClick={addBlock}
                    className="text-sm text-blue-500 hover:text-blue-600 flex items-center gap-1"
                  >
                    <Plus className="w-4 h-4" />
                    Ajouter
                  </button>
                </div>
                {(importData.blocks || []).map((block, index) => (
                  <div key={index} className="flex gap-2 mb-2 items-center">
                    <input
                      type="text"
                      placeholder="Nom du bloc"
                      value={block.name}
                      onChange={(e) => {
                        const newBlocks = [...(importData.blocks || [])];
                        newBlocks[index] = { ...newBlocks[index], name: e.target.value };
                        setImportData({ ...importData, blocks: newBlocks });
                      }}
                      className="flex-1 px-2 py-1 border border-gray-300 dark:border-gray-600 rounded text-sm"
                    />
                    <input
                      type="number"
                      placeholder="X"
                      value={block.x}
                      onChange={(e) => {
                        const newBlocks = [...(importData.blocks || [])];
                        newBlocks[index] = { ...newBlocks[index], x: parseFloat(e.target.value) || 0 };
                        setImportData({ ...importData, blocks: newBlocks });
                      }}
                      className="w-20 px-2 py-1 border border-gray-300 dark:border-gray-600 rounded text-sm"
                    />
                    <input
                      type="number"
                      placeholder="Y"
                      value={block.y}
                      onChange={(e) => {
                        const newBlocks = [...(importData.blocks || [])];
                        newBlocks[index] = { ...newBlocks[index], y: parseFloat(e.target.value) || 0 };
                        setImportData({ ...importData, blocks: newBlocks });
                      }}
                      className="w-20 px-2 py-1 border border-gray-300 dark:border-gray-600 rounded text-sm"
                    />
                    <button
                      onClick={() => removeItem('blocks', index)}
                      className="text-red-500 hover:text-red-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>

              {/* Texts */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h4 className="font-medium text-gray-700 dark:text-gray-300">Textes</h4>
                  <button
                    onClick={addText}
                    className="text-sm text-blue-500 hover:text-blue-600 flex items-center gap-1"
                  >
                    <Plus className="w-4 h-4" />
                    Ajouter
                  </button>
                </div>
                {(importData.texts || []).map((text, index) => (
                  <div key={index} className="flex gap-2 mb-2 items-center">
                    <input
                      type="text"
                      placeholder="Texte"
                      value={text.text}
                      onChange={(e) => {
                        const newTexts = [...(importData.texts || [])];
                        newTexts[index] = { ...newTexts[index], text: e.target.value };
                        setImportData({ ...importData, texts: newTexts });
                      }}
                      className="flex-1 px-2 py-1 border border-gray-300 dark:border-gray-600 rounded text-sm"
                    />
                    <input
                      type="number"
                      placeholder="X"
                      value={text.x}
                      onChange={(e) => {
                        const newTexts = [...(importData.texts || [])];
                        newTexts[index] = { ...newTexts[index], x: parseFloat(e.target.value) || 0 };
                        setImportData({ ...importData, texts: newTexts });
                      }}
                      className="w-20 px-2 py-1 border border-gray-300 dark:border-gray-600 rounded text-sm"
                    />
                    <input
                      type="number"
                      placeholder="Y"
                      value={text.y}
                      onChange={(e) => {
                        const newTexts = [...(importData.texts || [])];
                        newTexts[index] = { ...newTexts[index], y: parseFloat(e.target.value) || 0 };
                        setImportData({ ...importData, texts: newTexts });
                      }}
                      className="w-20 px-2 py-1 border border-gray-300 dark:border-gray-600 rounded text-sm"
                    />
                    <button
                      onClick={() => removeItem('texts', index)}
                      className="text-red-500 hover:text-red-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Import Button */}
          <div className="flex justify-center">
            <button
              onClick={handleImport}
              disabled={isProcessing || !file}
              className="px-8 py-3 bg-gradient-to-r from-green-500 to-blue-600 text-white font-semibold rounded-lg hover:from-green-600 hover:to-blue-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  Import en cours...
                </>
              ) : (
                <>
                  <Upload className="w-5 h-5" />
                  Importer dans AutoCAD
                </>
              )}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Export Configuration */}
          <div className="bg-white dark:bg-gray-800 rounded-lg p-6 shadow-sm border border-gray-200 dark:border-gray-700">
            <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-200 mb-4 flex items-center">
              <Download className="w-5 h-5 mr-2 text-orange-500" />
              Configuration d'export
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Type de données
                </label>
                <select
                  value={exportData.type}
                  onChange={(e) => setExportData({ ...exportData, type: e.target.value as any })}
                  className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                >
                  <option value="all">Toutes les données</option>
                  <option value="coordinates">Coordonnées uniquement</option>
                  <option value="layers">Calques uniquement</option>
                  <option value="blocks">Blocs uniquement</option>
                  <option value="texts">Textes uniquement</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Format
                </label>
                <select
                  value={exportData.format}
                  onChange={(e) => setExportData({ ...exportData, format: e.target.value as any })}
                  className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                >
                  <option value="xlsx">Excel (.xlsx)</option>
                  <option value="csv">CSV (.csv)</option>
                </select>
              </div>

              <div className="flex items-center">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={exportData.includeHandles}
                    onChange={(e) => setExportData({ ...exportData, includeHandles: e.target.checked })}
                    className="w-4 h-4 text-green-600 rounded"
                  />
                  <span className="text-sm text-gray-700 dark:text-gray-300">
                    Inclure les handles
                  </span>
                </label>
              </div>
            </div>
          </div>

          {/* Export Button */}
          <div className="flex justify-center">
            <button
              onClick={handleExport}
              disabled={isProcessing}
              className="px-8 py-3 bg-gradient-to-r from-orange-500 to-red-600 text-white font-semibold rounded-lg hover:from-orange-600 hover:to-red-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  Export en cours...
                </>
              ) : (
                <>
                  <Download className="w-5 h-5" />
                  Exporter les données
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Preview Results */}
      {previewData && (
        <div className="bg-white dark:bg-gray-800 rounded-lg p-6 shadow-sm border border-gray-200 dark:border-gray-700">
          <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-200 mb-4 flex items-center">
            <Eye className="w-5 h-5 mr-2 text-cyan-500" />
            Résultats de l'import
          </h3>
          <div className="space-y-2">
            <div className="flex justify-between items-center p-3 bg-green-50 dark:bg-green-900/20 rounded-lg">
              <span className="text-green-700 dark:text-green-400">Éléments importés</span>
              <span className="font-bold text-green-700 dark:text-green-400">{previewData.imported || 0}</span>
            </div>
            {previewData.details && (
              <div className="p-3 bg-gray-50 dark:bg-gray-700 rounded-lg text-sm">
                <pre className="text-gray-700 dark:text-gray-300 overflow-auto">
                  {JSON.stringify(previewData.details, null, 2)}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default ExcelProcessor;