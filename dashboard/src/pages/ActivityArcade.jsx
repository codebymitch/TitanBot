import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { DiscordSDK } from "@discord/embedded-app-sdk";
import { ArrowLeft, Crown, Gamepad2, Grid3X3, Rocket, Swords, Users } from "lucide-react";
import { isDiscordIframeContext } from "../utils/activityDetect";
import "../styles/arcade.css";

const ShadowStrikerGame = lazy(() => import("../components/arcade/ShadowStrikerGame"));
const VoidDrift3DGame = lazy(() => import("../components/arcade/VoidDrift3DGame"));
const ChessGame = lazy(() => import("../components/arcade/ChessGame"));
const NeonTetrisGame = lazy(() => import("../components/arcade/NeonTetrisGame"));

const GAMES = [
  { id: "striker", label: "Shadow Striker", badge: "2D Duel", Icon: Swords },
  { id: "voiddrift", label: "Void Drift 3D", badge: "WebGL 3D", Icon: Rocket },
  { id: "chess", label: "Shadow Chess", badge: "Strategy", Icon: Crown },
  { id: "tetris", label: "Neon Tetris", badge: "Arcade", Icon: Grid3X3 },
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
  const [activeGame, setActiveGame] = useState("striker");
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

  useEffect(() => {
    let cancelled = false;
    let unsubscribeParticipants = null;

    if (!inDiscord) {
      // Browser Arcade Mode: ready immediately; optionally check existing dashboard session for display name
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

        // Guard against hanging forever if opened with ?frame_id=... outside Discord
        await Promise.race([
          discordSdk.ready(),
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error("Discord SDK ready timeout")), 5500)
          ),
        ]);
        if (cancelled) return;

        const { code } = await discordSdk.commands.authorize({
          client_id: clientId,
          response_type: "code",
          state: "",
          prompt: "none",
          scope: ["identify", "guilds"],
        });
        if (cancelled) return;

        const tokenRes = await fetch("/api/token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code }),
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

  return (
    <div className="fa-arcade-root">
      <header className="fa-arcade-topbar">
        <div className="fa-arcade-brand">
          <div className="fa-arcade-logo" aria-hidden="true">
            <img src="/assets/fallenangel-wings.webp" alt="" />
          </div>
          <div className="fa-arcade-title-wrap">
            <span className="fa-arcade-title">FALLEN ANGEL ARCADE</span>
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

        <nav className="fa-arcade-tabs" aria-label="Arcade Games">
          {GAMES.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              className={`fa-arcade-tab ${activeGame === id ? "active" : ""}`}
              onClick={() => setActiveGame(id)}
            >
              <Icon size={14} />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <div className="fa-arcade-right">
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
                ? `${displayParticipants.length} in call`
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
        <div className="fa-game-frame">
          <Suspense
            fallback={
              <div className="fa-game-overlay">
                <Gamepad2 size={32} color="#7888ff" />
                <div className="fa-overlay-kicker">LOADING ENGINE</div>
              </div>
            }
          >
            {activeGame === "striker" && <ShadowStrikerGame key="striker" />}
            {activeGame === "voiddrift" && <VoidDrift3DGame key="voiddrift" />}
            {activeGame === "chess" && <ChessGame key="chess" />}
            {activeGame === "tetris" && <NeonTetrisGame key="tetris" />}
          </Suspense>
        </div>
      </main>
    </div>
  );
}
