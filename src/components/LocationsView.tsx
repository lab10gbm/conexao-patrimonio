import { useMemo, useState } from 'react';
import { ArrowRight, Building2, CheckCircle2, Search, X } from 'lucide-react';
import type { CellColorRule, CorrelatedAsset } from '../types/inventory';
import { formatBRLCurrency, stripAccents } from '../utils/spreadsheetParser';

interface LocationsViewProps {
  assets: CorrelatedAsset[];
  colorRules: CellColorRule[];
  onOpenLocationInTable: (locationNormalized: string) => void;
  onSelectAsset: (asset: CorrelatedAsset) => void;
}

interface LocationSummary {
  location: string;
  items: CorrelatedAsset[];
  totalValue: number;
  missingCount: number;
  inopCount: number;
  checkedCount: number;
  rawVariants: string[];
}

export function LocationsView({
  assets,
  colorRules,
  onOpenLocationInTable,
  onSelectAsset,
}: LocationsViewProps) {
  const [query, setQuery] = useState('');
  const [itemQuery, setItemQuery] = useState('');
  const [sortBy, setSortBy] = useState<'count' | 'alpha' | 'value' | 'alerts'>('count');
  const [selectedLoc, setSelectedLoc] = useState<string | null>(null);

  const colorRuleByHex = useMemo(
    () => new Map(colorRules.map((r) => [r.hex.toUpperCase(), r])),
    [colorRules]
  );

  const summaries = useMemo(() => {
    const map = new Map<string, LocationSummary>();
    for (const asset of assets) {
      const key = asset.locationNormalized;
      let group = map.get(key);
      if (!group) {
        group = {
          location: key,
          items: [],
          totalValue: 0,
          missingCount: 0,
          inopCount: 0,
          checkedCount: 0,
          rawVariants: [],
        };
        map.set(key, group);
      }
      group.items.push(asset);
      if (asset.bookValue !== null) group.totalValue += asset.bookValue;
      if (asset.isMissing) group.missingCount += 1;
      if (asset.isInoperative) group.inopCount += 1;
      if (asset.manualOverride?.checkedAt) group.checkedCount += 1;
      if (asset.locationRaw && !group.rawVariants.includes(asset.locationRaw)) {
        group.rawVariants.push(asset.locationRaw);
      }
    }

    const qNorm = stripAccents(query.trim()).toLowerCase();
    const list = Array.from(map.values()).filter((g) => {
      if (!qNorm) return true;
      if (stripAccents(g.location).toLowerCase().includes(qNorm)) return true;
      return g.rawVariants.some((v) => stripAccents(v).toLowerCase().includes(qNorm));
    });

    list.sort((a, b) => {
      switch (sortBy) {
        case 'count':
          return b.items.length - a.items.length || a.location.localeCompare(b.location, 'pt-BR');
        case 'alpha':
          return a.location.localeCompare(b.location, 'pt-BR');
        case 'value':
          return b.totalValue - a.totalValue;
        case 'alerts':
          return (
            b.missingCount +
            b.inopCount -
            (a.missingCount + a.inopCount) || b.items.length - a.items.length
          );
      }
    });

    return list;
  }, [assets, query, sortBy]);

  const activeSummary = useMemo(() => {
    if (!selectedLoc) return summaries[0] || null;
    return summaries.find((s) => s.location === selectedLoc) || summaries[0] || null;
  }, [summaries, selectedLoc]);

  const filteredActiveItems = useMemo(() => {
    if (!activeSummary) return [];
    const q = stripAccents(itemQuery.trim()).toLowerCase();
    if (!q) return activeSummary.items;
    return activeSummary.items.filter(
      (a) =>
        a.inventoryKey.toLowerCase().includes(q) ||
        a.inventoryNumber.toLowerCase().includes(q) ||
        stripAccents(a.description).toLowerCase().includes(q) ||
        stripAccents(a.observations).toLowerCase().includes(q) ||
        stripAccents(a.aapatSei).toLowerCase().includes(q) ||
        stripAccents(a.conservationState).toLowerCase().includes(q)
    );
  }, [activeSummary, itemQuery]);

  return (
    <div className="space-y-4">
      {/* Top search & sort toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar setor, sala, viatura ou destacamento (ex: ODONTO, ABSL-152, DMOP, NÁUTICA)..."
            className="h-9 w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-red-700 focus:outline-none focus:ring-2 focus:ring-red-700/15"
          />
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-500">Ordenar:</span>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="h-9 rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-800 focus:border-red-700 focus:outline-none"
          >
            <option value="count">Mais bens</option>
            <option value="alpha">Ordem alfabética</option>
            <option value="value">Maior valor contábil</option>
            <option value="alerts">Mais alertas</option>
          </select>
        </div>
      </div>

      {/* Master-Detail Split Layout for fast room-by-room inspection */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Sector Directory */}
        <div className="lg:col-span-5 overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-medium text-slate-500">
            <span>SETORES E VIATURAS ({summaries.length})</span>
            <span>ITENS</span>
          </div>
          <div className="max-h-[620px] divide-y divide-slate-100 overflow-y-auto">
            {summaries.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                Nenhuma localização corresponde à busca.
              </div>
            ) : (
              summaries.map((group) => {
                const isSelected = activeSummary?.location === group.location;
                const alerts = group.missingCount + group.inopCount;
                return (
                  <button
                    key={group.location}
                    type="button"
                    onClick={() => {
                      setSelectedLoc(group.location);
                      setItemQuery('');
                    }}
                    className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                      isSelected ? 'bg-slate-900 text-white' : 'hover:bg-slate-50 text-slate-800'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Building2
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isSelected ? 'text-red-400' : 'text-slate-400'
                          }`}
                        />
                        <span className="truncate text-sm font-medium">{group.location}</span>
                      </div>
                      <div
                        className={`mt-0.5 pl-5.5 text-xs tabular-nums ${
                          isSelected ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        {formatBRLCurrency(group.totalValue)}
                        {alerts > 0 && (
                          <span className={isSelected ? ' text-amber-300' : ' text-red-700'}>
                            {' '}
                            · {alerts} {alerts === 1 ? 'alerta' : 'alertas'}
                          </span>
                        )}
                        {group.checkedCount > 0 && (
                          <span> · {group.checkedCount} conferidos</span>
                        )}
                      </div>
                    </div>
                    <span
                      className={`font-mono text-sm font-semibold tabular-nums shrink-0 ${
                        isSelected ? 'text-white' : 'text-slate-700'
                      }`}
                    >
                      {group.items.length}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Sector Inspection Roster */}
        <div className="lg:col-span-7 overflow-hidden rounded-lg border border-slate-200 bg-white">
          {activeSummary ? (
            <>
              <div className="border-b border-slate-200 bg-slate-50 px-5 py-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-semibold text-slate-900">
                      {activeSummary.location}
                    </h2>
                    <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
                      {itemQuery.trim()
                        ? `${filteredActiveItems.length} de ${activeSummary.items.length} bens`
                        : `${activeSummary.items.length} ${activeSummary.items.length === 1 ? 'bem patrimonial' : 'bens patrimoniais'}`}{' '}
                      · Valor total: {formatBRLCurrency(activeSummary.totalValue)}
                      {activeSummary.rawVariants.length > 1 && (
                        <span> · Grafias unificadas: {activeSummary.rawVariants.join(', ')}</span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenLocationInTable(activeSummary.location)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap shrink-0"
                  >
                    Abrir na Consulta Central
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={itemQuery}
                    onChange={(e) => setItemQuery(e.target.value)}
                    placeholder={`Buscar item em ${activeSummary.location} (nº inventário, descrição, AAPat, observação)...`}
                    aria-label={`Buscar itens dentro de ${activeSummary.location}`}
                    className="h-8 w-full rounded-md border border-slate-300 bg-white pl-8 pr-7 text-xs text-slate-900 placeholder:text-slate-400 focus:border-red-700 focus:outline-none"
                  />
                  {itemQuery && (
                    <button
                      type="button"
                      onClick={() => setItemQuery('')}
                      aria-label="Limpar busca de itens"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="max-h-[520px] divide-y divide-slate-100 overflow-y-auto">
                {filteredActiveItems.length === 0 ? (
                  <div className="px-5 py-10 text-center text-xs text-slate-500">
                    Nenhum bem encontrado em {activeSummary.location} para &ldquo;{itemQuery}&rdquo;.
                  </div>
                ) : (
                  filteredActiveItems.map((asset) => {
                  const rule = asset.cellColorHex
                    ? colorRuleByHex.get(asset.cellColorHex.toUpperCase())
                    : undefined;
                  return (
                    <div
                      key={asset.inventoryKey}
                      onClick={() => onSelectAsset(asset)}
                      style={
                        asset.cellColorHex
                          ? { backgroundColor: `${asset.cellColorHex}40` }
                          : undefined
                      }
                      className="flex cursor-pointer items-start justify-between gap-4 px-5 py-3 hover:bg-slate-100/80 transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                            Nº {asset.inventoryNumber}
                          </span>
                          {asset.cellColorHex && (
                            <span className="inline-flex items-center gap-1 text-xs text-slate-700">
                              <span
                                className="inline-block h-2.5 w-2.5 rounded-[2px] border border-black/20"
                                style={{ backgroundColor: asset.cellColorHex }}
                              />
                              <span>{rule ? rule.name : asset.cellColorHex}</span>
                            </span>
                          )}
                          {asset.manualOverride?.checkedAt && (
                            <span className="inline-flex items-center gap-1 text-xs text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Conferido
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-sm text-slate-800 leading-snug">
                          {asset.description}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-x-2 text-xs text-slate-500">
                          {asset.conservationState && <span>{asset.conservationState}</span>}
                          {asset.isMissing && (
                            <span className="font-medium text-red-700">· Em falta</span>
                          )}
                          {asset.isWriteOffProcess && (
                            <span className="font-medium text-purple-700">· Em baixa</span>
                          )}
                          {asset.isInoperative && (
                            <span className="font-medium text-amber-700">· Inoperante</span>
                          )}
                          {asset.observations && (
                            <span className="truncate max-w-md">· {asset.observations}</span>
                          )}
                        </div>
                      </div>
                      <div className="text-right font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap shrink-0">
                        {asset.bookValueFormatted}
                      </div>
                    </div>
                  );
                })
                )}
              </div>
            </>
          ) : (
            <div className="p-8 text-center text-sm text-slate-500">
              Selecione uma localização para visualizar os bens patrimoniais.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
