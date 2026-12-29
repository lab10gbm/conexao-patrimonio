-- Patrimônio 10º GBM — Esquema Completo para Supabase (PostgreSQL)
-- Inclui tabelas operacionais (edições, cores, vínculos, preferências) + catálogo completo (Patrimônio + SISCOM + histórico de backups).
-- Execute no SQL Editor do Supabase ou via:
--   supabase link --project-ref <seu-project-ref>
--   supabase db push

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 1. Edições manuais de bens patrimoniais
create table if not exists public.asset_overrides (
  workspace_id text not null default '10gbm' check (char_length(workspace_id) between 1 and 64),
  inventory_key text not null check (char_length(inventory_key) between 1 and 64),
  location text check (location is null or char_length(location) <= 200),
  aapat_sei text check (aapat_sei is null or char_length(aapat_sei) <= 250),
  observations text check (observations is null or char_length(observations) <= 2000),
  cell_color_hex text check (
    cell_color_hex is null
    or cell_color_hex = ''
    or cell_color_hex ~ '^#[0-9A-Fa-f]{6}$'
  ),
  is_missing boolean,
  is_write_off_process boolean,
  is_inoperative boolean,
  checked_at timestamptz,
  updated_by text check (updated_by is null or char_length(updated_by) <= 128),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, inventory_key)
);

drop trigger if exists trg_asset_overrides_updated_at on public.asset_overrides;
create trigger trg_asset_overrides_updated_at
  before update on public.asset_overrides
  for each row execute function public.set_updated_at();

-- 2. Regras de cores e legendas das células
create table if not exists public.color_rules (
  workspace_id text not null default '10gbm' check (char_length(workspace_id) between 1 and 64),
  rule_id text not null check (char_length(rule_id) between 1 and 64),
  hex text not null check (hex ~ '^#[0-9A-Fa-f]{6}$'),
  name text not null check (char_length(name) between 1 and 120),
  description text not null default '' check (char_length(description) <= 500),
  category text not null check (category in ('conferencia', 'alerta', 'baixa', 'cautela', 'status', 'custom')),
  sort_order integer not null default 0 check (sort_order between 0 and 1000),
  updated_by text check (updated_by is null or char_length(updated_by) <= 128),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, rule_id)
);

drop trigger if exists trg_color_rules_updated_at on public.color_rules;
create trigger trg_color_rules_updated_at
  before update on public.color_rules
  for each row execute function public.set_updated_at();

-- 3. Vínculos manuais SISCOM x Patrimônio Oficial
create table if not exists public.siscom_manual_links (
  workspace_id text not null default '10gbm' check (char_length(workspace_id) between 1 and 64),
  siscom_id text not null check (char_length(siscom_id) between 1 and 128),
  inventory_key text not null check (char_length(inventory_key) between 1 and 64),
  updated_by text check (updated_by is null or char_length(updated_by) <= 128),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, siscom_id)
);

drop trigger if exists trg_siscom_manual_links_updated_at on public.siscom_manual_links;
create trigger trg_siscom_manual_links_updated_at
  before update on public.siscom_manual_links
  for each row execute function public.set_updated_at();

-- 4. Preferências do ambiente (planilhas desativadas e colunas ocultas)
create table if not exists public.workspace_preferences (
  workspace_id text primary key default '10gbm' check (char_length(workspace_id) between 1 and 64),
  disabled_builtin_ids text[] not null default '{}' check (coalesce(array_length(disabled_builtin_ids, 1), 0) <= 20),
  hidden_column_ids text[] not null default '{}' check (coalesce(array_length(hidden_column_ids, 1), 0) <= 50),
  updated_by text check (updated_by is null or char_length(updated_by) <= 128),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_workspace_preferences_updated_at on public.workspace_preferences;
create trigger trg_workspace_preferences_updated_at
  before update on public.workspace_preferences
  for each row execute function public.set_updated_at();

-- 5. Catálogo completo consolidado do Patrimônio Oficial (todos os bens com correlações e edições aplicadas)
create table if not exists public.patrimonio_assets (
  workspace_id text not null default '10gbm' check (char_length(workspace_id) between 1 and 64),
  inventory_key text not null check (char_length(inventory_key) between 1 and 64),
  inventory_number text not null,
  item_order integer not null default 99999,
  unit_code text not null default '',
  account_code text not null default '',
  account_name text not null default '',
  classification_code_raw text not null default '',
  description text not null default '',
  quantity integer not null default 1,
  location_raw text not null default '',
  location_normalized text not null default '',
  acquisition_date text not null default '',
  conservation_state text not null default '',
  functional_condition text not null default '',
  book_value numeric(14, 2),
  book_value_formatted text not null default '',
  status_flag text not null default '',
  aapat_sei text not null default '',
  observations text not null default '',
  is_missing boolean not null default false,
  is_write_off_process boolean not null default false,
  is_inoperative boolean not null default false,
  is_loaned boolean not null default false,
  is_location_unknown boolean not null default false,
  has_serial_mismatch boolean not null default false,
  cell_color_hex text,
  source_names text[] not null default '{}',
  extra_fields jsonb not null default '{}'::jsonb,
  manual_override jsonb,
  updated_by text check (updated_by is null or char_length(updated_by) <= 128),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, inventory_key)
);

