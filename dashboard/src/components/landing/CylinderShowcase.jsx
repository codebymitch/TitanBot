import React, { useEffect, useRef } from "react";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Coins,
  LayoutGrid,
  MessageSquare,
  Music2,
  ShieldCheck,
  Sparkles,
  Ticket,
} from "lucide-react";
import { isAppReducedMotion } from "../../utils/webSettings";

const CYLINDER_CARDS = [
  {
    id: "moderation",
    index: "01",
    tag: "PROTECTION",
    accent: "blue",
    title: "Moderation & Auto-Mod",
    summary:
      "Stop spam, mass mentions, invite links, and raids automatically—with clean warning and case logs.",
    statLabel: "Protection",
    statValue: "24/7 Auto",
    Icon: ShieldCheck,
  },
  {
    id: "tickets",
    index: "02",
    tag: "SUPPORT",
    accent: "gold",
    title: "Tickets & Transcripts",
    summary:
      "Clean support panels with staff claiming, priority tags, and readable ticket transcripts saved automatically.",
    statLabel: "Archives",
    statValue: "Full HTML",
    Icon: Ticket,
  },
  {
    id: "music",
    index: "03",
    tag: "VOICE & MUSIC",
    accent: "blue",
    title: "Music & Voice Games",
    summary:
      "Smooth high-bitrate music playback, DJ role controls, Join-to-Create lounges, and built-in voice games.",
    statLabel: "Audio quality",
    statValue: "320 kbps",
    Icon: Music2,
  },
  {
    id: "economy",
    index: "04",
    tag: "PROGRESSION",
    accent: "gold",
    title: "Economy, Crime & Casino",
    summary:
      "Reward active members with XP level roles, custom server currency, stealth crimes, bail, and casino games.",
    statLabel: "Minigames",
    statValue: "Casino + XP",
    Icon: Coins,
  },
  {
    id: "setup",
    index: "05",
    tag: "1-CLICK SETUP",
    accent: "blue",
    title: "1-Click Server Setup",
    summary:
      "Auto-build organized categories, channel locks, live member counters, and Join-to-Create voice channels.",
    statLabel: "Setup time",
    statValue: "1-Click",
    Icon: LayoutGrid,
  },
  {
    id: "embeds",
    index: "06",
    tag: "CUSTOMIZATION",
    accent: "gold",
    title: "Custom Embeds & Roles",
    summary:
      "Design and publish server rules, guides, reaction role menus, and custom commands without leaving the web.",
    statLabel: "Commands",
    statValue: "99+",
    Icon: MessageSquare,
  },
];

