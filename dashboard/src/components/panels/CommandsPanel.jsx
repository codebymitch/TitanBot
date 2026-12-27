import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Lock, Search, Terminal } from 'lucide-react';
import { MultiEntityPicker, ToggleSwitch, useDebouncedValue } from '../UiPrimitives';

export default function CommandsPanel({ bundle, patchConfig }) {
  const meta = bundle?.metadata || {};
  const guildConfig = bundle?.guildConfig || {};
  const commandAccess = bundle?.commandAccess || { categories: [] };
  const disabledCommands = guildConfig.disabledCommands || {};
  const disabledCategories = guildConfig.disabledCategories || {};
  const commandRestrictions = guildConfig.commandRestrictions || {};

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [expandedCmd, setExpandedCmd] = useState(null);

  const filteredCategories = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return (commandAccess.categories || [])
      .map((cat) => ({
        ...cat,
        commands: (cat.commands || []).filter(
          (cmd) => !q || cmd.name.toLowerCase().includes(q) || (cmd.description || '').toLowerCase().includes(q)
        ),
      }))
      .filter((cat) => cat.commands.length > 0 || !q);
  }, [commandAccess.categories, debouncedSearch]);

  function toggleCategory(catKey, enable) {
    const next = { ...disabledCategories };
    if (enable) delete next[catKey];
    else next[catKey] = true;
    patchConfig('commands', { disabledCategories: next }, `${catKey} category ${enable ? 'enabled' : 'disabled'}`);
  }

  function toggleCommand(cmdName, enable) {
    const key = cmdName.toLowerCase();
    const next = { ...disabledCommands };
    if (enable) delete next[key];
    else next[key] = true;
    patchConfig('commands', { disabledCommands: next }, `/${cmdName} ${enable ? 'enabled' : 'disabled'}`);
  }

  function updateRestrictions(cmdName, partial) {
    const key = cmdName.toLowerCase();
    const current = commandRestrictions[key] || {
      allowedRoles: [],
      blockedRoles: [],
      allowedChannels: [],
      blockedChannels: [],
    };
    const next = {
      ...commandRestrictions,
      [key]: { ...current, ...partial },
    };
    patchConfig('commands', { commandRestrictions: next }, `Updated restrictions for /${cmdName}`);
  }

  return (
    <div className="dash-content">
      <div className="module-title">
        <div className="eyebrow">COMMAND ACCESS CONTROL</div>
        <h2>Every command, <em>under your rules.</em></h2>
        <p>
          Enable or disable categories and individual slash/prefix commands, or restrict them to specific roles
          and channels. Changes enforce live in <code>interactionCreate</code> and <code>messageCreate</code>.
        </p>
      </div>

      <div className="fa-search-bar">
        <Search size={15} />
        <input
          type="text"
          className="fa-input"
          placeholder="Search all commands (300ms debounced)..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="fa-stack">
        {filteredCategories.map((cat) => {
          const catEnabled = !disabledCategories[cat.key];
          return (
            <section key={cat.key} className="fa-card">
              <div className="fa-card-head">
                <div>
                  <div className="eyebrow">CATEGORY</div>
                  <h3>{cat.icon} {cat.displayName} ({cat.commands.length})</h3>
                </div>
                <div className="fa-inline-group">
                  <span className="fa-muted" style={{ fontSize: 11 }}>{catEnabled ? 'Category Enabled' : 'Category Disabled'}</span>
                  <ToggleSwitch
                    label={`Toggle ${cat.displayName}`}
                    checked={catEnabled}
                    onChange={(val) => toggleCategory(cat.key, val)}
                  />
                </div>
              </div>

              <div className="fa-cmd-grid">
                {cat.commands.map((cmd) => {
                  const key = cmd.name.toLowerCase();
                  const isEnabled = cmd.protected || (!disabledCommands[key] && catEnabled);
                  const isExpanded = expandedCmd === key;
                  const rule = commandRestrictions[key] || {
                    allowedRoles: [],
                    blockedRoles: [],
                    allowedChannels: [],
                    blockedChannels: [],
                  };
                  const hasRules =
                    rule.allowedRoles?.length ||
                    rule.blockedRoles?.length ||
                    rule.allowedChannels?.length ||
                    rule.blockedChannels?.length;

                  return (
                    <div key={cmd.name} className="fa-cmd-item">
                      <div className="fa-cmd-top">
                        <div>
                          <b><Terminal size={12} /> /{cmd.name}</b>
                          <p>{cmd.description}</p>
                        </div>
                        <div className="fa-row-actions">
                          {!cmd.protected && (
                            <button
                              type="button"
                              className={`fa-pill-btn ${hasRules ? 'active' : ''}`}
                              onClick={() => setExpandedCmd(isExpanded ? null : key)}
                            >
                              Rules {isExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                            </button>
                          )}
                          {cmd.protected ? (
                            <span className="fa-badge"><Lock size={11} /> Protected</span>
                          ) : (
                            <ToggleSwitch
                              label={`Toggle /${cmd.name}`}
                              checked={isEnabled}
                              onChange={(val) => toggleCommand(cmd.name, val)}
                            />
                          )}
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="fa-cmd-rules">
                          <div className="fa-form-grid">
                            <div className="fa-field">
                              <label>Allowed Roles (empty = all)</label>
                              <MultiEntityPicker
                                items={meta.roles || []}
                                selectedIds={rule.allowedRoles || []}
                                type="role"
                                onChange={(ids) => updateRestrictions(cmd.name, { allowedRoles: ids })}
                              />
                            </div>
                            <div className="fa-field">
                              <label>Blocked Roles</label>
                              <MultiEntityPicker
                                items={meta.roles || []}
                                selectedIds={rule.blockedRoles || []}
                                type="role"
                                onChange={(ids) => updateRestrictions(cmd.name, { blockedRoles: ids })}
                              />
                            </div>
                            <div className="fa-field">
                              <label>Allowed Channels (empty = all)</label>
                              <MultiEntityPicker
                                items={(meta.channels || []).filter((c) => c.isText)}
                                selectedIds={rule.allowedChannels || []}
                                type="channel"
                                onChange={(ids) => updateRestrictions(cmd.name, { allowedChannels: ids })}
                              />
                            </div>
                            <div className="fa-field">
                              <label>Blocked Channels</label>
                              <MultiEntityPicker
                                items={(meta.channels || []).filter((c) => c.isText)}
                                selectedIds={rule.blockedChannels || []}
                                type="channel"
                                onChange={(ids) => updateRestrictions(cmd.name, { blockedChannels: ids })}
                              />
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
