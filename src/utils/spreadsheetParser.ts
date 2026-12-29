import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import type {
  AccountCodeEntry,
  CellColorRule,
  ColumnMapping,
  CorrelatedAsset,
  LegendDefinition,
  RawSheetRecord,
  SourceRole,
  SpreadsheetSource,
} from '../types/inventory';
import { extractXlsxColors, type WorkbookSheetColors } from './xlsxColorParser';

export interface ParsedSheetCandidate {
  sheetName: string;
  rows: string[][];
  headerRowIndex: number;
  headers: string[];
  columnMapping: ColumnMapping;
  suggestedRole: SourceRole;
  colors?: WorkbookSheetColors;
}

export interface ParsedImportBundle {
  fileName: string;
  format: SpreadsheetSource['format'];
  sheets: ParsedSheetCandidate[];
}

export function stripAccents(str: string): string {
  return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function normalizeInventoryKey(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return '';
  const trimmed = String(raw).trim();
  if (!trimmed) return '';

  const upper = stripAccents(trimmed).toUpperCase();
  if (
    upper === '-' ||
    upper === 'N/A' ||
    upper === 'S/N' ||
    upper.includes('VALOR TOTAL') ||
    upper === 'TOTAL' ||
    upper.includes('NUMERO PATRIMONIAL') ||
    upper.includes('INVENT.') ||
    upper.includes('INVENTARIO')
  ) {
    return '';
  }

  // Reject long prose cells that aren't inventory numbers
  if (trimmed.length > 36 && trimmed.includes(' ')) {
    return '';
  }

  // Pure numeric with optional leading zeros: "043" -> "43"
  const pureNum = trimmed.match(/^0*(\d+)$/);
  if (pureNum) return pureNum[1];

  // Excel float artifact: "43.0" -> "43"
  const floatNum = trimmed.match(/^0*(\d+)\.0+$/);
  if (floatNum) return floatNum[1];

  // Number followed by parenthetical note e.g. "1234 (antigo 351)"
  const parenNum = trimmed.match(/^0*(\d+)\s*\(/);
  if (parenNum) return parenNum[1];

  // Fallback alphanumeric key
  return trimmed.replace(/\s+/g, ' ').toUpperCase();
}

export function parseBRLCurrency(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  const str = String(raw).trim();
  if (!str) return null;
  if (!/\d/.test(str)) return null;

  // Strip currency symbols and spaces
  const cleaned = str.replace(/R\$/gi, '').replace(/\s+/g, '');
  // Must look like a number (digits, dots, commas, optional leading minus)
  if (!/^-?[\d.,]+$/.test(cleaned)) return null;

  let normalized = cleaned;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    // Check which is decimal separator (last one wins)
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (cleaned.includes(',')) {
    normalized = cleaned.replace(',', '.');
  }

  const num = parseFloat(normalized);
  return Number.isFinite(num) ? num : null;
}

export function formatBRLCurrency(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

const LOCATION_CANONICAL_MAP: Record<string, string> = {
  ADONTO: 'ODONTO',
  ODONTO: 'ODONTO',
  ODONTOLOGIA: 'ODONTO',
  SSCI: 'SSCI',
  SSCO: 'SSCO',
  SSMT: 'SSMT',
  PATIO: 'PÁTIO',
  RANCHO: 'RANCHO',
  NAUTICA: 'NÁUTICA',
  'DEPOSITO DE DESCARTE': 'DEPÓSITO DE DESCARTE',
  'DEPOSITO DESCARTE': 'DEPÓSITO DE DESCARTE',
  'ARMARIO SOP': 'ARMÁRIO SOP',
  'ALOJ SUB E SGT': 'ALOJ. SUB E SGT',
  'ALOJ. SUB E SGT': 'ALOJ. SUB E SGT',
  'ALOJAMENTO SUB E SGT': 'ALOJ. SUB E SGT',
  'DBM 1/10 ITAGUAI': 'DBM 1/10 - ITAGUAÍ',
  'DBM 1/10 - ITAGUAI': 'DBM 1/10 - ITAGUAÍ',
  'DBM 1/10- ITAGUAI': 'DBM 1/10 - ITAGUAÍ',
  'DBM 2/10 PARATY': 'DBM 2/10 - PARATY',
  'DBM 2/10 - PARATY': 'DBM 2/10 - PARATY',
  'DBM 3/10 MANGARATIBA': 'DBM 3/10 - MANGARATIBA',
  'DBM 3/10 - MANGARATIBA': 'DBM 3/10 - MANGARATIBA',
  'SALA DE MEIOS': 'SALA DE MEIOS',
  RESERVA: 'RESERVA',
  ACADEMIA: 'ACADEMIA',
  DMOP: 'DMOP',
  SAD: 'SAD',
  SOP: 'SOP',
  SECOM: 'SECOM',
  BM4: 'BM-4',
  'BM-4': 'BM-4',
  BM1: 'BM-1',
  'BM-1': 'BM-1',
  BM3: 'BM-3',
  'BM-3': 'BM-3',
};

export function normalizeLocation(raw: string | null | undefined): string {
  if (!raw) return 'Não informada';
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned === '?' || cleaned === '-' || cleaned === '---') {
    return 'Não informada';
  }
  const key = stripAccents(cleaned).toUpperCase();
  if (LOCATION_CANONICAL_MAP[key]) {
    return LOCATION_CANONICAL_MAP[key];
  }
  // Normalize DBM spacing variants
  if (/^DBM\s+\d+\/\d+\s*-?\s*/i.test(key)) {
    const formatted = cleaned
      .replace(/\s+/g, ' ')
      .replace(/^(DBM\s+\d+\/\d+)\s*-?\s*/i, '$1 - ')
      .toUpperCase();
    return formatted.replace('ITAGUAI', 'ITAGUAÍ');
  }
  return cleaned.toUpperCase();
}

export function isLocationEmptyOrUnknown(raw: string | null | undefined): boolean {
  if (!raw) return true;
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  return !cleaned || cleaned === '?' || cleaned === '-' || cleaned === '---';
}

function scoreHeaderCell(cell: string): number {
  const norm = stripAccents(cell).toUpperCase().trim();
  if (!norm) return 0;
  const keywords = [
    'INVENT',
    'PATRIM',
    'AAPAT',
    'PROCESSO SEI',
    'DEPRECIA',
    'DESCRI',
    'CARACTERIST',
    'LOCAL',
    'SETOR',
    'CONTA CONTABIL',
    'CLASSIFICACAO',
    'AQUISICAO',
    'CONSERVA',
    'CONDICAO',
    'FUNCIONAL',
    'VALOR',
    'ITEM',
    'UNIDADE',
    'QTDE',
    'QUANT',
    'OBS',
    'FALTA',
    'TOMBAMENTO',
    'PLAQUETA',
  ];
  for (const kw of keywords) {
    if (norm.includes(kw)) return 2;
  }
  return 0;
}

export function detectHeaderRow(rows: string[][]): number {
  const limit = Math.min(rows.length, 20);
  let bestIdx = 0;
  let bestScore = -1;

  for (let i = 0; i < limit; i++) {
    const row = rows[i] || [];
    let score = 0;
    let nonEmpty = 0;
    for (const cell of row) {
      const c = String(cell ?? '').trim();
      if (c) nonEmpty++;
      score += scoreHeaderCell(c);
    }
    // Prefer rows with at least 2 matching header keywords and multiple columns
    const total = score * 3 + Math.min(nonEmpty, 8);
    if (score >= 4 && total > bestScore) {
      bestScore = total;
      bestIdx = i;
    }
  }

  if (bestScore > 0) return bestIdx;

  // Fallback: first row with >= 2 non-empty cells
  for (let i = 0; i < limit; i++) {
    const nonEmpty = (rows[i] || []).filter((c) => String(c ?? '').trim() !== '').length;
    if (nonEmpty >= 2) return i;
  }
  return 0;
}

export function buildCleanHeaders(headerRow: string[], maxCols: number): string[] {
  const seen: Record<string, number> = {};
  const headers: string[] = [];

  for (let c = 0; c < maxCols; c++) {
    const raw = String(headerRow[c] ?? '').replace(/\s+/g, ' ').trim();
    let label = raw || `Coluna ${c + 1}`;
    if (seen[label] !== undefined) {
      seen[label] += 1;
      label = `${label} (${seen[label]})`;
    } else {
      seen[label] = 1;
    }
    headers.push(label);
  }
  return headers;
}

export function autoMapColumns(headers: string[], sampleRows: string[][] = []): ColumnMapping {
  const mapping: ColumnMapping = {};

  // Priority pass for entry value so "Valor de Entrada" / "Valor Unitário ou Reavaliado" wins over depreciated "Valor Líquido"
  const entryCandidates = headers
    .map((header, idx) => ({
      header,
      idx,
      norm: stripAccents(header).toUpperCase().trim(),
    }))
    .filter(
      (h) =>
        h.norm.includes('VALOR DE ENTRADA') ||
        h.norm.includes('VALOR UNITARIO')
    );

  if (entryCandidates.length > 0) {
    // Pick the entry-value column that actually has populated values in sampleRows (e.g., "Valor de Entrada (2)" or "Valor Unitário ou Reavaliado")
    let best = entryCandidates[0];
    let bestCount = -1;
    for (const cand of entryCandidates) {
      const filled = sampleRows.filter(
        (r) => parseBRLCurrency(r[cand.idx]) !== null
      ).length;
      if (filled > bestCount) {
        bestCount = filled;
        best = cand;
      }
    }
    mapping.bookValue = best.header;
  }

  if (!mapping.bookValue) {
    for (const header of headers) {
      const norm = stripAccents(header).toUpperCase().trim();
      if (norm.includes('VALOR CONTABIL') || norm.includes('VALOR LIQUIDO')) {
        mapping.bookValue = header;
        break;
      }
    }
  }

  headers.forEach((header, idx) => {
    const norm = stripAccents(header).toUpperCase().trim();

    if (
      !mapping.inventoryNumber &&
      (norm.includes('PATRIM') ||
        norm.includes('INVENT') ||
        norm.includes('TOMBAMENTO') ||
        norm.includes('PLAQUETA') ||
        norm === 'RP')
    ) {
      mapping.inventoryNumber = header;
      return;
    }

    if (
      !mapping.aapatSei &&
      (norm.includes('AAPAT') ||
        norm.includes('A\\PAT') ||
        norm.includes('APAT') ||
        norm.includes('PROCESSO SEI'))
    ) {
      mapping.aapatSei = header;
      return;
    }

    if (
      !mapping.description &&
      (norm.includes('DESCRI') ||
        norm.includes('CARACTERIST') ||
        norm.includes('ESPECIFICACAO') ||
        norm.includes('NOME DO BEM') ||
        norm === 'BEM' ||
        norm === 'MATERIAL')
    ) {
      mapping.description = header;
      return;
    }

    if (
      !mapping.location &&
      (norm === 'LOCAL' ||
        norm.includes('LOCALIZ') ||
        norm.includes('SETOR') ||
        norm.includes('SALA') ||
        norm.includes('DEPENDENCIA') ||
        norm.includes('DESTINO') ||
        norm.includes('SECAO'))
    ) {
      mapping.location = header;
      return;
    }

    if (
      !mapping.accountCode &&
      (norm.includes('CONTA CONTAB') ||
        norm.includes('CLASSIFIC') ||
        norm.includes('CODIGO CONTAB'))
    ) {
      mapping.accountCode = header;
      return;
    }

    if (!mapping.unitCode && norm.includes('UNIDADE')) {
      mapping.unitCode = header;
      return;
    }

    if (!mapping.quantity && (norm.includes('QTDE') || norm.includes('QUANT'))) {
      mapping.quantity = header;
      return;
    }

    if (
      !mapping.acquisitionDate &&
      !norm.includes('SAIDA') &&
      (norm.includes('AQUIS') || norm.includes('DATA'))
    ) {
      mapping.acquisitionDate = header;
      return;
    }

    if (!mapping.conservationState && norm.includes('CONSERV')) {
      mapping.conservationState = header;
      return;
    }

    if (!mapping.functionalCondition && (norm.includes('CONDIC') || norm.includes('FUNCION'))) {
      mapping.functionalCondition = header;
      return;
    }

    if (
      !mapping.bookValue &&
      !norm.includes('SAIDA') &&
      !norm.includes('RESIDUAL') &&
      !norm.includes('DEPRECIA') &&
      (norm.includes('VALOR') || norm.includes('PRECO') || norm.includes('CUSTO'))
    ) {
      mapping.bookValue = header;
      return;
    }

    if (!mapping.observations && (norm.includes('OBS') || norm.includes('NOTA') || norm.includes('COMENT'))) {
      mapping.observations = header;
      return;
    }

    if (!mapping.missingFlag && (norm.includes('EM FALTA') || norm === 'FALTA')) {
      mapping.missingFlag = header;
      return;
    }

    if (!mapping.statusFlag && (norm === '-' || norm.includes('STATUS') || norm.includes('SITUAC'))) {
      mapping.statusFlag = header;
      return;
    }

    if (!mapping.itemOrder && (norm === 'ITEM' || norm === 'ORD' || norm === 'ORDEM' || norm === 'SEQ')) {
      mapping.itemOrder = header;
      return;
    }

    // Detect unnamed trailing column in Localização 2026 that stores "EM PROCESSO DE BAIXA" / "Excelente"
    if (!mapping.extraProcessFlag && norm.startsWith('COLUNA ') && idx >= 8) {
      const hasData = sampleRows.some((r) => String(r[idx] ?? '').trim().length > 0);
      if (hasData) {
        mapping.extraProcessFlag = header;
      }
    }
  });

  return mapping;
}

export function detectSourceRole(fileName: string, mapping: ColumnMapping): SourceRole {
  const norm = stripAccents(fileName).toUpperCase();
  if (norm.includes('CONTA') && norm.includes('CONTAB')) return 'conta_contabil';
  if (norm.includes('LEGENDA')) return 'legenda';
  if (norm.includes('LOCALIZ')) return 'localizacao';
  if (norm.includes('ARROLAMENTO') || norm.includes('DEPRECIAC') || norm.includes('AAPAT')) {
    return 'arrolamento_depreciacao';
  }
  if (norm.includes('DGPAT') || norm.includes('INVENTARIO_ANU') || norm.includes('ANUAL')) {
    return 'inventario_anual';
  }
  if (norm.includes('XXX')) return 'referencia_auxiliar';
  if (mapping.aapatSei) return 'arrolamento_depreciacao';
  if (mapping.location && !mapping.bookValue) return 'localizacao';
  if (mapping.bookValue && mapping.conservationState) return 'inventario_anual';
  return 'custom';
}

export function buildRecordsFromGrid(params: {
  sourceId: string;
  sourceName: string;
  sourceRole: SourceRole;
  rows: string[][];
  headerRowIndex: number;
  headers: string[];
  columnMapping: ColumnMapping;
  colors?: WorkbookSheetColors;
}): { records: RawSheetRecord[]; detectedColors: string[] } {
  const { sourceId, sourceName, sourceRole, rows, headerRowIndex, headers, columnMapping, colors } =
    params;

  const headerIndexMap: Record<string, number> = {};
  headers.forEach((h, i) => {
    headerIndexMap[h] = i;
  });

  const getVal = (row: string[], mappedHeader?: string): string => {
    if (!mappedHeader) return '';
    const idx = headerIndexMap[mappedHeader];
    if (idx === undefined) return '';
    return String(row[idx] ?? '').trim();
  };

  const records: RawSheetRecord[] = [];
  const colorSet = new Set<string>();

  for (let r = headerRowIndex + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const invRaw = getVal(row, columnMapping.inventoryNumber);
    const invKey = normalizeInventoryKey(invRaw);
    if (!invKey) continue;

    const description = getVal(row, columnMapping.description);
    const locationRaw = getVal(row, columnMapping.location);
    const accountCodeRaw = getVal(row, columnMapping.accountCode);
    const unitCode = getVal(row, columnMapping.unitCode);
    const qtyRaw = getVal(row, columnMapping.quantity);
    const acquisitionDate = getVal(row, columnMapping.acquisitionDate);
    let conservationState = getVal(row, columnMapping.conservationState);
    const functionalCondition = getVal(row, columnMapping.functionalCondition);
    let bookValueRaw = getVal(row, columnMapping.bookValue);
    let statusFlag = getVal(row, columnMapping.statusFlag);
    const observations = getVal(row, columnMapping.observations);
    const missingFlag = getVal(row, columnMapping.missingFlag);
    let extraProcessFlag = getVal(row, columnMapping.extraProcessFlag);
    const itemOrderRaw = getVal(row, columnMapping.itemOrder);
    const aapatSei = getVal(row, columnMapping.aapatSei).replace(/\s+/g, ' ').trim();

    // Special quirk in Localização 2026 rows 701–743:
    // Column '-' (statusFlag) sometimes holds monetary values like "R$ 8.600,00"
    // and unnamed trailing column holds "Excelente" (conservation state)
    if (statusFlag && /^R\$\s*[\d.,]+$/i.test(statusFlag)) {
      if (!bookValueRaw) {
        bookValueRaw = statusFlag;
      }
      statusFlag = '';
    }
    if (
      extraProcessFlag &&
      ['EXCELENTE', 'BOM', 'REGULAR', 'PESSIMO', 'PÉSSIMO'].includes(
        stripAccents(extraProcessFlag).toUpperCase()
      )
    ) {
      if (!conservationState) {
        conservationState = extraProcessFlag.toUpperCase();
      }
      extraProcessFlag = '';
    }

    // Build clean rawFields map (non-empty cells, stripping Excel formula error tokens)
    const isExcelFormulaError = (val: string) =>
      /^#(VALUE|REF|N\/A|DIV\/0|NAME|NUM|NULL)[!?]?$/i.test(val);
    const cleanCellValue = (val: string): string => {
      const trimmed = val.replace(/\s+/g, ' ').trim();
      if (!trimmed || isExcelFormulaError(trimmed)) return '';
      if (/^R\$\s*-$/i.test(trimmed)) return '';
      return trimmed;
    };

    const rawFields: Record<string, string> = {};
    headers.forEach((h, idx) => {
      const v = cleanCellValue(String(row[idx] ?? ''));
      if (v) rawFields[h] = v;
    });

    if (isExcelFormulaError(bookValueRaw)) {
      bookValueRaw = '';
    }
    let bookValueNum = parseBRLCurrency(bookValueRaw);
    // Fallback across entry-value columns ("Valor de Entrada", "Valor Unitário") and finally "Valor Líquido" if primary cell is blank
    if (bookValueNum === null) {
      const fallbackOrder = [
        (n: string) => n.includes('VALOR DE ENTRADA'),
        (n: string) => n.includes('VALOR UNITARIO'),
        (n: string) => n.includes('VALOR CONTABIL'),
        (n: string) => n.includes('VALOR LIQUIDO'),
      ];
      for (const matcher of fallbackOrder) {
        const fallbackHeader = headers.find((h) => {
          const n = stripAccents(h).toUpperCase();
          return matcher(n) && Boolean(rawFields[h]) && parseBRLCurrency(rawFields[h]) !== null;
        });
        if (fallbackHeader) {
          const parsedFallback = parseBRLCurrency(rawFields[fallbackHeader]);
          if (parsedFallback !== null) {
            bookValueNum = parsedFallback;
            if (!bookValueRaw) bookValueRaw = rawFields[fallbackHeader];
            break;
          }
        }
      }
    }

    const parsedOrder = parseInt(itemOrderRaw.replace(/\D/g, ''), 10);
    const parsedQty = parseInt(qtyRaw.replace(/\D/g, ''), 10);

    // Attach extracted XLSX row & cell colors if present
    let rowColorHex: string | null = null;
    let cellColors: Record<string, string> | undefined;
    const rowColorInfo = colors?.rows[r];
    if (rowColorInfo) {
      rowColorHex = rowColorInfo.rowColorHex;
      if (rowColorHex) colorSet.add(rowColorHex);
      const mappedCells: Record<string, string> = {};
      Object.entries(rowColorInfo.cells).forEach(([colIdxStr, hex]) => {
        const colIdx = parseInt(colIdxStr, 10);
        const colName = headers[colIdx] || `Coluna ${colIdx + 1}`;
        mappedCells[colName] = hex;
        colorSet.add(hex);
      });
      if (Object.keys(mappedCells).length > 0) {
        cellColors = mappedCells;
      }
    }

    records.push({
      sourceId,
      sourceName,
      sourceRole,
      rowIndex: r + 1,
      inventoryKey: invKey,
      inventoryNumberRaw: invRaw,
      itemOrder: Number.isFinite(parsedOrder) ? parsedOrder : undefined,
      unitCode: unitCode || undefined,
      accountCodeRaw: accountCodeRaw || undefined,
      description: description || undefined,
      quantity: Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : undefined,
      locationRaw: locationRaw || undefined,
      acquisitionDate: acquisitionDate || undefined,
      conservationState: conservationState || undefined,
      functionalCondition: functionalCondition || undefined,
      bookValueRaw: bookValueRaw || undefined,
      bookValueNum,
      statusFlag: statusFlag || undefined,
      observations: observations || undefined,
      missingFlag: missingFlag || undefined,
      extraProcessFlag: extraProcessFlag || undefined,
      aapatSei: aapatSei || undefined,
      rowColorHex,
      cellColors,
      rawFields,
    });
  }

  return { records, detectedColors: Array.from(colorSet) };
}

export function parseCsvStringToGrid(csvText: string): string[][] {
  const parsed = Papa.parse<string[]>(csvText, {
    skipEmptyLines: false,
  });
  return (parsed.data || []).map((row) =>
    Array.isArray(row) ? row.map((c) => (c === null || c === undefined ? '' : String(c))) : []
  );
}

export function createCandidateFromGrid(
  sheetName: string,
  fileName: string,
  rows: string[][],
  colors?: WorkbookSheetColors
): ParsedSheetCandidate {
  const headerRowIndex = detectHeaderRow(rows);
  const maxCols = Math.max(
    (rows[headerRowIndex] || []).length,
    ...rows.slice(headerRowIndex + 1, headerRowIndex + 30).map((r) => r.length),
    1
  );
  const headers = buildCleanHeaders(rows[headerRowIndex] || [], maxCols);
  const sampleRows = rows.slice(headerRowIndex + 1);
  const columnMapping = autoMapColumns(headers, sampleRows);
  const suggestedRole = detectSourceRole(fileName || sheetName, columnMapping);

  return {
    sheetName,
    rows,
    headerRowIndex,
    headers,
    columnMapping,
    suggestedRole,
    colors,
  };
}

export async function parseUploadedFile(file: File): Promise<ParsedImportBundle> {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';

  if (ext === 'csv' || ext === 'tsv' || ext === 'txt') {
    const text = await file.text();
    const rows = parseCsvStringToGrid(text);
    const candidate = createCandidateFromGrid(
      file.name.replace(/\.[^.]+$/, ''),
      file.name,
      rows
    );
    return {
      fileName: file.name,
      format: ext === 'tsv' ? 'tsv' : 'csv',
      sheets: [candidate],
    };
  }

  // Excel / ODS via SheetJS + native XLSX color extraction
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', raw: false });

  let workbookColors: WorkbookSheetColors[] = [];
  if (ext === 'xlsx' || ext === 'xlsm') {
    workbookColors = await extractXlsxColors(buffer);
  }

  const sheets: ParsedSheetCandidate[] = workbook.SheetNames.map((sheetName, idx) => {
    const ws = workbook.Sheets[sheetName];
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
      blankrows: true,
      raw: false,
    });
    const rows: string[][] = aoa.map((r) =>
      Array.isArray(r) ? r.map((c) => (c === null || c === undefined ? '' : String(c))) : []
    );
    const matchedColors =
      workbookColors.find((c) => c.sheetName === sheetName) || workbookColors[idx];
    return createCandidateFromGrid(sheetName, `${file.name} - ${sheetName}`, rows, matchedColors);
  });

  const format: SpreadsheetSource['format'] =
    ext === 'xls' ? 'xls' : ext === 'ods' ? 'ods' : 'xlsx';

  return {
    fileName: file.name,
    format,
    sheets,
  };
}

