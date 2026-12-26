import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { QrCode, Copy } from 'lucide-react';
import { useLang } from '../contexts/LangContext';
import { useToast } from '../contexts/ToastContext';

/**
 * Scannable QR card for a task's public status page (/track/:token).
 * Anyone with the code can view general progress — no personal data.
 * Renders nothing when the task has no public token/id yet.
 */
export function PublicQrCard({ task }) {
  const { t } = useLang();
  const toastApi = useToast();
  const [qrSrc, setQrSrc] = useState('');

  const token = task?.publicToken || task?.id || '';
  const url = token && typeof window !== 'undefined' ? `${window.location.origin}/track/${token}` : '';

  useEffect(() => {
    if (!url) return undefined;
    let alive = true;
    QRCode.toDataURL(url, { width: 176, margin: 1, color: { dark: '#0B3F3C', light: '#ffffff' } })
      .then((src) => {
        if (alive) setQrSrc(src);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [url]);

  if (!token) return null;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toastApi.toast(t('linkCopied'), 'success');
    } catch {
      toastApi.toast(url, 'info');
    }
  };

  return (
    <section className="rounded-xl border border-[#D4DCE2] bg-white p-4">
      <div className="flex items-center gap-2">
        <QrCode size={17} className="text-[#0F5E59]" />
        <h2 className="text-sm font-bold text-[#16212B]">{t('scanToTrack')}</h2>
      </div>
      <div className="mt-3 flex flex-col items-center gap-3 sm:flex-row sm:items-start">
        {qrSrc ? (
          <img src={qrSrc} alt={t('scanToTrack')} className="h-44 w-44 rounded-lg border border-[#EEF1F3]" />
        ) : (
          <div className="flex h-44 w-44 items-center justify-center rounded-lg border border-[#EEF1F3] bg-[#F8FAFB] text-xs text-muted">…</div>
        )}
        <div className="min-w-0 flex-1">
          <p className="break-all text-xs leading-relaxed text-[#3D4A56]">{url}</p>
          <p className="mt-2 text-xs leading-relaxed text-muted">{t('publicTrackerNote')}</p>
          <button type="button" onClick={copyLink} className="btn-outline mt-3 inline-flex items-center gap-1.5">
            <Copy size={14} /> {t('copyLink')}
          </button>
        </div>
      </div>
    </section>
  );
}

export default PublicQrCard;
