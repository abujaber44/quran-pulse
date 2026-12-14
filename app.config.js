// Adds this machine's iOS signing settings (from .env, never committed) on top of app.json
module.exports = ({ config }) => {
  const { APPLE_TEAM_ID, IOS_PERSONAL_TEAM } = process.env;

  return {
    ...config,
    ios: { ...config.ios, ...(APPLE_TEAM_ID ? { appleTeamId: APPLE_TEAM_ID } : {}) },
    plugins: [...config.plugins, ...(IOS_PERSONAL_TEAM === '1' ? ['./plugins/withPersonalTeam'] : [])],
  };
};
