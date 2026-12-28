/**
 * NetBIOS over TCP/IP listens on UDP 137 (names) and 138 (datagrams) on the address of each adapter, held by
 * System (PID 4), and `nbtstat -A <address>` / `nbtstat -a <name>` read the table of the other machine over the wire.
 *
 * Before: no UDP 137 nor 138 anywhere, and `nbtstat -A` / `-a` only printed the usage line.
 *
 * Sources: RFC 1002 4.2.12 to 4.2.18 (name query, node status, first-level encoding: the packets below are written by
 * hand from it, not by the encoder), Microsoft Learn `nbtstat` (switches are case-sensitive), and captured screens for
 * the remote table and `Host not found.` (stackoverflow 24908401, 52130866, 21087981).
 *
 * Discrimination (sources of 08f1774ad): 7 of the 8 cases fall. Passes either way: the WITNESS.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress, IPAddress, SubnetMask, type UDPPacket } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { Cable } from '@/network/hardware/Cable';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

const MASK = new SubnetMask('255.255.255.0');
const DISABLE = 'Get-CimInstance Win32_NetworkAdapterConfiguration -Filter "IPEnabled=TRUE" | Invoke-CimMethod -MethodName SetTcpipNetbios -Arguments @{TcpipNetbiosOptions=2}';

function lab() {
  const server = new WindowsServer('SRV-PAIE');
  const client = new WindowsPC('windows-pc', 'PC-COMPTA', 0, 0);
  const linux = new LinuxPC('linux-pc', 'LNX', 0, 0);
  const wire = new GenericSwitch('switch-generic', 'SW', 8, 0, 0);
  [server, client, linux].forEach((machine, index) => {
    machine.getPorts()[0].configureIP(new IPAddress(`10.0.0.${index + 1}`), MASK);
    new Cable(`c${index}`).connect(machine.getPorts()[0], wire.getPorts()[index]);
  });
  const shell = PowerShellSubShell.create(server).subShell;
  const ps = async (line: string): Promise<string> => (await shell.processLine(line)).output.join('\n').trim();
  return { server, client, linux, ps };
}

const NODE_STATUS_REQUEST = Uint8Array.from([
  0x12, 0x34, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0x20, ...[...`CK${'A'.repeat(30)}`].map((char) => char.charCodeAt(0)), 0, 0, 0x21, 0, 1,
]);

beforeEach(() => { EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); });

describe('the NetBIOS name service', () => {
  it('holds UDP 137 and 138 on the address of the adapter, owned by PID 4', async () => {
    const { server, ps } = lab();
    const table = await server.executeCommand('netstat -ano');
    expect(table).toMatch(/UDP\s+10\.0\.0\.1:137\s+\*:\*\s+4\b/);
    expect(table).toMatch(/UDP\s+10\.0\.0\.1:138\s+\*:\*\s+4\b/);
    expect(await ps('(Get-NetUDPEndpoint -LocalPort 137).LocalAddress')).toBe('10.0.0.1');
    server.getPorts()[0].configureIP(new IPAddress('10.0.0.9'), MASK);
    const moved = await server.executeCommand('netstat -ano');
    expect(moved).toContain('10.0.0.9:137');
    expect(moved).not.toContain('10.0.0.1:137');
  });

  it('closes both once NetBIOS is disabled on the adapter', async () => {
    const { server, client, ps } = lab();
    expect(await server.executeCommand('netstat -ano')).toContain(':137');
    await ps(DISABLE);
    expect(await server.executeCommand('netstat -ano')).not.toMatch(/:13[78]\b/);
    expect(await client.executeCommand('nbtstat -A 10.0.0.1')).toContain('    Host not found.');
  });

  it('answers a node status request written by hand from RFC 1002', () => {
    const { server, linux } = lab();
    const answers: Uint8Array[] = [];
    linux.udpBind(4137, ({ udp }: { udp: UDPPacket }) => { answers.push(udp.payload as Uint8Array); }, 'probe');
    linux.sendUdpDatagram(new IPAddress('10.0.0.1'), 137, 4137, NODE_STATUS_REQUEST, NODE_STATUS_REQUEST.length);
    expect(answers).toHaveLength(1);
    const bytes = [...answers[0]];
    expect(bytes.slice(0, 8)).toEqual([0x12, 0x34, 0x84, 0, 0, 0, 0, 1]);
    expect(bytes[56]).toBe(3);
    expect(String.fromCharCode(...bytes.slice(57, 72))).toBe('SRV-PAIE       ');
    expect(bytes.slice(72, 75)).toEqual([0x00, 0x04, 0x00]);
    expect(String.fromCharCode(...bytes.slice(75, 90))).toBe('WORKGROUP      ');
    expect(bytes.slice(90, 93)).toEqual([0x00, 0x84, 0x00]);
    expect(bytes.slice(111, 117)).toEqual(server.getPorts()[0].getMAC().getOctets());
  });

  it('nbtstat -A shows the table and the MAC address of the other machine', async () => {
    const { server, client } = lab();
    const mac = server.getPorts()[0].getMAC().toWindowsString();
    const lines = (await client.executeCommand('nbtstat -A 10.0.0.1')).split('\n').map((line) => line.trimEnd());
    const start = lines.indexOf('Node IpAddress: [10.0.0.2] Scope Id: []');
    expect(lines.slice(start, start + 12)).toEqual([
      'Node IpAddress: [10.0.0.2] Scope Id: []',
      '',
      '           NetBIOS Remote Machine Name Table',
      '',
      '       Name               Type         Status',
      '    ---------------------------------------------',
      '    SRV-PAIE       <00>  UNIQUE      Registered',
      '    WORKGROUP      <00>  GROUP       Registered',
      '    SRV-PAIE       <20>  UNIQUE      Registered',
      '',
      `    MAC Address = ${mac}`,
    ].concat(lines[start + 11]));
  });

  it('nbtstat -a finds the machine by a broadcast of its name', async () => {
    const { client } = lab();
    expect(await client.executeCommand('nbtstat -a srv-paie')).toMatch(/SRV-PAIE\s+<20>\s+UNIQUE/);
    const unknown = await client.executeCommand('nbtstat -a zorglub');
    expect(unknown).toContain('    Host not found.');
    expect(unknown).not.toContain('Remote Machine Name Table');
  });

  it('a stopped Server service drops the <20> name, a Linux machine is not found', async () => {
    const { client, ps } = lab();
    await ps('Stop-Service LanmanServer -Force');
    const table = await client.executeCommand('nbtstat -A 10.0.0.1');
    expect(table).toMatch(/SRV-PAIE\s+<00>\s+UNIQUE/);
    expect(table).not.toContain('<20>');
    expect(await client.executeCommand('nbtstat -A 10.0.0.3')).toContain('    Host not found.');
  });

  it('an inbound rule that blocks UDP 137 hides the table', async () => {
    const { client, ps } = lab();
    expect(await client.executeCommand('nbtstat -A 10.0.0.1')).toContain('MAC Address = ');
    await ps('New-NetFirewallRule -DisplayName NB -Direction Inbound -Protocol UDP -LocalPort 137 -Action Block');
    expect(await client.executeCommand('nbtstat -A 10.0.0.1')).toContain('    Host not found.');
  });

  it('WITNESS: the machines reach one another and nbtstat -n lists the local names', async () => {
    const { client } = lab();
    expect(await client.executeCommand('ping -n 1 10.0.0.1')).toContain('Reply from 10.0.0.1');
    expect(await client.executeCommand('nbtstat -n')).toMatch(/PC-COMPTA\s+<00>\s+UNIQUE/);
  });
});
