/**
 * TDD Tests — Phase 4: Window Functions, PL/SQL, lsnrctl
 *
 * RED phase: these tests define the desired behavior.
 * GREEN phase: implement features to make them pass.
 */

import { describe, test, expect, beforeEach } from 'vitest';
import { OracleDatabase } from '../../../database/oracle/OracleDatabase';

let executor: ReturnType<OracleDatabase['connectAsSysdba']>['executor'];

// Helper to execute SQL and return result
function exec(db: OracleDatabase, sql: string) {
  return db.executeSql(executor, sql);
}

describe('Window / Analytic Functions', () => {
  let db: OracleDatabase;

  beforeEach(() => {
    db = new OracleDatabase();
    db.instance.startup();
    const conn = db.connectAsSysdba();
    executor = conn.executor;

    exec(db, `CREATE TABLE sales (
      id NUMBER PRIMARY KEY,
      rep VARCHAR2(50),
      region VARCHAR2(50),
      amount NUMBER,
      sale_date DATE
    )`);
    exec(db, `INSERT INTO sales VALUES (1, 'Alice', 'East', 1000, DATE '2024-01-15')`);
    exec(db, `INSERT INTO sales VALUES (2, 'Bob', 'East', 1500, DATE '2024-01-20')`);
    exec(db, `INSERT INTO sales VALUES (3, 'Alice', 'East', 800, DATE '2024-02-10')`);
    exec(db, `INSERT INTO sales VALUES (4, 'Charlie', 'West', 2000, DATE '2024-01-25')`);
    exec(db, `INSERT INTO sales VALUES (5, 'Diana', 'West', 1200, DATE '2024-02-05')`);
    exec(db, `INSERT INTO sales VALUES (6, 'Bob', 'East', 900, DATE '2024-02-15')`);
    exec(db, `INSERT INTO sales VALUES (7, 'Charlie', 'West', 1800, DATE '2024-02-20')`);
    exec(db, `INSERT INTO sales VALUES (8, 'Alice', 'East', 1100, DATE '2024-03-01')`);
  });

  describe('ROW_NUMBER()', () => {
    test('assigns sequential numbers across all rows', () => {
      const result = exec(db, `
        SELECT rep, amount, ROW_NUMBER() OVER (ORDER BY amount DESC) AS rn
        FROM sales
        ORDER BY amount DESC
      `);
      expect(result.rows.length).toBe(8);
      // Highest amount first (ordered by amount DESC)
      expect(result.rows[0][2]).toBe(1); // rn=1 for highest
      expect(result.rows[7][2]).toBe(8); // rn=8 for lowest
    });

    test('assigns numbers within partitions', () => {
      const result = exec(db, `
        SELECT rep, amount, ROW_NUMBER() OVER (PARTITION BY region ORDER BY amount DESC) AS rn
        FROM sales
      `);
      expect(result.rows.length).toBe(8);
      // Each partition resets to 1
      const eastRows = result.rows.filter(r => {
        // Find the region column — need to check by rep
        return ['Alice', 'Bob'].includes(r[0] as string);
      });
      const rnValues = eastRows.map(r => r[2]);
      expect(rnValues).toContain(1); // First in partition
    });
  });

  describe('RANK()', () => {
    test('assigns rank with gaps for ties', () => {
      exec(db, `CREATE TABLE scores (name VARCHAR2(20), score NUMBER)`);
      exec(db, `INSERT INTO scores VALUES ('A', 100)`);
      exec(db, `INSERT INTO scores VALUES ('B', 90)`);
      exec(db, `INSERT INTO scores VALUES ('C', 90)`);
      exec(db, `INSERT INTO scores VALUES ('D', 80)`);

      const result = exec(db, `
        SELECT name, score, RANK() OVER (ORDER BY score DESC) AS rnk
        FROM scores
      `);
      expect(result.rows[0][2]).toBe(1); // A: rank 1
      expect(result.rows[1][2]).toBe(2); // B: rank 2 (tie)
      expect(result.rows[2][2]).toBe(2); // C: rank 2 (tie)
      expect(result.rows[3][2]).toBe(4); // D: rank 4 (gap!)
    });
  });

  describe('DENSE_RANK()', () => {
    test('assigns rank without gaps for ties', () => {
      exec(db, `CREATE TABLE scores (name VARCHAR2(20), score NUMBER)`);
      exec(db, `INSERT INTO scores VALUES ('A', 100)`);
      exec(db, `INSERT INTO scores VALUES ('B', 90)`);
      exec(db, `INSERT INTO scores VALUES ('C', 90)`);
      exec(db, `INSERT INTO scores VALUES ('D', 80)`);

      const result = exec(db, `
        SELECT name, score, DENSE_RANK() OVER (ORDER BY score DESC) AS drnk
        FROM scores
      `);
      expect(result.rows[0][2]).toBe(1); // A: dense_rank 1
      expect(result.rows[1][2]).toBe(2); // B: dense_rank 2 (tie)
      expect(result.rows[2][2]).toBe(2); // C: dense_rank 2 (tie)
      expect(result.rows[3][2]).toBe(3); // D: dense_rank 3 (no gap!)
    });
  });

  describe('SUM() OVER', () => {
    test('running total with ORDER BY', () => {
      const result = exec(db, `
        SELECT id, amount, SUM(amount) OVER (ORDER BY id) AS running_total
        FROM sales
        ORDER BY id
      `);
      expect(result.rows[0][2]).toBe(1000);  // 1000
      expect(result.rows[1][2]).toBe(2500);  // 1000+1500
      expect(result.rows[2][2]).toBe(3300);  // +800
    });

    test('partition sum without ORDER BY', () => {
      const result = exec(db, `
        SELECT rep, amount, SUM(amount) OVER (PARTITION BY region) AS region_total
        FROM sales
        ORDER BY id
      `);
      // East total: 1000+1500+800+900+1100 = 5300
      expect(result.rows[0][2]).toBe(5300);  // Alice/East
      expect(result.rows[1][2]).toBe(5300);  // Bob/East
      // West total: 2000+1200+1800 = 5000
      expect(result.rows[3][2]).toBe(5000);  // Charlie/West
    });
  });

  describe('COUNT() OVER', () => {
    test('count within partition', () => {
      const result = exec(db, `
        SELECT rep, COUNT(*) OVER (PARTITION BY rep) AS rep_count
        FROM sales
        ORDER BY rep
      `);
      // Alice has 3 sales, Bob has 2, Charlie has 2, Diana has 1
      const aliceRows = result.rows.filter(r => r[0] === 'Alice');
      expect(aliceRows[0][1]).toBe(3);
    });
  });

  describe('LAG and LEAD', () => {
    test('LAG returns previous row value', () => {
      const result = exec(db, `
        SELECT id, amount, LAG(amount, 1) OVER (ORDER BY id) AS prev_amount
        FROM sales
        ORDER BY id
      `);
      expect(result.rows[0][2]).toBe(null); // No previous for first row
      expect(result.rows[1][2]).toBe(1000);  // Previous is first row's amount
      expect(result.rows[2][2]).toBe(1500);  // Previous is second row's amount
    });

    test('LEAD returns next row value', () => {
      const result = exec(db, `
        SELECT id, amount, LEAD(amount, 1) OVER (ORDER BY id) AS next_amount
        FROM sales
        ORDER BY id
      `);
      expect(result.rows[0][2]).toBe(1500);  // Next is second row's amount
      expect(result.rows[7][2]).toBe(null);  // No next for last row
    });

    test('LAG with default value', () => {
      const result = exec(db, `
        SELECT id, amount, LAG(amount, 1, 0) OVER (ORDER BY id) AS prev_amount
        FROM sales
        ORDER BY id
      `);
      expect(result.rows[0][2]).toBe(0); // Default value for first row
    });
  });

  describe('NTILE', () => {
    test('distributes rows into n buckets', () => {
      const result = exec(db, `
        SELECT id, NTILE(4) OVER (ORDER BY id) AS quartile
        FROM sales
        ORDER BY id
      `);
      // 8 rows into 4 buckets: 2 per bucket
      expect(result.rows[0][1]).toBe(1); // bucket 1
      expect(result.rows[1][1]).toBe(1); // bucket 1
      expect(result.rows[2][1]).toBe(2); // bucket 2
      expect(result.rows[3][1]).toBe(2); // bucket 2
      expect(result.rows[6][1]).toBe(4); // bucket 4
      expect(result.rows[7][1]).toBe(4); // bucket 4
    });
  });

  describe('FIRST_VALUE, LAST_VALUE, NTH_VALUE', () => {
    test('FIRST_VALUE returns first value in partition', () => {
      const result = exec(db, `
        SELECT rep, amount,
          FIRST_VALUE(amount) OVER (PARTITION BY region ORDER BY amount DESC) AS highest
        FROM sales
        ORDER BY region, amount DESC
      `);
      expect(result.rows.length).toBe(8);
      // First row in each partition should have FIRST_VALUE = its own amount (highest in partition)
      expect(result.rows[0][2]).toBe(result.rows[0][1]);
    });

    test('LAST_VALUE with frame ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING', () => {
      const result = exec(db, `
        SELECT id, amount,
          LAST_VALUE(amount) OVER (ORDER BY id ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING) AS last_amt
        FROM sales
        ORDER BY id
      `);
      // LAST_VALUE with full frame should return the last row's amount for all rows
      const lastAmount = result.rows[result.rows.length - 1][1];
      expect(result.rows[0][2]).toBe(lastAmount);
      expect(result.rows[3][2]).toBe(lastAmount);
    });

    test('NTH_VALUE returns nth value in frame', () => {
      const result = exec(db, `
        SELECT id, amount,
          NTH_VALUE(amount, 2) OVER (ORDER BY id ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING) AS second_amt
        FROM sales
        ORDER BY id
      `);
      const secondAmount = result.rows[1][1];
      expect(result.rows[0][2]).toBe(secondAmount);
      expect(result.rows[4][2]).toBe(secondAmount);
    });
  });

  describe('PERCENT_RANK and CUME_DIST', () => {
    test('PERCENT_RANK is (rank-1)/(rows-1) over the whole result', () => {
      const result = exec(db, `
        SELECT id, amount, PERCENT_RANK() OVER (ORDER BY amount) AS pr
        FROM sales
        ORDER BY amount
      `);
      expect(result.rows.length).toBe(8);
      expect(result.rows[0][2]).toBe(0);
      expect(result.rows[7][2]).toBe(1);
      expect(result.rows[1][2]).toBeCloseTo(1 / 7);
    });

    test('CUME_DIST counts rows preceding or tied, divided by total', () => {
      // amounts: 800, 900, 1000, 1100, 1200, 1500, 1800, 2000 — all distinct
      const result = exec(db, `
        SELECT id, amount, CUME_DIST() OVER (ORDER BY amount) AS cd
        FROM sales
        ORDER BY amount
      `);
      expect(result.rows[0][2]).toBeCloseTo(1 / 8);
      expect(result.rows[7][2]).toBe(1);
    });

    test('CUME_DIST gives tied rows the same (upper-bound) value', () => {
      exec(db, `INSERT INTO sales VALUES (9, 'Eve', 'East', 800, DATE '2024-03-05')`);
      const result = exec(db, `
        SELECT id, amount, CUME_DIST() OVER (ORDER BY amount) AS cd
        FROM sales
        ORDER BY amount, id
      `);
      // Two rows tied at 800 out of 9 → both 2/9.
      expect(result.rows[0][2]).toBeCloseTo(2 / 9);
      expect(result.rows[1][2]).toBeCloseTo(2 / 9);
    });
  });

  describe('MIN/MAX over windows on non-numeric data', () => {
    test('MIN/MAX OVER work on VARCHAR2 columns via Oracle ordering', () => {
      const result = exec(db, `
        SELECT id,
          MIN(rep) OVER (PARTITION BY region) AS first_rep,
          MAX(rep) OVER (PARTITION BY region) AS last_rep
        FROM sales
        WHERE region = 'East'
        ORDER BY id
      `);
      expect(result.rows[0][1]).toBe('Alice');
      expect(result.rows[0][2]).toBe('Bob');
    });
  });

  describe('unknown analytic functions', () => {
    test('raise ORA-00904 instead of silently returning NULL', () => {
      expect(() => exec(db, `
        SELECT id, NO_SUCH_ANALYTIC() OVER (ORDER BY id) AS x FROM sales
      `)).toThrow(/ORA-00904/);
    });
  });

  describe('Window frame specifications', () => {
    test('SUM with ROWS BETWEEN 1 PRECEDING AND 1 FOLLOWING', () => {
      const result = exec(db, `
        SELECT id, amount,
          SUM(amount) OVER (ORDER BY id ROWS BETWEEN 1 PRECEDING AND 1 FOLLOWING) AS moving_sum
        FROM sales
        ORDER BY id
      `);
      expect(result.rows.length).toBe(8);
      const amounts = result.rows.map((r: any[]) => Number(r[1]));
      expect(result.rows[0][2]).toBe(amounts[0] + amounts[1]);
      expect(result.rows[1][2]).toBe(amounts[0] + amounts[1] + amounts[2]);
      expect(result.rows[7][2]).toBe(amounts[6] + amounts[7]);
    });

    test('AVG with ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW (running average)', () => {
      const result = exec(db, `
        SELECT id, amount,
          AVG(amount) OVER (ORDER BY id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS running_avg
        FROM sales
        ORDER BY id
      `);
      const amounts = result.rows.map((r: any[]) => Number(r[1]));
      expect(result.rows[0][2]).toBe(amounts[0]);
      expect(result.rows[1][2]).toBe((amounts[0] + amounts[1]) / 2);
    });
  });
});

