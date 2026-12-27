const Counter = require('../models/Counter');

/**
 * Human references used in the API contract:
 *   ISS-1000…  work issues        (shares the 'issue-code' counter with the review flow)
 *   GR-100…    grievances         ('grievance-code')
 *   CA-1000…   corrective actions ('corrective-action-code')
 * Counters are atomic, so codes never repeat.
 */
async function nextCode(prefix, counterName, base) {
  const seq = await Counter.next(counterName);
  return `${prefix}-${base + seq}`;
}

const issueReference = ({ grievance = false } = {}) => (grievance ? nextCode('GR', 'grievance-code', 100) : nextCode('ISS', 'issue-code', 1000));
const correctiveActionCode = () => nextCode('CA', 'corrective-action-code', 1000);

module.exports = { issueReference, correctiveActionCode };
