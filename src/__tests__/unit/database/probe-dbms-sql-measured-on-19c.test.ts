/**
 * DBMS_SQL, DBMS_SQL.RETURN_RESULT and ROWID literals compared with Oracle 19.9: _dbms-sql-19c.json
 * holds the SQL*Plus scripts and what the real server printed. Each section of a script (its PROMPT
 * lines) is one case. Before the change the package did not exist: 43 of the 48 cases fail; the opening
 * section of the first script (its setup) passes either way, as do the four
 * cases named "WITNESS", which prove the lab itself.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import captures from './_dbms-sql-19c.json';

const expand = (text: string): string => text.split('\n').map(line => {
  let out = '';
  for (const char of line) out += char === '\t' ? ' '.repeat(8 - (out.length % 8)) : char;
  return out;
}).join('\n').trimEnd();

function sectionsOf(text: string, titles: readonly string[]): Map<string, string> {
  const sections = new Map<string, string>();
  let title = '(opening)';
  let lines: string[] = [];
  let next = 0;
  for (const line of text.split('\n')) {
    if (line === titles[next]) { sections.set(title, lines.join('\n').trimEnd()); title = `${next + 1} ${line}`; lines = []; next++; } else lines.push(line);
  }
  return sections.set(title, lines.join('\n').trimEnd());
}

const titlesOf = (script: string): string[] => [...script.matchAll(/^prompt (.*)$/gm)].map(found => found[1]);

async function run(script: string): Promise<string> {
  const server = new LinuxServer('linux-server', 'SRV-ORA', 0, 0);
  server.powerOn();
  await server.executeCommand('lsnrctl status');
  return expand(await server.executeCommand(script));
}

for (const [name, { script, output }] of Object.entries(captures)) {
  describe(name, () => {
    const titles = titlesOf(script);
    const expected = sectionsOf(output, titles);
    let actual = new Map<string, string>();
    beforeAll(async () => { actual = sectionsOf(await run(script), titles); }, 120_000);
    it('WITNESS: the capture holds every section', () => { expect(expected.size).toBe(titles.length + 1); });
    it.each([...expected.keys()])('%s', title => { expect(actual.get(title)).toBe(expected.get(title)); });
  });
}

describe('ROWID and VSIZE', () => {
  const sql = (statements: string): Promise<string> => run(`sqlplus -s / as sysdba <<'Q'\nset feedback off heading off pagesize 0\n${statements}\nQ`);

  it('refuses a ROWID of another table where the statement names the table', async () => {
    const out = await sql("create table zr(a number);\nselect * from zr where rowid='AAAAAAAAAAAAAAAAAA';");
    expect(out).toContain("select * from zr where rowid='AAAAAAAAAAAAAAAAAA'\n              *\nERROR at line 1:\nORA-01410: invalid ROWID");
  });

  it('refuses a text that is not a ROWID where it is written', async () => {
    const out = await sql("create table zr(a number);\nselect * from zr where rowid='zork';");
    expect(out).toContain("select * from zr where rowid='zork'\n                             *\nERROR at line 1:\nORA-01410: invalid ROWID");
  });

  it('WITNESS: finds the row of its own ROWID', async () => {
    const out = await sql("create table zr(a number);\ninsert into zr values (7);\ndeclare r varchar2(18); n number; begin select rowid into r from zr; execute immediate 'select a from zr where rowid=''' || r || '''' into n; dbms_output.put_line(n); end;\n/\nset serveroutput on\n/");
    expect(out.trim()).toBe('7');
  });

  it('counts the stored bytes of a number', async () => {
    const out = await sql("select vsize(100)||' '||vsize(0)||' '||vsize(-5)||' '||vsize(12345)||' '||vsize(1) from dual;");
    expect(out.trim()).toBe('2 1 3 4 2');
  });
});
