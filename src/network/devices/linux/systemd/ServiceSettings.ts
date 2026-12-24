import type { ExecCommand } from './ExecCommand';
import { parseExecLine } from './ExecCommand';
import { firstWordOf, LOG_ERR, LOG_WARNING, type Assignment, type ConfigDiagnostic } from './ConfigFiles';
import { expandSpecifiers, type SpecifierHost } from './UnitSpecifiers';
import { parseSec } from './SystemdTime';
import { signalName } from '@/bash/runtime/Signals';
import { exitStatusNamed } from './ExitStatus';

const EXEC_KEYS = {
  ExecCondition: 'condition',
  ExecStartPre: 'startPre',
  ExecStart: 'start',
  ExecStartPost: 'startPost',
  ExecReload: 'reload',
  ExecStop: 'stop',
  ExecStopPost: 'stopPost',
} as const;

export type ExecPhase = (typeof EXEC_KEYS)[keyof typeof EXEC_KEYS];

export type ServiceStream =
  | { readonly kind: 'journal' | 'null' | 'inherit' }
  | { readonly kind: 'file'; readonly path: string; readonly mode: 'file' | 'append' | 'truncate' };

export interface EnvironmentFile {
  readonly path: string;
  readonly optional: boolean;
}

export interface ExitStatusSet {
  readonly codes: ReadonlySet<number>;
  readonly signals: ReadonlySet<string>;
}

class ExitStatusList implements ExitStatusSet {
  readonly codes = new Set<number>();
  readonly signals = new Set<string>();

  assign(value: string): void {
    if (value === '') {
      this.codes.clear();
      this.signals.clear();
    }
    for (const word of value.split(/\s+/).filter((item) => item !== '')) {
      const code = /^\d+$/.test(word) ? Number(word) : exitStatusNamed(word);
      if (code !== null && code < 256) this.codes.add(code);
      else if (code === null && signalName(word) !== null) this.signals.add(signalName(word) as string);
    }
  }
}

export type UnitDirectives = Readonly<Record<string, readonly string[]>>;

export interface ServiceSettings {
  readonly directives: UnitDirectives;
  readonly commands: Readonly<Record<ExecPhase, readonly ExecCommand[]>>;
  readonly environment: Readonly<Record<string, string>>;
  readonly environmentFiles: readonly EnvironmentFile[];
  readonly workingDirectory: { readonly path: string; readonly optional: boolean } | null;
  readonly standardOutput: ServiceStream;
  readonly standardError: ServiceStream;
  readonly syslogIdentifier: string | null;
  readonly pidFile: string | null;
  readonly startTimeoutSeconds: number;
  readonly stopTimeoutSeconds: number;
  readonly successStatus: ExitStatusSet;
  readonly restartPreventStatus: ExitStatusSet;
  readonly restartForceStatus: ExitStatusSet;
  readonly problems: readonly ConfigDiagnostic[];
  readonly refusal: string | null;
}

export interface SettingSource extends Assignment {
  readonly path: string;
}

export interface ServiceShape {
  readonly type: string;
  readonly restart: string;
  readonly remainAfterExit: boolean;
}

function shapeRefusal(commands: Readonly<Record<ExecPhase, readonly ExecCommand[]>>, { type, restart, remainAfterExit }: ServiceShape): string | null {
  const starts = commands.start.length;
  if (starts === 0 && commands.stop.length === 0) return 'Service has no ExecStart=, ExecStop=, or SuccessAction=. Refusing.';
  if (type !== 'oneshot' && starts === 0) return 'Service has no ExecStart= setting, which is only allowed for Type=oneshot services. Refusing.';
  if (!remainAfterExit && starts === 0) return 'Service has no ExecStart= and no SuccessAction= settings and does not have RemainAfterExit=yes set. Refusing.';
  if (type !== 'oneshot' && starts > 1) return 'Service has more than one ExecStart= setting, which is only allowed for Type=oneshot services. Refusing.';
  if (type === 'oneshot' && (restart === 'always' || restart === 'on-success')) {
    return "Service has Restart= set to either always or on-success, which isn't allowed for Type=oneshot services. Refusing.";
  }
  return null;
}

const DEFAULT_TIMEOUT_SECONDS = 90;
const VALID_ENVIRONMENT_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

const streamOf = (value: string, expand: (text: string) => string | null): ServiceStream | null => {
  if (value === 'null' || value === 'inherit') return { kind: value };
  if (value.startsWith('journal') || value.startsWith('syslog') || value.startsWith('kmsg')) return { kind: 'journal' };
  const opened = /^(file|append|truncate):(\/.*)$/.exec(value);
  if (opened === null) return null;
  const path = expand(opened[2]);
  return path === null ? null : { kind: 'file', path, mode: opened[1] as 'file' | 'append' | 'truncate' };
};

