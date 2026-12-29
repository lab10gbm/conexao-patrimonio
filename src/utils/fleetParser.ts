import * as XLSX from 'xlsx';
import type {
  CorrelatedAsset,
  CorrelatedFleetVehicle,
  FleetVehicle,
  FleetVehicleOverride,
  SiscomRecord,
} from '../types/inventory';

function normalizeHeader(raw: string): string {
  return raw
    .replace(/^\uFEFF/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function normalizeVehicleCode(raw: string): string {
  return (raw || '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9]/g, '');
}

/**
 * Generates normalized prefix tokens for matching vehicle callsigns like "ABT-083", "ABT083", "AA080", "AB-001".
 * Avoids short/generic tokens that would cause false positives.
 */
function buildVehicleSearchTokens(viatura: string): string[] {
  const clean = normalizeVehicleCode(viatura);
  if (clean.length < 4) return [];
  const tokens = new Set<string>([clean]);

  // Match letter prefix + digits (e.g. ABT083 -> ABT83, ABT-083, ABT 083)
  const m = clean.match(/^([A-Z]{2,6})0*(\d{1,5})([A-Z]?)$/);
  if (m) {
    const [, letters, digits, suffix] = m;
    const padded3 = digits.padStart(3, '0');
    tokens.add(`${letters}${digits}${suffix}`);
    tokens.add(`${letters}${padded3}${suffix}`);
    tokens.add(`${letters}-${digits}${suffix}`);
    tokens.add(`${letters}-${padded3}${suffix}`);
  }
  return Array.from(tokens);
}

function parseOdometroNumber(raw: string): number | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  // Portuguese thousands separator e.g. "61.688" or "61.688,5"
  const normalized = trimmed.replace(/\./g, '').replace(',', '.').replace(/[^0-9.]/g, '');
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

function parseDelimitedText(text: string): string[][] {
  const cleaned = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const firstNonEmptyLine = cleaned.split('\n').find((l) => l.trim().length > 0) || '';

  const tabCount = (firstNonEmptyLine.match(/\t/g) || []).length;
  const semiCount = (firstNonEmptyLine.match(/;/g) || []).length;
  const commaCount = (firstNonEmptyLine.match(/,/g) || []).length;

  let delimiter = ';';
  if (tabCount >= semiCount && tabCount >= commaCount && tabCount > 0) {
    delimiter = '\t';
  } else if (semiCount >= commaCount && semiCount > 0) {
    delimiter = ';';
  } else if (commaCount > 0) {
    delimiter = ',';
  }

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) {
        rows.push(row);
      }
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((c) => c.length > 0)) {
      rows.push(row);
    }
  }

  return rows;
}

type FleetFieldKey =
  | 'viatura'
  | 'tipo'
  | 'lotacao'
  | 'carga'
  | 'area'
  | 'localidade'
  | 'uaLotacao'
  | 'uaCarga'
  | 'ano'
  | 'marca'
  | 'modelo'
  | 'serie'
  | 'renavam'
  | 'placa'
  | 'chassi'
  | 'odometro'
  | 'situacao'
  | 'unidadeOperacional'
  | 'situacaoOperacional'
  | 'rastreada'
  | 'ultInoperancia'
  | 'ultPosicao'
  | 'ultDespacho';

