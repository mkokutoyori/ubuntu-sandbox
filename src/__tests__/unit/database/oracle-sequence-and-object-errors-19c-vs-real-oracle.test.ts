/**
 * Sequence and object error texts measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b40/b48: ORA-04004 "MINVALUE must be less than MAXVALUE", ORA-04008 "START WITH cannot be more than MAXVALUE", ORA-04002 "INCREMENT must be a non-zero integer",
 * ORA-04005 "INCREMENT must be less than MAXVALUE minus MINVALUE", ORA-04043 "object X does not exist" (lower-case, no final period), and the PL/SQL continuation list after an expression has no 23ai vector operators.
 * Discrimination (git stash -- src/database): 5 of 6 cases fail before; the witness (a valid sequence) passes either way.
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

const lab = (...lines: string[]) => sql('set linesize 200', 'create user c##z_t identified by x quota unlimited on users;', 'grant create session, create sequence, create procedure to c##z_t;', 'connect c##z_t/x', ...lines);

describe('19c sequence and object errors', () => {
  it('WITNESS: a valid sequence is created', async () => {
    expect(await lab('create sequence s1 minvalue 1 maxvalue 10;')).toContain('Sequence created.');
  });
  it('ORA-04004', async () => {
    expect(await lab('create sequence s1 minvalue 10 maxvalue 5;')).toContain('ORA-04004: MINVALUE must be less than MAXVALUE');
  });
  it('ORA-04008', async () => {
    expect(await lab('create sequence s1 start with 20 maxvalue 10;')).toContain('ORA-04008: START WITH cannot be more than MAXVALUE');
  });
  it('ORA-04002', async () => {
    expect(await lab('create sequence s1 increment by 0;')).toContain('ORA-04002: INCREMENT must be a non-zero integer');
  });
  it('ORA-04005', async () => {
    expect(await lab('create sequence s1 minvalue 1 maxvalue 10 increment by 20;')).toContain('ORA-04005: INCREMENT must be less than MAXVALUE minus MINVALUE');
  });
  it('ORA-04043 and the expression continuation list', async () => {
    const out = await lab('drop procedure nope;', 'create or replace procedure p2 as begin x := 1 +; end;', '/', 'show errors');
    expect(out).toContain('ORA-04043: object NOPE does not exist\n');
    expect(out).not.toContain('<=>');
  });
});