export function parsePastedSpreadsheet(
  text: string,
  name = 'Planilha Colada'
): ParsedImportBundle {
  const rows = parseCsvStringToGrid(text);
  const candidate = createCandidateFromGrid(name, name, rows);
  return {
    fileName: `${name}.tsv`,
    format: 'paste',
    sheets: [candidate],
  };
}

export function parseAccountCodesCsv(csvText: string): AccountCodeEntry[] {
  const rows = parseCsvStringToGrid(csvText);
  const entries: AccountCodeEntry[] = [];
  for (let i = 1; i < rows.length; i++) {
    const code = String(rows[i]?.[0] ?? '').replace(/\D/g, '').trim();
    const description = String(rows[i]?.[1] ?? '').trim();
    if (code && description) {
      entries.push({ code, description });
    }
  }
  return entries;
}

export function parseLegendCsv(csvText: string): LegendDefinition[] {
  const rows = parseCsvStringToGrid(csvText);
  const defs: LegendDefinition[] = [];
  let currentGroup: 'conservacao' | 'condicao' = 'conservacao';

  for (const row of rows) {
    const col0 = String(row[0] ?? '').trim();
    const col1 = String(row[1] ?? '').trim();
    const upper0 = stripAccents(col0).toUpperCase();

    if (upper0.includes('ESTADO DE CONSERV')) {
      currentGroup = 'conservacao';
      continue;
    }
    if (upper0.includes('CONDICAO FUNCIONAL')) {
      currentGroup = 'condicao';
      continue;
    }
    if (col0 && col1) {
      defs.push({
        group: currentGroup,
        term: col0,
        description: col1,
      });
    }
  }
  return defs;
}

