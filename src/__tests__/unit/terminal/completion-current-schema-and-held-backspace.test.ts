/*
 * Probe — SQL*Plus completion follows the session's CURRENT_SCHEMA, and editing a statement with a held Backspace behaves like an IDE.
 * Reported: after ALTER SESSION SET CURRENT_SCHEMA the tables of that schema were not completed, ALTER SESSION SET CURRENT_SCHEMA itself was not
 * completed, and a held Backspace while editing a query "did not work normally".
 * Measured in Chromium before the fix (e2e, CDP auto-repeated Backspace): the popup reopened on every earlier word the deletion crossed (WHERE,
 * CONNECT BY, EMPLOYEES...), the grey ghost re-proposed the very text being deleted, deleting an auto-closed '(' left an orphan ')', and
 * `FROM ord` after ALTER SESSION SET CURRENT_SCHEMA = APP offered V$ views instead of APP.ORDERS, because the completion asked the login user.
 * ALTER SESSION SET offered the 63 instance parameters (lowercase, "name=") that the engine ignores, never CURRENT_SCHEMA nor CONTAINER.
 * Discriminated with git stash of src/terminal, src/components, src/database and src/network/oracle-net (the probe kept): 16 of 23 cases
 * fall before the fix. Seven pass either way: the six WITNESSES "Backspace inside the word refilters", "the dot keeps the member list",
 * "deleting the opener of a non-empty pair leaves the closer", "a table of the login schema is offered", "SELECT FROM v$ver still offers
 * dictionary views" and "the remote client completes the login schema", which prove the lab and the old behaviour that stays right, and
 * "typing after the deletion shows the ghost again", a non-regression case the old code passed because it never hid the ghost.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import type { ISubShell } from '@/terminal/subshells/ISubShell';
import type { CompletionPopup } from '@/terminal/sessions/TerminalSession';
import type { PairEdit } from '@/terminal/completion/sql/autoPair';

type Handle = {
  handleKey(e: { key: string; ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean; metaKey?: boolean }): boolean;
  setInputBuf(v: string): void;
  getInputBuf(): string;
  getCompletionPopup(): CompletionPopup | null;
  getGhostSuggestion(): string | null;
  autoPairEdit(previous: string, value: string, caret: number | null): PairEdit | null;
  setGhostTextEnabled(v: boolean): void;
  setCaret(position: number | null): void;
  caret: number | null;
  activeSubShell: ISubShell | null;
};

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  resetAllOracleInstances();
  Logger.reset();
});

function localSqlPlus(): SqlPlusSubShell {
  const server = new LinuxServer('linux-server', 'probe-db', 100, 100);
  const { subShell } = SqlPlusSubShell.create(server, ['/', 'as', 'sysdba']);
  for (const statement of [
    'CREATE TABLE employees (emp_id NUMBER, salary NUMBER);',
    'CREATE USER app IDENTIFIED BY app;',
    'CREATE TABLE app.orders (order_id NUMBER, amount NUMBER);',
    'CREATE TABLE app.order_lines (line_id NUMBER, order_id NUMBER);',
    'CREATE PROCEDURE app.purge_orders AS BEGIN NULL; END;',
    '/',
  ]) subShell.processLine(statement);
  return subShell;
}

function session(sub: ISubShell): Handle {
  const s = new LinuxTerminalSession('t1', new LinuxPC('linux-pc', 'PC1')) as unknown as Handle;
  s.activeSubShell = sub;
  s.setGhostTextEnabled(true);
  return s;
}

const key = (name: string, extra: object = {}) => ({ key: name, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...extra });

function type(s: Handle, text: string): void {
  for (const char of text) {
    s.handleKey(key(char));
    const line = s.getInputBuf();
    const at = s.caret ?? line.length;
    s.setInputBuf(line.slice(0, at) + char + line.slice(at));
    s.setCaret(at + 1);
    s.getCompletionPopup();
  }
}

function backspace(s: Handle, times = 1): void {
  for (let i = 0; i < times; i++) {
    s.handleKey(key('Backspace'));
    const line = s.getInputBuf();
    const at = s.caret ?? line.length;
    s.setInputBuf(line.slice(0, at - 1) + line.slice(at));
    s.setCaret(at - 1);
    s.getCompletionPopup();
  }
}

const popupTexts = (s: Handle): string[] | null => s.getCompletionPopup()?.items.map((item) => item.text) ?? null;
const texts = (sub: ISubShell, line: string, cursor = line.length): string[] => (sub.getCompletionItems?.(line, cursor) ?? []).map((item) => item.text);

describe('a held Backspace edits the statement the way an IDE does', () => {
  it('WITNESS: Backspace inside the word refilters the open popup', () => {
    const s = session(localSqlPlus());
    type(s, 'SELECT salary FROM employees e WHERE e.sal');
    backspace(s);
    expect(popupTexts(s)).toContain('SALARY');
  });

  it('WITNESS: deleting back to the dot keeps the member list', () => {
    const s = session(localSqlPlus());
    type(s, 'SELECT salary FROM employees e WHERE e.sal');
    backspace(s, 3);
    expect(popupTexts(s)).toEqual(expect.arrayContaining(['EMP_ID', 'SALARY']));
  });

  it('deleting past the start of the word closes the popup', () => {
    const s = session(localSqlPlus());
    type(s, 'SELECT salary FROM employees e WHERE e.sal');
    backspace(s, 4);
    expect(s.getInputBuf()).toBe('SELECT salary FROM employees e WHERE e');
    expect(s.getCompletionPopup()).toBeNull();
  });

  it('the popup stays closed over every earlier word the held Backspace crosses', () => {
    const s = session(localSqlPlus());
    type(s, 'SELECT salary FROM employees e WHERE e.sal');
    const seen: string[] = [];
    for (let i = 0; i < 18; i++) {
      backspace(s);
      if (s.getCompletionPopup() !== null && i >= 3) seen.push(s.getInputBuf());
    }
    expect(seen).toEqual([]);
  });

  it('a popup forced with Ctrl+Space closes when Backspace leaves its word', () => {
    const s = session(localSqlPlus());
    type(s, 'SELECT * FROM emp ');
    s.handleKey(key(' ', { ctrlKey: true }));
    expect(s.getCompletionPopup()).not.toBeNull();
    backspace(s);
    expect(s.getInputBuf()).toBe('SELECT * FROM emp');
    expect(s.getCompletionPopup()).toBeNull();
  });

  it('the ghost does not re-propose the text being deleted', () => {
    const s = session(localSqlPlus());
    type(s, 'SELECT * FROM employ');
    expect(s.getGhostSuggestion()).toBe('EES');
    backspace(s);
    expect(s.getGhostSuggestion()).toBeNull();
  });

  it('typing after the deletion shows the ghost again', () => {
    const s = session(localSqlPlus());
    type(s, 'SELECT * FROM employ');
    backspace(s);
    type(s, 'y');
    expect(s.getGhostSuggestion()).toBe('EES');
  });

  it('Backspace on an auto-closed ( deletes the pair', () => {
    const s = session(localSqlPlus());
    expect(s.autoPairEdit('SELECT COUNT()', 'SELECT COUNT)', 12)).toEqual({ value: 'SELECT COUNT', caret: 12 });
    expect(s.autoPairEdit("WHERE a = ''", "WHERE a = '", 10)).toEqual({ value: 'WHERE a = ', caret: 10 });
  });

  it('WITNESS: deleting the opener of a non-empty pair leaves the closer', () => {
    const s = session(localSqlPlus());
    expect(s.autoPairEdit('SELECT COUNT(x)', 'SELECT COUNTx)', 12)).toBeNull();
  });
});

describe('completion resolves unqualified names in the CURRENT_SCHEMA', () => {
  it('WITNESS: a table of the login schema is offered', () => {
    expect(texts(localSqlPlus(), 'SELECT * FROM employ')[0]).toBe('EMPLOYEES');
  });

  it('FROM offers the tables of the schema set by ALTER SESSION SET CURRENT_SCHEMA', () => {
    const sub = localSqlPlus();
    sub.processLine('ALTER SESSION SET CURRENT_SCHEMA = APP;');
    expect(texts(sub, 'SELECT * FROM ord').slice(0, 2)).toEqual(['ORDERS', 'ORDER_LINES']);
  });

  it('DESC, DROP TABLE and EXEC follow the current schema too', () => {
    const sub = localSqlPlus();
    sub.processLine('ALTER SESSION SET CURRENT_SCHEMA = APP;');
    expect(texts(sub, 'desc ord').slice(0, 2)).toEqual(['ORDERS', 'ORDER_LINES']);
    expect(texts(sub, 'DROP TABLE ord').slice(0, 2)).toEqual(['ORDERS', 'ORDER_LINES']);
    expect(texts(sub, 'EXEC purg')).toEqual(['PURGE_ORDERS']);
  });

  it('a grammar candidate says what it is', () => {
    const sub = localSqlPlus();
    sub.processLine('ALTER SESSION SET CURRENT_SCHEMA = APP;');
    expect(sub.getCompletionItems?.('desc ord').map((item) => item.kind)).toEqual(['table', 'table', 'schema', 'schema', 'schema']);
  });

  it('a grammar completion reads the line up to the caret', () => {
    const sub = localSqlPlus();
    sub.processLine('ALTER SESSION SET CURRENT_SCHEMA = APP;');
    expect(texts(sub, 'DROP TABLE ord CASCADE CONSTRAINTS', 14)).toEqual(['ORDERS', 'ORDER_LINES']);
  });
});

describe('ALTER SESSION SET offers what the engine evaluates', () => {
  it('the session attributes, not the instance parameters', () => {
    expect(texts(localSqlPlus(), 'ALTER SESSION SET ')).toEqual(['CURRENT_SCHEMA', 'CONTAINER', 'TIME_ZONE', 'NLS_DATE_FORMAT']);
  });

  it('the schemas after CURRENT_SCHEMA =', () => {
    const sub = localSqlPlus();
    expect(texts(sub, 'ALTER SESSION SET CURRENT_SCHEMA = A')).toContain('APP');
    expect(texts(sub, 'ALTER SESSION SET CURRENT_SCHEMA = ')).toEqual(expect.arrayContaining(['SYS', 'SYSTEM', 'APP']));
  });

  it('the written-together form CURRENT_SCHEMA=', () => {
    expect(texts(localSqlPlus(), 'ALTER SESSION SET current_schema=A')).toContain('current_schema=APP');
  });

  it('the root and the open PDBs after CONTAINER =', () => {
    expect(texts(localSqlPlus(), 'ALTER SESSION SET CONTAINER = ')).toEqual(['CDB$ROOT', 'ORCLPDB1']);
  });
});

describe('DML targets and MERGE', () => {
  it('INSERT INTO, UPDATE and DELETE FROM do not offer dictionary views', () => {
    const sub = localSqlPlus();
    for (const line of ['INSERT INTO v$ver', 'UPDATE v$ver', 'DELETE FROM v$ver']) expect(texts(sub, line)).not.toContain('V$VERSION');
  });

  it('WITNESS: SELECT FROM v$ver still offers dictionary views', () => {
    expect(texts(localSqlPlus(), 'SELECT * FROM v$ver')).toContain('V$VERSION');
  });

  it('MERGE INTO offers the target, then USING, then ON', () => {
    const sub = localSqlPlus();
    sub.processLine('ALTER SESSION SET CURRENT_SCHEMA = APP;');
    expect(texts(sub, 'MERGE INTO ord').slice(0, 2)).toEqual(['ORDERS', 'ORDER_LINES']);
    expect(texts(sub, 'MERGE INTO orders o ')).toContain('USING');
    expect(texts(sub, 'MERGE INTO orders o USING order_lines l ')).toContain('ON');
  });
});

describe('a remote SQL*Plus client follows the CURRENT_SCHEMA of its server session', () => {
  async function remoteClient(): Promise<SqlPlusSubShell> {
    const srv = new LinuxServer('linux-server', 'db1', 0, 0);
    const pc = new LinuxPC('linux-pc', 'pc1', 0, 0);
    srv.powerOn();
    pc.powerOn();
    new Cable('c').connect(srv.getPort('eth0') as never, pc.getPort('eth0') as never);
    for (const line of ['sudo ip link set eth0 up', 'sudo ip addr add 10.0.0.2/24 dev eth0']) await srv.executeCommand(line);
    for (const line of ['sudo ip link set eth0 up', 'sudo ip addr add 10.0.0.1/24 dev eth0']) await pc.executeCommand(line);
    await srv.executeCommand('echo "CREATE USER app IDENTIFIED BY app;\nCREATE TABLE app.orders (order_id NUMBER);" | sqlplus -S / as sysdba');
    const { subShell, loginOutput } = SqlPlusSubShell.create(pc, ['system/oracle@10.0.0.2:1521/ORCL']);
    expect(loginOutput).toContain('Connected to:');
    return subShell;
  }

  it('WITNESS: the remote client completes the login schema', async () => {
    const sub = await remoteClient();
    expect(texts(sub, 'SELECT * FROM ord')).not.toContain('ORDERS');
  });

  it('after ALTER SESSION SET CURRENT_SCHEMA sent over Oracle Net, FROM offers the tables of that schema', async () => {
    const sub = await remoteClient();
    const answer = await Promise.resolve(sub.processLine('ALTER SESSION SET CURRENT_SCHEMA = APP;'));
    expect(answer.output).toContain('Session altered.');
    expect(texts(sub, 'SELECT * FROM ord')[0]).toBe('ORDERS');
  });
});
