import React, { useEffect, useRef } from 'react';

function createParticle(mode, w, h, randomPos = false) {
  if (mode === 'spring') {
    const isPetal = Math.random() > 0.35;
    return {
      x: randomPos ? Math.random() * w : -24 - Math.random() * 80,
      y: Math.random() * h,
      vx: 1.8 + Math.random() * 2.1,
      vy: (Math.random() - 0.35) * 0.65,
      phase: Math.random() * Math.PI * 2,
      size: isPetal ? 4 + Math.random() * 5 : 1.5 + Math.random() * 2,
      rot: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 0.04,
      isPetal,
      alpha: isPetal ? 0.55 + Math.random() * 0.35 : 0.45 + Math.random() * 0.3,
    };
  }
  if (mode === 'rain') {
    return {
      x: Math.random() * (w + 180) - 90,
      y: randomPos ? Math.random() * h : -30 - Math.random() * 140,
      len: 14 + Math.random() * 18,
      vy: 9.5 + Math.random() * 6,
      vx: 1.4 + Math.random() * 0.8,
      alpha: 0.16 + Math.random() * 0.24,
    };
  }
  if (mode === 'sun') {
    return {
      x: Math.random() * w,
      y: Math.random() * h,
      r: 1.2 + Math.random() * 2.6,
      vx: (Math.random() - 0.4) * 0.24,
      vy: -0.15 - Math.random() * 0.25,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.2 + Math.random() * 0.42,
    };
  }
  if (mode === 'snow') {
    return {
      x: Math.random() * w,
      y: randomPos ? Math.random() * h : -15 - Math.random() * 80,
      r: 1.4 + Math.random() * 2.8,
      vy: 0.6 + Math.random() * 1.15,
      drift: Math.random() * Math.PI * 2,
      alpha: 0.35 + Math.random() * 0.45,
    };
  }
  // autumn
  const hues = ['#f59e0b', '#ea580c', '#dc2626', '#f5c418'];
  return {
    x: Math.random() * w,
    y: randomPos ? Math.random() * h : -25 - Math.random() * 100,
    vy: 0.9 + Math.random() * 1.2,
    vx: (Math.random() - 0.3) * 0.65,
    phase: Math.random() * Math.PI * 2,
    rot: Math.random() * Math.PI * 2,
    rotSpeed: (Math.random() - 0.5) * 0.045,
    size: 5 + Math.random() * 5,
    color: hues[Math.floor(Math.random() * hues.length)],
    alpha: 0.55 + Math.random() * 0.35,
  };
}

export default function WeatherCanvas({ mode = 'auto' }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const resolvedMode =
      mode === 'winter' ? 'snow' : mode === 'sunny' ? 'sun' : mode;
    if (!resolvedMode || resolvedMode === 'off') return undefined;
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let rafId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const count =
      resolvedMode === 'rain' ? 115 : resolvedMode === 'sun' ? 42 : resolvedMode === 'spring' ? 54 : 58;
    const particles = Array.from({ length: count }, () =>
      createParticle(resolvedMode, width, height, true)
    );

    let tick = 0;
    const draw = () => {
      tick += 0.016;
      ctx.clearRect(0, 0, width, height);

      if (resolvedMode === 'sun') {
        const g = ctx.createRadialGradient(width * 0.92, 0, 20, width * 0.78, height * 0.14, Math.max(width, height) * 0.75);
        g.addColorStop(0, 'rgba(245, 196, 24, 0.16)');
        g.addColorStop(0.42, 'rgba(245, 196, 24, 0.05)');
        g.addColorStop(1, 'rgba(245, 196, 24, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, width, height);

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let r = 0; r < 3; r++) {
          const offset = Math.sin(tick * 0.4 + r) * 28;
          const beam = ctx.createLinearGradient(width, 0, width * 0.25 + offset, height * 0.85);
          beam.addColorStop(0, 'rgba(255, 224, 120, 0.075)');
          beam.addColorStop(1, 'rgba(255, 224, 120, 0)');
          ctx.fillStyle = beam;
          ctx.beginPath();
          ctx.moveTo(width - r * 110, 0);
          ctx.lineTo(width - r * 110 + 90, 0);
          ctx.lineTo(width * (0.28 + r * 0.16) + offset, height);
          ctx.lineTo(width * (0.18 + r * 0.16) + offset, height);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      } else if (resolvedMode === 'rain') {
        const mist = ctx.createLinearGradient(0, height * 0.72, 0, height);
        mist.addColorStop(0, 'rgba(59, 130, 246, 0)');
        mist.addColorStop(1, 'rgba(59, 130, 246, 0.07)');
        ctx.fillStyle = mist;
        ctx.fillRect(0, height * 0.72, width, height * 0.28);
      }

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];

        if (resolvedMode === 'spring') {
          const gust = Math.sin(tick * 1.4 + p.phase) * 0.9;
          p.x += p.vx + gust;
          p.y += p.vy + Math.sin(tick * 2 + p.phase) * 0.55;
          p.rot += p.rotSpeed;

          if (p.x > width + 32 || p.y < -30 || p.y > height + 30) {
            particles[i] = createParticle('spring', width, height, false);
            continue;
          }

          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.globalAlpha = p.alpha;
          if (p.isPetal) {
            ctx.fillStyle = '#fbcfe8';
            ctx.beginPath();
            ctx.ellipse(0, 0, p.size, p.size * 0.56, 0, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.fillStyle = '#f5c418';
            ctx.beginPath();
            ctx.arc(0, 0, p.size, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        } else if (resolvedMode === 'rain') {
          p.x += p.vx;
          p.y += p.vy;
          if (p.y > height + 30) {
            particles[i] = createParticle('rain', width, height, false);
            continue;
          }
          ctx.strokeStyle = `rgba(147, 197, 253, ${p.alpha})`;
          ctx.lineWidth = 1.15;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x + p.vx * 1.6, p.y + p.len);
          ctx.stroke();
        } else if (resolvedMode === 'sun') {
          p.x += p.vx + Math.sin(tick + p.phase) * 0.12;
          p.y += p.vy;
          if (p.y < -12) p.y = height + 10;
          if (p.x < -12) p.x = width + 10;
          if (p.x > width + 12) p.x = -10;
          ctx.fillStyle = `rgba(245, 196, 24, ${p.alpha * (0.65 + 0.35 * Math.sin(tick * 2 + p.phase))})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
        } else if (resolvedMode === 'snow') {
          p.y += p.vy;
          p.x += Math.sin(tick * 1.1 + p.drift) * 0.55;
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
          p.x += p.vx + Math.sin(tick * 1.5 + p.phase) * 0.7;
          p.rot += p.rotSpeed;
          if (p.y > height + 25) {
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
          ctx.quadraticCurveTo(p.size * 0.9, -p.size * 0.2, 0, p.size);
          ctx.quadraticCurveTo(-p.size * 0.9, -p.size * 0.2, 0, -p.size);
          ctx.fill();
          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [mode]);

  if (!mode || mode === 'off') return null;

  return (
    <canvas
      ref={canvasRef}
      className="sapphire-weather-canvas"
      aria-hidden="true"
    />
  );
}
