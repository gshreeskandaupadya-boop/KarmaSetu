import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  STRINGS,
  translate,
  translateMessage,
  translateFixedValue,
  fixedTranslations,
  normalizeLanguage,
} from '../i18n.js';
import { translatePageText, setPageLanguage } from '../i18nPages.js';
import { localizedValue, normalizeLanguage as normalizeCoreLanguage } from '../services/shared/i18nCore.js';
import { useAuth } from './AuthContext';
import { accountService } from '../services/accountService';

const LANG_KEY = 'karmasetu_lang';
export const SUPPORTED_LANGS = ['en', 'kn', 'hi'];

export function normalizeLang(value) {
  return normalizeCoreLanguage(value);
}

export function nextLang(lang) {
  const index = SUPPORTED_LANGS.indexOf(normalizeLang(lang));
  return SUPPORTED_LANGS[(index + 1) % SUPPORTED_LANGS.length];
}

const LANG_LOCALE = { en: 'en-GB', kn: 'kn-IN', hi: 'hi-IN' };

function readLocalLanguage() {
  try {
    return normalizeLang(localStorage.getItem(LANG_KEY));
  } catch {
    return 'en';
  }
}

function formatDateWithLang(value, lang, options = {}) {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat(LANG_LOCALE[lang] || 'en-GB', options).format(date);
  } catch {
    return date.toLocaleDateString();
  }
}

function formatRelativeWithLang(value, lang, nowValue) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const now = nowValue ? new Date(nowValue) : new Date();
  const diff = date.getTime() - now.getTime();
  const abs = Math.abs(diff);
  const minute = 60000;
  const hour = 3600000;
  const day = 86400000;
  let amount;
  let unit;
  if (abs < hour) {
    amount = Math.round(diff / minute);
    unit = 'minute';
  } else if (abs < day) {
    amount = Math.round(diff / hour);
    unit = 'hour';
  } else {
    amount = Math.round(diff / day);
    unit = 'day';
  }
  try {
    return new Intl.RelativeTimeFormat(LANG_LOCALE[lang] || 'en-GB', { numeric: 'auto' }).format(amount, unit);
  } catch {
    return amount < 0 ? `${Math.abs(amount)} ${unit}(s) ago` : `${amount} ${unit}(s) from now`;
  }
}

const LangContext = createContext(null);

export function LangProvider({ children }) {
  const { user, setUser } = useAuth();
  const [lang, setLangState] = useState(() => {
    const saved = user?.language;
    return saved ? normalizeLang(saved) : readLocalLanguage();
  });

  // The saved account language wins after login/restoration. Local language
  // selection is only a temporary choice on the signed-out login page.
  useEffect(() => {
    if (user?.language) setLangState(normalizeLang(user.language));
  }, [user?.id, user?.language]);

  useEffect(() => {
    try {
      localStorage.setItem(LANG_KEY, lang);
    } catch {
      // ignore storage errors
    }
    if (typeof document !== 'undefined') document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback(
    (next, { persist = true } = {}) => {
      const normalized = normalizeLang(next);
      setLangState(normalized);
      try {
        localStorage.setItem(LANG_KEY, normalized);
      } catch {
        // ignore
      }
      // A language chosen in the shell is also the user's saved preference.
      // Do not make a network request for the signed-out login page or for the
      // initial synchronization effect above.
      if (persist && user?.id && normalized !== user.language) {
        accountService
          .updateMe({ language: normalized })
          .then((updated) => {
            if (updated) setUser(updated);
          })
          .catch(() => {
            // The local choice still works offline; the next saved profile
            // sync will reconcile it when the connection returns.
          });
      }
      return normalized;
    },
    [user?.id, user?.language, setUser]
  );

  const toggleLang = useCallback(() => setLang(nextLang(lang)), [lang, setLang]);
  const t = useCallback((key, values = {}) => translate(lang, key, values), [lang]);
  const tMsg = useCallback((message, values = {}) => translateMessage(lang, message, values), [lang]);
  /** Translate literal page text (JSX copy, placeholders, labels) that has no dictionary key. */
  setPageLanguage(lang);
  const tx = useCallback((text) => translatePageText(lang, text), [lang]);
  const tFixed = useCallback((value, fallback = '') => {
    const raw = String(value || fallback || '');
    const translated = translateFixedValue(raw, lang);
    // Fixed-value helpers also cover workflow names and API enums that are
    // not present in the small mock dictionary. Reuse the full UI dictionary
    // before falling back to the original value.
    return translated !== raw ? translated : translateMessage(lang, raw);
  }, [lang]);
  const tRole = useCallback((value, fallback = '') => tFixed(value, fallback), [tFixed]);
  const tVillage = useCallback((value, fallback = '') => tFixed(value, fallback), [tFixed]);
  const tScope = useCallback((value, fallback = '') => tFixed(value, fallback), [tFixed]);
  const tStatus = useCallback((value, fallback = '') => tFixed(value, fallback), [tFixed]);
  const tPriority = useCallback((value, fallback = '') => tFixed(value, fallback), [tFixed]);
  const tCategory = useCallback((value, fallback = '') => tFixed(value, fallback), [tFixed]);
  const tSeverity = useCallback((value, fallback = '') => tFixed(value, fallback), [tFixed]);
  const tWorkflow = useCallback((value, fallback = '') => tFixed(value, fallback), [tFixed]);
  const tScheme = useCallback((value, fallback = '') => tFixed(value, fallback), [tFixed]);
  const tStage = useCallback((value, fallback = '') => {
    const raw = String(value || fallback || '');
    const normalized = raw.toLowerCase().replace(/[\s-]+/g, '_');
    const labels = {
      in_progress: 'In progress',
      evidence_submitted: 'Evidence submitted',
      correction_if_rejected: 'Correction',
      verified: 'Verified',
    };
    return tFixed(labels[normalized] || raw, fallback || raw);
  }, [tFixed]);
  const tSla = useCallback((value, fallback = '') => tMsg(value || fallback), [tMsg]);
  const tRelTime = useCallback((value, now) => formatRelativeWithLang(value, lang, now), [lang]);
  const tDate = useCallback((value, options) => formatDateWithLang(value, lang, options), [lang]);
  const tDateTime = useCallback((value, options) => formatDateWithLang(value, lang, {
    year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', ...options,
  }), [lang]);
  const tText = useCallback((value, translations, original = '') => localizedValue(value, translations, lang, original), [lang]);
  const fixedTranslationsFor = useCallback((value) => fixedTranslations(value), []);

  const value = useMemo(() => ({
    lang,
    locale: LANG_LOCALE[lang] || 'en-GB',
    setLang,
    toggleLang,
    t,
    tMsg,
    tx,
    tFixed,
    tRole,
    tVillage,
    tScope,
    tStatus,
    tPriority,
    tCategory,
    tSeverity,
    tWorkflow,
    tScheme,
    tStage,
    tSla,
    tRelTime,
    tDate,
    tDateTime,
    tText,
    fixedTranslationsFor,
    hasKey: (key) => Object.prototype.hasOwnProperty.call(STRINGS[lang] || {}, key),
  }), [lang, setLang, toggleLang, t, tMsg, tx, tFixed, tRole, tVillage, tScope, tStatus, tPriority, tCategory, tSeverity, tWorkflow, tScheme, tStage, tSla, tRelTime, tDate, tDateTime, tText, fixedTranslationsFor]);

  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export function useLang() {
  const ctx = useContext(LangContext);
  if (!ctx) throw new Error('useLang must be used within LangProvider');
  return ctx;
}