describe('PL/SQL Anonymous Blocks', () => {
  let db: OracleDatabase;

  beforeEach(() => {
    db = new OracleDatabase();
    db.instance.startup();
    const conn = db.connectAsSysdba();
    executor = conn.executor;
  });

  describe('Simple blocks', () => {
    test('executes BEGIN...END block', () => {
      const result = exec(db, `
        BEGIN
          NULL;
        END;
      `);
      expect(result.message).toContain('PL/SQL procedure successfully completed');
    });

    test('DBMS_OUTPUT.PUT_LINE produces output', () => {
      // Enable server output first
      exec(db, "ALTER SESSION SET SERVEROUTPUT = ON");
      const result = exec(db, `
        BEGIN
          DBMS_OUTPUT.PUT_LINE('Hello, Oracle!');
        END;
      `);
      expect(result.message).toContain('Hello, Oracle!');
    });

    test('multiple DBMS_OUTPUT.PUT_LINE calls', () => {
      exec(db, "ALTER SESSION SET SERVEROUTPUT = ON");
      const result = exec(db, `
        BEGIN
          DBMS_OUTPUT.PUT_LINE('Line 1');
          DBMS_OUTPUT.PUT_LINE('Line 2');
          DBMS_OUTPUT.PUT_LINE('Line 3');
        END;
      `);
      expect(result.message).toContain('Line 1');
      expect(result.message).toContain('Line 2');
      expect(result.message).toContain('Line 3');
    });
  });

  describe('Variable declarations', () => {
    test('DECLARE block with variable assignment', () => {
      exec(db, "ALTER SESSION SET SERVEROUTPUT = ON");
      const result = exec(db, `
        DECLARE
          v_name VARCHAR2(50) := 'World';
        BEGIN
          DBMS_OUTPUT.PUT_LINE('Hello, ' || v_name || '!');
        END;
      `);
      expect(result.message).toContain('Hello, World!');
    });

    test('variable assignment from SELECT INTO', () => {
      exec(db, "ALTER SESSION SET SERVEROUTPUT = ON");
      const result = exec(db, `
        DECLARE
          v_count NUMBER;
        BEGIN
          SELECT COUNT(*) INTO v_count FROM DUAL;
          DBMS_OUTPUT.PUT_LINE('Count: ' || v_count);
        END;
      `);
      expect(result.message).toContain('Count: 1');
    });

    test('NUMBER variable arithmetic', () => {
      exec(db, "ALTER SESSION SET SERVEROUTPUT = ON");
      const result = exec(db, `
        DECLARE
          v_a NUMBER := 10;
          v_b NUMBER := 20;
          v_sum NUMBER;
        BEGIN
          v_sum := v_a + v_b;
          DBMS_OUTPUT.PUT_LINE('Sum: ' || v_sum);
        END;
      `);
      expect(result.message).toContain('Sum: 30');
    });
  });

  describe('Control flow', () => {
    test('IF-THEN-ELSE', () => {
      exec(db, "ALTER SESSION SET SERVEROUTPUT = ON");
      const result = exec(db, `
        DECLARE
          v_val NUMBER := 42;
        BEGIN
          IF v_val > 50 THEN
            DBMS_OUTPUT.PUT_LINE('Big');
          ELSE
            DBMS_OUTPUT.PUT_LINE('Small');
          END IF;
        END;
      `);
      expect(result.message).toContain('Small');
    });

    test('IF-ELSIF-ELSE', () => {
      exec(db, "ALTER SESSION SET SERVEROUTPUT = ON");
      const result = exec(db, `
        DECLARE
          v_grade NUMBER := 85;
        BEGIN
          IF v_grade >= 90 THEN
            DBMS_OUTPUT.PUT_LINE('A');
          ELSIF v_grade >= 80 THEN
            DBMS_OUTPUT.PUT_LINE('B');
          ELSIF v_grade >= 70 THEN
            DBMS_OUTPUT.PUT_LINE('C');
          ELSE
            DBMS_OUTPUT.PUT_LINE('F');
          END IF;
        END;
      `);
      expect(result.message).toContain('B');
    });

    test('FOR loop', () => {
      exec(db, "ALTER SESSION SET SERVEROUTPUT = ON");
      const result = exec(db, `
        BEGIN
          FOR i IN 1..5 LOOP
            DBMS_OUTPUT.PUT_LINE('i=' || i);
          END LOOP;
        END;
      `);
      expect(result.message).toContain('i=1');
      expect(result.message).toContain('i=5');
    });

    test('WHILE loop', () => {
      exec(db, "ALTER SESSION SET SERVEROUTPUT = ON");
      const result = exec(db, `
        DECLARE
          v_count NUMBER := 1;
        BEGIN
          WHILE v_count <= 3 LOOP
            DBMS_OUTPUT.PUT_LINE('count=' || v_count);
            v_count := v_count + 1;
          END LOOP;
        END;
      `);
      expect(result.message).toContain('count=1');
      expect(result.message).toContain('count=3');
    });
  });

  describe('Exception handling', () => {
    test('catches predefined exceptions', () => {
      exec(db, "ALTER SESSION SET SERVEROUTPUT = ON");
      const result = exec(db, `
        DECLARE
          v_val NUMBER;
        BEGIN
          SELECT 1/0 INTO v_val FROM DUAL;
          DBMS_OUTPUT.PUT_LINE('Should not reach here');
        EXCEPTION
          WHEN ZERO_DIVIDE THEN
            DBMS_OUTPUT.PUT_LINE('Division by zero caught');
        END;
      `);
      expect(result.message).toContain('Division by zero caught');
    });

    test('WHEN OTHERS catches all', () => {
      exec(db, "ALTER SESSION SET SERVEROUTPUT = ON");
      const result = exec(db, `
        BEGIN
          RAISE_APPLICATION_ERROR(-20001, 'Custom error');
        EXCEPTION
          WHEN OTHERS THEN
            DBMS_OUTPUT.PUT_LINE('Caught: ' || SQLERRM);
        END;
      `);
      expect(result.message).toContain('Caught:');
    });
  });

  describe('SQL in PL/SQL', () => {
    test('DML inside PL/SQL block', () => {
      exec(db, `CREATE TABLE test_plsql (id NUMBER, name VARCHAR2(50))`);
      const result = exec(db, `
        BEGIN
          INSERT INTO test_plsql VALUES (1, 'Test');
          INSERT INTO test_plsql VALUES (2, 'Test2');
        END;
      `);
      expect(result.message).toContain('PL/SQL procedure successfully completed');
      const check = exec(db, `SELECT COUNT(*) FROM test_plsql`);
      expect(check.rows[0][0]).toBe(2);
    });
  });
});

