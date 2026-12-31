import React, { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ArrowRight, ArrowUpRight, Sparkles } from "lucide-react";
import { useSmoothScroll } from "../SmoothScroll";
import { isAppReducedMotion } from "../../utils/webSettings";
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
  const headerRef = useRef(null);
  const maskCanvasRef = useRef(null);
  const birdsWrapRef = useRef(null);
  const videoRef = useRef(null);
  const posterRef = useRef(null);
  const progressRef = useRef(0);

  const eyebrowRef = useRef(null);
  const taglineRef = useRef(null);
  const ctaRef = useRef(null);
  const openBtnRef = useRef(null);
  const addBtnRef = useRef(null);
  const progressBarRef = useRef(null);
  const scrollCueRef = useRef(null);

  const { scrollTo } = useSmoothScroll();

  // Direct DOM class toggling on scroll — ZERO React re-renders
  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    let prevY = window.scrollY;
    let ticking = false;

    const updateNav = () => {
      ticking = false;
      const y = window.scrollY;
      const atTop = y < 14;
      const visible = atTop || y < prevY;
      prevY = y;

      header.classList.toggle("fa-nav-top", atTop);
      header.classList.toggle("fa-nav-scrolled", !atTop);
      header.classList.toggle("fa-nav-visible", visible);
      header.classList.toggle("fa-nav-hidden", !visible);
    };

    const onScrollNav = () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(updateNav);
      }
    };

    updateNav();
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

    const prefersReduced = isAppReducedMotion();

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    const resize = () => {
      width = canvas.clientWidth || window.innerWidth;
      height = canvas.clientHeight || window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener("resize", resize, { passive: true });

    let lastUnlocked = false;
    const applyDomState = (p) => {
      // Strict late opacity for pixel birds: hidden 0..0.78, fade in 0.80..0.95 -> 1.0
      if (birdsWrapRef.current) {
        if (p < 0.8) {
          birdsWrapRef.current.style.opacity = "0";
          birdsWrapRef.current.style.visibility = "hidden";
          birdsWrapRef.current.style.pointerEvents = "none";
        } else {
          const birdAlpha = Math.min(1, Math.max(0, (p - 0.8) / 0.15));
          birdsWrapRef.current.style.visibility = "visible";
          birdsWrapRef.current.style.opacity = birdAlpha.toFixed(3);
          birdsWrapRef.current.style.pointerEvents = "none";
        }
      }

      if (eyebrowRef.current) {
        const eyP = Math.min(1, Math.max(0, (p - 0.36) / 0.22));
        eyebrowRef.current.style.opacity = (0.4 + eyP * 0.6).toFixed(3);
      }

      const tagP = Math.min(1, Math.max(0, (p - 0.44) / 0.24));
      const easedTag = 1 - Math.pow(1 - tagP, 3);
      if (taglineRef.current) {
        taglineRef.current.style.opacity = easedTag.toFixed(3);
        taglineRef.current.style.transform = `translate3d(0, ${(
          (1 - easedTag) *
          22
        ).toFixed(2)}px, 0)`;
      }

      const ctaP = Math.min(1, Math.max(0, (p - 0.56) / 0.24));
      const easedCta = 1 - Math.pow(1 - ctaP, 3);
      if (ctaRef.current) {
        ctaRef.current.style.opacity = easedCta.toFixed(3);
        ctaRef.current.style.transform = `translate3d(0, ${(
          (1 - easedCta) *
          28
        ).toFixed(2)}px, 0)`;
        const unlocked = ctaP > 0.65;
        if (unlocked !== lastUnlocked) {
          lastUnlocked = unlocked;
          ctaRef.current.style.pointerEvents = unlocked ? "auto" : "none";
          if (openBtnRef.current) openBtnRef.current.tabIndex = unlocked ? 0 : -1;
          if (addBtnRef.current) addBtnRef.current.tabIndex = unlocked ? 0 : -1;
        }
      }

      if (progressBarRef.current) {
        progressBarRef.current.style.transform = `scaleX(${p.toFixed(4)})`;
      }

      if (scrollCueRef.current) {
        scrollCueRef.current.style.opacity = Math.max(0, 1 - p * 4.2).toFixed(3);
      }
    };

    if (prefersReduced) {
      progressRef.current = 0.95;
      applyDomState(0.95);
    } else {
      applyDomState(0);
    }

    const st = prefersReduced
      ? null
      : ScrollTrigger.create({
          trigger: section,
          start: "top top",
          end: "bottom bottom",
          scrub: 0.35,
          onUpdate: (self) => {
            progressRef.current = self.progress;
            applyDomState(self.progress);
          },
        });

    let rafId = null;
    let hidden = document.hidden;
    let inView = true;

    const renderFrame = () => {
      rafId = null;
      if (hidden || !inView) return;

      const p = progressRef.current;
      const maskPhase = Math.min(1, Math.max(0, p / 0.56));
      const easedMask = 1 - Math.pow(1 - maskPhase, 3);

      const mediaReady = video && video.readyState >= 2;
      const src = mediaReady ? video : posterRef.current;
      const srcW = mediaReady ? video.videoWidth : posterRef.current?.naturalWidth || 0;
      const srcH = mediaReady ? video.videoHeight : posterRef.current?.naturalHeight || 0;

      ctx.clearRect(0, 0, width, height);

      const baseFontSize = Math.max(52, Math.min(width * 0.145, 196));
      const lineGap = baseFontSize * 0.88;
      const letterScale = 3.15 - easedMask * 2.15;
      const centerX = width * 0.5;
      const centerY = height * 0.38;

      if (maskPhase < 0.02 && src) {
        ctx.save();
        ctx.globalAlpha = 0.88;
        drawCover(ctx, src, srcW, srcH, width, height);
        ctx.restore();
      } else {
        // 100% solid bold geometric display text mask (zero hollow outline/stroke!)
        ctx.save();
        ctx.translate(centerX, centerY);
        ctx.scale(letterScale, letterScale);
        ctx.font = `800 ${baseFontSize}px "Plus Jakarta Sans", "Inter", system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#ffffff";
        ctx.fillText("FALLEN", 0, -lineGap * 0.52);
        ctx.fillText("ANGEL", 0, lineGap * 0.52);
        ctx.restore();

        // Fill solid bold text cleanly with live video + crisp white/gold luminance
        ctx.save();
        ctx.globalCompositeOperation = "source-in";
        if (src) {
          drawCover(ctx, src, srcW, srcH, width, height);
        } else {
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, width, height);
        }

        const solidWhiteBlend = Math.min(0.94, Math.max(0.45, easedMask * 0.94));
        const sheen = ctx.createLinearGradient(0, height * 0.12, 0, height * 0.66);
        sheen.addColorStop(0, `rgba(255, 255, 255, ${solidWhiteBlend.toFixed(2)})`);
        sheen.addColorStop(0.55, `rgba(255, 236, 179, ${(solidWhiteBlend * 0.82).toFixed(2)})`);
        sheen.addColorStop(1, `rgba(255, 255, 255, ${(solidWhiteBlend * 0.9).toFixed(2)})`);
        ctx.fillStyle = sheen;
        ctx.fillRect(0, 0, width, height);
        ctx.restore();

        // Crisp high-contrast inner edge highlight once text settles
        if (easedMask > 0.35) {
          ctx.save();
          ctx.translate(centerX, centerY);
          ctx.scale(letterScale, letterScale);
          ctx.font = `800 ${baseFontSize}px "Plus Jakarta Sans", "Inter", system-ui, sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.globalAlpha = Math.min(0.32, (easedMask - 0.35) * 0.5);
          ctx.fillStyle = "#ffffff";
          ctx.fillText("FALLEN", 0, -lineGap * 0.52);
          ctx.fillText("ANGEL", 0, lineGap * 0.52);
          ctx.restore();
        }

        // Outer ambient video smoothly shrinks away until text sits cleanly over dark stage
        const outerAlpha = 1 - easedMask;
        if (outerAlpha > 0.005 && src) {
          ctx.save();
          ctx.globalCompositeOperation = "destination-over";
          ctx.globalAlpha = outerAlpha * 0.88;
          drawCover(ctx, src, srcW, srcH, width, height);
          ctx.restore();
        }
      }

      if (!prefersReduced && !hidden && inView) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    const scheduleFrame = () => {
      if (rafId === null && !hidden && inView) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    const io = new IntersectionObserver(
      (entries) => {
        inView = Boolean(entries[0]?.isIntersecting);
        if (inView) {
          video?.play?.().catch(() => {});
          scheduleFrame();
        } else {
          video?.pause?.();
          if (rafId !== null) {
            cancelAnimationFrame(rafId);
            rafId = null;
          }
        }
      },
      { threshold: 0.01 }
    );
    io.observe(section);

    const onVisibility = () => {
      hidden = document.hidden;
      if (!hidden && inView) scheduleFrame();
      else if (hidden && rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    scheduleFrame();

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      io.disconnect();
      st?.kill();
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return (
    <>
      <header ref={headerRef} className="fa-nav fa-nav-visible fa-nav-top">
        <a
          className="fa-brand"
          href="/"
          onClick={(e) => {
            e.preventDefault();
            scrollTo(0);
          }}
          aria-label="Fallen Angel home"
        >
          <img
            src="/assets/fallenangel-wings.webp"
            alt="Fallen Angel emblem"
            width={32}
            height={32}
            className="fa-brand-icon"
          />
          <span>FALLEN ANGEL</span>
        </a>

        <nav className="fa-nav-links" aria-label="Primary navigation">
          <button
            type="button"
            className="fa-nav-link fa-btn"
            onClick={() => scrollTo("#fa-about")}
          >
            Features
          </button>
          <button
            type="button"
            className="fa-nav-link fa-btn"
            onClick={() => scrollTo("#fa-portal")}
          >
            Dashboard
          </button>
          <button
            type="button"
            className="sapphire-blue-btn sapphire-3d-btn"
            onClick={onDashboard}
          >
            <span>Open Dashboard</span>
            <ArrowUpRight size={15} aria-hidden="true" />
          </button>
        </nav>
      </header>

      <section
        ref={sectionRef}
        className="fa-hero-scroll-stage"
        aria-label="Fallen Angel Hero Showcase"
      >
        <div className="fa-hero-sticky">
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

          <div className="fa-hero-vignette" aria-hidden="true" />

          <div
            ref={birdsWrapRef}
            className="fa-hero-birds-layer"
            style={{ opacity: 0, visibility: "hidden", pointerEvents: "none" }}
            aria-hidden="true"
          >
            <PixelBirdsCanvas density={24} />
          </div>

          <canvas
            ref={maskCanvasRef}
            className="fa-hero-mask-canvas"
            aria-hidden="true"
          />

          <h1 className="fa-sr-only">
            Fallen Angel — Build, moderate, and run your Discord server in one click.
          </h1>

          <div ref={eyebrowRef} className="fa-hero-eyebrow">
            <Sparkles size={13} aria-hidden="true" />
            <span>ALL-IN-ONE DISCORD BOT</span>
          </div>

          <div className="fa-hero-lower">
            <div ref={taglineRef} className="fa-hero-tagline">
              <h2 className="fa-hero-headline">
                Build, moderate, and run your Discord server in one click.
              </h2>
              <p>
                Auto-setup channels, clean tickets, stealth crime &amp; casino, leveling roles, and
                voice games—without inviting 10 different bots.
              </p>
            </div>

            <div
              ref={ctaRef}
              className="fa-hero-cta-row"
              style={{ pointerEvents: "none" }}
            >
              <button
                ref={openBtnRef}
                type="button"
                className="sapphire-blue-btn sapphire-3d-btn sapphire-portal-cta"
                onClick={onDashboard}
                tabIndex={-1}
              >
                <span>Open Dashboard</span>
                <ArrowRight size={16} aria-hidden="true" />
              </button>
              <button
                ref={addBtnRef}
                type="button"
                className="fa-btn fa-hero-secondary"
                onClick={onAddToDiscord}
                tabIndex={-1}
              >
                Add to Discord
              </button>
            </div>
          </div>

          <button
            ref={scrollCueRef}
            type="button"
            className="fa-hero-scroll-cue fa-btn"
            onClick={() => scrollTo("#fa-about")}
            aria-label="Scroll to explore Fallen Angel"
          >
            <span>SCROLL TO EXPLORE</span>
            <span className="fa-scroll-cue-line" aria-hidden="true" />
          </button>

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
