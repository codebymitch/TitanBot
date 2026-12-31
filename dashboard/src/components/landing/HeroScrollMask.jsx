import React, { useEffect, useRef } from "react";
import { ArrowRight, ArrowUpRight, Sparkles } from "lucide-react";
import { useSmoothScroll } from "../SmoothScroll";
import { isAppReducedMotion } from "../../utils/webSettings";
import PixelBirdsCanvas from "./PixelBirdsCanvas";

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
  const heroStageRef = useRef("video");
  const isTransitioningRef = useRef(false);
  const triggerTransitionRef = useRef(null);

  const eyebrowRef = useRef(null);
  const taglineRef = useRef(null);
  const ctaRef = useRef(null);
  const openBtnRef = useRef(null);
  const addBtnRef = useRef(null);
  const progressBarRef = useRef(null);
  const scrollCueRef = useRef(null);

  const { scrollTo } = useSmoothScroll();

  // Header / Top Bar stays completely pinned on Hero; only slides up once scrolled past Hero
  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    let prevY = window.scrollY;
    let ticking = false;

    const updateNav = () => {
      ticking = false;
      const y = window.scrollY;
      const heroH = sectionRef.current?.offsetHeight || window.innerHeight || 720;
      const onHero = y < heroH * 0.82;
      const atTop = y < 14;
      const visible = onHero || atTop || y < prevY;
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
      // Strict late opacity for pixel birds: ONLY fade in AFTER text mask completes (0.68..1.0)
      if (birdsWrapRef.current) {
        if (p < 0.68) {
          birdsWrapRef.current.style.opacity = "0";
          birdsWrapRef.current.style.visibility = "hidden";
          birdsWrapRef.current.style.pointerEvents = "none";
        } else {
          const birdAlpha = Math.min(1, Math.max(0, (p - 0.68) / 0.32));
          birdsWrapRef.current.style.visibility = "visible";
          birdsWrapRef.current.style.opacity = birdAlpha.toFixed(3);
          birdsWrapRef.current.style.pointerEvents = "none";
        }
      }

      const contentP = Math.min(1, Math.max(0, (p - 0.34) / 0.42));
      const easedContent = 1 - Math.pow(1 - contentP, 3);

      if (eyebrowRef.current) {
        eyebrowRef.current.style.opacity = easedContent.toFixed(3);
        eyebrowRef.current.style.transform = `translate3d(0, ${((1 - easedContent) * 14).toFixed(2)}px, 0)`;
      }

      if (taglineRef.current) {
        taglineRef.current.style.opacity = easedContent.toFixed(3);
        taglineRef.current.style.transform = `translate3d(0, ${((1 - easedContent) * 20).toFixed(2)}px, 0)`;
      }

      const ctaP = Math.min(1, Math.max(0, (p - 0.46) / 0.38));
      const easedCta = 1 - Math.pow(1 - ctaP, 3);
      if (ctaRef.current) {
        ctaRef.current.style.opacity = easedCta.toFixed(3);
        ctaRef.current.style.transform = `translate3d(0, ${((1 - easedCta) * 24).toFixed(2)}px, 0)`;
        const unlocked = ctaP > 0.6;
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
        scrollCueRef.current.style.opacity = Math.max(0, 1 - p * 3.4).toFixed(3);
        scrollCueRef.current.style.pointerEvents = p < 0.25 ? "auto" : "none";
      }
    };

    let rafId = null;
    let hidden = document.hidden;
    let inView = true;

    const renderFrame = () => {
      rafId = null;
      if (hidden || !inView) return;

      const p = progressRef.current;
      const maskPhase = Math.min(1, Math.max(0, p / 0.64));
      const easedMask = 1 - Math.pow(1 - maskPhase, 3);

      const mediaReady = video && video.readyState >= 2;
      const src = mediaReady ? video : posterRef.current;
      const srcW = mediaReady ? video.videoWidth : posterRef.current?.naturalWidth || 0;
      const srcH = mediaReady ? video.videoHeight : posterRef.current?.naturalHeight || 0;

      ctx.clearRect(0, 0, width, height);

      // Sized cleanly to clamp(2.75rem, 6.8vw, 5.5rem) -> 44px..88px so "LL" never overlaps lower copy
      const baseFontSize = Math.max(44, Math.min(width * 0.068, 88));
      const lineGap = baseFontSize * 1.04;
      const letterScale = 3.2 - easedMask * 2.2;
      const centerX = width * 0.5;
      const centerY = Math.max(150, Math.min(height * 0.26, 235));

      if (maskPhase < 0.02 && src) {
        ctx.save();
        ctx.globalAlpha = 0.88;
        drawCover(ctx, src, srcW, srcH, width, height);
        ctx.restore();
      } else {
        // 100% solid bold geometric display text mask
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

        const solidWhiteBlend = Math.min(0.95, Math.max(0.45, easedMask * 0.95));
        const sheen = ctx.createLinearGradient(0, centerY - baseFontSize, 0, centerY + baseFontSize);
        sheen.addColorStop(0, `rgba(255, 255, 255, ${solidWhiteBlend.toFixed(2)})`);
        sheen.addColorStop(0.55, `rgba(255, 236, 179, ${(solidWhiteBlend * 0.84).toFixed(2)})`);
        sheen.addColorStop(1, `rgba(255, 255, 255, ${(solidWhiteBlend * 0.92).toFixed(2)})`);
        ctx.fillStyle = sheen;
        ctx.fillRect(0, 0, width, height);
        ctx.restore();

        // Crisp edge highlight once text settles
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

        // Outer ambient video smoothly shrinks away until text sits cleanly over pure black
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

    let tweenRaf = null;
    const runHeroTransition = (targetStage, { instant = false } = {}) => {
      const targetProgress = targetStage === "revealed" ? 1 : 0;
      if (tweenRaf !== null) {
        cancelAnimationFrame(tweenRaf);
        tweenRaf = null;
      }

      if (instant || prefersReduced) {
        heroStageRef.current = targetStage;
        progressRef.current = targetProgress;
        isTransitioningRef.current = false;
        if (typeof window !== "undefined") window.__faHeroLocked = false;
        applyDomState(targetProgress);
        scheduleFrame();
        return;
      }

      const fromP = progressRef.current;
      if (Math.abs(targetProgress - fromP) < 0.005) {
        heroStageRef.current = targetStage;
        progressRef.current = targetProgress;
        isTransitioningRef.current = false;
        if (typeof window !== "undefined") window.__faHeroLocked = false;
        applyDomState(targetProgress);
        return;
      }

      isTransitioningRef.current = true;
      if (typeof window !== "undefined") window.__faHeroLocked = true;
      if (window.scrollY > 0) window.scrollTo(0, 0);

      const duration = 750;
      const startTime = performance.now();

      const step = (now) => {
        const t = Math.min(1, (now - startTime) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        const nextP = fromP + (targetProgress - fromP) * eased;
        progressRef.current = nextP;
        applyDomState(nextP);
        if (window.scrollY > 0) window.scrollTo(0, 0);

        if (t < 1) {
          tweenRaf = requestAnimationFrame(step);
        } else {
          tweenRaf = null;
          progressRef.current = targetProgress;
          heroStageRef.current = targetStage;
          isTransitioningRef.current = false;
          if (typeof window !== "undefined") window.__faHeroLocked = false;
          applyDomState(targetProgress);
        }
      };

      tweenRaf = requestAnimationFrame(step);
    };

    triggerTransitionRef.current = runHeroTransition;

    // Initialize hero state based on initial scroll offset or reduced motion
    if (prefersReduced || window.scrollY > 12) {
      heroStageRef.current = "revealed";
      progressRef.current = 1;
      applyDomState(1);
    } else {
      heroStageRef.current = "video";
      progressRef.current = 0;
      applyDomState(0);
    }

    // One-scroll wheel, touch, and keyboard triggers
    let touchStartY = 0;
    const onWheel = (e) => {
      if (isTransitioningRef.current) {
        e.preventDefault();
        return;
      }
      const dy = e.deltaY;
      if (heroStageRef.current === "video" && window.scrollY <= 8 && dy > 0) {
        e.preventDefault();
        runHeroTransition("revealed");
        return;
      }
      if (heroStageRef.current === "revealed" && window.scrollY <= 4 && dy < 0) {
        e.preventDefault();
        runHeroTransition("video");
      }
    };

    const onTouchStart = (e) => {
      if (e.touches?.[0]) {
        touchStartY = e.touches[0].clientY;
      }
    };

    const onTouchMove = (e) => {
      if (isTransitioningRef.current) {
        e.preventDefault();
        return;
      }
      if (!e.touches?.[0]) return;
      const dy = touchStartY - e.touches[0].clientY;
      if (heroStageRef.current === "video" && window.scrollY <= 8 && dy > 6) {
        e.preventDefault();
        runHeroTransition("revealed");
        return;
      }
      if (heroStageRef.current === "revealed" && window.scrollY <= 4 && dy < -6) {
        e.preventDefault();
        runHeroTransition("video");
      }
    };

    const onKeyDown = (e) => {
      if (isTransitioningRef.current) {
        if (["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Space", " "].includes(e.key)) {
          e.preventDefault();
        }
        return;
      }
      if (
        heroStageRef.current === "video" &&
        window.scrollY <= 8 &&
        (e.key === "ArrowDown" || e.key === "PageDown" || e.key === " ")
      ) {
        e.preventDefault();
        runHeroTransition("revealed");
      } else if (
        heroStageRef.current === "revealed" &&
        window.scrollY <= 4 &&
        (e.key === "ArrowUp" || e.key === "PageUp")
      ) {
        e.preventDefault();
        runHeroTransition("video");
      }
    };

    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("keydown", onKeyDown);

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
      if (tweenRaf !== null) cancelAnimationFrame(tweenRaf);
      if (typeof window !== "undefined") window.__faHeroLocked = false;
      io.disconnect();
      window.removeEventListener("resize", resize);
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const jumpPastHero = (targetSelector) => {
    triggerTransitionRef.current?.("revealed", { instant: true });
    scrollTo(targetSelector);
  };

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
            onClick={() => jumpPastHero("#fa-about")}
          >
            Features
          </button>
          <button
            type="button"
            className="fa-nav-link fa-btn"
            onClick={() => jumpPastHero("#fa-portal")}
          >
            Dashboard
          </button>
          <button
            type="button"
            className="sapphire-blue-btn sapphire-3d-btn"
            onClick={onDashboard}
          >
            <span>Open Dashboard</span>
            <ArrowUpRight size={15} strokeWidth={2} aria-hidden="true" />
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

          <div className="fa-hero-lower">
            <div ref={eyebrowRef} className="fa-hero-eyebrow">
              <Sparkles size={13} strokeWidth={2} aria-hidden="true" />
              <span>The all-in-one Discord bot</span>
            </div>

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
                <ArrowRight size={16} strokeWidth={2} aria-hidden="true" />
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
            onClick={() => triggerTransitionRef.current?.("revealed")}
            aria-label="Scroll to reveal Fallen Angel"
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
