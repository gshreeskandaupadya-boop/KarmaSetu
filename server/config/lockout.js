'use strict';

/**
 * Per-account sign-in lockout rule (approved): 5 consecutive failed password
 * attempts lock the account for 15 minutes. An Administrator can unlock it
 * early. Kept in configuration so the rule is not hard-coded in controllers.
 */
const LOCKOUT = Object.freeze({
  maxFailedLogins: 5,
  lockMinutes: 15,
});

/** True while the account's lock timestamp lies in the future. */
function isLocked(user, now = new Date()) {
  return Boolean(user?.lockedUntil) && new Date(user.lockedUntil).getTime() > now.getTime();
}

module.exports = { LOCKOUT, isLocked };
