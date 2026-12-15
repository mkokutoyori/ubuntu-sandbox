/*
 * Measured on Oracle 19c (q294): ADD CONSTRAINT of a foreign key that duplicates an existing one is ORA-02275 even when it
 * reuses the existing name (the name clash ORA-02264 comes second), with the caret on FOREIGN.
 * 1 of 2 cases fails before; the witness (a different name) passes either way.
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


const sql = async (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);

const fk = ['create table p (id number primary key);', 'create table c (id number, pid number, constraint fk foreign key (pid) references p(id));'];

describe('duplicate foreign key', () => {
  it('witness: new name', async () => {
    expect(await sql(...fk, 'alter table c add constraint fk9 foreign key (pid) references p(id);')).toContain('ORA-02275');
  });
  it('same name', async () => {
    const out = await sql(...fk, 'alter table c add constraint fk foreign key (pid) references p(id);');
    expect(out).toContain('ORA-02275: such a referential constraint already exists in the table');
    expect(out).not.toContain('ORA-02264');
    expect(out.split('\n').find(l => /^\s+\*$/.test(l))).toBe(' '.repeat(32) + '*');
  });
});
