/**
 * Sequence error wording measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b111: ORA-04007 reads "MINVALUE cannot be made to exceed the current value" and ORA-04015 reads "ascending sequences that CYCLE must specify MAXVALUE"; the simulator carried the 23ai sentences.
 * Discrimination (git stash -- src/database): 2 of 3 cases fail before; the witness (a sequence with MAXVALUE and CYCLE is created) passes either way.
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

describe('sequence wording', () => {
  it('ORA-04007 on MINVALUE above the current value', async () => {
    const out = await sql('create sequence c##z_s start with 5 maxvalue 100;', 'select c##z_s.nextval from dual;', 'alter sequence c##z_s minvalue 50;');
    expect(out).toContain('ORA-04007: MINVALUE cannot be made to exceed the current value');
  });
  it('ORA-04015 on CYCLE without MAXVALUE', async () => {
    expect(await sql('create sequence c##z_s cache 1 cycle;')).toContain('ORA-04015: ascending sequences that CYCLE must specify MAXVALUE');
  });
  it('witness: CYCLE with MAXVALUE is created', async () => {
    expect(await sql('create sequence c##z_s maxvalue 10 cycle cache 2;')).toContain('Sequence created.');
  });
});
