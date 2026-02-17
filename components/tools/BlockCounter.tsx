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
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('All');
  const [sortConfig, setSortConfig] = useState<{ key: SortKey; order: SortOrder }>({ key: 'count', order: 'desc' });

  const handleScan = async () => {
    setIsScanning(true);
    try {
      const results = await CADService.scanBlocks();
      setData(results);
    } catch (e) {
      console.error(e);
    } finally {
      setIsScanning(false);
    }
  };

  useEffect(() => {
    handleScan();
  }, []);

  const matchesWildcard = (text: string, pattern: string) => {
    if (!pattern) return true;
    if (!pattern.includes('*') && !pattern.includes('?')) {
      return text.toLowerCase().includes(pattern.toLowerCase());
    }
    const regexPattern = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
    return new RegExp(`^${regexPattern}$`, 'i').test(text);
  };

  const filteredAndSortedData = useMemo(() => {
    let result = [...data];
    if (searchQuery.trim()) result = result.filter(item => matchesWildcard(item.name, searchQuery.trim()));
    if (typeFilter !== 'All') result = result.filter(item => item.type === typeFilter);
    if (sortConfig.order) {
      result.sort((a, b) => {
        const valA = a[sortConfig.key];
        const valB = b[sortConfig.key];
        let comp = typeof valA === 'string' ? valA.localeCompare(valB) : (valA as number) - (valB as number);
        return sortConfig.order === 'asc' ? comp : -comp;
      });
    }
    return result;
  }, [data, searchQuery, typeFilter, sortConfig]);

  const toggleSort = (key: SortKey) => {
    setSortConfig(prev => {
      if (prev.key === key) return { key, order: prev.order === 'asc' ? 'desc' : prev.order === 'desc' ? null : 'asc' };
      return { key, order: 'asc' };
    });
  };

  const totalQty = filteredAndSortedData.reduce((acc, curr) => acc + curr.count, 0);
  const chartData = [...filteredAndSortedData].sort((a, b) => b.count - a.count).slice(0, 8);

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] p-6 shadow-lg relative overflow-hidden">
          <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-1">Total Instances</p>
          <p className="text-3xl font-black text-slate-900 dark:text-white mono">{totalQty}</p>
          <Target className="absolute -bottom-4 -right-4 text-emerald-500/5" size={80} />
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] p-6 shadow-lg relative overflow-hidden">
          <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-1">Unique Blocks</p>
          <p className="text-3xl font-black text-emerald-600 dark:text-emerald-400 mono">{filteredAndSortedData.length}</p>
          <Box className="absolute -bottom-4 -right-4 text-emerald-500/5" size={80} />
        </div>
        <div className="md:col-span-2 bg-emerald-500 rounded-[2rem] p-6 shadow-2xl flex items-center justify-between group">
          <div>
            <p className="text-[11px] font-black text-slate-900/50 uppercase tracking-widest mb-1">Scanner Engine</p>
            <p className="text-lg font-black text-white dark:text-slate-950">Active Session Sync</p>
          </div>
          <button onClick={handleScan} className="bg-slate-950 dark:bg-white p-4 rounded-2xl text-white dark:text-emerald-600 hover:scale-110 transition-all shadow-xl active:scale-95">
            {isScanning ? <Loader2 size={24} className="animate-spin" /> : <RefreshCw size={24} />}
          </button>
        </div>
      </div>

      <div className="bg-white/50 dark:bg-slate-900/50 backdrop-blur-md border border-slate-200 dark:border-slate-800 rounded-[2.5rem] p-4 flex flex-col md:flex-row items-center gap-4 shadow-xl">
        <div className="relative flex-1 group w-full">
          <Search size={18} className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-emerald-500 transition-colors" />
          <input type="text" placeholder="Wildcard Search (*text*)" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl py-3.5 pl-14 pr-12 text-sm font-bold text-slate-800 dark:text-slate-200 outline-none focus:ring-1 focus:ring-emerald-500/50 transition-all" />
        </div>
        <div className="flex items-center gap-2 px-5 py-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl w-full md:w-auto">
          <Filter size={14} className="text-slate-400" />
          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="bg-transparent text-[11px] font-black text-slate-500 dark:text-slate-400 outline-none uppercase tracking-widest cursor-pointer w-full">
            <option value="All">All Types</option>
            <option value="Static">Static</option>
            <option value="Dynamic">Dynamic</option>
          </select>
        </div>
        <button className="px-8 py-3.5 bg-slate-900 dark:bg-emerald-500 text-white dark:text-slate-950 rounded-2xl font-black text-[11px] uppercase tracking-widest transition-all shadow-xl active:scale-95 flex items-center gap-3 w-full md:w-auto justify-center">
          <FileSpreadsheet size={18} /> Export
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2.5rem] overflow-hidden flex flex-col shadow-xl">
          <div className="p-6 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-950/20">
            <h3 className="text-xs font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest flex items-center gap-3"><ListFilter size={18} className="text-emerald-500" /> Inventory</h3>
          </div>
          <div className="flex-1 overflow-auto max-h-[600px] custom-scrollbar">
            <table className="w-full text-left">
              <thead className="bg-slate-50 dark:bg-slate-950/50 sticky top-0 z-10">
                <tr className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                  <th className="px-8 py-6 cursor-pointer" onClick={() => toggleSort('name')}>Block Name</th>
                  <th className="px-8 py-6 text-center cursor-pointer" onClick={() => toggleSort('count')}>Qty</th>
                  <th className="px-8 py-6 cursor-pointer" onClick={() => toggleSort('type')}>Type</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/30">
                {filteredAndSortedData.map((item, idx) => (
                  <tr key={idx} className="group hover:bg-emerald-500/[0.03] transition-colors">
                    <td className="px-8 py-5"><span className="text-sm font-bold text-slate-800 dark:text-slate-200">{item.name}</span></td>
                    <td className="px-8 py-5 text-center"><span className="text-xs font-black text-emerald-600 dark:text-emerald-400 mono">{item.count}</span></td>
                    <td className="px-8 py-5"><span className="text-[10px] font-black uppercase text-slate-400 dark:text-slate-500">{item.type}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2.5rem] p-8 shadow-xl flex flex-col h-[400px]">
           <h3 className="text-xs font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest mb-8 flex items-center gap-2">
              <BarChart3 size={16} className="text-emerald-500" /> Stats
           </h3>
           <div className="flex-1">
              <ResponsiveContainer width="100%" height="100%">
                 <BarChart data={chartData} layout="vertical" margin={{ left: -20 }}>
                    <XAxis type="number" hide />
                    <YAxis dataKey="name" type="category" width={100} tick={{ fill: '#64748b', fontSize: 9 }} axisLine={false} tickLine={false} />
                    <Bar dataKey="count" radius={[0, 8, 8, 0]} barSize={18}>
                       {chartData.map((_, index) => <Cell key={index} fill={index === 0 ? '#10b981' : '#cbd5e1'} />)}
                    </Bar>
                 </BarChart>
              </ResponsiveContainer>
           </div>
        </div>
      </div>
    </div>
  );
};

export default BlockCounter;