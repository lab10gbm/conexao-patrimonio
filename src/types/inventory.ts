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
  siscomLinks?: SiscomLink[];
  equipmentFamily?: {
    key: string;
    label: string;
  };
}

export type SiscomMatchType =
  | 'certeza_patrimonio_serie'
  | 'certeza_patrimonio'
  | 'certeza_serie'
  | 'manual'
  | 'conflito'
  | 'nao_vinculado';

export interface SiscomRecord {
  id: string;
  rowIndex: number;
  patrimonioRaw: string;
  patrimonioKey: string;
  serialRaw: string;
  serialNormalized: string;
  material: string;
  classificacao: string;
  tipo: string;
  subtipo: string;
  marca: string;
  modelo: string;
  unidade: string;
  codigoUnidade: string;
  estado: string;
  valorRaw: string;
  valorNum: number | null;
  dataAquisicao: string;
  ano: string;
  acauteladoPara: string;
  familyKey: string;
  familyLabel: string;
}

export interface SiscomLink {
  record: SiscomRecord;
  matchedAssetKey: string | null;
  conflictAssetKey?: string | null;
  matchType: SiscomMatchType;
  matchReason: string;
  conflictNote?: string;
}

export interface EquipmentFamilyComparison {
  familyKey: string;
  familyLabel: string;
  patrimonioAssets: CorrelatedAsset[];
  siscomPermanente: SiscomLink[];
  siscomConsumoCount: number;
  unifiedAssetKeys: string[];
  conflictCount: number;
  patrimonioOnlyCount: number;
  siscomUnmatchedCount: number;
  siscomByEstado: Record<string, number>;
}

export interface SiscomAnalysis {
  sourceName: string;
  fileName: string;
  totalRecords: number;
  permanenteCount: number;
  consumoCount: number;
  links: SiscomLink[];
  linksByAssetKey: Record<string, SiscomLink[]>;
  unifiedCount: number;
  unifiedUniqueAssetsCount: number;
  conflictLinks: SiscomLink[];
  families: EquipmentFamilyComparison[];
  sharedFamiliesCount: number;
  byEstado: Record<string, number>;
  byTipo: Record<string, number>;
}

export interface FleetVehicle {
  id: string;
  viatura: string;
  viaturaKey: string;
  tipo: string;
  lotacao: string;
  carga: string;
  area: string;
  localidade?: string;
  uaLotacao: string;
  uaCarga: string;
  ano: string;
  marca: string;
  modelo: string;
  serie: string;
  renavam: string;
  placa: string;
  chassi: string;
  odometro: string;
  odometroNum: number | null;
  situacao: string;
  unidadeOperacional: string;
  situacaoOperacional: string;
  rastreada: string;
  ultInoperancia: string;
  ultPosicao: string;
  ultDespacho: string;
  updatedAt?: string;
}

export interface FleetVehicleOverride {
  tipo?: string;
  lotacao?: string;
  carga?: string;
  area?: string;
  localidade?: string;
  uaLotacao?: string;
  uaCarga?: string;
  ano?: string;
  marca?: string;
  modelo?: string;
  serie?: string;
  renavam?: string;
  placa?: string;
  chassi?: string;
  odometro?: string;
  situacao?: string;
  unidadeOperacional?: string;
  situacaoOperacional?: string;
  rastreada?: string;
  ultInoperancia?: string;
  ultPosicao?: string;
  ultDespacho?: string;
  comments?: string;
  checkedAt?: string;
  updatedAt: string;
}

export interface CorrelatedFleetVehicle extends FleetVehicle {
  comments: string;
  manualOverride?: FleetVehicleOverride;
  baseVehicle: FleetVehicle;
  is10Gbm: boolean;
  linkedAssets: CorrelatedAsset[];
  linkedSiscomRecords: SiscomRecord[];
  hasCrossLink: boolean;
  matchReasons: string[];
}

export type ActiveTab =
  | 'consulta'
  | 'siscom'
  | 'localizacoes'
  | 'divergencias'
  | 'planilhas'
  | 'cores'
  | 'viaturas';


