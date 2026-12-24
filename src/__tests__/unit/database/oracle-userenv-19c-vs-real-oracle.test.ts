/*
 * Measured on Oracle 19c EE 19.9 (ORCLCDB) with sys_context('userenv', ...) and v$session:
 * a local "/ as sysdba" session answers AUTHENTICATION_METHOD=OS and AUTHENTICATED_IDENTITY=<os user>;
 * SESSION_USERID, CURRENT_USERID and CURRENT_SCHEMAID are the account ids of dba_users (SYS is 0), not the sid;
 * CURRENT_EDITION_NAME is ORA$BASE, DATABASE_ROLE PRIMARY, SCHEDULER_JOB N, PLATFORM_SLASH /, FG_JOB_ID 0,
 * IS_DG_ROLLING_UPGRADE FALSE, IP_ADDRESS NULL on a bequeath session; MODULE and CLIENT_PROGRAM_NAME and
 * v$session.program read "sqlplus@host (TNS V1-V3)".
 * Before the fix 5 of 6 cases fail; the witness (SESSION_USER) passes either way.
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


const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);


const one = async (parameter: string) => (await sql(`select 'v='||nvl(sys_context('userenv','${parameter}'),'<null>')||'=' from dual;`)).match(/v=(.*?)=/)?.[1];

describe('USERENV against 19c', () => {
  it('SESSION_USER (witness)', async () => { expect(await one('SESSION_USER')).toBe('SYS'); });
  it('administrator session authenticates by OS', async () => {
    expect(await one('AUTHENTICATION_METHOD')).toBe('OS');
    expect(await one('AUTHENTICATED_IDENTITY')).not.toBe('SYS');
  });
  it('account ids come from the dictionary', async () => {
    expect(await one('SESSION_USERID')).toBe('0');
    expect(await one('CURRENT_SCHEMAID')).toBe('0');
  });
  it('constants of a primary database', async () => {
    expect(await one('CURRENT_EDITION_NAME')).toBe('ORA$BASE');
    expect(await one('DATABASE_ROLE')).toBe('PRIMARY');
    expect(await one('SCHEDULER_JOB')).toBe('N');
    expect(await one('PLATFORM_SLASH')).toBe('/');
    expect(await one('FG_JOB_ID')).toBe('0');
    expect(await one('IS_DG_ROLLING_UPGRADE')).toBe('FALSE');
  });
  it('empty values are NULL', async () => { expect(await one('IP_ADDRESS')).toBe('<null>'); });
  it('module and program of sqlplus', async () => {
    expect(await one('MODULE')).toMatch(/^sqlplus@.* \(TNS V1-V3\)$/);
    expect(await one('CLIENT_PROGRAM_NAME')).toMatch(/^sqlplus@.* \(TNS V1-V3\)$/);
  });
});
