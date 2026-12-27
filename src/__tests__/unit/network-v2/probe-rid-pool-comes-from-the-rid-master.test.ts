/**
 * Measured: a domain controller computed its next block of relative identifiers alone, from the objects it knew. With the RID
 * master cut off it went on creating accounts for ever, and no RID Manager$ or RID Set object existed in the directory.
 * Authorities: [MS-DRSR] ProcessFsmoRoleRequest (EXOP_FSMO_REQ_RID_ALLOC) and PerformExtendedOpRequestMsg, [MS-ADOD] example 3,
 * [MS-ADA3] rIDAllocationPool / rIDPreviousAllocationPool / rIDNextRID / rIDAvailablePool, Microsoft Learn "RID Pool Request"
 * (events 16645, 16647, 16648) and "Account-identifier allocator fails to initialize" (dcdiag values, RID Set location).
 *
 * Discrimination (production files of b075c2cad put back): 7 of the 10 cases fall. Three pass either way: "goes on with a pool
 * requested in advance" and "leaves the numbering of a single controller unchanged" are non-regressions of the numbering, "gives a
 * topology saved before the pools existed the block it was using" is a non-regression of older files.
 */
import { describe, it, expect } from 'vitest';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { dialLdap } from '@/network/devices/windows/server/ad/ldap/LdapClient';
import { exportTopology, importTopology } from '@/store/topologySerializer';

const SECRET = '(ConvertTo-SecureString "P@ssw0rd" -AsPlainText -Force)';
const RID_BLOCK_SIZE = 500;
const NOT_ALLOCATED = 'The directory service was unable to allocate a relative identifier.';
const HIGHEST_RID = 1073741823;

interface Lab { controllers: WindowsServer[]; cables: Cable[]; lan: GenericSwitch }

async function run(server: WindowsServer, line: string): Promise<string> {
  return (await PowerShellSubShell.create(server).subShell.processLine(line)).output.join('\n');
}

const ridIn = (sid: string): number => Number(sid.trim().slice(sid.trim().lastIndexOf('-') + 1));
const ridOf = async (server: WindowsServer, line: string): Promise<number> => ridIn(await run(server, `(${line}).SID.Value`));
const newUser = (server: WindowsServer, name: string) => run(server, `New-ADUser -Name ${name} -AccountPassword ${SECRET} -Enabled $true`);
const events = async (server: WindowsServer, id: number): Promise<string> =>
  run(server, `Get-WinEvent -FilterHashtable @{LogName='System'; Id=${id}} -MaxEvents 1 | Select-Object -ExpandProperty Message`);

async function pool(server: WindowsServer, dn: string, attribute: string): Promise<[number, number]> {
  const text = (await run(server, `(Get-ADObject '${dn}' -Properties ${attribute}).${attribute}`)).trim();
  const packed = BigInt(/^\d+$/.test(text) ? text : '0');
  return [Number(packed & 0xffffffffn), Number(packed >> 32n)];
}
const RID_MANAGER = 'CN=RID Manager$,CN=System,DC=lab,DC=local';
const ridSet = (name: string): string => `CN=RID Set,CN=${name},OU=Domain Controllers,DC=lab,DC=local`;

const promotion = (source: string): string =>
  `Install-ADDSDomainController -DomainName lab.local -Credential "Administrator:P@ssw0rd" -Server ${source} -SafeModeAdministratorPassword ${SECRET}`;

async function addServer(lab: Lab): Promise<WindowsServer> {
  const index = lab.controllers.length;
  const server = new WindowsServer(`DC${index + 1}`);
  const cable = new Cable(`c${index}`);
  cable.connect(server.getPorts()[0], lab.lan.getPorts()[index]);
  lab.cables.push(cable);
  server.getPorts()[0].configureIP(new IPAddress(`192.168.71.${10 + index}`), new SubnetMask('255.255.255.0'));
  server.setCurrentUser('Administrator');
  await run(server, 'Install-WindowsFeature AD-Domain-Services');
  lab.controllers.push(server);
  return server;
}

async function buildDomain(controllers: number): Promise<Lab> {
  const lab: Lab = { controllers: [], cables: [], lan: new GenericSwitch('switch-generic', 'SW1') };
  for (let index = 0; index < controllers; index++) {
    const server = await addServer(lab);
    await run(server, index === 0 ? `Install-ADDSForest -DomainName lab.local -SafeModeAdministratorPassword ${SECRET}` : promotion('192.168.71.10'));
  }
  return lab;
}

