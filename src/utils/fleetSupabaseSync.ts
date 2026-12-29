import { isSupabaseConfigured, supabase } from '../supabase';
import type { FleetVehicle, FleetVehicleOverride } from '../types/inventory';
import { SUPABASE_WORKSPACE_ID } from './supabaseSync';

const FLEET_CHUNK_TAG = 'fleet_vehicles_store_v1';
const FLEET_OVERRIDES_TAG = 'fleet_overrides_store_v1';
const CHUNK_SIZE = 350;

export interface FleetTableStatus {
  configured: boolean;
  ready: boolean;
  storageMode: 'dedicated_table' | 'supabase_store' | 'none';
  errorMessage: string | null;
}

function isMissingTableErr(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = (error.code || '').toUpperCase();
  const msg = (error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('could not find the table') ||
    msg.includes('schema cache') ||
    msg.includes('does not exist')
  );
}

/**
 * Checks whether the Supabase backend can immediately persist fleet vehicles.
 * - Prefers dedicated `public.fleet_vehicles` table when present.
 * - Automatically falls back to chunked storage in existing `public.platform_backups`
 *   so the user NEVER has to run manual SQL just to upload and save vehicles in Supabase.
 */
export async function checkFleetTableReady(): Promise<FleetTableStatus> {
  if (!isSupabaseConfigured || !supabase) {
    return {
      configured: false,
      ready: false,
      storageMode: 'none',
      errorMessage: 'Supabase não configurado nas variáveis de ambiente.',
    };
  }

  const dedicatedRes = await supabase
    .from('fleet_vehicles')
    .select('vehicle_id')
    .eq('workspace_id', SUPABASE_WORKSPACE_ID)
    .limit(1);

  if (!dedicatedRes.error) {
    return {
      configured: true,
      ready: true,
      storageMode: 'dedicated_table',
      errorMessage: null,
    };
  }

  if (isMissingTableErr(dedicatedRes.error)) {
    const storeRes = await supabase
      .from('platform_backups')
      .select('id')
      .eq('workspace_id', SUPABASE_WORKSPACE_ID)
      .limit(1);

    if (!storeRes.error) {
      return {
        configured: true,
        ready: true,
        storageMode: 'supabase_store',
        errorMessage: null,
      };
    }

    return {
      configured: true,
      ready: false,
      storageMode: 'none',
      errorMessage: storeRes.error.message || 'Erro ao conectar ao Supabase.',
    };
  }

  return {
    configured: true,
    ready: false,
    storageMode: 'none',
    errorMessage: dedicatedRes.error.message || 'Erro ao conectar ao Supabase.',
  };
}

async function fetchFromDedicatedTable(): Promise<FleetVehicle[]> {
  if (!supabase) return [];
  const all: FleetVehicle[] = [];
  const PAGE_SIZE = 1000;
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from('fleet_vehicles')
      .select(
        'vehicle_id, viatura, viatura_key, tipo, lotacao, carga, area, ua_lotacao, ua_carga, ano, marca, modelo, serie, renavam, placa, chassi, odometro, odometro_num, situacao, unidade_operacional, situacao_operacional, rastreada, ult_inoperancia, ult_posicao, ult_despacho, updated_at'
      )
      .eq('workspace_id', SUPABASE_WORKSPACE_ID)
      .order('viatura', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) throw new Error(error.message);
    const batch = data || [];

    for (const row of batch) {
      all.push({
        id: String(row.vehicle_id || ''),
        viatura: String(row.viatura || ''),
        viaturaKey: String(row.viatura_key || ''),
        tipo: String(row.tipo || ''),
        lotacao: String(row.lotacao || ''),
        carga: String(row.carga || ''),
        area: String(row.area || ''),
        uaLotacao: String(row.ua_lotacao || ''),
        uaCarga: String(row.ua_carga || ''),
        ano: String(row.ano || ''),
        marca: String(row.marca || ''),
        modelo: String(row.modelo || ''),
        serie: String(row.serie || ''),
        renavam: String(row.renavam || ''),
        placa: String(row.placa || ''),
        chassi: String(row.chassi || ''),
        odometro: String(row.odometro || ''),
        odometroNum:
          row.odometro_num !== null && row.odometro_num !== undefined
            ? Number(row.odometro_num)
            : null,
        situacao: String(row.situacao || ''),
        unidadeOperacional: String(row.unidade_operacional || ''),
        situacaoOperacional: String(row.situacao_operacional || ''),
        rastreada: String(row.rastreada || ''),
        ultInoperancia: String(row.ult_inoperancia || ''),
        ultPosicao: String(row.ult_posicao || ''),
        ultDespacho: String(row.ult_despacho || ''),
        updatedAt: typeof row.updated_at === 'string' ? row.updated_at : undefined,
      });
    }

    if (batch.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  return all;
}

async function fetchFromSupabaseStore(): Promise<FleetVehicle[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('platform_backups')
    .select('id, overrides_count, notes, created_at')
    .eq('workspace_id', SUPABASE_WORKSPACE_ID)
    .eq('exported_by', FLEET_CHUNK_TAG)
    .order('overrides_count', { ascending: true })
    .limit(200);

  if (error) throw new Error(error.message);
  const all: FleetVehicle[] = [];
  for (const row of data || []) {
    if (typeof row.notes !== 'string' || !row.notes) continue;
    try {
      const parsed = JSON.parse(row.notes) as FleetVehicle[];
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item.id === 'string') {
            all.push(item);
          }
        }
      }
    } catch {
      // ignore malformed chunk
    }
  }
  return all;
}

