import { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  FileSpreadsheet,
  RotateCcw,
  X,
} from 'lucide-react';
import type {
  AssetManualOverride,
  CellColorRule,
  CorrelatedAsset,
  LegendDefinition,
} from '../types/inventory';

interface AssetDetailDrawerProps {
  asset: CorrelatedAsset | null;
  colorRules: CellColorRule[];
  legendDefinitions: LegendDefinition[];
  onClose: () => void;
  onSaveOverride: (inventoryKey: string, override: AssetManualOverride | null) => void;
}

export function AssetDetailDrawer({
  asset,
  colorRules,
  legendDefinitions,
  onClose,
  onSaveOverride,
}: AssetDetailDrawerProps) {
  const [location, setLocation] = useState('');
  const [aapatSei, setAapatSei] = useState('');
  const [observations, setObservations] = useState('');
  const [cellColorHex, setCellColorHex] = useState<string>('');
  const [isMissing, setIsMissing] = useState(false);
  const [isWriteOffProcess, setIsWriteOffProcess] = useState(false);
  const [isInoperative, setIsInoperative] = useState(false);

  useEffect(() => {
    if (!asset) return;
    setLocation(asset.locationRaw || (asset.isLocationUnknown ? '' : asset.locationNormalized));
    setAapatSei(asset.aapatSei || '');
    setObservations(asset.observations || '');
    setCellColorHex(asset.cellColorHex || '');
    setIsMissing(asset.isMissing);
    setIsWriteOffProcess(asset.isWriteOffProcess);
    setIsInoperative(asset.isInoperative);
  }, [asset]);

  if (!asset) return null;

  const conservDef = legendDefinitions.find(
    (d) =>
      d.group === 'conservacao' &&
      d.term.toUpperCase() === (asset.conservationState || '').toUpperCase()
  );
  const condDef = legendDefinitions.find(
    (d) =>
      d.group === 'condicao' &&
      d.term.toUpperCase() === (asset.functionalCondition || '').toUpperCase()
  );

  const handleSave = (markChecked = false) => {
    const now = new Date().toISOString();
    onSaveOverride(asset.inventoryKey, {
      location: location.trim(),
      aapatSei: aapatSei.trim(),
      observations: observations.trim(),
      cellColorHex: cellColorHex ? cellColorHex.toUpperCase() : null,
      isMissing,
      isWriteOffProcess,
      isInoperative,
      checkedAt: markChecked ? now : asset.manualOverride?.checkedAt,
      updatedAt: now,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-[1px]">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <aside className="relative z-10 flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-lg font-bold tabular-nums text-slate-900">
                Nº {asset.inventoryNumber}
              </span>
              <span className="text-slate-300">·</span>
              <span className="text-sm font-medium text-slate-700">{asset.locationNormalized}</span>
              {asset.manualOverride?.checkedAt && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Conferido em {new Date(asset.manualOverride.checkedAt).toLocaleDateString('pt-BR')}
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-slate-600 leading-snug">{asset.description}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 shrink-0"
            aria-label="Fechar ficha do bem"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* Core Metadata Grid */}
          <div className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-3">
            <div>
              <div className="text-slate-500">Valor Atual (Líquido)</div>
              <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900">
                {asset.bookValueFormatted}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Data de Aquisição</div>
              <div className="mt-0.5 font-mono text-sm font-medium text-slate-900">
                {asset.acquisitionDate || '—'}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Unidade · Qtde · Ord.</div>
              <div className="mt-0.5 font-mono text-xs font-medium text-slate-900">
                {asset.unitCode} · Qtde {asset.quantity}
                {asset.itemOrder < 99999 ? ` · #${asset.itemOrder}` : ''}
              </div>
            </div>
            {asset.locationRaw &&
              asset.locationRaw.toUpperCase() !== asset.locationNormalized.toUpperCase() && (
                <div className="col-span-2 sm:col-span-3 border-t border-slate-200 pt-2.5">
                  <div className="text-slate-500">Localização Original (Planilha)</div>
                  <div className="mt-0.5 text-slate-700">{asset.locationRaw}</div>
                </div>
              )}
            <div className="col-span-2 sm:col-span-3 border-t border-slate-200 pt-2.5">
              <div className="text-slate-500">AAPat / Processo SEI</div>
              <div
                className={`mt-0.5 font-mono text-sm ${
                  asset.aapatSei ? 'font-semibold text-slate-900' : 'text-slate-400'
                }`}
              >
                {asset.aapatSei || 'Não registrado nas planilhas'}
              </div>
            </div>
            <div className="col-span-2 sm:col-span-3 border-t border-slate-200 pt-2.5">
              <div className="text-slate-500">Conta Contábil / Classificação</div>
              <div className="mt-0.5 text-slate-900">
                <span className="font-mono font-semibold">
                  {asset.accountCode || asset.classificationCodeRaw || '—'}
                </span>
                {asset.accountName && <span> — {asset.accountName}</span>}
                {asset.classificationCodeRaw &&
                  asset.classificationCodeRaw !== asset.accountCode && (
                    <span className="ml-2 font-mono text-slate-500">
                      (Antigo: {asset.classificationCodeRaw})
                    </span>
                  )}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Estado de Conservação</div>
              <div className="mt-0.5 font-semibold text-slate-900">
                {asset.conservationState || '—'}
              </div>
              {conservDef && (
                <div className="mt-0.5 text-[11px] text-slate-500 leading-snug">
                  {conservDef.description}
                </div>
              )}
            </div>
            <div className="col-span-1 sm:col-span-2">
              <div className="text-slate-500">Condição Funcional</div>
              <div className="mt-0.5 font-semibold text-slate-900">
                {asset.functionalCondition || '—'}
              </div>
              {condDef && (
                <div className="mt-0.5 text-[11px] text-slate-500 leading-snug">
                  {condDef.description}
                </div>
              )}
            </div>
          </div>

          {/* Dedicated Accounting & Depreciation Details (kept inside the item instead of cluttering the main table) */}
          {(() => {
            const entryValue =
              asset.extraFields['Valor de Entrada'] ||
              asset.extraFields['Valor Unitário ou Reavaliado'] ||
              '';
            const financialItems: { label: string; value: string; highlight?: boolean }[] = [
              { label: 'Valor de Entrada / Reavaliado', value: entryValue },
              { label: 'Custo Histórico', value: asset.extraFields['Custo histórico'] || '' },
              { label: 'Valor Residual', value: asset.extraFields['Valor Residual'] || '' },
              { label: 'Valor Depreciável', value: asset.extraFields['Valor Depreciável'] || '' },
              { label: 'Depreciação Mensal', value: asset.extraFields['Depreciação Mensal'] || '' },
              {
                label: 'Depreciação Acumulada',
                value: asset.extraFields['Depreciação Acumulada'] || '',
              },
              {
                label: 'Data de Saída',
                value: asset.extraFields['Data de Saída'] || '',
                highlight: true,
              },
              {
                label: 'Valor de Saída',
                value: asset.extraFields['Valor de Saída'] || '',
                highlight: true,
              },
            ].filter((item) => Boolean(item.value));

            if (financialItems.length === 0) return null;

            return (
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Valores Históricos e Depreciação
                </h3>
                <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs sm:grid-cols-3">
                  {financialItems.map((item) => (
                    <div key={item.label}>
                      <div className="text-slate-500">{item.label}</div>
                      <div
                        className={`mt-0.5 font-mono text-xs font-medium tabular-nums ${
                          item.highlight ? 'text-purple-700 font-semibold' : 'text-slate-900'
                        }`}
                      >
                        {item.value}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* Field Inspection / Cell Color Editor */}
          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Anotação de Fiscalização e Cor da Célula
              </h3>
              {asset.manualOverride && (
                <button
                  type="button"
                  onClick={() => onSaveOverride(asset.inventoryKey, null)}
                  className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-red-700"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Restaurar original das planilhas
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Localização Física Atual
                </label>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Ex: DMOP, ODONTO, ABSL-152..."
                  className="mt-1 h-9 w-full rounded-md border border-slate-300 px-3 text-sm text-slate-900 focus:border-red-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Cor da Célula (Legenda)
                </label>
                <div className="mt-1 flex items-center gap-2">
                  <select
                    value={cellColorHex}
                    onChange={(e) => setCellColorHex(e.target.value)}
                    className="h-9 flex-1 rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-800 focus:border-red-700 focus:outline-none"
                  >
                    <option value="">Sem cor definida</option>
                    {colorRules.map((rule) => (
                      <option key={rule.id} value={rule.hex}>
                        {rule.name} ({rule.hex})
                      </option>
                    ))}
                    {cellColorHex &&
                      !colorRules.some(
                        (r) => r.hex.toUpperCase() === cellColorHex.toUpperCase()
                      ) && <option value={cellColorHex}>Cor importada ({cellColorHex})</option>}
                  </select>
                  <span
                    className="h-9 w-9 shrink-0 rounded-md border border-slate-300"
                    style={{ backgroundColor: cellColorHex || '#FFFFFF' }}
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                AAPat / Boletim / Processo SEI
              </label>
              <input
                type="text"
                value={aapatSei}
                onChange={(e) => setAapatSei(e.target.value)}
                placeholder="Ex: AAPat nº 02 Bol 68 12/04/2024 SEI-270006/002175/2024"
                className="mt-1 h-9 w-full rounded-md border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-red-700 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap gap-4 pt-1 text-xs text-slate-700">
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={isMissing}
                  onChange={(e) => setIsMissing(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-red-700 focus:ring-red-700"
                />
                <span>Em falta / Não localizado</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={isWriteOffProcess}
                  onChange={(e) => setIsWriteOffProcess(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-red-700 focus:ring-red-700"
                />
                <span>Em processo de baixa</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={isInoperative}
                  onChange={(e) => setIsInoperative(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-red-700 focus:ring-red-700"
                />
                <span>Inoperante / Quebrado</span>
              </label>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                Observações / Processo SEI / Número de Série
              </label>
              <textarea
                rows={2}
                value={observations}
                onChange={(e) => setObservations(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 p-2.5 text-sm text-slate-900 focus:border-red-700 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleSave(false)}
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Check className="h-3.5 w-3.5" />
                Salvar Alterações
              </button>
              <button
                type="button"
                onClick={() => handleSave(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-red-700 px-3.5 text-xs font-medium text-white hover:bg-red-800 whitespace-nowrap shrink-0"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Salvar e Marcar Conferido
              </button>
            </div>
          </div>

          {/* Correlated Source Provenance */}
          <div className="space-y-3">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Correlação entre Planilhas ({asset.sourceRecords.length}{' '}
              {asset.sourceRecords.length === 1 ? 'registro encontrado' : 'registros encontrados'})
            </h3>

            {asset.sourceRecords.map((rec) => (
              <div
                key={`${rec.sourceId}-${rec.rowIndex}`}
                className="overflow-hidden rounded-lg border border-slate-200 bg-white"
              >
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-slate-800 min-w-0">
                    <FileSpreadsheet className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">{rec.sourceName}</span>
                    {rec.sourceRole === 'localizacao' && (
                      <span className="font-medium text-red-700 shrink-0">· Fonte principal</span>
                    )}
                    {rec.sourceRole === 'arrolamento_depreciacao' && (
                      <span className="font-medium text-slate-600 shrink-0">· Arrolamento Maio 2026</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[11px] text-slate-500 shrink-0">
                    {rec.rowColorHex && (
                      <span className="inline-flex items-center gap-1">
                        <span
                          className="inline-block h-3 w-3 rounded-[2px] border border-black/20"
                          style={{ backgroundColor: rec.rowColorHex }}
                        />
                        {rec.rowColorHex}
                      </span>
                    )}
                    <span>Linha {rec.rowIndex}</span>
                  </div>
                </div>
                <div className="divide-y divide-slate-100 px-4 py-1 text-xs">
                  {Object.entries(rec.rawFields).map(([col, val]) => {
                    const cellColor = rec.cellColors?.[col];
                    return (
                      <div key={col} className="flex items-start justify-between gap-4 py-1.5">
                        <span className="text-slate-500 shrink-0">{col}</span>
                        <span className="flex items-center gap-1.5 text-right text-slate-800 break-words">
                          {cellColor && (
                            <span
                              title={`Cor da célula: ${cellColor}`}
                              className="inline-block h-2.5 w-2.5 shrink-0 rounded-[2px] border border-black/20"
                              style={{ backgroundColor: cellColor }}
                            />
                          )}
                          <span>{val}</span>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </aside>
    </div>
  );
}
