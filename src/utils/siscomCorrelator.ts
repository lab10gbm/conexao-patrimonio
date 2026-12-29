import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import type {
  CorrelatedAsset,
  EquipmentFamilyComparison,
  SiscomAnalysis,
  SiscomLink,
  SiscomRecord,
} from '../types/inventory';
import { parseBRLCurrency, stripAccents } from './spreadsheetParser';

export const SISCOM_BUILTIN_FILE = {
  id: 'builtin-siscom-estoque-2026',
  name: 'Relatório de Estoque SISCOM (10º GBM)',
  fileName: 'Relatorio_estoque_2026-12-20_2d0b943b-0af4-4c08-ae2e-1e5866401d79.csv',
  url: '/assets/aistudio/Relatorio_estoque_2026-12-20_2d0b943b-0af4-4c08-ae2e-1e5866401d79_1a572336.csv',
};

const NOISE_VALUES = new Set([
  '',
  '-',
  '--',
  '---',
  '.',
  '..',
  '...',
  ';',
  ',',
  '/',
  '=',
  "'",
  '"',
  'N/A',
  'NA',
  'S/N',
  'SN',
  'SEM',
  'K',
  'P',
  'L',
  'C',
  'Ç',
]);

function cleanSiscomText(raw: string | undefined): string {
  const val = (raw || '').trim().replace(/\s+/g, ' ');
  if (!val) return '';
  if (NOISE_VALUES.has(val.toUpperCase())) return '';
  return val;
}

function parseSiscomPatrimonioKey(raw: string | undefined): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (!/^\d+$/.test(trimmed)) return '';
  const num = parseInt(trimmed, 10);
  if (!Number.isFinite(num) || num < 10) return '';
  return String(num);
}

function parseSiscomSerial(raw: string | undefined): string {
  const cleaned = cleanSiscomText(raw);
  if (!cleaned) return '';
  const norm = cleaned.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (norm.length < 6) return '';
  if (!/\d/.test(norm)) return '';
  // Reject placeholder zero-padded small integers like 000001
  if (/^0+\d{1,2}$/.test(norm)) return '';
  if (/^(\d)\1{5,}$/.test(norm)) return '';
  return norm;
}

interface FamilyRule {
  key: string;
  label: string;
  pattern: RegExp;
}

