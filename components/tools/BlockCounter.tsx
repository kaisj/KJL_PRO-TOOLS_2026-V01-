
import React, { useState, useEffect } from 'react';
import { Search, BarChart3, Filter, FileSpreadsheet, RefreshCw, Box, Loader2 } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { CADService } from '../../bridge';

const BlockCounter: React.FC = () => {
  const [data, setData] = useState<any[]>([]);
  const [isScanning, setIsScanning] = useState(false);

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
    handleScan(); // Initial scan
  }, []);

  const total = data.reduce((acc, curr) => acc + curr.count, 0);
  const chartData = [...data].sort((a, b) => b.count - a.count).slice(0, 5);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-lg">
          <p className="text-[10px] font-bold text-slate-500 uppercase mb-1">Total Blocks</p>
          <p className="text-3xl font-black text-emerald-500 mono">{isScanning ? '--' : total}</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-lg">
          <p className="text-[10px] font-bold text-slate-500 uppercase mb-1">Unique Definitions</p>
          <p className="text-3xl font-black text-emerald-500 mono">{isScanning ? '--' : data.length}</p>
        </div>
        <div className="md:col-span-2 bg-emerald-500 rounded-3xl p-6 shadow-lg flex items-center justify-between">
          <div>
            <p className="text-[10px] font-bold text-slate-900 uppercase mb-1">AutoCAD Real-Time Sync</p>
            <p className="text-lg font-bold text-slate-950">{isScanning ? 'Scanning drawing...' : 'Synchronization complete'}</p>
          </div>
          <button 
            onClick={handleScan}
            disabled={isScanning}
            className="bg-slate-950 text-emerald-400 p-4 rounded-2xl hover:scale-105 transition-all shadow-xl disabled:opacity-50"
          >
            {isScanning ? <Loader2 size={24} className="animate-spin" /> : <RefreshCw size={24} />}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden flex flex-col shadow-xl">
          <div className="p-6 flex items-center justify-between border-b border-slate-800">
            <h3 className="font-bold text-slate-100 uppercase text-xs tracking-widest">Blocks inventory</h3>
            <button className="flex items-center gap-2 px-4 py-2 bg-emerald-500 text-slate-950 rounded-xl text-xs font-bold hover:bg-emerald-400 transition-all">
              <FileSpreadsheet size={16} />
              EXPORT REPORT
            </button>
          </div>
          
          <div className="flex-1 overflow-auto max-h-[500px]">
            <table className="w-full text-left">
              <thead className="bg-slate-950 text-[10px] font-bold text-slate-500 uppercase">
                <tr>
                  <th className="px-6 py-3 border-b border-slate-800">Block Name</th>
                  <th className="px-6 py-3 border-b border-slate-800 text-center">Qty</th>
                  <th className="px-6 py-3 border-b border-slate-800">Type</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/50">
                {data.map((item, i) => (
                  <tr key={i} className="hover:bg-slate-800/20 group">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <Box size={14} className="text-slate-500" />
                        <span className="text-sm font-semibold text-slate-200">{item.name}</span>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-center">
                      <span className="bg-slate-950 px-3 py-1 rounded-full text-xs font-bold text-emerald-400 border border-slate-800 mono">{item.count}</span>
                    </td>
                    <td className="px-6 py-4">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase ${
                        item.type === 'Dynamic' ? 'bg-emerald-500/10 text-emerald-500' : 'bg-slate-800 text-slate-400'
                      }`}>
                        {item.type}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl flex flex-col min-h-[400px]">
          <h3 className="font-bold text-slate-100 uppercase text-xs tracking-widest mb-8">Visual Distribution</h3>
          <div className="flex-1">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} layout="vertical">
                <XAxis type="number" hide />
                <YAxis dataKey="name" type="category" width={80} tick={{ fill: '#94a3b8', fontSize: 10 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ backgroundColor: '#0f172a', border: 'none', borderRadius: '12px' }} />
                <Bar dataKey="count" radius={[0, 4, 4, 0]}>
                  {chartData.map((_, index) => <Cell key={index} fill={index === 0 ? '#10b981' : '#334155'} />)}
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
