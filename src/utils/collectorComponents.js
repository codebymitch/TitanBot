/** Component custom IDs handled by local message collectors — skip global handlers. */
const COLLECTOR_MANAGED_PREFIXES = [
  'config_select',
  'config_wizard',
  'cmdaccess_',
  'game_',
  'setup_wizard_',
  'crime_',
  'c4_',
  'bj_',
  'mem_',
  'gn_',
  'wd_',
  'cf_',
  'gw_preview_',
];

export function isCollectorManagedComponent(customId = '') {
  return COLLECTOR_MANAGED_PREFIXES.some((prefix) => customId.startsWith(prefix));
}
