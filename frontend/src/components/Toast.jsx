import { createContext, useCallback, useContext, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const dismiss = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (message, type = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, message, type }]);
      setTimeout(() => dismiss(id), 4500);
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={{ notify }}>
      {children}
      <div
        aria-live="polite"
        className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-3 rounded-xl border px-4 py-3 shadow-xl backdrop-blur-md text-sm transition-all ${
              t.type === 'success'
                ? 'bg-[#171C19]/95 border-[#B7E34A]/40 text-[#F5F7F2]'
                : t.type === 'error'
                ? 'bg-[#1F1515]/95 border-red-500/40 text-red-100'
                : 'bg-[#171C19]/95 border-[#2A342D] text-[#F5F7F2]'
            }`}
          >
            {t.type === 'success' && <CheckCircle2 className="h-4 w-4 text-[#B7E34A] mt-0.5 shrink-0" />}
            {t.type === 'error' && <AlertCircle className="h-4 w-4 text-red-400 mt-0.5 shrink-0" />}
            {t.type === 'info' && <Info className="h-4 w-4 text-[#9CA89F] mt-0.5 shrink-0" />}
            <span className="flex-1 leading-snug">{t.message}</span>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              aria-label="Dismiss notification"
              className="text-[#9CA89F] hover:text-[#F5F7F2]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
