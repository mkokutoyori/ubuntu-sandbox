/**
 * systemd starts together every unit whose predecessors are done: a unit waits for its After= chain and for nothing
 * else (job.c, job_is_runnable, systemd 249). Units were started one after the other in alphabetical order as soon as
 * one was free, so rsyslog, held by basic.target, ran before systemd-resolved, held by nothing but sysusers: a machine
 * that forwards its journals by name failed to resolve the collector at boot and waited 30 s.
 * service.c, service_setup_bus_name: BusName= orders a unit after dbus.socket for Type=dbus only; systemd-resolved is
 * Type=notify.
 *
 * Discrimination (parent commit): 3 of 4 fall. WITNESS: Type=dbus keeps its dependency.
 */
import { describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { orderUnits } from '@/network/devices/linux/systemd/UnitOrdering';

const after: Record<string, string[]> = { early: [], first: [], second: ['first'], aaa: ['second'] };
const graph = { edges: (unit: string, kind: 'after' | 'before') => (kind === 'after' ? after[unit] ?? [] : []) };

describe('the order of a boot', () => {
  it('a unit held by a long chain starts after those held by a short one, whatever their names', () => {
    expect(orderUnits(['aaa', 'first', 'second', 'early'], graph).order).toEqual(['first', 'early', 'second', 'aaa']);
  });

  it('the resolver answers before the journals are forwarded', async () => {
    const server = new LinuxServer('linux-server', 'vm', 0, 0);
    await server.executeCommand('reboot');
    const started = (await server.executeCommand("journalctl -b -o cat | grep -E '^Started (Network Name Resolution|System Logging Service)'")).split('\n');
    expect(started).toEqual(['Started Network Name Resolution.', 'Started System Logging Service.']);
  });
});

describe('BusName=', () => {
  const orderedAfter = async (unit: string): Promise<string[]> => {
    const server = new LinuxServer('linux-server', 'vm', 0, 0);
    return (await server.executeCommand(`systemctl show -p After --value ${unit}`)).trim().split(' ');
  };

  it('does not tie a notify service to the bus', async () => {
    expect(await orderedAfter('systemd-resolved')).not.toContain('dbus.socket');
  });

  it('WITNESS: ties a dbus service to it', async () => {
    expect(await orderedAfter('systemd-logind')).toContain('dbus.socket');
  });
});
