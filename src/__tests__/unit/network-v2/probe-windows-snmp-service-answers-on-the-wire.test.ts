/*
 * Reference: the Windows SNMP Service as Microsoft ships it (Install-WindowsFeature SNMP-Service installs the service "SNMP", whose parameters live under
 * HKLM\SYSTEM\CurrentControlSet\Services\SNMP\Parameters: ValidCommunities holds one REG_DWORD per community whose value is the access right NONE=1 NOTIFY=2 READ ONLY=4
 * READ WRITE=8 READ CREATE=16, PermittedManagers lists the hosts allowed to query, empty meaning every host, RFC1156Agent holds sysContact, sysLocation and sysServices).
 * With no community configured the service answers nothing, as on a real server. The answers come from the one SnmpAgent that Linux snmpd and the routers already use: no
 * second agent. sysDescr is the "Hardware: ... - Software: Windows Version 6.3 (Build <build> Multiprocessor Free)" string Windows Server reports for every release since
 * 2012, sysObjectID is 1.3.6.1.4.1.311.1.1.3.1.3, sysName is the computer name. These two values come from captures of real servers, not from a Microsoft page: no SNMP
 * page is in official_docs/, and TODO.md says so. cmd (reg) and PowerShell read the same registry, so a community written by either is honoured at the next request.
 * Before this change Install-WindowsFeature SNMP-Service reported nothing, no service named SNMP existed and an snmpget to the server timed out.
 *
 * Measured against the commit before (git stash push -- src/network): 11 cases, 7 fall, 4 pass either way: the WITNESS (the lab is wired and the server answers ping) and the three
 * refusals that hold when nothing answers (no community, right NONE, feature uninstalled), each paired in its own lab with a positive case that falls (sysName, PermittedManagers,
 * Stop/Start-Service).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { MACAddress, resetCounters } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { Cable } from '@/network/hardware/Cable';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.clear();
});

function powershell(device: WindowsServer) {
  const shell = PowerShellSubShell.create(device as never).subShell;
  return async (line: string) => (await shell.processLine(line)).output.join('\n').trim();
}

async function lab() {
  const server = new WindowsServer('DC01');
  server.powerOn();
  const manager = new LinuxPC('linux-pc', 'PC1');
  new Cable('c1').connect(manager.getPort('eth0')!, server.getPort('eth0')!);
  await manager.executeCommand('sudo su -');
  await manager.executeCommand('sudo ip addr add 10.0.9.1/24 dev eth0');
  await manager.executeCommand('sudo ip link set eth0 up');
  await server.executeCommand('netsh interface ip set address "Ethernet0" static 10.0.9.2 255.255.255.0');
  return { server, manager, ps: powershell(server) };
}

const KEY = 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\SNMP\\Parameters';
const GET = 'snmpget -v2c -c public -t 0.3 -r 0 10.0.9.2';

async function configured(rights = 4) {
  const env = await lab();
  await env.ps('Install-WindowsFeature -Name SNMP-Service');
  await env.server.executeCommand(`reg add "${KEY}\\ValidCommunities" /v public /t REG_DWORD /d ${rights} /f`);
  return env;
}

describe('witness', () => {
  it('WITNESS the lab is wired: the server answers an echo and has no SNMP service before the feature', async () => {
    const { server, manager, ps } = await lab();
    expect(await manager.executeCommand('ping -c 1 10.0.9.2')).toMatch(/1 received/);
    expect(await ps('Get-Service SNMP')).toMatch(/Cannot find any service|not found/i);
    expect(await server.executeCommand('sc query SNMP')).toMatch(/1060|does not exist/i);
  });
});

describe('install and configuration', () => {
  it('Install-WindowsFeature creates the SNMP service and it runs', async () => {
    const { ps } = await lab();
    await ps('Install-WindowsFeature -Name SNMP-Service');
    expect(await ps('(Get-Service SNMP).Status')).toBe('Running');
  });

  it('with no community configured the service answers nothing', async () => {
    const { manager, ps } = await lab();
    await ps('Install-WindowsFeature -Name SNMP-Service');
    expect(await manager.executeCommand(`${GET} 1.3.6.1.2.1.1.5.0`)).toMatch(/Timeout/);
  });

  it('the agent listens on UDP 161 under the SNMP service', async () => {
    const { server } = await configured();
    expect(await server.executeCommand('netstat -ano -p UDP')).toMatch(/UDP\s+0\.0\.0\.0:161\s+\*:\*\s+\d+/);
  });
});

describe('what the agent answers', () => {
  it('sysName is the computer name, sysDescr the Windows string with its build, sysObjectID the Microsoft one', async () => {
    const { manager } = await configured();
    expect(await manager.executeCommand(`${GET} 1.3.6.1.2.1.1.5.0`)).toBe('iso.3.6.1.2.1.1.5.0 = STRING: "DC01"');
    expect(await manager.executeCommand(`${GET} 1.3.6.1.2.1.1.1.0`)).toMatch(/= STRING: "Hardware: Intel64 Family 6 Model 85 Stepping 7 AT\/AT COMPATIBLE - Software: Windows Version 6\.3 \(Build 20348 Multiprocessor Free\)"$/);
    expect(await manager.executeCommand(`${GET} 1.3.6.1.2.1.1.2.0`)).toBe('iso.3.6.1.2.1.1.2.0 = OID: iso.3.6.1.4.1.311.1.1.3.1.3');
  });

  it('SNMPv1 is answered too, and the ifTable carries the packet counters', async () => {
    const { manager } = await configured();
    expect(await manager.executeCommand('snmpget -v1 -c public -t 0.3 -r 0 10.0.9.2 1.3.6.1.2.1.1.5.0')).toContain('"DC01"');
    expect(await manager.executeCommand(`${GET} 1.3.6.1.2.1.2.2.1.11.1`)).toMatch(/= Counter32: [1-9]\d*$/);
  });

  it('a community whose right is NONE (1) is not served', async () => {
    const none = await configured(1);
    expect(await none.manager.executeCommand(`${GET} 1.3.6.1.2.1.1.5.0`)).toMatch(/Timeout/);
  });

  it('sysContact and sysLocation come from the RFC1156Agent key, read at the next request', async () => {
    const { server, manager } = await configured();
    await server.executeCommand(`reg add "${KEY}\\RFC1156Agent" /v sysContact /t REG_SZ /d "noc@corp.local" /f`);
    await server.executeCommand(`reg add "${KEY}\\RFC1156Agent" /v sysLocation /t REG_SZ /d "Salle serveurs" /f`);
    expect(await manager.executeCommand(`${GET} 1.3.6.1.2.1.1.4.0`)).toContain('"noc@corp.local"');
    expect(await manager.executeCommand(`${GET} 1.3.6.1.2.1.1.6.0`)).toContain('"Salle serveurs"');
  });
});

describe('permitted managers and the service lifecycle', () => {
  it('PermittedManagers keeps out a host that is not listed and lets in one that is', async () => {
    const { server, manager } = await configured();
    await server.executeCommand(`reg add "${KEY}\\PermittedManagers" /v 1 /t REG_SZ /d 10.0.9.77 /f`);
    expect(await manager.executeCommand(`${GET} 1.3.6.1.2.1.1.5.0`)).toMatch(/Timeout/);
    await server.executeCommand(`reg add "${KEY}\\PermittedManagers" /v 1 /t REG_SZ /d 10.0.9.1 /f`);
    expect(await manager.executeCommand(`${GET} 1.3.6.1.2.1.1.5.0`)).toContain('"DC01"');
  });

  it('Stop-Service closes the port and Start-Service reopens it', async () => {
    const { manager, ps } = await configured();
    await ps('Stop-Service SNMP');
    expect(await manager.executeCommand(`${GET} 1.3.6.1.2.1.1.5.0`)).toMatch(/Timeout/);
    await ps('Start-Service SNMP');
    expect(await manager.executeCommand(`${GET} 1.3.6.1.2.1.1.5.0`)).toContain('"DC01"');
  });

  it('Uninstall-WindowsFeature removes the service and the answers stop', async () => {
    const { manager, ps } = await configured();
    await ps('Uninstall-WindowsFeature -Name SNMP-Service');
    expect(await manager.executeCommand(`${GET} 1.3.6.1.2.1.1.5.0`)).toMatch(/Timeout/);
    expect(await ps('Get-Service SNMP')).toMatch(/Cannot find any service|not found/i);
  });
});
