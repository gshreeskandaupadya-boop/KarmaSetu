const DemoState = require('../models/DemoState');

const MAX_ADVANCE_HOURS = 720;
const DEFAULTS = { offline: false, offsetHours: 0, failNextUpload: false };

/** Demo tools are on unless production is configured or they are switched off explicitly. */
function demoToolsEnabled(env = process.env) {
  return env.NODE_ENV !== 'production' && String(env.DEMO_TOOLS || '').toLowerCase() !== 'false';
}

/** Validates the hours sent to advance-time: a whole number from 1 to 720 (30 days). */
function parseAdvanceHours(value) {
  const hours = typeof value === 'number' ? value : (typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : NaN);
  if (!Number.isInteger(hours) || hours < 1 || hours > MAX_ADVANCE_HOURS) {
    return { ok: false, message: `Hours must be a whole number from 1 to ${MAX_ADVANCE_HOURS}` };
  }
  return { ok: true, hours };
}

/** Reads the switches without writing; missing singleton means the defaults. */
async function getDemoState() {
  const row = await DemoState.findOne({ key: 'global' }).lean();
  return { ...DEFAULTS, ...(row || {}) };
}

async function setDemoState(patch, actorId = null) {
  const row = await DemoState.findOneAndUpdate(
    { key: 'global' },
    { $set: { ...patch, updatedBy: actorId } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();
  return { ...DEFAULTS, ...row };
}

/** The simulated "now": real time plus the advance-time offset. */
async function clockNow(base = new Date()) {
  if (!demoToolsEnabled()) return base;
  const state = await getDemoState();
  return new Date(base.getTime() + (state.offsetHours || 0) * 3600 * 1000);
}

/** Atomically clears the one-shot upload failure. Returns true only for the call that consumed it. */
async function consumeFailNextUpload() {
  const row = await DemoState.findOneAndUpdate({ key: 'global', failNextUpload: true }, { $set: { failNextUpload: false } }).lean();
  return Boolean(row);
}

module.exports = { demoToolsEnabled, parseAdvanceHours, getDemoState, setDemoState, clockNow, consumeFailNextUpload, MAX_ADVANCE_HOURS, DEFAULTS };
