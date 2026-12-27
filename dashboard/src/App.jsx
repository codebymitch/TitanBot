import React, { useEffect, useState, useRef } from "react";
import "./intro-animation-fix.css";
import Lenis from "lenis";
import "lenis/dist/lenis.css";
import SmoothScroll from "./components/SmoothScroll";
import { apiRequest } from "./api";
import ServerSelector from "./components/ServerSelector";
import MemberPortal from "./components/MemberPortal";
import DashboardShell from "./components/DashboardShell";
import {
  ArrowRight, Check, ChevronLeft, ChevronRight, ShieldCheck,
  Users, Ticket, BarChart3, Settings, Activity, LogOut, Plus
} from "lucide-react";

export default function App() {
  const [screen, setScreen] = useState("loading");
  const [session, setSession] = useState(null);
  const [selectedServer, setSelectedServer] = useState(null);
  const [installingId, setInstallingId] = useState(null);
  const [refreshingGuilds, setRefreshingGuilds] = useState(false);

  async function fetchSessionAndRoute(desiredView = null, desiredGuildId = null) {
    try {
      const data = await apiRequest("/api/session");
      if (!data.authenticated) {
        if (desiredView && desiredView !== "landing") {
          window.location.href = "/auth/discord";
          return;
        }
        setSession(null);
        setScreen("landing");
        return;
      }

      setSession(data);
      const guilds = data.guilds || [];

      if (desiredGuildId) {
        const match = guilds.find((g) => g.id === desiredGuildId);
        if (match) {
          setSelectedServer(match);
          if (desiredView === "member" && match.installed) {
            setScreen("member");
            return;
          }
          if (match.canManage && match.installed) {
            setScreen("dashboard");
            return;
          }
          if (match.installed) {
            setScreen("member");
            return;
          }
        }
      }

      if (desiredView === "servers" || desiredView === "dashboard" || desiredView === "member") {
        setScreen("servers");
        return;
      }

      setScreen("landing");
    } catch (error) {
      console.error("Session restore error:", error);
      setScreen("landing");
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const view = params.get("view");
    const guildId = params.get("guild");
    const authenticated = params.get("authenticated");

    if (view || guildId || authenticated) {
      // Clean URL params after capturing intent
      window.history.replaceState({}, "", window.location.pathname);
      fetchSessionAndRoute(view || "servers", guildId);
    } else {
      setScreen("landing");
    }
  }, []);

  async function refreshGuilds() {
    try {
      setRefreshingGuilds(true);
      const res = await apiRequest("/api/guilds/refresh", { method: "POST" });
      if (res?.guilds) {
        setSession((prev) => (prev ? { ...prev, guilds: res.guilds } : prev));
      }
    } catch (err) {
      console.error("Guild refresh failed:", err);
    } finally {
      setRefreshingGuilds(false);
    }
  }

  async function installBot(server) {
    try {
      setInstallingId(server.id);
      const data = await apiRequest(`/api/guilds/${server.id}/invite`);
      if (data?.url) {
        // Discord OAuth2 install callback redirects directly back to /?view=dashboard&guild=<id>
        window.location.href = data.url;
        return;
      }
      setInstallingId(null);
    } catch (error) {
      console.error("Install error:", error);
      setInstallingId(null);
    }
  }

  function selectAdmin(server) {
    setSelectedServer(server);
    setScreen("dashboard");
  }

  function selectMember(server) {
    setSelectedServer(server);
    setScreen("member");
  }

  function logout() {
    window.location.href = "/auth/logout";
  }

  if (screen === "loading") {
    return (
      <div className="loading-screen">
        <div className="loading-logo">FALLENANGEL</div>
        <div className="loading-line" />
      </div>
    );
  }

  if (screen === "landing") {
    return (
      <>
        <SmoothScroll />
        <Landing
          onAddToDiscord={() => {
            window.location.href = "/auth/install?return_to=home";
          }}
          onDashboard={async () => {
            setScreen("loading");
            await fetchSessionAndRoute("servers");
          }}
        />
      </>
    );
  }

  if (screen === "servers") {
    return (
      <ServerSelector
        user={session?.user}
        guilds={session?.guilds || []}
        installingId={installingId}
        refreshing={refreshingGuilds}
        onRefresh={refreshGuilds}
        onBack={() => setScreen("landing")}
        onSelectAdmin={selectAdmin}
        onSelectMember={selectMember}
        onInstall={installBot}
        onLogout={logout}
      />
    );
  }

  if (screen === "member" && selectedServer) {
    return (
      <MemberPortal
        server={selectedServer}
        user={session?.user}
        onBackToServers={() => setScreen("servers")}
        onSwitchToAdmin={() => setScreen("dashboard")}
        onLogout={logout}
      />
    );
  }

  if (screen === "dashboard" && selectedServer) {
    return (
      <DashboardShell
        server={selectedServer}
        user={session?.user}
        onSwitchServer={() => setScreen("servers")}
        onSwitchToMember={() => setScreen("member")}
        onLogout={logout}
      />
    );
  }

  return null;
}


