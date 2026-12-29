import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  MessageSquareText,
  RotateCcw,
  X,
} from 'lucide-react';
import type {
  CorrelatedAsset,
  CorrelatedFleetVehicle,
  FleetVehicleOverride,
} from '../types/inventory';

interface FleetVehicleDetailDrawerProps {
  vehicle: CorrelatedFleetVehicle | null;
  onClose: () => void;
  onSaveOverride: (
    vehicleId: string,
    override: FleetVehicleOverride | null
  ) => Promise<boolean> | boolean | void;
  onSelectAsset: (asset: CorrelatedAsset) => void;
}

type EditableFieldKey = Exclude<keyof FleetVehicleOverride, 'comments' | 'checkedAt' | 'updatedAt'>;

interface FieldConfig {
  key: EditableFieldKey;
  label: string;
  placeholder: string;
  mono?: boolean;
  fullWidth?: boolean;
  options?: string[];
}

const FIELD_GROUPS: { title: string; fields: FieldConfig[] }[] = [
  {
    title: 'Alocação e Unidade',
    fields: [
      { key: 'tipo', label: 'Tipo de Viatura', placeholder: 'Ex: Auto Bomba Tanque, Auto Ambulância...' },
      { key: 'area', label: 'Área / CBA', placeholder: 'Ex: CBAIII, COAPH, DIR...', mono: true },
      { key: 'localidade', label: 'Localidade', placeholder: 'Adicionar localidade...', fullWidth: true },
      { key: 'lotacao', label: 'Lotação', placeholder: 'Adicionar unidade de lotação...', fullWidth: true },
      { key: 'carga', label: 'Carga', placeholder: 'Adicionar unidade de carga...', fullWidth: true },
      { key: 'unidadeOperacional', label: 'Unidade Operacional', placeholder: 'Ex: 10GBM, HCAP...', mono: true },
      { key: 'uaLotacao', label: 'UA Lotação', placeholder: 'Ex: 16.01.xxxx', mono: true },
      { key: 'uaCarga', label: 'UA Carga', placeholder: 'Ex: 16.01.xxxx', mono: true },
    ],
  },
  {
    title: 'Características e Documentação',
    fields: [
      { key: 'marca', label: 'Marca', placeholder: 'Ex: MERCEDES, IVECO, FORD...' },
      { key: 'modelo', label: 'Modelo', placeholder: 'Adicionar modelo...' },
      { key: 'ano', label: 'Ano', placeholder: 'Ex: 2022', mono: true },
      { key: 'placa', label: 'Placa', placeholder: 'Ex: RIU-8F66', mono: true },
      { key: 'renavam', label: 'Renavam', placeholder: 'Adicionar Renavam...', mono: true },
      { key: 'serie', label: 'Série', placeholder: 'Adicionar nº de série...', mono: true },
      { key: 'chassi', label: 'Chassi', placeholder: 'Adicionar número do chassi...', mono: true, fullWidth: true },
    ],
  },
  {
    title: 'Situação Operacional e Rastreamento',
    fields: [
      {
        key: 'situacao',
        label: 'Situação',
        placeholder: 'Ex: Operante ou Inoperante',
        options: ['Operante', 'Inoperante'],
      },
      {
        key: 'rastreada',
        label: 'Rastreada (GPS)',
        placeholder: 'Sim ou Não',
        options: ['Sim', 'Não'],
      },
      {
        key: 'situacaoOperacional',
        label: 'Situação Operacional',
        placeholder: 'Ex: Disponível, Indisponível (Mecânica)...',
        fullWidth: true,
      },
      { key: 'odometro', label: 'Odômetro (km)', placeholder: 'Ex: 61.688', mono: true },
      { key: 'ultInoperancia', label: 'Ult. Inoperância', placeholder: 'DD/MM/AAAA HH:MM:SS', mono: true },
      { key: 'ultPosicao', label: 'Ult. Posição', placeholder: 'DD/MM/AAAA HH:MM:SS', mono: true },
      { key: 'ultDespacho', label: 'Ult. Despacho', placeholder: 'DD/MM/AAAA HH:MM:SS', mono: true },
    ],
  },
];

const ALL_EDITABLE_KEYS: EditableFieldKey[] = FIELD_GROUPS.flatMap((g) =>
  g.fields.map((f) => f.key)
);

function buildInitialForm(v: CorrelatedFleetVehicle): Record<EditableFieldKey, string> {
  const form = {} as Record<EditableFieldKey, string>;
  for (const key of ALL_EDITABLE_KEYS) {
    form[key] = v[key] || '';
  }
  return form;
}

