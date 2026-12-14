/*
 * Measured on Oracle 19c EE 19.9 (q166, q167): ALTER SEQUENCE ... RESTART without a value restarts at MINVALUE (at
 * MAXVALUE when descending) and does not keep the START WITH of the creation or of an earlier RESTART START WITH; the
 * cache reserved after the restart stops at the last value the sequence can hold. The simulator restarted at the
 * creation START WITH and reserved past MINVALUE. Before the fix 3 of 4 fail; the witness is RESTART START WITH 9.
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

describe('sequence restart', () => {
  it('WITNESS: RESTART START WITH n starts at n', async () => {
    const out = await sql('create sequence a start with 5 increment by 3;', 'alter sequence a restart start with 9;', "select 'V=' || a.nextval from dual;");
    expect(out).toMatch(/^V=9$/m);
  });
  it('RESTART goes back to MINVALUE, not to START WITH', async () => {
    const out = await sql('create sequence a start with 5 increment by 3;', 'select a.nextval from dual;', 'alter sequence a restart;', "select 'V=' || a.nextval from dual;");
    expect(out).toMatch(/^V=1$/m);
  });
  it('a descending sequence restarts at MAXVALUE', async () => {
    const out = await sql('create sequence d start with 5 increment by -1 maxvalue 10 minvalue 0;', 'alter sequence d restart;', "select 'V=' || d.nextval from dual;");
    expect(out).toMatch(/^V=10$/m);
  });
  it('the cache reservation stops at MINVALUE', async () => {
    const out = await sql('create sequence d start with 5 increment by -1 maxvalue 10 minvalue 0;', 'alter sequence d restart;', 'select d.nextval from dual;', "select 'L=' || last_number from user_sequences where sequence_name = 'D';");
    expect(out).toMatch(/^L=-1$/m);
  });
});
