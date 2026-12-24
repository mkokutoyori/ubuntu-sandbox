const LOG_ERR = 3;
const LOG_WARNING = 4;
const LOG_NOTICE = 5;
const LOG_DEBUG = 7;

const SEQUENCES = {
  normal: '\x1b[0m',
  highlight: '\x1b[0;1;39m',
  highlightRed: '\x1b[0;1;31m',
  highlightGreen: '\x1b[0;1;32m',
  highlightYellow: '\x1b[0;1;38;5;185m',
  highlightBlue: '\x1b[0;1;34m',
  grey: '\x1b[0;38;5;245m',
  highlightMagenta: '\x1b[0;1;35m',
  green: '\x1b[0;32m',
  underline: '\x1b[0;4m',
} as const;

export type SystemdPalette = Readonly<Record<keyof typeof SEQUENCES, string>>;

const COLORLESS: SystemdPalette = {
  normal: '', highlight: '', highlightRed: '', highlightGreen: '', highlightYellow: '', highlightBlue: '', highlightMagenta: '', grey: '', green: '', underline: '',
};

export function systemdPalette(enabled: boolean): SystemdPalette {
  return enabled ? SEQUENCES : COLORLESS;
}

export function painted(text: string, style: keyof SystemdPalette, color: boolean): string {
  const palette = systemdPalette(color);
  return `${palette[style]}${text}${palette.normal}`;
}

export function underlined(sequence: string): string {
  return sequence === '' ? '' : `${sequence}${SEQUENCES.underline}`;
}

export function systemdColorsEnabled(stdoutIsTerminal: boolean, environment: Readonly<Record<string, string>>): boolean {
  const asked = environment.SYSTEMD_COLORS;
  if (asked !== undefined && /^(1|yes|y|true|t|on|16|256)$/i.test(asked)) return true;
  if (asked !== undefined && /^(0|no|n|false|f|off)$/i.test(asked)) return false;
  return environment.NO_COLOR === undefined && stdoutIsTerminal && environment.TERM !== undefined && environment.TERM !== 'dumb';
}

export interface LogColors {
  readonly on: string;
  readonly off: string;
  readonly highlight: string;
}

export function logColors(priority: number, palette: SystemdPalette): LogColors {
  const { normal, highlight, highlightRed, highlightYellow, grey } = palette;
  if (priority <= LOG_ERR) return { on: highlightRed, off: normal, highlight };
  if (priority <= LOG_WARNING) return { on: highlightYellow, off: normal, highlight };
  if (priority <= LOG_NOTICE) return { on: highlight, off: normal, highlight: highlightRed };
  if (priority >= LOG_DEBUG) return { on: grey, off: normal, highlight: highlightRed };
  return { on: '', off: '', highlight: '' };
}
