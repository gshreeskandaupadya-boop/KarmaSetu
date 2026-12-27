/**
 * Browser/server-neutral i18n primitives.
 *
 * This module deliberately has no React, IndexedDB, axios or import.meta
 * dependencies. The Vite app and the CommonJS Express server both use it, so
 * a record saved in HTTP mode and the same record saved in mock mode have the
 * same translation shape and fallback behaviour.
 */

export const LANGUAGE_CODES = Object.freeze(['en', 'kn', 'hi']);
export const DEFAULT_LANGUAGE = 'en';

export function normalizeLanguage(value) {
  const lang = String(value || '').toLowerCase().split('-')[0];
  return LANGUAGE_CODES.includes(lang) ? lang : DEFAULT_LANGUAGE;
}

export function interpolate(template, values = {}) {
  return String(template ?? '').replace(/\{\{\s*([\w.]+)\s*\}\}|\{([\w.]+)\}/g, (match, a, b) => {
    const key = a || b;
    const value = key.split('.').reduce((obj, part) => obj?.[part], values);
    return value === undefined || value === null ? match : String(value);
  });
}

/** A small, deterministic dictionary used by mock mode and offline demos. */
export const SAMPLE_TEXT_TRANSLATIONS = Object.freeze({
  'Road repair': { kn: 'ರಸ್ತೆ ದುರಸ್ತಿ', hi: 'सड़क की मरम्मत' },
  'Road repair, 200 m': { kn: '200 ಮೀ ರಸ್ತೆ ದುರಸ್ತಿ', hi: '200 मीटर सड़क की मरम्मत' },
  'Fill potholes and compact surface from school gate to panchayat office.': {
    kn: 'ಶಾಲಾ ಗೇಟ್‌ನಿಂದ ಪಂಚಾಯತ್ ಕಚೇರಿಯವರೆಗೆ ಗುಂಡಿಗಳನ್ನು ತುಂಬಿ ಮೇಲ್ಮೈಯನ್ನು ಸಂಕುಚಿತಗೊಳಿಸಿ.',
    hi: 'विद्यालय के गेट से पंचायत कार्यालय तक गड्ढे भरें और सतह को सघन करें।',
  },
  'Clear side drain': { kn: 'ಬದಿಯ ಚರಂಡಿ ತೆರವುಗೊಳಿಸಿ', hi: 'किनारे की नाली साफ करें' },
  'Remove silt and vegetation along the side drain near Ward 2.': {
    kn: 'ವಾರ್ಡ್ 2 ರ ಸಮೀಪದ ಬದಿಯ ಚರಂಡಿಯ ಉದ್ದಕ್ಕೂ ಹೂಳು ಮತ್ತು ಸಸ್ಯಗಳನ್ನು ತೆಗೆದುಹಾಕಿ.',
    hi: 'वार्ड 2 के पास किनारे की नाली के साथ गाद और वनस्पति हटाएँ।',
  },
  'Drain cleaning': { kn: 'ಚರಂಡಿ ಸ್ವಚ್ಛಗೊಳಿಸುವುದು', hi: 'नाली की सफाई' },
  'Clean and desilt the branch drain along Sitapur main lane.': {
    kn: 'ಸಿಟಾಪುರ ಮುಖ್ಯ ರಸ್ತೆಯ ಶಾಖಾ ಚರಂಡಿಯನ್ನು ಸ್ವಚ್ಛಗೊಳಿಸಿ ಹೂಳು ತೆಗೆಯಿರಿ.',
    hi: 'सीतापुर मुख्य मार्ग के शाखा नाले को साफ करें और गाद हटाएँ।',
  },
  'Fix broken edge': { kn: 'ತುಟಿದ ಅಂಚು ಸರಿಪಡಿಸಿ', hi: 'टूटा हुआ किनारा ठीक करें' },
  'Repair broken road shoulder edge near the culvert bend.': {
    kn: 'ಕಲ್ವರ್ಟ್ ತಿರುವಿನ ಸಮೀಪದ ರಸ್ತೆಯ ಒಡೆದ ಭುಜದ ಅಂಚನ್ನು ದುರಸ್ತಿ ಮಾಡಿ.',
    hi: 'पुलिया के मोड़ के पास टूटी सड़क के किनारे की मरंमत करें।',
  },
  'Internal road repair': { kn: 'ಆಂತರಿಕ ರಸ್ತೆ ದುರಸ್ತಿ', hi: 'आंतरिक सड़क की मरम्मत' },
  'Resurface shoulder section near Sitapur market turn.': {
    kn: 'ಸಿಟಾಪುರ ಮಾರುಕಟ್ಟೆ ತಿರುವಿನ ಸಮೀಪದ ಭುಜದ ಭಾಗವನ್ನು ಹೊಸದಾಗಿ ಮೇಲ್ಮೈ ಮಾಡಿ.',
    hi: 'सीतापुर बाजार मोड़ के पास कंधे वाले हिस्से की सतह फिर से बनाएँ।',
  },
  'Potholes filled and compacted.': { kn: 'ಗುಂಡಿಗಳನ್ನು ತುಂಬಿ ಸಂಕುಚಿತಗೊಳಿಸಲಾಗಿದೆ.', hi: 'गड्ढे भरे और सघन किए गए हैं।' },
  'Drain cleared and compacted.': { kn: 'ಚರಂಡಿ ತೆರವುಗೊಳಿಸಿ ಸಂಕುಚಿತಗೊಳಿಸಲಾಗಿದೆ.', hi: 'नाली साफ और सघन की गई है।' },
  '20 m near the culvert is unfinished.': { kn: 'ಕಲ್ವರ್ಟ್ ಸಮೀಪದ 20 ಮೀ ಇನ್ನೂ ಪೂರ್ಣಗೊಂಡಿಲ್ಲ.', hi: 'पुलिया के पास 20 मीटर काम अधूरा है।' },
  'Finish the last 20 m and send 2 new photos.': { kn: 'ಕೊನೆಯ 20 ಮೀ ಮುಗಿಸಿ 2 ಹೊಸ ಫೋಟೋ ಕಳುಹಿಸಿ.', hi: 'आखिरी 20 मीटर पूरा करें और 2 नई फोटो भेजें।' },
  'Correction requested.': { kn: 'ತಿದ್ದುಪಡಿ ಕೋರಲಾಗಿದೆ.', hi: 'सुधार का अनुरोध किया गया है।' },
  'Correction requested by supervisor.': { kn: 'ಮೇಲ್ವಿಚಾರಕರಿಂದ ತಿದ್ದುಪಡಿ ಕೋರಲಾಗಿದೆ.', hi: 'पर्यवेक्षक द्वारा सुधार का अनुरोध किया गया है।' },
  'Work complete': { kn: 'ಕೆಲಸ ಪೂರ್ಣಗೊಂಡಿದೆ', hi: 'काम पूरा हो गया' },
  'Photos are clear': { kn: 'ಫೋಟೋಗಳು ಸ್ಪಷ್ಟವಾಗಿವೆ', hi: 'फोटो स्पष्ट हैं' },
  'Surface is compacted': { kn: 'ಮೇಲ್ಮೈ ಸಂಕುಚಿತಗೊಂಡಿದೆ', hi: 'सतह सघन है' },
  'Full 200 m is covered': { kn: 'ಪೂರ್ಣ 200 ಮೀ ಆವರಿಸಲಾಗಿದೆ', hi: 'पूरा 200 मीटर कवर किया गया है' },
  'Evidence submitted': { kn: 'ಸಾಕ್ಷ್ಯ ಸಲ್ಲಿಸಲಾಗಿದೆ', hi: 'साक्ष्य जमा किया गया' },
  'Assigned': { kn: 'ನಿಯೋಜಿಸಲಾಗಿದೆ', hi: 'सौंपा गया' },
  'In progress': { kn: 'ಪ್ರಗತಿಯಲ್ಲಿದೆ', hi: 'प्रगति पर' },
  'Submitted': { kn: 'ಸಲ್ಲಿಸಲಾಗಿದೆ', hi: 'जमा किया गया' },
  'Review': { kn: 'ಪರಿಶೀಲನೆ', hi: 'समीक्षा' },
  'Correction': { kn: 'ತಿದ್ದುಪಡಿ', hi: 'सुधार' },
  'Verification': { kn: 'ಪರಿಶೀಲನೆ', hi: 'सत्यापन' },
  'Verified': { kn: 'ಪರಿಶೀಲಿಸಲಾಗಿದೆ', hi: 'सत्यापित' },
  'Closed': { kn: 'ಮುಚ್ಚಲಾಗಿದೆ', hi: 'बंद' },
  'Draft': { kn: 'ಕರಡು', hi: 'मसौदा' },
  'High': { kn: 'ಹೆಚ್ಚು', hi: 'उच्च' },
  'Medium': { kn: 'ಮಧ್ಯಮ', hi: 'मध्यम' },
  'Low': { kn: 'ಕಡಿಮೆ', hi: 'निम्न' },
  'Urgent': { kn: 'ತುರ್ತು', hi: 'तत्काल' },
  'Active': { kn: 'ಸಕ್ರಿಯ', hi: 'सक्रिय' },
  'Locked': { kn: 'ಲಾಕ್ ಮಾಡಲಾಗಿದೆ', hi: 'लॉक' },
  'Deactivated': { kn: 'ನಿಷ್ಕ್ರಿಯಗೊಳಿಸಲಾಗಿದೆ', hi: 'निष्क्रिय' },
  'Open': { kn: 'ತೆರೆದಿದೆ', hi: 'खुला' },
  'Resolved': { kn: 'ಇತ್ಯರ್ಥವಾಗಿದೆ', hi: 'हल हो गया' },
  'Rejected': { kn: 'ತಿರಸ್ಕರಿಸಲಾಗಿದೆ', hi: 'अस्वीकृत' },
  'Approved': { kn: 'ಅನುಮೋದಿಸಲಾಗಿದೆ', hi: 'स्वीकृत' },
  'Rampur': { kn: 'ರಾಂಪುರ್', hi: 'रामपुर' },
  'Sitapur': { kn: 'ಸಿಟಾಪುರ್', hi: 'सीतापुर' },
  'Devpur': { kn: 'ದೇವ್‌ಪುರ', hi: 'देवपुर' },
  'Block A': { kn: 'ಬ್ಲಾಕ್ ಎ', hi: 'ब्लॉक ए' },
  'All schemes': { kn: 'ಎಲ್ಲಾ ಯೋಜನೆಗಳು', hi: 'सभी योजनाएँ' },
  '3 villages': { kn: '3 ಹಳ್ಳಿಗಳು', hi: '3 गाँव' },
  'VB-G RAM G': { kn: 'vb-j ರಾಮ್ ಜಿ', hi: 'वीबी-जी राम जी' },
  'JJM': { kn: 'ಜೆಜೆಎಂ', hi: 'JJM' },
  'SBM-G': { kn: 'ಎಸ್‌ಬಿಎಮ್-ಜಿ', hi: 'SBM-G' },
  'Admin': { kn: 'ನಿರ್ವಾಹಕ', hi: 'प्रशासक' },
  'Officer': { kn: 'ಅಧಿಕಾರಿ', hi: 'अधिकारी' },
  'Supervisor': { kn: 'ಮೇಲ್ವಿಚಾರಕ', hi: 'पर्यवेक्षक' },
  'Worker': { kn: 'ಕೆಲಸಗಾರ', hi: 'कार्यकर्ता' },
  'Incomplete work': { kn: 'ಅಪೂರ್ಣ ಕೆಲಸ', hi: 'अधूरा काम' },
  'Quality defect': { kn: 'ಗುಣಮಟ್ಟದ ದೋಷ', hi: 'गुणवत्ता दोष' },
  'Surface compaction': { kn: 'ಮೇಲ್ಮೈ ಸಂಕುಚಿತತೆ', hi: 'सतह संपीड़न' },
  'Location mismatch': { kn: 'ಸ್ಥಳದ ಹೊಂದಾಣಿಕೆ ಇಲ್ಲ', hi: 'स्थान mismatch' },
  'Safety concern': { kn: 'ಸುರಕ್ಷತಾ ಕಾಳಜಿ', hi: 'सुरक्षा चिंता' },
  'Other': { kn: 'ಇತರೆ', hi: 'अन्य' },
  'Site access': { kn: 'ಸೈಟ್ ಪ್ರವೇಶ', hi: 'साइट तक पहुँच' },
  'Material shortage': { kn: 'ವಸ್ತುಗಳ ಕೊರತೆ', hi: 'सामग्री की कमी' },
  'Quality of work': { kn: 'ಕೆಲಸದ ಗುಣಮಟ್ಟ', hi: 'काम की गुणवत्ता' },
  'Measurement concern': { kn: 'ಅಳತೆಯ ಕಾಳಜಿ', hi: 'माप की चिंता' },
});

