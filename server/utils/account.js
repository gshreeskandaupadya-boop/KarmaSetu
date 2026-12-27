'use strict';

const { isLocked } = require('../config/lockout');

/**
 * Self-service account (`/api/me`) rules for the Express backend.
 * Mirrors `src/services/shared/accountRules.js` in the Vite app so the mock
 * and HTTP adapters behave identically: PATCH /me may only change the
 * caller's own phone number and language; role / scope / identity / status
 * changes are Admin-only and are rejected with 403.
 */

const ACCOUNT_LANGUAGES = ['en', 'kn', 'hi'];
const SELF_SERVICE_FIELDS = ['name', 'email', 'phone', 'photo', 'avatarUrl', 'language'];
const ADMIN_ONLY_FIELDS = [
  'role', 'villages', 'scope', 'scopeLabel', 'username', 'employeeId',
  'isActive', 'status', 'statusLabel', 'mustChangePassword',
  'reportsTo', 'reportsToName', 'reportsToRole', 'id',
];

function normalizePhone(raw) {
  if (raw === undefined || raw === null) return '';
  const digits = String(raw).replace(/[^\d]/g, '');
  if (!digits) return String(raw).trim() ? null : '';
  let core = digits;
  if (core.startsWith('91') && core.length === 12) core = core.slice(2);
  else if (core.startsWith('0') && core.length === 11) core = core.slice(1);
  if (!/^[6-9]\d{9}$/.test(core)) return null;
  return `+91${core}`;
}

function validateAccountPatch(patch = {}) {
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

/** Same rules as the app: >= 10 characters, a number and a symbol, != current. */
function passwordRulesOk(password) {
  const value = String(password || '');
  return value.length >= 10 && /\d/.test(value) && /[^A-Za-z0-9]/.test(value);
}

function validatePasswordChange(payload = {}) {
  const input = payload && typeof payload === 'object' ? payload : {};
  const currentPassword = String(input.currentPassword ?? input.temporaryPassword ?? '');
  const newPassword = String(input.newPassword ?? '');
  const fieldErrors = {};

  if (!currentPassword) fieldErrors.currentPassword = 'Enter your current password';
  if (!passwordRulesOk(newPassword)) {
    const missing = [];
    if (newPassword.length < 10) missing.push('10+ characters');
    if (!/\d/.test(newPassword)) missing.push('a number');
    if (!/[^A-Za-z0-9]/.test(newPassword)) missing.push('a symbol');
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

/** Village / block scope label derived from the stored jurisdiction. */
function scopeLabelFor(user = {}) {
  if (user.role === 'Admin') return 'All schemes';
  const j = user.jurisdiction || {};
  const parts = [j.block, j.district, j.gramPanchayat].filter((v) => typeof v === 'string' && v.trim());
  return parts.length ? [...new Set(parts)].join(', ') : '—';
}

function accountStatus(user = {}) {
  if (user.isActive === false) return { status: 'inactive', statusLabel: 'Deactivated' };
  if (isLocked(user)) return { status: 'locked', statusLabel: 'Locked' };
  return { status: 'active', statusLabel: 'Active' };
}

/** Public shape returned by GET/PATCH /api/me and used by the Account page. */
function accountShape(user = {}) {
  const { status, statusLabel } = accountStatus(user);
  return {
    id: String(user._id || user.id || ''),
    name: user.name || '',
    username: user.employeeId || user.email,
    employeeId: user.employeeId || '',
    email: user.email || '',
    photo: user.photo || user.avatarUrl || '',
    avatarUrl: user.avatarUrl || user.photo || '',
    role: user.role,
    villages: Array.isArray(user.villages) ? [...user.villages] : [],
    scopeLabel: scopeLabelFor(user),
    jurisdiction: user.jurisdiction || {},
    reportsTo: user.reportsTo || '',
    reportsToName: user.reportsToName || '',
    reportsToRole: user.reportsToRole || '',
    phone: user.phone || '',
    language: ACCOUNT_LANGUAGES.includes(user.language) ? user.language : 'en',
    isActive: user.isActive !== false,
    status,
    statusLabel,
    mustChangePassword: Boolean(user.mustChangePassword),
    openTaskCount: 0,
    lastLoginAt: user.lastLoginAt || null,
    createdAt: user.createdAt || null,
  };
}

module.exports = {
  ACCOUNT_LANGUAGES,
  SELF_SERVICE_FIELDS,
  ADMIN_ONLY_FIELDS,
  normalizePhone,
  validateAccountPatch,
  validatePasswordChange,
  scopeLabelFor,
  accountStatus,
  accountShape,
};
