import React, { createContext, useContext, useMemo, useState } from 'react';

interface ColorManagerContextValue {
  rgb: string;
  setRgb: (color: string) => void;
}

const ColorManagerContext = createContext<ColorManagerContextValue | null>(null);

export const ColorManagerProvider: React.FC<React.PropsWithChildren> = ({ children }) => {
  const [rgb, setRgb] = useState('#ff0000');
  const value = useMemo(() => ({ rgb, setRgb }), [rgb]);

  return (
    <ColorManagerContext.Provider value={value}>
      {children}
    </ColorManagerContext.Provider>
  );
};

export const useColorManager = (): ColorManagerContextValue => {
  const context = useContext(ColorManagerContext);
  if (!context) throw new Error('useColorManager doit être utilisé dans ColorManagerProvider.');
  return context;
};
