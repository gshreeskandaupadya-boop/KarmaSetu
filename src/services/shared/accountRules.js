/**
 * Shared self-service account rules used by BOTH the mock adapter
 * (`src/services/mock/authUsersMock.js`) and mirrored by the Express
 * backend (`server/utils/account.js`).
 *
 * `PATCH /me` is deliberately narrow: a user may only change their own
 * phone number and preferred language. Role, village/block scope, name,
 * employee ID and account status are Admin-managed (via `PATCH /users/:id`)
 * and must never be writable through the self-service endpoint — the
 * adapters reject such attempts with 403 instead of silently ignoring them.
 *
 * Password rules are the same ones used everywhere else in the app
 * (`passwordRules` in evidenceRules.js): >= 10 characters, at least one
 * number and at least one symbol, and different from the current password.
 */
import { passwordRules } from './evidenceRules.js';

export const ACCOUNT_LANGUAGES = ['en', 'kn', 'hi'];

/** Fields a user may change on their own account via PATCH /me. */
export const SELF_SERVICE_FIELDS = ['name', 'email', 'phone', 'photo', 'avatarUrl', 'language'];

/**
 * Fields that only an Admin may change (through user management, never
 * through PATCH /me). Presence of any of these in a self-service patch is a
 * permission error (403), even when the value is unchanged.
 */
export const ADMIN_ONLY_FIELDS = [
  'role',
  'villages',
  'scope',
  'scopeLabel',
  'username',
  'employeeId',
  'isActive',
  'status',
  'statusLabel',
  'mustChangePassword',
  'reportsTo',
  'reportsToName',
  'reportsToRole',
  'id',
];

/**
 * Normalise an Indian mobile number to `+91XXXXXXXXXX`.
 * Accepts `98XXX XXXX`, `+91 98XXX XXXX`, `9198XXX...`, `098XXX...` and
 * bare 10-digit numbers. Returns '' for a blank input (clears the phone)
 * and null when the input is not a valid Indian mobile number.
 */
export function normalizePhone(raw) {
  if (raw === undefined || raw === null) return '';
  const digits = String(raw).replace(/[^\d]/g, '');
  if (!digits) return String(raw).trim() ? null : '';
  let core = digits;
  if (core.startsWith('91') && core.length === 12) core = core.slice(2);
  else if (core.startsWith('0') && core.length === 11) core = core.slice(1);
  if (!/^[6-9]\d{9}$/.test(core)) return null;
  return `+91${core}`;
}

/**
 * Validate a PATCH /me payload.
 *
 * Returns `{ clean, fieldErrors, privileged }`:
 *  - `clean` holds only the validated, normalised self-service values.
 *  - `fieldErrors` is keyed by field (422 when non-empty).
 *  - `privileged` lists Admin-only fields present in the payload; the
 *    adapter must answer 403 when it is non-empty (checked before 422).
 */
export function validateAccountPatch(patch = {}) {
  const input = patch && typeof patch === 'object' && !Array.isArray(patch) ? patch : {};
  const privileged = ADMIN_ONLY_FIELDS.filter((key) => key in input);
  const clean = {};
  const fieldErrors = {};

  if ('name' in input) {
    const val = String(input.name || '').trim();
    if (val.length < 2) {
      fieldErrors.name = 'Full name must be at least 2 characters';
    } else {
      clean.name = val;
    }
  }
  if ('email' in input) {
    const val = String(input.email || '').trim().toLowerCase();
    if (val && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) {
      fieldErrors.email = 'Enter a valid email address';
    } else {
      clean.email = val;
    }
  }
  if ('phone' in input) {
    const normalized = normalizePhone(input.phone);
    if (normalized === null) {
      fieldErrors.phone = 'Enter a valid 10-digit mobile number (e.g. 98765 43210)';
    } else {
      clean.phone = normalized;
    }
  }
  if ('photo' in input || 'avatarUrl' in input) {
    const photoVal = String(input.photo || input.avatarUrl || '').trim();
    clean.photo = photoVal;
    clean.avatarUrl = photoVal;
  }
  if ('language' in input) {
    if (!ACCOUNT_LANGUAGES.includes(input.language)) {
      fieldErrors.language = 'Language must be en, kn or hi';
    } else {
      clean.language = input.language;
    }
  }

  const unknown = Object.keys(input).filter(
    (key) => !SELF_SERVICE_FIELDS.includes(key) && !ADMIN_ONLY_FIELDS.includes(key)
  );
  for (const key of unknown) fieldErrors[key] = `Unknown account field: ${key}`;

  if (!privileged.length && !Object.keys(clean).length && !Object.keys(fieldErrors).length) {
    fieldErrors.form = 'Nothing to update — change your name, email, phone, photo or language.';
  }

  return { clean, fieldErrors, privileged };
}

/**
 * Validate a POST /me/password payload (before the current password is
 * checked against the stored hash). `confirmPassword` is required by the UI;
 * when supplied it must match `newPassword`.
 *
 * Returns `{ fieldErrors }` keyed by `currentPassword`, `newPassword` or
 * `confirmPassword`. An empty `fieldErrors` means the payload is well-formed.
 */
export function validatePasswordChange(payload = {}) {
  const input = payload && typeof payload === 'object' ? payload : {};
  const currentPassword = String(input.currentPassword ?? input.temporaryPassword ?? '');
  const newPassword = String(input.newPassword ?? '');
  const fieldErrors = {};

  if (!currentPassword) fieldErrors.currentPassword = 'Enter your current password';
  const rules = passwordRules(newPassword);
  if (!rules.allOk) {
    const missing = [];
    if (!rules.lengthOk) missing.push('10+ characters');
    if (!rules.numberOk) missing.push('a number');
    if (!rules.symbolOk) missing.push('a symbol');
    fieldErrors.newPassword = `New password must include ${missing.join(', ')}`;
  }
  if (newPassword && currentPassword && newPassword === currentPassword) {
    fieldErrors.newPassword = 'New password must be different from your current password';
  }
  if ('confirmPassword' in input && input.confirmPassword !== undefined && input.confirmPassword !== newPassword) {
    fieldErrors.confirmPassword = 'Passwords do not match';
  }
  return { fieldErrors };
}
