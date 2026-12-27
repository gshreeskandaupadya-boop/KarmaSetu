const LANGUAGE_CODES = ['en', 'kn', 'hi'];

/** Small deterministic dictionary for mock mode; no provider key is needed. */
const MOCK_TRANSLATIONS = Object.freeze({
  'Road repair': { kn: 'ರಸ್ತೆ ದುರಸ್ತಿ', hi: 'सड़क की मरम्मत' },
  'Road repair, 200 m': { kn: '200 ಮೀ ರಸ್ತೆ ದುರಸ್ತಿ', hi: '200 मीटर सड़क की मरम्मत' },
  'Repair the reported road defect': { kn: 'ವರದಿಯಾದ ರಸ್ತೆ ದೋಷವನ್ನು ದುರಸ್ತಿ ಮಾಡಿ', hi: 'रिपोर्ट किए गए सड़क दोष की मरम्मत करें' },
  'Potholes filled and compacted.': { kn: 'ಗುಂಡಿಗಳನ್ನು ತುಂಬಿ ಸಂಕುಚಿತಗೊಳಿಸಲಾಗಿದೆ.', hi: 'गड्ढे भरे और सघन किए गए हैं.' },
  'Work complete': { kn: 'ಕೆಲಸ ಪೂರ್ಣಗೊಂಡಿದೆ', hi: 'काम पूरा हो गया' },
  'Evidence submitted': { kn: 'ಸಾಕ್ಷ್ಯ ಸಲ್ಲಿಸಲಾಗಿದೆ', hi: 'साक्ष्य जमा किया गया' },
  'Correction requested.': { kn: 'ತಿದ್ದುಪಡಿ ಕೋರಲಾಗಿದೆ.', hi: 'सुधार का अनुरोध किया गया है.' },
  'Assigned': { kn: 'ನಿಯೋಜಿಸಲಾಗಿದೆ', hi: 'सौंपा गया' },
  'In progress': { kn: 'ಪ್ರಗತಿಯಲ್ಲಿದೆ', hi: 'प्रगति पर' },
  'Submitted': { kn: 'ಸಲ್ಲಿಸಲಾಗಿದೆ', hi: 'जमा किया गया' },
  'Review': { kn: 'ಪರಿಶೀಲನೆ', hi: 'समीक्षा' },
  'Verified': { kn: 'ಪರಿಶೀಲಿಸಲಾಗಿದೆ', hi: 'सत्यापित' },
  'Closed': { kn: 'ಮುಚ್ಚಲಾಗಿದೆ', hi: 'बंद' },
});

function normalizeLanguage(value) {
  const lang = String(value || 'en').toLowerCase().split('-')[0];
  return LANGUAGE_CODES.includes(lang) ? lang : 'en';
}

class TranslationProvider {
  constructor({ apiKey = '', endpoint = '', fetchImpl = null, mock = false, provider = 'google' } = {}) {
    this.apiKey = String(apiKey || '');
    this.endpoint = String(endpoint || '');
    this.fetchImpl = fetchImpl || globalThis.fetch;
    this.mock = Boolean(mock);
    this.provider = provider || 'google';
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
      const entry = MOCK_TRANSLATIONS[original]
        || Object.entries(MOCK_TRANSLATIONS).find(([key]) => key.toLowerCase() === original.toLowerCase())?.[1];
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
      const response = await this.fetchImpl(this.endpoint, {
        method: 'POST', headers, body: JSON.stringify(body),
      });
      if (!response?.ok) return original;
      const payload = await response.json();
      const translated = payload?.data?.translations?.[0]?.translatedText
        || payload?.translatedText || payload?.translation
        || payload?.data?.translation || payload?.data?.[0]?.translatedText;
      return typeof translated === 'string' && translated.trim() ? translated : original;
    } catch {
      return original;
    }
  }
}

function providerFromEnv(env = {}, overrides = {}) {
  const apiKey = overrides.apiKey || env.TRANSLATION_API_KEY || env.TRANSLATION_PROVIDER_API_KEY || env.GOOGLE_TRANSLATE_API_KEY || '';
  const endpoint = overrides.endpoint || env.TRANSLATION_API_URL || (apiKey ? 'https://translation.googleapis.com/language/translate/v2' : '');
  return new TranslationProvider({
    apiKey,
    endpoint,
    provider: overrides.provider || env.TRANSLATION_PROVIDER || 'google',
    fetchImpl: overrides.fetchImpl || env.fetchImpl,
    mock: overrides.mock ?? (env.TRANSLATION_MOCK === 'true' || env.MOCK_MODE === 'true'),
  });
}

module.exports = { TranslationProvider, providerFromEnv, MOCK_TRANSLATIONS, LANGUAGE_CODES, normalizeLanguage };
