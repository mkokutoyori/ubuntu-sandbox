/**
 * DBMS_OUTPUT lines and dynamic statements ending with a semicolon, measured on Oracle 19.9.1 (`sqlplus -s`, US7ASCII client): the fixture
 * holds the scripts and the answers of the real server. Before the fix SQL*Plus cut each line of a multi-line PUT_LINE on its own where 19c
 * cuts the whole value and only then ends a line at each line break, EXECUTE IMMEDIATE 'select 1 from dual;' ran where 19c refuses it,
 * and a syntax error of dynamic SQL always read ORA-00900. A multi-byte client with TAB ON prints the final line breaks twice.
 *
 * Discrimination: with the sources of the previous commit the four captures fail; GET_DDL in a PL/SQL expression passes either way
 * (non-regression of the package moved to `metadata/MetadataApi`).
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import captures from './_server-output-and-dynamic-sql-19c.json';

const expandTabs = (line: string): string => {
  let shown = '';
  for (const character of line) shown += character === '\t' ? ' '.repeat(8 - (shown.length % 8)) : character;
  return shown;
};

async function runScript(script: string, client = 'US7ASCII'): Promise<string[]> {
  const server = new LinuxServer('linux-server', 'SRV-DB', 0, 0);
  server.powerOn();
  const output = await server.executeCommand(`NLS_LANG=AMERICAN_AMERICA.${client} sqlplus -s / as sysdba <<'Q'\n${script}Q\n`);
  return output.replace(/\n+$/, '').split('\n').map(expandTabs);
}

const DDL_IN_PLSQL = `set serveroutput on feedback off linesize 200
create sequence sq;
declare d clob; begin d := dbms_metadata.get_ddl('SEQUENCE','SQ'); dbms_output.put_line(length(d)); end;
/
begin dbms_output.put_line(dbms_metadata.get_ddl('TABLE','NOPE')); exception when others then dbms_output.put_line(sqlerrm); end;
/
`;

describe('SQL*Plus and PL/SQL on Oracle 19c', () => {
  for (const [name, { script, expected, client }] of Object.entries(captures)) {
    it(name, async () => {
      expect(await runScript(script, client)).toEqual(expected);
    });
  }

  it('GET_DDL called in a PL/SQL expression answers the text or the error of the package', async () => {
    const [length, ...refusal] = await runScript(DDL_IN_PLSQL);
    expect(Number(length)).toBeGreaterThan(150);
    expect(refusal[0]).toBe('ORA-31603: object "NOPE" of type TABLE not found in schema "SYS"');
  });
});
