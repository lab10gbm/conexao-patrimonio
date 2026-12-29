import {
  ArrowRight,
  FileSpreadsheet,
  Layers,
  Palette,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  AccountCodeEntry,
  LegendDefinition,
  SiscomAnalysis,
  SpreadsheetSource,
} from '../types/inventory';

interface SpreadsheetsViewProps {
  sources: SpreadsheetSource[];
  accountCodes: AccountCodeEntry[];
  legendDefinitions: LegendDefinition[];
  siscomAnalysis: SiscomAnalysis | null;
  onToggleSource: (id: string) => void;
  onDeleteCustomSource: (id: string) => void;
  onOpenImportModal: () => void;
  onOpenSiscomTab: () => void;
}

const ROLE_LABELS: Record<SpreadsheetSource['role'], string> = {
  localizacao: 'Fonte Principal (Mais Recente · Prevalece)',
  arrolamento_depreciacao: 'Arrolamento e Depreciação (Maio 2026 · AAPat)',
  inventario_anual: 'Inventário Anual (DGPAT14 · Complementar)',
  referencia_auxiliar: 'Referência Auxiliar (Complementar)',
  conta_contabil: 'Tabela Contábil',
  legenda: 'Legenda Oficial',
  custom: 'Planilha Adicional',
};

export function SpreadsheetsView({
  sources,
  accountCodes,
  legendDefinitions,
  siscomAnalysis,
  onToggleSource,
  onDeleteCustomSource,
  onOpenImportModal,
  onOpenSiscomTab,
}: SpreadsheetsViewProps) {
  const builtinSources = sources.filter((s) => s.isBuiltin);
  const customSources = sources.filter((s) => !s.isBuiltin);

  return (
    <div className="space-y-6">
      {/* Header action bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white p-5">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900">
            Fontes de Dados Correlacionadas
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Adicione planilhas em Excel (.xlsx, .xls), OpenDocument (.ods), CSV, TSV ou cole dados
            direto do Google Planilhas. Arquivos <strong>.xlsx</strong> preservam automaticamente as
            cores de preenchimento das células.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenImportModal}
          className="inline-flex h-10 items-center gap-2 rounded-md bg-red-700 px-4 text-sm font-medium text-white hover:bg-red-800 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Importar Planilha
        </button>
      </div>

      {/* Custom imported sheets */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Planilhas Importadas por Você ({customSources.length})
          </h3>
        </div>

        {customSources.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-8 text-center">
            <FileSpreadsheet className="mx-auto h-7 w-7 text-slate-400" />
            <div className="mt-2 text-sm font-medium text-slate-800">
              Nenhuma planilha adicional importada ainda
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Use o botão &ldquo;Importar Planilha&rdquo; para correlacionar novas planilhas de
              setores, levantamentos em campo ou arquivos .xlsx coloridos.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white">
            {customSources.map((src) => (
              <div
                key={src.id}
                className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2.5">
                    <span className="text-sm font-semibold text-slate-900 truncate">
                      {src.name}
                    </span>
                    <span className="font-mono text-xs uppercase text-slate-500">
                      .{src.format}
                    </span>
                    <span className="text-xs text-slate-400">·</span>
                    <span className="text-xs text-slate-600">{ROLE_LABELS[src.role]}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    <span className="font-mono tabular-nums">{src.rowCount} itens</span>
                    <span>· Arquivo: {src.fileName}</span>
                    <span>
                      · Importado em {new Date(src.importedAt).toLocaleDateString('pt-BR')}
                    </span>
                    {src.detectedColors.length > 0 && (
                      <span className="inline-flex items-center gap-1.5 text-slate-700">
                        · <Palette className="h-3.5 w-3.5 text-slate-400" />
                        {src.detectedColors.length}{' '}
                        {src.detectedColors.length === 1 ? 'cor extraída' : 'cores extraídas'}:
                        <span className="inline-flex items-center gap-1">
                          {src.detectedColors.slice(0, 8).map((hex) => (
                            <span
                              key={hex}
                              title={hex}
                              className="inline-block h-3 w-3 rounded-[2px] border border-black/20"
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </span>
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 select-none">
                    <input
                      type="checkbox"
                      checked={src.active}
                      onChange={() => onToggleSource(src.id)}
                      className="h-4 w-4 rounded border-slate-300 text-red-700 focus:ring-red-700"
                    />
                    <span>{src.active ? 'Ativa na correlação' : 'Desativada'}</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => onDeleteCustomSource(src.id)}
                    className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700 transition-colors"
                    title="Remover planilha"
                    aria-label={`Remover planilha ${src.name}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Built-in base sheets */}
      <div className="space-y-3">
        <h3 className="font-display text-sm font-semibold text-slate-900">
          Planilhas Base do 10º GBM ({builtinSources.length} planilhas de bens + 2 tabelas de
          referência)
        </h3>
        <div className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white">
          {builtinSources.map((src) => (
            <div
              key={src.id}
              className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2.5">
                  <span className="text-sm font-semibold text-slate-900">{src.name}</span>
                  <span className="font-mono text-xs uppercase text-slate-500">.{src.format}</span>
                  <span className="text-xs text-slate-400">·</span>
                  <span className="text-xs text-slate-600">{ROLE_LABELS[src.role]}</span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-slate-500">
                  <span className="font-mono tabular-nums">{src.rowCount} itens correlacionados</span>
                  <span className="truncate max-w-md">· {src.fileName}</span>
                </div>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 select-none shrink-0">
                <input
                  type="checkbox"
                  checked={src.active}
                  onChange={() => onToggleSource(src.id)}
                  className="h-4 w-4 rounded border-slate-300 text-red-700 focus:ring-red-700"
                />
                <span>{src.active ? 'Ativa na correlação' : 'Desativada'}</span>
              </label>
            </div>
          ))}

          {/* Lookup tables info rows */}
          <div className="flex flex-wrap items-center justify-between gap-4 bg-slate-50/70 px-5 py-3.5 text-xs text-slate-600">
            <div>
              <span className="font-semibold text-slate-800">Tabela de Contas Contábeis</span>
              <span className="mx-2 text-slate-300">·</span>
              <span className="font-mono tabular-nums">{accountCodes.length} contas mapeadas</span>
              <span className="mx-2 text-slate-300">·</span>
              <span>Usada para traduzir códigos antigos e 9 dígitos automaticamente</span>
            </div>
            <span className="text-slate-500">Referência fixa</span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 bg-slate-50/70 px-5 py-3.5 text-xs text-slate-600">
            <div>
              <span className="font-semibold text-slate-800">
                Legenda DGPAT14 (Conservação e Condição Funcional)
              </span>
              <span className="mx-2 text-slate-300">·</span>
              <span className="font-mono tabular-nums">
                {legendDefinitions.length} definições oficiais
              </span>
            </div>
            <span className="text-slate-500">Referência fixa</span>
          </div>
        </div>
      </div>

      {/* Parallel Root Origin: SISCOM Stock Report */}
      {siscomAnalysis && (
        <div className="space-y-3">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Sistema Paralelo · SISCOM (Origem Separada do Arrolamento)
          </h3>
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white px-5 py-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Layers className="h-4 w-4 text-slate-500 shrink-0" />
                <span className="text-sm font-semibold text-slate-900">
                  {siscomAnalysis.sourceName}
                </span>
                <span className="font-mono text-xs uppercase text-slate-500">.csv</span>
                <span className="text-xs text-slate-400">·</span>
                <span className="text-xs font-medium text-slate-700">
                  Origem Raiz 2 (Estoque Operacional / Consumo)
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                <span className="font-mono tabular-nums">
                  {siscomAnalysis.totalRecords.toLocaleString('pt-BR')} registros (
                  {siscomAnalysis.permanenteCount.toLocaleString('pt-BR')} Permanentes ·{' '}
                  {siscomAnalysis.consumoCount.toLocaleString('pt-BR')} Consumo)
                </span>
                <span>·</span>
                <span className="font-medium text-emerald-700">
                  {siscomAnalysis.unifiedCount} unificados com certeza
                </span>
                {siscomAnalysis.conflictLinks.length > 0 && (
                  <>
                    <span>·</span>
                    <span className="font-semibold text-red-700">
                      {siscomAnalysis.conflictLinks.length} conflitos
                    </span>
                  </>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={onOpenSiscomTab}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Abrir Comparativo SISCOM
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
