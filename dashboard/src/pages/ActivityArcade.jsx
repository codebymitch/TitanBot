import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { DiscordSDK } from "@discord/embedded-app-sdk";
import {
  ArrowLeft,
  Box,
  Crown,
  Gamepad2,
  Grid2X2,
  Hexagon,
  Play,
  RotateCcw,
  Users,
} from "lucide-react";
import { isDiscordIframeContext } from "../utils/activityDetect";
import { updateArcadeRichPresence } from "../utils/discordRichPresence";
import "../styles/arcade.css";

const ChessGame = lazy(() => import("../components/arcade/ChessGame"));

const GAMES = [
  {
    id: "astray",
    title: "Astray",
    emoji: "🧊",
    badge: "3D WebGL · Three.js + Box2D",
    tech: "Open-Source MIT · Local 3D Engine",
    description:
      "Roll a steel sphere through procedurally generated 3D brick mazes with real Box2D physics and dynamic lighting.",
    controls: "Arrow Keys / WASD / On-Screen D-Pad",
    accent: "astray",
    Icon: Box,
    iframeSrc: "/games/astray/index.html",
  },
  {
    id: "hextris",
    title: "Hextris",
    emoji: "🔷",
    badge: "2D Arcade · 60fps Canvas",
    tech: "Open-Source MIT · Hextris",
    description:
      "Fast-paced hexagonal puzzle action. Rotate the hexagon to match 3+ falling colored blocks before they stack past the rim.",
    controls: "Left / Right Arrows or Tap Sides",
    accent: "hextris",
    Icon: Hexagon,
    iframeSrc: "/games/hextris/index.html",
  },
  {
    id: "chess",
    title: "Open-Source Chess",
    emoji: "♟️",
    badge: "Strategy · chess.js",
    tech: "Open-Source · react-chessboard",
    description:
      "Full-featured tactical chessboard with legal move hints, pawn promotion, move history, 2-Player Pass & Play, or vs AI.",
    controls: "Drag & Drop or Click Pieces",
    accent: "chess",
    Icon: Crown,
    iframeSrc: null,
  },
  {
    id: "2048",
    title: "2048",
    emoji: "🔢",
    badge: "2D Puzzle · Official MIT",
    tech: "Open-Source MIT · Gabriele Cirulli",
    description:
      "Slide numbered tiles across the 4×4 grid to combine matching powers of two and reach the legendary 2048 tile.",
    controls: "Arrow Keys / WASD / Swipe",
    accent: "g2048",
    Icon: Grid2X2,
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

export default function ActivityArcade({ onExitToHome }) {
  // Strictly null on initial load — NEVER auto-start a game.
  const [activeGameId, setActiveGameId] = useState(null);
  const [sessionStart, setSessionStart] = useState(() => Date.now());
  const [iframeReloadKey, setIframeReloadKey] = useState(0);
  const [inDiscord] = useState(() => isDiscordIframeContext());
  const [sdkMode, setSdkMode] = useState(() =>
    isDiscordIframeContext() ? "connecting" : "browser"
  );
  const [statusNote, setStatusNote] = useState(() =>
    isDiscordIframeContext() ? "Syncing Discord Activity..." : "Browser Arcade Mode"
  );
  const [currentUser, setCurrentUser] = useState(null);
  const [participants, setParticipants] = useState([]);
  const sdkRef = useRef(null);
  const iframeRef = useRef(null);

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
          setStatusNote("Browser Arcade Mode (Client ID unavailable)");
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
          setStatusNote("Discord Activity Live");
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
        console.warn("Discord Activity fallback to Browser Arcade Mode:", err?.message || err);
        if (!cancelled) {
          setSdkMode("browser");
          setStatusNote("Browser Arcade Mode");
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

  const handleLaunchGame = (gameId) => {
    setIframeReloadKey(0);
    setSessionStart(Date.now());
    setActiveGameId(gameId);
  };

  const handleBackToLobby = () => {
    setSessionStart(Date.now());
    setActiveGameId(null);
  };

  return (
    <div className="fa-arcade-root">
      <header className="fa-arcade-topbar">
        <div className="fa-arcade-brand">
          {activeGame && (
            <button
              type="button"
              className="fa-back-lobby-btn"
              onClick={handleBackToLobby}
            >
              <ArrowLeft size={14} />
              <span>Back to Game Lobby</span>
            </button>
          )}
          <div className="fa-arcade-logo" aria-hidden="true">
            <img src="/assets/fallenangel-wings.webp" alt="" />
          </div>
          <div className="fa-arcade-title-wrap">
            <span className="fa-arcade-title">
              {activeGame ? `${activeGame.emoji} ${activeGame.title.toUpperCase()}` : "FALLEN ANGEL ARCADE"}
            </span>
            <span className="fa-arcade-sub">
              <span
                className={`fa-arcade-status-dot ${
                  sdkMode === "browser"
                    ? "browser"
                    : sdkMode === "connecting"
                      ? "connecting"
                      : ""
                }`}
              />
              {statusNote}
            </span>
          </div>
        </div>

        <div className="fa-arcade-right">
          {activeGame?.iframeSrc && (
            <button
              type="button"
              className="fa-pill-btn"
              onClick={() => setIframeReloadKey((k) => k + 1)}
              title={`Restart ${activeGame.title}`}
            >
              <RotateCcw size={13} />
              <span>Restart</span>
            </button>
          )}

          <div
            className="fa-participants-pill"
            title={displayParticipants
              .map((p) => p.nickname || p.global_name || p.username)
              .join(", ")}
          >
            <div className="fa-participant-stack">
              {displayParticipants.slice(0, 5).map((p) => {
                const name = p.nickname || p.global_name || p.username || "Player";
                const avatarUrl = p.id !== "local" ? getAvatarUrl(p) : null;
                return (
                  <div key={p.id || name} className="fa-participant-avatar" title={name}>
                    {avatarUrl ? (
                      <img src={avatarUrl} alt={name} />
                    ) : (
                      <span>{name.slice(0, 2).toUpperCase()}</span>
                    )}
                  </div>
                );
              })}
            </div>
            <span className="fa-participant-count">
              <Users size={11} style={{ display: "inline", verticalAlign: "-1px", marginRight: 4 }} />
              {sdkMode === "discord"
                ? `${displayParticipants.length} in voice`
                : currentUser
                  ? currentUser.global_name || currentUser.username
                  : "Solo / Local"}
            </span>
          </div>

          {!inDiscord && onExitToHome && (
            <button
              type="button"
              className="fa-arcade-exit-btn"
              onClick={onExitToHome}
              title="Back to FallenAngel Dashboard"
            >
              <ArrowLeft size={13} />
              <span>Dashboard</span>
            </button>
          )}
        </div>
      </header>

      <main className="fa-arcade-stage">
        {!activeGame ? (
          <section className="fa-lobby-wrap" aria-label="Fallen Angel Arcade Lobby">
            <div className="fa-lobby-header">
              <div className="fa-lobby-intro">
                <span className="fa-overlay-kicker">GAME SELECTION LOBBY</span>
                <h1 className="fa-lobby-heading">Choose Your Game</h1>
                <p className="fa-lobby-sub">
                  Select a 2D or 3D open-source game below to launch it inside Fallen Angel Arcade.
                </p>
              </div>

              <div className="fa-lobby-voice-panel">
                <div className="fa-lobby-voice-label">
                  <Users size={13} />
                  <span>
                    {sdkMode === "discord"
                      ? `Live Voice Channel (${displayParticipants.length})`
                      : "Active Players"}
                  </span>
                </div>
                <div className="fa-lobby-voice-list">
                  {displayParticipants.map((p) => {
                    const name = p.nickname || p.global_name || p.username || "Player";
                    const avatarUrl = p.id !== "local" ? getAvatarUrl(p) : null;
                    return (
                      <div key={p.id || name} className="fa-lobby-participant-chip">
                        <div className="fa-lobby-chip-avatar">
                          {avatarUrl ? (
                            <img src={avatarUrl} alt={name} />
                          ) : (
                            <span>{name.slice(0, 2).toUpperCase()}</span>
                          )}
                        </div>
                        <span className="fa-lobby-chip-name">{name}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="fa-lobby-grid">
              {GAMES.map((game) => {
                const IconComponent = game.Icon;
                return (
                  <article
                    key={game.id}
                    className={`fa-lobby-card fa-card-${game.accent}`}
                  >
                    <div className="fa-lobby-card-top">
                      <div className="fa-lobby-icon-badge" aria-hidden="true">
                        <IconComponent size={22} />
                      </div>
                      <span className="fa-game-badge">{game.badge}</span>
                    </div>

                    <div className="fa-lobby-card-body">
                      <h2 className="fa-lobby-card-title">
                        <span aria-hidden="true">{game.emoji}</span> {game.title}
                      </h2>
                      <p className="fa-lobby-card-desc">{game.description}</p>
                    </div>

                    <div className="fa-lobby-card-meta">
                      <span className="fa-lobby-tech">{game.controls}</span>
                      <button
                        type="button"
                        className="fa-arcade-cta fa-lobby-play-btn"
                        onClick={() => handleLaunchGame(game.id)}
                      >
                        <Play size={14} fill="currentColor" />
                        <span>Play Game</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        ) : (
          <div className="fa-game-frame">
            {activeGame.iframeSrc ? (
              <iframe
                key={`${activeGame.id}-${iframeReloadKey}`}
                ref={iframeRef}
                src={activeGame.iframeSrc}
                title={activeGame.title}
                className="fa-game-iframe"
                allow="autoplay; fullscreen"
                onLoad={() => {
                  try {
                    iframeRef.current?.contentWindow?.focus();
                  } catch {
                    // ignore focus error
                  }
                }}
              />
            ) : (
              <Suspense
                fallback={
                  <div className="fa-game-overlay">
                    <Gamepad2 size={32} color="#7888ff" />
                    <div className="fa-overlay-kicker">LOADING CHESS ENGINE</div>
                  </div>
                }
              >
                <ChessGame key="chess" />
              </Suspense>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
