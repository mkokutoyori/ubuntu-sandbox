/**
 * The audit policy a Windows ships with, and what `auditpol /clear` leaves, from Microsoft's own pages: the table "Windows
 * Default" of "Audit Policy Recommendations" (client and server), "Command line process auditing" (the process creation
 * policy is "Not configured", event 4688 needs it to be enabled) and `auditpol clear` ("resets (disables) the system audit
 * policy for all subcategories"). The table leaves a blank where it states no default.
 *
 * The simulator audited process creation and termination out of the box, so the logon a reader looks for was buried under
 * 4688/4689 events; it left out five subcategories that Windows does audit; `/clear` restored the factory policy.
 *
 * Discriminated with `git stash push -- src/network`: 3 of the 4 cases fail. The WITNESS (4688 appears once the
 * subcategory is enabled) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

const DOCUMENTED: ReadonlyArray<readonly [string, string]> = [
  ['User Account Management', 'Success'], ['Account Lockout', 'Success'], ['Logoff', 'Success'], ['Logon', 'Success and Failure'],
  ['Network Policy Server', 'Success and Failure'], ['Special Logon', 'Success'], ['Audit Policy Change', 'Success'],
  ['Authentication Policy Change', 'Success'], ['Other System Events', 'Success and Failure'], ['Security State Change', 'Success'],
  ['System Integrity', 'Success and Failure'], ['Credential Validation', 'No Auditing'], ['Process Creation', 'No Auditing'],
];

beforeEach(() => EquipmentRegistry.resetInstance());

const machines = (): WindowsPC[] => {
  const machinesOfBothKinds = [new WindowsPC('windows-pc', 'PC1', 0, 0), new WindowsServer('SRV1')];
  for (const machine of machinesOfBothKinds) machine.setCurrentUser('Administrator');
  return machinesOfBothKinds;
};

async function setting(machine: WindowsPC, subcategory: string): Promise<string> {
  const text = await machine.executeCmdCommand(`auditpol /get /subcategory:"${subcategory}"`);
  return text.split('\n').find((line) => line.startsWith(`  ${subcategory} `))?.trim().slice(subcategory.length).trim() ?? text;
}

const processEvents = (machine: WindowsPC): Promise<string> => machine.executeCmdCommand('wevtutil qe Security /q:"*[System[(EventID=4688)]]" /f:text');

describe('the audit policy of a Windows out of the box', () => {
  it('is the documented default, on a client as on a server', async () => {
    for (const machine of machines()) {
      expect(await Promise.all(DOCUMENTED.map(async ([name]) => [name, await setting(machine, name)]))).toEqual(DOCUMENTED);
    }
  });

  it('writes no 4688 when a process starts', async () => {
    const [pc] = machines();
    await pc.executeCmdCommand('start notepad.exe');
    expect(await processEvents(pc)).not.toContain('4688');
  });

  it('auditpol /clear /y disables every subcategory instead of restoring the default', async () => {
    const [pc] = machines();
    expect(await pc.executeCmdCommand('auditpol /clear /y')).toBe('The command was successfully executed.');
    const policy = await pc.executeCmdCommand('auditpol /get /category:*');
    expect(policy).toContain('No Auditing');
    expect(policy).not.toMatch(/Success|Failure/);
  });

  it('WITNESS — 4688 appears once the subcategory is enabled', async () => {
    const [pc] = machines();
    await pc.executeCmdCommand('auditpol /set /subcategory:"Process Creation" /success:enable');
    await pc.executeCmdCommand('start notepad.exe');
    expect(await processEvents(pc)).toContain('4688');
  });
});
