import React, { Suspense, lazy, useEffect } from "react";
import HeroScrollMask from "../components/landing/HeroScrollMask";

const CylinderShowcase = lazy(() =>
  import("../components/landing/CylinderShowcase")
);

function ShowcaseSkeleton() {
  return (
    <section className="fa-ribbon-skeleton" aria-busy="true">
      <div className="fa-skeleton-block" style={{ width: 220, height: 14 }} />
      <div className="fa-skeleton-block" style={{ width: "min(620px, 85%)", height: 54 }} />
      <div className="fa-skeleton-block" style={{ width: "100%", height: 280 }} />
    </section>
  );
}

export default function LandingPage({ onDashboard, onAddToDiscord, onNavigateLegal, onNavigatePricing }) {
  useEffect(() => {
    document.documentElement.classList.add("no-scrollbar");
    document.body.classList.add("no-scrollbar");
    return () => {
      document.documentElement.classList.remove("no-scrollbar");
      document.body.classList.remove("no-scrollbar");
    };
  }, []);

  return (
    <main className="fa-landing-root">
      <HeroScrollMask
        onDashboard={onDashboard}
        onAddToDiscord={onAddToDiscord}
        onPricing={onNavigatePricing}
      />

      <Suspense fallback={<ShowcaseSkeleton />}>
        <CylinderShowcase
          onDashboard={onDashboard}
          onAddToDiscord={onAddToDiscord}
        />
      </Suspense>

      <footer className="fa-home-footer">
        <span>© 2026 FALLEN ANGEL · ALL-IN-ONE DISCORD BOT</span>
        <div className="fa-footer-links">
          <a
            href="/pricing"
            onClick={(e) => {
              if (onNavigatePricing) {
                e.preventDefault();
                onNavigatePricing();
              }
            }}
          >
            Pricing
          </a>
          <a href="/docs">Docs</a>
          <a
            href="/commands.json"
            target="_blank"
            rel="noreferrer"
          >
            commands.json
          </a>
          <button
            type="button"
            onClick={() => onNavigateLegal?.("terms")}
          >
            Terms
          </button>
          <button
            type="button"
            onClick={() => onNavigateLegal?.("privacy")}
          >
            Privacy
          </button>
          <span className="fa-status">
            <span className="fa-status-dot" aria-hidden="true" />
            SYSTEM ONLINE
          </span>
        </div>
      </footer>
    </main>
  );
}
