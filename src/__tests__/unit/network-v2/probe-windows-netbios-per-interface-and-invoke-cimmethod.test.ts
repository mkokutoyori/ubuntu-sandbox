/**
 * NetBIOS over TCP/IP is a setting of each adapter: SetTcpipNetbios (Win32_NetworkAdapterConfiguration) stores
 * NetbiosOptions under NetBT\Parameters\Interfaces\Tcpip_{GUID} and opens or closes the session service (139)
 * on the address of that adapter.
 *
 * Sources: Microsoft Learn SetTcpipNetbios (options 0, 1, 2 and the return codes), NetworkingDsc DSC_NetBios.psm1
 * (registry location, `Invoke-CimMethod -MethodName SetTcpipNetbios -Arguments @{TcpipNetbiosOptions = ...}`).
 *
 * Discrimination (git stash of the sources): 4 of the 6 cases fall before the change. Pass either way: "SetTcpipNetbios 1
 * opens it again" (139 never closed before) and the WITNESS (445 answers whatever the setting).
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
  return { server, client, ps };
}

const ENABLED = 'Get-CimInstance Win32_NetworkAdapterConfiguration -Filter "IPEnabled=TRUE"';
const DISABLE = `${ENABLED} | Invoke-CimMethod -MethodName SetTcpipNetbios -Arguments @{TcpipNetbiosOptions=2}`;

beforeEach(() => { EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); });

describe('NetBIOS over TCP/IP per adapter', () => {
  it('listens on the address of the adapter, and follows it', async () => {
    const { server } = lab();
    expect(await server.executeCommand('netstat -an')).toContain('10.0.0.1:139');
    expect(await server.executeCommand('netstat -an')).not.toContain('0.0.0.0:139');
    server.getPorts()[0].configureIP(new IPAddress('10.0.0.9'), new SubnetMask('255.255.255.0'));
    const after = await server.executeCommand('netstat -an');
    expect(after).toContain('10.0.0.9:139');
    expect(after).not.toContain('10.0.0.1:139');
  });

  it('SetTcpipNetbios 2 answers 0, writes the registry and closes 139 only', async () => {
    const { client, ps } = lab();
    expect(await client.executeCommand('nmap -Pn -p 139,445 10.0.0.1')).toMatch(/139\/tcp open/);
    expect(await ps(`(${DISABLE}).ReturnValue`)).toBe('0');
    expect(await ps(`(${ENABLED}).TcpipNetbiosOptions`)).toBe('2');
    expect(await ps(`(Get-ItemProperty "HKLM:\\SYSTEM\\CurrentControlSet\\Services\\NetBT\\Parameters\\Interfaces\\Tcpip_$((${ENABLED}).SettingID)").NetbiosOptions`)).toBe('2');
    const scan = await client.executeCommand('nmap -Pn -p 139,445 10.0.0.1');
    expect(scan).toMatch(/139\/tcp filtered/);
    expect(scan).toMatch(/445\/tcp open/);
  });

  it('SetTcpipNetbios 1 opens it again', async () => {
    const { client, ps } = lab();
    await ps(DISABLE);
    await ps(DISABLE.replace('=2}', '=1}'));
    expect(await client.executeCommand('nmap -Pn -p 139 10.0.0.1')).toMatch(/139\/tcp open/);
  });

  it('accepts a class or a query, and refuses an unknown method', async () => {
    const { ps } = lab();
    expect(await ps('(Invoke-CimMethod -Query "SELECT * FROM Win32_NetworkAdapterConfiguration WHERE IPEnabled=TRUE" -MethodName SetTcpipNetbios -Arguments @{TcpipNetbiosOptions=2}).ReturnValue')).toBe('0');
    expect(await ps(`${ENABLED} | Invoke-CimMethod -MethodName Zorglub`)).toContain('Invalid method');
    expect(await ps(DISABLE.replace('=2}', '=7}'))).toContain('Invalid method Parameter(s)');
  });

  it('nbtstat -n shows the adapter address, then no name once disabled', async () => {
    const { server, ps } = lab();
    expect(await server.executeCommand('nbtstat -n')).toMatch(/Node IpAddress: \[10\.0\.0\.1\] Scope Id: \[\][\s\S]*SRV\s*<00>\s+UNIQUE/);
    await ps(DISABLE);
    expect(await server.executeCommand('nbtstat -n')).toContain('No names in cache');
  });

  it('WITNESS: SMB answers on 445 whatever the NetBIOS setting', async () => {
    const { client, ps } = lab();
    await ps(DISABLE);
    expect(await client.executeCommand('nc -zv 10.0.0.1 445')).toMatch(/succeeded|open/);
  });
});
