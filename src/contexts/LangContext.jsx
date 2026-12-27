import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { translate } from '../i18n';

const LANG_KEY = 'karmasetu_lang';

// English, Kannada, Hindi. The toggle cycles in this order.
export const SUPPORTED_LANGS = ['en', 'kn', 'hi'];

export function normalizeLang(value) {
  return SUPPORTED_LANGS.includes(value) ? value : 'en';
}

export function nextLang(lang) {
  const index = SUPPORTED_LANGS.indexOf(normalizeLang(lang));
  return SUPPORTED_LANGS[(index + 1) % SUPPORTED_LANGS.length];
}

const LangContext = createContext(null);

export function LangProvider({ children }) {
  const [lang, setLangState] = useState(() => {
    try {
      return normalizeLang(localStorage.getItem(LANG_KEY));
    } catch {
      return 'en';
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(LANG_KEY, lang);
    } catch {
      // ignore
    }
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
    }
  }, [lang]);

  const setLang = useCallback((next) => {
    setLangState(normalizeLang(next));
  }, []);

  const toggleLang = useCallback(() => {
    setLangState((current) => nextLang(current));
  }, []);

  const t = useCallback((key) => translate(lang, key), [lang]);

  const value = useMemo(() => ({ lang, setLang, toggleLang, t }), [lang, setLang, toggleLang, t]);
  return React.createElement(LangContext.Provider, { value }, children);
}

export function useLang() {
  const ctx = useContext(LangContext);
  if (!ctx) throw new Error('useLang must be used within LangProvider');
  return ctx;
}
