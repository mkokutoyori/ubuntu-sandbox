/*
 * Probe: a step's advanceMs lets the work that the timers it fires have started run to its end, as far as that work fits in the window,
 * before the step's own command runs.
 *
 * Measured before the fix (Syslog book, chapter 11): a scheduled task fired during a 300 s advance opens a pwsh runspace that sends
 * its Send-SyslogMessage datagram asynchronously; the next step, `cat /tmp/windows.txt` on the collector, found the capture empty,
 * because runTutorial applied advanceMs with the synchronous VirtualTimeScheduler.advance: a timer's callback ran, but whatever its
 * continuations scheduled after the first await (the next delay of the work, the next timer of the runspace) was armed once the
 * advance had already returned. The scheduler already carries the asynchronous form, advanceBy, which drains the runnable work
 * between due timers; the engine now uses it.
 *
 * Discrimination (git stash of src/labs/tutorial/engine.ts): 1 of 4 cases falls — the chained promise continuations, the shape of
 * the chapter 11 runspace: the step's `ls` ran before they did. Pass either way: the WITNESS (a timer whose callback writes at once,
 * which the synchronous advance already honoured); the work that waits again inside the window (the step's command is settled by
 * advanceUntilSettled, which already advanced to that pending timer while the command was not settled); and the NON-REGRESSION
 * case (work whose second wait lands beyond the window is still pending at the end of the step, and done once a later step advances
 * past it: the advance does not run past its target).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import type { Equipment } from '@/network/equipment/Equipment';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { runTutorial, type TutorialRun } from '@/labs/tutorial/engine';

let run: TutorialRun;

beforeAll(async () => {
  const scheduler = new VirtualTimeScheduler();
  __setDefaultScheduler(scheduler);
  const server = new LinuxServer('linux-server', 'SRV-A', 0, 0);
  scheduler.setTimeout(() => { server.writeTextFile('/tmp/at-once', 'x\n'); }, 1_000);
  scheduler.setTimeout(() => {
    void (async () => {
      await scheduler.delay(500);
      server.writeTextFile('/tmp/after-a-wait', 'x\n');
    })();
  }, 1_000);
  scheduler.setTimeout(() => {
    void (async () => {
      await Promise.resolve();
      await Promise.resolve();
      server.writeTextFile('/tmp/chained', 'x\n');
    })();
  }, 1_000);
  scheduler.setTimeout(() => {
    void (async () => {
      await scheduler.delay(5_000);
      server.writeTextFile('/tmp/beyond', 'x\n');
    })();
  }, 1_000);
  run = await runTutorial(new Map<string, Equipment>([['SRV-A', server]]), [
    { id: 'within', device: 'SRV-A', kind: 'shell', input: 'ls -1 /tmp/at-once /tmp/after-a-wait /tmp/chained /tmp/beyond', expects: [], advanceMs: 2_000 },
    { id: 'later', device: 'SRV-A', kind: 'shell', input: 'ls /tmp/beyond', expects: [], advanceMs: 5_000 },
  ]);
}, 120_000);

describe('advanceMs lets the work started by its timers finish within the window', () => {
  it('WITNESS: a timer whose callback writes at once is seen by the step', () => {
    expect(run.records[0].output).toMatch(/^\/tmp\/at-once$/m);
  });

  it('work that waits again inside the window is done when the step runs', () => {
    expect(run.records[0].output).toMatch(/^\/tmp\/after-a-wait$/m);
  });

  it('work made of chained promise continuations is done when the step runs', () => {
    expect(run.records[0].output).toMatch(/^\/tmp\/chained$/m);
  });

  it('NON-REGRESSION: work whose wait ends beyond the window is not done yet, and is once a later step reaches it', () => {
    expect(run.records[0].output).toMatch(/^ls: cannot access '\/tmp\/beyond': No such file or directory$/m);
    expect(run.records[1].output).toBe('/tmp/beyond');
  });
});
