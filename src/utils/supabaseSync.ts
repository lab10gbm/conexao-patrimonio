import { isSupabaseConfigured, supabase } from '../supabase';
import type {
  AssetManualOverride,
  CellColorRule,
  CorrelatedAsset,
  SiscomRecord,
} from '../types/inventory';

export const SUPABASE_WORKSPACE_ID = '10gbm';

const HEX_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;
const VALID_COLOR_CATEGORIES = new Set<CellColorRule['category']>([
  'conferencia',
  'alerta',
  'baixa',
  'cautela',
  'status',
  'custom',
]);

function sanitizeStr(value: string | undefined | null, maxLen: number): string {
  return (value ?? '').trim().slice(0, maxLen);
}

function normalizeHex(value: string | undefined | null): string {
  const cleaned = (value ?? '').trim().toUpperCase();
  return HEX_COLOR_PATTERN.test(cleaned) ? cleaned : '';
}

export interface SupabaseWorkspaceSnapshot {
  overrides: Record<string, AssetManualOverride>;
  colorRules: CellColorRule[] | null;
  siscomLinks: Record<string, string>;
  disabledBuiltinIds: string[];
  hiddenColumnIds: string[];
}

export interface SupabaseConnectionStatus {
  configured: boolean;
  ready: boolean;
  catalogTablesReady: boolean;
  missingSchema: boolean;
  missingTables: string[];
  errorMessage: string | null;
}

const OPERATIONAL_TABLES = [
  { name: 'asset_overrides', column: 'inventory_key' },
  { name: 'color_rules', column: 'rule_id' },
  { name: 'siscom_manual_links', column: 'siscom_id' },
  { name: 'workspace_preferences', column: 'workspace_id' },
] as const;

const CATALOG_TABLES = [
  { name: 'patrimonio_assets', column: 'inventory_key' },
  { name: 'siscom_records', column: 'siscom_id' },
  { name: 'platform_backups', column: 'id' },
] as const;

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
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

export function formatSupabaseErrorMessage(error: { code?: string; message?: string }): string {
  if (isMissingTableError(error)) {
    return 'As tabelas ainda não foram criadas no Supabase (ou o schema cache não recarregou). Copie o SQL do passo 2, execute no SQL Editor do Supabase (Run) e clique em "Testar conexão e tabelas".';
  }
  return error.message || 'Erro desconhecido ao comunicar com o Supabase.';
}

export async function checkSupabaseConnection(): Promise<SupabaseConnectionStatus> {
  if (!isSupabaseConfigured || !supabase) {
    return {
      configured: false,
      ready: false,
      catalogTablesReady: false,
      missingSchema: false,
      missingTables: [],
      errorMessage:
        'Configure VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY (ou NEXT_PUBLIC_SUPABASE_*) em Settings -> Secrets.',
    };
  }

  // IMPORTANT: Never use `head: true` here — @supabase/postgrest-js converts HTTP 404
  // with an empty HEAD body into status 204 (error = null), which falsely reports missing tables as ready.
  const allTables = [...OPERATIONAL_TABLES, ...CATALOG_TABLES];
  const results = await Promise.all(
    allTables.map(async (tbl) => {
      const res = await supabase!
        .from(tbl.name)
        .select(tbl.column)
        .eq('workspace_id', SUPABASE_WORKSPACE_ID)
        .limit(1);
      return { name: tbl.name, error: res.error };
    })
  );

  const missingTables: string[] = [];
  let fatalError: string | null = null;

  for (const r of results) {
    if (!r.error) continue;
    if (isMissingTableError(r.error)) {
      missingTables.push(r.name);
    } else if (!fatalError) {
      fatalError = r.error.message || `Erro ao acessar tabela ${r.name}.`;
    }
  }

  if (fatalError && missingTables.length === 0) {
    return {
      configured: true,
      ready: false,
      catalogTablesReady: false,
      missingSchema: false,
      missingTables: [],
      errorMessage: fatalError,
    };
  }

  const missingOp = OPERATIONAL_TABLES.some((t) => missingTables.includes(t.name));
  const missingCatalog = CATALOG_TABLES.some((t) => missingTables.includes(t.name));
  const ready = !missingOp && !fatalError;
  const catalogTablesReady = !missingCatalog && ready;

  let errorMessage: string | null = null;
  if (missingTables.length === allTables.length) {
    errorMessage =
      'Conectado ao Supabase, mas nenhuma das 7 tabelas existe ainda. Copie o SQL abaixo, execute no SQL Editor do Supabase (botão Run) e depois clique em "Testar conexão e tabelas".';
  } else if (missingTables.length > 0) {
    errorMessage = `Conectado ao Supabase, mas faltam ${missingTables.length} tabela(s): ${missingTables.join(', ')}. Execute o SQL abaixo no SQL Editor do Supabase e clique em "Testar conexão e tabelas".`;
  } else if (fatalError) {
    errorMessage = fatalError;
  }

  return {
    configured: true,
    ready,
    catalogTablesReady,
    missingSchema: missingTables.length > 0,
    missingTables,
    errorMessage,
  };
}

