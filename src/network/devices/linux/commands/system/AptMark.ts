import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { Streams, type CoreutilsRun } from '../../coreutils/CoreutilsKit';
import { fnmatch } from '../../fs/Glob';
import { packageRecords, setSelection, type DpkgRecord, type DpkgWant } from '../../packages/PackageState';
import { automaticPackages, EXTENDED_STATES_PATH, markAutomatic } from '../../packages/ExtendedStates';
import { DPKG_ADMINDIR } from '../../packages/StatOverrideDatabase';
import { findPackage } from '../../packages/PackageDatabase';
import { packageHostOf } from './Apt';

const PROGRAM = 'apt-mark';

const USAGE = [
  `Usage: ${PROGRAM} [options] {auto|manual} pkg1 [pkg2 ...]`,
  '',
  `${PROGRAM} is a simple command line interface for marking packages`,
  'as manually or automatically installed. It can also be used to',
  'manipulate the dpkg(1) selection states of packages, and to list',
  'all packages with or without a certain marking.',
  '',
  'Most used commands:',
  '  auto - Mark the given packages as automatically installed',
  '  manual - Mark the given packages as manually installed',
  '  hold - Mark a package as held back',
  '  unhold - Unset a package set as held back',
  '  showauto - Print the list of automatically installed packages',
  '  showmanual - Print the list of manually installed packages',
  '  showhold - Print the list of packages on hold',
  '',
  'See apt-mark(8) for more information about the available commands.',
  'Configuration options and syntax is detailed in apt.conf(5).',
  'Information about how to configure sources can be found in sources.list(5).',
  'Package and version choices can be expressed via apt_preferences(5).',
  'Security details are available in apt-secure(8).',
  '',
].join('\n');

const SHOWN_WANTS: Readonly<Record<string, DpkgWant>> = {
  showhold: 'hold', showheld: 'hold', showholds: 'hold', showinstall: 'install', showinstalls: 'install',
  showremove: 'deinstall', showremoves: 'deinstall', showdeinstall: 'deinstall', showdeinstalls: 'deinstall',
  showpurge: 'purge', showpurges: 'purge',
};

const SELECTED: Readonly<Record<string, { readonly want: DpkgWant; readonly purpose: string }>> = {
  install: { want: 'install', purpose: 'installation' }, remove: { want: 'deinstall', purpose: 'removal' },
  deinstall: { want: 'deinstall', purpose: 'removal' }, purge: { want: 'purge', purpose: 'purge' },
};

class AptMarkError extends Error {}

