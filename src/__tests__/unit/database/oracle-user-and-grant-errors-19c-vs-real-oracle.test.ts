/**
 * User, role and grant errors measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b56: ORA-00988 for IDENTIFIED BY with no password (caret at the end), ORA-01741 with the caret under the empty quoted name, a missing profile (ORA-02380) is
 * reported before the name conflict (ORA-01920), ORA-01919 "role 'X' does not exist", ORA-01951 "ROLE 'X' not granted to 'Y'" and ORA-01927 "cannot REVOKE privileges you did not grant".
 * Discrimination (git stash -- src/database): 5 of 6 cases fail before (the 01927 case is part of one of them); the witness (CREATE ROLE) passes either way.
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

const lab = (...lines: string[]) => sql('set linesize 200', 'create user c##z_t identified by x;', 'create role c##z_r;', ...lines);
const caret = (statement: string, column: number, error: string) => `${statement}\n${' '.repeat(column)}*\nERROR at line 1:\n${error}`;

describe('19c user, role and grant errors', () => {
  it('WITNESS: a role is created', async () => {
    expect(await lab()).toContain('Role created.');
  });
  it('IDENTIFIED BY with no password is ORA-00988', async () => {
    expect(await lab('create user c##z_h identified by;')).toContain(caret('create user c##z_h identified by', 31, 'ORA-00988: missing or invalid password(s)'));
  });
  it('an empty quoted user name points at the quote', async () => {
    expect(await lab('create user "" identified by x;')).toContain(caret('create user "" identified by x', 12, 'ORA-01741: illegal zero-length identifier'));
  });
  it('a missing profile comes before the name conflict', async () => {
    expect(await lab('create user c##z_t identified by x profile nosuch;')).toContain('ORA-02380: profile NOSUCH does not exist');
  });
  it('ORA-01919 is lower case without a period', async () => {
    expect(await lab('grant nosuchrole to c##z_t;')).toContain("ORA-01919: role 'NOSUCHROLE' does not exist\n");
  });
  it('ORA-01951 and ORA-01927', async () => {
    const out = await lab('revoke c##z_r from c##z_t;', 'revoke select on sys.dual from c##z_r;');
    expect(out).toContain("ORA-01951: ROLE 'C##Z_R' not granted to 'C##Z_T'");
    expect(out).toContain('ORA-01927: cannot REVOKE privileges you did not grant');
  });
});
