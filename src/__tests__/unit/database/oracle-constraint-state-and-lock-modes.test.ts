/**
 * Constraint state and LOCK TABLE against Oracle Database Free 23.26.4 (docker), b185-b186 batteries: SET CONSTRAINT of a name that does not exist is ORA-02448 (caret under the name), MODIFY CONSTRAINT
 * refuses DEFERRABLE (ORA-03049) and NOT DEFERRABLE (ORA-03048) with the last words of the statement quoted, INITIALLY IMMEDIATE / DEFERRED in MODIFY CONSTRAINT really changes DBA_CONSTRAINTS.DEFERRED (it was parsed and dropped),
 * LOCK TABLE with an unknown mode is ORA-01737 (caret under MODE) and without IN ORA-01738.
 * Discrimination (git stash -- src/database): 6 of 7 cases fail before; the witness (a known constraint) passes either way.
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

const SETUP = [
  'create table c##z_p (id number primary key);',
  'create table c##z_c (id number primary key, pid number constraint c##z_fk references c##z_p(id) deferrable initially deferred);',
];
const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 200\n${[...SETUP, ...lines].join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');
const refusal = (statement: string, caret: number, message: string) => `${statement}\n${' '.repeat(caret)}*\nERROR at line 1:\n${message}`;

describe('constraint state and lock modes', () => {
  it('WITNESS: SET CONSTRAINT of a known constraint', async () => {
    expect(await sql('set constraint c##z_fk immediate;')).toContain('Constraint set.');
  });
  it('SET CONSTRAINT of an unknown name is ORA-02448', async () => {
    expect(await sql('set constraint c##z_nope deferred;')).toContain(refusal('set constraint c##z_nope deferred', 15, 'ORA-02448: constraint does not exist'));
  });
  it('MODIFY CONSTRAINT DEFERRABLE is ORA-03049', async () => {
    expect(await sql('alter table c##z_c modify constraint c##z_fk deferrable;')).toContain(refusal('alter table c##z_c modify constraint c##z_fk deferrable', 45, "ORA-03049: SQL keyword 'DEFERRABLE' is not syntactically valid following '...modify constraint c##z_fk '"));
  });
  it('MODIFY CONSTRAINT NOT DEFERRABLE is ORA-03048', async () => {
    expect(await sql('alter table c##z_c modify constraint c##z_fk not deferrable;')).toContain("ORA-03048: SQL reserved word 'NOT' is not syntactically valid following '...modify constraint c##z_fk '");
  });
  it('INITIALLY IMMEDIATE changes the stored state', async () => {
    const out = flat(await sql('alter table c##z_c modify constraint c##z_fk initially immediate;', "select deferred from dba_constraints where constraint_name = 'C##Z_FK';"));
    expect(out).toContain('DEFERRED --------- IMMEDIATE');
  });
  it('LOCK TABLE with an unknown mode is ORA-01737', async () => {
    expect(await sql('lock table c##z_p in bogus mode;')).toContain(refusal('lock table c##z_p in bogus mode', 27, 'ORA-01737: valid modes: [ROW] SHARE, [[SHARE] ROW] EXCLUSIVE, SHARE UPDATE'));
  });
  it('LOCK TABLE without IN is ORA-01738', async () => {
    expect(await sql('lock table c##z_p;')).toContain('ORA-01738: missing IN keyword');
  });
});
