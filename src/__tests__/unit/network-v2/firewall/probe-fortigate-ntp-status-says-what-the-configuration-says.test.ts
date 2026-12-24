/**
 * `diagnose sys ntp status` on FortiOS 7.6.2, against the capture of a factory
 * box (fixtures/fortios-7.6.2-syntax2-capture.json, entry 89) and the output of
 * the 7.6.2 administration guide ("ipv4 server(10.1.100.11) 10.1.100.11 --
 * reachable(0xff) ... selected"). The S: and T: counters of the capture are
 * documented nowhere and are therefore not printed.
 *
 * Measured before: the server mode was read from the shared NTP agent, where it
 * means "master clock", so the command said `disabled` while `show system ntp`
 * said `enable`; the factory box claimed `ntpsync: disabled` with no server; a
 * server given by name was never contacted.
 *
 * On the previous commit 4 of 5 cases fall. The witness that holds either way is
 * `server-mode disable`.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { Cable } from '@/network/hardware/Cable';
import type { VirtualTimeScheduler } from '@/events/Scheduler';
import { installVirtualClock, converge } from '../../../support/ntpTime';

const STATUS = 'diagnose sys ntp status';
let clock: VirtualTimeScheduler;
let fortigate: FortiGate;

async function type(device: { executeCommand(line: string): Promise<string> }, ...lines: string[]): Promise<void> {
  for (const line of lines) await device.executeCommand(line);
}

const custom = (server: string): string[] => ['config system ntp', 'set ntpsync enable', 'set type custom',
  'config ntpserver', 'edit 1', `set server "${server}"`, 'next', 'end', 'end'];

describe('diagnose sys ntp status', () => {
  beforeEach(async () => {
    clock = installVirtualClock();
    fortigate = new FortiGate('firewall-fortinet', 'FGT');
    const reference = new CiscoRouter('R1');
    new Cable('c').connect(reference.getPort('GigabitEthernet0/0')!, fortigate.getPorts()[1]);
    await type(reference, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.0.0.1 255.255.255.0',
      'no shutdown', 'exit', 'ntp master 2', 'ip dns server', 'ip host time.example.com 10.0.0.1', 'end');
    await type(fortigate, 'config system interface', 'edit port2', 'set mode static', 'set ip 10.0.0.3 255.255.255.0', 'next', 'end');
  });

  it('the factory box is enabled, serves time and names the two FortiGuard servers', async () => {
    const said = await fortigate.executeCommand(STATUS);
    expect(said).toContain('synchronized: no, ntpsync: enabled, server-mode: enabled');
    expect(said).toMatch(/server\(ntp2\.fortiguard\.com\) unresolved -- unreachable[\s\S]*server\(ntp1\.fortiguard\.com\) unresolved -- unreachable/);
  });

  it('the server mode is the one of the configuration', async () => {
    await type(fortigate, ...custom('10.0.0.1'));
    expect(await fortigate.executeCommand('show system ntp')).toContain('set server-mode enable');
    expect(await fortigate.executeCommand(STATUS)).toContain('server-mode: enabled');
  });

  it('witness: server-mode disable is said too', async () => {
    await type(fortigate, 'config system ntp', 'set server-mode disable', 'end');
    expect(await fortigate.executeCommand(STATUS)).toContain('server-mode: disabled');
  });

  it('a synchronised server is shown with its address and selected', async () => {
    await type(fortigate, ...custom('10.0.0.1'));
    converge(clock, 400_000);
    expect(await fortigate.executeCommand(STATUS)).toMatch(/ipv4 server\(10\.0\.0\.1\) 10\.0\.0\.1 -- reachable\(0x[0-9a-f]+\) selected\n\tserver-version=4, stratum=2/);
  });

  it('a server given by name is resolved by the box and synchronises it', async () => {
    await type(fortigate, 'config system dns', 'set primary 10.0.0.1', 'set protocol cleartext', 'end', ...custom('time.example.com'));
    converge(clock, 400_000);
    const said = await fortigate.executeCommand(STATUS);
    expect(said).toContain('synchronized: yes');
    expect(said).toMatch(/server\(time\.example\.com\) 10\.0\.0\.1 -- reachable/);
  });
});
