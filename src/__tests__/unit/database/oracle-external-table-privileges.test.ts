import { describe, test, expect, beforeEach } from 'vitest';
import { OracleDatabase } from '../../../database/oracle/OracleDatabase';
import type { OracleExecutor } from '../../../database/oracle/OracleExecutor';

let db: OracleDatabase;
let sys: OracleExecutor;
let alice: OracleExecutor;
let hostFiles: Map<string, string>;

function exec(sql: string, on: OracleExecutor) {
  return db.executeSql(on, sql);
}

beforeEach(() => {
  db = new OracleDatabase();
  db.instance.startup();
  hostFiles = new Map();
  db.instance.setDeviceFileReader((p) => (hostFiles.has(p) ? hostFiles.get(p)! : null));
  db.instance.setDeviceFileWriter((p, c) => { hostFiles.set(p, c); return true; });
  db.instance.setDeviceFileRemover((p) => hostFiles.delete(p));
  sys = db.connectAsSysdba().executor;
  exec("CREATE DIRECTORY ext_dir AS '/home/oracle/load'", sys);
  hostFiles.set('/home/oracle/load/e.csv', '1,a\n2,b\n');
  exec(`CREATE TABLE ext (id NUMBER, s VARCHAR2(10)) ORGANIZATION EXTERNAL
          (TYPE ORACLE_LOADER DEFAULT DIRECTORY ext_dir
           ACCESS PARAMETERS (RECORDS DELIMITED BY NEWLINE NOLOGFILE NOBADFILE FIELDS TERMINATED BY ',') LOCATION ('e.csv'))`, sys);
  exec('CREATE USER alice IDENTIFIED BY pw', sys);
  exec('GRANT CREATE SESSION TO alice', sys);
  exec('GRANT SELECT ON ext TO alice', sys);
  alice = db.connect('alice', 'pw').executor;
});

describe('External-table queries enforce directory READ', () => {
  test('SELECT without READ on the directory tells that the directory does not exist', () => {
    expect(() => exec('SELECT COUNT(*) FROM sys.ext', alice))
      .toThrow('ORA-06564: object EXT_DIR does not exist');
  });

  test('after GRANT READ ON DIRECTORY the user can query', () => {
    exec('GRANT READ ON DIRECTORY ext_dir TO alice', sys);
    const r = exec('SELECT COUNT(*) FROM sys.ext', alice);
    expect(r.rows[0][0]).toBe(2);
  });

  test('READ without WRITE is refused as soon as the table keeps a log file', () => {
    exec("ALTER TABLE ext ACCESS PARAMETERS (FIELDS TERMINATED BY ',')", sys);
    exec('GRANT READ ON DIRECTORY ext_dir TO alice', sys);
    expect(() => exec('SELECT COUNT(*) FROM sys.ext', alice)).toThrow('KUP-04074: no write access to directory object EXT_DIR');
  });

  test('the owner (SYS) queries without an explicit directory grant', () => {
    const r = exec('SELECT COUNT(*) FROM ext', sys);
    expect(r.rows[0][0]).toBe(2);
  });

  test('revoking READ denies the query again', () => {
    exec('GRANT READ ON DIRECTORY ext_dir TO alice', sys);
    expect(exec('SELECT COUNT(*) FROM sys.ext', alice).rows[0][0]).toBe(2);
    exec('REVOKE READ ON DIRECTORY ext_dir FROM alice', sys);
    expect(() => exec('SELECT COUNT(*) FROM sys.ext', alice)).toThrow('ORA-06564: object EXT_DIR does not exist');
  });
});
