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
    category: "3D WEBGL",
    subtitle: "Three.js + Box2D",
    description:
      "Roll a steel sphere through procedurally generated 3D brick mazes with real Box2D physics and dynamic lighting.",
    controls: "Arrow Keys / WASD / On-Screen D-Pad",
    tone: "blue",
    Icon: Box,
    iframeSrc: "/games/astray/index.html",
  },
  {
    id: "hextris",
    title: "Hextris",
    category: "2D ARCADE",
    subtitle: "60fps Canvas",
    description:
      "Fast-paced hexagonal puzzle action. Rotate the hexagon to match 3+ falling colored blocks before they stack past the rim.",
    controls: "Left / Right Arrows or Tap Sides",
    tone: "gold",
    Icon: Hexagon,
    iframeSrc: "/games/hextris/index.html",
  },
  {
    id: "chess",
    title: "Open-Source Chess",
    category: "STRATEGY",
    subtitle: "chess.js Engine",
    description:
      "Full-featured tactical chessboard with legal move hints, pawn promotion, move history, 2-Player Pass & Play, or vs AI.",
    controls: "Drag & Drop or Click Pieces",
    tone: "blue",
    Icon: Crown,
    iframeSrc: null,
  },
  {
    id: "2048",
    title: "2048",
    category: "PUZZLE",
    subtitle: "Official MIT",
    description:
      "Slide numbered tiles across the 4×4 grid to combine matching powers of two and reach the legendary 2048 tile.",
    controls: "Arrow Keys / WASD / Swipe",
    tone: "gold",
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
  const [currentUser, setCurrentUser] = useState(null);
  const [participants, setParticipants] = useState([]);
  const sdkRef = useRef(null);
  const iframeRef = useRef(null);
  const cardRefs = useRef([]);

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
        console.warn("Discord Activity fallback to Browser Arcade Mode:", err?.message || err);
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

  const handleCardMove = (e, idx) => {
    const el = cardRefs.current[idx];
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / Math.max(rect.width, 1);
    const py = (e.clientY - rect.top) / Math.max(rect.height, 1);
    el.style.setProperty("--glare-x", `${(px * 100).toFixed(1)}%`);
    el.style.setProperty("--glare-y", `${(py * 100).toFixed(1)}%`);
    el.style.setProperty("--rx", `${((0.5 - py) * 7).toFixed(2)}deg`);
    el.style.setProperty("--ry", `${((px - 0.5) * 7).toFixed(2)}deg`);
  };

  const handleCardLeave = (idx) => {
    const el = cardRefs.current[idx];
    if (!el) return;
    el.style.setProperty("--rx", "0deg");
    el.style.setProperty("--ry", "0deg");
  };

  const statusPillText =
    sdkMode === "discord"
      ? "Live in Voice"
      : sdkMode === "connecting"
        ? "Syncing Voice..."
        : "Browser Mode";

  return (
    <div className="fa-arcade-root">
      <header className={`fa-arcade-topbar ${activeGame ? "is-in-game" : ""}`}>
        <div className="fa-arcade-brand">
          {activeGame && (
            <button
              type="button"
              className="fa-back-lobby-btn btn-3d"
              onClick={handleBackToLobby}
            >
              <ArrowLeft size={15} strokeWidth={2.2} />
              <span>Back to Lobby</span>
            </button>
          )}
          <div className="fa-arcade-logo" aria-hidden="true">
            <img src="/assets/fallenangel-wings.webp" alt="" />
          </div>
          <div className="fa-arcade-title-wrap">
            <span className="fa-arcade-title">
              {activeGame ? activeGame.title : "Fallen Angel Arcade"}
            </span>
            <span className="fa-arcade-sub">
              {activeGame ? `${activeGame.category} · ${activeGame.subtitle}` : "Voice Activity Lobby"}
            </span>
          </div>
        </div>

        <div className="fa-arcade-right">
          {activeGame?.iframeSrc && (
            <button
              type="button"
              className="fa-arcade-action-pill"
              onClick={() => setIframeReloadKey((k) => k + 1)}
              title={`Restart ${activeGame.title}`}
            >
              <RotateCcw size={14} strokeWidth={2.2} />
              <span>Restart</span>
            </button>
          )}

          {/* Rich Presence Live Status Pill */}
          <div
            className={`fa-presence-pill ${
              sdkMode === "discord"
                ? "is-live"
                : sdkMode === "connecting"
                  ? "is-syncing"
                  : "is-browser"
            }`}
          >
            <span className="fa-presence-dot" aria-hidden="true" />
            <span>{statusPillText}</span>
          </div>

          {/* Voice Participants Avatar Stack */}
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
              <Users size={12} strokeWidth={2.2} />
              <span>
                {sdkMode === "discord"
                  ? `${displayParticipants.length}`
                  : currentUser
                    ? currentUser.global_name || currentUser.username
                    : "Solo"}
              </span>
            </span>
          </div>

          {!inDiscord && onExitToHome && (
            <button
              type="button"
              className="fa-arcade-action-pill"
              onClick={onExitToHome}
              title="Back to Fallen Angel Dashboard"
            >
              <ArrowLeft size={14} strokeWidth={2.2} />
              <span>Dashboard</span>
            </button>
          )}
        </div>
      </header>

      <main className={`fa-arcade-stage ${activeGame ? "is-playing" : ""}`}>
        {!activeGame ? (
          <section className="fa-lobby-wrap sapphire-scroll" aria-label="Fallen Angel Arcade Lobby">
            <div className="fa-lobby-header">
              <div className="fa-lobby-intro">
                <span className="fa-lobby-kicker">VOICE ARCADE</span>
                <h1 className="fa-lobby-heading">Choose a game to play together</h1>
                <p className="fa-lobby-sub">
                  Pick from 3D WebGL, fast 2D arcade, tactical chess, or 2048. Nothing launches until
                  you click Play Game.
                </p>
              </div>

              <div className="fa-lobby-voice-panel">
                <div className="fa-lobby-voice-label">
                  <span className="fa-presence-dot" aria-hidden="true" />
                  <span>
                    {sdkMode === "discord"
                      ? `Live Voice (${displayParticipants.length})`
                      : "Session Players"}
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
              {GAMES.map((game, idx) => {
                const IconComponent = game.Icon;
                return (
                  <article
                    key={game.id}
                    ref={(el) => {
                      cardRefs.current[idx] = el;
                    }}
                    className={`fa-lobby-card tone-${game.tone}`}
                    onMouseMove={(e) => handleCardMove(e, idx)}
                    onMouseLeave={() => handleCardLeave(idx)}
                  >
                    <span className="fa-lobby-card-glare" aria-hidden="true" />
                    <div className="fa-lobby-card-top">
                      <div className={`fa-lobby-icon-badge tone-${game.tone}`} aria-hidden="true">
                        <IconComponent size={20} strokeWidth={2.2} />
                      </div>
                      <span className={`fa-arcade-cat-badge tone-${game.tone}`}>
                        {game.category}
                      </span>
                    </div>

                    <div className="fa-lobby-card-body">
                      <div className="fa-lobby-title-row">
                        <h2 className="fa-lobby-card-title">{game.title}</h2>
                        <span className="fa-lobby-subpill">{game.subtitle}</span>
                      </div>
                      <p className="fa-lobby-card-desc">{game.description}</p>
                    </div>

                    <div className="fa-lobby-card-meta">
                      <span className="fa-lobby-tech">{game.controls}</span>
                      <button
                        type="button"
                        className="fa-arcade-cta btn-3d"
                        onClick={() => handleLaunchGame(game.id)}
                      >
                        <Play size={14} strokeWidth={2.2} fill="currentColor" />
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
                    <Gamepad2 size={32} strokeWidth={2.2} style={{ color: "#3B82F6" }} />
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
