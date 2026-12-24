/**
 * DBA_SOURCE text against the statement that created the unit, measured on Oracle Database Free 23.26.4 (docker) with one script run on both sides: Oracle stores the unit from its
 * keyword (the "create or replace" prefix removed), blanks out the owner qualifier of a procedure, function or package name without moving the rest, keeps every line as typed
 * (indentation included) and ends the last line with the semicolon. The simulator stored the whole statement, trimmed each line and dropped the final semicolon.
 * Discrimination (git stash of the tracked sources, 4 cases): 3 fall before the fix; the witness is a unit created without an owner qualifier.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

let server: LinuxServer;

beforeEach(() => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const textOf = async (name: string, type: string, owner = 'SYSTEM') => (await sql('SET PAGESIZE 0', 'SET LINESIZE 200', 'SET HEADING OFF', `SELECT text FROM dba_source WHERE owner = '${owner}' AND name = '${name}' AND type = '${type}' ORDER BY line;`))
  .split('\n').filter(line => !/^(\d+ rows? selected\.|Disconnected)/.test(line) && line.trim() !== '' || /^\s/.test(line)).join('\n');

describe('DBA_SOURCE text', () => {
  it('a procedure starts at its keyword, blanks the owner, keeps indentation and ends with a semicolon', async () => {
    await sql('create or replace procedure system.p1 as', 'begin', '  null;', 'end;', '/');
    const text = await textOf('P1', 'PROCEDURE');
    expect(text).toContain('procedure        p1 as');
    expect(text).toContain('  null;');
    expect(text).toMatch(/^end;/m);
    expect(text).not.toMatch(/create or replace/i);
  });

  it('a function keeps its end label and a semicolon', async () => {
    await sql('create or replace function system.f1(x number) return number is', 'begin', '  return x * 2;', 'end f1;', '/');
    const text = await textOf('F1', 'FUNCTION');
    expect(text).toContain('function        f1(x number) return number is');
    expect(text).toMatch(/^end f1;/m);
  });

  it('a package specification and body are stored from their keywords', async () => {
    await sql('create or replace package system.pk as', '  procedure a;', 'end pk;', '/', 'create or replace package body system.pk as', '  procedure a is begin null; end;', 'end pk;', '/');
    expect(await textOf('PK', 'PACKAGE')).toContain('package        pk as');
    expect(await textOf('PK', 'PACKAGE BODY')).toContain('package body        pk as');
  });

  it('a unit created without an owner qualifier has no blank gap (witness)', async () => {
    await sql('create or replace procedure p2 as', 'begin', '  null;', 'end;', '/');
    expect(await textOf('P2', 'PROCEDURE', 'SYS')).toContain('procedure p2 as');
  });
});
