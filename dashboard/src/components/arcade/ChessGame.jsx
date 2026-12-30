import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { ArrowUpDown, Cpu, RotateCcw, Undo2, Users } from "lucide-react";

const PIECE_GLYPHS = {
  w: { k: "♔", q: "♕", r: "♖", b: "♗", n: "♘", p: "♙" },
  b: { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" },
};

const PIECE_VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };

const CENTER_BONUS = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [5, 10, 10, -15, -15, 10, 10, 5],
  [5, -5, -5, 5, 5, -5, -5, 5],
  [0, 0, 5, 22, 22, 5, 0, 0],
  [5, 5, 10, 26, 26, 10, 5, 5],
  [10, 12, 16, 20, 20, 16, 12, 10],
  [30, 30, 30, 30, 30, 30, 30, 30],
  [0, 0, 0, 0, 0, 0, 0, 0],
];

function evaluateBoard(chess) {
  if (chess.isCheckmate()) {
    return chess.turn() === "w" ? -99999 : 99999;
  }
  if (chess.isDraw()) return 0;

  const board = chess.board();
  let score = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = board[r][c];
      if (!sq) continue;
      const base = PIECE_VALUES[sq.type] || 0;
      const posRow = sq.color === "w" ? 7 - r : r;
      const posBonus = sq.type === "p" || sq.type === "n" ? CENTER_BONUS[posRow][c] : 0;
      const val = base + posBonus;
      score += sq.color === "w" ? val : -val;
    }
  }
  return score;
}

function minimax(chess, depth, alpha, beta, maximizingWhite) {
  if (depth === 0 || chess.isGameOver()) {
    return evaluateBoard(chess);
  }

  const moves = chess.moves({ verbose: true });
  // Order captures first for fast alpha-beta pruning
  moves.sort((a, b) => (b.captured ? 1 : 0) - (a.captured ? 1 : 0));

  if (maximizingWhite) {
    let best = -Infinity;
    for (const m of moves) {
      chess.move(m);
      const val = minimax(chess, depth - 1, alpha, beta, false);
      chess.undo();
      if (val > best) best = val;
      if (best > alpha) alpha = best;
      if (beta <= alpha) break;
    }
    return best;
  } else {
    let best = Infinity;
    for (const m of moves) {
      chess.move(m);
      const val = minimax(chess, depth - 1, alpha, beta, true);
      chess.undo();
      if (val < best) best = val;
      if (beta > best) beta = best;
      if (beta <= alpha) break;
    }
    return best;
  }
}

function pickBestAiMove(fen) {
  const chess = new Chess(fen);
  const moves = chess.moves({ verbose: true });
  if (moves.length === 0) return null;

  moves.sort((a, b) => (b.captured ? 1 : 0) - (a.captured ? 1 : 0));
  const aiIsWhite = chess.turn() === "w";
  let bestMove = moves[0];
  let bestVal = aiIsWhite ? -Infinity : Infinity;

  for (const m of moves) {
    chess.move(m);
    const val = minimax(chess, 2, -Infinity, Infinity, !aiIsWhite) + (Math.random() - 0.5) * 4;
    chess.undo();
    if ((aiIsWhite && val > bestVal) || (!aiIsWhite && val < bestVal)) {
      bestVal = val;
      bestMove = m;
    }
  }
  return bestMove;
}

