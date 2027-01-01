import React, { useEffect, useRef, useState } from 'react';
import { resolveEffectiveWeather } from '../utils/webSettings';

function createParticle(mode, w, h, randomPos = false) {
  if (mode === 'spring') {
    const isPetal = Math.random() > 0.35;
    return {
      x: randomPos ? Math.random() * w : -24 - Math.random() * 60,
      y: Math.random() * h,
      vx: 1.4 + Math.random() * 1.4,
      vy: (Math.random() - 0.35) * 0.45,
      phase: Math.random() * Math.PI * 2,
      size: isPetal ? 3.5 + Math.random() * 3.5 : 1.5 + Math.random() * 1.5,
      rot: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 0.03,
      isPetal,
      alpha: isPetal ? 0.5 + Math.random() * 0.3 : 0.4 + Math.random() * 0.25,
    };
  }
  if (mode === 'rain') {
    return {
      x: Math.random() * (w + 140) - 70,
      y: randomPos ? Math.random() * h : -28 - Math.random() * 100,
      len: 12 + Math.random() * 14,
      vy: 8.5 + Math.random() * 4.5,
      vx: 1.1 + Math.random() * 0.6,
      alpha: 0.18 + Math.random() * 0.22,
    };
  }
  if (mode === 'sun') {
    return {
      x: w * 0.45 + Math.random() * (w * 0.55),
      y: Math.random() * (h * 0.72),
      r: 1.1 + Math.random() * 1.6,
      vx: -0.08 - Math.random() * 0.14,
      vy: 0.06 + Math.random() * 0.12,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.28 + Math.random() * 0.34,
    };
  }
  if (mode === 'snow') {
    return {
      x: Math.random() * w,
      y: randomPos ? Math.random() * h : -15 - Math.random() * 60,
      r: 1.6 + Math.random() * 2.2,
      vy: 0.55 + Math.random() * 0.9,
      drift: Math.random() * Math.PI * 2,
      alpha: 0.38 + Math.random() * 0.38,
    };
  }
  // autumn
  const hues = ['#f59e0b', '#ea580c', '#dc2626', '#f5c418'];
  return {
    x: Math.random() * w,
    y: randomPos ? Math.random() * h : -24 - Math.random() * 80,
    vy: 0.8 + Math.random() * 1.0,
    vx: (Math.random() - 0.3) * 0.5,
    phase: Math.random() * Math.PI * 2,
    rot: Math.random() * Math.PI * 2,
    rotSpeed: (Math.random() - 0.5) * 0.035,
    size: 4.5 + Math.random() * 4,
    color: hues[Math.floor(Math.random() * hues.length)],
    alpha: 0.5 + Math.random() * 0.32,
  };
}

export default function WeatherCanvas({ mode = 'auto', hideOnHero = false }) {
  const canvasRef = useRef(null);
  const [heroHidden, setHeroHidden] = useState(hideOnHero);
  const resolvedMode = resolveEffectiveWeather(mode);

  useEffect(() => {
    if (!hideOnHero) {
      setHeroHidden(false);
      return undefined;
    }
    let rafCheck = 0;
    const checkScroll = () => {
      rafCheck = 0;
      const heroEl = document.querySelector('.fa-hero-scroll-stage');
      const heroH = heroEl ? heroEl.offsetHeight : window.innerHeight * 0.85;
      setHeroHidden(window.scrollY < Math.max(240, heroH - 120));
    };
    checkScroll();
    const onScroll = () => {
      if (!rafCheck) rafCheck = requestAnimationFrame(checkScroll);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      if (rafCheck) cancelAnimationFrame(rafCheck);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [hideOnHero]);

  useEffect(() => {
    if (!resolvedMode || resolvedMode === 'off' || heroHidden) return undefined;
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let rafId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let isHidden = typeof document !== 'undefined' && document.hidden;

    const getParticleCount = () => {
      if (resolvedMode === 'sun') return 6;
      return window.innerWidth < 768 ? 6 : 14;
    };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize, { passive: true });

    const count = getParticleCount();
    const particles = Array.from({ length: count }, () =>
      createParticle(resolvedMode, width, height, true)
    );

    let tick = 0;
    const draw = () => {
      if (isHidden) {
        rafId = 0;
        return;
      }
      tick += 0.016;
      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];

        if (resolvedMode === 'spring') {
          p.x += p.vx + Math.sin(tick * 1.2 + p.phase) * 0.55;
          p.y += p.vy + Math.sin(tick * 1.8 + p.phase) * 0.4;
          p.rot += p.rotSpeed;

          if (p.x > width + 24 || p.y < -24 || p.y > height + 24) {
            particles[i] = createParticle('spring', width, height, false);
            continue;
          }

          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.globalAlpha = p.alpha;
          ctx.fillStyle = p.isPetal ? '#fbcfe8' : '#f5c418';
          ctx.beginPath();
          if (p.isPetal) {
            ctx.ellipse(0, 0, p.size, p.size * 0.52, 0, 0, Math.PI * 2);
          } else {
            ctx.arc(0, 0, p.size, 0, Math.PI * 2);
          }
          ctx.fill();
          ctx.restore();
        } else if (resolvedMode === 'rain') {
          p.x += p.vx;
          p.y += p.vy;
          if (p.y > height + 24) {
            particles[i] = createParticle('rain', width, height, false);
            continue;
          }
          ctx.strokeStyle = `rgba(147, 197, 253, ${p.alpha})`;
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x + p.vx * 1.5, p.y + p.len);
          ctx.stroke();
        } else if (resolvedMode === 'sun') {
          p.x += p.vx + Math.sin(tick * 0.8 + p.phase) * 0.08;
          p.y += p.vy;
          if (p.y > height * 0.82 || p.x < width * 0.25) {
            particles[i] = createParticle('sun', width, height, true);
            continue;
          }
          ctx.fillStyle = `rgba(245, 196, 24, ${(p.alpha * (0.65 + 0.35 * Math.sin(tick * 1.6 + p.phase))).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
        } else if (resolvedMode === 'snow') {
          p.y += p.vy;
          p.x += Math.sin(tick * 1.0 + p.drift) * 0.45;
          if (p.y > height + 15) {
            particles[i] = createParticle('snow', width, height, false);
            continue;
          }
          ctx.fillStyle = `rgba(241, 245, 249, ${p.alpha})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
        } else if (resolvedMode === 'autumn') {
          p.y += p.vy;
          p.x += p.vx + Math.sin(tick * 1.3 + p.phase) * 0.55;
          p.rot += p.rotSpeed;
          if (p.y > height + 20) {
            particles[i] = createParticle('autumn', width, height, false);
            continue;
          }
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.globalAlpha = p.alpha;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.moveTo(0, -p.size);
          ctx.quadraticCurveTo(p.size * 0.85, -p.size * 0.2, 0, p.size);
          ctx.quadraticCurveTo(-p.size * 0.85, -p.size * 0.2, 0, -p.size);
          ctx.fill();
          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(draw);
    };

    const onVisibility = () => {
      isHidden = document.hidden;
      if (!isHidden && !rafId) {
        rafId = requestAnimationFrame(draw);
      } else if (isHidden && rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    if (!isHidden) {
      rafId = requestAnimationFrame(draw);
    }

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [resolvedMode, heroHidden]);

  if (!resolvedMode || resolvedMode === 'off' || heroHidden) return null;

  return (
    <>
      {resolvedMode === 'sun' && <div className="fa-sun-ambient" aria-hidden="true" />}
      <canvas
        ref={canvasRef}
        className="sapphire-weather-canvas"
        aria-hidden="true"
      />
    </>
  );
}
