import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Download,
  Menu,
  Plus,
} from 'lucide-react';
import { AssetDetailDrawer } from './components/AssetDetailDrawer';
import { AssetTableView } from './components/AssetTableView';
import { ColorsAndLegendsView } from './components/ColorsAndLegendsView';
import { DiscrepanciesView } from './components/DiscrepanciesView';
import { ImportModal } from './components/ImportModal';
import { LocationsView } from './components/LocationsView';
import { Sidebar } from './components/Sidebar';
import { SpreadsheetsView } from './components/SpreadsheetsView';
import type {
  AccountCodeEntry,
  ActiveTab,
  AssetManualOverride,
  CellColorRule,
  LegendDefinition,
  SpreadsheetSource,
} from './types/inventory';
import { correlateAssets, loadBuiltinData } from './utils/correlator';
import { exportCorrelatedToCsv, exportCorrelatedToXlsx } from './utils/spreadsheetParser';
import {
  deleteCustomSheet,
  loadBuiltinToggles,
  loadColorRules,
  loadCustomSheets,
  loadManualOverrides,
  saveBuiltinToggles,
  saveColorRules,
  saveCustomSheet,
  saveManualOverrides,
} from './utils/storage';

const TAB_TITLES: Record<ActiveTab, string> = {
  consulta: 'Consulta Central',
  localizacoes: 'Consulta por Localização Física',
  divergencias: 'Auditoria de Divergências',
  planilhas: 'Planilhas Correlacionadas',
  cores: 'Cores das Células e Legendas',
};

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('consulta');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [builtinSources, setBuiltinSources] = useState<SpreadsheetSource[]>([]);
  const [customSources, setCustomSources] = useState<SpreadsheetSource[]>([]);
  const [accountCodes, setAccountCodes] = useState<AccountCodeEntry[]>([]);
  const [legendDefinitions, setLegendDefinitions] = useState<LegendDefinition[]>([]);
  const [colorRules, setColorRules] = useState<CellColorRule[]>(() => loadColorRules());
  const [manualOverrides, setManualOverrides] = useState<Record<string, AssetManualOverride>>(() =>
    loadManualOverrides()
  );

  const [locationFilter, setLocationFilter] = useState<string>('all');
  const [selectedAssetKey, setSelectedAssetKey] = useState<string | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
  };

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 3500);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const toggles = loadBuiltinToggles();
        const [builtin, savedCustom] = await Promise.all([
          loadBuiltinData(toggles),
          loadCustomSheets(),
        ]);
        if (cancelled) return;
        setBuiltinSources(builtin.sources);
        setAccountCodes(builtin.accountCodes);
        setLegendDefinitions(builtin.legendDefinitions);
        setCustomSources(savedCustom);
      } catch (err) {
        if (cancelled) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Não foi possível carregar as planilhas do 10º GBM.'
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    init();
    return () => {
      cancelled = true;
    };
  }, []);

  const allSources = useMemo(
    () => [...builtinSources, ...customSources],
    [builtinSources, customSources]
  );

  const correlatedAssets = useMemo(
    () => correlateAssets(allSources, accountCodes, manualOverrides),
    [allSources, accountCodes, manualOverrides]
  );

  const selectedAsset = useMemo(
    () =>
      selectedAssetKey
        ? correlatedAssets.find((a) => a.inventoryKey === selectedAssetKey) || null
        : null,
    [correlatedAssets, selectedAssetKey]
  );

  const summaryCounts = useMemo(() => {
    const locSet = new Set<string>();
    let discrepancies = 0;
    for (const a of correlatedAssets) {
      locSet.add(a.locationNormalized);
      if (
        a.isMissing ||
        a.isLocationUnknown ||
        a.missingFromLocationSheet ||
        a.missingFromAnnualInventory ||
        a.hasSerialMismatch
      ) {
        discrepancies += 1;
      }
    }
    return {
      totalLocations: locSet.size,
      totalDiscrepancies: discrepancies,
      activeSourcesCount: allSources.filter((s) => s.active).length,
    };
  }, [correlatedAssets, allSources]);

  const handleToggleSource = (id: string) => {
    const isBuiltin = builtinSources.some((s) => s.id === id);
    if (isBuiltin) {
      setBuiltinSources((prev) => {
        const next = prev.map((s) => (s.id === id ? { ...s, active: !s.active } : s));
        const toggles: Record<string, boolean> = {};
        next.forEach((s) => {
          toggles[s.id] = s.active;
        });
        saveBuiltinToggles(toggles);
        return next;
      });
    } else {
      setCustomSources((prev) =>
        prev.map((s) => {
          if (s.id !== id) return s;
          const updated = { ...s, active: !s.active };
          saveCustomSheet(updated);
          return updated;
        })
      );
    }
  };

  const handleImportComplete = async (source: SpreadsheetSource) => {
    setCustomSources((prev) => [...prev, source]);
    await saveCustomSheet(source);
    const colorSuffix =
      source.detectedColors.length > 0
        ? ` (${source.detectedColors.length} cores de célula extraídas)`
        : '';
    showToast(`Planilha "${source.name}" correlacionada com ${source.rowCount} itens${colorSuffix}.`);
  };

  const handleDeleteCustomSource = async (id: string) => {
    setCustomSources((prev) => prev.filter((s) => s.id !== id));
    await deleteCustomSheet(id);
    showToast('Planilha removida da base.');
  };

  const handleSaveColorRules = (rules: CellColorRule[]) => {
    setColorRules(rules);
    saveColorRules(rules);
    showToast('Legenda de cores atualizada.');
  };

  const handleSaveOverride = (inventoryKey: string, override: AssetManualOverride | null) => {
    setManualOverrides((prev) => {
      const next = { ...prev };
      if (override === null) {
        delete next[inventoryKey];
      } else {
        next[inventoryKey] = override;
      }
      saveManualOverrides(next);
      return next;
    });
    showToast(
      override === null
        ? `Item Nº ${inventoryKey} restaurado aos dados originais.`
        : `Alterações salvas para o item Nº ${inventoryKey}.`
    );
  };

  const handleBatchApplyColor = (inventoryKeys: string[], hex: string | null) => {
    const now = new Date().toISOString();
    setManualOverrides((prev) => {
      const next = { ...prev };
      for (const key of inventoryKeys) {
        next[key] = {
          ...(next[key] || {}),
          cellColorHex: hex,
          updatedAt: now,
        };
      }
      saveManualOverrides(next);
      return next;
    });
    showToast(
      hex
        ? `Cor ${hex} aplicada a ${inventoryKeys.length} ${inventoryKeys.length === 1 ? 'bem' : 'bens'}.`
        : `Cor removida de ${inventoryKeys.length} ${inventoryKeys.length === 1 ? 'bem' : 'bens'}.`
    );
  };

  const handleOpenLocationInTable = (loc: string) => {
    setLocationFilter(loc);
    setActiveTab('consulta');
  };

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 text-slate-900">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        totalAssets={correlatedAssets.length}
        totalLocations={summaryCounts.totalLocations}
        totalDiscrepancies={summaryCounts.totalDiscrepancies}
        activeSourcesCount={summaryCounts.activeSourcesCount}
        totalSourcesCount={allSources.length}
        colorRulesCount={colorRules.length}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Clean 64px Institutional Top Bar */}
        <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Abrir menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden text-slate-400 sm:inline whitespace-nowrap">10º GBM</span>
              <span className="hidden text-slate-300 sm:inline">/</span>
              <h1 className="font-display text-base font-semibold tracking-tight text-slate-900 truncate">
                {TAB_TITLES[activeTab]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Export Dropdown */}
            <div className="relative">
              <button
                type="button"
                disabled={loading || correlatedAssets.length === 0}
                onClick={() => setExportMenuOpen((v) => !v)}
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Exportar</span>
              </button>
              {exportMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-20"
                    onClick={() => setExportMenuOpen(false)}
                    aria-hidden="true"
                  />
                  <div className="absolute right-0 z-30 mt-1.5 w-48 overflow-hidden rounded-md border border-slate-200 bg-white py-1 shadow-lg text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setExportMenuOpen(false);
                        exportCorrelatedToXlsx(correlatedAssets, colorRules);
                        showToast('Planilha consolidada exportada em Excel (.xlsx).');
                      }}
                      className="block w-full px-3.5 py-2 text-left text-slate-700 hover:bg-slate-50"
                    >
                      Exportar Excel (.xlsx)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setExportMenuOpen(false);
                        exportCorrelatedToCsv(correlatedAssets, colorRules);
                        showToast('Planilha consolidada exportada em CSV.');
                      }}
                      className="block w-full px-3.5 py-2 text-left text-slate-700 hover:bg-slate-50"
                    >
                      Exportar CSV (ponto-e-vírgula)
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* Primary CTA: Import Spreadsheet */}
            <button
              type="button"
              onClick={() => setImportModalOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-red-700 px-3.5 text-xs font-medium text-white hover:bg-red-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Importar Planilha</span>
            </button>
          </div>
        </header>

        {/* Scrollable Workspace Content */}
        <main className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
          <div className={activeTab === 'consulta' ? 'w-full' : 'mx-auto max-w-7xl'}>
            {loading ? (
              <div className="space-y-4">
                <div className="h-24 animate-pulse rounded-lg border border-slate-200 bg-white" />
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                  {[1, 2, 3, 4].map((n) => (
                    <div
                      key={n}
                      className="h-20 animate-pulse rounded-lg border border-slate-200 bg-white"
                    />
                  ))}
                </div>
                <div className="h-96 animate-pulse rounded-lg border border-slate-200 bg-white" />
              </div>
            ) : loadError ? (
              <div className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-5 text-sm text-red-800">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-700" />
                <div>
                  <div className="font-semibold">Erro ao carregar as planilhas base</div>
                  <p className="mt-1">{loadError}</p>
                </div>
              </div>
            ) : (
              <>
                {activeTab === 'consulta' && (
                  <AssetTableView
                    assets={correlatedAssets}
                    colorRules={colorRules}
                    locationFilter={locationFilter}
                    onLocationFilterChange={setLocationFilter}
                    onSelectAsset={(asset) => setSelectedAssetKey(asset.inventoryKey)}
                    onBatchApplyColor={handleBatchApplyColor}
                  />
                )}

                {activeTab === 'localizacoes' && (
                  <LocationsView
                    assets={correlatedAssets}
                    colorRules={colorRules}
                    onOpenLocationInTable={handleOpenLocationInTable}
                    onSelectAsset={(asset) => setSelectedAssetKey(asset.inventoryKey)}
                  />
                )}

                {activeTab === 'divergencias' && (
                  <DiscrepanciesView
                    assets={correlatedAssets}
                    onSelectAsset={(asset) => setSelectedAssetKey(asset.inventoryKey)}
                  />
                )}

                {activeTab === 'planilhas' && (
                  <SpreadsheetsView
                    sources={allSources}
                    accountCodes={accountCodes}
                    legendDefinitions={legendDefinitions}
                    onToggleSource={handleToggleSource}
                    onDeleteCustomSource={handleDeleteCustomSource}
                    onOpenImportModal={() => setImportModalOpen(true)}
                  />
                )}

                {activeTab === 'cores' && (
                  <ColorsAndLegendsView
                    assets={correlatedAssets}
                    colorRules={colorRules}
                    accountCodes={accountCodes}
                    legendDefinitions={legendDefinitions}
                    onSaveColorRules={handleSaveColorRules}
                    onBatchApplyColor={handleBatchApplyColor}
                  />
                )}
              </>
            )}
          </div>
        </main>
      </div>

      {/* Asset Detail Slide-over Drawer */}
      <AssetDetailDrawer
        asset={selectedAsset}
        colorRules={colorRules}
        legendDefinitions={legendDefinitions}
        onClose={() => setSelectedAssetKey(null)}
        onSaveOverride={handleSaveOverride}
      />

      {/* Multi-format Spreadsheet Import Modal */}
      <ImportModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onImportComplete={handleImportComplete}
      />

      {/* Non-intrusive Feedback Toast */}
      {toastMessage && (
        <div className="fixed bottom-5 right-5 z-50 rounded-md border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-medium text-white shadow-lg">
          {toastMessage}
        </div>
      )}
    </div>
  );
}