/** Fixed UI lists are translated by canonical value, never by user names. */
export const FIXED_VALUE_TRANSLATIONS = SAMPLE_TEXT_TRANSLATIONS;

export function fixedTranslations(value) {
  const original = String(value ?? '');
  const found = FIXED_VALUE_TRANSLATIONS[original];
  if (found) return { en: original, kn: original, hi: original, ...found };
  // Case-insensitive lookup is useful for API values such as "high".
  const match = Object.entries(FIXED_VALUE_TRANSLATIONS).find(
    ([key]) => key.toLowerCase() === original.toLowerCase(),
  );
  if (match) return { en: original, kn: original, hi: original, ...match[1] };
  return { en: original, kn: original, hi: original };
}

export function translateFixedValue(value, lang = 'en') {
  const original = String(value ?? '');
  if (!original) return original;
  return fixedTranslations(original)[normalizeLanguage(lang)] || original;
}

export function translationsForText(original, translations = {}) {
  const source = String(original ?? '');
  const result = { en: source, kn: source, hi: source };
  for (const lang of LANGUAGE_CODES) {
    if (typeof translations?.[lang] === 'string' && translations[lang]) result[lang] = translations[lang];
  }
  return result;
}

/**
 * One provider interface for both modes. With no key (or a provider error),
 * every target receives the original text; callers never lose the source.
 */
