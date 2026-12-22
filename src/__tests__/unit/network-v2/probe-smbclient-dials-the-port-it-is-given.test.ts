/*
 * smbclient accepted -p PORT and -D DIR, dropped both, and dialled 445 whatever was typed: `-p 8445` reached a share through a
 * port nobody had opened, and a relay (netsh interface portproxy) looked closed as soon as the firewall refused 445 alone.
 * Authority: samba 4.15.13, source3/client/client.c (`port` handed to cli_cm_open, `base_directory` handed to do_cd before the
 * commands, "\nInvalid option %s: %s\n\n" followed by the usage) and popt's error texts.
 * Before the fix 6 of the 7 cases fail; the one that passes either way is the WITNESS (no option, port 445).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { IPAddress, SubnetMask, MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { Cable } from '@/network/hardware/Cable';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

const PASSWORD = 'Trois-cafes-sans-sucre!';

async function lab() {
  const server = new WindowsServer('SRV');
  const client = new LinuxPC('linux-pc', 'CLI', 0, 0);
  server.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
  new Cable('c').connect(server.getPorts()[0], client.getPorts()[0]);
  const shell = PowerShellSubShell.create(server).subShell;
  const ps = async (line: string): Promise<string> => (await shell.processLine(line)).output.join('\n').trim();
  await ps(`New-LocalUser marie -Password (ConvertTo-SecureString "${PASSWORD}" -AsPlainText -Force) | Out-Null`);
  await ps('New-Item -ItemType Directory C:\\Compta\\2026 | Out-Null');
  await ps('Set-Content C:\\Compta\\top.csv x');
  await ps('Set-Content C:\\Compta\\2026\\deep.csv x');
  await ps('New-SmbShare -Name Compta -Path C:\\Compta -FullAccess Everyone | Out-Null');
  const smb = (options: string): Promise<string> => client.executeCommand(`smbclient //10.0.0.1/Compta -U 'marie%${PASSWORD}' ${options}`);
  return { ps, smb };
}

const relay = 'netsh interface portproxy add v4tov4 listenport=8445 listenaddress=0.0.0.0 connectport=445 connectaddress=127.0.0.1';

beforeEach(() => { EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); });

describe('smbclient dials the port it is given', () => {
  it('a port nobody listens on times out: the firewall hides it', async () => {
    const { smb } = await lab();
    expect(await smb("-p 8445 -c 'ls'")).toContain('do_connect: Connection to 10.0.0.1 failed (Error NT_STATUS_IO_TIMEOUT)');
  });

  it('a relay answers on its own port while the firewall refuses 445', async () => {
    const { ps, smb } = await lab();
    await ps(relay);
    await ps('New-NetFirewallRule -Name Relay -DisplayName Relay -Direction Inbound -Protocol TCP -LocalPort 8445 -Action Allow | Out-Null');
    await ps('Disable-NetFirewallRule -DisplayGroup "File and Printer Sharing"');
    await ps('Set-NetFirewallProfile -Profile Domain,Private,Public -DefaultInboundAction Block');
    expect(await smb("-c 'ls'")).toContain('NT_STATUS_IO_TIMEOUT');
    expect(await smb("--port=8445 -c 'ls'")).toContain('top.csv');
  });

  it('a listing goes to that port too', async () => {
    const { smb } = await lab();
    expect(await smb('-L 10.0.0.1 -p 8445')).toContain('NT_STATUS_IO_TIMEOUT');
  });

  it('a port that is not a number is refused', async () => {
    const { smb } = await lab();
    expect(await smb("-p zorglub -c 'ls'")).toContain('Invalid option -p: invalid numeric value');
  });

  it('-D starts from the directory', async () => {
    const { smb } = await lab();
    const listed = await smb("-D 2026 -c 'ls'");
    expect(listed).toContain('deep.csv');
    expect(listed).not.toContain('top.csv');
  });

  it('-D on a missing directory stops before the commands', async () => {
    const { smb } = await lab();
    const answer = await smb("-D zorglub -c 'ls'");
    expect(answer).toContain('NT_STATUS_OBJECT_NAME_NOT_FOUND');
    expect(answer).not.toContain('blocks available');
  });

  it('WITNESS: without an option the share answers on 445', async () => {
    const { smb } = await lab();
    expect(await smb("-c 'ls'")).toContain('top.csv');
  });
});