describe('Listener Control (lsnrctl)', () => {
  let db: OracleDatabase;

  beforeEach(() => {
    db = new OracleDatabase();
    db.instance.startup();
    const conn = db.connectAsSysdba();
    executor = conn.executor;
  });

  describe('Listener state', () => {
    test('listener starts in stopped state', () => {
      expect(db.instance.listenerStatus).toBe('stopped');
    });

    test('start listener', () => {
      const result = db.instance.startListener();
      expect(result).toMatch(/STATUS of the LISTENER[\s\S]*The command completed successfully$/);
      expect(db.instance.listenerStatus).toBe('running');
    });

    test('stop listener', () => {
      db.instance.startListener();
      const result = db.instance.stopListener();
      expect(result).toBe('The command completed successfully');
      expect(db.instance.listenerStatus).toBe('stopped');
    });

    test('listener status when running', () => {
      db.instance.startListener();
      const result = db.instance.getListenerStatus();
      expect(result).toContain('LISTENER');
      expect(result).toContain('1521');
      expect(result).toContain('ORCL');
    });

    test('listener status when stopped', () => {
      const result = db.instance.getListenerStatus();
      expect(result).toContain('no listener');
    });
  });
});

describe('Oracle Filesystem and Config', () => {
  let db: OracleDatabase;

  beforeEach(() => {
    db = new OracleDatabase();
    db.instance.startup();
    const conn = db.connectAsSysdba();
    executor = conn.executor;
  });

  describe('Environment variables', () => {
    test('ORACLE_HOME is set', () => {
      expect(db.instance.getParameter('ORACLE_HOME')).toBe('/u01/app/oracle/product/19c/dbhome_1');
    });

    test('ORACLE_SID is set', () => {
      expect(db.instance.getParameter('ORACLE_SID')).toBe('ORCL');
    });
  });

  describe('Configuration files content', () => {
    test('getInitOraContent returns init parameters', () => {
      const content = db.instance.getInitOraContent();
      expect(content).toContain('db_name');
      expect(content).toContain('ORCL');
      expect(content).toContain('sga_target');
      expect(content).toContain('processes');
    });

    test('getTnsNamesContent returns TNS entries', () => {
      const content = db.instance.getTnsNamesContent();
      expect(content).toContain('ORCL');
      expect(content).toContain('1521');
      expect(content).toContain('SERVICE_NAME');
    });

    test('getListenerOraContent returns listener config', () => {
      const content = db.instance.getListenerOraContent();
      expect(content).toContain('LISTENER');
      expect(content).toContain('1521');
      expect(content).toContain('SID_LIST');
    });
  });

  describe('Alert log', () => {
    test('records startup events', () => {
      // Instance is already started via connect
      const log = db.instance.getAlertLog();
      expect(log.length).toBeGreaterThan(0);
      expect(log.some(entry => entry.includes('Starting ORACLE instance'))).toBe(true);
    });

    test('records shutdown events', () => {
      db.instance.shutdown('IMMEDIATE');
      const log = db.instance.getAlertLog();
      expect(log.some(entry => entry.includes('Shutting down'))).toBe(true);
    });
  });
});

