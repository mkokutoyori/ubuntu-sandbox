/**
 * Trigger and EXEC errors measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b72/b73: CREATE TRIGGER on a table that does not exist is ORA-00942 (caret under the table, the trigger is not created), and EXEC of a stored procedure with too many arguments is the PLS-00306 block error of an anonymous block.
 * Discrimination (git stash -- src/database): 2 of 3 cases fail before; the witness (EXEC with the right arguments) passes either way.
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


const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\n${lines.join('\n')}\nEXIT\nEOF`);

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table, create trigger, create procedure to c##z_t;', 'connect c##z_t/x', 'create or replace procedure p1 (a in number) is begin null; end;', '/', ...lines);

describe('19c triggers and EXEC', () => {
  it('WITNESS: EXEC with the right arguments', async () => {
    expect(await lab('exec p1(1)')).toContain('PL/SQL procedure successfully completed.');
  });
  it('EXEC with too many arguments', async () => {
    expect(await lab('exec p1(1,2)')).toContain("BEGIN p1(1,2); END;\n\n      *\nERROR at line 1:\nORA-06550: line 1, column 7:\nPLS-00306: wrong number or types of arguments in call to 'P1'");
  });
  it('trigger on a missing table', async () => {
    const out = await lab('create or replace trigger trg2 before insert on nope for each row begin null; end;', '/');
    expect(out).toContain('create or replace trigger trg2 before insert on nope for each row begin null; end;\n' + ' '.repeat(48) + '*\nERROR at line 1:\nORA-00942: table or view does not exist');
  });
});
