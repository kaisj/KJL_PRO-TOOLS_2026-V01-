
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
  Trash2,
  Target,
  Trophy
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
        // Notification for user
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
   * Supports CAD-style wildcards:
   * - *text* (anywhere)
   * - text* (starts with)
   * - *text (ends with)
   * - ? for single character
   */
  const matchesWildcard = (text: string, pattern: string) => {
    if (!pattern) return true;
    
    // Default to "contains" if no explicit wildcards are used
    if (!pattern.includes('*') && !pattern.includes('?')) {
      return text.toLowerCase().includes(pattern.toLowerCase());
    }

    const regexPattern = pattern
      .replace(/[.+^${}()|[\]\\]/g, '\\$&') 
      .replace(/\*/g, '.*')               
      .replace(/\?/g, '.');               
    
    const regex = new RegExp(`^${regexPattern}$`, 'i');
    return regex.test(text);
  };

  const filteredAndSortedData = useMemo(() => {
    let result = [...data];

    // 1. Multi-Filtering
    if (searchQuery.trim()) {
      result = result.filter(item => matchesWildcard(item.name, searchQuery.trim()));
    }
    if (typeFilter !== 'All') {
      result = result.filter(item => item.type === typeFilter);
    }

    // 2. Multi-Column Sorting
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
      return <ArrowUpDown size={14} className="text-slate-600 opacity-20 group-hover:opacity-100 transition-opacity" />;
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
      
      {/* Metrics Header */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-[2rem] p-6 shadow-xl relative overflow-hidden">
          <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1">Total Instances</p>
          <p className="text-3xl font-black text-white mono">{isScanning ? '--' : totalQty}</p>
          <Target className="absolute -bottom-4 -right-4 text-emerald-500/5" size={80} />
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-[2rem] p-6 shadow-xl relative overflow-hidden">
          <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1">Unique Blocks</p>
          <p className="text-3xl font-black text-emerald-400 mono">{isScanning ? '--' : filteredAndSortedData.length}</p>
          <Box className="absolute -bottom-4 -right-4 text-emerald-500/5" size={80} />
        </div>
        <div className="md:col-span-2 bg-emerald-500 rounded-[2rem] p-6 shadow-2xl flex items-center justify-between group">
          <div>
            <p className="text-[11px] font-black text-slate-900 uppercase tracking-[0.2em] mb-1">Scanner Engine</p>
            <p className="text-lg font-black text-slate-950">{isScanning ? 'Processing database...' : 'Synced with AutoCAD active session'}</p>
          </div>
          <button 
            onClick={handleScan}
            disabled={isScanning}
            className="bg-slate-950 text-emerald-400 p-4 rounded-2xl hover:scale-110 transition-all shadow-2xl disabled:opacity-50 active:scale-95"
          >
            {isScanning ? <Loader2 size={24} className="animate-spin" /> : <RefreshCw size={24} />}
          </button>
        </div>
      </div>

      {/* Control Bar: Search, Filter, Export */}
      <div className="bg-slate-900/50 backdrop-blur-md border border-slate-800 rounded-[2.5rem] p-4 flex flex-col md:flex-row items-center gap-4 shadow-2xl">
        <div className="relative flex-1 group">
          <Search size={18} className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-500 group-focus-within:text-emerald-500 transition-colors" />
          <input 
            type="text" 
            placeholder="Search with wildcards (*text*, text*, PT?)" 
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 rounded-2xl py-3.5 pl-14 pr-12 text-sm font-bold text-slate-200 outline-none focus:ring-1 focus:ring-emerald-500/50 transition-all placeholder:text-slate-600 font-mono"
          />
          {searchQuery && (
            <button onClick={() => setSearchQuery('')} className="absolute right-5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white">
              <X size={16} />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 px-5 py-3 bg-slate-950 border border-slate-800 rounded-2xl">
          <Filter size={14} className="text-slate-600" />
          <select 
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="bg-transparent text-[11px] font-black text-slate-400 outline-none uppercase tracking-widest cursor-pointer"
          >
            {blockTypes.map(t => <option key={t} value={t} className="bg-slate-900">{t} Type</option>)}
          </select>
        </div>

        <button 
          onClick={handleExport}
          disabled={filteredAndSortedData.length === 0 || isExporting}
          className="px-8 py-3.5 bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-600 text-slate-950 rounded-2xl font-black text-[11px] uppercase tracking-[0.2em] transition-all shadow-xl shadow-emerald-500/10 flex items-center gap-3 active:scale-95"
        >
          {isExporting ? <Loader2 size={18} className="animate-spin" /> : <FileSpreadsheet size={18} />}
          Export EXCEL
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Table View */}
        <div className="xl:col-span-8 bg-slate-900 border border-slate-800 rounded-[2.5rem] overflow-hidden flex flex-col shadow-2xl">
          <div className="p-6 border-b border-slate-800 flex items-center justify-between bg-slate-950/20">
            <div className="flex items-center gap-3">
              <ListFilter size={18} className="text-emerald-500" />
              <h3 className="text-xs font-black text-slate-100 uppercase tracking-widest">Inventory List</h3>
            </div>
            <div className="flex items-center gap-2">
               <span className="text-[10px] font-bold text-slate-500 uppercase px-3 py-1 bg-slate-950 rounded-full border border-slate-800">
                 {filteredAndSortedData.length} Definitions
               </span>
            </div>
          </div>

          <div className="flex-1 overflow-auto max-h-[600px] custom-scrollbar">
            <table className="w-full text-left border-separate border-spacing-0">
              <thead className="bg-slate-950/50 sticky top-0 z-10 backdrop-blur-lg">
                <tr className="text-[10px] font-black text-slate-500 uppercase tracking-[0.2em]">
                  <th className="px-8 py-6 border-b border-slate-800 cursor-pointer group select-none transition-colors hover:bg-slate-900" onClick={() => toggleSort('name')}>
                    <div className="flex items-center gap-2">
                      Block Name {getSortIcon('name')}
                    </div>
                  </th>
                  <th className="px-8 py-6 border-b border-slate-800 cursor-pointer group select-none transition-colors hover:bg-slate-900 text-center" onClick={() => toggleSort('count')}>
                    <div className="flex items-center justify-center gap-2">
                      Qty {getSortIcon('count')}
                    </div>
                  </th>
                  <th className="px-8 py-6 border-b border-slate-800 cursor-pointer group select-none transition-colors hover:bg-slate-900" onClick={() => toggleSort('type')}>
                    <div className="flex items-center gap-2">
                      Definition Type {getSortIcon('type')}
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/30">
                {filteredAndSortedData.length > 0 ? filteredAndSortedData.map((item, idx) => (
                  <tr key={idx} className="group hover:bg-emerald-500/[0.03] transition-all cursor-default">
                    <td className="px-8 py-5">
                      <div className="flex items-center gap-4">
                        <div className="w-9 h-9 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-center text-slate-600 group-hover:text-emerald-500 group-hover:border-emerald-500/30 transition-all">
                          <Box size={18} />
                        </div>
                        <span className="text-sm font-bold text-slate-200 group-hover:text-white transition-colors">{item.name}</span>
                      </div>
                    </td>
                    <td className="px-8 py-5 text-center">
                      <div className="inline-flex items-center justify-center bg-slate-950 border border-slate-800 px-5 py-1.5 rounded-full group-hover:border-emerald-500/50 transition-all shadow-inner">
                        <span className="text-xs font-black text-emerald-400 mono tracking-tighter">{item.count}</span>
                      </div>
                    </td>
                    <td className="px-8 py-5">
                      <div className="flex items-center gap-2">
                        <div className={`w-2 h-2 rounded-full ${item.type === 'Dynamic' ? 'bg-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.4)]' : 'bg-slate-700'}`} />
                        <span className={`text-[10px] font-black uppercase tracking-widest ${item.type === 'Dynamic' ? 'text-emerald-500' : 'text-slate-500'}`}>
                          {item.type}
                        </span>
                      </div>
                    </td>
                  </tr>
                )) : (
                  <tr>
                    <td colSpan={3} className="py-32 text-center">
                      <div className="flex flex-col items-center justify-center gap-4 opacity-20">
                        <Search size={64} />
                        <div>
                          <p className="text-sm font-black uppercase tracking-[0.3em]">No Match Found</p>
                          <p className="text-[10px] font-bold mt-1 uppercase tracking-widest">Adjust filters or wildcard query</p>
                        </div>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Sidebar Statistics & Chart */}
        <div className="xl:col-span-4 space-y-6">
          <div className="bg-slate-900 border border-slate-800 rounded-[2.5rem] p-8 shadow-2xl flex flex-col h-[400px]">
            <div className="flex items-center justify-between mb-8">
              <h3 className="text-xs font-black text-slate-100 uppercase tracking-widest flex items-center gap-2">
                <BarChart3 size={16} className="text-emerald-500" /> Visual Distribution
              </h3>
              <span className="text-[9px] font-bold text-slate-500 uppercase">Top 8</span>
            </div>
            
            <div className="flex-1">
              {chartData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} layout="vertical" margin={{ left: -20 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" horizontal={false} />
                    <XAxis type="number" hide />
                    <YAxis 
                      dataKey="name" 
                      type="category" 
                      width={100} 
                      tick={{ fill: '#64748b', fontSize: 9, fontWeight: 'bold' }} 
                      axisLine={false} 
                      tickLine={false} 
                    />
                    <Tooltip 
                      cursor={{ fill: 'rgba(16, 185, 129, 0.05)' }}
                      contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #1e293b', borderRadius: '16px', fontSize: '10px' }} 
                      itemStyle={{ fontWeight: 'bold', color: '#10b981' }}
                    />
                    <Bar dataKey="count" radius={[0, 8, 8, 0]} barSize={18}>
                      {chartData.map((_, index) => (
                        <Cell key={index} fill={index === 0 ? '#10b981' : '#334155'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-slate-700 italic text-xs gap-3">
                  <AlertCircle size={32} className="opacity-10" />
                  No data to visualize
                </div>
              )}
            </div>
          </div>

          <div className="bg-gradient-to-br from-emerald-500/10 to-transparent border border-emerald-500/20 rounded-[2.5rem] p-8 shadow-2xl relative overflow-hidden group">
            <div className="absolute top-0 right-0 p-6 text-emerald-500/5 group-hover:scale-125 transition-transform duration-700">
               <Trophy size={100} />
            </div>
            <div className="flex items-center gap-3 mb-4">
              <AlertCircle size={18} className="text-emerald-500" />
              <h4 className="text-[11px] font-black text-white uppercase tracking-widest">Analytics Insight</h4>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed font-medium">
              Drawing database contains <span className="text-white font-bold">{data.length} unique</span> block definitions. 
              {chartData.length > 0 && (
                <> The primary block <span className="text-emerald-400 font-bold">"{chartData[0].name}"</span> represents <span className="text-white font-bold">{((chartData[0].count / (totalQty || 1)) * 100).toFixed(1)}%</span> of total instances.</>
              )}
            </p>
            <div className="mt-6 pt-6 border-t border-slate-800/50 flex gap-2">
               <div className="px-3 py-1 bg-emerald-500/10 rounded-lg text-[9px] font-black text-emerald-400 uppercase tracking-tighter">Certified Database</div>
               <div className="px-3 py-1 bg-slate-950 rounded-lg text-[9px] font-black text-slate-500 uppercase tracking-tighter">Live Audit</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default BlockCounter;