const secondsOf = (value: string): number | null => {
  const span = parseSec(value);
  if (!span.ok) return null;
  return span.usec === 0 || !Number.isFinite(span.usec) ? Infinity : span.usec / 1_000_000;
};

function* environmentWords(value: string): Generator<string> {
  for (let at = 0; ;) {
    const word = firstWordOf(value, at, { unquote: true, cunescape: true, strict: true });
    if (typeof word === 'string') return;
    yield word.word;
    at = word.next;
  }
}

export function serviceSettings(assignments: Iterable<SettingSource>, unitId: string, shape: ServiceShape, host: SpecifierHost): ServiceSettings {
  const expand = (text: string): string | null => expandSpecifiers(text, unitId, host);
  const commands: Record<ExecPhase, ExecCommand[]> = { condition: [], startPre: [], start: [], startPost: [], reload: [], stop: [], stopPost: [] };
  let environment: Record<string, string> = {};
  let environmentFiles: EnvironmentFile[] = [];
  let workingDirectory: ServiceSettings['workingDirectory'] = null;
  let standardOutput: ServiceStream = { kind: 'journal' };
  let standardError: ServiceStream = { kind: 'inherit' };
  let syslogIdentifier: string | null = null;
  let pidFile: string | null = null;
  let startTimeout: number | null = null;
  let stopTimeout = DEFAULT_TIMEOUT_SECONDS;
  const successStatus = new ExitStatusList();
  const restartPreventStatus = new ExitStatusList();
  const restartForceStatus = new ExitStatusList();
  const problems: ConfigDiagnostic[] = [];
  const directives: Record<string, string[]> = {};
  let badSetting = false;

  for (const { section, key, value, line, path: source } of assignments) {
    if (section !== 'Service') continue;
    if (key in EXEC_KEYS) {
      const phase = EXEC_KEYS[key as keyof typeof EXEC_KEYS];
      if (value === '') {
        commands[phase] = [];
        continue;
      }
      const parsed = parseExecLine(value, expand);
      commands[phase].push(...parsed.commands);
      if (parsed.problem !== null) {
        problems.push({ priority: parsed.problem.ignored ? LOG_WARNING : LOG_ERR, file: source, line, message: `${source}:${line}: ${parsed.problem.message}` });
        badSetting ||= !parsed.problem.ignored;
      }
      continue;
    }
    directives[key] = value === '' ? [] : [...(directives[key] ?? []), expand(value) ?? value];
    switch (key) {
      case 'Environment': {
        if (value === '') environment = {};
        for (const word of environmentWords(value)) {
          const resolved = expand(word) ?? '';
          const equals = resolved.indexOf('=');
          if (equals > 0 && VALID_ENVIRONMENT_NAME.test(resolved.slice(0, equals))) environment[resolved.slice(0, equals)] = resolved.slice(equals + 1);
        }
        break;
      }
      case 'EnvironmentFile': {
        if (value === '') environmentFiles = [];
        const path = expand(value.replace(/^-/, ''));
        if (path?.startsWith('/')) environmentFiles.push({ path, optional: value.startsWith('-') });
        break;
      }
      case 'WorkingDirectory': {
        const path = expand(value.replace(/^-/, ''));
        workingDirectory = path === null || path === '' ? null : { path, optional: value.startsWith('-') };
        break;
      }
      case 'StandardOutput': standardOutput = streamOf(value, expand) ?? standardOutput; break;
      case 'StandardError': standardError = streamOf(value, expand) ?? standardError; break;
      case 'SyslogIdentifier': syslogIdentifier = value === '' ? null : expand(value); break;
      case 'PIDFile': pidFile = value === '' ? null : expand(value.startsWith('/') ? value : `/run/${value}`); break;
      case 'TimeoutStartSec': startTimeout = secondsOf(value) ?? startTimeout; break;
      case 'TimeoutStopSec': stopTimeout = secondsOf(value) ?? stopTimeout; break;
      case 'TimeoutSec': {
        const seconds = secondsOf(value);
        if (seconds !== null) [startTimeout, stopTimeout] = [seconds, seconds];
        break;
      }
      case 'SuccessExitStatus': successStatus.assign(value); break;
      case 'RestartPreventExitStatus': restartPreventStatus.assign(value); break;
      case 'RestartForceExitStatus': restartForceStatus.assign(value); break;
      default:
    }
  }
  return {
    directives, commands, environment, environmentFiles, workingDirectory, standardOutput, standardError, syslogIdentifier, pidFile,
    startTimeoutSeconds: startTimeout ?? (shape.type === 'oneshot' ? Infinity : DEFAULT_TIMEOUT_SECONDS),
    stopTimeoutSeconds: stopTimeout, successStatus, restartPreventStatus, restartForceStatus,
    problems, refusal: badSetting ? '' : shapeRefusal(commands, shape),
  };
}
