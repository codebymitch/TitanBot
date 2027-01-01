import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Download,
  FileText,
  HelpCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  Undo2,
  X,
} from 'lucide-react';
import { isAppReducedMotion } from '../utils/webSettings';

let lastTooltipClosedAt = 0;

/* ==========================================================================
   DOCS SLUG RESOLVER FOR MODULE ? HELP BUTTONS
   ========================================================================== */
const TITLE_DOCS_MAP = {
  'general settings': 'getting-started',
  commands: 'getting-started',
  'layout & 1-click setup': 'server-architect',
  'auto moderation': 'shield-moderation',
  moderation: 'shield-moderation',
  logging: 'shield-moderation',
  messages: 'messages-tags',
  'custom commands': 'messages-tags',
  'join & grind roles': 'roles-progression',
  'reaction roles': 'roles-progression',
  'welcome & boosts': 'roles-progression',
  'economy & casino': 'underworld-economy',
  'giveaways & birthdays': 'events-community',
  'tickets & transcripts': 'support-desk',
  emojis: 'getting-started',
  'pro customization': 'pro-billing',
  'fallenangel pro': 'pro-billing',
  'fallenangel pro & quests': 'pro-billing',
  'unlock pro (free quests & plans)': 'pro-billing',
};

export function resolveDocsSlug(title = '', explicitSlug = '') {
  if (explicitSlug) return explicitSlug;
  const key = String(title || '').trim().toLowerCase();
  return TITLE_DOCS_MAP[key] || 'getting-started';
}

/* ==========================================================================
   BLURRED ICON / STATE SWAP & TOOLTIPS & ODOMETER
   ========================================================================== */
export function SwapContent({ swapKey, children, className = '' }) {
  return (
    <span key={swapKey} className={`fa-swap-content ${className}`}>
      {children}
    </span>
  );
}

export function SmartTooltip({ text, children, side = 'top' }) {
  const [visible, setVisible] = useState(false);
  const [instant, setInstant] = useState(false);
  const timerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  if (!text) return children;

  const show = () => {
    if (typeof window !== 'undefined' && !window.matchMedia('(hover: hover)').matches) return;
    const warm = Date.now() - lastTooltipClosedAt < 450;
    if (warm || isAppReducedMotion()) {
      setInstant(true);
      setVisible(true);
      return;
    }
    setInstant(false);
    timerRef.current = setTimeout(() => {
      setVisible(true);
    }, 250);
  };

  const hide = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (visible) {
      lastTooltipClosedAt = Date.now();
    }
    setVisible(false);
  };

  return (
    <span
      className="fa-tooltip-wrap"
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
    >
      {children}
      {visible && (
        <span
          role="tooltip"
          className={`fa-tooltip-bubble is-${side} ${instant ? 'is-instant' : ''}`}
        >
          {text}
        </span>
      )}
    </span>
  );
}

const ODO_DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

export function OdometerNumber({ value, prefix = '', suffix = '', className = '' }) {
  const num = Number(value);
  const formatted = Number.isFinite(num) ? num.toLocaleString() : String(value ?? 0);
  const chars = useMemo(() => `${prefix}${formatted}${suffix}`.split(''), [prefix, formatted, suffix]);

  return (
    <span className={`fa-odometer ${className}`} aria-label={`${prefix}${formatted}${suffix}`}>
      {chars.map((ch, idx) => {
        if (ch >= '0' && ch <= '9') {
          const d = Number(ch);
          return (
            <span key={`d-${chars.length - idx}`} className="fa-odo-window" aria-hidden="true">
              <span
                className="fa-odo-strip"
                style={{ transform: `translate3d(0, -${d * 10}%, 0)` }}
              >
                {ODO_DIGITS.map((digit) => (
                  <span key={digit} className="fa-odo-digit">
                    {digit}
                  </span>
                ))}
              </span>
            </span>
          );
        }
        return (
          <span key={`c-${idx}-${ch}`} className="fa-odo-static" aria-hidden="true">
            {ch}
          </span>
        );
      })}
    </span>
  );
}

/* ==========================================================================
   DETERMINISTIC MEASURED SLIDING PILL TABS WITH SQUASH & STRETCH
   ========================================================================== */
