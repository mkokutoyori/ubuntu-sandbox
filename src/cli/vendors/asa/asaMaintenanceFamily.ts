import type { CommandSpec } from '../../CommandTable';
import { asaSpec, rest } from './asaCommandSpec';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaMaintenanceHost {
  reload(text: string | undefined): string;
  showReload(): string;
}

const RELOAD_WORDS = [
  { keyword: 'at', description: 'Reload at a specific time' }, { keyword: 'cancel', description: 'Cancel a scheduled reload' }, { keyword: 'in', description: 'Reload after a time interval' },
  { keyword: 'max-hold-time', description: 'Longest wait before a forced reload' }, { keyword: 'noconfirm', description: 'Reload without asking for confirmation' },
  { keyword: 'quick', description: 'Reload without notifying the subsystems' }, { keyword: 'save-config', description: 'Save the running configuration before the reload' },
];

export function asaMaintenanceFamily(host: () => AsaMaintenanceHost): CommandSpec[] {
  return [
    asaSpec('reload', ['reload', rest('when', 'When to reload', RELOAD_WORDS, true)], 'Halt and reload system', ASA_ENABLED_MODES, ({ when }) => host().reload(when)),
    asaSpec('show-reload', ['show', 'reload'], 'Display the reload status', ASA_ENABLED_MODES, () => host().showReload()),
  ];
}
