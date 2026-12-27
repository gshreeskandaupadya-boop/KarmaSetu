const { fail } = require('../utils/response');
const { demoToolsEnabled, getDemoState, consumeFailNextUpload } = require('../services/demoState');

/** Demo routes do not exist in production or when DEMO_TOOLS=false. */
function demoGate(req, res, next) {
  if (!demoToolsEnabled()) return fail(res, 404, 'Not found');
  return next();
}

/** While the simulated network is offline, uploads and syncs fail the way a dropped connection does. */
async function offlineGate(req, res, next) {
  if (!demoToolsEnabled()) return next();
  try {
    const state = await getDemoState();
    if (state.offline) return fail(res, 503, 'Network lost');
    return next();
  } catch (error) {
    return next(error);
  }
}

/** Arms a one-shot upload failure for the online evidence form. */
async function failNextUploadGate(req, res, next) {
  if (!demoToolsEnabled()) return next();
  try {
    if (await consumeFailNextUpload()) return fail(res, 503, 'Network lost');
    return next();
  } catch (error) {
    return next(error);
  }
}

module.exports = { demoGate, offlineGate, failNextUploadGate };