export class TranslationProvider {
  constructor({ apiKey = '', endpoint = '', fetchImpl = null, mock = false, provider = 'google' } = {}) {
    this.apiKey = String(apiKey || '');
    this.endpoint = String(endpoint || '');
    this.fetchImpl = fetchImpl || globalThis.fetch;
    this.mock = Boolean(mock);
    this.provider = provider;
  }

  get configured() {
    return Boolean(this.apiKey && this.endpoint && typeof this.fetchImpl === 'function');
  }

  async translate(text, targetLanguage = 'kn', sourceLanguage = 'en') {
    const original = String(text ?? '');
    const target = normalizeLanguage(targetLanguage);
    const source = normalizeLanguage(sourceLanguage);
    if (!original || target === source) return original;
    if (this.mock) {
      const entry = SAMPLE_TEXT_TRANSLATIONS[original]
        || Object.entries(SAMPLE_TEXT_TRANSLATIONS).find(([key]) => key.toLowerCase() === original.toLowerCase())?.[1];
      return entry?.[target] || original;
    }
    if (!this.configured) return original;
    try {
      const isGoogle = this.provider === 'google' || /googleapis\.com/.test(this.endpoint);
      const body = isGoogle
        ? { q: original, target, source, key: this.apiKey, format: 'text' }
        : { text: original, targetLanguage: target, sourceLanguage: source };
      const headers = { 'Content-Type': 'application/json' };
      if (!isGoogle) headers.Authorization = `Bearer ${this.apiKey}`;
      const response = await this.fetchImpl(this.endpoint, { method: 'POST', headers, body: JSON.stringify(body) });
      if (!response?.ok) return original;
      const payload = await response.json();
      const translated =
        payload?.data?.translations?.[0]?.translatedText ||
        payload?.translatedText ||
        payload?.translation ||
        payload?.data?.translation ||
        payload?.data?.[0]?.translatedText;
      return typeof translated === 'string' && translated.trim() ? translated : original;
    } catch {
      return original;
    }
  }
}

