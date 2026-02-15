
import React, { useState, useEffect, useMemo } from 'react';
import { 
  Search, 
  BarChart3, 
  Filter, 
  FileSpreadsheet, 
  RefreshCw, 
  Box, 
  Loader2, 
  ChevronUp, 
  ChevronDown, 
  X,
  ArrowUpDown,
  ListFilter,
  CheckCircle2,
  AlertCircle,
  // Added Trash2 to imports
  Trash2
} from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { CADService } from '../../bridge';

type SortKey = 'name' | 'count' | 'type';
type SortOrder = 'asc' | 'desc' | null;

const BlockCounter: React.FC = () => {
  const [data, setData] = useState<any[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  
  // Filter and Sort State
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('All');
  const [sortConfig, setSortConfig] = useState<{ key: SortKey; order: SortOrder }>({ key: 'count', order: 'desc' });

  const handleScan = async () => {
    setIsScanning(true);
    try {
      const results = await CADService.scanBlocks();
      setData(results);
    } catch (e) {
      console.error("Scan error:", e);
    } finally {
      setIsScanning(false);
    }
  };

  const handleExport = async () => {
    if (filteredAndSortedData.length === 0) return;
    setIsExporting(true);
    try {
      const result = await CADService.exportToExcel(filteredAndSortedData);
      if (result.success) {
        // In a real app, we might trigger a browser download here if the backend returns a file path
        console.log("Excel Export Successful");
      }
    } catch (e) {
      console.error("Export error:", e);
    } finally {
      setIsExporting(false);
    }
  };

  useEffect(() => {
    handleScan();
  }, []);

  /**
   * Enhanced Wildcard Search Logic
   * Supports: 
   * - Simple text (contains)
   * - *text* (anywhere)
   * - text* (starts with)
   * - *text (ends with)
   * - ? for single character
   */
  const matchesWildcard = (text: string, pattern: string) => {
    if (!pattern) return true;
    
    // If no wildcards are present, default to "contains" for better UX
    if (!pattern.includes('*') && !pattern.includes('?')) {
      return text.toLowerCase().includes(pattern.toLowerCase());
    }

    const regexPattern = pattern
      .replace(/[.+^${}()|[\]\\]/g, '\\$&') // Escape special regex chars
      .replace(/\*/g, '.*')               // * -> .*
      .replace(/\?/g, '.');               // ? -> .
    
    const regex = new RegExp(`^${regexPattern}$`, 'i');
    return regex.test(text);
  };

  // Multi-Filter and Multi-Sort logic
  const filteredAndSortedData = useMemo(() => {
    let result = [...data];

    // 1. Filtering (Wildcard + Type)
    if (searchQuery.trim()) {
      result = result.filter(item => matchesWildcard(item.name, searchQuery.trim()));
    }
    if (typeFilter !== 'All') {
      result = result.filter(item => item.type === typeFilter);
    }

    // 2. Sorting
    if (sortConfig.order) {
      result.sort((a, b) => {
        const valA = a[sortConfig.key];
        const valB = b[sortConfig.key];
        
        let comparison = 0;
        if (typeof valA === 'string' && typeof valB === 'string') {
          comparison = valA.localeCompare(valB, undefined, { sensitivity: 'base' });
        } else {
          comparison = (valA as number) - (valB as number);
        }
        
        return sortConfig.order === 'asc' ? comparison : -comparison;
      });
    }

    return result;
  }, [data, searchQuery, typeFilter, sortConfig]);

  const toggleSort = (key: SortKey) => {
    setSortConfig(prev => {
      if (prev.key === key) {
        if (prev.order === 'asc') return { key, order: 'desc' };
        if (prev.order === 'desc') return { key, order: null };
        return { key, order: 'asc' };
      }
      return { key, order: 'asc' };
    });
  };

  const getSortIcon = (key: SortKey) => {
    if (sortConfig.key !== key || !sortConfig.order) {
      return <ArrowUpDown size={14} className="text-slate-600 opacity-0 group-hover:opacity-100 transition-opacity" />;
    }
    return sortConfig.order === 'asc' ? 
      <ChevronUp size={14} className="text-emerald-500" /> : 
      <ChevronDown size={14} className="text-emerald-500" />;
  };

  const blockTypes = useMemo(() => {
    return ['All', ...Array.from(new Set(data.map(i => i.type)))];
  }, [data]);

  const totalQty = filteredAndSortedData.reduce((acc, curr) => acc + curr.count, 0);
  const chartData = [...filteredAndSortedData].sort((a, b) => b.count - a.count).slice(0, 8);

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-500">
      
      {/* Top Header Section with Stats */}
      <div className="flex flex-col md:flex-row gap-4">
        <div className="flex-1 grid grid-cols-2 md:grid-cols-3 gap-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow-lg">
            <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1">Items Found</p>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-black text-white mono">{isScanning ? '...' : totalQty}</span>
              <span className="text-[10px] font-bold text-slate-500">Total Units</span>
            </div>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow-lg">
            <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1">Definitions</p>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-black text-emerald-400 mono">{isScanning ? '...' : filteredAndSortedData.length}</span>
              <span className="text-[10px] font-bold text-slate-500">Unique Blocks</span>
            </div>
          </div>
          <div className="hidden md:flex bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow-lg flex-col justify-center">
             <div className="flex items-center gap-2 mb-1">
                <div className={`w-2 h-2 rounded-full ${isScanning ? 'bg-amber-500 animate-pulse' : 'bg-emerald-500'}`} />
                <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Engine Status</span>
             </div>
             <p className="text-xs font-bold text-slate-200">{isScanning ? 'Scanning Database...' : 'Ready for analysis'}</p>
          </div>
        </div>

        <div className="flex gap-2">
          <button 
            onClick={handleScan}
            disabled={isScanning}
            className="px-6 bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-2xl font-black text-[10px] uppercase tracking-widest border border-slate-700 transition-all flex items-center gap-2 active:scale-95 disabled:opacity-50"
          >
            {isScanning ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
            REFRESH SCAN
          </button>
          <button 
            onClick={handleExport}
            disabled={filteredAndSortedData.length === 0 || isExporting}
            className="px-6 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-2xl font-black text-[10px] uppercase tracking-widest transition-all shadow-lg shadow-emerald-500/10 flex items-center gap-2 active:scale-95 disabled:bg-slate-800 disabled:text-slate-600"
          >
            {isExporting ? <Loader2 size={16} className="animate-spin" /> : <FileSpreadsheet size={16} />}
            EXPORT EXCEL
          </button>
        </div>
      </div>

      {/* Advanced Filter Bar */}
      <div className="bg-slate-900/50 backdrop-blur-md border border-slate-800 rounded-[2rem] p-4 flex flex-col md:flex-row items-center gap-4 shadow-xl">
        <div className="relative flex-1 group">
          <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 group-focus-within:text-emerald-500 transition-colors" />
          <input 
            type="text" 
            placeholder="Wildcard Search: *MOB* or Poteau*" 
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 rounded-xl py-3 pl-12 pr-10 text-xs font-bold text-slate-200 focus:outline-none focus:ring-1 focus:ring-emerald-500/50 transition-all placeholder:text-slate-600"
          />
          {searchQuery && (
            <button 
              onClick={() => setSearchQuery('')}
              className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 px-4 py-2 bg-slate-950 border border-slate-800 rounded-xl">
            <Filter size={14} className="text-slate-600" />
            <select 
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="bg-transparent text-[11px] font-black text-slate-400 outline-none uppercase tracking-tighter"
            >
              {blockTypes.map(t => <option key={t} value={t} className="bg-slate-900">{t} TYPE</option>)}
            </select>
          </div>

          <div className="h-8 w-[1px] bg-slate-800 hidden md:block" />

          <button 
            onClick={() => { setSearchQuery(''); setTypeFilter('All'); setSortConfig({ key: 'count', order: 'desc' }); }}
            className="p-3 text-slate-500 hover:text-red-400 transition-all"
            title="Reset Filters"
          >
            <Trash2 size={18} />
          </button>
        </div>
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        
        {/* Table Column */}
        <div className="xl:col-span-8 bg-slate-900 border border-slate-800 rounded-[2.5rem] overflow-hidden flex flex-col shadow-2xl">
          <div className="p-6 border-b border-slate-800 flex items-center justify-between bg-slate-950/20">
            <div className="flex items-center gap-3">
              <ListFilter size={18} className="text-emerald-500" />
              <h3 className="text-xs font-black text-slate-100 uppercase tracking-widest">Inventory List</h3>
            </div>
            <div className="flex items-center gap-2">
               <span className="text-[10px] font-bold text-slate-500 uppercase px-3 py-1 bg-slate-950 rounded-full border border-slate-800">
                 {filteredAndSortedData.length} Results
               </span>
            </div>
          </div>

          <div className="flex-1 overflow-auto max-h-[600px] custom-scrollbar">
            <table className="w-full text-left border-separate border-spacing-0">
              <thead className="bg-slate-950/50 sticky top-0 z-10 backdrop-blur-lg">
                <tr className="text-[10px] font-black text-slate-500 uppercase tracking-[0.15em]">
                  <th 
                    className="px-6 py-5 border-b border-slate-800 cursor-pointer group select-none hover:bg-slate-900/50 transition-colors"
                    onClick={() => toggleSort('name')}
                  >
                    <div className="flex items-center gap-2">
                      Block Definition
                      {getSortIcon('name')}
                    </div>
                  </th>
                  <th 
                    className="px-6 py-5 border-b border-slate-800 cursor-pointer group select-none hover:bg-slate-900/50 transition-colors text-center"
                    onClick={() => toggleSort('count')}
                  >
                    <div className="flex items-center justify-center gap-2">
                      Quantity
                      {getSortIcon('count')}
                    </div>
                  </th>
                  <th 
                    className="px-6 py-5 border-b border-slate-800 cursor-pointer group select-none hover:bg-slate-900/50 transition-colors"
                    onClick={() => toggleSort('type')}
                  >
                    <div className="flex items-center gap-2">
                      Type
                      {getSortIcon('type')}
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/30">
                {filteredAndSortedData.length > 0 ? filteredAndSortedData.map((item, idx) => (
                  <tr key={idx} className="group hover:bg-emerald-500/[0.02] transition-all cursor-default">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-4">
                        <div className="w-8 h-8 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-center text-slate-600 group-hover:text-emerald-500 transition-colors">
                          <Box size={16} />
                        </div>
                        <span className="text-sm font-bold text-slate-200 group-hover:text-white transition-colors">{item.name}</span>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-center">
                      <div className="inline-flex items-center justify-center bg-slate-950 border border-slate-800 px-4 py-1 rounded-full group-hover:border-emerald-500/30 transition-all">
                        <span className="text-xs font-black text-emerald-400 mono">{item.count.toString().padStart(2, '0')}</span>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2">
                        <div className={`w-1.5 h-1.5 rounded-full ${item.type === 'Dynamic' ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]' : 'bg-slate-700'}`} />
                        <span className={`text-[10px] font-black uppercase tracking-widest ${item.type === 'Dynamic' ? 'text-emerald-500' : 'text-slate-500'}`}>
                          {item.type}
                        </span>
                      </div>
                    </td>
                  </tr>
                )) : (
                  <tr>
                    <td colSpan={3} className="py-32 text-center">
                      <div className="flex flex-col items-center justify-center gap-4 opacity-30">
                        <Search size={48} />
                        <div>
                          <p className="text-sm font-black uppercase tracking-widest">No Matches Found</p>
                          <p className="text-[10px] font-bold mt-1">Try adjusting your filters or wildcard query</p>
                        </div>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Chart & Insights Column */}
        <div className="xl:col-span-4 space-y-6">
          <div className="bg-slate-900 border border-slate-800 rounded-[2.5rem] p-8 shadow-2xl flex flex-col h-[400px]">
            <div className="flex items-center justify-between mb-8">
              <h3 className="text-xs font-black text-slate-100 uppercase tracking-widest flex items-center gap-2">
                <BarChart3 size={16} className="text-emerald-500" /> TOP 8 FREQUENCY
              </h3>
            </div>
            
            <div className="flex-1">
              {chartData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" horizontal={false} />
                    <XAxis type="number" hide />
                    <YAxis 
                      dataKey="name" 
                      type="category" 
                      width={80} 
                      tick={{ fill: '#64748b', fontSize: 10, fontWeight: 'bold' }} 
                      axisLine={false} 
                      tickLine={false} 
                    />
                    <Tooltip 
                      cursor={{ fill: 'rgba(16, 185, 129, 0.05)' }}
                      contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #1e293b', borderRadius: '16px', fontSize: '10px' }} 
                      itemStyle={{ fontWeight: 'bold', color: '#10b981' }}
                    />
                    <Bar dataKey="count" radius={[0, 8, 8, 0]} barSize={20}>
                      {chartData.map((_, index) => (
                        <Cell key={index} fill={index === 0 ? '#10b981' : '#334155'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-slate-700 italic text-xs">No chart data available</div>
              )}
            </div>
          </div>

          <div className="bg-gradient-to-br from-emerald-500/10 to-transparent border border-emerald-500/20 rounded-[2rem] p-6 shadow-xl relative overflow-hidden">
            <div className="absolute top-0 right-0 p-4 opacity-5">
              <Box size={80} />
            </div>
            <div className="flex items-center gap-3 mb-4">
              <AlertCircle size={18} className="text-emerald-500" />
              <h4 className="text-[11px] font-black text-white uppercase tracking-widest">Engine Insights</h4>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed font-medium">
              The scanner has processed <span className="text-emerald-400 font-bold">{data.length} definitions</span>. 
              {chartData.length > 0 && (
                <> The block <span className="text-white font-bold">"{chartData[0].name}"</span> accounts for <span className="text-emerald-400 font-bold">{((chartData[0].count / (totalQty || 1)) * 100).toFixed(1)}%</span> of your drawing's total units.</>
              )}
            </p>
            <div className="mt-6 flex gap-2">
               <div className="px-3 py-1 bg-emerald-500/20 rounded-lg text-[9px] font-black text-emerald-400 uppercase">Healthy Database</div>
               <div className="px-3 py-1 bg-slate-900/50 rounded-lg text-[9px] font-black text-slate-500 uppercase">Verified Sync</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default BlockCounter;
