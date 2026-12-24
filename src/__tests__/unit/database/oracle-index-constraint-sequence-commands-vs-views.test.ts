/**
 * Coherence between ALTER INDEX / ALTER TABLE ... CONSTRAINT / CREATE SEQUENCE and the dictionary, measured on Oracle Database Free 23.26.4 (docker): ALTER INDEX ... UNUSABLE and
 * RENAME were swallowed (the index stayed VALID under its old name), ALTER TABLE ... DISABLE|ENABLE CONSTRAINT was a syntax error, a CREATE UNIQUE INDEX was checked once at creation and
 * never again (a duplicate insert succeeded), and DBA_SEQUENCES.LAST_NUMBER said 0 where Oracle says the next value to be allocated beyond the cache (5 before use, 55 after the first
 * NEXTVAL with CACHE 10 and INCREMENT 5). Discrimination (git stash of the tracked sources, 12 cases): 10 fall before the fix; the two witnesses that pass either way are a rebuilt index staying VALID and a primary key still refusing a duplicate.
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
const flat = (text: string) => text.replace(/\s+/g, ' ');
const setup = () => sql('CREATE TABLE system.t (id NUMBER, n VARCHAR2(5));', 'CREATE INDEX system.i1 ON system.t(n);', 'CREATE UNIQUE INDEX system.i2 ON system.t(id);');

describe('indexes', () => {
  it('a rebuilt index stays VALID (witness)', async () => {
    await setup();
    await sql('ALTER INDEX system.i1 REBUILD;');
    expect(flat(await sql("SELECT status FROM dba_indexes WHERE owner='SYSTEM' AND index_name='I1';"))).toContain('VALID');
  });

  it('ALTER INDEX UNUSABLE shows UNUSABLE and REBUILD brings it back to VALID', async () => {
    await setup();
    await sql('ALTER INDEX system.i1 UNUSABLE;');
    expect(flat(await sql("SELECT status FROM dba_indexes WHERE owner='SYSTEM' AND index_name='I1';"))).toContain('UNUSABLE');
    await sql('ALTER INDEX system.i1 REBUILD;');
    expect(flat(await sql("SELECT status FROM dba_indexes WHERE owner='SYSTEM' AND index_name='I1';"))).toContain('VALID');
  });

  it('DML goes on with an unusable non-unique index and is refused with ORA-01502 on an unusable unique one', async () => {
    await setup();
    await sql('ALTER INDEX system.i1 UNUSABLE;');
    expect(await sql("INSERT INTO system.t VALUES (1, 'a');")).toContain('1 row created.');
    await sql('ALTER INDEX system.i2 UNUSABLE;');
    expect(await sql("INSERT INTO system.t VALUES (2, 'b');")).toMatch(/ORA-01502: index 'SYSTEM.I2' or partition of such index is in unusable state/);
  });

  it('ALTER INDEX RENAME changes the dictionary, refuses a taken name (ORA-00955) and an unknown index (ORA-01418)', async () => {
    await setup();
    expect(await sql('ALTER INDEX system.i1 RENAME TO i1b;')).toContain('Index altered.');
    const names = flat(await sql("SELECT index_name FROM dba_indexes WHERE owner='SYSTEM' ORDER BY 1;"));
    expect(names).toContain('I1B');
    expect(names).not.toMatch(/\bI1\b/);
    expect(await sql('ALTER INDEX system.i1b RENAME TO i2;')).toMatch(/ORA-00955: name is already used by an existing object/);
    expect(await sql('ALTER INDEX system.nope RENAME TO x;')).toMatch(/ORA-01418/);
  });

  it('a unique index keeps refusing duplicates after its creation', async () => {
    await setup();
    await sql("INSERT INTO system.t VALUES (1, 'a');");
    expect(await sql("INSERT INTO system.t VALUES (1, 'b');")).toMatch(/ORA-00001: unique constraint \(SYSTEM\.I2\) violated/);
    expect(await sql("UPDATE system.t SET id = 1 WHERE n = 'a';")).toContain('1 row updated.');
  });
});

describe('constraints', () => {
  it('a primary key still refuses a duplicate (witness)', async () => {
    await sql('CREATE TABLE system.p (id NUMBER PRIMARY KEY);', 'INSERT INTO system.p VALUES (1);');
    expect(await sql('INSERT INTO system.p VALUES (1);')).toMatch(/ORA-00001/);
  });

  it('DISABLE CONSTRAINT shows DISABLED and stops enforcing, ENABLE NOVALIDATE enforces only what comes next', async () => {
    await sql('CREATE TABLE system.c (id NUMBER, CONSTRAINT c1 CHECK (id < 10));');
    expect(await sql('ALTER TABLE system.c DISABLE CONSTRAINT c1;')).toContain('Table altered.');
    expect(flat(await sql("SELECT status FROM dba_constraints WHERE owner='SYSTEM' AND constraint_name='C1';"))).toContain('DISABLED');
    expect(await sql('INSERT INTO system.c VALUES (99);')).toContain('1 row created.');
    expect(await sql('ALTER TABLE system.c ENABLE NOVALIDATE CONSTRAINT c1;')).toContain('Table altered.');
    expect(flat(await sql("SELECT status FROM dba_constraints WHERE owner='SYSTEM' AND constraint_name='C1';"))).toContain('ENABLED');
    expect(await sql('INSERT INTO system.c VALUES (98);')).toMatch(/ORA-02290: check constraint \(SYSTEM\.C1\) violated/);
  });

  it('ENABLE VALIDATE of a constraint the data violates is ORA-02293 and leaves it DISABLED', async () => {
    await sql('CREATE TABLE system.c (id NUMBER, CONSTRAINT c1 CHECK (id < 10));');
    await sql('ALTER TABLE system.c DISABLE CONSTRAINT c1;', 'INSERT INTO system.c VALUES (99);');
    expect(await sql('ALTER TABLE system.c ENABLE CONSTRAINT c1;')).toMatch(/ORA-02293: cannot validate \(SYSTEM\.C1\) - check constraint violated/);
    expect(flat(await sql("SELECT status FROM dba_constraints WHERE owner='SYSTEM' AND constraint_name='C1';"))).toContain('DISABLED');
  });

  it('a disabled foreign key lets orphans in and ENABLE VALIDATE finds them (ORA-02298)', async () => {
    await sql('CREATE TABLE system.par (id NUMBER PRIMARY KEY);', 'CREATE TABLE system.chi (pid NUMBER, CONSTRAINT fk1 FOREIGN KEY (pid) REFERENCES system.par(id));');
    await sql('ALTER TABLE system.chi DISABLE CONSTRAINT fk1;');
    expect(await sql('INSERT INTO system.chi VALUES (7);')).toContain('1 row created.');
    expect(await sql('ALTER TABLE system.chi ENABLE CONSTRAINT fk1;')).toMatch(/ORA-02298: cannot validate \(SYSTEM\.FK1\) - parent keys not found/);
  });

  it('naming a constraint that does not exist is ORA-02431', async () => {
    await sql('CREATE TABLE system.c (id NUMBER);');
    expect(await sql('ALTER TABLE system.c DISABLE CONSTRAINT c9;')).toMatch(/ORA-02431: cannot disable constraint \(C9\) - no such constraint/);
  });
});

describe('sequences', () => {
  const lastNumber = async () => Number(/\d+/.exec((await sql("SELECT last_number FROM dba_sequences WHERE sequence_owner='SYSTEM' AND sequence_name='S1';")).replace(/-+/g, ''))![0]);

  it('LAST_NUMBER is the start value before use and the end of the cached range after the first NEXTVAL', async () => {
    await sql('CREATE SEQUENCE system.s1 START WITH 5 INCREMENT BY 5 CACHE 10;');
    expect(await lastNumber()).toBe(5);
    await sql('SELECT system.s1.nextval FROM dual;');
    expect(await lastNumber()).toBe(55);
    await sql('SELECT system.s1.nextval FROM dual;');
    expect(await lastNumber()).toBe(55);
  });

  it('with NOCACHE LAST_NUMBER is the next value', async () => {
    await sql('CREATE SEQUENCE system.s1 START WITH 1 NOCACHE;');
    await sql('SELECT system.s1.nextval FROM dual;');
    expect(await lastNumber()).toBe(2);
  });
});
