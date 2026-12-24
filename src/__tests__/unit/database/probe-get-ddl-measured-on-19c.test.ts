/**
 * Probe: DBMS_METADATA prints the DDL of a dictionary object character by character as 19c does,
 * trailing spaces included, and every option it prints is one the dictionary holds.
 *
 * Measured on Oracle 19.9.1 through sqlplus -s. `_get-ddl-19c.json` carries the two scripts typed on that
 * database and the text of each object it answered (`~` marks the end of a line in the capture and is removed),
 * tabs being widened to spaces, and the ORACLE_SID of the measured machine being the one of the simulated machine;
 * the numbers of the system-named subpartitions are replaced by `n`.
 * Discriminated with `git stash push -- src/database src/terminal`: 107 of the 114 cases fail. The 7 WITNESS table options pass either way.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { getOracleDatabase } from '@/terminal/commands/database';
import { ORACLE_CONFIG } from '@/database/oracle/OracleConfig';
import capture from './_get-ddl-19c.json';

type Lab = keyof typeof capture;

const expanded = (text: string): string => text.split('\n').map((line) => line.split('\t').reduce((before, after) => before.padEnd((Math.floor(before.length / 8) + 1) * 8) + after)).join('\n');

function sectionsOf(output: string): Map<string, string> {
  const sections = new Map<string, string[]>();
  let current: string[] | null = null;
  for (const line of expanded(output).split('\n')) {
    const title = /^## ([A-Z0-9].*?)~?$/.exec(line)?.[1];
    if (title !== undefined) { current = []; sections.set(title, current); } else if (/^(?:ERROR|SP2)/.test(line)) current = null;
    else if (line.endsWith('~')) current?.push(line.slice(0, -1));
  }
  return new Map([...sections].map(([title, lines]) => [title, lines.join('\n').replace(/SYS_SUBP\d+/g, 'SYS_SUBPn')]));
}

const answered = new Map<Lab, Promise<Map<string, string>>>();

function answersOf(lab: Lab): Promise<Map<string, string>> {
  const known = answered.get(lab);
  if (known !== undefined) return known;
  const server = new LinuxServer('linux-server', 'srv-oracle', 0, 0);
  getOracleDatabase(server.id);
  server.writeTextFile('/tmp/capture.sh', capture[lab].script.replace('ORACLE_SID=ORCLCDB', `ORACLE_SID=${ORACLE_CONFIG.SID}`));
  const running = server.executeCommand('bash /tmp/capture.sh').then(sectionsOf);
  answered.set(lab, running);
  return running;
}

async function typed(...lines: string[]): Promise<string[]> {
  const server = new LinuxServer('linux-server', 'srv-oracle', 0, 0);
  getOracleDatabase(server.id);
  server.writeTextFile('/tmp/typed.sql', `create user zzq identified by "Zz_12345" quota unlimited on users;\ngrant create session, create table to zzq;\nconn zzq/"Zz_12345"\nset pages 0 feedback off lines 200\n${lines.join('\n')}\n`);
  const output = await server.executeCommand('sqlplus -s / as sysdba < /tmp/typed.sql');
  return output.split('\n').map((line) => line.trimEnd()).filter((line) => line !== '' && !/succeeded|created/.test(line));
}

describe('DBMS_METADATA answers the text of 19c', () => {
  it.each((Object.keys(capture) as Lab[]).flatMap((lab) => Object.entries(capture[lab].ddl).map(([title, ddl]) => [lab, title, ddl] as const)))('%s: %s', async (lab, title, ddl) => {
    expect((await answersOf(lab)).get(title)).toBe(ddl);
  });
});

describe('what CREATE TABLE accepts and what the dictionary keeps of it', () => {
  it.each([
    ['zorglub', 'zorglub', 'ORA-00922: missing or invalid option'],
    ['tablespace users zorglub', 'zorglub', 'ORA-00922: missing or invalid option'],
    ['row movement enable', 'movement', 'ORA-00922: missing or invalid option'],
    ['on commit delete rows', 'on commit', 'ORA-00922: missing or invalid option'],
    ['column store compress for query high', 'create', 'ORA-64307:  Exadata Hybrid Columnar Compression is not supported for tablespaces on this storage type'],
  ])('%s is refused', async (option, blamed, message) => {
    const statement = `create table a1 (x number) ${option}`;
    expect(await typed(`${statement};`)).toEqual([statement, `${' '.repeat(statement.indexOf(blamed))}*`, 'ERROR at line 1:', message]);
  });

  it.each(['inmemory', 'result_cache (mode force)', 'row store', 'organization heap', 'rowdependencies', 'no inmemory', 'read only'])('WITNESS: %s is accepted', async (option) => {
    expect(await typed(`create table a1 (x number) ${option};`)).toEqual([]);
  });

  it('the index of a key follows its state: none when disabled, NONUNIQUE when deferrable', async () => {
    const indexes = "select table_name, uniqueness from user_indexes where table_name='C5' order by 2;";
    const lines = await typed(
      'create table c5 (x number primary key disable, y number, constraint c5u unique (y) deferrable);', indexes, 'prompt enabled', 'alter table c5 enable primary key;', indexes,
      'prompt disabled', 'alter table c5 disable primary key;', 'alter table c5 disable constraint c5u;', indexes,
    );
    expect(lines.filter((line) => !/altered/.test(line)).map((line) => line.replace(/^C5\s+/, ''))).toEqual(['NONUNIQUE', 'enabled', 'NONUNIQUE', 'UNIQUE', 'disabled', 'NONUNIQUE']);
  });

  it('two keys on the same columns, two identical foreign keys, two identity columns', async () => {
    const errorOf = async (statement: string): Promise<string[]> => (await typed(`${statement};`)).slice(-3).filter((line) => line !== 'ERROR at line 1:');
    const keys = 'create table d2 (a number, b number, constraint d2p primary key (a), constraint d2u unique (a))';
    expect((await errorOf(keys)).slice(-1)).toEqual(['ORA-02261: such unique or primary key already exists in the table']);
    const references = 'create table n2 (a number, constraint f foreign key (a) references zzq.n1 (a), constraint g foreign key (a) references zzq.n1 (a))';
    expect((await typed('create table n1 (a number primary key);', `${references};`)).slice(1)).toEqual([`${' '.repeat(references.lastIndexOf('foreign'))}*`, 'ERROR at line 1:', 'ORA-02274: duplicate referential constraint specifications']);
    const identities = 'create table i4 (a number generated always as identity, b number generated always as identity)';
    expect(await errorOf(identities)).toEqual([`${' '.repeat(identities.length - 1)}*`, 'ORA-30669: table can have only one identity column']);
  });

  it('INTEGER, DEC and DOUBLE PRECISION are NUMBER(*,0), NUMBER(p,0) and FLOAT(126)', async () => {
    const lines = await typed('create table ty (a integer, b dec(5), c numeric, d double precision, e real);', "select data_type||' '||nvl(to_char(data_precision),'-')||' '||nvl(to_char(data_scale),'-') from user_tab_columns where table_name='TY' order by column_id;");
    expect(lines).toEqual(['NUMBER - 0', 'NUMBER 5 0', 'NUMBER - 0', 'FLOAT 126 -', 'FLOAT 63 -']);
  });
});
