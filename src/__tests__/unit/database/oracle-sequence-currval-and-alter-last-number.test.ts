/**
 * CURRVAL before NEXTVAL and ALTER SEQUENCE on a never-used sequence against Oracle Database Free 23.26.4 (docker), battery b40: ORA-08002 carries the 23ai wording
 * ("Sequence S1.CURRVAL is not yet defined in this session.") with the caret under the sequence name, and ALTER SEQUENCE of an unused sequence moves LAST_NUMBER to
 * the old current value plus the NEW increment (start 5, increment 3 altered to 5: LAST_NUMBER 7, first NEXTVAL 7).
 * Discrimination (git stash -- src/database): 2 of 3 cases fail before; the witness (NEXTVAL after ALTER) passes either way.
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
const flat = (text: string) => text.replace(/\n+/g, '\n').replace(/virtual column\nexpression/, 'virtual column expression');


describe('sequence CURRVAL and ALTER on an unused sequence', () => {
  it('WITNESS: NEXTVAL after ALTER INCREMENT BY follows the new increment', async () => {
    const out = await sql('create sequence c##z_s start with 5 increment by 3;', 'alter sequence c##z_s increment by 5;', 'select c##z_s.nextval from dual;');
    expect(out).toMatch(/^\s*7\s*$/m);
  });
  it('ORA-08002 uses the 23ai wording with the caret under the sequence', async () => {
    const out = await sql('create sequence c##z_s2;', 'select c##z_s2.currval from dual;');
    expect(out).toContain('select c##z_s2.currval from dual\n       *\nERROR at line 1:\nORA-08002: Sequence C##Z_S2.CURRVAL is not yet defined in this session.');
  });
  it('ALTER SEQUENCE of an unused sequence reports LAST_NUMBER with the new increment', async () => {
    const out = await sql('create sequence c##z_s3 start with 5 increment by 3 cache 4;', 'alter sequence c##z_s3 increment by 5 nocache;', "select last_number from dba_sequences where sequence_name = 'C##Z_S3';");
    expect(out).toMatch(/^\s*7\s*$/m);
  });
});
