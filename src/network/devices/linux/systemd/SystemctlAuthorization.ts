import { POLKIT_REFUSALS, type PolkitRequest, type PolkitVerdict } from '../polkit/PolkitAuthority';
import { fullUnitName } from './DependencyGraph';

const MANAGE_UNITS = 'org.freedesktop.systemd1.manage-units';
const MANAGE_UNIT_FILES = 'org.freedesktop.systemd1.manage-unit-files';
const RELOAD_DAEMON = 'org.freedesktop.systemd1.reload-daemon';

const MANAGE_FILES_MESSAGE = 'Authentication is required to manage system service or unit files.';

const JOB_TYPES: Readonly<Record<string, string>> = {
  start: 'start',
  stop: 'stop',
  condstop: 'stop',
  reload: 'reload',
  restart: 'restart',
  'try-restart': 'try-restart',
  condrestart: 'try-restart',
  'reload-or-restart': 'reload-or-restart',
  'try-reload-or-restart': 'reload-or-try-restart',
  'reload-or-try-restart': 'reload-or-try-restart',
  condreload: 'reload-or-try-restart',
  'force-reload': 'reload-or-try-restart',
  isolate: 'start',
};

const JOB_WORDS: Readonly<Record<string, string>> = {
  start: 'start',
  stop: 'stop',
  reload: 'reload',
  restart: 'restart',
  'try-restart': 'restart',
  'reload-or-restart': 'restart',
  'reload-or-try-restart': 'restart',
};

const UNIT_FILE_VERBS: ReadonlySet<string> = new Set(['enable', 'disable', 'reenable', 'mask', 'unmask', 'link', 'preset', 'revert']);

export const jobTypeOf = (verb: string): string => JOB_TYPES[verb] ?? 'start';

const jobRequest = (verb: string, unit: string): PolkitRequest => ({
  action: MANAGE_UNITS,
  message: `Authentication is required to ${JOB_WORDS[jobTypeOf(verb)]} '${unit}'.`,
  refused: (reason) => `Failed to ${jobTypeOf(verb)} ${unit}: ${reason}\nSee system logs and 'systemctl status ${unit}' for details.`,
});

const reloadRequest: PolkitRequest = {
  action: RELOAD_DAEMON,
  message: 'Authentication is required to reload the systemd state.',
  refused: (reason) => `Failed to reload daemon: ${reason}`,
};

export function systemctlPolkitRequests(args: readonly string[]): PolkitRequest[] {
  const [verb = '', ...operands] = args.filter((word) => !word.startsWith('-'));
  const units = operands.map((operand) => fullUnitName(operand));
  if (verb in JOB_TYPES) return units.map((unit) => jobRequest(verb, unit));
  if (UNIT_FILE_VERBS.has(verb) || verb === 'set-default') {
    if (units.length === 0) return [];
    return [
      {
        action: MANAGE_UNIT_FILES,
        message: MANAGE_FILES_MESSAGE,
        refused: (reason) => (verb === 'set-default' ? `Failed to set default target: ${reason}` : `Failed to ${verb} unit: ${reason}`),
      },
      ...(args.includes('--no-reload') ? [] : [reloadRequest]),
      ...(args.includes('--now') ? units.map((unit) => jobRequest(verb === 'enable' ? 'start' : 'stop', unit)) : []),
    ];
  }
  switch (verb) {
    case 'reboot':
    case 'poweroff':
    case 'halt': {
      const [action, words] = verb === 'poweroff' ? ['power-off', 'power off'] : [verb, verb];
      return [{
        action: `org.freedesktop.login1.${action}`,
        message: `Authentication is required to ${words} the system.`,
        refused: (reason) => `Failed to ${words} system via logind: ${reason}`,
        keptEverywhere: true,
      }];
    }
    case 'daemon-reload':
    case 'daemon-reexec':
      return [reloadRequest];
    case 'add-wants':
    case 'add-requires':
      return units.length < 2 ? [] : [
        { action: MANAGE_UNIT_FILES, message: MANAGE_FILES_MESSAGE, refused: (reason) => `Failed to add dependency: ${reason}` },
        reloadRequest,
      ];
    case 'set-environment':
    case 'unset-environment':
    case 'import-environment':
      return [{
        action: 'org.freedesktop.systemd1.set-environment',
        message: 'Authentication is required to set or unset system and service manager environment variables.',
        refused: (reason) => `Failed to ${verb === 'import-environment' ? 'import' : 'set'} environment: ${reason}`,
      }];
    case 'kill':
      return units.map((unit) => ({
        action: MANAGE_UNITS,
        message: `Authentication is required to send a UNIX signal to the processes of '${unit}'.`,
        refused: (reason) => `Failed to kill unit ${unit}: ${reason}`,
      }));
    case 'reset-failed':
      if (units.length === 0) return [{ ...reloadRequest, refused: (reason) => `Failed to execute operation: ${reason}` }];
      return units.map((unit) => ({
        action: MANAGE_UNITS,
        message: `Authentication is required to reset the "failed" state of '${unit}'.`,
        refused: (reason) => `Failed to reset failed state of unit ${unit}: ${reason}`,
      }));
    case 'set-property':
      return units.slice(0, 1).map((unit) => ({
        action: MANAGE_UNITS,
        message: `Authentication is required to set properties on '${unit}'.`,
        refused: (reason) => `Failed to set unit properties on ${unit}: ${reason}`,
      }));
    default:
      return [];
  }
}

const EXIT_NOPERMISSION = 4;

export function refusedSystemctl(
  args: readonly string[], verdict: (action: string) => PolkitVerdict,
): { output: string; exitCode: number } | null {
  const failures: string[] = [];
  let exitCode = 0;
  for (const request of systemctlPolkitRequests(args)) {
    const answer = verdict(request.action);
    if (answer === 'authorized') continue;
    failures.push(request.refused(POLKIT_REFUSALS[answer]));
    exitCode = request.action === MANAGE_UNITS && answer === 'denied' ? EXIT_NOPERMISSION : 1;
    if (request.action !== MANAGE_UNITS) break;
  }
  return failures.length === 0 ? null : { output: failures.join('\n'), exitCode };
}
