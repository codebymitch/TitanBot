import React, { Suspense, lazy } from "react";
import HeroScrollMask from "../components/landing/HeroScrollMask";

const TwistingRibbon3D = lazy(() =>
  import("../components/landing/TwistingRibbon3D")
);

function RibbonSkeleton() {
  return (
    <section className="fa-ribbon-skeleton" aria-busy="true">
      <div className="fa-skeleton-block" style={{ width: 220, height: 14 }} />
      <div className="fa-skeleton-block" style={{ width: "min(620px, 85%)", height: 54 }} />
      <div className="fa-skeleton-block" style={{ width: "100%", height: 280 }} />
    </section>
  );
}

export default function LandingPage({ onDashboard, onAddToDiscord }) {
  return (
    <main className="fa-landing-root">
      <HeroScrollMask
        onDashboard={onDashboard}
        onAddToDiscord={onAddToDiscord}
      />

      <Suspense fallback={<RibbonSkeleton />}>
        <TwistingRibbon3D
          onDashboard={onDashboard}
          onAddToDiscord={onAddToDiscord}
        />
      </Suspense>

      <footer className="fa-home-footer">
        <span>FALLENANGEL · ENTERPRISE DISCORD MANAGEMENT</span>
        <span className="fa-status">
          <span className="fa-status-dot" aria-hidden="true" />
          SYSTEM ONLINE
        </span>
      </footer>
    </main>
  );
}
