const { withAndroidStyles } = require('expo/config-plugins');

// The app is dark everywhere, so the window behind it is too. Without this the
// light system window shows white while a screen is loading, and under the
// transparent Android navigation bar.
const WINDOW_BACKGROUND = '#17384d';

module.exports = (config) =>
  withAndroidStyles(config, (cfg) => {
    const styles = cfg.modResults.resources.style || [];
    const appTheme = styles.find((s) => s.$.name === 'AppTheme');
    if (appTheme) {
      appTheme.item = (appTheme.item || []).filter((i) => i.$.name !== 'android:windowBackground');
      appTheme.item.push({ $: { name: 'android:windowBackground' }, _: WINDOW_BACKGROUND });
    }
    return cfg;
  });
