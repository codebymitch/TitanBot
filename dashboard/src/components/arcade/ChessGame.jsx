import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { Chessboard } from "react-chessboard";
import { ArrowUpDown, Cpu, RotateCcw, Undo2, Users } from "lucide-react";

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
  }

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

function findKingSquare(chess, color) {
  const board = chess.board();
  const files = "abcdefgh";
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = board[r][c];
      if (sq && sq.type === "k" && sq.color === color) {
        return `${files[c]}${8 - r}`;
      }
    }
  }
  return null;
}

export default function ChessGame() {
  const chessRef = useRef(new Chess());
  const aiTimerRef = useRef(null);
  const boardWrapRef = useRef(null);

  const [fen, setFen] = useState(() => chessRef.current.fen());
  const [mode, setMode] = useState("ai"); // 'ai' | 'pvp'
  const [flipped, setFlipped] = useState(false);
  const [selectedSq, setSelectedSq] = useState(null);
  const [optionSquares, setOptionSquares] = useState({});
  const [lastMove, setLastMove] = useState(null);
  const [moveFrom, setMoveFrom] = useState(null);
  const [moveTo, setMoveTo] = useState(null);
  const [showPromoDialog, setShowPromoDialog] = useState(false);
  const [aiThinking, setAiThinking] = useState(false);
  const [boardWidth, setBoardWidth] = useState(440);

  useEffect(() => {
    const el = boardWrapRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const size = Math.floor(Math.max(240, Math.min(rect.width - 8, rect.height - 8, 500)));
      if (Number.isFinite(size) && size >= 240) {
        setBoardWidth(size);
      }
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    window.addEventListener("resize", updateSize);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", updateSize);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (aiTimerRef.current) clearTimeout(aiTimerRef.current);
    };
  }, []);

  const statusInfo = useMemo(() => {
    void fen;
    const c = chessRef.current;
    if (c.isCheckmate()) {
      const winner = c.turn() === "w" ? "Black" : "White";
      return { over: true, text: `Checkmate · ${winner} Wins`, checkColor: c.turn() };
    }
    if (c.isStalemate()) return { over: true, text: "Stalemate · Draw", checkColor: null };
    if (c.isThreefoldRepetition()) {
      return { over: true, text: "Threefold Repetition · Draw", checkColor: null };
    }
    if (c.isInsufficientMaterial()) {
      return { over: true, text: "Insufficient Material · Draw", checkColor: null };
    }
    if (c.isDraw()) return { over: true, text: "Draw", checkColor: null };
    const turnLabel = c.turn() === "w" ? "White" : mode === "ai" ? "Chess AI" : "Black";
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

  const resetGame = useCallback(
    (nextMode = mode) => {
      if (aiTimerRef.current) clearTimeout(aiTimerRef.current);
      chessRef.current = new Chess();
      setSelectedSq(null);
      setOptionSquares({});
      setLastMove(null);
      setMoveFrom(null);
      setMoveTo(null);
      setShowPromoDialog(false);
      setAiThinking(false);
      setFen(chessRef.current.fen());
      if (nextMode !== mode) setMode(nextMode);
    },
    [mode]
  );

  const undoMove = useCallback(() => {
    if (aiTimerRef.current) clearTimeout(aiTimerRef.current);
    setAiThinking(false);
    const c = chessRef.current;
    c.undo();
    if (mode === "ai" && c.turn() === "b") {
      c.undo();
    }
    setSelectedSq(null);
    setOptionSquares({});
    setMoveFrom(null);
    setMoveTo(null);
    setShowPromoDialog(false);
    setLastMove(null);
    setFen(c.fen());
  }, [mode]);

  const computeMoveOptions = useCallback((square) => {
    const c = chessRef.current;
    const moves = c.moves({ square, verbose: true });
    if (moves.length === 0) {
      setOptionSquares({});
      return false;
    }
    const styles = {
      [square]: { backgroundColor: "rgba(88, 101, 242, 0.55)" },
    };
    for (const m of moves) {
      const targetPiece = c.get(m.to);
      styles[m.to] = {
        background:
          targetPiece && targetPiece.color !== c.get(square)?.color
            ? "radial-gradient(circle, rgba(244, 63, 94, 0.65) 62%, transparent 64%)"
            : "radial-gradient(circle, rgba(56, 189, 248, 0.62) 22%, transparent 24%)",
        borderRadius: "50%",
      };
    }
    setOptionSquares(styles);
    return true;
  }, []);

  const executeMove = useCallback(
    (from, to, promotion = "q") => {
      const c = chessRef.current;
      try {
        const move = c.move({ from, to, promotion });
        if (!move) return false;
        setSelectedSq(null);
        setOptionSquares({});
        setMoveFrom(null);
        setMoveTo(null);
        setShowPromoDialog(false);
        setLastMove({ from: move.from, to: move.to });
        setFen(c.fen());
        scheduleAiIfNeeded(mode);
        return true;
      } catch {
        return false;
      }
    },
    [mode, scheduleAiIfNeeded]
  );

  const onSquareClick = useCallback(
    (square) => {
      const c = chessRef.current;
      if (c.isGameOver() || aiThinking) return;
      if (mode === "ai" && c.turn() !== "w") return;

      if (!selectedSq) {
        const hasMoves = computeMoveOptions(square);
        if (hasMoves) setSelectedSq(square);
        return;
      }

      if (selectedSq === square) {
        setSelectedSq(null);
        setOptionSquares({});
        return;
      }

      const moves = c.moves({ square: selectedSq, verbose: true });
      const found = moves.find((m) => m.from === selectedSq && m.to === square);
      if (!found) {
        const hasMoves = computeMoveOptions(square);
        setSelectedSq(hasMoves ? square : null);
        return;
      }

      if (found.promotion) {
        setMoveFrom(selectedSq);
        setMoveTo(square);
        setShowPromoDialog(true);
        return;
      }

      executeMove(selectedSq, square);
    },
    [aiThinking, computeMoveOptions, executeMove, mode, selectedSq]
  );

  const onPieceDrop = useCallback(
    (sourceSquare, targetSquare, piece) => {
      const c = chessRef.current;
      if (c.isGameOver() || aiThinking) return false;
      if (mode === "ai" && c.turn() !== "w") return false;

      const promotion = piece && piece[1] ? piece[1].toLowerCase() : "q";
      return executeMove(sourceSquare, targetSquare, promotion);
    },
    [aiThinking, executeMove, mode]
  );

  const onPromotionPieceSelect = useCallback(
    (piece, promoteFromSquare, promoteToSquare) => {
      const from = promoteFromSquare || moveFrom;
      const to = promoteToSquare || moveTo;
      if (piece && from && to) {
        return executeMove(from, to, piece[1].toLowerCase());
      }
      setShowPromoDialog(false);
      setMoveFrom(null);
      setMoveTo(null);
      return false;
    },
    [executeMove, moveFrom, moveTo]
  );

  const isDraggablePiece = useCallback(
    ({ piece }) => {
      const c = chessRef.current;
      if (c.isGameOver() || aiThinking) return false;
      if (mode === "ai" && c.turn() !== "w") return false;
      return piece.startsWith(c.turn());
    },
    [aiThinking, mode]
  );

  const customSquareStyles = useMemo(() => {
    void fen;
    const styles = { ...optionSquares };
    if (lastMove) {
      styles[lastMove.from] = {
        ...styles[lastMove.from],
        boxShadow: "inset 0 0 0 2px rgba(56, 189, 248, 0.55)",
      };
      styles[lastMove.to] = {
        ...styles[lastMove.to],
        boxShadow: "inset 0 0 0 2px rgba(56, 189, 248, 0.75)",
      };
    }
    if (statusInfo.checkColor) {
      const kingSq = findKingSquare(chessRef.current, statusInfo.checkColor);
      if (kingSq) {
        styles[kingSq] = {
          ...styles[kingSq],
          background:
            "radial-gradient(circle, rgba(244, 63, 94, 0.78), rgba(190, 18, 60, 0.48))",
        };
      }
    }
    return styles;
  }, [fen, lastMove, optionSquares, statusInfo.checkColor]);

  return (
    <>
      <div className="fa-game-toolbar">
        <div className="fa-game-meta">
          <span className="fa-game-badge">CHESS.JS + REACT-CHESSBOARD</span>
          <strong style={{ fontSize: 13 }}>Open-Source Chess</strong>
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
            <Cpu size={13} strokeWidth={2.2} />
            vs AI
          </button>
          <button
            type="button"
            className={`fa-pill-btn ${mode === "pvp" ? "active" : ""}`}
            onClick={() => resetGame("pvp")}
          >
            <Users size={13} strokeWidth={2.2} />
            2-Player
          </button>
          <button type="button" className="fa-pill-btn" onClick={() => setFlipped((f) => !f)}>
            <ArrowUpDown size={13} strokeWidth={2.2} />
            Flip
          </button>
          <button type="button" className="fa-pill-btn" onClick={undoMove}>
            <Undo2 size={13} strokeWidth={2.2} />
            Undo
          </button>
          <button type="button" className="fa-pill-btn" onClick={() => resetGame(mode)}>
            <RotateCcw size={13} strokeWidth={2.2} />
            New
          </button>
        </div>
      </div>

      <div className="fa-chess-layout">
        <div className="fa-chess-board-wrap" ref={boardWrapRef}>
          <div style={{ width: boardWidth, maxWidth: "100%" }}>
            <Chessboard
              id="fallenangel-chess"
              position={fen}
              boardWidth={boardWidth}
              boardOrientation={flipped ? "black" : "white"}
              isDraggablePiece={isDraggablePiece}
              onPieceDrop={onPieceDrop}
              onSquareClick={onSquareClick}
              onPromotionPieceSelect={onPromotionPieceSelect}
              promotionToSquare={moveTo}
              showPromotionDialog={showPromoDialog}
              customSquareStyles={customSquareStyles}
              customDarkSquareStyle={{ backgroundColor: "#141824" }}
              customLightSquareStyle={{ backgroundColor: "#252b3d" }}
              customBoardStyle={{
                borderRadius: "10px",
                border: "2px solid rgba(255, 255, 255, 0.14)",
                boxShadow: "0 18px 50px rgba(0, 0, 0, 0.7)",
              }}
              animationDuration={180}
            />
          </div>
        </div>

        <aside className="fa-chess-sidebar">
          <div className="fa-hud-label">Move History</div>
          <div className="fa-chess-moves">
            {historyPairs.length === 0 ? (
              <span style={{ gridColumn: "1 / -1", color: "#6c7285" }}>
                Drag or click any piece to begin.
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
            <button type="button" className="fa-arcade-cta btn-3d" onClick={() => resetGame(mode)}>
              <RotateCcw size={15} strokeWidth={2.2} />
              Play New Match
            </button>
          )}
        </aside>
      </div>
    </>
  );
}
