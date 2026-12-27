import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ClipboardCheck, CalendarClock, Image as ImageIcon, MapPin } from 'lucide-react';
import { publicService } from '../services/publicService';
import { DEMO_DISCLAIMER } from '../services/shared/constants';
import { useLang } from '../contexts/LangContext';
import { txt } from '../i18nPages';

const STATUS_KEYS = {
  assigned: 'statusAssigned',
  in_progress: 'statusInProgress',
  evidence_submitted: 'statusEvidenceSubmitted',
  validated: 'statusValidated',
  closed: 'closed',
};

const STATUS_STYLES = {
  assigned: 'bg-[#FFF4D6] text-[#7A5200]',
  in_progress: 'bg-[#E3F0FF] text-[#14539B]',
  evidence_submitted: 'bg-[#EFE6FF] text-[#5B2EA6]',
  validated: 'bg-[#E8F5EE] text-[#1F7A4D]',
  closed: 'bg-[#EEF1F3] text-[#4A5560]',
};

function LangButtons({ light = false }) {
  const { lang, setLang } = useLang();
  const options = [
    ['en', 'EN'],
    ['kn', 'KN'],
    ['hi', 'HI'],
  ];
  return (
    <div className={`flex items-center rounded-md px-1 py-0.5 text-xs font-semibold ${light ? 'border border-white/40' : 'border border-[#E1E6EA]'}`}>
      {options.map(([value, label], index) => (
        <React.Fragment key={value}>
          {index > 0 && <span className={light ? 'text-white/50' : 'text-[#D4DCE2]'}>|</span>}
          <button
            type="button"
            onClick={() => setLang(value)}
            aria-pressed={lang === value}
            className={`rounded px-1.5 py-1 ${lang === value ? (light ? 'bg-white text-[#0F5E59]' : 'bg-[#E8F4F3] text-[#0F5E59]') : light ? 'text-white' : 'text-muted'}`}
          >
            {label}
          </button>
        </React.Fragment>
      ))}
    </div>
  );
}

function formatDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * Public work-status page reached by scanning a task's QR code.
 * No login required. Shows only general progress — no personal data.
 */