export default function CylinderShowcase({ onDashboard, onAddToDiscord }) {
  const sectionRef = useRef(null);
  const stageRef = useRef(null);
  const ringRef = useRef(null);
  const cardRefs = useRef([]);

  // Pure ref-based physics & tilt state (ZERO React useState updates on drag/scroll/mousemove)
  const physicsRef = useRef({
    angle: 0,
    velocity: 0,
    dragging: false,
    startX: 0,
    lastX: 0,
    tiltX: 3.5,
    tiltY: 0,
    targetTiltX: 3.5,
    targetTiltY: 0,
    inView: false,
    hoveredCard: -1,
  });

  useEffect(() => {
    const section = sectionRef.current;
    const stage = stageRef.current;
    const ring = ringRef.current;
    if (!section || !stage || !ring) return;

    const count = CYLINDER_CARDS.length;
    const stepDeg = 360 / count;

    const isReduced = () => isAppReducedMotion();

    const getRadius = () => {
      const w = stage.clientWidth || window.innerWidth;
      if (w < 640) return 290;
      if (w < 1024) return 380;
      return 455;
    };

    const layoutCards = () => {
      const radius = getRadius();
      cardRefs.current.forEach((el, i) => {
        if (!el) return;
        const cardAngle = i * stepDeg;
        el.style.transform = `rotateY(${cardAngle}deg) translateZ(${radius}px)`;
      });
    };

    layoutCards();
    window.addEventListener("resize", layoutCards, { passive: true });

    const io = new IntersectionObserver(
      (entries) => {
        physicsRef.current.inView = Boolean(entries[0]?.isIntersecting);
      },
      { threshold: 0.05 }
    );
    io.observe(section);

    let rafId = null;
    let lastTime = performance.now();

    const tick = (now) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      const p = physicsRef.current;

      if (p.inView && !document.hidden) {
        if (!p.dragging) {
          if (Math.abs(p.velocity) > 0.02) {
            p.angle += p.velocity * dt * 60;
            p.velocity *= 0.93;
          } else if (!isReduced() && p.hoveredCard === -1) {
            p.angle -= 8.5 * dt;
          }
        }

        // Smooth 3D tilt interpolation without React re-renders
        p.tiltX += (p.targetTiltX - p.tiltX) * 0.12;
        p.tiltY += (p.targetTiltY - p.tiltY) * 0.12;

        ring.style.transform = `translate3d(0, 0, -140px) rotateX(${p.tiltX.toFixed(
          2
        )}deg) rotateY(${(p.angle + p.tiltY).toFixed(2)}deg)`;

        // Update front-facing depth opacity directly via DOM
        const radius = getRadius();
        cardRefs.current.forEach((el, i) => {
          if (!el) return;
          const worldDeg = ((i * stepDeg + p.angle + p.tiltY) % 360 + 360) % 360;
          const rad = (worldDeg * Math.PI) / 180;
          const depth = Math.cos(rad);
          const opacity = Math.max(0.24, Math.min(1, 0.44 + (depth + 1) * 0.34));
          el.style.opacity = opacity.toFixed(3);
          el.style.zIndex = String(Math.round((depth + 1) * 50));
          const cardRx = Number(el.dataset.rx || 0);
          const cardRy = Number(el.dataset.ry || 0);
          if (p.hoveredCard === i) {
            el.style.transform = `rotateY(${i * stepDeg}deg) translate3d(0, -4px, ${radius + 16}px) rotateX(${cardRx}deg) rotateY(${cardRy}deg) scale(1.02)`;
          } else {
            el.style.transform = `rotateY(${i * stepDeg}deg) translate3d(0, 0, ${radius}px)`;
          }
        });
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    const onPointerDown = (e) => {
      if (e.target.closest("button, a")) return;
      const p = physicsRef.current;
      p.dragging = true;
      p.startX = e.clientX;
      p.lastX = e.clientX;
      p.velocity = 0;
      stage.setPointerCapture?.(e.pointerId);
    };

    const onPointerMove = (e) => {
      const p = physicsRef.current;
      const rect = stage.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / Math.max(rect.width, 1) - 0.5;
      const ny = (e.clientY - rect.top) / Math.max(rect.height, 1) - 0.5;

      if (!isReduced()) {
        p.targetTiltX = 3.5 - ny * 4;
        p.targetTiltY = nx * 8;
      }

      if (p.dragging) {
        const dx = e.clientX - p.lastX;
        p.lastX = e.clientX;
        p.angle += dx * 0.34;
        p.velocity = dx * 0.22;
      }
    };

    const onPointerUp = (e) => {
      physicsRef.current.dragging = false;
      stage.releasePointerCapture?.(e.pointerId);
    };

    const onPointerLeave = () => {
      const p = physicsRef.current;
      p.dragging = false;
      p.hoveredCard = -1;
      p.targetTiltX = 3.5;
      p.targetTiltY = 0;
    };

    const onWheel = (e) => {
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) {
        e.preventDefault();
        physicsRef.current.velocity -= (e.deltaX || e.deltaY) * 0.03;
      }
    };

    stage.addEventListener("pointerdown", onPointerDown);
    stage.addEventListener("pointermove", onPointerMove, { passive: true });
    stage.addEventListener("pointerup", onPointerUp);
    stage.addEventListener("pointercancel", onPointerUp);
    stage.addEventListener("pointerleave", onPointerLeave);
    stage.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      io.disconnect();
      window.removeEventListener("resize", layoutCards);
      stage.removeEventListener("pointerdown", onPointerDown);
      stage.removeEventListener("pointermove", onPointerMove);
      stage.removeEventListener("pointerup", onPointerUp);
      stage.removeEventListener("pointercancel", onPointerUp);
      stage.removeEventListener("pointerleave", onPointerLeave);
      stage.removeEventListener("wheel", onWheel);
    };
  }, []);

  const rotateBy = (deg) => {
    physicsRef.current.velocity = deg * 0.14;
  };

  const handleCardMove = (e, idx) => {
    const el = cardRefs.current[idx];
    if (!el || isAppReducedMotion()) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / Math.max(rect.width, 1);
    const py = (e.clientY - rect.top) / Math.max(rect.height, 1);
    el.style.setProperty("--glare-x", `${(px * 100).toFixed(1)}%`);
    el.style.setProperty("--glare-y", `${(py * 100).toFixed(1)}%`);
    el.dataset.rx = ((0.5 - py) * 10).toFixed(2);
    el.dataset.ry = ((px - 0.5) * 10).toFixed(2);
  };

  const handleCardLeave = (idx) => {
    const el = cardRefs.current[idx];
    if (el) {
      el.dataset.rx = "0";
      el.dataset.ry = "0";
    }
    if (physicsRef.current.hoveredCard === idx) {
      physicsRef.current.hoveredCard = -1;
    }
  };

  return (
    <section
      ref={sectionRef}
      id="fa-about"
      className="fa-cylinder-section"
      aria-label="Fallen Angel Feature Showcase"
    >
      <div className="fa-cylinder-header">
        <p className="fa-section-eyebrow">EVERYTHING IN ONE BOT</p>
        <h2>
          One bot to run{" "}
          <span className="fa-muted-heading">your whole server.</span>
        </h2>
        <p className="fa-cylinder-lead">
          Drag or spin the showcase to explore moderation, support tickets, leveling, economy,
          custom embeds, and voice games—all configurable in seconds.
        </p>

        <div className="fa-cylinder-controls">
          <button
            type="button"
            className="fa-cyl-nav-btn"
            aria-label="Rotate carousel left"
            onClick={() => rotateBy(45)}
          >
            <ChevronLeft size={16} strokeWidth={2.2} />
          </button>
          <span className="fa-cyl-hint">DRAG TO ROTATE · 6 CORE FEATURES</span>
          <button
            type="button"
            className="fa-cyl-nav-btn"
            aria-label="Rotate carousel right"
            onClick={() => rotateBy(-45)}
          >
            <ChevronRight size={16} strokeWidth={2.2} />
          </button>
        </div>
      </div>

      {/* 3D Tilted Cylinder Card Carousel */}
      <div ref={stageRef} className="fa-cylinder-stage">
        <div ref={ringRef} className="fa-cylinder-ring">
          {CYLINDER_CARDS.map((card, idx) => {
            const Icon = card.Icon;
            return (
              <article
                key={card.id}
                ref={(el) => {
                  cardRefs.current[idx] = el;
                }}
                className={`fa-cyl-card fa-cyl-${card.accent}`}
                onMouseEnter={() => {
                  physicsRef.current.hoveredCard = idx;
                }}
                onMouseLeave={() => handleCardLeave(idx)}
                onMouseMove={(e) => handleCardMove(e, idx)}
              >
                <span className="fa-cyl-glare" aria-hidden="true" />
                <div className="fa-cyl-card-top">
                  <span className="fa-cyl-index">
                    {card.index} · {card.tag}
                  </span>
                  <span className={`fa-cyl-icon fa-cyl-icon-${card.accent}`}>
                    <Icon size={18} strokeWidth={2.2} />
                  </span>
                </div>

                <h3>{card.title}</h3>
                <p>{card.summary}</p>

                <div className="fa-cyl-card-foot">
                  <div>
                    <small>{card.statLabel}</small>
                    <strong>{card.statValue}</strong>
                  </div>
                  <button
                    type="button"
                    className="fa-cyl-open-btn sapphire-3d-btn btn-3d"
                    onClick={onDashboard}
                  >
                    <span>Configure</span>
                    <ArrowRight size={13} strokeWidth={2.2} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </div>

      {/* Clean Portal CTA */}
      <div id="fa-portal" className="fa-portal-section">
        <div className="fa-portal-card fa-portal-clean">
          <div className="fa-portal-badge">
            <Sparkles size={13} strokeWidth={2.2} aria-hidden="true" />
            <span>DISCORD LOGIN · INSTANT SERVER SYNC</span>
          </div>

          <h2>
            Ready to upgrade <span className="sapphire-gold-username">your community?</span>
          </h2>
          <p>
            Sign in with Discord to pick your server, set up channels in one click, customize rules and
            ticket panels, and watch updates go live immediately.
          </p>

          <div className="fa-portal-stats">
            <div>
              <small>SLASH COMMANDS</small>
              <strong>99+</strong>
            </div>
            <div>
              <small>SERVER SETUP</small>
              <strong>1-Click Auto</strong>
            </div>
            <div>
              <small>UPDATES</small>
              <strong>Live Sync</strong>
            </div>
          </div>

          <div className="fa-portal-actions">
            <button
              type="button"
              className="sapphire-blue-btn btn-3d sapphire-portal-cta"
              onClick={onDashboard}
            >
              <span>Open Dashboard</span>
              <ArrowRight size={16} strokeWidth={2.2} aria-hidden="true" />
            </button>

            <button
              type="button"
              className="btn-3d btn-3d-dark fa-hero-secondary"
              onClick={onAddToDiscord}
            >
              Add to Discord
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