describe('CREATE VIEW and EXPLAIN PLAN', () => {
  let db: OracleDatabase;

  beforeEach(() => {
    db = new OracleDatabase();
    db.instance.startup();
    const conn = db.connectAsSysdba();
    executor = conn.executor;

    exec(db, `CREATE TABLE employees (
      id NUMBER PRIMARY KEY,
      name VARCHAR2(50),
      dept VARCHAR2(30),
      salary NUMBER
    )`);
    exec(db, `INSERT INTO employees VALUES (1, 'Alice', 'Engineering', 90000)`);
    exec(db, `INSERT INTO employees VALUES (2, 'Bob', 'Sales', 70000)`);
    exec(db, `INSERT INTO employees VALUES (3, 'Carol', 'Engineering', 95000)`);
    exec(db, `INSERT INTO employees VALUES (4, 'Dave', 'Sales', 65000)`);
  });

  describe('CREATE VIEW', () => {
    test('creates and queries a simple view', () => {
      const createResult = exec(db, `CREATE VIEW eng_employees AS SELECT id, name, salary FROM employees WHERE dept = 'Engineering'`);
      expect(createResult.message).toContain('View created');

      const result = exec(db, `SELECT * FROM eng_employees ORDER BY id`);
      expect(result.rows.length).toBe(2);
      expect(result.rows[0][1]).toBe('Alice');
      expect(result.rows[1][1]).toBe('Carol');
    });

    test('CREATE OR REPLACE VIEW', () => {
      exec(db, `CREATE VIEW dept_view AS SELECT name, dept FROM employees`);
      exec(db, `CREATE OR REPLACE VIEW dept_view AS SELECT name, salary FROM employees WHERE dept = 'Sales'`);

      const result = exec(db, `SELECT * FROM dept_view ORDER BY name`);
      expect(result.rows.length).toBe(2);
      expect(result.rows[0][0]).toBe('Bob');
    });

    test('DROP VIEW', () => {
      exec(db, `CREATE VIEW temp_view AS SELECT * FROM employees`);
      const dropResult = exec(db, `DROP VIEW temp_view`);
      expect(dropResult.message).toContain('View dropped');

      expect(() => exec(db, `SELECT * FROM temp_view`)).toThrow();
    });
  });

  describe('EXPLAIN PLAN', () => {
    test('generates execution plan for SELECT', () => {
      const result = exec(db, `EXPLAIN PLAN FOR SELECT * FROM employees WHERE salary > 80000`);
      expect(result.message).toBe('Explained.');
      expect(result.rows.length).toBeGreaterThan(0);
      // Should have columns: ID, OPERATION, NAME, ROWS, BYTES, COST
      expect(result.columns.length).toBe(6);
      expect(result.columns[0].name).toBe('ID');
      expect(result.columns[1].name).toBe('OPERATION');
      // Should contain TABLE ACCESS FULL
      const operations = result.rows.map((r: any[]) => r[1]);
      expect(operations).toContain('TABLE ACCESS FULL');
    });

    test('generates plan for INSERT', () => {
      const result = exec(db, `EXPLAIN PLAN FOR INSERT INTO employees VALUES (5, 'Eve', 'HR', 80000)`);
      expect(result.message).toBe('Explained.');
      expect(result.rows.length).toBeGreaterThan(0);
    });

    test('generates plan with statement_id', () => {
      const result = exec(db, `EXPLAIN PLAN SET STATEMENT_ID = 'test1' FOR SELECT name FROM employees`);
      expect(result.message).toBe('Explained.');
      expect(result.rows.length).toBeGreaterThan(0);
    });
  });

  describe('CREATE TRIGGER', () => {
    beforeEach(() => { exec(db, 'CREATE TABLE hr.trg_host (a NUMBER)'); });

    test('creates a BEFORE INSERT trigger', () => {
      const result = exec(db, `CREATE TRIGGER trg_emp_bi BEFORE INSERT ON hr.trg_host FOR EACH ROW BEGIN NULL; END`);
      expect(result.message).toContain('Trigger created');
    });

    test('creates an AFTER UPDATE OR DELETE trigger', () => {
      const result = exec(db, `CREATE TRIGGER trg_emp_aud AFTER UPDATE OR DELETE ON hr.trg_host FOR EACH ROW BEGIN NULL; END`);
      expect(result.message).toContain('Trigger created');
    });

    test('CREATE OR REPLACE TRIGGER', () => {
      exec(db, `CREATE TRIGGER trg_test BEFORE INSERT ON hr.trg_host FOR EACH ROW BEGIN NULL; END`);
      const result = exec(db, `CREATE OR REPLACE TRIGGER trg_test AFTER INSERT ON hr.trg_host FOR EACH ROW BEGIN NULL; END`);
      expect(result.message).toContain('Trigger created');
    });

    test('DROP TRIGGER', () => {
      exec(db, `CREATE TRIGGER trg_drop BEFORE INSERT ON hr.trg_host FOR EACH ROW BEGIN NULL; END`);
      const result = exec(db, `DROP TRIGGER trg_drop`);
      expect(result.message).toContain('Trigger dropped');
    });
  });
});

