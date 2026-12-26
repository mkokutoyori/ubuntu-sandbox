/**
 * One session identity for SYS_CONTEXT('USERENV'), USERENV(), V$SESSION, V$SESSION_CONNECT_INFO and the audit trail.
 * Measured on Oracle 19c (19.9.1, container ora19x, non-CDB), bequeath and TCP sessions of SYS and of an ordinary user.
 *
 * Before the change:
 * - AUDSID was the SID, and so were SYS_CONTEXT SESSIONID and the audit trail's SESSIONID. Oracle draws it from the
 *   SYS.AUDSES$ sequence (cache 10000, max 2000000000, cycle), and every administrative connection gets 4294967295.
 * - V$SESSION.USER# and SCHEMA# were the SID too, where DBA_USERS and SYS_CONTEXT SESSION_USERID said 0 for SYS.
 * - SYS_CONTEXT returned a NUMBER for SID, SESSIONID, INSTANCE and CON_ID, and ignored its length argument.
 * - USERENV() accepted every SYS_CONTEXT attribute, typed SID as VARCHAR2(4000), returned NULL for ENTRYID and put
 *   the caret of ORA-02003 under the FROM.
 * - NETWORK_PROTOCOL was 'tcp' on a bequeath session.
 * - V$SESSION_CONNECT_INFO held one row carrying the listener address. It now holds one row per network service
 *   banner, with AUTHENTICATION_TYPE INTERNAL for an administrative connection.
 * - ORACLE_HOME and IS_APPLY_SERVER were NULL.
 * - The four background sessions were SYS with the PMON wait.
 * - DUMP printed Typ=96 for every string and for RAW.
 * - COLUMN ... FORMAT A40 printed a NUMBER as text instead of hashes.
 *
 * Discriminated with `git stash push -- src/database`: 19 of the 22 cases fail. Three pass either way:
 * - the WITNESS that SYS_CONTEXT SESSION_USER and USER agree (the lab works);
 * - the audit trail's SESSIONID equals V$SESSION.AUDSID: both were the SID before, both are the AUDSES$ value now;
 * - DUMP of a CHAR literal, which was already Typ=96.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask, MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { getOracleDatabase } from '@/terminal/commands/database';

const SERVER_IP = '10.20.0.1';
const CLIENT_IP = '10.20.0.2';
const ADMINISTRATIVE_AUDSID = '4294967295';

interface Lab { server: LinuxServer; client: LinuxServer }

function buildLab(): Lab {
  const server = new LinuxServer('linux-server', 'srv-oracle', 0, 0);
  const client = new LinuxServer('linux-server', 'client', 0, 0);
  new Cable('a').connect(server.getPort('eth0')!, client.getPort('eth0')!);
  server.getPorts()[0].configureIP(new IPAddress(SERVER_IP), new SubnetMask('255.255.255.0'));
  client.getPorts()[0].configureIP(new IPAddress(CLIENT_IP), new SubnetMask('255.255.255.0'));
  getOracleDatabase(server.id);
  return { server, client };
}

function script(lines: string[]): string {
  return ['SET LINESIZE 200 PAGESIZE 100 FEEDBACK OFF HEADING OFF', ...lines, 'EXIT'].join('\n');
}

async function sysdba(server: LinuxServer, lines: string[]): Promise<string> {
  return String(await server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${script(lines)}\nEOF`));
}

async function connectAs(host: LinuxServer, credentials: string, lines: string[]): Promise<string> {
  return String(await host.executeCommand(`sqlplus -s ${credentials} <<'EOF'\n${script(lines)}\nEOF`));
}

function values(out: string): string[] {
  return out.split('\n').map(line => line.trim()).filter(line => line !== '');
}

async function withUser(server: LinuxServer): Promise<void> {
  await sysdba(server, ['CREATE USER zzc IDENTIFIED BY "Zz_pass1";', 'GRANT CREATE SESSION, SELECT ANY DICTIONARY TO zzc;']);
}

const IDENTITY = "SELECT sys_context('USERENV','SESSIONID') || '|' || (SELECT audsid || '|' || user# || '|' || schema# FROM v$session WHERE sid = sys_context('USERENV','SID')) || '|' || userenv('SESSIONID') || '|' || (SELECT user_id FROM all_users WHERE username = USER) FROM dual;";
const NETWORK = "SELECT nvl(sys_context('USERENV','NETWORK_PROTOCOL'),'<null>') || '|' || nvl(sys_context('USERENV','IP_ADDRESS'),'<null>') || '|' || sys_context('USERENV','AUTHENTICATION_METHOD') FROM dual;";
const BANNERS = "SELECT authentication_type || '|' || network_service_banner FROM v$session_connect_info WHERE sid = sys_context('USERENV','SID');";

beforeEach(() => {
  resetCounters();
  MACAddress.resetCounter();
  resetDeviceCounters();
  Logger.reset();
  EquipmentRegistry.resetInstance();
});

describe('SYS_CONTEXT and USERENV types, as on 19c', () => {
  it('WITNESS: SYS_CONTEXT SESSION_USER and USER agree', async () => {
    const { server } = buildLab();
    expect(values(await sysdba(server, ["SELECT sys_context('USERENV','SESSION_USER') || '=' || USER FROM dual;"]))).toEqual(['SYS=SYS']);
  });

  it('SYS_CONTEXT returns VARCHAR2 even for a numeric attribute', async () => {
    const { server } = buildLab();
    const out = values(await sysdba(server, [
      "SELECT dump(sys_context('USERENV','SID')) FROM dual;",
      "SELECT dump(sys_context('USERENV','CON_ID')) FROM dual;",
      "SELECT dump(sys_context('USERENV','INSTANCE')) FROM dual;",
    ]));
    expect(out.map(line => line.slice(0, 6))).toEqual(['Typ=1 ', 'Typ=1 ', 'Typ=1 ']);
  });

  it('USERENV returns NUMBER for SID, SESSIONID, INSTANCE and ENTRYID, and ENTRYID is 0', async () => {
    const { server } = buildLab();
    const out = values(await sysdba(server, [
      "SELECT substr(dump(userenv('SID')),1,6) || substr(dump(userenv('SESSIONID')),1,6) || substr(dump(userenv('INSTANCE')),1,6) FROM dual;",
      "SELECT userenv('ENTRYID') FROM dual;",
    ]));
    expect(out).toEqual(['Typ=2 Typ=2 Typ=2', '0']);
  });

  it('USERENV refuses an attribute only SYS_CONTEXT knows, the caret under the argument', async () => {
    const { server } = buildLab();
    const out = await sysdba(server, ["SELECT userenv('SESSION_USER') FROM dual;"]);
    expect(out).toContain("SELECT userenv('SESSION_USER') FROM dual\n               *\nERROR at line 1:\nORA-02003: invalid USERENV parameter");
  });

  it('a view on USERENV(\'SID\') describes the column as NUMBER', async () => {
    const { server } = buildLab();
    const out = await sysdba(server, ["CREATE VIEW zz_ctx AS SELECT userenv('SID') i FROM dual;", 'DESCRIBE zz_ctx']);
    expect(out).toMatch(/\n I\s+NUMBER\n/);
  });

  it('the length argument truncates, falls back to 256 outside 1..4000, and NULL gives NULL', async () => {
    const { server } = buildLab();
    const out = values(await sysdba(server, [
      "SELECT sys_context('USERENV','CURRENT_USER',2) || '|' || sys_context('USERENV','CURRENT_USER',2.7) || '|' || sys_context('USERENV','CURRENT_USER',0) || '|' || sys_context('USERENV','CURRENT_USER',-1) || '|' || sys_context('USERENV','CURRENT_USER',5000) || '|' || nvl(sys_context('USERENV','CURRENT_USER',NULL),'<null>') FROM dual;",
    ]));
    expect(out).toEqual(['SY|SY|SYS|SYS|SYS|<null>']);
  });

  it('a non-numeric length raises ORA-01722 under the argument', async () => {
    const { server } = buildLab();
    const out = await sysdba(server, ["SELECT sys_context('USERENV','CON_ID','x') FROM dual;"]);
    expect(out).toContain("SELECT sys_context('USERENV','CON_ID','x') FROM dual\n                                      *\nERROR at line 1:\nORA-01722: invalid number");
  });

  it('a NULL namespace or attribute gives NULL, not an error', async () => {
    const { server } = buildLab();
    const out = values(await sysdba(server, ["SELECT nvl(sys_context(NULL,'SID'),'<null>') || '|' || nvl(sys_context('USERENV',NULL),'<null>') FROM dual;"]));
    expect(out).toEqual(['<null>|<null>']);
  });

  it('ORACLE_HOME is the home of the instance and IS_APPLY_SERVER is FALSE', async () => {
    const { server } = buildLab();
    const home = String(await server.executeCommand("su - oracle -c 'echo $ORACLE_HOME'")).trim();
    const out = values(await sysdba(server, ["SELECT sys_context('USERENV','ORACLE_HOME') || '|' || sys_context('USERENV','IS_APPLY_SERVER') FROM dual;"]));
    expect(out).toEqual([`${home}|FALSE`]);
  });
});

describe('one auditing session id', () => {
  it('SYS: AUDSID 4294967295 everywhere, USER# and SCHEMA# 0 as in DBA_USERS', async () => {
    const { server } = buildLab();
    expect(values(await sysdba(server, [IDENTITY]))).toEqual([`${ADMINISTRATIVE_AUDSID}|${ADMINISTRATIVE_AUDSID}|0|0|${ADMINISTRATIVE_AUDSID}|0`]);
  });

  it('an ordinary user: AUDSID from SYS.AUDSES$, the same in SYS_CONTEXT, V$SESSION and USERENV, USER# from DBA_USERS', async () => {
    const { server } = buildLab();
    await withUser(server);
    const userId = values(await sysdba(server, ["SELECT user_id FROM dba_users WHERE username = 'ZZC';"]))[0];
    const [identity] = values(await connectAs(server, 'zzc/Zz_pass1', [IDENTITY]));
    const [audsid, viewAudsid, userNumber, schemaNumber, legacy, catalogId] = identity.split('|');
    expect(Number(audsid)).toBeGreaterThan(0);
    expect(audsid).not.toBe(ADMINISTRATIVE_AUDSID);
    expect([viewAudsid, legacy]).toEqual([audsid, audsid]);
    expect([userNumber, schemaNumber, catalogId]).toEqual([userId, userId, userId]);
  });

  it('two sessions take consecutive values of SYS.AUDSES$, whose definition DBA_SEQUENCES shows', async () => {
    const { server } = buildLab();
    await withUser(server);
    const first = Number(values(await connectAs(server, 'zzc/Zz_pass1', ["SELECT sys_context('USERENV','SESSIONID') FROM dual;"]))[0]);
    const second = Number(values(await connectAs(server, 'zzc/Zz_pass1', ["SELECT sys_context('USERENV','SESSIONID') FROM dual;"]))[0]);
    expect(second).toBe(first + 1);
    const definition = values(await sysdba(server, ["SELECT sequence_owner || ' ' || min_value || ' ' || max_value || ' ' || increment_by || ' ' || cycle_flag || ' ' || cache_size FROM dba_sequences WHERE sequence_name = 'AUDSES$';"]));
    expect(definition).toEqual(['SYS 1 2000000000 1 Y 10000']);
  });

  it('the audit trail records the AUDSID of the session as its SESSIONID', async () => {
    const { server } = buildLab();
    await withUser(server);
    await sysdba(server, ['AUDIT SESSION;']);
    const audsid = values(await connectAs(server, 'zzc/Zz_pass1', ["SELECT sys_context('USERENV','SESSIONID') FROM dual;"]))[0];
    const trail = values(await sysdba(server, ["SELECT sessionid FROM dba_audit_session WHERE username = 'ZZC' AND action_name = 'LOGON';"]));
    expect(trail).toEqual([audsid]);
  });
});

describe('the transport decides the network attributes and the service banners', () => {
  it('bequeath SYSDBA: no protocol, no address, OS method, four banners, INTERNAL', async () => {
    const { server } = buildLab();
    const out = values(await sysdba(server, [NETWORK, BANNERS]));
    expect(out).toEqual([
      '<null>|<null>|OS',
      'INTERNAL|Oracle Bequeath NT Protocol Adapter for Linux: Version 19.0.0.0.0 - Production',
      'INTERNAL|Authentication service for Linux: Version 19.0.0.0.0 - Production',
      'INTERNAL|Encryption service for Linux: Version 19.0.0.0.0 - Production',
      'INTERNAL|Crypto-checksumming service for Linux: Version 19.0.0.0.0 - Production',
    ]);
  });

  it('bequeath ordinary user: DATABASE in every banner row', async () => {
    const { server } = buildLab();
    await withUser(server);
    const out = values(await connectAs(server, 'zzc/Zz_pass1', [NETWORK, BANNERS]));
    expect(out[0]).toBe('<null>|<null>|PASSWORD');
    expect(out.slice(1).map(line => line.split('|')[0])).toEqual(['DATABASE', 'DATABASE', 'DATABASE', 'DATABASE']);
  });

  it('over TCP from another machine: tcp, the client address, three banners led by the TCP/IP adapter', async () => {
    const { server, client } = buildLab();
    await withUser(server);
    const out = values(await connectAs(client, `zzc/Zz_pass1@${SERVER_IP}:1521/ORCL`, [NETWORK, BANNERS]));
    expect(out).toEqual([
      `tcp|${CLIENT_IP}|PASSWORD`,
      'DATABASE|TCP/IP NT Protocol Adapter for Linux: Version 19.0.0.0.0 - Production',
      'DATABASE|Encryption service for Linux: Version 19.0.0.0.0 - Production',
      'DATABASE|Crypto-checksumming service for Linux: Version 19.0.0.0.0 - Production',
    ]);
  });

  it('SYSDBA over TCP: PASSWORD method, INTERNAL, AUDSID 4294967295', async () => {
    const { server, client } = buildLab();
    const out = values(await connectAs(client, `sys/oracle@${SERVER_IP}:1521/ORCL as sysdba`, [
      NETWORK,
      "SELECT DISTINCT authentication_type FROM v$session_connect_info WHERE sid = sys_context('USERENV','SID');",
      "SELECT sys_context('USERENV','SESSIONID') FROM dual;",
    ]));
    expect(out).toEqual([`tcp|${CLIENT_IP}|PASSWORD`, 'INTERNAL', ADMINISTRATIVE_AUDSID]);
  });
});

describe('V$SESSION background rows, as on 19c', () => {
  it('the background processes have no user, their own idle wait and the background consumer group', async () => {
    const { server } = buildLab();
    const out = values(await sysdba(server, ["SELECT nvl(username,'<null>') || '|' || substr(program, instr(program,'(')) || '|' || event || '|' || resource_consumer_group FROM v$session WHERE type = 'BACKGROUND' ORDER BY sid;"]));
    expect(out).toEqual([
      '<null>|(PMON)|pmon timer|_ORACLE_BACKGROUND_GROUP_',
      '<null>|(SMON)|smon timer|_ORACLE_BACKGROUND_GROUP_',
      '<null>|(DBW0)|rdbms ipc message|_ORACLE_BACKGROUND_GROUP_',
      '<null>|(LGWR)|rdbms ipc message|_ORACLE_BACKGROUND_GROUP_',
      '<null>|(CKPT)|rdbms ipc message|_ORACLE_BACKGROUND_GROUP_',
      '<null>|(RECO)|rdbms ipc message|_ORACLE_BACKGROUND_GROUP_',
      '<null>|(DBRM)|rdbms ipc message|_ORACLE_BACKGROUND_GROUP_',
      '<null>|(SVCB)|wait for unread message on broadcast channel|_ORACLE_BACKGROUND_GROUP_',
      '<null>|(MMON)|rdbms ipc message|_ORACLE_BACKGROUND_GROUP_',
      '<null>|(MMNL)|rdbms ipc message|_ORACLE_BACKGROUND_GROUP_',
    ]);
  });
});

describe('DUMP reads the static type, as on 19c', () => {
  it('a VARCHAR2 column, a function returning VARCHAR2 and SUBSTR of a literal are Typ=1', async () => {
    const { server } = buildLab();
    const out = values(await sysdba(server, [
      'SELECT dump(dummy) FROM dual;',
      "SELECT dump(substr('abc',1,1)) FROM dual;",
      'SELECT dump(to_char(12)) FROM dual;',
    ]));
    expect(out).toEqual(['Typ=1 Len=1: 88', 'Typ=1 Len=1: 97', 'Typ=1 Len=2: 49,50']);
  });

  it('a CHAR literal stays Typ=96', async () => {
    const { server } = buildLab();
    expect(values(await sysdba(server, ["SELECT dump('X') FROM dual;"]))).toEqual(['Typ=96 Len=1: 88']);
  });

  it('RAW is Typ=23 with its bytes, and the character set is named for VARCHAR2 too', async () => {
    const { server } = buildLab();
    const out = values(await sysdba(server, [
      "SELECT dump(hextoraw('AB12')) FROM dual;",
      "SELECT dump(hextoraw('AB12'),16) FROM dual;",
      "SELECT substr(dump(sys_guid()),1,14) FROM dual;",
      'SELECT dump(dummy,1010) FROM dual;',
    ]));
    expect(out).toEqual(['Typ=23 Len=2: 171,18', 'Typ=23 Len=2: ab,12', 'Typ=23 Len=16:', 'Typ=1 Len=1 CharacterSet=AL32UTF8: 88']);
  });
});

describe('SQL*Plus COLUMN FORMAT A on a NUMBER, as on 19c', () => {
  it('prints hashes across the number width', async () => {
    const { server } = buildLab();
    const out = String(await server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nSET LINESIZE 200 PAGESIZE 100\nCOLUMN a FORMAT A40\nSELECT 7 a FROM dual;\nEXIT\nEOF`));
    expect(out).toContain('\n         A\n----------\n##########\n');
  });
});
