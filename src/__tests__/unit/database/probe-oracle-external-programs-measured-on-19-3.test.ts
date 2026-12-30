/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-external-programs holds what was typed at SQL*Plus and what the real server answered.
 * PREPROCESSOR runs a program of the server as oracle, in $ORACLE_HOME/dbs with an empty PATH, and its output is the data file; what it writes on its error output stops the query,
 * its exit status does not. CHARACTERSET converts the file. ORACLE_BIGDATA reads text and CSV files, ORACLE_HIVE and ORACLE_HDFS ask for a Hadoop configuration.
 * Masked: the time and the process number of a log file.
 *
 * Discriminated in a worktree at the previous commit: 8 of 9 cases fail before. Passes either way: the WITNESS (the same kind of file read without a program).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-external-programs');

let server: LinuxServer;

const sqlplus = async (script: string): Promise<string[]> =>
  String(await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\nset pages 100 lines 160\n${script}\nEOF`)).split('\n');
const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');
const comparable = (lines: readonly string[]): string[] => lines
  .map(line => line.replace(/\s+/g, ' ').replace(/(opened at )\d\d\/\d\d\/\d\d /, '$1D ').replace(/_\d+\.(log|bad)\b/, '_n.$1').trim())
  .filter(line => line !== '' && !/^-[- ]*$/.test(line));

const PROGRAM_TABLE = [
  'set define off', "create directory zd as '/tmp/xtq';",
  "create table zx (nom varchar2(60)) organization external (type oracle_loader default directory zd access parameters (records delimited by newline nologfile nobadfile preprocessor zd:'p.sh' fields terminated by '|') location ('a.csv')) reject limit 0;",
  'select * from zx;',
].join('\n');

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('External tables: programs, character sets and big data drivers', () => {
  it.each([
    'preprocessor', 'preprocessor-program-file', 'preprocessor-errors-and-bad-file', 'names-after-a-keyword', 'character-set-and-hadoop', 'big-data-text-files', 'big-data-parameters',
  ])('%s.sql gets the lines of the real 19.3', async (name) => {
    expect(comparable(await sqlplus(captured(`${name}.sql`)))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });

  it('the program runs as oracle: a file only root may read stays out of its reach', async () => {
    await server.executeCommand("mkdir -p /tmp/xtq && printf 'x\\n' > /tmp/xtq/a.csv && echo secret > /tmp/xtq/root.txt && chmod 600 /tmp/xtq/root.txt && printf '#!/bin/sh\\n/bin/cat /tmp/xtq/root.txt\\n' > /tmp/xtq/p.sh && chmod 755 /tmp/xtq/p.sh");
    const lines = comparable(await sqlplus(PROGRAM_TABLE));
    expect(lines.slice(-2)).toEqual([expect.stringMatching(/^KUP-04095: preprocessor command \/tmp\/xtq\/p\.sh encountered error ".*root\.txt: Permission denied$/), '"']);
  });

  it('WITNESS: the same kind of file is read without a program', async () => {
    await server.executeCommand("mkdir -p /tmp/xtq && printf 'lu\\n' > /tmp/xtq/a.csv");
    expect(comparable(await sqlplus(PROGRAM_TABLE.replace("preprocessor zd:'p.sh'", '')))).toEqual(['Directory created.', 'Table created.', 'NOM', 'lu']);
  });
});
