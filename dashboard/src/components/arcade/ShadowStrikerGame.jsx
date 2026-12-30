import React, { useCallback, useEffect, useRef, useState } from "react";
import { Cpu, RotateCcw, Swords, Users } from "lucide-react";

const ARENA_W = 960;
const ARENA_H = 520;
const FLOOR_Y = 442;
const GRAVITY = 2100;
const JUMP_VEL = -820;
const MOVE_SPEED = 320;
const MAX_HP = 100;
const MAX_SUPER = 100;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function createFighter(id, x, facing, palette) {
  return {
    id,
    x,
    y: FLOOR_Y,
    vx: 0,
    vy: 0,
    facing,
    hp: MAX_HP,
    trailHp: MAX_HP,
    superMeter: 0,
    crouching: false,
    grounded: true,
    attack: null, // { type: 'light'|'heavy'|'special', timer, duration, hitDone, damage, range, windup, active }
    hitstun: 0,
    blockstun: 0,
    flash: 0,
    combo: 0,
    comboTimer: 0,
    walkPhase: 0,
    specialCooldown: 0,
    palette,
  };
}

export default function ShadowStrikerGame() {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);

  const [mode, setMode] = useState("ai"); // 'ai' | 'pvp'
  const [phase, setPhase] = useState("ready"); // 'ready' | 'fighting' | 'ko'
  const [winnerText, setWinnerText] = useState("");
  const [koSubtext, setKoSubtext] = useState("");

  const modeRef = useRef(mode);
  modeRef.current = mode;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  // Input state tracked via refs for zero-React-rerender 60fps loop
  const keysRef = useRef(new Set());
  const touchInputRef = useRef({
    left: false,
    right: false,
    up: false,
    down: false,
    light: false,
    heavy: false,
    special: false,
  });

  const gameRef = useRef(null);

  const initMatch = useCallback((startImmediately = true) => {
    gameRef.current = {
      p1: createFighter("P1", 250, 1, {
        body: "#0b0e18",
        rim: "#38bdf8",
        glow: "#5865f2",
        eye: "#7dd3fc",
      }),
      p2: createFighter("P2", 710, -1, {
        body: "#140912",
        rim: "#fb7185",
        glow: "#f43f5e",
        eye: "#fda4af",
      }),
      projectiles: [],
      sparks: [],
      afterimages: [],
      timer: 99,
      hitstop: 0,
      shake: 0,
      aiDecisionTimer: 0,
      aiAction: { move: 0, jump: false, crouch: false, attack: null },
      prevEdge: {
        p1L: false,
        p1H: false,
        p1S: false,
        p2L: false,
        p2H: false,
        p2S: false,
      },
    };
    setWinnerText("");
    setKoSubtext("");
    setPhase(startImmediately ? "fighting" : "ready");
    phaseRef.current = startImmediately ? "fighting" : "ready";
  }, []);

  useEffect(() => {
    initMatch(true);
  }, [initMatch]);

  // Keyboard bindings
  useEffect(() => {
    const preventKeys = new Set([
      "ArrowUp",
      "ArrowDown",
      "ArrowLeft",
      "ArrowRight",
      "Space",
    ]);

    const onKeyDown = (e) => {
      if (preventKeys.has(e.code)) e.preventDefault();
      keysRef.current.add(e.code);
      if (e.code === "Enter" && phaseRef.current !== "fighting") {
        initMatch(true);
      }
    };

    const onKeyUp = (e) => {
      keysRef.current.delete(e.code);
    };

    const onBlur = () => {
      keysRef.current.clear();
    };

    window.addEventListener("keydown", onKeyDown, { passive: false });
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [initMatch]);

  // Main 60fps Canvas Loop with clamped delta-time & strict cleanup
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;

    let width = 960;
    let height = 520;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      const rect = container.getBoundingClientRect();
      width = Math.max(320, rect.width);
      height = Math.max(220, rect.height);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
    };
    resize();

    const ro = new ResizeObserver(resize);
    ro.observe(container);

    let rafId = 0;
    let lastTime = performance.now();

    function spawnSparks(state, x, y, color, count = 14) {
      for (let i = 0; i < count; i++) {
        if (state.sparks.length > 90) state.sparks.shift();
        const angle = Math.random() * Math.PI * 2;
        const speed = 130 + Math.random() * 420;
        state.sparks.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 60,
          life: 0.22 + Math.random() * 0.22,
          maxLife: 0.44,
          size: 2 + Math.random() * 3.5,
          color,
        });
      }
    }

    function startAttack(fighter, type, isSuper = false) {
      if (fighter.attack || fighter.hitstun > 0 || fighter.blockstun > 0) return;
      if (type === "special") {
        if (fighter.specialCooldown > 0) return;
        fighter.specialCooldown = isSuper ? 0.4 : 0.75;
      }

      const specs = {
        light: { duration: 0.24, windup: 0.05, activeEnd: 0.14, damage: 7, range: 94 },
        heavy: { duration: 0.4, windup: 0.11, activeEnd: 0.23, damage: 15, range: 118 },
        special: {
          duration: 0.36,
          windup: 0.1,
          activeEnd: 0.16,
          damage: isSuper ? 24 : 13,
          range: 0,
          isSuper,
        },
      };

      const spec = specs[type];
      fighter.attack = {
        type,
        timer: 0,
        duration: spec.duration,
        windup: spec.windup,
        activeEnd: spec.activeEnd,
        damage: spec.damage,
        range: spec.range,
        isSuper: Boolean(spec.isSuper),
        hitDone: false,
      };
      if (isSuper) {
        fighter.superMeter = 0;
      }
    }

    function readInputs(state, dt) {
      const keys = keysRef.current;
      const touch = touchInputRef.current;
      const isPvp = modeRef.current === "pvp";

      // P1 controls
      const p1Left = keys.has("KeyA") || (!isPvp && keys.has("ArrowLeft")) || touch.left;
      const p1Right = keys.has("KeyD") || (!isPvp && keys.has("ArrowRight")) || touch.right;
      const p1Up = keys.has("KeyW") || (!isPvp && keys.has("ArrowUp")) || touch.up;
      const p1Down = keys.has("KeyS") || (!isPvp && keys.has("ArrowDown")) || touch.down;
      const p1Light = keys.has("KeyJ") || keys.has("KeyZ") || touch.light;
      const p1Heavy = keys.has("KeyK") || keys.has("KeyX") || touch.heavy;
      const p1Spec = keys.has("KeyL") || keys.has("KeyC") || touch.special;

      let p2Left = false;
      let p2Right = false;
      let p2Up = false;
      let p2Down = false;
      let p2Light = false;
      let p2Heavy = false;
      let p2Spec = false;

      if (isPvp) {
        p2Left = keys.has("ArrowLeft");
        p2Right = keys.has("ArrowRight");
        p2Up = keys.has("ArrowUp");
        p2Down = keys.has("ArrowDown");
        p2Light = keys.has("Digit1") || keys.has("Numpad1") || keys.has("KeyI");
        p2Heavy = keys.has("Digit2") || keys.has("Numpad2") || keys.has("KeyO");
        p2Spec = keys.has("Digit3") || keys.has("Numpad3") || keys.has("KeyP");
      } else {
        // Fallen Angel AI brain
        state.aiDecisionTimer -= dt;
        const p1 = state.p1;
        const p2 = state.p2;
        const dist = Math.abs(p1.x - p2.x);
        const dirToP1 = p1.x < p2.x ? -1 : 1;

        if (state.aiDecisionTimer <= 0) {
          state.aiDecisionTimer = 0.14 + Math.random() * 0.14;
          const incomingProj = state.projectiles.some(
            (pr) => pr.owner === "P1" && Math.abs(pr.x - p2.x) < 220
          );

          if (incomingProj && Math.random() < 0.72) {
            state.aiAction = {
              move: 0,
              jump: Math.random() < 0.55,
              crouch: true,
              attack: null,
            };
          } else if (dist > 270) {
            state.aiAction = {
              move: dirToP1,
              jump: Math.random() < 0.12,
              crouch: false,
              attack: p2.specialCooldown <= 0 && Math.random() < 0.36 ? "special" : null,
            };
          } else if (dist > 118) {
            state.aiAction = {
              move: Math.random() < 0.78 ? dirToP1 : -dirToP1,
              jump: Math.random() < 0.14,
              crouch: Math.random() < 0.15,
              attack:
                p2.superMeter >= MAX_SUPER && Math.random() < 0.55
                  ? "special"
                  : Math.random() < 0.28
                    ? "heavy"
                    : null,
            };
          } else {
            const p1Attacking = Boolean(p1.attack);
            if (p1Attacking && Math.random() < 0.55) {
              state.aiAction = {
                move: -dirToP1 * 0.5,
                jump: false,
                crouch: true,
                attack: null,
              };
            } else {
              const r = Math.random();
              state.aiAction = {
                move: r < 0.25 ? -dirToP1 : 0,
                jump: r > 0.9,
                crouch: false,
                attack: r < 0.45 ? "light" : r < 0.78 ? "heavy" : "special",
              };
            }
          }
        }

        p2Left = state.aiAction.move < -0.2;
        p2Right = state.aiAction.move > 0.2;
        p2Up = state.aiAction.jump;
        p2Down = state.aiAction.crouch;
        if (state.aiAction.attack === "light") p2Light = true;
        if (state.aiAction.attack === "heavy") p2Heavy = true;
        if (state.aiAction.attack === "special") p2Spec = true;
      }

      return {
        p1: { left: p1Left, right: p1Right, up: p1Up, down: p1Down, light: p1Light, heavy: p1Heavy, spec: p1Spec },
        p2: { left: p2Left, right: p2Right, up: p2Up, down: p2Down, light: p2Light, heavy: p2Heavy, spec: p2Spec },
      };
    }

    function updateFighter(state, f, opp, inp, edgePrefix, dt) {
      f.specialCooldown = Math.max(0, f.specialCooldown - dt);
      f.hitstun = Math.max(0, f.hitstun - dt);
      f.blockstun = Math.max(0, f.blockstun - dt);
      f.flash = Math.max(0, f.flash - dt);

      if (f.comboTimer > 0) {
        f.comboTimer -= dt;
        if (f.comboTimer <= 0) f.combo = 0;
      }

      // Delayed health bar trail
      if (f.trailHp > f.hp) {
        f.trailHp = Math.max(f.hp, f.trailHp - 42 * dt);
      }

      // Face opponent when grounded and idle
      if (!f.attack && f.hitstun <= 0 && f.grounded) {
        f.facing = opp.x >= f.x ? 1 : -1;
      }

      const prev = state.prevEdge;
      const edgeL = inp.light && !prev[`${edgePrefix}L`];
      const edgeH = inp.heavy && !prev[`${edgePrefix}H`];
      const edgeS = inp.spec && !prev[`${edgePrefix}S`];
      prev[`${edgePrefix}L`] = inp.light;
      prev[`${edgePrefix}H`] = inp.heavy;
      prev[`${edgePrefix}S`] = inp.spec;

      if (phaseRef.current === "fighting" && f.hitstun <= 0 && f.blockstun <= 0) {
        if (edgeS) {
          startAttack(f, "special", f.superMeter >= MAX_SUPER);
        } else if (edgeH) {
          startAttack(f, "heavy");
        } else if (edgeL) {
          startAttack(f, "light");
        }

        if (!f.attack) {
          f.crouching = Boolean(inp.down && f.grounded);
          let moveDir = 0;
          if (!f.crouching) {
            if (inp.left) moveDir -= 1;
            if (inp.right) moveDir += 1;
          }
          f.vx = moveDir * MOVE_SPEED;
          if (moveDir !== 0 && f.grounded) {
            f.walkPhase += dt * 12;
          }
          if (inp.up && f.grounded && !f.crouching) {
            f.vy = JUMP_VEL;
            f.grounded = false;
          }
        } else {
          f.vx *= 0.82;
          f.crouching = false;
        }
      } else {
        f.vx *= 0.84;
        f.crouching = false;
      }

      // Apply gravity and position
      f.vy += GRAVITY * dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;

      if (f.y >= FLOOR_Y) {
        f.y = FLOOR_Y;
        f.vy = 0;
        f.grounded = true;
      }

      f.x = clamp(f.x, 56, ARENA_W - 56);

      // Attack frame progression
      if (f.attack) {
        f.attack.timer += dt;
        const atk = f.attack;

        // Spawn energy wave projectile once windup completes
        if (atk.type === "special" && !atk.hitDone && atk.timer >= atk.windup) {
          atk.hitDone = true;
          state.projectiles.push({
            owner: f.id,
            x: f.x + f.facing * 52,
            y: f.y - 68,
            vx: f.facing * (atk.isSuper ? 740 : 540),
            radius: atk.isSuper ? 26 : 16,
            damage: atk.damage,
            isSuper: atk.isSuper,
            color: f.palette.rim,
            glow: f.palette.glow,
            life: 1.8,
          });
          spawnSparks(state, f.x + f.facing * 46, f.y - 68, f.palette.rim, atk.isSuper ? 18 : 10);
        }

        // Melee hit check during active window
        if (
          atk.type !== "special" &&
          !atk.hitDone &&
          atk.timer >= atk.windup &&
          atk.timer <= atk.activeEnd
        ) {
          const dx = (opp.x - f.x) * f.facing;
          const dy = Math.abs(opp.y - f.y);
          if (dx >= -18 && dx <= atk.range && dy < 88) {
            atk.hitDone = true;
            applyHit(state, f, opp, atk.damage, atk.type === "heavy");
          }
        }

        if (atk.timer >= atk.duration) {
          f.attack = null;
        }
      }

      // Afterimage on dash / heavy / super
      if (f.attack?.isSuper || Math.abs(f.vx) > 260) {
        if (state.afterimages.length < 24 && Math.random() < 0.45) {
          state.afterimages.push({
            x: f.x,
            y: f.y,
            facing: f.facing,
            color: f.palette.glow,
            life: 0.16,
          });
        }
      }
    }

    function applyHit(state, attacker, defender, damage, isHeavy) {
      const defenderBlocking =
        defender.crouching ||
        (!defender.attack &&
          defender.hitstun <= 0 &&
          ((defender.facing === 1 && attacker.x > defender.x && defender.vx < -10) ||
            (defender.facing === -1 && attacker.x < defender.x && defender.vx > 10)));

      if (defenderBlocking) {
        const chip = Math.max(1, Math.round(damage * 0.2));
        defender.hp = Math.max(0, defender.hp - chip);
        defender.blockstun = 0.16;
        defender.vx = attacker.facing * (isHeavy ? 180 : 110);
        defender.superMeter = clamp(defender.superMeter + 10, 0, MAX_SUPER);
        attacker.superMeter = clamp(attacker.superMeter + 6, 0, MAX_SUPER);
        state.hitstop = 0.025;
        spawnSparks(state, defender.x - defender.facing * 18, defender.y - 68, "#93c5fd", 8);
      } else {
        defender.hp = Math.max(0, defender.hp - damage);
        defender.hitstun = isHeavy ? 0.3 : 0.18;
        defender.attack = null;
        defender.flash = 0.14;
        defender.vx = attacker.facing * (isHeavy ? 290 : 165);
        if (isHeavy && defender.grounded) {
          defender.vy = -210;
          defender.grounded = false;
        }
        attacker.combo += 1;
        attacker.comboTimer = 1.6;
        attacker.superMeter = clamp(attacker.superMeter + (isHeavy ? 22 : 14), 0, MAX_SUPER);
        defender.superMeter = clamp(defender.superMeter + 12, 0, MAX_SUPER);
        state.hitstop = isHeavy ? 0.055 : 0.028;
        state.shake = isHeavy ? 11 : 5;
        spawnSparks(
          state,
          (attacker.x + defender.x) * 0.5,
          defender.y - 70,
          isHeavy ? "#fbbf24" : attacker.palette.rim,
          isHeavy ? 20 : 12
        );
      }
    }

    function finishMatch(state) {
      if (phaseRef.current !== "fighting") return;
      const p1Hp = state.p1.hp;
      const p2Hp = state.p2.hp;
      const p2Label = modeRef.current === "ai" ? "FALLEN ANGEL AI" : "PLAYER 2";

      if (p1Hp <= 0 && p2Hp <= 0) {
        setWinnerText("DOUBLE K.O.");
        setKoSubtext("Both shadow warriors fell in sync.");
      } else if (p2Hp <= 0) {
        setWinnerText("PLAYER 1 K.O. VICTORY");
        setKoSubtext(`Defeated ${p2Label} with ${Math.ceil(p1Hp)} HP remaining.`);
      } else if (p1Hp <= 0) {
        setWinnerText(`${p2Label} WINS`);
        setKoSubtext("K.O. — Press Rematch to run it back.");
      } else if (p1Hp > p2Hp) {
        setWinnerText("TIME OVER — PLAYER 1 WINS");
        setKoSubtext(`${Math.ceil(p1Hp)} HP vs ${Math.ceil(p2Hp)} HP`);
      } else if (p2Hp > p1Hp) {
        setWinnerText(`TIME OVER — ${p2Label} WINS`);
        setKoSubtext(`${Math.ceil(p2Hp)} HP vs ${Math.ceil(p1Hp)} HP`);
      } else {
        setWinnerText("TIME OVER — DRAW");
        setKoSubtext("Deadlock at the final bell.");
      }
      setPhase("ko");
      phaseRef.current = "ko";
    }

    function drawFighter(f) {
      ctx.save();
      ctx.translate(f.x, f.y);

      // Ground shadow
      const heightRatio = clamp(1 - (FLOOR_Y - f.y) / 260, 0.35, 1);
      ctx.fillStyle = "rgba(0,0,0,0.52)";
      ctx.beginPath();
      ctx.ellipse(0, 4, 34 * heightRatio, 8 * heightRatio, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.scale(f.facing, 1);

      const crouchScale = f.crouching ? 0.68 : 1;
      const hitTilt = f.hitstun > 0 ? -0.18 : 0;
      ctx.rotate(hitTilt);

      const breath = Math.sin(performance.now() * 0.005 + (f.id === "P1" ? 0 : 2)) * 2.5;
      const stride = f.grounded && Math.abs(f.vx) > 25 ? Math.sin(f.walkPhase) * 14 : 0;

      const bodyColor = f.flash > 0 ? "#ffffff" : f.palette.body;
      const rimColor = f.flash > 0 ? "#ffffff" : f.palette.rim;

      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.shadowColor = f.palette.glow;
      ctx.shadowBlur = f.superMeter >= MAX_SUPER ? 22 : 12;

      // Flowing shadow scarf / wing ribbon
      const wave = Math.sin(performance.now() * 0.01 + f.x * 0.02) * 8;
      ctx.strokeStyle = rimColor;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-6, -86 * crouchScale + breath);
      ctx.quadraticCurveTo(-34, -78 * crouchScale + wave, -52, -52 * crouchScale - wave * 0.5);
      ctx.stroke();

      // Legs
      const hipY = -44 * crouchScale;
      ctx.strokeStyle = bodyColor;
      ctx.lineWidth = 13;
      // Back leg
      ctx.beginPath();
      ctx.moveTo(-6, hipY);
      ctx.lineTo(-14 - stride, -18);
      ctx.lineTo(-18 - stride, 0);
      ctx.stroke();

      // Front leg (or heavy kick extension!)
      const isKick = f.attack?.type === "heavy" && f.attack.timer >= f.attack.windup * 0.6;
      ctx.beginPath();
      ctx.moveTo(6, hipY);
      if (isKick) {
        ctx.lineTo(36, hipY - 12);
        ctx.lineTo(74, hipY - 22);
      } else {
        ctx.lineTo(14 + stride, -18);
        ctx.lineTo(16 + stride, 0);
      }
      ctx.stroke();

      // Rim highlight on legs
      ctx.strokeStyle = rimColor;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Torso
      const shoulderY = -92 * crouchScale + breath;
      ctx.fillStyle = bodyColor;
      ctx.strokeStyle = rimColor;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-16, shoulderY);
      ctx.lineTo(18, shoulderY);
      ctx.lineTo(12, hipY);
      ctx.lineTo(-12, hipY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Head
      const headY = shoulderY - 18;
      ctx.beginPath();
      ctx.arc(3, headY, 15, 0, Math.PI * 2);
      ctx.fillStyle = bodyColor;
      ctx.fill();
      ctx.strokeStyle = rimColor;
      ctx.stroke();

      // Glowing cyber eye visor
      ctx.fillStyle = f.palette.eye;
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.moveTo(5, headY - 3);
      ctx.lineTo(16, headY - 1);
      ctx.lineTo(7, headY + 3);
      ctx.closePath();
      ctx.fill();

      // Arms (Punch / Special / Guard)
      const isPunch = f.attack?.type === "light" && f.attack.timer >= f.attack.windup * 0.5;
      const isSpec = f.attack?.type === "special";

      ctx.strokeStyle = bodyColor;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(10, shoulderY + 6);
      if (isPunch) {
        ctx.lineTo(64, shoulderY + 4);
      } else if (isSpec) {
        ctx.lineTo(48, shoulderY + 14);
      } else if (f.crouching) {
        ctx.lineTo(22, shoulderY + 16);
      } else {
        ctx.lineTo(26, shoulderY + 20);
        ctx.lineTo(32, shoulderY + 6);
      }
      ctx.stroke();
      ctx.strokeStyle = rimColor;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Attack arc slash effect
      if (isPunch || isKick) {
        ctx.strokeStyle = isKick ? "#fbbf24" : rimColor;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        if (isKick) {
          ctx.arc(28, hipY - 14, 52, -0.7, 0.55);
        } else {
          ctx.arc(36, shoulderY + 4, 34, -0.5, 0.5);
        }
        ctx.stroke();
      }

      // Guard shield dome
      if (f.crouching || f.blockstun > 0) {
        ctx.strokeStyle = "rgba(125, 211, 252, 0.72)";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(12, -52 * crouchScale, 46, -1.1, 1.1);
        ctx.stroke();
      }

      ctx.restore();
    }

    function drawArena(state, now) {
      // Background sky gradient
      const bg = ctx.createLinearGradient(0, 0, 0, ARENA_H);
      bg.addColorStop(0, "#05060c");
      bg.addColorStop(0.68, "#0b1024");
      bg.addColorStop(1, "#070811");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, ARENA_W, ARENA_H);

      // Subtle moon / cyber eclipse
      const eclipse = ctx.createRadialGradient(ARENA_W * 0.5, 165, 22, ARENA_W * 0.5, 165, 160);
      eclipse.addColorStop(0, "rgba(88, 101, 242, 0.28)");
      eclipse.addColorStop(0.55, "rgba(56, 189, 248, 0.08)");
      eclipse.addColorStop(1, "rgba(5, 6, 12, 0)");
      ctx.fillStyle = eclipse;
      ctx.fillRect(0, 0, ARENA_W, FLOOR_Y);

      ctx.strokeStyle = "rgba(120, 136, 255, 0.22)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(ARENA_W * 0.5, 165, 86, 0, Math.PI * 2);
      ctx.stroke();

      // Distant city silhouettes
      ctx.fillStyle = "rgba(10, 13, 25, 0.9)";
      const pillars = [40, 110, 190, 290, 390, 520, 620, 720, 810, 890];
      pillars.forEach((px, i) => {
        const bh = 90 + ((i * 53) % 130);
        ctx.fillRect(px, FLOOR_Y - bh, 52, bh);
      });

      // Neon Dojo Floor & Perspective Grid
      const floorGrad = ctx.createLinearGradient(0, FLOOR_Y, 0, ARENA_H);
      floorGrad.addColorStop(0, "#0f152b");
      floorGrad.addColorStop(1, "#04050a");
      ctx.fillStyle = floorGrad;
      ctx.fillRect(0, FLOOR_Y, ARENA_W, ARENA_H - FLOOR_Y);

      ctx.strokeStyle = "rgba(88, 101, 242, 0.32)";
      ctx.lineWidth = 1;
      for (let i = -8; i <= 8; i++) {
        ctx.beginPath();
        ctx.moveTo(ARENA_W * 0.5 + i * 56, FLOOR_Y);
        ctx.lineTo(ARENA_W * 0.5 + i * 115, ARENA_H);
        ctx.stroke();
      }
      ctx.strokeStyle = "rgba(56, 189, 248, 0.55)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, FLOOR_Y);
      ctx.lineTo(ARENA_W, FLOOR_Y);
      ctx.stroke();

      // Afterimages
      for (const a of state.afterimages) {
        ctx.save();
        ctx.globalAlpha = clamp(a.life * 3, 0, 0.45);
        ctx.fillStyle = a.color;
        ctx.fillRect(a.x - 14, a.y - 96, 28, 92);
        ctx.restore();
      }

      // Fighters
      drawFighter(state.p1);
      drawFighter(state.p2);

      // Projectiles
      for (const pr of state.projectiles) {
        ctx.save();
        ctx.shadowColor = pr.glow;
        ctx.shadowBlur = pr.isSuper ? 26 : 16;
        const grad = ctx.createRadialGradient(pr.x, pr.y, 2, pr.x, pr.y, pr.radius * 1.4);
        grad.addColorStop(0, "#ffffff");
        grad.addColorStop(0.45, pr.color);
        grad.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(pr.x, pr.y, pr.radius * 1.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Sparks
      for (const s of state.sparks) {
        ctx.save();
        ctx.globalAlpha = clamp(s.life / s.maxLife, 0, 1);
        ctx.fillStyle = s.color;
        ctx.shadowColor = s.color;
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Top Arcade HUD (Health Bars, Super Meters, Timer, Combo)
      const pad = 26;
      const barW = 356;
      const barH = 20;

      // P1 HP
      ctx.fillStyle = "rgba(8, 10, 18, 0.86)";
      ctx.fillRect(pad, 20, barW, barH);
      ctx.fillStyle = "rgba(251, 191, 36, 0.6)";
      ctx.fillRect(pad, 20, barW * (state.p1.trailHp / MAX_HP), barH);
      const p1Grad = ctx.createLinearGradient(pad, 0, pad + barW, 0);
      p1Grad.addColorStop(0, "#38bdf8");
      p1Grad.addColorStop(1, "#5865f2");
      ctx.fillStyle = p1Grad;
      ctx.fillRect(pad, 20, barW * (state.p1.hp / MAX_HP), barH);
      ctx.strokeStyle = "rgba(255,255,255,0.22)";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(pad, 20, barW, barH);

      // P2 HP (right-aligned)
      const p2X = ARENA_W - pad - barW;
      ctx.fillStyle = "rgba(8, 10, 18, 0.86)";
      ctx.fillRect(p2X, 20, barW, barH);
      const p2TrailW = barW * (state.p2.trailHp / MAX_HP);
      ctx.fillStyle = "rgba(251, 191, 36, 0.6)";
      ctx.fillRect(p2X + (barW - p2TrailW), 20, p2TrailW, barH);
      const p2FillW = barW * (state.p2.hp / MAX_HP);
      const p2Grad = ctx.createLinearGradient(p2X, 0, p2X + barW, 0);
      p2Grad.addColorStop(0, "#f43f5e");
      p2Grad.addColorStop(1, "#fb7185");
      ctx.fillStyle = p2Grad;
      ctx.fillRect(p2X + (barW - p2FillW), 20, p2FillW, barH);
      ctx.strokeStyle = "rgba(255,255,255,0.22)";
      ctx.strokeRect(p2X, 20, barW, barH);

      // Super meters
      const superW = 210;
      ctx.fillStyle = "rgba(15, 18, 30, 0.88)";
      ctx.fillRect(pad, 46, superW, 7);
      ctx.fillStyle = state.p1.superMeter >= MAX_SUPER ? "#fbbf24" : "#38bdf8";
      ctx.fillRect(pad, 46, superW * (state.p1.superMeter / MAX_SUPER), 7);

      ctx.fillStyle = "rgba(15, 18, 30, 0.88)";
      ctx.fillRect(ARENA_W - pad - superW, 46, superW, 7);
      const p2SuperW = superW * (state.p2.superMeter / MAX_SUPER);
      ctx.fillStyle = state.p2.superMeter >= MAX_SUPER ? "#fbbf24" : "#fb7185";
      ctx.fillRect(ARENA_W - pad - p2SuperW, 46, p2SuperW, 7);

      // Fighter labels & Combo badges
      ctx.font = "700 11px 'JetBrains Mono', monospace";
      ctx.fillStyle = "#cfd5eb";
      ctx.textAlign = "left";
      ctx.fillText(
        state.p1.superMeter >= MAX_SUPER ? "P1 · SUPER READY [L/C]" : "PLAYER 1",
        pad,
        70
      );
      ctx.textAlign = "right";
      ctx.fillText(
        modeRef.current === "ai" ? "FALLEN ANGEL AI" : "PLAYER 2",
        ARENA_W - pad,
        70
      );

      if (state.p1.combo >= 2) {
        ctx.textAlign = "left";
        ctx.font = "800 20px 'Syne', sans-serif";
        ctx.fillStyle = "#38bdf8";
        ctx.fillText(`${state.p1.combo}x COMBO!`, pad, 102);
      }
      if (state.p2.combo >= 2) {
        ctx.textAlign = "right";
        ctx.font = "800 20px 'Syne', sans-serif";
        ctx.fillStyle = "#fb7185";
        ctx.fillText(`${state.p2.combo}x COMBO!`, ARENA_W - pad, 102);
      }

      // 99s Timer
      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(12, 15, 28, 0.9)";
      ctx.strokeStyle = "rgba(120, 136, 255, 0.45)";
      ctx.lineWidth = 2;
      ctx.fillRect(ARENA_W * 0.5 - 38, 14, 76, 44);
      ctx.strokeRect(ARENA_W * 0.5 - 38, 14, 76, 44);
      ctx.font = "800 26px 'JetBrains Mono', monospace";
      ctx.fillStyle = state.timer <= 15 ? "#f87171" : "#f8fafc";
      ctx.fillText(String(Math.ceil(state.timer)).padStart(2, "0"), ARENA_W * 0.5, 45);

      void now;
    }

    const frame = (now) => {
      rafId = requestAnimationFrame(frame);
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

      const state = gameRef.current;
      if (!state) return;

      if (phaseRef.current === "fighting") {
        if (state.hitstop > 0) {
          state.hitstop -= dt;
        } else {
          state.timer = Math.max(0, state.timer - dt);
          const inputs = readInputs(state, dt);
          updateFighter(state, state.p1, state.p2, inputs.p1, "p1", dt);
          updateFighter(state, state.p2, state.p1, inputs.p2, "p2", dt);

          // Body pushbox separation
          const dx = state.p2.x - state.p1.x;
          const dy = Math.abs(state.p2.y - state.p1.y);
          if (Math.abs(dx) < 44 && dy < 72) {
            const push = (44 - Math.abs(dx)) * 0.5;
            const sign = dx >= 0 ? 1 : -1;
            state.p1.x = clamp(state.p1.x - sign * push, 56, ARENA_W - 56);
            state.p2.x = clamp(state.p2.x + sign * push, 56, ARENA_W - 56);
          }

          // Projectiles update
          for (let i = state.projectiles.length - 1; i >= 0; i--) {
            const pr = state.projectiles[i];
            pr.x += pr.vx * dt;
            pr.life -= dt;

            const target = pr.owner === "P1" ? state.p2 : state.p1;
            const owner = pr.owner === "P1" ? state.p1 : state.p2;
            const targetCenterY = target.y - (target.crouching ? 40 : 64);

            if (
              Math.abs(pr.x - target.x) < pr.radius + 22 &&
              Math.abs(pr.y - targetCenterY) < pr.radius + (target.crouching ? 32 : 52)
            ) {
              applyHit(state, owner, target, pr.damage, pr.isSuper);
              state.projectiles.splice(i, 1);
              continue;
            }

            if (pr.life <= 0 || pr.x < -60 || pr.x > ARENA_W + 60) {
              state.projectiles.splice(i, 1);
            }
          }

          if (state.p1.hp <= 0 || state.p2.hp <= 0 || state.timer <= 0) {
            finishMatch(state);
          }
        }
      }

      // Sparks & afterimages always animate smoothly
      for (let i = state.sparks.length - 1; i >= 0; i--) {
        const s = state.sparks[i];
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.vy += 650 * dt;
        s.life -= dt;
        if (s.life <= 0) state.sparks.splice(i, 1);
      }

      for (let i = state.afterimages.length - 1; i >= 0; i--) {
        state.afterimages[i].life -= dt;
        if (state.afterimages[i].life <= 0) state.afterimages.splice(i, 1);
      }

      state.shake = Math.max(0, state.shake - 38 * dt);

      // Render scaled arena to fill viewport cleanly
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = "#05060c";
      ctx.fillRect(0, 0, width, height);

      const scale = Math.min(width / ARENA_W, height / ARENA_H);
      const offsetX = (width - ARENA_W * scale) * 0.5;
      const offsetY = (height - ARENA_H * scale) * 0.5;
      const shakeX = state.shake > 0 ? (Math.random() - 0.5) * state.shake : 0;
      const shakeY = state.shake > 0 ? (Math.random() - 0.5) * state.shake : 0;

      ctx.translate(offsetX + shakeX, offsetY + shakeY);
      ctx.scale(scale, scale);
      drawArena(state, now);
      ctx.restore();
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  const bindTouch = (key) => ({
    onPointerDown: (e) => {
      e.preventDefault();
      touchInputRef.current[key] = true;
    },
    onPointerUp: () => {
      touchInputRef.current[key] = false;
    },
    onPointerLeave: () => {
      touchInputRef.current[key] = false;
    },
    onPointerCancel: () => {
      touchInputRef.current[key] = false;
    },
  });

  return (
    <>
      <div className="fa-game-toolbar">
        <div className="fa-game-meta">
          <span className="fa-game-badge">60FPS CANVAS DUEL</span>
          <strong style={{ fontSize: 13 }}>Shadow Striker</strong>
        </div>

        <div className="fa-game-controls-group">
          <button
            type="button"
            className={`fa-pill-btn ${mode === "ai" ? "active" : ""}`}
            onClick={() => {
              setMode("ai");
              modeRef.current = "ai";
              initMatch(true);
            }}
          >
            <Cpu size={13} />
            1P vs Fallen Angel AI
          </button>
          <button
            type="button"
            className={`fa-pill-btn ${mode === "pvp" ? "active" : ""}`}
            onClick={() => {
              setMode("pvp");
              modeRef.current = "pvp";
              initMatch(true);
            }}
          >
            <Users size={13} />
            Local 2P Duel
          </button>
          <button
            type="button"
            className="fa-pill-btn"
            onClick={() => initMatch(true)}
          >
            <RotateCcw size={13} />
            Reset
          </button>
        </div>
      </div>

      <div ref={containerRef} className="fa-canvas-viewport">
        <canvas ref={canvasRef} />

        {phase === "ko" && (
          <div className="fa-game-overlay">
            <span className="fa-overlay-kicker">MATCH COMPLETE</span>
            <h2 className="fa-overlay-title">{winnerText}</h2>
            <p className="fa-overlay-sub">{koSubtext}</p>
            <button
              type="button"
              className="fa-arcade-cta"
              onClick={() => initMatch(true)}
            >
              <Swords size={16} />
              Rematch
            </button>
          </div>
        )}
      </div>

      <div className="fa-touch-bar">
        <div className="fa-touch-cluster">
          <button type="button" className="fa-touch-btn" {...bindTouch("left")}>
            ◀
          </button>
          <button type="button" className="fa-touch-btn" {...bindTouch("down")}>
            ▼ BLK
          </button>
          <button type="button" className="fa-touch-btn" {...bindTouch("up")}>
            ▲ JMP
          </button>
          <button type="button" className="fa-touch-btn" {...bindTouch("right")}>
            ▶
          </button>
        </div>

        <span className="fa-key-hint">
          {mode === "ai"
            ? "Move: A/D or Arrows · Jump: W/Up · Block: S/Down · Punch: J/Z · Kick: K/X · Wave: L/C"
            : "P1: WASD + J/K/L · P2: Arrows + 1/2/3 (or I/O/P)"}
        </span>

        <div className="fa-touch-cluster">
          <button type="button" className="fa-touch-btn atk-light" {...bindTouch("light")}>
            JAB
          </button>
          <button type="button" className="fa-touch-btn atk-heavy" {...bindTouch("heavy")}>
            KICK
          </button>
          <button type="button" className="fa-touch-btn atk-special" {...bindTouch("special")}>
            WAVE
          </button>
        </div>
      </div>
    </>
  );
}
