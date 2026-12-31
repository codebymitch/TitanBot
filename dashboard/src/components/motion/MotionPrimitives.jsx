import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Check, Search, X } from "lucide-react";
import { isAppReducedMotion } from "../../utils/webSettings";

const MotionConfigContext = createContext({ reducedMotion: "never", isReduced: false });

export function MotionConfig({ reducedMotion = "never", children }) {
  const [explicitReduced, setExplicitReduced] = useState(() =>
    reducedMotion === "always" ? true : isAppReducedMotion()
  );

  useEffect(() => {
    if (reducedMotion === "always") {
      setExplicitReduced(true);
      return undefined;
    }
    const sync = () => setExplicitReduced(isAppReducedMotion());
    sync();
    window.addEventListener("fa-motion-change", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("fa-motion-change", sync);
      window.removeEventListener("storage", sync);
    };
  }, [reducedMotion]);

  const value = useMemo(
    () => ({
      reducedMotion: explicitReduced ? "always" : "never",
      isReduced: explicitReduced,
    }),
    [explicitReduced]
  );

  return (
    <MotionConfigContext.Provider value={value}>
      {children}
    </MotionConfigContext.Provider>
  );
}

export function useMotionConfig() {
  return useContext(MotionConfigContext);
}

/* ==========================================================================
   1. 3D CARD TILT & RADIAL CURSOR GLARE
   ========================================================================== */
export function TiltCard({
  children,
  className = "",
  maxTilt = 6,
  as: Tag = "div",
  style = {},
  ...props
}) {
  const cardRef = useRef(null);
  const canHoverRef = useRef(false);

  useEffect(() => {
    const updateCanHover = () => {
      canHoverRef.current =
        typeof window !== "undefined" &&
        window.matchMedia("(hover: hover) and (pointer: fine)").matches &&
        !isAppReducedMotion();
    };
    updateCanHover();
    window.addEventListener("fa-motion-change", updateCanHover);
    return () => window.removeEventListener("fa-motion-change", updateCanHover);
  }, []);

  const handleMove = useCallback(
    (e) => {
      if (!canHoverRef.current || !cardRef.current) return;
      const rect = cardRef.current.getBoundingClientRect();
      const px = (e.clientX - rect.left) / rect.width;
      const py = (e.clientY - rect.top) / rect.height;
      const rx = (0.5 - py) * maxTilt * 2;
      const ry = (px - 0.5) * maxTilt * 2;
      cardRef.current.style.transform = `perspective(960px) rotateX(${rx.toFixed(
        2
      )}deg) rotateY(${ry.toFixed(2)}deg) translate3d(0, -2px, 0)`;
      cardRef.current.style.setProperty("--glare-x", `${(px * 100).toFixed(1)}%`);
      cardRef.current.style.setProperty("--glare-y", `${(py * 100).toFixed(1)}%`);
    },
    [maxTilt]
  );

  const handleLeave = useCallback(() => {
    if (!cardRef.current) return;
    cardRef.current.style.transform =
      "perspective(960px) rotateX(0deg) rotateY(0deg) translate3d(0, 0, 0)";
  }, []);

  return (
    <Tag
      ref={cardRef}
      className={`fa-tilt-card ${className}`}
      style={style}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      {...props}
    >
      <span className="fa-tilt-glare" aria-hidden="true" />
      {children}
    </Tag>
  );
}

/* ==========================================================================
   2. BLUR ICON & TEXT STATE SWAPS
   ========================================================================== */
export function BlurIconSwap({ iconKey, children, className = "" }) {
  return (
    <span key={iconKey} className={`fa-blur-swap ${className}`}>
      {children}
    </span>
  );
}

export function BlurTextSwap({ textKey, children, className = "" }) {
  return (
    <span key={textKey} className={`fa-blur-swap ${className}`}>
      {children}
    </span>
  );
}

export function ShimmerText({ children, className = "" }) {
  return <span className={`fa-shimmer-text ${className}`}>{children}</span>;
}

/* ==========================================================================
   3. SMOOTH SVG CHECKMARK & SPRING TOGGLE
   ========================================================================== */
export function AnimatedCheckbox({ checked, onChange, label, id }) {
  return (
    <label className="fa-checkbox-wrap" htmlFor={id}>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange?.(e.target.checked)}
        className="fa-sr-only"
      />
      <span className={`fa-checkbox-box ${checked ? "is-checked" : ""}`}>
        <svg viewBox="0 0 20 20" fill="none" width="14" height="14" aria-hidden="true">
          <path
            d="M4.5 10.5L8.2 14.2L15.6 6.2"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`fa-check-path ${checked ? "is-checked" : ""}`}
          />
        </svg>
      </span>
      {label ? <span>{label}</span> : null}
    </label>
  );
}

