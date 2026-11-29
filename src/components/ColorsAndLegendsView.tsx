import { useMemo, useState } from 'react';
import { Check, Palette, Plus, Trash2 } from 'lucide-react';
import type {
  AccountCodeEntry,
  CellColorRule,
  CorrelatedAsset,
  LegendDefinition,
} from '../types/inventory';
import { normalizeInventoryKey } from '../utils/spreadsheetParser';

interface ColorsAndLegendsViewProps {
  assets: CorrelatedAsset[];
  colorRules: CellColorRule[];
  accountCodes: AccountCodeEntry[];
  legendDefinitions: LegendDefinition[];
  onSaveColorRules: (rules: CellColorRule[]) => void;
  onBatchApplyColor: (inventoryKeys: string[], hex: string | null) => void;
}

// Common Google Sheets / Excel highlight fill colors for quick picking
const SPREADSHEET_SWATCHES = [
  '#DCFCE7',
  '#B7E1CD',
  '#00FF00',
  '#FEF3C7',
  '#FFF2CC',
  '#FFFF00',
  '#FEE2E2',
  '#F4CCCC',
  '#FF0000',
  '#DBEAFE',
  '#CFE2F3',
  '#FFEDD5',
  '#FCE5CD',
  '#F3E8FF',
  '#D9D2E9',
  '#E2E8F0',
];

const CATEGORY_LABELS: Record<CellColorRule['category'], string> = {
  conferencia: 'Conferência',
  alerta: 'Alerta / Falta',
  baixa: 'Baixa / Descarte',
  cautela: 'Cautela / Transferência',
  status: 'Estado / Manutenção',
  custom: 'Personalizada',
};

