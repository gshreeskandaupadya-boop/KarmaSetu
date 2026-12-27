'use strict';

/**
 * Save-time translation for HTTP mode.
 *
 * This module is deliberately self-contained: the API Docker image contains
 * only server/, not the Vite src/ directory. The browser has its own adapter
 * for the same small provider contract; both modes preserve the source text
 * when no provider is configured or a provider request fails.
 */
const mongoose = require('mongoose');
const { TranslationProvider, providerFromEnv } = require('./translationProvider');

const LANGUAGE_CODES = ['en', 'kn', 'hi'];
const TEXT_KEYS = new Set([
  'title', 'description', 'remark', 'remarks', 'reason', 'comment', 'comments',
  'text', 'message', 'note', 'instruction', 'landmark', 'progressNote',
  'verificationNote', 'resolutionNote', 'body', 'detail', 'closingRemark',
  'reviewNote', 'rejectionReason',
]);
const PERSONAL_KEYS = new Set([
  'name', 'fullName', 'email', 'phone', 'username', 'employeeId', 'id', '_id',
  'role', 'reportsTo', 'reportsToName', 'reportsToRole', 'password', 'passwordHash',
]);
const METADATA_KEYS = new Set(['translations', 'translationProvider', 'i18n']);

function normalizeLanguage(value) {
  const lang = String(value || 'en').toLowerCase().split('-')[0];
  return LANGUAGE_CODES.includes(lang) ? lang : 'en';
}

function detectSourceLanguage(text) {
  const value = String(text || '');
  if (/[\u0c80-\u0cff]/.test(value)) return 'kn';
  if (/[\u0900-\u097f]/.test(value)) return 'hi';
  return 'en';
}

function languageMap(bundle) {
  return Object.fromEntries(LANGUAGE_CODES.map((lang) => [lang, bundle?.[lang] || bundle?.original || '']));
}

function translationProviderFor(options = {}) {
  if (options.provider && typeof options.provider.translate === 'function') return options.provider;
  return providerFromEnv(options.env || {}, {
    apiKey: options.apiKey,
    endpoint: options.endpoint,
    provider: typeof options.provider === 'string' ? options.provider : undefined,
    fetchImpl: options.fetchImpl,
    mock: options.mock,
  });
}

async function providerTranslate(text, target, options = {}) {
  const provider = translationProviderFor(options);
  return provider.translate(String(text ?? ''), target, options.sourceLanguage || detectSourceLanguage(text));
}

async function translateTextForSave(value, options = {}) {
  const original = String(value ?? '');
  const sourceLanguage = normalizeLanguage(options.sourceLanguage || detectSourceLanguage(original));
  const provider = translationProviderFor(options);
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
    translations,
    provider: usedProvider ? (provider.provider || 'custom') : 'original',
    translated: usedProvider,
  };
}

async function translateValue(value, options = {}) {
  const original = String(value ?? '');
  if (!original.trim()) return { value: original, metadata: {} };
  const bundle = await translateTextForSave(original, { ...options, sourceLanguage: detectSourceLanguage(original) });
  return {
    value: bundle.original,
    metadata: {
      original: bundle.original,
      originalLanguage: bundle.originalLanguage,
      translations: bundle.translations,
      provider: bundle.provider,
    },
  };
}

function isPlainObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) &&
    !(value instanceof Date) && !Buffer.isBuffer(value) &&
    !(value instanceof mongoose.Types.ObjectId));
}

/**
 * Translate a document recursively while retaining one source-of-truth map.
 * Nested fields are addressed as `timeline.0.note`; root fields use `title`.
 * The map values include the source language/text so localized display copies
 * can never overwrite the original on a later save.
 */
