import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Lock, Search, Terminal } from 'lucide-react';
import {
  InlinePillPicker,
  ModuleHeader,
  SettingsCard,
  SquashToggle,
  useDebouncedValue,
} from '../UiPrimitives';

export default function CommandsPanel({ bundle, patchConfig }) {
  const meta = bundle?.metadata || {};
  const guildConfig = bundle?.guildConfig || {};
  const commandAccess = bundle?.commandAccess || { categories: [] };
  const disabledCommands = guildConfig.disabledCommands || {};
  const disabledCategories = guildConfig.disabledCategories || {};
  const commandRestrictions = guildConfig.commandRestrictions || {};

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);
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
    patchConfig('commands', { commandRestrictions: next }, `Updated rules for /${cmdName}`);
  }

  return (
    <div className="dash-content">
      <ModuleHeader
        icon={Terminal}
        title="Commands"
        description="Toggle entire categories or individual commands and restrict them to specific roles or channels."
        helpText="Click Rules on any command to limit where it can be used or who can run it."
      />

      <div className="fa-search-bar">
        <Search size={15} />
        <input
          type="text"
          className="fa-input"
          placeholder="Search slash & prefix commands..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="fa-stack">
        {filteredCategories.map((cat) => {
          const catEnabled = !disabledCategories[cat.key];
          return (
            <SettingsCard
              key={cat.key}
              title={`${cat.icon} ${cat.displayName} (${cat.commands.length})`}
              action={
                <div className="fa-inline-group">
                  <span className="fa-muted" style={{ fontSize: 13 }}>
                    {catEnabled ? 'Enabled' : 'Disabled'}
                  </span>
                  <SquashToggle
                    label={`Toggle ${cat.displayName}`}
                    checked={catEnabled}
                    onChange={(val) => toggleCategory(cat.key, val)}
                  />
                </div>
              }
            >
              <div style={{ padding: '16px 24px' }}>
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
                              <SquashToggle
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
                                <label>Allowed Roles</label>
                                <InlinePillPicker
                                  items={meta.roles || []}
                                  selectedIds={rule.allowedRoles || []}
                                  type="role"
                                  emptyText="Everyone allowed"
                                  onChange={(ids) => updateRestrictions(cmd.name, { allowedRoles: ids })}
                                />
                              </div>
                              <div className="fa-field">
                                <label>Blocked Roles</label>
                                <InlinePillPicker
                                  items={meta.roles || []}
                                  selectedIds={rule.blockedRoles || []}
                                  type="role"
                                  emptyText="No blocked roles"
                                  onChange={(ids) => updateRestrictions(cmd.name, { blockedRoles: ids })}
                                />
                              </div>
                              <div className="fa-field">
                                <label>Allowed Channels</label>
                                <InlinePillPicker
                                  items={(meta.channels || []).filter((c) => c.isText)}
                                  selectedIds={rule.allowedChannels || []}
                                  type="channel"
                                  emptyText="All channels allowed"
                                  onChange={(ids) => updateRestrictions(cmd.name, { allowedChannels: ids })}
                                />
                              </div>
                              <div className="fa-field">
                                <label>Blocked Channels</label>
                                <InlinePillPicker
                                  items={(meta.channels || []).filter((c) => c.isText)}
                                  selectedIds={rule.blockedChannels || []}
                                  type="channel"
                                  emptyText="No blocked channels"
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
              </div>
            </SettingsCard>
          );
        })}
      </div>
    </div>
  );
}
