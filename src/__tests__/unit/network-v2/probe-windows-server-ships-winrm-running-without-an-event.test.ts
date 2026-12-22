/**
 * WinRM runs on a Windows Server as it ships: nobody started it, so no service control event names it.
 *
 * Source: official_docs (PowerShell 7.6, about_Remote_Requirements: Windows Server is enabled for remoting by default).
 * Seen through the Syslog book, whose chapter 5 read "Windows Remote Management entered the running state" where the
 * lab shows the event of the time service.
 *
 * Discrimination (git stash of the sources): the 3 cases fall before the change, the WITNESSES too: the service had no process,
 * and the start of the factory added two events to the four of the restart.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

beforeEach(() => { EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); });

function administrator() {
  const shell = PowerShellSubShell.create(new WindowsServer('SRV')).subShell;
  return async (line: string): Promise<string> => (await shell.processLine(line)).output.join('\n').trim();
}

const MENTIONS = "@(Get-WinEvent -LogName System | Where-Object Message -like '*Windows Remote Management*').Count";

describe('WinRM on a fresh server', () => {
  it('has no service control event', async () => {
    expect(await administrator()(MENTIONS)).toBe('0');
  });

  it('WITNESS: it runs, starts automatically, has a process and listens', async () => {
    const ps = administrator();
    expect(await ps('(Get-Service WinRM).Status')).toBe('Running');
    expect(await ps('(Get-Service WinRM).StartType')).toBe('Automatic');
    expect(await ps('tasklist /svc /fi "services eq WinRM"')).toContain('WinRM');
    expect(await ps('netstat -ano')).toMatch(/0\.0\.0\.0:5985\s+0\.0\.0\.0:0\s+LISTENING/);
  });

  it('WITNESS: a restart by the administrator is written', async () => {
    const ps = administrator();
    await ps('Restart-Service WinRM');
    expect(await ps(MENTIONS)).toBe('4');
  });
});