drop trigger if exists trg_patrimonio_assets_updated_at on public.patrimonio_assets;
create trigger trg_patrimonio_assets_updated_at
  before update on public.patrimonio_assets
  for each row execute function public.set_updated_at();

-- 6. Base completa do Relatório de Estoque SISCOM (Permanente + Consumo)
create table if not exists public.siscom_records (
  workspace_id text not null default '10gbm' check (char_length(workspace_id) between 1 and 64),
  siscom_id text not null check (char_length(siscom_id) between 1 and 128),
  row_index integer not null default 0,
  patrimonio_raw text not null default '',
  patrimonio_key text not null default '',
  serial_raw text not null default '',
  serial_normalized text not null default '',
  material text not null default '',
  classificacao text not null default '',
  tipo text not null default '',
  subtipo text not null default '',
  marca text not null default '',
  modelo text not null default '',
  unidade text not null default '',
  codigo_unidade text not null default '',
  estado text not null default '',
  valor_raw text not null default '',
  valor_num numeric(14, 2),
  data_aquisicao text not null default '',
  ano text not null default '',
  acautelado_para text not null default '',
  family_key text not null default '',
  family_label text not null default '',
  updated_by text check (updated_by is null or char_length(updated_by) <= 128),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, siscom_id)
);

drop trigger if exists trg_siscom_records_updated_at on public.siscom_records;
create trigger trg_siscom_records_updated_at
  before update on public.siscom_records
  for each row execute function public.set_updated_at();

-- 7. Registro de envios completos / snapshots de backup
create table if not exists public.platform_backups (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null default '10gbm' check (char_length(workspace_id) between 1 and 64),
  exported_by text check (exported_by is null or char_length(exported_by) <= 128),
  assets_count integer not null default 0,
  overrides_count integer not null default 0,
  siscom_records_count integer not null default 0,
  siscom_links_count integer not null default 0,
  color_rules_count integer not null default 0,
  notes text not null default '',
  created_at timestamptz not null default now()
);

-- Row Level Security (RLS)
-- Na Fase 1 (login via Firebase Auth + banco duplo), o acesso é isolado ao workspace '10gbm'.
-- Na Fase 2 (ao encerrar o Firebase e usar Supabase Auth), troque `to anon, authenticated` por `to authenticated`.
alter table public.asset_overrides enable row level security;
alter table public.color_rules enable row level security;
alter table public.siscom_manual_links enable row level security;
alter table public.workspace_preferences enable row level security;
alter table public.patrimonio_assets enable row level security;
alter table public.siscom_records enable row level security;
alter table public.platform_backups enable row level security;

drop policy if exists "p10gbm_asset_overrides_all" on public.asset_overrides;
create policy "p10gbm_asset_overrides_all"
  on public.asset_overrides
  for all
  to anon, authenticated
  using (workspace_id = '10gbm')
  with check (workspace_id = '10gbm');

drop policy if exists "p10gbm_color_rules_all" on public.color_rules;
create policy "p10gbm_color_rules_all"
  on public.color_rules
  for all
  to anon, authenticated
  using (workspace_id = '10gbm')
  with check (workspace_id = '10gbm');

drop policy if exists "p10gbm_siscom_manual_links_all" on public.siscom_manual_links;
create policy "p10gbm_siscom_manual_links_all"
  on public.siscom_manual_links
  for all
  to anon, authenticated
  using (workspace_id = '10gbm')
  with check (workspace_id = '10gbm');

drop policy if exists "p10gbm_workspace_preferences_all" on public.workspace_preferences;
create policy "p10gbm_workspace_preferences_all"
  on public.workspace_preferences
  for all
  to anon, authenticated
  using (workspace_id = '10gbm')
  with check (workspace_id = '10gbm');

drop policy if exists "p10gbm_patrimonio_assets_all" on public.patrimonio_assets;
create policy "p10gbm_patrimonio_assets_all"
  on public.patrimonio_assets
  for all
  to anon, authenticated
  using (workspace_id = '10gbm')
  with check (workspace_id = '10gbm');

drop policy if exists "p10gbm_siscom_records_all" on public.siscom_records;
create policy "p10gbm_siscom_records_all"
  on public.siscom_records
  for all
  to anon, authenticated
  using (workspace_id = '10gbm')
  with check (workspace_id = '10gbm');

drop policy if exists "p10gbm_platform_backups_all" on public.platform_backups;
create policy "p10gbm_platform_backups_all"
  on public.platform_backups
  for all
  to anon, authenticated
  using (workspace_id = '10gbm')
  with check (workspace_id = '10gbm');

-- Habilitar Realtime nas tabelas operacionais
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'asset_overrides'
  ) then
    alter publication supabase_realtime add table public.asset_overrides;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'color_rules'
  ) then
    alter publication supabase_realtime add table public.color_rules;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'siscom_manual_links'
  ) then
    alter publication supabase_realtime add table public.siscom_manual_links;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'workspace_preferences'
  ) then
    alter publication supabase_realtime add table public.workspace_preferences;
  end if;
end $$;

-- Garantir permissões de acesso via PostgREST (API do Supabase)
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on table
  public.asset_overrides,
  public.color_rules,
  public.siscom_manual_links,
  public.workspace_preferences,
  public.patrimonio_assets,
  public.siscom_records,
  public.platform_backups
  to anon, authenticated;

-- Recarregar imediatamente o cache de esquema do PostgREST
notify pgrst, 'reload schema';

