import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let readable = error.message || 'Ocorreu um erro inesperado.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string; operationType?: string };
      if (parsed && typeof parsed.error === 'string') {
        if (parsed.error.toLowerCase().includes('quota')) {
          readable =
            'O limite diário gratuito do banco de dados foi atingido. A cota é renovada automaticamente no dia seguinte.';
        } else if (parsed.error.toLowerCase().includes('permission')) {
          readable =
            'Permissão negada ao sincronizar com o banco de dados Supabase. Verifique a conexão e recarregue a página.';
        } else {
          readable = parsed.error;
        }
      }
    } catch {
      // Non-JSON error message
    }
    return { hasError: true, message: readable };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('ErrorBoundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-slate-900">
          <div className="w-full max-w-md rounded-xl border border-red-200 bg-white p-6 shadow-sm">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-700">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Erro de Sincronização
                </h2>
                <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                  {this.state.message}
                </p>
              </div>
            </div>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex h-9 items-center gap-2 rounded-md bg-red-700 px-4 text-xs font-medium text-white hover:bg-red-800"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Recarregar Plataforma
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