export async function fetchAllFromSupabase(): Promise<SupabaseWorkspaceSnapshot | null> {
  if (!supabase) return null;

  const [overridesRes, colorsRes, siscomRes, prefsRes] = await Promise.all([
    supabase
      .from('asset_overrides')
      .select(
        'inventory_key, location, aapat_sei, observations, cell_color_hex, is_missing, is_write_off_process, is_inoperative, checked_at, updated_at'
      )
      .eq('workspace_id', SUPABASE_WORKSPACE_ID)
      .limit(2000),
    supabase
      .from('color_rules')
      .select('rule_id, hex, name, description, category, sort_order')
      .eq('workspace_id', SUPABASE_WORKSPACE_ID)
      .order('sort_order', { ascending: true })
      .limit(100),
    supabase
      .from('siscom_manual_links')
      .select('siscom_id, inventory_key')
      .eq('workspace_id', SUPABASE_WORKSPACE_ID)
      .limit(2000),
    supabase
      .from('workspace_preferences')
      .select('disabled_builtin_ids, hidden_column_ids')
      .eq('workspace_id', SUPABASE_WORKSPACE_ID)
      .maybeSingle(),
  ]);

  if (overridesRes.error) throw new Error(overridesRes.error.message);
  if (colorsRes.error) throw new Error(colorsRes.error.message);
  if (siscomRes.error) throw new Error(siscomRes.error.message);
  if (prefsRes.error) throw new Error(prefsRes.error.message);

  const overrides: Record<string, AssetManualOverride> = {};
  for (const row of overridesRes.data || []) {
    const key = typeof row.inventory_key === 'string' ? row.inventory_key : '';
    if (!key) continue;
    const item: AssetManualOverride = {
      updatedAt: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
    };
    if (typeof row.location === 'string') item.location = row.location;
    if (typeof row.aapat_sei === 'string') item.aapatSei = row.aapat_sei;
    if (typeof row.observations === 'string') item.observations = row.observations;
    if (row.cell_color_hex !== null && row.cell_color_hex !== undefined) {
      item.cellColorHex = row.cell_color_hex ? String(row.cell_color_hex) : null;
    }
    if (typeof row.is_missing === 'boolean') item.isMissing = row.is_missing;
    if (typeof row.is_write_off_process === 'boolean') {
      item.isWriteOffProcess = row.is_write_off_process;
    }
    if (typeof row.is_inoperative === 'boolean') item.isInoperative = row.is_inoperative;
    if (typeof row.checked_at === 'string' && row.checked_at) item.checkedAt = row.checked_at;
    overrides[key] = item;
  }

  let colorRules: CellColorRule[] | null = null;
  if (colorsRes.data && colorsRes.data.length > 0) {
    colorRules = colorsRes.data
      .map((row) => {
        const hex = normalizeHex(row.hex);
        if (!hex || typeof row.name !== 'string') return null;
        const category = VALID_COLOR_CATEGORIES.has(row.category) ? row.category : 'custom';
        return {
          id: String(row.rule_id),
          hex,
          name: row.name,
          description: typeof row.description === 'string' ? row.description : '',
          category,
        } satisfies CellColorRule;
      })
      .filter((x): x is CellColorRule => x !== null);
  }

  const siscomLinks: Record<string, string> = {};
  for (const row of siscomRes.data || []) {
    if (typeof row.siscom_id === 'string' && typeof row.inventory_key === 'string') {
      siscomLinks[row.siscom_id] = row.inventory_key;
    }
  }

  const disabledBuiltinIds = Array.isArray(prefsRes.data?.disabled_builtin_ids)
    ? prefsRes.data.disabled_builtin_ids.filter((x: unknown): x is string => typeof x === 'string')
    : [];
  const hiddenColumnIds = Array.isArray(prefsRes.data?.hidden_column_ids)
    ? prefsRes.data.hidden_column_ids.filter((x: unknown): x is string => typeof x === 'string')
    : [];

  return {
    overrides,
    colorRules,
    siscomLinks,
    disabledBuiltinIds,
    hiddenColumnIds,
  };
}

