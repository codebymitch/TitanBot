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

const CYLINDER_CARDS = [
  {
    id: "moderation",
    index: "01",
    tag: "PROTECTION",
    accent: "blue",
    title: "Moderation & Auto-Mod",
    summary:
      "Anti-spam, mention throttling, raid containment, case tracking, and instant moderation actions.",
    statLabel: "Filter latency",
    statValue: "14ms",
    Icon: ShieldCheck,
  },
  {
    id: "tickets",
    index: "02",
    tag: "SUPPORT",
    accent: "gold",
    title: "Tickets & Transcripts",
    summary:
      "Thread-safe ticket lifecycles with priority queues, staff claiming, and permanent HTML & text archives.",
    statLabel: "Retention",
    statValue: "100%",
    Icon: Ticket,
  },
  {
    id: "music",
    index: "03",
    tag: "AUDIO ENGINE",
    accent: "blue",
    title: "Lavalink v4 Music",
    summary:
      "Lossless multi-node playback, resilient voice-state recovery, DJ role enforcement, and queue persistence.",
    statLabel: "Bitrate",
    statValue: "320k",
    Icon: Music2,
  },
  {
    id: "economy",
    index: "04",
    tag: "PROGRESSION",
    accent: "gold",
    title: "Economy, Crime & Casino",
    summary:
      "PostgreSQL guild-isolated ledgers, XP tier roles, stealth crimes with bail, and interactive casino games.",
    statLabel: "Isolation",
    statValue: "Neon PG",
    Icon: Coins,
  },
  {
    id: "setup",
    index: "05",
    tag: "ARCHITECTURE",
    accent: "blue",
    title: "1-Click Server Setup",
    summary:
      "Provision clean categories, locked activity channels, server stat counters, and Join-to-Create voice lounges.",
    statLabel: "Setup sync",
    statValue: "1-Click",
    Icon: LayoutGrid,
  },
  {
    id: "embeds",
    index: "06",
    tag: "AUTOMATION",
    accent: "gold",
    title: "Custom Embeds & Roles",
    summary:
      "Live Discord embed templates for rules and guides, self-assignable role menus, and custom prefix commands.",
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

  // Pure ref-based physics & tilt state (ZERO React useState updates on drag/scroll/mousemove!)
  const physicsRef = useRef({
    angle: 0,
    velocity: 0,
    dragging: false,
    startX: 0,
    lastX: 0,
    tiltX: 7,
    tiltY: 0,
    targetTiltX: 7,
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

    const isReduced = () =>
      document.documentElement.getAttribute("data-motion") === "reduced" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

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
        p.tiltX += (p.targetTiltX - p.tiltX) * 0.1;
        p.tiltY += (p.targetTiltY - p.tiltY) * 0.1;

        ring.style.transform = `translate3d(0, 0, -140px) rotateX(${p.tiltX.toFixed(
          2
        )}deg) rotateY(${(p.angle + p.tiltY).toFixed(2)}deg)`;

        // Update front-facing depth opacity directly via DOM
        const radius = getRadius();
        cardRefs.current.forEach((el, i) => {
          if (!el) return;
          const worldDeg = ((i * stepDeg + p.angle + p.tiltY) % 360 + 360) % 360;
          const rad = (worldDeg * Math.PI) / 180;
          const depth = Math.cos(rad); // 1 = front, -1 = back
          const opacity = Math.max(0.22, Math.min(1, 0.42 + (depth + 1) * 0.34));
          el.style.opacity = opacity.toFixed(3);
          el.style.zIndex = String(Math.round((depth + 1) * 50));
          // Keep card tilt target available without touching layout
          if (p.hoveredCard === i) {
            el.style.transform = `rotateY(${i * stepDeg}deg) translateZ(${radius + 18}px)`;
          } else {
            el.style.transform = `rotateY(${i * stepDeg}deg) translateZ(${radius}px)`;
          }
        });
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    // Drag & wheel momentum handlers directly on stage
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
        p.targetTiltX = 7 - ny * 7;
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
      p.targetTiltX = 7;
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
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * 100;
    const py = ((e.clientY - rect.top) / Math.max(rect.height, 1)) * 100;
    el.style.setProperty("--glare-x", `${px.toFixed(1)}%`);
    el.style.setProperty("--glare-y", `${py.toFixed(1)}%`);
  };

  return (
    <section
      ref={sectionRef}
      id="fa-about"
      className="fa-cylinder-section"
      aria-label="FallenAngel 3D Capabilities Carousel"
    >
      <div className="fa-cylinder-header">
        <p className="fa-section-eyebrow">SYSTEM ARCHITECTURE</p>
        <h2>
          Engineered for scale.{" "}
          <span className="fa-muted-heading">Built for calm control.</span>
        </h2>
        <p className="fa-cylinder-lead">
          Drag or spin the 3D showcase to inspect Fallen Angel&apos;s modular Discord.js v14 core backed by
          Neon Serverless PostgreSQL and Discord REST sync.
        </p>

        <div className="fa-cylinder-controls">
          <button
            type="button"
            className="fa-cyl-nav-btn"
            aria-label="Rotate carousel left"
            onClick={() => rotateBy(45)}
          >
            <ChevronLeft size={16} />
          </button>
          <span className="fa-cyl-hint">DRAG TO ROTATE · 6 CORE MODULES</span>
          <button
            type="button"
            className="fa-cyl-nav-btn"
            aria-label="Rotate carousel right"
            onClick={() => rotateBy(-45)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>

      {/* 3D Tilted Cylinder Card Carousel (perspective: 1400px, pure CSS 3D + rAF refs) */}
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
                onMouseLeave={() => {
                  if (physicsRef.current.hoveredCard === idx) {
                    physicsRef.current.hoveredCard = -1;
                  }
                }}
                onMouseMove={(e) => handleCardMove(e, idx)}
              >
                <span className="fa-cyl-glare" aria-hidden="true" />
                <div className="fa-cyl-card-top">
                  <span className="fa-cyl-index">
                    {card.index} · {card.tag}
                  </span>
                  <span className={`fa-cyl-icon fa-cyl-icon-${card.accent}`}>
                    <Icon size={18} />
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
                    className="fa-cyl-open-btn"
                    onClick={onDashboard}
                  >
                    Configure <ArrowRight size={13} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </div>

      {/* Clean Portal CTA (no old picture wrapper!) */}
      <div id="fa-portal" className="fa-portal-section">
        <div className="fa-portal-card fa-portal-clean">
          <div className="fa-portal-badge">
            <Sparkles size={13} aria-hidden="true" />
            <span>DISCORD OAUTH2 · INSTANT NEON POSTGRES SYNC</span>
          </div>

          <h2>
            Step inside the <span className="sapphire-gold-username">control plane.</span>
          </h2>
          <p>
            Authenticate with Discord to view every guild you manage, configure Auto-Mod, custom embeds,
            and progression roles in real time, and deploy Fallen Angel in one click.
          </p>

          <div className="fa-portal-stats">
            <div>
              <small>SLASH COMMANDS</small>
              <strong>99+</strong>
            </div>
            <div>
              <small>DATABASE</small>
              <strong>Neon PostgreSQL</strong>
            </div>
            <div>
              <small>SYNC LATENCY</small>
              <strong>Instant REST</strong>
            </div>
          </div>

          <div className="fa-portal-actions">
            <button
              type="button"
              className="sapphire-blue-btn sapphire-portal-cta"
              onClick={onDashboard}
            >
              <span>Open Dashboard</span>
              <ArrowRight size={16} aria-hidden="true" />
            </button>

            <button
              type="button"
              className="fa-btn fa-hero-secondary"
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
