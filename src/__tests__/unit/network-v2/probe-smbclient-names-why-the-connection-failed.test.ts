/**
 * smbclient names the reason of a failed connection: a silent firewall is a timeout, not an unreachable host.
 *
 * Source: samba 4.15.13 (the package Ubuntu 22.04 ships), source3/libsmb/clidfs.c do_connect (DBG_WARNING, whose
 * macro in lib/util/debug.h prefixes the function name), source3/lib/errmap_unix.c (errno to NTSTATUS),
 * source3/libsmb/cliconnect.c (20 s limit), source3/libsmb/namequery.c (name_query_recv, NT_STATUS_NOT_FOUND).
 *
 * Discrimination (git stash of the sources): 5 of the 6 cases fall before the change. Passes either way: the WITNESS (the server is
 * reached when nothing stands in the way).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress, IPAddress, SubnetMask } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { Cable } from '@/network/hardware/Cable';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

function lab() {
  const server = new WindowsServer('SRV');
  const client = new LinuxPC('linux-pc', 'CLI', 0, 0);
  server.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
  new Cable('c').connect(server.getPorts()[0], client.getPorts()[0]);
  const shell = PowerShellSubShell.create(server).subShell;
  const ps = async (line: string): Promise<string> => (await shell.processLine(line)).output.join('\n').trim();
  const list = (target: string): Promise<string> => client.executeCommand(`smbclient -L //${target} -N`);
  return { server, client, ps, list };
}

const failure = (host: string, status: string): string => `do_connect: Connection to ${host} failed (Error ${status})`;

beforeEach(() => { EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); });

describe('smbclient names why the connection failed', () => {
  it('a port the firewall drops is a timeout', async () => {
    const { ps, list } = lab();
    await ps('Set-NetFirewallProfile -All -DefaultInboundAction Block');
    expect(await list('10.0.0.1')).toContain(failure('10.0.0.1', 'NT_STATUS_IO_TIMEOUT'));
  });

  it('a stopped service is a refusal', async () => {
    const { ps, list } = lab();
    await ps('Set-NetFirewallProfile -All -Enabled False');
    await ps('Stop-Service LanmanServer -Force');
    expect(await list('10.0.0.1')).toContain(failure('10.0.0.1', 'NT_STATUS_CONNECTION_REFUSED'));
  });

  it('a neighbour that does not exist is an unreachable host', async () => {
    const { list } = lab();
    expect(await list('10.0.0.77')).toContain(failure('10.0.0.77', 'NT_STATUS_HOST_UNREACHABLE'));
  });

  it('a network without a route is an unreachable network', async () => {
    const { list } = lab();
    expect(await list('172.16.0.1')).toContain(failure('172.16.0.1', 'NT_STATUS_NETWORK_UNREACHABLE'));
  });

  it('a name nobody knows is not found', async () => {
    const { list } = lab();
    expect(await list('zorglub')).toContain(failure('zorglub', 'NT_STATUS_NOT_FOUND'));
  });

  it('WITNESS: the same command reaches the server when nothing stands in the way', async () => {
    const { list } = lab();
    expect(await list('10.0.0.1')).not.toContain('do_connect');
  });
});
