import type { SysCtlResult } from '../LinuxProcessCommands';
import { refusalReason, type PolkitDecision, type PolkitQuestion } from '../polkit/Polkit';
import { MANAGE_UNITS, MANAGE_UNIT_FILES, RELOAD_DAEMON, SET_ENVIRONMENT, policyMessage } from '../polkit/PolkitPolicies';
import { fullUnitName } from './DependencyGraph';

export interface ManagerCall extends PolkitQuestion {
  refusal(reason: string): readonly string[];
  readonly withoutIt: readonly string[] | null;
  readonly decisive: boolean;
}

const JOB_TYPES: ReadonlyMap<string, string> = new Map([
  ['start', 'start'], ['stop', 'stop'], ['condstop', 'stop'], ['reload', 'reload'], ['restart', 'restart'],
  ['try-restart', 'try-restart'], ['condrestart', 'try-restart'], ['reload-or-restart', 'reload-or-restart'],
  ['try-reload-or-restart', 'reload-or-try-restart'], ['reload-or-try-restart', 'reload-or-try-restart'],
  ['condreload', 'reload-or-try-restart'], ['force-reload', 'reload-or-try-restart'], ['isolate', 'start'],
]);

export const jobTypeOf = (verb: string): string => JOB_TYPES.get(verb) ?? 'start';

const jobMessageWord = (jobType: string): string => (jobType.endsWith('restart') ? 'restart' : jobType);

const TARGET_OF_VERB: ReadonlyMap<string, string> = new Map([['rescue', 'rescue.target'], ['emergency', 'emergency.target'], ['default', 'default.target']]);

const UNIT_FILE_VERBS: ReadonlySet<string> = new Set(['enable', 'disable', 'reenable', 'mask', 'unmask', 'link', 'preset', 'revert']);
const JOB_WITH_NOW: ReadonlyMap<string, string> = new Map([['enable', 'start'], ['disable', 'stop'], ['mask', 'stop']]);
const OPTIONS_WITH_VALUE: ReadonlySet<string> = new Set(['-s', '--signal', '--kill-who', '--job-mode', '-M', '-H', '-n', '-o', '-p', '-t']);

interface Operand {
  readonly index: number;
  readonly unit: string;
}

function operandsOf(args: readonly string[]): Operand[] {
  const operands: Operand[] = [];
  for (let index = 1; index < args.length; index++) {
    if (OPTIONS_WITH_VALUE.has(args[index])) index += 1;
    else if (!args[index].startsWith('-')) operands.push({ index, unit: fullUnitName(args[index]) });
  }
  return operands;
}

function callPerUnit(
  args: readonly string[], action: string, message: (unit: string) => string, refusal: (unit: string, reason: string) => readonly string[],
): ManagerCall[] {
  const operands = operandsOf(args);
  return operands.map(({ unit, index }) => ({
    action, message: message(unit), refusal: (reason) => refusal(unit, reason), withoutIt: [args[index]], decisive: false,
  }));
}

function jobCalls(args: readonly string[], verb: string): ManagerCall[] {
  const job = jobTypeOf(verb);
  return callPerUnit(args, MANAGE_UNITS, (unit) => `Authentication is required to ${jobMessageWord(job)} '${unit}'.`, (unit, reason) => [
    `Failed to ${job} ${unit}: ${reason}`,
    `See system logs and 'systemctl status ${unit}' for details.`,
  ]);
}

const wholeCommand = (action: string, message: string, refusal: (reason: string) => string): ManagerCall =>
  ({ action, message, refusal: (reason) => [refusal(reason)], withoutIt: null, decisive: true });

const reloadAfter = (args: readonly string[]): ManagerCall[] => (args.includes('--no-reload') ? [] : [{
  ...wholeCommand(RELOAD_DAEMON, policyMessage(RELOAD_DAEMON), (reason) => `Failed to reload daemon: ${reason}`), withoutIt: [], decisive: false,
}]);