export function providerFromEnv(env = {}, overrides = {}) {
  const apiKey =
    overrides.apiKey ||
    env.TRANSLATION_API_KEY ||
    env.TRANSLATION_PROVIDER_API_KEY ||
    env.GOOGLE_TRANSLATE_API_KEY ||
    env.VITE_TRANSLATION_API_KEY ||
    '';
  const endpoint =
    overrides.endpoint ||
    env.TRANSLATION_API_URL ||
    (apiKey ? 'https://translation.googleapis.com/language/translate/v2' : '');
  return new TranslationProvider({
    apiKey,
    endpoint,
    provider: overrides.provider || env.TRANSLATION_PROVIDER || 'google',
    fetchImpl: overrides.fetchImpl,
    mock: overrides.mock ?? false,
  });
}

/**
 * Translate one user-authored value and return a persistable bundle.
 * `translations` always contains en/kn/hi, including when translation fails.
 */
export async function translateTextForSave(text, options = {}) {
  const original = String(text ?? '');
  const sourceLanguage = normalizeLanguage(options.sourceLanguage || 'en');
  const provider = options.provider && typeof options.provider.translate === 'function'
    ? options.provider
    : providerFromEnv(options.env || {}, { ...options, mock: options.mock });
  const translations = { en: original, kn: original, hi: original };
  translations[sourceLanguage] = original;
  let usedProvider = false;
  if (original.trim()) {
    for (const lang of LANGUAGE_CODES) {
      if (lang === sourceLanguage) continue;
      const translated = await provider.translate(original, lang, sourceLanguage);
      if (translated && translated !== original) usedProvider = true;
      translations[lang] = translated || original;
    }
  }
  return {
    original,
    originalLanguage: sourceLanguage,
    translations: translationsForText(original, translations),
    provider: usedProvider ? provider.provider : 'original',
    translated: usedProvider,
  };
}

