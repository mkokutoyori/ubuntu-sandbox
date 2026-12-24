/**
 * RMAN maintenance statements (LIST, CROSSCHECK, CHANGE, DELETE, EXPIRED, BACKUPPIECE, COPY, DEVICE TYPE), the tape configuration and
 * CONFIGURE RMAN OUTPUT, captured on a real Oracle 19.3 with the scripts p99 to p112 of the campaign. The scripts and the untouched answers are in
 * rman-maintenance-19c-corpus.json; the whole script runs, and each statement is compared with its own answer. Statements that run without being
 * compared: syntax errors whose expected-word tables still come from release 23, answers that depend on the archived logs of the machine, the order of
 * the pieces of BACKUPPIECE TAG (it follows no rule on 19.3) and SBT_LIBRARY=oracle.disksbt, the test tape library, which is not simulated.
 * Normalized on both sides: keys, stamps, SID, DBID, times, sizes, piece suffixes, data file names and the lists of expected words.
 *
 * Discrimination: 294 of the 369 cases fail before the change; within one script an extra or missing prompt also shifts the answers after it.
 * The 75 others pass either way. Witnesses, proving the lab: the CONFIGURE statements on DISK, "backup datafile 4 tag nn", the duplexed backup, "host",
 * "catalog". Non-regression: CROSSCHECK and DELETE of a tag that exists, "list expired copy", SHOW CHANNEL when nothing is stored, the SBT device
 * type already stored apart from DISK, and the two incomplete CONFIGURE RMAN statements, whose expected words are the same in release 23.
 */

import { beforeAll, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import labs from './rman-maintenance-19c-corpus.json';

const NORMALIZED: ReadonlyArray<readonly [RegExp, string]> = [
  [/_[a-z0-9]{8}_(\d+_\d+)/g, '_PIECE_$1'], [/expecting one of: ".*/, 'expecting one of'], [/\d\d\/\d\d\/\d{4} [\d:]+/g, 'TIME'], [/\d\d-[A-Z]{3}-\d\d/g, 'DAY'],
  [/\d+\.\d+[MGK]/g, 'SIZE'], [/\d\d:\d\d:\d\d/g, 'ELAPSED'], [/(RECID|STAMP|SID|DBID|[Kk]ey: ?)=?\d+/g, '$1=N'], [/^ *\d+ +/, 'N '], [/^N +\d+ /, 'N N '],
  [/ \d{3,} /g, ' N '], [/(backup set )\d+/g, '$1N'], [/\S*\/(?:undotbs|users)01\.dbf/g, 'DATAFILE'], [/\S*\/snapcf_ORCL\.f/g, 'SNAPSHOT'], [/\s+/g, ' '],
];

function comparable(lines: readonly string[]): string[] {
  const normalized = lines.map(line => NORMALIZED.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), line).trimEnd());
  while (normalized.at(-1) === '') normalized.pop();
  return normalized;
}

function answersOf(output: string): string[][] {
  return [...output.replaceAll('\t', '        ').matchAll(/Recovery Manager: Release[^\n]*\n([\s\S]*?Recovery Manager complete\.)/g)]
    .flatMap(([, session]) => session.split('\nRMAN> ').slice(1, -1).map(answer => answer.split('\n')));
}

describe.each(labs.map(scripts => ({ scripts, title: scripts.map(({ name }) => name).join(', ') })))('RMAN maintenance as captured on Oracle 19.3, script $title', ({ scripts }) => {
  const answers = new Map<string, string[][]>();

  beforeAll(async () => {
    resetAllOracleInstances();
    __setSuperuserIsOsdba(true);
    const server = new LinuxServer('linux-server', 'srv', 0, 0);
    await server.executeCommand("rman target / <<'E'\nconfigure device type disk parallelism 2;\nconfigure controlfile autobackup on;\nconfigure backup optimization off;\nconfigure controlfile autobackup format for device type disk to '/opt/oracle/bk/%F';\nconfigure archivelog deletion policy to none;\nE");
    await server.executeCommand("sqlplus -s / as sysdba <<'E'\nshutdown immediate\nstartup mount\nalter database archivelog;\nalter database open;\nalter system switch logfile;\nE");
    for (const { name, script } of scripts) {
      await server.executeCommand(`cat > /tmp/${name}.sh <<'ZZEND'\n${script}\nZZEND`);
      answers.set(name, answersOf(String(await server.executeCommand(`bash /tmp/${name}.sh 2>&1`))));
    }
  }, 60_000);

  it.each(scripts.flatMap(({ name, statements }) => statements.map(({ position, statement, output }) => ({ name, position, statement, output }))))('$name $position $statement', ({ name, position, output }) => {
    expect(comparable(answers.get(name)?.[position] ?? [])).toEqual(comparable(output));
  });
});
