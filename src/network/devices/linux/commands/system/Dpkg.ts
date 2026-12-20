import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { packageRecords, type DpkgState } from '../../packages/PackageState';
import { packageHostOf } from './Apt';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { fnmatch } from '../../fs/Glob';
import { compareParsedDebianVersions, parseDebianVersionReporting, type DebianVersion } from '../../packages/DebianVersion';

const PRINT_FOR_HELP = [
  'Type dpkg --help for help about installing and deinstalling packages [*];',
  "Use 'apt' or 'aptitude' for user-friendly package management;",
  'Type dpkg -Dhelp for a list of dpkg debug flag values;',
  'Type dpkg --force-help for a list of forcing options;',
  'Type dpkg-deb --help for help about manipulating *.deb files;',
  '',
  "Options marked [*] produce a lot of output - pipe it through 'less' or 'more' !",
].join('\n');

interface Relation { readonly lesser: number; readonly equal: number; readonly greater: number;
  readonly noneA: number; readonly noneBoth: number; readonly noneB: number; readonly obsolete?: boolean }

function relation(codes: string, obsolete = false): Relation {
  const [lesser, equal, greater, noneA, noneBoth, noneB] = [...codes].map(Number);
  return { lesser, equal, greater, noneA, noneBoth, noneB, obsolete };
}

const RELATIONS: ReadonlyMap<string, Relation> = new Map([
  ['le', relation('001001')], ['lt', relation('011011')], ['eq', relation('101101')],
  ['ne', relation('010010')], ['ge', relation('100100')], ['gt', relation('110110')],
  ['le-nl', relation('001100')], ['lt-nl', relation('011110')], ['ge-nl', relation('100001')],
  ['gt-nl', relation('110011')],
  ['<', relation('001001', true)], ['<=', relation('001001')], ['<<', relation('011011')],
  ['=', relation('101101')], ['>', relation('100100', true)], ['>=', relation('100100')],
  ['>>', relation('110110')],
]);

class DpkgFatal extends Error {}

function badUsage(message: string): never {
  throw new DpkgFatal(`dpkg: error: ${message}\n\n${PRINT_FOR_HELP}`);
}

function comparedVersion(text: string, warnings: string[]): DebianVersion | null {
  if (text === '' || text === '<unknown>') return null;
  const parsed = parseDebianVersionReporting(text);
  if (parsed.problem?.severity === 'error') {
    throw new DpkgFatal(`dpkg: error: version '${text}' has bad syntax: ${parsed.problem.text}`);
  }
  if (parsed.problem) warnings.push(`dpkg: warning: version '${text}' has bad syntax: ${parsed.problem.text}`);
  return parsed.version;
}

function compareVersions(args: readonly string[]): { output: string; stderr?: string; exitCode: number } {
  try {
    if (args.length !== 3) badUsage('--compare-versions takes three arguments: <version> <relation> <version>');
    const chosen = RELATIONS.get(args[1]) ?? badUsage('--compare-versions bad relation');
    const warnings: string[] = [];
    if (chosen.obsolete) warnings.push(`dpkg: warning: --compare-versions used with obsolete relation operator '${args[1]}'`);
    const a = comparedVersion(args[0], warnings);
    const b = comparedVersion(args[2], warnings);
    const stderr = warnings.length > 0 ? warnings.join('\n') : undefined;
    const answered = (exitCode: number) => ({ output: '', stderr, exitCode });
    if (a === null) return answered(b === null ? chosen.noneBoth : chosen.noneA);
    if (b === null) return answered(chosen.noneB);
    const order = compareParsedDebianVersions(a, b);
    return answered(order > 0 ? chosen.greater : order < 0 ? chosen.lesser : chosen.equal);
  } catch (fatal) {
    if (fatal instanceof DpkgFatal) return { output: '', stderr: fatal.message, exitCode: 2 };
    throw fatal;
  }
}

const LIST_HEADER = [
  'Desired=Unknown/Install/Remove/Purge/Hold',
  '| Status=Not/Inst/Conf-files/Unpacked/halF-conf/Half-inst/trig-aWait/Trig-pend',
  '||/ Name                Version          Architecture Description',
  '+++-===================-================-============-================================',
];

const LIST_FLAGS: Readonly<Record<DpkgState, string>> = { installed: 'ii', 'config-files': 'rc' };

function runDpkg(ctx: LinuxCommandContext, args: string[]): { output: string; stderr?: string; exitCode: number } {
  if (args[0] === '--compare-versions') return compareVersions(args.slice(1));
  if (args[0] !== '-l' && args[0] !== '--list') {
    return { output: 'dpkg: need an action option\nUse dpkg --help for help.', exitCode: 1 };
  }
  const patterns = args.slice(1).filter((a) => !a.startsWith('-'));
  const kept = packageRecords(packageHostOf(ctx))
    .filter(({ entry }) => patterns.length === 0 || patterns.some((p) => fnmatch(p, entry.name)));
  if (patterns.length > 0 && kept.length === 0) {
    return { output: patterns.map((p) => `dpkg-query: no packages found matching ${p}`).join('\n'), exitCode: 1 };
  }
  const lines = kept.map(({ entry, state, version }) =>
    `${LIST_FLAGS[state]}  ${padToWidth(entry.name, 19)} ${padToWidth(version, 16)} ${padToWidth(entry.arch, 12)} ${entry.summary}`);
  return { output: [...LIST_HEADER, ...lines].join('\n'), exitCode: 0 };
}

export const dpkgCommand: LinuxCommand = {
  name: 'dpkg',
  ignoresStdin: true,
  needsNetworkContext: true,
  manSection: 1,
  usage: 'dpkg -l [package-name-pattern ...] | dpkg --compare-versions <a> <op> <b>',
  help: 'List the packages of this machine.',
  run: (ctx, args) => runDpkg(ctx, args).output,
  runWithStatusSync: (ctx, args) => runDpkg(ctx, args),
};