export function subscribeSupabaseRealtime(onChange: () => void): () => void {
  if (!supabase) return () => {};
  const channel = supabase
    .channel('patrimonio-10gbm-realtime')
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'asset_overrides',
        filter: `workspace_id=eq.${SUPABASE_WORKSPACE_ID}`,
      },
      onChange
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'color_rules',
        filter: `workspace_id=eq.${SUPABASE_WORKSPACE_ID}`,
      },
      onChange
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'siscom_manual_links',
        filter: `workspace_id=eq.${SUPABASE_WORKSPACE_ID}`,
      },
      onChange
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'workspace_preferences',
        filter: `workspace_id=eq.${SUPABASE_WORKSPACE_ID}`,
      },
      onChange
    )
    .subscribe();

  return () => {
    void supabase?.removeChannel(channel);
  };
}

export async function saveAssetOverrideToSupabase(
  inventoryKey: string,
  override: AssetManualOverride | null,
  updatedBy?: string | null
): Promise<void> {
  if (!supabase) return;
  const safeKey = sanitizeStr(inventoryKey, 64);
  if (!safeKey) return;

  if (override === null) {
    const { error } = await supabase
      .from('asset_overrides')
      .delete()
      .eq('workspace_id', SUPABASE_WORKSPACE_ID)
      .eq('inventory_key', safeKey);
    if (error) throw new Error(error.message);
    return;
  }

  const row: Record<string, unknown> = {
    workspace_id: SUPABASE_WORKSPACE_ID,
    inventory_key: safeKey,
    updated_by: sanitizeStr(updatedBy, 128) || null,
  };
  if (override.location !== undefined) row.location = sanitizeStr(override.location, 200);
  if (override.aapatSei !== undefined) row.aapat_sei = sanitizeStr(override.aapatSei, 250);
  if (override.observations !== undefined) {
    row.observations = sanitizeStr(override.observations, 2000);
  }
  if (override.cellColorHex !== undefined) {
    row.cell_color_hex = normalizeHex(override.cellColorHex);
  }
  if (override.isMissing !== undefined) row.is_missing = Boolean(override.isMissing);
  if (override.isWriteOffProcess !== undefined) {
    row.is_write_off_process = Boolean(override.isWriteOffProcess);
  }
  if (override.isInoperative !== undefined) row.is_inoperative = Boolean(override.isInoperative);
  if (override.checkedAt !== undefined) {
    row.checked_at = override.checkedAt ? sanitizeStr(override.checkedAt, 40) : null;
  }

  const { error } = await supabase
    .from('asset_overrides')
    .upsert(row, { onConflict: 'workspace_id,inventory_key' });
  if (error) throw new Error(error.message);
}

