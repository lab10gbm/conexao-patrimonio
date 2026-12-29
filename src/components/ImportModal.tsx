import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ClipboardPaste,
  FileSpreadsheet,
  Palette,
  Upload,
  X,
} from 'lucide-react';
import type {
  ColumnMapping,
  FleetVehicle,
  SourceRole,
  SpreadsheetSource,
} from '../types/inventory';
import { detectFleetGrid, rowsToFleetVehicles } from '../utils/fleetParser';
import {
  buildCleanHeaders,
  buildRecordsFromGrid,
  parsePastedSpreadsheet,
  parseUploadedFile,
  type ParsedImportBundle,
} from '../utils/spreadsheetParser';

interface ImportModalProps {
  open: boolean;
  onClose: () => void;
  onImportComplete: (source: SpreadsheetSource) => void;
  onImportFleetVehicles?: (vehicles: FleetVehicle[], sourceLabel: string) => Promise<void>;
}

const MAPPING_FIELDS: { key: keyof ColumnMapping; label: string; required?: boolean }[] = [
  { key: 'inventoryNumber', label: 'Nº de Inventário / Patrimonial', required: true },
  { key: 'location', label: 'Localização Física / Setor' },
  { key: 'description', label: 'Descrição / Características do Bem' },
  { key: 'aapatSei', label: 'AAPat / Processo SEI' },
  { key: 'accountCode', label: 'Conta Contábil / Classificação' },
  { key: 'bookValue', label: 'Valor de Entrada / Contábil' },
  { key: 'conservationState', label: 'Estado de Conservação' },
  { key: 'functionalCondition', label: 'Condição Funcional' },
  { key: 'acquisitionDate', label: 'Data de Aquisição / Reavaliação' },
  { key: 'statusFlag', label: 'Status / Situação' },
  { key: 'observations', label: 'Observações' },
  { key: 'missingFlag', label: 'Coluna Em Falta' },
];

