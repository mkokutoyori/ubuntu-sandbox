/**
 * Probe: `bfd interval <tx> min_rx <rx> multiplier <n>` typed on an interface holds for the sessions created AFTER it.
 *
 * Measured: the command only rewrote the timers of the sessions that already existed on the interface. Typed before `bfd neighbor`, or before
 * OSPF brought a neighbour to Full under `bfd all-interfaces`, it changed nothing (the session was created with the 1000 ms defaults, so
 * `show bfd neighbors details` and the BFD control packets on the wire carried 1000000 microseconds whatever the operator typed). The agent now
 * keeps the timers per interface and every session it creates there starts with them.
 *
 * Discriminated with `git stash push -- src/network`: the case with the interval typed first falls before the change; the case with the
 * neighbour typed first (the order already supported) passes either way and is the witness that the lab is sound.
 */
import { describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';

async function show(lines: readonly string[]): Promise<string> {
  const router = new CiscoRouter('R1', 0, 0);
  router.powerOn?.();
  for (const line of ['enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.0.0.1 255.255.255.0', 'no shutdown', ...lines, 'end']) {
    await router.executeCommand(line);
  }
  return router.executeCommand('show bfd neighbors details');
}

describe('bfd interval applies to sessions created later', () => {
  it('witness: the neighbour first, then the interval', async () => {
    const output = await show(['bfd neighbor 10.0.0.2', 'bfd interval 300 min_rx 400 multiplier 5']);
    expect(output).toMatch(/MinTxInt: 300000\b/);
    expect(output).toMatch(/MinRxInt: 400000\b/);
  });

  it('the interval first, then the neighbour', async () => {
    const output = await show(['bfd interval 300 min_rx 400 multiplier 5', 'bfd neighbor 10.0.0.2']);
    expect(output).toMatch(/MinTxInt: 300000\b/);
    expect(output).toMatch(/MinRxInt: 400000\b/);
  });
});
