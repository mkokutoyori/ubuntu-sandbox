/**
 * A Windows machine that has just booted has refused nobody: its Security log holds the logons of the boot, not a failed one. Authority:
 * Microsoft's page for event 4625 ("This event is generated when a logon request fails"); at boot nobody has asked to log on, and the
 * seeded 4625 claimed an interactive logon (type 2) for Administrator typed at the console by winlogon.exe from 127.0.0.1, with its
 * failure reason left as the raw insertion string `%%2313`.
 * Measured before the fix, on the Syslog book's lab: `(Get-WinEvent -FilterHashtable @{LogName='Security'; Id=4625}).Count` answered 1 on
 * SRV-FICHIERS before anyone had tried a password, so the book counted one failure more than the reader caused.
 * Discriminated with git stash on src/network: 2 of the 4 cases fall (no 4625 at boot, and the filter that then finds nothing). Pass
 * either way: the WITNESS that the boot logons (4624 for SYSTEM and LOCAL SERVICE) are still there, and the WITNESS that a failed logon
 * typed by someone still writes a 4625.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
});

const ps = async (server: WindowsServer, command: string): Promise<string> =>
  String(await server.executeCmdCommand(`pwsh -Command "${command}"`)).trim();

describe('a freshly booted Windows has refused nobody', () => {
  it('WITNESS: the boot logons of SYSTEM and LOCAL SERVICE are in the Security log', async () => {
    const server = new WindowsServer('SRV');
    expect(await ps(server, '(Get-WinEvent -LogName Security | Where-Object Id -eq 4624).Count')).toBe('2');
  });

  it('no 4625 at boot', async () => {
    const server = new WindowsServer('SRV');
    expect(await ps(server, '(Get-WinEvent -LogName Security | Where-Object Id -eq 4625).Count')).toBe('0');
  });

  it('a filter on 4625 finds nothing', async () => {
    const server = new WindowsServer('SRV');
    expect(await ps(server, "Get-WinEvent -FilterHashtable @{LogName='Security'; Id=4625}"))
      .toBe('Get-WinEvent: No events were found that match the specified selection criteria.');
  });

  it('WITNESS: a refused logon still writes a 4625', async () => {
    const server = new WindowsServer('SRV');
    await server.executeCmdCommand('net use \\\\127.0.0.1\\IPC$ /user:Administrator wrong');
    expect(Number(await ps(server, '(Get-WinEvent -LogName Security | Where-Object Id -eq 4625).Count'))).toBeGreaterThan(0);
  });
});
