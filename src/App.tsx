import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Database,
  Download,
  FileText,
  HardDriveDownload,
  Loader2,
  Menu,
  Plus,
  Shield,
} from 'lucide-react';
import { AssetDetailDrawer } from './components/AssetDetailDrawer';
import { AssetTableView, type TableExportScope } from './components/AssetTableView';
import { ColorsAndLegendsView } from './components/ColorsAndLegendsView';
import {
  DatabaseMigrationModal,
  type BackupDownloadMeta,
} from './components/DatabaseMigrationModal';
import { DiscrepanciesView } from './components/DiscrepanciesView';
import { FleetVehiclesView } from './components/FleetVehiclesView';
import { ImportModal } from './components/ImportModal';
import { LocationsView } from './components/LocationsView';
import { Sidebar } from './components/Sidebar';
import { SiscomView } from './components/SiscomView';
import { SpreadsheetsView } from './components/SpreadsheetsView';
import type {
  AccountCodeEntry,
  ActiveTab,
  AssetManualOverride,
  CellColorRule,
  FleetVehicle,
  FleetVehicleOverride,
  LegendDefinition,
  SiscomRecord,
  SpreadsheetSource,
} from './types/inventory';
import { correlateAssets, loadBuiltinData } from './utils/correlator';
import { downloadFullPlatformBackup } from './utils/backupExporter';
import { correlateFleetVehicles, parseFleetFile } from './utils/fleetParser';
import {
  checkFleetTableReady,
  fetchAllFleetVehiclesFromSupabase,
  fetchFleetOverridesFromSupabase,
  replaceFleetVehiclesInSupabase,
  saveFleetOverridesToSupabase,
  subscribeFleetRealtime,
  type FleetTableStatus,
} from './utils/fleetSupabaseSync';
import { exportCorrelatedToPdf } from './utils/pdfExporter';
import {
  correlateSiscomWithPatrimonio,
  loadBuiltinSiscomRecords,
  parseSiscomCsv,
  SISCOM_BUILTIN_FILE,
} from './utils/siscomCorrelator';
import { exportCorrelatedToCsv, exportCorrelatedToXlsx } from './utils/spreadsheetParser';
import {
  DEFAULT_COLOR_RULES,
  deleteCustomSheet,
  loadBuiltinToggles,
  loadCachedFleetVehicles,
  loadColorRules,
  loadCustomSheets,
  loadFleetOverrides,
  loadManualOverrides,
  loadSiscomManualLinks,
  saveBuiltinToggles,
  saveCachedFleetVehicles,
  saveColorRules,
  saveCustomSheet,
  saveFleetOverrides,
  saveManualOverrides,
  saveSiscomManualLinks,
} from './utils/storage';
import {
  batchApplyColorToSupabase,
  checkSupabaseConnection,
  fetchAllFromSupabase,
  saveAssetOverrideToSupabase,
  saveColorRulesToSupabase,
  savePreferencesToSupabase,
  saveSiscomLinkToSupabase,
  subscribeSupabaseRealtime,
  uploadEverythingToSupabase,
  type SupabaseConnectionStatus,
} from './utils/supabaseSync';

const TAB_TITLES: Record<ActiveTab, string> = {
  consulta: 'Consulta Central',
  siscom: 'SISCOM × Patrimônio Oficial',
  localizacoes: 'Consulta por Localização Física',
  divergencias: 'Auditoria de Divergências',
  planilhas: 'Planilhas Correlacionadas',
  cores: 'Cores das Células e Legendas',
  viaturas: 'Viaturas da Instituição',
};

const WORKSPACE_ACTOR = '10gbm-web';

interface ToastState {
  message: string;
  variant: 'default' | 'error';
}

interface RecentLocalWrite {
  override: AssetManualOverride | null;
  writtenAtMs: number;
}

const RECENT_WRITE_GUARD_MS = 15_000;

