import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DiscordSDK } from "@discord/embedded-app-sdk";
import { ArrowLeft, Gamepad2, Play, Users } from "lucide-react";
import { isDiscordIframeContext } from "../utils/activityDetect";
import { updateArcadeRichPresence } from "../utils/discordRichPresence";
import { COVER_BY_ID } from "../components/arcade/GameCovers";
import "../styles/arcade.css";

const ChessGame = lazy(() => import("../components/arcade/ChessGame"));
const FallenAscensionGame = lazy(() => import("../components/arcade/FallenAscensionGame"));

const GAMES = [
  {
    id: "fallen-ascension",
    title: "Fallen Ascension 3D",
    genre: "3D Parkour",
    players: "1P / Voice",
    controls: ["WASD", "Space", "R"],
    tone: "gold",
    iframeSrc: null,
  },
  {
    id: "astray",
    title: "Astray 3D",
    genre: "3D WebGL",
    players: "1P",
    controls: ["WASD", "Arrows"],
    tone: "blue",
    iframeSrc: "/games/astray/index.html",
  },
  {
    id: "hextris",
    title: "Hextris",
    genre: "2D Arcade",
    players: "1P",
    controls: ["Arrows", "Mouse"],
    tone: "gold",
    iframeSrc: "/games/hextris/index.html",
  },
  {
    id: "chess",
    title: "Chess",
    genre: "Strategy",
    players: "1P / 2P",
    controls: ["Mouse"],
    tone: "blue",
    iframeSrc: null,
  },
  {
    id: "2048",
    title: "2048",
    genre: "Puzzle",
    players: "1P",
    controls: ["WASD", "Arrows"],
    tone: "gold",
    iframeSrc: "/games/2048/index.html",
  },
];

function getAvatarUrl(participant) {
  if (!participant?.id) return null;
  if (participant.avatar) {
    return `https://cdn.discordapp.com/avatars/${participant.id}/${participant.avatar}.png?size=64`;
  }
  try {
    const idx = Number((BigInt(participant.id) >> 22n) % 6n);
    return `https://cdn.discordapp.com/embed/avatars/${idx}.png`;
  } catch {
    return "https://cdn.discordapp.com/embed/avatars/0.png";
  }
}

function resolveClientIdFromContext() {
  const envClientId = import.meta.env?.VITE_DISCORD_CLIENT_ID;
  if (envClientId) return String(envClientId).trim();

  if (typeof window !== "undefined" && window.location.hostname.endsWith(".discordsays.com")) {
    const sub = window.location.hostname.split(".")[0];
    if (/^\d{17,20}$/.test(sub)) return sub;
  }
  return "";
}

