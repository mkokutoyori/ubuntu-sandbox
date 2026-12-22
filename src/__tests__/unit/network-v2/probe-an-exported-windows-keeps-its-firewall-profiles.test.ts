/*
 * The export of a Windows machine kept its firewall rules but not its profiles, nor the category of its networks: a server
 * closed by default (`Set-NetFirewallProfile -DefaultInboundAction Block`) came back from the Import button open to everyone.
 * Before the change 3 of the 4 cases fail; the WITNESS (a machine with factory settings exports nothing about its firewall)
 * passes either way.
 */
import { describe, it, expect } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import type { WindowsPC } from '@/network/devices/WindowsPC';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { exportTopology, importTopology } from '@/store/topologySerializer';

const typed = async (device: WindowsPC, line: string): Promise<string> =>
  (await PowerShellSubShell.create(device).subShell.processLine(line)).output.join('\n');

const saved = (server: WindowsServer) => exportTopology('lab', new Map([[server.getId(), server]]), []);

async function reopenedAfter(...lines: string[]): Promise<WindowsPC> {
  const server = new WindowsServer('SRV');
  for (const line of lines) await typed(server, line);
  const { deviceInstances } = await importTopology(JSON.parse(JSON.stringify(saved(server))));
  return [...deviceInstances.values()][0] as WindowsPC;
}

describe('a reopened Windows machine keeps its firewall profiles', () => {
  it('closed by default stays closed by default', async () => {
    const server = await reopenedAfter('Set-NetFirewallProfile -Profile Domain,Private,Public -DefaultInboundAction Block');
    expect(await typed(server, '(Get-NetFirewallProfile -Profile Public).DefaultInboundAction')).toContain('Block');
  });

  it('the logging settings come back', async () => {
    const server = await reopenedAfter('Set-NetFirewallProfile -Profile Private -LogBlocked True -LogMaxSizeKilobytes 16384');
    const answer = await typed(server, 'Get-NetFirewallProfile -Profile Private | Format-List LogBlocked,LogMaxSizeKilobytes');
    expect(answer).toMatch(/LogBlocked\s+: True/);
    expect(answer).toMatch(/LogMaxSizeKilobytes : 16384/);
  });

  it('the category of a network comes back', async () => {
    const server = new WindowsServer('SRV');
    const port = server.getPorts()[0].getName();
    server.networkProfiles.set(server.adapterIfIndexOf(port), 'Private');
    const { deviceInstances } = await importTopology(JSON.parse(JSON.stringify(saved(server))));
    expect(([...deviceInstances.values()][0] as WindowsPC).networkCategoryOf(port)).toBe('Private');
  });

  it('WITNESS: factory settings write nothing about the firewall', () => {
    expect(JSON.stringify(saved(new WindowsServer('SRV')))).not.toContain('windowsFirewallRules');
  });
});
