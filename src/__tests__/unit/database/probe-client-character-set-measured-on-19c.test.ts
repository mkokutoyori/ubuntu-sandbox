/**
 * Probe - SQL*Plus converts between the character set of its client (NLS_LANG) and AL32UTF8, measured on ora19x (19.9.1) with
 * US7ASCII, WE8ISO8859P1, WE8MSWIN1252, WE8ISO8859P15 and AL32UTF8 clients on a UTF-8 terminal.
 *
 * Without NLS_LANG the client is US7ASCII: what the terminal types arrives as unknown bytes (`'é'` is stored as two U+FFFD and
 * reads `??`), what the database sends is replaced by the closest ASCII letter (`é` reads `e`) or by `?`. An 8-bit client takes
 * each typed byte for a character (`'é'` has a length of 2) and writes one byte per character back, which a UTF-8 terminal cannot
 * show; the replacement character is `¿`. PROMPT text, script lines and error echoes never reach the server and keep their bytes.
 * The conversion tables come from UTL_RAW.CONVERT on that database, one line per character of the Basic Multilingual Plane.
 *
 * Limit: the terminal of the simulator is a UTF-8 one; the other multibyte client character sets are taken as Unicode.
 *
 * Discriminated with `git stash push -- src/database src/terminal`: 11 of the 12 cases fail. The WITNESS (AL32UTF8 client) passes
 * either way.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { getOracleDatabase } from '@/terminal/commands/database';

const UNICODE = 'export NLS_LANG=AMERICAN_AMERICA.AL32UTF8';
const clientOf = (characterSet: string): string => `export NLS_LANG=AMERICAN_AMERICA.${characterSet}`;
const SAMPLE = 'é à ç ô ü ñ œ € « » ’ … — ß ø Å Œ Ω ж 日';

async function silent(server: LinuxServer, environment: string, typed: readonly string[]): Promise<string[]> {
  server.writeTextFile('/tmp/typed.sql', `${typed.join('\n')}\n`);
  server.writeTextFile('/tmp/run.sh', `${environment}\nsqlplus -s / as sysdba < /tmp/typed.sql\n`);
  const lines = (await server.executeCommand('bash /tmp/run.sh')).split('\n');
  return lines.map((line) => line.trimEnd()).filter((line) => line !== '');
}

async function serverWithSample(): Promise<LinuxServer> {
  const server = new LinuxServer('linux-server', 'srv-oracle', 0, 0);
  getOracleDatabase(server.id);
  await silent(server, UNICODE, ['create table zzcs (id number, s varchar2(200));', `insert into zzcs values (1,'${SAMPLE}');`, 'commit;']);
  return server;
}

const readSample = ['set heading off feedback off lines 200', 'select s from zzcs where id=1;'];

describe('SQL*Plus converts between the client character set and the database', () => {
  it('WITNESS: an AL32UTF8 client reads and writes the text as it is', async () => {
    const server = await serverWithSample();
    expect(await silent(server, UNICODE, readSample)).toEqual([SAMPLE]);
    expect(await silent(server, UNICODE, ["select length('é') l from dual;"])).toEqual([expect.stringMatching(/^\s+L$/), '----------', expect.stringMatching(/^\s+1$/)]);
  });

  it('without NLS_LANG the client is US7ASCII', async () => {
    const server = await serverWithSample();
    expect(await silent(server, 'unset NLS_LANG', readSample)).toEqual(['e a c o u ? ? ? < > ? ? ? ? ? ? ? ? ? ?']);
    expect(await silent(server, 'unset NLS_LANG', ["select 'é' \"é\" from dual;"])).toEqual(['??', '------', '??']);
    expect(await silent(server, 'unset NLS_LANG', ["select length('é') from dual;"])).toEqual(["LENGTH('??')", '------------', expect.stringMatching(/^\s+2$/)]);
  });

  it('what a US7ASCII client typed is lost in the database', async () => {
    const server = await serverWithSample();
    await silent(server, clientOf('US7ASCII'), ["insert into zzcs values (3,'é€');", 'commit;']);
    expect(await silent(server, UNICODE, ['set heading off feedback off', 'select length(s) from zzcs where id=3;', "select id from zzcs where s like '%é%';"]))
      .toEqual([expect.stringMatching(/^\s+5$/), expect.stringMatching(/^\s+1$/)]);
    expect(await silent(server, clientOf('US7ASCII'), ['set heading off feedback off', "select id from zzcs where s like '%é%';"])).toEqual([expect.stringMatching(/^\s+3$/)]);
  });

  it('text that stays in the client keeps its bytes', async () => {
    const server = await serverWithSample();
    expect(await silent(server, clientOf('US7ASCII'), ['prompt é', 'select * from "é";', 'desc "é"'])).toEqual([
      'é', 'select * from "é"', '              *', 'ERROR at line 1:', 'ORA-00942: table or view does not exist',
      'ERROR:', 'ORA-04043: object "??" does not exist',
    ]);
  });

  it('DBMS_OUTPUT is converted like a column', async () => {
    const server = await serverWithSample();
    expect(await silent(server, clientOf('US7ASCII'), ['set serveroutput on feedback off', "exec dbms_output.put_line('é'||chr(50089))"])).toEqual(['??e']);
    expect(await silent(server, clientOf('WE8ISO8859P1'), ['set serveroutput on feedback off', "exec dbms_output.put_line('é'||chr(50089))"])).toEqual(['é\uFFFD']);
  });

  it.each([
    ['WE8ISO8859P1', '\uFFFD'],
    ['WE8MSWIN1252', 'O'],
    ['WE8ISO8859P15', '\uFFFD'],
  ])('a %s client takes each typed byte for a character', async (characterSet, omega) => {
    const server = await serverWithSample();
    expect(await silent(server, clientOf(characterSet), ["select 'é' \"é\" from dual;"])).toEqual(['é', '----', 'é']);
    expect(await silent(server, clientOf(characterSet), ["select length('é') from dual;"])).toEqual(["LENGTH('é')", '------------', expect.stringMatching(/^\s+2$/)]);
    const [shown] = await silent(server, clientOf(characterSet), readSample);
    expect(shown.split(' ')[17]).toBe(omega);
    expect(shown.split(' ')[0]).toBe('\uFFFD');
    await silent(server, clientOf(characterSet), ["insert into zzcs values (4,'é');", 'commit;']);
    expect(await silent(server, UNICODE, ['set heading off feedback off', 'select length(s) from zzcs where id=4;'])).toEqual([expect.stringMatching(/^\s+2$/)]);
    expect(await silent(server, clientOf(characterSet), ['set heading off feedback off', 'select s from zzcs where id=4;'])).toEqual(['é']);
  });

  it('bind variables and spool files follow the client', async () => {
    const server = await serverWithSample();
    expect(await silent(server, clientOf('US7ASCII'), ['set feedback off heading off', 'variable v varchar2(20)', 'exec :v := chr(50089)', 'print v'])).toEqual(['e']);
    await silent(server, clientOf('US7ASCII'), ['set feedback off heading off', 'spool /tmp/spooled.txt', 'prompt é', 'select s from zzcs where id=1;', 'spool off']);
    expect((await server.executeCommand('cat /tmp/spooled.txt')).split('\n').map((line) => line.trimEnd()).filter((line) => line !== '')).toEqual(['é', 'e a c o u ? ? ? < > ? ? ? ? ? ? ? ? ? ?']);
  });

  it('RMAN is a client too', async () => {
    const server = await serverWithSample();
    server.writeTextFile('/tmp/t.rman', "select 'é' a, length('é') b from dual;\nselect chr(50089) c from dual;\nexit\n");
    const lines = (await server.executeCommand('unset NLS_LANG; rman target / < /tmp/t.rman')).split('\n').map((line) => line.trimEnd());
    expect(lines).toContain('??              2');
    expect(lines[lines.indexOf('C') + 2]).toBe('e');
  });

  it('CHR and ASCII count the bytes of the database character set', async () => {
    const server = await serverWithSample();
    expect(await silent(server, UNICODE, ['set heading off feedback off', "select chr(50089)||ascii('é')||' '||ascii('€')||' '||ascii('😀')||chr(65.9)||dump(chr(256)) from dual;"]))
      .toEqual(['é50089 14844588 4036991104ATyp=1 Len=2: 1,0']);
    for (const code of ['-1', '4294967296']) {
      expect(await silent(server, UNICODE, [`select chr(${code}) from dual;`])).toEqual([`select chr(${code}) from dual`, '       *', 'ERROR at line 1:', 'ORA-01426: numeric overflow']);
    }
  });

  it('the client messages lose their accents, a French one on a US7ASCII client', async () => {
    const server = await serverWithSample();
    expect(await silent(server, 'export NLS_LANG=FRENCH_FRANCE.US7ASCII', ['create table zzfr (x number);', 'select * from zzfr;'])).toEqual(['Table creee.', 'aucune ligne selectionnee']);
  });
});
