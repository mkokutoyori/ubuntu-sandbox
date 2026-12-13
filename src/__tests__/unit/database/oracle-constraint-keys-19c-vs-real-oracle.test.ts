/**
 * Constraint switches measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b110: ALTER TABLE ... DISABLE|ENABLE PRIMARY KEY and UNIQUE (cols) are accepted (they were ORA-00900), disabling a key a foreign key depends on is refused with ORA-02297 unless CASCADE, enabling a foreign key whose parent key is disabled is refused with ORA-02270, a missing key answers ORA-02433/02432/02435/02434, and the index behind a primary key of a SYS-owned table sits in the owner's default tablespace (SYSTEM), not USERS.
 * Discrimination (git stash -- src/database): 6 of 7 cases fail before; the witness (DISABLE CONSTRAINT by name) passes either way.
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
const lab = [
  'create table c##z_p (id number primary key, k number);',
  'create table c##z_c (id number, pid number, constraint c##z_fk foreign key (pid) references c##z_p(id));',
];

describe('constraint keys', () => {
  it('disables a primary key nobody depends on', async () => {
    const out = await sql('create table c##z_t (a number primary key);', 'alter table c##z_t disable primary key;', "select status from dba_constraints where table_name = 'C##Z_T';");
    expect(out).toContain('Table altered.');
    expect(out).toContain('DISABLED');
  });
  it('refuses to disable a key with an enabled foreign key', async () => {
    expect(await sql(...lab, 'alter table c##z_p disable primary key;')).toMatch(/ORA-02297: cannot disable constraint \(SYS\.SYS_C\d+\) - dependencies exist/);
  });
  it('cascades the switch to the foreign key', async () => {
    const out = await sql(...lab, 'alter table c##z_p disable primary key cascade;', "select status from dba_constraints where constraint_name = 'C##Z_FK';");
    expect(out).toContain('DISABLED');
  });
  it('refuses to enable a foreign key under a disabled key', async () => {
    const out = await sql(...lab, 'alter table c##z_c disable constraint c##z_fk;', 'alter table c##z_p disable primary key;', 'alter table c##z_c enable constraint c##z_fk;');
    expect(out).toContain('ORA-02270: no matching unique or primary key for this column-list');
  });
  it('names a missing key', async () => {
    const out = await sql('create table c##z_t (a number, b number);', 'alter table c##z_t disable primary key;', 'alter table c##z_t enable primary key;', 'alter table c##z_t disable unique (a);', 'alter table c##z_t enable unique (a,b);');
    expect(out).toContain('ORA-02433: cannot disable primary key - primary key not defined for table');
    expect(out).toContain('ORA-02432: cannot enable primary key - primary key not defined for table');
    expect(out).toContain('ORA-02435: cannot disable unique(A) - unique key not defined for table');
    expect(out).toContain('ORA-02434: cannot enable unique(A,B) - unique key not defined for table');
  });
  it('puts the key index in the owner default tablespace', async () => {
    const out = await sql('create table c##z_t (a number primary key);', "select tablespace_name from dba_indexes where table_name = 'C##Z_T';");
    expect(out).toContain('SYSTEM');
    expect(out).not.toContain('USERS');
  });
  it('witness: DISABLE CONSTRAINT by name still works', async () => {
    const out = await sql('create table c##z_t (a number, constraint c##z_k unique (a));', 'alter table c##z_t disable constraint c##z_k;', "select status from dba_constraints where constraint_name = 'C##Z_K';");
    expect(out).toContain('DISABLED');
  });
});
