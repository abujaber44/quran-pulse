/**
 * The audio library has one lock screen player for the whole app. On Android,
 * every setActiveForLockScreen call rebuilds it: Samsung can then drop the card,
 * and with the phone locked the system refuses to restart the service. So a
 * player registers once and afterwards only updates its title.
 */
let owner: object | null = null;

/** Records who holds the lock screen. True when it has to be registered. */
export function claimLockScreen(player: object): boolean {
  const isNew = owner !== player;
  owner = player;
  return isNew;
}