export async function translateFieldsForSave(record, fields, options = {}) {
  const out = { ...record };
  const bundles = {};
  for (const field of fields) {
    if (typeof out[field] !== 'string' || !out[field].trim()) continue;
    const bundle = await translateTextForSave(out[field], options);
    out[`${field}Original`] = bundle.original;
    out[`${field}OriginalLanguage`] = bundle.originalLanguage;
    out[`${field}Translations`] = bundle.translations;
    out.translationProvider = bundle.provider;
    bundles[field] = bundle;
  }
  if (Object.keys(bundles).length) {
    out.translations = { ...(out.translations || {}), ...Object.fromEntries(
      Object.entries(bundles).map(([field, bundle]) => [field, bundle.translations]),
    ) };
  }
  return { record: out, bundles };
}

export function getFieldTranslations(record, field, path = field, root = record) {
  const direct =
    record?.[`${field}Translations`] ||
    record?.translations?.[field] ||
    record?.i18n?.[field] ||
    null;
  if (direct) return direct;
  const key = path || field;
  return root?.translations?.[key] || root?.i18n?.[key] || null;
}

export function localizedValue(value, translations, lang = 'en', original = '') {
  const source = String(original || value || '');
  const map = translationsForText(source, translations || {});
  return map[normalizeLanguage(lang)] || source;
}

/** Fields containing user-authored prose. Personal identity fields are excluded. */
export const USER_TEXT_FIELDS = Object.freeze([
  'title',
  'description',
  'remark',
  'remarks',
  'reason',
  'comment',
  'text',
  'message',
  'note',
  'instruction',
  'landmark',
  'progressNote',
  'verificationNote',
  'resolutionNote',
  'body',
  'detail',
  'closingRemark',
  'reviewNote',
  'rejectionReason',
]);

const PERSONAL_FIELDS = new Set([
  'name',
  'fullName',
  'email',
  'phone',
  'username',
  'employeeId',
  'id',
  '_id',
  'password',
  'passwordHash',
  'photo',
  'avatarUrl',
  'dataUrl',
  'url',
]);

function isTraversableObject(value) {
  return Boolean(
    value && typeof value === 'object' &&
    !(value instanceof Date) &&
    !(typeof Blob !== 'undefined' && value instanceof Blob)
  );
}

/**
 * Return a display copy with the requested language while retaining original
 * values and all translation bundles. `translations` may contain both the
 * legacy field map and path keys such as `timeline.0.note`.
 */
