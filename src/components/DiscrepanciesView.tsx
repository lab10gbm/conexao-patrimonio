import { useMemo, useState } from 'react';
import type { CorrelatedAsset } from '../types/inventory';
import { formatBRLCurrency } from '../utils/spreadsheetParser';

type AuditCategory =
  | 'missing'
  | 'no_location'
  | 'single_source'
  | 'write_off'
  | 'inop'
  | 'loaned'
  | 'mismatch';

interface DiscrepanciesViewProps {
  assets: CorrelatedAsset[];
  onSelectAsset: (asset: CorrelatedAsset) => void;
}

export function DiscrepanciesView({ assets, onSelectAsset }: DiscrepanciesViewProps) {
  const [category, setCategory] = useState<AuditCategory>('missing');

  const buckets = useMemo(() => {
    const missing: CorrelatedAsset[] = [];
    const noLocation: CorrelatedAsset[] = [];
    const singleSource: CorrelatedAsset[] = [];
    const writeOff: CorrelatedAsset[] = [];
    const inop: CorrelatedAsset[] = [];
    const loaned: CorrelatedAsset[] = [];
    const mismatch: CorrelatedAsset[] = [];

    for (const a of assets) {
      if (a.isMissing) missing.push(a);
      if (a.isLocationUnknown) noLocation.push(a);
      if (a.missingFromLocationSheet || a.missingFromAnnualInventory) singleSource.push(a);
      if (a.isWriteOffProcess) writeOff.push(a);
      if (a.isInoperative) inop.push(a);
      if (a.isLoaned) loaned.push(a);
      if (a.hasSerialMismatch || a.hasDescriptionDiff) mismatch.push(a);
    }

    return { missing, noLocation, singleSource, writeOff, inop, loaned, mismatch };
  }, [assets]);

  const tabs: { id: AuditCategory; label: string; count: number; description: string }[] = [
    {
      id: 'missing',
      label: 'Em Falta',
      count: buckets.missing.length,
      description: 'Itens sinalizados como FALTA, não encontrados ou extraviados nas planilhas.',
    },
    {
      id: 'no_location',
      label: 'Sem Localização',
      count: buckets.noLocation.length,
      description: 'Bens sem setor físico informado ou marcados com "?" / em branco.',
    },
    {
      id: 'single_source',
      label: 'Apenas em 1 Planilha',
      count: buckets.singleSource.length,
      description:
        'Itens presentes na planilha de Localização mas ausentes no DGPAT14, ou vice-versa.',
    },
    {
      id: 'write_off',
      label: 'Em Processo de Baixa',
      count: buckets.writeOff.length,
      description: 'Bens em desincorporação, processo de baixa ou segregados para descarte.',
    },
    {
      id: 'inop',
      label: 'Inoperantes',
      count: buckets.inop.length,
      description: 'Equipamentos quebrados, inoperantes ou classificados como inservíveis.',
    },
    {
      id: 'loaned',
      label: 'Acautelados',
      count: buckets.loaned.length,
      description: 'Bens sob cautela ou transferidos temporariamente.',
    },
    {
      id: 'mismatch',
      label: 'Divergência N/S ou Descrição',
      count: buckets.mismatch.length,
      description: 'Diferença relevante de descrição entre planilhas ou alerta de número de série.',
    },
  ];

  const activeItems = useMemo(() => {
    switch (category) {
      case 'missing':
        return buckets.missing;
      case 'no_location':
        return buckets.noLocation;
      case 'single_source':
        return buckets.singleSource;
      case 'write_off':
        return buckets.writeOff;
      case 'inop':
        return buckets.inop;
      case 'loaned':
        return buckets.loaned;
      case 'mismatch':
        return buckets.mismatch;
    }
  }, [buckets, category]);

  const activeTabMeta = tabs.find((t) => t.id === category)!;
  const activeValueSum = useMemo(
    () => activeItems.reduce((sum, item) => sum + (item.bookValue ?? 0), 0),
    [activeItems]
  );

  return (
    <div className="space-y-4">
      {/* Category Underline Tabs */}
      <div className="overflow-x-auto border-b border-slate-200 bg-white rounded-t-lg px-2">
        <div className="flex items-center gap-1">
          {tabs.map((tab) => {
            const isActive = category === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategory(tab.id)}
                className={`flex items-center gap-2 border-b-2 px-3.5 py-3 text-sm transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'border-red-700 text-slate-900 font-medium'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`font-mono text-xs tabular-nums ${
                    isActive ? 'text-red-700 font-semibold' : 'text-slate-400'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Category summary bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm">
        <div className="text-slate-600">{activeTabMeta.description}</div>
        <div className="font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap shrink-0">
          <strong>{activeItems.length}</strong> itens · Soma contábil:{' '}
          <strong>{formatBRLCurrency(activeValueSum)}</strong>
        </div>
      </div>

      {/* Audit Table */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase tracking-wider text-slate-500">
                <th className="w-28 px-4 py-2.5 whitespace-nowrap">Nº Invent.</th>
                <th className="w-44 px-4 py-2.5 whitespace-nowrap">Localização</th>
                <th className="min-w-[260px] px-4 py-2.5">Descrição do Bem</th>
                <th className="w-64 px-4 py-2.5">Motivo / Observação</th>
                <th className="w-44 px-4 py-2.5 whitespace-nowrap">Fontes Presentes</th>
                <th className="w-32 px-4 py-2.5 text-right whitespace-nowrap">Valor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {activeItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center text-sm text-slate-500">
                    Nenhuma ocorrência encontrada nesta categoria.
                  </td>
                </tr>
              ) : (
                activeItems.map((asset) => {
                  const reasons: string[] = [];
                  if (asset.missingFromLocationSheet) reasons.push('Ausente na plan. Localização');
                  if (asset.missingFromAnnualInventory) reasons.push('Ausente no DGPAT14');
                  if (asset.statusFlag) reasons.push(asset.statusFlag);
                  if (asset.observations) reasons.push(asset.observations);
                  if (asset.hasDescriptionDiff && reasons.length === 0) {
                    reasons.push('Descrição difere entre planilhas');
                  }

                  return (
                    <tr
                      key={asset.inventoryKey}
                      onClick={() => onSelectAsset(asset)}
                      className="cursor-pointer transition-colors hover:bg-slate-50"
                    >
                      <td className="px-4 py-2.5 align-top font-mono font-semibold tabular-nums text-slate-900">
                        {asset.inventoryNumber}
                      </td>
                      <td className="px-4 py-2.5 align-top text-slate-800">
                        {asset.locationNormalized}
                      </td>
                      <td className="px-4 py-2.5 align-top">
                        <div className="line-clamp-2 text-slate-800">{asset.description}</div>
                      </td>
                      <td className="px-4 py-2.5 align-top text-xs text-slate-600">
                        {reasons.length > 0 ? reasons.join(' · ') : '—'}
                      </td>
                      <td className="px-4 py-2.5 align-top text-xs text-slate-500">
                        {asset.sourceNames.join(' · ')}
                      </td>
                      <td className="px-4 py-2.5 align-top text-right font-mono text-xs tabular-nums text-slate-800 whitespace-nowrap">
                        {asset.bookValueFormatted}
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
  );
}
