import * as XLSX from 'xlsx';

export interface SpreadsheetExportRequest {
  rows: Array<Record<string, unknown>>;
  sheetName: string;
  fileName: string;
  format: 'xlsx' | 'csv';
}

export interface ISpreadsheetExporter {
  exportRows(request: SpreadsheetExportRequest): void;
}

export class XlsxSpreadsheetExporter implements ISpreadsheetExporter {
  public exportRows(request: SpreadsheetExportRequest): void {
    const ws = XLSX.utils.json_to_sheet(request.rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, request.sheetName);
    XLSX.writeFile(wb, request.fileName, { bookType: request.format });
  }
}