async function translateDocumentForSave(input, options = {}) {
  if (Array.isArray(input)) {
    const result = [];
    for (const item of input) result.push(await translateDocumentForSave(item, options));
    return result;
  }
  if (!isPlainObject(input)) return input;
  const translations = { ...(input.translations && typeof input.translations === 'object' ? input.translations : {}) };
  let provider = input.translationProvider || 'original';
  let touched = false;

  async function visit(value, path) {
    if (Array.isArray(value)) {
      const output = [];
      for (let index = 0; index < value.length; index += 1) {
        output.push(await visit(value[index], path ? `${path}.${index}` : String(index)));
      }
      return output;
    }
    if (!isPlainObject(value)) return value;
    const output = { ...value };
    for (const [key, raw] of Object.entries(value)) {
      if (PERSONAL_KEYS.has(key) || METADATA_KEYS.has(key) || key.endsWith('Original') ||
          key.endsWith('OriginalLanguage') || key.endsWith('Translations')) continue;
      const fieldPath = path ? `${path}.${key}` : key;
      if (TEXT_KEYS.has(key) && typeof raw === 'string' && raw.trim()) {
        touched = true;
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
        // A localized value being saved back must not become a new source;
        // a genuinely edited value is translated as a new source instead.
        output[key] = source;
        if (!bundle || bundle.original !== source) {
          const result = await translateTextForSave(source, {
            ...options, sourceLanguage: detectSourceLanguage(source),
          });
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
          output[`${key}OriginalLanguage`] = bundle.originalLanguage || detectSourceLanguage(source);
          output[`${key}Translations`] = languageMap(bundle);
        }
      } else if (raw && typeof raw === 'object') {
        output[key] = await visit(raw, fieldPath);
      }
    }
    return output;
  }

  const output = await visit(input, '');
  if (touched || Object.keys(translations).length) output.translations = translations;
  if (touched || input.translationProvider) output.translationProvider = provider;
  return output;
}

/** Compatibility helper for callers that only need a plain request object. */
async function translateObject(input, options = {}) {
  return translateDocumentForSave(input, options);
}

async function translateRequest(req, res, next) {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) return next();
    const path = String(req.originalUrl || req.path || '').split('?')[0];
    if (/^\/api\/(auth|me|users)(\/|$)/.test(path)) return next();
    req.body = await translateDocumentForSave(req.body, { env: process.env, mock: false });
    return next();
  } catch {
    // Translation is non-fatal; the original request remains usable.
    return next();
  }
}

function addTranslationFields(schema) {
  const additions = {};
  if (!schema.path('translations')) {
    additions.translations = { type: mongoose.Schema.Types.Mixed, default: () => ({}) };
  }
  if (!schema.path('translationProvider')) additions.translationProvider = { type: String, default: 'original' };
  for (const key of TEXT_KEYS) {
    for (const suffix of ['Original', 'OriginalLanguage', 'Translations']) {
      const field = `${key}${suffix}`;
      if (!schema.path(field)) additions[field] = { type: suffix === 'Translations' ? mongoose.Schema.Types.Mixed : String };
    }
  }
  if (Object.keys(additions).length) schema.add(additions);
}

/** Mongoose plugin: persist source text and EN/KN/HI bundles on every write. */
function translationPlugin(schema) {
  addTranslationFields(schema);
  schema.pre('validate', async function translateWorkflowText() {
    const plain = this.toObject({ depopulated: true });
    const translated = await translateDocumentForSave(plain, { env: process.env, mock: false });
    for (const key of TEXT_KEYS) {
      if (Object.prototype.hasOwnProperty.call(translated, key)) this.set(key, translated[key]);
      for (const suffix of ['Original', 'OriginalLanguage', 'Translations']) {
        const field = `${key}${suffix}`;
        if (Object.prototype.hasOwnProperty.call(translated, field)) this.set(field, translated[field]);
      }
    }
    this.set('translations', translated.translations || {});
    this.set('translationProvider', translated.translationProvider || 'original');
  });
}

module.exports = {
  translateRequest,
  translateObject,
  translateDocumentForSave,
  translateValue,
  translateTextForSave,
  detectSourceLanguage,
  normalizeLanguage,
  TEXT_KEYS,
  translationPlugin,
  TranslationProvider,
  providerFromEnv,
};