describe('Additional Oracle Functions', () => {
  let db: OracleDatabase;

  beforeEach(() => {
    db = new OracleDatabase();
    db.instance.startup();
    const conn = db.connectAsSysdba();
    executor = conn.executor;

    exec(db, `CREATE TABLE scores (
      id NUMBER PRIMARY KEY,
      student VARCHAR2(50),
      subject VARCHAR2(30),
      score NUMBER
    )`);
    exec(db, `INSERT INTO scores VALUES (1, 'Alice', 'Math', 90)`);
    exec(db, `INSERT INTO scores VALUES (2, 'Bob', 'Math', 80)`);
    exec(db, `INSERT INTO scores VALUES (3, 'Carol', 'Math', 85)`);
    exec(db, `INSERT INTO scores VALUES (4, 'Alice', 'Science', 95)`);
    exec(db, `INSERT INTO scores VALUES (5, 'Bob', 'Science', 70)`);
    exec(db, `INSERT INTO scores VALUES (6, 'Carol', 'Science', 88)`);
  });

  describe('MEDIAN, STDDEV, VARIANCE', () => {
    test('MEDIAN returns middle value', () => {
      const result = exec(db, `SELECT MEDIAN(score) FROM scores WHERE subject = 'Math'`);
      expect(result.rows[0][0]).toBe(85); // sorted: 80, 85, 90 → median is 85
    });

    test('MEDIAN with even count returns average of middle two', () => {
      exec(db, `INSERT INTO scores VALUES (7, 'Dave', 'Math', 75)`);
      const result = exec(db, `SELECT MEDIAN(score) FROM scores WHERE subject = 'Math'`);
      // sorted: 75, 80, 85, 90 → median = (80+85)/2 = 82.5
      expect(result.rows[0][0]).toBe(82.5);
    });

    test('STDDEV returns sample standard deviation', () => {
      const result = exec(db, `SELECT STDDEV(score) FROM scores WHERE subject = 'Math'`);
      const val = result.rows[0][0] as number;
      expect(val).toBeCloseTo(5.0, 0); // stddev of 80,85,90
    });

    test('VARIANCE returns sample variance', () => {
      const result = exec(db, `SELECT VARIANCE(score) FROM scores WHERE subject = 'Math'`);
      const val = result.rows[0][0] as number;
      expect(val).toBeCloseTo(25.0, 0); // variance of 80,85,90
    });
  });

  describe('LISTAGG', () => {
    test('LISTAGG concatenates values', () => {
      const result = exec(db, `SELECT subject, LISTAGG(student, ', ') FROM scores GROUP BY subject ORDER BY subject`);
      expect(result.rows.length).toBe(2);
      const mathRow = result.rows.find((r: any[]) => r[0] === 'Math');
      expect(mathRow).toBeTruthy();
      const names = String(mathRow![1]);
      expect(names).toContain('Alice');
      expect(names).toContain('Bob');
      expect(names).toContain('Carol');
    });
  });

  describe('DBMS_RANDOM', () => {
    test('DBMS_RANDOM.VALUE returns a random number', () => {
      const result = exec(db, `SELECT DBMS_RANDOM.VALUE FROM DUAL`);
      const val = result.rows[0][0] as number;
      expect(val).toBeGreaterThanOrEqual(0);
      expect(val).toBeLessThan(1);
    });

    test('DBMS_RANDOM.VALUE(low, high) returns within range', () => {
      const result = exec(db, `SELECT DBMS_RANDOM.VALUE(1, 100) FROM DUAL`);
      const val = result.rows[0][0] as number;
      expect(val).toBeGreaterThanOrEqual(1);
      expect(val).toBeLessThan(100);
    });

    test('DBMS_RANDOM.STRING returns a string', () => {
      const result = exec(db, `SELECT DBMS_RANDOM.STRING('U', 10) FROM DUAL`);
      const val = String(result.rows[0][0]);
      expect(val.length).toBe(10);
      expect(val).toMatch(/^[A-Z]+$/);
    });
  });

  describe('Subqueries in FROM (inline views)', () => {
    test('simple subquery in FROM', () => {
      const result = exec(db, `SELECT sub.student, sub.total_score FROM (SELECT student, SUM(score) AS total_score FROM scores GROUP BY student) sub ORDER BY sub.total_score DESC`);
      expect(result.rows.length).toBe(3);
      expect(result.rows[0][0]).toBe('Alice'); // 90+95=185
    });
  });

  describe('ROWNUM', () => {
    test('ROWNUM limits rows with WHERE ROWNUM <= N', () => {
      const result = exec(db, `SELECT * FROM scores WHERE ROWNUM <= 3`);
      expect(result.rows.length).toBe(3);
    });

    test('ROWNUM limits with different values', () => {
      const result = exec(db, `SELECT * FROM scores WHERE ROWNUM <= 1`);
      expect(result.rows.length).toBe(1);
    });

    test('WHERE ROWNUM = 1 returns the first row', () => {
      const result = exec(db, `SELECT * FROM scores WHERE ROWNUM = 1`);
      expect(result.rows.length).toBe(1);
    });

    test('WHERE ROWNUM = 2 returns no rows (Oracle semantics)', () => {
      const result = exec(db, `SELECT * FROM scores WHERE ROWNUM = 2`);
      expect(result.rows.length).toBe(0);
    });

    test('WHERE ROWNUM > 1 returns no rows (Oracle semantics)', () => {
      const result = exec(db, `SELECT * FROM scores WHERE ROWNUM > 1`);
      expect(result.rows.length).toBe(0);
    });

    test('ROWNUM counts only rows passing the rest of the predicate', () => {
      const result = exec(db, `SELECT student FROM scores WHERE subject = 'Science' AND ROWNUM <= 2`);
      expect(result.rows.length).toBe(2);
    });

    test('SELECT ROWNUM projects sequential numbers', () => {
      const result = exec(db, `SELECT ROWNUM, student FROM scores WHERE subject = 'Science'`);
      const nums = result.rows.map((r: any[]) => r[0]);
      expect(nums).toEqual([1, 2, 3]);
    });

    test('ROWNUM in subquery does not clobber outer query ROWNUM', () => {
      const result = exec(
        db,
        `SELECT ROWNUM, student FROM scores WHERE subject = (SELECT subject FROM scores WHERE ROWNUM = 1)`
      );
      const nums = result.rows.map((r: any[]) => r[0]);
      expect(nums).toEqual(nums.map((_: any, i: number) => i + 1));
    });
  });
});
