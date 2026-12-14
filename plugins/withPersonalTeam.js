const { withFinalizedMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

// A free Apple ID ("personal team") can't sign the time-sensitive notification
// entitlement, so drop it for builds that go straight to your own phone.
module.exports = (config) =>
  withFinalizedMod(config, [
    'ios',
    (mod) => {
      const { platformProjectRoot, projectName } = mod.modRequest;
      const file = path.join(platformProjectRoot, projectName, `${projectName}.entitlements`);
      const plist = fs.readFileSync(file, 'utf8').replace(/<dict>[\s\S]*<\/dict>/, '<dict/>');
      fs.writeFileSync(file, plist);
      return mod;
    },
  ]);
