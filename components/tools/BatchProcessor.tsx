import React, { useState, useEffect } from 'react';
import { 
  Layers, Palette, Type, PenTool, CheckCircle2, AlertTriangle, 
  Loader2, Play, X, Plus, Trash2, FileText, Settings2
} from 'lucide-react';
import { CADService } from '../../bridge';
import { useToast } from '../ToastContext';

interface BatchProcessResult {
  success: boolean;
  processed: number;
  errorCount: number;
  results: Array<{
    handle: string;
    entityType: string;
    layer: string;
    modifications: string[];
    message?: string;
  }>;
  errors: Array<{
    handle: string;
    error: string;
  }>;
}

const BatchProcessor: React.FC = () => {
  const [handles, setHandles] = useState<string[]>([]);
  const [newHandle, setNewHandle] = useState('');
  const [layer, setLayer] = useState('');
  const [color, setColor] = useState('');
  const [linetype, setLinetype] = useState('');
  const [lineweight, setLineweight] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [result, setResult] = useState<BatchProcessResult | null>(null);
  const { addToast } = useToast();

  const addHandle = () => {
    const trimmed = newHandle.trim();
    if (trimmed && !handles.includes(trimmed)) {
      setHandles([...handles, trimmed]);
      setNewHandle('');
    }
  };

  const removeHandle = (index: number) => {
    setHandles(handles.filter((_, i) => i !== index));
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addHandle();
    }
  };

  const handleBatchProcess = async () => {
    if (handles.length === 0) {
      addToast('Veuillez ajouter au moins un handle', 'warning');
      return;
    }

    if (!layer && !color && !linetype && !lineweight) {
      addToast('Veuillez spécifier au moins une modification', 'warning');
      return;
    }

    setIsProcessing(true);
    setResult(null);

    try {
      const response = await CADService.batchProcessObjects({
        handles,
        layer: layer || undefined,
        color: color || undefined,
        linetype: linetype || undefined,
        lineweight: lineweight || undefined,
      });

      setResult(response);
      
      if (response.success) {
        addToast(`Traitement terminé : ${response.processed} objets modifiés, ${response.errorCount} erreurs`, 'success');
      } else {
        addToast('Erreur lors du traitement batch', 'error');
      }
    } catch (error: any) {
      console.error('Batch processing error:', error);
      addToast(`Erreur : ${error?.message || error}`, 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const clearForm = () => {
    setHandles([]);
    setNewHandle('');
    setLayer('');
    setColor('');
    setLinetype('');
    setLineweight('');
    setResult(null);
  };

  return (
    <div className="p-4 space-y-6 max-w-4xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-gray-800 dark:text-gray-200">
            Batch Processing
          </h2>
          <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
            Appliquez des modifications à plusieurs objets AutoCAD simultanément
          </p>
        </div>
        <button
          onClick={clearForm}
          className="px-4 py-2 text-sm bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-300 dark:hover:bg-gray-600 transition-colors"
        >
          <X className="w-4 h-4 inline mr-2" />
          Réinitialiser
        </button>
      </div>

      {/* Handles Input */}
      <div className="bg-white dark:bg-gray-800 rounded-lg p-6 shadow-sm border border-gray-200 dark:border-gray-700">
        <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-200 mb-4 flex items-center">
          <FileText className="w-5 h-5 mr-2 text-blue-500" />
          Objets à traiter
        </h3>
        
        <div className="space-y-4">
          <div className="flex gap-2">
            <input
              type="text"
              value={newHandle}
              onChange={(e) => setNewHandle(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Entrez un handle (ex: 1F2A)"
              className="flex-1 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            />
            <button
              onClick={addHandle}
              className="px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 transition-colors"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          {handles.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {handles.map((handle, index) => (
                <div
                  key={index}
                  className="flex items-center gap-2 px-3 py-1 bg-blue-100 dark:bg-blue-900 text-blue-800 dark:text-blue-200 rounded-full text-sm"
                >
                  <span className="font-mono">{handle}</span>
                  <button
                    onClick={() => removeHandle(index)}
                    className="hover:text-red-500 transition-colors"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <p className="text-xs text-gray-500 dark:text-gray-400">
            {handles.length} objet(s) sélectionné(s)
          </p>
        </div>
      </div>

      {/* Modifications */}
      <div className="bg-white dark:bg-gray-800 rounded-lg p-6 shadow-sm border border-gray-200 dark:border-gray-700">
        <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-200 mb-4 flex items-center">
          <Settings2 className="w-5 h-5 mr-2 text-green-500" />
          Modifications à appliquer
        </h3>
        
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              <Layers className="w-4 h-4 inline mr-1" />
              Calque
            </label>
            <input
              type="text"
              value={layer}
              onChange={(e) => setLayer(e.target.value)}
              placeholder="Nom du calque"
              className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              <Palette className="w-4 h-4 inline mr-1" />
              Couleur (ACI)
            </label>
            <input
              type="text"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              placeholder="1-255"
              className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              <Type className="w-4 h-4 inline mr-1" />
              Type de ligne
            </label>
            <input
              type="text"
              value={linetype}
              onChange={(e) => setLinetype(e.target.value)}
              placeholder="CONTINUOUS, DASHED, etc."
              className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              <PenTool className="w-4 h-4 inline mr-1" />
              Épaisseur de ligne
            </label>
            <select
              value={lineweight}
              onChange={(e) => setLineweight(e.target.value)}
              className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            >
              <option value="">Sélectionner...</option>
              <option value="ByLayer">ByLayer</option>
              <option value="ByBlock">ByBlock</option>
              <option value="LineWeight000">0.00 mm</option>
              <option value="LineWeight013">0.13 mm</option>
              <option value="LineWeight025">0.25 mm</option>
              <option value="LineWeight050">0.50 mm</option>
              <option value="LineWeight075">0.75 mm</option>
              <option value="LineWeight100">1.00 mm</option>
              <option value="LineWeight150">1.50 mm</option>
              <option value="LineWeight200">2.00 mm</option>
              <option value="LineWeight250">2.50 mm</option>
              <option value="LineWeight300">3.00 mm</option>
              <option value="LineWeight350">3.50 mm</option>
              <option value="LineWeight400">4.00 mm</option>
              <option value="LineWeight500">5.00 mm</option>
            </select>
          </div>
        </div>
      </div>

      {/* Action Button */}
      <div className="flex justify-center">
        <button
          onClick={handleBatchProcess}
          disabled={isProcessing || handles.length === 0}
          className="px-8 py-3 bg-gradient-to-r from-blue-500 to-purple-600 text-white font-semibold rounded-lg hover:from-blue-600 hover:to-purple-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
        >
          {isProcessing ? (
            <>
              <Loader2 className="w-5 h-5 animate-spin" />
              Traitement en cours...
            </>
          ) : (
            <>
              <Play className="w-5 h-5" />
              Appliquer les modifications
            </>
          )}
        </button>
      </div>

      {/* Results */}
      {result && (
        <div className="bg-white dark:bg-gray-800 rounded-lg p-6 shadow-sm border border-gray-200 dark:border-gray-700">
          <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-200 mb-4 flex items-center">
            {result.success ? (
              <CheckCircle2 className="w-5 h-5 mr-2 text-green-500" />
            ) : (
              <AlertTriangle className="w-5 h-5 mr-2 text-red-500" />
            )}
            Résultats du traitement
          </h3>

          <div className="grid grid-cols-3 gap-4 mb-4">
            <div className="text-center p-4 bg-green-50 dark:bg-green-900/20 rounded-lg">
              <div className="text-2xl font-bold text-green-600 dark:text-green-400">
                {result.processed}
              </div>
              <div className="text-sm text-green-600 dark:text-green-400">Traités</div>
            </div>
            <div className="text-center p-4 bg-red-50 dark:bg-red-900/20 rounded-lg">
              <div className="text-2xl font-bold text-red-600 dark:text-red-400">
                {result.errorCount}
              </div>
              <div className="text-sm text-red-600 dark:text-red-400">Erreurs</div>
            </div>
            <div className="text-center p-4 bg-blue-50 dark:bg-blue-900/20 rounded-lg">
              <div className="text-2xl font-bold text-blue-600 dark:text-blue-400">
                {handles.length}
              </div>
              <div className="text-sm text-blue-600 dark:text-blue-400">Total</div>
            </div>
          </div>

          {result.results.length > 0 && (
            <div className="space-y-2 max-h-60 overflow-y-auto">
              <h4 className="font-medium text-gray-700 dark:text-gray-300 mb-2">Détails des modifications :</h4>
              {result.results.map((item, index) => (
                <div
                  key={index}
                  className="p-3 bg-gray-50 dark:bg-gray-700 rounded-lg text-sm"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-blue-600 dark:text-blue-400">{item.handle}</span>
                    <span className="text-gray-500 dark:text-gray-400">{item.entityType}</span>
                  </div>
                  <div className="text-gray-600 dark:text-gray-400 mt-1">
                    Calque: {item.layer}
                  </div>
                  {item.modifications.length > 0 && (
                    <div className="text-green-600 dark:text-green-400 mt-1">
                      {item.modifications.join(', ')}
                    </div>
                  )}
                  {item.message && (
                    <div className="text-yellow-600 dark:text-yellow-400 mt-1">
                      {item.message}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {result.errors.length > 0 && (
            <div className="space-y-2 max-h-40 overflow-y-auto mt-4">
              <h4 className="font-medium text-red-700 dark:text-red-400 mb-2">Erreurs :</h4>
              {result.errors.map((error, index) => (
                <div
                  key={index}
                  className="p-3 bg-red-50 dark:bg-red-900/20 rounded-lg text-sm text-red-700 dark:text-red-400"
                >
                  <span className="font-mono">{error.handle}</span>: {error.error}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default BatchProcessor;