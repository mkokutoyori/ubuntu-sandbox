import { listenerFileParameter, type ListenerParameterFile, type SavedListenerParameter } from './ListenerConfiguration';

type SettingKind = 'log' | 'trace' | 'switch' | 'number' | 'text' | 'registration';

interface SettingDefinition {
  readonly kind: SettingKind;
  readonly initial: string;
  readonly fileName?: string;
  readonly outlivesReload?: boolean;
}

const DEFINITIONS = {
  startup_waittime: { kind: 'number', initial: '0', fileName: 'STARTUP_WAIT_TIME' },
  inbound_connect_timeout: { kind: 'number', initial: '60', fileName: 'INBOUND_CONNECT_TIMEOUT' },
  connection_rate_limit: { kind: 'number', initial: '0', fileName: 'CONNECTION_RATE' },
  trc_level: { kind: 'trace', initial: 'off', fileName: 'TRACE_LEVEL' },
  log_status: { kind: 'log', initial: 'ON', fileName: 'LOGGING' },
  save_config_on_stop: { kind: 'switch', initial: 'OFF', fileName: 'SAVE_CONFIG_ON_STOP', outlivesReload: true },
  dynamic_registration: { kind: 'switch', initial: 'ON', fileName: 'DYNAMIC_REGISTRATION' },
  enable_global_dynamic_endpoint: { kind: 'switch', initial: 'OFF', fileName: 'ENABLE_GLOBAL_DYNAMIC_ENDPOINT' },
  valid_node_checking_registration: { kind: 'registration', initial: '', fileName: 'VALID_NODE_CHECKING_REGISTRATION' },
  registration_invited_nodes: { kind: 'text', initial: '', fileName: 'REGISTRATION_INVITED_NODES' },
  registration_excluded_nodes: { kind: 'text', initial: '', fileName: 'REGISTRATION_EXCLUDED_NODES' },
  remote_registration_address: { kind: 'text', initial: '' },
  snmp_visible: { kind: 'switch', initial: 'OFF' },
} as const satisfies Record<string, SettingDefinition>;

export type ListenerSetting = keyof typeof DEFINITIONS;

export type SettingRefusal = 'log' | 'trace' | 'value' | 'load';

const REGISTRATION_CHECKS = /^(on|off|local|subnet|[012])$/i;

const SETTINGS = Object.keys(DEFINITIONS) as ListenerSetting[];

const TRACE_LEVELS: readonly { readonly name: string; readonly level: number }[] = [
  { name: 'off', level: 0 }, { name: 'user', level: 4 }, { name: 'admin', level: 10 }, { name: 'support', level: 16 },
];

export function traceLevelNamed(text: string): string | null {
  const level = TRACE_LEVELS.find(({ name, level: numeric }) => name === text.toLowerCase() || String(numeric) === text);
  return level?.name ?? null;
}

export function traceLevelNumber(name: string): number {
  return TRACE_LEVELS.find((level) => level.name === name)?.level ?? 0;
}

function onOrOff(text: string): string | null {
  return /^(on|off)$/i.test(text) ? text.toUpperCase() : null;
}

function leadingNumber(text: string): string {
  return String(Number.parseInt(text, 10) || 0);
}

export function isListenerSetting(name: string): name is ListenerSetting {
  return Object.prototype.hasOwnProperty.call(DEFINITIONS, name);
}

export function parseSetting(setting: ListenerSetting, text: string): { value: string } | { refusal: SettingRefusal } {
  const { kind } = DEFINITIONS[setting];
  if (kind === 'number') return text === '' ? { refusal: 'value' } : { value: leadingNumber(text) };
  if (kind === 'text') return { value: text };
  if (kind === 'registration') return REGISTRATION_CHECKS.test(text) ? { value: text } : { refusal: 'load' };
  const value = kind === 'trace' ? traceLevelNamed(text) : onOrOff(text);
  if (value !== null) return { value };
  return { refusal: kind === 'switch' ? 'value' : kind };
}

export class ListenerSettings {
  private readonly values = new Map<ListenerSetting, string>();
  private readonly changed = new Set<ListenerSetting>();

  read(setting: ListenerSetting): string {
    return this.values.get(setting) ?? DEFINITIONS[setting].initial;
  }

  change(setting: ListenerSetting, value: string): void {
    this.values.set(setting, value);
    this.changed.add(setting);
  }

  load(file: ListenerParameterFile, listener: string): void {
    this.values.clear();
    this.changed.clear();
    this.reload(file, listener);
  }

  reload(file: ListenerParameterFile, listener: string): void {
    for (const setting of SETTINGS) {
      const definition: SettingDefinition = DEFINITIONS[setting];
      const written = definition.fileName === undefined ? undefined : listenerFileParameter(file, definition.fileName, listener);
      const parsed = written === undefined ? null : parseSetting(setting, written);
      if (parsed !== null && 'value' in parsed) this.values.set(setting, parsed.value);
      else if (definition.outlivesReload !== true) this.values.delete(setting);
      if (definition.outlivesReload !== true) this.changed.delete(setting);
    }
  }

  unsaved(): SavedListenerParameter[] {
    return SETTINGS.filter((setting) => this.changed.has(setting)).flatMap((setting) => {
      const definition: SettingDefinition = DEFINITIONS[setting];
      return definition.fileName === undefined ? [] : [{ parameter: definition.fileName, value: this.read(setting) }];
    });
  }

  markSaved(): void {
    this.changed.clear();
  }
}
