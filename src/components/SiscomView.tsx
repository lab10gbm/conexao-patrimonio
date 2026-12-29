import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Layers,
  Link2,
  Link2Off,
  Search,
  Upload,
  X,
} from 'lucide-react';
import type {
  CorrelatedAsset,
  EquipmentFamilyComparison,
  SiscomAnalysis,
  SiscomLink,
  SiscomMatchType,
} from '../types/inventory';
import {
  exportSiscomReconciliationXlsx,
  formatSiscomEstado,
} from '../utils/siscomCorrelator';
import { stripAccents } from './../utils/spreadsheetParser';

type SiscomSubTab = 'comparativo' | 'unificados' | 'permanente' | 'consumo';
type FamilyScopeFilter = 'ambas' | 'todas' | 'so_patrimonio' | 'so_siscom';

interface SiscomViewProps {
  analysis: SiscomAnalysis;
  assets: CorrelatedAsset[];
  onSelectAsset: (asset: CorrelatedAsset) => void;
  onSetManualLink: (siscomId: string, inventoryKey: string | null) => void;
  onUploadSiscomCsv: (file: File) => void;
}

const MATCH_TYPE_META: Record<
  SiscomMatchType,
  { label: string; textClass: string }
> = {
  certeza_patrimonio_serie: {
    label: 'Certeza · Patrimônio + Série',
    textClass: 'text-emerald-700 font-medium',
  },
  certeza_patrimonio: {
    label: 'Certeza · Nº Patrimônio',
    textClass: 'text-emerald-700 font-medium',
  },
  certeza_serie: {
    label: 'Certeza · Nº de Série',
    textClass: 'text-blue-700 font-medium',
  },
  manual: {
    label: 'Unificado manualmente',
    textClass: 'text-indigo-700 font-medium',
  },
  conflito: {
    label: 'Conflito (Patrimônio × Série)',
    textClass: 'text-red-700 font-semibold',
  },
  nao_vinculado: {
    label: 'Sem vínculo direto',
    textClass: 'text-slate-500',
  },
};

function getEstadoTextClass(estado: string): string {
  switch (estado.toLowerCase()) {
    case 'operando':
      return 'text-emerald-700 font-medium';
    case 'inoperante':
      return 'text-amber-700 font-medium';
    case 'imprestavel':
      return 'text-red-700 font-medium';
    case 'acautelado':
      return 'text-blue-700 font-medium';
    case 'deposito':
      return 'text-slate-600 font-medium';
    default:
      return 'text-slate-600';
  }
}