export function PublicTaskPage() {
  const { token } = useParams();
  const { t } = useLang();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    publicService
      .getPublicTaskStatus(token)
      .then((res) => {
        if (!alive) return;
        setData(res);
      })
      .catch((err) => {
        if (!alive) return;
        if (err?.status === 404) setNotFound(true);
        else setFailed(true);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [token]);

  const statusLabel = (status) => t(STATUS_KEYS[status] || 'status') || status;

  return (
    <div className="min-h-dvh bg-[#ECEFF1]">
      <header className="bg-[#0B3F3C] text-white">
        <div className="mx-auto flex h-16 w-full max-w-[560px] items-center justify-between gap-3 px-4">
          <div className="flex min-w-0 items-center gap-2">
            <ClipboardCheck size={22} className="shrink-0" />
            <div className="min-w-0">
              <p className="truncate text-base font-bold leading-tight">{txt('KarmaSetu')}</p>
              <p className="truncate text-[11px] leading-tight text-[#B9D8D5]">{t('workStatus')}</p>
            </div>
          </div>
          <LangButtons light />
        </div>
      </header>

      <main className="mx-auto w-full max-w-[560px] space-y-4 px-4 py-5">
        {loading && <div className="rounded-xl bg-white p-5 text-sm font-medium text-muted">{t('loading')}</div>}

        {!loading && notFound && (
          <div className="rounded-xl bg-white p-6 text-center">
            <p className="text-lg font-bold text-[#16212B]">{txt('Work not found')}</p>
            <p className="mt-2 text-sm text-muted">
              This link does not match any known work. Please check the QR code or link and try again, or ask the
              supervising office for the correct code.
            </p>
          </div>
        )}

        {!loading && failed && (
          <div className="rounded-xl bg-white p-6 text-center">
            <p className="text-lg font-bold text-[#16212B]">{txt('Could not load status')}</p>
            <p className="mt-2 text-sm text-muted">{txt('Please check your connection and try again.')}</p>
            <button type="button" className="btn-outline mt-4" onClick={() => window.location.reload()}>
              {txt('Retry')}
            </button>
          </div>
        )}

        {!loading && data && (
          <>
            <section className="rounded-xl bg-white p-5">
              <div className="flex flex-wrap items-center gap-2">
                {data.scheme?.code && (
                  <span className="rounded-full bg-[#E8F4F3] px-2.5 py-1 text-xs font-bold text-[#0F5E59]">{data.scheme.code}</span>
                )}
                <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${STATUS_STYLES[data.status] || STATUS_STYLES.assigned}`}>
                  {statusLabel(data.status)}
                </span>
              </div>
              <h1 className="mt-3 text-xl font-bold text-[#16212B]">{data.title}</h1>
              {data.stageLabel && <p className="mt-1 text-sm font-medium text-[#0F5E59]">{data.stageLabel}</p>}
              <p className="mt-3 flex items-center gap-1.5 text-sm text-muted">
                <MapPin size={15} className="shrink-0" />
                {[data.jurisdiction?.gramPanchayat, data.jurisdiction?.block, data.jurisdiction?.district]
                  .filter(Boolean)
                  .join(' · ') || '—'}
              </p>
              <div className="mt-4 grid grid-cols-2 gap-3 border-t border-[#EEF1F3] pt-4 text-sm">
                <div>
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-muted">
                    <CalendarClock size={14} /> {txt('Deadline')}
                  </p>
                  <p className="mt-1 font-semibold text-[#16212B]">{formatDate(data.deadline)}</p>
                </div>
                <div>
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-muted">
                    <ImageIcon size={14} /> {t('evidenceOnRecord')}
                  </p>
                  <p className="mt-1 font-semibold text-[#16212B]">{data.evidenceCount ?? 0}</p>
                </div>
              </div>
            </section>

            <section className="rounded-xl bg-white p-5">
              <h2 className="text-sm font-bold text-[#16212B]">{t('workStatus')}</h2>
              <ol className="mt-3 space-y-3">
                {(data.timeline || []).map((entry, index) => (
                  <li key={`${entry.status}-${index}`} className="flex items-start gap-3">
                    <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-[#0F5E59]" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#16212B]">{statusLabel(entry.status)}</p>
                      <p className="text-xs text-muted">{formatDate(entry.at)}</p>
                    </div>
                  </li>
                ))}
              </ol>
              <p className="mt-4 border-t border-[#EEF1F3] pt-3 text-xs leading-relaxed text-muted">{t('publicTrackerNote')}</p>
            </section>
          </>
        )}

        <p className="px-1 pb-4 text-center text-[11px] leading-relaxed text-muted">{DEMO_DISCLAIMER}</p>
      </main>
    </div>
  );
}

/**
 * Privacy notice (public). Draft text — the responsible authority must
 * legally review and approve the final wording before production use.
 * The rights described here are implemented in-app: Account → Download
 * my data (access) and Admin user management → Anonymize (erasure).
 */
export function PrivacyPage() {
  const { t } = useLang();
  return (
    <div className="min-h-dvh bg-[#ECEFF1]">
      <header className="bg-[#0B3F3C] text-white">
        <div className="mx-auto flex h-16 w-full max-w-[720px] items-center justify-between gap-3 px-4">
          <p className="text-base font-bold">{txt('KarmaSetu')}</p>
          <LangButtons light />
        </div>
      </header>
      <main className="mx-auto w-full max-w-[720px] space-y-4 px-4 py-5 pb-10">
        <div className="rounded-xl bg-[#FEF3DC] p-4 text-sm font-semibold text-[#7A5200]">
          Draft notice — this text requires legal review and approval by the responsible authority before production
          use.
        </div>
        <section className="rounded-xl bg-white p-5">
          <h1 className="text-xl font-bold text-[#16212B]">{t('privacyTitle')}</h1>
          <div className="mt-3 space-y-4 text-sm leading-relaxed text-[#3D4A56]">
            <div>
              <h2 className="font-bold text-[#16212B]">{txt('What we collect')}</h2>
              <p className="mt-1">
                KarmaSetu stores account details (name, email, phone, language and role), the works assigned to each
                person, evidence photos with device-reported location and timestamps, and an audit log of actions
                taken in the system.
              </p>
            </div>
            <div>
              <h2 className="font-bold text-[#16212B]">{txt('Why we collect it')}</h2>
              <p className="mt-1">
                To assign village works, verify completed work with photo evidence, follow up defects, and keep a
                tamper-evident record of who did what and when.
              </p>
            </div>
            <div>
              <h2 className="font-bold text-[#16212B]">{txt('Who can see it')}</h2>
              <p className="mt-1">
                Access is limited by role and work scope. Public QR status pages show only general progress — no
                names, remarks or photos. Evidence photos are served only to authorised users.
              </p>
            </div>
            <div>
              <h2 className="font-bold text-[#16212B]">{txt('Your rights')}</h2>
              <p className="mt-1">
                You can download everything held about you from <strong>Account → {t('downloadMyData')}</strong>. When
                you leave the programme, an administrator can anonymise your account so your name, email, phone and
                employee ID are erased. Audit entries that reference your account ID are retained for accountability.
              </p>
            </div>
            <div>
              <h2 className="font-bold text-[#16212B]">{txt('Retention')}</h2>
              <p className="mt-1">
                Draft: records are retained as required by the programme authority. Final retention periods will be
                published here after legal review.
              </p>
            </div>
          </div>
        </section>
        <p className="px-1 text-center text-[11px] leading-relaxed text-muted">
          <Link to="/login" className="font-semibold text-[#0F5E59] hover:underline">
            {txt('← Back to sign in')}
          </Link>
        </p>
        <p className="px-1 text-center text-[11px] leading-relaxed text-muted">{DEMO_DISCLAIMER}</p>
      </main>
    </div>
  );
}