export function ImportModal({
  open,
  onClose,
  onImportComplete,
  onImportFleetVehicles,
}: ImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [mode, setMode] = useState<'file' | 'paste'>('file');
  const [pasteText, setPasteText] = useState('');
  const [pasteName, setPasteName] = useState('Planilha Google / Excel');
  const [bundle, setBundle] = useState<ParsedImportBundle | null>(null);
  const [selectedSheetIdx, setSelectedSheetIdx] = useState(0);
  const [sourceName, setSourceName] = useState('');
  const [sourceRole, setSourceRole] = useState<SourceRole>('custom');
  const [headerRowIndex, setHeaderRowIndex] = useState(0);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeCandidate = bundle?.sheets[selectedSheetIdx] || null;

  const effectiveHeaders = useMemo(() => {
    if (!activeCandidate) return [];
    const maxCols = Math.max(
      (activeCandidate.rows[headerRowIndex] || []).length,
      ...activeCandidate.rows.slice(headerRowIndex + 1, headerRowIndex + 20).map((r) => r.length),
      1
    );
    return buildCleanHeaders(activeCandidate.rows[headerRowIndex] || [], maxCols);
  }, [activeCandidate, headerRowIndex]);

  const previewResult = useMemo(() => {
    if (!activeCandidate || !mapping.inventoryNumber) {
      return { records: [], detectedColors: [] };
    }
    return buildRecordsFromGrid({
      sourceId: 'preview',
      sourceName: sourceName || activeCandidate.sheetName,
      sourceRole,
      rows: activeCandidate.rows,
      headerRowIndex,
      headers: effectiveHeaders,
      columnMapping: mapping,
      colors: activeCandidate.colors,
    });
  }, [activeCandidate, mapping, sourceName, sourceRole, headerRowIndex, effectiveHeaders]);

  if (!open) return null;

  const applyCandidate = (parsedBundle: ParsedImportBundle, idx: number) => {
    const sheet = parsedBundle.sheets[idx];
    if (!sheet) return;
    setSelectedSheetIdx(idx);
    setHeaderRowIndex(sheet.headerRowIndex);
    setMapping({ ...sheet.columnMapping });
    setSourceRole(sheet.suggestedRole === 'conta_contabil' || sheet.suggestedRole === 'legenda' ? 'custom' : sheet.suggestedRole);
    const defaultName =
      parsedBundle.sheets.length > 1
        ? `${parsedBundle.fileName.replace(/\.[^.]+$/, '')} — ${sheet.sheetName}`
        : parsedBundle.fileName.replace(/\.[^.]+$/, '');
    setSourceName(defaultName);
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setLoading(true);
    try {
      const parsed = await parseUploadedFile(file);
      if (parsed.sheets.length === 0) {
        throw new Error('Nenhuma aba encontrada no arquivo selecionado.');
      }

      // Auto-detect Viaturas spreadsheet and send directly to Supabase fleet store
      if (onImportFleetVehicles) {
        const fleetSheet = parsed.sheets.find((s) => detectFleetGrid(s.rows));
        if (fleetSheet) {
          const vehicles = rowsToFleetVehicles(fleetSheet.rows);
          if (vehicles.length > 0) {
            resetAndClose();
            await onImportFleetVehicles(vehicles, file.name);
            return;
          }
        }
      }

      setBundle(parsed);
      applyCandidate(parsed, 0);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível ler este arquivo. Verifique o formato.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleParsePaste = async () => {
    setError(null);
    if (!pasteText.trim()) {
      setError('Cole as células copiadas do Google Planilhas ou Excel antes de continuar.');
      return;
    }
    try {
      const parsed = parsePastedSpreadsheet(pasteText, pasteName.trim() || 'Planilha Colada');
      if (onImportFleetVehicles) {
        const fleetSheet = parsed.sheets.find((s) => detectFleetGrid(s.rows));
        if (fleetSheet) {
          const vehicles = rowsToFleetVehicles(fleetSheet.rows);
          if (vehicles.length > 0) {
            resetAndClose();
            await onImportFleetVehicles(vehicles, pasteName.trim() || 'Tabela Colada');
            return;
          }
        }
      }
      setBundle(parsed);
      applyCandidate(parsed, 0);
    } catch {
      setError('Erro ao interpretar os dados colados.');
    }
  };

  const handleConfirmImport = () => {
    if (!bundle || !activeCandidate) return;
    if (!mapping.inventoryNumber) {
      setError('Selecione qual coluna contém o Número de Inventário para correlacionar os bens.');
      return;
    }

    const id = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const finalName = sourceName.trim() || activeCandidate.sheetName || bundle.fileName;
    const { records, detectedColors } = buildRecordsFromGrid({
      sourceId: id,
      sourceName: finalName,
      sourceRole,
      rows: activeCandidate.rows,
      headerRowIndex,
      headers: effectiveHeaders,
      columnMapping: mapping,
      colors: activeCandidate.colors,
    });

    if (records.length === 0) {
      setError(
        'Nenhum número de inventário válido foi encontrado com este mapeamento. Verifique a linha de cabeçalho e a coluna selecionada.'
      );
      return;
    }

    const newSource: SpreadsheetSource = {
      id,
      name: finalName,
      fileName: bundle.fileName,
      format: bundle.format,
      role: sourceRole,
      active: true,
      isBuiltin: false,
      importedAt: new Date().toISOString(),
      rowCount: records.length,
      headers: effectiveHeaders,
      columnMapping: mapping,
      detectedColors,
      records,
    };

    onImportComplete(newSource);
    resetAndClose();
  };

  const resetAndClose = () => {
    setBundle(null);
    setError(null);
    setPasteText('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Importar e Correlacionar Planilha
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Formatos aceitos: Excel (.xlsx, .xls), LibreOffice (.ods), CSV, TSV ou colagem direta
              do Google Planilhas.
            </p>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Fechar janela de importação"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <div className="flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
              <span>{error}</span>
            </div>
          )}

          {!bundle ? (
            <>
              {/* Mode selector */}
              <div className="flex border-b border-slate-200">
                <button
                  type="button"
                  onClick={() => setMode('file')}
                  className={`flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    mode === 'file'
                      ? 'border-red-700 text-slate-900'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Upload className="h-4 w-4" />
                  Enviar Arquivo (.xlsx, .xls, .ods, .csv)
                </button>
                <button
                  type="button"
                  onClick={() => setMode('paste')}
                  className={`flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    mode === 'paste'
                      ? 'border-red-700 text-slate-900'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <ClipboardPaste className="h-4 w-4" />
                  Colar do Google Planilhas / Excel
                </button>
              </div>

              {mode === 'file' ? (
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    handleFileChange(e.dataTransfer.files?.[0]);
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 bg-slate-50 px-6 py-12 text-center transition-colors hover:border-red-700 hover:bg-red-50/20"
                >
                  <FileSpreadsheet className="h-10 w-10 text-slate-400" />
                  <div className="mt-3 font-display text-sm font-semibold text-slate-900">
                    {loading
                      ? 'Lendo planilha e extraindo cores das células...'
                      : 'Clique para selecionar ou arraste sua planilha aqui'}
                  </div>
                  <p className="mt-1 text-xs text-slate-500 max-w-md">
                    Para importar automaticamente as <strong>cores de fundo das células</strong>,
                    exporte do Google Planilhas como <strong>Microsoft Excel (.xlsx)</strong> e
                    envie aqui.
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.ods,.csv,.tsv,.txt"
                    className="hidden"
                    onChange={(e) => handleFileChange(e.target.files?.[0])}
                  />
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Nome identificador da planilha
                    </label>
                    <input
                      type="text"
                      value={pasteName}
                      onChange={(e) => setPasteName(e.target.value)}
                      className="mt-1 h-9 w-full rounded-md border border-slate-300 px-3 text-sm text-slate-900 focus:border-red-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Cole as linhas copiadas (Ctrl+C no Google Planilhas ou Excel, Ctrl+V abaixo)
                    </label>
                    <textarea
                      rows={8}
                      value={pasteText}
                      onChange={(e) => setPasteText(e.target.value)}
                      placeholder="Nº de Invent.&#9;Descrição&#9;Local&#9;OBS&#10;1384&#9;Cadeira giratória&#9;SAD&#9;Conferido"
                      className="mt-1 w-full rounded-md border border-slate-300 p-3 font-mono text-xs text-slate-800 focus:border-red-700 focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleParsePaste}
                    className="inline-flex h-9 items-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800"
                  >
                    Analisar Dados Colados
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-5">
              {/* Top file & sheet selector */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-200 bg-slate-50 px-4 py-3">
                <div className="text-sm text-slate-800">
                  <span className="font-semibold">{bundle.fileName}</span>
                  <span className="mx-2 text-slate-400">·</span>
                  <span className="font-mono text-xs text-slate-600">
                    {previewResult.records.length} bens prontos para correlação
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setBundle(null);
                    setError(null);
                  }}
                  className="text-xs font-medium text-red-700 hover:text-red-800"
                >
                  Trocar arquivo
                </button>
              </div>

              {/* Detected colors banner (for XLSX) */}
              {previewResult.detectedColors.length > 0 && (
                <div className="flex flex-wrap items-center gap-2.5 rounded-md border border-slate-200 bg-white px-4 py-3 text-xs text-slate-700">
                  <Palette className="h-4 w-4 text-red-700 shrink-0" />
                  <span className="font-medium">
                    {previewResult.detectedColors.length}{' '}
                    {previewResult.detectedColors.length === 1
                      ? 'cor de célula detectada'
                      : 'cores de célula detectadas'}{' '}
                    automaticamente neste .xlsx:
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {previewResult.detectedColors.map((hex) => (
                      <span
                        key={hex}
                        className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-600"
                      >
                        <span
                          className="inline-block h-3.5 w-3.5 rounded-[2px] border border-black/20"
                          style={{ backgroundColor: hex }}
                        />
                        {hex}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Sheet & metadata configuration */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Nome desta fonte
                  </label>
                  <input
                    type="text"
                    value={sourceName}
                    onChange={(e) => setSourceName(e.target.value)}
                    className="mt-1 h-9 w-full rounded-md border border-slate-300 px-3 text-sm text-slate-900 focus:border-red-700 focus:outline-none"
                  />
                </div>

                {bundle.sheets.length > 1 ? (
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Aba da planilha ({bundle.sheets.length})
                    </label>
                    <select
                      value={selectedSheetIdx}
                      onChange={(e) => applyCandidate(bundle, Number(e.target.value))}
                      className="mt-1 h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 focus:border-red-700 focus:outline-none"
                    >
                      {bundle.sheets.map((s, idx) => (
                        <option key={`${s.sheetName}-${idx}`} value={idx}>
                          {s.sheetName} ({s.rows.length} linhas)
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Função na correlação
                    </label>
                    <select
                      value={sourceRole}
                      onChange={(e) => setSourceRole(e.target.value as SourceRole)}
                      className="mt-1 h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 focus:border-red-700 focus:outline-none"
                    >
                      <option value="custom">Planilha Adicional / Complementar</option>
                      <option value="localizacao">Localização Física</option>
                      <option value="arrolamento_depreciacao">Arrolamento / Depreciação (AAPat)</option>
                      <option value="inventario_anual">Inventário Anual (DGPAT14)</option>
                      <option value="referencia_auxiliar">Referência Auxiliar</option>
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Linha do cabeçalho (1-indexed)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, Math.min(25, activeCandidate?.rows.length || 1))}
                    value={headerRowIndex + 1}
                    onChange={(e) => {
                      const v = Math.max(0, (parseInt(e.target.value, 10) || 1) - 1);
                      setHeaderRowIndex(v);
                    }}
                    className="mt-1 h-9 w-full rounded-md border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-red-700 focus:outline-none"
                  />
                </div>
              </div>

              {/* Column mapping grid */}
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Mapeamento de Colunas (Ajuste se necessário)
                </h3>
                <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {MAPPING_FIELDS.map((field) => (
                    <div key={field.key}>
                      <label className="block text-xs font-medium text-slate-700">
                        {field.label}
                        {field.required && <span className="ml-1 text-red-700">*</span>}
                      </label>
                      <select
                        value={mapping[field.key] || ''}
                        onChange={(e) =>
                          setMapping((prev) => ({
                            ...prev,
                            [field.key]: e.target.value || undefined,
                          }))
                        }
                        className="mt-1 h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-800 focus:border-red-700 focus:outline-none"
                      >
                        <option value="">— Não mapear —</option>
                        {effectiveHeaders.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>

              {/* Live preview table */}
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Prévia dos Primeiros Registros ({Math.min(5, previewResult.records.length)} de{' '}
                  {previewResult.records.length})
                </h3>
                <div className="mt-2 overflow-x-auto rounded-md border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                        <th className="px-3 py-2">Nº Invent.</th>
                        <th className="px-3 py-2">Localização</th>
                        <th className="px-3 py-2">Descrição</th>
                        <th className="px-3 py-2">Cor Extraída</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {previewResult.records.slice(0, 5).map((r) => (
                        <tr
                          key={`${r.rowIndex}-${r.inventoryKey}`}
                          style={
                            r.rowColorHex ? { backgroundColor: `${r.rowColorHex}55` } : undefined
                          }
                        >
                          <td className="px-3 py-2 font-mono font-semibold text-slate-900">
                            {r.inventoryKey}
                          </td>
                          <td className="px-3 py-2 text-slate-700">{r.locationRaw || '—'}</td>
                          <td className="px-3 py-2 text-slate-700 max-w-xs truncate">
                            {r.description || '—'}
                          </td>
                          <td className="px-3 py-2 font-mono text-slate-600">
                            {r.rowColorHex ? (
                              <span className="inline-flex items-center gap-1.5">
                                <span
                                  className="inline-block h-3 w-3 rounded-[2px] border border-black/20"
                                  style={{ backgroundColor: r.rowColorHex }}
                                />
                                {r.rowColorHex}
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      ))}
                      {previewResult.records.length === 0 && (
                        <tr>
                          <td colSpan={4} className="px-3 py-6 text-center text-slate-500">
                            Nenhum item válido detectado. Confirme a coluna de Nº de Inventário.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <button
            type="button"
            onClick={resetAndClose}
            className="h-9 rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            Cancelar
          </button>
          {bundle && (
            <button
              type="button"
              onClick={handleConfirmImport}
              disabled={previewResult.records.length === 0}
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-red-700 px-4 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-40"
            >
              <Check className="h-4 w-4" />
              Correlacionar {previewResult.records.length} Itens
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
