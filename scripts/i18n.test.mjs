import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STRINGS,
  REQUIRED_I18N_KEYS,
  SUPPORTED_LANGS,
  assertCompleteI18nPacks,
  translate,
  translateMessage,
} from '../src/i18n.js';

function placeholders(value) {
  return [...String(value || '').matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)]
    .map((match) => match[1]).sort();
}

test('all offline language packs have the same complete key set', () => {
  assert.equal(assertCompleteI18nPacks(), true);
  const englishKeys = Object.keys(STRINGS.en).sort();
  assert.deepEqual([...REQUIRED_I18N_KEYS].sort(), englishKeys);
  for (const lang of SUPPORTED_LANGS) {
    assert.deepEqual(Object.keys(STRINGS[lang]).sort(), englishKeys, lang);
  }
});

test('target packs do not retain English placeholders or drop interpolation variables', () => {
  for (const lang of ['kn', 'hi']) {
    for (const [key, english] of Object.entries(STRINGS.en)) {
      const translated = STRINGS[lang][key];
      assert.notEqual(translated, english, `${lang}:${key} is still English`);
      assert.deepEqual(placeholders(translated), placeholders(english), `${lang}:${key} variables`);
    }
  }
});

test('dictionary and dynamic messages interpolate values without losing them', () => {
  const kn = translate('kn', 'workerOpenTasksOption', { count: 2, name: 'Asha' });
  assert.match(kn, /2/);
  assert.match(kn, /Asha/);
  assert.doesNotMatch(kn, /\{\{/);

  for (const lang of ['kn', 'hi']) {
    const message = translateMessage(lang, 'Task ABC-123 closed.');
    assert.match(message, /ABC-123/);
    assert.doesNotMatch(message, /Task/);
    const account = translateMessage(lang, 'Account created for Asha (asha).');
    assert.match(account, /Asha/);
    assert.match(account, /asha/);
    assert.doesNotMatch(account, /\{\{/);
  }
});

test('completeness validation still rejects a missing key in a copied pack', () => {
  const copy = structuredClone(STRINGS);
  delete copy.kn.addComment;
  assert.throws(() => assertCompleteI18nPacks(copy), /Missing i18n keys: kn:addComment/);
});

test('literal page copy has Kannada and Hindi for every entry and falls back to English', async () => {
  const { PAGE_TRANSLATIONS, translatePageText } = await import('../src/i18nPages.js');
  for (const [english, value] of Object.entries(PAGE_TRANSLATIONS)) {
    assert.ok(value.kn && value.kn !== english, `kn:${english}`);
    assert.ok(value.hi && value.hi !== english, `hi:${english}`);
  }
  assert.equal(translatePageText('en', 'Accept'), 'Accept');
  assert.equal(translatePageText('kn', 'Never seen before'), 'Never seen before');
});
