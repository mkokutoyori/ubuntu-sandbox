/**
 * Row locks between two sessions, measured on a real 19.3 (container ora19):
 * an UPDATE of a row another session changed waits (V$SESSION event
 * "enq: TX - row lock contention", V$LOCK request 6 against a TX 6 with
 * BLOCK=1, DBA_WAITERS Transaction / Exclusive / Exclusive) and completes on
 * the COMMIT of the holder; the first session to wait receives ORA-00060 and
 * keeps its other changes; NOWAIT, WAIT n and SKIP LOCKED see the row.
 * Before the change UPDATE and DELETE took no row lock at all: 7 of the 8
 * cases fall. "a different row" passes either way, it is the witness that
 * the two sessions work in the same lab.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';

describe('row locks', () => {
  let shells: SqlPlusSubShell[];
  let first: SqlPlusSubShell;
  let second: SqlPlusSubShell;
  let watcher: SqlPlusSubShell;

  const open = (server: LinuxServer): SqlPlusSubShell => {
    const { subShell } = SqlPlusSubShell.create(server, ['/', 'as', 'sysdba'], 'oracle');
    shells.push(subShell);
    return subShell;
  };
  const run = async (shell: SqlPlusSubShell, line: string): Promise<string> => (await shell.processLineCooperative(line)).output.join('\n');
  const start = (shell: SqlPlusSubShell, line: string): { readonly answer: Promise<string>; readonly settled: () => boolean } => {
    let settled = false;
    const answer = run(shell, line).then((text) => { settled = true; return text; });
    return { answer, settled: () => settled };
  };
  const turns = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 200); });

  beforeEach(async () => {
    shells = [];
    const server = new LinuxServer('linux-server', 'ORA', 0, 0);
    [first, second, watcher] = [open(server), open(server), open(server)];
    await run(watcher, 'CREATE TABLE system.t (id NUMBER PRIMARY KEY, v NUMBER);');
    await run(watcher, 'INSERT INTO system.t SELECT LEVEL, 0 FROM dual CONNECT BY LEVEL <= 5;');
    await run(watcher, 'COMMIT;');
    await run(first, 'UPDATE system.t SET v = 1 WHERE id = 1;');
  });

  afterEach(() => { for (const shell of shells) shell.dispose(); });

  it('an update of a different row does not wait', async () => {
    expect(await run(second, 'UPDATE system.t SET v = 2 WHERE id = 2;')).toContain('1 row updated.');
  });

  it('an update of the same row waits for the commit, then applies', async () => {
    const waiting = start(second, 'UPDATE system.t SET v = v + 10 WHERE id = 1;');
    await turns();
    expect(waiting.settled()).toBe(false);
    await run(first, 'COMMIT;');
    expect(await waiting.answer).toContain('1 row updated.');
    expect(await run(second, 'SELECT v FROM system.t WHERE id = 1;')).toMatch(/^\s+11$/m);
  });

  it('a delete of the same row waits, and a rollback frees it', async () => {
    const waiting = start(second, 'DELETE FROM system.t WHERE id = 1;');
    await turns();
    expect(waiting.settled()).toBe(false);
    await run(first, 'ROLLBACK;');
    expect(await waiting.answer).toContain('1 row deleted.');
  });

  it('the views name the blocker, the event and the two locks', async () => {
    const waiting = start(second, 'UPDATE system.t SET v = 2 WHERE id = 1;');
    await turns();
    const session = await run(watcher, 'SELECT event || \'|\' || state FROM v$session WHERE blocking_session IS NOT NULL;');
    expect(session).toContain('enq: TX - row lock contention|WAITING');
    expect((await run(watcher, "SELECT lmode || '/' || request || '/' || block AS l FROM v$lock WHERE type = 'TX' ORDER BY 1;")).match(/\d\/\d\/\d/g)).toEqual(['0/6/0', '6/0/1']);
    expect(await run(watcher, 'SELECT COUNT(DISTINCT id2) AS n FROM v$lock WHERE type = \'TX\';')).toMatch(/^\s+1$/m);
    expect(await run(watcher, "SELECT lock_type || '/' || mode_held || '/' || mode_requested AS w FROM dba_waiters;")).toContain('Transaction/Exclusive/Exclusive');
    await run(first, 'COMMIT;');
    await waiting.answer;
  });

  it('NOWAIT, WAIT and SKIP LOCKED see a row changed by an update', async () => {
    const nowait = await run(second, 'SELECT id FROM system.t WHERE id=1 FOR UPDATE NOWAIT;');
    expect(nowait).toContain('ORA-00054: resource busy and acquire with NOWAIT specified or timeout expired');
    expect(nowait).toMatch(/^ {22}\*$/m);
    expect(await run(second, 'SELECT id FROM system.t WHERE id = 1 FOR UPDATE WAIT 1;')).toContain('ORA-30006');
    expect((await run(second, 'SELECT id FROM system.t FOR UPDATE SKIP LOCKED;')).match(/^\s+\d$/gm)).toHaveLength(4);
  });

  it('the first session to wait is told of the deadlock and keeps its earlier change', async () => {
    await run(second, 'UPDATE system.t SET v = 2 WHERE id = 2;');
    const firstWaits = start(first, 'UPDATE system.t SET v = 1 WHERE id = 2;');
    await turns();
    const secondWaits = start(second, 'UPDATE system.t SET v = 2 WHERE id = 1;');
    expect(await firstWaits.answer).toContain('ORA-00060: deadlock detected while waiting for resource');
    expect(secondWaits.settled()).toBe(false);
    expect(await run(first, 'SELECT v FROM system.t WHERE id = 1;')).toMatch(/^\s+1$/m);
    await run(first, 'ROLLBACK;');
    expect(await secondWaits.answer).toContain('1 row updated.');
  });

  it('killing the holder frees the waiter', async () => {
    const waiting = start(second, 'UPDATE system.t SET v = 2 WHERE id = 1;');
    await turns();
    const holder = /(\d+,\d+)/.exec(await run(watcher, "SELECT h.sid || ',' || h.serial# AS k FROM v$session w JOIN v$session h ON h.sid = w.blocking_session;"))![1];
    await run(watcher, `ALTER SYSTEM KILL SESSION '${holder}' IMMEDIATE;`);
    expect(await waiting.answer).toContain('1 row updated.');
  });

  it('killing the waiter ends its wait', async () => {
    const waiting = start(second, 'UPDATE system.t SET v = 2 WHERE id = 1;');
    await turns();
    const waiter = /(\d+,\d+)/.exec(await run(watcher, "SELECT sid || ',' || serial# AS k FROM v$session WHERE blocking_session IS NOT NULL;"))![1];
    await run(watcher, `ALTER SYSTEM KILL SESSION '${waiter}';`);
    expect(await waiting.answer).toContain('ORA-00028: your session has been killed');
    expect(await run(watcher, 'SELECT COUNT(*) AS n FROM dba_waiters;')).toMatch(/^\s+0$/m);
  });
});