async function fetchConfiguredClientId() {
  const local = resolveClientIdFromContext();
  if (local) return local;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch("/api/activity/config", {
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) return "";
    const data = await res.json();
    return typeof data?.clientId === "string" ? data.clientId.trim() : "";
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

export default function ActivityArcade() {
  // Strictly null on initial load — ZERO auto-start.
  const [activeGameId, setActiveGameId] = useState(null);
  const [selectedGameId, setSelectedGameId] = useState(GAMES[0].id);
  const [sessionStart, setSessionStart] = useState(() => Date.now());
  const [inDiscord] = useState(() => isDiscordIframeContext());
  const [sdkMode, setSdkMode] = useState(() =>
    isDiscordIframeContext() ? "connecting" : "browser"
  );
  const [currentUser, setCurrentUser] = useState(null);
  const [participants, setParticipants] = useState([]);
  const sdkRef = useRef(null);
  const iframeRef = useRef(null);
  const iframeEscCleanupRef = useRef(null);

  // Lock body/html to pure console viewport while /activity is mounted
  useEffect(() => {
    document.documentElement.classList.add("fa-console-lock");
    document.body.classList.add("fa-console-lock");
    return () => {
      document.documentElement.classList.remove("fa-console-lock");
      document.body.classList.remove("fa-console-lock");
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let unsubscribeParticipants = null;

    if (!inDiscord) {
      fetch("/api/session", { credentials: "include", cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!cancelled && data?.authenticated && data.user) {
            setCurrentUser(data.user);
            setParticipants([data.user]);
          }
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }

    async function initDiscordActivity() {
      try {
        const clientId = await fetchConfiguredClientId();
        if (cancelled) return;
        if (!clientId) {
          setSdkMode("browser");
          return;
        }

        const discordSdk = new DiscordSDK(clientId);
        sdkRef.current = discordSdk;

        await Promise.race([
          discordSdk.ready(),
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error("Discord SDK ready timeout")), 5500)
          ),
        ]);
        if (cancelled) return;

        let authCode = null;
        try {
          const authWithActivity = await discordSdk.commands.authorize({
            client_id: clientId,
            response_type: "code",
            state: "",
            prompt: "none",
            scope: ["identify", "guilds", "rpc.activities.write"],
          });
          authCode = authWithActivity?.code;
        } catch {
          const fallbackAuth = await discordSdk.commands.authorize({
            client_id: clientId,
            response_type: "code",
            state: "",
            prompt: "none",
            scope: ["identify", "guilds"],
          });
          authCode = fallbackAuth?.code;
        }
        if (cancelled) return;

        const tokenRes = await fetch("/api/token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code: authCode }),
        });

        if (!tokenRes.ok) {
          throw new Error(`Token exchange failed (${tokenRes.status})`);
        }

        const { access_token } = await tokenRes.json();
        if (!access_token) {
          throw new Error("Missing access_token from /api/token");
        }
        if (cancelled) return;

        const auth = await discordSdk.commands.authenticate({ access_token });
        if (cancelled) return;

        if (auth?.user) {
          setCurrentUser(auth.user);
        }

        const initial = await discordSdk.commands.getInstanceConnectedParticipants();
        if (!cancelled) {
          setParticipants(
            Array.isArray(initial?.participants) && initial.participants.length > 0
              ? initial.participants
              : auth?.user
                ? [auth.user]
                : []
          );
          setSessionStart(Date.now());
          setSdkMode("discord");
        }

        const onParticipantsUpdate = (payload) => {
          if (cancelled) return;
          if (Array.isArray(payload?.participants)) {
            setParticipants(payload.participants);
          }
        };

        await discordSdk.subscribe(
          "ACTIVITY_INSTANCE_PARTICIPANTS_UPDATE",
          onParticipantsUpdate
        );
        unsubscribeParticipants = () => {
          discordSdk
            .unsubscribe("ACTIVITY_INSTANCE_PARTICIPANTS_UPDATE", onParticipantsUpdate)
            .catch(() => {});
        };
      } catch (err) {
        console.warn("Discord Activity fallback to Local Console Mode:", err?.message || err);
        if (!cancelled) {
          setSdkMode("browser");
        }
      }
    }

    initDiscordActivity();

    return () => {
      cancelled = true;
      if (unsubscribeParticipants) unsubscribeParticipants();
      sdkRef.current = null;
    };
  }, [inDiscord]);

  const displayParticipants = useMemo(() => {
    if (participants.length > 0) return participants;
    if (currentUser) return [currentUser];
    return [{ id: "local", username: "Player 1", global_name: "Player 1", avatar: null }];
  }, [participants, currentUser]);

  const selectedGame = useMemo(
    () => GAMES.find((g) => g.id === selectedGameId) || GAMES[0],
    [selectedGameId]
  );

  const activeGame = useMemo(
    () => GAMES.find((g) => g.id === activeGameId) || null,
    [activeGameId]
  );

  useEffect(() => {
    if (sdkMode !== "discord" || !sdkRef.current) return;
    updateArcadeRichPresence(sdkRef.current, {
      activeGame,
      participantsCount: displayParticipants.length,
      sessionStart,
    });
  }, [sdkMode, activeGame, displayParticipants.length, sessionStart]);

  const handleLaunchGame = useCallback(
    (gameId = selectedGameId) => {
      setSelectedGameId(gameId);
      setSessionStart(Date.now());
      setActiveGameId(gameId);
    },
    [selectedGameId]
  );

  const handleExitToGrid = useCallback(() => {
    if (iframeEscCleanupRef.current) {
      iframeEscCleanupRef.current();
      iframeEscCleanupRef.current = null;
    }
    setSessionStart(Date.now());
    setActiveGameId(null);
  }, []);

  // Keyboard console controls: Arrow keys move grid selection, Enter launches, Esc exits to grid
  useEffect(() => {
    const onKeyDown = (e) => {
      if (activeGameId) {
        if (e.key === "Escape") {
          e.preventDefault();
          handleExitToGrid();
        }
        return;
      }

      if (e.key === "Enter") {
        const tag = document.activeElement?.tagName;
        if (tag !== "BUTTON") {
          e.preventDefault();
        }
        handleLaunchGame(selectedGameId);
        return;
      }

      const idx = GAMES.findIndex((g) => g.id === selectedGameId);
      if (idx === -1) return;

      if (e.key === "ArrowRight" || e.key === "ArrowDown") {
        e.preventDefault();
        const next = GAMES[(idx + 1) % GAMES.length];
        setSelectedGameId(next.id);
      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        const prev = GAMES[(idx - 1 + GAMES.length) % GAMES.length];
        setSelectedGameId(prev.id);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeGameId, selectedGameId, handleLaunchGame, handleExitToGrid]);

  useEffect(() => {
    return () => {
      if (iframeEscCleanupRef.current) {
        iframeEscCleanupRef.current();
        iframeEscCleanupRef.current = null;
      }
    };
  }, []);

  // Fullscreen 100dvh Host Viewport when a game is launched
  if (activeGame) {
    return (
      <div className="fa-console-host" role="application" aria-label={activeGame.title}>
        <button
          type="button"
          className="fa-exit-grid-pill"
          onClick={handleExitToGrid}
          title="Exit to Grid (Esc)"
        >
          <ArrowLeft size={14} strokeWidth={2.2} aria-hidden="true" />
          <span>Exit to Grid</span>
          <kbd className="fa-pill-kbd">ESC</kbd>
        </button>

        {activeGame.iframeSrc ? (
          <iframe
            key={activeGame.id}
            ref={iframeRef}
            src={activeGame.iframeSrc}
            title={activeGame.title}
            className="fa-console-iframe"
            allow="autoplay; fullscreen"
            onLoad={() => {
              if (iframeEscCleanupRef.current) {
                iframeEscCleanupRef.current();
                iframeEscCleanupRef.current = null;
              }
              try {
                const win = iframeRef.current?.contentWindow;
                if (win) {
                  win.focus();
                  const onFrameKeyDown = (ev) => {
                    if (ev.key === "Escape") {
                      ev.preventDefault();
                      handleExitToGrid();
                    }
                  };
                  win.addEventListener("keydown", onFrameKeyDown);
                  iframeEscCleanupRef.current = () => {
                    try {
                      win.removeEventListener("keydown", onFrameKeyDown);
                    } catch {
                      // ignore
                    }
                  };
                }
              } catch {
                // ignore focus/frame error
              }
            }}
          />
        ) : activeGame.id === "fallen-ascension" ? (
          <div className="fa-console-native-wrap">
            <Suspense
              fallback={
                <div className="fa-console-loading">
                  <Gamepad2 size={30} strokeWidth={2.2} />
                  <span>LOADING FALLEN ASCENSION 3D</span>
                </div>
              }
            >
              <FallenAscensionGame
                key="fallen-ascension"
                participants={displayParticipants}
                currentUser={currentUser}
              />
            </Suspense>
          </div>
        ) : (
          <div className="fa-console-native-wrap">
            <Suspense
              fallback={
                <div className="fa-console-loading">
                  <Gamepad2 size={30} strokeWidth={2.2} />
                  <span>LOADING CHESS</span>
                </div>
              }
            >
              <ChessGame key="chess" />
            </Suspense>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="fa-console-root">
      {/* Top Console Status Strip (h-12 px-5 bg-[#0D0F14] border-b border-white/[0.07]) */}
      <header className="fa-console-strip">
        <div className="fa-console-strip-left">
          <div className="fa-console-badge">
            <Gamepad2 size={14} strokeWidth={2.2} aria-hidden="true" />
            <span>FALLEN ANGEL ARCADE</span>
          </div>
          <span className="fa-console-ready-count">
            <span className="fa-ready-dot" aria-hidden="true" />
            {GAMES.length} GAMES READY
          </span>
        </div>

        <div className="fa-console-strip-right">
          <div
            className="fa-voice-avatars"
            title={displayParticipants
              .map((p) => p.nickname || p.global_name || p.username)
              .join(", ")}
          >
            <div className="fa-voice-stack">
              {displayParticipants.slice(0, 6).map((p) => {
                const name = p.nickname || p.global_name || p.username || "Player";
                const avatarUrl = p.id !== "local" ? getAvatarUrl(p) : null;
                return (
                  <div key={p.id || name} className="fa-voice-avatar" title={name}>
                    {avatarUrl ? (
                      <img src={avatarUrl} alt={name} />
                    ) : (
                      <span>{name.slice(0, 2).toUpperCase()}</span>
                    )}
                  </div>
                );
              })}
            </div>
            <span className="fa-voice-count">
              <Users size={12} strokeWidth={2.2} aria-hidden="true" />
              <span>{displayParticipants.length}</span>
            </span>
          </div>

          <div
            className={`fa-voice-status-pill ${
              sdkMode === "syncing" || sdkMode === "connecting" ? "is-syncing" : "is-connected"
            }`}
          >
            <span className="fa-voice-dot" aria-hidden="true" />
            <span>
              {sdkMode === "connecting" ? "CONNECTING VOICE" : "VOICE CONNECTED"}
            </span>
          </div>
        </div>
      </header>

      {/* Main Steam-Style Console Deck */}
      <main className="fa-console-deck">
        {/* Live Selected Console Launch Header */}
        <section
          className={`fa-launch-header tone-${selectedGame.tone}`}
          aria-live="polite"
          aria-label="Selected Game Launch Bar"
        >
          <div className="fa-launch-left">
            <div className="fa-launch-thumb" aria-hidden="true">
              {React.createElement(COVER_BY_ID[selectedGame.id])}
            </div>
            <div className="fa-launch-meta">
              <div className="fa-launch-tags">
                <span className={`fa-genre-tag tone-${selectedGame.tone}`}>
                  {selectedGame.genre}
                </span>
                <span className="fa-players-tag">{selectedGame.players}</span>
              </div>
              <h1 className="fa-launch-title">{selectedGame.title}</h1>
              <div className="fa-launch-controls">
                <span className="fa-controls-label">CONTROLS</span>
                <div className="fa-keycap-row">
                  {selectedGame.controls.map((ctrl) => (
                    <kbd key={ctrl} className="fa-keycap">
                      {ctrl}
                    </kbd>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="fa-launch-actions">
            <button
              type="button"
              className="fa-launch-btn btn-3d"
              onClick={() => handleLaunchGame(selectedGame.id)}
            >
              <Play size={14} strokeWidth={2.4} fill="currentColor" aria-hidden="true" />
              <span>LAUNCH GAME</span>
            </button>
            <span className="fa-enter-hint">
              Press <kbd>Enter</kbd> to launch
            </span>
          </div>
        </section>

        {/* Steam-Style Game Cover Capsule Grid */}
        <section className="fa-cover-grid" aria-label="Game Library Grid">
          {GAMES.map((game) => {
            const CoverArt = COVER_BY_ID[game.id];
            const isSelected = selectedGame.id === game.id;
            return (
              <button
                key={game.id}
                type="button"
                className={`fa-cover-tile tone-${game.tone} ${isSelected ? "is-selected" : ""}`}
                onMouseEnter={() => setSelectedGameId(game.id)}
                onFocus={() => setSelectedGameId(game.id)}
                onClick={() => setSelectedGameId(game.id)}
                onDoubleClick={() => handleLaunchGame(game.id)}
                aria-pressed={isSelected}
              >
                <div className="fa-cover-art">
                  <CoverArt />
                </div>

                <div className="fa-cover-top-badges">
                  <span className={`fa-genre-tag tone-${game.tone}`}>{game.genre}</span>
                  <span className="fa-players-tag">{game.players}</span>
                </div>

                <div className="fa-cover-scrim">
                  <span className="fa-cover-title">{game.title}</span>
                  <span className="fa-cover-controls">{game.controls.join(" / ")}</span>
                </div>
              </button>
            );
          })}
        </section>
      </main>
    </div>
  );
}
