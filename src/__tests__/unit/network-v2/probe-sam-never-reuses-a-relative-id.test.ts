/**
 * A Windows machine reopened from a saved topology handed out relative identifiers that its restored accounts already held. Measured
 * in the Windows Server book lab (its departure file restores marie = 1006, paul = 1007, stagiaire = 1008): `New-LocalGroup Comptables`
 * received S-1-5-21-…-1006, marie's SID, `New-LocalUser adm-tech` received 1007, paul's, and julien, created after stagiaire was
 * deleted, received 1008. The account counter of the SAM restarted at its factory value because the export did not carry it and the
 * restore did not move it past the SIDs it put back. A RID is never handed out twice by a real SAM: an ACL or a group membership that
 * names the SID of a deleted account must not grant anything to the next account created.
 *
 * Now the export writes the counter when it differs from the factory one (`windowsAccounts.nextRid`), and the restore moves it past
 * every restored machine SID and up to the saved counter, never down.
 *
 * Discriminated with `git stash push -- src/network src/store`: 3 of 4 cases fail before the change. Passing either way: on a machine
 * that was never saved, a user and a group created one after the other get distinct RIDs (witness that the live counter is shared).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { exportTopology, importTopology } from '@/store/topologySerializer';

beforeEach(() => { EquipmentRegistry.getInstance().clear(); });

const shellOf = (device: WindowsServer) => {
  const sub = PowerShellSubShell.create(device).subShell;
  return async (line: string): Promise<string> => (await sub.processLine(line)).output.join('\n');
};

const PASSWORD = '(ConvertTo-SecureString "Trois-cafes-sans-sucre!" -AsPlainText -Force)';

function buildServer() {
  const server = new WindowsServer('SRV1');
  server.setCurrentUser('Administrator');
  return { server, ps: shellOf(server) };
}

async function reopen(server: WindowsServer) {
  const json = exportTopology('lab', new Map([[server.getId(), server]]), []);
  const back = await importTopology(JSON.parse(JSON.stringify(json)));
  const reopened = [...back.deviceInstances.values()].find((d) => d.getName() === 'SRV1') as WindowsServer;
  reopened.setCurrentUser('Administrator');
  return shellOf(reopened);
}

const sidOf = async (ps: (line: string) => Promise<string>, command: string): Promise<string> => (await ps(command)).trim();

describe('a reopened machine never hands out a RID twice', () => {
  it('a group created after the reopening does not get the SID of a restored user', async () => {
    const { server, ps } = buildServer();
    await ps(`New-LocalUser -Name marie -Password ${PASSWORD}`);
    const marie = await sidOf(ps, 'Get-LocalUser -Name marie | Select-Object -ExpandProperty SID');
    const reopened = await reopen(server);
    await reopened('New-LocalGroup -Name Comptables');
    const group = await sidOf(reopened, 'Get-LocalGroup -Name Comptables | Select-Object -ExpandProperty SID');
    expect(group).toMatch(/^S-1-5-21-\d+-\d+-\d+-\d+$/);
    expect(group).not.toBe(marie);
  });

  it('a user created after the reopening does not get the SID of a restored user', async () => {
    const { server, ps } = buildServer();
    await ps(`New-LocalUser -Name marie -Password ${PASSWORD}`);
    await ps(`New-LocalUser -Name paul -Password ${PASSWORD}`);
    const restored = [await sidOf(ps, 'Get-LocalUser -Name marie | Select-Object -ExpandProperty SID'), await sidOf(ps, 'Get-LocalUser -Name paul | Select-Object -ExpandProperty SID')];
    const reopened = await reopen(server);
    await reopened(`New-LocalUser -Name julien -Password ${PASSWORD}`);
    expect(restored).not.toContain(await sidOf(reopened, 'Get-LocalUser -Name julien | Select-Object -ExpandProperty SID'));
  });

  it('the RID of an account deleted before the save is not handed out after it', async () => {
    const { server, ps } = buildServer();
    await ps(`New-LocalUser -Name stagiaire -Password ${PASSWORD}`);
    const deleted = await sidOf(ps, 'Get-LocalUser -Name stagiaire | Select-Object -ExpandProperty SID');
    await ps('Remove-LocalUser -Name stagiaire');
    const reopened = await reopen(server);
    await reopened(`New-LocalUser -Name julien -Password ${PASSWORD}`);
    expect(await sidOf(reopened, 'Get-LocalUser -Name julien | Select-Object -ExpandProperty SID')).not.toBe(deleted);
  });

  it('passes either way: on a machine never saved, a user and a group get distinct RIDs', async () => {
    const { ps } = buildServer();
    await ps(`New-LocalUser -Name marie -Password ${PASSWORD}`);
    await ps('New-LocalGroup -Name Comptables');
    expect(await sidOf(ps, 'Get-LocalGroup -Name Comptables | Select-Object -ExpandProperty SID')).not.toBe(await sidOf(ps, 'Get-LocalUser -Name marie | Select-Object -ExpandProperty SID'));
  });
});
