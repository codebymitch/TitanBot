import React, { useEffect, useRef, useState } from "react";
import { ArrowRight, ArrowUpRight, Menu, Sparkles, X } from "lucide-react";
import { useSmoothScroll } from "../SmoothScroll";
import { isAppReducedMotion } from "../../utils/webSettings";
import PixelBirdsCanvas from "./PixelBirdsCanvas";
import WeatherQuickSwitch from "../WeatherQuickSwitch";

export default function HeroScrollMask({ onDashboard, onAddToDiscord, onPricing, onNavigate }) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [heroStage, setHeroStage] = useState(() =>
    typeof window !== "undefined" && (isAppReducedMotion() || window.scrollY > 10)
      ? "masked"
      : "video"
  );
  const [vp, setVp] = useState(() => ({
    w: typeof window !== "undefined" ? window.innerWidth : 1440,
    h: typeof window !== "undefined" ? window.innerHeight : 900,
  }));

  const sectionRef = useRef(null);
  const headerRef = useRef(null);
  const videoRef = useRef(null);
  const vignetteRef = useRef(null);
  const maskPortalRef = useRef(null);
  const maskLettersRef = useRef(null);
  const outlineGroupRef = useRef(null);
  const birdsWrapRef = useRef(null);
  const progressRef = useRef(heroStage === "masked" ? 1 : 0);
  const heroStageRef = useRef(heroStage);
  const isTransitioningRef = useRef(false);
  const triggerTransitionRef = useRef(null);

  const eyebrowRef = useRef(null);
  const taglineRef = useRef(null);
  const lowerRef = useRef(null);
  const ctaRef = useRef(null);
  const openBtnRef = useRef(null);
  const addBtnRef = useRef(null);
  const progressBarRef = useRef(null);
  const scrollCueRef = useRef(null);
  const cooldownUntilRef = useRef(0);

  const { scrollTo, getLenis } = useSmoothScroll();

  const baseFontSize = Math.max(46, Math.min(vp.w * 0.068, 92));
  const lineGap = baseFontSize * 1.03;
  const centerY = Math.max(170, Math.min(vp.h * 0.33, 295));
  const textBottomY = centerY + lineGap * 0.52 + baseFontSize * 0.44;
  const lowerTop = Math.min(Math.round(textBottomY + 22), Math.max(230, vp.h - 300));

  // Header stays strictly pinned on Hero; only hides/reveals below Hero with 16px delta deadzone
  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    let anchorY = window.scrollY;
    let lastVisible = true;
    let ticking = false;

    const updateNav = () => {
      ticking = false;
      const y = window.scrollY;
      const heroH = sectionRef.current?.offsetHeight || window.innerHeight || 720;
      const atTop = y < 14;

      let nextVisible = lastVisible;
      if (y <= heroH) {
        nextVisible = true;
        anchorY = y;
      } else {
        const delta = y - anchorY;
        if (delta > 16) {
          nextVisible = false;
          anchorY = y;
        } else if (delta < -16) {
          nextVisible = true;
          anchorY = y;
        }
      }
      lastVisible = nextVisible;

      header.classList.toggle("fa-nav-top", atTop);
      header.classList.toggle("fa-nav-scrolled", !atTop);
      header.classList.toggle("fa-nav-visible", nextVisible);
      header.classList.toggle("fa-nav-hidden", !nextVisible);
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
    const onResize = () => {
      setVp({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener("resize", onResize, { passive: true });
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    const section = sectionRef.current;
    const video = videoRef.current;
    if (!section) return;

    if (video) {
      video.play().catch(() => {});
    }

    const prefersReduced = isAppReducedMotion();
    let hidden = document.hidden;
    let inView = true;
    let lastUnlocked = false;

    const applyDomState = (p) => {
      const w = section.clientWidth || window.innerWidth;
      const h = section.clientHeight || window.innerHeight;
      const cx = w * 0.5;
      const cy = Math.max(170, Math.min(h * 0.33, 295));

      const maskPhase = Math.min(1, Math.max(0, p / 0.78));
      const easedMask = maskPhase < 0.5
        ? 4 * maskPhase * maskPhase * maskPhase
        : 1 - Math.pow(-2 * maskPhase + 2, 3) / 2;

      // Shrink full-viewport portal cutout inside <mask id="fa-text-mask"> into FALLEN ANGEL letters
      if (maskPortalRef.current) {
        const portalScale = Math.max(0.02, 1 - easedMask * 0.98);
        const portalOpacity = Math.max(0, 1 - Math.pow(easedMask, 0.85));
        maskPortalRef.current.setAttribute(
          "transform",
          `translate(${cx.toFixed(1)} ${cy.toFixed(1)}) scale(${portalScale.toFixed(4)}) translate(${(-cx).toFixed(1)} ${(-cy).toFixed(1)})`
        );
        maskPortalRef.current.setAttribute("opacity", portalOpacity.toFixed(3));
      }

      if (maskLettersRef.current) {
        const letterScale = 2.35 - easedMask * 1.35;
        maskLettersRef.current.setAttribute(
          "transform",
          `translate(${cx.toFixed(1)} ${cy.toFixed(1)}) scale(${letterScale.toFixed(4)}) translate(${(-cx).toFixed(1)} ${(-cy).toFixed(1)})`
        );
      }

      if (outlineGroupRef.current) {
        const letterScale = 2.35 - easedMask * 1.35;
        const outlineAlpha = Math.min(1, Math.max(0, (p - 0.35) / 0.45));
        outlineGroupRef.current.setAttribute(
          "transform",
          `translate(${cx.toFixed(1)} ${cy.toFixed(1)}) scale(${letterScale.toFixed(4)}) translate(${(-cx).toFixed(1)} ${(-cy).toFixed(1)})`
        );
        outlineGroupRef.current.style.opacity = outlineAlpha.toFixed(3);
      }

      if (vignetteRef.current) {
        vignetteRef.current.style.opacity = Math.max(0, 1 - easedMask).toFixed(3);
      }

      // Pixel birds remain completely hidden during 'video' and fade in ONLY after video locks inside text
      if (birdsWrapRef.current) {
        if (p < 0.78) {
          birdsWrapRef.current.style.opacity = "0";
          birdsWrapRef.current.style.visibility = "hidden";
          birdsWrapRef.current.style.pointerEvents = "none";
        } else {
          const birdAlpha = Math.min(1, Math.max(0, (p - 0.78) / 0.22));
          birdsWrapRef.current.style.visibility = "visible";
          birdsWrapRef.current.style.opacity = birdAlpha.toFixed(3);
          birdsWrapRef.current.style.pointerEvents = "none";
        }
      }

      const contentP = Math.min(1, Math.max(0, (p - 0.36) / 0.44));
      const easedContent = 1 - Math.pow(1 - contentP, 3);

      if (eyebrowRef.current) {
        eyebrowRef.current.style.opacity = easedContent.toFixed(3);
        eyebrowRef.current.style.transform = `translate3d(0, ${Math.round((1 - easedContent) * 14)}px, 0)`;
      }

      if (taglineRef.current) {
        taglineRef.current.style.opacity = easedContent.toFixed(3);
        taglineRef.current.style.transform = `translate3d(0, ${Math.round((1 - easedContent) * 18)}px, 0)`;
      }

      const ctaP = Math.min(1, Math.max(0, (p - 0.48) / 0.38));
      const easedCta = 1 - Math.pow(1 - ctaP, 3);
      if (ctaRef.current) {
        ctaRef.current.style.opacity = easedCta.toFixed(3);
        ctaRef.current.style.transform = `translate3d(0, ${Math.round((1 - easedCta) * 20)}px, 0)`;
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

    let tweenRaf = null;
    const unlockScroll = () => {
      isTransitioningRef.current = false;
      if (typeof window !== "undefined") window.__faHeroLocked = false;
      getLenis?.()?.start?.();
    };

    const runHeroTransition = (targetStage, { instant = false } = {}) => {
      const targetProgress = targetStage === "masked" ? 1 : 0;
      if (tweenRaf !== null) {
        cancelAnimationFrame(tweenRaf);
        tweenRaf = null;
      }

      if (instant || prefersReduced) {
        heroStageRef.current = targetStage;
        setHeroStage(targetStage);
        progressRef.current = targetProgress;
        cooldownUntilRef.current = 0;
        unlockScroll();
        applyDomState(targetProgress);
        return;
      }

      const fromP = progressRef.current;
      if (Math.abs(targetProgress - fromP) < 0.005) {
        heroStageRef.current = targetStage;
        setHeroStage(targetStage);
        progressRef.current = targetProgress;
        cooldownUntilRef.current = performance.now() + 260;
        unlockScroll();
        applyDomState(targetProgress);
        return;
      }

      if (window.scrollY > 10) {
        heroStageRef.current = targetStage;
        setHeroStage(targetStage);
        isTransitioningRef.current = false;
        if (typeof window !== "undefined") window.__faHeroLocked = false;
        getLenis?.()?.start?.();
        return;
      }

      isTransitioningRef.current = true;
      if (typeof window !== "undefined") window.__faHeroLocked = true;
      getLenis?.()?.stop?.();
      if (window.scrollY > 0 && window.scrollY <= 10) {
        window.scrollTo({ top: 0, left: 0, behavior: "auto" });
      }
      setTimeout(() => {
        if (isTransitioningRef.current) {
          isTransitioningRef.current = false;
          if (typeof window !== "undefined") window.__faHeroLocked = false;
          getLenis?.()?.start?.();
        }
      }, 780);

      setHeroStage(targetStage);
      const duration = 750;
      const startTime = performance.now();

      // Exact cubic-bezier(0.65, 0, 0.35, 1) ease-in-out curve
      const evalBezierY = (t) => {
        const cx = 3 * 0.65;
        const bx = 3 * (0.35 - 0.65) - cx;
        const ax = 1 - cx - bx;
        let u = t;
        for (let i = 0; i < 5; i++) {
          const x = ((ax * u + bx) * u + cx) * u - t;
          const dx = (3 * ax * u + 2 * bx) * u + cx;
          if (Math.abs(dx) < 1e-5) break;
          u = Math.max(0, Math.min(1, u - x / dx));
        }
        return u * u * (3 - 2 * u);
      };

      const step = (now) => {
        const t = Math.min(1, (now - startTime) / duration);
        const eased = evalBezierY(t);
        const nextP = fromP + (targetProgress - fromP) * eased;
        progressRef.current = nextP;
        applyDomState(nextP);
        if (window.scrollY > 0 && window.scrollY <= 6) {
          window.scrollTo({ top: 0, left: 0, behavior: "auto" });
        }

        if (t < 1) {
          tweenRaf = requestAnimationFrame(step);
        } else {
          tweenRaf = null;
          progressRef.current = targetProgress;
          heroStageRef.current = targetStage;
          cooldownUntilRef.current = performance.now() + 260;
          applyDomState(targetProgress);
          if (window.scrollY > 0 && window.scrollY <= 6) {
            window.scrollTo({ top: 0, left: 0, behavior: "auto" });
          }
          unlockScroll();
        }
      };

      tweenRaf = requestAnimationFrame(step);
    };

    triggerTransitionRef.current = runHeroTransition;

    if (prefersReduced || window.scrollY > 10) {
      heroStageRef.current = "masked";
      progressRef.current = 1;
      applyDomState(1);
    } else {
      heroStageRef.current = "video";
      progressRef.current = 0;
      applyDomState(0);
    }

    let touchStartY = 0;
    const onWheel = (e) => {
      if (isTransitioningRef.current) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      const dy = e.deltaY;
      if (performance.now() < cooldownUntilRef.current && window.scrollY <= 10) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (heroStageRef.current === "video" && window.scrollY <= 10 && dy > 0) {
        e.preventDefault();
        e.stopPropagation();
        runHeroTransition("masked");
        return;
      }
      if (window.scrollY > 6) {
        return;
      }
      if (heroStageRef.current === "masked" && window.scrollY <= 6 && dy < 0) {
        e.preventDefault();
        e.stopPropagation();
        runHeroTransition("video");
      }
    };

    const onTouchStart = (e) => {
      if (e.touches?.[0]) touchStartY = e.touches[0].clientY;
    };

    const onTouchMove = (e) => {
      if (isTransitioningRef.current) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (!e.touches?.[0]) return;
      const dy = touchStartY - e.touches[0].clientY;
      if (performance.now() < cooldownUntilRef.current && window.scrollY <= 10) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (heroStageRef.current === "video" && window.scrollY <= 10 && dy > 6) {
        e.preventDefault();
        e.stopPropagation();
        runHeroTransition("masked");
        return;
      }
      if (window.scrollY > 6) {
        return;
      }
      if (heroStageRef.current === "masked" && window.scrollY <= 6 && dy < -6) {
        e.preventDefault();
        e.stopPropagation();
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
        window.scrollY <= 10 &&
        (e.key === "ArrowDown" || e.key === "PageDown" || e.key === " ")
      ) {
        e.preventDefault();
        runHeroTransition("masked");
      } else if (
        heroStageRef.current === "masked" &&
        window.scrollY <= 6 &&
        (e.key === "ArrowUp" || e.key === "PageUp")
      ) {
        e.preventDefault();
        runHeroTransition("video");
      }
    };

    window.addEventListener("wheel", onWheel, { passive: false, capture: true });
    window.addEventListener("touchstart", onTouchStart, { passive: true, capture: true });
    window.addEventListener("touchmove", onTouchMove, { passive: false, capture: true });
    window.addEventListener("keydown", onKeyDown);

    const io = new IntersectionObserver(
      (entries) => {
        inView = Boolean(entries[0]?.isIntersecting);
        if (inView) video?.play?.().catch(() => {});
        else video?.pause?.();
      },
      { threshold: 0.01 }
    );
    io.observe(section);

    const onVisibility = () => {
      hidden = document.hidden;
      if (!hidden && inView) video?.play?.().catch(() => {});
    };

    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      if (tweenRaf !== null) cancelAnimationFrame(tweenRaf);
      if (typeof window !== "undefined") window.__faHeroLocked = false;
      getLenis?.()?.start?.();
      io.disconnect();
      window.removeEventListener("wheel", onWheel, true);
      window.removeEventListener("touchstart", onTouchStart, true);
      window.removeEventListener("touchmove", onTouchMove, true);
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const jumpPastHero = (targetSelector) => {
    triggerTransitionRef.current?.("masked", { instant: true });
    scrollTo(targetSelector);
  };

  return (
    <>
      <header ref={headerRef} className="fa-nav fa-nav-visible fa-nav-top">
        <div className="fa-nav-inner">
          <a
            className="fa-brand"
            href="/"
            onClick={(e) => {
              e.preventDefault();
              scrollTo(0);
            }}
            aria-label="Fallen Angel home"
          >
            <span className="fa-brand-badge">
              <img
                src="/assets/fallenangel-wings.webp"
                alt="Fallen Angel emblem"
                width={24}
                height={24}
                className="fa-brand-icon"
              />
            </span>
            <span className="fa-brand-wordmark">Fallen Angel</span>
          </a>

          <nav className="fa-nav-links" aria-label="Primary navigation">
            <a
              href="/"
              className="fa-nav-link is-active"
              onClick={(e) => {
                e.preventDefault();
                scrollTo(0);
              }}
            >
              Home
            </a>
            <a
              href="/about"
              className="fa-nav-link"
              onClick={(e) => {
                if (onNavigate) {
                  e.preventDefault();
                  onNavigate('/about');
                }
              }}
            >
              About
            </a>
            <a
              href="/status"
              className="fa-nav-link"
              onClick={(e) => {
                if (onNavigate) {
                  e.preventDefault();
                  onNavigate('/status');
                }
              }}
            >
              Status
            </a>
            <a
              href="/pricing"
              className="fa-nav-link"
              onClick={(e) => {
                if (onPricing || onNavigate) {
                  e.preventDefault();
                  if (onNavigate) onNavigate('/pricing');
                  else onPricing?.();
                }
              }}
            >
              Pricing
            </a>
            <a
              href="/docs"
              className="fa-nav-link"
              onClick={(e) => {
                if (onNavigate) {
                  e.preventDefault();
                  onNavigate('/docs');
                }
              }}
            >
              Docs
            </a>
          </nav>

          <div className="fa-nav-actions">
            <WeatherQuickSwitch variant="icon" className="fa-nav-weather-desktop" />
            <button
              type="button"
              className="fa-nav-cta btn-3d"
              onClick={() => {
                setMobileMenuOpen(false);
                onDashboard?.();
              }}
            >
              <span>Open Dashboard</span>
              <ArrowUpRight size={14} strokeWidth={2.2} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="fa-mobile-menu-btn"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>
      </header>

      {mobileMenuOpen && (
        <>
          <div className="fa-mobile-drawer-backdrop" onClick={() => setMobileMenuOpen(false)} />
          <nav className="fa-mobile-drawer" aria-label="Mobile navigation">
            <a
              href="/"
              className="fa-mobile-drawer-link is-active"
              onClick={(e) => {
                e.preventDefault();
                setMobileMenuOpen(false);
                scrollTo(0);
              }}
            >
              <span>Home</span>
              <ArrowUpRight size={14} />
            </a>
            <a
              href="/about"
              className="fa-mobile-drawer-link"
              onClick={(e) => {
                setMobileMenuOpen(false);
                if (onNavigate) {
                  e.preventDefault();
                  onNavigate('/about');
                }
              }}
            >
              <span>About</span>
              <ArrowUpRight size={14} />
            </a>
            <a
              href="/status"
              className="fa-mobile-drawer-link"
              onClick={(e) => {
                setMobileMenuOpen(false);
                if (onNavigate) {
                  e.preventDefault();
                  onNavigate('/status');
                }
              }}
            >
              <span>Status</span>
              <ArrowUpRight size={14} />
            </a>
            <a
              href="/pricing"
              className="fa-mobile-drawer-link"
              onClick={(e) => {
                setMobileMenuOpen(false);
                if (onPricing || onNavigate) {
                  e.preventDefault();
                  if (onNavigate) onNavigate('/pricing');
                  else onPricing?.();
                }
              }}
            >
              <span>Pricing</span>
              <ArrowUpRight size={14} />
            </a>
            <a
              href="/docs"
              className="fa-mobile-drawer-link"
              onClick={(e) => {
                setMobileMenuOpen(false);
                if (onNavigate) {
                  e.preventDefault();
                  onNavigate('/docs');
                }
              }}
            >
              <span>Docs</span>
              <ArrowUpRight size={14} />
            </a>
            <div className="fa-mobile-drawer-weather">
              <WeatherQuickSwitch variant="pill" />
            </div>
          </nav>
        </>
      )}

      <section
        ref={sectionRef}
        className="fa-hero-scroll-stage"
        aria-label="Fallen Angel Hero Showcase"
      >
        <div className="fa-hero-sticky">
          <div className="fa-hero-atmosphere-fallback" aria-hidden="true" />

          {/* Live full-brightness video underneath */}
          <video
            ref={videoRef}
            className="fa-hero-video-source object-cover w-full h-full"
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
            poster="/assets/hero-poster.webp"
            aria-hidden="true"
          >
            <source src="/hero-bg.mp4" type="video/mp4" />
            <source src="/assets/hero-ambient.webm" type="video/webm" />
            <source src="/assets/hero-ambient.mp4" type="video/mp4" />
          </video>

          <div
            ref={vignetteRef}
            className={`fa-hero-vignette ${heroStage === "masked" ? "is-masked" : ""}`}
            aria-hidden="true"
          />

          {/* Obsidian #09090B SVG Overlay with <mask id="fa-text-mask"> knockout */}
          <svg
            className={`fa-hero-svg-overlay ${heroStage === "masked" ? "is-masked" : "is-video"}`}
            viewBox={`0 0 ${vp.w} ${vp.h}`}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <mask
                id="fa-text-mask"
                maskUnits="userSpaceOnUse"
                x="0"
                y="0"
                width={vp.w}
                height={vp.h}
              >
                <rect x="0" y="0" width={vp.w} height={vp.h} fill="white" />
                <rect
                  ref={maskPortalRef}
                  className="fa-svg-mask-portal"
                  x="0"
                  y="0"
                  width={vp.w}
                  height={vp.h}
                  fill="black"
                />
                <g ref={maskLettersRef} className="fa-svg-mask-letters">
                  <text
                    x={vp.w * 0.5}
                    y={centerY - lineGap * 0.52}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={baseFontSize}
                    fontWeight="900"
                    fontFamily='"Plus Jakarta Sans", "Inter", system-ui, sans-serif'
                    letterSpacing="-0.02em"
                    fill="black"
                  >
                    FALLEN
                  </text>
                  <text
                    x={vp.w * 0.5}
                    y={centerY + lineGap * 0.52}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={baseFontSize}
                    fontWeight="900"
                    fontFamily='"Plus Jakarta Sans", "Inter", system-ui, sans-serif'
                    letterSpacing="-0.02em"
                    fill="black"
                  >
                    ANGEL
                  </text>
                </g>
              </mask>
            </defs>

            <rect
              x="0"
              y="0"
              width={vp.w}
              height={vp.h}
              fill="#09090B"
              mask="url(#fa-text-mask)"
            />

            <g ref={outlineGroupRef} className="fa-svg-text-outline">
              <text
                x={vp.w * 0.5}
                y={centerY - lineGap * 0.52}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={baseFontSize}
                fontWeight="900"
                fontFamily='"Plus Jakarta Sans", "Inter", system-ui, sans-serif'
                letterSpacing="-0.02em"
                fill="none"
                stroke="rgba(255, 255, 255, 0.22)"
                strokeWidth="1.5"
              >
                FALLEN
              </text>
              <text
                x={vp.w * 0.5}
                y={centerY + lineGap * 0.52}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={baseFontSize}
                fontWeight="900"
                fontFamily='"Plus Jakarta Sans", "Inter", system-ui, sans-serif'
                letterSpacing="-0.02em"
                fill="none"
                stroke="rgba(255, 255, 255, 0.22)"
                strokeWidth="1.5"
              >
                ANGEL
              </text>
            </g>
          </svg>

          <div
            ref={birdsWrapRef}
            className="fa-hero-birds-layer"
            style={{ opacity: 0, visibility: "hidden", pointerEvents: "none" }}
            aria-hidden="true"
          >
            <PixelBirdsCanvas density={24} />
          </div>

          <h1 className="fa-sr-only">
            Fallen Angel — Build, moderate, and run your Discord server in one click.
          </h1>

          <div ref={lowerRef} className="fa-hero-lower" style={{ top: lowerTop }}>
            <div ref={eyebrowRef} className="fa-hero-eyebrow">
              <Sparkles size={13} strokeWidth={2.2} aria-hidden="true" />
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
                className="sapphire-blue-btn btn-3d sapphire-portal-cta"
                onClick={onDashboard}
                tabIndex={-1}
              >
                <span>Open Dashboard</span>
                <ArrowRight size={16} strokeWidth={2.2} aria-hidden="true" />
              </button>
              <button
                ref={addBtnRef}
                type="button"
                className="btn-3d btn-3d-dark fa-hero-secondary"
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
            onClick={() => triggerTransitionRef.current?.("masked")}
            aria-label="Scroll to reveal Fallen Angel"
          >
            <span>SCROLL TO EXPLORE</span>
            <span className="fa-scroll-cue-line" aria-hidden="true" />
          </button>

          <div className="fa-hero-counter" aria-hidden="true">
            <div className="fa-counter-track">
              <div ref={progressBarRef} className="fa-counter-fill" />
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
