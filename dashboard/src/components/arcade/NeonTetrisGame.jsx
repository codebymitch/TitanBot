import React, { useCallback, useEffect, useRef, useState } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";

const COLS = 10;
const ROWS = 20;
const CELL = 28;
const CANVAS_W = COLS * CELL;
const CANVAS_H = ROWS * CELL;

const SHAPES = {
  I: {
    color: "#38bdf8",
    matrix: [
      [0, 0, 0, 0],
      [1, 1, 1, 1],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ],
  },
  O: {
    color: "#fbbf24",
    matrix: [
      [1, 1],
      [1, 1],
    ],
  },
  T: {
    color: "#a855f7",
    matrix: [
      [0, 1, 0],
      [1, 1, 1],
      [0, 0, 0],
    ],
  },
  S: {
    color: "#34d399",
    matrix: [
      [0, 1, 1],
      [1, 1, 0],
      [0, 0, 0],
    ],
  },
  Z: {
    color: "#f43f5e",
    matrix: [
      [1, 1, 0],
      [0, 1, 1],
      [0, 0, 0],
    ],
  },
  J: {
    color: "#5865f2",
    matrix: [
      [1, 0, 0],
      [1, 1, 1],
      [0, 0, 0],
    ],
  },
  L: {
    color: "#fb923c",
    matrix: [
      [0, 0, 1],
      [1, 1, 1],
      [0, 0, 0],
    ],
  },
};

const BAG_KEYS = ["I", "O", "T", "S", "Z", "J", "L"];

function createBag() {
  const arr = [...BAG_KEYS];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function rotateCW(mat) {
  const N = mat.length;
  const out = Array.from({ length: N }, () => Array(N).fill(0));
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      out[c][N - 1 - r] = mat[r][c];
    }
  }
  return out;
}

function makeEmptyBoard() {
  return Array.from({ length: ROWS }, () => Array(COLS).fill(null));
}

