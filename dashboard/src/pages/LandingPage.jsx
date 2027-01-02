import React, { Suspense, lazy, useEffect } from "react";
import HeroScrollMask from "../components/landing/HeroScrollMask";
import PublicFooter from "../components/PublicFooter";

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

export default function LandingPage({ onDashboard, onAddToDiscord, onNavigateLegal, onNavigatePricing, onNavigate }) {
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
        onNavigate={onNavigate}
      />

      <Suspense fallback={<ShowcaseSkeleton />}>
        <CylinderShowcase
          onDashboard={onDashboard}
          onAddToDiscord={onAddToDiscord}
        />
      </Suspense>

      <PublicFooter
        onNavigate={(path) => {
          if (onNavigate) return onNavigate(path);
          if (path === "/terms") return onNavigateLegal?.("terms");
          if (path === "/privacy") return onNavigateLegal?.("privacy");
          if (path === "/pricing") return onNavigatePricing?.();
        }}
      />
    </main>
  );
}