const HEADER_ALIASES: Record<FleetFieldKey, string[]> = {
  viatura: ['viatura', 'prefixo', 'vtr', 'codigo viatura', 'cod viatura'],
  tipo: ['tipo', 'tipo viatura', 'categoria'],
  lotacao: ['lotacao', 'obm lotacao', 'unidade lotacao'],
  carga: ['carga', 'obm carga', 'unidade carga'],
  area: ['area', 'cba', 'comando area', 'regiao'],
  localidade: ['localidade', 'municipio', 'cidade'],
  uaLotacao: ['ua lotacao', 'ua de lotacao', 'cod ua lotacao'],
  uaCarga: ['ua carga', 'ua de carga', 'cod ua carga'],
  ano: ['ano', 'ano fabricacao', 'ano modelo'],
  marca: ['marca', 'fabricante'],
  modelo: ['modelo', 'versao'],
  serie: ['serie', 'n serie', 'num serie', 'numero serie'],
  renavam: ['renavam'],
  placa: ['placa', 'placa veiculo'],
  chassi: ['chassi', 'chassis', 'numero chassi'],
  odometro: ['odometro', 'km', 'quilometragem'],
  situacao: ['situacao', 'status'],
  unidadeOperacional: ['unidade operacional', 'unid operacional', 'obm operacional', 'uo'],
  situacaoOperacional: ['situacao operacional', 'sit operacional', 'disponibilidade'],
  rastreada: ['rastreada', 'rastreador', 'gps'],
  ultInoperancia: ['ult inoperancia', 'ultima inoperancia', 'ult inop'],
  ultPosicao: ['ult posicao', 'ultima posicao'],
  ultDespacho: ['ult despacho', 'ultimo despacho'],
};

function mapHeaderRow(headerCells: string[]): Partial<Record<FleetFieldKey, number>> {
  const mapping: Partial<Record<FleetFieldKey, number>> = {};
  const normalizedCells = headerCells.map((h) => normalizeHeader(h));

  // Pass 1: exact alias matches
  (Object.keys(HEADER_ALIASES) as FleetFieldKey[]).forEach((field) => {
    const aliases = HEADER_ALIASES[field];
    const idx = normalizedCells.findIndex((norm) => aliases.includes(norm));
    if (idx !== -1) mapping[field] = idx;
  });

  // Pass 2: partial/contains fallback for any unmapped field
  (Object.keys(HEADER_ALIASES) as FleetFieldKey[]).forEach((field) => {
    if (mapping[field] !== undefined) return;
    const aliases = HEADER_ALIASES[field];
    const idx = normalizedCells.findIndex(
      (norm) =>
        norm.length > 0 &&
        !Object.values(mapping).includes(normalizedCells.indexOf(norm)) &&
        aliases.some((alias) => norm.includes(alias))
    );
    if (idx !== -1) mapping[field] = idx;
  });

  return mapping;
}

export function detectFleetGrid(rows: string[][]): boolean {
  for (let i = 0; i < Math.min(rows.length, 25); i++) {
    const candidate = mapHeaderRow(rows[i]);
    const hasViatura = candidate.viatura !== undefined;
    const fleetSignals = [
      candidate.lotacao,
      candidate.carga,
      candidate.placa,
      candidate.chassi,
      candidate.renavam,
      candidate.odometro,
      candidate.rastreada,
      candidate.situacaoOperacional,
      candidate.unidadeOperacional,
      candidate.uaLotacao,
      candidate.uaCarga,
    ].filter((x) => x !== undefined).length;
    if ((hasViatura && fleetSignals >= 2) || fleetSignals >= 4) {
      return true;
    }
  }
  return false;
}

