import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpDown,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Columns3,
  Database,
  Download,
  Link2,
  Loader2,
  MessageSquareText,
  Search,
  Truck,
  Upload,
  X,
} from 'lucide-react';
import type {
  CorrelatedAsset,
  CorrelatedFleetVehicle,
  FleetVehicle,
  FleetVehicleOverride,
} from '../types/inventory';
import {
  exportFleetToCsv,
  exportFleetToXlsx,
  parseFleetFile,
  parseFleetText,
} from '../utils/fleetParser';
import type { FleetTableStatus } from '../utils/fleetSupabaseSync';
import { FleetVehicleDetailDrawer } from './FleetVehicleDetailDrawer';

interface FleetVehiclesViewProps {
  vehicles: CorrelatedFleetVehicle[];
  fleetTableStatus: FleetTableStatus;
  uploading: boolean;
  uploadStage: string;
  hasUnsyncedLocalFleet: boolean;
  onImportVehicles: (parsed: FleetVehicle[], sourceLabel: string) => Promise<void>;
  onSyncLocalFleetToSupabase: () => Promise<void>;
  onSaveVehicleOverride: (
    vehicleId: string,
    override: FleetVehicleOverride | null
  ) => Promise<boolean>;
  onSelectAsset: (asset: CorrelatedAsset) => void;
}

type ScopeFilter = 'all' | 'priority' | 'patrimonio' | 'siscom' | 'operante' | 'inoperante';
type SortField =
  | 'viatura'
  | 'tipo'
  | 'lotacao'
  | 'carga'
  | 'area'
  | 'localidade'
  | 'ano'
  | 'marca'
  | 'placa'
  | 'odometro'
  | 'situacao'
  | 'links';

interface FleetColDef {
  id: string;
  label: string;
  defaultVisible: boolean;
}

const FLEET_COLUMNS: FleetColDef[] = [
  { id: 'viatura', label: 'Viatura', defaultVisible: true },
  { id: 'tipo', label: 'Tipo', defaultVisible: true },
  { id: 'lotacao', label: 'Lotação', defaultVisible: true },
  { id: 'carga', label: 'Carga', defaultVisible: true },
  { id: 'area', label: 'Área', defaultVisible: true },
  { id: 'localidade', label: 'Localidade', defaultVisible: true },
  { id: 'uaLotacao', label: 'UA Lotação', defaultVisible: false },
  { id: 'uaCarga', label: 'UA Carga', defaultVisible: false },
  { id: 'ano', label: 'Ano', defaultVisible: true },
  { id: 'marcaModelo', label: 'Marca / Modelo', defaultVisible: true },
  { id: 'serie', label: 'Série', defaultVisible: false },
  { id: 'renavam', label: 'Renavam', defaultVisible: false },
  { id: 'placa', label: 'Placa', defaultVisible: true },
  { id: 'chassi', label: 'Chassi', defaultVisible: false },
  { id: 'odometro', label: 'Odômetro', defaultVisible: true },
  { id: 'situacao', label: 'Situação', defaultVisible: true },
  { id: 'unidadeOperacional', label: 'Unid. Operacional', defaultVisible: false },
  { id: 'situacaoOperacional', label: 'Sit. Operacional', defaultVisible: true },
  { id: 'rastreada', label: 'Rastreada', defaultVisible: true },
  { id: 'ultInoperancia', label: 'Ult. Inoperância', defaultVisible: false },
  { id: 'ultPosicao', label: 'Ult. Posição', defaultVisible: false },
  { id: 'ultDespacho', label: 'Ult. Despacho', defaultVisible: false },
  { id: 'comentarios', label: 'Comentários', defaultVisible: false },
  { id: 'links', label: 'Vínculos 10º GBM', defaultVisible: true },
];