function Landing({ onDashboard, onAddToDiscord }) {
  const sectionRef = useRef(null);
  const [progress, setProgress] = useState(0);
  const [navVisible, setNavVisible] = useState(true);
  const [navAtTop, setNavAtTop] = useState(true);

  useEffect(() => {
    let previousY = window.scrollY;
    let frame = null;

    const updateScroll = () => {
      frame = null;

      if (!sectionRef.current) return;

      const rect = sectionRef.current.getBoundingClientRect();

      // The cinematic animation takes about 2.4 viewport heights.
      const distance = Math.max(window.innerHeight * 3.4, 1);

      const nextProgress = Math.max(
        0,
        Math.min(-rect.top / distance, 1)
      );

      setProgress(nextProgress);

    };

    const handleScroll = () => {
      const currentY = window.scrollY;

      setNavAtTop(currentY < 10);

      if (currentY < 10 || currentY < previousY) {
        setNavVisible(true);
      } else if (currentY > previousY) {
        setNavVisible(false);
      }

      previousY = currentY;

      if (frame === null) {
        frame = requestAnimationFrame(updateScroll);
      }
    };

    window.addEventListener("scroll", handleScroll, {
      passive: true,
    });

    window.addEventListener("resize", handleScroll);

    updateScroll();

    return () => {
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("resize", handleScroll);

      if (frame !== null) {
        cancelAnimationFrame(frame);
      }
    };
  }, []);

  // Progressively reveal the birds without scaling the image.
 const birdOpacity = 0.24 + progress * 0.50;
 const birdBrightness = 0.52 + progress * 0.24;

  // Fill the headline from bottom to top.
  const textFill = 100 - progress * 100;

  const clampProgress = (value) =>
  Math.min(1, Math.max(0, value));

  const taglineProgress = clampProgress(
  (progress - 0.48) / 0.14
  );

  const buttonProgress = clampProgress(
  (progress - 0.61) / 0.18
  );

  return (
    <main
      className="fa-home fa-cinematic-page"
        style={{
          "--bird-opacity": birdOpacity,
          "--bird-brightness": birdBrightness,
        }}
    > 
      {/* Tall scrolling section with a sticky cinematic viewport */}
      <section
        ref={sectionRef}
        className="fa-cinematic-scroll"
      >
        <div className="fa-cinematic-stage">
          {/* Animated bird background */}
          <img
            className="fa-cinematic-birds"
            src="/assets/raven-flight.gif"
            alt=""
            aria-hidden="true"
            loading="eager"
            fetchPriority="high"
          />

          <div
            className="fa-cinematic-overlay"
            style={{
              opacity: 0.68 - progress * 0.16,
            }}
            aria-hidden="true"
          />

          {/* Navigation */}
          <header
            className={[
              "fa-nav",
              navVisible ? "fa-nav-visible" : "fa-nav-hidden",
              navAtTop ? "fa-nav-top" : "fa-nav-scrolled",
            ].join(" ")}
          >
            <a
              className="fa-brand"
              href="/"
              aria-label="FallenAngel home"
            >
              <img
                src="/assets/fallenangel-wings.png"
                alt=""
                className="fa-brand-icon"
              />
              <span>FALLENANGEL</span>
            </a>

            <button
              className="fa-nav-dashboard"
              onClick={onDashboard}
            >
              Dashboard <span aria-hidden="true">↗</span>
            </button>
          </header>

          {/* Cinematic headline */}
          <div className="fa-cinematic-content">

            <p className="fa-cinematic-kicker">
              YOUR COMMUNITY. YOUR RULES.
            </p>

            <div className="fa-cinematic-title">
              <h1 className="fa-cinematic-title-outline">
                Control the
                <br />
                <span>chaos.</span>
              </h1>

              <h1
                className="fa-cinematic-title-fill"
                aria-hidden="true"
                style={{
                  clipPath: `inset(${textFill}% 0 0 0)`,
                }}
              >
                Control the
                <br />
                <span>chaos.</span>
              </h1>
            </div>

            {/* Reveal supporting text later in the sequence */}
            <div
              className="fa-cinematic-tagline"
              aria-hidden={taglineProgress < 0.98}
              style={{
                opacity: taglineProgress,
                transform: `translate3d(0, ${(1 - taglineProgress) * 26}px, 0)`,
              }}
            >
              <p>
                One place to shape your server.
                <br />
                Built for the communities that matter.
              </p>
            </div>

            {/* The button rises into view as the headline fills */}
            <div
              className="fa-cinematic-cta"
              aria-hidden={buttonProgress < 0.98}
              style={{
                opacity: buttonProgress,
                transform: `translate3d(0, ${(1 - buttonProgress) * 64}px, 0)`,
                pointerEvents: buttonProgress > 0.98 ? "auto" : "none",
              }}
            >
              <button
                className="fa-hero-button"
                onClick={onAddToDiscord}
                tabIndex={buttonProgress > 0.98 ? 0 : -1}
              >
                Add to Discord
                <span aria-hidden="true">→</span>
              </button>
            </div>  
          </div>

          {/* Scroll cue */}
          <a
            className="fa-cinematic-scroll-cue"
            href="#fa-about"
            aria-label="Scroll to learn about FallenAngel"
          >
            <span>SCROLL TO EXPLORE</span>
            <span className="fa-cinematic-arrow" aria-hidden="true">
              ↓
            </span>
          </a>

          <div className="fa-cinematic-counter" aria-hidden="true">
            <span>01</span>
            <span className="fa-counter-line">
              <span
                style={{
                  transform: `scaleX(${progress})`,
                }}
              />
            </span>
            <span>03</span>
          </div>
        </div>
      </section>

      {/* Page content after the cinematic lock releases */}
      <section className="fa-cinematic-info" id="fa-about">
        <div className="fa-cinematic-info-inner">
          <div className="fa-cinematic-info-heading">
            <p className="fa-cinematic-label">
              MORE CONTROL. LESS CHAOS.
            </p>

            <h2>
              Make room for
              <br />
              <span>your community.</span>
            </h2>

            <p className="fa-cinematic-info-description">
              The tools your Discord server needs, brought together
              in one place. Spend less time handling the noise and
              more time building a community people want to be part of.
            </p>
          </div>

          <div className="fa-cinematic-features">
            <article className="fa-cinematic-feature">
              <span>01 / PROTECTION</span>
              <div className="fa-feature-symbol" aria-hidden="true">
                ◇
              </div>
              <h3>Keep order.</h3>
              <p>
                Moderation tools to help your team handle disruptive
                behavior and protect your community.
              </p>
            </article>

            <article className="fa-cinematic-feature">
              <span>02 / COMMUNITY</span>
              <div className="fa-feature-symbol" aria-hidden="true">
                ↗
              </div>
              <h3>Build connection.</h3>
              <p>
                Welcome messages, leveling, birthdays, and engagement
                features to help your community feel alive.
              </p>
            </article>

            <article className="fa-cinematic-feature">
              <span>03 / MANAGEMENT</span>
              <div className="fa-feature-symbol" aria-hidden="true">
                ⌘
              </div>
              <h3>Stay in control.</h3>
              <p>
                Tickets, giveaways, server tools, and configuration
                in one practical toolkit.
              </p>
            </article>
          </div>
        </div>
      </section>

      {/* Final call to action */}
      <section className="fa-cinematic-ending">
        <div className="fa-cinematic-ending-inner">
          <p className="fa-cinematic-label">
            YOUR SERVER. YOUR RULES.
          </p>

          <h2>
            Ready to take
            <br />
            <span>control?</span>
          </h2>

          <button
            className="fa-hero-button"
            onClick={onAddToDiscord}
          >
            Add FallenAngel
            <span aria-hidden="true">→</span>
          </button>
        </div>
      </section>

      <footer className="fa-home-footer">
        <span>FALLENANGEL · DISCORD MANAGEMENT</span>
        <span className="fa-status">
          <span />
          SYSTEM ONLINE
        </span>
      </footer>
    </main>
  );
}


