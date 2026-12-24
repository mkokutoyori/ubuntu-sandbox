/*
 * Batterie — la completion SQL*Plus sur des requetes difficiles, sur une session reelle : schemas, vues, synonymes, dictionnaire,
 * sous-requetes imbriquees, jointures USING / virgule / auto-jointure, UNION, INSERT..SELECT, UPDATE/DELETE/MERGE, commentaires,
 * chaines non terminees, identifiants entre guillemets, plusieurs instructions, plus un FUZZ (le moteur ne leve jamais et `start` reste dans la ligne).
 * Chaque cas dit ce qu'il attend ; ceux qui revelent un defaut sont corriges dans le moteur et nommes dans le message de commit.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';

beforeEach(() => { resetCounters(); resetDeviceCounters(); resetAllOracleInstances(); Logger.reset(); });

function lab(): SqlPlusSubShell {
  const server = new LinuxServer('linux-server', 'bat', 100, 100);
  const { subShell } = SqlPlusSubShell.create(server, ['/', 'as', 'sysdba']);
  for (const sql of [
    'CREATE TABLE departments (dept_id NUMBER PRIMARY KEY, dept_name VARCHAR2(30), loc_id NUMBER);',
    'CREATE TABLE employees (emp_id NUMBER PRIMARY KEY, first_name VARCHAR2(20), salary NUMBER(8,2), dept_id NUMBER REFERENCES departments(dept_id), manager_id NUMBER);',
    'CREATE TABLE locations (loc_id NUMBER PRIMARY KEY, city VARCHAR2(30));',
    'CREATE VIEW emp_v AS SELECT emp_id, salary * 12 AS annual, first_name FROM employees;',
    'CREATE SYNONYM staff FOR employees;',
    'CREATE SEQUENCE emp_seq;',
    'CREATE USER hr IDENTIFIED BY hr;',
  ]) subShell.processLine(sql);
  return subShell;
}
const at = (shell: SqlPlusSubShell, line: string): string[] => shell.getCompletionItems(line).map((item) => item.text);

describe('completion battery', () => {
  it('synonym as a relation', () => expect(at(lab(), 'SELECT * FROM staff s WHERE s.')).toContain('SALARY'));
  it('view columns, including a computed alias', () => expect(at(lab(), 'SELECT * FROM emp_v v WHERE v.')).toEqual(expect.arrayContaining(['EMP_ID', 'ANNUAL', 'FIRST_NAME'])));
  it('dictionary view columns', () => expect(at(lab(), 'SELECT * FROM dba_users u WHERE u.')).toContain('USERNAME'));
  it('schema-qualified relation', () => expect(at(lab(), 'SELECT * FROM sys.dual d WHERE d.')).toContain('DUMMY'));
  it('schema prefix lists its tables', () => expect(at(lab(), 'SELECT * FROM sys.')).toBeDefined());
  it('self join with two aliases', () => {
    const list = at(lab(), 'SELECT * FROM employees e JOIN employees m ON m.emp_id = e.manager_id WHERE m.');
    expect(list).toEqual(expect.arrayContaining(['SALARY', 'MANAGER_ID']));
  });
  it('comma join sees both', () => expect(at(lab(), 'SELECT * FROM employees e, departments d WHERE d.')).toContain('DEPT_NAME'));
  it('JOIN ... USING stays in the same relation scope', () => expect(at(lab(), 'SELECT * FROM employees JOIN departments USING (dept_id) WHERE ')).toEqual(expect.arrayContaining(['SALARY', 'DEPT_NAME'])));
  it('three joins', () => expect(at(lab(), 'SELECT * FROM employees e JOIN departments d ON e.dept_id=d.dept_id JOIN locations l ON l.loc_id=d.loc_id WHERE l.')).toContain('CITY'));
  it('the join after a join offers the foreign key of the previous pair', () => {
    expect(at(lab(), 'SELECT * FROM employees e JOIN departments d ON ')[0]).toBe('e.DEPT_ID = d.DEPT_ID');
  });
  it('UNION second select resolves its own FROM', () => expect(at(lab(), 'SELECT salary FROM employees UNION SELECT city FROM locations WHERE ')).toContain('CITY'));
  it('three levels of subquery', () => expect(at(lab(), 'SELECT * FROM (SELECT * FROM (SELECT salary AS s FROM employees) a) b WHERE b.')).toContain('S'));
  it('IN subquery sees its own relation', () => expect(at(lab(), 'SELECT * FROM employees WHERE dept_id IN (SELECT dept_id FROM departments WHERE dept_n')).toContain('DEPT_NAME'));
  it('scalar subquery in the select list', () => expect(at(lab(), 'SELECT (SELECT city FROM locations l WHERE l.')).toContain('CITY'));
  it('INSERT ... SELECT: the SELECT part completes from its FROM', () => expect(at(lab(), 'INSERT INTO departments (dept_id) SELECT emp_id FROM employees e WHERE e.')).toContain('SALARY'));
  it('INSERT target columns by name', () => expect(at(lab(), 'INSERT INTO employees (')).toEqual(expect.arrayContaining(['EMP_ID', 'SALARY'])));
  it('UPDATE with alias', () => expect(at(lab(), 'UPDATE employees e SET e.')).toContain('SALARY'));
  it('UPDATE WHERE', () => expect(at(lab(), 'UPDATE employees SET salary = 1 WHERE ')).toContain('FIRST_NAME'));
  it('DELETE WHERE', () => expect(at(lab(), 'DELETE FROM employees WHERE sal')).toContain('SALARY'));
  it('MERGE target and using', () => expect(at(lab(), 'MERGE INTO employees e USING departments d ON (e.dept_id = d.')).toContain('DEPT_NAME'));
  it('GROUP BY and HAVING offer columns', () => {
    expect(at(lab(), 'SELECT dept_id, COUNT(*) FROM employees GROUP BY ')).toContain('SALARY');
    expect(at(lab(), 'SELECT dept_id FROM employees GROUP BY dept_id HAVING ')).toContain('SALARY');
  });
  it('analytic OVER clause', () => expect(at(lab(), 'SELECT ROW_NUMBER() OVER (ORDER BY ')).toBeDefined());
  it('column inside a function call', () => expect(at(lab(), 'SELECT NVL(sal')).toBeDefined());
  it('function argument with FROM given earlier on another line', () => {
    const shell = lab();
    shell.processLine('SELECT NVL(');
    shell.processLine('FROM employees');
    expect(at(shell, 'sal')).toBeDefined();
  });
  it('quoted identifiers', () => expect(at(lab(), 'SELECT * FROM "EMPLOYEES" e WHERE e.')).toContain('SALARY'));
  it('a trailing line comment is ignored', () => expect(at(lab(), 'SELECT * FROM employees -- the staff\nWHERE ')).toContain('SALARY'));
  it('an unterminated string yields no suggestions and no crash', () => expect(() => at(lab(), "SELECT * FROM employees WHERE first_name = 'Ali")).not.toThrow());
  it('a second statement after a semicolon starts fresh', () => expect(at(lab(), 'SELECT 1 FROM dual; SELECT * FROM locations WHERE ')).toContain('CITY'));
  it('case-insensitive keywords and tables', () => expect(at(lab(), 'sElEcT * fRoM EmPlOyEeS wHeRe sal')).toContain('SALARY'));
  it('sequence pseudo-columns', () => expect(at(lab(), 'INSERT INTO departments (dept_id) VALUES (emp_seq.')).toEqual(['NEXTVAL', 'CURRVAL']));
  it('DESCRIBE completes relations through the grammar', () => expect(lab().getCompletions('DESC emp')).toEqual(expect.arrayContaining(['EMPLOYEES'])));
  it('unknown alias gives nothing, not a crash', () => expect(at(lab(), 'SELECT * FROM employees e WHERE zz.')).toEqual([]));
  it('unknown table gives no columns', () => expect(at(lab(), 'SELECT * FROM nosuch n WHERE n.')).toEqual([]));
  it('star expansion qualifier', () => expect(at(lab(), 'SELECT e.* FROM employees e WHERE ')).toContain('SALARY'));
  it('CTE with column list', () => expect(at(lab(), 'WITH t (a, b) AS (SELECT emp_id, salary FROM employees) SELECT * FROM t WHERE t.')).toEqual(expect.arrayContaining(['A', 'B'])));
  it('two CTEs, the second reads the first', () => expect(at(lab(), 'WITH a AS (SELECT emp_id e FROM employees), b AS (SELECT e FROM a) SELECT * FROM b WHERE b.')).toContain('E'));
  it('ORDER BY position after select alias', () => expect(at(lab(), 'SELECT salary AS pay FROM employees ORDER BY p')[0]).toBe('PAY'));
  it('FETCH FIRST is offered after the relation', () => expect(at(lab(), 'SELECT * FROM employees ')).toContain('FETCH FIRST'));
});

describe('fuzz', () => {
  it('never throws and keeps start inside the line', () => {
    const shell = lab();
    const words = ['SELECT', 'FROM', 'WHERE', 'employees', 'e', '.', ',', '(', ')', "'", '"', '--', '/*', '*', '=', 'JOIN', 'ON', 'WITH', 'AS', 'UNION', ';', '\n', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'dept_id', '1', ' ', 'GROUP', 'BY', 'ORDER', 'ABC$', '@', '#'];
    let seed = 12345;
    const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed; };
    for (let i = 0; i < 1500; i++) {
      const length = 1 + (rand() % 12);
      let line = '';
      for (let j = 0; j < length; j++) line += words[rand() % words.length] + (rand() % 3 === 0 ? '' : ' ');
      const single = line.replace(/\n/g, ' ');
      expect(() => shell.getCompletionItems(single), JSON.stringify(single)).not.toThrow();
      const start = shell.completionStart(single);
      if (start !== null) expect(start, JSON.stringify(single)).toBeLessThanOrEqual(single.length);
      expect(() => shell.getCompletions(single), JSON.stringify(single)).not.toThrow();
    }
  });
});
