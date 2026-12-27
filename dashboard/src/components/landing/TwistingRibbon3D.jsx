import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import {
  ArrowRight,
  Coins,
  Music2,
  ShieldCheck,
  Sparkles,
  Ticket,
} from "lucide-react";
import {
  AvatarGroup,
  LearnMoreLink,
  OdometerNumber,
  SmartTooltip,
  SpringCardStack,
  StarBurstButton,
  TiltCard,
  TooltipGroup,
  TrailingReveal,
} from "../motion/MotionPrimitives";

gsap.registerPlugin(ScrollTrigger);

const CAPABILITIES = [
  {
    id: "moderation",
    index: "01",
    tag: "PROTECTION",
    title: "Enterprise Moderation",
    summary:
      "Multi-vector anti-spam, mention throttling, raid containment, case numbers, and moderator audit logs.",
    statLabel: "Filter latency",
    statValue: "14ms",
    Icon: ShieldCheck,
  },
  {
    id: "tickets",
    index: "02",
    tag: "SUPPORT",
    title: "Ticket Transcripts",
    summary:
      "Thread-safe ticket lifecycles with priority queues, staff claiming, and permanent HTML & text archives.",
    statLabel: "Transcript retention",
    statValue: "100%",
    Icon: Ticket,
  },
  {
    id: "music",
    index: "03",
    tag: "AUDIO ENGINE",
    title: "Lavalink v4 Music",
    summary:
      "Lossless multi-node playback, resilient voice-state recovery, queue persistence, and instant track controls.",
    statLabel: "Stream bitrate",
    statValue: "320k",
    Icon: Music2,
  },
  {
    id: "economy",
    index: "04",
    tag: "PROGRESSION",
    title: "Economy & Leveling",
    summary:
      "PostgreSQL guild-isolated ledgers, XP progression curves, automatic level role sync, and item shops.",
    statLabel: "Guild isolation",
    statValue: "100%",
    Icon: Coins,
  },
];

const STACK_CARDS = [
  {
    id: "ev-1",
    badge: "MODERATION · CASE #408",
    time: "2s ago",
    title: "Mass-mention wave intercepted",
    body: "Auto-quarantined 3 coordinated accounts in #general without staff intervention.",
  },
  {
    id: "ev-2",
    badge: "TICKET · #1924",
    time: "14s ago",
    title: "Transcript archived to PostgreSQL",
    body: "Priority High ticket resolved by @moderator — full HTML archive generated.",
  },
  {
    id: "ev-3",
    badge: "LAVALINK V4 · NODE-01",
    time: "Live",
    title: "Voice cluster synced at 12ms",
    body: "Queue persisted cleanly across shard reconnect with zero audio drop.",
  },
];

const STAFF_AVATARS = [
  { id: "a1", initials: "FA", name: "FallenAngel Core", color: "#3641a8" },
  { id: "a2", initials: "MK", name: "Mod Lead", color: "#1f2433" },
  { id: "a3", initials: "SY", name: "Support Ops", color: "#252a3a" },
  { id: "a4", initials: "LV", name: "Lavalink Node", color: "#2b3248" },
];