function parseIsoMs(iso?: string): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function applyRecentLocalWriteGuard(
  supabaseMap: Record<string, AssetManualOverride>,
  recentWrites: Map<string, RecentLocalWrite>
): Record<string, AssetManualOverride> {
  const merged: Record<string, AssetManualOverride> = { ...supabaseMap };

  const now = Date.now();
  for (const [key, rec] of recentWrites.entries()) {
    if (now - rec.writtenAtMs > RECENT_WRITE_GUARD_MS) {
      recentWrites.delete(key);
      continue;
    }
    if (rec.override === null) {
      delete merged[key];
    } else {
      const existing = merged[key];
      if (!existing || parseIsoMs(existing.updatedAt) < rec.writtenAtMs - 1000) {
        merged[key] = rec.override;
      }
    }
  }

  return merged;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('consulta');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [loading, setLoading] = useState(true);
  const [supabaseBooting, setSupabaseBooting] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [migrationModalOpen, setMigrationModalOpen] = useState(false);
  const [lastBackup, setLastBackup] = useState<BackupDownloadMeta | null>(null);
  const [supabaseStatus, setSupabaseStatus] = useState<SupabaseConnectionStatus>({
    configured: false,
    ready: false,
    catalogTablesReady: false,
    missingSchema: false,
    missingTables: [],
    errorMessage: null,
  });

  const [builtinSources, setBuiltinSources] = useState<SpreadsheetSource[]>([]);
  const [customSources, setCustomSources] = useState<SpreadsheetSource[]>([]);
  const [accountCodes, setAccountCodes] = useState<AccountCodeEntry[]>([]);
  const [legendDefinitions, setLegendDefinitions] = useState<LegendDefinition[]>([]);
  const [colorRules, setColorRules] = useState<CellColorRule[]>(DEFAULT_COLOR_RULES);
  const [manualOverrides, setManualOverrides] = useState<Record<string, AssetManualOverride>>({});
  const [siscomRecords, setSiscomRecords] = useState<SiscomRecord[]>([]);
  const [siscomFileName, setSiscomFileName] = useState<string>(SISCOM_BUILTIN_FILE.fileName);
  const [siscomManualLinks, setSiscomManualLinks] = useState<Record<string, string>>({});
  const [disabledBuiltinIds, setDisabledBuiltinIds] = useState<string[]>([]);
  const [hiddenColumnIds, setHiddenColumnIds] = useState<string[]>([]);

  // Institutional Fleet (saved automatically in Supabase)
  const [fleetVehicles, setFleetVehicles] = useState<FleetVehicle[]>([]);
  const [fleetOverrides, setFleetOverrides] = useState<Record<string, FleetVehicleOverride>>(() =>
    loadFleetOverrides<Record<string, FleetVehicleOverride>>()
  );
  const [fleetTableStatus, setFleetTableStatus] = useState<FleetTableStatus>({
    configured: false,
    ready: false,
    storageMode: 'none',
    errorMessage: null,
  });
  const [fleetUploading, setFleetUploading] = useState(false);
  const [fleetUploadStage, setFleetUploadStage] = useState('');
  const [hasUnsyncedLocalFleet, setHasUnsyncedLocalFleet] = useState(false);
  const topBarFleetFileInputRef = useRef<HTMLInputElement | null>(null);

  const [locationFilter, setLocationFilter] = useState<string>('all');
  const [selectedAssetKey, setSelectedAssetKey] = useState<string | null>(null);
  const [tableExportScope, setTableExportScope] = useState<TableExportScope | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  // Authoritative Supabase snapshots + local write guard against realtime echo flicker
  const supabaseOverridesRef = useRef<Record<string, AssetManualOverride>>({});
  const supabaseSiscomRef = useRef<Record<string, string>>({});
  const recentLocalWritesRef = useRef<Map<string, RecentLocalWrite>>(new Map());

  const showToast = useCallback((message: string, variant: 'default' | 'error' = 'default') => {
    setToast({ message, variant });
  }, []);

  const syncOverridesFromRef = useCallback(() => {
    const guarded = applyRecentLocalWriteGuard(
      supabaseOverridesRef.current,
      recentLocalWritesRef.current
    );
    setManualOverrides(guarded);
    saveManualOverrides(guarded);
  }, []);

  const syncSiscomLinksFromRef = useCallback(() => {
    const next = { ...supabaseSiscomRef.current };
    setSiscomManualLinks(next);
    saveSiscomManualLinks(next);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const duration = toast.variant === 'error' ? 6000 : 3500;
    const timer = window.setTimeout(() => setToast(null), duration);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Load static builtin spreadsheets + IndexedDB custom sheets once
  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const [builtin, savedCustom, builtinSiscom] = await Promise.all([
          loadBuiltinData({}),
          loadCustomSheets(),
          loadBuiltinSiscomRecords().catch(() => [] as SiscomRecord[]),
        ]);
        if (cancelled) return;
        setBuiltinSources(builtin.sources);
        setAccountCodes(builtin.accountCodes);
        setLegendDefinitions(builtin.legendDefinitions);
        setCustomSources(savedCustom);
        setSiscomRecords(builtinSiscom);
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

  // Load & refresh authoritative Supabase PostgreSQL state
  const refreshSupabaseState = useCallback(async () => {
    const status = await checkSupabaseConnection();
    setSupabaseStatus(status);

    if (!status.ready) {
      // Fallback to local warm cache if Supabase is temporarily unreachable
      if (Object.keys(supabaseOverridesRef.current).length === 0) {
        const cachedOverrides = loadManualOverrides();
        const cachedSiscom = loadSiscomManualLinks();
        const cachedColors = loadColorRules();
        const cachedToggles = loadBuiltinToggles();
        const cachedDisabled = Object.entries(cachedToggles)
          .filter(([, active]) => active === false)
          .map(([id]) => id);
        if (Object.keys(cachedOverrides).length > 0) setManualOverrides(cachedOverrides);
        if (Object.keys(cachedSiscom).length > 0) setSiscomManualLinks(cachedSiscom);
        if (cachedColors.length > 0) setColorRules(cachedColors);
        if (cachedDisabled.length > 0) setDisabledBuiltinIds(cachedDisabled);
      }
      return;
    }

    try {
      const snap = await fetchAllFromSupabase();
      if (!snap) return;
      supabaseOverridesRef.current = snap.overrides;
      supabaseSiscomRef.current = snap.siscomLinks;
      syncOverridesFromRef();
      syncSiscomLinksFromRef();
      if (snap.colorRules && snap.colorRules.length > 0) {
        setColorRules(snap.colorRules);
        saveColorRules(snap.colorRules);
      }
      setDisabledBuiltinIds(snap.disabledBuiltinIds);
      setHiddenColumnIds(snap.hiddenColumnIds);
    } catch (err) {
      console.error('Supabase fetch error:', err);
      showToast(
        err instanceof Error
          ? `Erro ao carregar dados do Supabase: ${err.message}`
          : 'Erro ao carregar dados do Supabase.',
        'error'
      );
    }
  }, [syncOverridesFromRef, syncSiscomLinksFromRef, showToast]);

  // Connect directly to Supabase on mount + listen to Postgres Realtime changes
  useEffect(() => {
    let active = true;
    let unsubRealtime: (() => void) | null = null;
    let debounceTimer: number | null = null;

    refreshSupabaseState()
      .finally(() => {
        if (active) setSupabaseBooting(false);
      })
      .then(() => {
        if (!active) return;
        unsubRealtime = subscribeSupabaseRealtime(() => {
          if (debounceTimer) window.clearTimeout(debounceTimer);
          debounceTimer = window.setTimeout(() => {
            void refreshSupabaseState();
          }, 250);
        });
      });

    return () => {
      active = false;
      if (debounceTimer) window.clearTimeout(debounceTimer);
      unsubRealtime?.();
    };
  }, [refreshSupabaseState]);

  // Load & refresh Fleet Vehicles automatically from Supabase + IndexedDB warm cache
  const refreshFleetState = useCallback(async () => {
    const status = await checkFleetTableReady();
    setFleetTableStatus(status);
    if (!status.ready) {
      const cached = await loadCachedFleetVehicles<FleetVehicle>();
      if (cached.length > 0) {
        setFleetVehicles(cached);
        setHasUnsyncedLocalFleet(true);
      }
      return status;
    }

    try {
      const [remote, remoteOverrides] = await Promise.all([
        fetchAllFleetVehiclesFromSupabase(status.storageMode),
        fetchFleetOverridesFromSupabase().catch(() => null),
      ]);
      if (remote.length > 0) {
        setFleetVehicles(remote);
        setHasUnsyncedLocalFleet(false);
        await saveCachedFleetVehicles(remote);
      } else {
        const cached = await loadCachedFleetVehicles<FleetVehicle>();
        if (cached.length > 0) {
          setFleetVehicles(cached);
          setHasUnsyncedLocalFleet(true);
        } else {
          setFleetVehicles([]);
          setHasUnsyncedLocalFleet(false);
        }
      }
      if (remoteOverrides !== null) {
        setFleetOverrides(remoteOverrides);
        saveFleetOverrides(remoteOverrides);
      }
    } catch (err) {
      console.error('Supabase fleet fetch error:', err);
    }
    return status;
  }, []);

  useEffect(() => {
    let active = true;
    let unsubFleet: (() => void) | null = null;
    let debounceTimer: number | null = null;

    void refreshFleetState().then((status) => {
      if (!active || !status?.ready) return;
      unsubFleet = subscribeFleetRealtime(status.storageMode, () => {
        if (debounceTimer) window.clearTimeout(debounceTimer);
        debounceTimer = window.setTimeout(() => {
          void refreshFleetState();
        }, 400);
      });
    });

    return () => {
      active = false;
      if (debounceTimer) window.clearTimeout(debounceTimer);
      unsubFleet?.();
    };
  }, [refreshFleetState]);

  // Apply cloud-synced builtin source active toggles dynamically
  const effectiveBuiltinSources = useMemo(() => {
    const disabledSet = new Set(disabledBuiltinIds);
    return builtinSources.map((s) => ({
      ...s,
      active: !disabledSet.has(s.id),
    }));
  }, [builtinSources, disabledBuiltinIds]);

  const allSources = useMemo(
    () => [...effectiveBuiltinSources, ...customSources],
    [effectiveBuiltinSources, customSources]
  );

  const baseCorrelatedAssets = useMemo(
    () => correlateAssets(allSources, accountCodes, manualOverrides),
    [allSources, accountCodes, manualOverrides]
  );

  const { analysis: siscomAnalysis, enrichedAssets: correlatedAssets } = useMemo(() => {
    const res = correlateSiscomWithPatrimonio(
      siscomRecords,
      baseCorrelatedAssets,
      siscomManualLinks
    );
    return {
      analysis: { ...res.analysis, fileName: siscomFileName },
      enrichedAssets: res.enrichedAssets,
    };
  }, [siscomRecords, baseCorrelatedAssets, siscomManualLinks, siscomFileName]);

  const correlatedFleetVehicles = useMemo(
    () => correlateFleetVehicles(fleetVehicles, correlatedAssets, siscomRecords, fleetOverrides),
    [fleetVehicles, correlatedAssets, siscomRecords, fleetOverrides]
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

  const persistPreferences = async (nextDisabled: string[], nextHidden: string[]) => {
    if (!supabaseStatus.ready) {
      showToast('Supabase indisponível para salvar preferências.', 'error');
      return;
    }
    setCloudSyncing(true);
    try {
      await savePreferencesToSupabase(nextDisabled, nextHidden, WORKSPACE_ACTOR);
    } catch (err) {
      showToast(
        err instanceof Error
          ? `Falha ao salvar preferências no Supabase: ${err.message}`
          : 'Falha ao salvar preferências no Supabase.',
        'error'
      );
    } finally {
      setCloudSyncing(false);
    }
  };

  const handleToggleSource = async (id: string) => {
    const isBuiltin = builtinSources.some((s) => s.id === id);
    if (isBuiltin) {
      const disabledSet = new Set(disabledBuiltinIds);
      if (disabledSet.has(id)) disabledSet.delete(id);
      else disabledSet.add(id);
      const nextDisabled = Array.from(disabledSet);
      setDisabledBuiltinIds(nextDisabled);

      const toggles: Record<string, boolean> = {};
      builtinSources.forEach((s) => {
        toggles[s.id] = !disabledSet.has(s.id);
      });
      saveBuiltinToggles(toggles);

      await persistPreferences(nextDisabled, hiddenColumnIds);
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

  const handleHiddenColumnsChange = async (nextHidden: string[]) => {
    setHiddenColumnIds(nextHidden);
    await persistPreferences(disabledBuiltinIds, nextHidden);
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

  const handleSaveColorRules = async (rules: CellColorRule[]) => {
    if (!supabaseStatus.ready) {
      showToast('Supabase não está conectado para salvar a legenda de cores.', 'error');
      return;
    }
    const prevRules = colorRules;
    setColorRules(rules);
    saveColorRules(rules);

    setCloudSyncing(true);
    try {
      await saveColorRulesToSupabase(rules, WORKSPACE_ACTOR);
      showToast('Legenda de cores salva no Supabase.');
    } catch (err) {
      setColorRules(prevRules);
      saveColorRules(prevRules);
      showToast(
        err instanceof Error
          ? `Erro ao salvar legenda de cores no Supabase: ${err.message}`
          : 'Erro ao salvar legenda de cores no Supabase. Tente novamente.',
        'error'
      );
    } finally {
      setCloudSyncing(false);
    }
  };

  const handleSaveOverride = async (
    inventoryKey: string,
    override: AssetManualOverride | null
  ): Promise<boolean> => {
    if (!supabaseStatus.ready) {
      showToast('Supabase não está conectado. Verifique a conexão antes de salvar.', 'error');
      return false;
    }
    const nowMs = Date.now();
    recentLocalWritesRef.current.set(inventoryKey, { override, writtenAtMs: nowMs });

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

    setCloudSyncing(true);
    try {
      await saveAssetOverrideToSupabase(inventoryKey, override, WORKSPACE_ACTOR);

      if (override === null) delete supabaseOverridesRef.current[inventoryKey];
      else supabaseOverridesRef.current[inventoryKey] = override;

      showToast(
        override === null
          ? `Item Nº ${inventoryKey} restaurado aos dados originais no Supabase.`
          : `Alterações do item Nº ${inventoryKey} salvas no Supabase.`
      );
      return true;
    } catch (err) {
      recentLocalWritesRef.current.delete(inventoryKey);
      syncOverridesFromRef();
      showToast(
        err instanceof Error
          ? `Erro ao gravar o item Nº ${inventoryKey} no Supabase: ${err.message}`
          : `Erro ao gravar o item Nº ${inventoryKey} no Supabase. Tente novamente.`,
        'error'
      );
      return false;
    } finally {
      setCloudSyncing(false);
    }
  };

  const handleBatchApplyColor = async (inventoryKeys: string[], hex: string | null) => {
    if (!supabaseStatus.ready) {
      showToast('Supabase não está conectado para salvar cores em lote.', 'error');
      return;
    }
    const currentSnapshot = { ...manualOverrides };
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();

    const updatedMap: Record<string, AssetManualOverride> = { ...manualOverrides };
    for (const key of inventoryKeys) {
      const nextItem: AssetManualOverride = {
        ...(updatedMap[key] || {}),
        cellColorHex: hex,
        updatedAt: nowIso,
      };
      updatedMap[key] = nextItem;
      recentLocalWritesRef.current.set(key, { override: nextItem, writtenAtMs: nowMs });
    }
    setManualOverrides(updatedMap);
    saveManualOverrides(updatedMap);

    setCloudSyncing(true);
    try {
      await batchApplyColorToSupabase(inventoryKeys, hex, currentSnapshot, WORKSPACE_ACTOR);

      for (const key of inventoryKeys) {
        supabaseOverridesRef.current[key] = updatedMap[key];
      }

      showToast(
        hex
          ? `Cor ${hex} salva no Supabase para ${inventoryKeys.length} ${inventoryKeys.length === 1 ? 'bem' : 'bens'}.`
          : `Cor removida no Supabase de ${inventoryKeys.length} ${inventoryKeys.length === 1 ? 'bem' : 'bens'}.`
      );
    } catch (err) {
      inventoryKeys.forEach((k) => recentLocalWritesRef.current.delete(k));
      syncOverridesFromRef();
      showToast(
        err instanceof Error
          ? `Erro ao salvar cores em lote no Supabase: ${err.message}`
          : 'Erro ao salvar cores em lote no Supabase. Tente novamente.',
        'error'
      );
    } finally {
      setCloudSyncing(false);
    }
  };

  const handleOpenLocationInTable = (loc: string) => {
    setLocationFilter(loc);
    setActiveTab('consulta');
  };

  const handleSetSiscomManualLink = async (siscomId: string, inventoryKey: string | null) => {
    if (!supabaseStatus.ready) {
      showToast('Supabase não está conectado para salvar vínculo SISCOM.', 'error');
      return;
    }
    setSiscomManualLinks((prev) => {
      const next = { ...prev };
      if (inventoryKey === null) delete next[siscomId];
      else next[siscomId] = inventoryKey;
      saveSiscomManualLinks(next);
      return next;
    });

    setCloudSyncing(true);
    try {
      await saveSiscomLinkToSupabase(siscomId, inventoryKey, WORKSPACE_ACTOR);

      if (inventoryKey === null) delete supabaseSiscomRef.current[siscomId];
      else supabaseSiscomRef.current[siscomId] = inventoryKey;

      showToast(
        inventoryKey
          ? `Vínculo SISCOM → Nº ${inventoryKey} salvo no Supabase.`
          : 'Vínculo manual com o SISCOM removido no Supabase.'
      );
    } catch (err) {
      syncSiscomLinksFromRef();
      showToast(
        err instanceof Error
          ? `Erro ao salvar vínculo SISCOM no Supabase: ${err.message}`
          : 'Erro ao salvar vínculo SISCOM no Supabase. Tente novamente.',
        'error'
      );
    } finally {
      setCloudSyncing(false);
    }
  };

  const handleDownloadFullBackup = (): BackupDownloadMeta => {
    const meta = downloadFullPlatformBackup({
      exportedBy: WORKSPACE_ACTOR,
      correlatedAssets,
      manualOverrides,
      colorRules,
      siscomManualLinks,
      disabledBuiltinIds,
      hiddenColumnIds,
      siscomFileName,
      siscomRecords,
      customSources,
      accountCodes,
      legendDefinitions,
    });
    setLastBackup(meta);
    showToast(
      `Backup completo baixado: ${meta.fileName} (${meta.sizeKb.toLocaleString('pt-BR')} KB).`
    );
    return meta;
  };

  const handleUploadEverythingToSupabase = async (onProgress: (stage: string) => void) => {
    setCloudSyncing(true);
    try {
      const result = await uploadEverythingToSupabase(
        {
          assets: correlatedAssets,
          overrides: manualOverrides,
          colorRules,
          siscomRecords,
          siscomLinks: siscomManualLinks,
          disabledBuiltinIds,
          hiddenColumnIds,
          updatedBy: WORKSPACE_ACTOR,
        },
        onProgress
      );
      await refreshSupabaseState();
      showToast(
        `Tudo sincronizado no Supabase: ${result.assetsCount.toLocaleString('pt-BR')} bens, ${result.siscomRecordsCount.toLocaleString('pt-BR')} registros SISCOM, ${result.overridesCount} edições e ${result.siscomLinksCount} vínculos.`
      );
    } catch (err) {
      showToast(
        err instanceof Error
          ? `Falha no envio completo para o Supabase: ${err.message}`
          : 'Falha ao enviar todos os dados para o Supabase.',
        'error'
      );
    } finally {
      setCloudSyncing(false);
    }
  };

  const handleUploadSiscomCsv = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parseSiscomCsv(text);
      if (parsed.length === 0) {
        showToast('Nenhum registro válido encontrado no CSV do SISCOM.', 'error');
        return;
      }
      setSiscomRecords(parsed);
      setSiscomFileName(file.name);
      showToast(
        `Relatório SISCOM atualizado: ${parsed.length.toLocaleString('pt-BR')} registros carregados.`
      );
    } catch {
      showToast('Erro ao ler o arquivo CSV do SISCOM.', 'error');
    }
  };

  const handleImportFleetVehicles = async (parsed: FleetVehicle[], sourceLabel: string) => {
    setFleetVehicles(parsed);
    setActiveTab('viaturas');
    await saveCachedFleetVehicles(parsed);

    const status = await checkFleetTableReady();
    setFleetTableStatus(status);

    if (!status.ready) {
      setHasUnsyncedLocalFleet(true);
      showToast(
        `${parsed.length.toLocaleString('pt-BR')} viaturas carregadas localmente de "${sourceLabel}", mas o Supabase não está acessível no momento.`,
        'error'
      );
      return;
    }

    setFleetUploading(true);
    setFleetUploadStage(`Gravando ${parsed.length.toLocaleString('pt-BR')} viaturas no Supabase...`);
    try {
      const count = await replaceFleetVehiclesInSupabase(parsed, WORKSPACE_ACTOR, (stage) =>
        setFleetUploadStage(stage)
      );
      setHasUnsyncedLocalFleet(false);
      showToast(
        `${count.toLocaleString('pt-BR')} viaturas importadas de "${sourceLabel}" e salvas no Supabase.`
      );
    } catch (err) {
      setHasUnsyncedLocalFleet(true);
      showToast(
        err instanceof Error
          ? `Viaturas carregadas localmente, mas falhou ao gravar no Supabase: ${err.message}`
          : 'Erro ao gravar viaturas no Supabase.',
        'error'
      );
    } finally {
      setFleetUploading(false);
      setFleetUploadStage('');
    }
  };

  const handleSyncLocalFleetToSupabase = async () => {
    if (fleetVehicles.length === 0) return;
    setFleetUploading(true);
    setFleetUploadStage(
      `Enviando ${fleetVehicles.length.toLocaleString('pt-BR')} viaturas para o Supabase...`
    );
    try {
      const count = await replaceFleetVehiclesInSupabase(fleetVehicles, WORKSPACE_ACTOR, (stage) =>
        setFleetUploadStage(stage)
      );
      setHasUnsyncedLocalFleet(false);
      showToast(`${count.toLocaleString('pt-BR')} viaturas gravadas com sucesso no Supabase.`);
    } catch (err) {
      showToast(
        err instanceof Error
          ? `Falha ao gravar viaturas no Supabase: ${err.message}`
          : 'Falha ao gravar viaturas no Supabase.',
        'error'
      );
    } finally {
      setFleetUploading(false);
      setFleetUploadStage('');
    }
  };

  const handleSaveFleetOverride = async (
    vehicleId: string,
    override: FleetVehicleOverride | null
  ): Promise<boolean> => {
    const previous = fleetOverrides;
    const next: Record<string, FleetVehicleOverride> = { ...fleetOverrides };
    if (override === null) {
      delete next[vehicleId];
    } else {
      next[vehicleId] = override;
    }

    setFleetOverrides(next);
    saveFleetOverrides(next);

    if (!fleetTableStatus.ready && !supabaseStatus.ready) {
      showToast(
        'Alteração salva localmente, mas o Supabase não está acessível no momento.',
        'error'
      );
      return false;
    }

    setCloudSyncing(true);
    try {
      await saveFleetOverridesToSupabase(next);
      showToast(
        override === null
          ? 'Dados originais da viatura restaurados no Supabase.'
          : 'Cadastro e comentários da viatura salvos no Supabase.'
      );
      return true;
    } catch (err) {
      setFleetOverrides(previous);
      saveFleetOverrides(previous);
      showToast(
        err instanceof Error
          ? `Falha ao salvar alterações da viatura no Supabase: ${err.message}`
          : 'Falha ao salvar alterações da viatura no Supabase.',
        'error'
      );
      return false;
    } finally {
      setCloudSyncing(false);
    }
  };

  // Initial Supabase boot screen (prevents flashing empty/stale state before PostgreSQL loads)
  if (supabaseBooting) {
    return (
      <div className="flex h-screen flex-col items-center justify-center bg-slate-50 px-4 text-slate-900">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-red-700 text-white">
            <Shield className="h-5 w-5" />
          </div>
          <div>
            <div className="font-display text-base font-semibold text-slate-900">
              Patrimônio 10º GBM
            </div>
            <div className="flex items-center gap-1.5 text-xs text-slate-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Carregando base do Supabase...</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 text-slate-900">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        totalAssets={correlatedAssets.length}
        siscomTotalRecords={siscomAnalysis.totalRecords}
        siscomConflictCount={siscomAnalysis.conflictLinks.length}
        totalLocations={summaryCounts.totalLocations}
        totalDiscrepancies={summaryCounts.totalDiscrepancies}
        activeSourcesCount={summaryCounts.activeSourcesCount}
        totalSourcesCount={allSources.length}
        colorRulesCount={colorRules.length}
        totalVehicles={fleetVehicles.length}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        cloudSyncing={cloudSyncing || fleetUploading}
        supabaseReady={supabaseStatus.ready}
        onOpenMigrationModal={() => setMigrationModalOpen(true)}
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
            {/* Export Dropdown — respects active filters & visible columns on Consulta Central */}
            {(() => {
              const useFilteredScope =
                activeTab === 'consulta' && tableExportScope !== null;
              const targetAssets = useFilteredScope
                ? tableExportScope.assets
                : correlatedAssets;
              const isFiltered = useFilteredScope && tableExportScope.isFiltered;
              const targetCols = useFilteredScope
                ? tableExportScope.visibleColumnIds
                : undefined;
              const dateTag = new Date().toISOString().slice(0, 10);

              return (
                <div className="relative">
                  <button
                    type="button"
                    disabled={loading || correlatedAssets.length === 0}
                    onClick={() => setExportMenuOpen((v) => !v)}
                    className={`inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-xs font-medium disabled:opacity-40 whitespace-nowrap shrink-0 transition-colors ${
                      isFiltered
                        ? 'border-red-300 bg-red-50 text-red-800 hover:bg-red-100/70'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span className="tabular-nums">
                      {isFiltered
                        ? `Exportar (${targetAssets.length.toLocaleString('pt-BR')})`
                        : 'Exportar'}
                    </span>
                  </button>
                  {exportMenuOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-20"
                        onClick={() => setExportMenuOpen(false)}
                        aria-hidden="true"
                      />
                      <div className="absolute right-0 z-30 mt-1.5 w-64 overflow-hidden rounded-md border border-slate-200 bg-white py-1 shadow-lg text-xs">
                        <div className="border-b border-slate-100 bg-slate-50 px-3.5 py-2 text-[11px] text-slate-500">
                          {isFiltered ? (
                            <span>
                              Lista filtrada atual:{' '}
                              <strong className="font-mono tabular-nums text-slate-800">
                                {targetAssets.length.toLocaleString('pt-BR')}
                              </strong>{' '}
                              {targetAssets.length === 1 ? 'bem' : 'bens'}
                            </span>
                          ) : (
                            <span>
                              Tabela atual:{' '}
                              <strong className="font-mono tabular-nums text-slate-800">
                                {targetAssets.length.toLocaleString('pt-BR')}
                              </strong>{' '}
                              bens (colunas visíveis)
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={targetAssets.length === 0}
                          onClick={() => {
                            setExportMenuOpen(false);
                            const fname = isFiltered
                              ? `patrimonio_10gbm_filtrado_${dateTag}.pdf`
                              : `patrimonio_10gbm_${dateTag}.pdf`;
                            exportCorrelatedToPdf({
                              assets: targetAssets,
                              totalBaseCount: correlatedAssets.length,
                              colorRules,
                              fileName: fname,
                              visibleColumnIds: targetCols,
                              isFiltered,
                              filterLabels: useFilteredScope ? tableExportScope.filterLabels : [],
                              tintRows: useFilteredScope ? tableExportScope.tintRows : true,
                            });
                            showToast(
                              `${targetAssets.length.toLocaleString('pt-BR')} ${targetAssets.length === 1 ? 'bem exportado' : 'bens exportados'} em PDF (.pdf).`
                            );
                          }}
                          className="flex w-full items-center gap-2 px-3.5 py-2 text-left font-medium text-red-700 hover:bg-red-50/70 disabled:opacity-40"
                        >
                          <FileText className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            {isFiltered
                              ? `Exportar lista filtrada · PDF (.pdf)`
                              : `Exportar PDF (.pdf)`}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={targetAssets.length === 0}
                          onClick={() => {
                            setExportMenuOpen(false);
                            const fname = isFiltered
                              ? `patrimonio_10gbm_filtrado_${dateTag}.xlsx`
                              : `patrimonio_10gbm_${dateTag}.xlsx`;
                            exportCorrelatedToXlsx(targetAssets, colorRules, fname, targetCols);
                            showToast(
                              `${targetAssets.length.toLocaleString('pt-BR')} ${targetAssets.length === 1 ? 'bem exportado' : 'bens exportados'} em Excel (.xlsx).`
                            );
                          }}
                          className="block w-full px-3.5 py-2 text-left font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40"
                        >
                          {isFiltered
                            ? `Exportar lista filtrada · Excel (.xlsx)`
                            : `Exportar Excel (.xlsx)`}
                        </button>
                        <button
                          type="button"
                          disabled={targetAssets.length === 0}
                          onClick={() => {
                            setExportMenuOpen(false);
                            const fname = isFiltered
                              ? `patrimonio_10gbm_filtrado_${dateTag}.csv`
                              : `patrimonio_10gbm_${dateTag}.csv`;
                            exportCorrelatedToCsv(targetAssets, colorRules, fname, targetCols);
                            showToast(
                              `${targetAssets.length.toLocaleString('pt-BR')} ${targetAssets.length === 1 ? 'bem exportado' : 'bens exportados'} em CSV.`
                            );
                          }}
                          className="block w-full px-3.5 py-2 text-left font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40"
                        >
                          {isFiltered
                            ? `Exportar lista filtrada · CSV (;)`
                            : `Exportar CSV (ponto-e-vírgula)`}
                        </button>

                        <div className="my-1 border-t border-slate-100" />
                        <button
                          type="button"
                          onClick={() => {
                            setExportMenuOpen(false);
                            exportCorrelatedToPdf({
                              assets: correlatedAssets,
                              totalBaseCount: correlatedAssets.length,
                              colorRules,
                              fileName: `patrimonio_10gbm_completo_${dateTag}.pdf`,
                              visibleColumnIds: targetCols,
                              isFiltered: false,
                              filterLabels: [],
                              tintRows: useFilteredScope ? tableExportScope.tintRows : true,
                            });
                            showToast(
                              `Base completa (${correlatedAssets.length.toLocaleString('pt-BR')} bens) exportada em PDF (.pdf).`
                            );
                          }}
                          className="block w-full px-3.5 py-2 text-left text-slate-500 hover:bg-slate-50 hover:text-slate-800"
                        >
                          Base completa · PDF ({correlatedAssets.length.toLocaleString('pt-BR')} bens)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setExportMenuOpen(false);
                            exportCorrelatedToXlsx(
                              correlatedAssets,
                              colorRules,
                              `patrimonio_10gbm_completo_${dateTag}.xlsx`
                            );
                            showToast(
                              `Base completa (${correlatedAssets.length.toLocaleString('pt-BR')} bens) exportada em Excel (.xlsx).`
                            );
                          }}
                          className="block w-full px-3.5 py-2 text-left text-slate-500 hover:bg-slate-50 hover:text-slate-800"
                        >
                          Base completa · Excel ({correlatedAssets.length.toLocaleString('pt-BR')} bens · todas colunas)
                        </button>

                        <div className="my-1 border-t border-slate-100" />
                        <button
                          type="button"
                          onClick={() => {
                            setExportMenuOpen(false);
                            handleDownloadFullBackup();
                          }}
                          className="flex w-full items-center gap-2 px-3.5 py-2 text-left font-medium text-slate-900 hover:bg-slate-50"
                        >
                          <HardDriveDownload className="h-3.5 w-3.5 shrink-0 text-slate-600" />
                          <span>Backup completo da plataforma (.json)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setExportMenuOpen(false);
                            setMigrationModalOpen(true);
                          }}
                          className="flex w-full items-center gap-2 px-3.5 py-2 text-left font-medium text-emerald-700 hover:bg-emerald-50/70"
                        >
                          <Database className="h-3.5 w-3.5 shrink-0" />
                          <span>Enviar tudo para o Supabase...</span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })()}

            {/* Hidden file input for direct Viaturas CSV upload from top bar */}
            <input
              ref={topBarFleetFileInputRef}
              type="file"
              accept=".csv,.tsv,.txt,.xlsx,.xls,.ods"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                void parseFleetFile(f)
                  .then((parsed) => {
                    if (parsed.length === 0) {
                      showToast(
                        'Nenhuma viatura válida encontrada no arquivo selecionado.',
                        'error'
                      );
                      return;
                    }
                    return handleImportFleetVehicles(parsed, f.name);
                  })
                  .catch((err) => {
                    showToast(
                      err instanceof Error
                        ? `Erro ao ler arquivo de viaturas: ${err.message}`
                        : 'Erro ao ler arquivo de viaturas.',
                      'error'
                    );
                  });
              }}
            />

            {/* Primary CTA: Context-aware Import */}
            <button
              type="button"
              onClick={() => {
                if (activeTab === 'viaturas') {
                  topBarFleetFileInputRef.current?.click();
                } else {
                  setImportModalOpen(true);
                }
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-red-700 px-3.5 text-xs font-medium text-white hover:bg-red-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>
                {activeTab === 'viaturas' ? 'Importar CSV de Viaturas' : 'Importar Planilha'}
              </span>
            </button>
          </div>
        </header>

        {/* Scrollable Workspace Content */}
        <main className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
          <div
            className={
              activeTab === 'consulta' || activeTab === 'viaturas' ? 'w-full' : 'mx-auto max-w-7xl'
            }
          >
            {!supabaseStatus.ready && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
                <div className="flex items-center gap-2 min-w-0">
                  <AlertCircle className="h-4 w-4 shrink-0 text-amber-700" />
                  <span>
                    {supabaseStatus.errorMessage ||
                      'Supabase não está conectado. Configure as credenciais para salvar alterações.'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMigrationModalOpen(true)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-amber-800 px-3 text-xs font-medium text-white hover:bg-amber-900 shrink-0"
                >
                  <Database className="h-3.5 w-3.5" />
                  <span>Configurar Supabase</span>
                </button>
              </div>
            )}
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
                    onBatchApplyColor={(keys, hex) => void handleBatchApplyColor(keys, hex)}
                    onExportScopeChange={setTableExportScope}
                    hiddenColumnIds={hiddenColumnIds}
                    onHiddenColumnsChange={(ids) => void handleHiddenColumnsChange(ids)}
                  />
                )}

                {activeTab === 'siscom' && (
                  <SiscomView
                    analysis={siscomAnalysis}
                    assets={correlatedAssets}
                    onSelectAsset={(asset) => setSelectedAssetKey(asset.inventoryKey)}
                    onSetManualLink={(siscomId, invKey) =>
                      void handleSetSiscomManualLink(siscomId, invKey)
                    }
                    onUploadSiscomCsv={handleUploadSiscomCsv}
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
                    siscomAnalysis={siscomAnalysis}
                    onToggleSource={(id) => void handleToggleSource(id)}
                    onDeleteCustomSource={handleDeleteCustomSource}
                    onOpenImportModal={() => setImportModalOpen(true)}
                    onOpenSiscomTab={() => setActiveTab('siscom')}
                  />
                )}

                {activeTab === 'cores' && (
                  <ColorsAndLegendsView
                    assets={correlatedAssets}
                    colorRules={colorRules}
                    accountCodes={accountCodes}
                    legendDefinitions={legendDefinitions}
                    onSaveColorRules={(rules) => void handleSaveColorRules(rules)}
                    onBatchApplyColor={(keys, hex) => void handleBatchApplyColor(keys, hex)}
                  />
                )}

                {activeTab === 'viaturas' && (
                  <FleetVehiclesView
                    vehicles={correlatedFleetVehicles}
                    fleetTableStatus={fleetTableStatus}
                    uploading={fleetUploading}
                    uploadStage={fleetUploadStage}
                    hasUnsyncedLocalFleet={hasUnsyncedLocalFleet}
                    onImportVehicles={handleImportFleetVehicles}
                    onSyncLocalFleetToSupabase={handleSyncLocalFleetToSupabase}
                    onSaveVehicleOverride={handleSaveFleetOverride}
                    onSelectAsset={(asset) => setSelectedAssetKey(asset.inventoryKey)}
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

      {/* Multi-format Spreadsheet Import Modal (also auto-detects Viaturas CSV/Excel) */}
      <ImportModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onImportComplete={handleImportComplete}
        onImportFleetVehicles={handleImportFleetVehicles}
      />

      {/* Supabase Database & Full Backup Modal */}
      <DatabaseMigrationModal
        open={migrationModalOpen}
        onClose={() => setMigrationModalOpen(false)}
        supabaseStatus={supabaseStatus}
        assetsCount={correlatedAssets.length}
        overridesCount={Object.keys(manualOverrides).length}
        siscomRecordsCount={siscomRecords.length}
        siscomLinksCount={Object.keys(siscomManualLinks).length}
        colorRulesCount={colorRules.length}
        lastBackup={lastBackup}
        onDownloadFullBackup={handleDownloadFullBackup}
        onRefreshSupabase={refreshSupabaseState}
        onUploadEverythingToSupabase={handleUploadEverythingToSupabase}
      />

      {/* Feedback Toast */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 rounded-md border px-4 py-2.5 text-xs font-medium shadow-lg ${
            toast.variant === 'error'
              ? 'border-red-700 bg-red-800 text-white'
              : 'border-slate-700 bg-slate-900 text-white'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
