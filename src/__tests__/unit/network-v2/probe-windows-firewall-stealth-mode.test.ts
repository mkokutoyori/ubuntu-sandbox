/*
 * Stealth mode of the Windows firewall: while a profile is on, a port without a listener answers neither a TCP reset nor an
 * ICMP port unreachable. Sources: Microsoft KB 2586744 (on by default, DisableStealthMode REG_DWORD in the FirewallPolicy
 * profile keys and in the WindowsFirewall policy keys), "Preventing Port Scanning" (WFP), MS-GPFAS 2.2.3.2.
 * Before the change 5 of the 9 cases fail. Pass either way: the three WITNESS cases (open port, firewall off, Linux host)
 * and the loopback case.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress, IPAddress, SubnetMask } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { Cable } from '@/network/hardware/Cable';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

const LOCAL = 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\SharedAccess\\Parameters\\FirewallPolicy\\PublicProfile';
const POLICY = 'HKLM\\SOFTWARE\\Policies\\Microsoft\\WindowsFirewall\\PublicProfile';

async function lab() {
  const server = new WindowsServer('SRV');
  const client = new LinuxPC('linux-pc', 'CLI', 0, 0);
  server.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
  new Cable('c').connect(server.getPorts()[0], client.getPorts()[0]);
  const shell = PowerShellSubShell.create(server).subShell;
  const ps = async (line: string): Promise<string> => (await shell.processLine(line)).output.join('\n').trim();
  const scan = (options: string, target = '10.0.0.1') => client.executeCommand(`sudo nmap -Pn ${options} ${target}`);
  return { server, client, ps, scan };
}

beforeEach(() => { EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); });

describe('windows firewall stealth mode', () => {
  it('a TCP port without a listener is filtered, not closed', async () => {
    expect(await (await lab()).scan('-p 9999')).toMatch(/9999\/tcp\s+filtered/);
  });

  it('a FIN scan gets no reset either', async () => {
    expect(await (await lab()).scan('-sF -p 9999')).toMatch(/9999\/tcp\s+open\|filtered/);
  });

  it('a UDP port without a listener sends no port unreachable', async () => {
    expect(await (await lab()).scan('-sU -p 9999')).toMatch(/9999\/udp\s+open\|filtered/);
  });

  it('WITNESS: an open port still answers', async () => {
    expect(await (await lab()).scan('-p 445')).toMatch(/445\/tcp\s+open/);
  });

  it('WITNESS: with the firewall off the port is closed', async () => {
    const { ps, scan } = await lab();
    await ps('Set-NetFirewallProfile -All -Enabled False');
    expect(await scan('-p 9999')).toMatch(/9999\/tcp\s+closed/);
    expect(await scan('-sU -p 9999')).toMatch(/9999\/udp\s+closed/);
  });

  it('WITNESS: a Linux host still answers with a reset', async () => {
    const { client, ps } = await lab();
    expect(await ps('Test-NetConnection 10.0.0.2 -Port 9999 -InformationLevel Quiet')).toBe('False');
    expect(await client.executeCommand('nmap -Pn -p 9999 127.0.0.1')).toMatch(/9999\/tcp\s+closed/);
  });

  it('the machine itself is refused at once: loopback is not filtered', async () => {
    const { server } = await lab();
    expect(await server.executeCommand('curl http://127.0.0.1:9999')).toMatch(/Failed to connect to 127\.0\.0\.1 port 9999 after \d{1,3} ms/);
  });

  it('DisableStealthMode = 1 in the profile key gives the reset back, 0 hides again', async () => {
    const { server, scan } = await lab();
    expect(await scan('-p 9999')).toMatch(/9999\/tcp\s+filtered/);
    await server.executeCommand(`reg add ${LOCAL} /v DisableStealthMode /t REG_DWORD /d 1 /f`);
    expect(await scan('-p 9999')).toMatch(/9999\/tcp\s+closed/);
    await server.executeCommand(`reg add ${LOCAL} /v DisableStealthMode /t REG_DWORD /d 0 /f`);
    expect(await scan('-p 9999')).toMatch(/9999\/tcp\s+filtered/);
  });

  it('the policy key wins over the local one', async () => {
    const { server, scan } = await lab();
    await server.executeCommand(`reg add ${LOCAL} /v DisableStealthMode /t REG_DWORD /d 1 /f`);
    await server.executeCommand(`reg add ${POLICY} /v DisableStealthMode /t REG_DWORD /d 0 /f`);
    expect(await scan('-p 9999')).toMatch(/9999\/tcp\s+filtered/);
  });
});
