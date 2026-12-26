import type { EnvironmentLookup } from '../nls/ClientNls';
import { localInstanceNamedBy } from '../client/LocalInstance';
import { ORACLE_ERRORS } from '../OracleConfig';
import { INSTANCE_DOWN_LINES, type OracleDatabase } from '../OracleDatabase';
import type { OsSecurityContext } from '../security/types';
import { appliedStamp, bannerOf, dayOf, RELEASE_UPDATE, SQLPATCH_LOGS, timeOf, type PatchingHost, type PatchingRun } from './HomeInventory';
import help from './patchingHelp19c.json';

const FLAGS: ReadonlySet<string> = new Set(['-verbose', '-prereq', '-version', '-help']);
const LOG_PROCESS_BASE = 9000;
const PROCESS_SPAN = 20000;

function connectFailure(database: OracleDatabase, caller: OsSecurityContext, environment: EnvironmentLookup): readonly string[] | null {
  const named = localInstanceNamedBy(environment);
  if (named.kind === 'refused') return [named.error];
  if (!caller.isDbaGroup) return [ORACLE_ERRORS.ORA_01017];
  return named.kind === 'idle' || database.instance.state === 'SHUTDOWN' ? INSTANCE_DOWN_LINES : null;
}

function unusable(database: OracleDatabase): string | null {
  const { instance } = database;
  if (!instance.isOpen) return `Database is ${instance.state === 'MOUNT' ? 'MOUNTED' : 'STARTED'} but not OPEN.  Please open the database before invoking datapatch.\n\n`;
  return instance.openReadOnly ? 'The database or instance is in read only mode\n' : null;
}

export function runDatapatchOn(host: PatchingHost, args: readonly string[], database: OracleDatabase, caller: OsSecurityContext, environment: EnvironmentLookup): PatchingRun {
  const at = host.now();
  const heading = `SQL Patching tool version ${RELEASE_UPDATE.version} Production on ${bannerOf(at)}\nCopyright (c) 2012, 2019, Oracle.  All rights reserved.\n\n`;
  const complete = `SQL Patching tool complete on ${bannerOf(at)}\n`;
  const unknown = args.find((option) => !FLAGS.has(option));
  if (unknown !== undefined || args.includes('-help')) {
    const refusal = unknown === undefined ? '' : `Unknown option: ${unknown.replace(/^-+/, '').toLowerCase()}\n`;
    return { output: `${refusal}${heading}\n${help.datapatch}\n${complete}`, exitCode: 0 };
  }
  if (args.includes('-version')) return { output: `${heading}Build label: ${RELEASE_UPDATE.buildLabel}\n${complete}`, exitCode: 0 };

  const process = LOG_PROCESS_BASE + Math.floor(at.getTime() / 1000) % PROCESS_SPAN;
  const directory = `${SQLPATCH_LOGS}/sqlpatch_${process}_${dayOf(at, '_')}_${timeOf(at, '_')}`;
  const log = `${directory}/sqlpatch_invocation.log`;
  const introduction = `${heading}Log file for this invocation: ${log}\n\nConnecting to database...`;
  const finished = (output: string, exitCode: number): PatchingRun => {
    const stamp = `[${dayOf(at, '-')} ${timeOf(at, ':')}] `;
    host.append(log, output.replace(/^(?=.)/gm, stamp));
    host.append(`${SQLPATCH_LOGS}/sqlpatch_history.txt`, `sqlpatch invocation with log directory ${directory}\n`);
    return { output, exitCode };
  };
  const refused = (reached: string, reason: string): PatchingRun => finished(`${introduction}${reached}Error: prereq checks failed!\n${reason}\n`
    + `Please refer to MOS Note 1609718.1 and/or the invocation log\n${log}\nfor information on how to resolve the above errors.\n\n${complete}`, 1);
  const failure = connectFailure(database, caller, environment);
  if (failure !== null) return refused('\n', `Database connect failed with: ${failure.join('\n')} (DBD ERROR: OCISessionBegin)\n`);
  const reason = unusable(database);
  if (reason !== null) return refused('OK\nGathering database info...', reason);

  const applied = appliedStamp(database.instance.createdAt);
  const update = `${RELEASE_UPDATE.version} Release_Update ${RELEASE_UPDATE.build}`;
  return finished(`${introduction}OK\nGathering database info...done\n${args.includes('-prereq') ? '' : 'Bootstrapping registry and package to current versions...done\n'}`
    + 'Determining current state...done\n\nCurrent state of interim SQL patches:\n  No interim patches found\n\nCurrent state of release update SQL patches:\n'
    + `  Binary registry:\n    ${update}: Installed\n  SQL registry:\n    Applied ${update} successfully on ${applied}\n\n`
    + 'Adding patches to installation queue and performing prereq checks...done\nInstallation queue:\n  No interim patches need to be rolled back\n'
    + `  No release update patches need to be installed\n  No interim patches need to be applied\n\n${complete}`, 0);
}