export function FleetVehicleDetailDrawer({
  vehicle,
  onClose,
  onSaveOverride,
  onSelectAsset,
}: FleetVehicleDetailDrawerProps) {
  const [form, setForm] = useState<Record<EditableFieldKey, string>>(() =>
    vehicle
      ? buildInitialForm(vehicle)
      : ({} as Record<EditableFieldKey, string>)
  );
  const [comments, setComments] = useState('');
  const [saving, setSaving] = useState(false);

  const vehicleId = vehicle?.id ?? null;
  const overrideUpdatedAt = vehicle?.manualOverride?.updatedAt ?? null;

  useEffect(() => {
    if (!vehicle) return;
    setForm(buildInitialForm(vehicle));
    setComments(vehicle.comments || '');
    // Sync form only when switching vehicle or after a confirmed save updates updatedAt
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vehicleId, overrideUpdatedAt]);

  const isDirty = useMemo(() => {
    if (!vehicle) return false;
    if (comments.trim() !== (vehicle.comments || '').trim()) return true;
    for (const key of ALL_EDITABLE_KEYS) {
      if ((form[key] ?? '').trim() !== (vehicle[key] || '').trim()) {
        return true;
      }
    }
    return false;
  }, [vehicle, form, comments]);

  const missingFieldsCount = useMemo(() => {
    if (!vehicle) return 0;
    return ALL_EDITABLE_KEYS.filter((k) => !(form[k] ?? '').trim()).length;
  }, [vehicle, form]);

  if (!vehicle) return null;

  const updateField = (key: EditableFieldKey, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = async (markChecked = false) => {
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const base = vehicle.baseVehicle;
      const nextOverride: FleetVehicleOverride = {
        updatedAt: now,
        checkedAt: markChecked ? now : vehicle.manualOverride?.checkedAt,
      };

      let hasAnyDiff = Boolean(nextOverride.checkedAt);
      const trimmedComments = comments.trim();
      if (trimmedComments) {
        nextOverride.comments = trimmedComments;
        hasAnyDiff = true;
      }

      for (const key of ALL_EDITABLE_KEYS) {
        const val = (form[key] ?? '').trim();
        const baseVal = (base[key] || '').trim();
        if (val !== baseVal) {
          nextOverride[key] = val;
          hasAnyDiff = true;
        }
      }

      await onSaveOverride(vehicle.id, hasAnyDiff ? nextOverride : null);
    } finally {
      setSaving(false);
    }
  };

  const handleRestore = async () => {
    setSaving(true);
    try {
      await onSaveOverride(vehicle.id, null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-[1px]">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <aside className="relative z-10 flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-lg font-bold text-slate-900">
                {vehicle.viatura}
              </span>
              <span className="text-slate-300">·</span>
              <span className="text-sm font-medium text-slate-700">
                {form.tipo || vehicle.tipo || 'Viatura'}
              </span>
              {vehicle.is10Gbm && (
                <span className="font-mono text-xs font-semibold text-red-700">10º GBM</span>
              )}
              {vehicle.manualOverride?.checkedAt && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Conferida em{' '}
                  {new Date(vehicle.manualOverride.checkedAt).toLocaleDateString('pt-BR')}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              {[form.marca || vehicle.marca, form.modelo || vehicle.modelo, form.ano || vehicle.ano]
                .filter(Boolean)
                .join(' · ') || 'Sem especificação de marca/modelo'}
              {missingFieldsCount > 0 && (
                <span className="ml-2 text-slate-400">
                  · {missingFieldsCount} {missingFieldsCount === 1 ? 'campo vazio' : 'campos vazios'}
                </span>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 shrink-0"
            aria-label="Fechar ficha da viatura"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6 text-xs">
          {/* 10º GBM match criteria */}
          {vehicle.matchReasons.length > 0 && (
            <div className="rounded-md border border-red-200 bg-red-50/70 px-3.5 py-2.5">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-red-800">
                Critério de vínculo com o 10º GBM
              </div>
              <ul className="mt-1 space-y-0.5 text-red-950">
                {vehicle.matchReasons.map((reason) => (
                  <li key={reason} className="font-medium">
                    • {reason}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Dedicated Comments / Notes Card */}
          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="fleet-vehicle-comments"
                className="flex items-center gap-2 font-display text-sm font-semibold text-slate-900"
              >
                <MessageSquareText className="h-4 w-4 text-red-700 shrink-0" />
                <span>Comentários e Observações</span>
              </label>
              {vehicle.manualOverride?.comments && (
                <span className="text-[11px] font-medium text-emerald-700">Salvo na nuvem</span>
              )}
            </div>
            <textarea
              id="fleet-vehicle-comments"
              rows={3}
              value={comments}
              onChange={(e) => setComments(e.target.value)}
              placeholder="Adicione anotações sobre esta viatura: oficina, pendência mecânica, transferência, observações de vistoria, processos SEI..."
              className="w-full rounded-md border border-slate-300 p-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-red-700 focus:outline-none"
            />
          </div>

          {/* Editable Registration Fields */}
          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Dados Cadastrais da Viatura
                </h3>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Edite qualquer campo ou preencha informações ausentes na planilha. As alterações
                  ficam preservadas no Supabase mesmo ao importar um novo CSV.
                </p>
              </div>
              {vehicle.manualOverride && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleRestore()}
                  className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-red-700 disabled:opacity-50 shrink-0"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Restaurar original da planilha
                </button>
              )}
            </div>

            {FIELD_GROUPS.map((group) => (
              <div key={group.title} className="space-y-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  {group.title}
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {group.fields.map((field) => {
                    const currentVal = form[field.key] ?? '';
                    const baseVal = vehicle.baseVehicle[field.key] || '';
                    const isEdited = currentVal.trim() !== baseVal.trim();
                    const listId = field.options ? `fleet-opt-${field.key}` : undefined;

                    return (
                      <div key={field.key} className={field.fullWidth ? 'sm:col-span-2' : ''}>
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor={`fleet-field-${field.key}`}
                            className="block text-xs font-medium text-slate-700"
                          >
                            {field.label}
                          </label>
                          {isEdited && (
                            <span
                              className="text-[10px] font-medium text-amber-700"
                              title={
                                baseVal
                                  ? `Valor original da planilha: ${baseVal}`
                                  : 'Campo preenchido manualmente (vazio na planilha)'
                              }
                            >
                              {baseVal ? 'alterado' : 'adicionado'}
                            </span>
                          )}
                        </div>
                        <input
                          id={`fleet-field-${field.key}`}
                          type="text"
                          list={listId}
                          value={currentVal}
                          onChange={(e) => updateField(field.key, e.target.value)}
                          placeholder={field.placeholder}
                          className={`mt-1 h-9 w-full rounded-md border px-3 text-slate-900 placeholder:text-slate-400 focus:border-red-700 focus:outline-none ${
                            field.mono ? 'font-mono text-xs' : 'text-sm'
                          } ${
                            isEdited
                              ? 'border-amber-300 bg-amber-50/30'
                              : 'border-slate-300 bg-white'
                          }`}
                        />
                        {field.options && (
                          <datalist id={listId}>
                            {field.options.map((opt) => (
                              <option key={opt} value={opt} />
                            ))}
                          </datalist>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* Linked Patrimônio Oficial Assets */}
          <div className="space-y-2 border-t border-slate-200 pt-4">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Bens Patrimoniais vinculados ({vehicle.linkedAssets.length})
            </h3>
            {vehicle.linkedAssets.length === 0 ? (
              <p className="text-slate-500">
                Nenhum bem patrimonial do 10º GBM vinculado diretamente a esta viatura.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {vehicle.linkedAssets.map((asset) => (
                  <button
                    key={asset.inventoryKey}
                    type="button"
                    onClick={() => {
                      onClose();
                      onSelectAsset(asset);
                    }}
                    className="flex w-full items-start justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-semibold text-slate-900">
                        Nº {asset.inventoryNumber} · {asset.locationNormalized}
                      </div>
                      <div className="mt-0.5 text-slate-600 line-clamp-2">{asset.description}</div>
                    </div>
                    <span className="shrink-0 font-medium text-red-700">Abrir →</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Linked SISCOM Records */}
          <div className="space-y-2 border-t border-slate-200 pt-4">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Itens do SISCOM vinculados ({vehicle.linkedSiscomRecords.length})
            </h3>
            {vehicle.linkedSiscomRecords.length === 0 ? (
              <p className="text-slate-500">
                Nenhum registro do SISCOM vinculado diretamente a esta viatura.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {vehicle.linkedSiscomRecords.map((rec) => (
                  <div key={rec.id} className="px-3.5 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">{rec.material}</span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {rec.patrimonioRaw || rec.serialRaw || rec.estado}
                      </span>
                    </div>
                    <div className="mt-0.5 text-slate-600">
                      {[rec.marca, rec.modelo, rec.acauteladoPara].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Sticky Save Footer (always reachable while editing any field or comment) */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-6 py-3">
          <div className="text-[11px]">
            {isDirty ? (
              <span className="font-medium text-amber-700">
                Alterações pendentes — clique em salvar para gravar no Supabase
              </span>
            ) : vehicle.manualOverride?.updatedAt ? (
              <span className="font-medium text-emerald-700">
                Salvo no Supabase em{' '}
                {new Date(vehicle.manualOverride.updatedAt).toLocaleString('pt-BR', {
                  dateStyle: 'short',
                  timeStyle: 'short',
                })}
              </span>
            ) : (
              <span className="text-slate-500">
                Dados originais da planilha · clique em qualquer campo para editar
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave(false)}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Check className="h-3.5 w-3.5" />
              {saving ? 'Salvando...' : 'Salvar Alterações'}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-red-700 px-3.5 text-xs font-medium text-white hover:bg-red-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {saving ? 'Salvando...' : 'Salvar e Marcar Conferida'}
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}
