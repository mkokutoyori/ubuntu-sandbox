import { describe, it, expect, beforeEach } from 'vitest';
import { OracleDatabase } from '@/database/oracle/OracleDatabase';

let db: OracleDatabase;

beforeEach(() => {
  db = new OracleDatabase();
  db.instance.startup();
  db.instance.startListener();
});

const sys = () => db.connectAsSysdba().executor;
const run = (sql: string) => db.executeSql(sys(), sql);

describe('the listener registers a service per open PDB', () => {
  it('lsnrctl status advertises the seeded ORCLPDB1 service', () => {
    const body = db.instance.listener.statusBody().join('\n');
    expect(body).toMatch(/Service "ORCLPDB1" has 1 instance/);
    expect(body).toMatch(/Service "ORCL" has 1 instance/);
  });

  it('does not advertise PDB$SEED (no service)', () => {
    expect(db.instance.listener.statusBody().join('\n')).not.toMatch(/PDB\$SEED/);
  });

  it('a newly created+opened PDB becomes a registered service', () => {
    run("CREATE PLUGGABLE DATABASE salespdb ADMIN USER a IDENTIFIED BY p");
    expect(db.instance.listener.statusBody().join('\n')).not.toMatch(/SALESPDB/);
    run('ALTER PLUGGABLE DATABASE salespdb OPEN');
    expect(db.instance.listener.statusBody().join('\n')).toMatch(/Service "SALESPDB" has 1 instance/);
  });

  it('attemptConnect accepts an open PDB service and refuses an unknown one', () => {
    run('ALTER PLUGGABLE DATABASE orclpdb1 OPEN');
    expect(db.instance.listener.attemptConnect('ORCLPDB1').ok).toBe(true);
    expect(db.instance.listener.attemptConnect('NOPE').ok).toBe(false);
  });

  it('a closed PDB stops being a registered service', () => {
    run('ALTER PLUGGABLE DATABASE orclpdb1 CLOSE');
    expect(db.instance.listener.statusBody().join('\n')).not.toMatch(/ORCLPDB1/);
    expect(db.instance.listener.attemptConnect('ORCLPDB1').ok).toBe(false);
  });
});

describe('the dictionary services agree with the listener', () => {
  const names = (sql: string) =>
    db.executeSql(sys(), sql).rows.map(r => String(r[0])).join('\n');

  it('the seeded open PDB appears in V$ACTIVE_SERVICES and CDB_SERVICES, not in the root DBA_SERVICES', () => {
    expect(names("SELECT name FROM v$active_services")).toContain('ORCLPDB1');
    expect(names('SELECT name FROM cdb_services')).toContain('ORCLPDB1');
    expect(names('SELECT name FROM dba_services')).not.toContain('ORCLPDB1');
  });

  it('opening a PDB adds its service to V$ACTIVE_SERVICES', () => {
    run("CREATE PLUGGABLE DATABASE hrpdb ADMIN USER a IDENTIFIED BY p");
    expect(names("SELECT name FROM v$active_services")).not.toContain('HRPDB');
    run('ALTER PLUGGABLE DATABASE hrpdb OPEN');
    expect(names("SELECT name FROM v$active_services")).toContain('HRPDB');
  });

  it('closing a PDB removes it from V$ACTIVE_SERVICES', () => {
    run('ALTER PLUGGABLE DATABASE orclpdb1 CLOSE');
    expect(names("SELECT name FROM v$active_services")).not.toContain('ORCLPDB1');
  });
});
