import React, { createContext, useCallback, useContext, useEffect, useRef } from "react";
import Lenis from "lenis";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { isActivityRoute } from "../utils/activityDetect";
import { isAppReducedMotion } from "../utils/webSettings";

gsap.registerPlugin(ScrollTrigger);

const SmoothScrollContext = createContext({
  scrollTo: () => {},
  getLenis: () => null,
});

export function useSmoothScroll() {
  return useContext(SmoothScrollContext);
}

export default function SmoothScroll({ children }) {
  const lenisRef = useRef(null);

  useEffect(() => {
    if (isActivityRoute()) {
      return;
    }

    if (isAppReducedMotion()) {
      ScrollTrigger.refresh();
      return;
    }

    const lenis = new Lenis({
      lerp: 0.08,
      smoothWheel: true,
      wheelMultiplier: 0.9,
      touchMultiplier: 1.45,
      infinite: false,
      autoRaf: false,
      prevent: (node) => {
        if (typeof window !== "undefined" && window.__faHeroLocked) {
          return true;
        }
        if (typeof document === "undefined" || !node) return false;
        // Never hijack native mouse-wheel scrolling inside Picker, Admin Dashboard, Member Portal, Docs, or Legal pages
        if (
          document.querySelector(
            ".sapphire-picker-page, .sapphire-dash-shell, .sapphire-portal-page, .sapphire-legal-page, .sapphire-docs-page"
          )
        ) {
          return true;
        }
        let el = node;
        while (el && el !== document.body && el !== document.documentElement) {
          if (el.hasAttribute?.("data-lenis-prevent")) return true;
          const oy = window.getComputedStyle(el).overflowY;
          if ((oy === "auto" || oy === "scroll") && el.scrollHeight > el.clientHeight) {
            return true;
          }
          el = el.parentElement;
        }
        return false;
      },
    });

    lenisRef.current = lenis;

    const onLenisScroll = () => {
      ScrollTrigger.update();
    };

    lenis.on("scroll", onLenisScroll);

    const tick = (time) => {
      lenis.raf(time * 1000);
    };

    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);

    const onResize = () => ScrollTrigger.refresh();
    window.addEventListener("resize", onResize, { passive: true });

    return () => {
      window.removeEventListener("resize", onResize);
      gsap.ticker.remove(tick);
      lenis.off("scroll", onLenisScroll);
      lenis.destroy();
      lenisRef.current = null;
    };
  }, []);

  const scrollTo = useCallback((target, options = {}) => {
    if (
      lenisRef.current &&
      !document.querySelector(
        ".sapphire-picker-page, .sapphire-dash-shell, .sapphire-portal-page, .sapphire-legal-page, .sapphire-docs-page"
      )
    ) {
      lenisRef.current.scrollTo(target, {
        duration: 1.35,
        easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
        ...options,
      });
    } else if (typeof target === "string") {
      document.querySelector(target)?.scrollIntoView({ behavior: "smooth" });
    } else if (typeof target === "number") {
      window.scrollTo({ top: target, behavior: "smooth" });
    }
  }, []);

  const getLenis = useCallback(() => lenisRef.current, []);

  return (
    <SmoothScrollContext.Provider value={{ scrollTo, getLenis }}>
      {children}
    </SmoothScrollContext.Provider>
  );
}