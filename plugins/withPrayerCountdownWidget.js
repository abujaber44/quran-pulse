// Adds the widget extension that draws the prayer countdown Live Activity (iOS only)
const { withInfoPlist, withXcodeProject } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const NAME = 'PrayerCountdownWidget';
const SOURCES = {
  'PrayerCountdownWidget.swift': 'plugins/countdown-widget/PrayerCountdownWidget.swift',
  'PrayerCountdownAttributes.swift': 'modules/prayer-countdown/ios/PrayerCountdownAttributes.swift',
};

const ASSETS = 'plugins/countdown-widget/Assets.xcassets';

const infoPlist = (version) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDisplayName</key><string>Prayer Countdown</string>
  <key>CFBundleExecutable</key><string>$(EXECUTABLE_NAME)</string>
  <key>CFBundleIdentifier</key><string>$(PRODUCT_BUNDLE_IDENTIFIER)</string>
  <key>CFBundleName</key><string>$(PRODUCT_NAME)</string>
  <key>CFBundlePackageType</key><string>XPC!</string>
  <key>CFBundleShortVersionString</key><string>${version}</string>
  <key>CFBundleVersion</key><string>$(CURRENT_PROJECT_VERSION)</string>
  <key>NSExtension</key>
  <dict>
    <key>NSExtensionPointIdentifier</key><string>com.apple.widgetkit-extension</string>
  </dict>
</dict>
</plist>
`;

module.exports = (config) => {
  config = withInfoPlist(config, (mod) => {
    mod.modResults.NSSupportsLiveActivities = true;
    return mod;
  });

  return withXcodeProject(config, (mod) => {
    const project = mod.modResults;
    const { projectRoot, platformProjectRoot } = mod.modRequest;
    const dir = path.join(platformProjectRoot, NAME);
    fs.mkdirSync(dir, { recursive: true });
    for (const [file, source] of Object.entries(SOURCES)) {
      fs.copyFileSync(path.join(projectRoot, source), path.join(dir, file));
    }
    fs.cpSync(path.join(projectRoot, ASSETS), path.join(dir, 'Assets.xcassets'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'Info.plist'), infoPlist(mod.version));

    if (project.pbxTargetByName(NAME)) return mod;

    // `xcode` only records the dependency of the app on the extension if these exist
    const objects = project.hash.project.objects;
    objects.PBXTargetDependency = objects.PBXTargetDependency || {};
    objects.PBXContainerItemProxy = objects.PBXContainerItemProxy || {};

    const bundleId = `${mod.ios.bundleIdentifier}.${NAME}`;
    const target = project.addTarget(NAME, 'app_extension', NAME, bundleId);
    project.addBuildPhase(Object.keys(SOURCES), 'PBXSourcesBuildPhase', 'Sources', target.uuid);
    project.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', target.uuid);

    project.addBuildPhase(['Assets.xcassets'], 'PBXResourcesBuildPhase', 'Resources', target.uuid);

    const group = project.addPbxGroup([...Object.keys(SOURCES), 'Assets.xcassets', 'Info.plist'], NAME, NAME);
    const mainGroup = project.getFirstProject().firstProject.mainGroup;
    project.addToPbxGroup(group.uuid, mainGroup);

    const configurations = project.pbxXCBuildConfigurationSection();
    const list = project.pbxXCConfigurationList()[target.pbxNativeTarget.buildConfigurationList];
    for (const { value } of list.buildConfigurations) {
      Object.assign(configurations[value].buildSettings, {
        PRODUCT_BUNDLE_IDENTIFIER: `"${bundleId}"`,
        INFOPLIST_FILE: `${NAME}/Info.plist`,
        IPHONEOS_DEPLOYMENT_TARGET: '16.4',
        SWIFT_VERSION: '5.0',
        TARGETED_DEVICE_FAMILY: '"1"',
        CURRENT_PROJECT_VERSION: mod.ios.buildNumber || '1',
        CODE_SIGN_STYLE: 'Automatic',
        ...(mod.ios.appleTeamId ? { DEVELOPMENT_TEAM: mod.ios.appleTeamId } : {}),
      });
    }
    return mod;
  });
};