export function ColorsAndLegendsView({
  assets,
  colorRules,
  accountCodes,
  legendDefinitions,
  onSaveColorRules,
  onBatchApplyColor,
}: ColorsAndLegendsViewProps) {
  const [newHex, setNewHex] = useState('#FFF2CC');
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newCategory, setNewCategory] = useState<CellColorRule['category']>('custom');

  // Batch apply by pasted list of inventory numbers
  const [batchNumbersText, setBatchNumbersText] = useState('');
  const [batchSelectedHex, setBatchSelectedHex] = useState<string>(colorRules[0]?.hex || '#DCFCE7');
  const [batchFeedback, setBatchFeedback] = useState<string | null>(null);

  const assetKeySet = useMemo(() => new Set(assets.map((a) => a.inventoryKey)), [assets]);

  // Count how many assets currently carry each color
  const colorUsageCount = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of assets) {
      if (a.cellColorHex) {
        const hex = a.cellColorHex.toUpperCase();
        counts.set(hex, (counts.get(hex) || 0) + 1);
      }
    }
    return counts;
  }, [assets]);

  // Unmapped colors extracted from uploaded .xlsx files that don't have a legend rule yet
  const unmappedXlsxColors = useMemo(() => {
    const known = new Set(colorRules.map((r) => r.hex.toUpperCase()));
    const unmapped: { hex: string; count: number }[] = [];
    colorUsageCount.forEach((count, hex) => {
      if (!known.has(hex)) {
        unmapped.push({ hex, count });
      }
    });
    return unmapped.sort((a, b) => b.count - a.count);
  }, [colorRules, colorUsageCount]);

  const handleAddRule = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanHex = newHex.trim().toUpperCase();
    const cleanName = newName.trim();
    if (!cleanName || !/^#[0-9A-F]{6}$/.test(cleanHex)) return;

    const existingIdx = colorRules.findIndex((r) => r.hex.toUpperCase() === cleanHex);
    if (existingIdx >= 0) {
      const updated = [...colorRules];
      updated[existingIdx] = {
        ...updated[existingIdx],
        name: cleanName,
        description: newDesc.trim() || updated[existingIdx].description,
        category: newCategory,
      };
      onSaveColorRules(updated);
    } else {
      onSaveColorRules([
        ...colorRules,
        {
          id: `color-${Date.now()}`,
          hex: cleanHex,
          name: cleanName,
          description: newDesc.trim() || 'Regra cadastrada para fiscalização do 10º GBM.',
          category: newCategory,
        },
      ]);
    }
    setNewName('');
    setNewDesc('');
  };

  const handleDeleteRule = (id: string) => {
    onSaveColorRules(colorRules.filter((r) => r.id !== id));
  };

  const handleApplyBatchByNumbers = () => {
    const tokens = batchNumbersText
      .split(/[\s,;\n\r\t]+/)
      .map((t) => normalizeInventoryKey(t))
      .filter(Boolean);

    const uniqueTokens = Array.from(new Set(tokens));
    const matched = uniqueTokens.filter((k) => assetKeySet.has(k));
    const missing = uniqueTokens.filter((k) => !assetKeySet.has(k));

    if (matched.length === 0) {
      setBatchFeedback('Nenhum dos números informados foi encontrado na base atual.');
      return;
    }

    onBatchApplyColor(matched, batchSelectedHex === '__clear__' ? null : batchSelectedHex);
    setBatchNumbersText('');
    setBatchFeedback(
      missing.length > 0
        ? `Cor aplicada a ${matched.length} itens. Não encontrados na base: ${missing.slice(0, 10).join(', ')}${missing.length > 10 ? '...' : ''}.`
        : `Cor aplicada com sucesso a ${matched.length} ${matched.length === 1 ? 'bem patrimonial' : 'bens patrimoniais'}.`
    );
  };

  const conservacaoDefs = legendDefinitions.filter((d) => d.group === 'conservacao');
  const condicaoDefs = legendDefinitions.filter((d) => d.group === 'condicao');

  return (
    <div className="space-y-6">
      {/* Unmapped XLSX colors alert if any exist */}
      {unmappedXlsxColors.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-amber-950">
            <Palette className="h-4 w-4 text-amber-700" />
            Cores extraídas de planilhas .xlsx ainda sem significado cadastrado
          </div>
          <p className="mt-1 text-xs text-amber-800">
            Clique em uma cor detectada abaixo para preencher o formulário e definir o significado
            dela na sua fiscalização:
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {unmappedXlsxColors.map((item) => (
              <button
                key={item.hex}
                type="button"
                onClick={() => {
                  setNewHex(item.hex);
                  setNewName('');
                }}
                className="inline-flex items-center gap-2 rounded-md border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-amber-100"
              >
                <span
                  className="inline-block h-3.5 w-3.5 rounded-[2px] border border-black/20"
                  style={{ backgroundColor: item.hex }}
                />
                <span className="font-mono">{item.hex}</span>
                <span className="text-slate-500">({item.count} itens)</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Top 2-column grid: Color Legend Manager + Batch Apply by Inventory Number */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Color Rules Legend */}
        <div className="lg:col-span-7 space-y-4">
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Legenda de Cores das Células
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Cadastre aqui as cores usadas nas suas planilhas do Excel / Google Planilhas conforme
              for enviando ou atualizando os significados.
            </p>

            {/* Add / Update color rule form */}
            <form onSubmit={handleAddRule} className="mt-4 space-y-3 border-t border-slate-100 pt-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-slate-700">Cor (HEX)</label>
                  <div className="mt-1 flex items-center gap-1.5">
                    <input
                      type="color"
                      value={/^#[0-9A-Fa-f]{6}$/.test(newHex) ? newHex : '#FFF2CC'}
                      onChange={(e) => setNewHex(e.target.value.toUpperCase())}
                      className="h-9 w-9 shrink-0 cursor-pointer rounded border border-slate-300 bg-white p-0.5"
                    />
                    <input
                      type="text"
                      value={newHex}
                      onChange={(e) => setNewHex(e.target.value.toUpperCase())}
                      placeholder="#FFFF00"
                      className="h-9 w-full rounded-md border border-slate-300 px-2 font-mono text-xs text-slate-900 focus:border-red-700 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="sm:col-span-5">
                  <label className="block text-xs font-medium text-slate-700">
                    Significado da cor
                  </label>
                  <input
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Ex: Conferido 2026 / Pendente de plaqueta"
                    className="mt-1 h-9 w-full rounded-md border border-slate-300 px-3 text-sm text-slate-900 focus:border-red-700 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-4">
                  <label className="block text-xs font-medium text-slate-700">Categoria</label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value as CellColorRule['category'])}
                    className="mt-1 h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-800 focus:border-red-700 focus:outline-none"
                  >
                    {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Descrição opcional do critério adotado na fiscalização..."
                  className="h-9 flex-1 min-w-[200px] rounded-md border border-slate-300 px-3 text-xs text-slate-900 focus:border-red-700 focus:outline-none"
                />
                <button
                  type="submit"
                  className="inline-flex h-9 items-center gap-1.5 rounded-md bg-red-700 px-3.5 text-xs font-medium text-white hover:bg-red-800 whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Salvar Cor
                </button>
              </div>

              {/* Quick spreadsheet palette swatches */}
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[11px] text-slate-400 mr-1">Cores rápidas Excel/Sheets:</span>
                {SPREADSHEET_SWATCHES.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    title={swatch}
                    onClick={() => setNewHex(swatch)}
                    className={`h-5 w-5 rounded-[3px] border transition-transform hover:scale-110 ${
                      newHex.toUpperCase() === swatch
                        ? 'border-slate-900 ring-1 ring-slate-900'
                        : 'border-black/20'
                    }`}
                    style={{ backgroundColor: swatch }}
                  />
                ))}
              </div>
            </form>

            {/* Saved rules list */}
            <div className="mt-5 divide-y divide-slate-100 border-t border-slate-200">
              {colorRules.map((rule) => {
                const count = colorUsageCount.get(rule.hex.toUpperCase()) || 0;
                return (
                  <div
                    key={rule.id}
                    className="flex items-start justify-between gap-3 py-3 text-sm"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <span
                        className="mt-0.5 h-5 w-5 shrink-0 rounded-[3px] border border-black/20"
                        style={{ backgroundColor: rule.hex }}
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-slate-900">{rule.name}</span>
                          <span className="font-mono text-[11px] text-slate-400">{rule.hex}</span>
                          <span className="text-xs text-slate-400">·</span>
                          <span className="text-xs text-slate-500">
                            {CATEGORY_LABELS[rule.category]}
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500">{rule.description}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono text-xs tabular-nums text-slate-600">
                        {count} {count === 1 ? 'item' : 'itens'}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteRule(rule.id)}
                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-700"
                        title="Remover regra de cor"
                        aria-label={`Remover cor ${rule.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Batch Apply Color by Inventory Numbers */}
        <div className="lg:col-span-5">
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Aplicar Cor em Lote por Nº de Inventário
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Se você filtrou itens por cor no Google Planilhas ou Excel (ou tem uma lista em
              CSV), cole os números de inventário abaixo para marcar todos de uma só vez.
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Cor a aplicar
                </label>
                <select
                  value={batchSelectedHex}
                  onChange={(e) => setBatchSelectedHex(e.target.value)}
                  className="mt-1 h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-800 focus:border-red-700 focus:outline-none"
                >
                  {colorRules.map((r) => (
                    <option key={r.id} value={r.hex}>
                      {r.name} ({r.hex})
                    </option>
                  ))}
                  <option value="__clear__">Remover cor destes itens</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Números de Inventário (um por linha, vírgula ou espaço)
                </label>
                <textarea
                  rows={7}
                  value={batchNumbersText}
                  onChange={(e) => setBatchNumbersText(e.target.value)}
                  placeholder="Exemplo:&#10;43&#10;44&#10;1384, 1502, 2135"
                  className="mt-1 w-full rounded-md border border-slate-300 p-3 font-mono text-xs text-slate-900 focus:border-red-700 focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={handleApplyBatchByNumbers}
                disabled={!batchNumbersText.trim()}
                className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-40"
              >
                <Check className="h-4 w-4" />
                Aplicar Cor aos Números Informados
              </button>

              {batchFeedback && (
                <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-700">
                  {batchFeedback}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Official DGPAT14 Legends & Contas Contábeis */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Legenda Oficial DGPAT14 — Conservação e Condição Funcional
          </h3>
          <div className="mt-4 space-y-4 text-xs">
            <div>
              <div className="font-semibold uppercase tracking-wider text-slate-500">
                Estado de Conservação
              </div>
              <dl className="mt-2 divide-y divide-slate-100">
                {conservacaoDefs.map((d) => (
                  <div key={d.term} className="py-2">
                    <dt className="font-semibold text-slate-900">{d.term}</dt>
                    <dd className="mt-0.5 text-slate-600 leading-relaxed">{d.description}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div>
              <div className="font-semibold uppercase tracking-wider text-slate-500">
                Condição Funcional
              </div>
              <dl className="mt-2 divide-y divide-slate-100">
                {condicaoDefs.map((d) => (
                  <div key={d.term} className="py-2">
                    <dt className="font-semibold text-slate-900">{d.term}</dt>
                    <dd className="mt-0.5 text-slate-600 leading-relaxed">{d.description}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Tabela de Contas Contábeis ({accountCodes.length})
          </h3>
          <div className="mt-3 max-h-[420px] overflow-y-auto divide-y divide-slate-100 border-t border-slate-200">
            {accountCodes.map((entry) => (
              <div
                key={entry.code}
                className="flex items-baseline justify-between gap-4 py-2 text-xs"
              >
                <span className="font-mono font-semibold text-slate-800 shrink-0">
                  {entry.code}
                </span>
                <span className="text-right text-slate-600">{entry.description}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
