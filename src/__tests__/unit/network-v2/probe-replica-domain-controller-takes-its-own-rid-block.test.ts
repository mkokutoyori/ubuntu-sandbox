/**
 * Measured on the Boreal lab: DC1 and DC2 both answered the SID ending in 1000, because a replica started its own relative
 * identifier counter at the factory value; a user created on each controller then received the same SID, 1103.
 *
 * Discrimination (production files of 636a4073b put back): 3 of the 6 cases fall, "gives the account of the second controller
 * another SID than the first", "gives two users created on two controllers two different SIDs" and "gives a third controller a
 * third block". The three others pass either way: "moves to a free block when its own is used up" and "keeps every SID, and goes
 * on in the same block, once the topology is reopened" are non-regressions of the block arithmetic, "keeps 1000 for the first
 * controller and 1103 for the first account of a forest" is the witness of the lab.
 */
import { describe, it, expect } from 'vitest';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import type { Equipment } from '@/network/equipment/Equipment';

const SECRET = '(ConvertTo-SecureString "P@ssw0rd" -AsPlainText -Force)';
const RID_BLOCK_SIZE = 500;

async function run(server: WindowsServer, line: string): Promise<string> {
  return (await PowerShellSubShell.create(server).subShell.processLine(line)).output.join('\n');
}

async function sidOf(server: WindowsServer, line: string): Promise<string> {
  return (await run(server, `(${line}).SID.Value`)).trim();
}

const ridIn = (sid: string): number => Number(sid.slice(sid.lastIndexOf('-') + 1));

async function buildDomain(replicas: number): Promise<{ controllers: WindowsServer[]; cables: Cable[]; devices: Equipment[] }> {
  const lan = new GenericSwitch('switch-generic', 'SW1');
  const controllers: WindowsServer[] = [];
  const cables: Cable[] = [];
  for (let index = 0; index <= replicas; index++) {
    const server = new WindowsServer(`DC${index + 1}`);
    const cable = new Cable(`c${index}`);
    cable.connect(server.getPorts()[0], lan.getPorts()[index]);
    cables.push(cable);
    server.getPorts()[0].configureIP(new IPAddress(`192.168.70.${10 + index}`), new SubnetMask('255.255.255.0'));
    server.setCurrentUser('Administrator');
    await run(server, 'Install-WindowsFeature AD-Domain-Services');
    await run(server, index === 0
      ? `Install-ADDSForest -DomainName lab.local -SafeModeAdministratorPassword ${SECRET}`
      : `Install-ADDSDomainController -DomainName lab.local -Credential "Administrator:P@ssw0rd" -Server 192.168.70.10 -SafeModeAdministratorPassword ${SECRET}`);
    controllers.push(server);
  }
  return { controllers, cables, devices: [...controllers, lan] };
}

const newUser = (server: WindowsServer, name: string) => run(server, `New-ADUser -Name ${name} -AccountPassword ${SECRET} -Enabled $true`);

describe('a replica domain controller issues security identifiers nobody else holds', () => {
  it('gives the account of the second controller another SID than the first', async () => {
    const { controllers: [dc1, dc2] } = await buildDomain(1);
    const first = await sidOf(dc2, 'Get-ADComputer DC1');
    const second = await sidOf(dc2, 'Get-ADComputer DC2');
    expect(first).toMatch(/^S-1-5-21-\d+-\d+-\d+-1000$/);
    expect(second.slice(0, second.lastIndexOf('-'))).toBe(first.slice(0, first.lastIndexOf('-')));
    expect(second).not.toBe(first);
    expect(await sidOf(dc1, 'Get-ADComputer DC2')).toBe(second);
  });

  it('gives two users created on two controllers two different SIDs', async () => {
    const { controllers: [dc1, dc2] } = await buildDomain(1);
    await newUser(dc1, 'alice');
    await newUser(dc2, 'bob');
    const alice = await sidOf(dc1, 'Get-ADUser alice');
    const bob = await sidOf(dc2, 'Get-ADUser bob');
    expect(ridIn(alice)).toBe(1103);
    expect(ridIn(bob) - ridIn(alice)).toBeGreaterThan(400);
  });

  it('gives a third controller a third block', async () => {
    const { controllers: [, dc2, dc3] } = await buildDomain(2);
    const second = ridIn(await sidOf(dc3, 'Get-ADComputer DC2'));
    const third = ridIn(await sidOf(dc3, 'Get-ADComputer DC3'));
    expect(third - second).toBe(RID_BLOCK_SIZE);
    await newUser(dc2, 'bob');
    await newUser(dc3, 'carol');
    expect(ridIn(await sidOf(dc3, 'Get-ADUser carol')) - ridIn(await sidOf(dc2, 'Get-ADUser bob'))).toBe(RID_BLOCK_SIZE);
  });

  it('moves to a free block when its own is used up', async () => {
    const { controllers: [dc1, dc2] } = await buildDomain(1);
    const store = dc1.getDirectoryStore()!;
    for (let index = 0; index < RID_BLOCK_SIZE; index++) store.newGroup(`G${index}`, 'Global');
    const rids = store.listGroups().filter((group) => /^G\d+$/.test(group.name)).map((group) => ridIn(group.sid ?? ''));
    expect(rids).toHaveLength(RID_BLOCK_SIZE);
    expect(new Set(rids).size).toBe(RID_BLOCK_SIZE);
    expect(rids).not.toContain(ridIn(await sidOf(dc2, 'Get-ADComputer DC2')));
  });

  it('keeps every SID, and goes on in the same block, once the topology is reopened', async () => {
    const { controllers: [, dc2], cables, devices } = await buildDomain(1);
    await newUser(dc2, 'bob');
    const bob = await sidOf(dc2, 'Get-ADUser bob');
    const controller = await sidOf(dc2, 'Get-ADComputer DC2');
    const connections = cables.map((cable) => ({
      id: cable.getId(), type: 'ethernet' as const,
      sourceDeviceId: cable.getPortA()!.getEquipmentId(), sourceInterfaceId: cable.getPortA()!.getName(),
      targetDeviceId: cable.getPortB()!.getEquipmentId(), targetInterfaceId: cable.getPortB()!.getName(),
      isActive: true, cable,
    }));
    const text = JSON.stringify(exportTopology('lab', new Map(devices.map((device) => [device.getId(), device])), connections));
    EquipmentRegistry.getInstance().clear();
    const reopened = [...(await importTopology(JSON.parse(text))).deviceInstances.values()]
      .find((device): device is WindowsServer => device.getName() === 'DC2')!;
    reopened.setCurrentUser('Administrator');
    expect(await sidOf(reopened, 'Get-ADComputer DC2')).toBe(controller);
    expect(await sidOf(reopened, 'Get-ADUser bob')).toBe(bob);
    await newUser(reopened, 'dave');
    expect(ridIn(await sidOf(reopened, 'Get-ADUser dave'))).toBe(ridIn(bob) + 1);
  });

  it('keeps 1000 for the first controller and 1103 for the first account of a forest', async () => {
    const { controllers: [dc1] } = await buildDomain(0);
    await newUser(dc1, 'alice');
    expect(ridIn(await sidOf(dc1, 'Get-ADComputer DC1'))).toBe(1000);
    expect(ridIn(await sidOf(dc1, 'Get-ADUser alice'))).toBe(1103);
  });
});
