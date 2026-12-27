import React, { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ArrowRight, ArrowUpRight, ShieldCheck } from "lucide-react";
import { useSmoothScroll } from "../SmoothScroll";
import PixelBirdsCanvas from "./PixelBirdsCanvas";

gsap.registerPlugin(ScrollTrigger);

function drawCover(ctx, source, srcW, srcH, dstW, dstH) {
  if (!srcW || !srcH) return;
  const scale = Math.max(dstW / srcW, dstH / srcH);
  const w = srcW * scale;
  const h = srcH * scale;
  const x = (dstW - w) * 0.5;
  const y = (dstH - h) * 0.5;
  ctx.drawImage(source, x, y, w, h);
}

export default function HeroScrollMask({ onDashboard, onAddToDiscord }) {
  const sectionRef = useRef(null);
  const maskCanvasRef = useRef(null);
  const videoRef = useRef(null);
  const posterRef = useRef(null);
  const progressRef = useRef(0);

  const eyebrowRef = useRef(null);
  const taglineRef = useRef(null);
  const ctaRef = useRef(null);
  const progressBarRef = useRef(null);
  const scrollCueRef = useRef(null);

  const [navVisible, setNavVisible] = useState(true);
  const [navAtTop, setNavAtTop] = useState(true);
  const [ctaUnlocked, setCtaUnlocked] = useState(false);

  const { scrollTo } = useSmoothScroll();

  useEffect(() => {
    let prevY = window.scrollY;
    const onScrollNav = () => {
      const y = window.scrollY;
      setNavAtTop(y < 14);
      setNavVisible(y < 14 || y < prevY);
      prevY = y;
    };
    window.addEventListener("scroll", onScrollNav, { passive: true });
    return () => window.removeEventListener("scroll", onScrollNav);
  }, []);

  useEffect(() => {
    const poster = new Image();
    poster.src = "/assets/hero-poster.webp";
    poster.onload = () => {
      posterRef.current = poster;
    };
  }, []);

  useEffect(() => {
    const section = sectionRef.current;
    const canvas = maskCanvasRef.current;
    const video = videoRef.current;
    if (!section || !canvas) return;

    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    if (video) {
      video.play().catch(() => {});
    }

    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = canvas.clientWidth || window.innerWidth;
      height = canvas.clientHeight || window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener("resize", resize, { passive: true });

    const applyDomState = (p) => {
      if (eyebrowRef.current) {
        const eyP = Math.min(1, Math.max(0, (p - 0.36) / 0.22));
        eyebrowRef.current.style.opacity = (0.35 + eyP * 0.65).toFixed(3);
      }

      const tagP = Math.min(1, Math.max(0, (p - 0.46) / 0.24));
      const easedTag = 1 - Math.pow(1 - tagP, 3);
      if (taglineRef.current) {
        taglineRef.current.style.opacity = easedTag.toFixed(3);
        taglineRef.current.style.transform = `translate3d(0, ${(
          (1 - easedTag) *
          22
        ).toFixed(2)}px, 0)`;
      }

      const ctaP = Math.min(1, Math.max(0, (p - 0.6) / 0.26));
      const easedCta = 1 - Math.pow(1 - ctaP, 3);
      if (ctaRef.current) {
        ctaRef.current.style.opacity = easedCta.toFixed(3);
        ctaRef.current.style.transform = `translate3d(0, ${(
          (1 - easedCta) *
          32
        ).toFixed(2)}px, 0)`;
      }
      setCtaUnlocked(ctaP > 0.72);

      if (progressBarRef.current) {
        progressBarRef.current.style.transform = `scaleX(${p.toFixed(4)})`;
      }

      if (scrollCueRef.current) {
        scrollCueRef.current.style.opacity = Math.max(0, 1 - p * 4.2).toFixed(
          3
        );
      }
    };

    if (prefersReduced) {
      progressRef.current = 0.85;
      applyDomState(0.85);
    } else {
      applyDomState(0);
    }

    const st = prefersReduced
      ? null
      : ScrollTrigger.create({
          trigger: section,
          start: "top top",
          end: "bottom bottom",
          scrub: 0.4,
          onUpdate: (self) => {
            progressRef.current = self.progress;
            applyDomState(self.progress);
          },
        });

    let rafId = null;
    let hidden = document.hidden;

    const renderFrame = () => {
      const p = progressRef.current;
      const maskPhase = Math.min(1, Math.max(0, p / 0.54));
      const easedMask = 1 - Math.pow(1 - maskPhase, 3);

      const mediaReady = video && video.readyState >= 2;
      const src = mediaReady ? video : posterRef.current;
      const srcW = mediaReady ? video.videoWidth : posterRef.current?.naturalWidth || 0;
      const srcH = mediaReady ? video.videoHeight : posterRef.current?.naturalHeight || 0;

      ctx.clearRect(0, 0, width, height);

      // Font metrics for "FALLEN ANGEL" knockout typography
      const baseFontSize = Math.max(52, Math.min(width * 0.145, 196));
      const lineGap = baseFontSize * 0.88;
      const letterScale = 3.15 - easedMask * 2.15;
      const centerX = width * 0.5;
      const centerY = height * 0.43;

      if (maskPhase < 0.02 && src) {
        // Pure seamless full-bleed ambient video at scroll top
        ctx.save();
        ctx.globalAlpha = 0.86;
        ctx.filter = "contrast(1.12) brightness(0.95)";
        drawCover(ctx, src, srcW, srcH, width, height);
        ctx.restore();
      } else {
        ctx.save();
        ctx.translate(centerX, centerY);
        ctx.scale(letterScale, letterScale);
        ctx.font = `800 ${baseFontSize}px "Syne", "Inter", system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#ffffff";
        ctx.fillText("FALLEN", 0, -lineGap * 0.52);
        ctx.fillText("ANGEL", 0, lineGap * 0.52);
        ctx.restore();

        // Clip the playing video cleanly inside the "FALLEN ANGEL" letters
        ctx.save();
        ctx.globalCompositeOperation = "source-in";
        if (src) {
          ctx.filter = "contrast(1.18) brightness(1.12)";
          drawCover(ctx, src, srcW, srcH, width, height);
          ctx.filter = "none";
        } else {
          ctx.fillStyle = "#cfd5eb";
          ctx.fillRect(0, 0, width, height);
        }

        // Subtle silver-ice luminance sheen inside the letterforms
        const sheen = ctx.createLinearGradient(0, height * 0.15, 0, height * 0.72);
        sheen.addColorStop(0, "rgba(242, 243, 247, 0.32)");
        sheen.addColorStop(0.5, "rgba(120, 136, 255, 0.16)");
        sheen.addColorStop(1, "rgba(242, 243, 247, 0.24)");
        ctx.fillStyle = sheen;
        ctx.fillRect(0, 0, width, height);
        ctx.restore();

        // Razor-sharp outer hairline outline (destination-over prevents inner path overlap)
        const outlineAlpha = Math.min(1, Math.max(0, (p - 0.18) / 0.36));
        if (outlineAlpha > 0.01) {
          ctx.save();
          ctx.globalCompositeOperation = "destination-over";
          ctx.translate(centerX, centerY);
          ctx.scale(letterScale, letterScale);
          ctx.font = `800 ${baseFontSize}px "Syne", "Inter", system-ui, sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.lineJoin = "round";
          ctx.miterLimit = 2;
          ctx.lineWidth = Math.max(2.2, baseFontSize * 0.02);
          ctx.strokeStyle = `rgba(242, 243, 247, ${(outlineAlpha * 0.44).toFixed(
            3
          )})`;
          ctx.strokeText("FALLEN", 0, -lineGap * 0.52);
          ctx.strokeText("ANGEL", 0, lineGap * 0.52);
          ctx.restore();
        }

        // Full-bleed background video dissolving smoothly into the negative space
        const outerAlpha = 1 - easedMask;
        if (outerAlpha > 0.005 && src) {
          ctx.save();
          ctx.globalCompositeOperation = "destination-over";
          ctx.globalAlpha = outerAlpha * 0.86;
          drawCover(ctx, src, srcW, srcH, width, height);
          ctx.restore();
        }
      }

      if (!hidden) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    const onVisibility = () => {
      hidden = document.hidden;
      if (!hidden && rafId === null) {
        rafId = requestAnimationFrame(renderFrame);
      } else if (hidden && rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    rafId = requestAnimationFrame(renderFrame);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      st?.kill();
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return (
    <>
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
          onClick={(e) => {
            e.preventDefault();
            scrollTo(0);
          }}
          aria-label="FallenAngel home"
        >
          <picture>
            <source srcSet="/assets/fallenangel-wings.webp" type="image/webp" />
            <img
              src="/assets/fallenangel-wings.png"
              alt="FallenAngel emblem"
              width={32}
              height={32}
              className="fa-brand-icon"
            />
          </picture>
          <span>FALLENANGEL</span>
        </a>

        <nav className="fa-nav-links" aria-label="Primary navigation">
          <button
            type="button"
            className="fa-nav-link fa-btn"
            onClick={() => scrollTo("#fa-about")}
          >
            Capabilities
          </button>
          <button
            type="button"
            className="fa-nav-link fa-btn"
            onClick={() => scrollTo("#fa-portal")}
          >
            Portal
          </button>
          <div className="fa-hover-parent">
            <button
              type="button"
              className="fa-nav-dashboard fa-hover-child"
              onClick={onDashboard}
            >
              <span>Dashboard</span>
              <ArrowUpRight size={15} aria-hidden="true" />
            </button>
          </div>
        </nav>
      </header>

      <section
        ref={sectionRef}
        className="fa-hero-scroll-stage"
        aria-label="FallenAngel Hero Showcase"
      >
        <div className="fa-hero-sticky">
          {/* Hidden/Hardware-decoded HTML5 showcase video source */}
          <video
            ref={videoRef}
            className="fa-hero-video-source"
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
            poster="/assets/hero-poster.webp"
            aria-hidden="true"
          >
            <source src="/assets/hero-ambient.webm" type="video/webm" />
            <source src="/assets/hero-ambient.mp4" type="video/mp4" />
          </video>

          {/* Subtle ambient radial vignette */}
          <div className="fa-hero-vignette" aria-hidden="true" />

          {/* Ambient White Pixelated Birds Canvas flying right-to-left behind hero text */}
          <PixelBirdsCanvas density={28} />

          {/* Full-bleed video -> "FALLEN ANGEL" knockout typography canvas */}
          <canvas
            ref={maskCanvasRef}
            className="fa-hero-mask-canvas"
            aria-hidden="true"
          />

          {/* Semantic H1 for accessibility & SEO */}
          <h1 className="fa-sr-only">
            FallenAngel — Enterprise Discord Management Framework
          </h1>

          {/* Top Eyebrow */}
          <div ref={eyebrowRef} className="fa-hero-eyebrow">
            <ShieldCheck size={13} aria-hidden="true" />
            <span>ENTERPRISE DISCORD CONTROL PLANE</span>
          </div>

          {/* Scroll-Revealed Tagline & CTAs */}
          <div className="fa-hero-lower">
            <div ref={taglineRef} className="fa-hero-tagline">
              <p>
                Control the chaos. Moderation, ticket transcripts, Lavalink v4
                audio, and guild-isolated economy—unified in one dark plane.
              </p>
            </div>

            <div
              ref={ctaRef}
              className="fa-hero-cta-row"
              style={{ pointerEvents: ctaUnlocked ? "auto" : "none" }}
            >
              <div className="fa-hover-parent">
                <button
                  type="button"
                  className="fa-hero-button fa-hover-child"
                  onClick={onDashboard}
                  tabIndex={ctaUnlocked ? 0 : -1}
                >
                  <span>Open Dashboard</span>
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              </div>
              <button
                type="button"
                className="fa-btn fa-hero-secondary"
                onClick={onAddToDiscord}
                tabIndex={ctaUnlocked ? 0 : -1}
              >
                Add to Discord
              </button>
            </div>
          </div>

          {/* Scroll Cue */}
          <button
            ref={scrollCueRef}
            type="button"
            className="fa-hero-scroll-cue fa-btn"
            onClick={() => scrollTo("#fa-about")}
            aria-label="Scroll to explore FallenAngel capabilities"
          >
            <span>SCROLL TO MORPH</span>
            <span className="fa-scroll-cue-line" aria-hidden="true" />
          </button>

          {/* Bottom-right Scroll Progress */}
          <div className="fa-hero-counter" aria-hidden="true">
            <span>01</span>
            <span className="fa-counter-track">
              <span ref={progressBarRef} className="fa-counter-fill" />
            </span>
            <span>03</span>
          </div>
        </div>
      </section>
    </>
  );
}
