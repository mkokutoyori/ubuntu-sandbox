/**
 * NLS_LANG and the client NLS environment as 19c reads them, measured on ora19x (19.9.1, non-CDB ORCLCDB); the captures
 * are kept beside the measurement scripts.
 *
 * Without NLS_LANG (or with NLS_LANG set to the empty string) the client sends nothing: the session takes the instance's
 * NLS parameters (nls_language, nls_territory, then every nls_* set in the spfile), V$PARAMETER marks none of them
 * modified, and V$SESSION_CONNECT_INFO.CLIENT_CHARSET is US7ASCII. With NLS_LANG set, `[language][_territory][.charset]`,
 * case-insensitive and trimmed, the client imposes its language and territory (an empty language is AMERICAN, an empty
 * territory and an empty character set are the language's defaults: FRENCH gives FRANCE and WE8ISO8859P1, AMERICAN gives
 * AMERICA and US7ASCII, `_SPAIN` gives AMERICAN, SPAIN, US7ASCII), the instance's nls_* are ignored, every NLS parameter
 * but NLS_LENGTH_SEMANTICS and NLS_NCHAR_CONV_EXCP reads MODIFIED in V$PARAMETER, and CLIENT_CHARSET is the client's set,
 * kept by a later ALTER SESSION. Over Oracle Net the same values reach the server. With NLS_LANG set, NLS_CURRENCY (cut to
 * ten characters), NLS_DUAL_CURRENCY, NLS_ISO_CURRENCY, NLS_NUMERIC_CHARACTERS, NLS_CALENDAR, NLS_DATE_FORMAT,
 * NLS_DATE_LANGUAGE, NLS_SORT, NLS_TIME[STAMP][_TZ]_FORMAT, NLS_COMP and NLS_LENGTH_SEMANTICS from the environment override
 * the derived values (an unknown keyword is ignored); NLS_LANGUAGE, NLS_TERRITORY and NLS_NCHAR_CONV_EXCP in the
 * environment are ignored; without NLS_LANG none of them is applied.
 *
 * An unknown language, territory or character set (and every IBM* set, and the languages BURMESE, GEORGIAN, KYRGYZ and the
 * territories GEORGIA, KYRGYZSTAN, MYANMAR, whose client data files this home lacks) fails each logon with ORA-12705, after
 * the banner, on the client: no server process, no audit record. An EBCDIC, fixed-width or UTF-16 character set stops
 * SQL*Plus before its banner with `Error 19 initializing SQL*Plus`; an invalid NLS_DATE_FORMAT, with or without NLS_LANG,
 * stops it with SP2-0642, SP2-0643, `ORA--0001` and SP2-0152; an invalid NLS_TIME[STAMP] format with NLS_LANG stops it with
 * ORA-01821 and SP2-0152. RMAN stops before its banner with RMAN-03999 for a bad NLS_DATE_FORMAT and RMAN-00600 [3026]
 * [1821] for a bad timestamp format; with an invalid NLS_LANG it prints its full banner and relays ORA-12705 for the first
 * connection of its command line (target before catalog before auxiliary) under RMAN-00554: RMAN-04005 then ORA-12705 on
 * its own line for the target, one RMAN-04004 or RMAN-04006 line for the catalog or the auxiliary, and exits 1; typed in a
 * session, CONNECT TARGET gives ORA-12705 alone under the stack, CONNECT CATALOG and CONNECT AUXILIARY the same RMAN-04004
 * and RMAN-04006 lines, and the session exits 1; with no connection at all it starts and ends normally. An interactive
 * rman in a terminal does the same and gives the shell back.
 *
 * The simulator read no NLS_* variable, kept every session AMERICAN_AMERICA whatever the instance said, and printed
 * US7ASCII as everybody's client character set.
 *
 * Discriminated with `git stash push -- src/database src/network src/terminal src/shell`: 16 of the 18 cases fail. Two pass either
 * way: the WITNESS (a session opened without NLS_LANG is AMERICAN, AMERICA, US7ASCII) and the non-regression case (RMAN
 * without NLS_LANG, or with a valid one, still connects).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask, MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { getOracleDatabase } from '@/terminal/commands/database';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import { reinstallDefaultShells } from '@/shell';

const ORACLE_IP = '10.0.0.20';
const CLIENT_IP = '10.0.0.50';
const ADUMP = '/u01/app/oracle/admin/ORCL/adump';
const NLS_PROBE = [
  "SELECT (SELECT value FROM nls_session_parameters WHERE parameter = 'NLS_LANGUAGE') || '|' ||",
  "(SELECT value FROM nls_session_parameters WHERE parameter = 'NLS_TERRITORY') || '|' ||",
  "(SELECT client_charset FROM v$session_connect_info WHERE sid = SYS_CONTEXT('USERENV', 'SID') AND ROWNUM = 1) || '|' ||",
  "(SELECT value FROM nls_session_parameters WHERE parameter = 'NLS_DATE_FORMAT') || '|' ||",
  "(SELECT value FROM nls_session_parameters WHERE parameter = 'NLS_SORT') FROM dual;",
].join('\n');

beforeEach(() => {
  resetCounters();
  MACAddress.resetCounter();
  resetDeviceCounters();
  Logger.reset();
  EquipmentRegistry.resetInstance();
});

function buildServer(): LinuxServer {
  const server = new LinuxServer('linux-server', 'srv-oracle', 0, 0);
  getOracleDatabase(server.id);
  return server;
}

function buildLab(): { server: LinuxServer; client: LinuxPC } {
  const lan = new GenericSwitch('switch-generic', 'lan', 4, 0, 0);
  const server = new LinuxServer('linux-server', 'srv-oracle', 0, 0);
  const client = new LinuxPC('linux-pc', 'pc-dba', 0, 0);
  new Cable('a').connect(server.getPort('eth0')!, lan.getPorts()[0]);
  new Cable('b').connect(client.getPort('eth0')!, lan.getPorts()[1]);
  server.getPorts()[0].configureIP(new IPAddress(ORACLE_IP), new SubnetMask('255.255.255.0'));
  client.getPorts()[0].configureIP(new IPAddress(CLIENT_IP), new SubnetMask('255.255.255.0'));
  getOracleDatabase(server.id);
  return { server, client };
}

const shell = (host: LinuxServer | LinuxPC, command: string): Promise<string> =>
  host.executeCommand(command).then(String);

const lines = (text: string): string[] => text.split('\n').map(line => line.trim()).filter(line => line !== '');

async function sysdba(server: LinuxServer, statements: string[]): Promise<string[]> {
  const body = ['SET LINESIZE 300 PAGESIZE 0 FEEDBACK OFF HEADING OFF', ...statements, 'EXIT'].join('\n');
  return lines(await shell(server, `sqlplus -s / as sysdba <<'EOF'\n${body}\nEOF`));
}

async function withUser(server: LinuxServer): Promise<void> {
  await sysdba(server, ['CREATE USER zzc IDENTIFIED BY zzc;', 'GRANT CREATE SESSION TO zzc;']);
}

async function nlsOf(host: LinuxServer | LinuxPC, environment: string, connect = 'zzc/zzc'): Promise<string> {
  const body = ['SET LINESIZE 300 PAGESIZE 0 FEEDBACK OFF HEADING OFF', NLS_PROBE, 'EXIT'].join('\n');
  return lines(await shell(host, `${environment} sqlplus -s -L ${connect} <<'EOF'\n${body}\nEOF`)).join('\n');
}

async function restartWith(server: LinuxServer, settings: string[]): Promise<void> {
  await sysdba(server, [...settings.map(setting => `ALTER SYSTEM SET ${setting} SCOPE=SPFILE;`), 'SHUTDOWN IMMEDIATE', 'STARTUP']);
}

describe('NLS_LANG and the client NLS environment as 19c reads them', () => {
  it('WITNESS: a session opened without NLS_LANG is AMERICAN, AMERICA, US7ASCII', async () => {
    const server = buildServer();
    await withUser(server);
    expect(await nlsOf(server, '')).toBe('AMERICAN|AMERICA|US7ASCII|DD-MON-RR|BINARY');
  });

  it('NLS_LANG imposes language, territory and client character set on a bequeath session', async () => {
    const server = buildServer();
    await withUser(server);
    expect(await nlsOf(server, 'NLS_LANG=FRENCH_FRANCE.AL32UTF8')).toBe('FRENCH|FRANCE|AL32UTF8|DD/MM/RR|FRENCH');
    expect(lines(await shell(server, `NLS_LANG=FRENCH_FRANCE.AL32UTF8 sqlplus -s -L zzc/zzc <<'EOF'\nSET HEADING OFF PAGESIZE 0\nSELECT SYS_CONTEXT('USERENV', 'LANGUAGE') FROM dual;\nEOF`)))
      .toEqual(['FRENCH_FRANCE.AL32UTF8']);
  });

  it('an empty part takes the default of the language, parts are case-insensitive and trimmed', async () => {
    const server = buildServer();
    await withUser(server);
    const cases: [string, string][] = [
      ['FRENCH', 'FRENCH|FRANCE|WE8ISO8859P1|DD/MM/RR|FRENCH'],
      ['_SPAIN', 'AMERICAN|SPAIN|US7ASCII|DD/MM/RR|BINARY'],
      ['FRENCH_SPAIN', 'FRENCH|SPAIN|WE8ISO8859P1|DD/MM/RR|FRENCH'],
      ['french_france.al32utf8', 'FRENCH|FRANCE|AL32UTF8|DD/MM/RR|FRENCH'],
      ['.', 'AMERICAN|AMERICA|US7ASCII|DD-MON-RR|BINARY'],
      ['"BRAZILIAN PORTUGUESE_BRAZIL.WE8MSWIN1252"', 'BRAZILIAN PORTUGUESE|BRAZIL|WE8MSWIN1252|DD/MM/RR|WEST_EUROPEAN'],
      ['" FRENCH"', 'FRENCH|FRANCE|WE8ISO8859P1|DD/MM/RR|FRENCH'],
    ];
    for (const [value, expected] of cases) expect(await nlsOf(server, `NLS_LANG=${value}`), value).toBe(expected);
  });

  it('over Oracle Net the client NLS reaches the server', async () => {
    const { server, client } = buildLab();
    await withUser(server);
    expect(await nlsOf(client, 'NLS_LANG=GERMAN_GERMANY.WE8ISO8859P1', `zzc/zzc@${ORACLE_IP}:1521/ORCL`)).toBe('GERMAN|GERMANY|WE8ISO8859P1|DD.MM.RR|GERMAN');
    expect(await nlsOf(client, '', `zzc/zzc@${ORACLE_IP}:1521/ORCL`)).toBe('AMERICAN|AMERICA|US7ASCII|DD-MON-RR|BINARY');
  });

  it('without NLS_LANG the session takes the instance NLS parameters; with it, the client wins; an empty NLS_LANG is unset', async () => {
    const server = buildServer();
    await withUser(server);
    await restartWith(server, ["nls_language='GERMAN'", "nls_territory='FRANCE'", "nls_date_format='YYYY-MM-DD'", "nls_sort='GERMAN'"]);
    expect(await nlsOf(server, '')).toBe('GERMAN|FRANCE|US7ASCII|YYYY-MM-DD|GERMAN');
    expect(await nlsOf(server, 'NLS_LANG=')).toBe('GERMAN|FRANCE|US7ASCII|YYYY-MM-DD|GERMAN');
    expect(await nlsOf(server, "NLS_LANG=' '")).toBe('AMERICAN|AMERICA|US7ASCII|DD-MON-RR|BINARY');
    expect(await nlsOf(server, 'NLS_LANG=.AL32UTF8')).toBe('AMERICAN|AMERICA|AL32UTF8|DD-MON-RR|BINARY');
    expect(await nlsOf(server, 'NLS_LANG=_SPAIN')).toBe('AMERICAN|SPAIN|US7ASCII|DD/MM/RR|BINARY');
  });

  it('with NLS_LANG the NLS_* variables override the derived values; without it they are ignored', async () => {
    const server = buildServer();
    await withUser(server);
    expect(await nlsOf(server, 'NLS_LANG=AMERICAN_AMERICA.AL32UTF8 NLS_DATE_FORMAT=YYYY-MM-DD')).toBe('AMERICAN|AMERICA|AL32UTF8|YYYY-MM-DD|BINARY');
    expect(await nlsOf(server, 'NLS_DATE_FORMAT=YYYY-MM-DD')).toBe('AMERICAN|AMERICA|US7ASCII|DD-MON-RR|BINARY');
    expect(await nlsOf(server, 'NLS_LANG=FRENCH_FRANCE.AL32UTF8 NLS_SORT=binary')).toBe('FRENCH|FRANCE|AL32UTF8|DD/MM/RR|BINARY');
    expect(await nlsOf(server, 'NLS_LANG=FRENCH_FRANCE.AL32UTF8 NLS_SORT=ZZZ')).toBe('FRENCH|FRANCE|AL32UTF8|DD/MM/RR|FRENCH');
    expect(await nlsOf(server, 'NLS_LANG=AMERICAN_AMERICA.AL32UTF8 NLS_LANGUAGE=FRENCH NLS_TERRITORY=FRANCE')).toBe('AMERICAN|AMERICA|AL32UTF8|DD-MON-RR|BINARY');
    const body = "SET HEADING OFF PAGESIZE 0\nSELECT value FROM nls_session_parameters WHERE parameter IN ('NLS_CURRENCY', 'NLS_NUMERIC_CHARACTERS') ORDER BY parameter;";
    expect(lines(await shell(server, `NLS_LANG=AMERICAN_AMERICA.AL32UTF8 NLS_CURRENCY=abcdefghijklmnopqrstuvwxyz NLS_NUMERIC_CHARACTERS=ab sqlplus -s -L zzc/zzc <<'EOF'\n${body}\nEOF`)))
      .toEqual(['abcdefghij', 'ab']);
  });

  it('V$PARAMETER marks the parameters the client sent as MODIFIED, none without NLS_LANG', async () => {
    const server = buildServer();
    await withUser(server);
    await sysdba(server, ['GRANT SELECT ANY DICTIONARY TO zzc;']);
    const body = "SET HEADING OFF PAGESIZE 0 LINESIZE 200\nSELECT name || ' ' || NVL(value, '-') || ' ' || ismodified FROM v$parameter WHERE name IN ('nls_language', 'nls_date_format', 'nls_length_semantics') ORDER BY name;";
    expect(lines(await shell(server, `NLS_LANG=FRENCH_FRANCE.AL32UTF8 sqlplus -s -L zzc/zzc <<'EOF'\n${body}\nEOF`)))
      .toEqual(['nls_date_format DD/MM/RR MODIFIED', 'nls_language FRENCH MODIFIED', 'nls_length_semantics BYTE FALSE']);
    expect(lines(await shell(server, `sqlplus -s -L zzc/zzc <<'EOF'\n${body}\nEOF`)))
      .toEqual(['nls_date_format - FALSE', 'nls_language AMERICAN FALSE', 'nls_length_semantics BYTE FALSE']);
  });

  it('a later ALTER SESSION SET NLS_LANGUAGE keeps the client character set', async () => {
    const server = buildServer();
    await withUser(server);
    const body = "SET HEADING OFF PAGESIZE 0 FEEDBACK OFF\nALTER SESSION SET NLS_LANGUAGE = AMERICAN;\nSELECT client_charset FROM v$session_connect_info WHERE sid = SYS_CONTEXT('USERENV', 'SID') AND ROWNUM = 1;\nSELECT SYS_CONTEXT('USERENV', 'LANGUAGE') FROM dual;";
    expect(lines(await shell(server, `NLS_LANG=FRENCH_FRANCE.AL32UTF8 sqlplus -s -L zzc/zzc <<'EOF'\n${body}\nEOF`)))
      .toEqual(['AL32UTF8', 'AMERICAN_FRANCE.AL32UTF8']);
  });

  it('an invalid NLS_LANG fails the logon with ORA-12705 after the banner, on the client', async () => {
    const server = buildServer();
    await withUser(server);
    await shell(server, `rm -f ${ADUMP}/*`);
    const out = await shell(server, `NLS_LANG=GARBAGE_X.Y sqlplus -L zzc/zzc < /dev/null; echo "exit=$?"`);
    expect(out).toMatch(/^\nSQL\*Plus: Release 19\.0\.0\.0\.0 - Production on .+\nVersion 19\.\d+\.\d+\.\d+\.\d+\n\nCopyright \(c\) 1982, 2019, Oracle\.  All rights reserved\.\n\nERROR:\nORA-12705: Cannot access NLS data files or invalid environment specified\n\n\nSP2-0751: Unable to connect to Oracle\.  Exiting SQL\*Plus\nexit=1$/);
    for (const value of ['FRENCH.AL32UTF8.X', 'FRENCH_FRANCE_X', '.IBM37', 'BURMESE', '_GEORGIA', '.NOSUCHCS']) {
      expect(await shell(server, `NLS_LANG=${value} sqlplus -s -L zzc/zzc < /dev/null`), value)
        .toBe('ERROR:\nORA-12705: Cannot access NLS data files or invalid environment specified\n\n\nSP2-0751: Unable to connect to Oracle.  Exiting SQL*Plus');
    }
    expect(await shell(server, `NLS_LANG=GARBAGE sqlplus -s / as sysdba < /dev/null`)).toMatch(/^ERROR:\nORA-12705: Cannot access NLS data files or invalid environment specified\n/);
    expect(await shell(server, `printf 'connect zzc/zzc\\nshow user\\nexit\\n' | NLS_LANG=GARBAGE sqlplus -s /nolog`))
      .toBe('ERROR:\nORA-12705: Cannot access NLS data files or invalid environment specified\n\n\nUSER is ""');
    expect((await shell(server, `ls ${ADUMP}`)).trim()).toBe('');
    expect(await sysdba(server, ["SELECT COUNT(*) FROM unified_audit_trail WHERE return_code = 12705;"])).toEqual(['0']);
  });

  it('an EBCDIC, fixed-width or UTF-16 client character set stops SQL*Plus before its banner', async () => {
    const server = buildServer();
    for (const value of ['.AL16UTF16', '.WE8EBCDIC37', '.JA16SJISFIXED']) {
      expect(await shell(server, `NLS_LANG=${value} sqlplus -L zzc/zzc < /dev/null; echo "exit=$?"`), value)
        .toBe('Error 19 initializing SQL*Plus\nInvalid NLS character set for this OS environment\nexit=1');
    }
  });

  it('a bad NLS_DATE_FORMAT stops SQL*Plus with or without NLS_LANG, a bad timestamp format with NLS_LANG', async () => {
    const server = buildServer();
    await withUser(server);
    const dateFailure = 'SP2-0642: SQL*Plus internal error state 2021, context 1:1821:0\nUnsafe to proceed\nERROR:\nORA--0001: Message -1 not found;  product=RDBMS; facility=ORA\n\n\n';
    expect(await shell(server, `NLS_DATE_FORMAT=ZZZZ sqlplus -s -L zzc/zzc < /dev/null; echo "exit=$?"`))
      .toBe(`${dateFailure}SP2-0152: ORACLE may not be functioning properly\nexit=1`);
    expect(await shell(server, `NLS_LANG=AMERICAN_AMERICA.AL32UTF8 NLS_DATE_FORMAT=ZZZZ sqlplus -L zzc/zzc < /dev/null; echo "exit=$?"`))
      .toBe(`${dateFailure}\nSP2-0152: ORACLE may not be functioning properly\nexit=1`);
    expect(await shell(server, `NLS_LANG=AMERICAN_AMERICA.AL32UTF8 NLS_TIMESTAMP_FORMAT=ZZZZ sqlplus -L zzc/zzc < /dev/null; echo "exit=$?"`))
      .toBe('ERROR:\nORA-01821: date format not recognized\n\n\nSP2-0152: ORACLE may not be functioning properly\nexit=1');
    expect(await nlsOf(server, 'NLS_TIMESTAMP_FORMAT=ZZZZ')).toBe('AMERICAN|AMERICA|US7ASCII|DD-MON-RR|BINARY');
  });

  it('RMAN wraps ORA-12705 at target and stops before its banner on a bad date or timestamp format', async () => {
    const server = buildServer();
    const target = await shell(server, `su - oracle -c "printf 'exit;\\n' | NLS_LANG=GARBAGE rman target /; echo exit=\\$?"`);
    expect(target).toMatch(/RMAN-00554: initialization of internal recovery manager package failed\nRMAN-04005: error from target database: \nORA-12705: Cannot access NLS data files or invalid environment specified\nexit=1$/);
    const stack = 'RMAN-00571: ===========================================================\nRMAN-00569: =============== ERROR MESSAGE STACK FOLLOWS ===============\nRMAN-00571: ===========================================================\n';
    expect(await shell(server, `su - oracle -c "printf 'exit;\\n' | NLS_DATE_FORMAT=ZZZZ rman target /; echo exit=\\$?"`))
      .toBe(`${stack}RMAN-03999: Oracle error occurred while converting a date: ORA-01821: \nexit=1`);
    expect(await shell(server, `su - oracle -c "printf 'exit;\\n' | NLS_LANG=AMERICAN_AMERICA.AL32UTF8 NLS_TIMESTAMP_FORMAT=ZZZZ rman target /; echo exit=\\$?"`))
      .toBe(`${stack}RMAN-00600: internal error, arguments [3026] [1821] [] [] []\nexit=1`);
  });

  it('RMAN relays ORA-12705 for the first connection of its command line, after its full banner', async () => {
    const server = buildServer();
    await withUser(server);
    const banner = /^\nRecovery Manager: Release 19\.0\.0\.0\.0 - Production on .+\nVersion 19\.\d+\.\d+\.\d+\.\d+\n\nCopyright \(c\) 1982, 2019, Oracle and\/or its affiliates\.  All rights reserved\.\n\n/;
    const stack = 'RMAN-00571: ===========================================================\nRMAN-00569: =============== ERROR MESSAGE STACK FOLLOWS ===============\nRMAN-00571: ===========================================================\nRMAN-00554: initialization of internal recovery manager package failed\n';
    const refusal = 'ORA-12705: Cannot access NLS data files or invalid environment specified';
    const launch = (args: string) => shell(server, `su - oracle -c "NLS_LANG=XX rman ${args} < /dev/null; echo exit=\\$?"`);
    const catalog = await launch(`catalog zzc/zzc@${ORACLE_IP}:1521/ORCL`);
    expect(catalog).toMatch(banner);
    expect(catalog.replace(banner, '')).toBe(`${stack}RMAN-04004: error from recovery catalog database: ${refusal}\nexit=1`);
    expect((await launch('auxiliary /')).replace(banner, '')).toBe(`${stack}RMAN-04006: error from auxiliary database: ${refusal}\nexit=1`);
    expect((await launch(`target / catalog zzc/zzc@${ORACLE_IP}:1521/ORCL`)).replace(banner, '')).toBe(`${stack}RMAN-04005: error from target database: \n${refusal}\nexit=1`);
  });

  it('every CONNECT typed in an RMAN session fails with ORA-12705, relayed as 19c relays it', async () => {
    const server = buildServer();
    await withUser(server);
    const stack = 'RMAN-00571: ===========================================================\nRMAN-00569: =============== ERROR MESSAGE STACK FOLLOWS ===============\nRMAN-00571: ===========================================================\n';
    const refusal = 'ORA-12705: Cannot access NLS data files or invalid environment specified';
    const script = `connect target /\\nconnect catalog zzc/zzc@${ORACLE_IP}:1521/ORCL\\nconnect auxiliary /\\nexit\\n`;
    const output = await shell(server, `su - oracle -c "printf '${script}' | NLS_LANG=XX rman; echo exit=\\$?"`);
    expect(output).toContain(`${stack}${refusal}\n`);
    expect(output).toContain(`${stack}RMAN-04004: error from recovery catalog database: ${refusal}\n`);
    expect(output).toContain(`${stack}RMAN-04006: error from auxiliary database: ${refusal}\n`);
    expect(output).not.toContain('connected to');
    expect(output).toMatch(/Recovery Manager complete\.\nexit=1$/);
    expect(await shell(server, `su - oracle -c "printf 'exit\\n' | NLS_LANG=XX rman; echo exit=\\$?"`)).toMatch(/Recovery Manager complete\.\nexit=0$/);
  });

  it('an interactive rman in a terminal applies the same refusals and gives the shell back', async () => {
    reinstallDefaultShells();
    const server = buildServer();
    server.powerOn();
    const session = new LinuxTerminalSession('t', server);
    await session.init();
    const type = async (command: string): Promise<string[]> => {
      const before = session.lines.length;
      session.setInput(command);
      session.handleKey({ key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false });
      await new Promise((resolve) => setTimeout(resolve, 400));
      return session.lines.slice(before + 1).map((line) => line.text);
    };
    await type('export NLS_LANG=XX');
    const refused = await type('rman target /');
    expect(refused.slice(-3)).toEqual([
      'RMAN-00554: initialization of internal recovery manager package failed',
      'RMAN-04005: error from target database: ',
      'ORA-12705: Cannot access NLS data files or invalid environment specified',
    ]);
    expect(refused.some((line) => line.startsWith('Recovery Manager: Release 19.0.0.0.0 - Production on '))).toBe(true);
    expect(session.getPrompt()).not.toContain('RMAN>');
    expect(await type('echo $?')).toEqual(['1']);
    await type('unset NLS_LANG');
    expect(await type('NLS_DATE_FORMAT=ZZZZ rman')).toEqual([
      'RMAN-00571: ===========================================================',
      'RMAN-00569: =============== ERROR MESSAGE STACK FOLLOWS ===============',
      'RMAN-00571: ===========================================================',
      'RMAN-03999: Oracle error occurred while converting a date: ORA-01821: ',
    ]);
    expect(session.getPrompt()).not.toContain('RMAN>');
    await type('rman');
    expect(session.getPrompt()).toContain('RMAN>');
  });

  it('RMAN without NLS_LANG and with a valid NLS_LANG connects as before', async () => {
    const server = buildServer();
    for (const environment of ['', 'NLS_LANG=AMERICAN_AMERICA.AL32UTF8']) {
      expect(await shell(server, `su - oracle -c "printf 'exit;\\n' | ${environment} rman target /"`), environment).toMatch(/connected to target database: ORCL \(DBID=\d+\)/);
    }
  });

  it('a SYSDBA session without NLS_LANG takes the instance territory too', async () => {
    const server = buildServer();
    await restartWith(server, ["nls_territory='FRANCE'"]);
    expect(await sysdba(server, ["SELECT value FROM nls_session_parameters WHERE parameter = 'NLS_TERRITORY';"])).toEqual(['FRANCE']);
    expect(await sysdba(server, ["SELECT value FROM nls_instance_parameters WHERE parameter = 'NLS_TERRITORY';"])).toEqual(['FRANCE']);
  });

  it('V$SESSION_CONNECT_INFO of a SYSDBA session reports the client set too', async () => {
    const server = buildServer();
    const body = "SET HEADING OFF PAGESIZE 0\nSELECT DISTINCT client_charset FROM v$session_connect_info WHERE sid = SYS_CONTEXT('USERENV', 'SID');";
    expect(lines(await shell(server, `NLS_LANG=FRENCH_FRANCE.AL32UTF8 sqlplus -s / as sysdba <<'EOF'\n${body}\nEOF`))).toEqual(['AL32UTF8']);
    expect(lines(await shell(server, `sqlplus -s / as sysdba <<'EOF'\n${body}\nEOF`))).toEqual(['US7ASCII']);
  });
});