export function rowsToFleetVehicles(rows: string[][]): FleetVehicle[] {
  if (rows.length < 2) return [];

  // Find header row within first 25 rows
  let headerRowIdx = 0;
  let bestScore = 0;
  let bestMapping: Partial<Record<FleetFieldKey, number>> = {};

  for (let i = 0; i < Math.min(rows.length, 25); i++) {
    const candidate = mapHeaderRow(rows[i]);
    const score = Object.keys(candidate).length;
    if (score > bestScore) {
      bestScore = score;
      headerRowIdx = i;
      bestMapping = candidate;
    }
  }

  if (bestScore < 2) {
    // Fallback positional order matching the exact 22-column layout provided
    const positional: FleetFieldKey[] = [
      'viatura',
      'tipo',
      'lotacao',
      'carga',
      'area',
      'uaLotacao',
      'uaCarga',
      'ano',
      'marca',
      'modelo',
      'serie',
      'renavam',
      'placa',
      'chassi',
      'odometro',
      'situacao',
      'unidadeOperacional',
      'situacaoOperacional',
      'rastreada',
      'ultInoperancia',
      'ultPosicao',
      'ultDespacho',
    ];
    positional.forEach((k, idx) => {
      bestMapping[k] = idx;
    });
  }

  const getVal = (row: string[], key: FleetFieldKey): string => {
    const idx = bestMapping[key];
    if (idx === undefined || idx < 0 || idx >= row.length) return '';
    return String(row[idx] ?? '').trim();
  };

  const byId = new Map<string, FleetVehicle>();
  const nowIso = new Date().toISOString();

  for (let r = headerRowIdx + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.every((c) => !String(c ?? '').trim())) continue;

    const viatura = getVal(row, 'viatura');
    const placa = getVal(row, 'placa');
    const chassi = getVal(row, 'chassi');
    const tipo = getVal(row, 'tipo');
    if (!viatura && !placa && !chassi) continue;

    const viaturaKey = normalizeVehicleCode(viatura || placa || chassi || `ROW${r}`);
    const chassiNorm = normalizeVehicleCode(chassi);
    const id = viaturaKey
      ? byId.has(viaturaKey) && chassiNorm
        ? `${viaturaKey}_${chassiNorm.slice(-6)}`
        : viaturaKey
      : `VTR_${r}`;

    const odometro = getVal(row, 'odometro');

    byId.set(id, {
      id,
      viatura: viatura || placa || id,
      viaturaKey,
      tipo,
      lotacao: getVal(row, 'lotacao'),
      carga: getVal(row, 'carga'),
      area: getVal(row, 'area'),
      localidade: getVal(row, 'localidade'),
      uaLotacao: getVal(row, 'uaLotacao'),
      uaCarga: getVal(row, 'uaCarga'),
      ano: getVal(row, 'ano'),
      marca: getVal(row, 'marca'),
      modelo: getVal(row, 'modelo'),
      serie: getVal(row, 'serie'),
      renavam: getVal(row, 'renavam'),
      placa,
      chassi,
      odometro,
      odometroNum: parseOdometroNumber(odometro),
      situacao: getVal(row, 'situacao'),
      unidadeOperacional: getVal(row, 'unidadeOperacional'),
      situacaoOperacional: getVal(row, 'situacaoOperacional'),
      rastreada: getVal(row, 'rastreada'),
      ultInoperancia: getVal(row, 'ultInoperancia'),
      ultPosicao: getVal(row, 'ultPosicao'),
      ultDespacho: getVal(row, 'ultDespacho'),
      updatedAt: nowIso,
    });
  }

  return Array.from(byId.values());
}

export function parseFleetText(text: string): FleetVehicle[] {
  const rows = parseDelimitedText(text);
  return rowsToFleetVehicles(rows);
}

export async function parseFleetFile(file: File): Promise<FleetVehicle[]> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.ods')) {
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array', raw: false });
    const sheetName = workbook.SheetNames[0];
    if (!sheetName) return [];
    const sheet = workbook.Sheets[sheetName];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: '',
      blankrows: false,
    });
    const strRows = matrix.map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? '').trim()) : []));
    return rowsToFleetVehicles(strRows);
  }

  // Decode UTF-8 first; if replacement characters appear (Windows-1252 / Latin-1 CSV from CBMERJ), re-decode as windows-1252
  const buffer = await file.arrayBuffer();
  let text = new TextDecoder('utf-8').decode(buffer);
  if (text.includes('\uFFFD')) {
    try {
      text = new TextDecoder('windows-1252').decode(buffer);
    } catch {
      // keep utf-8 text
    }
  }
  return parseFleetText(text);
}

const TEN_GBM_PATTERN =
  /\b(10\s*[º°o]?\s*gbm|10gbm|angra\s+dos\s+reis|dbm\s*[123]\s*\/\s*10|160\.?12\.?178)\b/i;

