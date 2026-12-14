/**
 * GRANT/REVOKE ... CONTAINER = ALL|CURRENT, statement-level triggers and SHOW ERRORS against Oracle Database Free 23.26.4 (docker), b101/b102 batteries: the CONTAINER clause is accepted (the simulator's PDBs share one
 * namespace, so ALL and CURRENT act alike); a statement-level trigger that reads :NEW/:OLD is created with compilation errors (PLS-00049: bad bind variable 'NEW.ZZ', at the bind's position in the block) and SHOW ERRORS
 * names it; SHOW ERRORS after a success message is preceded by a blank line.
 * Discrimination (git stash -- src/database): 5 of 6 cases fail before; the witness (a row-level trigger using :NEW) passes either way.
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

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nALTER SESSION SET CURRENT_SCHEMA = HR;\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');
const T = ['CREATE TABLE z_tt (a NUMBER);'];

describe('CONTAINER clause, bind variables of statement triggers, SHOW ERRORS', () => {
  it('WITNESS: a row-level trigger may read :NEW', async () => {
    expect(await sql(...T, 'CREATE OR REPLACE TRIGGER z_ok BEFORE INSERT ON z_tt FOR EACH ROW BEGIN :new.a := 1; END;', '/')).toContain('Trigger created.');
  });
  it('GRANT ... CONTAINER = ALL is accepted', async () => {
    const out = await sql('GRANT CREATE SESSION TO scott CONTAINER = ALL;');
    expect(out).not.toContain('ORA-00900');
    expect(out).toContain('Grant succeeded.');
  });
  it('REVOKE ... CONTAINER = CURRENT is accepted', async () => {
    const out = await sql('GRANT CREATE SESSION TO scott;', 'REVOKE CREATE SESSION FROM scott CONTAINER = CURRENT;');
    expect(out).toContain('Revoke succeeded.');
  });
  it('a row trigger reading an unknown :NEW column is created with compilation errors', async () => {
    const out = await sql(...T, 'CREATE OR REPLACE TRIGGER z_bad BEFORE INSERT ON z_tt FOR EACH ROW BEGIN :new.zz := 1; END;', '/');
    expect(out).toContain('Warning: Trigger created with compilation errors.');
  });
  it('SHOW ERRORS names the trigger and reports PLS-00049, after a blank line', async () => {
    const out = await sql(...T, 'CREATE OR REPLACE TRIGGER z_bad BEFORE INSERT ON z_tt FOR EACH ROW BEGIN :new.zz := 1; END;', '/', 'SHOW ERRORS');
    expect(out).toContain('Warning: Trigger created with compilation errors.\n\nErrors for TRIGGER Z_BAD:');
    expect(out).toContain("1/7      PLS-00049: bad bind variable 'NEW.ZZ'");
  });
  it('SHOW ERRORS of a procedure follows a blank line too', async () => {
    const out = await sql('CREATE OR REPLACE PROCEDURE z_bp AS BEGIN zzz; END;', '/', 'SHOW ERRORS');
    expect(out).toContain('Warning: Procedure created with compilation errors.\n\nErrors for PROCEDURE Z_BP:');
  });
});
