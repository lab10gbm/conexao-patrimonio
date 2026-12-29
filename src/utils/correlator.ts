import type {
  AccountCodeEntry,
  AssetManualOverride,
  CorrelatedAsset,
  LegendDefinition,
  RawSheetRecord,
  SpreadsheetSource,
} from '../types/inventory';
import {
  buildRecordsFromGrid,
  createCandidateFromGrid,
  formatBRLCurrency,
  isLocationEmptyOrUnknown,
  normalizeLocation,
  parseAccountCodesCsv,
  parseCsvStringToGrid,
  parseLegendCsv,
  stripAccents,
} from './spreadsheetParser';

export const BUILTIN_FILES = {
  localizacao: {
    id: 'builtin-localizacao-2026',
    name: 'Localização de Bens Patrimoniais 2026',
    fileName: 'Localização de Bens Patrimoniais_2026-google - Página1.csv',
    url: '/assets/aistudio/Localiza__o_de_Bens_Patrimoniais_2026-google_-_P_gina1_4ae13bae.csv',
    role: 'localizacao' as const,
  },
  arrolamentoMaio2026: {
    id: 'builtin-arrolamento-depreciacao-2026',
    name: 'Arrolamento com Depreciação (Maio 2026)',
    fileName: 'NOVO ARROLAMENTO COM DEPRECIACAO 2026 (CORRIIDO) - (160.12.078) - DEPRECIAÇÃO.csv',
    url: '/assets/aistudio/NOVO_ARROLAMENTO_COM_DEPRECIACAO_2026__CORRIIDO__-__160.12.078__-_DEPRECIA__O_3887ed81.csv',
    role: 'arrolamento_depreciacao' as const,
  },
  dgpat14: {
    id: 'builtin-dgpat14-anual',
    name: 'Inventário Anual (MODELO DGPAT14)',
    fileName: 'Copia - e correlação de itens do inventario - MODELO_DGPAT14_-_INVENTÁRIO_ANU.csv',
    url: '/assets/aistudio/Copia_-_e_correla__o_de_itens_do_inventario_-_MODELO_DGPAT14_-_INVENT_RIO_ANU_df61af47.csv',
    role: 'inventario_anual' as const,
  },
  xxx: {
    id: 'builtin-inventario-xxx',
    name: 'Inventário Consolidado (Aba XXX)',
    fileName: 'Copia - e correlação de itens do inventario - XXX.csv',
    url: '/assets/aistudio/Copia_-_e_correla__o_de_itens_do_inventario_-_XXX_5de5f04d.csv',
    role: 'referencia_auxiliar' as const,
  },
  contaContabil: {
    url: '/assets/aistudio/Copia_-_e_correla__o_de_itens_do_inventario_-_CONTA_CONT_BIL_478759a3.csv',
  },
  legenda: {
    url: '/assets/aistudio/Copia_-_e_correla__o_de_itens_do_inventario_-_LEGENDA_ESTADO_CONSERV___COND___936cf4ec.csv',
  },
};

