/**
 * Bind variables of SQL*Plus as measured on the 19.3 image (scratch accounts ZH, owner, and ZK, reader).
 * The statement kept in V$SQL is the one that was typed, :a included, and two executions with two values share one cursor; the audit
 * trails keep the same text with the values beside it, ' #1(4):Paul #2(1):5', one entry per distinct variable; V$SQL_BIND_CAPTURE
 * has one row per place, the second one of a repeated variable pointing at the first, and captures nothing for an INSERT.
 * SQL*Plus used to paste the values into the text it sent. Also here: the DBMS_FGA faults with their ORA-06512 frames, and the
 * refusal to mix EXCEPT with any other enablement of an audit policy.
 * Before the change 6 of the 7 cases fall. The one that passes either way is the witness 'returns the same rows', in the same lab.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { typed } from '../../support/sqlplusTyping';

let shell: SqlPlusSubShell;
const sql = (text: string): string => typed(shell, text);
const lines = (query: string): string[] => sql(query).split('\n').map(line => line.trimEnd()).filter(line => line.trim() !== '');
const asReader = (): void => { sql('CONNECT zk/zk'); };
const asSysdba = (): void => { sql('CONNECT / AS SYSDBA'); };

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  shell = SqlPlusSubShell.create(new LinuxServer('linux-server', 'srv', 100, 100), ['/', 'as', 'sysdba']).subShell;
  for (const line of [
    'SET FEEDBACK OFF PAGESIZE 0 LINESIZE 150',
    'CREATE USER zh IDENTIFIED BY zh QUOTA UNLIMITED ON users;',
    'CREATE USER zk IDENTIFIED BY zk;',
    'GRANT CREATE SESSION TO zk;',
    'CREATE TABLE zh.t (nom VARCHAR2(20), n NUMBER, d DATE);',
    "INSERT INTO zh.t VALUES ('Paul', 5, SYSDATE);",
    "INSERT INTO zh.t VALUES ('Anne', 7, SYSDATE);",
    'COMMIT;',
    'GRANT SELECT, INSERT, UPDATE ON zh.t TO zk;',
    'VARIABLE a VARCHAR2(10)',
    'VARIABLE b NUMBER',
    'VARIABLE v VARCHAR2(200)',
  ]) sql(line);
});

const readTwice = (): string[] => ['Paul', 'Anne'].flatMap((name) => {
  sql(`EXEC :a := '${name}'`);
  return lines('SELECT n FROM zh.t WHERE nom = :a;');
});

describe('a statement with bind variables', () => {
  it('returns the same rows', () => {
    asReader();
    expect(readTwice().map(line => line.trim())).toEqual(['5', '7']);
  });

  it('is one cursor of the shared pool, whatever the values', () => {
    asReader();
    readTwice();
    asSysdba();
    expect(lines("SELECT sql_text || '|' || executions FROM v$sql WHERE sql_text LIKE 'SELECT n FROM zh.t%';")).toEqual(['SELECT n FROM zh.t WHERE nom = :a|2']);
  });

  it('has its values captured by place, except for an INSERT', () => {
    asReader();
    sql("EXEC :a := 'Paul'; :b := 5");
    sql('SELECT n FROM zh.t WHERE nom = :a AND n = :b AND nom = :a;');
    sql('SELECT n FROM zh.t WHERE nom = :v;');
    sql('INSERT INTO zh.t VALUES (:a, :b, NULL);');
    asSysdba();
    const captured = (like: string): string[] => lines("SELECT b.name || '|' || b.position || '|' || b.dup_position || '|' || b.datatype || '|' || b.datatype_string || '|' || b.was_captured || '|' || b.value_string"
      + ` FROM v$sql_bind_capture b JOIN v$sql s ON s.sql_id = b.sql_id WHERE s.sql_text LIKE '${like}' ORDER BY b.position;`);
    expect(captured('SELECT n FROM zh.t%:b%')).toEqual([':A|1||1|VARCHAR2(32)|YES|Paul', ':B|2||2|NUMBER|YES|5', ':A|3|1|1|VARCHAR2(32)|YES|Paul']);
    expect(captured('SELECT n FROM zh.t%:v')).toEqual([':V|1||1|VARCHAR2(2000)|YES|NULL']);
    expect(captured('INSERT INTO zh.t VALUES (:a%')).toEqual([':A|1||1|VARCHAR2(32)|NO|', ':B|2||2|NUMBER|NO|']);
  });

  it('is written to the fine-grained trail as typed, with the values beside it', () => {
    sql("EXEC DBMS_FGA.ADD_POLICY(object_schema=>'ZH', object_name=>'T', policy_name=>'ZF', statement_types=>'SELECT,UPDATE,INSERT')");
    asReader();
    sql("EXEC :a := 'Paul'; :b := 5");
    for (const text of ['SELECT n FROM zh.t WHERE nom = :a AND n = :b AND nom = :a;', 'UPDATE zh.t SET n = :b WHERE nom = :a;', 'INSERT INTO zh.t VALUES (:a, 1.5, NULL);', 'SELECT n FROM zh.t WHERE nom = :v;']) sql(text);
    sql('ROLLBACK;');
    asSysdba();
    expect(lines("SELECT sql_text || '<' || sql_bind || '>' FROM dba_fga_audit_trail ORDER BY extended_timestamp, statementid;")).toEqual([
      'SELECT n FROM zh.t WHERE nom = :a AND n = :b AND nom = :a< #1(4):Paul #2(1):5>',
      'UPDATE zh.t SET n = :b WHERE nom = :a< #1(1):5 #2(4):Paul>',
      'INSERT INTO zh.t VALUES (:a, 1.5, NULL)< #1(4):Paul>',
      'SELECT n FROM zh.t WHERE nom = :v< #1(0): >',
    ]);
  });

  it('is written to the unified trail the same way', () => {
    sql('CREATE AUDIT POLICY zp ACTIONS SELECT ON zh.t;');
    sql('AUDIT POLICY zp;');
    asReader();
    sql("EXEC :a := 'Paul'");
    sql('SELECT n FROM zh.t WHERE nom = :a;');
    asSysdba();
    expect(lines("SELECT sql_text || '<' || sql_binds || '>' FROM unified_audit_trail WHERE dbusername = 'ZK' AND action_name = 'SELECT' AND object_name = 'T';"))
      .toEqual(['SELECT n FROM zh.t WHERE nom = :a< #1(4):Paul>']);
  });
});

describe('what the audit interfaces refuse', () => {
  it('frames the faults of DBMS_FGA', () => {
    const add = (args: string): string => sql(`EXEC DBMS_FGA.ADD_POLICY(object_schema=>'ZH', policy_name=>'ZG', ${args})`);
    const framed = (message: string, ...at: number[]): RegExp => new RegExp(`${message}\\n${at.map(line => `ORA-06512: at "SYS\\.DBMS_FGA", line ${line}\\n`).join('')}ORA-06512: at line 1`);
    expect(add("object_name=>'RIEN'")).toMatch(framed('ORA-00942: table or view does not exist', 20));
    expect(add("object_name=>'T', audit_column=>'RIEN'")).toMatch(framed('ORA-28140: Invalid column specified', 20));
    expect(add("object_name=>'T', statement_types=>'ZORG'")).toMatch(framed('ORA-28106: input value for argument #9 is not valid', 20));
    expect(sql("EXEC DBMS_FGA.DROP_POLICY('ZH','T','ZZ')")).toMatch(framed('ORA-28102: policy does not exist', 60));
    expect(sql("EXEC DBMS_FGA.ENABLE_POLICY('ZH','T','ZZ')")).toMatch(framed('ORA-28102: policy does not exist', 82));
    expect(sql("EXEC DBMS_FGA.DISABLE_POLICY('ZH','T','ZZ')")).toMatch(framed('ORA-28102: policy does not exist', 82, 108));
  });

  it('never mixes EXCEPT with another enablement of the same policy', () => {
    sql('CREATE AUDIT POLICY zp ACTIONS SELECT ON zh.t;');
    sql('AUDIT POLICY zp;');
    expect(sql('AUDIT POLICY zp EXCEPT zh;')).toContain('ORA-46350: Audit policy ZP already applied with the BY clause.');
    sql('NOAUDIT POLICY zp;');
    sql('AUDIT POLICY zp EXCEPT zh;');
    expect(sql('AUDIT POLICY zp;')).toContain('ORA-46351: Audit policy ZP already applied with the EXCEPT clause.');
  });
});
