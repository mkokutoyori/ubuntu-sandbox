/**
 * SQL, PL/SQL and DESCRIBE typed at the RMAN prompt, measured on Oracle 19.3 EE (container ora19, transcripts p64 to p72).
 * RMAN 19c packs the columns of a SELECT on lines of 80 characters, right-aligns numbers on 10, prints ` ` after each row spread over several lines, counts the rows only beyond six,
 * answers `Statement processed` to every other statement, and names a failure `sql statement`. The simulator answered `unknown command` to all of them but ALTER.
 * The same captures fixed messages SQL*Plus shares: ORA-00901, ORA-00922, ORA-00926, ORA-00933, ORA-00966, ORA-00969, ORA-02185, ORA-03290, LOCALTIMESTAMP(n), V$INSTANCE.DATABASE_TYPE.
 * Discriminated on a worktree of the commit before this one: every case falls except the one named `witness`, which only uses commands that already existed.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
const NOTICE = 'using target database control file instead of recovery catalog';
const rman = (script: string): string => lab.sh(lab.prod, `rman target / <<'EOF'\n${script}\nEOF`);
const sqlplus = (script: string): string => lab.sh(lab.prod, `sqlplus -s / as sysdba <<'EOF'\n${script}\nEOF`);

beforeEach(async () => {
  resetAllOracleInstances();
  lab = await buildRmanLab();
});

describe('SELECT at the RMAN prompt', () => {
  it('witness: SHOW answers in the same lab', () => {
    expect(rman('show retention policy;')).toContain('CONFIGURE RETENTION POLICY TO REDUNDANCY 1; # default');
  });
  it('prints the notice, then the heading, the rule and the row', () => {
    expect(rman('select 1 n, dummy from dual;')).toContain(`${NOTICE}\n         N D\n---------- -\n         1 X\n`);
  });
  it('breaks the row when the columns exceed 80 characters and closes it with a line of one space', () => {
    expect(rman('select file#, name from v$datafile where file#=1;')).toContain([
      '     FILE#', '----------', 'NAME'.padEnd(80), '-'.repeat(80), '         1', '/u01/app/oracle/oradata/ORCL/system01.dbf', ' ',
    ].join('\n'));
  });
  it('counts the rows beyond six only', () => {
    expect(rman('select level n from dual connect by level <= 6;')).not.toContain('rows selected');
    expect(rman('select level n from dual connect by level <= 7;')).toContain('         7\n\n7 rows selected');
  });
  it('announces an empty result after a blank line', () => {
    expect(rman('show retention policy;\nselect * from dual where 1=2;')).toContain('where 1=2;\n\nno rows selected\n');
  });
  it('reads a statement over several lines and accepts a slash as its end', () => {
    expect(rman('select dummy\nfrom dual\n/')).toContain('D\n-\nX');
  });
  it('runs inside a RUN block, which an error stops', () => {
    const out = rman('run { select dummy from dual; select nope from dual; select 2 from dual; }');
    expect(out).toContain('D\n-\nX');
    expect(out).toContain('RMAN-03002: failure of sql statement command at');
    expect(out).toContain('ORA-00904: "NOPE": invalid identifier');
    expect(out).not.toMatch(/^ +2$/m);
  });
  it('is refused without a target connection', () => {
    const out = lab.sh(lab.prod, "rman <<'EOF'\nselect 1 from dual;\nEOF");
    expect(out).toContain('RMAN-03002: failure of sql statement command at');
    expect(out).toContain('RMAN-06171: not connected to target database');
  });
});

describe('the other SQL statements', () => {
  it('change the database SQL*Plus reads', () => {
    const out = rman('create table t (a number);\ninsert into t values (7);\ncommit;');
    expect(out.match(/^Statement processed$/gm)).toHaveLength(3);
    expect(sqlplus('select a from t;')).toMatch(/^ +7$/m);
  });
  it('a first ALTER prints the repository notice too', () => {
    expect(rman('alter system switch logfile;')).toContain(`${NOTICE}\nStatement processed`);
  });
  it('keep the keyword WITH for the parser of RMAN', () => {
    expect(rman('with x as (select 1 a from dual) select * from x;')).toContain('RMAN-01009: syntax error: found "with": expecting one of:');
  });
});

describe('PL/SQL blocks', () => {
  it('run at the slash', () => {
    expect(rman('begin\n null;\nend;\n/')).toContain('Statement processed');
  });
  it('show the refused block line by line before ORA-06550', () => {
    const out = rman('begin nope; end;\n/');
    expect(out).toContain('DBGSQL:     TARGET> begin nope; end;\nDBGSQL:     \nDBGSQL:        sqlcode = 6550\n');
    expect(out).toContain("PLS-00201: identifier 'NOPE' must be declared");
  });
  it('an application error takes the RMAN message of the same number when there is one', () => {
    const raised = (code: number): string => rman(`begin raise_application_error(-${code},'zut'); end;\n/`);
    expect(raised(20001)).toContain('RMAN-20001: target database not found in recovery catalog');
    expect(raised(20123)).toContain('ORA-20123: zut');
    expect(raised(20123)).not.toContain('ORA-06512');
  });
});

describe('DESCRIBE', () => {
  it('ends at the newline and pads the type', () => {
    expect(rman('desc dual')).toContain(` DUMMY${' '.repeat(46)}VARCHAR2(1)${' '.repeat(17)}\n`);
  });
  it('quotes the object that does not exist', () => {
    const out = rman('desc nope.t');
    expect(out).toContain('RMAN-03002: failure of DESCRIBE command at');
    expect(out).toContain('ORA-04043: object "NOPE"."T" does not exist');
  });
  it('refuses a procedure', () => {
    sqlplus('create procedure p as begin null; end;\n/');
    expect(rman('desc p')).toContain('RMAN-06897: procedure, function, package, sequence, or type is not supported here');
  });
});

describe('messages shared with SQL*Plus', () => {
  it.each([
    ['create nope;', 'ORA-00901: invalid CREATE command'],
    ['create or replace nope;', 'ORA-00922: missing or invalid option'],
    ['insert into dual;', 'ORA-00926: missing VALUES keyword'],
    ['select 1 from dual\nselect 2 from dual;', 'ORA-00933: SQL command not properly ended'],
    ['lock nope;', 'ORA-00966: missing TABLE keyword'],
    ['truncate nope;', 'ORA-03290: Invalid truncate command - missing CLUSTER or TABLE keyword'],
    ['commit nope;', 'ORA-02185: a token other than WORK follows COMMIT'],
    ['rename nope;', 'ORA-00946: missing TO keyword'],
    ['comment nope;', 'ORA-00969: missing ON keyword'],
    ['delete;', 'ORA-00903: invalid table name'],
  ])('%s', (statement, message) => {
    expect(sqlplus(statement)).toContain(message);
  });
  it('LOCALTIMESTAMP takes a precision', () => {
    expect(sqlplus('select localtimestamp(3) from dual;')).toMatch(/^\d\d-[A-Z]{3}-\d\d \d\d\.\d\d\.\d\d\.\d{3} [AP]M$/m);
    expect(sqlplus('select localtimestamp(10) from dual;')).toContain('ORA-30088: datetime/interval precision is out of range');
  });
  it('V$INSTANCE names a single instance SINGLE', () => {
    expect(sqlplus('select database_type from v$instance;')).toMatch(/^SINGLE$/m);
  });
});
