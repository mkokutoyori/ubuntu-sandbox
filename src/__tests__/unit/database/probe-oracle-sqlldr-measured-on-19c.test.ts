/**
 * SQL*Loader measured on Oracle Database 19c 19.9 (docker, throwaway instance): screen, log file, exit statuses, prompts, control file errors, expressions, sequences, direct path and the
 * cursors it leaves in V$SQL. The texts below are the captures, the banner aside (release 19.3 here). Before: connections were opened by calling the database object of the machine (so `@service` never
 * crossed Oracle Net and AS SYSDBA was refused), the log had an invented layout, SQL strings, DEFAULTIF, several INFILE, RECNUM, SEQUENCE and EXPRESSION were ignored or refused, a direct path load
 * fired triggers and kept every constraint enabled. Discrimination (this file against the sources of the parent commit): 38 of 39 cases fail. The one that passes either way is the witness, `loads a delimited file`.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { Cable } from '@/network/hardware/Cable';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import { SubnetMask, IPAddress } from '@/network/core/types';

let server: LinuxServer;

const run = async (command: string, on = server) => {
  const text = await on.executeCommand(`${command}; echo "rc=$?"`);
  return { text: text.replace(/rc=\d+\s*$/, ''), rc: Number(/rc=(\d+)\s*$/.exec(text)?.[1]) };
};
const put = (path: string, ...lines: string[]) => server.writeFileFromEditor(path, lines.map(line => `${line}\n`).join(''));
const read = (path: string) => server.readFileForEditor(path) ?? '';
const as = (logon: string, text: string) => server.executeCommand(`sqlplus -s ${logon} <<'E'\nset feed off head off lines 300 pages 0\n${text}\nE`);
const cells = async (text: string, logon = 'zzc/zzc') => (await as(logon, text)).split('\n').map(line => line.trim().replace(/\s+/g, ' ')).filter(Boolean);
const withoutBanner = (text: string) => text.replace(/^\n?SQL\*Loader: Release .*\nVersion .*\n\nCopyright .*\n\n/m, '');
const load = async (args: string, on = server) => {
  const { text, rc } = await run(`cd /tmp/w; sqlldr ${args}`, on);
  return { text, rc, screen: withoutBanner(text) };
};
const tail = (path: string) => withoutBanner(read(path)).replace(/\n\nRun began[\s\S]*$/, '');
const tableOnward = (path: string) => tail(path).replace(/^[\s\S]*?\n(?=Table )/, '');
const HEADING = ['   Column Name                  Position   Len  Term Encl Datatype', '------------------------------ ---------- ----- ---- ---- ---------------------'];
const counts = (table: string, loaded: number, rejected: number, unselected = 0, allNull = 0) => {
  const row = (count: number, text: string) => `  ${count} Row${count === 1 ? '' : 's'} ${text}`;
  return [`Table ${table}:`, row(loaded, 'successfully loaded.'), row(rejected, 'not loaded due to data errors.'),
    row(unselected, 'not loaded because all WHEN clauses were failed.'), row(allNull, 'not loaded because all fields were null.')];
};
const totals = (skipped: number, seen: number, rejected: number, discarded: number) => [
  `Total logical records skipped:          ${skipped}`, `Total logical records read:             ${seen}`,
  `Total logical records rejected:         ${rejected}`, `Total logical records discarded:        ${discarded}`,
];
const CHECK = (log: string) => ['Check the log file:', `  ${log}`, 'for more information about the load.', ''];

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'ORA');
  await as('/ as sysdba', 'create user zzc identified by zzc default tablespace users;\ngrant connect, resource, create view, unlimited tablespace to zzc;');
  await as('zzc/zzc', 'create table zzla(a number, b varchar2(20), d date, c char(3), t timestamp);\ncreate table zzlb(a number constraint zzlb_k primary key, b varchar2(20));');
  await server.executeCommand('mkdir -p /tmp/w');
});

describe('sqlldr, the conventional path', () => {
  it('loads a delimited file (witness)', async () => {
    put('/tmp/w/t.ctl', "load data infile * append into table zzlb fields terminated by ',' (a, b)", 'begindata', '1,x', '2,y');
    expect((await load('userid=zzc/zzc control=t.ctl')).rc).toBe(0);
    expect(await cells('select a, b from zzlb order by a;')).toEqual(['1 x', '2 y']);
  });

  it('shows the screen and writes the log of the real one, ROWS and ERRORS included', async () => {
    put('/tmp/w/k.ctl', "load data infile * append into table zzlb fields terminated by ',' (a, b)", 'begindata', '1,a', '2,b', '3,c', '4,d', 'x,e', 'y,f', '7,g');
    const done = await load('userid=zzc/zzc control=k errors=1 rows=3');
    expect(done.rc).toBe(2);
    expect(done.text).toMatch(/^\nSQL\*Loader: Release 19\.0\.0\.0\.0 - Production on \w{3} \w{3} \d\d \d\d:\d\d:\d\d \d{4}\nVersion /);
    expect(done.screen.split('\n')).toEqual([
      'Path used:      Conventional', 'Commit point reached - logical record count 3', 'Commit point reached - logical record count 6', '',
      'Table ZZLB:', '  4 Rows successfully loaded.', '', ...CHECK('k.log'),
    ]);
    expect(tail('/tmp/w/k.log').split('\n')).toEqual([
      'Control File:   k.ctl', 'Data File:      k.ctl', '  Bad File:     k.bad', '  Discard File:  none specified', ' ', ' (Allow all discards)', '',
      'Number to load: ALL', 'Number to skip: 0', 'Errors allowed: 1', 'Bind array:     3 rows, maximum of 1048576 bytes', 'Continuation:    none specified', 'Path used:      Conventional', '',
      'Table ZZLB, loaded from every logical record.', 'Insert option in effect for this table: APPEND', '', ...HEADING,
      'A                                   FIRST     *   ,       CHARACTER            ', 'B                                    NEXT     *   ,       CHARACTER            ', '',
      'Record 5: Rejected - Error on table ZZLB, column A.', 'ORA-01722: invalid number', '', 'Record 6: Rejected - Error on table ZZLB, column A.', 'ORA-01722: invalid number', '', '',
      'MAXIMUM ERROR COUNT EXCEEDED - Above statistics reflect partial run.', '', ...counts('ZZLB', 4, 2), '', '',
      'Space allocated for bind array:                   1548 bytes(3 rows)', 'Read   buffer bytes: 1048576', '', ...totals(0, 6, 2, 0),
    ]);
    expect(read('/tmp/w/k.log')).toMatch(/\nRun began on .*\nRun ended on .*\n\nElapsed time was: {5}\d\d:\d\d:\d\d\.\d\d\nCPU time was: {9}\d\d:\d\d:\d\d\.\d\d\n$/);
    expect(read('/tmp/w/k.bad')).toBe('x,e\ny,f\n');
    expect((await run('stat -c %a /tmp/w/k.log')).text.trim()).toBe('644');
    expect(await cells('select a, b from zzlb order by a;')).toEqual(['1 a', '2 b', '3 c', '4 d']);
  });

  it('evaluates SQL strings, BOUNDFILLER, EXPRESSION, DATE masks and names the column of a conversion error', async () => {
    put('/tmp/w/e.ctl', 'load data infile * append into table zzla fields terminated by "," trailing nullcols',
      '(a ":a*2", b "upper(:b)||\'!\'", d date "DD/MM/YYYY", x boundfiller, c expression "substr(:x,1,3)", t "systimestamp")', 'begindata', '1,abc,02/01/2026,zzzz', '2,def,31/02/2026,zz', '3', ',,,', '');
    expect((await load('zzc/zzc e')).rc).toBe(2);
    expect(tableOnward('/tmp/w/e.log').split('\n').slice(0, 27)).toEqual([
      'Table ZZLA, loaded from every logical record.', 'Insert option in effect for this table: APPEND', 'TRAILING NULLCOLS option in effect', '', ...HEADING,
      'A                                   FIRST     *   ,       CHARACTER            ', '    SQL string for column : ":a*2"',
      'B                                    NEXT     *   ,       CHARACTER            ', '    SQL string for column : "upper(:b)||\'!\'"',
      'D                                    NEXT     *   ,       DATE DD/MM/YYYY      ', 'X                                    NEXT     *   ,       CHARACTER            ', '  (BOUNDFILLER FIELD)',
      'C                                                         EXPRESSION', '    SQL string for column : "substr(:x,1,3)"',
      'T                                    NEXT     *   ,       CHARACTER            ', '    SQL string for column : "systimestamp"', '',
      'Record 2: Rejected - Error on table ZZLA, column D.', 'ORA-01839: date not valid for month specified', '', '', ...counts('ZZLA', 4, 1),
    ]);
    expect(tail('/tmp/w/e.log')).toContain('Space allocated for bind array:                 322500 bytes(250 rows)');
    expect(await cells("select nvl(to_char(a),'-')||' '||b||' '||nvl(to_char(d,'YYYY-MM-DD'),'-')||' '||nvl(c,'-') from zzla order by a;")).toEqual(['2 ABC! 2026-01-02 zzz', '6 ! - -', '- ! - -', '- ! - -']);
  });

  it('loads two tables with RECNUM, SYSDATE, CONSTANT and SEQUENCE', async () => {
    put('/tmp/w/s.ctl', 'load data infile * append into table zzla fields terminated by whitespace trailing nullcols (b, a recnum, d sysdate, c constant abc)',
      'into table zzlb fields terminated by whitespace (b position(1), a sequence(max,5))', 'begindata', 'one', 'two', 'three');
    const done = await load('zzc/zzc s rows=2');
    expect(done.rc).toBe(0);
    expect(done.screen.split('\n').slice(1)).toEqual([
      'Commit point reached - logical record count 2', 'Commit point reached - logical record count 3', '', 'Table ZZLA:', '  3 Rows successfully loaded.', '', 'Table ZZLB:', '  3 Rows successfully loaded.', '',
      ...CHECK('s.log'),
    ]);
    expect(tableOnward('/tmp/w/s.log').split('\n')).toEqual([
      'Table ZZLA, loaded from every logical record.', 'Insert option in effect for this table: APPEND', 'TRAILING NULLCOLS option in effect', '', ...HEADING,
      'B                                   FIRST     *  WHT      CHARACTER            ', 'A                                                         RECNUM',
      'D                                                         SYSDATE', 'C                                                         CONSTANT', "    Value is 'abc'", '',
      'Table ZZLB, loaded from every logical record.', 'Insert option in effect for this table: APPEND', '', ...HEADING,
      'B                                       1     *  WHT      CHARACTER            ', 'A                                                         SEQUENCE (MAX, 5)', '', '',
      ...counts('ZZLA', 3, 0), '', '', ...counts('ZZLB', 3, 0), '', '', 'Space allocated for bind array:                   1132 bytes(2 rows)', 'Read   buffer bytes: 1048576', '', ...totals(0, 3, 0, 0),
    ]);
    expect(await cells('select a, b, c from zzla order by a;')).toEqual(['1 one abc', '2 two abc', '3 three abc']);
    expect(await cells('select a, b from zzlb order by a;')).toEqual(['5 one', '10 two', '15 three']);
  });

  it('reads fixed positions, NULLIF and DEFAULTIF', async () => {
    put('/tmp/w/p.ctl', 'load data infile * append into table zzla', "(a position(1:3) integer external, b position(5:8) char nullif b='none', d date \"YYYYMMDD\", c position(17:19) char defaultif c=blanks)",
      'begindata', '  1 abcd20260102xyz', '  2 none20260102   ');
    expect((await load('zzc/zzc p')).rc).toBe(0);
    expect(tableOnward('/tmp/w/p.log').split('\n').slice(3, 11)).toEqual([
      ...HEADING,
      'A                                     1:3     3           CHARACTER            ', 'B                                     5:8     4           CHARACTER            ',
      "    NULL if B = 0X6e6f6e65(character 'none')", 'D                                    NEXT     8           DATE YYYYMMDD        ',
      'C                                   17:19     3           CHARACTER            ', '    DEFAULT if C = BLANKS',
    ]);
    expect(tail('/tmp/w/p.log')).toContain('Space allocated for bind array:                   7000 bytes(250 rows)');
    expect(await cells("select a||'['||b||']['||c||']'||to_char(d,'DD') from zzla order by a;")).toEqual(['1[abcd][xyz]02', '2[][]02']);
  });

  it('reports the records the client cannot split before those the server refuses', async () => {
    put('/tmp/w/d.ctl', 'load data infile * append into table zzla fields terminated by "," (a integer external, b char(30), d date, t timestamp "YYYY-MM-DD HH24:MI:SS.FF")', 'begindata',
      '1,abc,02-JAN-26,2026-01-02 03:04:05.6', '2,abcdefghijklmnopqrstuvwxyzabcd,02-JAN-26,2026-01-02 03:04:05.6', '3,abcdefghijklmnopqrstuvwxyzabcdefgh,02-JAN-26,2026-01-02 03:04:05.6', '4,x,02-JAN-26,nope');
    expect((await load('zzc/zzc d')).rc).toBe(2);
    expect(tableOnward('/tmp/w/d.log').split('\n').slice(5, 18)).toEqual([
      'A                                   FIRST     *   ,       CHARACTER            ', 'B                                    NEXT    30   ,       CHARACTER            ',
      'D                                    NEXT     *   ,       DATE DD-MON-RR       ', 'T                                    NEXT     *   ,       DATETIME YYYY-MM-DD HH24:MI:SS.FF', '',
      'Record 3: Rejected - Error on table ZZLA, column B.', 'Field in data file exceeds maximum length', 'Record 2: Rejected - Error on table ZZLA, column B.',
      'ORA-12899: value too large for column "ZZC"."ZZLA"."B" (actual: 30, maximum: 20)', '', 'Record 4: Rejected - Error on table ZZLA, column T.',
      'ORA-01841: (full) year must be between -4713 and +9999, and not be 0', '',
    ]);
    expect(read('/tmp/w/d.bad').split('\n').map(line => line[0])).toEqual(['3', '2', '4', undefined]);
  });

  it('splits enclosed fields as the real one', async () => {
    put('/tmp/w/m.ctl', "load data infile * append into table zzla fields terminated by ',' enclosed by '\"' (a, b, c)", 'begindata', '"1","x"', '2,"x","a"', '"3","x","abc', '', '"4",,"abc"');
    expect((await load('zzc/zzc m')).rc).toBe(2);
    expect(tail('/tmp/w/m.log').split('\n').filter(line => /^Record|enclos|not found/.test(line))).toEqual([
      'Record 1: Rejected - Error on table ZZLA, column C.', 'Column not found before end of logical record (use TRAILING NULLCOLS)', 'Record 2: Rejected - Error on table ZZLA, column A.', 'Initial enclosure character not found',
      'Record 3: Rejected - Error on table ZZLA, column C.', 'second enclosure string not present', 'Record 4: Rejected - Error on table ZZLA, column A.',
      'Column not found before end of logical record (use TRAILING NULLCOLS)', 'Record 5: Rejected - Error on table ZZLA, column B.', 'Initial enclosure character not found',
    ]);
    expect(tableOnward('/tmp/w/m.log')).toContain('A                                   FIRST     *   ,    "  CHARACTER            ');
  });

  it('keeps the blanks of a field that is not enclosed, trims the end of a positioned one', async () => {
    put('/tmp/w/b.ctl', "load data infile * append into table zzla fields terminated by ',' optionally enclosed by '\"' (a, b)", 'begindata', '1,  x  ', '2 ,  " q "  ', '3,"a""b"', '4,"a"z');
    await load('zzc/zzc b');
    expect(await cells("select a||'['||replace(b,' ','.')||']' from zzla order by a;")).toEqual(['1[x..]', '2[.q.]', '3[a"b]']);
  });

  it('discards the records WHEN does not select, up to DISCARDMAX, and the empty ones', async () => {
    put('/tmp/w/n.ctl', "load data infile * append into table zzlb when b = 'q' fields terminated by ',' (a, b)", 'begindata', '1,a', '2,b', '3,q');
    const done = await load('zzc/zzc n discardmax=1 discard=n.dsc');
    expect(done.rc).toBe(2);
    expect(tail('/tmp/w/n.log')).toContain(' Discard File: n.dsc \n (Allow 1 discards)\n');
    expect(tableOnward('/tmp/w/n.log')).toContain("Table ZZLB, loaded when B = 0X71(character 'q')\n");
    expect(tail('/tmp/w/n.log')).toContain([
      'Record 1: Discarded - failed all WHEN clauses.', 'Record 2: Discarded - failed all WHEN clauses.', 'Discard limit reached - processing terminated on data file n.ctl.', '', '', ...counts('ZZLB', 0, 0, 2),
    ].join('\n'));
    expect(read('/tmp/w/n.dsc')).toBe('1,a\n2,b\n');
    put('/tmp/w/o.ctl', "load data infile * append into table zzlb fields terminated by ',' trailing nullcols (a, b)", 'begindata', '1,a', '', ',', '5,e');
    expect((await load('zzc/zzc o')).rc).toBe(2);
    expect(tail('/tmp/w/o.log')).toContain(['Record 2: Discarded - all columns null.', 'Record 3: Discarded - all columns null.', '', ...counts('ZZLB', 2, 0, 0, 2)].join('\n'));
  });

  it('reads several data files and lists each with its bad and discard files', async () => {
    put('/tmp/w/i1.dat', '1,a');
    put('/tmp/w/i2.dat', '2,b');
    put('/tmp/w/i.ctl', "load data infile 'i1.dat' badfile x1 discardfile y1 discardmax 3 infile 'i2.dat' append into table zzlb fields terminated by ',' (a, b)");
    const done = await load('zzc/zzc i');
    expect(done.rc).toBe(0);
    expect(done.screen).toContain('Commit point reached - logical record count 1\nCommit point reached - logical record count 2\n');
    expect(tail('/tmp/w/i.log').split('\n').slice(0, 14)).toEqual([
      'Control File:   i.ctl', '', 'There are 2 data files:', 'Data File:      i1.dat', '  Bad File:     x1.bad', '  Discard File: y1.dsc ', ' (Allow 3 discards)',
      'Data File:      i2.dat', '  Bad File:     i2.bad', '  Discard File:  none specified', ' ', ' (Allow all discards)', '', 'Number to load: ALL',
    ]);
  });

  it('honours SKIP, LOAD, OPTIONS, SILENT and BINDSIZE', async () => {
    put('/tmp/w/q.ctl', 'options(skip=1) load data infile * append into table zzla fields terminated by "," (a recnum, b)', 'begindata', 'a', 'b', 'c');
    const done = await load('zzc/zzc q load=1 silent=all rows=5000 bindsize=2000');
    expect(done.text).toBe('\n  1 Row successfully loaded.\n');
    expect(await cells('select a, b from zzla;')).toEqual(['2 b']);
    expect(tail('/tmp/w/q.log')).toContain('Number to load: 1\nNumber to skip: 1\n');
    expect(tail('/tmp/w/q.log')).toContain('Silent options: FEEDBACK, ERRORS and DISCARDS\n\nTable ZZLA');
    expect(tail('/tmp/w/q.log')).toContain('value used for ROWS parameter changed from 5000 to 7\n\n');
  });
});

describe('sqlldr, what it refuses', () => {
  beforeEach(() => put('/tmp/w/k.ctl', "load data infile * append into table zzlb fields terminated by ',' (a, b)", 'begindata', '1,a'));

  it('names the control file, the logon and the network with exit status 1', async () => {
    expect(await load('zzc/zzc none')).toMatchObject({ rc: 1, screen: 'SQL*Loader-500: Unable to open file (none.ctl)\nSQL*Loader-553: file not found\nSQL*Loader-509: System error: No such file or directory\n' });
    expect(await load('zzc/bad k')).toMatchObject({ rc: 1, screen: 'SQL*Loader-128: unable to begin a session\nORA-01017: invalid username/password; logon denied\n' });
    expect(await load('zzc/zzc@nohost k')).toMatchObject({ rc: 1, screen: 'SQL*Loader-704: Internal error: ulconnect: OCIServerAttach [0]\nORA-12154: TNS:could not resolve the connect identifier specified\n' });
    expect(withoutBanner(read('/tmp/w/k.log'))).toContain('SQL*Loader-704');
    expect(await load('zzc/zzc k log=nodir/k')).toMatchObject({ rc: 3, screen: 'SQL*Loader-522: lfiopn failed for file (nodir/k.log)\n' });
  });

  it.each([
    [['load data infil *'], ['SQL*Loader-350: Syntax error at line 1.', 'Expecting keyword INTO, found "infil".', 'load data infil *', '          ^']],
    [['load data', 'infile *', "append into table zzlb fields terminated by ',' a b"], ['SQL*Loader-350: Syntax error at line 3.', 'Expecting "(", found "a".', "append into table zzlb fields terminated by ',' a b", `${' '.repeat(48)}^`]],
    [['load data', 'infile *', 'append into table zzlb (a,', ' b char blah)'], ['SQL*Loader-350: Syntax error at line 4.', 'Expecting "," or ")", found "blah".', ' b char blah)', '        ^']],
    [['foo'], ['SQL*Loader-350: Syntax error at line 1.', 'Expecting keyword LOAD, found "foo".', 'foo', '^']],
    [['load data'], ['SQL*Loader-350: Syntax error at line 1.', 'Expecting keyword INTO, found end of file.']],
    [[], ['SQL*Loader-501: Unable to read file (z.ctl)', 'SQL*Loader-561: end of file']],
  ])('points at the wrong word of %j', async (control, expected) => {
    put('/tmp/w/z.ctl', ...control);
    expect(await load('zzc/zzc z')).toMatchObject({ rc: 1, screen: `${expected.join('\n')}\n` });
    expect(withoutBanner(read('/tmp/w/z.log'))).toBe(`${expected.join('\n')}\n`);
  });

  it('names the table, the column and the option that do not fit', async () => {
    const refusal = async (from: string, to: string) => {
      put('/tmp/w/z.ctl', `load data infile * ${from} into table ${to}`, 'begindata', '1,a');
      const { rc, screen } = await load('zzc/zzc z');
      return { rc, lines: screen.split('\n') };
    };
    const path = 'Path used:      Conventional';
    expect(await refusal('append', 'zznope fields terminated by "," (a)')).toEqual({ rc: 1, lines: [path, 'SQL*Loader-941: Error during describe of table ZZNOPE', 'ORA-04043: object ZZNOPE does not exist', ''] });
    expect(await refusal('append', 'zzlb fields terminated by "," (nope)')).toEqual({ rc: 1, lines: [path, 'SQL*Loader-466: Column NOPE does not exist in table ZZLB.', ''] });
    await as('zzc/zzc', 'insert into zzlb values (9, null);');
    expect(await refusal('insert', 'zzlb fields terminated by "," (a)')).toEqual({ rc: 1, lines: [path, 'SQL*Loader-601: For INSERT option, table must be empty.  Error on table ZZLB', ''] });
    expect((await refusal('truncate', 'zzlb fields terminated by "," (a, b)')).rc).toBe(0);
    expect(await cells('select a from zzlb;')).toEqual(['1']);
  });

  it('stops on a data file it cannot open, and counts nothing', async () => {
    put('/tmp/w/z.ctl', "load data infile 'x.dat' append into table zzlb fields terminated by ',' (a, b)");
    const done = await load('zzc/zzc z');
    expect(done.rc).toBe(1);
    expect(done.screen.split('\n')).toEqual([
      'Path used:      Conventional', 'SQL*Loader-500: Unable to open file (x.dat)', 'SQL*Loader-553: file not found', 'SQL*Loader-509: System error: No such file or directory',
      'SQL*Loader-2026: the load was aborted because SQL Loader cannot continue.', '', 'Table ZZLB:', '  0 Rows successfully loaded.', '', ...CHECK('z.log'),
    ]);
  });

  it('stops when the user may not insert or empty the table', async () => {
    await as('/ as sysdba', 'create user zzr identified by zzr;\ngrant create session to zzr;');
    await as('zzc/zzc', 'grant select on zzlb to zzr;');
    const control = (method: string) => put('/tmp/w/z.ctl', `load data infile * ${method} into table zzc.zzlb fields terminated by ',' (a, b)`, 'begindata', '1,a');
    control('append');
    expect((await load('zzr/zzr z')).screen).toContain('SQL*Loader-643: error executing INSERT statement for table ZZC.ZZLB\nORA-01031: insufficient privileges\nSQL*Loader-2026');
    expect(await load('zzr/zzr z direct=true')).toMatchObject({
      rc: 1, screen: 'Path used:      Direct\nSQL*Loader-951: Error calling once/load initialization\nORA-02373: Error parsing insert statement for table ZZC.ZZLB.\nORA-01031: insufficient privileges\n',
    });
    control('truncate');
    expect((await load('zzr/zzr z')).screen).toContain('SQL*Loader-926: OCI error while executing delete/truncate (due to REPLACE/TRUNCATE keyword) for table ZZC.ZZLB\nORA-01031: insufficient privileges\n');
  });

  it.each([
    ['foo=1', "LRM-00101: unknown parameter name 'foo'"], ['zzc/zzc k errors=abc', "LRM-00104: 'abc' is not a legal integer for 'errors'"], ['zzc/zzc k direct=maybe', "LRM-00105: 'maybe' is not a legal Boolean for 'direct'"],
    ['zzc/zzc k log=x b', "LRM-00112: multiple values not allowed for parameter 'log'"], ['zzc/zzc k silent=foo', "LRM-00121: 'foo' is not an allowable value for 'silent'"],
    ['parfile=none.par', "LRM-00109: could not open parameter file 'none.par'\nLRM-00113: error when processing file 'none.par'"],
  ])('refuses the command line `%s`', async (args, message) => {
    const done = await load(args);
    expect(done.rc).toBe(1);
    expect(done.text.startsWith(`${message}\n\nSQL*Loader: Release`)).toBe(true);
    expect(done.text.endsWith('\n\nSQL*Loader-100: Syntax error on command-line\n')).toBe(true);
  });

  it('prints the usage of 19c', async () => {
    const bare = await load('');
    expect(bare.rc).toBe(0);
    expect(bare.text).toContain('\n\nUsage: SQLLDR keyword=value [,keyword=value,...]\n\nValid Keywords:\n\n    userid -- ORACLE username/password           \n');
    expect(bare.text).toContain('               (Default: Conventional path 250, Direct path all)\n  bindsize -- size of conventional path bind array in bytes  (Default 1048576)\n');
    expect((await load('help=y')).screen).toBe(bare.screen);
  });
});

describe('sqlldr, the prompts', () => {
  beforeEach(() => put('/tmp/w/k.ctl', "load data infile * append into table zzlb fields terminated by ',' (a, b)", 'begindata', '1,a'));

  it('reads the control file name from a pipe, not the password', async () => {
    expect((await run('cd /tmp/w; echo k | sqlldr zzc/zzc silent=all')).text).toBe('\ncontrol = \n  1 Row successfully loaded.\n');
    expect(await run('cd /tmp/w; sqlldr zzc/zzc')).toEqual({ rc: 1, text: '\ncontrol = SQL*Loader-287: No control file name specified.\n' });
    expect((await run('cd /tmp/w; echo zzc | sqlldr zzc k silent=header')).text).toBe('Password:\nSQL*Loader-128: unable to begin a session\nORA-01005: null password given; logon denied\n');
  });

  it('asks for the user and the password in a terminal, without showing the password', async () => {
    const session = new LinuxTerminalSession('s', server);
    await session.init?.();
    const settle = () => new Promise(resolve => setTimeout(resolve, 100));
    const type = async (line: string) => {
      session.setInput(line);
      session.setInputBuf(line);
      session.handleKey({ key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false });
      await settle();
    };
    await type('cd /tmp/w');
    await type('sqlldr control=k');
    expect(session.currentInputMode).toMatchObject({ promptText: 'Username:' });
    await type('zzc');
    expect(session.currentInputMode).toMatchObject({ type: 'password', promptText: 'Password:' });
    session.setPasswordBuf('zzc');
    session.handleKey({ key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false });
    await settle();
    expect(session.lines.map(line => line.text)).toEqual(expect.arrayContaining(['Username:zzc', 'Password:']));
    expect(session.lines.map(line => line.text)).toContain('  1 Row successfully loaded.');
    expect(await cells('select a, b from zzlb;')).toEqual(['1 a']);
  });
});

describe('sqlldr, the direct path', () => {
  beforeEach(async () => {
    await as('zzc/zzc', ['create table zzp(a number primary key);',
      'create table zzk(a number constraint zzk_u unique, p number constraint zzk_f references zzp, c number constraint zzk_c check (c > 0), n number constraint zzk_n not null);', 'create index zzk_i on zzk(p);',
      'create trigger zzk_t before insert on zzk for each row begin :new.n := 5; end;', '/'].join('\n'));
    put('/tmp/w/d.ctl', "load data infile * append into table zzk fields terminated by ',' trailing nullcols (a, p, c, n)", 'begindata', '1,1,1,1', '2,9,1,1', '3,1,-1,1', '4,1,1', '1,1,1,1');
  });

  it('suspends the constraints and the triggers, and the views say so', async () => {
    const done = await load('zzc/zzc d direct=true');
    expect(done).toMatchObject({ rc: 2, screen: ['Path used:      Direct', '', 'Load completed - logical record count 5.', '', 'Table ZZK:', '  4 Rows successfully loaded.', '', ...CHECK('d.log')].join('\n') });
    const log = tail('/tmp/w/d.log').split('\n');
    expect(log.slice(log.indexOf('Referential Integrity Constraint/Trigger Information:') - 1)).toEqual([
      '', 'Referential Integrity Constraint/Trigger Information:', 'NULL, UNIQUE, and PRIMARY KEY constraints are unaffected.', '',
      'Constraint ZZK.ZZK_C was disabled and novalidated before the load.', 'Constraint ZZK.ZZK_F was disabled and novalidated before the load.', 'Trigger ZZC."ZZK_T" was disabled before the load.',
      'Record 4: Rejected - Error on table ZZK, column N.', 'ORA-01400: cannot insert NULL into (N)', 'The following index(es) on table ZZK were processed:', 'index ZZC.ZZK_I loaded successfully with 4 keys',
      'ORA-39828: Constraint ZZK_U was disabled because of index ZZC.ZZK_U error.', 'index ZZC.ZZK_U was made unusable due to:', 'ORA-01452: cannot CREATE UNIQUE INDEX; duplicate keys found', 'ZZC."ZZK_T" was re-enabled.', '',
      'Table ZZK has no constraint exception table.', 'No CHECK, REFERENTIAL constraints were re-enabled after the load.', '', ...counts('ZZK', 4, 1), '',
      'Bind array size not used in direct path.', 'Column array  rows :    5000', 'Stream buffer bytes:  256000', 'Read   buffer bytes: 1048576', '', ...totals(0, 5, 1, 0),
      'Total stream buffers loaded by SQL*Loader main thread:        1', 'Total stream buffers loaded by SQL*Loader load thread:        0',
    ]);
    expect(await cells('select a, p, c, n from zzk;')).toEqual(['1 1 1 1', '2 9 1 1', '3 1 -1 1', '1 1 1 1']);
    expect(await cells("select constraint_name, status, validated from user_constraints where table_name = 'ZZK' order by 1;")).toEqual([
      'ZZK_C DISABLED NOT VALIDATED', 'ZZK_F DISABLED NOT VALIDATED', 'ZZK_N ENABLED VALIDATED', 'ZZK_U DISABLED NOT VALIDATED',
    ]);
    expect(await cells("select index_name, status from user_indexes where table_name = 'ZZK' order by 1;")).toEqual(['ZZK_I VALID', 'ZZK_U UNUSABLE']);
    expect(await cells("select status from user_triggers where trigger_name = 'ZZK_T';")).toEqual(['ENABLED']);
  });

  it('leaves an unusable index that stops an INSERT, the next load and the constraint', async () => {
    await load('zzc/zzc d direct=true');
    expect(await as('zzc/zzc', 'insert into zzk values (9, 1, 1, 1);')).toContain("ORA-01502: index 'ZZC.ZZK_U' or partition of such index is in unusable state");
    expect(await as('zzc/zzc', 'alter table zzk enable constraint zzk_u;')).toContain('ORA-14063: Unusable index exists on unique/primary constraint key');
    const again = await load('zzc/zzc d direct=true');
    expect(again.rc).toBe(2);
    expect(again.screen).toContain('ORA-26026: unique index ZZC.ZZK_U initially in unusable state\nSQL*Loader-2026: the load was aborted because SQL Loader cannot continue.\n');
  });

  it('converts DATETIME with ORA-26041 and counts the date cache', async () => {
    put('/tmp/w/t.ctl', 'load data infile * append into table zzla fields terminated by "," (a, b char(30), d date, t timestamp "YYYY-MM-DD HH24:MI:SS.FF")', 'begindata', '1,abc,02-JAN-26,2026-01-02 03:04:05.6', '4,x,02-JAN-26,nope');
    await load('zzc/zzc t direct=true');
    const log = tail('/tmp/w/t.log');
    expect(log).toContain('Record 2: Rejected - Error on table ZZLA, column T.\nORA-26041: DATETIME/INTERVAL datatype conversion error\n\n\n\nTable ZZLA:');
    expect(log).toContain('\n\n  Date cache:\n   Max Size:      1000\n   Entries :         2\n   Hits    :         1\n   Misses  :         0\n\nBind array size');
  });

  it('says where to resume after too many errors', async () => {
    put('/tmp/w/k.ctl', "load data infile * append into table zzlb fields terminated by ',' (a, b)", 'begindata', '1,a', '2,b', '3,c', '4,d', 'x,e', 'y,f', '7,g');
    const done = await load('zzc/zzc k errors=1 rows=3 direct=true');
    expect(done.screen.split('\n').slice(0, 5)).toEqual(['Path used:      Direct', 'Save data point reached - logical record count 3.', '', 'Load completed - logical record count 6.', '']);
    expect(tail('/tmp/w/k.log')).toContain([
      'Specify SKIP=4 when continuing the load.', 'The following index(es) on table ZZLB were processed:', 'index ZZC.ZZLB_K loaded successfully with 4 keys', '',
      'MAXIMUM ERROR COUNT EXCEEDED - Above statistics reflect partial run.', '', 'Table ZZLB:',
    ].join('\n'));
    expect(tail('/tmp/w/k.log')).toContain('Column array  rows :       3\n');
  });
});

describe('sqlldr and the views of the server', () => {
  it('leaves its own statements and modules in V$SQL', async () => {
    put('/tmp/w/v.ctl', 'load data infile * replace into table zzla fields terminated by "," trailing nullcols (a, b "upper(:b)", d date)', 'begindata', '1,x,01-JAN-26', '2,y');
    await load('zzc/zzc v');
    await load('zzc/zzc v direct=true');
    expect(await cells("select module||'>'||trim(sql_text) from v$sql where sql_text like '%ZZLA%' and module like 'SQL Loader%' order by 1;", '/ as sysdba')).toEqual([
      'SQL Loader Conventional Path Load>DELETE /*+NESTED_TABLE_SET_REFS+*/ FROM ZZLA',
      `SQL Loader Conventional Path Load>INSERT INTO ZZLA (A,B,D) VALUES (:A,upper(:"B"),CAST(TO_DATE(:D, 'DD-MON-RR') AS DATE))`,
      'SQL Loader Direct Path Load>INSERT /*+ SYS_DL_CURSOR */ INTO "ZZC"."ZZLA" ("A","B","D") VALUES (NULL,NULL,NULL)',
    ]);
  });

  it('accepts the hints SQL*Loader writes, wherever they stand', async () => {
    expect(await cells("select  /*+NESTED_TABLE_SET_REFS+*/ /*+ NOPARALLEL(DUAL) */ 'X' from dual;\nselect 'X', /*+ FULL(DUAL) */ dummy from dual;\nselect dummy from dual /*+ x */ where /*+ y */ 1=1;")).toEqual(['X', 'X X', 'X']);
  });

  it('loads AS SYSDBA in the schema of SYS', async () => {
    put('/tmp/w/k.ctl', "load data infile * append into table zzc.zzlb fields terminated by ',' (a, b)", 'begindata', '1,a');
    expect((await load(`'"/ as sysdba"' k`)).rc).toBe(0);
    put('/tmp/w/k.ctl', "load data infile * append into table zzlb fields terminated by ',' (a, b)", 'begindata', '2,a');
    expect((await load(`'"/ as sysdba"' k`)).screen).toContain('ORA-04043: object ZZLB does not exist');
  });

  it.each([['', 'Conventional'], [' direct=true', 'Direct']])('crosses the wire to a remote database%s', async (option, path) => {
    const client = new LinuxServer('linux-server', 'CLI');
    const mask = new SubnetMask('255.255.255.0');
    server.getPort('eth0')!.configureIP(new IPAddress('10.0.0.1'), mask);
    client.getPort('eth0')!.configureIP(new IPAddress('10.0.0.2'), mask);
    const cable = new Cable('c');
    cable.connect(server.getPort('eth0')!, client.getPort('eth0')!);
    await server.executeCommand('lsnrctl start');
    await client.executeCommand('mkdir -p /tmp/w');
    client.writeFileFromEditor('/tmp/w/r.ctl', "load data infile * append into table zzlb fields terminated by ',' (a, b)\nbegindata\n1,a\n2,b\n");
    const done = await load(`zzc/zzc@10.0.0.1:1521/ORCL r${option}`, client);
    expect(done).toMatchObject({ rc: 0 });
    expect(done.screen).toContain(`Path used:      ${path}\n`);
    expect(await cells('select a, b from zzlb order by a;')).toEqual(['1 a', '2 b']);
    cable.disconnect();
    expect((await load(`zzc/zzc@10.0.0.1:1521/ORCL r${option}`, client)).screen).toMatch(/^SQL\*Loader-704: Internal error: ulconnect: OCIServerAttach \[0\]\nORA-12\d{3}: /);
  });
});