const EQUIPMENT_FAMILY_RULES: FamilyRule[] = [
  {
    key: 'motosserra',
    label: 'Motosserras',
    pattern: /\b(motosserra|moto\s*serra|motopoda)\b/i,
  },
  {
    key: 'desencarcerador',
    label: 'Desencarceradores / Resgate Veicular',
    pattern: /\b(desencarcerador|holmatro|corta\s*pedal|cilindro\s*extensor|alargadora|kit\s*salvamento\s*veicular)\b/i,
  },
  {
    key: 'motocortador',
    label: 'Motocortadores',
    pattern: /\b(motocortador|moto[-\s]*cortador|cortador\s*de\s*ferro|cortador\s*a\s*disco)\b/i,
  },
  {
    key: 'motobomba',
    label: 'Motobombas / Bombas de Água',
    pattern: /\b(motobomba|moto\s*bomba|bomba\s*eletrica\s*submers|bomba\s*submers|bomba\s*d\s*agua|bomba\s*recalque)\b/i,
  },
  {
    key: 'motogerador',
    label: 'Motogeradores / Geradores',
    pattern: /\b(motogerador|moto\s*gerador|gerador\s*de\s*(emergencia|energia|gasolina)|grupo\s*gerador)\b/i,
  },
  {
    key: 'rocadeira',
    label: 'Roçadeiras',
    pattern: /\b(rocadeira|moto\s*rocadeira)\b/i,
  },
  {
    key: 'soprador',
    label: 'Sopradores Costais',
    pattern: /\b(soprador)\b/i,
  },
  {
    key: 'tirfor',
    label: 'Guinchos / Tirfor',
    pattern: /\b(tirfor|guincho\s*manual|guincho\s*de\s*alavanca)\b/i,
  },
  {
    key: 'epra_cilindro',
    label: 'EPRA / Cilindros de Ar e Mergulho',
    pattern: /\b(epra|mascara\s*autonoma|cilindro\s*de\s*(ar|mergulho|oxigenio)|regulador\s*\(?octopus|backpack\s*para\s*cilindro)\b/i,
  },
  {
    key: 'radio',
    label: 'Rádios Comunicadores',
    pattern: /\b(radio\s*(digital|comunicador|portatil|transceptor|movel|fixo)|transceptor|hytera|motorola\s*ep|ht\s*digital)\b/i,
  },
  {
    key: 'ar_condicionado',
    label: 'Ar-Condicionados',
    pattern: /\b(ar[-\s]*condicionado|condicionador\s*de\s*ar|aparelhode?arcondicionado)\b/i,
  },
  {
    key: 'computador',
    label: 'Computadores / Desktops e Notebooks',
    pattern: /\b(micro\s*computador|computador\s*tipo|torre\s*de\s*processamento|desktop|notebook|laptop|cpu\s*positivo|estacao\s*de\s*trabalho)\b/i,
  },
  {
    key: 'monitor',
    label: 'Monitores de Vídeo',
    pattern: /\b(monitor\s*(de\s*computador|de\s*video|lcd|led))\b/i,
  },
  {
    key: 'impressora',
    label: 'Impressoras / Multifuncionais / Scanners',
    pattern: /\b(impressora|multifuncional|scanner)\b/i,
  },
  {
    key: 'televisor',
    label: 'Televisores',
    pattern: /\b(televisao|televisor|smart\s*tv|\btv\s*(led|lcd|smart|philips|lg|samsung|\d+))\b/i,
  },
  {
    key: 'projetor',
    label: 'Projetores e Telas de Projeção',
    pattern: /\b(projetor|retroprojetor|datashow|tela\s*(de\s*projecao|retratil))\b/i,
  },
  {
    key: 'refrigerador_freezer',
    label: 'Refrigeradores, Geladeiras e Freezers',
    pattern: /\b(refrigerador|geladeira|freezer|frigobar|conservador\s*horizontal)\b/i,
  },
  {
    key: 'purificador_bebedouro',
    label: 'Purificadores e Bebedouros',
    pattern: /\b(purificador\s*de\s*agua|bebedouro)\b/i,
  },
  {
    key: 'fogao_cozinha',
    label: 'Fogões, Fornos e Micro-ondas',
    pattern: /\b(fogao|micro[-\s]*ondas|forno\s*(eletrico|industrial)|liquidificador|batedeira|cafeteira|sanduicheira|chapa\s*eletrica)\b/i,
  },
  {
    key: 'sofa',
    label: 'Sofás e Poltronas',
    pattern: /\b(sofa|sofanete|poltrona)\b/i,
  },
  {
    key: 'cadeira',
    label: 'Cadeiras e Longarinas',
    pattern: /\b(cadeira|longarina|banqueta)\b/i,
  },
  {
    key: 'mesa',
    label: 'Mesas e Estações',
    pattern: /\b(mesa|escrivaninha|bir[oô])\b/i,
  },
  {
    key: 'armario_arquivo',
    label: 'Armários, Roupeiros e Arquivos',
    pattern: /\b(armario|roupeiro|arquivo|estante|gaveteiro|rack)\b/i,
  },
  {
    key: 'cama_colchao',
    label: 'Camas, Beliches e Colchões',
    pattern: /\b(cama|beliche|colchao)\b/i,
  },
  {
    key: 'viatura_embarcacao',
    label: 'Viaturas, Embarcações e Reboques',
    pattern: /\b(viatura|ambulancia|embarcacao|bote|jet\s*ski|moto\s*aquatica|reboque|carreta|motor\s*de\s*popa)\b/i,
  },
  {
    key: 'lavadora',
    label: 'Lavadoras de Alta Pressão / Roupa',
    pattern: /\b(lavadora|maquina\s*de\s*lavar|tanquinho)\b/i,
  },
  {
    key: 'compressor',
    label: 'Compressores de Ar',
    pattern: /\b(compressor)\b/i,
  },
  {
    key: 'iluminacao_lanterna',
    label: 'Iluminação, Balões e Lanternas',
    pattern: /\b(balao\s*de\s*iluminacao|lanterna|holofote|refletor|torre\s*de\s*iluminacao)\b/i,
  },
  {
    key: 'escada',
    label: 'Escadas',
    pattern: /\b(escada)\b/i,
  },
  {
    key: 'combate_vegetacao',
    label: 'Combate a Incêndio Florestal (Abafadores / Bombas Costais)',
    pattern: /\b(abafador|bomba\s*costal|mochila\s*costal|pinga\s*fogo|enxada|foice|pa\s*quadrada|pa\s*de\s*bico)\b/i,
  },
  {
    key: 'hidraulica_incendio',
    label: 'Esguichos, Chaves e Conexões de Incêndio',
    pattern: /\b(esguicho|mangueira|mangote|hidrante|storz|reducao|adaptacao|derivante|divisor|chave\s*de\s*(coluna|mangote|storz))\b/i,
  },
  {
    key: 'detector_gases',
    label: 'Detectores de Gases / Produtos Perigosos',
    pattern: /\b(multigas|detector\s*(portatil|de\s*gas|para\s*gases)|explosimetro)\b/i,
  },
  {
    key: 'salvamento_altura',
    label: 'Salvamento em Altura (Tripé, Mosquetões, Cordas)',
    pattern: /\b(tripe\s*de\s*salvamento|tripe\s*para\s*resgate|mosquetao|descensor|freio\s*oito|polia|cinto\s*paraquedista|talabarte|corda)\b/i,
  },
  {
    key: 'epi_vestuario',
    label: 'EPIs (Capacetes, Coturnos, Conjuntos e Roupas)',
    pattern: /\b(capacete|coturno|bota\s*de|conjunto\s*aproximacao|roupa\s*(de\s*neoprene|para\s*enchente|aproximacao)|colete\s*salva|nadadeira|luva\s*de)\b/i,
  },
  {
    key: 'audio_som',
    label: 'Equipamentos de Som e Áudio',
    pattern: /\b(caixa\s*(de\s*som|acustica)|amplificador|mesa\s*de\s*som|microfone|megafone)\b/i,
  },
  {
    key: 'macaco_oficina',
    label: 'Ferramentas e Equipamentos de Oficina',
    pattern: /\b(macaco\s*hidraulico|furadeira|esmerilhadeira|lixadeira|parafusadeira|serra\s*(sabre|circular|tico|marmore)|arco\s*de\s*serra|morsa|solda|carregador\s*de\s*bateria)\b/i,
  },
  {
    key: 'saude_aph',
    label: 'Equipamentos Médicos, Odontológicos e APH',
    pattern: /\b(desfibrilador|dea\b|oximetro|prancha|maca|cadeira\s*odontolog|autoclave|foco\s*cirurg|esfigmomanometro|estetoscopio|reanimador|aspirador\s*cirurg|collar|colar\s*cervical)\b/i,
  },
  {
    key: 'academia_esporte',
    label: 'Educação Física / Academia',
    pattern: /\b(esteira|bicicleta\s*ergometrica|piso\s*emborrachado|anilha|haltere|barra\s*fixa|banco\s*supino|guarda[-\s]*sol|ombrelone)\b/i,
  },
];

export function classifyEquipmentFamily(
  text: string,
  subtipo?: string
): { key: string; label: string } {
  const norm = stripAccents(text || '').toLowerCase();
  for (const rule of EQUIPMENT_FAMILY_RULES) {
    if (rule.pattern.test(norm)) {
      return { key: rule.key, label: rule.label };
    }
  }
  if (subtipo) {
    const cleanSub = subtipo.trim();
    if (cleanSub && cleanSub !== '-') {
      return {
        key: `sub_${stripAccents(cleanSub).toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
        label: `Outros · ${cleanSub}`,
      };
    }
  }
  return { key: 'outros', label: 'Outros Equipamentos e Bens' };
}

// Compatible cross-family pairs where one Patrimônio asset legitimately covers multiple SISCOM items
const COMPATIBLE_FAMILY_PAIRS = new Set([
  'computador|monitor',
  'monitor|computador',
  'refrigerador_freezer|purificador_bebedouro',
  'purificador_bebedouro|refrigerador_freezer',
  'macaco_oficina|motocortador',
  'motocortador|macaco_oficina',
  'macaco_oficina|motosserra',
  'motosserra|macaco_oficina',
  'cadeira|saude_aph',
  'saude_aph|cadeira',
]);

function areFamiliesCompatible(famA: string, famB: string): boolean {
  if (famA === famB) return true;
  if (famA === 'outros' || famB === 'outros') return true;
  if (famA.startsWith('sub_') || famB.startsWith('sub_')) return true;
  return COMPATIBLE_FAMILY_PAIRS.has(`${famA}|${famB}`);
}

export function parseSiscomCsv(csvText: string): SiscomRecord[] {
  const cleanedCsv = csvText.replace(/^\uFEFF/, '');
  const parsed = Papa.parse<Record<string, string>>(cleanedCsv, {
    header: true,
    delimiter: ';',
    skipEmptyLines: true,
  });

  const records: SiscomRecord[] = [];
  for (let i = 0; i < parsed.data.length; i++) {
    const row = parsed.data[i];
    const material = (row['Material'] || '').trim();
    if (!material) continue;

    const patrimonioRaw = (row['Patrimônio'] || '').trim();
    const serialRaw = (row['Série'] || '').trim();
    const classificacao = (row['Classificação'] || '').trim() || 'Não informado';
    const tipo = (row['Tipo'] || '').trim() || '—';
    const subtipo = (row['Subtipo'] || '').trim() || '—';
    const marca = cleanSiscomText(row['Marca']);
    const modelo = cleanSiscomText(row['Modelo']);
    const unidade = (row['Unidade'] || '').trim();
    const codigoUnidade = (row['Código'] || '').trim();
    const estado = (row['Estado'] || '').trim().toLowerCase() || 'nao_informado';
    const valorRaw = (row['Valor'] || '').trim();
    const valorNum = parseBRLCurrency(valorRaw);
    const dataAquisicao = (row['Data Aquisição'] || '').trim();
    const ano = (row['Ano'] || '').trim();
    const acauteladoPara = cleanSiscomText(row['Acautelado Para']);

    const family = classifyEquipmentFamily(`${material} ${marca} ${modelo}`, subtipo);

    records.push({
      id: `siscom-row-${i + 2}`,
      rowIndex: i + 2,
      patrimonioRaw,
      patrimonioKey: parseSiscomPatrimonioKey(patrimonioRaw),
      serialRaw,
      serialNormalized: parseSiscomSerial(serialRaw),
      material,
      classificacao,
      tipo,
      subtipo,
      marca,
      modelo,
      unidade,
      codigoUnidade,
      estado,
      valorRaw,
      valorNum,
      dataAquisicao,
      ano,
      acauteladoPara,
      familyKey: family.key,
      familyLabel: family.label,
    });
  }

  return records;
}

export async function loadBuiltinSiscomRecords(): Promise<SiscomRecord[]> {
  const res = await fetch(SISCOM_BUILTIN_FILE.url);
  if (!res.ok) {
    throw new Error(`Falha ao carregar relatório SISCOM (${res.status})`);
  }
  const text = await res.text();
  return parseSiscomCsv(text);
}

function extractSerialTokensFromAsset(asset: CorrelatedAsset): string[] {
  const blob = [
    asset.description,
    asset.observations,
    ...asset.sourceRecords.map((r) => Object.values(r.rawFields).join(' ')),
  ].join(' ');
  const matches = blob.toUpperCase().match(/[A-Z0-9][A-Z0-9\-/]{4,}/g) || [];
  const result = new Set<string>();
  for (const m of matches) {
    if (!/\d/.test(m)) continue;
    const clean = m.replace(/[^A-Z0-9]/g, '');
    if (clean.length >= 6 && /\d/.test(clean) && !/^0+\d{1,2}$/.test(clean)) {
      result.add(clean);
    }
  }
  return Array.from(result);
}

export function correlateSiscomWithPatrimonio(
  siscomRecords: SiscomRecord[],
  assets: CorrelatedAsset[],
  manualLinks: Record<string, string> = {}
): {
  analysis: SiscomAnalysis;
  enrichedAssets: CorrelatedAsset[];
} {
  const assetByKey = new Map<string, CorrelatedAsset>();
  const assetFamilyByKey = new Map<string, { key: string; label: string }>();
  const serialToAssetKeys = new Map<string, string[]>();

  for (const asset of assets) {
    assetByKey.set(asset.inventoryKey, asset);
    const fam = classifyEquipmentFamily(asset.description);
    assetFamilyByKey.set(asset.inventoryKey, fam);

    for (const token of extractSerialTokensFromAsset(asset)) {
      const list = serialToAssetKeys.get(token);
      if (list) {
        if (!list.includes(asset.inventoryKey)) list.push(asset.inventoryKey);
      } else {
        serialToAssetKeys.set(token, [asset.inventoryKey]);
      }
    }
  }

  // Unique serial lookup: only serials pointing to exactly 1 asset in Patrimônio Oficial
  const uniqueSerialToAssetKey = new Map<string, string>();
  for (const [serial, keys] of serialToAssetKeys.entries()) {
    if (keys.length === 1) {
      uniqueSerialToAssetKey.set(serial, keys[0]);
    }
  }

  const links: SiscomLink[] = [];
  const linksByAssetKey: Record<string, SiscomLink[]> = {};
  const conflictLinks: SiscomLink[] = [];
  const byEstado: Record<string, number> = {};
  const byTipo: Record<string, number> = {};
  let permanenteCount = 0;
  let consumoCount = 0;
  let unifiedCount = 0;
  const unifiedAssetKeySet = new Set<string>();

  const attachToAsset = (key: string, link: SiscomLink) => {
    if (!linksByAssetKey[key]) linksByAssetKey[key] = [];
    if (!linksByAssetKey[key].some((l) => l.record.id === link.record.id)) {
      linksByAssetKey[key].push(link);
    }
  };

  for (const rec of siscomRecords) {
    const isPerm = stripAccents(rec.classificacao).toLowerCase() === 'permanente';
    if (isPerm) permanenteCount += 1;
    else consumoCount += 1;

    byEstado[rec.estado] = (byEstado[rec.estado] || 0) + 1;
    byTipo[rec.tipo] = (byTipo[rec.tipo] || 0) + 1;

    // 1. Manual override check
    const manualTarget = manualLinks[rec.id];
    if (manualTarget === '__unlinked__') {
      links.push({
        record: rec,
        matchedAssetKey: null,
        matchType: 'nao_vinculado',
        matchReason: 'Vínculo desfeito manualmente',
      });
      continue;
    }
    if (manualTarget && assetByKey.has(manualTarget)) {
      const link: SiscomLink = {
        record: rec,
        matchedAssetKey: manualTarget,
        matchType: 'manual',
        matchReason: 'Vinculado manualmente na conferência',
      };
      links.push(link);
      attachToAsset(manualTarget, link);
      unifiedCount += 1;
      unifiedAssetKeySet.add(manualTarget);
      continue;
    }

    // 2. Automatic high-certainty correlation
    const patAsset = rec.patrimonioKey ? assetByKey.get(rec.patrimonioKey) : undefined;
    const serAssetKey = rec.serialNormalized
      ? uniqueSerialToAssetKey.get(rec.serialNormalized)
      : undefined;
    const serAsset = serAssetKey ? assetByKey.get(serAssetKey) : undefined;

    if (patAsset && serAsset && patAsset.inventoryKey === serAsset.inventoryKey) {
      const link: SiscomLink = {
        record: rec,
        matchedAssetKey: patAsset.inventoryKey,
        matchType: 'certeza_patrimonio_serie',
        matchReason: `Nº Patrimônio ${patAsset.inventoryNumber} + Série ${rec.serialRaw} idênticos`,
      };
      links.push(link);
      attachToAsset(patAsset.inventoryKey, link);
      unifiedCount += 1;
      unifiedAssetKeySet.add(patAsset.inventoryKey);
    } else if (patAsset && serAsset && patAsset.inventoryKey !== serAsset.inventoryKey) {
      const link: SiscomLink = {
        record: rec,
        matchedAssetKey: serAsset.inventoryKey,
        conflictAssetKey: patAsset.inventoryKey,
        matchType: 'conflito',
        matchReason: `Conflito: Patrimônio ${patAsset.inventoryNumber} × Série pertence ao Nº ${serAsset.inventoryNumber}`,
        conflictNote: `O SISCOM lançou Patrimônio ${patAsset.inventoryNumber} (${patAsset.description.slice(0, 52)}), mas o Nº de Série "${rec.serialRaw}" pertence ao bem Nº ${serAsset.inventoryNumber} (${serAsset.description.slice(0, 52)}).`,
      };
      links.push(link);
      conflictLinks.push(link);
      attachToAsset(serAsset.inventoryKey, link);
      attachToAsset(patAsset.inventoryKey, link);
    } else if (patAsset) {
      const patFam = assetFamilyByKey.get(patAsset.inventoryKey)!;
      if (!areFamiliesCompatible(rec.familyKey, patFam.key)) {
        const link: SiscomLink = {
          record: rec,
          matchedAssetKey: null,
          conflictAssetKey: patAsset.inventoryKey,
          matchType: 'conflito',
          matchReason: `Conflito de categoria no Patrimônio ${patAsset.inventoryNumber}`,
          conflictNote: `SISCOM classifica como "${rec.material}" (${rec.familyLabel}), mas no Patrimônio Oficial o Nº ${patAsset.inventoryNumber} é "${patAsset.description.slice(0, 60)}" (${patFam.label}).`,
        };
        links.push(link);
        conflictLinks.push(link);
        attachToAsset(patAsset.inventoryKey, link);
      } else {
        const link: SiscomLink = {
          record: rec,
          matchedAssetKey: patAsset.inventoryKey,
          matchType: 'certeza_patrimonio',
          matchReason: `Nº Patrimônio ${patAsset.inventoryNumber} idêntico`,
        };
        links.push(link);
        attachToAsset(patAsset.inventoryKey, link);
        unifiedCount += 1;
        unifiedAssetKeySet.add(patAsset.inventoryKey);
      }
    } else if (serAsset) {
      const reason = rec.patrimonioKey
        ? `Nº de Série ${rec.serialRaw} idêntico (SISCOM digitou Patrimônio ${rec.patrimonioRaw})`
        : `Nº de Série ${rec.serialRaw} idêntico (sem Patrimônio no SISCOM)`;
      const link: SiscomLink = {
        record: rec,
        matchedAssetKey: serAsset.inventoryKey,
        matchType: 'certeza_serie',
        matchReason: reason,
      };
      links.push(link);
      attachToAsset(serAsset.inventoryKey, link);
      unifiedCount += 1;
      unifiedAssetKeySet.add(serAsset.inventoryKey);
    } else {
      links.push({
        record: rec,
        matchedAssetKey: null,
        matchType: 'nao_vinculado',
        matchReason: !isPerm
          ? 'Material de consumo (fora do arrolamento patrimonial)'
          : rec.patrimonioKey
            ? `Patrimônio ${rec.patrimonioRaw} não consta no Arrolamento do 10º GBM`
            : 'Sem Nº de Patrimônio ou Série para unificação segura',
      });
    }
  }

  // Enrich Patrimônio Oficial assets with certain SISCOM links (preserving 100% pure root rows)
  const enrichedAssets: CorrelatedAsset[] = assets.map((asset) => {
    const fam = assetFamilyByKey.get(asset.inventoryKey)!;
    const assetLinks = linksByAssetKey[asset.inventoryKey];
    return {
      ...asset,
      equipmentFamily: fam,
      siscomLinks: assetLinks && assetLinks.length > 0 ? assetLinks : undefined,
    };
  });

  // Build Side-by-Side Equipment Family Comparison (Root Patrimônio Oficial vs Root SISCOM Permanente)
  const familyMap = new Map<
    string,
    {
      familyKey: string;
      familyLabel: string;
      patrimonioAssets: CorrelatedAsset[];
      siscomPermanente: SiscomLink[];
      siscomConsumoCount: number;
    }
  >();

  const ensureFamily = (key: string, label: string) => {
    let entry = familyMap.get(key);
    if (!entry) {
      entry = {
        familyKey: key,
        familyLabel: label,
        patrimonioAssets: [],
        siscomPermanente: [],
        siscomConsumoCount: 0,
      };
      familyMap.set(key, entry);
    }
    return entry;
  };

  for (const asset of enrichedAssets) {
    const fam = asset.equipmentFamily || { key: 'outros', label: 'Outros Equipamentos e Bens' };
    ensureFamily(fam.key, fam.label).patrimonioAssets.push(asset);
  }

  for (const link of links) {
    const isPerm = stripAccents(link.record.classificacao).toLowerCase() === 'permanente';
    const entry = ensureFamily(link.record.familyKey, link.record.familyLabel);
    if (isPerm) {
      entry.siscomPermanente.push(link);
    } else {
      entry.siscomConsumoCount += 1;
    }
  }

  const families: EquipmentFamilyComparison[] = [];
  for (const entry of familyMap.values()) {
    // Skip families that ONLY have Consumo items (they belong in the Consumo root tab, not Permanente comparison)
    if (entry.patrimonioAssets.length === 0 && entry.siscomPermanente.length === 0) {
      continue;
    }

    const unifiedKeys = new Set<string>();
    let conflictCount = 0;
    let siscomUnmatchedCount = 0;
    const siscomByEstado: Record<string, number> = {};

    for (const l of entry.siscomPermanente) {
      siscomByEstado[l.record.estado] = (siscomByEstado[l.record.estado] || 0) + 1;
      if (l.matchType === 'conflito') {
        conflictCount += 1;
      } else if (l.matchedAssetKey) {
        unifiedKeys.add(l.matchedAssetKey);
      } else {
        siscomUnmatchedCount += 1;
      }
    }

    const patrimonioOnlyCount = entry.patrimonioAssets.filter(
      (a) =>
        !(a.siscomLinks || []).some(
          (l) => l.matchType !== 'conflito' && l.matchedAssetKey === a.inventoryKey
        )
    ).length;

    families.push({
      familyKey: entry.familyKey,
      familyLabel: entry.familyLabel,
      patrimonioAssets: entry.patrimonioAssets,
      siscomPermanente: entry.siscomPermanente,
      siscomConsumoCount: entry.siscomConsumoCount,
      unifiedAssetKeys: Array.from(unifiedKeys),
      conflictCount,
      patrimonioOnlyCount,
      siscomUnmatchedCount,
      siscomByEstado,
    });
  }

  // Sort: shared families (present on BOTH sides) first, ordered by total volume, then single-side families
  families.sort((a, b) => {
    const aShared = a.patrimonioAssets.length > 0 && a.siscomPermanente.length > 0 ? 1 : 0;
    const bShared = b.patrimonioAssets.length > 0 && b.siscomPermanente.length > 0 ? 1 : 0;
    if (aShared !== bShared) return bShared - aShared;
    if (a.familyKey === 'outros') return 1;
    if (b.familyKey === 'outros') return -1;
    const aTotal = a.patrimonioAssets.length + a.siscomPermanente.length;
    const bTotal = b.patrimonioAssets.length + b.siscomPermanente.length;
    return bTotal - aTotal;
  });

  const sharedFamiliesCount = families.filter(
    (f) => f.patrimonioAssets.length > 0 && f.siscomPermanente.length > 0
  ).length;

  return {
    analysis: {
      sourceName: SISCOM_BUILTIN_FILE.name,
      fileName: SISCOM_BUILTIN_FILE.fileName,
      totalRecords: siscomRecords.length,
      permanenteCount,
      consumoCount,
      links,
      linksByAssetKey,
      unifiedCount,
      unifiedUniqueAssetsCount: unifiedAssetKeySet.size,
      conflictLinks,
      families,
      sharedFamiliesCount,
      byEstado,
      byTipo,
    },
    enrichedAssets,
  };
}

export const SISCOM_ESTADO_LABELS: Record<string, string> = {
  operando: 'Operando',
  deposito: 'Depósito',
  acautelado: 'Acautelado',
  inoperante: 'Inoperante',
  imprestavel: 'Imprestável',
};

export function formatSiscomEstado(estado: string): string {
  return SISCOM_ESTADO_LABELS[estado.toLowerCase()] || estado || '—';
}

export function exportSiscomReconciliationXlsx(
  analysis: SiscomAnalysis,
  assets: CorrelatedAsset[]
): void {
  const assetByKey = new Map(assets.map((a) => [a.inventoryKey, a]));

  const summaryRows = analysis.families.map((f) => ({
    'Categoria / Família': f.familyLabel,
    'Patrimônio Oficial (Total)': f.patrimonioAssets.length,
    'SISCOM Permanente (Total)': f.siscomPermanente.length,
    'Unificados com Certeza': f.unifiedAssetKeys.length,
    'Conflitos': f.conflictCount,
    'Só no Patrimônio Oficial': f.patrimonioOnlyCount,
    'Só no SISCOM (Sem Vínculo)': f.siscomUnmatchedCount,
    'SISCOM Operando': f.siscomByEstado['operando'] || 0,
    'SISCOM Inoperante': f.siscomByEstado['inoperante'] || 0,
    'SISCOM Imprestável': f.siscomByEstado['imprestavel'] || 0,
    'SISCOM Depósito': f.siscomByEstado['deposito'] || 0,
    'SISCOM Acautelado': f.siscomByEstado['acautelado'] || 0,
  }));

  const detailRows = analysis.links.map((l) => {
    const matched = l.matchedAssetKey ? assetByKey.get(l.matchedAssetKey) : undefined;
    return {
      'Linha SISCOM': l.record.rowIndex,
      'Origem Raiz': `SISCOM · ${l.record.classificacao}`,
      'Vínculo': l.matchType,
      'Critério / Motivo': l.matchReason,
      'Conflito': l.conflictNote || '',
      'Patrimônio (SISCOM)': l.record.patrimonioRaw,
      'Série (SISCOM)': l.record.serialRaw,
      'Material (SISCOM)': l.record.material,
      'Categoria': l.record.familyLabel,
      'Tipo': l.record.tipo,
      'Subtipo': l.record.subtipo,
      'Marca': l.record.marca,
      'Modelo': l.record.modelo,
      'Estado (SISCOM)': formatSiscomEstado(l.record.estado),
      'Acautelado Para': l.record.acauteladoPara,
      'Unidade (SISCOM)': l.record.unidade,
      'Nº Invent. Unificado (Patrimônio Oficial)': matched?.inventoryNumber || '',
      'Localização (Patrimônio Oficial)': matched?.locationNormalized || '',
      'Descrição (Patrimônio Oficial)': matched?.description || '',
    };
  });

  const wb = XLSX.utils.book_new();
  const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
  const wsDetail = XLSX.utils.json_to_sheet(detailRows);
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Comparativo por Categoria');
  XLSX.utils.book_append_sheet(wb, wsDetail, 'SISCOM x Patrimonio');
  XLSX.writeFile(wb, `SISCOM_vs_Patrimonio_10GBM_${new Date().toISOString().slice(0, 10)}.xlsx`);
}
