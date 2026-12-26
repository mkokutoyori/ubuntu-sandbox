/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-external-binary-fields holds what was typed at SQL*Plus and what the real server answered.
 * ORACLE_LOADER reads INTEGER, UNSIGNED INTEGER, FLOAT, DOUBLE, DECIMAL, ZONED, RAW, ORACLE_DATE, ORACLE_NUMBER [COUNTED] and the VARCHAR, VARCHARC, VARRAW, VARRAWC fields by their bytes,
 * in the byte order of DATA IS ... ENDIAN; the log names each type; STARTOF cuts a character field; a length written on a CHAR field decides over the end of its POSITION.
 *
 * Discriminated in a worktree at the previous commit: 7 of 8 cases fail before. Passes either way: the WITNESS (a character field of the same kind of file).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-external-binary-fields');

let server: LinuxServer;

const sqlplus = async (script: string): Promise<string[]> =>
  String(await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\nset pages 100 lines 160\n${script}\nEOF`)).split('\n');
const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');
const comparable = (lines: readonly string[]): string[] => lines
  .map(line => line.replace(/\s+/g, ' ').trim())
  .filter(line => line !== '' && !/^-[- ]*$/.test(line));
const tableOf = (fields: string): string => [
  'set define off', "create directory zd as '/tmp/bfw';",
  `create table zw (a varchar2(10)) organization external (type oracle_loader default directory zd access parameters (records fixed 4 nologfile nobadfile ${fields}) location ('a.dat')) reject limit 0;`,
  'select a from zw;',
].join('\n');

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('External tables: binary fields, counted fields and STARTOF', () => {
  it.each([
    'binary-and-counted-types', 'oracle-numbers-dates-and-positions', 'raw-fields-startof-and-syntax', 'counted-oracle-numbers', 'declared-length-and-position',
  ])('%s.sql gets the lines of the real 19.3', async (name) => {
    expect(comparable(await sqlplus(captured(`${name}.sql`)))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });

  it('the byte order of the file decides the number read', async () => {
    await server.executeCommand("mkdir -p /tmp/bfw && printf '\\000\\000\\001\\002' > /tmp/bfw/a.dat");
    expect(comparable(await sqlplus(tableOf('data is big endian fields (a integer(4))'))).at(-1)).toBe('258');
  });

  it('a binary float too small for a NUMBER is stored as 0, one too large is refused', async () => {
    const lines = comparable(await sqlplus("create table zw (a number);\ninsert into zw values (to_binary_double('4e-314'));\ninsert into zw values (to_binary_double('4e200'));\nselect a from zw;"));
    expect(lines).toContain('ORA-01426: numeric overflow');
    expect(lines.at(-1)).toBe('0');
  });

  it('WITNESS: a character field of the same kind of file', async () => {
    await server.executeCommand("mkdir -p /tmp/bfw && printf 'abcd' > /tmp/bfw/a.dat");
    expect(comparable(await sqlplus(tableOf('fields (a char(4))'))).at(-1)).toBe('abcd');
  });
});
