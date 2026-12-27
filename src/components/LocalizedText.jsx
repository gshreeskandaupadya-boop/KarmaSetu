import React, { useState } from 'react';
import { useLang } from '../contexts/LangContext';
import { localizedValue } from '../services/shared/i18nCore';

/** Display a saved translation and optionally reveal its source text. */
export function LocalizedText({ record, field, value, original, className = '', showButton = true }) {
  const { lang, t } = useLang();
  const [showOriginal, setShowOriginal] = useState(false);
  const source = String(record?.[`${field}Original`] || original || value || '');
  const translations = record?.[`${field}Translations`] || record?.translations?.[field] || null;
  const hasTranslations = Boolean(translations && ['en', 'kn', 'hi'].some((code) => translations[code] && translations[code] !== source));
  const hasOriginal = Boolean(record?.[`${field}Original`] || (original && original !== value));
  const displayed = showOriginal ? source : localizedValue(value, translations, lang, source);
  if (!showButton || (!hasTranslations && !hasOriginal)) return <span className={className}>{displayed}</span>;
  return (
    <span className={className}>
      <span>{displayed}</span>{' '}
      <button
        type="button"
        className="ml-1 inline-flex min-h-[32px] items-center text-xs font-semibold text-[#0F5E59] underline underline-offset-2"
        onClick={() => setShowOriginal((visible) => !visible)}
        data-testid={`view-original-${field}`}
        aria-pressed={showOriginal}
      >
        {showOriginal ? t('hideOriginal') : t('viewOriginal')}
      </button>
    </span>
  );
}

export default LocalizedText;