export async function batchApplyColorToSupabase(
  inventoryKeys: string[],
  hex: string | null,
  existingOverrides: Record<string, AssetManualOverride>,
  updatedBy?: string | null
): Promise<void> {
  if (!supabase) return;
  const normalizedHex = normalizeHex(hex);
  const safeActor = sanitizeStr(updatedBy, 128) || null;
  const uniqueKeys = Array.from(
    new Set(inventoryKeys.map((k) => sanitizeStr(k, 64)).filter(Boolean))
  );
  if (uniqueKeys.length === 0) return;

  const rows = uniqueKeys.map((key) => {
    const existing = existingOverrides[key];
    const row: Record<string, unknown> = {
      workspace_id: SUPABASE_WORKSPACE_ID,
      inventory_key: key,
      cell_color_hex: normalizedHex,
      updated_by: safeActor,
    };
    // Preserve any existing override fields when upserting
    if (existing?.location !== undefined) row.location = sanitizeStr(existing.location, 200);
    if (existing?.aapatSei !== undefined) row.aapat_sei = sanitizeStr(existing.aapatSei, 250);
    if (existing?.observations !== undefined) {
      row.observations = sanitizeStr(existing.observations, 2000);
    }
    if (existing?.isMissing !== undefined) row.is_missing = Boolean(existing.isMissing);
    if (existing?.isWriteOffProcess !== undefined) {
      row.is_write_off_process = Boolean(existing.isWriteOffProcess);
    }
    if (existing?.isInoperative !== undefined) row.is_inoperative = Boolean(existing.isInoperative);
    if (existing?.checkedAt) row.checked_at = sanitizeStr(existing.checkedAt, 40);
    return row;
  });

  const CHUNK_SIZE = 250;
  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    const { error } = await supabase
      .from('asset_overrides')
      .upsert(rows.slice(i, i + CHUNK_SIZE), { onConflict: 'workspace_id,inventory_key' });
    if (error) throw new Error(error.message);
  }
}

