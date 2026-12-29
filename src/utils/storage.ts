import type { AssetManualOverride, CellColorRule, SpreadsheetSource } from '../types/inventory';

const DB_NAME = 'patrimonio_10gbm_db';
const DB_VERSION = 1;
const STORE_CUSTOM_SHEETS = 'custom_sheets';
const STORE_META = 'meta';

const LS_COLOR_RULES = 'p10gbm_color_rules_v1';
const LS_OVERRIDES = 'p10gbm_overrides_v1';
const LS_BUILTIN_TOGGLES = 'p10gbm_builtin_toggles_v1';

export const DEFAULT_COLOR_RULES: CellColorRule[] = [
  {
    id: 'color-green',
    hex: '#DCFCE7',
    name: 'Conferido / Localizado',
    description: 'Bem verificado fisicamente no local registrado durante a fiscalização.',
    category: 'conferencia',
  },
  {
    id: 'color-red',
    hex: '#FEE2E2',
    name: 'Em Falta / Não Localizado',
    description: 'Bem não encontrado no setor informado; requer busca ou sindicância.',
    category: 'alerta',
  },
  {
    id: 'color-yellow',
    hex: '#FEF3C7',
    name: 'Atenção / Divergência',
    description: 'Divergência de número de série, plaqueta ou localização a confirmar.',
    category: 'alerta',
  },
  {
    id: 'color-blue',
    hex: '#DBEAFE',
    name: 'Acautelado / Transferido',
    description: 'Bem sob cautela ou transferido para outro DBM / unidade apoiada.',
    category: 'cautela',
  },
  {
    id: 'color-orange',
    hex: '#FFEDD5',
    name: 'Inoperante / Avaria',
    description: 'Equipamento inoperante, quebrado ou aguardando manutenção técnica.',
    category: 'status',
  },
  {
    id: 'color-purple',
    hex: '#F3E8FF',
    name: 'Em Processo de Baixa',
    description: 'Bem com laudo de imprestabilidade ou em processo de desincorporação.',
    category: 'baixa',
  },
  {
    id: 'color-gray',
    hex: '#E2E8F0',
    name: 'Depósito de Descarte',
    description: 'Material segregado no depósito de descarte aguardando destinação final.',
    category: 'baixa',
  },
];

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponível'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_CUSTOM_SHEETS)) {
        db.createObjectStore(STORE_CUSTOM_SHEETS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadCustomSheets(): Promise<SpreadsheetSource[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_CUSTOM_SHEETS, 'readonly');
      const store = tx.objectStore(STORE_CUSTOM_SHEETS);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as SpreadsheetSource[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveCustomSheet(sheet: SpreadsheetSource): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_CUSTOM_SHEETS, 'readwrite');
      const store = tx.objectStore(STORE_CUSTOM_SHEETS);
      store.put(sheet);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('Falha ao salvar planilha localmente:', err);
  }
}

export async function deleteCustomSheet(id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_CUSTOM_SHEETS, 'readwrite');
      const store = tx.objectStore(STORE_CUSTOM_SHEETS);
      store.delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('Falha ao remover planilha localmente:', err);
  }
}

export function loadColorRules(): CellColorRule[] {
  try {
    const raw = localStorage.getItem(LS_COLOR_RULES);
    if (!raw) return DEFAULT_COLOR_RULES;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_COLOR_RULES;
  } catch {
    return DEFAULT_COLOR_RULES;
  }
}

export function saveColorRules(rules: CellColorRule[]): void {
  try {
    localStorage.setItem(LS_COLOR_RULES, JSON.stringify(rules));
  } catch {
    // ignore storage quota errors
  }
}

export function loadManualOverrides(): Record<string, AssetManualOverride> {
  try {
    const raw = localStorage.getItem(LS_OVERRIDES);
    if (!raw) return {};
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

export function saveManualOverrides(overrides: Record<string, AssetManualOverride>): void {
  try {
    localStorage.setItem(LS_OVERRIDES, JSON.stringify(overrides));
  } catch {
    // ignore
  }
}

export function loadBuiltinToggles(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(LS_BUILTIN_TOGGLES);
    if (!raw) return {};
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

export function saveBuiltinToggles(toggles: Record<string, boolean>): void {
  try {
    localStorage.setItem(LS_BUILTIN_TOGGLES, JSON.stringify(toggles));
  } catch {
    // ignore
  }
}

const LS_SISCOM_MANUAL_LINKS = 'p10gbm_siscom_manual_links_v1';
const META_FLEET_VEHICLES = 'fleet_vehicles_v1';

export function loadSiscomManualLinks(): Record<string, string> {
  try {
    const raw = localStorage.getItem(LS_SISCOM_MANUAL_LINKS);
    if (!raw) return {};
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

export function saveSiscomManualLinks(links: Record<string, string>): void {
  try {
    localStorage.setItem(LS_SISCOM_MANUAL_LINKS, JSON.stringify(links));
  } catch {
    // ignore
  }
}

export async function loadCachedFleetVehicles<T = unknown>(): Promise<T[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_META, 'readonly');
      const store = tx.objectStore(STORE_META);
      const req = store.get(META_FLEET_VEHICLES);
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as T[]) : []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveCachedFleetVehicles<T = unknown>(vehicles: T[]): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_META, 'readwrite');
      const store = tx.objectStore(STORE_META);
      store.put(vehicles, META_FLEET_VEHICLES);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('Falha ao salvar cache local de viaturas:', err);
  }
}

const LS_FLEET_OVERRIDES = 'p10gbm_fleet_overrides_v1';

export function loadFleetOverrides<T = Record<string, unknown>>(): T {
  try {
    const raw = localStorage.getItem(LS_FLEET_OVERRIDES);
    if (!raw) return {} as T;
    const parsed = JSON.parse(raw);
    return (parsed && typeof parsed === 'object' ? parsed : {}) as T;
  } catch {
    return {} as T;
  }
}

export function saveFleetOverrides(overrides: Record<string, unknown>): void {
  try {
    localStorage.setItem(LS_FLEET_OVERRIDES, JSON.stringify(overrides));
  } catch {
    // ignore storage quota errors
  }
}