function createGroups(server: WindowsServer, prefix: string, count: number): number {
  const store = server.getDirectoryStore()!;
  let created = 0;
  while (created < count && store.newGroup(`${prefix}${created}`, 'Global').ok) created++;
  return created;
}

const unplug = (lab: Lab, index: number): void => lab.cables[index].disconnect();
const replug = (lab: Lab, index: number): void => { lab.cables[index].connect(lab.controllers[index].getPorts()[0], lab.lan.getPorts()[index]); };

describe('a domain controller obtains its relative identifiers from the RID master', () => {
  it('publishes the pools of the domain and of each controller in the directory', async () => {
    const { controllers: [dc1, dc2] } = await buildDomain(2);
    expect(await pool(dc1, RID_MANAGER, 'rIDAvailablePool')).toEqual([2100, HIGHEST_RID]);
    expect(await pool(dc1, ridSet('DC1'), 'rIDAllocationPool')).toEqual([1100, 1599]);
    expect(await pool(dc2, ridSet('DC2'), 'rIDAllocationPool')).toEqual([1600, 2099]);
    expect((await run(dc2, `(Get-ADObject '${ridSet('DC2')}' -Properties rIDNextRID).rIDNextRID`)).trim()).toBe('1601');
    expect((await run(dc2, "(Get-ADObject 'CN=DC2,OU=Domain Controllers,DC=lab,DC=local' -Properties rIDSetReferences).rIDSetReferences")).trim()).toBe(ridSet('DC2'));
  });

  it('asks the master for a pool over the network and says so in the System log', async () => {
    const { controllers: [dc1, dc2] } = await buildDomain(2);
    expect(await events(dc2, 16647)).toContain('The domain controller is starting a request for a new account-identifier pool.');
    expect(await events(dc2, 16648)).toContain('The request for a new account-identifier pool has completed successfully.');
    expect(createGroups(dc2, 'G', RID_BLOCK_SIZE)).toBe(RID_BLOCK_SIZE);
    expect(await pool(dc1, RID_MANAGER, 'rIDAvailablePool')).toEqual([2600, HIGHEST_RID]);
  });

  it('refuses a creation when its pool is used up and the master cannot be reached, then recovers', async () => {
    const lab = await buildDomain(2);
    const [, dc2] = lab.controllers;
    unplug(lab, 0);
    expect(createGroups(dc2, 'G', 2 * RID_BLOCK_SIZE)).toBe(RID_BLOCK_SIZE - 1);
    expect(await newUser(dc2, 'bob')).toContain(NOT_ALLOCATED);
    expect(await run(dc2, "Get-ADUser -Filter \"Name -eq 'bob'\"")).not.toContain('bob');
    expect(await events(dc2, 16645)).toContain('The domain controller has failed to obtain a new identifier pool.');
    replug(lab, 0);
    expect(await newUser(dc2, 'bob')).not.toContain(NOT_ALLOCATED);
    expect(await ridOf(dc2, 'Get-ADUser bob')).toBe(2100);
  });

  it('goes on with a pool requested in advance when the master is lost after the threshold', async () => {
    const lab = await buildDomain(2);
    const [, dc2] = lab.controllers;
    createGroups(dc2, 'G', RID_BLOCK_SIZE - 50);
    unplug(lab, 0);
    expect(createGroups(dc2, 'H', 100)).toBe(100);
  });

  it('answers an LDAP client with the Win32 code of the refusal', async () => {
    const lab = await buildDomain(2);
    const [, dc2] = lab.controllers;
    const client = await addServer(lab);
    unplug(lab, 0);
    createGroups(dc2, 'G', RID_BLOCK_SIZE);
    const dialled = dialLdap((client as unknown as { getTcpStack(): Parameters<typeof dialLdap>[0] }).getTcpStack(), '192.168.71.11');
    expect(dialled.client!.bind('Administrator', 'P@ssw0rd').ok).toBe(true);
    const outcome = dialled.client!.add('CN=late,CN=Users,DC=lab,DC=local', [
      { type: 'objectClass', values: ['top', 'group'] }, { type: 'cn', values: ['late'] }, { type: 'sAMAccountName', values: ['late'] },
    ]);
    expect(outcome.ok).toBe(false);
    expect(outcome.result.diagnosticMessage).toBe(`00002010: ${NOT_ALLOCATED}`);
  });

  it('does not promote a controller that cannot obtain its first pool', async () => {
    const lab = await buildDomain(2);
    const dc3 = await addServer(lab);
    unplug(lab, 0);
    expect(await run(dc3, promotion('192.168.71.11'))).toContain(NOT_ALLOCATED);
    expect(dc3.getDirectoryStore()).toBeNull();
    replug(lab, 0);
    await run(dc3, 'ping -n 1 192.168.71.10');
    expect(await run(dc3, promotion('192.168.71.11'))).not.toContain(NOT_ALLOCATED);
    expect(await ridOf(dc3, 'Get-ADComputer DC3')).toBe(2100);
  });

  it('asks the new holder once the role has moved', async () => {
    const lab = await buildDomain(3);
    const [dc1, dc2, dc3] = lab.controllers;
    await run(dc2, 'Move-ADDirectoryServerOperationMasterRole -Identity DC2 -OperationMasterRole RIDMaster -Confirm:$false');
    for (const server of [dc1, dc3]) server.replicateFrom('192.168.71.11');
    unplug(lab, 0);
    expect(createGroups(dc3, 'G', RID_BLOCK_SIZE)).toBe(RID_BLOCK_SIZE);
    expect(await pool(dc2, RID_MANAGER, 'rIDAvailablePool')).toEqual([3100, HIGHEST_RID]);
  });

  it('takes the role only from a holder that answers, unless it is seized', async () => {
    const lab = await buildDomain(2);
    const [, dc2] = lab.controllers;
    unplug(lab, 0);
    const take = 'Move-ADDirectoryServerOperationMasterRole -Identity DC2 -OperationMasterRole RIDMaster -Confirm:$false';
    expect(await run(dc2, take)).toContain('The requested FSMO operation failed. The current FSMO holder could not be contacted.');
    expect(await run(dc2, '(Get-ADDomain).RIDMaster')).toContain('DC1');
    expect(await run(dc2, `${take} -Force`)).toBe('');
    expect(await run(dc2, '(Get-ADDomain).RIDMaster')).toContain('DC2');
  });

  it('gives a topology saved before the pools existed the block it was using', async () => {
    const { controllers: [dc1, dc2], cables, lan } = await buildDomain(2);
    await newUser(dc1, 'alice');
    await newUser(dc2, 'bob');
    const connections = cables.map((cable) => ({
      id: cable.getId(), type: 'ethernet' as const,
      sourceDeviceId: cable.getPortA()!.getEquipmentId(), sourceInterfaceId: cable.getPortA()!.getName(),
      targetDeviceId: cable.getPortB()!.getEquipmentId(), targetInterfaceId: cable.getPortB()!.getName(),
      isActive: true, cable,
    }));
    const saved = JSON.parse(JSON.stringify(exportTopology('lab', new Map([dc1, dc2, lan].map((device) => [device.getId(), device])), connections)));
    const positions: Record<string, number> = { DC1: 1104, DC2: 1602 };
    for (const device of saved.devices) {
      const delta = device.activeDirectory?.delta;
      if (!delta) continue;
      delta.entries = delta.entries.filter((entry: { dn: string }) => !/^CN=RID (Set|Manager)/i.test(entry.dn));
      delta.nextRid = positions[device.name];
    }
    EquipmentRegistry.getInstance().clear();
    const reopened = [...(await importTopology(saved)).deviceInstances.values()].filter((device): device is WindowsServer => device instanceof WindowsServer);
    const [first, second] = ['DC1', 'DC2'].map((name) => reopened.find((device) => device.getName() === name)!);
    for (const server of [first, second]) server.setCurrentUser('Administrator');
    await newUser(first, 'carol');
    await newUser(second, 'dave');
    expect(await ridOf(first, 'Get-ADUser carol')).toBe(1104);
    expect(await ridOf(second, 'Get-ADUser dave')).toBe(1602);
    expect(createGroups(second, 'G', RID_BLOCK_SIZE)).toBe(RID_BLOCK_SIZE);
    const rids = [...first.getDirectoryStore()!.listGroups(), ...second.getDirectoryStore()!.listGroups()].filter((group) => /^G\d+$/.test(group.name)).map((group) => ridIn(group.sid ?? ''));
    expect(Math.max(...rids)).toBeGreaterThanOrEqual(2100);
  });

  it('leaves the numbering of a single controller unchanged across its pools', async () => {
    const { controllers: [dc1] } = await buildDomain(1);
    expect(createGroups(dc1, 'G', RID_BLOCK_SIZE)).toBe(RID_BLOCK_SIZE);
    await newUser(dc1, 'alice');
    expect(await ridOf(dc1, 'Get-ADUser alice')).toBe(1603);
  });
});