export async function saveColorRulesToSupabase(
  nextRules: CellColorRule[],
  updatedBy?: string | null
): Promise<void> {
  if (!supabase) return;
  const safeActor = sanitizeStr(updatedBy, 128) || null;

  const validRows = nextRules
    .slice(0, 100)
    .map((rule, index) => {
      const hex = normalizeHex(rule.hex);
      const name = sanitizeStr(rule.name, 120);
      const ruleId = sanitizeStr(rule.id || `color-${index}`, 64);
      if (!hex || !name || !ruleId) return null;
      return {
        workspace_id: SUPABASE_WORKSPACE_ID,
        rule_id: ruleId,
        hex,
        name,
        description: sanitizeStr(rule.description, 500),
        category: VALID_COLOR_CATEGORIES.has(rule.category) ? rule.category : 'custom',
        sort_order: Math.max(0, Math.min(1000, Math.floor(index))),
        updated_by: safeActor,
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  if (validRows.length > 0) {
    const { error } = await supabase
      .from('color_rules')
      .upsert(validRows, { onConflict: 'workspace_id,rule_id' });
    if (error) throw new Error(error.message);
  }

  // Delete rules removed by the user
  const { data: existingRows, error: listErr } = await supabase
    .from('color_rules')
    .select('rule_id')
    .eq('workspace_id', SUPABASE_WORKSPACE_ID);
  if (listErr) throw new Error(listErr.message);

  const keepIds = new Set(validRows.map((r) => r.rule_id));
  const toDelete = (existingRows || [])
    .map((r) => String(r.rule_id))
    .filter((id) => !keepIds.has(id));

  if (toDelete.length > 0) {
    const { error: delErr } = await supabase
      .from('color_rules')
      .delete()
      .eq('workspace_id', SUPABASE_WORKSPACE_ID)
      .in('rule_id', toDelete);
    if (delErr) throw new Error(delErr.message);
  }
}

export async function saveSiscomLinkToSupabase(
  siscomId: string,
  inventoryKey: string | null,
  updatedBy?: string | null
): Promise<void> {
  if (!supabase) return;
  const safeSiscomId = sanitizeStr(siscomId, 128);
  if (!safeSiscomId) return;

  if (inventoryKey === null) {
    const { error } = await supabase
      .from('siscom_manual_links')
      .delete()
      .eq('workspace_id', SUPABASE_WORKSPACE_ID)
      .eq('siscom_id', safeSiscomId);
    if (error) throw new Error(error.message);
    return;
  }

  const safeInvKey = sanitizeStr(inventoryKey, 64);
  if (!safeInvKey) return;

  const { error } = await supabase.from('siscom_manual_links').upsert(
    {
      workspace_id: SUPABASE_WORKSPACE_ID,
      siscom_id: safeSiscomId,
      inventory_key: safeInvKey,
      updated_by: sanitizeStr(updatedBy, 128) || null,
    },
    { onConflict: 'workspace_id,siscom_id' }
  );
  if (error) throw new Error(error.message);
}

export async function savePreferencesToSupabase(
  disabledBuiltinIds: string[],
  hiddenColumnIds: string[],
  updatedBy?: string | null
): Promise<void> {
  if (!supabase) return;
  const cleanBuiltin = Array.from(
    new Set(disabledBuiltinIds.map((s) => sanitizeStr(s, 80)).filter(Boolean))
  ).slice(0, 20);
  const cleanHidden = Array.from(
    new Set(hiddenColumnIds.map((s) => sanitizeStr(s, 120)).filter(Boolean))
  ).slice(0, 50);

  const { error } = await supabase.from('workspace_preferences').upsert(
    {
      workspace_id: SUPABASE_WORKSPACE_ID,
      disabled_builtin_ids: cleanBuiltin,
      hidden_column_ids: cleanHidden,
      updated_by: sanitizeStr(updatedBy, 128) || null,
    },
    { onConflict: 'workspace_id' }
  );
  if (error) throw new Error(error.message);
}

/**
 * Bulk-copies all current workspace records (from Firebase/memory) into Supabase
 * using safe upserts so migration can be run repeatedly without creating duplicates.
 */
export async function syncAllRecordsToSupabase(params: {
  overrides: Record<string, AssetManualOverride>;
  colorRules: CellColorRule[];
  siscomLinks: Record<string, string>;
  disabledBuiltinIds: string[];
  hiddenColumnIds: string[];
  updatedBy?: string | null;
}): Promise<{ overridesCount: number; colorRulesCount: number; siscomLinksCount: number }> {
  if (!supabase) {
    throw new Error('Supabase não está configurado nas variáveis de ambiente.');
  }
  const safeActor = sanitizeStr(params.updatedBy, 128) || null;

  // 1. Upsert all asset overrides in chunks
  const overrideRows = Object.entries(params.overrides)
    .map(([key, ov]) => {
      const safeKey = sanitizeStr(key, 64);
      if (!safeKey) return null;
      const row: Record<string, unknown> = {
        workspace_id: SUPABASE_WORKSPACE_ID,
        inventory_key: safeKey,
        updated_by: safeActor,
      };
      if (ov.location !== undefined) row.location = sanitizeStr(ov.location, 200);
      if (ov.aapatSei !== undefined) row.aapat_sei = sanitizeStr(ov.aapatSei, 250);
      if (ov.observations !== undefined) row.observations = sanitizeStr(ov.observations, 2000);
      if (ov.cellColorHex !== undefined) row.cell_color_hex = normalizeHex(ov.cellColorHex);
      if (ov.isMissing !== undefined) row.is_missing = Boolean(ov.isMissing);
      if (ov.isWriteOffProcess !== undefined) {
        row.is_write_off_process = Boolean(ov.isWriteOffProcess);
      }
      if (ov.isInoperative !== undefined) row.is_inoperative = Boolean(ov.isInoperative);
      if (ov.checkedAt) row.checked_at = sanitizeStr(ov.checkedAt, 40);
      return row;
    })
    .filter((r): r is Record<string, unknown> => r !== null);

  for (let i = 0; i < overrideRows.length; i += 250) {
    const { error } = await supabase
      .from('asset_overrides')
      .upsert(overrideRows.slice(i, i + 250), { onConflict: 'workspace_id,inventory_key' });
    if (error) throw new Error(formatSupabaseErrorMessage(error));
  }

  // 2. Sync color rules
  if (params.colorRules.length > 0) {
    await saveColorRulesToSupabase(params.colorRules, safeActor);
  }

  // 3. Upsert SISCOM links in chunks
  const linkRows = Object.entries(params.siscomLinks)
    .map(([siscomId, inventoryKey]) => {
      const sid = sanitizeStr(siscomId, 128);
      const ik = sanitizeStr(inventoryKey, 64);
      if (!sid || !ik) return null;
      return {
        workspace_id: SUPABASE_WORKSPACE_ID,
        siscom_id: sid,
        inventory_key: ik,
        updated_by: safeActor,
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  for (let i = 0; i < linkRows.length; i += 250) {
    const { error } = await supabase
      .from('siscom_manual_links')
      .upsert(linkRows.slice(i, i + 250), { onConflict: 'workspace_id,siscom_id' });
    if (error) throw new Error(formatSupabaseErrorMessage(error));
  }

  // 4. Upsert preferences
  await savePreferencesToSupabase(params.disabledBuiltinIds, params.hiddenColumnIds, safeActor);

  return {
    overridesCount: overrideRows.length,
    colorRulesCount: params.colorRules.length,
    siscomLinksCount: linkRows.length,
  };
}

export interface FullSupabaseUploadResult {
  assetsCount: number;
  overridesCount: number;
  siscomRecordsCount: number;
  siscomLinksCount: number;
  colorRulesCount: number;
}

/**
 * Uploads ABSOLUTELY EVERYTHING on the platform to Supabase:
 * - Operational tables (asset_overrides, color_rules, siscom_manual_links, workspace_preferences)
 * - Full consolidated Patrimônio Oficial catalog (patrimonio_assets)
 * - Full SISCOM stock catalog (siscom_records)
 * - Snapshot log entry in platform_backups
 */
export async function uploadEverythingToSupabase(
  params: {
    assets: CorrelatedAsset[];
    overrides: Record<string, AssetManualOverride>;
    colorRules: CellColorRule[];
    siscomRecords: SiscomRecord[];
    siscomLinks: Record<string, string>;
    disabledBuiltinIds: string[];
    hiddenColumnIds: string[];
    updatedBy?: string | null;
  },
  onProgress?: (stage: string) => void
): Promise<FullSupabaseUploadResult> {
  if (!supabase) {
    throw new Error('Supabase não está configurado nas variáveis de ambiente.');
  }
  const safeActor = sanitizeStr(params.updatedBy, 128) || null;

  onProgress?.('Enviando alterações manuais, cores, vínculos e preferências...');
  const opResult = await syncAllRecordsToSupabase({
    overrides: params.overrides,
    colorRules: params.colorRules,
    siscomLinks: params.siscomLinks,
    disabledBuiltinIds: params.disabledBuiltinIds,
    hiddenColumnIds: params.hiddenColumnIds,
    updatedBy: safeActor,
  });

  // Upload all consolidated Patrimônio Oficial assets (chunked by 200)
  onProgress?.(
    `Enviando catálogo completo de Patrimônio (${params.assets.length.toLocaleString('pt-BR')} bens)...`
  );
  const assetRows = params.assets
    .map((a) => {
      const safeKey = sanitizeStr(a.inventoryKey, 64);
      if (!safeKey) return null;
      return {
        workspace_id: SUPABASE_WORKSPACE_ID,
        inventory_key: safeKey,
        inventory_number: a.inventoryNumber || safeKey,
        item_order: Number.isFinite(a.itemOrder) ? a.itemOrder : 99999,
        unit_code: a.unitCode || '',
        account_code: a.accountCode || '',
        account_name: a.accountName || '',
        classification_code_raw: a.classificationCodeRaw || '',
        description: a.description || '',
        quantity: Number.isFinite(a.quantity) ? a.quantity : 1,
        location_raw: a.locationRaw || '',
        location_normalized: a.locationNormalized || '',
        acquisition_date: a.acquisitionDate || '',
        conservation_state: a.conservationState || '',
        functional_condition: a.functionalCondition || '',
        book_value: a.bookValue !== null && Number.isFinite(a.bookValue) ? a.bookValue : null,
        book_value_formatted: a.bookValueFormatted || '',
        status_flag: a.statusFlag || '',
        aapat_sei: a.aapatSei || '',
        observations: a.observations || '',
        is_missing: Boolean(a.isMissing),
        is_write_off_process: Boolean(a.isWriteOffProcess),
        is_inoperative: Boolean(a.isInoperative),
        is_loaned: Boolean(a.isLoaned),
        is_location_unknown: Boolean(a.isLocationUnknown),
        has_serial_mismatch: Boolean(a.hasSerialMismatch),
        cell_color_hex: normalizeHex(a.cellColorHex) || null,
        source_names: Array.isArray(a.sourceNames) ? a.sourceNames : [],
        extra_fields: a.extraFields || {},
        manual_override: a.manualOverride || null,
        updated_by: safeActor,
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  for (let i = 0; i < assetRows.length; i += 200) {
    const end = Math.min(i + 200, assetRows.length);
    onProgress?.(
      `Enviando bens patrimoniais (${end.toLocaleString('pt-BR')} / ${assetRows.length.toLocaleString('pt-BR')})...`
    );
    const { error } = await supabase
      .from('patrimonio_assets')
      .upsert(assetRows.slice(i, end), { onConflict: 'workspace_id,inventory_key' });
    if (error) throw new Error(`Tabela patrimonio_assets: ${formatSupabaseErrorMessage(error)}`);
  }

  // Upload all SISCOM stock records (chunked by 400)
  const siscomRows = params.siscomRecords
    .map((r) => {
      const safeId = sanitizeStr(r.id, 128);
      if (!safeId) return null;
      return {
        workspace_id: SUPABASE_WORKSPACE_ID,
        siscom_id: safeId,
        row_index: Number.isFinite(r.rowIndex) ? r.rowIndex : 0,
        patrimonio_raw: r.patrimonioRaw || '',
        patrimonio_key: r.patrimonioKey || '',
        serial_raw: r.serialRaw || '',
        serial_normalized: r.serialNormalized || '',
        material: r.material || '',
        classificacao: r.classificacao || '',
        tipo: r.tipo || '',
        subtipo: r.subtipo || '',
        marca: r.marca || '',
        modelo: r.modelo || '',
        unidade: r.unidade || '',
        codigo_unidade: r.codigoUnidade || '',
        estado: r.estado || '',
        valor_raw: r.valorRaw || '',
        valor_num: r.valorNum !== null && Number.isFinite(r.valorNum) ? r.valorNum : null,
        data_aquisicao: r.dataAquisicao || '',
        ano: r.ano || '',
        acautelado_para: r.acauteladoPara || '',
        family_key: r.familyKey || '',
        family_label: r.familyLabel || '',
        updated_by: safeActor,
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  for (let i = 0; i < siscomRows.length; i += 400) {
    const end = Math.min(i + 400, siscomRows.length);
    onProgress?.(
      `Enviando estoque SISCOM (${end.toLocaleString('pt-BR')} / ${siscomRows.length.toLocaleString('pt-BR')})...`
    );
    const { error } = await supabase
      .from('siscom_records')
      .upsert(siscomRows.slice(i, end), { onConflict: 'workspace_id,siscom_id' });
    if (error) throw new Error(`Tabela siscom_records: ${formatSupabaseErrorMessage(error)}`);
  }

  // Record snapshot entry in platform_backups
  onProgress?.('Registrando comprovante de envio completo no Supabase...');
  const { error: backupLogErr } = await supabase.from('platform_backups').insert({
    workspace_id: SUPABASE_WORKSPACE_ID,
    exported_by: safeActor,
    assets_count: assetRows.length,
    overrides_count: opResult.overridesCount,
    siscom_records_count: siscomRows.length,
    siscom_links_count: opResult.siscomLinksCount,
    color_rules_count: opResult.colorRulesCount,
    notes: `Upload completo realizado em ${new Date().toLocaleString('pt-BR')}`,
  });
  if (backupLogErr) {
    throw new Error(`Tabela platform_backups: ${formatSupabaseErrorMessage(backupLogErr)}`);
  }

  return {
    assetsCount: assetRows.length,
    overridesCount: opResult.overridesCount,
    siscomRecordsCount: siscomRows.length,
    siscomLinksCount: opResult.siscomLinksCount,
    colorRulesCount: opResult.colorRulesCount,
  };
}