function matches10GbmText(raw: string): boolean {
  if (!raw) return false;
  const normalized = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return TEN_GBM_PATTERN.test(normalized);
}

function get10GbmFieldMatches(v: FleetVehicle): string[] {
  const hits: string[] = [];
  if (matches10GbmText(v.lotacao)) hits.push(`Lotação: ${v.lotacao}`);
  if (matches10GbmText(v.carga)) hits.push(`Carga: ${v.carga}`);
  if (matches10GbmText(v.uaLotacao)) hits.push(`UA Lotação: ${v.uaLotacao}`);
  if (matches10GbmText(v.uaCarga)) hits.push(`UA Carga: ${v.uaCarga}`);
  if (matches10GbmText(v.unidadeOperacional)) {
    hits.push(`Unid. Operacional: ${v.unidadeOperacional}`);
  }
  return hits;
}

/**
 * Cross-references institutional fleet vehicles against 10º GBM Patrimônio Oficial assets and SISCOM stock records,
 * applying any manual field edits and comments stored per vehicle ID.
 */
export function correlateFleetVehicles(
  vehicles: FleetVehicle[],
  assets: CorrelatedAsset[],
  siscomRecords: SiscomRecord[],
  overrides: Record<string, FleetVehicleOverride> = {}
): CorrelatedFleetVehicle[] {
  if (vehicles.length === 0) return [];

  // Pre-index assets by normalized location + searchable text for fast O(N) lookup even with 2,500+ vehicles
  const assetsByLocToken = new Map<string, CorrelatedAsset[]>();
  const assetSearchBlobs = assets.map((a) => {
    const locNorm = normalizeVehicleCode(a.locationNormalized);
    const locRaw = normalizeVehicleCode(a.locationRaw);
    if (locNorm.length >= 4) {
      const list = assetsByLocToken.get(locNorm) || [];
      list.push(a);
      assetsByLocToken.set(locNorm, list);
    }
    if (locRaw.length >= 4 && locRaw !== locNorm) {
      const list = assetsByLocToken.get(locRaw) || [];
      list.push(a);
      assetsByLocToken.set(locRaw, list);
    }
    const blob = normalizeVehicleCode(
      `${a.locationNormalized} ${a.locationRaw} ${a.description} ${a.observations}`
    );
    return { asset: a, blob };
  });

  // Pre-index SISCOM records by normalized acauteladoPara / serial / material
  const siscomByToken = new Map<string, SiscomRecord[]>();
  const siscomSearchBlobs = siscomRecords.map((r) => {
    const acautNorm = normalizeVehicleCode(r.acauteladoPara);
    if (acautNorm.length >= 4) {
      const list = siscomByToken.get(acautNorm) || [];
      list.push(r);
      siscomByToken.set(acautNorm, list);
    }
    const blob = normalizeVehicleCode(
      `${r.acauteladoPara} ${r.serialNormalized} ${r.material} ${r.modelo}`
    );
    return { record: r, blob };
  });

  return vehicles.map((baseVehicle) => {
    const ov = overrides[baseVehicle.id];
    const odometroVal = ov?.odometro !== undefined ? ov.odometro : baseVehicle.odometro;
    const v: FleetVehicle = ov
      ? {
          ...baseVehicle,
          tipo: ov.tipo !== undefined ? ov.tipo : baseVehicle.tipo,
          lotacao: ov.lotacao !== undefined ? ov.lotacao : baseVehicle.lotacao,
          carga: ov.carga !== undefined ? ov.carga : baseVehicle.carga,
          area: ov.area !== undefined ? ov.area : baseVehicle.area,
          localidade:
            ov.localidade !== undefined ? ov.localidade : baseVehicle.localidade || '',
          uaLotacao: ov.uaLotacao !== undefined ? ov.uaLotacao : baseVehicle.uaLotacao,
          uaCarga: ov.uaCarga !== undefined ? ov.uaCarga : baseVehicle.uaCarga,
          ano: ov.ano !== undefined ? ov.ano : baseVehicle.ano,
          marca: ov.marca !== undefined ? ov.marca : baseVehicle.marca,
          modelo: ov.modelo !== undefined ? ov.modelo : baseVehicle.modelo,
          serie: ov.serie !== undefined ? ov.serie : baseVehicle.serie,
          renavam: ov.renavam !== undefined ? ov.renavam : baseVehicle.renavam,
          placa: ov.placa !== undefined ? ov.placa : baseVehicle.placa,
          chassi: ov.chassi !== undefined ? ov.chassi : baseVehicle.chassi,
          odometro: odometroVal,
          odometroNum: parseOdometroNumber(odometroVal),
          situacao: ov.situacao !== undefined ? ov.situacao : baseVehicle.situacao,
          unidadeOperacional:
            ov.unidadeOperacional !== undefined
              ? ov.unidadeOperacional
              : baseVehicle.unidadeOperacional,
          situacaoOperacional:
            ov.situacaoOperacional !== undefined
              ? ov.situacaoOperacional
              : baseVehicle.situacaoOperacional,
          rastreada: ov.rastreada !== undefined ? ov.rastreada : baseVehicle.rastreada,
          ultInoperancia:
            ov.ultInoperancia !== undefined ? ov.ultInoperancia : baseVehicle.ultInoperancia,
          ultPosicao: ov.ultPosicao !== undefined ? ov.ultPosicao : baseVehicle.ultPosicao,
          ultDespacho: ov.ultDespacho !== undefined ? ov.ultDespacho : baseVehicle.ultDespacho,
          updatedAt: ov.updatedAt || baseVehicle.updatedAt,
        }
      : { ...baseVehicle, localidade: baseVehicle.localidade || '' };

    const unitFieldHits = get10GbmFieldMatches(v);
    const is10Gbm = unitFieldHits.length > 0;
    const tokens = buildVehicleSearchTokens(v.viatura);
    const placaNorm = normalizeVehicleCode(v.placa);
    const validPlaca = placaNorm.length >= 7 && !placaNorm.startsWith('SEM0000') ? placaNorm : '';
    const chassiNorm = normalizeVehicleCode(v.chassi);
    const validChassi = chassiNorm.length >= 10 && !/^0+$/.test(chassiNorm) ? chassiNorm : '';
    const renavamNorm = normalizeVehicleCode(v.renavam);
    const validRenavam =
      renavamNorm.length >= 8 && !/^0+$/.test(renavamNorm) ? renavamNorm : '';

    const matchedAssetMap = new Map<string, CorrelatedAsset>();
    const matchedSiscomMap = new Map<string, SiscomRecord>();
    const reasons = new Set<string>(unitFieldHits);

    // Fast exact location/cautela token matches
    for (const tok of tokens) {
      const tokClean = normalizeVehicleCode(tok);
      const locHits = assetsByLocToken.get(tokClean);
      if (locHits) {
        locHits.forEach((a) => matchedAssetMap.set(a.inventoryKey, a));
        reasons.add('Bens alocados na viatura (Patrimônio)');
      }
      const sisHits = siscomByToken.get(tokClean);
      if (sisHits) {
        sisHits.forEach((r) => matchedSiscomMap.set(r.id, r));
        reasons.add('Material acautelado na viatura (SISCOM)');
      }
    }

    // Secondary scan for Placa / Chassi / Renavam or callsign inside asset descriptions/observations
    // Only scan full blobs for Placa/Chassi/Renavam or 10º GBM vehicles to stay blazing fast
    const primaryCode = v.viaturaKey.length >= 5 ? v.viaturaKey : '';
    if (validPlaca || validChassi || validRenavam || (is10Gbm && primaryCode)) {
      for (const item of assetSearchBlobs) {
        if (matchedAssetMap.has(item.asset.inventoryKey)) continue;
        if (validPlaca && item.blob.includes(validPlaca)) {
          matchedAssetMap.set(item.asset.inventoryKey, item.asset);
          reasons.add('Placa encontrada no Patrimônio');
        } else if (validChassi && item.blob.includes(validChassi)) {
          matchedAssetMap.set(item.asset.inventoryKey, item.asset);
          reasons.add('Chassi encontrado no Patrimônio');
        } else if (validRenavam && item.blob.includes(validRenavam)) {
          matchedAssetMap.set(item.asset.inventoryKey, item.asset);
          reasons.add('Renavam encontrado no Patrimônio');
        } else if (is10Gbm && primaryCode && item.blob.includes(primaryCode)) {
          matchedAssetMap.set(item.asset.inventoryKey, item.asset);
          reasons.add('Prefixo citado no Patrimônio');
        }
      }

      for (const item of siscomSearchBlobs) {
        if (matchedSiscomMap.has(item.record.id)) continue;
        if (validPlaca && item.blob.includes(validPlaca)) {
          matchedSiscomMap.set(item.record.id, item.record);
          reasons.add('Placa encontrada no SISCOM');
        } else if (validChassi && item.blob.includes(validChassi)) {
          matchedSiscomMap.set(item.record.id, item.record);
          reasons.add('Chassi encontrado no SISCOM');
        } else if (is10Gbm && primaryCode && item.blob.includes(primaryCode)) {
          matchedSiscomMap.set(item.record.id, item.record);
          reasons.add('Prefixo citado no SISCOM');
        }
      }
    }

    const linkedAssets = Array.from(matchedAssetMap.values());
    const linkedSiscomRecords = Array.from(matchedSiscomMap.values());
    const hasCrossLink = linkedAssets.length > 0 || linkedSiscomRecords.length > 0;

    return {
      ...v,
      comments: ov?.comments ?? '',
      manualOverride: ov,
      baseVehicle,
      is10Gbm,
      linkedAssets,
      linkedSiscomRecords,
      hasCrossLink,
      matchReasons: Array.from(reasons),
    };
  });
}