function buildTableAlignedRow(
  a: CorrelatedAsset,
  visibleColumnIds: string[],
  ruleByHex: Map<string, string>,
  numericCurrency: boolean
): Record<string, string | number> {
  const row: Record<string, string | number> = {
    'Nº Invent.': a.inventoryNumber,
  };

  for (const colId of visibleColumnIds) {
    if (colId.startsWith('extra:')) {
      const colName = colId.slice('extra:'.length);
      row[colName] = a.extraFields[colName] || '';
      continue;
    }

    switch (colId) {
      case 'item_order':
        row['Item (Ord.)'] = a.itemOrder < 99999 ? a.itemOrder : '';
        break;
      case 'location':
        row['Localização Física'] = a.locationNormalized;
        break;
      case 'description':
        row['Descrição do Bem'] = a.description;
        break;
      case 'aapat_sei':
        row['AAPat / Processo SEI'] = a.aapatSei || '';
        break;
      case 'status_color': {
        const parts: string[] = [];
        if (a.cellColorHex) {
          parts.push(ruleByHex.get(a.cellColorHex.toUpperCase()) || a.cellColorHex);
        }
        if (a.isMissing) parts.push('Em falta');
        if (a.isWriteOffProcess) parts.push('Em baixa');
        if (a.extraFields['Data de Saída']) {
          parts.push(`Saída (${a.extraFields['Data de Saída']})`);
        }
        if (a.isInoperative) parts.push('Inoperante');
        if (a.isLoaned) parts.push('Acautelado');
        if (a.missingFromLocationSheet) parts.push('Fora Local. 2026');
        if (a.missingFromAnnualInventory) parts.push('Fora DGPAT14');
        row['Situação / Cor'] = parts.length > 0 ? parts.join(' · ') : 'Regular';
        break;
      }
      case 'observations':
        row['Observações'] = a.observations || '';
        break;
      case 'conservation_functional':
        row['Conservação / Uso'] = [a.conservationState, a.functionalCondition]
          .filter(Boolean)
          .join(' · ');
        break;
      case 'book_value':
        row['Valor de Entrada'] = numericCurrency
          ? a.bookValue !== null
            ? a.bookValue
            : ''
          : a.bookValueFormatted;
        break;
      case 'acquisition_date':
        row['Data Aquisição'] = a.acquisitionDate || '';
        break;
      case 'account':
        row['Conta Contábil'] = [
          a.accountCode || a.classificationCodeRaw,
          a.accountName,
        ]
          .filter(Boolean)
          .join(' — ');
        break;
    }
  }

  return row;
}

