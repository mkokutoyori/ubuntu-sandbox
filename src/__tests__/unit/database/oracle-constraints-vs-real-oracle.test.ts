/**
 * Constraints against Oracle Database Free 23.26.4 (docker), one script on both sides: DBA_CONSTRAINTS lacked DEFERRABLE, DEFERRED, VALIDATED, GENERATED, R_CONSTRAINT_NAME, INDEX_NAME and SEARCH_CONDITION_VC; a table-level
 * constraint refused DISABLE / NOVALIDATE; a check constraint declared at table level had no DBA_CONS_COLUMNS rows; ALTER TABLE refused DROP PRIMARY KEY / DROP UNIQUE / RENAME CONSTRAINT / MODIFY CONSTRAINT / USING INDEX;
 * dropping a referenced key was accepted (Oracle: ORA-02273) and a deferred foreign key violated in another schema was not checked at COMMIT (Oracle: ORA-02091 + ORA-02291, the transaction is rolled back).
 * Discrimination (git stash of the tracked sources): all 11 cases fail before the fix, the lab itself (a table-level DISABLE) cannot be built; the witness only proves the lab and the defaults once it can.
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

beforeEach(async () => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
  await sql('CREATE USER zzn IDENTIFIED BY "Pw_12345" QUOTA UNLIMITED ON users;',
    'CREATE TABLE zzn.p (id NUMBER PRIMARY KEY, code VARCHAR2(5) CONSTRAINT p_code_u UNIQUE, n NUMBER CHECK (n > 0));',
    'CREATE TABLE zzn.c (id NUMBER, pid NUMBER, v NUMBER NOT NULL, CONSTRAINT c_pk PRIMARY KEY (id), CONSTRAINT c_fk FOREIGN KEY (pid) REFERENCES zzn.p(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, CONSTRAINT c_ck CHECK (v < 100) DISABLE);');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');
const state = async (name: string) => flat(await sql(`SELECT constraint_name || ':' || status || ':' || validated || ':' || deferrable || ':' || deferred || ':' || generated AS s FROM dba_constraints WHERE owner = 'ZZN' AND constraint_name = '${name}';`));

describe('DBA_CONSTRAINTS', () => {
  it('witness: the user-named primary key is listed as enabled and validated', async () => {
    expect(await state('C_PK')).toContain('C_PK:ENABLED:VALIDATED:NOT DEFERRABLE:IMMEDIATE:USER NAME');
  });
  it('reports a disabled table-level check as DISABLED NOT VALIDATED', async () => {
    expect(await state('C_CK')).toContain('C_CK:DISABLED:NOT VALIDATED:NOT DEFERRABLE:IMMEDIATE:USER NAME');
  });
  it('reports a deferrable initially deferred foreign key and its parent key', async () => {
    expect(await state('C_FK')).toContain('C_FK:ENABLED:VALIDATED:DEFERRABLE:DEFERRED:USER NAME');
    expect(flat(await sql("SELECT r_constraint_name || '/' || delete_rule AS s FROM dba_constraints WHERE owner = 'ZZN' AND constraint_name = 'C_FK';"))).toMatch(/SYS_C\d+\/CASCADE/);
  });
  it('marks system-named constraints GENERATED NAME and backs keys with an index', async () => {
    expect(flat(await sql("SELECT generated || ':' || index_name AS s FROM dba_constraints WHERE owner = 'ZZN' AND constraint_type = 'P' AND table_name = 'P';"))).toMatch(/GENERATED NAME:SYS_C\d+/);
  });
  it('lists the columns of a table-level check with no position', async () => {
    expect(flat(await sql("SELECT column_name || ':' || NVL(TO_CHAR(position), 'null') AS s FROM dba_cons_columns WHERE owner = 'ZZN' AND constraint_name = 'C_CK';"))).toContain('V:null');
  });
});

describe('ALTER TABLE on constraints', () => {
  it('moves between ENABLE NOVALIDATE and ENABLE VALIDATE', async () => {
    await sql('ALTER TABLE zzn.c DISABLE CONSTRAINT c_fk;');
    expect(await state('C_FK')).toContain('C_FK:DISABLED:NOT VALIDATED');
    await sql('ALTER TABLE zzn.c ENABLE NOVALIDATE CONSTRAINT c_fk;');
    expect(await state('C_FK')).toContain('C_FK:ENABLED:NOT VALIDATED');
    await sql('ALTER TABLE zzn.c MODIFY CONSTRAINT c_fk VALIDATE;');
    expect(await state('C_FK')).toContain('C_FK:ENABLED:VALIDATED');
  });
  it('refuses DROP PRIMARY KEY of a referenced key, then drops it with CASCADE', async () => {
    expect(await sql('ALTER TABLE zzn.p DROP PRIMARY KEY;')).toContain('ORA-02273');
    expect(await sql('ALTER TABLE zzn.p DROP PRIMARY KEY CASCADE;')).toContain('Table altered.');
    expect(flat(await sql("SELECT COUNT(*) AS x FROM dba_constraints WHERE owner = 'ZZN' AND constraint_name = 'C_FK';"))).toMatch(/X -+ 0/);
  });
  it('answers the nonexistent-key errors', async () => {
    expect(await sql('ALTER TABLE zzn.c DROP UNIQUE (v);')).toContain('ORA-02442');
    expect(await sql('ALTER TABLE zzn.c DROP CONSTRAINT nosuch;')).toContain('ORA-02443');
    await sql('ALTER TABLE zzn.c DROP PRIMARY KEY;');
    expect(await sql('ALTER TABLE zzn.c DROP PRIMARY KEY;')).toContain('ORA-02441');
  });
  it('renames a constraint and keeps its index name', async () => {
    expect(await sql('ALTER TABLE zzn.c RENAME CONSTRAINT c_pk TO c_pk2;')).toContain('Table altered.');
    expect(flat(await sql("SELECT constraint_name || ':' || index_name AS s FROM dba_constraints WHERE owner = 'ZZN' AND table_name = 'C' AND constraint_type = 'P';"))).toContain('C_PK2:C_PK');
    expect(await sql('ALTER TABLE zzn.c RENAME CONSTRAINT nosuch TO x;')).toContain('ORA-23292');
    expect(await sql('ALTER TABLE zzn.c RENAME CONSTRAINT c_pk2 TO c_fk;')).toContain('ORA-02264');
  });
  it('builds the index named in USING INDEX', async () => {
    await sql('ALTER TABLE zzn.c ADD CONSTRAINT c_u UNIQUE (v) USING INDEX (CREATE INDEX zzn.c_vi ON zzn.c(v));');
    expect(flat(await sql("SELECT index_name || ':' || uniqueness AS s FROM dba_indexes WHERE owner = 'ZZN' AND index_name = 'C_VI';"))).toContain('C_VI:NONUNIQUE');
    expect(flat(await sql("SELECT index_name AS s FROM dba_constraints WHERE owner = 'ZZN' AND constraint_name = 'C_U';"))).toContain('C_VI');
  });
});

describe('deferred foreign keys', () => {
  it('rolls the transaction back at COMMIT when an orphan remains, even outside the current schema', async () => {
    const out = await sql('INSERT INTO zzn.p VALUES (1, \'a\', 1);', 'INSERT INTO zzn.c VALUES (2, 99, 5);', 'COMMIT;', "SELECT COUNT(*) AS x FROM zzn.c;");
    expect(out).toContain('ORA-02091: transaction rolled back');
    expect(out).toContain('ORA-02291: integrity constraint (ZZN.C_FK) violated - parent key not found');
    expect(flat(out)).toMatch(/X -+ 0/);
  });
});
