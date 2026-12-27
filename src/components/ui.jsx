import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  X,
  ChevronLeft,
  ChevronRight,
  ImageIcon,
  AlertCircle,
  Inbox,
  SearchX,
} from 'lucide-react';
import { STEPPER_LABELS, STAGE_LABELS } from '../services/shared/constants';
import { formatSla, formatDateTime, initials } from '../services/shared/format';
import { evidenceService } from '../services/evidenceService';
import { useLang } from '../contexts/LangContext';
import { txt } from '../i18nPages';

const TONE_CLASSES = {
  primary: 'bg-[#E8F4F3] text-[#0F5E59]',
  teal: 'bg-[#E8F4F3] text-[#0F5E59]',
  success: 'bg-[#E8F5EE] text-[#1F7A4D]',
  green: 'bg-[#E8F5EE] text-[#1F7A4D]',
  warning: 'bg-[#FEF3DC] text-[#9A5B00]',
  amber: 'bg-[#FEF3DC] text-[#9A5B00]',
  danger: 'bg-[#FBE7E6] text-[#B3261E]',
  red: 'bg-[#FBE7E6] text-[#B3261E]',
  info: 'bg-[#E8F1FB] text-[#1F5FA8]',
  blue: 'bg-[#E8F1FB] text-[#1F5FA8]',
  muted: 'bg-[#EEF1F3] text-[#4A5560]',
  neutral: 'bg-[#EEF1F3] text-[#4A5560]',
};

