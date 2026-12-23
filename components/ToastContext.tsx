import React, { createContext, useContext, useState, useCallback } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface ToastItem {
  id: string;
  message: string;
  type: ToastType;
}

interface ToastContextType {
  addToast: (message: string, type?: ToastType) => void;
  removeToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

export const useToast = () => {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
};

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const addToast = useCallback((message: string, type: ToastType = 'info') => {
    const id = Math.random().toString(36).substring(2, 9);
    setToasts((prev) => [...prev, { id, message, type }]);

    // Auto-remove after 5000ms
    setTimeout(() => {
      removeToast(id);
    }, 5000);
  }, [removeToast]);

  return (
    <ToastContext.Provider value={{ addToast, removeToast }}>
      {children}
      
      {/* Toast rendering container in bottom-right with high z-index */}
      <div 
        id="toast-container"
        className="fixed bottom-6 right-6 z-[99999] flex flex-col gap-3 max-w-sm pointer-events-none"
      >
        <AnimatePresence>
          {toasts.map((toast) => {
            const isSuccess = toast.type === 'success';
            const isError = toast.type === 'error';
            const isWarning = toast.type === 'warning';
            
            // Define styling combinations for neon alerts
            let bgStyle = "bg-white/95 dark:bg-slate-950/90 border-l-4";
            let borderColor = "border-sky-500 shadow-sky-500/10";
            let textIconColor = "text-sky-400";
            let IconComp = Info;
            let progressClass = "bg-sky-500";

            if (isSuccess) {
              borderColor = "border-emerald-500 shadow-emerald-500/15";
              textIconColor = "text-emerald-400";
              IconComp = CheckCircle2;
              progressClass = "bg-emerald-500";
            } else if (isError) {
              borderColor = "border-red-500 shadow-red-500/15";
              textIconColor = "text-red-400";
              IconComp = AlertTriangle;
              progressClass = "bg-red-500";
            } else if (isWarning) {
              borderColor = "border-amber-500 shadow-amber-500/15";
              textIconColor = "text-amber-400";
              IconComp = AlertTriangle;
              progressClass = "bg-amber-500";
            }

            return (
              <motion.div
                key={toast.id}
                layout
                initial={{ opacity: 0, x: 80, scale: 0.95 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: 50, scale: 0.9, transition: { duration: 0.2 } }}
                transition={{ type: 'spring', stiffness: 350, damping: 25 }}
                className={`pointer-events-auto flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800/40 ${bgStyle} ${borderColor} backdrop-blur-xl p-4 shadow-2xl relative overflow-hidden group select-none min-w-[280px] max-w-[360px]`}
              >
                <div className="flex items-start gap-3">
                  <div className={`p-1 rounded-lg ${textIconColor} bg-slate-100 dark:bg-slate-800/30 shrink-0`}>
                    <IconComp size={18} className="animate-pulse" />
                  </div>
                  <div className="flex-1 min-w-0 pr-2">
                    <p className="text-xs font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest mb-0.5">
                      {toast.type === 'success'
                        ? 'SYSTEM CONFIRMATION'
                        : toast.type === 'error'
                          ? 'SYSTEM ALERT'
                          : toast.type === 'warning'
                            ? 'SYSTEM WARNING'
                            : 'SYSTEM INFO'}
                    </p>
                    <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 leading-normal break-words">
                      {toast.message}
                    </p>
                  </div>
                  <button
                    onClick={() => removeToast(toast.id)}
                    className="p-1 hover:bg-slate-100 dark:hover:bg-slate-800/60 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 transition-colors shrink-0"
                  >
                    <X size={14} />
                  </button>
                </div>

                {/* Animated progress bar indicator counting down to 5 seconds */}
                <div className="absolute bottom-0 left-0 right-0 h-1 bg-slate-200 dark:bg-slate-800/20">
                  <motion.div 
                    initial={{ width: '100%' }}
                    animate={{ width: '0%' }}
                    transition={{ duration: 5, ease: 'linear' }}
                    className={`h-full ${progressClass}`}
                  />
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
};
