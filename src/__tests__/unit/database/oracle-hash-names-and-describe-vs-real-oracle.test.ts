/**
 * Stored units and types whose name carries a # (the `c##` of a common user, batteries b119): DROP PROCEDURE / FUNCTION / PACKAGE and CREATE / DROP TYPE read the name with `\w+` and stopped at the first `#` (`ORA-04043: object C does not exist`
 * for `drop procedure c##dsp`); the patterns of OracleDatabase now accept [\w$#]. DESCRIBE of an object type lists its attributes (`A NUMBER`, `B VARCHAR2(5)`), INTERVAL DAY(3) TO SECOND(4) and INTERVAL YEAR(4) TO MONTH
 * keep their precisions in the column type and in DESCRIBE (the parser lost them: `Expected keyword 'TO'` after `DAY(3)`).
 * Not closed (TODO.md): DESC of an XMLTYPE column (`XMLTYPE STORAGE TRANSPORTABLE BINARY` on the real box, version dependent), the column list of DESC USER_TABLES (an OWNER column and no NOT NULL marks here), the 23ai wording of ORA-04043.
 * Discrimination (git stash -- src/database): 3 of 3 cases fail before.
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

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset pagesize 0 linesize 200\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (out: string) => out.split('\n').map(line => line.replace(/\s+/g, ' ').trim());

describe('names with a #', () => {
  it('DROP PROCEDURE, FUNCTION and PACKAGE find the unit', async () => {
    const out = await sql('create procedure c##dsp is begin null; end;', '/', 'create function c##dsf return number is begin return 1; end;', '/', 'create package c##dspk is g number; end;', '/', 'drop procedure c##dsp;', 'drop function c##dsf;', 'drop package c##dspk;');
    expect(out).toContain('Procedure dropped.');
    expect(out).toContain('Function dropped.');
    expect(out).toContain('Package dropped.');
    expect(out).not.toContain('ORA-04043');
  });
  it('CREATE TYPE, DESCRIBE of the type, DROP TYPE', async () => {
    const out = await sql('create type c##dst as object (a number, b varchar2(5));', '/', 'desc c##dst', 'drop type c##dst;');
    const lines = flat(out);
    expect(lines).toContain('Name Null? Type');
    expect(lines).toContain('A NUMBER');
    expect(lines).toContain('B VARCHAR2(5)');
    expect(out).toContain('Type dropped.');
  });
});

describe('interval precisions', () => {
  it('DESCRIBE keeps INTERVAL DAY(3) TO SECOND(4) and INTERVAL YEAR(4) TO MONTH', async () => {
    const out = await sql('create table c##iv (a interval day(3) to second(4), b interval year(4) to month, c interval day to second, d interval year to month);', 'desc c##iv');
    const lines = flat(out);
    expect(lines).toContain('A INTERVAL DAY(3) TO SECOND(4)');
    expect(lines).toContain('B INTERVAL YEAR(4) TO MONTH');
    expect(lines).toContain('C INTERVAL DAY(2) TO SECOND(6)');
    expect(lines).toContain('D INTERVAL YEAR(2) TO MONTH');
  });
});