export function SiscomView({
  analysis,
  assets,
  onSelectAsset,
  onSetManualLink,
  onUploadSiscomCsv,
}: SiscomViewProps) {
  const [subTab, setSubTab] = useState<SiscomSubTab>('comparativo');
  const [searchQuery, setSearchQuery] = useState('');
  const [familyScope, setFamilyScope] = useState<FamilyScopeFilter>('ambas');
  const [expandedFamilyKey, setExpandedFamilyKey] = useState<string | null>(
    () =>
      analysis.families.find((f) => f.familyKey === 'motosserra')?.familyKey ||
      analysis.families[0]?.familyKey ||
      null
  );
  const [linkingRowId, setLinkingRowId] = useState<string | null>(null);
  const [panelPatQuery, setPanelPatQuery] = useState('');
  const [panelSisQuery, setPanelSisQuery] = useState('');

  // Filters for raw tabs (Permanente / Consumo)
  const [tipoFilter, setTipoFilter] = useState<string>('all');
  const [estadoFilter, setEstadoFilter] = useState<string>('all');
  const [linkFilter, setLinkFilter] = useState<string>('all');
  const [groupIdentical, setGroupIdentical] = useState<boolean>(false);
  const [consumoGrouped, setConsumoGrouped] = useState<boolean>(true);
  const [rawPage, setRawPage] = useState(1);
  const rawPageSize = 50;

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const assetByKey = useMemo(
    () => new Map(assets.map((a) => [a.inventoryKey, a])),
    [assets]
  );

  // Filtered equipment families for Comparativo tab
  const filteredFamilies = useMemo(() => {
    const q = stripAccents(searchQuery.trim()).toLowerCase();
    return analysis.families.filter((f) => {
      const hasPat = f.patrimonioAssets.length > 0;
      const hasSis = f.siscomPermanente.length > 0;
      if (familyScope === 'ambas' && !(hasPat && hasSis)) return false;
      if (familyScope === 'so_patrimonio' && !(hasPat && !hasSis)) return false;
      if (familyScope === 'so_siscom' && !(!hasPat && hasSis)) return false;

      if (!q) return true;
      if (stripAccents(f.familyLabel).toLowerCase().includes(q)) return true;
      if (
        f.patrimonioAssets.some(
          (a) =>
            a.inventoryKey.toLowerCase().includes(q) ||
            stripAccents(a.description).toLowerCase().includes(q) ||
            stripAccents(a.locationNormalized).toLowerCase().includes(q)
        )
      ) {
        return true;
      }
      if (
        f.siscomPermanente.some(
          (l) =>
            stripAccents(l.record.material).toLowerCase().includes(q) ||
            stripAccents(l.record.marca).toLowerCase().includes(q) ||
            stripAccents(l.record.modelo).toLowerCase().includes(q) ||
            l.record.serialRaw.toLowerCase().includes(q) ||
            l.record.patrimonioRaw.toLowerCase().includes(q)
        )
      ) {
        return true;
      }
      return false;
    });
  }, [analysis.families, familyScope, searchQuery]);

  // Unified links (certain matches, excluding conflicts)
  const unifiedLinks = useMemo(() => {
    const q = stripAccents(searchQuery.trim()).toLowerCase();
    return analysis.links
      .filter((l) => l.matchedAssetKey && l.matchType !== 'conflito')
      .filter((l) => {
        if (!q) return true;
        const asset = l.matchedAssetKey ? assetByKey.get(l.matchedAssetKey) : undefined;
        return (
          l.record.patrimonioRaw.toLowerCase().includes(q) ||
          l.record.serialRaw.toLowerCase().includes(q) ||
          stripAccents(l.record.material).toLowerCase().includes(q) ||
          stripAccents(l.record.marca).toLowerCase().includes(q) ||
          stripAccents(l.record.acauteladoPara).toLowerCase().includes(q) ||
          (asset &&
            (asset.inventoryKey.toLowerCase().includes(q) ||
              stripAccents(asset.description).toLowerCase().includes(q) ||
              stripAccents(asset.locationNormalized).toLowerCase().includes(q)))
        );
      });
  }, [analysis.links, assetByKey, searchQuery]);

  const filteredConflicts = useMemo(() => {
    const q = stripAccents(searchQuery.trim()).toLowerCase();
    return analysis.conflictLinks.filter((l) => {
      if (!q) return true;
      return (
        l.record.patrimonioRaw.toLowerCase().includes(q) ||
        l.record.serialRaw.toLowerCase().includes(q) ||
        stripAccents(l.record.material).toLowerCase().includes(q) ||
        stripAccents(l.conflictNote || '').toLowerCase().includes(q)
      );
    });
  }, [analysis.conflictLinks, searchQuery]);

  // Raw Permanente & Raw Consumo lists
  const rawFilteredLinks = useMemo(() => {
    const targetIsPerm = subTab === 'permanente';
    const q = stripAccents(searchQuery.trim()).toLowerCase();
    return analysis.links.filter((l) => {
      const isPerm = stripAccents(l.record.classificacao).toLowerCase() === 'permanente';
      if (targetIsPerm ? !isPerm : isPerm) return false;
      if (tipoFilter !== 'all' && l.record.tipo !== tipoFilter) return false;
      if (estadoFilter !== 'all' && l.record.estado !== estadoFilter) return false;
      if (subTab === 'permanente' && linkFilter !== 'all') {
        if (linkFilter === 'unificado' && (!l.matchedAssetKey || l.matchType === 'conflito')) {
          return false;
        }
        if (linkFilter === 'conflito' && l.matchType !== 'conflito') return false;
        if (linkFilter === 'sem_vinculo' && l.matchType !== 'nao_vinculado') return false;
      }
      if (!q) return true;
      return (
        stripAccents(l.record.material).toLowerCase().includes(q) ||
        stripAccents(l.record.subtipo).toLowerCase().includes(q) ||
        stripAccents(l.record.marca).toLowerCase().includes(q) ||
        stripAccents(l.record.modelo).toLowerCase().includes(q) ||
        stripAccents(l.record.acauteladoPara).toLowerCase().includes(q) ||
        l.record.patrimonioRaw.toLowerCase().includes(q) ||
        l.record.serialRaw.toLowerCase().includes(q)
      );
    });
  }, [analysis.links, subTab, tipoFilter, estadoFilter, linkFilter, searchQuery]);

  // Grouped summary for Consumo or grouped Permanente
  const groupedRawSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        material: string;
        tipo: string;
        subtipo: string;
        familyLabel: string;
        total: number;
        byEstado: Record<string, number>;
        unifiedCount: number;
        acautelados: Set<string>;
      }
    >();

    for (const l of rawFilteredLinks) {
      const key = `${l.record.material}||${l.record.tipo}||${l.record.subtipo}`;
      let entry = map.get(key);
      if (!entry) {
        entry = {
          key,
          material: l.record.material,
          tipo: l.record.tipo,
          subtipo: l.record.subtipo,
          familyLabel: l.record.familyLabel,
          total: 0,
          byEstado: {},
          unifiedCount: 0,
          acautelados: new Set(),
        };
        map.set(key, entry);
      }
      entry.total += 1;
      entry.byEstado[l.record.estado] = (entry.byEstado[l.record.estado] || 0) + 1;
      if (l.matchedAssetKey && l.matchType !== 'conflito') entry.unifiedCount += 1;
      if (l.record.acauteladoPara) entry.acautelados.add(l.record.acauteladoPara);
    }

    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [rawFilteredLinks]);

  const rawTotalPages = Math.max(1, Math.ceil(rawFilteredLinks.length / rawPageSize));
  const safeRawPage = Math.min(rawPage, rawTotalPages);
  const pagedRawLinks = useMemo(() => {
    const start = (safeRawPage - 1) * rawPageSize;
    return rawFilteredLinks.slice(start, start + rawPageSize);
  }, [rawFilteredLinks, safeRawPage]);

  const renderFamilySplitDetail = (family: EquipmentFamilyComparison) => {
    // Group synchronized (certain/manual) SISCOM links by their unified Patrimônio asset
    const syncedMap = new Map<string, { asset: CorrelatedAsset; links: SiscomLink[] }>();
    const syncedLinkIds = new Set<string>();

    for (const link of family.siscomPermanente) {
      if (link.matchType !== 'conflito' && link.matchedAssetKey) {
        const asset = assetByKey.get(link.matchedAssetKey);
        if (asset) {
          syncedLinkIds.add(link.record.id);
          const existing = syncedMap.get(asset.inventoryKey);
          if (existing) {
            existing.links.push(link);
          } else {
            syncedMap.set(asset.inventoryKey, { asset, links: [link] });
          }
        }
      }
    }

    const syncedPairs = Array.from(syncedMap.values());
    const syncedAssetKeys = new Set(syncedPairs.map((p) => p.asset.inventoryKey));

    const remainingPatrimonio = family.patrimonioAssets.filter(
      (a) => !syncedAssetKeys.has(a.inventoryKey)
    );
    const remainingSiscom = family.siscomPermanente.filter(
      (l) => !syncedLinkIds.has(l.record.id)
    );
    const isFullySynced =
      syncedPairs.length > 0 &&
      remainingPatrimonio.length === 0 &&
      remainingSiscom.length === 0;

    const patQ = stripAccents(panelPatQuery.trim()).toLowerCase();
    const filteredRemainingPatrimonio = patQ
      ? remainingPatrimonio.filter(
          (a) =>
            a.inventoryKey.toLowerCase().includes(patQ) ||
            a.inventoryNumber.toLowerCase().includes(patQ) ||
            stripAccents(a.description).toLowerCase().includes(patQ) ||
            stripAccents(a.locationNormalized).toLowerCase().includes(patQ) ||
            stripAccents(a.locationRaw).toLowerCase().includes(patQ) ||
            stripAccents(a.observations).toLowerCase().includes(patQ) ||
            stripAccents(a.aapatSei).toLowerCase().includes(patQ)
        )
      : remainingPatrimonio;

    const sisQ = stripAccents(panelSisQuery.trim()).toLowerCase();
    const filteredRemainingSiscom = sisQ
      ? remainingSiscom.filter((l) => {
          const r = l.record;
          return (
            stripAccents(r.material).toLowerCase().includes(sisQ) ||
            stripAccents(r.marca).toLowerCase().includes(sisQ) ||
            stripAccents(r.modelo).toLowerCase().includes(sisQ) ||
            stripAccents(r.subtipo).toLowerCase().includes(sisQ) ||
            stripAccents(r.acauteladoPara).toLowerCase().includes(sisQ) ||
            stripAccents(formatSiscomEstado(r.estado)).toLowerCase().includes(sisQ) ||
            r.patrimonioRaw.toLowerCase().includes(sisQ) ||
            r.serialRaw.toLowerCase().includes(sisQ)
          );
        })
      : remainingSiscom;

    return (
      <div className="border-t border-slate-200 bg-slate-50/70 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <div>
            Separação raiz para <strong className="text-slate-900">{family.familyLabel}</strong>:
            apenas itens com Nº Patrimônio ou Nº de Série idênticos foram unificados automaticamente.
            {family.siscomConsumoCount > 0 && (
              <span className="ml-1.5 text-slate-500">
                ({family.siscomConsumoCount} itens de consumo/acessórios desta família permanecem segregados na aba SISCOM · Consumo.)
              </span>
            )}
          </div>
          {syncedPairs.length > 0 && (
            <span className="font-medium text-emerald-700 whitespace-nowrap">
              {syncedPairs.length}{' '}
              {syncedPairs.length === 1 ? 'par sincronizado' : 'pares sincronizados'}
            </span>
          )}
        </div>

        {/* SYNCHRONIZED PAIRS: Both cards highlighted in green with a connecting line between them */}
        {syncedPairs.length > 0 && (
          <div className="space-y-3">
            {!isFullySynced && (
              <div className="grid grid-cols-1 items-center lg:grid-cols-[minmax(0,1fr)_56px_minmax(0,1fr)] text-[11px] font-medium text-emerald-800 px-1">
                <div className="flex items-center justify-between">
                  <span>Patrimônio Oficial · Sincronizados ({syncedPairs.length})</span>
                  <span className="font-mono">Raiz 1</span>
                </div>
                <div className="hidden lg:block" />
                <div className="hidden lg:flex items-center justify-between">
                  <span>SISCOM Permanente · Sincronizados ({syncedLinkIds.size})</span>
                  <span className="font-mono">Raiz 2</span>
                </div>
              </div>
            )}

            <div className="space-y-3 max-h-[420px] overflow-y-auto pr-0.5">
              {syncedPairs.map(({ asset, links }) => (
                <div
                  key={asset.inventoryKey}
                  className="grid grid-cols-1 items-stretch lg:grid-cols-[minmax(0,1fr)_56px_minmax(0,1fr)]"
                >
                  {/* LEFT GREEN CARD: PATRIMÔNIO OFICIAL */}
                  <div
                    onClick={() => onSelectAsset(asset)}
                    className="cursor-pointer overflow-hidden rounded-lg border border-emerald-300 bg-emerald-50/75 transition-colors hover:bg-emerald-50 flex flex-col"
                  >
                    {isFullySynced && (
                      <div className="flex items-center justify-between border-b border-emerald-200 bg-emerald-100/70 px-3.5 py-2">
                        <div>
                          <div className="text-xs font-semibold text-emerald-950">
                            Patrimônio Oficial · Arrolamento / Localização 2026
                          </div>
                          <div className="text-[11px] text-emerald-800">
                            {family.patrimonioAssets.length}{' '}
                            {family.patrimonioAssets.length === 1
                              ? 'bem arrolado'
                              : 'bens arrolados'}{' '}
                            · sincronizado com o SISCOM
                          </div>
                        </div>
                        <span className="font-mono text-xs font-semibold tabular-nums text-emerald-900">
                          Raiz 1
                        </span>
                      </div>
                    )}

                    <div className="px-3.5 py-3 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono text-xs font-bold tabular-nums text-emerald-950 shrink-0">
                            Nº {asset.inventoryNumber}
                          </span>
                          <span className="text-emerald-300">·</span>
                          <span className="truncate text-xs font-medium text-emerald-900">
                            {asset.locationNormalized}
                          </span>
                        </div>
                        <span className="shrink-0 text-[11px] font-semibold text-emerald-800 whitespace-nowrap">
                          Sincronizado ({links.length} SISCOM)
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs text-emerald-950/90 leading-snug">
                        {asset.description}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-[11px] text-emerald-800/80">
                        <span className="font-mono tabular-nums">{asset.bookValueFormatted}</span>
                        {asset.conservationState && (
                          <>
                            <span>·</span>
                            <span>{asset.conservationState}</span>
                          </>
                        )}
                        {asset.isMissing && (
                          <>
                            <span>·</span>
                            <span className="font-semibold text-red-700">Em falta</span>
                          </>
                        )}
                        {asset.isInoperative && (
                          <>
                            <span>·</span>
                            <span className="font-semibold text-amber-800">Inoperante</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* CONNECTING GREEN LINE BETWEEN BOTH CARDS */}
                  <div
                    className="flex flex-col items-center justify-center py-1 lg:flex-row lg:py-0"
                    aria-hidden="true"
                  >
                    {/* Mobile vertical line */}
                    <div className="h-3 w-[2px] bg-emerald-500 lg:hidden" />
                    {/* Desktop horizontal line left half */}
                    <div className="hidden h-[2px] flex-1 bg-emerald-500 lg:block" />
                    <div
                      title={`Sincronizado · Nº ${asset.inventoryNumber}`}
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-emerald-400 bg-emerald-100 text-emerald-700"
                    >
                      <Link2 className="h-3.5 w-3.5" />
                    </div>
                    {/* Desktop horizontal line right half */}
                    <div className="hidden h-[2px] flex-1 bg-emerald-500 lg:block" />
                    {/* Mobile vertical line */}
                    <div className="h-3 w-[2px] bg-emerald-500 lg:hidden" />
                  </div>

                  {/* RIGHT GREEN CARD: SISCOM PERMANENTE */}
                  <div className="overflow-hidden rounded-lg border border-emerald-300 bg-emerald-50/75 flex flex-col">
                    {isFullySynced && (
                      <div className="flex items-center justify-between border-b border-emerald-200 bg-emerald-100/70 px-3.5 py-2">
                        <div>
                          <div className="text-xs font-semibold text-emerald-950">
                            SISCOM · Relatório de Estoque (Permanente)
                          </div>
                          <div className="text-[11px] text-emerald-800">
                            {links.length} {links.length === 1 ? 'registro' : 'registros'} ·{' '}
                            {links
                              .map((l) => formatSiscomEstado(l.record.estado).toLowerCase())
                              .join(' · ')}
                          </div>
                        </div>
                        <span className="font-mono text-xs font-semibold tabular-nums text-emerald-900">
                          Raiz 2
                        </span>
                      </div>
                    )}

                    <div className="divide-y divide-emerald-200/80 flex-1">
                      {links.map((link) => {
                        const rec = link.record;
                        const meta = MATCH_TYPE_META[link.matchType];
                        return (
                          <div key={rec.id} className="px-3.5 py-3">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-emerald-950 leading-snug">
                                  {rec.material}
                                </div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-emerald-900/80">
                                  <span className={getEstadoTextClass(rec.estado)}>
                                    {formatSiscomEstado(rec.estado)}
                                  </span>
                                  {rec.patrimonioKey && (
                                    <>
                                      <span>·</span>
                                      <span className="font-mono text-emerald-950">
                                        Pat. {rec.patrimonioRaw}
                                      </span>
                                    </>
                                  )}
                                  {rec.serialNormalized && (
                                    <>
                                      <span>·</span>
                                      <span className="font-mono text-emerald-950">
                                        Série {rec.serialRaw}
                                      </span>
                                    </>
                                  )}
                                  {(rec.marca || rec.modelo) && (
                                    <>
                                      <span>·</span>
                                      <span>
                                        {[rec.marca, rec.modelo].filter(Boolean).join(' / ')}
                                      </span>
                                    </>
                                  )}
                                  {rec.acauteladoPara && (
                                    <>
                                      <span>·</span>
                                      <span className="font-medium text-blue-800">
                                        Cautela: {rec.acauteladoPara}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => onSelectAsset(asset)}
                                  className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-emerald-800 hover:underline whitespace-nowrap"
                                  title="Abrir ficha do bem unificado"
                                >
                                  → Nº {asset.inventoryNumber}
                                  <ExternalLink className="h-3 w-3" />
                                </button>
                                {link.matchType === 'manual' && (
                                  <button
                                    type="button"
                                    onClick={() => onSetManualLink(rec.id, null)}
                                    className="rounded p-1 text-emerald-700 hover:bg-emerald-100 hover:text-red-700"
                                    title="Desfazer vínculo manual"
                                  >
                                    <Link2Off className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>

                            <div className="mt-1.5 text-[11px] font-medium text-emerald-800">
                              {meta.label} — {link.matchReason}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* REMAINING UNMATCHED / CONFLICT ITEMS (only shown when non-synced items exist) */}
        {!isFullySynced && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* LEFT ROOT: PATRIMÔNIO OFICIAL (SEM VÍNCULO) */}
            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
              <div className="border-b border-slate-200 bg-slate-50 px-3.5 py-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-900">
                      Patrimônio Oficial ·{' '}
                      {syncedPairs.length > 0
                        ? 'Sem vínculo no SISCOM'
                        : 'Arrolamento / Localização 2026'}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {patQ
                        ? `${filteredRemainingPatrimonio.length} de ${remainingPatrimonio.length} bens`
                        : `${remainingPatrimonio.length} ${remainingPatrimonio.length === 1 ? 'bem restante' : 'bens restantes'}`}
                      {syncedPairs.length > 0 && !patQ
                        ? ` (de ${family.patrimonioAssets.length} na categoria)`
                        : ''}
                    </div>
                  </div>
                  <span className="font-mono text-xs font-semibold tabular-nums text-slate-700 shrink-0">
                    Raiz 1
                  </span>
                </div>

                {remainingPatrimonio.length > 0 && (
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={panelPatQuery}
                      onChange={(e) => setPanelPatQuery(e.target.value)}
                      placeholder="Buscar no Patrimônio (nº, descrição, local)..."
                      aria-label="Buscar itens no Patrimônio Oficial desta categoria"
                      className="h-8 w-full rounded-md border border-slate-300 bg-white pl-8 pr-7 text-xs text-slate-900 placeholder:text-slate-400 focus:border-red-700 focus:outline-none"
                    />
                    {panelPatQuery && (
                      <button
                        type="button"
                        onClick={() => setPanelPatQuery('')}
                        aria-label="Limpar busca do Patrimônio"
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {remainingPatrimonio.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-slate-500">
                  {syncedPairs.length > 0
                    ? 'Todos os bens do Patrimônio Oficial nesta categoria já estão sincronizados acima.'
                    : 'Nenhum bem desta categoria encontrado no Arrolamento Patrimonial Oficial.'}
                </div>
              ) : filteredRemainingPatrimonio.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-slate-500">
                  Nenhum bem encontrado para &ldquo;{panelPatQuery}&rdquo;.
                </div>
              ) : (
                <div className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
                  {filteredRemainingPatrimonio.map((asset) => {
                    const hasConflict = (asset.siscomLinks || []).some(
                      (l) => l.matchType === 'conflito'
                    );

                    return (
                      <div
                        key={asset.inventoryKey}
                        onClick={() => onSelectAsset(asset)}
                        className="cursor-pointer px-3.5 py-2.5 transition-colors hover:bg-slate-50"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono text-xs font-bold tabular-nums text-slate-900 shrink-0">
                              Nº {asset.inventoryNumber}
                            </span>
                            <span className="text-slate-300">·</span>
                            <span className="truncate text-xs font-medium text-slate-700">
                              {asset.locationNormalized}
                            </span>
                          </div>
                          <div className="shrink-0 text-[11px]">
                            {hasConflict ? (
                              <span className="font-semibold text-red-700">Conflito SISCOM</span>
                            ) : (
                              <span className="text-slate-400">Só Patrimônio</span>
                            )}
                          </div>
                        </div>
                        <p className="mt-1 line-clamp-2 text-xs text-slate-700 leading-snug">
                          {asset.description}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500">
                          <span className="font-mono tabular-nums">{asset.bookValueFormatted}</span>
                          {asset.conservationState && (
                            <>
                              <span>·</span>
                              <span>{asset.conservationState}</span>
                            </>
                          )}
                          {asset.isMissing && (
                            <>
                              <span>·</span>
                              <span className="font-medium text-red-700">Em falta</span>
                            </>
                          )}
                          {asset.isInoperative && (
                            <>
                              <span>·</span>
                              <span className="font-medium text-amber-700">Inoperante</span>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* RIGHT ROOT: SISCOM PERMANENTE (SEM VÍNCULO / CONFLITOS) */}
            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
              <div className="border-b border-slate-200 bg-slate-50 px-3.5 py-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-900">
                      SISCOM ·{' '}
                      {syncedPairs.length > 0
                        ? 'Sem vínculo ou com conflito'
                        : 'Relatório de Estoque (Permanente)'}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {sisQ
                        ? `${filteredRemainingSiscom.length} de ${remainingSiscom.length} registros`
                        : `${remainingSiscom.length} ${remainingSiscom.length === 1 ? 'registro restante' : 'registros restantes'}`}
                      {!sisQ &&
                        (syncedPairs.length > 0
                          ? ` (de ${family.siscomPermanente.length} na categoria)`
                          : ` · ${Object.entries(family.siscomByEstado)
                              .map(([est, cnt]) => `${cnt} ${formatSiscomEstado(est).toLowerCase()}`)
                              .join(' · ')}`)}
                    </div>
                  </div>
                  <span className="font-mono text-xs font-semibold tabular-nums text-slate-700 shrink-0">
                    Raiz 2
                  </span>
                </div>

                {remainingSiscom.length > 0 && (
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={panelSisQuery}
                      onChange={(e) => setPanelSisQuery(e.target.value)}
                      placeholder="Buscar no SISCOM (material, marca, série, estado, cautela)..."
                      aria-label="Buscar itens no SISCOM desta categoria"
                      className="h-8 w-full rounded-md border border-slate-300 bg-white pl-8 pr-7 text-xs text-slate-900 placeholder:text-slate-400 focus:border-red-700 focus:outline-none"
                    />
                    {panelSisQuery && (
                      <button
                        type="button"
                        onClick={() => setPanelSisQuery('')}
                        aria-label="Limpar busca do SISCOM"
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {remainingSiscom.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-slate-500">
                  {syncedPairs.length > 0
                    ? 'Todos os itens do SISCOM nesta categoria já estão sincronizados acima.'
                    : 'Nenhum item Permanente desta categoria registrado no SISCOM.'}
                </div>
              ) : filteredRemainingSiscom.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-slate-500">
                  Nenhum registro do SISCOM encontrado para &ldquo;{panelSisQuery}&rdquo;.
                </div>
              ) : (
                <div className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
                  {filteredRemainingSiscom.map((link) => {
                    const rec = link.record;
                    const linkedAsset = link.matchedAssetKey
                      ? assetByKey.get(link.matchedAssetKey)
                      : undefined;
                    const meta = MATCH_TYPE_META[link.matchType];
                    const isPickerOpen = linkingRowId === rec.id;

                    return (
                      <div key={rec.id} className="px-3.5 py-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-slate-900 leading-snug">
                              {rec.material}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                              <span className={getEstadoTextClass(rec.estado)}>
                                {formatSiscomEstado(rec.estado)}
                              </span>
                              {rec.patrimonioKey && (
                                <>
                                  <span>·</span>
                                  <span className="font-mono text-slate-700">
                                    Pat. {rec.patrimonioRaw}
                                  </span>
                                </>
                              )}
                              {rec.serialNormalized && (
                                <>
                                  <span>·</span>
                                  <span className="font-mono text-slate-700">
                                    Série {rec.serialRaw}
                                  </span>
                                </>
                              )}
                              {(rec.marca || rec.modelo) && (
                                <>
                                  <span>·</span>
                                  <span>
                                    {[rec.marca, rec.modelo].filter(Boolean).join(' / ')}
                                  </span>
                                </>
                              )}
                              {rec.acauteladoPara && (
                                <>
                                  <span>·</span>
                                  <span className="text-blue-700">
                                    Cautela: {rec.acauteladoPara}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {linkedAsset && (
                              <button
                                type="button"
                                onClick={() => onSelectAsset(linkedAsset)}
                                className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-red-700 hover:underline whitespace-nowrap"
                                title="Abrir ficha do bem identificado pelo Nº de Série"
                              >
                                → Nº {linkedAsset.inventoryNumber}
                                <ExternalLink className="h-3 w-3" />
                              </button>
                            )}
                            {link.matchType === 'nao_vinculado' &&
                              family.patrimonioAssets.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setLinkingRowId(isPickerOpen ? null : rec.id)
                                  }
                                  className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap"
                                >
                                  <Link2 className="h-3 w-3" />
                                  Vincular
                                </button>
                              )}
                          </div>
                        </div>

                        <div className={`mt-1 text-[11px] ${meta.textClass}`}>
                          {meta.label}
                          {link.matchType !== 'nao_vinculado' && ` — ${link.matchReason}`}
                        </div>

                        {link.conflictNote && (
                          <div className="mt-1.5 rounded border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-800">
                            {link.conflictNote}
                          </div>
                        )}

                        {isPickerOpen && (
                          <div className="mt-2 flex flex-wrap items-center gap-2 rounded border border-slate-200 bg-slate-50 p-2 text-xs">
                            <span className="text-slate-600">Unir este item SISCOM ao bem:</span>
                            <select
                              defaultValue=""
                              onChange={(e) => {
                                if (e.target.value) {
                                  onSetManualLink(rec.id, e.target.value);
                                  setLinkingRowId(null);
                                }
                              }}
                              className="h-7 flex-1 min-w-[200px] rounded border border-slate-300 bg-white px-2 text-xs text-slate-800 focus:border-red-700 focus:outline-none"
                            >
                              <option value="">Selecionar bem do Patrimônio Oficial...</option>
                              {family.patrimonioAssets.map((a) => (
                                <option key={a.inventoryKey} value={a.inventoryKey}>
                                  Nº {a.inventoryNumber} ({a.locationNormalized}) —{' '}
                                  {a.description.slice(0, 60)}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => setLinkingRowId(null)}
                              className="text-xs text-slate-500 hover:text-slate-900"
                            >
                              Cancelar
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Root Separation Banner & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white p-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-semibold text-slate-900">Separação Raiz Ativa</span>
            <span>·</span>
            <span>Patrimônio Oficial (Arrolamento / Localização 2026)</span>
            <span>×</span>
            <span>SISCOM Estoque ({analysis.fileName})</span>
          </div>
          <p className="mt-1 text-xs text-slate-600 max-w-3xl">
            Os registros do SISCOM permanecem separados na origem e nunca poluem o arrolamento oficial.
            Apenas itens confirmados por <strong>Nº de Patrimônio</strong> ou{' '}
            <strong>Nº de Série</strong> são unificados automaticamente; os demais ficam em paralelo
            por categoria para conferência lado a lado.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                onUploadSiscomCsv(file);
                e.target.value = '';
              }
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Upload className="h-3.5 w-3.5" />
            Atualizar CSV SISCOM
          </button>
          <button
            type="button"
            onClick={() => exportSiscomReconciliationXlsx(analysis, assets)}
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-slate-900 px-3 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            Exportar Cruzamento (.xlsx)
          </button>
        </div>
      </div>

      {/* 4-Column Flat Hairline KPI Strip showing Root 1 vs Root 2 */}
      <div className="grid grid-cols-2 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="px-4 py-3">
          <div className="text-xs text-slate-500">Raiz 1 · Patrimônio Oficial</div>
          <div className="mt-1 font-display text-xl font-semibold tabular-nums text-slate-900">
            {assets.length.toLocaleString('pt-BR')}
            <span className="ml-1.5 font-sans text-xs font-normal text-slate-500">
              bens arrolados
            </span>
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-xs text-slate-500">Raiz 2 · SISCOM Permanente</div>
          <div className="mt-1 font-display text-xl font-semibold tabular-nums text-slate-900">
            {analysis.permanenteCount.toLocaleString('pt-BR')}
            <span className="ml-1.5 font-sans text-xs font-normal text-slate-500">
              · {analysis.sharedFamiliesCount} categorias em comum
            </span>
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-xs text-slate-500">Raiz 2 · SISCOM Consumo</div>
          <div className="mt-1 font-display text-xl font-semibold tabular-nums text-slate-900">
            {analysis.consumoCount.toLocaleString('pt-BR')}
            <span className="ml-1.5 font-sans text-xs font-normal text-slate-500">
              fora do arrolamento
            </span>
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-xs text-slate-500">Unificados com Certeza</div>
          <div className="mt-1 flex items-baseline gap-2 font-display text-xl font-semibold tabular-nums text-emerald-700">
            <span>{analysis.unifiedCount.toLocaleString('pt-BR')}</span>
            <span className="font-sans text-xs font-normal text-slate-500">
              ({analysis.unifiedUniqueAssetsCount} bens)
            </span>
            {analysis.conflictLinks.length > 0 && (
              <span className="font-sans text-xs font-semibold text-red-700">
                · {analysis.conflictLinks.length} conflitos
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Sub-Tabs Navigation & Search Bar */}
      <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                {
                  id: 'comparativo',
                  label: `Comparativo por Categoria (${analysis.families.length})`,
                },
                {
                  id: 'unificados',
                  label: `Unificados (${analysis.unifiedCount}) e Conflitos (${analysis.conflictLinks.length})`,
                },
                {
                  id: 'permanente',
                  label: `SISCOM · Permanente (${analysis.permanenteCount.toLocaleString('pt-BR')})`,
                },
                {
                  id: 'consumo',
                  label: `SISCOM · Consumo (${analysis.consumoCount.toLocaleString('pt-BR')})`,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setSubTab(tab.id);
                  setRawPage(1);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  subTab === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setRawPage(1);
              }}
              placeholder="Filtrar por material, motosserra, série, nº patrimônio, cautela..."
              className="h-9 w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-red-700 focus:outline-none"
            />
          </div>
        </div>

        {/* Context-specific filter row */}
        {subTab === 'comparativo' && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-slate-500 mr-1">Exibir:</span>
              {(
                [
                  { id: 'ambas', label: `Presentes nas duas bases (${analysis.sharedFamiliesCount})` },
                  { id: 'todas', label: `Todas categorias (${analysis.families.length})` },
                  { id: 'so_patrimonio', label: 'Apenas no Patrimônio Oficial' },
                  { id: 'so_siscom', label: 'Apenas no SISCOM Permanente' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFamilyScope(opt.id)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    familyScope === opt.id
                      ? 'border-red-700 bg-red-50 text-red-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-slate-400">
              Clique em uma categoria para abrir o comparativo lado a lado (Patrimônio × SISCOM)
            </span>
          </div>
        )}

        {(subTab === 'permanente' || subTab === 'consumo') && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={tipoFilter}
                onChange={(e) => {
                  setTipoFilter(e.target.value);
                  setRawPage(1);
                }}
                aria-label="Filtrar por tipo SISCOM"
                className="h-8 rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-700"
              >
                <option value="all">Todos tipos (OPE / ADM / SAU / DC)</option>
                {Object.keys(analysis.byTipo)
                  .sort()
                  .map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
              </select>

              <select
                value={estadoFilter}
                onChange={(e) => {
                  setEstadoFilter(e.target.value);
                  setRawPage(1);
                }}
                aria-label="Filtrar por estado SISCOM"
                className="h-8 rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-700"
              >
                <option value="all">Todos estados</option>
                {Object.keys(analysis.byEstado)
                  .sort()
                  .map((est) => (
                    <option key={est} value={est}>
                      {formatSiscomEstado(est)}
                    </option>
                  ))}
              </select>

              {subTab === 'permanente' && (
                <select
                  value={linkFilter}
                  onChange={(e) => {
                    setLinkFilter(e.target.value);
                    setRawPage(1);
                  }}
                  aria-label="Filtrar por vínculo com Patrimônio"
                  className="h-8 rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-700"
                >
                  <option value="all">Todos vínculos</option>
                  <option value="unificado">Unificados com certeza</option>
                  <option value="conflito">Com conflito (Patrimônio × Série)</option>
                  <option value="sem_vinculo">Sem vínculo direto</option>
                </select>
              )}
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600 select-none">
              <input
                type="checkbox"
                checked={subTab === 'consumo' ? consumoGrouped : groupIdentical}
                onChange={(e) =>
                  subTab === 'consumo'
                    ? setConsumoGrouped(e.target.checked)
                    : setGroupIdentical(e.target.checked)
                }
                className="h-3.5 w-3.5 rounded border-slate-300 text-red-700 focus:ring-red-700"
              />
              <span>Agrupar por material e estado (resumo quantitativo)</span>
            </label>
          </div>
        )}
      </div>

      {/* TAB 1: SIDE-BY-SIDE CATEGORY COMPARISON */}
      {subTab === 'comparativo' && (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="grid grid-cols-12 border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-[11px] font-medium uppercase tracking-wider text-slate-500">
            <div className="col-span-4">Categoria / Família de Equipamento</div>
            <div className="col-span-2 text-right">Patrimônio Oficial</div>
            <div className="col-span-2 text-right">SISCOM Permanente</div>
            <div className="col-span-2 text-right">Unificados</div>
            <div className="col-span-2 text-right">Estado no SISCOM</div>
          </div>

          {filteredFamilies.length === 0 ? (
            <div className="px-6 py-12 text-center text-sm text-slate-500">
              Nenhuma categoria encontrada para o filtro atual.
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {filteredFamilies.map((fam) => {
                const isExpanded = expandedFamilyKey === fam.familyKey;
                const opCount = fam.siscomByEstado['operando'] || 0;
                const inopCount =
                  (fam.siscomByEstado['inoperante'] || 0) +
                  (fam.siscomByEstado['imprestavel'] || 0);
                const isCategoryFullySynced =
                  fam.patrimonioAssets.length > 0 &&
                  fam.siscomPermanente.length > 0 &&
                  fam.conflictCount === 0 &&
                  fam.patrimonioOnlyCount === 0 &&
                  fam.siscomUnmatchedCount === 0 &&
                  fam.unifiedAssetKeys.length > 0;

                return (
                  <div key={fam.familyKey}>
                    <button
                      type="button"
                      onClick={() => {
                        setExpandedFamilyKey(isExpanded ? null : fam.familyKey);
                        setPanelPatQuery('');
                        setPanelSisQuery('');
                        setLinkingRowId(null);
                      }}
                      className={`grid w-full grid-cols-12 items-center px-4 py-3 text-left text-sm transition-colors ${
                        isCategoryFullySynced
                          ? isExpanded
                            ? 'bg-emerald-100/80 hover:bg-emerald-100'
                            : 'bg-emerald-50/85 hover:bg-emerald-100/70'
                          : isExpanded
                            ? 'bg-slate-50/90 hover:bg-slate-50'
                            : 'bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="col-span-4 flex items-center gap-2 min-w-0 pr-2">
                        {isExpanded ? (
                          <ChevronDown
                            className={`h-4 w-4 shrink-0 ${
                              isCategoryFullySynced ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          />
                        ) : (
                          <ChevronRight
                            className={`h-4 w-4 shrink-0 ${
                              isCategoryFullySynced ? 'text-emerald-600' : 'text-slate-400'
                            }`}
                          />
                        )}
                        <div className="min-w-0">
                          <div
                            className={`truncate ${
                              isCategoryFullySynced
                                ? 'font-semibold text-emerald-950'
                                : 'font-medium text-slate-900'
                            }`}
                          >
                            {fam.familyLabel}
                          </div>
                          {isCategoryFullySynced ? (
                            <div className="text-[11px] font-medium text-emerald-700">
                              100% sincronizado entre Patrimônio Oficial e SISCOM
                            </div>
                          ) : fam.conflictCount > 0 ? (
                            <div className="text-[11px] font-medium text-red-700">
                              {fam.conflictCount} conflito(s) Patrimônio × Série
                            </div>
                          ) : null}
                        </div>
                      </div>

                      <div
                        className={`col-span-2 text-right font-mono text-sm tabular-nums ${
                          isCategoryFullySynced
                            ? 'font-semibold text-emerald-950'
                            : 'text-slate-900'
                        }`}
                      >
                        {fam.patrimonioAssets.length}
                      </div>

                      <div
                        className={`col-span-2 text-right font-mono text-sm tabular-nums ${
                          isCategoryFullySynced
                            ? 'font-semibold text-emerald-950'
                            : 'text-slate-900'
                        }`}
                      >
                        {fam.siscomPermanente.length}
                      </div>

                      <div className="col-span-2 text-right font-mono text-xs tabular-nums">
                        {fam.unifiedAssetKeys.length > 0 ? (
                          <span
                            className={`font-semibold ${
                              isCategoryFullySynced ? 'text-emerald-800' : 'text-emerald-700'
                            }`}
                          >
                            {fam.unifiedAssetKeys.length} certo(s)
                            {isCategoryFullySynced ? ' · 100%' : ''}
                          </span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </div>

                      <div className="col-span-2 text-right text-xs tabular-nums">
                        {fam.siscomPermanente.length === 0 ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <span>
                            <span className="text-emerald-700 font-medium">{opCount} op.</span>
                            {inopCount > 0 && (
                              <span className="text-amber-700"> · {inopCount} inop/imp.</span>
                            )}
                          </span>
                        )}
                      </div>
                    </button>

                    {isExpanded && renderFamilySplitDetail(fam)}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: UNIFIED WITH CERTAINTY + CONFLICTS */}
      {subTab === 'unificados' && (
        <div className="space-y-4">
          {/* Detected Conflicts Section */}
          {filteredConflicts.length > 0 && (
            <div className="overflow-hidden rounded-lg border border-red-200 bg-white">
              <div className="flex items-center justify-between gap-3 border-b border-red-200 bg-red-50 px-4 py-3">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-red-700 shrink-0" />
                  <div>
                    <h3 className="text-sm font-semibold text-red-900">
                      Conflitos Detectados entre SISCOM e Patrimônio Oficial ({filteredConflicts.length})
                    </h3>
                    <p className="text-xs text-red-700">
                      O número de Patrimônio digitado no SISCOM diverge do Número de Série ou da
                      categoria real no arrolamento oficial. Não foram fundidos silenciosamente.
                    </p>
                  </div>
                </div>
              </div>

              <div className="divide-y divide-red-100">
                {filteredConflicts.map((link) => {
                  const serAsset = link.matchedAssetKey
                    ? assetByKey.get(link.matchedAssetKey)
                    : undefined;
                  const patAsset = link.conflictAssetKey
                    ? assetByKey.get(link.conflictAssetKey)
                    : undefined;

                  return (
                    <div key={link.record.id} className="px-4 py-3 text-xs space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-semibold text-slate-900">
                          {link.record.material}
                          <span className="ml-2 font-mono font-normal text-slate-500">
                            Linha {link.record.rowIndex} · SISCOM Pat. {link.record.patrimonioRaw || '—'} · Série{' '}
                            {link.record.serialRaw || '—'}
                          </span>
                        </div>
                        <span className={getEstadoTextClass(link.record.estado)}>
                          SISCOM: {formatSiscomEstado(link.record.estado)}
                        </span>
                      </div>
                      <p className="text-red-800">{link.conflictNote}</p>
                      <div className="flex flex-wrap items-center gap-4 pt-0.5">
                        {patAsset && (
                          <button
                            type="button"
                            onClick={() => onSelectAsset(patAsset)}
                            className="inline-flex items-center gap-1 font-mono font-medium text-slate-700 hover:text-red-700 hover:underline"
                          >
                            Ver Patrimônio digitado (Nº {patAsset.inventoryNumber})
                            <ExternalLink className="h-3 w-3" />
                          </button>
                        )}
                        {serAsset && (
                          <button
                            type="button"
                            onClick={() => onSelectAsset(serAsset)}
                            className="inline-flex items-center gap-1 font-mono font-medium text-emerald-700 hover:underline"
                          >
                            Ver bem real pelo Nº de Série (Nº {serAsset.inventoryNumber})
                            <ExternalLink className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Certain Unifications Table */}
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Itens Unificados com Certeza ({unifiedLinks.length} registros SISCOM)
                </h3>
              </div>
              <span className="text-xs text-slate-500">
                Clique em qualquer linha para abrir a ficha completa do bem
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-medium uppercase tracking-wider text-slate-500">
                    <th className="px-3.5 py-2.5 whitespace-nowrap">Nº Invent. (Raiz 1)</th>
                    <th className="px-3.5 py-2.5">Patrimônio Oficial · Descrição / Local</th>
                    <th className="px-3.5 py-2.5">SISCOM (Raiz 2) · Material / Série / Marca</th>
                    <th className="px-3.5 py-2.5 whitespace-nowrap">Estado SISCOM</th>
                    <th className="px-3.5 py-2.5">Critério de Certeza</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {unifiedLinks.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-6 py-10 text-center text-slate-500">
                        Nenhum item unificado corresponde à busca.
                      </td>
                    </tr>
                  ) : (
                    unifiedLinks.map((link) => {
                      const asset = link.matchedAssetKey
                        ? assetByKey.get(link.matchedAssetKey)
                        : undefined;
                      const meta = MATCH_TYPE_META[link.matchType];

                      return (
                        <tr
                          key={link.record.id}
                          onClick={() => asset && onSelectAsset(asset)}
                          className="cursor-pointer transition-colors hover:bg-slate-50"
                        >
                          <td className="px-3.5 py-2.5 align-top font-mono text-sm font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                            {asset ? `Nº ${asset.inventoryNumber}` : '—'}
                          </td>
                          <td className="px-3.5 py-2.5 align-top max-w-xs">
                            <div className="font-medium text-slate-900 line-clamp-2">
                              {asset?.description || '—'}
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-500">
                              Local: {asset?.locationNormalized || '—'}
                              {asset?.isMissing && (
                                <span className="ml-1.5 font-medium text-red-700">· Em falta</span>
                              )}
                            </div>
                          </td>
                          <td className="px-3.5 py-2.5 align-top max-w-xs">
                            <div className="font-medium text-slate-800">{link.record.material}</div>
                            <div className="mt-0.5 text-[11px] text-slate-500">
                              {[
                                link.record.marca,
                                link.record.modelo,
                                link.record.serialNormalized
                                  ? `Série ${link.record.serialRaw}`
                                  : '',
                                link.record.acauteladoPara
                                  ? `Cautela: ${link.record.acauteladoPara}`
                                  : '',
                              ]
                                .filter(Boolean)
                                .join(' · ') || 'Sem marca/série complementar'}
                            </div>
                          </td>
                          <td className="px-3.5 py-2.5 align-top whitespace-nowrap">
                            <span className={getEstadoTextClass(link.record.estado)}>
                              {formatSiscomEstado(link.record.estado)}
                            </span>
                            <div className="text-[11px] text-slate-400">{link.record.tipo}</div>
                          </td>
                          <td className="px-3.5 py-2.5 align-top">
                            <div className={meta.textClass}>{meta.label}</div>
                            <div className="mt-0.5 text-[11px] text-slate-500">
                              {link.matchReason}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3 & 4: RAW SISCOM PERMANENTE / RAW SISCOM CONSUMO */}
      {(subTab === 'permanente' || subTab === 'consumo') && (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
            <div className="flex items-center gap-2 font-semibold text-slate-800">
              <Layers className="h-3.5 w-3.5 text-slate-500" />
              <span>
                {subTab === 'permanente'
                  ? 'SISCOM · Materiais Permanentes (Base Raiz)'
                  : 'SISCOM · Materiais de Consumo (Segregados do Patrimônio Oficial)'}
              </span>
            </div>
            <span className="font-mono tabular-nums text-slate-500">
              {rawFilteredLinks.length.toLocaleString('pt-BR')} registros
              {(subTab === 'consumo' ? consumoGrouped : groupIdentical) &&
                ` · ${groupedRawSummary.length.toLocaleString('pt-BR')} tipos distintos`}
            </span>
          </div>

          {(subTab === 'consumo' ? consumoGrouped : groupIdentical) ? (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-medium uppercase tracking-wider text-slate-500">
                    <th className="px-3.5 py-2.5">Material (SISCOM)</th>
                    <th className="px-3.5 py-2.5 whitespace-nowrap">Tipo · Subtipo</th>
                    <th className="px-3.5 py-2.5 text-right whitespace-nowrap">Qtde</th>
                    {subTab === 'permanente' && (
                      <th className="px-3.5 py-2.5 text-right whitespace-nowrap">Unificados</th>
                    )}
                    <th className="px-3.5 py-2.5">Distribuição por Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {groupedRawSummary.length === 0 ? (
                    <tr>
                      <td
                        colSpan={subTab === 'permanente' ? 5 : 4}
                        className="px-6 py-10 text-center text-slate-500"
                      >
                        Nenhum registro encontrado para os filtros aplicados.
                      </td>
                    </tr>
                  ) : (
                    groupedRawSummary.map((row) => (
                      <tr key={row.key} className="hover:bg-slate-50">
                        <td className="px-3.5 py-2.5 font-medium text-slate-900">
                          {row.material}
                          {row.acautelados.size > 0 && (
                            <div className="mt-0.5 text-[11px] font-normal text-blue-700">
                              Acautelado: {Array.from(row.acautelados).slice(0, 3).join(', ')}
                              {row.acautelados.size > 3
                                ? ` (+${row.acautelados.size - 3})`
                                : ''}
                            </div>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-600 whitespace-nowrap">
                          <span className="font-mono font-medium text-slate-700">{row.tipo}</span>
                          <span className="mx-1.5 text-slate-300">·</span>
                          <span>{row.subtipo}</span>
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono font-semibold tabular-nums text-slate-900">
                          {row.total.toLocaleString('pt-BR')}
                        </td>
                        {subTab === 'permanente' && (
                          <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">
                            {row.unifiedCount > 0 ? (
                              <span className="font-semibold text-emerald-700">
                                {row.unifiedCount}
                              </span>
                            ) : (
                              <span className="text-slate-400">0</span>
                            )}
                          </td>
                        )}
                        <td className="px-3.5 py-2.5 text-slate-600">
                          {Object.entries(row.byEstado)
                            .sort((a, b) => b[1] - a[1])
                            .map(([est, cnt], i) => (
                              <span key={est}>
                                {i > 0 && <span className="mx-1.5 text-slate-300">·</span>}
                                <span className={getEstadoTextClass(est)}>
                                  {cnt} {formatSiscomEstado(est).toLowerCase()}
                                </span>
                              </span>
                            ))}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-medium uppercase tracking-wider text-slate-500">
                      <th className="px-3.5 py-2.5 whitespace-nowrap">Patrimônio / Série</th>
                      <th className="px-3.5 py-2.5">Material · Marca / Modelo</th>
                      <th className="px-3.5 py-2.5 whitespace-nowrap">Tipo · Subtipo</th>
                      <th className="px-3.5 py-2.5 whitespace-nowrap">Estado</th>
                      <th className="px-3.5 py-2.5">Acautelado / Unidade</th>
                      {subTab === 'permanente' && (
                        <th className="px-3.5 py-2.5 whitespace-nowrap">Vínculo Patrimônio</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pagedRawLinks.length === 0 ? (
                      <tr>
                        <td
                          colSpan={subTab === 'permanente' ? 6 : 5}
                          className="px-6 py-10 text-center text-slate-500"
                        >
                          Nenhum registro encontrado.
                        </td>
                      </tr>
                    ) : (
                      pagedRawLinks.map((link) => {
                        const rec = link.record;
                        const matched = link.matchedAssetKey
                          ? assetByKey.get(link.matchedAssetKey)
                          : undefined;
                        const meta = MATCH_TYPE_META[link.matchType];

                        return (
                          <tr key={rec.id} className="hover:bg-slate-50">
                            <td className="px-3.5 py-2 align-top font-mono whitespace-nowrap">
                              <div className="text-slate-900">
                                {rec.patrimonioKey ? `Pat. ${rec.patrimonioRaw}` : '—'}
                              </div>
                              {rec.serialNormalized && (
                                <div className="text-[11px] text-slate-500">
                                  Série {rec.serialRaw}
                                </div>
                              )}
                            </td>
                            <td className="px-3.5 py-2 align-top">
                              <div className="font-medium text-slate-900">{rec.material}</div>
                              {(rec.marca || rec.modelo) && (
                                <div className="text-[11px] text-slate-500">
                                  {[rec.marca, rec.modelo].filter(Boolean).join(' / ')}
                                </div>
                              )}
                            </td>
                            <td className="px-3.5 py-2 align-top whitespace-nowrap text-slate-600">
                              <span className="font-mono font-medium text-slate-700">
                                {rec.tipo}
                              </span>
                              <span className="mx-1 text-slate-300">·</span>
                              <span>{rec.subtipo}</span>
                            </td>
                            <td className="px-3.5 py-2 align-top whitespace-nowrap">
                              <span className={getEstadoTextClass(rec.estado)}>
                                {formatSiscomEstado(rec.estado)}
                              </span>
                            </td>
                            <td className="px-3.5 py-2 align-top text-slate-600">
                              {rec.acauteladoPara ? (
                                <div className="font-medium text-blue-700">
                                  {rec.acauteladoPara}
                                </div>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                              {rec.unidade &&
                                !rec.unidade.includes('10º GBM') && (
                                  <div className="text-[11px] text-amber-700">{rec.unidade}</div>
                                )}
                            </td>
                            {subTab === 'permanente' && (
                              <td className="px-3.5 py-2 align-top whitespace-nowrap">
                                {matched ? (
                                  <button
                                    type="button"
                                    onClick={() => onSelectAsset(matched)}
                                    className={`inline-flex items-center gap-1 hover:underline ${meta.textClass}`}
                                  >
                                    Nº {matched.inventoryNumber}
                                    <ExternalLink className="h-3 w-3" />
                                  </button>
                                ) : (
                                  <span className="text-slate-400">Sem vínculo</span>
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
              <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
                <span className="tabular-nums">
                  Mostrando{' '}
                  <strong>
                    {rawFilteredLinks.length === 0 ? 0 : (safeRawPage - 1) * rawPageSize + 1}–
                    {Math.min(safeRawPage * rawPageSize, rawFilteredLinks.length)}
                  </strong>{' '}
                  de <strong>{rawFilteredLinks.length.toLocaleString('pt-BR')}</strong>
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeRawPage <= 1}
                    onClick={() => setRawPage((p) => Math.max(1, p - 1))}
                    className="inline-flex h-7 items-center gap-1 rounded border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 whitespace-nowrap shrink-0"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Anterior
                  </button>
                  <span className="px-2 font-mono tabular-nums">
                    {safeRawPage} / {rawTotalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeRawPage >= rawTotalPages}
                    onClick={() => setRawPage((p) => Math.min(rawTotalPages, p + 1))}
                    className="inline-flex h-7 items-center gap-1 rounded border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 whitespace-nowrap shrink-0"
                  >
                    Próxima
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