export function localizeRecord(record, lang = 'en', options = {}) {
  const { deep = true, _root = record, _path = '' } = options;
  if (record === null || record === undefined) return record;
  if (Array.isArray(record)) {
    return record.map((item, index) => {
      const ownMap = isTraversableObject(item) && (item.translations || item.i18n);
      const itemRoot = ownMap ? item : _root;
      return localizeRecord(item, lang, {
        deep,
        _root: itemRoot,
        _path: itemRoot === item ? '' : _path ? `${_path}.${index}` : String(index),
      });
    });
  }
  if (!isTraversableObject(record)) return record;
  const language = normalizeLanguage(lang);
  const out = { ...record };
  for (const field of USER_TEXT_FIELDS) {
    if (typeof out[field] !== 'string') continue;
    const fieldPath = _path ? `${_path}.${field}` : field;
    const translations = getFieldTranslations(out, field, fieldPath, _root);
    const original = translations?.original || out[`${field}Original`] || translations?.en || out[field];
    if (!translations && !out[`${field}Original`]) continue;
    out[field] = localizedValue(out[field], translations || {}, language, original);
    out[`${field}Original`] = original;
    if (translations) out[`${field}Translations`] = translations;
  }
  if (deep) {
    for (const [key, value] of Object.entries(out)) {
      if (PERSONAL_FIELDS.has(key) || key.endsWith('Original') || key.endsWith('OriginalLanguage') ||
          key.endsWith('Translations') || key === 'translations' || key === 'i18n' || key === 'translationProvider') continue;
      if (isTraversableObject(value)) {
        // API bundles often contain several independently translated records.
        // A child with its own map starts a new path namespace; ordinary
        // nested objects continue to use their parent's map.
        const ownMap = value.translations || value.i18n;
        const childRoot = ownMap ? value : _root;
        out[key] = localizeRecord(value, language, {
          deep,
          _root: childRoot,
          _path: childRoot === value ? '' : _path ? `${_path}.${key}` : key,
        });
      }
    }
  }
  return out;
}

export function hasStoredTranslations(record, fields = USER_TEXT_FIELDS) {
  return fields.some((field) => {
    const map = getFieldTranslations(record, field);
    return map && LANGUAGE_CODES.every((lang) => typeof map[lang] === 'string');
  });
}

/**
 * Recursively prepare a persistable record. Existing bundles are reused when
 * the source has not changed; a localized display copy is converted back to
 * its source before it is stored. Nested bundles use stable field paths.
 */
export async function translateRecordForSave(record, options = {}) {
  if (Array.isArray(record)) {
    const result = [];
    for (const item of record) result.push(await translateRecordForSave(item, options));
    return result;
  }
  if (!isTraversableObject(record)) return record;
  const translations = {
    ...(record.translations && typeof record.translations === 'object' ? record.translations : {}),
  };
  let provider = record.translationProvider || 'original';

  async function visit(value, path) {
    if (Array.isArray(value)) {
      const output = [];
      for (let index = 0; index < value.length; index += 1) {
        output.push(await visit(value[index], path ? `${path}.${index}` : String(index)));
      }
      return output;
    }
    if (!isTraversableObject(value)) return value;
    const output = { ...value };
    for (const [key, raw] of Object.entries(value)) {
      if (PERSONAL_FIELDS.has(key) || key === 'translations' || key === 'i18n' || key === 'translationProvider' ||
          key.endsWith('Original') || key.endsWith('OriginalLanguage') || key.endsWith('Translations')) continue;
      const fieldPath = path ? `${path}.${key}` : key;
      if (USER_TEXT_FIELDS.includes(key) && typeof raw === 'string' && raw.trim()) {
        const directOriginal = typeof value[`${key}Original`] === 'string' ? value[`${key}Original`] : '';
        const legacyBundle = value[`${key}Translations`] || value.translations?.[key];
        let bundle = translations[fieldPath] || legacyBundle || null;
        if (bundle && !bundle.original && directOriginal) bundle = { ...bundle, original: directOriginal };
        const languageValues = bundle
          ? [bundle.original, bundle.en, bundle.kn, bundle.hi].filter((item) => typeof item === 'string')
          : [];
        let source = raw;
        if (bundle && raw === bundle.original) source = bundle.original;
        else if (bundle && languageValues.includes(raw)) source = bundle.original || directOriginal || raw;
        else if (!bundle && directOriginal) source = directOriginal;
        output[key] = source;
        if (!bundle || bundle.original !== source) {
          const result = await translateTextForSave(source, options);
          bundle = {
            ...result.translations,
            original: result.original,
            originalLanguage: result.originalLanguage,
            provider: result.provider,
          };
        }
        translations[fieldPath] = bundle;
        if (bundle.provider !== 'original') provider = bundle.provider;
        if (!path) {
          output[`${key}Original`] = source;
          output[`${key}OriginalLanguage`] = bundle.originalLanguage || 'en';
          output[`${key}Translations`] = Object.fromEntries(LANGUAGE_CODES.map((lang) => [lang, bundle[lang] || source]));
        }
      } else if (isTraversableObject(raw)) {
        output[key] = await visit(raw, fieldPath);
      }
    }
    return output;
  }

  const output = await visit(record, '');
  if (Object.keys(translations).length) output.translations = translations;
  output.translationProvider = provider;
  return output;
}