export default function NeonTetrisGame() {
  const canvasRef = useRef(null);
  const [hud, setHud] = useState({
    score: 0,
    lines: 0,
    level: 1,
    next: "T",
    hold: null,
    paused: false,
    over: false,
  });

  const engineRef = useRef(null);
  const pausedRef = useRef(false);

  const spawnPiece = useCallback((state, forcedType = null) => {
    if (state.bag.length < 3) state.bag.push(...createBag());
    const type = forcedType || state.bag.shift();
    const spec = SHAPES[type];
    const matrix = spec.matrix.map((r) => [...r]);
    return {
      type,
      color: spec.color,
      matrix,
      x: Math.floor((COLS - matrix[0].length) / 2),
      y: type === "I" ? -1 : 0,
    };
  }, []);

  const collides = (board, piece, dx = 0, dy = 0, mat = piece.matrix) => {
    for (let r = 0; r < mat.length; r++) {
      for (let c = 0; c < mat[r].length; c++) {
        if (!mat[r][c]) continue;
        const nx = piece.x + c + dx;
        const ny = piece.y + r + dy;
        if (nx < 0 || nx >= COLS || ny >= ROWS) return true;
        if (ny >= 0 && board[ny][nx]) return true;
      }
    }
    return false;
  };

  const resetGame = useCallback(() => {
    const bag = [...createBag(), ...createBag()];
    const state = {
      board: makeEmptyBoard(),
      bag,
      piece: null,
      hold: null,
      canHold: true,
      score: 0,
      lines: 0,
      level: 1,
      dropTimer: 0,
      over: false,
      flashRows: [],
      flashTimer: 0,
    };
    state.piece = spawnPiece(state);
    engineRef.current = state;
    pausedRef.current = false;
    setHud({
      score: 0,
      lines: 0,
      level: 1,
      next: state.bag[0] || "I",
      hold: null,
      paused: false,
      over: false,
    });
  }, [spawnPiece]);

  useEffect(() => {
    resetGame();
  }, [resetGame]);

  const syncHud = useCallback((state) => {
    setHud({
      score: state.score,
      lines: state.lines,
      level: state.level,
      next: state.bag[0] || "I",
      hold: state.hold,
      paused: pausedRef.current,
      over: state.over,
    });
  }, []);

  const lockPiece = useCallback(
    (state) => {
      const p = state.piece;
      for (let r = 0; r < p.matrix.length; r++) {
        for (let c = 0; c < p.matrix[r].length; c++) {
          if (!p.matrix[r][c]) continue;
          const by = p.y + r;
          const bx = p.x + c;
          if (by < 0) {
            state.over = true;
            syncHud(state);
            return;
          }
          state.board[by][bx] = p.color;
        }
      }

      let cleared = 0;
      const kept = [];
      for (let r = 0; r < ROWS; r++) {
        if (state.board[r].every(Boolean)) {
          cleared += 1;
        } else {
          kept.push(state.board[r]);
        }
      }

      if (cleared > 0) {
        while (kept.length < ROWS) {
          kept.unshift(Array(COLS).fill(null));
        }
        state.board = kept;
        const points = [0, 100, 300, 500, 800][cleared] || 800;
        state.score += points * state.level;
        state.lines += cleared;
        state.level = Math.floor(state.lines / 10) + 1;
        state.flashTimer = 0.14;
      }

      state.canHold = true;
      state.piece = spawnPiece(state);
      if (collides(state.board, state.piece)) {
        state.over = true;
      }
      syncHud(state);
    },
    [spawnPiece, syncHud]
  );

  const act = useCallback(
    (action) => {
      const state = engineRef.current;
      if (!state || state.over) return;
      if (action === "pause") {
        pausedRef.current = !pausedRef.current;
        syncHud(state);
        return;
      }
      if (pausedRef.current) return;

      const p = state.piece;
      if (action === "left" && !collides(state.board, p, -1, 0)) p.x -= 1;
      if (action === "right" && !collides(state.board, p, 1, 0)) p.x += 1;
      if (action === "down") {
        if (!collides(state.board, p, 0, 1)) {
          p.y += 1;
          state.score += 1;
        } else {
          lockPiece(state);
        }
      }
      if (action === "rotate") {
        const rotated = rotateCW(p.matrix);
        for (const kickX of [0, -1, 1, -2, 2]) {
          if (!collides(state.board, p, kickX, 0, rotated)) {
            p.matrix = rotated;
            p.x += kickX;
            break;
          }
        }
      }
      if (action === "hardDrop") {
        let drop = 0;
        while (!collides(state.board, p, 0, 1)) {
          p.y += 1;
          drop += 1;
        }
        state.score += drop * 2;
        lockPiece(state);
      }
      if (action === "hold" && state.canHold) {
        const curType = p.type;
        if (state.hold) {
          state.piece = spawnPiece(state, state.hold);
        } else {
          state.piece = spawnPiece(state);
        }
        state.hold = curType;
        state.canHold = false;
        syncHud(state);
      }
    },
    [lockPiece, spawnPiece, syncHud]
  );

  useEffect(() => {
    const prevent = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"]);
    const onKeyDown = (e) => {
      if (prevent.has(e.code)) e.preventDefault();
      if (e.code === "ArrowLeft" || e.code === "KeyA") act("left");
      else if (e.code === "ArrowRight" || e.code === "KeyD") act("right");
      else if (e.code === "ArrowDown" || e.code === "KeyS") act("down");
      else if (e.code === "ArrowUp" || e.code === "KeyW" || e.code === "KeyX") act("rotate");
      else if (e.code === "Space") act("hardDrop");
      else if (e.code === "KeyC" || e.code === "ShiftLeft" || e.code === "ShiftRight") act("hold");
      else if (e.code === "KeyP" || e.code === "Escape") act("pause");
      else if (e.code === "KeyR" && engineRef.current?.over) resetGame();
    };

    window.addEventListener("keydown", onKeyDown, { passive: false });
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [act, resetGame]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = CANVAS_W * dpr;
    canvas.height = CANVAS_H * dpr;

    let rafId = 0;
    let lastTime = performance.now();

    function drawCell(x, y, color, alpha = 1) {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = alpha < 0.5 ? 0 : 10;
      ctx.fillRect(x * CELL + 2, y * CELL + 2, CELL - 4, CELL - 4);
      ctx.fillStyle = "rgba(255,255,255,0.22)";
      ctx.fillRect(x * CELL + 3, y * CELL + 3, CELL - 6, 4);
      ctx.restore();
    }

    const tick = (now) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      const state = engineRef.current;
      if (!state) return;

      if (!pausedRef.current && !state.over) {
        const dropInterval = Math.max(0.09, 0.72 - (state.level - 1) * 0.065);
        state.dropTimer += dt;
        if (state.dropTimer >= dropInterval) {
          state.dropTimer = 0;
          if (!collides(state.board, state.piece, 0, 1)) {
            state.piece.y += 1;
          } else {
            lockPiece(state);
          }
        }
      }

      if (state.flashTimer > 0) state.flashTimer = Math.max(0, state.flashTimer - dt);

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = state.flashTimer > 0 ? "#131b35" : "#06070d";
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

      // Subtle grid
      ctx.strokeStyle = "rgba(120, 136, 255, 0.08)";
      ctx.lineWidth = 1;
      for (let x = 1; x < COLS; x++) {
        ctx.beginPath();
        ctx.moveTo(x * CELL, 0);
        ctx.lineTo(x * CELL, CANVAS_H);
        ctx.stroke();
      }
      for (let y = 1; y < ROWS; y++) {
        ctx.beginPath();
        ctx.moveTo(0, y * CELL);
        ctx.lineTo(CANVAS_W, y * CELL);
        ctx.stroke();
      }

      // Locked board
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          if (state.board[r][c]) drawCell(c, r, state.board[r][c], 1);
        }
      }

      // Ghost & active piece
      const p = state.piece;
      if (p && !state.over) {
        let ghostY = p.y;
        while (!collides(state.board, { ...p, y: ghostY }, 0, 1)) {
          ghostY += 1;
        }
        for (let r = 0; r < p.matrix.length; r++) {
          for (let c = 0; c < p.matrix[r].length; c++) {
            if (!p.matrix[r][c]) continue;
            if (ghostY + r >= 0) drawCell(p.x + c, ghostY + r, p.color, 0.22);
            if (p.y + r >= 0) drawCell(p.x + c, p.y + r, p.color, 1);
          }
        }
      }

      ctx.restore();
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [lockPiece]);

  return (
    <>
      <div className="fa-game-toolbar">
        <div className="fa-game-meta">
          <span className="fa-game-badge">60FPS ARCADE STACKER</span>
          <strong style={{ fontSize: 13 }}>Neon Tetris</strong>
        </div>

        <div className="fa-game-controls-group">
          <button type="button" className="fa-pill-btn" onClick={() => act("pause")}>
            {hud.paused ? <Play size={13} /> : <Pause size={13} />}
            {hud.paused ? "Resume" : "Pause"}
          </button>
          <button type="button" className="fa-pill-btn" onClick={resetGame}>
            <RotateCcw size={13} />
            Restart
          </button>
        </div>
      </div>

      <div className="fa-tetris-layout" style={{ position: "relative" }}>
        <div className="fa-tetris-canvas-box">
          <canvas ref={canvasRef} />
        </div>

        <div className="fa-tetris-side">
          <div className="fa-tetris-panel">
            <div className="fa-hud-label">Score</div>
            <div className="fa-hud-val">{hud.score}</div>
          </div>
          <div className="fa-tetris-panel">
            <div className="fa-hud-label">Lines · Level</div>
            <div className="fa-hud-val">
              {hud.lines} <span style={{ fontSize: 12, color: "#8c96b8" }}>Lv.{hud.level}</span>
            </div>
          </div>
          <div className="fa-tetris-panel">
            <div className="fa-hud-label">Next / Hold</div>
            <div className="fa-hud-val" style={{ fontSize: 15 }}>
              Next: <span style={{ color: SHAPES[hud.next]?.color }}>{hud.next}</span> · Hold:{" "}
              <span style={{ color: hud.hold ? SHAPES[hud.hold]?.color : "#6c7285" }}>
                {hud.hold || "—"}
              </span>
            </div>
          </div>
        </div>

        {(hud.over || hud.paused) && (
          <div className="fa-game-overlay">
            <span className="fa-overlay-kicker">{hud.over ? "GRID OVERFLOW" : "PAUSED"}</span>
            <h2 className="fa-overlay-title">{hud.over ? "GAME OVER" : "PAUSED"}</h2>
            <p className="fa-overlay-sub">
              Score: <strong>{hud.score}</strong> · Lines: <strong>{hud.lines}</strong>
            </p>
            <button
              type="button"
              className="fa-arcade-cta"
              onClick={hud.over ? resetGame : () => act("pause")}
            >
              {hud.over ? <RotateCcw size={15} /> : <Play size={15} />}
              {hud.over ? "Play Again" : "Resume"}
            </button>
          </div>
        )}
      </div>

      <div className="fa-touch-bar">
        <div className="fa-touch-cluster">
          <button type="button" className="fa-touch-btn" onClick={() => act("left")}>
            ◀
          </button>
          <button type="button" className="fa-touch-btn" onClick={() => act("down")}>
            ▼
          </button>
          <button type="button" className="fa-touch-btn" onClick={() => act("right")}>
            ▶
          </button>
        </div>

        <span className="fa-key-hint">
          Move: A/D or Arrows · Rotate: W/Up · Drop: Space · Hold: C/Shift
        </span>

        <div className="fa-touch-cluster">
          <button type="button" className="fa-touch-btn" onClick={() => act("hold")}>
            HOLD
          </button>
          <button type="button" className="fa-touch-btn atk-light" onClick={() => act("rotate")}>
            ROT
          </button>
          <button type="button" className="fa-touch-btn atk-special" onClick={() => act("hardDrop")}>
            DROP
          </button>
        </div>
      </div>
    </>
  );
}
