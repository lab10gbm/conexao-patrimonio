import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Eraser,
  FilterX,
  MapPin,
  Palette,
  Search,
} from 'lucide-react';
import type { CellColorRule, CorrelatedAsset } from '../types/inventory';
import { getTableExtraColumns } from '../utils/correlator';
import { formatBRLCurrency, stripAccents } from '../utils/spreadsheetParser';

import { formatSiscomEstado } from '../utils/siscomCorrelator';

type StatusFilter =
  | 'all'
  | 'with_aapat'
  | 'without_aapat'
  | 'siscom_unified'
  | 'siscom_conflict'
  | 'missing'
  | 'no_location'
  | 'write_off'
  | 'inop'
  | 'loaned'
  | 'checked'
  | 'colored'
  | 'uncolored'
  | 'single_source';

interface ColumnDef {
  id: string;
  label: string;
  minWidth: string;
  align?: 'left' | 'right';
  isDynamic?: boolean;
  isCore?: boolean;
  getSortValue: (a: CorrelatedAsset) => string | number;
}

const STANDARD_COLUMNS: ColumnDef[] = [
  {
    id: 'item_order',
    label: 'Item (Ord.)',
    minWidth: 'min-w-[92px]',
    align: 'right',
    getSortValue: (a) => a.itemOrder,
  },
  {
    id: 'location',
    label: 'Localização Física',
    minWidth: 'min-w-[165px]',
    isCore: true,
    getSortValue: (a) => a.locationNormalized,
  },
  {
    id: 'description',
    label: 'Descrição do Bem',
    minWidth: 'min-w-[280px] max-w-[360px]',
    isCore: true,
    getSortValue: (a) => a.description,
  },
  {
    id: 'aapat_sei',
    label: 'AAPat / Processo SEI',
    minWidth: 'min-w-[225px] max-w-[295px]',
    isCore: true,
    getSortValue: (a) => a.aapatSei || '',
  },
  {
    id: 'status_color',
    label: 'Situação / Cor',
    minWidth: 'min-w-[175px]',
    isCore: true,
    getSortValue: (a) =>
      `${a.isMissing ? '0' : '1'}-${a.cellColorHex || 'ZZZ'}-${a.statusFlag || ''}`,
  },
  {
    id: 'observations',
    label: 'Observações',
    minWidth: 'min-w-[210px] max-w-[290px]',
    isCore: true,
    getSortValue: (a) => a.observations || '',
  },
  {
    id: 'conservation_functional',
    label: 'Conservação / Uso',
    minWidth: 'min-w-[165px]',
    isCore: true,
    getSortValue: (a) => `${a.conservationState || ''} ${a.functionalCondition || ''}`.trim(),
  },
  {
    id: 'book_value',
    label: 'Valor de Entrada',
    minWidth: 'min-w-[145px]',
    align: 'right',
    isCore: true,
    getSortValue: (a) => a.bookValue ?? -1,
  },
  {
    id: 'acquisition_date',
    label: 'Data Aquisição',
    minWidth: 'min-w-[118px]',
    getSortValue: (a) => a.acquisitionDate || '',
  },
  {
    id: 'account',
    label: 'Conta Contábil',
    minWidth: 'min-w-[230px] max-w-[280px]',
    getSortValue: (a) => `${a.accountCode || ''} ${a.accountName || ''}`.trim(),
  },
];

export interface TableExportScope {
  assets: CorrelatedAsset[];
  totalBaseCount: number;
  isFiltered: boolean;
  visibleColumnIds: string[];
  filterLabels: string[];
  tintRows: boolean;
}

interface AssetTableViewProps {
  assets: CorrelatedAsset[];
  colorRules: CellColorRule[];
  locationFilter: string;
  onLocationFilterChange: (loc: string) => void;
  onSelectAsset: (asset: CorrelatedAsset) => void;
  onBatchApplyColor: (inventoryKeys: string[], hex: string | null) => void;
  onExportScopeChange?: (scope: TableExportScope) => void;
  hiddenColumnIds?: string[];
  onHiddenColumnsChange?: (ids: string[]) => void;
}

