/**
 * Windows: what a PowerShell script that ships the Security log to another machine relies on.
 *
 * Authorities: System.Net.Sockets.TcpClient and System.IO.StreamWriter (.NET reference pages), schtasks /RL and the
 * RunLevel element of the Task Scheduler schema (Microsoft Learn), and the prompts of `net user name *`.
 *
 * Measured on commit f1b73a5a7: every case falls except the last one, a witness (the same account does have its
 * rights once elevated).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { IPAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { Cable } from '@/network/hardware/Cable';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

let server: WindowsServer;
let ps: (line: string) => Promise<string>;

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  server = new WindowsServer('SRV');
  const shell = PowerShellSubShell.create(server).subShell;
  ps = async (text) => {
    let last = '';
    for (const line of text.split('\n')) last = (await shell.processLine(line)).output.join('\n').trim();
    return last;
  };
});

function receiver(): string[] {
  const collector = new LinuxServer('linux-server', 'COL', 0, 0);
  const [near] = server.getPorts();
  const [far] = collector.getPorts();
  new Cable('c').connect(near, far);
  near.configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
  far.configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
  const received: string[] = [];
  collector.getTcpStack().listen(514, { onAccept: (socket) => { socket.onData((data) => { received.push(String(data)); }); } });
  return received;
}

describe('sockets in PowerShell', () => {
  it('sends the lines of a StreamWriter through a real connection', async () => {
    const received = receiver();
    await ps([
      '$c = New-Object System.Net.Sockets.TcpClient',
      "$c.Connect('10.0.0.2', 514)",
      '$w = New-Object System.IO.StreamWriter($c.GetStream())',
      "$w.WriteLine('bonjour')",
      '$w.Close()',
    ].join('\n'));
    expect(received.join('')).toBe('bonjour\r\n');
  });

  it('throws when nothing listens, so that a script stops before moving its bookmark', async () => {
    receiver();
    await ps('$c = New-Object System.Net.Sockets.TcpClient');
    expect(await ps("$c.Connect('10.0.0.2', 9999)")).toContain('Exception calling "Connect" with "2" argument(s)');
  });
});

describe('record numbers', () => {
  it('follow one another inside one log, whatever the other logs write', async () => {
    const own = server.eventLog;
    own.writeEventLog('Security', 'x', 4720, 'SuccessAudit', 'first');
    own.writeEventLog('System', 'x', 1, 'Information', 'noise');
    own.writeEventLog('Security', 'x', 4726, 'SuccessAudit', 'second');
    const ids = (await ps('Get-WinEvent -LogName Security -MaxEvents 2 | ForEach-Object RecordId')).split('\n').map(Number);
    expect(ids[0] - ids[1]).toBe(1);
  });
});

describe('the account of a scheduled task', () => {
  const TASK = (level: string) => [
    "$a = New-ScheduledTaskAction -Execute pwsh.exe -Argument '-Command net user made Une-lampe-de-poche-1 /add'",
    `Register-ScheduledTask Make -Action $a -User SYSTEM ${level} | Out-Null`,
    'net user',
  ].join('\n');

  it('is SYSTEM, even when a filtered administrator holds the console', async () => {
    await ps('net user boss Une-lampe-de-poche-1 /add\nnet localgroup Administrators boss /add');
    await ps(TASK('-RunLevel Highest'));
    server.setCurrentUser('boss');
    expect(await ps('net user nope Une-lampe-de-poche-1 /add')).toContain('Access is denied');
    server.runScheduledTaskNow(server.scheduledTasks.get('make')!);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await ps('net user')).toMatch(/\bmade\b/);
    expect(await ps('whoami')).toMatch(/boss$/);
    expect(await ps('net user')).not.toMatch(/SYSTEM/);
  });

  it('keeps the filtered administrator away from the Security log until the console is elevated', async () => {
    await ps('net user boss Une-lampe-de-poche-1 /add\nnet localgroup Administrators boss /add');
    server.setCurrentUser('boss');
    expect(await ps('wevtutil cl Security')).toContain('Access is denied');
  });

  it('is written with its run level in the definition', async () => {
    await ps('auditpol /set /subcategory:"Other Object Access Events" /success:enable');
    await ps('schtasks /create /tn Haut /tr notepad.exe /sc daily /rl HIGHEST');
    expect(await ps("(Get-WinEvent -FilterHashtable @{LogName='Security';Id=4698} -MaxEvents 1).Message")).toContain('<RunLevel>HighestAvailable</RunLevel>');
  });
});

describe('net user name *', () => {
  it('asks twice, stores the password and shows it nowhere', async () => {
    await ps('net user marie Une-lampe-de-poche-1 /add');
    server.setTypedInput('Une-autre-lampe-22\nUne-autre-lampe-22');
    const shown = await ps('net user marie *');
    expect(shown).toBe('Type a password for the user: \nRetype the password to confirm: \nThe command completed successfully.');
    expect(server.checkPassword('marie', 'Une-autre-lampe-22')).toBe(true);
  });

  it('is still given on the line by whoever does not mind', async () => {
    await ps('net user marie Une-lampe-de-poche-1 /add');
    expect(server.checkPassword('marie', 'Une-lampe-de-poche-1')).toBe(true);
  });
});
