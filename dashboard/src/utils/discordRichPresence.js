const GAME_PRESENCE_TITLES = {
  astray: "Astray 3D",
  hextris: "Hextris",
  chess: "Chess",
  2048: "2048",
};

export function formatRichPresenceGameTitle(activeGame) {
  if (!activeGame) return null;
  return GAME_PRESENCE_TITLES[activeGame.id] || activeGame.title || "Fallen Angel Arcade";
}

export async function updateArcadeRichPresence(
  discordSdk,
  { activeGame = null, participantsCount = 1, sessionStart = Date.now() } = {}
) {
  if (!discordSdk?.commands?.setActivity) {
    return false;
  }

  const safeCount = Math.max(1, Number(participantsCount) || 1);
  const gameTitle = formatRichPresenceGameTitle(activeGame);
  const startSeconds = Math.floor((Number(sessionStart) || Date.now()) / 1000);

  try {
    await discordSdk.commands.setActivity({
      activity: {
        details: gameTitle ? `Playing ${gameTitle}` : "Browsing Fallen Angel Arcade",
        state:
          safeCount > 1
            ? "Playing with Friends in Voice"
            : "Waiting for Challengers — Join In!",
        timestamps: {
          start: startSeconds,
        },
        party: {
          id: discordSdk.instanceId || "arcade-lobby",
          size: [safeCount, 8],
        },
      },
    });
    return true;
  } catch {
    return false;
  }
}
