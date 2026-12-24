/**
 * DATE, TIMESTAMP and INTERVAL values of PL/SQL compared with Oracle 19.9: _plsql-date-values-19c.json
 * holds the SQL*Plus scripts and what the real server printed.
 *
 * Before the change a PL/SQL date was a text of the cell store: 7 of the 8 cases fail. The one named WITNESS
 * passes either way and proves the lab itself.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import captures from './_plsql-date-values-19c.json';

const expand = (text: string): string => text.split('\n').map(line => {
  let out = '';
  for (const char of line) out += char === '\t' ? ' '.repeat(8 - (out.length % 8)) : char;
  return out;
}).join('\n').trimEnd();

async function run(script: string): Promise<string> {
  const server = new LinuxServer('linux-server', 'SRV-ORA', 0, 0);
  server.powerOn();
  await server.executeCommand('lsnrctl status');
  return expand(await server.executeCommand(script));
}

for (const [name, { script, output }] of Object.entries(captures)) {
  describe(name, () => {
    const expected = expand(output).split('\n');
    let actual: string[] = [];
    beforeAll(async () => { actual = (await run(script)).split('\n'); }, 120_000);
    it('prints the lines of the real server', () => { expect(actual).toEqual(expected); });
  });
}

describe('one behaviour at a time', () => {
  const block = async (source: string): Promise<string> => (await run(`sqlplus -s / as sysdba <<'Q'\nset serveroutput on feedback off\n${source}\n/\nQ`)).trim();

  it('prints a DATE with NLS_DATE_FORMAT', async () => {
    expect(await block("declare d date := date '2026-01-02'; begin dbms_output.put_line(d); end;")).toBe('02-JAN-26');
  });
  it('adds days and subtracts dates', async () => {
    expect(await block("declare d date := date '2026-01-02'; begin dbms_output.put_line(d + 1 || ' ' || (d - date '2026-01-01')); end;")).toBe('03-JAN-26 1');
  });
  it('compares a date variable in static SQL', async () => {
    expect(await block("declare d date := date '2026-01-02'; n number; begin select count(*) into n from dual where date '2026-01-02' = d; dbms_output.put_line(n); end;")).toBe('1');
  });
  it('refuses a text that is not in the session format', async () => {
    expect(await block("declare d date; begin d := '2026-01-02'; end;")).toContain('ORA-01861: literal does not match format string');
  });
  it('writes a fraction without its zero', async () => {
    expect(await block('begin dbms_output.put_line(0.5); end;')).toBe('.5');
  });
  it('WITNESS: prints a text and a whole number', async () => {
    expect(await block("begin dbms_output.put_line('x' || 12); end;")).toBe('x12');
  });
});
