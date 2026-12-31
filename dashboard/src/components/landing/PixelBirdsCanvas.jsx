import React, { useEffect, useRef } from "react";
import { isAppReducedMotion } from "../../utils/webSettings";

/*
 * 12x9 pixel-art crow/raven wingbeat sprite frames.
 * '.' = transparent, '#' = crisp pixel block (white / silver-ice).
 * Bird faces LEFT so it flies naturally from right to left.
 */
const BIRD_FRAMES = [
  // Frame 0: Wings high upstroke
  [
    "......##....",
    ".....###....",
    "....####....",
    ".##..###....",
    "#########...",
    "..########..",
    "....###.##..",
    "............",
    "............",
  ],
  // Frame 1: Wings sweeping forward/down
  [
    "............",
    "....###.....",
    "...#####....",
    ".##.####....",
    "#########...",
    "..########..",
    "....###..#..",
    "............",
    "............",
  ],
  // Frame 2: Wings level glide
  [
    "............",
    "............",
    "....####....",
    ".##.######..",
    "###########.",
    "..#######...",
    ".....##.....",
    "............",
    "............",
  ],
  // Frame 3: Wings deep downstroke
  [
    "............",
    "............",
    ".##.........",
    "#########...",
    "..########..",
    "....#####...",
    "....####....",
    ".....###....",
    "......#.....",
  ],
  // Frame 4: Wings recovering from downstroke
  [
    "............",
    "............",
    ".##.........",
    "#########...",
    "..########..",
    "....#####...",
    ".....###....",
    ".....##.....",
    "............",
  ],
  // Frame 5: Wings rising glide
  [
    "............",
    ".....##.....",
    "....####....",
    ".##..####...",
    "#########...",
    "..########..",
    "....###.#...",
    "............",
    "............",
  ],
];

const FRAME_MAPS = BIRD_FRAMES.map((grid) => {
  const coords = [];
  for (let y = 0; y < grid.length; y++) {
    for (let x = 0; x < grid[y].length; x++) {
      if (grid[y][x] === "#") coords.push([x, y]);
    }
  }
  return coords;
});

function createBird(width, height, spawnAtRight = false) {
  const depth = Math.random(); // 0 = far, 1 = near
  const pixelSize = depth < 0.4 ? 2 : depth < 0.8 ? 3 : 4;
  const speed = 28 + depth * 56 + Math.random() * 18; // px / sec
  const alpha = 0.16 + depth * 0.46;

  return {
    x: spawnAtRight
      ? width + 30 + Math.random() * (width * 0.35)
      : Math.random() * (width + 120),
    y: height * (0.08 + Math.random() * 0.82),
    baseY: 0,
    pixelSize,
    speed,
    alpha,
    depth,
    phase: Math.random() * Math.PI * 2,
    flapSpeed: 6.5 + Math.random() * 4.5,
    glideAmp: 6 + depth * 12,
    glideFreq: 0.6 + Math.random() * 0.7,
    tint: depth > 0.72 ? "#f4f6ff" : depth > 0.35 ? "#dde2f4" : "#b8bfd8",
  };
}

export default function PixelBirdsCanvas({ className = "", density = 26 }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const reducedAtMount = isAppReducedMotion();

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = canvas.clientWidth || window.innerWidth;
      height = canvas.clientHeight || window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = false;
    };

    resize();

    const count = width < 640 ? Math.max(14, Math.floor(density * 0.6)) : density;
    const birds = Array.from({ length: count }, () => {
      const b = createBird(width, height, false);
      b.baseY = b.y;
      return b;
    });

    // Sort far-to-near for crisp depth layering
    birds.sort((a, b) => a.depth - b.depth);

    let pointerY = 0;
    let targetPointerY = 0;

    const onPointerMove = (e) => {
      targetPointerY = (e.clientY / Math.max(height, 1) - 0.5) * 18;
    };

    const onResize = () => {
      resize();
      for (const b of birds) {
        if (b.baseY > height) b.baseY = height * (0.1 + Math.random() * 0.8);
      }
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });

    let rafId = null;
    let lastTime = performance.now();
    let hidden = document.hidden;
    let inView = true;

    const drawFrame = (now) => {
      rafId = null;
      if (hidden || !inView) return;

      const reducedNow = isAppReducedMotion();
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      const t = now * 0.001;

      pointerY += (targetPointerY - pointerY) * 0.04;
      const scrollParallax = (window.scrollY || 0) * 0.06;

      ctx.clearRect(0, 0, width, height);
      ctx.imageSmoothingEnabled = false;

      for (let i = 0; i < birds.length; i++) {
        const b = birds[i];
        if (!reducedNow) {
          b.x -= b.speed * dt;
          if (b.x < -b.pixelSize * 14) {
            const reset = createBird(width, height, true);
            b.x = reset.x;
            b.baseY = reset.y;
            b.speed = reset.speed;
            b.phase = reset.phase;
          }
        }

        const bob = Math.sin(t * b.glideFreq + b.phase) * b.glideAmp;
        const parallaxY = ((pointerY - scrollParallax) * (0.25 + b.depth * 0.6)) % (height + 80);
        let drawY = b.baseY + bob + parallaxY;
        if (drawY < -40) drawY += height + 80;
        if (drawY > height + 40) drawY -= height + 80;

        const snapX = Math.round(b.x);
        const snapY = Math.round(drawY);

        const frameIndex = reducedNow
          ? 2
          : Math.floor((t * b.flapSpeed + b.phase) % FRAME_MAPS.length);
        const pixels = FRAME_MAPS[frameIndex];
        const ps = b.pixelSize;

        ctx.globalAlpha = b.alpha;
        ctx.fillStyle = b.tint;

        for (let p = 0; p < pixels.length; p++) {
          const [px, py] = pixels[p];
          ctx.fillRect(snapX + px * ps, snapY + py * ps, ps, ps);
        }
      }

      ctx.globalAlpha = 1;

      if (!reducedNow && !hidden && inView) {
        rafId = requestAnimationFrame(drawFrame);
      } else if (reducedAtMount) {
        // Rendered initial static frame when reduced motion is explicitly enabled
      }
    };

    const scheduleFrame = () => {
      if (rafId === null && !hidden && inView) {
        lastTime = performance.now();
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    const io = new IntersectionObserver(
      (entries) => {
        inView = Boolean(entries[0]?.isIntersecting);
        if (inView) scheduleFrame();
        else if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
      },
      { threshold: 0.01 }
    );
    io.observe(canvas);

    const onVisibility = () => {
      hidden = document.hidden;
      if (!hidden && inView) {
        scheduleFrame();
      } else if (hidden && rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    document.addEventListener("visibilitychange", onVisibility);

    drawFrame(lastTime);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      io.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [density]);

  return (
    <canvas
      ref={canvasRef}
      className={`fa-pixel-birds-canvas ${className}`}
      aria-hidden="true"
    />
  );
}