const EXPORT_HEADERS = [
  'Viatura',
  'Tipo',
  'Lotação',
  'Carga',
  'Área',
  'Localidade',
  'UA Lotação',
  'UA Carga',
  'Ano',
  'Marca',
  'Modelo',
  'Série',
  'Renavam',
  'Placa',
  'Chassi',
  'Odômetro',
  'Situação',
  'Unidade Operacional',
  'Situação Operacional',
  'Rastreada',
  'Ult. Inoperância',
  'Ult. Posição',
  'Ult. Despacho',
  'Comentários',
  'Bens Patrimônio (10º GBM)',
  'Itens SISCOM',
];

function vehicleToExportRow(v: CorrelatedFleetVehicle): (string | number)[] {
  return [
    v.viatura,
    v.tipo,
    v.lotacao,
    v.carga,
    v.area,
    v.localidade || '',
    v.uaLotacao,
    v.uaCarga,
    v.ano,
    v.marca,
    v.modelo,
    v.serie,
    v.renavam,
    v.placa,
    v.chassi,
    v.odometro,
    v.situacao,
    v.unidadeOperacional,
    v.situacaoOperacional,
    v.rastreada,
    v.ultInoperancia,
    v.ultPosicao,
    v.ultDespacho,
    v.comments || '',
    v.linkedAssets.length,
    v.linkedSiscomRecords.length,
  ];
}

export function exportFleetToXlsx(vehicles: CorrelatedFleetVehicle[], fileName: string): void {
  const data = [EXPORT_HEADERS, ...vehicles.map(vehicleToExportRow)];
  const ws = XLSX.utils.aoa_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Viaturas');
  XLSX.writeFile(wb, fileName);
}

export function exportFleetToCsv(vehicles: CorrelatedFleetVehicle[], fileName: string): void {
  const escape = (val: string | number) => {
    const s = String(val ?? '');
    if (s.includes(';') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const lines = [
    EXPORT_HEADERS.map(escape).join(';'),
    ...vehicles.map((v) => vehicleToExportRow(v).map(escape).join(';')),
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
