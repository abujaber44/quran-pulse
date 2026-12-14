const fs = require('fs');
const path = require('path');
const { IOSConfig, withDangerousMod, withXcodeProject } = require('expo/config-plugins');

// Each platform gets only its own athan file: Android plays the MP3, iOS needs
// a CAF of 30 seconds or less. The expo-notifications "sounds" option would
// copy both files into both apps.
const ANDROID_SOUND = 'athan_v2.mp3';
const IOS_SOUND = 'athan_ios.caf';

// The sound is named only from JavaScript, so tell the resource shrinker to keep it
const KEEP_XML = `<?xml version="1.0" encoding="utf-8"?>
<resources xmlns:tools="http://schemas.android.com/tools"
    tools:keep="@raw/athan_v2" />
`;

const source = (projectRoot, file) => path.join(projectRoot, 'assets', 'sounds', file);

const withAndroidSound = (config) =>
  withDangerousMod(config, [
    'android',
    (mod) => {
      const raw = path.join(mod.modRequest.platformProjectRoot, 'app/src/main/res/raw');
      fs.mkdirSync(raw, { recursive: true });
      fs.copyFileSync(source(mod.modRequest.projectRoot, ANDROID_SOUND), path.join(raw, ANDROID_SOUND));
      fs.writeFileSync(path.join(raw, 'keep.xml'), KEEP_XML);
      return mod;
    },
  ]);

const withIosSound = (config) =>
  withXcodeProject(config, (mod) => {
    const { projectRoot, platformProjectRoot, projectName } = mod.modRequest;
    // athan_test.wav is only for the diagnostics screen's test D
    for (const file of [IOS_SOUND, 'athan_test.wav']) {
      fs.copyFileSync(source(projectRoot, file), path.join(platformProjectRoot, projectName, file));
      mod.modResults = IOSConfig.XcodeUtils.addResourceFileToGroup({
        filepath: `${projectName}/${file}`,
        groupName: projectName,
        project: mod.modResults,
        isBuildFile: true,
      });
    }
    return mod;
  });

module.exports = (config) => withIosSound(withAndroidSound(config));
