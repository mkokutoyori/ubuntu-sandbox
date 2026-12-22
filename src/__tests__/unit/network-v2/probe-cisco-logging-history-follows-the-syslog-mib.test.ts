/*
 * Probe: `show logging history` renders the CISCO-SYSLOG-MIB history table, as the Cisco IOS Embedded Syslog Manager Command Reference
 * (official_docs/cisco/ios-management/ios-embedded-syslog-manager-command-reference.pdf, `logging history`, Examples) prints it.
 *
 * Measured on a CiscoRouter before the fix: `timestamp:` printed the epoch in seconds (1797...), `entry number` restarted at 1 for the
 * oldest entry still held, the header read `0 recursive dropped` and `1 maximum table entry,`, and every line carried an indentation
 * of its own.
 * Authorities:
 *   - CISCO-SYSLOG-MIB (github.com/cisco/cisco-mibs, v2/CISCO-SYSLOG-MIB.my): clogHistTimestamp is "The value of sysUpTime when this
 *     message was generated", a TimeStamp in hundredths of a second; clogHistIndex is "A monotonically increasing integer", so an entry
 *     keeps its number while older ones are flushed;
 *   - the reference's example: `Syslog History Table:1 maximum table entries,`, `saving level ... or higher`, ` N messages ignored,
 *     0 dropped, 0 recursion drops`, ` N table entries flushed`, ` SNMP notifications not enabled`, `   entry number 2 : LINK-3-UPDOWN`,
 *     `    Interface FastEthernet0, changed state to up`, `    timestamp: 2766` (one entry flushed, so the one held is number 2).
 * The `SNMP notifications enabled` wording is not covered: no syslog notification is sent yet (TODO.md, `[cisco-syslog-notifications]`).
 *
 * Discriminated with git stash on src/network: 5 of 6 cases fall before the fix. Passes either way: the WITNESS that a message at the
 * history level enters the table with its tag, severity, mnemonic and text.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { VirtualTimeScheduler, __setDefaultScheduler, getDefaultScheduler } from '@/events/Scheduler';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';

beforeEach(() => {
  restoreProductionDefaults();
  __setDefaultScheduler(new VirtualTimeScheduler());
});

const pass = (seconds: number) => (getDefaultScheduler() as VirtualTimeScheduler).advanceBy(seconds * 1000);

async function router(lines: string[]): Promise<CiscoRouter> {
  const r = new CiscoRouter('R1');
  await r.executeCommand('enable');
  await r.executeCommand('configure terminal');
  for (const line of lines) await r.executeCommand(line);
  await r.executeCommand('end');
  return r;
}

async function flap(r: CiscoRouter): Promise<void> {
  for (const c of ['configure terminal', 'interface GigabitEthernet0/0', 'no shutdown', 'shutdown', 'end']) await r.executeCommand(c);
}

const timestamps = (history: string): number[] => [...history.matchAll(/^ {4}timestamp: (\d+)$/gm)].map((m) => Number(m[1]));
const entryNumbers = (history: string): number[] => [...history.matchAll(/^ {3}entry number (\d+) : /gm)].map((m) => Number(m[1]));

describe('show logging history follows CISCO-SYSLOG-MIB', () => {
  it('WITNESS: a message at the history level enters the table', async () => {
    const r = await router(['logging history errors']);
    await flap(r);
    const history = await r.executeCommand('show logging history');
    expect(history).toMatch(/LINK-3-UPDOWN/);
    expect(history).toMatch(/Interface GigabitEthernet0\/0, changed state to down/);
  });

  it('the timestamp is sysUpTime in hundredths of a second when the message was generated', async () => {
    const r = await router(['logging history errors', 'logging history size 5']);
    await pass(27.66);
    await flap(r);
    const stamps = timestamps(await r.executeCommand('show logging history'));
    expect(stamps.length).toBeGreaterThan(0);
    for (const stamp of stamps) {
      expect(stamp).toBeGreaterThanOrEqual(2766);
      expect(stamp).toBeLessThan(2766 + 100);
    }
  });

  it('a timestamp is frozen at generation: it does not follow the clock', async () => {
    const r = await router(['logging history errors']);
    await pass(10);
    await flap(r);
    const before = timestamps(await r.executeCommand('show logging history'));
    await pass(600);
    expect(timestamps(await r.executeCommand('show logging history'))).toEqual(before);
    expect(before[0]).toBeLessThan(10 * 100 + 100);
  });

  it('an entry keeps its clogHistIndex while older ones are flushed', async () => {
    const r = await router(['logging history notifications', 'logging history size 2']);
    await flap(r);
    const history = await r.executeCommand('show logging history');
    const flushed = Number(/^ (\d+) table entries flushed$/m.exec(history)![1]);
    expect(flushed).toBeGreaterThan(0);
    expect(entryNumbers(history)).toEqual([flushed + 1, flushed + 2]);
  });

  it('the header is the reference wording: entries, recursion drops', async () => {
    const r = await router([]);
    const history = await r.executeCommand('show logging history');
    expect(history.split('\n').slice(0, 5)).toEqual([
      'Syslog History Table:1 maximum table entries,',
      'saving level warnings or higher',
      ' 1 messages ignored, 0 dropped, 0 recursion drops',
      ' 0 table entries flushed',
      ' SNMP notifications not enabled',
    ]);
  });

  it('an entry is laid out as in the reference: 3, 4 and 4 spaces', async () => {
    const r = await router(['logging history errors']);
    await flap(r);
    const lines = (await r.executeCommand('show logging history')).split('\n');
    const at = lines.findIndex((line) => line.startsWith('   entry number '));
    expect(at).toBeGreaterThan(0);
    expect(lines[at]).toMatch(/^ {3}entry number \d+ : LINK-3-UPDOWN$/);
    expect(lines[at + 1]).toBe('    Interface GigabitEthernet0/0, changed state to down');
    expect(lines[at + 2]).toMatch(/^ {4}timestamp: \d+$/);
  });
});