export function FleetVehiclesView({
  vehicles,
  fleetTableStatus,
  uploading,
  uploadStage,
  hasUnsyncedLocalFleet,
  onImportVehicles,
  onSyncLocalFleetToSupabase,
  onSaveVehicleOverride,
  onSelectAsset,
}: FleetVehiclesViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteValue, setPasteValue] = useState('');
  const [parseError, setParseError] = useState<string | null>(null);

  const [scope, setScope] = useState<ScopeFilter>('all');
  const [search, setSearch] = useState('');
  const [tipoFilter, setTipoFilter] = useState('all');
  const [areaFilter, setAreaFilter] = useState('all');
  const [situacaoFilter, setSituacaoFilter] = useState('all');
  const [rastreadaFilter, setRastreadaFilter] = useState('all');

  const [sortField, setSortField] = useState<SortField>('viatura');
  const [sortAsc, setSortAsc] = useState(true);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(100);

  const [colMenuOpen, setColMenuOpen] = useState(false);
  const [visibleCols, setVisibleCols] = useState<Set<string>>(
    () => new Set(FLEET_COLUMNS.filter((c) => c.defaultVisible).map((c) => c.id))
  );
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);

  const selectedVehicle = useMemo(
    () => (selectedVehicleId ? vehicles.find((v) => v.id === selectedVehicleId) || null : null),
    [vehicles, selectedVehicleId]
  );

  // Distinct filter dropdown options
  const filterOptions = useMemo(() => {
    const tipos = new Set<string>();
    const areas = new Set<string>();
    const situacoes = new Set<string>();
    for (const v of vehicles) {
      if (v.tipo) tipos.add(v.tipo);
      if (v.area) areas.add(v.area);
      if (v.situacao) situacoes.add(v.situacao);
    }
    return {
      tipos: Array.from(tipos).sort((a, b) => a.localeCompare(b, 'pt-BR')),
      areas: Array.from(areas).sort((a, b) => a.localeCompare(b, 'pt-BR')),
      situacoes: Array.from(situacoes).sort((a, b) => a.localeCompare(b, 'pt-BR')),
    };
  }, [vehicles]);

  const stats = useMemo(() => {
    let operantes = 0;
    let inoperantes = 0;
    let priority10Gbm = 0;
    let withPatrimonio = 0;
    let withSiscom = 0;
    let rastreadas = 0;

    for (const v of vehicles) {
      const sit = v.situacao.toLowerCase();
      if (sit.includes('inoper')) inoperantes++;
      else if (sit.includes('oper')) operantes++;
      if (v.is10Gbm || v.hasCrossLink) priority10Gbm++;
      if (v.linkedAssets.length > 0) withPatrimonio++;
      if (v.linkedSiscomRecords.length > 0) withSiscom++;
      if (v.rastreada.toLowerCase().startsWith('s')) rastreadas++;
    }

    return {
      total: vehicles.length,
      operantes,
      inoperantes,
      priority10Gbm,
      withPatrimonio,
      withSiscom,
      rastreadas,
    };
  }, [vehicles]);

  const filteredVehicles = useMemo(() => {
    const q = search.trim().toLowerCase();

    const list = vehicles.filter((v) => {
      if (scope === 'priority' && !v.is10Gbm && !v.hasCrossLink) return false;
      if (scope === 'patrimonio' && v.linkedAssets.length === 0) return false;
      if (scope === 'siscom' && v.linkedSiscomRecords.length === 0) return false;
      if (scope === 'operante' && (!v.situacao.toLowerCase().includes('oper') || v.situacao.toLowerCase().includes('inoper'))) {
        return false;
      }
      if (scope === 'inoperante' && !v.situacao.toLowerCase().includes('inoper')) return false;

      if (tipoFilter !== 'all' && v.tipo !== tipoFilter) return false;
      if (areaFilter !== 'all' && v.area !== areaFilter) return false;
      if (situacaoFilter !== 'all' && v.situacao !== situacaoFilter) return false;
      if (rastreadaFilter === 'sim' && !v.rastreada.toLowerCase().startsWith('s')) return false;
      if (rastreadaFilter === 'nao' && v.rastreada.toLowerCase().startsWith('s')) return false;

      if (q) {
        const hay = [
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
          v.situacao,
          v.unidadeOperacional,
          v.situacaoOperacional,
          v.comments || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    list.sort((a, b) => {
      let cmp = 0;
      switch (sortField) {
        case 'viatura':
          cmp = a.viatura.localeCompare(b.viatura, 'pt-BR', { numeric: true });
          break;
        case 'tipo':
          cmp = a.tipo.localeCompare(b.tipo, 'pt-BR');
          break;
        case 'lotacao':
          cmp = a.lotacao.localeCompare(b.lotacao, 'pt-BR');
          break;
        case 'carga':
          cmp = a.carga.localeCompare(b.carga, 'pt-BR');
          break;
        case 'area':
          cmp = a.area.localeCompare(b.area, 'pt-BR');
          break;
        case 'localidade':
          cmp = (a.localidade || '').localeCompare(b.localidade || '', 'pt-BR');
          break;
        case 'ano':
          cmp = (Number(a.ano) || 0) - (Number(b.ano) || 0);
          break;
        case 'marca':
          cmp = `${a.marca} ${a.modelo}`.localeCompare(`${b.marca} ${b.modelo}`, 'pt-BR');
          break;
        case 'placa':
          cmp = a.placa.localeCompare(b.placa, 'pt-BR');
          break;
        case 'odometro':
          cmp = (a.odometroNum ?? -1) - (b.odometroNum ?? -1);
          break;
        case 'situacao':
          cmp = a.situacao.localeCompare(b.situacao, 'pt-BR');
          break;
        case 'links': {
          const scoreA = a.linkedAssets.length * 10 + a.linkedSiscomRecords.length * 5 + (a.is10Gbm ? 1 : 0);
          const scoreB = b.linkedAssets.length * 10 + b.linkedSiscomRecords.length * 5 + (b.is10Gbm ? 1 : 0);
          cmp = scoreA - scoreB;
          break;
        }
      }
      return sortAsc ? cmp : -cmp;
    });

    return list;
  }, [
    vehicles,
    scope,
    tipoFilter,
    areaFilter,
    situacaoFilter,
    rastreadaFilter,
    search,
    sortField,
    sortAsc,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredVehicles.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedVehicles = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredVehicles.slice(start, start + pageSize);
  }, [filteredVehicles, safePage, pageSize]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortAsc((prev) => !prev);
    } else {
      setSortField(field);
      setSortAsc(field !== 'links' && field !== 'odometro' && field !== 'ano');
    }
    setPage(1);
  };

  const handleFileSelected = async (file: File) => {
    setParseError(null);
    try {
      const parsed = await parseFleetFile(file);
      if (parsed.length === 0) {
        setParseError(
          'Nenhuma viatura encontrada no arquivo. Verifique se possui colunas como Viatura, Tipo, Lotação, Placa ou Chassi.'
        );
        return;
      }
      setPage(1);
      await onImportVehicles(parsed, file.name);
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : 'Erro ao interpretar o arquivo de viaturas.'
      );
    }
  };

  const handlePasteImport = async () => {
    setParseError(null);
    const parsed = parseFleetText(pasteValue);
    if (parsed.length === 0) {
      setParseError(
        'Não foi possível ler viaturas do texto colado. Inclua o cabeçalho (Viatura, Tipo, Lotação...) e pelo menos uma linha.'
      );
      return;
    }
    setPasteOpen(false);
    setPasteValue('');
    setPage(1);
    await onImportVehicles(parsed, 'Tabela colada');
  };

  const toggleCol = (id: string) => {
    setVisibleCols((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        if (next.size > 2) next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const dateTag = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-4">
      {/* Hidden file input shared by dropzone and toolbar button */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,.tsv,.txt,.xlsx,.xls,.ods"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFileSelected(f);
          e.target.value = '';
        }}
      />

      {/* Unsynced local vehicles prompt (only if an offline upload needs syncing to Supabase) */}
      {hasUnsyncedLocalFleet && fleetTableStatus.ready && vehicles.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs text-emerald-950">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 shrink-0 text-emerald-700" />
            <span>
              Há{' '}
              <strong className="font-mono">{vehicles.length.toLocaleString('pt-BR')}</strong>{' '}
              viaturas em cache local prontas para envio ao Supabase.
            </span>
          </div>
          <button
            type="button"
            disabled={uploading}
            onClick={() => void onSyncLocalFleetToSupabase()}
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-emerald-700 px-3 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            {uploading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="h-3.5 w-3.5" />
            )}
            <span>Gravar frota no Supabase</span>
          </button>
        </div>
      )}

      {/* Upload progress banner */}
      {uploading && (
        <div className="flex items-center gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900">
          <Loader2 className="h-4 w-4 animate-spin shrink-0 text-emerald-700" />
          <span>{uploadStage || 'Gravando frota de viaturas no Supabase...'}</span>
        </div>
      )}

      {/* Parse error banner */}
      {parseError && (
        <div className="flex items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
            <span>{parseError}</span>
          </div>
          <button
            type="button"
            onClick={() => setParseError(null)}
            className="text-red-500 hover:text-red-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3.5">
          <div className="text-xs font-medium text-slate-500">Viaturas na Consulta</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold tabular-nums text-slate-900">
              {filteredVehicles.length.toLocaleString('pt-BR')}
            </span>
            <span className="font-mono text-xs tabular-nums text-slate-400">
              / {stats.total.toLocaleString('pt-BR')} total
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3.5">
          <div className="text-xs font-medium text-slate-500">Situação da Frota</div>
          <div className="mt-1 flex items-baseline gap-3">
            <span className="font-mono text-2xl font-bold tabular-nums text-emerald-700">
              {stats.operantes.toLocaleString('pt-BR')}
            </span>
            <span className="text-xs text-slate-500">op.</span>
            <span className="font-mono text-lg font-semibold tabular-nums text-red-700">
              {stats.inoperantes.toLocaleString('pt-BR')}
            </span>
            <span className="text-xs text-slate-500">inop.</span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3.5">
          <div className="text-xs font-medium text-slate-500">
            Destaque 10º GBM · Patrimônio / SISCOM
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold tabular-nums text-red-700">
              {stats.priority10Gbm.toLocaleString('pt-BR')}
            </span>
            <span className="text-xs text-slate-500">
              {stats.withPatrimonio} Patr. · {stats.withSiscom} SISCOM
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3.5">
          <div className="text-xs font-medium text-slate-500">Rastreadas (GPS)</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold tabular-nums text-slate-900">
              {stats.rastreadas.toLocaleString('pt-BR')}
            </span>
            <span className="font-mono text-xs tabular-nums text-slate-400">
              ({stats.total > 0 ? Math.round((stats.rastreadas / stats.total) * 100) : 0}%)
            </span>
          </div>
        </div>
      </div>

      {/* Empty state: dedicated CSV upload dropzone */}
      {vehicles.length === 0 ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const f = e.dataTransfer.files?.[0];
            if (f) void handleFileSelected(f);
          }}
          className={`rounded-xl border-2 border-dashed p-10 text-center transition-colors ${
            dragOver
              ? 'border-red-500 bg-red-50/40'
              : 'border-slate-300 bg-white hover:border-slate-400'
          }`}
        >
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-red-50 text-red-700">
            <Truck className="h-6 w-6" />
          </div>
          <h2 className="mt-4 font-display text-base font-semibold text-slate-900">
            Importar Planilha de Viaturas da Instituição
          </h2>
          <p className="mx-auto mt-1.5 max-w-xl text-xs text-slate-600 leading-relaxed">
            Arraste e solte o arquivo <strong>CSV</strong> (separado por ponto-e-vírgula, vírgula ou
            TAB) ou <strong>Excel (.xlsx / .xls)</strong> com as 22 colunas de viaturas (
            <span className="font-mono">Viatura, Tipo, Lotação, Carga, Área, Placa, Chassi...</span>
            ). O sistema salva tudo na tabela independente do Supabase e cruza automaticamente com o
            Patrimônio Oficial e o SISCOM do 10º GBM.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex h-10 items-center gap-2 rounded-md bg-red-700 px-5 text-xs font-medium text-white hover:bg-red-800 disabled:opacity-50 transition-colors"
            >
              <Upload className="h-4 w-4" />
              <span>Selecionar arquivo CSV / Excel</span>
            </button>
            <button
              type="button"
              onClick={() => setPasteOpen((v) => !v)}
              className="inline-flex h-10 items-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <ClipboardPaste className="h-4 w-4" />
              <span>Colar linhas da planilha</span>
            </button>
          </div>
        </div>
      ) : (
        /* Loaded Toolbar + Filters + Table */
        <div className="rounded-lg border border-slate-200 bg-white">
          {/* Top Scope & Actions Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `Todas (${stats.total.toLocaleString('pt-BR')})` },
                  {
                    id: 'priority',
                    label: `Destaque 10º GBM / Vínculos (${stats.priority10Gbm.toLocaleString('pt-BR')})`,
                  },
                  {
                    id: 'patrimonio',
                    label: `No Patrimônio (${stats.withPatrimonio.toLocaleString('pt-BR')})`,
                  },
                  {
                    id: 'siscom',
                    label: `No SISCOM (${stats.withSiscom.toLocaleString('pt-BR')})`,
                  },
                  {
                    id: 'operante',
                    label: `Operantes (${stats.operantes.toLocaleString('pt-BR')})`,
                  },
                  {
                    id: 'inoperante',
                    label: `Inoperantes (${stats.inoperantes.toLocaleString('pt-BR')})`,
                  },
                ] as { id: ScopeFilter; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setScope(tab.id);
                    setPage(1);
                  }}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    scope === tab.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-red-700 px-3 text-xs font-medium text-white hover:bg-red-800 disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Atualizar CSV</span>
              </button>
              <button
                type="button"
                onClick={() => setPasteOpen((v) => !v)}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                title="Colar tabela de viaturas"
              >
                <ClipboardPaste className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Colar</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  exportFleetToXlsx(filteredVehicles, `viaturas_instituicao_${dateTag}.xlsx`)
                }
                disabled={filteredVehicles.length === 0}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Excel</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  exportFleetToCsv(filteredVehicles, `viaturas_instituicao_${dateTag}.csv`)
                }
                disabled={filteredVehicles.length === 0}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <span>CSV</span>
              </button>

              {/* Column picker */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setColMenuOpen((v) => !v)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Columns3 className="h-3.5 w-3.5" />
                  <span>Colunas</span>
                </button>
                {colMenuOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-20"
                      onClick={() => setColMenuOpen(false)}
                      aria-hidden="true"
                    />
                    <div className="absolute right-0 z-30 mt-1.5 max-h-80 w-56 overflow-y-auto rounded-md border border-slate-200 bg-white p-2 shadow-lg text-xs">
                      <div className="mb-1.5 px-1.5 text-[11px] font-semibold text-slate-500">
                        Colunas visíveis ({visibleCols.size}/{FLEET_COLUMNS.length})
                      </div>
                      {FLEET_COLUMNS.map((col) => (
                        <label
                          key={col.id}
                          className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 hover:bg-slate-50"
                        >
                          <input
                            type="checkbox"
                            checked={visibleCols.has(col.id)}
                            onChange={() => toggleCol(col.id)}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-red-700 focus:ring-red-600"
                          />
                          <span className="text-slate-700">{col.label}</span>
                        </label>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Search & Dropdown Filters */}
          <div className="grid grid-cols-1 gap-2.5 border-b border-slate-200 bg-slate-50/70 px-4 py-3 sm:grid-cols-2 lg:grid-cols-6">
            <div className="relative lg:col-span-2">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Buscar viatura, placa, chassi, lotação, carga, marca..."
                className="h-8 w-full rounded-md border border-slate-300 bg-white pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-red-600 focus:outline-none"
              />
            </div>

            <select
              value={tipoFilter}
              onChange={(e) => {
                setTipoFilter(e.target.value);
                setPage(1);
              }}
              className="h-8 rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-800 focus:border-red-600 focus:outline-none"
            >
              <option value="all">Todos os Tipos</option>
              {filterOptions.tipos.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>

            <select
              value={areaFilter}
              onChange={(e) => {
                setAreaFilter(e.target.value);
                setPage(1);
              }}
              className="h-8 rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-800 focus:border-red-600 focus:outline-none"
            >
              <option value="all">Todas as Áreas</option>
              {filterOptions.areas.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>

            <select
              value={situacaoFilter}
              onChange={(e) => {
                setSituacaoFilter(e.target.value);
                setPage(1);
              }}
              className="h-8 rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-800 focus:border-red-600 focus:outline-none"
            >
              <option value="all">Todas Situações</option>
              {filterOptions.situacoes.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <select
              value={rastreadaFilter}
              onChange={(e) => {
                setRastreadaFilter(e.target.value);
                setPage(1);
              }}
              className="h-8 rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-800 focus:border-red-600 focus:outline-none"
            >
              <option value="all">Rastreada: Todas</option>
              <option value="sim">Rastreada: Sim</option>
              <option value="nao">Rastreada: Não</option>
            </select>
          </div>

          {/* Data Table */}
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  {visibleCols.has('viatura') && (
                    <th className="px-3 py-2.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('viatura')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>Viatura</span>
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                  )}
                  {visibleCols.has('tipo') && (
                    <th className="px-3 py-2.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('tipo')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>Tipo</span>
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                  )}
                  {visibleCols.has('lotacao') && (
                    <th className="px-3 py-2.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('lotacao')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>Lotação</span>
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                  )}
                  {visibleCols.has('carga') && (
                    <th className="px-3 py-2.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('carga')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>Carga</span>
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                  )}
                  {visibleCols.has('area') && (
                    <th className="px-3 py-2.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('area')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>Área</span>
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                  )}
                  {visibleCols.has('localidade') && (
                    <th className="px-3 py-2.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('localidade')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>Localidade</span>
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                  )}
                  {visibleCols.has('uaLotacao') && (
                    <th className="px-3 py-2.5 whitespace-nowrap">UA Lotação</th>
                  )}
                  {visibleCols.has('uaCarga') && (
                    <th className="px-3 py-2.5 whitespace-nowrap">UA Carga</th>
                  )}
                  {visibleCols.has('ano') && (
                    <th className="px-3 py-2.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('ano')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>Ano</span>
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                  )}
                  {visibleCols.has('marcaModelo') && (
                    <th className="px-3 py-2.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('marca')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>Marca / Modelo</span>
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                  )}
                  {visibleCols.has('serie') && (
                    <th className="px-3 py-2.5 whitespace-nowrap">Série</th>
                  )}
                  {visibleCols.has('renavam') && (
                    <th className="px-3 py-2.5 whitespace-nowrap">Renavam</th>
                  )}
                  {visibleCols.has('placa') && (
                    <th className="px-3 py-2.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('placa')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>Placa</span>
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                  )}
                  {visibleCols.has('chassi') && (
                    <th className="px-3 py-2.5 whitespace-nowrap">Chassi</th>
                  )}
                  {visibleCols.has('odometro') && (
                    <th className="px-3 py-2.5 whitespace-nowrap text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort('odometro')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>Odômetro</span>
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                  )}
                  {visibleCols.has('situacao') && (
                    <th className="px-3 py-2.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('situacao')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>Situação</span>
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                  )}
                  {visibleCols.has('unidadeOperacional') && (
                    <th className="px-3 py-2.5 whitespace-nowrap">Unid. Op.</th>
                  )}
                  {visibleCols.has('situacaoOperacional') && (
                    <th className="px-3 py-2.5 whitespace-nowrap">Sit. Operacional</th>
                  )}
                  {visibleCols.has('rastreada') && (
                    <th className="px-3 py-2.5 whitespace-nowrap">Rastreada</th>
                  )}
                  {visibleCols.has('ultInoperancia') && (
                    <th className="px-3 py-2.5 whitespace-nowrap">Ult. Inoperância</th>
                  )}
                  {visibleCols.has('ultPosicao') && (
                    <th className="px-3 py-2.5 whitespace-nowrap">Ult. Posição</th>
                  )}
                  {visibleCols.has('ultDespacho') && (
                    <th className="px-3 py-2.5 whitespace-nowrap">Ult. Despacho</th>
                  )}
                  {visibleCols.has('comentarios') && (
                    <th className="px-3 py-2.5 whitespace-nowrap">Comentários</th>
                  )}
                  {visibleCols.has('links') && (
                    <th className="px-3 py-2.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('links')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>Vínculos 10º GBM</span>
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedVehicles.length === 0 ? (
                  <tr>
                    <td colSpan={visibleCols.size} className="px-4 py-10 text-center text-slate-500">
                      Nenhuma viatura encontrada com os filtros atuais.
                    </td>
                  </tr>
                ) : (
                  paginatedVehicles.map((v) => {
                    const isInop = v.situacao.toLowerCase().includes('inoper');
                    const isOp = !isInop && v.situacao.toLowerCase().includes('oper');
                    const isHighlighted = v.is10Gbm || v.hasCrossLink;

                    return (
                      <tr
                        key={v.id}
                        onClick={() => setSelectedVehicleId(v.id)}
                        className={`cursor-pointer transition-colors hover:bg-slate-50 ${
                          isHighlighted ? 'bg-red-50/25' : ''
                        }`}
                      >
                        {visibleCols.has('viatura') && (
                          <td className="px-3 py-2.5 font-mono font-semibold text-slate-900 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span>{v.viatura}</span>
                              {v.manualOverride?.checkedAt && (
                                <span
                                  title={`Conferida em ${new Date(v.manualOverride.checkedAt).toLocaleDateString('pt-BR')}`}
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                </span>
                              )}
                              {v.comments && (
                                <span title={v.comments}>
                                  <MessageSquareText className="h-3.5 w-3.5 text-slate-500" />
                                </span>
                              )}
                            </div>
                            {v.is10Gbm && (
                              <div className="text-[10px] font-sans font-semibold text-red-700">
                                10º GBM
                              </div>
                            )}
                          </td>
                        )}
                        {visibleCols.has('tipo') && (
                          <td
                            className="px-3 py-2 text-slate-700 min-w-[120px] max-w-[165px]"
                            title={v.tipo || undefined}
                          >
                            <div className="line-clamp-2 whitespace-normal leading-snug">
                              {v.tipo || '—'}
                            </div>
                          </td>
                        )}
                        {visibleCols.has('lotacao') && (
                          <td
                            className="px-3 py-2 text-slate-700 min-w-[140px] max-w-[190px]"
                            title={v.lotacao || undefined}
                          >
                            <div className="line-clamp-2 whitespace-normal leading-snug">
                              {v.lotacao || '—'}
                            </div>
                          </td>
                        )}
                        {visibleCols.has('carga') && (
                          <td
                            className="px-3 py-2 text-slate-700 min-w-[140px] max-w-[190px]"
                            title={v.carga || undefined}
                          >
                            <div className="line-clamp-2 whitespace-normal leading-snug">
                              {v.carga || '—'}
                            </div>
                          </td>
                        )}
                        {visibleCols.has('area') && (
                          <td className="px-3 py-2.5 font-mono text-slate-600 whitespace-nowrap">
                            {v.area || '—'}
                          </td>
                        )}
                        {visibleCols.has('localidade') && (
                          <td
                            className="px-3 py-2.5 text-slate-700 max-w-[180px] truncate"
                            title={v.localidade || undefined}
                          >
                            {v.localidade || ''}
                          </td>
                        )}
                        {visibleCols.has('uaLotacao') && (
                          <td className="px-3 py-2.5 font-mono text-slate-600 whitespace-nowrap">
                            {v.uaLotacao || '—'}
                          </td>
                        )}
                        {visibleCols.has('uaCarga') && (
                          <td className="px-3 py-2.5 font-mono text-slate-600 whitespace-nowrap">
                            {v.uaCarga || '—'}
                          </td>
                        )}
                        {visibleCols.has('ano') && (
                          <td className="px-3 py-2.5 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {v.ano || '—'}
                          </td>
                        )}
                        {visibleCols.has('marcaModelo') && (
                          <td className="px-3 py-2.5 text-slate-700 max-w-[200px] truncate">
                            {[v.marca, v.modelo].filter(Boolean).join(' ') || '—'}
                          </td>
                        )}
                        {visibleCols.has('serie') && (
                          <td className="px-3 py-2.5 font-mono text-slate-600 whitespace-nowrap">
                            {v.serie || '—'}
                          </td>
                        )}
                        {visibleCols.has('renavam') && (
                          <td className="px-3 py-2.5 font-mono text-slate-600 whitespace-nowrap">
                            {v.renavam || '—'}
                          </td>
                        )}
                        {visibleCols.has('placa') && (
                          <td className="px-3 py-2.5 font-mono text-slate-800 whitespace-nowrap">
                            {v.placa || '—'}
                          </td>
                        )}
                        {visibleCols.has('chassi') && (
                          <td className="px-3 py-2.5 font-mono text-slate-600 whitespace-nowrap">
                            {v.chassi || '—'}
                          </td>
                        )}
                        {visibleCols.has('odometro') && (
                          <td className="px-3 py-2.5 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                            {v.odometro || '—'}
                          </td>
                        )}
                        {visibleCols.has('situacao') && (
                          <td className="px-3 py-2.5 font-medium whitespace-nowrap">
                            <span
                              className={
                                isInop
                                  ? 'text-red-700'
                                  : isOp
                                    ? 'text-emerald-700'
                                    : 'text-slate-600'
                              }
                            >
                              {v.situacao || '—'}
                            </span>
                          </td>
                        )}
                        {visibleCols.has('unidadeOperacional') && (
                          <td className="px-3 py-2.5 font-mono text-slate-600 whitespace-nowrap">
                            {v.unidadeOperacional || '—'}
                          </td>
                        )}
                        {visibleCols.has('situacaoOperacional') && (
                          <td className="px-3 py-2.5 text-slate-600 max-w-[200px] truncate" title={v.situacaoOperacional}>
                            {v.situacaoOperacional || '—'}
                          </td>
                        )}
                        {visibleCols.has('rastreada') && (
                          <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">
                            {v.rastreada || '—'}
                          </td>
                        )}
                        {visibleCols.has('ultInoperancia') && (
                          <td className="px-3 py-2.5 font-mono text-slate-500 whitespace-nowrap">
                            {v.ultInoperancia || '—'}
                          </td>
                        )}
                        {visibleCols.has('ultPosicao') && (
                          <td className="px-3 py-2.5 font-mono text-slate-500 whitespace-nowrap">
                            {v.ultPosicao || '—'}
                          </td>
                        )}
                        {visibleCols.has('ultDespacho') && (
                          <td className="px-3 py-2.5 font-mono text-slate-500 whitespace-nowrap">
                            {v.ultDespacho || '—'}
                          </td>
                        )}
                        {visibleCols.has('comentarios') && (
                          <td
                            className="px-3 py-2.5 text-slate-600 max-w-[220px] truncate"
                            title={v.comments || undefined}
                          >
                            {v.comments || ''}
                          </td>
                        )}
                        {visibleCols.has('links') && (
                          <td
                            className="px-3 py-2.5 whitespace-nowrap"
                            title={v.matchReasons.length > 0 ? v.matchReasons.join(' · ') : undefined}
                          >
                            {v.hasCrossLink ? (
                              <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-emerald-700">
                                <Link2 className="h-3 w-3" />
                                {v.linkedAssets.length > 0 && `${v.linkedAssets.length} Patr.`}
                                {v.linkedAssets.length > 0 && v.linkedSiscomRecords.length > 0 && ' · '}
                                {v.linkedSiscomRecords.length > 0 &&
                                  `${v.linkedSiscomRecords.length} SISCOM`}
                              </span>
                            ) : v.is10Gbm ? (
                              <span className="text-[11px] font-medium text-red-700">10º GBM</span>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-2.5 text-xs text-slate-600">
            <div className="flex items-center gap-2">
              <span>
                Mostrando{' '}
                <strong className="font-mono text-slate-900">
                  {filteredVehicles.length === 0 ? 0 : (safePage - 1) * pageSize + 1}–
                  {Math.min(safePage * pageSize, filteredVehicles.length)}
                </strong>{' '}
                de{' '}
                <strong className="font-mono text-slate-900">
                  {filteredVehicles.length.toLocaleString('pt-BR')}
                </strong>
              </span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="h-7 rounded border border-slate-300 bg-white px-2 text-xs text-slate-700"
              >
                <option value={50}>50 / pág.</option>
                <option value={100}>100 / pág.</option>
                <option value={250}>250 / pág.</option>
              </select>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex h-7 items-center gap-1 rounded border border-slate-300 bg-white px-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Anterior</span>
              </button>
              <span className="px-2 font-mono text-slate-700">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex h-7 items-center gap-1 rounded border border-slate-300 bg-white px-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <span>Próxima</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Optional Paste Modal */}
      {pasteOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]">
          <div className="fixed inset-0" onClick={() => setPasteOpen(false)} aria-hidden="true" />
          <div className="relative z-10 w-full max-w-2xl rounded-xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900">
                Colar Planilha de Viaturas (CSV / TAB)
              </h3>
              <button
                type="button"
                onClick={() => setPasteOpen(false)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <textarea
              rows={10}
              value={pasteValue}
              onChange={(e) => setPasteValue(e.target.value)}
              placeholder="Cole aqui o cabeçalho (Viatura	Tipo	Lotação...) e todas as linhas das viaturas..."
              className="w-full rounded-md border border-slate-300 p-3 font-mono text-xs text-slate-800 focus:border-red-600 focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPasteOpen(false)}
                className="h-9 rounded-md border border-slate-300 bg-white px-4 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!pasteValue.trim() || uploading}
                onClick={() => void handlePasteImport()}
                className="h-9 rounded-md bg-red-700 px-4 text-xs font-medium text-white hover:bg-red-800 disabled:opacity-50"
              >
                Importar Viaturas
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Editable Vehicle Detail Slide-Over Drawer */}
      <FleetVehicleDetailDrawer
        vehicle={selectedVehicle}
        onClose={() => setSelectedVehicleId(null)}
        onSaveOverride={onSaveVehicleOverride}
        onSelectAsset={onSelectAsset}
      />
    </div>
  );
}