export function AssetTableView({
  assets,
  colorRules,
  locationFilter,
  onLocationFilterChange,
  onSelectAsset,
  onBatchApplyColor,
  onExportScopeChange,
  hiddenColumnIds,
  onHiddenColumnsChange,
}: AssetTableViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [colorFilter, setColorFilter] = useState<string>('all');
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const [sortColId, setSortColId] = useState<string>('inventory');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [tintRows, setTintRows] = useState(true);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [bulkColorHex, setBulkColorHex] = useState<string>(colorRules[0]?.hex || '#DCFCE7');

  // Column visibility: synced with cloud workspace preferences when provided
  const [localHiddenColumns, setLocalHiddenColumns] = useState<Set<string>>(new Set());
  const hiddenColumns = useMemo(
    () => (hiddenColumnIds ? new Set(hiddenColumnIds) : localHiddenColumns),
    [hiddenColumnIds, localHiddenColumns]
  );
  const [columnsMenuOpen, setColumnsMenuOpen] = useState(false);

  const dynamicExtraCols = useMemo(() => getTableExtraColumns(assets), [assets]);

  const allColumns: ColumnDef[] = useMemo(() => {
    const dynDefs: ColumnDef[] = dynamicExtraCols.map((colName) => ({
      id: `extra:${colName}`,
      label: colName,
      minWidth: 'min-w-[160px]',
      isDynamic: true,
      getSortValue: (a) => a.extraFields[colName] || '',
    }));
    return [...STANDARD_COLUMNS, ...dynDefs];
  }, [dynamicExtraCols]);

  const visibleColumns = useMemo(
    () => allColumns.filter((col) => !hiddenColumns.has(col.id)),
    [allColumns, hiddenColumns]
  );

  const colorRuleByHex = useMemo(() => {
    const map = new Map<string, CellColorRule>();
    colorRules.forEach((r) => map.set(r.hex.toUpperCase(), r));
    return map;
  }, [colorRules]);

  const uniqueLocations = useMemo(() => {
    const counts = new Map<string, number>();
    assets.forEach((a) => {
      counts.set(a.locationNormalized, (counts.get(a.locationNormalized) || 0) + 1);
    });
    return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'));
  }, [assets]);

  const uniqueAccounts = useMemo(() => {
    const map = new Map<string, { name: string; count: number }>();
    assets.forEach((a) => {
      if (!a.accountCode) return;
      const cur = map.get(a.accountCode);
      if (cur) {
        cur.count += 1;
      } else {
        map.set(a.accountCode, { name: a.accountName || a.accountCode, count: 1 });
      }
    });
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [assets]);

  const uniquePresentColors = useMemo(() => {
    const set = new Set<string>();
    assets.forEach((a) => {
      if (a.cellColorHex) set.add(a.cellColorHex.toUpperCase());
    });
    colorRules.forEach((r) => set.add(r.hex.toUpperCase()));
    return Array.from(set);
  }, [assets, colorRules]);

  const filteredAssets = useMemo(() => {
    const qRaw = searchQuery.trim();
    const qNorm = stripAccents(qRaw).toLowerCase();
    const qDigitsOnly = qRaw.replace(/^0+/, '').trim();

    const filtered = assets.filter((a) => {
      if (locationFilter !== 'all' && a.locationNormalized !== locationFilter) {
        return false;
      }
      if (accountFilter !== 'all' && a.accountCode !== accountFilter) {
        return false;
      }
      if (colorFilter !== 'all') {
        if (colorFilter === '__none__') {
          if (a.cellColorHex) return false;
        } else if ((a.cellColorHex || '').toUpperCase() !== colorFilter.toUpperCase()) {
          return false;
        }
      }

      if (statusFilter !== 'all') {
        switch (statusFilter) {
          case 'with_aapat':
            if (!a.aapatSei) return false;
            break;
          case 'without_aapat':
            if (a.aapatSei) return false;
            break;
          case 'siscom_unified':
            if (
              !(a.siscomLinks || []).some(
                (l) => l.matchType !== 'conflito' && l.matchedAssetKey === a.inventoryKey
              )
            ) {
              return false;
            }
            break;
          case 'siscom_conflict':
            if (!(a.siscomLinks || []).some((l) => l.matchType === 'conflito')) {
              return false;
            }
            break;
          case 'missing':
            if (!a.isMissing) return false;
            break;
          case 'no_location':
            if (!a.isLocationUnknown) return false;
            break;
          case 'write_off':
            if (!a.isWriteOffProcess) return false;
            break;
          case 'inop':
            if (!a.isInoperative) return false;
            break;
          case 'loaned':
            if (!a.isLoaned) return false;
            break;
          case 'checked':
            if (!a.manualOverride?.checkedAt) return false;
            break;
          case 'colored':
            if (!a.cellColorHex) return false;
            break;
          case 'uncolored':
            if (a.cellColorHex) return false;
            break;
          case 'single_source':
            if (!a.missingFromLocationSheet && !a.missingFromAnnualInventory) return false;
            break;
        }
      }

      if (!qNorm) return true;

      if (a.inventoryKey.toLowerCase() === qDigitsOnly.toLowerCase()) return true;
      if (a.inventoryNumber.toLowerCase().includes(qNorm)) return true;
      if (stripAccents(a.locationNormalized).toLowerCase().includes(qNorm)) return true;
      if (stripAccents(a.locationRaw).toLowerCase().includes(qNorm)) return true;
      if (stripAccents(a.description).toLowerCase().includes(qNorm)) return true;
      if (stripAccents(a.aapatSei).toLowerCase().includes(qNorm)) return true;
      if (stripAccents(a.observations).toLowerCase().includes(qNorm)) return true;
      if (stripAccents(a.statusFlag).toLowerCase().includes(qNorm)) return true;
      if (stripAccents(a.missingFlagRaw).toLowerCase().includes(qNorm)) return true;
      if (stripAccents(a.extraProcessFlagRaw).toLowerCase().includes(qNorm)) return true;
      if (a.accountCode.toLowerCase().includes(qNorm)) return true;
      if (a.classificationCodeRaw.toLowerCase().includes(qNorm)) return true;
      if (stripAccents(a.accountName).toLowerCase().includes(qNorm)) return true;
      if (a.acquisitionDate.toLowerCase().includes(qNorm)) return true;
      if (a.unitCode.toLowerCase().includes(qNorm)) return true;
      if (
        Object.values(a.extraFields).some((v) =>
          stripAccents(v).toLowerCase().includes(qNorm)
        )
      ) {
        return true;
      }
      if (
        (a.siscomLinks || []).some(
          (l) =>
            stripAccents(l.record.material).toLowerCase().includes(qNorm) ||
            stripAccents(l.record.acauteladoPara).toLowerCase().includes(qNorm) ||
            l.record.serialRaw.toLowerCase().includes(qNorm)
        )
      ) {
        return true;
      }

      return false;
    });

    const sortDef = allColumns.find((c) => c.id === sortColId);

    filtered.sort((a, b) => {
      if (qDigitsOnly) {
        const aExact = a.inventoryKey.toLowerCase() === qDigitsOnly.toLowerCase();
        const bExact = b.inventoryKey.toLowerCase() === qDigitsOnly.toLowerCase();
        if (aExact && !bExact) return -1;
        if (!aExact && bExact) return 1;
      }

      let cmp = 0;
      if (sortColId === 'inventory' || !sortDef) {
        const na = parseInt(a.inventoryKey, 10);
        const nb = parseInt(b.inventoryKey, 10);
        if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) {
          cmp = na - nb;
        } else {
          cmp = a.inventoryKey.localeCompare(b.inventoryKey, 'pt-BR', { numeric: true });
        }
      } else {
        const va = sortDef.getSortValue(a);
        const vb = sortDef.getSortValue(b);
        if (typeof va === 'number' && typeof vb === 'number') {
          cmp = va - vb;
        } else {
          cmp = String(va).localeCompare(String(vb), 'pt-BR', { numeric: true });
        }
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });

    return filtered;
  }, [
    assets,
    searchQuery,
    locationFilter,
    accountFilter,
    colorFilter,
    statusFilter,
    sortColId,
    sortDir,
    allColumns,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredAssets.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageAssets = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredAssets.slice(start, start + pageSize);
  }, [filteredAssets, safePage, pageSize]);

  const metrics = useMemo(() => {
    let totalValue = 0;
    let locatedCount = 0;
    let alertCount = 0;
    let coloredCount = 0;
    let aapatCount = 0;

    for (const a of filteredAssets) {
      if (a.bookValue !== null) totalValue += a.bookValue;
      if (!a.isLocationUnknown) locatedCount += 1;
      if (a.isMissing || a.isInoperative || a.hasSerialMismatch) alertCount += 1;
      if (a.cellColorHex) coloredCount += 1;
      if (a.aapatSei) aapatCount += 1;
    }
    return { totalValue, locatedCount, alertCount, coloredCount, aapatCount };
  }, [filteredAssets]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    locationFilter !== 'all' ||
    statusFilter !== 'all' ||
    colorFilter !== 'all' ||
    accountFilter !== 'all';

  const filterLabels = useMemo(() => {
    const labels: string[] = [];
    if (searchQuery.trim()) labels.push(`Busca: "${searchQuery.trim()}"`);
    if (locationFilter !== 'all') labels.push(`Localização: ${locationFilter}`);
    if (statusFilter !== 'all') {
      const statusNames: Record<Exclude<StatusFilter, 'all'>, string> = {
        with_aapat: 'Com AAPat / SEI',
        without_aapat: 'Sem AAPat / SEI',
        siscom_unified: 'Unificado com SISCOM',
        siscom_conflict: 'Conflito SISCOM',
        missing: 'Em falta / não localizado',
        no_location: 'Sem localização',
        write_off: 'Em processo de baixa',
        inop: 'Inoperante / avaria',
        loaned: 'Acautelado',
        single_source: 'Apenas em 1 planilha',
        checked: 'Conferidos manualmente',
        colored: 'Com cor de célula',
        uncolored: 'Sem cor definida',
      };
      labels.push(`Situação: ${statusNames[statusFilter]}`);
    }
    if (colorFilter !== 'all') {
      if (colorFilter === '__none__') {
        labels.push('Cor: Sem cor');
      } else {
        const rule = colorRuleByHex.get(colorFilter.toUpperCase());
        labels.push(`Cor: ${rule ? rule.name : colorFilter}`);
      }
    }
    if (accountFilter !== 'all') {
      labels.push(`Conta: ${accountFilter}`);
    }
    return labels;
  }, [searchQuery, locationFilter, statusFilter, colorFilter, accountFilter, colorRuleByHex]);

  useEffect(() => {
    onExportScopeChange?.({
      assets: filteredAssets,
      totalBaseCount: assets.length,
      isFiltered: hasActiveFilters,
      visibleColumnIds: visibleColumns.map((c) => c.id),
      filterLabels,
      tintRows,
    });
  }, [
    filteredAssets,
    assets.length,
    hasActiveFilters,
    visibleColumns,
    filterLabels,
    tintRows,
    onExportScopeChange,
  ]);

  const clearAllFilters = () => {
    setSearchQuery('');
    onLocationFilterChange('all');
    setStatusFilter('all');
    setColorFilter('all');
    setAccountFilter('all');
    setPage(1);
  };

  const toggleSort = (colId: string) => {
    if (sortColId === colId) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortColId(colId);
      setSortDir('asc');
    }
  };

  const renderSortIcon = (colId: string) => {
    if (sortColId !== colId) {
      return <ArrowUpDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />;
    }
    return sortDir === 'asc' ? (
      <ArrowUp className="h-3.5 w-3.5 shrink-0 text-red-700" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 shrink-0 text-red-700" />
    );
  };

  const applyHiddenColumns = (next: Set<string>) => {
    setLocalHiddenColumns(next);
    onHiddenColumnsChange?.(Array.from(next));
  };

  const toggleColumnVisibility = (colId: string) => {
    const next = new Set(hiddenColumns);
    if (next.has(colId)) next.delete(colId);
    else next.add(colId);
    applyHiddenColumns(next);
  };

  const showAllColumns = () => applyHiddenColumns(new Set());
  const showCompactColumns = () => {
    const next = new Set<string>();
    allColumns.forEach((c) => {
      if (!c.isCore) next.add(c.id);
    });
    applyHiddenColumns(next);
  };

  const allOnPageSelected =
    pageAssets.length > 0 && pageAssets.every((a) => selectedKeys.has(a.inventoryKey));

  const toggleSelectAllPage = () => {
    const next = new Set(selectedKeys);
    if (allOnPageSelected) {
      pageAssets.forEach((a) => next.delete(a.inventoryKey));
    } else {
      pageAssets.forEach((a) => next.add(a.inventoryKey));
    }
    setSelectedKeys(next);
  };

  const toggleSelectOne = (key: string) => {
    const next = new Set(selectedKeys);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setSelectedKeys(next);
  };

  const handleApplyBulkColor = (hex: string | null) => {
    if (selectedKeys.size === 0) return;
    onBatchApplyColor(Array.from(selectedKeys), hex);
    setSelectedKeys(new Set());
  };

  const renderCell = (asset: CorrelatedAsset, col: ColumnDef) => {
    if (col.isDynamic) {
      const colName = col.id.slice('extra:'.length);
      const val = asset.extraFields[colName];
      return (
        <span className="text-xs text-slate-700">{val || '—'}</span>
      );
    }

    switch (col.id) {
      case 'item_order':
        return (
          <span className="font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
            {asset.itemOrder < 99999 ? asset.itemOrder : '—'}
          </span>
        );

      case 'location':
        return (
          <div
            className={`flex items-start gap-1.5 text-sm font-medium ${
              asset.isLocationUnknown ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span className="leading-snug">{asset.locationNormalized}</span>
          </div>
        );

      case 'description':
        return (
          <div className="line-clamp-2 text-sm text-slate-800 leading-snug" title={asset.description}>
            {asset.description}
          </div>
        );

      case 'aapat_sei':
        return (
          <div
            className={`line-clamp-2 font-mono text-xs leading-snug ${
              asset.aapatSei ? 'font-medium text-slate-900' : 'text-slate-400'
            }`}
            title={asset.aapatSei || undefined}
          >
            {asset.aapatSei || '—'}
          </div>
        );

      case 'status_color': {
        const matchedRule = asset.cellColorHex
          ? colorRuleByHex.get(asset.cellColorHex.toUpperCase())
          : undefined;
        const exitDate = asset.extraFields['Data de Saída'];
        const statusParts: { label: string; className: string }[] = [];
        if (asset.isMissing) {
          statusParts.push({ label: 'Em falta', className: 'text-red-700 font-medium' });
        }
        if (asset.isWriteOffProcess) {
          statusParts.push({ label: 'Em baixa', className: 'text-purple-700 font-medium' });
        }
        if (exitDate) {
          statusParts.push({ label: `Saída (${exitDate})`, className: 'text-purple-700 font-medium' });
        }
        if (asset.isInoperative) {
          statusParts.push({ label: 'Inoperante', className: 'text-amber-700 font-medium' });
        }
        if (asset.isLoaned) {
          statusParts.push({ label: 'Acautelado', className: 'text-blue-700 font-medium' });
        }
        if (asset.missingFromLocationSheet) {
          statusParts.push({ label: 'Fora Local. 2026', className: 'text-slate-500' });
        }
        if (asset.missingFromAnnualInventory) {
          statusParts.push({ label: 'Fora DGPAT14', className: 'text-slate-500' });
        }
        const siscomCertain = (asset.siscomLinks || []).filter(
          (l) => l.matchType !== 'conflito' && l.matchedAssetKey === asset.inventoryKey
        );
        const siscomConflict = (asset.siscomLinks || []).some((l) => l.matchType === 'conflito');
        return (
          <div className="space-y-1">
            {asset.cellColorHex && (
              <div className="flex items-center gap-1.5 text-xs text-slate-800">
                <span
                  className="inline-block h-3 w-3 shrink-0 rounded-[2px] border border-black/20"
                  style={{ backgroundColor: asset.cellColorHex }}
                />
                <span className="truncate font-medium">
                  {matchedRule ? matchedRule.name : asset.cellColorHex}
                </span>
              </div>
            )}
            {statusParts.length > 0 ? (
              <div className="text-xs leading-snug">
                {statusParts.map((part, idx) => (
                  <span key={part.label} className={part.className}>
                    {idx > 0 ? ' · ' : ''}
                    {part.label}
                  </span>
                ))}
              </div>
            ) : !asset.cellColorHex ? (
              <span className="text-xs text-emerald-700">Regular</span>
            ) : null}
            {siscomConflict ? (
              <div className="text-[11px] font-semibold text-red-700">
                SISCOM: Conflito Pat. × Série
              </div>
            ) : siscomCertain.length > 0 ? (
              <div className="text-[11px] text-slate-600">
                SISCOM:{' '}
                <span className="font-medium text-slate-800">
                  {Array.from(
                    new Set(siscomCertain.map((l) => formatSiscomEstado(l.record.estado)))
                  ).join(' / ')}
                </span>
              </div>
            ) : null}
          </div>
        );
      }

      case 'observations':
        return (
          <div className="line-clamp-2 text-xs text-slate-700" title={asset.observations}>
            {asset.observations || '—'}
          </div>
        );

      case 'conservation_functional': {
        const parts = [asset.conservationState, asset.functionalCondition].filter(Boolean);
        return (
          <div className="text-xs leading-snug">
            {parts.length > 0 ? (
              <>
                <span className="font-medium text-slate-800">
                  {asset.conservationState || '—'}
                </span>
                {asset.functionalCondition && (
                  <span className="text-slate-500"> · {asset.functionalCondition}</span>
                )}
              </>
            ) : (
              <span className="text-slate-400">—</span>
            )}
          </div>
        );
      }

      case 'book_value':
        return (
          <span className="font-mono text-xs font-medium tabular-nums text-slate-900 whitespace-nowrap">
            {asset.bookValueFormatted}
          </span>
        );

      case 'acquisition_date':
        return (
          <span className="font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
            {asset.acquisitionDate || '—'}
          </span>
        );

      case 'account':
        return (
          <div className="text-xs leading-snug">
            <div className="font-mono tabular-nums font-medium text-slate-800">
              {asset.accountCode || asset.classificationCodeRaw || '—'}
            </div>
            {asset.accountName && (
              <div className="line-clamp-1 text-[11px] text-slate-500" title={asset.accountName}>
                {asset.accountName}
              </div>
            )}
          </div>
        );

      default:
        return <span className="text-xs text-slate-400">—</span>;
    }
  };

  return (
    <div className="space-y-4">
      {/* Primary Query Anchor */}
      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="relative lg:col-span-5">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Buscar por Nº Inventário, AAPat / SEI, Localização, Descrição, N/S ou qualquer coluna..."
              className="h-10 w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-red-700 focus:outline-none focus:ring-2 focus:ring-red-700/15"
            />
          </div>

          <div className="lg:col-span-3">
            <select
              value={locationFilter}
              onChange={(e) => {
                onLocationFilterChange(e.target.value);
                setPage(1);
              }}
              aria-label="Filtrar por localização física"
              className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-800 focus:border-red-700 focus:outline-none focus:ring-2 focus:ring-red-700/15"
            >
              <option value="all">Todas as localizações ({uniqueLocations.length})</option>
              {uniqueLocations.map(([loc, count]) => (
                <option key={loc} value={loc}>
                  {loc} ({count})
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as StatusFilter);
                setPage(1);
              }}
              aria-label="Filtrar por situação"
              className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-800 focus:border-red-700 focus:outline-none focus:ring-2 focus:ring-red-700/15"
            >
              <option value="all">Todas situações</option>
              <option value="with_aapat">Com AAPat / SEI</option>
              <option value="without_aapat">Sem AAPat / SEI</option>
              <option value="siscom_unified">Unificado com SISCOM</option>
              <option value="siscom_conflict">Conflito SISCOM (Pat. × Série)</option>
              <option value="missing">Em falta / não localizado</option>
              <option value="no_location">Sem localização</option>
              <option value="write_off">Em processo de baixa</option>
              <option value="inop">Inoperante / avaria</option>
              <option value="loaned">Acautelado</option>
              <option value="single_source">Apenas em 1 planilha</option>
              <option value="checked">Conferidos manualmente</option>
              <option value="colored">Com cor de célula</option>
              <option value="uncolored">Sem cor definida</option>
            </select>
          </div>

          <div className="lg:col-span-2">
            <select
              value={colorFilter}
              onChange={(e) => {
                setColorFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filtrar por cor de célula"
              className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-800 focus:border-red-700 focus:outline-none focus:ring-2 focus:ring-red-700/15"
            >
              <option value="all">Todas as cores</option>
              <option value="__none__">Sem cor atribuída</option>
              {uniquePresentColors.map((hex) => {
                const rule = colorRuleByHex.get(hex);
                return (
                  <option key={hex} value={hex}>
                    {rule ? `${rule.name} (${hex})` : `Cor ${hex}`}
                  </option>
                );
              })}
            </select>
          </div>
        </div>

        {/* Secondary row: account filter, column manager, row tint toggle, clear filters */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={accountFilter}
              onChange={(e) => {
                setAccountFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filtrar por conta contábil"
              className="h-8 max-w-xs rounded-md border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-700 focus:border-red-700 focus:outline-none"
            >
              <option value="all">Todas as contas contábeis ({uniqueAccounts.length})</option>
              {uniqueAccounts.map(([code, info]) => (
                <option key={code} value={code}>
                  {code} — {info.name} ({info.count})
                </option>
              ))}
            </select>

            {/* Columns visibility manager (ALL exposed by default) */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setColumnsMenuOpen((v) => !v)}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Columns3 className="h-3.5 w-3.5 text-slate-500" />
                <span>
                  Colunas ({visibleColumns.length + 1}/{allColumns.length + 1})
                </span>
              </button>

              {columnsMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-20"
                    onClick={() => setColumnsMenuOpen(false)}
                    aria-hidden="true"
                  />
                  <div className="absolute left-0 z-30 mt-1.5 w-72 overflow-hidden rounded-md border border-slate-200 bg-white shadow-xl">
                    <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-3 py-2 text-xs">
                      <button
                        type="button"
                        onClick={showAllColumns}
                        className="font-medium text-red-700 hover:text-red-800"
                      >
                        Expor todas ({allColumns.length + 1})
                      </button>
                      <button
                        type="button"
                        onClick={showCompactColumns}
                        className="text-slate-600 hover:text-slate-900"
                      >
                        Visão compacta
                      </button>
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 px-3 py-1 text-xs">
                      <div className="flex items-center justify-between py-1.5 text-slate-400">
                        <span>Nº Invent. (fixa à esquerda)</span>
                        <Check className="h-3.5 w-3.5" />
                      </div>
                      {allColumns.map((col) => {
                        const visible = !hiddenColumns.has(col.id);
                        return (
                          <label
                            key={col.id}
                            className="flex cursor-pointer items-center justify-between gap-2 py-1.5 text-slate-700 hover:text-slate-900 select-none"
                          >
                            <span className="truncate">
                              {col.label}
                              {col.isDynamic && (
                                <span className="ml-1 text-[10px] text-slate-400">(extra)</span>
                              )}
                            </span>
                            <input
                              type="checkbox"
                              checked={visible}
                              onChange={() => toggleColumnVisibility(col.id)}
                              className="h-3.5 w-3.5 rounded border-slate-300 text-red-700 focus:ring-red-700 shrink-0"
                            />
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600 select-none">
              <input
                type="checkbox"
                checked={tintRows}
                onChange={(e) => setTintRows(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-red-700 focus:ring-red-700"
              />
              <span>Colorir linhas conforme cor da célula</span>
            </label>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-[11px] text-slate-400 hidden sm:inline">
              {visibleColumns.length + 1} colunas · Clique em qualquer bem para ver depreciação e histórico completo
            </span>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 hover:text-red-800 whitespace-nowrap shrink-0"
              >
                <FilterX className="h-3.5 w-3.5" />
                Limpar filtros
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Flat Hairline KPI Strip */}
      <div className="grid grid-cols-2 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="px-4 py-3">
          <div className="text-xs text-slate-500">Bens na Consulta</div>
          <div className="mt-1 font-display text-xl font-semibold tabular-nums text-slate-900">
            {filteredAssets.length.toLocaleString('pt-BR')}
            <span className="ml-1.5 font-sans text-xs font-normal text-slate-400">
              / {assets.length.toLocaleString('pt-BR')} · {metrics.aapatCount.toLocaleString('pt-BR')} com AAPat
            </span>
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-xs text-slate-500">Valor de Entrada Filtrado</div>
          <div className="mt-1 font-display text-xl font-semibold tabular-nums text-slate-900">
            {formatBRLCurrency(metrics.totalValue)}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-xs text-slate-500">Com Localização Física</div>
          <div className="mt-1 font-display text-xl font-semibold tabular-nums text-slate-900">
            {metrics.locatedCount.toLocaleString('pt-BR')}
            <span className="ml-1.5 font-sans text-xs font-normal text-slate-500">
              ({filteredAssets.length > 0 ? Math.round((metrics.locatedCount / filteredAssets.length) * 100) : 0}%)
            </span>
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-xs text-slate-500">Alertas / Em Falta</div>
          <div
            className={`mt-1 font-display text-xl font-semibold tabular-nums ${
              metrics.alertCount > 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {metrics.alertCount.toLocaleString('pt-BR')}
            <span className="ml-1.5 font-sans text-xs font-normal text-slate-500">
              · {metrics.coloredCount} com cor
            </span>
          </div>
        </div>
      </div>

      {/* Bulk Color Assignment Bar */}
      {selectedKeys.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-300 bg-slate-900 px-4 py-2.5 text-white">
          <div className="flex items-center gap-2 text-sm">
            <Palette className="h-4 w-4 text-red-400" />
            <span className="font-medium tabular-nums">
              {selectedKeys.size} {selectedKeys.size === 1 ? 'bem selecionado' : 'bens selecionados'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={bulkColorHex}
              onChange={(e) => setBulkColorHex(e.target.value)}
              className="h-8 rounded-md border border-slate-700 bg-slate-800 px-2.5 text-xs text-white focus:border-red-500 focus:outline-none"
            >
              {colorRules.map((rule) => (
                <option key={rule.id} value={rule.hex}>
                  {rule.name} ({rule.hex})
                </option>
              ))}
            </select>
            <span
              className="inline-block h-5 w-5 rounded border border-white/25 shrink-0"
              style={{ backgroundColor: bulkColorHex }}
            />
            <button
              type="button"
              onClick={() => handleApplyBulkColor(bulkColorHex)}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-red-700 px-3 text-xs font-medium text-white hover:bg-red-600 whitespace-nowrap shrink-0"
            >
              <Check className="h-3.5 w-3.5" />
              Aplicar Cor
            </button>
            <button
              type="button"
              onClick={() => handleApplyBulkColor(null)}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-3 text-xs font-medium text-slate-200 hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              <Eraser className="h-3.5 w-3.5" />
              Remover Cor
            </button>
            <button
              type="button"
              onClick={() => setSelectedKeys(new Set())}
              className="px-2 text-xs text-slate-400 hover:text-white whitespace-nowrap shrink-0"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Main Correlated Master Spreadsheet Table (All Columns Exposed) */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-max min-w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase tracking-wider text-slate-500">
                <th className="sticky left-0 z-20 w-10 bg-slate-50 px-3 py-2.5">
                  <input
                    type="checkbox"
                    checked={allOnPageSelected}
                    onChange={toggleSelectAllPage}
                    aria-label="Selecionar itens desta página"
                    className="h-3.5 w-3.5 rounded border-slate-300 text-red-700 focus:ring-red-700"
                  />
                </th>
                <th className="sticky left-10 z-20 w-28 border-r border-slate-200 bg-slate-50 px-3 py-2.5 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('inventory')}
                    className="inline-flex items-center gap-1 hover:text-slate-900"
                  >
                    Nº Invent.
                    {renderSortIcon('inventory')}
                  </button>
                </th>
                {visibleColumns.map((col) => (
                  <th
                    key={col.id}
                    className={`${col.minWidth} px-3 py-2.5 whitespace-nowrap ${
                      col.align === 'right' ? 'text-right' : 'text-left'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort(col.id)}
                      className={`inline-flex items-center gap-1 hover:text-slate-900 ${
                        col.align === 'right' ? 'justify-end' : ''
                      }`}
                    >
                      <span>{col.label}</span>
                      {renderSortIcon(col.id)}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pageAssets.length === 0 ? (
                <tr>
                  <td
                    colSpan={visibleColumns.length + 2}
                    className="px-6 py-12 text-center text-sm text-slate-500"
                  >
                    Nenhum bem patrimonial encontrado para os filtros aplicados.
                  </td>
                </tr>
              ) : (
                pageAssets.map((asset) => {
                  const isSelected = selectedKeys.has(asset.inventoryKey);
                  const rowBgStyle =
                    tintRows && asset.cellColorHex
                      ? { backgroundColor: `${asset.cellColorHex}55` }
                      : undefined;

                  return (
                    <tr
                      key={asset.inventoryKey}
                      style={rowBgStyle}
                      onClick={() => onSelectAsset(asset)}
                      className="group cursor-pointer bg-white transition-colors hover:bg-slate-100/80"
                    >
                      <td
                        className="sticky left-0 z-10 w-10 bg-white px-3 py-2.5 align-top group-hover:bg-slate-100"
                        style={
                          tintRows && asset.cellColorHex
                            ? {
                                backgroundImage: `linear-gradient(${asset.cellColorHex}55, ${asset.cellColorHex}55)`,
                              }
                            : undefined
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSelectOne(asset.inventoryKey);
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => {}}
                          aria-label={`Selecionar bem ${asset.inventoryNumber}`}
                          className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-red-700 focus:ring-red-700"
                        />
                      </td>
                      <td
                        className="sticky left-10 z-10 w-28 border-r border-slate-200 bg-white px-3 py-2.5 align-top group-hover:bg-slate-100"
                        style={
                          tintRows && asset.cellColorHex
                            ? {
                                backgroundImage: `linear-gradient(${asset.cellColorHex}55, ${asset.cellColorHex}55)`,
                              }
                            : undefined
                        }
                      >
                        <div className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                          {asset.inventoryNumber}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                          {asset.sourceIds.length}{' '}
                          {asset.sourceIds.length === 1 ? 'fonte' : 'fontes'}
                        </div>
                      </td>
                      {visibleColumns.map((col) => (
                        <td
                          key={col.id}
                          className={`${col.minWidth} px-3 py-2.5 align-top ${
                            col.align === 'right' ? 'text-right' : 'text-left'
                          }`}
                        >
                          {renderCell(asset, col)}
                        </td>
                      ))}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
          <div className="flex items-center gap-3">
            <span className="tabular-nums">
              Mostrando{' '}
              <strong>
                {filteredAssets.length === 0 ? 0 : (safePage - 1) * pageSize + 1}–
                {Math.min(safePage * pageSize, filteredAssets.length)}
              </strong>{' '}
              de <strong>{filteredAssets.length.toLocaleString('pt-BR')}</strong> bens
            </span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              aria-label="Itens por página"
              className="h-7 rounded border border-slate-300 bg-white px-2 text-xs text-slate-700"
            >
              <option value={50}>50 / pág</option>
              <option value={100}>100 / pág</option>
              <option value={200}>200 / pág</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex h-7 items-center gap-1 rounded border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Anterior
            </button>
            <span className="px-2 font-mono tabular-nums text-slate-700">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex h-7 items-center gap-1 rounded border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              Próxima
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
