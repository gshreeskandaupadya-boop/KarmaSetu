import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { CheckCircle2, AlertTriangle, Info, XCircle, X } from 'lucide-react';

const ToastContext = createContext(null);

export function ToastItem({ toast, onDismiss }) {
  const type = toast.type || 'info';
  const palette =
    type === 'success'
      ? 'border-[#1F7A4D]/40 bg-white text-[#16212B]'
      : type === 'error'
        ? 'border-[#B3261E]/40 bg-white text-[#16212B]'
        : type === 'warning'
          ? 'border-[#9A5B00]/40 bg-white text-[#16212B]'
          : 'border-[#0F5E59]/30 bg-white text-[#16212B]';
  const Icon = type === 'success' ? CheckCircle2 : type === 'error' ? XCircle : type === 'warning' ? AlertTriangle : Info;
  const iconColor =
    type === 'success' ? '#1F7A4D' : type === 'error' ? '#B3261E' : type === 'warning' ? '#9A5B00' : '#0F5E59';

  return (
    <div
      role="status"
      className={`flex w-full items-start gap-2.5 rounded-xl border p-3.5 shadow-lg ${palette}`}
    >
      <Icon size={18} className="mt-0.5 shrink-0" style={{ color: iconColor }} />
      <div className="min-w-0 flex-1 text-sm">
        {toast.title && <p className="font-semibold leading-snug">{toast.title}</p>}
        {toast.message && <p className={`${toast.title ? 'mt-0.5 text-muted' : 'font-medium'} break-words`}>{toast.message}</p>}
      </div>
      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={() => onDismiss(toast.id)}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted hover:bg-[#F5F7F8]"
      >
        <X size={16} />
      </button>
    </div>
  );
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const timers = useRef(new Map());

  const dismiss = useCallback((id) => {
    setToasts((list) => list.filter((t) => t.id !== id));
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
  }, []);

  const push = useCallback(
    (msgOrObj, typeArg) => {
      const obj =
        typeof msgOrObj === 'string'
          ? { message: msgOrObj, type: typeArg || 'info' }
          : { ...msgOrObj };
      const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const item = { id, ...obj };
      setToasts((list) => [...list.slice(-3), item]);
      const duration = Number(obj.duration) || 4200;
      if (duration > 0) {
        const timer = setTimeout(() => dismiss(id), duration);
        timers.current.set(id, timer);
      }
      return id;
    },
    [dismiss]
  );

  const toastApi = useMemo(
    () => ({
      toast: push,
      showToast: push,
      success: (m) => push(m, 'success'),
      error: (m) => push(m, 'error'),
      warning: (m) => push(m, 'warning'),
      info: (m) => push(m, 'info'),
      dismiss,
    }),
    [push, dismiss]
  );

  return (
    <ToastContext.Provider value={toastApi}>
      {children}
      <div className="pointer-events-none fixed left-4 right-4 top-20 z-[120] flex flex-col gap-2 sm:left-auto sm:w-[360px]">
        {toasts.map((t) => (
          <div key={t.id} className="pointer-events-auto">
            <ToastItem toast={t} onDismiss={dismiss} />
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
