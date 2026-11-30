/*
 * Probe: Get-/Set-/Enable-/Disable-NetAdapterRss (MicrosoftDocs/windows-powershell-docs, docset winserver2025-ps/NetAdapter/*.md). The four
 * cmdlets were listed as exported by the NetAdapter module and implemented by none: `Get-NetAdapterRss` answered "not recognised". They now
 * read and write ONE per-adapter store held by the machine (NetAdapterRssStore), so a Set is seen by Get and by Enable/Disable. The parameter
 * names, the Profile values (Closest, ClosestStatic, NUMA, NUMAStatic, Conservative), -Name wildcards and -PassThru come from the pages; the
 * default values are hardware dependent on a real adapter and are not sourceable (Enabled true, NUMAStatic, queues = min(processors, 4)).
 *
 * Measured before the change: 5 of 6 cases fall (the cmdlets do not exist); the witness (Get-NetAdapter on the same lab) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

type Shell = ReturnType<typeof PowerShellSubShell.create>['subShell'];
const run = async (sh: Shell, line: string) => (await sh.processLine(line)).output.join('\n').trim();

async function machine(): Promise<Shell> {
  const pc = new WindowsPC('windows-pc', 'PC1', 0, 0);
  pc.powerOn();
  const sh = PowerShellSubShell.create(pc).subShell;
  await run(sh, '$ConfirmPreference = "None"');
  return sh;
}

describe('NetAdapterRss', () => {
  it('witness: the adapter exists', async () => {
    const sh = await machine();
    expect(await run(sh, 'Get-NetAdapter | Select-Object -ExpandProperty Name')).toContain('Ethernet');
  });

  it('Get-NetAdapterRss answers with the documented properties', async () => {
    const sh = await machine();
    const out = await run(sh, 'Get-NetAdapterRss | Format-List -Property Name,Enabled,Profile,NumberOfReceiveQueues,BaseProcessorNumber,MaxProcessors');
    expect(out).toMatch(/Enabled\s*:\s*True/);
    expect(out).toMatch(/Profile\s*:\s*NUMAStatic/);
    expect(out).toMatch(/NumberOfReceiveQueues\s*:\s*\d+/);
  });

  it('Disable-NetAdapterRss is read back by Get-NetAdapterRss and Enable-NetAdapterRss undoes it', async () => {
    const sh = await machine();
    await run(sh, 'Disable-NetAdapterRss -Name "Ethernet 0"');
    expect(await run(sh, 'Get-NetAdapterRss -Name "Ethernet 0" | Select-Object -ExpandProperty Enabled')).toBe('False');
    await run(sh, 'Enable-NetAdapterRss -Name "Ethernet 0"');
    expect(await run(sh, 'Get-NetAdapterRss -Name "Ethernet 0" | Select-Object -ExpandProperty Enabled')).toBe('True');
  });

  it('Set-NetAdapterRss stores profile and queues and -PassThru returns them', async () => {
    const sh = await machine();
    const out = await run(sh, 'Set-NetAdapterRss -Name "Ethernet 0" -Profile Conservative -NumberOfReceiveQueues 2 -PassThru | Format-List -Property Profile,NumberOfReceiveQueues');
    expect(out).toMatch(/Profile\s*:\s*Conservative/);
    expect(await run(sh, 'Get-NetAdapterRss -Name "Ethernet 0" | Select-Object -ExpandProperty NumberOfReceiveQueues')).toBe('2');
  });

  it('an unknown profile is refused with the enumerator list and nothing is stored', async () => {
    const sh = await machine();
    const out = await run(sh, 'Set-NetAdapterRss -Name "Ethernet 0" -Profile Fastest');
    expect(out).toContain('Unable to match the identifier name Fastest');
    expect(out).toContain('Closest, ClosestStatic, NUMA, NUMAStatic, Conservative');
    expect(await run(sh, 'Get-NetAdapterRss -Name "Ethernet 0" | Select-Object -ExpandProperty Profile')).toBe('NUMAStatic');
  });

  it('a name that matches no adapter is an error, not a silent success', async () => {
    const sh = await machine();
    expect(await run(sh, 'Get-NetAdapterRss -Name "NoSuchAdapter"')).toMatch(/No MSFT_NetAdapter objects found|No .* objects found/);
  });
});
