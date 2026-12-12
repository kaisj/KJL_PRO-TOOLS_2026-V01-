import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import CadColorPickerModal from './CadColorPickerModal';

export interface OpenCadColorPickerOptions {
  value: string;
  title?: string;
  allowByLayerByBlock?: boolean;
  allowRgb?: boolean;
  onSelect: (nextColor: string) => void;
}

interface ColorManagerContextValue {
  rgb: string;
  setRgb: (color: string) => void;
  openColorPicker: (options: OpenCadColorPickerOptions) => void;
  closeColorPicker: () => void;
}

const ColorManagerContext = createContext<ColorManagerContextValue | null>(null);

export const ColorManagerProvider: React.FC<React.PropsWithChildren> = ({ children }) => {
  const [rgb, setRgb] = useState('#ff0000');
  const [pickerRequest, setPickerRequest] = useState<OpenCadColorPickerOptions | null>(null);

  const openColorPicker = useCallback((options: OpenCadColorPickerOptions) => {
    setPickerRequest(options);
  }, []);

  const closeColorPicker = useCallback(() => {
    setPickerRequest(null);
  }, []);

  const value = useMemo(
    () => ({ rgb, setRgb, openColorPicker, closeColorPicker }),
    [rgb, openColorPicker, closeColorPicker]
  );

  return (
    <ColorManagerContext.Provider value={value}>
      {children}
      <CadColorPickerModal
        isOpen={Boolean(pickerRequest)}
        value={pickerRequest?.value || 'ByLayer'}
        title={pickerRequest?.title}
        allowByLayerByBlock={pickerRequest?.allowByLayerByBlock ?? true}
        allowRgb={pickerRequest?.allowRgb ?? true}
        onSelect={(nextColor) => pickerRequest?.onSelect(nextColor)}
        onClose={closeColorPicker}
      />
    </ColorManagerContext.Provider>
  );
};

export const useColorManager = (): ColorManagerContextValue => {
  const context = useContext(ColorManagerContext);
  if (!context) throw new Error('useColorManager doit être utilisé dans ColorManagerProvider.');
  return context;
};
