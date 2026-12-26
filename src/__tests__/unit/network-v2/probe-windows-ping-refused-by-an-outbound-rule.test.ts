/**
 * Probe: an echo request that the local firewall refuses prints `General failure.`, not `Request timed out.`.
 *
 * References (rule 8): no Microsoft page gives the text. First-hand outputs do: superuser.com 1694957 and 1319183 (an outbound block rule makes ping
 * answer "general failure") and 1355717, 1707811, 1939815, whose pasted outputs show the bare line `General failure.` once per echo, with the usual
 * statistics. `PING: transmit failed. General failure.` is the other form, already used here when the stack has no way to send. That the firewall
 * gives the bare form is deduced from these reports, which quote it without the prefix.
 *
 * Measured before the change: `Request timed out.`, as if the echo had left the machine.
 *
 * Discrimination: against the base, 3 of 5 cases fall. The two others pass either way: the WITNESS ping without a rule, and the inbound block on the
 * peer, which must stay a time-out.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress, IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

const REFUSED = 'General failure.';
const TIMEOUT = 'Request timed out.';

let sender: WindowsPC;
let peer: WindowsPC;

const ps = async (device: WindowsPC, line: string): Promise<string> =>
  (await PowerShellSubShell.create(device).subShell.processLine(line)).output.join('\n');
const block = (direction: 'Outbound' | 'Inbound'): string =>
  `New-NetFirewallRule -DisplayName NoPing -Direction ${direction} -Protocol ICMPv4 -Action Block | Out-Null`;
const linesOf = (output: string, wanted: string): number => output.split('\n').filter((line) => line.trim() === wanted).length;

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
  [sender, peer] = ['A', 'B'].map((name) => new WindowsPC('windows-pc', name, 0, 0));
  for (const [index, device] of [sender, peer].entries()) {
    device.powerOn();
    device.setCurrentUser('Administrator');
    device.getPorts()[0].configureIP(new IPAddress(`10.0.0.${index + 1}`), new SubnetMask('255.255.255.0'));
  }
  new Cable('c').connect(sender.getPorts()[0], peer.getPorts()[0]);
});

describe('ping and the firewall of the sender', () => {
  it('WITNESS: without a rule the neighbour answers', async () => {
    expect(await sender.executeCmdCommand('ping 10.0.0.2')).toContain('Reply from 10.0.0.2: bytes=32');
  });

  it('a blocked echo prints General failure once per attempt, then the statistics', async () => {
    await ps(sender, block('Outbound'));
    const output = await sender.executeCmdCommand('ping 10.0.0.2');
    expect(linesOf(output, REFUSED)).toBe(4);
    expect(output).not.toContain(TIMEOUT);
    expect(output).not.toContain('transmit failed');
    expect(output).toContain('Packets: Sent = 4, Received = 0, Lost = 4 (100% loss),');
  });

  it('PowerShell runs the same ping', async () => {
    await ps(sender, block('Outbound'));
    expect(linesOf(await ps(sender, 'ping -n 2 10.0.0.2'), REFUSED)).toBe(2);
  });

  it('the answers come back once the rule is disabled', async () => {
    await ps(sender, block('Outbound'));
    expect(await sender.executeCmdCommand('ping -n 1 10.0.0.2')).toContain(REFUSED);
    await ps(sender, 'Disable-NetFirewallRule -DisplayName NoPing');
    expect(await sender.executeCmdCommand('ping -n 1 10.0.0.2')).toContain('Reply from 10.0.0.2');
  });

  it('a block on the peer stays a time-out: the echo did leave', async () => {
    await ps(peer, block('Inbound'));
    const output = await sender.executeCmdCommand('ping -n 1 10.0.0.2');
    expect(output).toContain(TIMEOUT);
    expect(output).not.toContain(REFUSED);
  });
});