export function SpringToggle({ checked, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`fa-toggle-btn ${checked ? "is-on" : ""}`}
      onClick={() => onChange?.(!checked)}
    >
      <span className="fa-toggle-thumb" aria-hidden="true" />
    </button>
  );
}

/* ==========================================================================
   4. ODOMETER ROLLING NUMBER COUNTER
   ========================================================================== */
const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

export function OdometerNumber({ value, className = "" }) {
  const str = String(value ?? "");
  return (
    <span className={`fa-odometer ${className}`} aria-label={str}>
      {str.split("").map((ch, idx) => {
        if (!/[0-9]/.test(ch)) {
          return (
            <span key={`sep-${idx}`} aria-hidden="true">
              {ch}
            </span>
          );
        }
        const digit = Number(ch);
        return (
          <span key={`slot-${idx}`} className="fa-odometer-slot" aria-hidden="true">
            <span
              className="fa-odometer-strip"
              style={{
                transform: `translate3d(0, -${digit * 1.1}em, 0)`,
                transitionDelay: `${Math.min(idx * 24, 96)}ms`,
              }}
            >
              {DIGITS.map((d) => (
                <span key={d}>{d}</span>
              ))}
            </span>
          </span>
        );
      })}
    </span>
  );
}

/* ==========================================================================
   5. TRAILING MULTI-LINE REVEAL
   ========================================================================== */