export default function ChessGame() {
  const chessRef = useRef(new Chess());
  const aiTimerRef = useRef(null);

  const [fen, setFen] = useState(() => chessRef.current.fen());
  const [mode, setMode] = useState("ai"); // 'ai' | 'pvp'
  const [flipped, setFlipped] = useState(false);
  const [selectedSq, setSelectedSq] = useState(null);
  const [lastMove, setLastMove] = useState(null);
  const [pendingPromo, setPendingPromo] = useState(null); // { from, to }
  const [aiThinking, setAiThinking] = useState(false);

  useEffect(() => {
    return () => {
      if (aiTimerRef.current) clearTimeout(aiTimerRef.current);
    };
  }, []);

  const board = useMemo(() => {
    void fen;
    return chessRef.current.board();
  }, [fen]);

  const legalMovesFromSelected = useMemo(() => {
    void fen;
    if (!selectedSq) return [];
    return chessRef.current.moves({ square: selectedSq, verbose: true });
  }, [fen, selectedSq]);

  const legalTargetMap = useMemo(() => {
    const map = new Map();
    for (const m of legalMovesFromSelected) {
      if (!map.has(m.to)) map.set(m.to, []);
      map.get(m.to).push(m);
    }
    return map;
  }, [legalMovesFromSelected]);

  const statusInfo = useMemo(() => {
    void fen;
    const c = chessRef.current;
    if (c.isCheckmate()) {
      const winner = c.turn() === "w" ? "Black" : "White";
      return { over: true, text: `Checkmate · ${winner} Wins`, checkColor: c.turn() };
    }
    if (c.isStalemate()) return { over: true, text: "Stalemate · Draw", checkColor: null };
    if (c.isThreefoldRepetition()) return { over: true, text: "Threefold Repetition · Draw", checkColor: null };
    if (c.isInsufficientMaterial()) return { over: true, text: "Insufficient Material · Draw", checkColor: null };
    if (c.isDraw()) return { over: true, text: "Draw", checkColor: null };
    const turnLabel = c.turn() === "w" ? "White" : mode === "ai" ? "Fallen Angel AI" : "Black";
    const inCheck = c.inCheck();
    return {
      over: false,
      text: `${turnLabel} to move${inCheck ? " · CHECK!" : ""}`,
      checkColor: inCheck ? c.turn() : null,
    };
  }, [fen, mode]);

  const historyPairs = useMemo(() => {
    void fen;
    const h = chessRef.current.history();
    const pairs = [];
    for (let i = 0; i < h.length; i += 2) {
      pairs.push({ num: i / 2 + 1, w: h[i], b: h[i + 1] || "" });
    }
    return pairs;
  }, [fen]);

  const scheduleAiIfNeeded = useCallback((currentMode) => {
    if (aiTimerRef.current) clearTimeout(aiTimerRef.current);
    const c = chessRef.current;
    if (currentMode !== "ai" || c.isGameOver() || c.turn() !== "b") {
      setAiThinking(false);
      return;
    }
    setAiThinking(true);
    const snapshotFen = c.fen();
    aiTimerRef.current = setTimeout(() => {
      const move = pickBestAiMove(snapshotFen);
      if (move && chessRef.current.fen() === snapshotFen) {
        chessRef.current.move(move);
        setLastMove({ from: move.from, to: move.to });
        setFen(chessRef.current.fen());
      }
      setAiThinking(false);
    }, 90);
  }, []);

  const resetGame = useCallback((nextMode = mode) => {
    if (aiTimerRef.current) clearTimeout(aiTimerRef.current);
    chessRef.current = new Chess();
    setSelectedSq(null);
    setLastMove(null);
    setPendingPromo(null);
    setAiThinking(false);
    setFen(chessRef.current.fen());
    if (nextMode !== mode) setMode(nextMode);
  }, [mode]);

  const undoMove = useCallback(() => {
    if (aiTimerRef.current) clearTimeout(aiTimerRef.current);
    setAiThinking(false);
    const c = chessRef.current;
    c.undo();
    if (mode === "ai" && c.turn() === "b") {
      c.undo();
    }
    setSelectedSq(null);
    setPendingPromo(null);
    setLastMove(null);
    setFen(c.fen());
  }, [mode]);

  const commitMove = useCallback((from, to, promotion = undefined) => {
    const c = chessRef.current;
    const moved = c.move({ from, to, promotion });
    if (!moved) return;
    setSelectedSq(null);
    setPendingPromo(null);
    setLastMove({ from: moved.from, to: moved.to });
    setFen(c.fen());
    scheduleAiIfNeeded(mode);
  }, [mode, scheduleAiIfNeeded]);

  const onSquareClick = (sqName, piece) => {
    const c = chessRef.current;
    if (c.isGameOver() || aiThinking) return;
    if (mode === "ai" && c.turn() !== "w") return;

    if (selectedSq && legalTargetMap.has(sqName)) {
      const options = legalTargetMap.get(sqName);
      if (options.some((m) => m.promotion)) {
        setPendingPromo({ from: selectedSq, to: sqName });
        return;
      }
      commitMove(selectedSq, sqName);
      return;
    }

    if (piece && piece.color === c.turn()) {
      setSelectedSq(sqName === selectedSq ? null : sqName);
    } else {
      setSelectedSq(null);
    }
  };

  const rows = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const cols = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const files = "abcdefgh";

  return (
    <>
      <div className="fa-game-toolbar">
        <div className="fa-game-meta">
          <span className="fa-game-badge">CHESS.JS ENGINE</span>
          <strong style={{ fontSize: 13 }}>Shadow Chess</strong>
          <span className="fa-game-badge" style={{ color: statusInfo.over ? "#fbbf24" : "#cfd5eb" }}>
            {aiThinking ? "AI Thinking..." : statusInfo.text}
          </span>
        </div>

        <div className="fa-game-controls-group">
          <button
            type="button"
            className={`fa-pill-btn ${mode === "ai" ? "active" : ""}`}
            onClick={() => resetGame("ai")}
          >
            <Cpu size={13} />
            vs AI
          </button>
          <button
            type="button"
            className={`fa-pill-btn ${mode === "pvp" ? "active" : ""}`}
            onClick={() => resetGame("pvp")}
          >
            <Users size={13} />
            Pass & Play
          </button>
          <button type="button" className="fa-pill-btn" onClick={() => setFlipped((f) => !f)}>
            <ArrowUpDown size={13} />
            Flip
          </button>
          <button type="button" className="fa-pill-btn" onClick={undoMove}>
            <Undo2 size={13} />
            Undo
          </button>
          <button type="button" className="fa-pill-btn" onClick={() => resetGame(mode)}>
            <RotateCcw size={13} />
            New
          </button>
        </div>
      </div>

      <div className="fa-chess-layout">
        <div className="fa-chess-board-wrap" style={{ position: "relative" }}>
          <div className="fa-chess-board" role="grid" aria-label="Chess Board">
            {rows.map((r) =>
              cols.map((c) => {
                const sqName = `${files[c]}${8 - r}`;
                const piece = board[r][c];
                const isLight = (r + c) % 2 === 0;
                const isSelected = selectedSq === sqName;
                const isTarget = legalTargetMap.has(sqName);
                const isLast = lastMove && (lastMove.from === sqName || lastMove.to === sqName);
                const isCheckKing =
                  piece && piece.type === "k" && statusInfo.checkColor === piece.color;

                return (
                  <button
                    key={sqName}
                    type="button"
                    className={`fa-chess-sq ${isLight ? "light" : "dark"} ${
                      isSelected ? "selected" : ""
                    } ${isLast ? "last-move" : ""} ${isCheckKing ? "in-check" : ""}`}
                    onClick={() => onSquareClick(sqName, piece)}
                    aria-label={sqName}
                  >
                    {piece && (
                      <span className={`fa-chess-piece ${piece.color === "w" ? "white" : "black"}`}>
                        {PIECE_GLYPHS[piece.color][piece.type]}
                      </span>
                    )}
                    {isTarget && !piece && <span className="fa-chess-dot" />}
                    {isTarget && piece && <span className="fa-chess-capture-ring" />}
                  </button>
                );
              })
            )}
          </div>

          {pendingPromo && (
            <div className="fa-game-overlay">
              <span className="fa-overlay-kicker">PAWN PROMOTION</span>
              <div style={{ display: "flex", gap: 10 }}>
                {["q", "r", "b", "n"].map((promo) => (
                  <button
                    key={promo}
                    type="button"
                    className="fa-pill-btn primary"
                    style={{ fontSize: 24, padding: "10px 16px" }}
                    onClick={() => commitMove(pendingPromo.from, pendingPromo.to, promo)}
                  >
                    {PIECE_GLYPHS[chessRef.current.turn()][promo]}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <aside className="fa-chess-sidebar">
          <div className="fa-hud-label">Move History</div>
          <div className="fa-chess-moves">
            {historyPairs.length === 0 ? (
              <span style={{ gridColumn: "1 / -1", color: "#6c7285" }}>
                Click any piece to begin.
              </span>
            ) : (
              historyPairs.map((p) => (
                <React.Fragment key={p.num}>
                  <span style={{ color: "#6c7285" }}>{p.num}.</span>
                  <span>{p.w}</span>
                  <span>{p.b}</span>
                </React.Fragment>
              ))
            )}
          </div>
          {statusInfo.over && (
            <button type="button" className="fa-arcade-cta" onClick={() => resetGame(mode)}>
              <RotateCcw size={15} />
              Play New Match
            </button>
          )}
        </aside>
      </div>
    </>
  );
}
