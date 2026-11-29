import {
  AlertTriangle,
  Building2,
  FileSpreadsheet,
  Palette,
  Search,
  Shield,
  X,
} from 'lucide-react';
import type { ActiveTab } from '../types/inventory';

interface SidebarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  totalAssets: number;
  totalLocations: number;
  totalDiscrepancies: number;
  activeSourcesCount: number;
  totalSourcesCount: number;
  colorRulesCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  activeTab,
  onSelectTab,
  totalAssets,
  totalLocations,
  totalDiscrepancies,
  activeSourcesCount,
  totalSourcesCount,
  colorRulesCount,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const navItems: {
    id: ActiveTab;
    label: string;
    icon: typeof Search;
    metric: string;
    alert?: boolean;
  }[] = [
    {
      id: 'consulta',
      label: 'Consulta Central',
      icon: Search,
      metric: totalAssets.toLocaleString('pt-BR'),
    },
    {
      id: 'localizacoes',
      label: 'Por Localização',
      icon: Building2,
      metric: totalLocations.toLocaleString('pt-BR'),
    },
    {
      id: 'divergencias',
      label: 'Divergências',
      icon: AlertTriangle,
      metric: totalDiscrepancies.toLocaleString('pt-BR'),
      alert: totalDiscrepancies > 0,
    },
    {
      id: 'planilhas',
      label: 'Planilhas',
      icon: FileSpreadsheet,
      metric: `${activeSourcesCount}/${totalSourcesCount}`,
    },
    {
      id: 'cores',
      label: 'Cores e Legendas',
      icon: Palette,
      metric: colorRulesCount.toLocaleString('pt-BR'),
    },
  ];

  const handleSelect = (tab: ActiveTab) => {
    onSelectTab(tab);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex h-full w-64 flex-col bg-slate-900 text-slate-200 select-none">
      {/* Brand header */}
      <div className="flex h-16 items-center justify-between border-b border-slate-800 px-5">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-red-700 text-white">
            <Shield className="h-4 w-4" strokeWidth={2.2} />
          </div>
          <div className="min-w-0">
            <div className="font-display text-sm font-semibold tracking-tight text-white truncate">
              Patrimônio 10º GBM
            </div>
            <div className="font-mono text-[11px] text-slate-400 truncate">
              UA 160.12.178 · Angra
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
          aria-label="Fechar menu"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="Navegação principal">
        <div className="mb-2 px-2.5 text-[11px] font-medium uppercase tracking-wider text-slate-500">
          Fiscalização
        </div>
        <ul className="space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => handleSelect(item.id)}
                  className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-sm transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-slate-800 text-white font-medium'
                      : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        isActive ? 'text-red-400' : 'text-slate-400'
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span
                    className={`font-mono text-xs tabular-nums shrink-0 ${
                      item.alert
                        ? 'text-amber-400 font-medium'
                        : isActive
                          ? 'text-slate-200'
                          : 'text-slate-500'
                    }`}
                  >
                    {item.metric}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Bottom institutional footer */}
      <div className="border-t border-slate-800 px-5 py-3.5 text-xs text-slate-400">
        <div className="font-medium text-slate-300">Base Correlacionada</div>
        <div className="mt-0.5 text-[11px] text-slate-500">
          {activeSourcesCount} {activeSourcesCount === 1 ? 'planilha ativa' : 'planilhas ativas'} ·
          dados salvos no navegador
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop fixed sidebar */}
      <aside className="hidden lg:flex lg:shrink-0 border-r border-slate-800">
        {sidebarContent}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-50 flex h-full">{sidebarContent}</div>
        </div>
      )}
    </>
  );
}