export function TrailingReveal({ lines = [], className = "" }) {
  const ref = useRef(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisible(true);
          io.disconnect();
        }
      },
      { threshold: 0.2 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div ref={ref} className={`fa-trailing-reveal ${className}`}>
      {lines.map((line, i) => (
        <div key={i} className="fa-trailing-line-mask">
          <div
            className={`fa-trailing-line ${visible ? "is-visible" : ""}`}
            style={{ transitionDelay: `${i * 55}ms` }}
          >
            {line}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ==========================================================================
   6. SMART TOOLTIP GROUP (Animate first fade, skip on adjacent hovers)
   ========================================================================== */
const TooltipGroupCtx = createContext({
  isWarm: () => false,
  markEnter: () => {},
  markLeave: () => {},
});

export function TooltipGroup({ children }) {
  const warmUntilRef = useRef(0);
  const value = useMemo(
    () => ({
      isWarm: () => Date.now() < warmUntilRef.current,
      markEnter: () => {
        warmUntilRef.current = Date.now() + 999999;
      },
      markLeave: () => {
        warmUntilRef.current = Date.now() + 260;
      },
    }),
    []
  );
  return <TooltipGroupCtx.Provider value={value}>{children}</TooltipGroupCtx.Provider>;
}

export function SmartTooltip({ content, children, className = "" }) {
  const group = useContext(TooltipGroupCtx);
  const [open, setOpen] = useState(false);
  const [shouldAnimate, setShouldAnimate] = useState(true);

  const handleEnter = () => {
    const warm = group.isWarm();
    setShouldAnimate(!warm);
    group.markEnter();
    setOpen(true);
  };

  const handleLeave = () => {
    group.markLeave();
    setOpen(false);
  };

  return (
    <span
      className={`fa-tooltip-anchor ${className}`}
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
      onFocus={handleEnter}
      onBlur={handleLeave}
    >
      {children}
      {open ? (
        <span
          role="tooltip"
          className="fa-tooltip-bubble"
          data-animate={shouldAnimate ? "true" : "false"}
          style={{
            left: "50%",
            bottom: "calc(100% + 8px)",
            transform: "translate3d(-50%, 0, 0)",
          }}
        >
          {content}
        </span>
      ) : null}
    </span>
  );
}

/* ==========================================================================
   7. ORIGIN-AWARE POPOVER (Never scales from 0; transforms from trigger)
   ========================================================================== */
export function OriginPopover({ trigger, children, align = "right", className = "" }) {
  const [open, setOpen] = useState(false);
  const [origin, setOrigin] = useState("top right");
  const wrapRef = useRef(null);
  const triggerRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const toggle = (e) => {
    if (triggerRef.current) {
      const r = triggerRef.current.getBoundingClientRect();
      const cx = e.clientX ? e.clientX - r.left : r.width / 2;
      const pct = Math.max(12, Math.min(88, (cx / Math.max(r.width, 1)) * 100));
      setOrigin(`top ${pct.toFixed(0)}%`);
    }
    setOpen((v) => !v);
  };

  return (
    <div ref={wrapRef} className={`fa-popover-wrap ${className}`}>
      <div ref={triggerRef} onClick={toggle} style={{ display: "inline-flex" }}>
        {trigger({ open })}
      </div>
      {open ? (
        <div
          className="fa-popover-panel fa-popover-menu"
          style={{
            "--popover-origin": origin,
            [align === "left" ? "left" : "right"]: 0,
          }}
        >
          {typeof children === "function"
            ? children({ close: () => setOpen(false) })
            : children}
        </div>
      ) : null}
    </div>
  );
}

/* ==========================================================================
   8. AVATAR GROUP WITH NEIGHBOR LIFT
   ========================================================================== */
export function AvatarGroup({ items = [] }) {
  const [hoveredIdx, setHoveredIdx] = useState(null);

  return (
    <div className="fa-avatar-group" onMouseLeave={() => setHoveredIdx(null)}>
      {items.map((item, idx) => {
        const isHovered = hoveredIdx === idx;
        const isNeighbor =
          hoveredIdx !== null && Math.abs(hoveredIdx - idx) === 1;
        return (
          <div
            key={item.id || idx}
            className={`fa-avatar-item ${isHovered ? "is-hovered" : ""} ${
              isNeighbor ? "is-neighbor" : ""
            }`}
            style={{ background: item.color || undefined }}
            onMouseEnter={() => setHoveredIdx(idx)}
            title={item.name}
          >
            {item.src ? (
              <img src={item.src} alt={item.name} width={34} height={34} />
            ) : (
              item.initials || item.name?.slice(0, 2).toUpperCase()
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ==========================================================================
   9. SPRING-OVERSHOOT CARD STACK
   ========================================================================== */
export function SpringCardStack({ cards = [] }) {
  const [active, setActive] = useState(0);

  const cycle = () => {
    setActive((prev) => (prev + 1) % Math.max(cards.length, 1));
  };

  return (
    <div
      className="fa-card-stack"
      onClick={cycle}
      role="button"
      tabIndex={0}
      aria-label="Cycle live preview card"
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          cycle();
        }
      }}
    >
      {cards.map((card, i) => {
        const offset = (i - active + cards.length) % cards.length;
        const y = offset * 12;
        const scale = 1 - offset * 0.045;
        const opacity = offset > 2 ? 0 : 1 - offset * 0.22;
        const z = cards.length - offset;
        return (
          <div
            key={card.id || i}
            className="fa-stack-card"
            style={{
              zIndex: z,
              opacity,
              transform: `translate3d(0, ${y}px, 0) scale(${scale})`,
            }}
          >
            <div className="fa-stack-card-head">
              <span className="fa-stack-badge">{card.badge}</span>
              <span className="fa-stack-time">{card.time}</span>
            </div>
            <strong>{card.title}</strong>
            <p>{card.body}</p>
          </div>
        );
      })}
    </div>
  );
}

/* ==========================================================================
   10. LEARN MORE EXPANDING ARROW & STAR BURST BUTTON
   ========================================================================== */
export function LearnMoreLink({ children, onClick, className = "" }) {
  return (
    <button type="button" className={`fa-learn-more fa-btn ${className}`} onClick={onClick}>
      <span>{children}</span>
      <span className="fa-learn-arrow" aria-hidden="true">
        <span className="fa-learn-arrow-shaft" />
        <span className="fa-learn-arrow-head">›</span>
      </span>
    </button>
  );
}

export function StarBurstButton({ starred, onToggle, label = "Favorite" }) {
  const [bursts, setBursts] = useState([]);

  const handleClick = () => {
    const next = !starred;
    onToggle?.(next);
    if (next) {
      const id = Date.now();
      setBursts((prev) => [...prev, id]);
      setTimeout(() => {
        setBursts((prev) => prev.filter((item) => item !== id));
      }, 320);
    }
  };

  return (
    <button
      type="button"
      className={`fa-icon-btn fa-star-btn ${starred ? "is-starred" : ""}`}
      onClick={handleClick}
      aria-pressed={starred}
      aria-label={label}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill={starred ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="2"
        aria-hidden="true"
      >
        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
      </svg>
      {bursts.map((bId) =>
        [0, 60, 120, 180, 240, 300].map((deg) => {
          const rad = (deg * Math.PI) / 180;
          const px = `${(Math.cos(rad) * 20).toFixed(1)}px`;
          const py = `${(Math.sin(rad) * 20).toFixed(1)}px`;
          return (
            <span
              key={`${bId}-${deg}`}
              className="fa-star-particle"
              style={{ "--px": px, "--py": py }}
              aria-hidden="true"
            />
          );
        })
      )}
    </button>
  );
}

/* ==========================================================================
   11. CONFETTI PEAK-END CELEBRATION CANVAS
   ========================================================================== */
export function ConfettiBurst({ triggerKey }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    if (!triggerKey) return;
    if (isAppReducedMotion()) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const palette = ["#7888ff", "#5865f2", "#cfd5eb", "#34d399", "#ffffff"];
    const pieces = Array.from({ length: 54 }, () => ({
      x: canvas.width * (0.35 + Math.random() * 0.3),
      y: canvas.height * 0.36,
      vx: (Math.random() - 0.5) * 11,
      vy: -Math.random() * 11 - 3,
      size: 4 + Math.random() * 4,
      color: palette[Math.floor(Math.random() * palette.length)],
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.25,
      life: 1,
    }));

    let raf;
    const tick = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      let alive = false;
      for (const p of pieces) {
        p.vy += 0.32;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vr;
        p.life -= 0.016;
        if (p.life > 0) {
          alive = true;
          ctx.save();
          ctx.globalAlpha = Math.max(0, p.life);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.65);
          ctx.restore();
        }
      }
      if (alive) {
        raf = requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [triggerKey]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        position: "fixed",
        inset: 0,
        pointerEvents: "none",
        zIndex: 150,
      }}
    />
  );
}

/* ==========================================================================
   12. DECAYING ERROR-STATE SHAKE INPUT
   ========================================================================== */
export function ShakeInput({ error, className = "", ...props }) {
  const [shaking, setShaking] = useState(false);

  useEffect(() => {
    if (!error) return;
    setShaking(true);
    const t = setTimeout(() => setShaking(false), 280);
    return () => clearTimeout(t);
  }, [error]);

  return (
    <div className={`fa-input-field ${shaking ? "fa-shake-error" : ""} ${error ? "has-error" : ""}`}>
      <input className={`fa-input ${className}`} {...props} />
      {error ? <span className="fa-input-error">{error}</span> : null}
    </div>
  );
}

/* ==========================================================================
   13. TOAST NOTIFICATIONS (Curved arc entry, fast 150ms exit)
   ========================================================================== */
const ToastCtx = createContext({ push: () => {} });

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const dismiss = useCallback((id) => {
    setToasts((prev) =>
      prev.map((t) => (t.id === id ? { ...t, exiting: true } : t))
    );
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 160);
  }, []);

  const push = useCallback(
    (title, detail = "") => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-2), { id, title, detail, exiting: false }]);
      setTimeout(() => dismiss(id), 3200);
    },
    [dismiss]
  );

  return (
    <ToastCtx.Provider value={{ push }}>
      {children}
      <div className="fa-toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className="fa-toast"
            data-exiting={t.exiting ? "true" : "false"}
          >
            <div>
              <strong style={{ display: "block", fontSize: 12 }}>{t.title}</strong>
              {t.detail ? (
                <small style={{ color: "var(--fa-text-muted)", fontSize: 11 }}>
                  {t.detail}
                </small>
              ) : null}
            </div>
            <button
              type="button"
              className="fa-icon-btn"
              onClick={() => dismiss(t.id)}
              aria-label="Dismiss notification"
              style={{ minWidth: 44, minHeight: 44 }}
            >
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  return useContext(ToastCtx);
}

/* ==========================================================================
   14. SKELETON REVEAL (Soft blur cross-fade from skeleton to real content)
   ========================================================================== */
export function SkeletonReveal({ loading, skeleton, children }) {
  if (loading) return skeleton;
  return <div className="fa-content-blur-in">{children}</div>;
}

/* ==========================================================================
   15. INSTANT COMMAND PALETTE (Zero animation on keyboard shortcuts!)
   ========================================================================== */
export function CommandPalette({ open, onClose, actions = [] }) {
  const [query, setQuery] = useState("");
  const inputRef = useRef(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      inputRef.current?.focus();
    }
  }, [open]);

  if (!open) return null;

  const filtered = actions.filter((a) =>
    a.label.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div
      className="fa-command-backdrop fa-command-palette"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Quick command switcher"
    >
      <div className="fa-command-box" onClick={(e) => e.stopPropagation()}>
        <div className="fa-command-input-row">
          <Search size={15} />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to module or run action…"
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "Enter" && filtered[0]) {
                filtered[0].run();
                onClose();
              }
            }}
          />
          <kbd>ESC</kbd>
        </div>
        <div className="fa-command-list">
          {filtered.length === 0 ? (
            <div className="fa-command-empty">No matching commands</div>
          ) : (
            filtered.map((item) => (
              <button
                key={item.id}
                type="button"
                className="fa-command-item"
                onClick={() => {
                  item.run();
                  onClose();
                }}
              >
                <span>{item.label}</span>
                {item.hint ? <kbd>{item.hint}</kbd> : <Check size={13} opacity={0.4} />}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
