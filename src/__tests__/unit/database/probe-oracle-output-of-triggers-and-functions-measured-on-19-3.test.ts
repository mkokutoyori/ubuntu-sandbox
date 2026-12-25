/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-output-of-triggers-and-functions holds what was typed at SQL*Plus and what the real server answered: the DBMS_OUTPUT lines of a trigger and of a
 * function called from SQL (before the feedback of a change, after the rows of a query, before or after the error), a PUT without end of line, the statement triggers of MERGE, a value checked before the row
 * trigger, the commit every CREATE, ALTER and DROP of a stored unit makes, a DETERMINISTIC function called once per statement for the same argument, and the refusals of a column DEFAULT (ORA-04044, ORA-02262, ORA-00976, ORA-22818).
 *
 * Discriminated in a worktree at HEAD: 6 of 7 cases fail before. The one that passes either way is the WITNESS (DBMS_OUTPUT of an anonymous block and of the procedure it calls).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-output-of-triggers-and-functions');

let server: LinuxServer;

const sqlplus = async (script: string): Promise<string[]> =>
  String(await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\n${script}\nEOF`)).split('\n');
const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');
const comparable = (lines: readonly string[]): string[] => lines.map(line => line.replace(/\s+/g, ' ').trim()).filter(line => line !== '' && !/^-[- ]*$/.test(line));

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('the statements answered by the real 19.3', () => {
  it.each(['triggers', 'functions-in-queries', 'functions-in-changes', 'statement-triggers-and-commits', 'deterministic-functions', 'column-defaults'])('%s.sql gets the same lines', async name => {
    expect(comparable(await sqlplus(`set pages 100 lines 160\n${captured(`${name}.sql`)}`))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });
});

describe('what stays accepted', () => {
  it('WITNESS: a block and the procedure it calls print in order', async () => {
    const lines = await sqlplus([
      'set serveroutput on feedback off', "create procedure zw is begin dbms_output.put_line('in'); end;", '/',
      "begin dbms_output.put_line('before'); zw; dbms_output.put_line('after'); end;", '/', 'drop procedure zw;',
    ].join('\n'));
    expect(comparable(lines)).toEqual(['before', 'in', 'after']);
  });
});
