import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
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

export function SlidingTabBar({ tabs = [], activeTab, onChange, className = '' }) {
  const listRef = useRef(null);
  const pillRef = useRef(null);
  const btnRefs = useRef(new Map());
  const prevRectRef = useRef(null);
  const animRef = useRef(null);
  const [pillRect, setPillRect] = useState({ left: 0, width: 0, ready: false });

  useLayoutEffect(() => {
    const listEl = listRef.current;
    const activeBtn = btnRefs.current.get(activeTab);
    if (!listEl || !activeBtn) return;

    const nextLeft = activeBtn.offsetLeft;
    const nextWidth = activeBtn.offsetWidth;
    const prev = prevRectRef.current;
    prevRectRef.current = { left: nextLeft, width: nextWidth };
    setPillRect({ left: nextLeft, width: nextWidth, ready: true });

    if (prev && pillRef.current && !isAppReducedMotion() && prev.width > 0 && nextWidth > 0) {
      const dx = prev.left - nextLeft;
      const scaleXFrom = prev.width / nextWidth;
      if (Math.abs(dx) > 1 || Math.abs(scaleXFrom - 1) > 0.01) {
        if (animRef.current) animRef.current.cancel();
        animRef.current = pillRef.current.animate(
          [
            {
              transform: `translate3d(${dx}px, 0, 0) scaleX(${scaleXFrom.toFixed(3)}) scaleY(1)`,
            },
            {
              transform: `translate3d(${(dx * 0.35).toFixed(1)}px, 0, 0) scaleX(1.14) scaleY(0.92)`,
              offset: 0.44,
            },
            {
              transform: 'translate3d(0, 0, 0) scaleX(1) scaleY(1)',
            },
          ],
          {
            duration: 250,
            easing: 'cubic-bezier(0.65, 0, 0.35, 1)',
            fill: 'none',
          }
        );
      }
    }
  }, [activeTab, tabs]);

  useEffect(() => {
    const listEl = listRef.current;
    if (!listEl || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => {
      const activeBtn = btnRefs.current.get(activeTab);
      if (activeBtn) {
        const nextLeft = activeBtn.offsetLeft;
        const nextWidth = activeBtn.offsetWidth;
        prevRectRef.current = { left: nextLeft, width: nextWidth };
        setPillRect({ left: nextLeft, width: nextWidth, ready: true });
      }
    });
    ro.observe(listEl);
    return () => ro.disconnect();
  }, [activeTab]);

  return (
    <div className={`sapphire-sliding-tabs-wrap ${className}`}>
      <div className="sapphire-sliding-tabs" ref={listRef} role="tablist">
        {pillRect.ready && (
          <span
            ref={pillRef}
            className="sapphire-sliding-pill"
            aria-hidden="true"
            style={{
              width: `${pillRect.width}px`,
              transform: `translate3d(${pillRect.left}px, 0, 0)`,
              left: 0,
            }}
          />
        )}
        {tabs.map((item) => {
          const Icon = item.icon;
          const isActive = item.key === activeTab;
          return (
            <button
              key={item.key}
              ref={(el) => {
                if (el) btnRefs.current.set(item.key, el);
                else btnRefs.current.delete(item.key);
              }}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`sapphire-sliding-tab ${isActive ? 'active' : ''}`}
              onClick={() => onChange?.(item.key)}
            >
              {Icon && <Icon size={14} />}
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

export function useDebouncedValue(value, delayMs = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}

export function ToastContainer({ toasts, onDismiss }) {
  if (!toasts || toasts.length === 0) return null;
  return (
    <div className="fa-toast-stack" role="status" aria-live="polite">
      {toasts.map((toast) => (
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
          <div className="fa-toast-body">
            <strong>{toast.title}</strong>
            {toast.message && <span>{toast.message}</span>}
          </div>
          <div className="fa-toast-actions">
            {toast.onUndo && (
              <button
                type="button"
                className="fa-toast-undo"
                onClick={() => {
                  toast.onUndo();
                  onDismiss(toast.id);
                }}
              >
                <Undo2 size={13} /> Undo
              </button>
            )}
            <button type="button" className="fa-toast-close" onClick={() => onDismiss(toast.id)} aria-label="Dismiss">
              <X size={14} />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

export function ErrorBanner({ error, onRetry }) {
  if (!error) return null;
  return (
    <div className="fa-error-banner fa-shake-error" role="alert">
      <div className="fa-error-banner-left">
        <AlertTriangle size={16} />
        <span>{error}</span>
      </div>
      {onRetry && (
        <button type="button" className="fa-retry-btn" onClick={onRetry}>
          <RefreshCw size={13} /> Retry
        </button>
      )}
    </div>
  );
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

/* Sapphire Strict 3-Size Header: 30px title + 28px left icon + ? help popover */
export function ModuleHeader({ icon: Icon, title, description, helpText, rightSlot }) {
  const [helpOpen, setHelpOpen] = useState(false);
  const helpRef = useRef(null);

  useEffect(() => {
    if (!helpOpen) return undefined;
    const onDown = (e) => {
      if (helpRef.current && !helpRef.current.contains(e.target)) {
        setHelpOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setHelpOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [helpOpen]);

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
          {rightSlot}
          {(helpText || description) && (
            <div className="sapphire-help-wrap" ref={helpRef}>
              <button
                type="button"
                className="sapphire-help-btn"
                aria-label="About this page"
                aria-expanded={helpOpen}
                onClick={() => setHelpOpen((o) => !o)}
              >
                <HelpCircle size={18} />
              </button>
              {helpOpen && (
                <div className="sapphire-help-popover">
                  <strong>{title}</strong>
                  <p>{helpText || description}</p>
                </div>
              )}
            </div>
          )}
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

/* Sapphire Spacious Horizontal Setting Row (16px title + 14px description on left, compact control on right) */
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
            <RotateCcw size={14} />
            <span>Reset</span>
          </button>
        )}
        <button
          type="button"
          className="sapphire-blue-btn sapphire-3d-btn"
          onClick={onSave}
          disabled={saving}
        >
          <Save size={14} />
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
  const filtered = useMemo(() => {
    return channels.filter((c) => {
      if (filter === 'text') return c.isText;
      if (filter === 'voice') return c.isVoice;
      if (filter === 'category') return c.isCategory;
      return true;
    });
  }, [channels, filter]);

  const getPrefix = (ch) => (ch?.isVoice ? '🔊 ' : ch?.isCategory ? '📁 ' : '#');

  return (
    <select
      className="fa-select"
      value={value || ''}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value || null)}
    >
      {allowClear && <option value="">{placeholder}</option>}
      {filtered.map((ch) => (
        <option key={ch.id} value={ch.id}>
          {getPrefix(ch)}{ch.name}{ch.isText && ch.botCanSend === false ? ' (No Bot Send Perm)' : ''}
        </option>
      ))}
    </select>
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
  const filtered = useMemo(() => {
    return roles.filter((r) => {
      if (r.managed) return false;
      if (onlySafe && (r.isDangerous || !r.botAssignable || !r.actorAssignable)) return false;
      return true;
    });
  }, [roles, onlySafe]);

  return (
    <select
      className="fa-select"
      value={value || ''}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value || null)}
    >
      {allowClear && <option value="">{placeholder}</option>}
      {filtered.map((r) => {
        const warn = !r.botAssignable
          ? ' (Above Bot Role)'
          : !r.actorAssignable
            ? ' (Above Your Role)'
            : r.isDangerous
              ? ' (Admin/Mod Perms)'
              : '';
        return (
          <option key={r.id} value={r.id} disabled={onlySafe && Boolean(warn)}>
            @{r.name}{warn}
          </option>
        );
      })}
    </select>
  );
}

/* Sapphire Inline Pill Picker: #111318 pill tray + origin-aware '+' popover dropdown (zero nested grey scrollbars!) */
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
  const wrapRef = useRef(null);
  const inputRef = useRef(null);

  const selectedSet = useMemo(() => new Set(selectedIds || []), [selectedIds]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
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
                <X size={12} />
              </button>
            </span>
          );
        })}

        {(selectedIds || []).length === 0 && (
          <span className="sapphire-pill-empty">{emptyText}</span>
        )}

        <button
          type="button"
          className={`sapphire-pill-add-btn ${open ? 'is-open' : ''}`}
          aria-expanded={open}
          aria-label={`Add ${type === 'role' ? 'role' : 'channel'}`}
          onClick={() => setOpen((o) => !o)}
        >
          <Plus size={14} />
        </button>
      </div>

      {open && (
        <div className="sapphire-pill-popover" role="listbox" aria-multiselectable="true">
          <div className="sapphire-pill-search">
            <Search size={13} />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={placeholder || `Search ${type === 'role' ? 'roles' : 'channels'}...`}
            />
            {query && (
              <button type="button" className="sapphire-search-clear" onClick={() => setQuery('')} aria-label="Clear">
                <X size={11} />
              </button>
            )}
          </div>

          <div className="sapphire-pill-options sapphire-thin-scroll">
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
                        <ShieldAlert size={11} /> Higher role
                      </em>
                    )}
                  </span>
                  {checked && <Check size={14} className="sapphire-pill-option-check" />}
                </button>
              );
            })}
            {filtered.length === 0 && <div className="sapphire-pill-no-results">No matches found</div>}
          </div>
        </div>
      )}
    </div>
  );
}

/* Keep MultiEntityPicker exported as an alias so every panel renders Sapphire InlinePillPicker seamlessly */
export function MultiEntityPicker(props) {
  return <InlinePillPicker {...props} />;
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
              <FileText size={13} /> Text
            </button>
            <button type="button" className="fa-pill-btn" onClick={() => downloadFile(mode)}>
              <Download size={13} /> Download
            </button>
            <button type="button" className="fa-icon-btn" onClick={onClose} aria-label="Close">
              <X size={16} />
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
