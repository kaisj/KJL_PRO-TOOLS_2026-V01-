import * as XLSX from 'xlsx';

export interface SpreadsheetSheetData {
  sheetName: string;
  rows: Array<Record<string, unknown>>;
}

export interface SpreadsheetExportRequest {
  rows: Array<Record<string, unknown>>;
  sheetName: string;
  fileName: string;
  format: 'xlsx' | 'csv';
  extraSheets?: SpreadsheetSheetData[];
}

export interface ISpreadsheetExporter {
  exportRows(request: SpreadsheetExportRequest): void;
}

export class XlsxSpreadsheetExporter implements ISpreadsheetExporter {
  public exportRows(request: SpreadsheetExportRequest): void {
    const ws = XLSX.utils.json_to_sheet(request.rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, request.sheetName.slice(0, 31) || 'Export');
    if (request.format === 'xlsx' && Array.isArray(request.extraSheets)) {
      for (const extra of request.extraSheets) {
        if (!extra || !Array.isArray(extra.rows) || extra.rows.length === 0) continue;
        const extraWs = XLSX.utils.json_to_sheet(extra.rows);
        const safeName = String(extra.sheetName || 'Annexe').slice(0, 31);
        XLSX.utils.book_append_sheet(wb, extraWs, safeName);
      }
    }
    XLSX.writeFile(wb, request.fileName, { bookType: request.format });
  }
}
