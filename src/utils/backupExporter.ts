import type {
  AccountCodeEntry,
  AssetManualOverride,
  CellColorRule,
  CorrelatedAsset,
  LegendDefinition,
  SiscomRecord,
  SpreadsheetSource,
} from '../types/inventory';

export interface FullPlatformBackupPayload {
  backupVersion: string;
  exportedAt: string;
  exportedLocalTime: string;
  exportedBy: string;
  unit: string;
  summary: {
    correlatedAssetsCount: number;
    manualOverridesCount: number;
    siscomRecordsCount: number;
    siscomManualLinksCount: number;
    colorRulesCount: number;
    customSourcesCount: number;
  };
  manualOverrides: Record<string, AssetManualOverride>;
  colorRules: CellColorRule[];
  siscomManualLinks: Record<string, string>;
  preferences: {
    disabledBuiltinIds: string[];
    hiddenColumnIds: string[];
  };
  correlatedAssets: CorrelatedAsset[];
  siscomFileName: string;
  siscomRecords: SiscomRecord[];
  customSources: SpreadsheetSource[];
  accountCodes: AccountCodeEntry[];
  legendDefinitions: LegendDefinition[];
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function buildBackupFileName(date = new Date()): string {
  const y = date.getFullYear();
  const m = pad2(date.getMonth() + 1);
  const d = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const mm = pad2(date.getMinutes());
  const ss = pad2(date.getSeconds());
  return `backup_patrimonio_10gbm_${y}-${m}-${d}_${hh}-${mm}-${ss}.json`;
}

export function downloadFullPlatformBackup(params: {
  exportedBy: string;
  correlatedAssets: CorrelatedAsset[];
  manualOverrides: Record<string, AssetManualOverride>;
  colorRules: CellColorRule[];
  siscomManualLinks: Record<string, string>;
  disabledBuiltinIds: string[];
  hiddenColumnIds: string[];
  siscomFileName: string;
  siscomRecords: SiscomRecord[];
  customSources: SpreadsheetSource[];
  accountCodes: AccountCodeEntry[];
  legendDefinitions: LegendDefinition[];
}): { fileName: string; exportedAt: string; sizeKb: number } {
  const now = new Date();
  const fileName = buildBackupFileName(now);

  const payload: FullPlatformBackupPayload = {
    backupVersion: '2.0',
    exportedAt: now.toISOString(),
    exportedLocalTime: now.toLocaleString('pt-BR', {
      dateStyle: 'short',
      timeStyle: 'medium',
    }),
    exportedBy: params.exportedBy,
    unit: '10º GBM · UA 160.12.178 · Angra dos Reis',
    summary: {
      correlatedAssetsCount: params.correlatedAssets.length,
      manualOverridesCount: Object.keys(params.manualOverrides).length,
      siscomRecordsCount: params.siscomRecords.length,
      siscomManualLinksCount: Object.keys(params.siscomManualLinks).length,
      colorRulesCount: params.colorRules.length,
      customSourcesCount: params.customSources.length,
    },
    manualOverrides: params.manualOverrides,
    colorRules: params.colorRules,
    siscomManualLinks: params.siscomManualLinks,
    preferences: {
      disabledBuiltinIds: params.disabledBuiltinIds,
      hiddenColumnIds: params.hiddenColumnIds,
    },
    correlatedAssets: params.correlatedAssets,
    siscomFileName: params.siscomFileName,
    siscomRecords: params.siscomRecords,
    customSources: params.customSources,
    accountCodes: params.accountCodes,
    legendDefinitions: params.legendDefinitions,
  };

  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  return {
    fileName,
    exportedAt: payload.exportedLocalTime,
    sizeKb: Math.max(1, Math.round(blob.size / 1024)),
  };
}