export async function fetchAllFleetVehiclesFromSupabase(
  storageMode?: 'dedicated_table' | 'supabase_store' | 'none'
): Promise<FleetVehicle[]> {
  if (!supabase) return [];
  const mode = storageMode ?? (await checkFleetTableReady()).storageMode;
  if (mode === 'dedicated_table') {
    const dedicated = await fetchFromDedicatedTable();
    if (dedicated.length > 0) return dedicated;
    // Also check store in case data was written prior to dedicated table creation
    return fetchFromSupabaseStore();
  }
  if (mode === 'supabase_store') {
    return fetchFromSupabaseStore();
  }
  return [];
}

async function saveToDedicatedTable(
  vehicles: FleetVehicle[],
  updatedBy: string,
  onProgress?: (stage: string) => void
): Promise<number> {
  if (!supabase) throw new Error('Supabase não configurado.');

  const rows = vehicles.map((v) => ({
    workspace_id: SUPABASE_WORKSPACE_ID,
    vehicle_id: v.id.slice(0, 128),
    viatura: v.viatura || '',
    viatura_key: v.viaturaKey || '',
    tipo: v.tipo || '',
    lotacao: v.lotacao || '',
    carga: v.carga || '',
    area: v.area || '',
    ua_lotacao: v.uaLotacao || '',
    ua_carga: v.uaCarga || '',
    ano: v.ano || '',
    marca: v.marca || '',
    modelo: v.modelo || '',
    serie: v.serie || '',
    renavam: v.renavam || '',
    placa: v.placa || '',
    chassi: v.chassi || '',
    odometro: v.odometro || '',
    odometro_num: v.odometroNum !== null && Number.isFinite(v.odometroNum) ? v.odometroNum : null,
    situacao: v.situacao || '',
    unidade_operacional: v.unidadeOperacional || '',
    situacao_operacional: v.situacaoOperacional || '',
    rastreada: v.rastreada || '',
    ult_inoperancia: v.ultInoperancia || '',
    ult_posicao: v.ultPosicao || '',
    ult_despacho: v.ultDespacho || '',
    updated_by: updatedBy.slice(0, 128),
  }));

  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    const end = Math.min(i + CHUNK_SIZE, rows.length);
    onProgress?.(
      `Gravando viaturas no Supabase (${end.toLocaleString('pt-BR')} / ${rows.length.toLocaleString('pt-BR')})...`
    );
    const { error } = await supabase
      .from('fleet_vehicles')
      .upsert(rows.slice(i, end), { onConflict: 'workspace_id,vehicle_id' });
    if (error) throw new Error(error.message);
  }

  // Clean up old rows removed from the new CSV
  const keepSet = new Set(rows.map((r) => r.vehicle_id));
  const existingIds: string[] = [];
  let from = 0;
  while (true) {
    const { data, error } = await supabase
      .from('fleet_vehicles')
      .select('vehicle_id')
      .eq('workspace_id', SUPABASE_WORKSPACE_ID)
      .range(from, from + 999);
    if (error) break;
    const batch = data || [];
    for (const r of batch) {
      const id = String(r.vehicle_id || '');
      if (id && !keepSet.has(id)) existingIds.push(id);
    }
    if (batch.length < 1000) break;
    from += 1000;
  }

  for (let i = 0; i < existingIds.length; i += 200) {
    await supabase
      .from('fleet_vehicles')
      .delete()
      .eq('workspace_id', SUPABASE_WORKSPACE_ID)
      .in('vehicle_id', existingIds.slice(i, i + 200));
  }

  return rows.length;
}