export interface BuiltinDataPayload {
  sources: SpreadsheetSource[];
  accountCodes: AccountCodeEntry[];
  legendDefinitions: LegendDefinition[];
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Falha ao carregar arquivo embutido (${res.status}): ${url}`);
  }
  return res.text();
}

export async function loadBuiltinData(
  builtinToggles: Record<string, boolean> = {}
): Promise<BuiltinDataPayload> {
  const [locCsv, arrolamentoCsv, dgpatCsv, xxxCsv, contaCsv, legendaCsv] = await Promise.all([
    fetchText(BUILTIN_FILES.localizacao.url),
    fetchText(BUILTIN_FILES.arrolamentoMaio2026.url),
    fetchText(BUILTIN_FILES.dgpat14.url),
    fetchText(BUILTIN_FILES.xxx.url),
    fetchText(BUILTIN_FILES.contaContabil.url),
    fetchText(BUILTIN_FILES.legenda.url),
  ]);

  const accountCodes = parseAccountCodesCsv(contaCsv);
  const legendDefinitions = parseLegendCsv(legendaCsv);

  const rawConfigs = [
    { meta: BUILTIN_FILES.localizacao, csv: locCsv },
    { meta: BUILTIN_FILES.arrolamentoMaio2026, csv: arrolamentoCsv },
    { meta: BUILTIN_FILES.dgpat14, csv: dgpatCsv },
    { meta: BUILTIN_FILES.xxx, csv: xxxCsv },
  ];

  const sources: SpreadsheetSource[] = rawConfigs.map(({ meta, csv }) => {
    const grid = parseCsvStringToGrid(csv);
    const candidate = createCandidateFromGrid(meta.name, meta.fileName, grid);
    const { records, detectedColors } = buildRecordsFromGrid({
      sourceId: meta.id,
      sourceName: meta.name,
      sourceRole: meta.role,
      rows: candidate.rows,
      headerRowIndex: candidate.headerRowIndex,
      headers: candidate.headers,
      columnMapping: candidate.columnMapping,
    });

    return {
      id: meta.id,
      name: meta.name,
      fileName: meta.fileName,
      format: 'csv',
      role: meta.role,
      active: builtinToggles[meta.id] !== undefined ? builtinToggles[meta.id] : true,
      isBuiltin: true,
      importedAt: '2026-01-01T00:00:00.000Z',
      rowCount: records.length,
      headers: candidate.headers,
      columnMapping: candidate.columnMapping,
      detectedColors,
      records,
    };
  });

  return { sources, accountCodes, legendDefinitions };
}

// Legacy dotted classification suffixes mapped to modern 9-digit CONTA CONTÁBIL
const LEGACY_SUFFIX_TO_ACCOUNT: Record<string, string> = {
  '34': '123110168', // Equipamento de mergulho e salvamento
  '29': '123110163', // Veículos diversos
  '22': '123110162', // Máquinas agrícolas e rodoviárias
  '10': '123110167', // Embarcações
  '35': '123110135', // Equipamentos marítimos
};

function resolveAccountCode(
  rawCode: string,
  accountMap: Map<string, string>
): { code: string; name: string } {
  const clean = rawCode.trim();
  if (!clean) return { code: '', name: '' };

  const digitsOnly = clean.replace(/\D/g, '');
  if (accountMap.has(digitsOnly)) {
    return { code: digitsOnly, name: accountMap.get(digitsOnly) || '' };
  }

  // Legacy dotted format like "1.2.3.1.1.05.23" -> last 2 digits -> "123110123"
  const parts = clean.split('.');
  if (parts.length >= 2) {
    const suffix = parts[parts.length - 1].padStart(2, '0');
    const direct9 = `1231101${suffix}`;
    if (accountMap.has(direct9)) {
      return { code: direct9, name: accountMap.get(direct9) || '' };
    }
    const mapped = LEGACY_SUFFIX_TO_ACCOUNT[suffix];
    if (mapped && accountMap.has(mapped)) {
      return { code: mapped, name: accountMap.get(mapped) || '' };
    }
  }

  return { code: digitsOnly || clean, name: '' };
}

function normalizeTextForComparison(str: string): string {
  return stripAccents(str)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

function mergeDistinctStrings(values: (string | undefined)[]): string {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const val of values) {
    const trimmed = (val || '').trim();
    if (!trimmed) continue;
    const key = stripAccents(trimmed).toUpperCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
    }
  }
  return result.join(' · ');
}

export function correlateAssets(
  sources: SpreadsheetSource[],
  accountCodes: AccountCodeEntry[],
  manualOverrides: Record<string, AssetManualOverride>
): CorrelatedAsset[] {
  const activeSources = sources.filter((s) => s.active);
  const accountMap = new Map<string, string>(
    accountCodes.map((a) => [a.code.replace(/\D/g, ''), a.description])
  );

  const hasActiveLocationSheet = activeSources.some((s) => s.role === 'localizacao');
  const hasActiveAnnualSheet = activeSources.some(
    (s) => s.role === 'inventario_anual' || s.role === 'referencia_auxiliar'
  );

  // Track which headers in each source are already represented by mapped standard columns
  const mappedHeadersBySource = new Map<string, Set<string>>();
  for (const src of activeSources) {
    const mappedSet = new Set<string>();
    Object.values(src.columnMapping).forEach((h) => {
      if (h) mappedSet.add(h);
    });
    mappedHeadersBySource.set(src.id, mappedSet);
  }

  const grouped = new Map<string, RawSheetRecord[]>();
  for (const src of activeSources) {
    for (const rec of src.records) {
      const existing = grouped.get(rec.inventoryKey);
      if (existing) {
        existing.push(rec);
      } else {
        grouped.set(rec.inventoryKey, [rec]);
      }
    }
  }

  const assets: CorrelatedAsset[] = [];

  for (const [inventoryKey, recs] of grouped.entries()) {
    const override = manualOverrides[inventoryKey];

    // Prioritize records by role: 'localizacao' (Localização 2026) is the authoritative master source,
    // followed by custom sheets, then May 2026 Arrolamento com Depreciação, then older DGPAT14 / XXX
    const locRecs = recs.filter((r) => r.sourceRole === 'localizacao');
    const locRec = locRecs[locRecs.length - 1];
    const deprecRecs = recs.filter((r) => r.sourceRole === 'arrolamento_depreciacao');
    const deprecRec = deprecRecs[deprecRecs.length - 1];
    const annualRec = recs.find((r) => r.sourceRole === 'inventario_anual');
    const auxRec = recs.find((r) => r.sourceRole === 'referencia_auxiliar');
    const customRecs = recs.filter((r) => r.sourceRole === 'custom');
    const latestCustomRecs = [...customRecs].reverse();

    // Order provenance records with Localização 2026 first, then custom, then May 2026 Arrolamento, then older sheets
    const orderedRecs = [
      ...locRecs.slice().reverse(),
      ...latestCustomRecs,
      ...deprecRecs.slice().reverse(),
      ...recs.filter(
        (r) =>
          r.sourceRole !== 'localizacao' &&
          r.sourceRole !== 'custom' &&
          r.sourceRole !== 'arrolamento_depreciacao'
      ),
    ];

    // Inventory display number (prefer numeric without unnecessary zeros, or raw if alphanumeric)
    const inventoryNumber = inventoryKey;

    // Item order: Localização 2026 first, then annual/aux
    const itemOrder =
      locRec?.itemOrder ??
      annualRec?.itemOrder ??
      auxRec?.itemOrder ??
      orderedRecs.find((r) => r.itemOrder !== undefined)?.itemOrder ??
      99999;

    // Unit code: Localização 2026 first
    const unitCode =
      locRec?.unitCode || orderedRecs.find((r) => r.unitCode)?.unitCode || '160.12.178';

    // Account code resolution: Localização 2026 first, falling back to custom / May 2026 / annual / aux
    const rawAccountCandidates = [
      locRec?.accountCodeRaw,
      ...latestCustomRecs.map((c) => c.accountCodeRaw),
      deprecRec?.accountCodeRaw,
      annualRec?.accountCodeRaw,
      auxRec?.accountCodeRaw,
    ].filter(Boolean) as string[];

    let resolvedAccount = { code: '', name: '' };
    for (const candidate of rawAccountCandidates) {
      const res = resolveAccountCode(candidate, accountMap);
      if (res.name) {
        resolvedAccount = res;
        break;
      }
      if (!resolvedAccount.code && res.code) {
        resolvedAccount = res;
      }
    }
    const classificationCodeRaw =
      locRec?.accountCodeRaw || rawAccountCandidates[0] || '';

    // Description: Localização 2026 is authoritative whenever present; fallback to May 2026 / other sheets if blank
    const locDesc = locRec?.description?.trim();
    const deprecDesc = deprecRec?.description?.trim();
    const fallbackDescs = [
      ...latestCustomRecs.map((c) => c.description),
      deprecDesc,
      auxRec?.description,
      annualRec?.description,
    ].filter((d): d is string => Boolean(d && d.trim()));

    const description =
      locDesc ||
      deprecDesc ||
      fallbackDescs.sort((a, b) => b.length - a.length)[0] ||
      'Sem descrição';

    // Check meaningful description divergence across sources (for audit visibility)
    const allDescs = [locDesc, ...fallbackDescs].filter((d): d is string => Boolean(d));
    let hasDescriptionDiff = false;
    if (allDescs.length >= 2) {
      const normalizedSet = new Set(allDescs.map((d) => normalizeTextForComparison(d)));
      if (normalizedSet.size > 1) {
        const arr = Array.from(normalizedSet);
        const base = arr[0];
        hasDescriptionDiff = arr.some(
          (other) =>
            !other.includes(base.slice(0, Math.min(28, base.length))) &&
            !base.includes(other.slice(0, Math.min(28, other.length)))
        );
      }
    }

    // Physical Location: manual in-app edit > Localização 2026 > custom sheet > fallback
    const locSheetLocation = !isLocationEmptyOrUnknown(locRec?.locationRaw)
      ? locRec?.locationRaw
      : undefined;
    const customLocRec = latestCustomRecs.find((r) => !isLocationEmptyOrUnknown(r.locationRaw));
    const sourceLocationRaw =
      locSheetLocation ||
      customLocRec?.locationRaw ||
      locRec?.locationRaw ||
      orderedRecs.find((r) => !isLocationEmptyOrUnknown(r.locationRaw))?.locationRaw ||
      '';

    const effectiveLocationRaw =
      override?.location !== undefined ? override.location : sourceLocationRaw;
    const isLocationUnknown = isLocationEmptyOrUnknown(effectiveLocationRaw);
    const locationNormalized = normalizeLocation(effectiveLocationRaw);

    // Valuation, acquisition date, conservation, functional condition:
    // Localização 2026 > Custom > Arrolamento Maio 2026 > DGPAT14 > XXX
    const acquisitionDate =
      locRec?.acquisitionDate ||
      latestCustomRecs.find((r) => r.acquisitionDate)?.acquisitionDate ||
      deprecRec?.acquisitionDate ||
      annualRec?.acquisitionDate ||
      auxRec?.acquisitionDate ||
      '';

    const conservationState = (
      locRec?.conservationState ||
      latestCustomRecs.find((r) => r.conservationState)?.conservationState ||
      deprecRec?.conservationState ||
      annualRec?.conservationState ||
      auxRec?.conservationState ||
      ''
    ).toUpperCase();

    const functionalCondition = (
      locRec?.functionalCondition ||
      latestCustomRecs.find((r) => r.functionalCondition)?.functionalCondition ||
      deprecRec?.functionalCondition ||
      annualRec?.functionalCondition ||
      auxRec?.functionalCondition ||
      ''
    ).toUpperCase();

    const bookValueRec =
      [locRec, ...latestCustomRecs, deprecRec, annualRec, auxRec].find(
        (r) => r && r.bookValueNum !== null && r.bookValueNum !== undefined
      ) || null;
    const bookValue = bookValueRec?.bookValueNum ?? null;
    const bookValueFormatted = formatBRLCurrency(bookValue);

    const quantity =
      locRec?.quantity ?? orderedRecs.find((r) => r.quantity !== undefined)?.quantity ?? 1;

    // AAPat / Processo SEI: dedicated column from May 2026 / custom sheets, with fallback to AAPat/SEI notes in OBS
    const directAapat = mergeDistinctStrings(orderedRecs.map((r) => r.aapatSei));
    let fallbackAapat = '';
    if (!directAapat) {
      const obsMatches: string[] = [];
      for (const r of orderedRecs) {
        const obs = r.observations || '';
        if (/(?:AAPAT|A\\PAT|SEI[-\s]?\d+)/i.test(obs)) {
          obsMatches.push(obs);
        }
      }
      fallbackAapat = mergeDistinctStrings(obsMatches);
    }
    const sourceAapatSei = directAapat || fallbackAapat;
    const aapatSei =
      override?.aapatSei !== undefined ? override.aapatSei : sourceAapatSei;

    // Combine status flags & observations (Localização 2026 first, without duplicating identical strings)
    const statusFlag = mergeDistinctStrings(orderedRecs.map((r) => r.statusFlag));
    const missingFlagRaw = mergeDistinctStrings(orderedRecs.map((r) => r.missingFlag));
    const extraProcessFlagRaw = mergeDistinctStrings(orderedRecs.map((r) => r.extraProcessFlag));
    const sourceObservations = mergeDistinctStrings([
      ...orderedRecs.map((r) => r.observations),
      ...orderedRecs.map((r) => r.statusFlag),
      ...orderedRecs.map((r) => r.extraProcessFlag),
      ...orderedRecs.map((r) => r.missingFlag),
    ]);
    const observations =
      override?.observations !== undefined ? override.observations : sourceObservations;

    // Collect every unmapped/extra column from any spreadsheet (orderedRecs gives Localização 2026 priority)
    const extraFields: Record<string, string> = {};
    for (const r of orderedRecs) {
      const mappedSet = mappedHeadersBySource.get(r.sourceId);
      Object.entries(r.rawFields).forEach(([colName, val]) => {
        if (!val) return;
        if (mappedSet?.has(colName)) return;

        // Consolidate duplicate "(2)" header (e.g. "Valor de Entrada (2)") into base header when identical or base is blank
        const dupMatch = colName.match(/^(.+)\s+\(\d+\)$/);
        if (dupMatch) {
          const baseName = dupMatch[1];
          if (extraFields[baseName] === undefined) {
            extraFields[baseName] = val;
            return;
          }
          if (
            stripAccents(extraFields[baseName]).toUpperCase() ===
            stripAccents(val).toUpperCase()
          ) {
            return;
          }
        }

        if (extraFields[colName] === undefined) {
          extraFields[colName] = val;
        }
      });
    }

    // Text corpus for semantic audit flags
    const auditCorpus = stripAccents(
      `${statusFlag} ${sourceObservations} ${effectiveLocationRaw} ${observations}`
    ).toUpperCase();

    const detectedMissing =
      auditCorpus.includes('FALTA') ||
      auditCorpus.includes('NAO ENCONTRADO') ||
      auditCorpus.includes('SUMIU') ||
      auditCorpus.includes('EXTRAVI');
    const isMissing =
      override?.isMissing !== undefined ? override.isMissing : detectedMissing;

    const detectedWriteOff =
      auditCorpus.includes('PROCESSO DE BAIXA') ||
      auditCorpus.includes('DESINCORPORA') ||
      auditCorpus.includes('PARA BAIXA') ||
      auditCorpus.includes('DEPOSITO DE DESCARTE');
    const isWriteOffProcess =
      override?.isWriteOffProcess !== undefined ? override.isWriteOffProcess : detectedWriteOff;

    const locMarksHealthy =
      locRec?.conservationState &&
      ['EXCELENTE', 'BOM'].includes(stripAccents(locRec.conservationState).toUpperCase());

    const detectedInop =
      /\bINOP\b/.test(auditCorpus) ||
      auditCorpus.includes('INOPERANTE') ||
      auditCorpus.includes('QUEBRADO') ||
      auditCorpus.includes('INSERVIVEL') ||
      (!locMarksHealthy &&
        (functionalCondition === 'INSERVÍVEL' || functionalCondition === 'INSERVIVEL'));
    const isInoperative =
      override?.isInoperative !== undefined ? override.isInoperative : detectedInop;

    const isLoaned =
      auditCorpus.includes('CAUTELA') ||
      auditCorpus.includes('ACAUTELAD') ||
      auditCorpus.includes('EMPREST');

    const hasSerialMismatch =
      auditCorpus.includes('N/S NAO CORRESPONDE') ||
      auditCorpus.includes('NS NAO CORRESPONDE') ||
      auditCorpus.includes('SERIE NAO CORRESPONDE') ||
      auditCorpus.includes('ANTIGO ');

    const missingFromLocationSheet =
      hasActiveLocationSheet && !recs.some((r) => r.sourceRole === 'localizacao');
    const missingFromAnnualInventory =
      hasActiveAnnualSheet &&
      !recs.some(
        (r) => r.sourceRole === 'inventario_anual' || r.sourceRole === 'referencia_auxiliar'
      );

    // Cell colors: manual override > Localização 2026 / latest custom XLSX color > older sheets
    const cellColorsByColumn: Record<string, string> = {};
    let importedColorHex: string | null = null;
    for (const r of orderedRecs) {
      if (!importedColorHex && r.rowColorHex) {
        importedColorHex = r.rowColorHex;
      }
      if (r.cellColors) {
        Object.entries(r.cellColors).forEach(([col, hex]) => {
          cellColorsByColumn[`${r.sourceName} · ${col}`] = hex;
        });
      }
    }

    const cellColorHex =
      override && override.cellColorHex !== undefined
        ? override.cellColorHex
        : importedColorHex;

    const uniqueSourceIds = Array.from(new Set(orderedRecs.map((r) => r.sourceId)));
    const uniqueSourceNames = Array.from(new Set(orderedRecs.map((r) => r.sourceName)));

    assets.push({
      inventoryKey,
      inventoryNumber,
      itemOrder,
      unitCode,
      accountCode: resolvedAccount.code,
      accountName: resolvedAccount.name,
      classificationCodeRaw,
      description,
      quantity,
      locationRaw: effectiveLocationRaw,
      locationNormalized,
      acquisitionDate,
      conservationState,
      functionalCondition,
      bookValue,
      bookValueFormatted,
      statusFlag,
      aapatSei,
      observations,
      missingFlagRaw,
      extraProcessFlagRaw,
      extraFields,
      isMissing,
      isWriteOffProcess,
      isInoperative,
      isLoaned,
      isLocationUnknown,
      hasSerialMismatch,
      hasDescriptionDiff,
      missingFromLocationSheet,
      missingFromAnnualInventory,
      cellColorHex,
      cellColorsByColumn,
      sourceIds: uniqueSourceIds,
      sourceNames: uniqueSourceNames,
      sourceRecords: orderedRecs,
      manualOverride: override,
    });
  }

  // Sort numerically by inventory number by default
  assets.sort((a, b) => {
    const na = parseInt(a.inventoryKey, 10);
    const nb = parseInt(b.inventoryKey, 10);
    if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) {
      return na - nb;
    }
    return a.inventoryKey.localeCompare(b.inventoryKey, 'pt-BR', { numeric: true });
  });

  return assets;
}

const DETAIL_ONLY_EXTRA_COLUMNS = new Set([
  'CUSTO HISTORICO',
  'VALOR UNITARIO OU REAVALIADO',
  'VALOR DE ENTRADA',
  'VALOR LIQUIDO',
  'VALOR RESIDUAL',
  'VALOR DEPRECIAVEL',
  'DEPRECIACAO MENSAL',
  'DEPRECIACAO ACUMULADA',
  'DEPRECIACAO ACUMULADA (SEM LIMITE)',
  'DATA DE SAIDA',
  'VALOR DE SAIDA',
]);

export function getDynamicExtraColumns(assets: CorrelatedAsset[]): string[] {
  const seen = new Set<string>();
  const cols: string[] = [];
  for (const a of assets) {
    for (const key of Object.keys(a.extraFields)) {
      if (!seen.has(key)) {
        seen.add(key);
        cols.push(key);
      }
    }
  }
  return cols;
}

export function getTableExtraColumns(assets: CorrelatedAsset[]): string[] {
  return getDynamicExtraColumns(assets).filter((col) => {
    const norm = stripAccents(col).toUpperCase().trim();
    if (DETAIL_ONLY_EXTRA_COLUMNS.has(norm)) return false;
    if (/^COLUNA\s+\d+$/i.test(norm)) return false;
    return true;
  });
}