export function StatusChip({ stage, status, label, tone, isEscalated, className = '' }) {
  const raw = String(stage || status || '').toLowerCase();
  let resolvedTone = tone || '';
  if (!resolvedTone) {
    if (isEscalated || raw === 'escalated') resolvedTone = 'danger';
    else if (['closed', 'verified', 'synced', 'active', 'resolved', 'approved'].includes(raw)) resolvedTone = 'success';
    else if (['correction', 'rejected', 'failed', 'locked', 'error'].includes(raw)) resolvedTone = 'danger';
    else if (['review', 'queued', 'pending', 'draft', 'assigned'].includes(raw)) resolvedTone = raw === 'draft' ? 'muted' : raw === 'assigned' ? 'info' : 'warning';
    else if (['in_progress', 'progress'].includes(raw)) resolvedTone = 'primary';
    else if (['submitted', 'verification', 'uploading'].includes(raw)) resolvedTone = 'info';
    else if (raw === 'inactive' || raw === 'deactivated') resolvedTone = 'muted';
    else resolvedTone = 'muted';
  }
  let text = label;
  if (!text) {
    if (STAGE_LABELS[raw]) text = STAGE_LABELS[raw];
    else text = raw ? raw.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : '—';
  }
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${
        TONE_CLASSES[resolvedTone] || TONE_CLASSES.muted
      } ${className}`}
    >
      {isEscalated && !label ? 'Escalated' : text}
    </span>
  );
}

export function SlaChip({ task, sla, value, isClosed, prefix = '', className = '', tone: forcedTone }) {
  let info = { text: '', tone: 'muted', overdue: false };
  if (sla && typeof sla === 'object' && sla.text !== undefined) {
    info = { text: sla.text, tone: sla.tone || 'muted', overdue: Boolean(sla.overdue || sla.isOverdue) };
  } else if (typeof sla === 'string') {
    info = { text: sla, tone: 'warning', overdue: false };
  } else if (task?.sla && typeof task.sla === 'object') {
    info = { text: task.sla.text, tone: task.sla.tone, overdue: Boolean(task.sla.overdue) };
  } else {
    const closed = Boolean(isClosed ?? task?.stage === 'closed');
    info = formatSla(value ?? task?.stageDueAt ?? task?.dueDate, Date.now(), closed);
  }
  let toneKey = forcedTone || 'warning';
  if (!forcedTone) {
    if (isClosed || task?.stage === 'closed' || info.text === 'Met') toneKey = 'success';
    else if (info.overdue || info.tone === 'danger') toneKey = 'danger';
    else if (info.tone === 'muted') toneKey = 'muted';
    else toneKey = 'warning';
  }
  const displayText = prefix && info.text ? `${prefix}${info.text}` : info.text || 'No SLA running';
  return <StatusChip label={displayText} tone={toneKey} className={className} />;
}

function stepperState(stage, verificationPassed) {
  const s = String(stage || 'assigned');
  switch (s) {
    case 'draft':
      return { current: 0, doneThrough: -1 };
    case 'assigned':
      return { current: 0, doneThrough: 0 };
    case 'in_progress':
      return { current: 1, doneThrough: 0 };
    case 'submitted':
      return { current: 2, doneThrough: 1 };
    case 'review':
      return { current: 3, doneThrough: 2 };
    case 'correction':
      return { current: 4, doneThrough: 2 };
    case 'verification':
      return verificationPassed
        ? { current: 6, doneThrough: 5, verifiedRing: true }
        : { current: 5, doneThrough: 4 };
    case 'closed':
      return { current: 6, doneThrough: 6, allDone: true };
    default:
      return { current: 0, doneThrough: 0 };
  }
}

export function StageStepper({ stage = 'assigned', verificationPassed = false, compactLabel }) {
  const st = stepperState(stage, verificationPassed);
  const stepNum = st.allDone ? 7 : st.verifiedRing ? 6 : st.current + 1;
  const displayLabel =
    compactLabel ||
    (st.allDone ? 'Closed' : st.verifiedRing ? 'Verified' : STEPPER_LABELS[st.current] || STAGE_LABELS[stage] || 'Assigned');
  const progressPct = Math.round(((st.allDone ? 7 : st.verifiedRing ? 5.4 : st.current + 0.6) / 7) * 100);

  return (
    <div>
      <div className="md:hidden">
        <div className="mb-2 flex items-center justify-between gap-2 text-sm">
          <span className="font-semibold text-[#16212B]">Stage {stepNum} of 7</span>
          <span className="truncate text-muted">{displayLabel}</span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-[#EEF1F3]">
          <div className="h-full rounded-full bg-[#0F5E59] transition-all" style={{ width: `${Math.min(100, Math.max(12, progressPct))}%` }} />
        </div>
      </div>

      <ol className="hidden w-full items-start md:flex" aria-label={txt('Workflow stages')}>
        {STEPPER_LABELS.map((label, i) => {
          const done = st.allDone || (st.verifiedRing ? i <= 5 : i <= st.doneThrough);
          const current = !done && i === st.current || (st.verifiedRing && i === 5);
          return (
            <li key={label} className="relative flex min-w-0 flex-1 flex-col items-center text-center">
              {i > 0 && (
                <span
                  aria-hidden="true"
                  className={`absolute left-[-50%] right-1/2 top-4 h-0.5 ${i <= st.doneThrough || st.allDone ? 'bg-[#0F5E59]' : 'bg-[#E1E6EA]'}`}
                />
              )}
              <span
                className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                  done
                    ? 'bg-[#0F5E59] text-white'
                    : current
                      ? 'border-2 border-[#0F5E59] bg-white text-[#0F5E59] ring-4 ring-[#E8F4F3]'
                      : 'border border-[#D4DCE2] bg-white text-[#5F6B76]'
                }`}
              >
                {done ? <Check size={15} strokeWidth={3} /> : i + 1}
              </span>
              <span
                className={`mt-2 px-0.5 text-[11px] leading-tight lg:text-xs ${
                  done || current ? 'font-semibold text-[#16212B]' : 'text-muted'
                }`}
              >
                {label}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function useEscapeKey(onEscape, enabled = true) {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return undefined;
    const handler = (e) => {
      if (e.key === 'Escape') onEscape?.(e);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onEscape, enabled]);
}

