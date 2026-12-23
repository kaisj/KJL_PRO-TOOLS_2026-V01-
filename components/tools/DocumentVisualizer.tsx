import { getErrorMessage } from '../../utils/errors';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  FileText, FileSpreadsheet, FileType, Check, 
  Search, ZoomIn, ZoomOut, RotateCw, Download, 
  Grid, List as ListIcon, Maximize2, ShieldAlert, 
  Sparkles, CheckCircle, ChevronLeft, ChevronRight, 
  Printer, Type, Layout, Eye, Clipboard, Sliders,
  SlidersHorizontal, Percent, Info, Map, HelpCircle, X
} from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from 'recharts';
import * as XLSX from 'xlsx';
import { CADService, getDocumentDownloadUrl } from '../../bridge';
import { hasWildcards, matchesWildcard } from '../../utils/wildcardMatch';

interface DocumentVisualizerProps {
  fileName: string;
  filePath: string;
  fileExtension: string;
  fileSize?: string;
  onClose: () => void;
}

const DocumentVisualizer: React.FC<DocumentVisualizerProps> = ({ 
  fileName, 
  filePath, 
  fileExtension, 
  fileSize = "N/A", 
  onClose 
}) => {
  const ext = fileExtension.toLowerCase();
  
  // PDF state
  const [pdfPage, setPdfPage] = useState(1);
  const [pdfPagesCount, setPdfPagesCount] = useState(0);
  const [pdfZoom, setPdfZoom] = useState(100);
  const [pdfSearch, setPdfSearch] = useState('');
  const [isAnnotated, setIsAnnotated] = useState(false);
  const [pdfNotes, setPdfNotes] = useState<string[]>([]);
  const [newNote, setNewNote] = useState('');

  // DOCX / Text state
  const [docFont, setDocFont] = useState<'sans' | 'serif' | 'mono'>('serif');
  const [docFontSize, setDocFontSize] = useState(14);
  const [docTheme, setDocTheme] = useState<'clean' | 'sepia' | 'dark'>('clean');
  const [docWordCount, setDocWordCount] = useState(0);
  const [aiSummary, setAiSummary] = useState<string>('');

  // Excel Spreadsheet state
  const [excelData, setExcelData] = useState<Array<Record<string, unknown>>>([]);
  const [excelColumns, setExcelColumns] = useState<string[]>([]);
  const [excelSheetNames, setExcelSheetNames] = useState<string[]>([]);
  const [activeSheet, setActiveSheet] = useState('');
  const [excelSearch, setExcelSearch] = useState('');
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortAsc, setSortAsc] = useState(true);
  const [selectedExcelRow, setSelectedExcelRow] = useState<number | null>(null);

  // Image Editor / Viewer state
  const [imgZoom, setImgZoom] = useState(100);
  const [imgRotation, setImgRotation] = useState(0);
  const [imgBrightness, setImgBrightness] = useState(100);
  const [imgContrast, setImgContrast] = useState(100);
  const [imgSaturation, setImgSaturation] = useState(100);
  const [imgGrayscale, setImgGrayscale] = useState(0);
  const [imgSepia, setImgSepia] = useState(0);
  const [imgHue, setImgHue] = useState(0);
  const [imgCursorColor, setImgCursorColor] = useState({ r: 255, g: 255, b: 255, hex: '#FFFFFF' });
  const [imgHovering, setImgHovering] = useState(false);
  const imageCanvasRef = useRef<HTMLCanvasElement>(null);

  // Reads the real document from the local Flask/AutoCAD bridge.
  const [documentError, setDocumentError] = useState<string | null>(null);
  const [documentText, setDocumentText] = useState('');
  const [documentMeta, setDocumentMeta] = useState<{ fileName: string; createdAt: string } | null>(null);
  const [pdfPages, setPdfPages] = useState<{ page: number; text: string }[]>([]);
  const [imageDataUrl, setImageDataUrl] = useState('');
  const [sheetsData, setSheetsData] = useState<
    Record<string, { columns: string[]; rows: Array<Record<string, unknown>> }>
  >({});
  const [copiedStats, setCopiedStats] = useState(false);

  useEffect(() => {
    let alive = true;
    const loadDocument = async () => {
      setDocumentError(null);
      try {
        const data = (await CADService.readDocument(filePath)) as {
          fileName?: unknown;
          createdAt?: unknown;
          sheets?: Array<{ name?: unknown; columns?: unknown[]; rows?: unknown[] }>;
          pages?: Array<{ page?: unknown; text?: unknown }>;
          image?: unknown;
          text?: unknown;
          wordCount?: unknown;
        } | null;
        if (!alive) return;
        setDocumentMeta(data?.fileName ? {
          fileName: String(data.fileName),
          createdAt: String(data.createdAt || ''),
        } : null);

        if (Array.isArray(data?.sheets)) {
          const names: string[] = data.sheets.map((sheet) => String(sheet.name));
          const mapped: Record<string, { columns: string[]; rows: Array<Record<string, unknown>> }> = {};
          for (const sheet of data.sheets) {
            mapped[String(sheet.name)] = {
              columns: Array.isArray(sheet.columns) ? sheet.columns.map(String) : [],
              rows: Array.isArray(sheet.rows) ? (sheet.rows as Array<Record<string, unknown>>) : [],
            };
          }
          setSheetsData(mapped);
          setExcelSheetNames(names);
          setActiveSheet(names[0] || '');
          setExcelData(mapped[names[0]]?.rows || []);
          setExcelColumns(mapped[names[0]]?.columns || []);
        } else if (Array.isArray(data?.pages)) {
          const pages = data.pages.map((page) => ({
            page: Number(page.page) || 1,
            text: typeof page.text === 'string' ? page.text : '',
          }));
          setPdfPages(pages);
          setPdfPagesCount(pages.length);
          setPdfPage(1);
        } else if (typeof data?.image === 'string') {
          setImageDataUrl(data.image);
        } else {
          setDocumentText(typeof data?.text === 'string' ? data.text : '');
          setDocWordCount(typeof data?.wordCount === 'number' ? data.wordCount : 0);
        }
      } catch (err) {
        if (alive) setDocumentError(getErrorMessage(err));
      }
    };
    loadDocument();
    return () => { alive = false; };
  }, [filePath]);

  useEffect(() => {
    if (activeSheet && sheetsData[activeSheet]) {
      setExcelData(sheetsData[activeSheet].rows);
      setExcelColumns(sheetsData[activeSheet].columns);
    }
  }, [activeSheet, sheetsData]);

  const highlightText = (value: string, query: string) => {
    const term = query.trim();
    if (!term) return value;
    if (hasWildcards(term) && !/\s/.test(term)) {
      const tokens = value.split(/(\s+)/);
      return tokens.map((token, index) => {
        if (!token || /^\s+$/.test(token)) {
          return <React.Fragment key={index}>{token}</React.Fragment>;
        }
        const cleaned = token.replace(/^[.,;:!?"'()[\]{}]+|[.,;:!?"'()[\]{}]+$/g, '');
        const matched = matchesWildcard(token, term) || (cleaned && matchesWildcard(cleaned, term));
        return matched
          ? <mark key={index} className="bg-emerald-200 text-emerald-950 rounded px-0.5">{token}</mark>
          : <React.Fragment key={index}>{token}</React.Fragment>;
      });
    }
    const parts = value.split(new RegExp(`(${term.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')})`, 'gi'));
    return parts.map((part, index) =>
      part.toLowerCase() === term.toLowerCase()
        ? <mark key={index} className="bg-emerald-200 text-emerald-950 rounded px-0.5">{part}</mark>
        : <React.Fragment key={index}>{part}</React.Fragment>
    );
  };

  // Search filter for spreadsheets
  const filteredExcelRows = useMemo(() => {
    let rows = [...excelData];
    if (excelSearch.trim() !== '') {
      rows = rows.filter((row) =>
        Object.values(row).some((val) => matchesWildcard(String(val ?? ''), excelSearch))
      );
    }
    if (sortCol) {
      rows.sort((a, b) => {
        const valA = a[sortCol];
        const valB = b[sortCol];
        if (typeof valA === 'number' && typeof valB === 'number') {
          return sortAsc ? valA - valB : valB - valA;
        }
        return sortAsc 
          ? String(valA).localeCompare(String(valB)) 
          : String(valB).localeCompare(String(valA));
      });
    }
    return rows;
  }, [excelData, excelSearch, sortCol, sortAsc]);

  const handleSort = (colName: string) => {
    if (sortCol === colName) {
      setSortAsc(!sortAsc);
    } else {
      setSortCol(colName);
      setSortAsc(true);
    }
  };

  // Genuine local statistics only: no simulated AI analysis.
  const triggerAiSummary = () => {
    if (documentError) {
      setAiSummary(`Analyse indisponible : ${documentError}`);
      return;
    }
    if (Array.isArray(excelData) && excelData.length > 0) {
      const numericColumns = excelColumns.filter(col =>
        excelData.some(row => typeof row[col] === 'number')
      );
      const stats = numericColumns.map(col => {
        const values = excelData.map(row => Number(row[col])).filter(Number.isFinite);
        const total = values.reduce((sum, value) => sum + value, 0);
        return `• ${col} : total ${total.toFixed(2)}, moyenne ${(total / values.length).toFixed(2)}`;
      });
      setAiSummary([
        `📊 STATISTIQUES RÉELLES — ${fileName}`,
        `• Feuille : ${activeSheet || '—'}`,
        `• Lignes : ${excelData.length}`,
        `• Colonnes : ${excelColumns.length}`,
        ...stats,
      ].join('\n'));
      return;
    }
    if (documentText) {
      const words = documentText.trim().split(/\s+/).filter(Boolean);
      setAiSummary([
        `📄 STATISTIQUES RÉELLES — ${fileName}`,
        `• Mots : ${words.length}`,
        `• Caractères : ${documentText.length}`,
        `• Lignes : ${documentText.split(/\r?\n/).length}`,
      ].join('\n'));
      return;
    }
    setAiSummary('Aucune donnée réelle disponible pour analyse.');
  };

  // Add Annotation
  const handleAddAnnotation = () => {
    if (newNote.trim()) {
      setPdfNotes([...pdfNotes, newNote.trim()]);
      setNewNote('');
      setIsAnnotated(true);
    }
  };

  // Draws the real local image into the inspection canvas.
  useEffect(() => {
    if (!imageDataUrl) return;
    const canvas = imageCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = new Image();
    img.onload = () => {
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      ctx.drawImage(img, 0, 0);
    };
    img.onerror = () => setDocumentError('Le fichier image local est illisible.');
    img.src = imageDataUrl;
  }, [imageDataUrl]);

  const handleImageMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = imageCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * canvas.width);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * canvas.height);

    try {
      const pixel = ctx.getImageData(x, y, 1, 1).data;
      const rgb = `rgb(${pixel[0]}, ${pixel[1]}, ${pixel[2]})`;
      const hex = "#" + ((1 << 24) + (pixel[0] << 16) + (pixel[1] << 8) + pixel[2]).toString(16).slice(1).toUpperCase();
      setImgCursorColor({ r: pixel[0], g: pixel[1], b: pixel[2], hex });
      setImgHovering(true);
    } catch (err) {
      // Ignored cross-origin block limits
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-md flex items-center justify-center z-50 p-4 min-w-[320px] animate-in fade-in duration-200">
      
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2.5rem] shadow-2xl w-full max-w-6xl h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-250">
        
        {/* Visualizer Header */}
        <div className="px-8 py-5 border-b border-slate-150 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/20 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 flex items-center justify-center">
              {ext === '.pdf' && <FileText size={22} />}
              {(ext === '.xlsx' || ext === '.xls' || ext === '.csv') && <FileSpreadsheet size={22} />}
              {(ext === '.docx' || ext === '.doc' || ext === '.txt') && <FileType size={22} />}
              {['.png', '.jpg', '.jpeg', '.bmp'].includes(ext) && <Layout size={22} />}
            </div>
            <div>
              <span className="text-[9px] font-black uppercase text-emerald-500 tracking-wider flex items-center gap-1.5">
                <CheckCircle size={10} className="animate-pulse" /> Visionneuse Open-Source Intégrée
              </span>
              <h2 className="text-sm font-black text-slate-800 dark:text-slate-100 uppercase tracking-wide truncate max-w-sm md:max-w-md" title={fileName}>
                {fileName}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="text-[10px] font-mono text-slate-500 bg-slate-100 dark:bg-slate-950 px-2.5 py-1 rounded-lg border border-slate-200/50 dark:border-slate-800/50">{fileSize}</span>
            <button 
              onClick={triggerAiSummary}
              className="px-4 py-2 bg-gradient-to-r from-emerald-500 to-teal-500 text-white dark:text-slate-950 text-[10px] font-black uppercase tracking-widest rounded-xl hover:shadow-lg transition-all flex items-center gap-1.5"
            >
              <Sparkles size={12} /> STATISTIQUES
            </button>
            <button 
              onClick={onClose}
              className="text-slate-400 hover:text-slate-900 dark:hover:text-white p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition duration-200 text-xs font-bold font-mono"
            >
              FERMER (X)
            </button>
          </div>
        </div>

        {/* Core Layout Split */}
        <div className="flex-1 flex overflow-hidden min-h-0">
          
          {/* Main Visualizer Area */}
          <div className="flex-1 overflow-auto bg-slate-50 dark:bg-slate-950 p-6 flex flex-col custom-scrollbar relative border-r border-slate-150 dark:border-slate-850">

            {documentError && (
              <div className="mb-5 p-4 rounded-2xl border border-rose-300 bg-rose-50 text-rose-800 text-[11px] font-bold flex items-start gap-2">
                <ShieldAlert size={16} className="shrink-0 mt-0.5" />
                <div>
                  <div className="uppercase tracking-wider text-[9px] mb-1">Lecture du document impossible</div>
                  <div className="font-mono break-words">{documentError}</div>
                </div>
              </div>
            )}

            {/* ========================================================= */}
            {/* PDF VISUALIZER ENGINE                                    */}
            {/* ========================================================= */}
            {ext === '.pdf' && (
              <div className="flex-grow flex flex-col justify-between items-center h-full max-w-3xl mx-auto w-full gap-4">
                {/* PDF Controls */}
                <div className="w-full flex justify-between bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 rounded-2xl shadow-sm gap-4">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setPdfPage(p => Math.max(1, p - 1))}
                      disabled={pdfPage <= 1}
                      className="p-1 px-2 text-[10px] bg-slate-100 border hover:bg-slate-200 dark:bg-slate-950 dark:border-slate-800 rounded font-bold disabled:opacity-40"
                    >
                      PRÉCÉDENT
                    </button>
                    <span className="text-[10px] font-black font-mono text-slate-500 dark:text-slate-400">
                      PAGE {pdfPages.length ? pdfPage : 0} SUR {pdfPages.length}
                    </span>
                    <button
                      onClick={() => setPdfPage(p => Math.min(pdfPages.length, p + 1))}
                      disabled={pdfPage >= pdfPages.length}
                      className="p-1 px-2 text-[10px] bg-slate-100 border hover:bg-slate-200 dark:bg-slate-950 dark:border-slate-800 rounded font-bold disabled:opacity-40"
                    >
                      SUIVANT
                    </button>
                  </div>

                  <div className="flex items-center gap-3">
                    <button onClick={() => setPdfZoom(z => Math.max(50, z - 10))} className="p-1.5 text-slate-400 hover:text-emerald-500 transition"><ZoomOut size={14} /></button>
                    <span className="text-[10px] font-mono font-black text-slate-500">{pdfZoom}%</span>
                    <button onClick={() => setPdfZoom(z => Math.min(200, z + 10))} className="p-1.5 text-slate-400 hover:text-emerald-500 transition"><ZoomIn size={14} /></button>
                  </div>

                  <div className="flex items-center border border-slate-200 dark:border-slate-800 rounded-xl px-2 py-0.5 bg-slate-50 dark:bg-slate-950 max-w-[150px]">
                    <Search size={11} className="text-slate-400 shrink-0 mr-1.5" />
                    <input
                      type="text"
                      placeholder="Filtrer texte..."
                      value={pdfSearch}
                      onChange={(e) => setPdfSearch(e.target.value)}
                      className="bg-transparent text-[10px] text-slate-700 dark:text-slate-300 outline-none w-full"
                    />
                  </div>
                </div>

                <div
                  className="bg-white text-slate-900 border border-slate-300/40 rounded-xl p-8 max-w-2xl w-full min-h-[420px] shadow-lg flex flex-col justify-between transition-all"
                  style={{ transform: `scale(${pdfZoom / 100})`, transformOrigin: 'top center' }}
                >
                  <div className="border-b-2 border-slate-900 pb-4 flex justify-between items-center">
                    <span className="text-[9px] font-black tracking-widest text-emerald-600">KJL AUTOMATION INDUSTRIELLE</span>
                    <span className="text-[8px] font-mono text-slate-400 uppercase">{documentMeta?.fileName || fileName}</span>
                  </div>

                  <div className="flex-1 pt-6 text-left">
                    {pdfPages.length === 0 && !documentError && (
                      <div className="text-[11px] text-slate-500 font-bold">Aucune page lisible dans ce PDF.</div>
                    )}
                    {pdfPages.length > 0 && (
                      <pre className="whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-slate-700 select-text">
                        {highlightText(pdfPages[pdfPage - 1]?.text || '', pdfSearch)}
                      </pre>
                    )}
                  </div>

                  <div className="border-t border-slate-200 pt-4 flex justify-between items-center text-[8px] font-mono text-slate-400">
                    <span>TEXTE EXTRAIT DU FICHIER RÉEL</span>
                    <span>PAGE {pdfPage} / {pdfPages.length}</span>
                  </div>
                </div>
              </div>
            )}

            {/* ========================================================= */}
            {/* INTERACTIVE EXCEL SPREADSHEET ENGINE                      */}
            {/* ========================================================= */}
            {(ext === '.xlsx' || ext === '.xls' || ext === '.csv') && (
              <div className="flex-grow flex flex-col gap-6 w-full h-full">
                
                {/* Excel Controls & Tabs */}
                <div className="flex flex-col sm:flex-row gap-4 items-center justify-between bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 rounded-3xl shadow-sm shrink-0">
                  <div className="flex items-center gap-2 overflow-x-auto w-full sm:w-auto">
                    {excelSheetNames.map(sheet => (
                      <button 
                        key={sheet}
                        onClick={() => { setActiveSheet(sheet); setSelectedExcelRow(null); }}
                        className={`px-3.5 py-1.5 rounded-xl text-[10px] font-extrabold uppercase tracking-widest border transition-all ${activeSheet === sheet ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400' : 'bg-slate-50 border-slate-250 text-slate-500 dark:bg-slate-950 dark:border-slate-850 hover:bg-slate-100'}`}
                      >
                        {sheet}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-3 w-full sm:w-auto">
                    <div className="relative flex-1 group sm:max-w-[200px]">
                      <Search size={12} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-emerald-500" />
                      <input 
                        type="text" 
                        placeholder="Filtrer les cellules..." 
                        value={excelSearch}
                        onChange={(e) => setExcelSearch(e.target.value)}
                        className="w-full bg-slate-150/40 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl py-2 pl-9 pr-7 text-[10px] font-bold outline-none focus:ring-1 focus:ring-emerald-500/50"
                      />
                      {excelSearch && (
                        <button
                          type="button"
                          onClick={() => setExcelSearch('')}
                          aria-label="Effacer le filtre"
                          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                        >
                          <X size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Spreadsheet Grid Container */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 min-h-0 flex-1">
                  
                  {/* Grid layout */}
                  <div className="lg:col-span-8 flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] overflow-hidden shadow-sm min-h-[300px]">
                    <div className="flex-grow overflow-auto custom-scrollbar">
                      <table className="w-full text-left border-collapse text-[11px]">
                        <thead>
                          <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-850 sticky top-0 z-10 shadow-sm">
                            <th className="p-3 text-center text-slate-400 font-mono text-[10px] border-r border-slate-200 dark:border-slate-850 w-10">#</th>
                            {excelColumns.map(col => (
                              <th 
                                key={col}
                                onClick={() => handleSort(col)}
                                className="p-3 font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 translate-all"
                              >
                                <div className="flex items-center gap-1.5 selection:bg-transparent">
                                  <span>{col}</span>
                                  {sortCol === col && (
                                    <span className="text-[8px] text-emerald-500">{sortAsc ? '▲' : '▼'}</span>
                                  )}
                                </div>
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {filteredExcelRows.map((row, index) => (
                            <tr 
                              key={index}
                              onClick={() => setSelectedExcelRow(index)}
                              className={`border-b last:border-0 border-slate-150 dark:border-slate-850 hover:bg-slate-50/50 dark:hover:bg-slate-950/20 cursor-pointer ${selectedExcelRow === index ? 'bg-emerald-500/[0.04]' : ''}`}
                            >
                              <td className="p-3 text-center font-mono text-slate-400 bg-slate-50/40 dark:bg-slate-950/30 border-r border-slate-200 dark:border-slate-850">{index + 1}</td>
                              {excelColumns.map(col => {
                                const isValNum = typeof row[col] === 'number';
                                return (
                                  <td 
                                    key={col}
                                    className={`p-3 font-bold ${isValNum ? 'font-mono text-emerald-600 dark:text-emerald-450 text-right' : 'text-slate-705 dark:text-slate-300'}`}
                                  >
                                    {isValNum ? String(row[col]) : String(row[col])}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Right Analytics Box */}
                  <div className="lg:col-span-4 flex flex-col gap-6">
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] p-5 shadow-sm space-y-4">
                      <div className="flex items-center gap-2 text-slate-450 block uppercase text-[10px] font-black">
                        <Map size={14} className="text-emerald-500" /> GRAPHION INTÉGRÉ
                      </div>

                      {/* Chart built from the real columns of the active sheet */}
                      <div className="h-[200px] w-full">
                        {(() => {
                          const numericKey = excelColumns.find(col =>
                            excelData.some(row => typeof row[col] === 'number')
                          );
                          const categoryKey = excelColumns.find(col => col !== numericKey) || excelColumns[0];
                          if (!numericKey || !categoryKey) {
                            return <div className="h-full flex items-center justify-center text-[10px] text-slate-400 font-bold">Aucune colonne numérique à graphiquer.</div>;
                          }
                          return (
                            <ResponsiveContainer width="100%" height="100%">
                              <BarChart data={excelData}>
                                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
                                <XAxis dataKey={categoryKey} stroke="#64748b" tick={{ fontSize: 9 }} />
                                <YAxis stroke="#64748b" tick={{ fontSize: 9 }} />
                                <Tooltip contentStyle={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', color: 'var(--text-primary)' }} />
                                <Bar dataKey={numericKey} fill="#10b981" radius={[4, 4, 0, 0]} name={numericKey} />
                              </BarChart>
                            </ResponsiveContainer>
                          );
                        })()}
                      </div>
                      <span className="text-[8px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest text-center block">Calculs en temps réel</span>
                    </div>

                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] p-5 shadow-sm">
                      <span className="text-[9px] font-black text-slate-400 block uppercase mb-2">Diagnostique d'Audit XLS</span>
                      <div className="text-[10px] space-y-1.5 font-bold text-slate-500">
                        <div className="flex justify-between"><span>TOTAL CELLULES :</span><span className="text-slate-850 dark:text-white font-mono">{excelData.length * excelColumns.length}</span></div>
                        <div className="flex justify-between"><span>LIGNES DE DONNÉES :</span><span className="text-slate-850 dark:text-white font-mono">{excelData.length}</span></div>
                        <div className="flex justify-between"><span>COLONNES DE CLASSIFICATION :</span><span className="text-slate-850 dark:text-white font-mono">{excelColumns.length}</span></div>
                      </div>
                    </div>
                  </div>

                </div>

              </div>
            )}

            {/* ========================================================= */}
            {/* WORD / TEXT DOCUMENT READER ENGINE                        */}
            {/* ========================================================= */}
            {(ext === '.docx' || ext === '.txt' || ext === '.md' || ext === '.json' || ext === '.xml' || ext === '.log') && (
              <div className="flex-grow flex flex-col items-center justify-start max-w-3xl mx-auto w-full gap-6">

                {/* Style Bar controls */}
                <div className="w-full flex justify-between bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 rounded-2xl shadow-sm">

                  {/* Theme Switchers */}
                  <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-950 px-1.5 py-1 rounded-xl">
                    {(['clean', 'sepia', 'dark'] as const).map(th => (
                      <button
                        key={th}
                        onClick={() => setDocTheme(th)}
                        className={`px-3 py-1 text-[9px] font-black uppercase tracking-wider rounded-lg transition-all ${docTheme === th ? 'bg-white dark:bg-slate-800 text-emerald-500 shadow-sm' : 'text-slate-450'}`}
                      >
                        {th === 'clean' ? 'Blanc' : th === 'sepia' ? 'Sépia' : 'Noir'}
                      </button>
                    ))}
                  </div>

                  {/* Fonts */}
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setDocFont('serif')}
                      className={`p-1.5 rounded-lg border ${docFont === 'serif' ? 'border-emerald-500 bg-emerald-500/10 text-emerald-500' : 'border-slate-200 dark:border-slate-800 text-slate-400'}`}
                      title="Serif font"
                    >
                      <FileType size={13} />
                    </button>
                    <button
                      onClick={() => setDocFont('sans')}
                      className={`p-1.5 rounded-lg border ${docFont === 'sans' ? 'border-emerald-500 bg-emerald-500/10 text-emerald-500' : 'border-slate-200 dark:border-slate-800 text-slate-400'}`}
                      title="Sans-serif font"
                    >
                      <Type size={13} />
                    </button>
                  </div>

                  {/* Font resizing */}
                  <div className="flex items-center gap-2.5">
                    <button onClick={() => setDocFontSize(s => Math.max(10, s - 1))} className="p-1 px-2 border rounded hover:bg-slate-100 dark:hover:bg-slate-800 font-bold text-xs">-</button>
                    <span className="text-[10px] font-mono font-black text-slate-500">{docFontSize}px</span>
                    <button onClick={() => setDocFontSize(s => Math.min(24, s + 1))} className="p-1 px-2 border rounded hover:bg-slate-100 dark:hover:bg-slate-800 font-bold text-xs">+</button>
                  </div>
                </div>

                {/* Real document content */}
                <div
                  className={`w-full max-w-2xl text-left border rounded-2xl p-10 min-h-[500px] shadow-lg leading-relaxed select-text transition-all ${
                    docTheme === 'clean'
                      ? 'bg-white text-slate-800 border-slate-300/40'
                      : docTheme === 'sepia'
                        ? 'bg-amber-50 text-amber-950 border-amber-200/50'
                        : 'bg-slate-900 border-slate-800 text-slate-200'
                  }`}
                  style={{
                    fontFamily: docFont === 'serif' ? 'Georgia, serif' : docFont === 'mono' ? 'monospace' : 'Inter, sans-serif',
                    fontSize: `${docFontSize}px`
                  }}
                >
                  <div className="border-b border-current/25 pb-4 mb-6 flex justify-between items-center opacity-60 text-[9px] font-mono">
                    <span>{documentMeta?.fileName || fileName}</span>
                    <span>{docWordCount} MOTS</span>
                  </div>

                  {documentText ? (
                    <pre className="whitespace-pre-wrap font-sans">{documentText}</pre>
                  ) : !documentError && (
                    <div className="text-[11px] text-slate-500 font-bold">Ce document ne contient aucun paragraphe lisible.</div>
                  )}
                </div>
              </div>
            )}

            {/* ========================================================= */}
            {/* ADVANCED IMAGE VIEWER & EDITOR ENGINE                    */}
            {/* ========================================================= */}
            {['.png', '.jpg', '.jpeg', '.bmp'].includes(ext) && (
              <div className="flex-grow flex flex-col justify-start items-center w-full gap-6 select-none h-full">
                
                {/* Advanced Adjustment Dashboard controls */}
                <div className="w-full grid grid-cols-1 md:grid-cols-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 rounded-3xl gap-4 shadow-sm text-xs text-left shrink-0">
                  
                  {/* Zoom Rotation */}
                  <div className="space-y-1.5 md:border-r border-slate-200 dark:border-slate-800 pr-3">
                    <span className="text-[9px] font-black uppercase text-slate-400 block tracking-wider">Lentille Zoom</span>
                    <div className="flex items-center gap-2">
                      <button onClick={() => setImgZoom(z => Math.max(20, z - 10))} className="p-1 px-1.5 border hover:bg-slate-100 rounded font-bold"><ZoomOut size={12} /></button>
                      <span className="font-mono font-bold">{imgZoom}%</span>
                      <button onClick={() => setImgZoom(z => Math.min(300, z + 10))} className="p-1 px-1.5 border hover:bg-slate-100 rounded font-bold"><ZoomIn size={12} /></button>
                      <button onClick={() => setImgRotation(r => r + 90)} className="p-1 border hover:bg-slate-100 rounded ml-1" title="Rotation 90°"><RotateCw size={12} /></button>
                    </div>
                  </div>

                  {/* Sliders Lumina */}
                  <div className="space-y-1 md:border-r border-slate-200 dark:border-slate-800 pr-3">
                    <div className="flex justify-between text-[9px] font-black uppercase text-slate-400 tracking-wider">
                      <span>Luminosité</span>
                      <span className="font-mono text-emerald-500">{imgBrightness}%</span>
                    </div>
                    <input 
                      type="range" min="0" max="200" value={imgBrightness} 
                      onChange={(e) => setImgBrightness(Number(e.target.value))}
                      className="w-full accent-emerald-500 h-1 rounded"
                    />

                    <div className="flex justify-between text-[9px] font-black uppercase text-slate-400 tracking-wider pt-1">
                      <span>Contraste</span>
                      <span className="font-mono text-emerald-500">{imgContrast}%</span>
                    </div>
                    <input 
                      type="range" min="0" max="200" value={imgContrast} 
                      onChange={(e) => setImgContrast(Number(e.target.value))}
                      className="w-full accent-emerald-500 h-1 rounded"
                    />
                  </div>

                  {/* Filter Sliders Saturation / Hue */}
                  <div className="space-y-1 md:border-r border-slate-200 dark:border-slate-800 pr-3">
                    <div className="flex justify-between text-[9px] font-black uppercase text-slate-400 tracking-wider">
                      <span>Saturation</span>
                      <span className="font-mono text-emerald-500">{imgSaturation}%</span>
                    </div>
                    <input 
                      type="range" min="0" max="200" value={imgSaturation} 
                      onChange={(e) => setImgSaturation(Number(e.target.value))}
                      className="w-full accent-emerald-500 h-1 rounded"
                    />

                    <div className="flex justify-between text-[9px] font-black uppercase text-slate-400 tracking-wider pt-1">
                      <span>Grisaille</span>
                      <span className="font-mono text-emerald-500">{imgGrayscale}%</span>
                    </div>
                    <input 
                      type="range" min="0" max="100" value={imgGrayscale} 
                      onChange={(e) => setImgGrayscale(Number(e.target.value))}
                      className="w-full accent-emerald-500 h-1 rounded"
                    />
                  </div>

                  {/* Reset adjustment */}
                  <div className="flex items-center justify-center p-2">
                    <button 
                      onClick={() => {
                        setImgZoom(100); setImgRotation(0); setImgBrightness(100);
                        setImgContrast(100); setImgSaturation(100); setImgGrayscale(0);
                        setImgSepia(0); setImgHue(0);
                      }}
                      className="w-full p-2 hover:bg-slate-100 dark:hover:bg-slate-800 text-[10px] font-black border uppercase tracking-wider rounded-xl hover:text-rose-500 transition-colors"
                    >
                      RÉINITIALISER FILTRES
                    </button>
                  </div>

                </div>

                {/* Inspect Canvas Image viewport */}
                <div className="flex-grow flex items-center justify-center border border-slate-300/40 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 rounded-2xl overflow-hidden max-h-[460px] w-full min-h-[300px] relative shadow-inner">
                  
                  <div 
                    className="transition-all duration-100 ease-out flex items-center justify-center"
                    style={{
                      transform: `scale(${imgZoom / 100}) rotate(${imgRotation}deg)`,
                      filter: `brightness(${imgBrightness}%) contrast(${imgContrast}%) saturate(${imgSaturation}%) grayscale(${imgGrayscale}%) sepia(${imgSepia}%) hue-rotate(${imgHue}deg)`
                    }}
                  >
                    <canvas 
                      ref={imageCanvasRef} 
                      onMouseMove={handleImageMouseMove}
                      className="max-w-full h-auto cursor-crosshair shadow-lg rounded-lg border border-slate-800"
                    />
                  </div>

                  {/* Color Pipette HUD Overlay */}
                  <div className="absolute top-4 left-4 bg-white/95 dark:bg-slate-900/90 backdrop-blur-md rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex flex-col gap-1.5 text-[9px] text-left">
                    <span className="font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest block">PIPETTE COULEUR CAD</span>
                    <div className="flex items-center gap-2 font-mono font-black text-slate-800 dark:text-slate-200 uppercase">
                      <div className="w-5 h-5 rounded border border-white/20 shadow-sm" style={{ backgroundColor: imgCursorColor.hex }} />
                      <div className="space-y-0.2 select-all">
                        <div>HEXA : {imgCursorColor.hex}</div>
                        <div>RGB  : R:{imgCursorColor.r} G:{imgCursorColor.g} B:{imgCursorColor.b}</div>
                      </div>
                    </div>
                  </div>

                  <span className="absolute bottom-4 text-[9px] font-black text-slate-600 dark:text-slate-400 bg-white/95 dark:bg-slate-900/80 p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 tracking-wider">IMAGE RÉELLE : {imageDataUrl ? 'chargée depuis le disque local' : 'en attente de lecture'}</span>

                </div>

              </div>
            )}

          </div>

          {/* AI / Inspector Diagnostics Side-panel */}
          <div className="w-72 bg-white dark:bg-slate-900 p-6 flex flex-col gap-6 overflow-y-auto custom-scrollbar shrink-0 text-left">
            
            {/* Metadata Diagnostics */}
            <div className="space-y-3 shrink-0">
              <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider block">Diagnostics dossier</span>
              <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-850 rounded-2xl text-[10px] space-y-1.5 font-bold">
                <div className="flex justify-between">
                  <span className="text-slate-450 uppercase">Chemin d'Accès :</span>
                  <span className="text-slate-700 dark:text-slate-300 font-mono truncate max-w-[120px] select-all uppercase">{filePath}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-450 uppercase">Modifié le :</span>
                  <span className="text-slate-700 dark:text-slate-300 font-mono">{documentMeta?.createdAt || '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-450 uppercase">Catégorie index :</span>
                  <span className="text-emerald-500 uppercase font-black">{ext.slice(1)} Document</span>
                </div>
              </div>
            </div>

            {/* AI Assistant Output with gorgeous animation and layout */}
            <div className="flex-1 flex flex-col gap-3 min-h-[160px]">
              <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider block">Statistiques réelles du document</span>

              <div className="flex-grow bg-slate-50 dark:bg-slate-950 p-4 rounded-3xl border border-slate-150 dark:border-slate-850 text-slate-705 dark:text-slate-300 text-[10px] leading-relaxed font-bold flex flex-col justify-between shadow-inner">
                {aiSummary ? (
                  <div className="space-y-3">
                    <div className="flex items-center gap-1.5 text-emerald-500">
                      <Sparkles size={13} className="animate-bounce" />
                      <span className="text-[8px] font-black uppercase tracking-wider">Données lues sur le disque local</span>
                    </div>
                    <pre className="whitespace-pre-wrap font-sans text-[10px] max-h-[300px] overflow-y-auto custom-scrollbar text-slate-700 dark:text-slate-350 select-text leading-relaxed font-medium">
                      {aiSummary}
                    </pre>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center flex-1 text-slate-400 py-6 text-center">
                    <HelpCircle size={22} className="text-emerald-500 mb-2 animate-pulse" />
                    <span className="text-[9px] font-black uppercase tracking-widest">Analyse disponible</span>
                    <p className="text-[8px] text-slate-500 mt-1 uppercase leading-normal tracking-tight max-w-[150px]">Cliquez sur « Statistiques » pour calculer les métriques à partir du fichier réel.</p>
                  </div>
                )}

                {aiSummary && (
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(aiSummary);
                      setCopiedStats(true);
                      setTimeout(() => setCopiedStats(false), 2000);
                    }}
                    className="mt-3 w-full py-1.5 bg-slate-200 hover:bg-slate-300 dark:bg-slate-900 dark:hover:bg-slate-800 text-[8px] font-black uppercase tracking-widest rounded-lg flex items-center justify-center gap-1.5"
                  >
                    {copiedStats ? <Check size={10} className="text-emerald-500" /> : <Clipboard size={10} />}
                    {copiedStats ? 'Statistiques copiées' : 'Copier les statistiques'}
                  </button>
                )}
              </div>
            </div>

            {/* Local annotation notes (not persisted to AutoCAD) */}
            {ext === '.pdf' && (
              <div className="space-y-3 shrink-0">
                <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">Note d'Annotation</span>
                
                <div className="space-y-2">
                  <div className="flex gap-1.5 bg-slate-50 dark:bg-slate-950 p-1.5 rounded-xl border border-slate-150 dark:border-slate-850">
                    <input 
                      type="text" 
                      placeholder="Ajouter une note..." 
                      value={newNote}
                      onChange={(e) => setNewNote(e.target.value)}
                      className="bg-transparent text-[9px] font-bold text-slate-700 dark:text-slate-300 outline-none w-full px-1.5 py-1"
                    />
                    <button 
                      onClick={handleAddAnnotation}
                      className="px-2.5 py-1 text-[8px] font-black bg-emerald-500 text-white rounded-lg uppercase whitespace-nowrap"
                    >
                      AJOUTER
                    </button>
                  </div>

                  {pdfNotes.length > 0 && (
                    <div className="max-h-[100px] overflow-y-auto custom-scrollbar space-y-1.5">
                      {pdfNotes.map((note, idx) => (
                        <div key={idx} className="p-2 bg-yellow-50 dark:bg-yellow-500/5 text-amber-950 dark:text-amber-200 text-[9px] border border-yellow-200/50 dark:border-yellow-500/10 rounded-lg">
                          {note}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

          </div>

        </div>

        {/* Global Operations Footer */}
        <div className="p-5 bg-slate-50 dark:bg-slate-950 border-t border-slate-150 dark:border-slate-800 shrink-0 flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-[8px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">
            <CheckCircle className="text-emerald-500" size={11} /> {documentError ? 'BRIDGE : LECTURE EN ÉCHEC' : 'BRIDGE : DOCUMENT RÉEL'}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => { window.location.href = getDocumentDownloadUrl(filePath); }}
              className="px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-900 dark:hover:bg-slate-800 border dark:border-slate-800 rounded-xl text-[9px] font-black uppercase tracking-wider flex items-center gap-1.5 text-slate-500 select-none"
            >
              <Download size={11} /> TÉLÉCHARGER ORIGINAL
            </button>
            <button
              onClick={() => window.print()}
              className="p-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-900 rounded-xl border dark:border-slate-800 text-slate-400 hover:text-slate-900 transition"
              title="Imprimer"
            >
              <Printer size={13} />
            </button>
          </div>
        </div>

      </div>

    </div>
  );
};

export default DocumentVisualizer;
