import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Download, FileText, RefreshCw, Search, ShieldAlert, Undo2, X } from 'lucide-react';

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

  const prefix = filter === 'voice' ? '🔊 ' : filter === 'category' ? '📁 ' : '#';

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
          {prefix}{ch.name}{ch.isText && ch.botCanSend === false ? ' (No Bot Send Perm)' : ''}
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

export function MultiEntityPicker({
  items = [],
  selectedIds = [],
  onChange,
  type = 'channel',
  onlySafeRoles = false,
  placeholder = 'Search...',
  maxItems = 25,
}) {
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebouncedValue(query, 200);
  const selectedSet = useMemo(() => new Set(selectedIds || []), [selectedIds]);

  const filtered = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (type === 'role') {
        if (item.managed) return false;
        if (onlySafeRoles && (item.isDangerous || !item.botAssignable || !item.actorAssignable)) return false;
      }
      if (!q) return true;
      return item.name.toLowerCase().includes(q);
    });
  }, [items, type, onlySafeRoles, debouncedQuery]);

  function toggle(id) {
    if (selectedSet.has(id)) {
      onChange((selectedIds || []).filter((x) => x !== id));
    } else if ((selectedIds || []).length < maxItems) {
      onChange([...(selectedIds || []), id]);
    }
  }

  return (
    <div className="fa-multi-picker">
      <div className="fa-multi-chips">
        {(selectedIds || []).length === 0 ? (
          <span className="fa-muted">None selected</span>
        ) : (
          (selectedIds || []).map((id) => {
            const item = items.find((i) => i.id === id);
            return (
              <span key={id} className="fa-chip">
                {type === 'role' ? '@' : '#'}{item?.name || id}
                <button type="button" onClick={() => toggle(id)} aria-label="Remove">
                  <X size={11} />
                </button>
              </span>
            );
          })
        )}
      </div>
      <div className="fa-search-input-wrap">
        <Search size={13} />
        <input
          type="text"
          className="fa-input small"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={placeholder}
        />
      </div>
      <div className="fa-multi-list">
        {filtered.slice(0, 40).map((item) => {
          const checked = selectedSet.has(item.id);
          const hierarchyBlocked = type === 'role' && (!item.botAssignable || !item.actorAssignable);
          return (
            <button
              key={item.id}
              type="button"
              disabled={onlySafeRoles && hierarchyBlocked}
              className={`fa-multi-option ${checked ? 'selected' : ''}`}
              onClick={() => toggle(item.id)}
            >
              <span>
                {type === 'role' && (
                  <i className="fa-role-dot" style={{ background: item.color && item.color !== '#000000' ? item.color : '#8b93a1' }} />
                )}
                {type === 'role' ? '@' : '#'}{item.name}
                {hierarchyBlocked && <em className="fa-warn-tag"><ShieldAlert size={11} /> Hierarchy</em>}
              </span>
              {checked && <Check size={13} />}
            </button>
          );
        })}
        {filtered.length === 0 && <div className="fa-muted pad">No matches</div>}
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

  return (
    <div className="fa-modal-backdrop" onClick={onClose}>
      <div className="fa-modal fa-modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="fa-modal-head">
          <div>
            <small className="eyebrow">TICKET TRANSCRIPT</small>
            <h3>#{transcript.channel_name || transcript.channel_id}</h3>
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
              title="Ticket Transcript"
              className="fa-transcript-frame"
              sandbox=""
              srcDoc={transcript.html_content || '<p>Empty transcript</p>'}
            />
          ) : (
            <pre className="fa-transcript-pre">{transcript.text_content || 'No messages captured.'}</pre>
          )}
        </div>
      </div>
    </div>
  );
}