export function exportCorrelatedToXlsx(
  assets: CorrelatedAsset[],
  colorRules: CellColorRule[],
  fileName = 'patrimonio_10gbm_centralizado.xlsx',
  visibleColumnIds?: string[]
): void {
  const ruleByHex = new Map(colorRules.map((r) => [r.hex.toUpperCase(), r.name]));

  const rows = visibleColumnIds
    ? assets.map((a) => buildTableAlignedRow(a, visibleColumnIds, ruleByHex, true))
    : (() => {
        const extraColSet = new Set<string>();
        assets.forEach((a) => Object.keys(a.extraFields).forEach((k) => extraColSet.add(k)));
        const extraCols = Array.from(extraColSet);
        return assets.map((a) => {
          const base: Record<string, string | number> = {
            'Nº de Inventário': a.inventoryNumber,
            'Item (Ordem)': a.itemOrder < 99999 ? a.itemOrder : '',
            'Localização Física': a.locationNormalized,
            'Localização Original': a.locationRaw || '',
            'Descrição do Bem': a.description,
            'AAPat / Processo SEI': a.aapatSei || '',
            'Unidade Apoiada': a.unitCode || '',
            'Conta Contábil': a.accountCode || '',
            'Descrição da Conta': a.accountName || '',
            'Código de Classificação (Orig.)': a.classificationCodeRaw || '',
            'Qtde.': a.quantity,
            'Data Aquisição': a.acquisitionDate || '',
            'Estado de Conservação': a.conservationState || '',
            'Condição Funcional': a.functionalCondition || '',
            'Valor de Entrada (R$)': a.bookValue !== null ? a.bookValue : '',
            'Status / Flag (-)': a.statusFlag || '',
            'Em Falta (Orig.)': a.missingFlagRaw || '',
            'Baixa / Desincorporação': a.extraProcessFlagRaw || '',
            'Observações': a.observations || '',
            'Em Falta': a.isMissing ? 'SIM' : 'NÃO',
            'Em Processo de Baixa': a.isWriteOffProcess ? 'SIM' : 'NÃO',
            'Inoperante': a.isInoperative ? 'SIM' : 'NÃO',
            'Acautelado': a.isLoaned ? 'SIM' : 'NÃO',
            'Cor da Célula (HEX)': a.cellColorHex || '',
            'Significado da Cor': a.cellColorHex
              ? ruleByHex.get(a.cellColorHex.toUpperCase()) || 'Cor personalizada'
              : '',
            'Planilhas Correlacionadas': a.sourceNames.join(' | '),
          };
          for (const col of extraCols) {
            base[col] = a.extraFields[col] || '';
          }
          return base;
        });
      })();

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Patrimônio 10º GBM');
  XLSX.writeFile(wb, fileName);
}

