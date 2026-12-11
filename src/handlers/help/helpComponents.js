import { createButton } from '../../utils/components.js';

export const HELP_CLOSE_BUTTON_ID = 'help-close';
export const HELP_MENU_TIMEOUT_MS = 5 * 60 * 1000;

export function createHelpCloseButton() {
    return createButton(HELP_CLOSE_BUTTON_ID, '🚪 close', 'danger');
}
