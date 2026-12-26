/**
 * Probe - the .evtx file of a Windows event log.
 *
 * Measured first: each event rendered every event log of the machine and wrote every .evtx file again. The Syslog book, whose two
 * Windows machines run a scheduled task every five minutes, spent 62 % of its replay there, and an event of System moved the
 * date of Security.evtx.
 *
 * Discrimination (run on commit f0e838a12): the first two cases fall. The three others pass either way: they are the witnesses
 * that the file still says what the log holds, down to its size.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { WindowsPC } from '@/network/devices/WindowsPC';
import type { PSEventLogProvider } from '@/network/devices/windows/PSEventLogProvider';
import type { WindowsFileSystem } from '@/network/devices/windows/WindowsFileSystem';
import { isContentDeferred } from '@/network/core/DeferredContent';

const LOGS = 'C:\\Windows\\System32\\winevt\\Logs';
let clock: VirtualTimeScheduler;
let log: PSEventLogProvider;
let fs: WindowsFileSystem;
const fileOf = (name: string) => fs.resolve(`${LOGS}\\${name}.evtx`)!;
const write = (name: string, message: string): string => log.writeEventLog(name, 'Probe', 7, 'Information', message);

beforeEach(() => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
  const pc = new WindowsPC('windows-pc', 'PC') as unknown as { eventLog: PSEventLogProvider; fs: WindowsFileSystem };
  ({ eventLog: log, fs } = pc);
});

describe('an event', () => {
  it('leaves the files of the other logs alone', () => {
    const security = fileOf('Security');
    clock.advance(60_000);
    write('System', 'one');
    expect(fileOf('Security')).toBe(security);
    expect(fileOf('System').mtime.getTime()).toBeGreaterThan(security.mtime.getTime());
  });

  it('is rendered when the file is read, not when it is written', () => {
    write('System', 'one');
    expect(isContentDeferred(fileOf('System'))).toBe(true);
    expect(fileOf('System').content).toContain('one');
    expect(isContentDeferred(fileOf('System'))).toBe(false);
  });
});

describe('the file', () => {
  const sizeAndContent = (name: string): [number, number] => {
    const announced = fileOf(name).size;
    return [announced, fileOf(name).content.length];
  };

  it('announces its exact size', () => {
    write('System', 'one line\nand another');
    write('System', 'two');
    const [announced, real] = sizeAndContent('System');
    expect(announced).toBe(real);
  });

  it('keeps an exact size when a full log drops its oldest events, and when it is cleared', () => {
    log.setLogConfig('Application', { maxSizeKB: 2 });
    for (let i = 0; i < 40; i++) write('Application', `event ${'x'.repeat(i)}`);
    let [announced, real] = sizeAndContent('Application');
    expect(announced).toBe(real);
    expect(fileOf('Application').content).not.toContain('event \n');
    log.clearEventLog('Application');
    [announced, real] = sizeAndContent('Application');
    expect(announced).toBe(real);
  });

  it('says what the log holds', () => {
    write('System', 'one');
    write('System', 'two');
    expect(fileOf('System').content).toMatch(/ {2}one\n\nRecord #\d+ .*\n.*\n {2}two\n$/);
  });
});
