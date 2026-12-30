import React, { useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Play, Rocket, RotateCcw } from "lucide-react";

const TRACK_HALF_W = 5.4;
const ARCH_COUNT = 18;
const ARCH_SPACING = 11;
const OBSTACLE_COUNT = 16;
const BOOST_COUNT = 5;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export default function VoidDrift3DGame() {
  const hostRef = useRef(null);
  const scoreDomRef = useRef(null);
  const distDomRef = useRef(null);
  const speedDomRef = useRef(null);

  const [gameState, setGameState] = useState("playing"); // 'playing' | 'crashed'
  const [finalScore, setFinalScore] = useState(0);
  const [finalDist, setFinalDist] = useState(0);
  const [bestScore, setBestScore] = useState(() => {
    try {
      return Number(localStorage.getItem("fa_void_drift_best") || "0");
    } catch {
      return 0;
    }
  });
  const [boostActive, setBoostActive] = useState(false);

  const stateRef = useRef("playing");
  stateRef.current = gameState;
  const bestRef = useRef(bestScore);
  bestRef.current = bestScore;

  const keysRef = useRef(new Set());
  const touchRef = useRef({ left: false, right: false, jump: false, pointerSteer: 0 });
  const resetFnRef = useRef(null);

  const triggerRestart = useCallback(() => {
    if (resetFnRef.current) resetFnRef.current();
  }, []);

  useEffect(() => {
    const prevent = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"]);
    const onKeyDown = (e) => {
      if (prevent.has(e.code)) e.preventDefault();
      keysRef.current.add(e.code);
      if ((e.code === "Space" || e.code === "Enter" || e.code === "KeyR") && stateRef.current === "crashed") {
        triggerRestart();
      }
    };
    const onKeyUp = (e) => keysRef.current.delete(e.code);
    const onBlur = () => keysRef.current.clear();

    window.addEventListener("keydown", onKeyDown, { passive: false });
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [triggerRestart]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: "high-performance",
        alpha: false,
      });
    } catch {
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x04050b, 1);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x04050b, 0.0135);

    const camera = new THREE.PerspectiveCamera(64, 16 / 9, 0.1, 220);
    camera.position.set(0, 3.1, 7.6);

    // Track disposable resources
    const geometries = [];
    const materials = [];
    const trackGeo = (g) => {
      geometries.push(g);
      return g;
    };
    const trackMat = (m) => {
      materials.push(m);
      return m;
    };

    // Lighting
    const ambient = new THREE.AmbientLight(0x8fa4ff, 0.85);
    scene.add(ambient);
    const keyLight = new THREE.DirectionalLight(0x38bdf8, 1.8);
    keyLight.position.set(4, 12, 8);
    scene.add(keyLight);
    const rimLight = new THREE.PointLight(0x5865f2, 3.5, 28);
    rimLight.position.set(0, 2.5, 2);
    scene.add(rimLight);

    // Floor & glowing neon rails
    const floorGeo = trackGeo(new THREE.PlaneGeometry(TRACK_HALF_W * 2.4, 240, 12, 48));
    const floorMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x1e294f,
        wireframe: true,
        transparent: true,
        opacity: 0.42,
      })
    );
    const floorGridA = new THREE.Mesh(floorGeo, floorMat);
    floorGridA.rotation.x = -Math.PI / 2;
    floorGridA.position.set(0, 0, -95);
    scene.add(floorGridA);

    const solidFloorGeo = trackGeo(new THREE.PlaneGeometry(TRACK_HALF_W * 2.4, 240));
    const solidFloorMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x060812,
        roughness: 0.85,
        metalness: 0.25,
      })
    );
    const solidFloor = new THREE.Mesh(solidFloorGeo, solidFloorMat);
    solidFloor.rotation.x = -Math.PI / 2;
    solidFloor.position.set(0, -0.04, -95);
    scene.add(solidFloor);

    // Side rails
    const railGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.18, 220));
    const railMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
    const leftRail = new THREE.Mesh(railGeo, railMat);
    leftRail.position.set(-TRACK_HALF_W - 0.35, 0.1, -90);
    const rightRail = new THREE.Mesh(railGeo, railMat);
    rightRail.position.set(TRACK_HALF_W + 0.35, 0.1, -90);
    scene.add(leftRail, rightRail);

    // Tunnel neon arches pool
    const archGroup = new THREE.Group();
    const archGeo = trackGeo(new THREE.TorusGeometry(8.2, 0.06, 6, 24, Math.PI));
    const archMatCyan = trackMat(new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.45 }));
    const archMatIndigo = trackMat(new THREE.MeshBasicMaterial({ color: 0x5865f2, transparent: true, opacity: 0.52 }));
    const arches = [];
    for (let i = 0; i < ARCH_COUNT; i++) {
      const arch = new THREE.Mesh(archGeo, i % 2 === 0 ? archMatCyan : archMatIndigo);
      arch.position.set(0, 0, -i * ARCH_SPACING);
      archGroup.add(arch);
      arches.push(arch);
    }
    scene.add(archGroup);

    // Cyber-craft player ship
    const craft = new THREE.Group();
    const bodyGeo = trackGeo(new THREE.ConeGeometry(0.62, 2.4, 4));
    bodyGeo.rotateX(-Math.PI / 2);
    bodyGeo.rotateZ(Math.PI / 4);
    const bodyMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        emissive: 0x1d4ed8,
        emissiveIntensity: 0.65,
        metalness: 0.85,
        roughness: 0.2,
      })
    );
    const hull = new THREE.Mesh(bodyGeo, bodyMat);
    hull.scale.set(1.2, 0.42, 1.0);
    craft.add(hull);

    const wingGeo = trackGeo(new THREE.BoxGeometry(2.35, 0.08, 0.65));
    const wingMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.45,
        metalness: 0.7,
        roughness: 0.25,
      })
    );
    const wings = new THREE.Mesh(wingGeo, wingMat);
    wings.position.set(0, -0.04, 0.42);
    craft.add(wings);

    const canopyGeo = trackGeo(new THREE.BoxGeometry(0.38, 0.22, 0.78));
    const canopyMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x7dd3fc }));
    const canopy = new THREE.Mesh(canopyGeo, canopyMat);
    canopy.position.set(0, 0.17, 0.05);
    craft.add(canopy);

    const thrusterGeo = trackGeo(new THREE.ConeGeometry(0.16, 0.72, 8));
    thrusterGeo.rotateX(Math.PI / 2);
    const thrusterMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
    const thrL = new THREE.Mesh(thrusterGeo, thrusterMat);
    thrL.position.set(-0.34, 0, 1.25);
    const thrR = new THREE.Mesh(thrusterGeo, thrusterMat);
    thrR.position.set(0.34, 0, 1.25);
    craft.add(thrL, thrR);

    craft.position.set(0, 0.65, 0);
    scene.add(craft);

    // Pooled obstacles (pillars & jumpable laser barriers)
    const pillarGeo = trackGeo(new THREE.BoxGeometry(1.45, 2.8, 1.45));
    const lowBarGeo = trackGeo(new THREE.BoxGeometry(3.4, 0.85, 0.85));
    const obsMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x2a0814,
        emissive: 0xf43f5e,
        emissiveIntensity: 1.1,
        roughness: 0.3,
      })
    );
    const obsWireMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xfda4af, wireframe: true }));
    const obstacles = [];

    for (let i = 0; i < OBSTACLE_COUNT; i++) {
      const isLow = i % 3 === 0;
      const mesh = new THREE.Mesh(isLow ? lowBarGeo : pillarGeo, obsMat);
      const wire = new THREE.Mesh(isLow ? lowBarGeo : pillarGeo, obsWireMat);
      wire.scale.set(1.02, 1.02, 1.02);
      mesh.add(wire);
      scene.add(mesh);

      obstacles.push({
        mesh,
        isLow,
        halfW: isLow ? 1.6 : 0.68,
        halfH: isLow ? 0.42 : 1.4,
        halfD: isLow ? 0.42 : 0.68,
        driftSpeed: i % 4 === 1 ? (Math.random() < 0.5 ? 2.2 : -2.2) : 0,
        z: -55 - i * 13,
      });
    }

    // Pooled boost pads
    const boostGeo = trackGeo(new THREE.BoxGeometry(1.8, 0.1, 3.2));
    const boostMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x34d399,
        transparent: true,
        opacity: 0.82,
      })
    );
    const boosts = [];
    for (let i = 0; i < BOOST_COUNT; i++) {
      const mesh = new THREE.Mesh(boostGeo, boostMat);
      scene.add(mesh);
      boosts.push({
        mesh,
        z: -48 - i * 38,
      });
    }

    function placeObstacle(obs, zPos) {
      obs.z = zPos;
      const laneX = (Math.random() * 2 - 1) * (TRACK_HALF_W - obs.halfW - 0.35);
      obs.mesh.position.set(laneX, obs.isLow ? 0.42 : 1.4, zPos);
    }

    function placeBoost(b, zPos) {
      b.z = zPos;
      const laneX = (Math.random() * 2 - 1) * (TRACK_HALF_W - 1.3);
      b.mesh.position.set(laneX, 0.06, zPos);
    }

    // Simulation state
    const sim = {
      x: 0,
      y: 0.65,
      vy: 0,
      vx: 0,
      baseSpeed: 38,
      boostTimer: 0,
      distance: 0,
      score: 0,
      grounded: true,
      jumpPressedPrev: false,
      gridOffset: 0,
      crashSpin: 0,
    };

    function resetSimulation() {
      sim.x = 0;
      sim.y = 0.65;
      sim.vy = 0;
      sim.vx = 0;
      sim.baseSpeed = 38;
      sim.boostTimer = 0;
      sim.distance = 0;
      sim.score = 0;
      sim.grounded = true;
      sim.crashSpin = 0;

      craft.position.set(0, 0.65, 0);
      craft.rotation.set(0, 0, 0);

      obstacles.forEach((obs, i) => placeObstacle(obs, -65 - i * 13.5));
      boosts.forEach((b, i) => placeBoost(b, -52 - i * 40));

      setBoostActive(false);
      setGameState("playing");
      stateRef.current = "playing";
    }

    resetFnRef.current = resetSimulation;
    resetSimulation();

    const resize = () => {
      const rect = host.getBoundingClientRect();
      const w = Math.max(300, rect.width);
      const h = Math.max(220, rect.height);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    let rafId = 0;
    let lastTime = performance.now();
    let hudSyncAccum = 0;

    const tick = (now) => {
      rafId = requestAnimationFrame(tick);
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

      if (stateRef.current === "playing") {
        const keys = keysRef.current;
        const touch = touchRef.current;

        let steer = touch.pointerSteer;
        if (keys.has("KeyA") || keys.has("ArrowLeft") || touch.left) steer -= 1;
        if (keys.has("KeyD") || keys.has("ArrowRight") || touch.right) steer += 1;
        steer = clamp(steer, -1, 1);

        const targetVx = steer * 13.5;
        sim.vx += (targetVx - sim.vx) * Math.min(1, dt * 14);
        sim.x = clamp(sim.x + sim.vx * dt, -TRACK_HALF_W + 0.75, TRACK_HALF_W - 0.75);

        const jumpHeld = keys.has("Space") || keys.has("KeyW") || keys.has("ArrowUp") || touch.jump;
        if (jumpHeld && !sim.jumpPressedPrev && sim.grounded) {
          sim.vy = 11.8;
          sim.grounded = false;
        }
        sim.jumpPressedPrev = jumpHeld;

        sim.vy -= 30 * dt;
        sim.y += sim.vy * dt;
        const hoverY = 0.65 + Math.sin(now * 0.008) * 0.05;
        if (sim.y <= 0.65) {
          sim.y = sim.grounded ? hoverY : 0.65;
          sim.vy = 0;
          sim.grounded = true;
        }

        // Progressive speed + boost
        sim.baseSpeed = Math.min(92, 38 + sim.distance * 0.015);
        if (sim.boostTimer > 0) {
          sim.boostTimer -= dt;
          if (sim.boostTimer <= 0) setBoostActive(false);
        }
        const activeSpeed = sim.baseSpeed * (sim.boostTimer > 0 ? 1.42 : 1);

        sim.distance += activeSpeed * dt;
        sim.score += activeSpeed * dt * (sim.boostTimer > 0 ? 2.5 : 1);

        // Scroll floor grid & arches
        sim.gridOffset = (sim.gridOffset + activeSpeed * dt) % 5;
        floorGridA.position.z = -95 + sim.gridOffset;

        for (const arch of arches) {
          arch.position.z += activeSpeed * dt;
          if (arch.position.z > 10) {
            arch.position.z -= ARCH_COUNT * ARCH_SPACING;
          }
        }

        // Move & check boosts
        for (const b of boosts) {
          b.z += activeSpeed * dt;
          b.mesh.position.z = b.z;
          if (
            Math.abs(b.z) < 2.1 &&
            Math.abs(b.mesh.position.x - sim.x) < 1.35 &&
            sim.y < 1.4
          ) {
            sim.boostTimer = 2.4;
            sim.score += 120;
            setBoostActive(true);
            placeBoost(b, b.z - BOOST_COUNT * 40);
          } else if (b.z > 10) {
            placeBoost(b, b.z - BOOST_COUNT * 40);
          }
        }

        // Move & check obstacles
        let crashed = false;
        const farZ = -OBSTACLE_COUNT * 13.5;
        for (const obs of obstacles) {
          obs.z += activeSpeed * dt;
          if (obs.driftSpeed !== 0) {
            obs.mesh.position.x += obs.driftSpeed * dt;
            if (Math.abs(obs.mesh.position.x) > TRACK_HALF_W - obs.halfW - 0.3) {
              obs.driftSpeed *= -1;
            }
          }
          obs.mesh.position.z = obs.z;

          // Tight collision box against craft
          const hitX = Math.abs(obs.mesh.position.x - sim.x) < obs.halfW + 0.56;
          const hitZ = Math.abs(obs.z) < obs.halfD + 0.72;
          const obsTop = obs.mesh.position.y + obs.halfH;
          const hitY = sim.y - 0.28 < obsTop;

          if (hitX && hitZ && hitY) {
            crashed = true;
            break;
          }

          if (obs.z > 10) {
            placeObstacle(obs, obs.z + farZ);
          }
        }

        // Craft transforms & camera tilt
        craft.position.set(sim.x, sim.y, 0);
        craft.rotation.z = -sim.vx * 0.045;
        craft.rotation.y = -sim.vx * 0.022;
        craft.rotation.x = sim.grounded ? 0 : clamp(sim.vy * 0.03, -0.35, 0.35);

        const thrScale = sim.boostTimer > 0 ? 1.55 + Math.random() * 0.35 : 0.95 + Math.random() * 0.2;
        thrL.scale.set(1, 1, thrScale);
        thrR.scale.set(1, 1, thrScale);

        rimLight.position.set(sim.x, sim.y + 1.5, 1.5);

        camera.position.x += (sim.x * 0.58 - camera.position.x) * Math.min(1, dt * 8);
        camera.position.y += (2.9 + (sim.y - 0.65) * 0.35 - camera.position.y) * Math.min(1, dt * 8);
        camera.rotation.z = -sim.vx * 0.012;
        const targetFov = sim.boostTimer > 0 ? 78 : 64 + (activeSpeed - 38) * 0.14;
        camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6);
        camera.updateProjectionMatrix();

        // Direct DOM HUD update at ~20fps for zero React reconciliation cost
        hudSyncAccum += dt;
        if (hudSyncAccum >= 0.05) {
          hudSyncAccum = 0;
          if (scoreDomRef.current) scoreDomRef.current.textContent = String(Math.floor(sim.score));
          if (distDomRef.current) distDomRef.current.textContent = `${Math.floor(sim.distance)}m`;
          if (speedDomRef.current) speedDomRef.current.textContent = `${Math.round(activeSpeed * 6.4)} km/h`;
        }

        if (crashed) {
          const roundedScore = Math.floor(sim.score);
          const roundedDist = Math.floor(sim.distance);
          if (scoreDomRef.current) scoreDomRef.current.textContent = String(roundedScore);
          if (distDomRef.current) distDomRef.current.textContent = `${roundedDist}m`;
          setFinalScore(roundedScore);
          setFinalDist(roundedDist);
          if (roundedScore > bestRef.current) {
            setBestScore(roundedScore);
            bestRef.current = roundedScore;
            try {
              localStorage.setItem("fa_void_drift_best", String(roundedScore));
            } catch {
              // ignore storage errors
            }
          }
          setGameState("crashed");
          stateRef.current = "crashed";
        }
      } else {
        // Gentle crash tumble animation
        sim.crashSpin += dt * 4.5;
        craft.rotation.z = sim.crashSpin;
        craft.rotation.x = sim.crashSpin * 0.5;
      }

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, []);

  const bindSteer = (dir) => ({
    onPointerDown: (e) => {
      e.preventDefault();
      touchRef.current[dir] = true;
    },
    onPointerUp: () => {
      touchRef.current[dir] = false;
    },
    onPointerLeave: () => {
      touchRef.current[dir] = false;
    },
    onPointerCancel: () => {
      touchRef.current[dir] = false;
    },
  });

  // Allow smooth horizontal drag steering directly on the 3D viewport
  const dragOriginXRef = useRef(null);
  const handleViewportPointerDown = (e) => {
    if (stateRef.current !== "playing") return;
    dragOriginXRef.current = e.clientX;
  };
  const handleViewportPointerMove = (e) => {
    if (dragOriginXRef.current === null || stateRef.current !== "playing") return;
    const dx = e.clientX - dragOriginXRef.current;
    touchRef.current.pointerSteer = clamp(dx / 70, -1, 1);
  };
  const handleViewportPointerUp = () => {
    dragOriginXRef.current = null;
    touchRef.current.pointerSteer = 0;
  };

  return (
    <>
      <div className="fa-game-toolbar">
        <div className="fa-game-meta">
          <span className="fa-game-badge">THREE.JS WEBGL 60FPS</span>
          <strong style={{ fontSize: 13 }}>Void Drift 3D</strong>
          {boostActive && (
            <span
              className="fa-game-badge"
              style={{
                background: "rgba(52, 211, 153, 0.18)",
                borderColor: "rgba(52, 211, 153, 0.5)",
                color: "#6ee7b7",
              }}
            >
              HYPER BOOST 2.5x
            </span>
          )}
        </div>

        <div className="fa-game-controls-group">
          <span className="fa-game-badge">BEST: {bestScore}</span>
          <button type="button" className="fa-pill-btn" onClick={triggerRestart}>
            <RotateCcw size={13} />
            Restart
          </button>
        </div>
      </div>

      <div
        ref={hostRef}
        className="fa-canvas-viewport"
        onPointerDown={handleViewportPointerDown}
        onPointerMove={handleViewportPointerMove}
        onPointerUp={handleViewportPointerUp}
        onPointerCancel={handleViewportPointerUp}
      >
        <div className="fa-hud-strip">
          <div className="fa-hud-card">
            <div className="fa-hud-label">Score</div>
            <div ref={scoreDomRef} className="fa-hud-val">
              0
            </div>
          </div>
          <div className="fa-hud-card">
            <div className="fa-hud-label">Distance</div>
            <div ref={distDomRef} className="fa-hud-val">
              0m
            </div>
          </div>
          <div className="fa-hud-card">
            <div className="fa-hud-label">Velocity</div>
            <div ref={speedDomRef} className="fa-hud-val">
              243 km/h
            </div>
          </div>
        </div>

        {gameState === "crashed" && (
          <div className="fa-game-overlay">
            <span className="fa-overlay-kicker">HULL INTEGRITY CRITICAL</span>
            <h2 className="fa-overlay-title">VOID CRASH</h2>
            <p className="fa-overlay-sub">
              Score: <strong>{finalScore}</strong> · Distance: <strong>{finalDist}m</strong> · Best:{" "}
              <strong>{bestScore}</strong>
            </p>
            <button type="button" className="fa-arcade-cta" onClick={triggerRestart}>
              <Play size={16} />
              Launch Again
            </button>
          </div>
        )}
      </div>

      <div className="fa-touch-bar">
        <div className="fa-touch-cluster">
          <button type="button" className="fa-touch-btn" {...bindSteer("left")}>
            ◀ DRIFT L
          </button>
          <button type="button" className="fa-touch-btn" {...bindSteer("right")}>
            DRIFT R ▶
          </button>
        </div>

        <span className="fa-key-hint">
          Steer: A/D, Arrows, or Drag · Jump: Space / W / Up · Green Pads = Hyper Boost
        </span>

        <div className="fa-touch-cluster">
          <button type="button" className="fa-touch-btn atk-light" {...bindSteer("jump")}>
            <Rocket size={13} style={{ marginRight: 5 }} />
            JUMP
          </button>
        </div>
      </div>
    </>
  );
}
