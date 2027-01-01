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
      ? "settled"
      : "video"
  );

  const sectionRef = useRef(null);
  const headerRef = useRef(null);
  const videoRef = useRef(null);
  const heroStageRef = useRef(heroStage);
  const isTransitioningRef = useRef(false);
  const unlockTimerRef = useRef(null);
  const settleTimerRef = useRef(null);
  const cooldownUntilRef = useRef(0);
  const triggerTransitionRef = useRef(null);

  const { scrollTo, getLenis } = useSmoothScroll();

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
    const section = sectionRef.current;
    const video = videoRef.current;
    if (!section) return;

    if (video) {
      if (heroStageRef.current === "settled") {
        video.pause();
      } else {
        video.play().catch(() => {});
      }
    }

    const prefersReduced = isAppReducedMotion();
    let inView = true;

    const unlockScroll = () => {
      isTransitioningRef.current = false;
      if (typeof window !== "undefined") window.__faHeroLocked = false;
      getLenis?.()?.start?.();
    };

    const clearHeroTimers = () => {
      if (unlockTimerRef.current) {
        clearTimeout(unlockTimerRef.current);
        unlockTimerRef.current = null;
      }
      if (settleTimerRef.current) {
        clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
    };

    const runHeroTransition = (targetStage, { instant = false } = {}) => {
      clearHeroTimers();

      if (instant || prefersReduced || window.scrollY > 10) {
        const finalStage = targetStage === "video" ? "video" : "settled";
        heroStageRef.current = finalStage;
        setHeroStage(finalStage);
        if (video) {
          if (finalStage === "settled") video.pause();
          else if (inView) video.play().catch(() => {});
        }
        cooldownUntilRef.current = 0;
        unlockScroll();
        return;
      }

      if (
        (targetStage === "video" && heroStageRef.current === "video") ||
        (targetStage === "masked" && heroStageRef.current !== "video")
      ) {
        cooldownUntilRef.current = performance.now() + 240;
        unlockScroll();
        return;
      }

      isTransitioningRef.current = true;
      if (typeof window !== "undefined") window.__faHeroLocked = true;
      getLenis?.()?.stop?.();
      if (window.scrollY > 0 && window.scrollY <= 10) {
        window.scrollTo({ top: 0, left: 0, behavior: "auto" });
      }

      if (targetStage === "video" && video && inView) {
        video.play().catch(() => {});
      }

      heroStageRef.current = targetStage;
      setHeroStage(targetStage);

      unlockTimerRef.current = setTimeout(() => {
        unlockTimerRef.current = null;
        cooldownUntilRef.current = performance.now() + 200;
        if (window.scrollY > 0 && window.scrollY <= 6) {
          window.scrollTo({ top: 0, left: 0, behavior: "auto" });
        }
        unlockScroll();
      }, 740);

      if (targetStage === "masked") {
        settleTimerRef.current = setTimeout(() => {
          settleTimerRef.current = null;
          heroStageRef.current = "settled";
          setHeroStage("settled");
          if (video) video.pause();
        }, 960);
      }
    };

    triggerTransitionRef.current = runHeroTransition;

    if (prefersReduced || window.scrollY > 10) {
      heroStageRef.current = "settled";
      setHeroStage("settled");
      if (video) video.pause();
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
      if (heroStageRef.current !== "video" && window.scrollY <= 6 && dy < 0) {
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
      if (heroStageRef.current !== "video" && window.scrollY <= 6 && dy < -6) {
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
        heroStageRef.current !== "video" &&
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
        if (inView && heroStageRef.current !== "settled") video?.play?.().catch(() => {});
        else video?.pause?.();
      },
      { threshold: 0.01 }
    );
    io.observe(section);

    const onVisibility = () => {
      if (!document.hidden && inView && heroStageRef.current !== "settled") {
        video?.play?.().catch(() => {});
      } else if (document.hidden) {
        video?.pause?.();
      }
    };

    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      clearHeroTimers();
      if (typeof window !== "undefined") window.__faHeroLocked = false;
      getLenis?.()?.start?.();
      io.disconnect();
      window.removeEventListener("wheel", onWheel, true);
      window.removeEventListener("touchstart", onTouchStart, true);
      window.removeEventListener("touchmove", onTouchMove, true);
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [getLenis]);

  const isMasked = heroStage !== "video";
  const isSettled = heroStage === "settled";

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
                  onNavigate("/about");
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
                  onNavigate("/status");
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
                  if (onNavigate) onNavigate("/pricing");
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
                  onNavigate("/docs");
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
                  onNavigate("/about");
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
                  onNavigate("/status");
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
                  if (onNavigate) onNavigate("/pricing");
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
                  onNavigate("/docs");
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
        <div
          className={`fa-hero-sticky ${isMasked ? "is-masked" : "is-video"} ${isSettled ? "is-settled" : ""}`}
        >
          <div className="fa-hero-atmosphere-fallback" aria-hidden="true" />

          {/* Layer 1 (z-0): Live fullscreen video playing at 100% opacity, paused & hidden once settled */}
          <video
            ref={videoRef}
            className="fa-hero-video-source w-full h-full object-cover"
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

          <div className="fa-hero-vignette" aria-hidden="true" />

          {/* Layer 2 (z-10): Lightweight Center-Origin Multiply Knockout Mask (scale3d 7 -> 1 at 50% 50%) */}
          <div className="fa-multiply-knockout" aria-hidden="true">
            <div className="fa-multiply-portal-core" />
            <p className="fa-multiply-title font-black tracking-tighter text-center leading-none select-none">
              <span>FALLEN</span>
              <span>ANGEL</span>
            </p>
          </div>

          <div className="fa-multiply-outline" aria-hidden="true">
            <p className="fa-multiply-outline-text font-black tracking-tighter text-center leading-none select-none">
              <span>FALLEN</span>
              <span>ANGEL</span>
            </p>
          </div>

          {/* Pure opacity solid white + subtle Bright Gold bottom tint layer (680ms -> 940ms, zero clip-path) */}
          <div className="fa-multiply-solid-fill" aria-hidden="true">
            <div className="fa-multiply-solid-wrap">
              <p className="fa-multiply-solid-text font-black tracking-tighter text-center leading-none select-none">
                FALLEN
                <br />
                ANGEL
              </p>
              <div className="fa-multiply-solid-gold-glow" />
            </div>
          </div>

          {/* Layer 3 (z-20): Pixel birds mount ONLY after video pauses (> 950ms) */}
          <div className="fa-hero-birds-layer" aria-hidden="true">
            {isSettled && <PixelBirdsCanvas density={24} />}
          </div>

          <h1 className="fa-sr-only">
            Fallen Angel — Build, moderate, and run your Discord server in one click.
          </h1>

          <div className="fa-hero-lower">
            <div className="fa-hero-eyebrow">
              <Sparkles size={13} strokeWidth={2.2} aria-hidden="true" />
              <span>The all-in-one Discord bot</span>
            </div>

            <div className="fa-hero-tagline">
              <h2 className="fa-hero-headline">
                Build, moderate, and run your Discord server in one click.
              </h2>
              <p>
                Auto-setup channels, clean tickets, stealth crime &amp; casino, leveling roles, and
                voice games—without inviting 10 different bots.
              </p>
            </div>

            <div className="fa-hero-cta-row">
              <button
                type="button"
                className="sapphire-blue-btn btn-3d sapphire-portal-cta"
                onClick={onDashboard}
                tabIndex={isMasked ? 0 : -1}
              >
                <span>Open Dashboard</span>
                <ArrowRight size={16} strokeWidth={2.2} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="btn-3d btn-3d-dark fa-hero-secondary"
                onClick={onAddToDiscord}
                tabIndex={isMasked ? 0 : -1}
              >
                Add to Discord
              </button>
            </div>
          </div>

          <button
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
              <div
                className="fa-counter-fill"
                style={{
                  transform: isMasked ? "scaleX(1)" : "scaleX(0)",
                  transition: "transform 700ms cubic-bezier(0.22, 1, 0.36, 1)",
                }}
              />
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
