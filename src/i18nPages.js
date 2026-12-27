// Translations for literal page copy (JSX text, placeholders, labels, toast and
// error messages) that is not stored under a dictionary key. English is the
// source of truth: a missing entry falls back to the English text, so nothing
// is ever dropped.
import { PAGE_TRANSLATIONS } from './i18nPageDictionary.js';

export { PAGE_TRANSLATIONS };

let activeLanguage = 'en';

/** Called by LangProvider on every render so module-level `txt` follows the selected language. */
export function setPageLanguage(lang) {
  activeLanguage = ['kn', 'hi'].includes(lang) ? lang : 'en';
}

export function translatePageText(lang, text) {
  const original = String(text ?? '');
  if (!original || lang === 'en' || lang === undefined) return original;
  const entry = PAGE_TRANSLATIONS[original];
  return entry?.[lang] || original;
}

/** Translate literal page copy for the active language. */
export function txt(text) {
  return translatePageText(activeLanguage, text);
}
