export type SourceRole =
  | 'localizacao'
  | 'arrolamento_depreciacao'
  | 'inventario_anual'
  | 'referencia_auxiliar'
  | 'conta_contabil'
  | 'legenda'
  | 'custom';

export interface ColumnMapping {
  inventoryNumber?: string;
  description?: string;
  location?: string;
  accountCode?: string;
  unitCode?: string;
  quantity?: string;
  acquisitionDate?: string;
  conservationState?: string;
  functionalCondition?: string;
  bookValue?: string;
  statusFlag?: string;
  observations?: string;
  missingFlag?: string;
  extraProcessFlag?: string;
  itemOrder?: string;
  aapatSei?: string;
}

export interface RawSheetRecord {
  sourceId: string;
  sourceName: string;
  sourceRole: SourceRole;
  rowIndex: number;
  inventoryKey: string;
  inventoryNumberRaw: string;
  itemOrder?: number;
  unitCode?: string;
  accountCodeRaw?: string;
  description?: string;
  quantity?: number;
  locationRaw?: string;
  acquisitionDate?: string;
  conservationState?: string;
  functionalCondition?: string;
  bookValueRaw?: string;
  bookValueNum?: number | null;
  statusFlag?: string;
  observations?: string;
  missingFlag?: string;
  extraProcessFlag?: string;
  aapatSei?: string;
  rowColorHex?: string | null;
  cellColors?: Record<string, string>;
  rawFields: Record<string, string>;
}

export interface SpreadsheetSource {
  id: string;
  name: string;
  fileName: string;
  format: 'csv' | 'xlsx' | 'xls' | 'ods' | 'tsv' | 'paste';
  role: SourceRole;
  active: boolean;
  isBuiltin: boolean;
  importedAt: string;
  rowCount: number;
  headers: string[];
  columnMapping: ColumnMapping;
  detectedColors: string[];
  records: RawSheetRecord[];
}

export interface CellColorRule {
  id: string;
  hex: string;
  name: string;
  description: string;
  category: 'conferencia' | 'alerta' | 'baixa' | 'cautela' | 'status' | 'custom';
}

export interface LegendDefinition {
  group: 'conservacao' | 'condicao';
  term: string;
  description: string;
}

export interface AccountCodeEntry {
  code: string;
  description: string;
}

export interface AssetManualOverride {
  location?: string;
  aapatSei?: string;
  observations?: string;
  cellColorHex?: string | null;
  isMissing?: boolean;
  isWriteOffProcess?: boolean;
  isInoperative?: boolean;
  checkedAt?: string;
  updatedAt: string;
}

export interface CorrelatedAsset {
  inventoryKey: string;
  inventoryNumber: string;
  itemOrder: number;
  unitCode: string;
  accountCode: string;
  accountName: string;
  classificationCodeRaw: string;
  description: string;
  quantity: number;
  locationRaw: string;
  locationNormalized: string;
  acquisitionDate: string;
  conservationState: string;
  functionalCondition: string;
  bookValue: number | null;
  bookValueFormatted: string;
  statusFlag: string;
  aapatSei: string;
  observations: string;
  missingFlagRaw: string;
  extraProcessFlagRaw: string;
  extraFields: Record<string, string>;
  isMissing: boolean;
  isWriteOffProcess: boolean;
  isInoperative: boolean;
  isLoaned: boolean;
  isLocationUnknown: boolean;
  hasSerialMismatch: boolean;
  hasDescriptionDiff: boolean;
  missingFromLocationSheet: boolean;
  missingFromAnnualInventory: boolean;
  cellColorHex: string | null;
  cellColorsByColumn: Record<string, string>;
  sourceIds: string[];
  sourceNames: string[];
  sourceRecords: RawSheetRecord[];
  manualOverride?: AssetManualOverride;
}

export type ActiveTab =
  | 'consulta'
  | 'localizacoes'
  | 'divergencias'
  | 'planilhas'
  | 'cores';
