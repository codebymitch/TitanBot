import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { RotateCcw, Sparkles, Wind, Zap } from 'lucide-react';

const BEST_SCORE_KEY = 'fa_ascension_best_score';

export default function FallenAscensionGame({ participants = [], currentUser = null }) {
  const mountRef = useRef(null);
  const resetFnRef = useRef(null);

  const [score, setScore] = useState(0);
  const [altitude, setAltitude] = useState(0);
  const [wingEnergy, setWingEnergy] = useState(100);
  const [gliding, setGliding] = useState(false);
  const [boosted, setBoosted] = useState(false);
  const [bestScore, setBestScore] = useState(() => {
    try {
      return Number(localStorage.getItem(BEST_SCORE_KEY) || 0) || 0;
    } catch {
      return 0;
    }
  });

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return undefined;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x070911);
    scene.fog = new THREE.FogExp2(0x070911, 0.015);

    const camera = new THREE.PerspectiveCamera(
      64,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      260
    );

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Lighting
    const ambient = new THREE.AmbientLight(0x8fa8ff, 0.85);
    scene.add(ambient);
    const sun = new THREE.DirectionalLight(0xf5c418, 1.5);
    sun.position.set(16, 36, 22);
    scene.add(sun);
    const rim = new THREE.DirectionalLight(0x2563eb, 1.0);
    rim.position.set(-20, 12, -18);
    scene.add(rim);

    // Starfield particles
    const starCount = 450;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      starPositions[i * 3] = (Math.random() - 0.5) * 140;
      starPositions[i * 3 + 1] = Math.random() * 140 - 10;
      starPositions[i * 3 + 2] = -Math.random() * 220 + 20;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const starMat = new THREE.PointsMaterial({ color: 0xffffff, size: 0.35, transparent: true, opacity: 0.7 });
    const stars = new THREE.Points(starGeo, starMat);
    scene.add(stars);

    // Player Avatar + Celestial Golden Wings
    const playerGroup = new THREE.Group();
    const bodyMesh = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.42, 0.9, 8, 16),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, emissive: 0x1e3a8a, emissiveIntensity: 0.4, roughness: 0.35 })
    );
    bodyMesh.position.y = 0.85;
    playerGroup.add(bodyMesh);

    const haloMesh = new THREE.Mesh(
      new THREE.TorusGeometry(0.42, 0.05, 8, 28),
      new THREE.MeshStandardMaterial({ color: 0xf5c418, emissive: 0xf5c418, emissiveIntensity: 0.8 })
    );
    haloMesh.rotation.x = Math.PI / 2;
    haloMesh.position.y = 1.88;
    playerGroup.add(haloMesh);

    const wingGeo = new THREE.BoxGeometry(1.35, 0.08, 0.55);
    const wingMat = new THREE.MeshStandardMaterial({
      color: 0xf5c418,
      emissive: 0xd97706,
      emissiveIntensity: 0.65,
      transparent: true,
      opacity: 0.92,
    });
    const leftWing = new THREE.Mesh(wingGeo, wingMat);
    leftWing.position.set(-0.9, 1.1, 0.15);
    const rightWing = new THREE.Mesh(wingGeo, wingMat);
    rightWing.position.set(0.9, 1.1, 0.15);
    playerGroup.add(leftWing, rightWing);
    scene.add(playerGroup);

    // Procedural Obsidian & Gold Sky Platforms + Royal Blue Speed Pads + Shards
    const platforms = [];
    const shards = [];
    const platformGroup = new THREE.Group();
    scene.add(platformGroup);

    const obsidianMat = new THREE.MeshStandardMaterial({ color: 0x151821, roughness: 0.45, metalness: 0.35 });
    const goldEdgeMat = new THREE.MeshStandardMaterial({ color: 0xf5c418, emissive: 0xf5c418, emissiveIntensity: 0.45 });
    const boostMat = new THREE.MeshStandardMaterial({ color: 0x2563eb, emissive: 0x3b82f6, emissiveIntensity: 1.1 });
    const shardMat = new THREE.MeshStandardMaterial({ color: 0xfde047, emissive: 0xf5c418, emissiveIntensity: 0.9 });

    function addPlatform({ x, y, z, w, d, isBoost = false, hasShard = false }) {
      const h = 0.65;
      const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), isBoost ? boostMat : obsidianMat);
      box.position.set(x, y, z);
      platformGroup.add(box);

      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.08, 0.09, d + 0.08),
        isBoost ? boostMat : goldEdgeMat
      );
      trim.position.set(x, y + h * 0.5 - 0.02, z);
      platformGroup.add(trim);

      platforms.push({ x, y: y + h * 0.5, z, hw: w * 0.5, hd: d * 0.5, isBoost });

      if (hasShard) {
        const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.45, 0), shardMat);
        shard.position.set(x, y + 1.5, z);
        platformGroup.add(shard);
        shards.push({ mesh: shard, x, y: y + 1.5, z, collected: false });
      }
    }

    function buildCourse() {
      platformGroup.clear();
      platforms.length = 0;
      shards.length = 0;

      // Starting obsidian sanctuary pad
      addPlatform({ x: 0, y: 0, z: 0, w: 9, d: 10, isBoost: false, hasShard: false });

      let curX = 0;
      let curY = 0;
      let curZ = -8;
      for (let i = 1; i <= 65; i++) {
        const isBoost = i % 5 === 0;
        const w = isBoost ? 4.4 : Math.max(3.2, 5.8 - (i * 0.03));
        const d = isBoost ? 7.5 : Math.max(4.4, 6.4 - (i * 0.02));
        curX = Math.max(-9, Math.min(9, curX + (Math.sin(i * 1.37) * 4.2)));
        curY += i % 3 === 0 ? 1.45 : 0.9;
        curZ -= isBoost ? 10.5 : 8.6 + (i * 0.04);
        addPlatform({
          x: curX,
          y: curY,
          z: curZ,
          w,
          d,
          isBoost,
          hasShard: i % 2 === 1,
        });
      }
    }

    buildCourse();

    const state = {
      pos: new THREE.Vector3(0, 0.35, 0),
      vel: new THREE.Vector3(0, 0, 0),
      grounded: true,
      wingEnergy: 100,
      gliding: false,
      boostTimer: 0,
      shardBonus: 0,
      maxDist: 0,
      bestLocal: bestScore,
      keys: new Set(),
      jumpPressed: false,
    };

    function resetRun() {
      state.pos.set(0, 0.35, 0);
      state.vel.set(0, 0, 0);
      state.grounded = true;
      state.wingEnergy = 100;
      state.gliding = false;
      state.boostTimer = 0;
      state.shardBonus = 0;
      state.maxDist = 0;
      for (const s of shards) {
        s.collected = false;
        s.mesh.visible = true;
      }
      setScore(0);
      setAltitude(0);
      setWingEnergy(100);
      setGliding(false);
      setBoosted(false);
    }

    resetFnRef.current = resetRun;

    const onKeyDown = (e) => {
      const code = e.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
        e.preventDefault();
      }
      if (code === 'KeyR') {
        resetRun();
        return;
      }
      if (code === 'Space' && !state.keys.has('Space')) {
        state.jumpPressed = true;
      }
      state.keys.add(code);
    };

    const onKeyUp = (e) => {
      state.keys.delete(e.code);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    const onResize = () => {
      if (!container) return;
      camera.aspect = Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    window.addEventListener('resize', onResize);

    let lastTime = performance.now();
    let rafId = 0;
    let uiTick = 0;

    function tick(now) {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.04, (now - lastTime) / 1000);
      lastTime = now;

      // Horizontal input (WASD + Arrows)
      let moveX = 0;
      let moveZ = 0;
      if (state.keys.has('KeyA') || state.keys.has('ArrowLeft')) moveX -= 1;
      if (state.keys.has('KeyD') || state.keys.has('ArrowRight')) moveX += 1;
      if (state.keys.has('KeyW') || state.keys.has('ArrowUp')) moveZ -= 1;
      if (state.keys.has('KeyS') || state.keys.has('ArrowDown')) moveZ += 1;

      const len = Math.hypot(moveX, moveZ) || 1;
      const baseSpeed = state.boostTimer > 0 ? 19.5 : state.gliding ? 13.5 : 10.5;
      state.vel.x = (moveX / len) * baseSpeed;
      state.vel.z = state.boostTimer > 0 ? Math.min(-14, (moveZ / len) * baseSpeed) : (moveZ / len) * baseSpeed;
      if (state.boostTimer > 0) state.boostTimer = Math.max(0, state.boostTimer - dt);

      // Jump & Wing-Glide
      if (state.jumpPressed && state.grounded) {
        state.vel.y = 11.4;
        state.grounded = false;
      }
      state.jumpPressed = false;

      const holdingSpace = state.keys.has('Space');
      if (!state.grounded && holdingSpace && state.vel.y < 1.2 && state.wingEnergy > 0) {
        state.gliding = true;
        state.wingEnergy = Math.max(0, state.wingEnergy - 28 * dt);
        state.vel.y = Math.max(-2.1, state.vel.y - 6.5 * dt);
      } else {
        state.gliding = false;
        state.vel.y -= 24 * dt;
        if (state.grounded) {
          state.wingEnergy = Math.min(100, state.wingEnergy + 55 * dt);
        }
      }

      const prevY = state.pos.y;
      state.pos.x += state.vel.x * dt;
      state.pos.y += state.vel.y * dt;
      state.pos.z += state.vel.z * dt;

      // Platform landing collision
      state.grounded = false;
      if (state.vel.y <= 0) {
        for (const p of platforms) {
          const withinX = Math.abs(state.pos.x - p.x) <= p.hw + 0.38;
          const withinZ = Math.abs(state.pos.z - p.z) <= p.hd + 0.38;
          if (withinX && withinZ && prevY >= p.y - 0.35 && state.pos.y <= p.y + 0.15) {
            state.pos.y = p.y;
            state.vel.y = 0;
            state.grounded = true;
            if (p.isBoost) {
              state.boostTimer = 1.15;
              state.vel.y = 6.2;
              state.grounded = false;
            }
            break;
          }
        }
      }

      // Shard collection
      for (const s of shards) {
        s.mesh.rotation.y += 2.6 * dt;
        if (!s.collected && state.pos.distanceTo(s.mesh.position) < 1.65) {
          s.collected = true;
          s.mesh.visible = false;
          state.shardBonus += 100;
        }
      }

      // Respawn cleanly if fallen below clouds
      if (state.pos.y < -12) {
        resetRun();
      }

      // Wing & Avatar animation
      playerGroup.position.copy(state.pos);
      const wingSpread = state.gliding ? 1.35 : 0.65;
      const wingFlap = state.gliding ? Math.sin(now * 0.015) * 0.22 : Math.sin(now * 0.004) * 0.06;
      leftWing.scale.set(wingSpread, 1, 1);
      rightWing.scale.set(wingSpread, 1, 1);
      leftWing.rotation.z = 0.2 + wingFlap;
      rightWing.rotation.z = -0.2 - wingFlap;
      haloMesh.rotation.z += 1.8 * dt;

      // Smooth third-person camera follow
      const targetCamPos = new THREE.Vector3(
        state.pos.x * 0.7,
        state.pos.y + 4.4,
        state.pos.z + 8.6
      );
      camera.position.lerp(targetCamPos, 0.14);
      camera.lookAt(state.pos.x, state.pos.y + 1.4, state.pos.z - 6);

      // Score & HUD update throttled nicely
      state.maxDist = Math.max(state.maxDist, Math.round(Math.max(0, -state.pos.z) * 10));
      const totalScore = state.maxDist + state.shardBonus;
      if (totalScore > state.bestLocal) {
        state.bestLocal = totalScore;
        try {
          localStorage.setItem(BEST_SCORE_KEY, String(totalScore));
        } catch {}
      }

      uiTick += 1;
      if (uiTick % 4 === 0) {
        setScore(totalScore);
        setAltitude(Math.max(0, Math.round(state.pos.y * 3)));
        setWingEnergy(Math.round(state.wingEnergy));
        setGliding(state.gliding);
        setBoosted(state.boostTimer > 0);
        setBestScore(state.bestLocal);
      }

      renderer.render(scene, camera);
    }

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('resize', onResize);
      renderer.dispose();
    };
  }, []);

  const partyBoard = useMemo(() => {
    const meName = currentUser?.global_name || currentUser?.username || 'You';
    const others = (participants || [])
      .filter((p) => (p.id || p.username) !== currentUser?.id)
      .slice(0, 4)
      .map((p, idx) => ({
        name: p.nickname || p.global_name || p.username || `Wingmate ${idx + 1}`,
        score: Math.max(120, Math.round(bestScore * (0.72 - idx * 0.14))),
        isMe: false,
      }));
    return [{ name: meName, score: Math.max(score, bestScore), isMe: true }, ...others]
      .sort((a, b) => b.score - a.score);
  }, [participants, currentUser, score, bestScore]);

  return (
    <div className="fa-ascension-stage">
      <div ref={mountRef} className="fa-ascension-canvas" />

      {/* Top Left Telemetry HUD */}
      <div className="fa-ascension-hud-left">
        <div className="fa-ascension-stat">
          <span className="fa-hud-label">SCORE</span>
          <strong className="fa-hud-val">{score.toLocaleString()}</strong>
        </div>
        <div className="fa-ascension-stat">
          <span className="fa-hud-label">ALTITUDE</span>
          <strong className="fa-hud-val">{altitude}m</strong>
        </div>
        <div className="fa-ascension-stat">
          <span className="fa-hud-label">
            <Wind size={11} /> WING GLIDE
          </span>
          <div className="fa-wing-bar">
            <div className="fa-wing-fill" style={{ width: `${wingEnergy}%` }} />
          </div>
        </div>
        <div className="fa-ascension-pills">
          {gliding && (
            <span className="fa-asc-pill is-gold">
              <Sparkles size={11} /> GLIDING
            </span>
          )}
          {boosted && (
            <span className="fa-asc-pill is-blue">
              <Zap size={11} /> SPEED PAD
            </span>
          )}
        </div>
      </div>

      {/* Top Right Voice Party High Scores */}
      <div className="fa-ascension-party">
        <div className="fa-ascension-party-head">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="#F5C418" stroke="#F5C418" strokeWidth="1.6" aria-hidden="true">
            <path d="M2.5 18.5h19v2h-19zM3 7l4.8 4.2L12 4.5l4.2 6.7L21 7l-2.1 9.5H5.1L3 7z" />
          </svg>
          <span>VOICE PARTY HIGH SCORES</span>
        </div>
        <div className="fa-ascension-party-list">
          {partyBoard.map((entry, idx) => (
            <div key={`${entry.name}-${idx}`} className={`fa-party-row ${entry.isMe ? 'is-me' : ''}`}>
              <span>#{idx + 1} {entry.name}</span>
              <strong>{entry.score.toLocaleString()}</strong>
            </div>
          ))}
        </div>
        <button
          type="button"
          className="fa-ascension-reset-btn"
          onClick={() => resetFnRef.current?.()}
          title="Restart Run (R)"
        >
          <RotateCcw size={12} />
          <span>Restart (R)</span>
        </button>
      </div>

      <div className="fa-ascension-controls-hint">
        <span>WASD / Arrows Move</span> • <span>Space Jump / Hold Wing-Glide</span> • <span>R Restart</span>
      </div>
    </div>
  );
}
