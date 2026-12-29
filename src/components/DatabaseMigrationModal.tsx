import { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  UploadCloud,
  X,
} from 'lucide-react';
import migrationSql from '../../supabase/migrations/20261228_init_patrimonio_10gbm.sql?raw';
import { supabaseSqlEditorUrl } from '../supabase';
import type { SupabaseConnectionStatus } from '../utils/supabaseSync';

export interface BackupDownloadMeta {
  fileName: string;
  exportedAt: string;
  sizeKb: number;
}

interface DatabaseMigrationModalProps {
  open: boolean;
  onClose: () => void;
  supabaseStatus: SupabaseConnectionStatus;
  assetsCount: number;
  overridesCount: number;
  siscomRecordsCount: number;
  siscomLinksCount: number;
  colorRulesCount: number;
  lastBackup: BackupDownloadMeta | null;
  onDownloadFullBackup: () => BackupDownloadMeta;
  onRefreshSupabase: () => Promise<void>;
  onUploadEverythingToSupabase: (onProgress: (stage: string) => void) => Promise<void>;
}

export function DatabaseMigrationModal({
  open,
  onClose,
  supabaseStatus,
  assetsCount,
  overridesCount,
  siscomRecordsCount,
  siscomLinksCount,
  colorRulesCount,
  lastBackup,
  onDownloadFullBackup,
  onRefreshSupabase,
  onUploadEverythingToSupabase,
}: DatabaseMigrationModalProps) {
  const [copiedSql, setCopiedSql] = useState(false);
  const [checking, setChecking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progressStage, setProgressStage] = useState<string>('');

  useEffect(() => {
    if (!open) return;
    setChecking(true);
    void onRefreshSupabase().finally(() => setChecking(false));
  }, [open, onRefreshSupabase]);

  if (!open) return null;

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(migrationSql);
      setCopiedSql(true);
      window.setTimeout(() => setCopiedSql(false), 2500);
    } catch {
      // Clipboard API fallback ignored if blocked
    }
  };

  const handleRefresh = async () => {
    setChecking(true);
    try {
      await onRefreshSupabase();
    } finally {
      setChecking(false);
    }
  };

  const handleUploadAll = async () => {
    setUploading(true);
    setProgressStage('Iniciando envio completo para o Supabase...');
    try {
      await onUploadEverythingToSupabase((stage) => setProgressStage(stage));
      setProgressStage('');
    } finally {
      setUploading(false);
    }
  };

  const canUploadEverything = supabaseStatus.ready && supabaseStatus.catalogTablesReady;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
              <Database className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Banco de Dados Supabase e Backup Total
              </h2>
              <p className="text-xs text-slate-500">
                Banco único ativo: <strong className="text-slate-700">Supabase PostgreSQL</strong> ·
                Workspace compartilhado <code className="font-mono">10gbm</code>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Fechar janela de backup e migração"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5 text-xs text-slate-700">
          {/* Step 1: Download Complete Backup (today's date/time) */}
          <div
            className={`rounded-lg border p-4 space-y-3 ${
              lastBackup
                ? 'border-emerald-200 bg-emerald-50/60'
                : 'border-slate-200 bg-slate-50'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold text-slate-900">
                1. Baixar Backup Completo Agora (data e hora atual)
              </div>
              {lastBackup && (
                <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Backup salvo</span>
                </span>
              )}
            </div>
            <p className="text-slate-600 leading-relaxed">
              Baixa um arquivo <code className="font-mono text-slate-800">.json</code> completo com
              toda a base atual do Supabase:{' '}
              <strong className="font-mono text-slate-900">
                {assetsCount.toLocaleString('pt-BR')}
              </strong>{' '}
              bens patrimoniais,{' '}
              <strong className="font-mono text-slate-900">
                {overridesCount.toLocaleString('pt-BR')}
              </strong>{' '}
              alterações manuais,{' '}
              <strong className="font-mono text-slate-900">
                {siscomRecordsCount.toLocaleString('pt-BR')}
              </strong>{' '}
              registros do SISCOM,{' '}
              <strong className="font-mono text-slate-900">
                {siscomLinksCount.toLocaleString('pt-BR')}
              </strong>{' '}
              vínculos manuais e{' '}
              <strong className="font-mono text-slate-900">
                {colorRulesCount.toLocaleString('pt-BR')}
              </strong>{' '}
              regras de cor.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onDownloadFullBackup()}
                className="inline-flex h-9 items-center gap-2 rounded-md bg-slate-900 px-4 text-xs font-medium text-white hover:bg-slate-800 transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Baixar Backup Completo (.json)</span>
              </button>
              {lastBackup && (
                <span className="font-mono text-[11px] text-emerald-800">
                  {lastBackup.fileName} ({lastBackup.sizeKb.toLocaleString('pt-BR')} KB ·{' '}
                  {lastBackup.exportedAt})
                </span>
              )}
            </div>
          </div>

          {/* Step 2: Supabase Secrets & Full SQL Schema */}
          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold text-slate-900">
                2. Preparar Conexão e Tabelas Completas no Supabase
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopySql()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {copiedSql ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-700" />
                      <span className="text-emerald-700">SQL copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copiar SQL (7 tabelas)</span>
                    </>
                  )}
                </button>
                {supabaseSqlEditorUrl && (
                  <a
                    href={supabaseSqlEditorUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-8 items-center gap-1.5 rounded-md bg-emerald-700 px-3 text-xs font-medium text-white hover:bg-emerald-800 transition-colors"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Abrir SQL Editor</span>
                  </a>
                )}
              </div>
            </div>

            <div
              className={`rounded-md border px-3 py-2.5 leading-relaxed ${
                canUploadEverything
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              {canUploadEverything
                ? 'Supabase conectado e todas as 7 tabelas estão criadas e prontas para receber a base completa.'
                : supabaseStatus.errorMessage || 'Aguardando configuração do Supabase.'}
            </div>

            {!supabaseStatus.configured && (
              <div className="rounded-md bg-slate-900 px-3.5 py-2.5 font-mono text-[11px] text-slate-100 space-y-1">
                <div>Settings → Secrets no AI Studio (aceita VITE_ ou NEXT_PUBLIC_):</div>
                <div>VITE_SUPABASE_URL = https://&lt;seu-projeto&gt;.supabase.co</div>
                <div>VITE_SUPABASE_PUBLISHABLE_KEY = sua chave publishable do Supabase</div>
              </div>
            )}

            {supabaseStatus.configured && supabaseStatus.missingTables.length > 0 && (
              <ol className="list-decimal pl-5 space-y-1 text-slate-700 leading-relaxed">
                <li>
                  Clique em <strong className="text-slate-900">Copiar SQL (7 tabelas)</strong>{' '}
                  acima.
                </li>
                <li>
                  Abra o painel do Supabase → <strong className="text-slate-900">SQL Editor</strong>{' '}
                  → <strong className="text-slate-900">New query</strong>, cole o script e clique em{' '}
                  <strong className="text-slate-900">Run</strong>.
                </li>
                <li>
                  Volte para esta janela e clique em{' '}
                  <strong className="text-slate-900">Testar conexão e tabelas</strong> abaixo.
                </li>
              </ol>
            )}

            <p className="text-slate-600 leading-relaxed">
              O script cria/atualiza todas as 7 tabelas (<code className="font-mono">asset_overrides</code>,{' '}
              <code className="font-mono">color_rules</code>,{' '}
              <code className="font-mono">siscom_manual_links</code>,{' '}
              <code className="font-mono">workspace_preferences</code>,{' '}
              <code className="font-mono">patrimonio_assets</code>,{' '}
              <code className="font-mono">siscom_records</code> e{' '}
              <code className="font-mono">platform_backups</code>) e recarrega o schema cache do
              PostgREST automaticamente.
            </p>
            <pre className="max-h-36 overflow-auto rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-slate-700 leading-relaxed">
              {migrationSql}
            </pre>

            <div>
              <button
                type="button"
                disabled={checking}
                onClick={() => void handleRefresh()}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
                <span>{checking ? 'Verificando...' : 'Testar conexão e tabelas'}</span>
              </button>
            </div>
          </div>

          {/* Step 3: Upload Everything to Supabase */}
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-4 space-y-3">
            <div className="font-semibold text-slate-900">
              3. Enviar Absolutamente Tudo para o Supabase
            </div>
            <p className="text-slate-600 leading-relaxed">
              Envia todos os{' '}
              <strong className="font-mono text-slate-900">
                {assetsCount.toLocaleString('pt-BR')}
              </strong>{' '}
              bens do Patrimônio Oficial, os{' '}
              <strong className="font-mono text-slate-900">
                {siscomRecordsCount.toLocaleString('pt-BR')}
              </strong>{' '}
              registros do SISCOM, todas as{' '}
              <strong className="font-mono text-slate-900">
                {overridesCount.toLocaleString('pt-BR')}
              </strong>{' '}
              edições manuais, cores, vínculos e preferências diretamente para o PostgreSQL
              compartilhado do 10º GBM (assim qualquer login verá exatamente os mesmos dados).
            </p>

            {!lastBackup && (
              <p className="text-[11px] font-medium text-amber-800">
                Recomendação: clique primeiro em “Baixar Backup Completo (.json)” no passo 1 acima
                para guardar sua cópia de segurança local antes de subir para o Supabase.
              </p>
            )}

            {uploading && progressStage && (
              <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-white px-3 py-2 text-xs font-medium text-emerald-800">
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                <span>{progressStage}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!canUploadEverything || uploading}
                onClick={() => void handleUploadAll()}
                className="inline-flex h-10 items-center gap-2 rounded-md bg-emerald-700 px-4 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50 transition-colors"
              >
                {uploading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Enviando toda a base...</span>
                  </>
                ) : (
                  <>
                    <UploadCloud className="h-4 w-4" />
                    <span>Enviar Absolutamente Tudo para o Supabase</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