export function Modal({
  open,
  onClose,
  children,
  variant = 'dialog',
  label,
  closeOnBackdrop = true,
  closeOnEscape = true,
}) {
  const backdropRef = useRef(null);

  useEscapeKey(
    () => {
      if (closeOnEscape && onClose) onClose();
    },
    Boolean(open && onClose && closeOnEscape)
  );

  useEffect(() => {
    if (!open || typeof document === 'undefined') return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const backdropLayout =
    variant === 'sheet'
      ? 'fixed inset-0 z-[110] flex items-end justify-center bg-black/50 md:items-center md:p-4'
      : variant === 'lightbox'
        ? 'fixed inset-0 z-[120] flex items-center justify-center bg-black/85 p-3 sm:p-6'
        : 'fixed inset-0 z-[110] flex items-center justify-center bg-black/50 p-4';

  return createPortal(
    <div
      ref={backdropRef}
      className={backdropLayout}
      onMouseDown={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget && onClose) onClose();
      }}
      role="presentation"
    >
      {children}
    </div>,
    document.body
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title = 'Confirm',
  message,
  children,
  confirmText = 'Confirm',
  cancelText,
  danger = false,
  loading = false,
  confirmDisabled = false,
  maxWidth = 'md:max-w-[560px]',
}) {
  const { t } = useLang();
  const confirmDisabledNow = confirmDisabled || loading;
  return (
    <Modal open={open} onClose={loading ? undefined : onClose} variant="sheet">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`flex max-h-[92dvh] w-full max-w-full flex-col rounded-t-2xl bg-white p-5 shadow-xl sm:p-6 ${maxWidth} md:rounded-2xl`}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <h3 className="text-lg font-bold text-[#16212B]">{title}</h3>
          <button
            type="button"
            aria-label={t('closeDialog')}
            disabled={loading}
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-[#F5F7F8]"
          >
            <X size={18} />
          </button>
        </div>
        {message && <p className="mb-3 text-sm text-muted">{message}</p>}
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        <div className="mt-5 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
          <button type="button" className="btn-outline w-full sm:w-auto" onClick={onClose} disabled={loading}>
            {cancelText || t('cancel')}
          </button>
          <button
            type="button"
            className={`w-full sm:w-auto ${danger ? 'btn-danger' : 'btn-primary'}`}
            onClick={onConfirm}
            disabled={confirmDisabledNow}
          >
            {loading ? 'Please wait…' : confirmText}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function Lightbox({ items = [], index = -1, onClose, onChangeIndex }) {
  const { t } = useLang();
  const open = index >= 0 && index < items.length;
  useEscapeKey(onClose, open);

  if (!open) return null;
  const item = items[index];
  const src = item?.src || item?.dataUrl || item?.url || '';

  return (
    <Modal open={open} onClose={onClose} variant="lightbox" closeOnBackdrop>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('photoViewer')}
        className="relative flex max-h-[94dvh] w-full max-w-[920px] flex-col items-center"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="mb-2 flex w-full items-center justify-between gap-2 text-white">
          <span className="truncate text-sm font-medium">{item?.title || item?.name || `Photo ${index + 1}`}</span>
          <button
            type="button"
            onClick={onClose}
            aria-label={txt('Close preview')}
            className="flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg bg-white/15 px-3 py-2 text-sm font-semibold text-white hover:bg-white/25"
          >
            <X size={18} />
            <span>{t('close')}</span>
          </button>
        </div>
        <div className="relative flex w-full items-center justify-center">
          {items.length > 1 && (
            <button
              type="button"
              aria-label={t('previousPhoto')}
              onClick={() => onChangeIndex?.((index - 1 + items.length) % items.length)}
              className="mr-2 flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white/20 text-white hover:bg-white/30"
            >
              <ChevronLeft size={24} />
            </button>
          )}
          {src ? (
            <img
              src={src}
              alt={item?.alt || item?.name || 'Evidence photo'}
              className="max-h-[76dvh] max-w-full rounded-lg object-contain"
            />
          ) : (
            <div className="flex h-48 w-full max-w-md items-center justify-center rounded-lg bg-white/10 text-white">{t('noPhotoData')}</div>
          )}
          {items.length > 1 && (
            <button
              type="button"
              aria-label={t('nextPhoto')}
              onClick={() => onChangeIndex?.((index + 1) % items.length)}
              className="ml-2 flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white/20 text-white hover:bg-white/30"
            >
              <ChevronRight size={24} />
            </button>
          )}
        </div>
        <p className="mt-2 text-center text-xs text-white/80">{index + 1} / {items.length} · Press Esc to close</p>
      </div>
    </Modal>
  );
}

export function EvidenceCard({
  evidence,
  item,
  caption,
  meta,
  onClick,
  onRemove,
  actions,
  className = '',
  compact = false,
}) {
  const { t } = useLang();
  const ev = evidence || item || {};
  const [lazyUrl, setLazyUrl] = useState('');
  const [failed, setFailed] = useState(false);
  const [localLbOpen, setLocalLbOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLazyUrl('');
    setFailed(false);
    if (!(ev.dataUrl || ev.url) && ev.photoId && !ev.localUrl) {
      evidenceService
        .getPhoto(ev.photoId)
        .then((p) => {
          if (!cancelled && p?.dataUrl) setLazyUrl(p.dataUrl);
        })
        .catch(() => {
          if (!cancelled) setFailed(true);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [ev.dataUrl, ev.url, ev.photoId, ev.localUrl]);

  const src = ev.localUrl || ev.dataUrl || ev.url || lazyUrl || '';
  const isSample = Boolean(ev.isSample);
  const statusLabel = ev.status === 'rejected' ? 'Rejected' : ev.status === 'approved' ? 'Approved' : ev.status === 'submitted' ? 'Submitted' : null;

  const handleOpen = () => {
    if (onClick) onClick(ev);
    else setLocalLbOpen(true);
  };

  return (
    <div className={`card overflow-hidden ${className}`}>
      <div className="relative cursor-pointer bg-[#E8EEF2]" onClick={handleOpen} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleOpen(); } }}>
        {src ? (
          <img src={src} alt={ev.name || 'Evidence'} className={`w-full object-cover ${compact ? 'h-32 sm:h-40' : 'h-36 sm:h-44'}`} />
        ) : (
          <div className={`flex w-full flex-col items-center justify-center gap-1 bg-[#EDF2F5] text-muted ${compact ? 'h-32 sm:h-40' : 'h-36 sm:h-44'}`}>
            <ImageIcon size={24} />
            <span className="text-[11px]">{failed ? 'Photo unavailable' : 'Loading photo…'}</span>
          </div>
        )}
        {isSample && (
          <span className="absolute bottom-2 left-2 rounded bg-black/75 px-2 py-0.5 text-[11px] font-medium text-white">
            {t('samplePhoto')}
          </span>
        )}
        {ev.possibleDuplicateOf && (
          <span className="absolute bottom-2 right-2 rounded bg-[#B3261E] px-2 py-0.5 text-[11px] font-semibold text-white">
            {t('possibleDuplicate')}
          </span>
        )}
        {statusLabel && (
          <span className="absolute right-2 top-2">
            <StatusChip label={statusLabel} tone={statusLabel === 'Rejected' ? 'danger' : statusLabel === 'Approved' ? 'success' : 'info'} />
          </span>
        )}
      </div>
      {(caption || meta || onRemove || actions) && (
        <div className="p-2.5">
          {caption && <p className="line-clamp-2 text-xs font-medium text-[#16212B]">{caption || ev.remark}</p>}
          {meta && <p className="mt-0.5 text-[11px] text-muted">{meta}</p>}
          {(onRemove || actions) && (
            <div className="mt-2 flex items-center justify-between gap-2">
              {actions}
              {onRemove && (
                <button
                  type="button"
                  onClick={onRemove}
                  className="min-h-[32px] rounded-md px-2 text-xs font-semibold text-[#B3261E] hover:bg-[#FBE7E6]"
                >
                  {txt('Remove')}
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {!onClick && (
        <Lightbox items={localLbOpen ? [{ ...ev, src, name: ev.name || caption || 'Evidence photo' }] : []} index={localLbOpen ? 0 : -1} onClose={() => setLocalLbOpen(false)} />
      )}
    </div>
  );
}

export function EvidenceGallery({ items = [], columns = 2, captionFor, compact = false, emptyText = 'No photos attached yet.' }) {
  const [lbIndex, setLbIndex] = useState(-1);
  const list = Array.isArray(items) ? items : [];
  if (!list.length) {
    return <p className="rounded-lg bg-[#F5F7F8] px-3 py-4 text-center text-xs text-muted">{emptyText}</p>;
  }
  return (
    <div>
      <div className={`grid gap-3 ${columns === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
        {list.map((ev, idx) => (
          <EvidenceCard
            key={ev.id || ev.photoId || idx}
            evidence={ev}
            caption={captionFor ? captionFor(ev, idx) : ev.remark || undefined}
            meta={ev.locationText || (ev.location?.lat !== undefined ? `${Number(ev.location.lat).toFixed(4)}, ${Number(ev.location.lng || 0).toFixed(4)}` : undefined)}
            compact={compact}
            onClick={() => setLbIndex(idx)}
          />
        ))}
      </div>
      <Lightbox
        items={list.map((ev) => ({ ...ev, src: ev.dataUrl || ev.url }))}
        index={lbIndex}
        onClose={() => setLbIndex(-1)}
        onChangeIndex={setLbIndex}
      />
    </div>
  );
}

export function Timeline({ items = [], maxHeight, dense = false }) {
  const { t } = useLang();
  const list = Array.isArray(items) ? items : [];
  if (!list.length) return <p className="text-xs text-muted">{t('noHistory')}</p>;
  return (
    <ol className={`relative ${dense ? 'space-y-3' : 'space-y-4'}`} style={maxHeight ? { maxHeight, overflowY: 'auto' } : undefined}>
      {list.map((item, idx) => {
        const title = item.title || item.label || item.action || 'Updated';
        const meta = item.meta || item.timeLabel || (item.time ? formatDateTime(item.time) : item.at ? formatDateTime(item.at) : '');
        const who = item.who || item.actor || item.actorName || '';
        return (
          <li key={item.id || idx} className="relative flex gap-3 pl-0">
            <div className="flex flex-col items-center">
              <span className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${item.tone === 'danger' ? 'bg-[#B3261E]' : 'bg-[#0F5E59]'}`} />
              {idx < list.length - 1 && <span className="mt-1 w-px flex-1 bg-[#D8E0E6]" />}
            </div>
            <div className="min-w-0 flex-1 pb-1">
              <p className="text-sm font-semibold leading-snug text-[#16212B] break-words">{title}</p>
              <p className="mt-0.5 text-xs text-muted break-words">
                {who ? `${who} · ` : ''}
                {meta}
                {!who && !meta && item.context ? item.context : ''}
              </p>
              {item.detail && <p className="mt-0.5 text-xs text-[#16212B] break-words">{item.detail}</p>}
              {item.context && (item.detail || item.meta) && <p className="mt-0.5 text-[11px] text-muted break-words">{item.context}</p>}
              {item.hash && (
                <p className="mt-0.5 font-mono text-[11px] text-muted">
                  {item.shortHash || `${String(item.hash).slice(0, 6)}...${String(item.hash).slice(-4)}`}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function Skeleton({ lines = 3, className = '', cards = 0 }) {
  if (cards > 0) {
    return (
      <div className={`grid grid-cols-2 gap-3 lg:grid-cols-4 ${className}`} aria-busy="true" aria-label={txt('Loading')}>
        {Array.from({ length: cards }).map((_, i) => (
          <div key={i} className="card h-24 animate-pulse bg-[#EEF1F3] p-4" />
        ))}
      </div>
    );
  }
  return (
    <div className={`space-y-3 ${className}`} aria-busy="true" aria-label={txt('Loading')}>
      {Array.from({ length: lines }).map((_, i) => (
        <div key={i} className="h-16 w-full animate-pulse rounded-xl bg-[#E9EEF1]" />
      ))}
    </div>
  );
}

export function EmptyState({ title = 'Nothing here yet', description, actionLabel, onAction, icon }) {
  const Icon = icon || Inbox;
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#D4DCE2] bg-white px-4 py-10 text-center">
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-[#E8F4F3] text-[#0F5E59]">
        <Icon size={22} />
      </div>
      <h3 className="text-base font-semibold text-[#16212B]">{title}</h3>
      {description && <p className="mt-1 max-w-md text-sm text-muted">{description}</p>}
      {actionLabel && onAction && (
        <button type="button" className="btn-primary mt-4" onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function ErrorState({ message = 'Could not load data.', title, onRetry, retryLabel, error }) {
  const { t } = useLang();
  const text = message || error?.message || 'Could not load data.';
  return (
    <div role="alert" className="rounded-xl border border-[#E8C3C1] bg-white p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <AlertCircle size={20} className="mt-0.5 shrink-0 text-[#B3261E]" />
          <div className="min-w-0">
            {title && <p className="text-sm font-bold text-[#16212B]">{title}</p>}
            <p className="text-sm text-[#B3261E] break-words">{text}</p>
            <p className="mt-0.5 text-xs text-muted">{txt('Your entered details are kept on this screen.')}</p>
          </div>
        </div>
        {onRetry && (
          <button type="button" className="btn-outline shrink-0" onClick={onRetry}>
            {retryLabel || t('retry')}
          </button>
        )}
      </div>
    </div>
  );
}

export function ForbiddenView({ onHome, message }) {
  const { t } = useLang();
  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4 py-10">
      <div className="card w-full max-w-md p-8 text-center">
        <p className="text-4xl font-extrabold text-[#0F5E59]">403</p>
        <h1 className="mt-2 text-xl font-bold text-[#16212B]">{t('accessRestricted')}</h1>
        <p className="mt-2 text-sm text-muted">{message || 'You do not have permission to view this page with your current role.'}</p>
        {onHome && (
          <button type="button" className="btn-primary mt-6 w-full" onClick={onHome}>
            {t('backToHome')}
          </button>
        )}
      </div>
    </div>
  );
}

export function AvatarBadge({ name, role, size = 'md' }) {
  const sz = size === 'sm' ? 'h-8 w-8 text-xs' : 'h-9 w-9 text-xs';
  return (
    <span className={`inline-flex shrink-0 items-center justify-center rounded-full bg-[#E8F4F3] font-bold text-[#0F5E59] ${sz}`}>
      {initials(name, role)}
    </span>
  );
}

export { SearchX };
