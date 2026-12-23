export const LOG_LEVELS = ['error', 'warning', 'notice', 'info', 'rule', 'config', 'debug', 'trace'] as const;

export type LogLevel = (typeof LOG_LEVELS)[number];

export const isLogLevel = (name: string): name is LogLevel => (LOG_LEVELS as readonly string[]).includes(name);

export const AIDE_EXIT = { failure: 1, invalidArgument: 15, invalidConfiguration: 17, inputOutput: 18, execution: 20 } as const;

export class AideExit extends Error {
  constructor(readonly code: number) {
    super(`aide exits with ${code}`);
  }
}

export interface ConfigPlace {
  readonly file: string;
  readonly number: number;
  readonly text: string | null;
}

export const atPlace = (place: ConfigPlace, message: string): string =>
  `${place.file}:${place.number}: ${message}${place.text === null ? '' : ` (line: '${place.text}')`}`;

export class AideLog {
  private level: LogLevel | null = null;
  private pending: Array<readonly [LogLevel, string]> = [];

  constructor(private readonly write: (text: string) => void) {}

  get isLevelUnset(): boolean {
    return this.level === null;
  }

  reports(level: LogLevel): boolean {
    return this.level === null || LOG_LEVELS.indexOf(level) <= LOG_LEVELS.indexOf(this.level);
  }

  setLevel(level: LogLevel): void {
    this.level = level;
    const pending = this.pending;
    this.pending = [];
    for (const [pendingLevel, message] of pending) this.message(pendingLevel, message);
  }

  message(level: LogLevel, text: string): void {
    if (level !== 'error' && !this.reports(level)) return;
    if (this.level === null && level !== 'error') {
      this.pending.push([level, text]);
      return;
    }
    this.write(`${level.toUpperCase().padStart(7)}: ${text}\n`);
  }

  fail(text: string, code: number): never {
    this.message('error', text);
    throw new AideExit(code);
  }

  failAt(place: ConfigPlace, text: string): never {
    return this.fail(atPlace(place, text), AIDE_EXIT.invalidConfiguration);
  }
}
