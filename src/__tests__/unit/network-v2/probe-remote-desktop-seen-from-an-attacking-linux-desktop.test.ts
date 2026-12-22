/**
 * Probe — a Linux desktop facing the RDP server of a Windows machine: what nmap recognises, whether xfreerdp finds its
 * display, and the name the attacker leaves in the Security log.
 *
 * Measured before the change: `nmap -sV` called an RDP server moved to port 13389 "unknown"; the server's Connection Confirm
 * carried a null source reference and null flags; `echo $DISPLAY` was empty in the terminal of a Linux desktop, so xfreerdp
 * refused to start; the 4625 of a failed NLA read `User32`, `Negotiate` and the server's own name as the workstation.
 *
 * Authorities: nmap 7.94, nmap-service-probes (probes TerminalServerCookie and TerminalServer and their matches);
 * FreeRDP 2.6.1, libfreerdp/core/nego.h (response flags); NTLM network logon fields as the SMB and WinRM servers already
 * write them.
 *
 * Discrimination: 4 of the 5 cases fail before the change; the witness passes either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Cable } from '@/network/hardware/Cable';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';

const SERVER = '192.168.95.10';
const RDP_TCP = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Terminal Server\\WinStations\\RDP-Tcp';

async function buildLab() {
  const server = new WindowsServer('SRV1');
  const desktop = new LinuxPC('linux-pc', 'PIRATE');
  const sw = new CiscoSwitch('switch-cisco', 'SW1');
  [server, desktop].forEach((device, index) => {
    new Cable(`c${index}`).connect(device.getPorts()[0], sw.getPort(`FastEthernet0/${index + 1}`)!);
    device.getPorts()[0].configureIP(new IPAddress(`192.168.95.${10 + index}`), new SubnetMask('255.255.255.0'));
  });
  server.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(server as never).subShell;
  const srv = async (line: string): Promise<string> => (await shell.processLine(line)).output.join('\n').trim();
  await srv('Set-ItemProperty -Path "HKLM:\\System\\CurrentControlSet\\Control\\Terminal Server" -Name fDenyTSConnections -Value 0');
  await srv('net user alice Bureau-Distant-2024! /add');
  return { server, desktop, srv };
}

describe('the RDP server seen from an attacking Linux desktop', () => {
  beforeEach(() => restoreProductionDefaults());

  it('is recognised by nmap -sV on its own port and on another one', async () => {
    const { desktop, srv } = await buildLab();
    expect(await desktop.executeCommand(`nmap -Pn -sV -p 3389 ${SERVER}`)).toMatch(/3389\/tcp open {2}ms-wbt-server Microsoft Terminal Services/);
    await srv(`Set-ItemProperty "${RDP_TCP}" -Name PortNumber -Value 13389`);
    await srv('Restart-Service TermService -Force');
    expect(await desktop.executeCommand(`nmap -Pn -sV -p 13389 ${SERVER}`)).toMatch(/13389\/tcp open {2}ms-wbt-server Microsoft Terminal Services/);
  });

  it('confirms a connection as Windows does', async () => {
    const { desktop } = await buildLab();
    const answer = desktop.getTcpStack().probeService(SERVER, 3389, '\x03\0\0*%\xe0\0\0\0\0\0Cookie: mstshash=nmap\r\n\x01\0\x08\0\x03\0\0\0') ?? '';
    expect([...answer].map((char) => char.charCodeAt(0))).toEqual([3, 0, 0, 19, 14, 0xd0, 0, 0, 0x12, 0x34, 0, 2, 0x1f, 8, 0, 2, 0, 0, 0]);
  });

  it('finds its display in the terminal of the desktop, not in a login shell', async () => {
    const { desktop } = await buildLab();
    expect(desktop.openShellSession({ onDesktop: true }).env.get('DISPLAY')).toBe(':0');
    expect(desktop.openShellSession({ user: 'user' }).env.get('DISPLAY')).toBeUndefined();
  });

  it('records the attacking machine in the 4625 of a failed NLA', async () => {
    const { server, desktop } = await buildLab();
    await desktop.executeCommand(`xfreerdp /v:${SERVER} /u:alice /p:wrong /cert:ignore +auth-only`);
    const failure = (server.eventLog.getEntriesStructured('Security', { newest: 50 }) ?? []).find((entry) => entry.eventId === 4625);
    expect(failure?.data).toMatchObject({
      LogonType: '3', WorkstationName: 'PIRATE', LogonProcessName: 'NtLmSsp', AuthenticationPackageName: 'NTLM',
      LmPackageName: '-', KeyLength: '0', IpAddress: '192.168.95.11',
    });
  });

  it('witness: the port is open to a plain scan', async () => {
    const { desktop } = await buildLab();
    expect(await desktop.executeCommand(`nmap -Pn -p 3389 ${SERVER}`)).toMatch(/3389\/tcp open/);
  });
});