export function SegmentedTabs({ tabs = [], activeTab, onChange, className = '' }) {
  const listRef = useRef(null);
  const tabsRef = useRef(new Map());
  const hasMountedRef = useRef(false);
  const prevTabRef = useRef(activeTab);
  const stretchToggleRef = useRef(false);
  const [pillStyle, setPillStyle] = useState({
    left: 0,
    width: 0,
    ready: false,
    animate: false,
    phase: 'idle',
  });

  useLayoutEffect(() => {
    const activeBtn = tabsRef.current.get(activeTab);
    if (!activeBtn) return;

    const nextLeft = activeBtn.offsetLeft;
    const nextWidth = activeBtn.offsetWidth;
    const tabChanged = prevTabRef.current !== activeTab;
    prevTabRef.current = activeTab;
    const shouldAnimate = hasMountedRef.current && !isAppReducedMotion();
    hasMountedRef.current = true;

    let phase = 'idle';
    if (shouldAnimate && tabChanged) {
      stretchToggleRef.current = !stretchToggleRef.current;
      phase = stretchToggleRef.current ? 'a' : 'b';
    }

    setPillStyle({
      left: nextLeft,
      width: nextWidth,
      ready: true,
      animate: shouldAnimate,
      phase,
    });
  }, [activeTab, tabs]);

  useEffect(() => {
    const listEl = listRef.current;
    if (!listEl || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => {
      const activeBtn = tabsRef.current.get(activeTab);
      if (activeBtn) {
        setPillStyle((prev) => ({
          ...prev,
          left: activeBtn.offsetLeft,
          width: activeBtn.offsetWidth,
          ready: true,
          animate: false,
          phase: 'idle',
        }));
      }
    });
    ro.observe(listEl);
    return () => ro.disconnect();
  }, [activeTab]);

  return (
    <div className={`sapphire-sliding-tabs-wrap ${className}`}>
      <div className="sapphire-sliding-tabs" ref={listRef} role="tablist">
        {pillStyle.ready && (
          <span
            className="sapphire-segmented-pill"
            aria-hidden="true"
            style={{
              width: `${pillStyle.width}px`,
              transform: `translate3d(${Math.round(pillStyle.left)}px, 0, 0)`,
              transition: pillStyle.animate
                ? 'transform 250ms cubic-bezier(0.34, 1.56, 0.64, 1), width 250ms cubic-bezier(0.34, 1.56, 0.64, 1)'
                : 'none',
            }}
          >
            <span
              className={`sapphire-segmented-pill-inner ${
                pillStyle.phase === 'a'
                  ? 'is-stretch-a'
                  : pillStyle.phase === 'b'
                    ? 'is-stretch-b'
                    : ''
              }`}
            />
          </span>
        )}
        {tabs.map((item) => {
          const Icon = item.icon;
          const isActive = item.key === activeTab;
          return (
            <button
              key={item.key}
              ref={(el) => {
                if (el) tabsRef.current.set(item.key, el);
                else tabsRef.current.delete(item.key);
              }}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`sapphire-segmented-tab ${isActive ? 'active' : ''}`}
              onClick={() => onChange?.(item.key)}
            >
              {Icon && <Icon size={15} strokeWidth={2.2} />}
              <span>{item.label}</span>
              {item.badge !== undefined && item.badge !== null && (
                <span className="sapphire-tab-badge">
                  <OdometerNumber value={item.badge} />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export const SlidingTabBar = SegmentedTabs;

/* ==========================================================================
   CUSTOM SELECT DROPDOWN (PORTALED AT z-index: 9999, AUTO-FLIPPING)
   ========================================================================== */
export function CustomSelect({
  options = [],
  value,
  onChange,
  placeholder = 'Select...',
  searchable,
  disabled = false,
  className = '',
  allowClear = false,
  clearLabel = '',
  ariaLabel,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const [coords, setCoords] = useState({ top: 0, bottom: 0, left: 0, width: 220, dropUp: false });

  const wrapRef = useRef(null);
  const triggerRef = useRef(null);
  const popoverRef = useRef(null);
  const searchInputRef = useRef(null);

  const allOptions = useMemo(() => {
    const base = Array.isArray(options) ? options : [];
    if (!allowClear) return base;
    return [{ value: '', label: clearLabel || placeholder, isClear: true }, ...base];
  }, [options, allowClear, clearLabel, placeholder]);

  const showSearch = searchable ?? allOptions.length > 6;

  const selected = useMemo(
    () => allOptions.find((o) => String(o.value ?? '') === String(value ?? '')) || null,
    [allOptions, value]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allOptions;
    return allOptions.filter((o) => (o.label || '').toLowerCase().includes(q));
  }, [allOptions, query]);

  const updatePosition = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const menuWidth = Math.max(Math.round(rect.width), 220);
    const estMenuHeight = Math.min(316, Math.max(110, filtered.length * 38 + (showSearch ? 52 : 16)));
    const shouldFlip = rect.bottom + estMenuHeight > window.innerHeight - 16 && rect.top > estMenuHeight * 0.55;
    const clampedLeft = Math.min(
      Math.max(8, Math.round(rect.left)),
      Math.max(8, window.innerWidth - menuWidth - 8)
    );
    setCoords({
      top: Math.round(rect.bottom + 6),
      bottom: Math.round(window.innerHeight - rect.top + 6),
      left: clampedLeft,
      width: menuWidth,
      dropUp: shouldFlip,
    });
  };

  useLayoutEffect(() => {
    if (open) updatePosition();
  }, [open, filtered.length, showSearch]);

  useEffect(() => {
    if (!open) return undefined;
    updatePosition();
    const selIndex = filtered.findIndex((o) => String(o.value ?? '') === String(value ?? ''));
    setActiveIdx(selIndex >= 0 ? selIndex : 0);

    const onDown = (e) => {
      if (wrapRef.current?.contains(e.target) || popoverRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onViewportChange = () => updatePosition();

    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onViewportChange, true);
    window.addEventListener('resize', onViewportChange);
    if (showSearch) {
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onViewportChange, true);
      window.removeEventListener('resize', onViewportChange);
    };
  }, [open, showSearch]);

  const pickOption = (opt) => {
    if (!opt || opt.disabled) return;
    onChange?.(opt.value === '' ? null : opt.value);
    setOpen(false);
    setQuery('');
  };

  const handleKeyDown = (e) => {
    if (!open) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault();
        if (!disabled) setOpen(true);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => (filtered.length ? (i + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
    } else if (e.key === 'Enter' && filtered[activeIdx]) {
      e.preventDefault();
      pickOption(filtered[activeIdx]);
    }
  };

  const popoverNode =
    open && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={popoverRef}
            className={`sapphire-select-popover is-portal ${coords.dropUp ? 'is-up' : ''}`}
            role="listbox"
            data-lenis-prevent
            onKeyDown={handleKeyDown}
            style={{
              position: 'fixed',
              zIndex: 9999,
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              ...(coords.dropUp
                ? { bottom: `${coords.bottom}px`, top: 'auto', transformOrigin: 'bottom left' }
                : { top: `${coords.top}px`, bottom: 'auto', transformOrigin: 'top left' }),
            }}
          >
            {showSearch && (
              <div className="sapphire-pill-search">
                <Search size={14} strokeWidth={2.2} />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActiveIdx(0);
                  }}
                  placeholder="Search..."
                />
                {query && (
                  <button
                    type="button"
                    className="sapphire-search-clear"
                    onClick={() => setQuery('')}
                    aria-label="Clear search"
                  >
                    <X size={12} strokeWidth={2.2} />
                  </button>
                )}
              </div>
            )}

            <div className="sapphire-select-options sapphire-thin-scroll" data-lenis-prevent>
              {filtered.length === 0 ? (
                <div className="sapphire-pill-no-results">No options found</div>
              ) : (
                filtered.map((opt, idx) => {
                  const isSelected = String(opt.value ?? '') === String(value ?? '');
                  const isHighlighted = idx === activeIdx;
                  return (
                    <button
                      key={`${opt.value ?? 'empty'}-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={opt.disabled}
                      className={`sapphire-select-option ${isSelected ? 'is-selected' : ''} ${
                        isHighlighted ? 'is-highlighted' : ''
                      }`}
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => pickOption(opt)}
                    >
                      <span className="sapphire-select-option-left">
                        {opt.color && (
                          <span
                            className="sapphire-select-dot"
                            style={{ background: opt.color }}
                            aria-hidden="true"
                          />
                        )}
                        {opt.prefix && <span className="sapphire-select-prefix">{opt.prefix}</span>}
                        <span>{opt.label}</span>
                        {opt.badge && <em className="fa-warn-tag">{opt.badge}</em>}
                      </span>
                      {isSelected && <Check size={14} strokeWidth={2.2} className="sapphire-pill-option-check" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div
      className={`sapphire-select-wrap ${className}`}
      ref={wrapRef}
      onKeyDown={handleKeyDown}
    >
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel || placeholder}
        className={`sapphire-select-trigger ${open ? 'is-open' : ''}`}
        onClick={() => {
          if (disabled) return;
          if (!open) updatePosition();
          setOpen((o) => !o);
        }}
      >
        <span className="sapphire-select-value">
          {selected?.color && (
            <span
              className="sapphire-select-dot"
              style={{ background: selected.color }}
              aria-hidden="true"
            />
          )}
          {selected?.prefix && <span className="sapphire-select-prefix">{selected.prefix}</span>}
          <span className={`sapphire-select-label ${!selected || selected.isClear ? 'is-muted' : ''}`}>
            {selected ? selected.label : placeholder}
          </span>
        </span>
        <ChevronDown
          size={15}
          strokeWidth={2.2}
          className={`sapphire-select-chevron ${open ? 'is-rotated' : ''}`}
        />
      </button>

      {popoverNode}
    </div>
  );
}

/* ==========================================================================
   CUSTOM COLOR PICKER + SWATCH DISPLAY (PORTALED AT z-index: 9999)
   ========================================================================== */
const COLOR_PRESETS = [
  '#F5C418',
  '#2563EB',
  '#3B82F6',
  '#EF4444',
  '#10B981',
  '#8B5CF6',
  '#F59E0B',
  '#EC4899',
  '#FFFFFF',
  '#111216',
];

function normalizeHex(hex, fallback = '#2563EB') {
  if (!hex || typeof hex !== 'string') return fallback;
  const cleaned = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) return `#${cleaned.toUpperCase()}`;
  return fallback;
}

function hexToHsv(hex) {
  const clean = normalizeHex(hex).slice(1);
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  const s = max === 0 ? 0 : d / max;
  return { h, s, v: max };
}

function hsvToHex(h, s, v) {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let rp = 0;
  let gp = 0;
  let bp = 0;
  if (h < 60) [rp, gp, bp] = [c, x, 0];
  else if (h < 120) [rp, gp, bp] = [x, c, 0];
  else if (h < 180) [rp, gp, bp] = [0, c, x];
  else if (h < 240) [rp, gp, bp] = [0, x, c];
  else if (h < 300) [rp, gp, bp] = [x, 0, c];
  else [rp, gp, bp] = [c, 0, x];
  const toHex = (n) => Math.round((n + m) * 255).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(rp)}${toHex(gp)}${toHex(bp)}`;
}

export function ColorPickerField({ value = '#2563EB', onChange, label = 'Pick color', disabled = false }) {
  const normalized = normalizeHex(value, '#2563EB');
  const [open, setOpen] = useState(false);
  const [hsv, setHsv] = useState(() => hexToHsv(normalized));
  const [hexDraft, setHexDraft] = useState(normalized);
  const [coords, setCoords] = useState({ top: 0, bottom: 0, left: 0, dropUp: false });

  const wrapRef = useRef(null);
  const triggerRef = useRef(null);
  const popoverRef = useRef(null);
  const sbRef = useRef(null);
  const hueRef = useRef(null);

  useEffect(() => {
    setHexDraft(normalized);
    setHsv(hexToHsv(normalized));
  }, [normalized]);

  const updatePosition = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const estHeight = 304;
    const popoverWidth = 248;
    const shouldFlip = rect.bottom + estHeight > window.innerHeight - 16 && rect.top > estHeight * 0.65;
    const clampedLeft = Math.min(
      Math.max(8, Math.round(rect.left)),
      Math.max(8, window.innerWidth - popoverWidth - 8)
    );
    setCoords({
      top: Math.round(rect.bottom + 8),
      bottom: Math.round(window.innerHeight - rect.top + 8),
      left: clampedLeft,
      dropUp: shouldFlip,
    });
  };

  useLayoutEffect(() => {
    if (open) updatePosition();
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    updatePosition();
    const onDown = (e) => {
      if (wrapRef.current?.contains(e.target) || popoverRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onViewportChange = () => updatePosition();

    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onViewportChange, true);
    window.addEventListener('resize', onViewportChange);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onViewportChange, true);
      window.removeEventListener('resize', onViewportChange);
    };
  }, [open]);

  const commitHsv = (nextHsv) => {
    setHsv(nextHsv);
    const nextHex = hsvToHex(nextHsv.h, nextHsv.s, nextHsv.v);
    setHexDraft(nextHex);
    onChange?.(nextHex);
  };

  const handleSbPointer = (e) => {
    const el = sbRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const s = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const v = Math.min(1, Math.max(0, 1 - (e.clientY - rect.top) / rect.height));
    commitHsv({ ...hsv, s, v });
  };

  const handleHuePointer = (e) => {
    const el = hueRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const h = Math.min(359.9, Math.max(0, ((e.clientX - rect.left) / rect.width) * 360));
    commitHsv({ ...hsv, h });
  };

  const pureHueColor = hsvToHex(hsv.h, 1, 1);

  const colorPopoverNode =
    open && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={popoverRef}
            className="sapphire-color-popover is-portal"
            data-lenis-prevent
            style={{
              position: 'fixed',
              zIndex: 9999,
              left: `${coords.left}px`,
              ...(coords.dropUp
                ? { bottom: `${coords.bottom}px`, top: 'auto', transformOrigin: 'bottom left' }
                : { top: `${coords.top}px`, bottom: 'auto', transformOrigin: 'top left' }),
            }}
          >
            <div
              ref={sbRef}
              className="sapphire-color-sb"
              style={{ backgroundColor: pureHueColor }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                handleSbPointer(e);
              }}
              onPointerMove={(e) => {
                if (e.buttons === 1) handleSbPointer(e);
              }}
            >
              <div className="sapphire-color-sb-white" />
              <div className="sapphire-color-sb-black" />
              <span
                className="sapphire-color-reticle"
                style={{
                  left: `${(hsv.s * 100).toFixed(1)}%`,
                  top: `${((1 - hsv.v) * 100).toFixed(1)}%`,
                  backgroundColor: normalized,
                }}
              />
            </div>

            <div
              ref={hueRef}
              className="sapphire-color-hue"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                handleHuePointer(e);
              }}
              onPointerMove={(e) => {
                if (e.buttons === 1) handleHuePointer(e);
              }}
            >
              <span
                className="sapphire-color-hue-thumb"
                style={{ left: `${((hsv.h / 360) * 100).toFixed(1)}%` }}
              />
            </div>

            <div className="sapphire-color-presets">
              {COLOR_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  aria-label={`Select ${preset}`}
                  className={`sapphire-color-preset-btn ${
                    normalized === preset ? 'is-active' : ''
                  }`}
                  style={{ backgroundColor: preset }}
                  onClick={() => {
                    setHexDraft(preset);
                    setHsv(hexToHsv(preset));
                    onChange?.(preset);
                  }}
                />
              ))}
            </div>

            <div className="sapphire-color-hex-row">
              <span
                className="sapphire-color-swatch-box"
                style={{ backgroundColor: normalized }}
                aria-hidden="true"
              />
              <input
                type="text"
                className="sapphire-color-hex-input"
                maxLength={7}
                value={hexDraft}
                onChange={(e) => {
                  const raw = e.target.value.toUpperCase();
                  setHexDraft(raw);
                  if (/^#[0-9A-F]{6}$/.test(raw)) {
                    setHsv(hexToHsv(raw));
                    onChange?.(raw);
                  }
                }}
                placeholder="#2563EB"
              />
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div className="sapphire-color-picker-wrap" ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={label}
        aria-expanded={open}
        className="sapphire-color-trigger"
        onClick={() => {
          if (disabled) return;
          if (!open) updatePosition();
          setOpen((o) => !o);
        }}
      >
        <span
          className="sapphire-color-swatch-box"
          style={{ backgroundColor: normalized }}
          aria-hidden="true"
        />
        <span className="sapphire-color-hex">{normalized}</span>
        <ChevronDown
          size={14}
          strokeWidth={2.2}
          className={`sapphire-select-chevron ${open ? 'is-rotated' : ''}`}
        />
      </button>

      {colorPopoverNode}
    </div>
  );
}

/* ==========================================================================
   CORE PRIMITIVES
   ========================================================================== */
export function useDebouncedValue(value, delayMs = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}

export function formatHumanToastMessage(raw) {
  const msg = String(raw || '').trim();
  if (!msg) return '';
  if (/\b(relation|column|syntax error at|violates .* constraint|SQLSTATE)\b/i.test(msg)) {
    return 'Something went wrong while communicating with the server. Please try again.';
  }
  return msg;
}

export function ToastContainer({ toasts, onDismiss }) {
  if (!toasts || toasts.length === 0) return null;
  return (
    <div className="fa-toast-stack" role="status" aria-live="polite">
      {toasts.map((toast) => {
        const cleanMsg = toast.message ? formatHumanToastMessage(toast.message) : '';
        return (
          <div
            key={toast.id}
            className={`fa-toast fa-toast-${toast.type || 'info'} ${toast.exiting ? 'is-exiting' : ''}`}
          >
            {toast.type === 'success' && (
              <span className="fa-toast-check-wrap" aria-hidden="true">
                <svg className="fa-toast-check-svg" viewBox="0 0 24 24" fill="none">
                  <circle className="fa-toast-check-ring" cx="12" cy="12" r="10" />
                  <path className="fa-toast-check-path" d="M7.5 12.5L10.5 15.5L16.5 9" />
                </svg>
              </span>
            )}
            {toast.type === 'error' && (
              <span className="fa-toast-error-icon" aria-hidden="true">
                <AlertTriangle size={14} strokeWidth={2.4} />
              </span>
            )}
            <div className="fa-toast-body">
              <strong>{toast.title}</strong>
              {cleanMsg && <span>{cleanMsg}</span>}
            </div>
            <div className="fa-toast-actions">
              {toast.onRetry && (
                <button
                  type="button"
                  className="fa-toast-retry"
                  onClick={() => {
                    onDismiss(toast.id);
                    toast.onRetry();
                  }}
                >
                  <RefreshCw size={13} strokeWidth={2} /> Retry
                </button>
              )}
              {toast.onUndo && (
                <button
                  type="button"
                  className="fa-toast-undo"
                  onClick={() => {
                    toast.onUndo();
                    onDismiss(toast.id);
                  }}
                >
                  <Undo2 size={14} strokeWidth={2} /> Undo
                </button>
              )}
              <button type="button" className="fa-toast-close" onClick={() => onDismiss(toast.id)} aria-label="Dismiss">
                <X size={15} strokeWidth={2} />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function ErrorBanner() {
  return null;
}

export function DashboardSkeleton() {
  return (
    <div className="dash-content">
      <div className="fa-skel fa-skel-hero" />
      <div className="fa-skel-grid">
        <div className="fa-skel fa-skel-card" />
        <div className="fa-skel fa-skel-card" />
        <div className="fa-skel fa-skel-card" />
      </div>
      <div className="fa-skel fa-skel-block" />
      <div className="fa-skel fa-skel-block" />
    </div>
  );
}

export const SyncStatusContext = React.createContext({
  state: 'synced',
  lastSyncedAt: null,
  lastError: null,
});

export function SyncStatusPill({ state: propState, lastSyncedAt: propAt, lastError: propErr } = {}) {
  const ctx = React.useContext(SyncStatusContext);
  const state = propState || ctx?.state || 'synced';
  const lastSyncedAt = propAt ?? ctx?.lastSyncedAt ?? null;
  const lastError = propErr ?? ctx?.lastError ?? null;

  if (state === 'saving') {
    return (
      <span className="fa-sync-pill is-saving" title="Applying settings live to Discord...">
        <RefreshCw size={12} className="fa-spin" />
        <span>Applying to Discord...</span>
      </span>
    );
  }
  if (state === 'permission_error' || state === 'error') {
    return (
      <span
        className="fa-sync-pill is-warning"
        title={lastError || 'Check that FallenAngel has Manage Roles, Manage Channels, and Send Messages.'}
      >
        <AlertTriangle size={12} />
        <span>Check Bot Permissions</span>
      </span>
    );
  }
  return (
    <span
      className="fa-sync-pill"
      title={lastSyncedAt ? `Last synced to Discord at ${new Date(lastSyncedAt).toLocaleTimeString()}` : 'Synced live with Discord'}
    >
      <span className="fa-sync-dot" aria-hidden="true" />
      <span>Live in Discord</span>
    </span>
  );
}

/* Sapphire Header: 30px title + 28px left icon + circular ? button linked directly to /docs/[slug] */
export function ModuleHeader({ icon: Icon, title, description, helpText, docsSlug, rightSlot }) {
  const slug = resolveDocsSlug(title, docsSlug);

  return (
    <header className="sapphire-page-header">
      <div className="sapphire-page-header-top">
        <div className="sapphire-page-title-wrap">
          {Icon && (
            <span className="sapphire-page-icon" aria-hidden="true">
              <Icon size={28} strokeWidth={2} />
            </span>
          )}
          <h1>{title}</h1>
        </div>

        <div className="sapphire-page-header-actions">
          {rightSlot ?? <SyncStatusPill />}
          <a
            href={`/docs/${slug}`}
            target="_blank"
            rel="noopener noreferrer"
            className="sapphire-help-btn"
            aria-label={`Read ${title} documentation`}
            title={helpText ? `${helpText} (Open Docs)` : `Open ${title} documentation`}
          >
            <HelpCircle size={18} strokeWidth={2.2} />
          </a>
        </div>
      </div>

      {description && <p className="sapphire-page-desc">{description}</p>}
    </header>
  );
}

/* Sapphire Unified Stacked Card */
export function SettingsCard({ title, description, action, children, className = '' }) {
  return (
    <section className={`sapphire-stacked-card ${className}`}>
      {(title || description || action) && (
        <div className="sapphire-stacked-card-head">
          <div>
            {title && <h2>{title}</h2>}
            {description && <p>{description}</p>}
          </div>
          {action && <div className="sapphire-stacked-card-action">{action}</div>}
        </div>
      )}
      <div className="sapphire-stacked-rows">{children}</div>
    </section>
  );
}

/* Sapphire Spacious Horizontal Setting Row */
export function SettingRow({ title, description, children, stack = false, className = '' }) {
  return (
    <div className={`sapphire-setting-row ${stack ? 'is-stacked' : ''} ${className}`}>
      <div className="sapphire-setting-info">
        <div className="sapphire-setting-title">{title}</div>
        {description && <p className="sapphire-setting-desc">{description}</p>}
      </div>
      <div className="sapphire-setting-control">{children}</div>
    </div>
  );
}

/* Single Sticky Unsaved-Changes Bar */
export function UnsavedChangesBar({ dirty, saving = false, onReset, onSave, saveLabel = 'Save Changes' }) {
  if (!dirty) return null;
  return (
    <div className="sapphire-unsaved-bar" role="region" aria-label="Unsaved changes">
      <div className="sapphire-unsaved-copy">
        <span className="sapphire-unsaved-dot" aria-hidden="true" />
        <span>You have unsaved changes</span>
      </div>
      <div className="sapphire-unsaved-actions">
        {onReset && (
          <button type="button" className="sapphire-ghost-btn" onClick={onReset} disabled={saving}>
            <RotateCcw size={15} strokeWidth={2.2} />
            <span>Reset</span>
          </button>
        )}
        <button
          type="button"
          className="sapphire-blue-btn sapphire-3d-btn btn-3d"
          onClick={onSave}
          disabled={saving}
        >
          <Save size={15} strokeWidth={2.2} />
          <span>{saving ? 'Saving...' : saveLabel}</span>
        </button>
      </div>
    </div>
  );
}

export function SquashToggle({ checked, onChange, disabled = false, label, tone = 'blue' }) {
  const [pulseCount, setPulseCount] = useState(0);

  const handleClick = () => {
    if (disabled) return;
    setPulseCount((c) => c + 1);
    onChange?.(!checked);
  };

  const animClass =
    pulseCount === 0 ? '' : pulseCount % 2 === 1 ? 'is-squashing-a' : 'is-squashing-b';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(checked)}
      aria-label={label}
      disabled={disabled}
      className={`sapphire-squash-toggle ${checked ? 'is-on' : ''} ${
        tone === 'gold' ? 'is-gold' : ''
      } ${animClass}`}
      onClick={handleClick}
    >
      <span className="sapphire-squash-thumb" aria-hidden="true">
        <span className="sapphire-squash-blob" />
      </span>
    </button>
  );
}

export function ToggleSwitch(props) {
  return <SquashToggle {...props} />;
}

export function ChannelSelect({
  channels = [],
  value,
  onChange,
  filter = 'text',
  placeholder = 'Select a channel...',
  allowClear = true,
  disabled = false,
}) {
  const options = useMemo(() => {
    return channels
      .filter((c) => {
        if (filter === 'text') return c.isText;
        if (filter === 'voice') return c.isVoice;
        if (filter === 'category') return c.isCategory;
        return true;
      })
      .map((ch) => ({
        value: ch.id,
        label: ch.name,
        prefix: ch.isVoice ? '🔊' : ch.isCategory ? '📁' : '#',
        badge: ch.isText && ch.botCanSend === false ? 'No Bot Send' : undefined,
      }));
  }, [channels, filter]);

  return (
    <CustomSelect
      options={options}
      value={value || ''}
      onChange={onChange}
      placeholder={placeholder}
      allowClear={allowClear}
      clearLabel={placeholder}
      disabled={disabled}
      ariaLabel={placeholder}
    />
  );
}

export function RoleSelect({
  roles = [],
  value,
  onChange,
  placeholder = 'Select a role...',
  onlySafe = false,
  allowClear = true,
  disabled = false,
}) {
  const options = useMemo(() => {
    return roles
      .filter((r) => {
        if (r.managed) return false;
        if (onlySafe && (r.isDangerous || !r.botAssignable || !r.actorAssignable)) return false;
        return true;
      })
      .map((r) => {
        const warn = !r.botAssignable
          ? 'Above Bot'
          : !r.actorAssignable
            ? 'Above You'
            : r.isDangerous
              ? 'Admin/Mod'
              : undefined;
        return {
          value: r.id,
          label: r.name,
          prefix: '@',
          color: r.color && r.color !== '#000000' ? r.color : '#9CA3AF',
          badge: warn,
          disabled: onlySafe && Boolean(warn),
        };
      });
  }, [roles, onlySafe]);

  return (
    <CustomSelect
      options={options}
      value={value || ''}
      onChange={onChange}
      placeholder={placeholder}
      allowClear={allowClear}
      clearLabel={placeholder}
      disabled={disabled}
      ariaLabel={placeholder}
    />
  );
}

/* Sapphire Inline Pill Picker (Portaled Popover at z-index: 9999) */
export function InlinePillPicker({
  items = [],
  selectedIds = [],
  onChange,
  type = 'channel',
  onlySafeRoles = false,
  placeholder = 'Search...',
  emptyText = 'None selected',
  maxItems = 25,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [coords, setCoords] = useState({ top: 0, bottom: 0, left: 0, width: 320, dropUp: false });

  const wrapRef = useRef(null);
  const triggerRef = useRef(null);
  const popoverRef = useRef(null);
  const inputRef = useRef(null);

  const selectedSet = useMemo(() => new Set(selectedIds || []), [selectedIds]);

  const updatePosition = () => {
    const trigger = triggerRef.current || wrapRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const menuWidth = Math.min(340, window.innerWidth - 16);
    const estHeight = 290;
    const shouldFlip = rect.bottom + estHeight > window.innerHeight - 16 && rect.top > estHeight * 0.55;
    const clampedLeft = Math.min(
      Math.max(8, Math.round(rect.left)),
      Math.max(8, window.innerWidth - menuWidth - 8)
    );
    setCoords({
      top: Math.round(rect.bottom + 8),
      bottom: Math.round(window.innerHeight - rect.top + 8),
      left: clampedLeft,
      width: menuWidth,
      dropUp: shouldFlip,
    });
  };

  useLayoutEffect(() => {
    if (open) updatePosition();
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    updatePosition();
    const onDown = (e) => {
      if (wrapRef.current?.contains(e.target) || popoverRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onViewportChange = () => updatePosition();

    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onViewportChange, true);
    window.addEventListener('resize', onViewportChange);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onViewportChange, true);
      window.removeEventListener('resize', onViewportChange);
    };
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (type === 'role') {
        if (item.managed) return false;
        if (onlySafeRoles && (item.isDangerous || !item.botAssignable || !item.actorAssignable)) return false;
      }
      if (!q) return true;
      return (item.name || '').toLowerCase().includes(q);
    });
  }, [items, type, onlySafeRoles, query]);

  function toggle(id) {
    if (selectedSet.has(id)) {
      onChange?.((selectedIds || []).filter((x) => x !== id));
    } else if ((selectedIds || []).length < maxItems) {
      onChange?.([...(selectedIds || []), id]);
    }
  }

  const pillPopoverNode =
    open && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={popoverRef}
            className="sapphire-pill-popover is-portal"
            role="listbox"
            aria-multiselectable="true"
            data-lenis-prevent
            style={{
              position: 'fixed',
              zIndex: 9999,
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              ...(coords.dropUp
                ? { bottom: `${coords.bottom}px`, top: 'auto', transformOrigin: 'bottom left' }
                : { top: `${coords.top}px`, bottom: 'auto', transformOrigin: 'top left' }),
            }}
          >
            <div className="sapphire-pill-search">
              <Search size={14} strokeWidth={2.2} />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={placeholder || `Search ${type === 'role' ? 'roles' : 'channels'}...`}
              />
              {query && (
                <button type="button" className="sapphire-search-clear" onClick={() => setQuery('')} aria-label="Clear">
                  <X size={12} strokeWidth={2.2} />
                </button>
              )}
            </div>

            <div className="sapphire-pill-options sapphire-thin-scroll" data-lenis-prevent>
              {filtered.slice(0, 60).map((item) => {
                const checked = selectedSet.has(item.id);
                const hierarchyBlocked = type === 'role' && (!item.botAssignable || !item.actorAssignable);
                const roleColor = item.color && item.color !== '#000000' ? item.color : '#8b93a1';
                const prefix = type === 'role' ? '@' : item.isVoice ? '🔊 ' : '#';
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={checked}
                    disabled={onlySafeRoles && hierarchyBlocked}
                    className={`sapphire-pill-option ${checked ? 'is-selected' : ''}`}
                    onClick={() => toggle(item.id)}
                  >
                    <span className="sapphire-pill-option-left">
                      {type === 'role' && (
                        <span className="sapphire-pill-dot" style={{ background: roleColor }} aria-hidden="true" />
                      )}
                      <span>
                        {prefix}
                        {item.name}
                      </span>
                      {hierarchyBlocked && (
                        <em className="fa-warn-tag">
                          <ShieldAlert size={12} strokeWidth={2.2} /> Higher role
                        </em>
                      )}
                    </span>
                    {checked && <Check size={14} strokeWidth={2.2} className="sapphire-pill-option-check" />}
                  </button>
                );
              })}
              {filtered.length === 0 && <div className="sapphire-pill-no-results">No matches found</div>}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div className="sapphire-pill-picker" ref={wrapRef}>
      <div className="sapphire-pill-tray">
        {(selectedIds || []).map((id) => {
          const item = items.find((i) => i.id === id);
          const prefix = type === 'role' ? '@' : item?.isVoice ? '🔊 ' : '#';
          const roleColor = item?.color && item.color !== '#000000' ? item.color : '#9CA3AF';
          return (
            <span key={id} className="sapphire-selected-pill">
              {type === 'role' && (
                <span className="sapphire-pill-dot" style={{ background: roleColor }} aria-hidden="true" />
              )}
              <span className="sapphire-pill-label">
                {prefix}
                {item?.name || id}
              </span>
              <button
                type="button"
                className="sapphire-pill-remove"
                onClick={() => toggle(id)}
                aria-label={`Remove ${item?.name || id}`}
              >
                <X size={13} strokeWidth={2.2} />
              </button>
            </span>
          );
        })}

        {(selectedIds || []).length === 0 && (
          <span className="sapphire-pill-empty">{emptyText}</span>
        )}

        <button
          ref={triggerRef}
          type="button"
          className={`sapphire-pill-add-btn ${open ? 'is-open' : ''}`}
          aria-expanded={open}
          aria-label={`Add ${type === 'role' ? 'role' : 'channel'}`}
          onClick={() => {
            if (!open) updatePosition();
            setOpen((o) => !o);
          }}
        >
          <Plus size={15} strokeWidth={2.2} />
        </button>
      </div>

      {pillPopoverNode}
    </div>
  );
}

export function MultiEntityPicker(props) {
  return <InlinePillPicker {...props} />;
}

export function GoldCrownIcon({ size = 14, className = '', style = {} }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="#F5C418"
      stroke="#F5C418"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={{ flexShrink: 0, display: 'inline-block', verticalAlign: 'middle', ...style }}
      aria-hidden="true"
    >
      <path d="M2.5 18.5h19v2h-19zM3 7l4.8 4.2L12 4.5l4.2 6.7L21 7l-2.1 9.5H5.1L3 7z" />
    </svg>
  );
}

export function ProBadge({ label = 'PRO' }) {
  return (
    <span className="fa-pro-badge-chip">
      <GoldCrownIcon size={11} />
      <span>{label}</span>
    </span>
  );
}

export function ProFeatureLock({
  isPro,
  featureName = 'FallenAngel Pro Feature',
  description = 'Unlock all Pro upgrades free via Community Quests or upgrade this server.',
  onRequestUnlock,
  children,
}) {
  if (isPro) return children;
  return (
    <div className="fa-pro-lock-wrap is-locked">
      <div className="fa-pro-lock-content" aria-disabled="true">
        {children}
      </div>
      <div
        className="fa-pro-lock-overlay"
        role="button"
        tabIndex={0}
        aria-label={`Unlock ${featureName}`}
        onClick={() => onRequestUnlock?.({ name: featureName, description })}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onRequestUnlock?.({ name: featureName, description });
          }
        }}
      >
        <span className="fa-pro-lock-pill">
          <GoldCrownIcon size={14} />
          <span>PRO • {featureName} — Click to Unlock</span>
        </span>
      </div>
    </div>
  );
}

export function ProUnlockModal({ feature, onClose, onGoPro }) {
  if (!feature) return null;
  return (
    <div className="fa-modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Unlock FallenAngel Pro">
      <div className="fa-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
        <div className="fa-modal-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <GoldCrownIcon size={18} />
            <h3 style={{ margin: 0 }}>{feature.name || 'FallenAngel Pro Upgrade'}</h3>
          </div>
          <button type="button" className="fa-icon-btn" onClick={onClose} aria-label="Close">
            <X size={16} strokeWidth={2} />
          </button>
        </div>
        <div className="fa-modal-body" style={{ paddingTop: 12 }}>
          <p style={{ color: '#D4D4D8', fontSize: 14, lineHeight: 1.6, margin: '0 0 14px' }}>
            {feature.description ||
              'This Pro feature unlocks immediately once this server activates FallenAngel Pro.'}
          </p>
          <div
            style={{
              padding: '12px 14px',
              borderRadius: 12,
              background: 'rgba(245, 196, 24, 0.08)',
              border: '1px solid rgba(245, 196, 24, 0.25)',
              fontSize: 13,
              color: '#F2DF9E',
              marginBottom: 18,
            }}
          >
            Unlock Pro <strong>for FREE</strong> with Instagram Follow Quest (+7 days), Member Milestones (+14 days), or Drop Codes—or choose Monthly/Yearly Pro!
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="sapphire-ghost-btn" onClick={onClose}>
              Maybe Later
            </button>
            <button
              type="button"
              className="sapphire-blue-btn btn-3d"
              onClick={() => {
                onClose?.();
                onGoPro?.();
              }}
            >
              <GoldCrownIcon size={14} />
              <span>Unlock FallenAngel Pro</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function TranscriptModal({ transcript, onClose }) {
  const [mode, setMode] = useState('html');
  if (!transcript) return null;

  function downloadFile(kind) {
    const content = kind === 'html' ? transcript.html_content : transcript.text_content;
    const mime = kind === 'html' ? 'text/html;charset=utf-8' : 'text/plain;charset=utf-8';
    const blob = new Blob([content || ''], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `transcript-${transcript.channel_name || transcript.channel_id}.${kind}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportPdf() {
    const win = window.open('', '_blank', 'noopener,noreferrer');
    if (!win) return;
    const html =
      transcript.html_content ||
      `<pre style="font-family:monospace;white-space:pre-wrap;padding:24px;">${String(
        transcript.text_content || 'No transcript stored.'
      )
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')}</pre>`;
    win.document.open();
    win.document.write(html);
    win.document.close();
    setTimeout(() => {
      win.focus();
      win.print();
    }, 250);
  }

  return (
    <div className="fa-modal-backdrop" onClick={onClose}>
      <div className="fa-modal fa-modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="fa-modal-head">
          <div>
            <h3>#{transcript.channel_name || transcript.channel_id} — Ticket Transcript</h3>
          </div>
          <div className="fa-modal-actions">
            <button type="button" className={`fa-pill-btn ${mode === 'html' ? 'active' : ''}`} onClick={() => setMode('html')}>
              HTML View
            </button>
            <button type="button" className={`fa-pill-btn ${mode === 'text' ? 'active' : ''}`} onClick={() => setMode('text')}>
              <FileText size={14} strokeWidth={2} /> Text
            </button>
            <button type="button" className="fa-pill-btn" onClick={() => downloadFile('html')}>
              <Download size={14} strokeWidth={2} /> Export HTML
            </button>
            <button type="button" className="fa-pill-btn" onClick={exportPdf}>
              <Download size={14} strokeWidth={2} /> Export PDF
            </button>
            <button type="button" className="fa-icon-btn" onClick={onClose} aria-label="Close">
              <X size={16} strokeWidth={2} />
            </button>
          </div>
        </div>
        <div className="fa-modal-body">
          {mode === 'html' ? (
            <iframe
              title="Ticket Transcript HTML"
              className="fa-transcript-iframe"
              sandbox=""
              srcDoc={transcript.html_content || '<p>No HTML content stored.</p>'}
            />
          ) : (
            <pre className="fa-transcript-pre">{transcript.text_content || 'No text content stored.'}</pre>
          )}
        </div>
      </div>
    </div>
  );
}
