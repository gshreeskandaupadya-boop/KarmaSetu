/** Persist explicit reporting links for integration fixtures before any request. */
async function linkReportingChain(links) {
  for (const [user, manager] of links) {
    user.reportsTo = manager?._id || null;
    user.reportsToName = manager?.name || '';
    user.reportsToRole = manager?.role || '';
    await user.save();
  }
}

module.exports = { linkReportingChain };
