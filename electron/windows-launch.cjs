function batchLauncherArgs(launcherPath) {
  return ["/d", "/c", "call", launcherPath];
}

module.exports = { batchLauncherArgs };