export default function TwistingRibbon3D({ onDashboard, onAddToDiscord }) {
  const sectionRef = useRef(null);
  const canvasHostRef = useRef(null);
  const videoRef = useRef(null);
  const scrollProgressRef = useRef(0);

  const [webglFallback, setWebglFallback] = useState(false);
  const [starredIds, setStarredIds] = useState({ moderation: true });
  const [activeCapability, setActiveCapability] = useState("moderation");
  const [cssTwist, setCssTwist] = useState(0);

  // Scroll progress tracking for the 3D twisting ribbon
  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;

    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReduced) return;

    const st = ScrollTrigger.create({
      trigger: el,
      start: "top bottom",
      end: "bottom top",
      scrub: 0.35,
      onUpdate: (self) => {
        scrollProgressRef.current = self.progress;
        if (webglFallback) {
          setCssTwist(self.progress);
        }
      },
    });

    return () => st.kill();
  }, [webglFallback]);

  // Three.js WebGL 3D Twisting Video Ribbon
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      setWebglFallback(true);
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(host.clientWidth || window.innerWidth, host.clientHeight || 520);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.innerHTML = "";
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      42,
      (host.clientWidth || window.innerWidth) / (host.clientHeight || 520),
      0.1,
      100
    );
    camera.position.set(0, 0.25, 9.2);

    // Subtle rim and obsidian-ice studio lights
    const ambient = new THREE.AmbientLight(0xd8ddf2, 0.65);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0x8fa0ff, 2.2);
    keyLight.position.set(5, 6, 6);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xffffff, 1.4);
    rimLight.position.set(-6, -3, 4);
    scene.add(rimLight);

    // Hybrid canvas texture that composites the playing video with architectural silver telemetry lines
    const texCanvas = document.createElement("canvas");
    texCanvas.width = 1024;
    texCanvas.height = 256;
    const tCtx = texCanvas.getContext("2d");

    const texture = new THREE.CanvasTexture(texCanvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.colorSpace = THREE.SRGBColorSpace;

    const segU = 132;
    const segV = 18;
    const geometry = new THREE.PlaneGeometry(14.5, 2.1, segU, segV);
    const basePositions = new Float32Array(geometry.attributes.position.array);

    const material = new THREE.MeshStandardMaterial({
      map: texture,
      roughness: 0.28,
      metalness: 0.42,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.94,
    });

    const ribbon = new THREE.Mesh(geometry, material);
    scene.add(ribbon);

    const video = videoRef.current;
    if (video) {
      video.play().catch(() => {});
    }

    const updateRibbonGeometry = (time, scrollP) => {
      const pos = geometry.attributes.position;
      const arr = pos.array;
      const twistBase = scrollP * Math.PI * 2.4 + time * 0.28;

      for (let i = 0; i < pos.count; i++) {
        const idx = i * 3;
        const bx = basePositions[idx];
        const by = basePositions[idx + 1];

        // Normalized [-1, 1] along ribbon length
        const u = bx / 7.25;
        const angle = u * Math.PI * 1.45 + twistBase;

        // Smooth 3D S-curve ribbon spine
        const curveY = Math.sin(u * Math.PI * 1.15 + scrollP * 2.2) * 1.05;
        const curveZ = Math.cos(u * Math.PI * 1.05 + time * 0.35) * 1.35;

        // Twist ribbon cross-section around X-tangent
        const cosA = Math.cos(angle);
        const sinA = Math.sin(angle);

        arr[idx] = bx;
        arr[idx + 1] = curveY + by * cosA;
        arr[idx + 2] = curveZ + by * sinA;
      }

      pos.needsUpdate = true;
      geometry.computeVertexNormals();
    };

    const drawRibbonTexture = (time) => {
      const w = texCanvas.width;
      const h = texCanvas.height;

      tCtx.fillStyle = "#090a10";
      tCtx.fillRect(0, 0, w, h);

      if (video && video.readyState >= 2) {
        tCtx.save();
        tCtx.globalAlpha = 0.72;
        tCtx.filter = "grayscale(0.65) contrast(1.25) brightness(0.9)";
        tCtx.drawImage(video, 0, 0, w, h);
        tCtx.restore();
      }

      // Sleek obsidian-cobalt gradient wash
      const grad = tCtx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, "rgba(88, 101, 242, 0.32)");
      grad.addColorStop(0.5, "rgba(18, 21, 34, 0.25)");
      grad.addColorStop(1, "rgba(207, 213, 235, 0.28)");
      tCtx.fillStyle = grad;
      tCtx.fillRect(0, 0, w, h);

      // Edge rails
      tCtx.fillStyle = "rgba(242, 243, 247, 0.55)";
      tCtx.fillRect(0, 3, w, 2);
      tCtx.fillRect(0, h - 5, w, 2);

      // Scrolling architectural capability labels along the 3D ribbon
      tCtx.fillStyle = "rgba(242, 243, 247, 0.86)";
      tCtx.font = '700 22px "Syne", "Inter", sans-serif';
      tCtx.textBaseline = "middle";
      const stripText =
        "MODERATION  ·  TICKET TRANSCRIPTS  ·  LAVALINK V4  ·  ECONOMY & LEVELING  ·  ";
      const shift = ((time * 48) % 640);
      for (let x = -shift; x < w + 640; x += 640) {
        tCtx.fillText(stripText, x, h * 0.5);
      }

      texture.needsUpdate = true;
    };

    const onResize = () => {
      if (!host) return;
      const w = host.clientWidth || window.innerWidth;
      const h = host.clientHeight || 520;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    window.addEventListener("resize", onResize, { passive: true });

    let rafId = null;
    let hidden = document.hidden;
    let isInView = true;

    const io = new IntersectionObserver(
      (entries) => {
        isInView = Boolean(entries[0]?.isIntersecting);
      },
      { threshold: 0.01 }
    );
    if (sectionRef.current) io.observe(sectionRef.current);

    const start = performance.now();
    const animate = (now) => {
      if (!hidden && isInView) {
        const t = prefersReduced ? 0 : (now - start) * 0.001;
        updateRibbonGeometry(t, scrollProgressRef.current);
        drawRibbonTexture(t);
        ribbon.rotation.x = Math.sin(t * 0.35) * 0.08;
        renderer.render(scene, camera);
      }
      if (!prefersReduced) {
        rafId = requestAnimationFrame(animate);
      }
    };

    const onVis = () => {
      hidden = document.hidden;
    };
    document.addEventListener("visibilitychange", onVis);

    updateRibbonGeometry(0, 0);
    drawRibbonTexture(0);
    renderer.render(scene, camera);
    if (!prefersReduced) {
      rafId = requestAnimationFrame(animate);
    }

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("resize", onResize);
      geometry.dispose();
      material.dispose();
      texture.dispose();
      renderer.dispose();
    };
  }, []);

  const selectedCap =
    CAPABILITIES.find((c) => c.id === activeCapability) || CAPABILITIES[0];

  return (
    <section
      ref={sectionRef}
      id="fa-about"
      className="fa-ribbon-section"
      aria-label="About FallenAngel and 3D Capabilities"
    >
      <video
        ref={videoRef}
        className="fa-sr-only"
        autoPlay
        loop
        muted
        playsInline
        preload="none"
        aria-hidden="true"
      >
        <source src="/assets/hero-ambient.webm" type="video/webm" />
        <source src="/assets/hero-ambient.mp4" type="video/mp4" />
      </video>

      {/* 3D Twisting Video Ribbon Stage */}
      <div className="fa-ribbon-stage">
        <div className="fa-ribbon-header">
          <p className="fa-section-eyebrow">ABOUT FALLENANGEL</p>
          <TrailingReveal
            lines={[
              <h2 key="h1">Engineered for scale.</h2>,
              <h2 key="h2" className="fa-muted-heading">
                Built for calm control.
              </h2>,
            ]}
          />
          <p className="fa-ribbon-lead">
            A modular Discord.js v14 core backed by PostgreSQL guild isolation and
            Lavalink v4 audio nodes—orchestrated from one tactile dark interface.
          </p>
        </div>

        <div className="fa-ribbon-canvas-wrap" aria-hidden="true">
          {!webglFallback ? (
            <div ref={canvasHostRef} className="fa-ribbon-webgl" />
          ) : (
            <div
              className="fa-ribbon-css3d"
              style={{
                transform: `perspective(1100px) rotateX(${(
                  14 +
                  cssTwist * 18
                ).toFixed(1)}deg) rotateY(${(-12 + cssTwist * 24).toFixed(
                  1
                )}deg)`,
              }}
            >
              <span>
                MODERATION · TICKET TRANSCRIPTS · LAVALINK V4 · ECONOMY &amp;
                LEVELING
              </span>
            </div>
          )}
        </div>
      </div>

      {/* 4 Core Capability Cards (3D Tilt + Radial Glare + Odometer Stats) */}
      <div className="fa-capabilities-wrap">
        <TooltipGroup>
          <div className="fa-capabilities-grid">
            {CAPABILITIES.map((cap) => {
              const Icon = cap.Icon;
              const isSelected = activeCapability === cap.id;
              return (
                <TiltCard
                  key={cap.id}
                  as="article"
                  maxTilt={5.5}
                  className={`fa-cap-card ${isSelected ? "is-selected" : ""}`}
                >
                  <div className="fa-cap-top">
                    <span className="fa-cap-index">
                      {cap.index} / {cap.tag}
                    </span>
                    <SmartTooltip
                      content={
                        starredIds[cap.id] ? "Pinned module" : "Pin module"
                      }
                    >
                      <StarBurstButton
                        starred={Boolean(starredIds[cap.id])}
                        label={`Pin ${cap.title}`}
                        onToggle={(next) =>
                          setStarredIds((prev) => ({
                            ...prev,
                            [cap.id]: next,
                          }))
                        }
                      />
                    </SmartTooltip>
                  </div>

                  <div className="fa-cap-icon">
                    <Icon size={20} />
                  </div>

                  <h3>{cap.title}</h3>
                  <p>{cap.summary}</p>

                  <div className="fa-cap-footer">
                    <div className="fa-cap-metric">
                      <small>{cap.statLabel}</small>
                      <OdometerNumber value={cap.statValue} />
                    </div>
                    <LearnMoreLink
                      onClick={() => setActiveCapability(cap.id)}
                    >
                      {isSelected ? "Inspecting" : "Inspect"}
                    </LearnMoreLink>
                  </div>
                </TiltCard>
              );
            })}
          </div>
        </TooltipGroup>

        {/* Live Telemetry & Spring Card Stack Strip */}
        <div className="fa-telemetry-strip">
          <div className="fa-telemetry-left">
            <span className="fa-section-eyebrow">
              LIVE MODULE SPOTLIGHT · {selectedCap.tag}
            </span>
            <h3>{selectedCap.title}</h3>
            <p>{selectedCap.summary}</p>
            <div className="fa-staff-row">
              <AvatarGroup items={STAFF_AVATARS} />
              <span>Synchronized across gateway shards &amp; web panel</span>
            </div>
          </div>
          <div className="fa-telemetry-right">
            <SpringCardStack cards={STACK_CARDS} />
          </div>
        </div>
      </div>

      {/* Interactive "Open Dashboard" Portal (Von Restorff Focal Point) */}
      <div id="fa-portal" className="fa-portal-section">
        <TiltCard maxTilt={3.5} className="fa-portal-card">
          <picture className="fa-portal-wings" aria-hidden="true">
            <source srcSet="/assets/fallenangel-wings.webp" type="image/webp" />
            <img
              src="/assets/fallenangel-wings.png"
              alt=""
              width={420}
              height={420}
              loading="lazy"
            />
          </picture>

          <div className="fa-portal-badge">
            <Sparkles size={13} aria-hidden="true" />
            <span>DISCORD OAUTH2 · INSTANT SERVER SYNC</span>
          </div>

          <h2>
            Step inside the <span>control plane.</span>
          </h2>
          <p>
            Authenticate with Discord to view every guild you manage, configure
            protection rules in real time, and deploy FallenAngel in one click.
          </p>

          <div className="fa-portal-stats">
            <div>
              <small>GATEWAY UPTIME</small>
              <strong>
                <OdometerNumber value="99.98%" />
              </strong>
            </div>
            <div>
              <small>COMMAND PIPELINE</small>
              <strong>
                <OdometerNumber value="24/7" />
              </strong>
            </div>
            <div>
              <small>GUILD ISOLATION</small>
              <strong>PostgreSQL</strong>
            </div>
          </div>

          <div className="fa-portal-actions">
            <div className="fa-hover-parent">
              <button
                type="button"
                className="fa-hero-button fa-hover-child"
                onClick={onDashboard}
              >
                <span>Open Dashboard</span>
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            </div>

            <button
              type="button"
              className="fa-btn fa-hero-secondary"
              onClick={onAddToDiscord}
            >
              Add to Discord
            </button>
          </div>
        </TiltCard>
      </div>
    </section>
  );
}