export function managerCallsOf(args: readonly string[]): ManagerCall[] {
  const verb = args.find((word) => !word.startsWith('-')) ?? '';
  const words = args.slice(args.indexOf(verb));
  if (JOB_TYPES.has(verb)) return jobCalls(words, verb);
  const target = TARGET_OF_VERB.get(verb);
  if (target !== undefined) return jobCalls(['isolate', target], 'isolate').map((call) => ({ ...call, withoutIt: null, decisive: true }));
  if (UNIT_FILE_VERBS.has(verb)) {
    if (operandsOf(words).length === 0) return [];
    const now = args.includes('--now') ? JOB_WITH_NOW.get(verb) : undefined;
    return [
      wholeCommand(MANAGE_UNIT_FILES, policyMessage(MANAGE_UNIT_FILES), (reason) => `Failed to ${verb} unit: ${reason}`),
      ...reloadAfter(args),
      ...(now === undefined ? [] : jobCalls(words, now).map((call) => ({ ...call, withoutIt: ['--now'] }))),
    ];
  }
  switch (verb) {
    case 'set-default':
      return operandsOf(words).length === 0 ? [] : [
        wholeCommand(MANAGE_UNIT_FILES, policyMessage(MANAGE_UNIT_FILES), (reason) => `Failed to set default target: ${reason}`), ...reloadAfter(args),
      ];
    case 'add-wants':
    case 'add-requires':
      return operandsOf(words).length < 2 ? [] : [
        wholeCommand(MANAGE_UNIT_FILES, policyMessage(MANAGE_UNIT_FILES), (reason) => `Failed to add dependency: ${reason}`), ...reloadAfter(args),
      ];
    case 'set-environment':
    case 'unset-environment':
    case 'import-environment':
      return [wholeCommand(SET_ENVIRONMENT, policyMessage(SET_ENVIRONMENT),
        (reason) => `Failed to ${verb === 'import-environment' ? 'import' : 'set'} environment: ${reason}`)];
    case 'daemon-reload':
    case 'daemon-reexec':
      return [wholeCommand(RELOAD_DAEMON, policyMessage(RELOAD_DAEMON), (reason) => `Failed to reload daemon: ${reason}`)];
    case 'kill':
      return callPerUnit(words, MANAGE_UNITS,
        (unit) => `Authentication is required to send a UNIX signal to the processes of '${unit}'.`,
        (unit, reason) => [`Failed to kill unit ${unit}: ${reason}`]);
    case 'reset-failed':
      return operandsOf(words).length === 0
        ? [wholeCommand(MANAGE_UNITS, policyMessage(MANAGE_UNITS), (reason) => `Failed to execute operation: ${reason}`)]
        : callPerUnit(words, MANAGE_UNITS,
          (unit) => `Authentication is required to reset the "failed" state of '${unit}'.`,
          (unit, reason) => [`Failed to reset failed state of unit ${unit}: ${reason}`]);
    case 'set-property': {
      const [target] = operandsOf(words);
      return target === undefined ? [] : [wholeCommand(MANAGE_UNITS, `Authentication is required to set properties on '${target.unit}'.`,
        (reason) => `Failed to set unit properties on ${target.unit}: ${reason}`)];
    }
    default:
      return [];
  }
}

export interface AuthorizedCommand {
  readonly args: string[] | null;
  readonly refusals: readonly string[];
}

export function authorizedCommand(args: readonly string[], calls: readonly ManagerCall[], decisions: readonly PolkitDecision[]): AuthorizedCommand {
  const refused = calls.filter((_, index) => decisions[index] !== 'granted');
  const reasonOf = (call: ManagerCall): string => refusalReason(decisions[calls.indexOf(call)] ?? 'unasked');
  const decisive = refused.find((call) => call.decisive);
  if (decisive !== undefined) return { args: null, refusals: decisive.refusal(reasonOf(decisive)) };
  const dropped = new Set(refused.flatMap((call) => call.withoutIt ?? []));
  const kept = args.filter((word) => !dropped.has(word));
  const nothingLeft = refused.length > 0 && refused.length === calls.length;
  return { args: nothingLeft ? null : kept, refusals: refused.flatMap((call) => call.refusal(reasonOf(call))) };
}

export function withRefusals(result: SysCtlResult, refusals: readonly string[]): SysCtlResult {
  if (refusals.length === 0) return result;
  const stderr = [result.stderr ?? (result.exitCode === 0 ? '' : result.output), ...refusals].filter((text) => text !== '').join('\n');
  return { output: result.stderr === undefined && result.exitCode !== 0 ? '' : result.output, stderr, exitCode: 1 };
}