export function exportCorrelatedToCsv(
  assets: CorrelatedAsset[],
  colorRules: CellColorRule[],
  fileName = 'patrimonio_10gbm_centralizado.csv',
  visibleColumnIds?: string[]
): void {
  const ruleByHex = new Map(colorRules.map((r) => [r.hex.toUpperCase(), r.name]));

  const data = visibleColumnIds
    ? assets.map((a) => buildTableAlignedRow(a, visibleColumnIds, ruleByHex, false))
    : (() => {
        const extraColSet = new Set<string>();
        assets.forEach((a) => Object.keys(a.extraFields).forEach((k) => extraColSet.add(k)));
        const extraCols = Array.from(extraColSet);
        return assets.map((a) => {
          const base: Record<string, string | number> = {
            'Nº de Inventário': a.inventoryNumber,
            'Item (Ordem)': a.itemOrder < 99999 ? a.itemOrder : '',
            'Localização Física': a.locationNormalized,
            'Localização Original': a.locationRaw || '',
            'Descrição do Bem': a.description,
            'AAPat / Processo SEI': a.aapatSei || '',
            'Unidade Apoiada': a.unitCode || '',
            'Conta Contábil': a.accountCode || '',
            'Descrição da Conta': a.accountName || '',
            'Código de Classificação (Orig.)': a.classificationCodeRaw || '',
            'Qtde.': a.quantity,
            'Data Aquisição': a.acquisitionDate || '',
            'Estado de Conservação': a.conservationState || '',
            'Condição Funcional': a.functionalCondition || '',
            'Valor de Entrada': a.bookValueFormatted,
            'Status / Flag (-)': a.statusFlag || '',
            'Em Falta (Orig.)': a.missingFlagRaw || '',
            'Baixa / Desincorporação': a.extraProcessFlagRaw || '',
            'Observações': a.observations || '',
            'Em Falta': a.isMissing ? 'SIM' : 'NÃO',
            'Em Baixa': a.isWriteOffProcess ? 'SIM' : 'NÃO',
            'Inoperante': a.isInoperative ? 'SIM' : 'NÃO',
            'Acautelado': a.isLoaned ? 'SIM' : 'NÃO',
            'Cor (HEX)': a.cellColorHex || '',
            'Legenda da Cor': a.cellColorHex
              ? ruleByHex.get(a.cellColorHex.toUpperCase()) || 'Personalizada'
              : '',
            'Fontes': a.sourceNames.join(' | '),
          };
          for (const col of extraCols) {
            base[col] = a.extraFields[col] || '';
          }
          return base;
        });
      })();

  const csv = '\uFEFF' + Papa.unparse(data, { delimiter: ';' });
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

