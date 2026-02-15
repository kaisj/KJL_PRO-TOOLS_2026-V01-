
import React from 'react';
/* Added Box to the imports from lucide-react */
import { Search, Grid, List as ListIcon, Star, Filter, Folder, ChevronRight, HardDrive, Box } from 'lucide-react';

const LibraryView: React.FC = () => {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 h-full">
      <div className="lg:col-span-1 bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden flex flex-col shadow-lg">
        <div className="p-5 border-b border-slate-800 flex items-center justify-between">
          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Folder Tree</span>
          <button className="text-emerald-500 text-[10px] font-bold hover:underline">+ ADD SOURCE</button>
        </div>
        <div className="flex-1 overflow-auto p-3 space-y-1">
          <div className="flex items-center gap-2 p-2 bg-emerald-500/10 text-emerald-400 rounded-xl text-xs font-bold">
            <Star size={14} fill="currentColor" />
            FAVORITES
          </div>
          <div className="flex items-center gap-2 p-2 text-slate-400 hover:bg-slate-800 rounded-xl text-xs font-medium cursor-pointer transition-all">
             <HardDrive size={14} />
             SOURCES
             <ChevronRight size={14} className="ml-auto" />
          </div>
          <div className="ml-4 space-y-1 mt-2">
             <div className="flex items-center gap-2 p-2 bg-slate-800/50 text-slate-300 rounded-xl text-[11px] font-medium border border-slate-800">
                <Folder size={14} className="text-slate-500" />
                ARCHITECTURE
             </div>
             <div className="flex items-center gap-2 p-2 text-slate-500 hover:bg-slate-800 rounded-xl text-[11px] font-medium transition-all cursor-pointer">
                <Folder size={14} />
                MECHANICAL
             </div>
             <div className="flex items-center gap-2 p-2 text-slate-500 hover:bg-slate-800 rounded-xl text-[11px] font-medium transition-all cursor-pointer">
                <Folder size={14} />
                FURNITURE
             </div>
          </div>
        </div>
      </div>

      <div className="lg:col-span-3 flex flex-col space-y-6">
        <section className="bg-slate-900 border border-slate-800 rounded-3xl flex-1 flex flex-col shadow-xl overflow-hidden">
          <div className="p-6 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4">
            <div className="relative flex-1 max-w-md">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
              <input type="text" placeholder="Search blocks..." className="w-full bg-slate-950 border border-slate-800 rounded-xl py-2.5 pl-10 pr-4 text-xs text-slate-300 focus:outline-none focus:ring-1 focus:ring-emerald-500" />
            </div>
            
            <div className="flex items-center gap-4">
               <div className="flex bg-slate-950 p-1 rounded-lg border border-slate-800">
                  <button className="p-1.5 bg-slate-800 text-emerald-400 rounded-md"><Grid size={14} /></button>
                  <button className="p-1.5 text-slate-600 hover:text-slate-400 transition-all"><ListIcon size={14} /></button>
               </div>
               <button className="flex items-center gap-2 px-4 py-2 border border-slate-800 rounded-xl text-[10px] font-bold text-slate-400 hover:border-slate-600 transition-all uppercase">
                 <Filter size={14} />
                 Filters
               </button>
            </div>
          </div>

          <div className="flex-1 overflow-auto p-6">
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-6">
              {[1,2,3,4,5,6,7,8,9,10,11,12].map(i => (
                <div key={i} className="group cursor-pointer">
                  <div className="aspect-square bg-slate-950 border border-slate-800 rounded-2xl mb-3 flex items-center justify-center relative overflow-hidden group-hover:border-emerald-500/50 transition-all">
                    <Box size={32} className="text-slate-800 group-hover:text-emerald-500/50 transition-all" />
                    <div className="absolute inset-0 bg-emerald-500/10 opacity-0 group-hover:opacity-100 transition-all flex items-center justify-center">
                       <button className="bg-emerald-500 text-slate-900 px-3 py-1.5 rounded-lg text-[10px] font-black shadow-xl">INSERT DWG</button>
                    </div>
                  </div>
                  <div className="px-1">
                    <p className="text-xs font-bold text-slate-300 truncate mb-0.5">Asset_Door_Type_{i}</p>
                    <p className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">DWG Block</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};

export default LibraryView;
