/*
 * Probe — creating a database writes its SYS audit file once per install step, and the dictionary keeps the objects Oracle supplies between two questions.
 *
 * Measured on e420b5d4c: a lab of the Oracle book opens four databases and each one costs 280 ms. Every statement of SYS during the install of HR, SCOTT and
 * FCUBSLIVE read the whole .aud file back and wrote it again with one record more (170 to 250 ms for five databases), and objectIdOf, resolveObjectType and
 * the unified audit policies each rebuilt the 2 800 rows of DBA_OBJECTS to answer about one table (76 ms for five).
 *
 * On e420b5d4c two cases of seven fall: the number of writes and the rows shared between two questions. The five others pass on both sides and hold the
 * contract: every statement is still in the audit file, in order, SYS statements typed later are written at once, a failed install still writes what it
 * audited, identifiers do not collide, SELECT_CATALOG_ROLE holds each view once.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { OracleDatabase } from '@/database/oracle/OracleDatabase';
import { installAllDemoSchemas } from '@/database/oracle/demo/DemoSchemas';
import { sqlIdentity } from '@/database/oracle/views/sqlId';

const RECORD = /^ACTION :\[\d+\] '([^]*?)'$/gm;

const actionsOf = (text: string): string[] => [...text.matchAll(RECORD)].map(([, action]) => action);

describe('the demo schemas', () => {
  let database: OracleDatabase;
  let written: string[];

  beforeEach(() => {
    database = new OracleDatabase();
    written = [];
    database.instance.getBus().subscribe('oracle.audit.os-file-appended', ({ payload }) => { written.push(payload.text); });
    database.instance.startup();
  });

  it('write the audit file once per schema, not once per statement', () => {
    const before = written.length;
    installAllDemoSchemas(database);
    const actions = actionsOf(written.slice(before).join(''));
    expect(actions.length).toBeGreaterThan(200);
    expect(written.length - before).toBeLessThan(12);
  });

  it('leave every statement in the file, in the order it ran', () => {
    installAllDemoSchemas(database);
    const actions = actionsOf(written.join('')).filter((action) => /^INSERT INTO HR\.REGIONS/.test(action));
    expect(actions).toEqual([1, 2, 3, 4].map((id) => expect.stringContaining(`VALUES (${id},`)));
  });

  it('leave a statement typed by SYS afterwards written at once', () => {
    installAllDemoSchemas(database);
    const { executor } = database.connectAsSysdba();
    const before = written.length;
    database.executeSql(executor, 'SELECT 42 FROM dual');
    expect(actionsOf(written.slice(before).join(''))).toEqual(['SELECT 42 FROM dual']);
  });

  it('write what was audited when an install fails halfway', () => {
    const { executor } = database.connectAsSysdba();
    database.executeSql(executor, 'SELECT 1 FROM dual');
    const before = written.length;
    const trail = database.instance.osAuditTrail as unknown as { gatheringRecords?: (work: () => void) => void };
    const gather = trail.gatheringRecords?.bind(trail) ?? ((work: () => void): void => work());
    expect(() => gather(() => {
      database.executeSql(executor, 'SELECT 2 FROM dual');
      throw new Error('halfway');
    })).toThrow('halfway');
    expect(actionsOf(written.slice(before).join(''))).toEqual(['SELECT 2 FROM dual']);
  });

  it('do not rebuild the objects Oracle supplies for each question', () => {
    installAllDemoSchemas(database);
    const [first] = database.catalog.enumerateObjects();
    expect(first.oracleMaintained).toBe('Y');
    expect(database.catalog.enumerateObjects()[0]).toBe(first);
  });

  it('give every object its own number, a table created later included', () => {
    installAllDemoSchemas(database);
    const { executor } = database.connectAsSysdba();
    database.executeSql(executor, 'CREATE TABLE hr.apres (id NUMBER)');
    const objects = database.catalog.enumerateObjects();
    expect(new Set(objects.map(({ objectId }) => objectId)).size).toBe(objects.length);
    expect(objects.some(({ owner, name, type }) => owner === 'HR' && name === 'APRES' && type === 'TABLE')).toBe(true);
  });

  it('grant each dictionary view once to SELECT_CATALOG_ROLE, and keep the identity of a text', () => {
    const { executor } = database.connectAsSysdba();
    const { rows } = database.executeSql(executor, "SELECT table_name FROM dba_tab_privs WHERE grantee = 'SELECT_CATALOG_ROLE'");
    expect(rows.length).toBeGreaterThan(300);
    expect(new Set(rows.map(([name]) => name)).size).toBe(rows.length);
    expect(sqlIdentity('select * from dual').sqlId).toBe('a5ks9fhw2v9s1');
    expect(sqlIdentity('select * from dual').hashValue).toBe(942515969);
  });
});
