-- Nova tabela separada: Frota / Viaturas da Instituição (CBMERJ)
-- Execute no SQL Editor do Supabase (botão Run) para habilitar o armazenamento permanente da frota.

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table if not exists public.fleet_vehicles (
  workspace_id text not null default '10gbm' check (char_length(workspace_id) between 1 and 64),
  vehicle_id text not null check (char_length(vehicle_id) between 1 and 128),
  viatura text not null default '',
  viatura_key text not null default '',
  tipo text not null default '',
  lotacao text not null default '',
  carga text not null default '',
  area text not null default '',
  ua_lotacao text not null default '',
  ua_carga text not null default '',
  ano text not null default '',
  marca text not null default '',
  modelo text not null default '',
  serie text not null default '',
  renavam text not null default '',
  placa text not null default '',
  chassi text not null default '',
  odometro text not null default '',
  odometro_num numeric(14, 2),
  situacao text not null default '',
  unidade_operacional text not null default '',
  situacao_operacional text not null default '',
  rastreada text not null default '',
  ult_inoperancia text not null default '',
  ult_posicao text not null default '',
  ult_despacho text not null default '',
  updated_by text check (updated_by is null or char_length(updated_by) <= 128),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, vehicle_id)
);

create index if not exists idx_fleet_vehicles_key
  on public.fleet_vehicles (workspace_id, viatura_key);
create index if not exists idx_fleet_vehicles_situacao
  on public.fleet_vehicles (workspace_id, situacao);
create index if not exists idx_fleet_vehicles_area
  on public.fleet_vehicles (workspace_id, area);

drop trigger if exists trg_fleet_vehicles_updated_at on public.fleet_vehicles;
create trigger trg_fleet_vehicles_updated_at
  before update on public.fleet_vehicles
  for each row execute function public.set_updated_at();

alter table public.fleet_vehicles enable row level security;

drop policy if exists "p10gbm_fleet_vehicles_all" on public.fleet_vehicles;
create policy "p10gbm_fleet_vehicles_all"
  on public.fleet_vehicles
  for all
  to anon, authenticated
  using (workspace_id = '10gbm')
  with check (workspace_id = '10gbm');

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'fleet_vehicles'
  ) then
    alter publication supabase_realtime add table public.fleet_vehicles;
  end if;
end $$;

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on table public.fleet_vehicles to anon, authenticated;

notify pgrst, 'reload schema';