async function saveToSupabaseStore(
  vehicles: FleetVehicle[],
  onProgress?: (stage: string) => void
): Promise<number> {
  if (!supabase) throw new Error('Supabase não configurado.');

  // Capture old chunk IDs so we only delete them AFTER all new chunks succeed (zero data loss)
  const { data: oldChunks } = await supabase
    .from('platform_backups')
    .select('id')
    .eq('workspace_id', SUPABASE_WORKSPACE_ID)
    .eq('exported_by', FLEET_CHUNK_TAG);
  const oldIds = (oldChunks || []).map((r) => String(r.id)).filter(Boolean);

  const totalChunks = Math.max(1, Math.ceil(vehicles.length / CHUNK_SIZE));
  for (let chunkIdx = 0; chunkIdx < totalChunks; chunkIdx++) {
    const start = chunkIdx * CHUNK_SIZE;
    const end = Math.min(start + CHUNK_SIZE, vehicles.length);
    const slice = vehicles.slice(start, end);
    onProgress?.(
      `Gravando viaturas no Supabase (${end.toLocaleString('pt-BR')} / ${vehicles.length.toLocaleString('pt-BR')})...`
    );
    const { error } = await supabase.from('platform_backups').insert({
      workspace_id: SUPABASE_WORKSPACE_ID,
      exported_by: FLEET_CHUNK_TAG,
      assets_count: totalChunks,
      overrides_count: chunkIdx,
      siscom_records_count: vehicles.length,
      siscom_links_count: slice.length,
      color_rules_count: 0,
      notes: JSON.stringify(slice),
    });
    if (error) throw new Error(error.message);
  }

  if (oldIds.length > 0) {
    await supabase
      .from('platform_backups')
      .delete()
      .eq('workspace_id', SUPABASE_WORKSPACE_ID)
      .in('id', oldIds);
  }

  return vehicles.length;
}

export async function replaceFleetVehiclesInSupabase(
  vehicles: FleetVehicle[],
  updatedBy = '10gbm-web',
  onProgress?: (stage: string) => void
): Promise<number> {
  if (!supabase) {
    throw new Error('Supabase não configurado.');
  }

  const status = await checkFleetTableReady();
  if (!status.ready) {
    throw new Error(status.errorMessage || 'Supabase indisponível.');
  }

  if (status.storageMode === 'dedicated_table') {
    return saveToDedicatedTable(vehicles, updatedBy, onProgress);
  }
  return saveToSupabaseStore(vehicles, onProgress);
}

export async function fetchFleetOverridesFromSupabase(): Promise<
  Record<string, FleetVehicleOverride>
> {
  if (!isSupabaseConfigured || !supabase) return {};
  const { data, error } = await supabase
    .from('platform_backups')
    .select('id, notes, created_at')
    .eq('workspace_id', SUPABASE_WORKSPACE_ID)
    .eq('exported_by', FLEET_OVERRIDES_TAG)
    .order('created_at', { ascending: false })
    .limit(1);

  if (error) throw new Error(error.message);
  const row = data?.[0];
  if (!row || typeof row.notes !== 'string' || !row.notes) return {};
  try {
    const parsed = JSON.parse(row.notes) as Record<string, FleetVehicleOverride>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export async function saveFleetOverridesToSupabase(
  overrides: Record<string, FleetVehicleOverride>
): Promise<void> {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Supabase não configurado.');
  }

  // Capture old override rows so we only clean them up AFTER the new row succeeds
  const { data: oldRows } = await supabase
    .from('platform_backups')
    .select('id')
    .eq('workspace_id', SUPABASE_WORKSPACE_ID)
    .eq('exported_by', FLEET_OVERRIDES_TAG);
  const oldIds = (oldRows || []).map((r) => String(r.id)).filter(Boolean);

  const count = Object.keys(overrides).length;
  const { error } = await supabase.from('platform_backups').insert({
    workspace_id: SUPABASE_WORKSPACE_ID,
    exported_by: FLEET_OVERRIDES_TAG,
    assets_count: 0,
    overrides_count: count,
    siscom_records_count: 0,
    siscom_links_count: 0,
    color_rules_count: 0,
    notes: JSON.stringify(overrides),
  });
  if (error) throw new Error(error.message);

  if (oldIds.length > 0) {
    await supabase
      .from('platform_backups')
      .delete()
      .eq('workspace_id', SUPABASE_WORKSPACE_ID)
      .in('id', oldIds);
  }
}

export function subscribeFleetRealtime(
  storageMode: 'dedicated_table' | 'supabase_store' | 'none',
  onChange: () => void
): () => void {
  if (!supabase || storageMode !== 'dedicated_table') return () => {};
  const channel = supabase
    .channel('fleet-vehicles-10gbm-realtime')
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'fleet_vehicles',
        filter: `workspace_id=eq.${SUPABASE_WORKSPACE_ID}`,
      },
      onChange
    )
    .subscribe();

  return () => {
    void supabase?.removeChannel(channel);
  };
}
