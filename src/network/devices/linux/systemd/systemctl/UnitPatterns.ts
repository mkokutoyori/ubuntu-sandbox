import type { SysCtlResult } from '../../LinuxProcessCommands';
import { fnmatch } from '../../fs/Glob';
import { fullUnitName, unitSuffix } from '../DependencyGraph';
import { JOB_VERBS } from '../ManagerCalls';
import { listedValues, systemctlWords } from '../SystemctlArguments';
import { isGlob } from '../UnitName';
import { alarming } from './UnitStatus';

export interface LoadedUnit {
  readonly name: string;
  readonly state: string;
  readonly enabled: string;
  subState(): string;
}

export interface UnitCommand {
  readonly args: string[];
  readonly expanded: boolean;
  readonly matched: boolean;
}

const EXPANDING_VERBS: ReadonlySet<string> = new Set([
  ...[...JOB_VERBS].filter((verb) => verb !== 'isolate'), 'status', 'show', 'cat', 'check', 'is-active', 'is-failed', 'kill', 'reset-failed', 'edit',
]);
const VERBS_OF_EVERY_UNIT: ReadonlySet<string> = new Set(['cat']);
const EXIT_WITHOUT_UNITS: ReadonlyMap<string, number> = new Map([['check', 3], ['is-active', 3], ['is-failed', 1]]);
const NO_UNIT_TO_EDIT = 'No units matched the specified patterns.';
const START_HINT = [
  'Hint: unit globs expand to loaded units, so start will usually have no effect.',
  '      Passing --all will also load units which are pulled in by other units.',
  '      See systemctl(1) for more details.',
];

const wantsEveryUnit = (args: readonly string[]): boolean => VERBS_OF_EVERY_UNIT.has(args[0]) || args.includes('--all') || args.includes('-a');

export function expandUnitPatterns(args: readonly string[], loadedUnits: () => readonly LoadedUnit[]): UnitCommand {
  const unchanged: UnitCommand = { args: [...args], expanded: false, matched: true };
  if (!EXPANDING_VERBS.has(args[0]) || !args.some(isGlob)) return unchanged;
  const words = systemctlWords(args);
  const types = listedValues(words, 'type', 't');
  const states = listedValues(words, 'state');
  const operands = words.operands.slice(1).map(({ index }) => index);
  const globs = operands.filter((index) => isGlob(args[index]));
  if (globs.length === 0) return unchanged;
  const every = wantsEveryUnit(args);
  const matching = loadedUnits()
    .filter((unit) => states.length === 0 || [unit.state, unit.subState(), unit.enabled === 'masked' ? 'masked' : 'loaded'].some((state) => states.includes(state)))
    .filter(({ name, state }) => (types.length === 0 || types.includes(unitSuffix(name))) && (every || states.length > 0 || state !== 'inactive'))
    .map(({ name }) => fullUnitName(name))
    .filter((id) => globs.some((index) => fnmatch(args[index], id)));
  return {
    args: [...args.filter((_, index) => !globs.includes(index)), ...matching],
    expanded: true,
    matched: operands.length > globs.length || matching.length > 0,
  };
}

export function runExpandedCommand(command: UnitCommand, color: boolean, run: (args: string[]) => SysCtlResult): SysCtlResult {
  const [verb] = command.args;
  if (!command.matched) {
    return verb === 'edit' ? { output: '', stderr: NO_UNIT_TO_EDIT, exitCode: 1 } : withStartWarning(command, color, { output: '', exitCode: EXIT_WITHOUT_UNITS.get(verb) ?? 0 });
  }
  return withStartWarning(command, color, run(command.args));
}

export function withStartWarning(command: UnitCommand, color: boolean, result: SysCtlResult): SysCtlResult {
  const { args, expanded } = command;
  if (!expanded || args[0] !== 'start' || wantsEveryUnit(args) || args.includes('--quiet') || args.includes('-q')) return result;
  const { on, off } = alarming(color);
  const warned = [`Warning: ${on}systemctl start called with a glob pattern.${off}`, ...START_HINT];
  return { ...result, stderr: [...warned, result.stderr ?? ''].filter((text) => text !== '').join('\n') };
}
