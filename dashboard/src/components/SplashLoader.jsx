import React, { useEffect, useState } from 'react';

const DEFAULT_STAGES = [
  { progress: 28, label: 'Connecting to Discord...' },
  { progress: 64, label: 'Verifying session & permissions...' },
  { progress: 88, label: 'Syncing server data...' },
];

export default function SplashLoader({ stage = null }) {
  const [stepIdx, setStepIdx] = useState(0);

  useEffect(() => {
    const t1 = setTimeout(() => setStepIdx(1), 420);
    const t2 = setTimeout(() => setStepIdx(2), 1100);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, []);

  const current = DEFAULT_STAGES[stepIdx] || DEFAULT_STAGES[0];
  const label = stage || current.label;

  return (
    <div className="loading-screen" role="status" aria-live="polite">
      <div className="fa-splash-card">
        <div className="fa-splash-emblem">
          <img src="/assets/fallenangel-wings.webp" alt="Fallen Angel emblem" />
        </div>
        <div className="loading-logo">FALLEN ANGEL</div>
        <div className="fa-splash-bar-track" aria-hidden="true">
          <div className="fa-splash-bar-fill" style={{ width: `${current.progress}%` }} />
        </div>
        <div className="fa-splash-stage">{label}</div>
      </div>
    </div>
  );
}
