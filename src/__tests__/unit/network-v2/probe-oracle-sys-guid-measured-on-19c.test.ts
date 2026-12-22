/**
 * SYS_GUID() as Oracle 19c (19.9.1, container ora19x, Linux x86-64) builds it.
 *
 * Measured: DUMP(SYS_GUID()) is 'Typ=23 Len=16' (RAW), VSIZE 16, LENGTH 32 (the RAW read as hex), and inserting it in a
 * VARCHAR2(10) fails with ORA-12899 (actual: 32). The sixteen bytes, over nine sessions:
 * - bytes 0-5: a 48-bit counter, (host clock in microseconds + 2^32) mod 2^48 at the first call of the process (the
 *   measured gap to SYS_EXTRACT_UTC(SYSTIMESTAMP) of the same statement was 59 to 71 microseconds), then one more per
 *   call, across statements: four calls in a row gave ...D866, D867, D868, D869, the next query ...D86A;
 * - bytes 6-7: the low 16 bits of the OS pid of the server process, V$PROCESS.SPID (6488 -> 1958, 6506 -> 196A);
 * - bytes 8-9: E063, the same in every process of the instance;
 * - bytes 10-13: the host IPv4 address in little-endian order (172.17.0.2 -> 020011AC);
 * - bytes 14-15: constant within a process, different from one process to the next, and matching none of CRC-16
 *   (ARC, MODBUS, CCITT), CRC-32 or an XOR of the other bytes; the simulator draws it once per process.
 * VSIZE of any RAW is its byte count (VSIZE(HEXTORAW('ABCD')) = 2).
 *
 * The simulator returned 32 random hexadecimal characters as a VARCHAR2, from two copies of the same line
 * (ScalarFunctionEvaluator and the systemFunctions bundle), and VSIZE counted the characters of a RAW.
 *
 * Discriminated with `git stash push -- src/database`: 5 of the 8 cases fail. Three pass either way:
 * - the WITNESS that LENGTH(SYS_GUID()) is 32, which a 32-character string also gave;
 * - the insert into VARCHAR2(10) refused with ORA-12899 (actual: 32), for the same reason;
 * - the RAW(16) column, which converted the 32 hexadecimal characters to RAW on insert.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { IPAddress, SubnetMask, MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { getOracleDatabase } from '@/terminal/commands/database';

const SERVER_IP = '10.20.0.1';

function buildServer(): LinuxServer {
  const server = new LinuxServer('linux-server', 'srv-oracle', 0, 0);
  server.getPorts()[0].configureIP(new IPAddress(SERVER_IP), new SubnetMask('255.255.255.0'));
  getOracleDatabase(server.id);
  return server;
}

async function sys(server: LinuxServer, lines: string[]): Promise<string[]> {
  const body = ['SET LINESIZE 300 PAGESIZE 0 FEEDBACK OFF HEADING OFF SERVEROUTPUT ON', ...lines, 'EXIT'].join('\n');
  const out = String(await server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${body}\nEOF`));
  return out.split('\n').map(line => line.trim()).filter(line => line !== '');
}

const GUID = /^[0-9A-F]{32}$/;
const MY_SPID = "SELECT p.spid FROM v$process p, v$session s WHERE p.addr = s.paddr AND s.sid = SYS_CONTEXT('USERENV','SID');";

beforeEach(() => {
  resetCounters();
  MACAddress.resetCounter();
  resetDeviceCounters();
  Logger.reset();
  EquipmentRegistry.resetInstance();
});

describe('SYS_GUID() as 19c builds it', () => {
  it('WITNESS: LENGTH(SYS_GUID()) is 32', async () => {
    expect(await sys(buildServer(), ['SELECT LENGTH(SYS_GUID()) FROM dual;'])).toEqual(['32']);
  });

  it('is a RAW of 16 bytes: DUMP Typ=23 Len=16, VSIZE 16, and VSIZE of any RAW counts bytes', async () => {
    const [dump, sizes] = await sys(buildServer(), [
      'SELECT DUMP(SYS_GUID()) FROM dual;',
      "SELECT VSIZE(SYS_GUID()) || ' ' || VSIZE(HEXTORAW('ABCD')) FROM dual;",
    ]);
    expect(dump).toMatch(/^Typ=23 Len=16: (\d+,){15}\d+$/);
    expect(sizes).toBe('16 2');
  });

  it('a VARCHAR2(10) refuses it with ORA-12899 (actual: 32)', async () => {
    const out = await sys(buildServer(), ['CREATE TABLE zz_g (c VARCHAR2(10));', 'INSERT INTO zz_g VALUES (SYS_GUID());']);
    expect(out).toContain('ORA-12899: value too large for column "SYS"."ZZ_G"."C" (actual: 32, maximum: 10)');
  });

  it('a RAW(16) column keeps it as RAW', async () => {
    const out = await sys(buildServer(), ['CREATE TABLE zz_r (r RAW(16));', 'INSERT INTO zz_r VALUES (SYS_GUID());', 'SELECT DUMP(r) FROM zz_r;']);
    expect(out.at(-1)).toMatch(/^Typ=23 Len=16: /);
  });

  it('the first 48 bits count one per call across statements, the other bytes stay', async () => {
    const guids = await sys(buildServer(), [
      'SELECT SYS_GUID() FROM dual CONNECT BY LEVEL <= 3;',
      'SELECT SYS_GUID() FROM dual;',
    ]);
    expect(guids).toHaveLength(4);
    expect(guids.every(guid => GUID.test(guid))).toBe(true);
    const counters = guids.map(guid => parseInt(guid.slice(0, 12), 16));
    expect(counters.map(counter => counter - counters[0])).toEqual([0, 1, 2, 3]);
    expect(new Set(guids.map(guid => guid.slice(12))).size).toBe(1);
  });

  it('bytes 6-7 are the server process SPID, bytes 8-9 E063, bytes 10-13 the host address in little-endian order', async () => {
    const server = buildServer();
    const [guid, spid] = await sys(server, ['SELECT SYS_GUID() FROM dual;', MY_SPID]);
    expect(guid.slice(12, 16)).toBe((Number(spid) & 0xffff).toString(16).toUpperCase().padStart(4, '0'));
    expect(guid.slice(16, 20)).toBe('E063');
    expect(guid.slice(20, 28)).toBe('0100140A');
    const [other, otherSpid] = await sys(server, ['SELECT SYS_GUID() FROM dual;', MY_SPID]);
    expect(otherSpid).not.toBe(spid);
    expect(other.slice(12, 16)).toBe((Number(otherSpid) & 0xffff).toString(16).toUpperCase().padStart(4, '0'));
  });

  it('the first counter of a process is the host clock in microseconds plus 2^32, modulo 2^48', async () => {
    const [line] = await sys(buildServer(), [
      "SELECT SYS_GUID() || ' ' || TO_CHAR(SYS_EXTRACT_UTC(SYSTIMESTAMP), 'YYYY-MM-DD\"T\"HH24:MI:SS.FF6') FROM dual;",
    ]);
    const [guid, utc] = line.split(' ');
    const micros = Date.parse(`${utc.slice(0, 23)}Z`) * 1000 + Number(utc.slice(23, 26));
    const expected = (micros % 2 ** 48 + 2 ** 32) % 2 ** 48;
    expect(Math.abs(parseInt(guid.slice(0, 12), 16) - expected)).toBeLessThan(1_000_000);
  });

  it('PL/SQL gets the same RAW', async () => {
    const out = await sys(buildServer(), [
      'DECLARE v RAW(16) := SYS_GUID(); BEGIN DBMS_OUTPUT.PUT_LINE(RAWTOHEX(v) || \' \' || UTL_RAW.LENGTH(v)); END;',
      '/',
    ]);
    expect(out[0]).toMatch(/^[0-9A-F]{16}E0630100140A[0-9A-F]{4} 16$/);
  });
});