function requested(records: readonly DpkgRecord[], words: readonly string[], streams: Streams): string[] {
  const names: string[] = [];
  for (const word of words) {
    const matches = /[*?[]/.test(word) ? records.map((record) => record.entry.name).filter((name) => fnmatch(word, name))
      : findPackage(word) === undefined ? [] : [word];
    if (matches.length === 0) streams.diagnostic(`E: Unable to locate package ${word}`);
    names.push(...matches.filter((name) => !names.includes(name)));
  }
  if (names.length === 0) throw new AptMarkError('No packages found');
  return names;
}

function runAptMark(ctx: LinuxCommandContext, args: readonly string[]): CoreutilsRun {
  const streams = new Streams();
  const host = packageHostOf(ctx);
  const [verb, ...words] = args.filter((arg) => !arg.startsWith('-'));
  const simulated = args.some((arg) => ['-s', '--simulate', '--just-print', '--dry-run', '--recon', '--no-act'].includes(arg));
  const root = ctx.executor.userMgr.currentUid === 0;
  const records = packageRecords(host);
  const print = (names: readonly string[]): void => {
    const wanted = words.length === 0 ? names : names.filter((name) => words.some((word) => fnmatch(word, name)));
    streams.stdout([...wanted].sort().map((name) => `${name}\n`).join(''));
  };
  const select = (names: readonly string[], want: DpkgWant): readonly string[] => {
    if (simulated || names.length === 0) return names;
    if (root) { for (const name of names) setSelection(host, name, want); return names; }
    streams.diagnostic(`dpkg: error: required read/write access to the dpkg database directory ${DPKG_ADMINDIR}`);
    streams.diagnostic('E: Sub-process dpkg --set-selections returned an error code (2)');
    streams.diagnostic('E: Executing dpkg failed. Are you root?');
    streams.exitCode = 100;
    return [];
  };
  try {
    if (verb === undefined || args.includes('--help') || args.includes('-h')) {
      streams.stdout(USAGE);
    } else if (verb === 'hold' || verb === 'unhold') {
      const names = requested(records, words, streams);
      const held = (name: string): boolean => records.some((record) => record.entry.name === name && record.want === 'hold');
      const holding = verb === 'hold';
      for (const name of names.filter((known) => held(known) === holding)) {
        streams.stdout(`${name} was already ${holding ? 'set' : 'not'} on hold.\n`);
      }
      const changed = names.filter((name) => held(name) !== holding);
      for (const name of select(changed, holding ? 'hold' : 'install')) streams.stdout(holding ? `${name} set on hold.\n` : `Canceled hold on ${name}.\n`);
    } else if (SELECTED[verb] !== undefined) {
      const names = requested(records, words, streams);
      for (const name of select(names, SELECTED[verb].want)) streams.stdout(`Selected ${name} for ${SELECTED[verb].purpose}.\n`);
    } else if (SHOWN_WANTS[verb] !== undefined) {
      print(records.filter((record) => record.want === SHOWN_WANTS[verb]).map((record) => record.entry.name));
    } else if (verb === 'showauto' || verb === 'showmanual') {
      const automatic = automaticPackages(host.vfs);
      print(records.filter((record) => record.state === 'installed' && automatic.has(record.entry.name) === (verb === 'showauto'))
        .map((record) => record.entry.name));
    } else if (verb === 'auto' || verb === 'manual') {
      const names = requested(records, words, streams);
      const automatic = automaticPackages(host.vfs);
      const kind = verb === 'auto' ? 'automatically' : 'manually';
      const changed = names.filter((name) => {
        if (!records.some((record) => record.entry.name === name && record.state === 'installed')) {
          streams.stdout(`${name} can not be marked as it is not installed.\n`);
          return false;
        }
        if (automatic.has(name) !== (verb === 'auto')) return true;
        streams.stdout(`${name} was already set to ${kind} installed.\n`);
        return false;
      });
      if (changed.length > 0 && !simulated && !root) {
        streams.diagnostic(`E: Could not create temporary file for ${EXTENDED_STATES_PATH} - mkstemp (13: Permission denied)`);
        throw new AptMarkError(`Failed to write temporary StateFile ${EXTENDED_STATES_PATH}`);
      }
      for (const name of changed) {
        if (!simulated) markAutomatic(host.vfs, name, verb === 'auto');
        streams.stdout(`${name} set to ${kind} installed.\n`);
      }
    } else {
      throw new AptMarkError(`Invalid operation ${verb}`);
    }
  } catch (error) {
    if (!(error instanceof AptMarkError)) throw error;
    streams.diagnostic(`E: ${error.message}`);
    streams.exitCode = 100;
  }
  return streams.result();
}

export const aptMarkCommand: LinuxCommand = {
  name: PROGRAM,
  needsNetworkContext: true,
  manSection: 8,
  usage: `${PROGRAM} [options] {auto|manual|hold|unhold|showauto|showmanual|showhold} [package...]`,
  help: 'Show, set and unset various settings for a package.',
  run: (ctx, args) => runAptMark(ctx, args).interleaved,
  runWithStatusSync: (ctx, args) => {
    const run = runAptMark(ctx, args);
    return { output: run.stdout, stderr: run.stderr, interleaved: run.interleaved, exitCode: run.exitCode };
  },
};
