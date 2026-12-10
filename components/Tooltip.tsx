import React from 'react';

export interface TooltipProps {
  content: string;
  children: React.ReactNode;
  position?: 'top' | 'bottom' | 'left' | 'right';
  className?: string;
  delay?: boolean;
}

export const Tooltip: React.FC<TooltipProps> = ({
  content,
  children,
  position = 'top',
  className = '',
  delay = true
}) => {
  const positionClasses = {
    top: 'bottom-full left-1/2 -translate-x-1/2 mb-2',
    bottom: 'top-full left-1/2 -translate-x-1/2 mt-2',
    left: 'right-full top-1/2 -translate-y-1/2 mr-2',
    right: 'left-full top-1/2 -translate-y-1/2 ml-2'
  };

  const arrowClasses = {
    top: 'top-full left-1/2 -translate-x-1/2 border-t-white dark:border-t-slate-800 border-x-transparent border-b-transparent',
    bottom: 'bottom-full left-1/2 -translate-x-1/2 border-b-white dark:border-b-slate-800 border-x-transparent border-t-transparent',
    left: 'left-full top-1/2 -translate-y-1/2 border-l-white dark:border-l-slate-800 border-y-transparent border-r-transparent',
    right: 'right-full top-1/2 -translate-y-1/2 border-r-white dark:border-r-slate-800 border-y-transparent border-l-transparent'
  };

  return (
    <div className={`relative group/tooltip inline-block ${className}`}>
      {children}
      <div 
        className={`absolute z-[9999] hidden group-hover/tooltip:block w-max max-w-[200px] bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-[10px] font-bold py-1 px-2 rounded shadow-lg border border-slate-200 dark:border-slate-650 pointer-events-none select-none text-center ${positionClasses[position]} ${delay ? 'duration-150 transition-all delay-100 animate-in fade-in zoom-in-95' : ''}`}
      >
        {content}
        <div className={`absolute border-4 ${arrowClasses[position]}`} />
      </div>
    </div>
  );
};
