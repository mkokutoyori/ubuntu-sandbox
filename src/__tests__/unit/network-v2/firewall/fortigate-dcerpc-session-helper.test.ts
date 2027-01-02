/**
 * Probe: the `dcerpc` session helper of FortiOS (config system session-helper, factory entries 17 and 18, TCP and UDP 135) reads the answer of the RPC
 * endpoint mapper on the wire and expects the announced port for that pair of hosts.
 *
 * References (rule 8), Fortinet: "Technical Tip: Policy matching of DCERPC traffic" (only a policy for port 135 is needed, the data channel is an expect
 * session under the policy of its parent), "Technical Tip: DCE-RPC session helper" (session 135 then port 49153 or 49671 admitted without a policy;
 * deleting entries 17 and 18 returns the traffic to the policies) and the FortiOS handbook, "DCE-RPC session helper (dcerpc)" (no destination NAT).
 *
 * Measured before the change: the entry was listed by `show system session-helper` and opened nothing, so a policy limited to DCE-RPC let the mapper
 * answer and dropped replication on the port of lsass. The factory service DCE-RPC did not exist (its two ports come from the `show
 * full-configuration` of a FortiGate published in Azure/Azure-vpn-config-samples, as the table of helpers does).
 *
 * Discrimination: 4 of 7 cases fall. The witness passes either way, and so do the two negative cases (an interface nobody offers, entries 17 and 18
 * deleted): without the helper nothing was opened either, their counterpart is the case that a policy limited to TCP 135 replicates.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { createDevice } from '@/network/devices/DeviceFactory';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { resetForestRegistry } from '@/network/devices/windows/server/ad/forest/Forest';
import { mapEndpoint } from '@/network/dcerpc/EndpointMapper';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';
import { type Cli, taper } from '../../new_firewall/fortigateBatteryHarness';

beforeEach(() => {
  restoreProductionDefaults();
  resetForestRegistry();
});

const SAFE = '(ConvertTo-SecureString "Restauration!2026" -AsPlainText -Force)';
const ROOT = '192.168.10.10';
const REPLICA = '192.168.20.10';
const LSASS_PORT = 49664;
const DRSUAPI = { uuid: 'e3514235-4b06-11d1-ab04-00c04fc2dcd2', major: 4, minor: 0 };

const policy = (id: number, from: string, to: string, service: string) => [
  'config firewall policy', `edit ${id}`, `set srcintf "${from}"`, `set dstintf "${to}"`, 'set srcaddr "all"', 'set dstaddr "all"',
  'set action accept', 'set schedule "always"', `set service "${service}"`, 'next', 'end',
];

function domainController(name: string, address: string, gateway: string) {
  const server = new WindowsServer(name);
  server.setCurrentUser('Administrator');
  server.getPorts()[0].configureIP(new IPAddress(address), new SubnetMask('255.255.255.0'));
  server.setDefaultGateway(new IPAddress(gateway));
  const shell = PowerShellSubShell.create(server).subShell;
  return { server, ps: async (line: string) => (await shell.processLine(line)).output.join('\n') };
}

async function forestAcrossAFirewall() {
  const root = domainController('DC1', ROOT, '192.168.10.1');
  const replica = domainController('DC2', REPLICA, '192.168.20.1');
  const fw = createDevice('firewall-fortinet', 0, 0) as unknown as Cli;
  new Cable('left').connect(root.server.getPorts()[0] as never, fw.getPort('port1') as never);
  new Cable('right').connect(replica.server.getPorts()[0] as never, fw.getPort('port2') as never);
  await taper(fw, [
    'config system interface',
    'edit port1', 'set mode static', 'set ip 192.168.10.1 255.255.255.0', 'next',
    'edit port2', 'set mode static', 'set ip 192.168.20.1 255.255.255.0', 'next', 'end',
    ...policy(1, 'port2', 'port1', 'ALL'), ...policy(2, 'port1', 'port2', 'ALL'),
  ]);
  await root.ps('net user Administrator Restauration!2026');
  await root.ps('Install-WindowsFeature AD-Domain-Services');
  await root.ps(`Install-ADDSForest -DomainName lab.local -SafeModeAdministratorPassword ${SAFE}`);
  await replica.ps('Install-WindowsFeature AD-Domain-Services');
  const promoted = await replica.ps(`Install-ADDSDomainController -DomainName lab.local -Credential "Administrator:Restauration!2026" -Server ${ROOT} -SafeModeAdministratorPassword ${SAFE}`);
  await root.ps('New-ADUser -Name alice -AccountPassword (ConvertTo-SecureString "Passw0rd!123" -AsPlainText -Force) -Enabled $true');
  const only135 = () => taper(fw, [
    'config firewall service custom', 'edit "MAPPER"', 'set tcp-portrange 135', 'next', 'end',
    'config firewall policy', 'edit 1', 'set service "MAPPER"', 'next', 'end', 'diagnose sys session clear',
  ]);
  const alice = () => replica.server.getDirectoryStore()!.getUser('alice');
  const reaches = async (port: number) => (await replica.ps(`(Test-NetConnection -ComputerName ${ROOT} -Port ${port}).TcpTestSucceeded`)).trim().split('\n').pop();
  return { root, replica, fw, promoted, only135, alice, reaches };
}

describe('FortiGate dcerpc session helper', () => {
  it('witness: with every service allowed the replica pulls through the FortiGate', async () => {
    const { promoted, replica, alice } = await forestAcrossAFirewall();
    expect(promoted).toMatch(/Success/);
    expect(replica.server.replicateFrom(ROOT)).toMatchObject({ ok: true });
    expect(alice()).not.toBeNull();
  });

  it('a policy limited to TCP 135 lets the directory replicate', async () => {
    const { replica, only135, alice } = await forestAcrossAFirewall();
    await only135();
    expect(replica.server.replicateFrom(ROOT)).toMatchObject({ ok: true });
    expect(alice()).not.toBeNull();
  });

  it('the data session is listed under the policy of its parent', async () => {
    const { replica, only135, fw } = await forestAcrossAFirewall();
    await only135();
    replica.server.replicateFrom(ROOT);
    const listed = (await fw.executeCommand('diagnose sys session list')).split('session info:');
    const data = listed.filter((entry) => entry.includes(`${ROOT}:${LSASS_PORT}`));
    expect(data).toHaveLength(1);
    expect(data[0]).toContain('policy_id=1');
    expect(data[0]).not.toContain('helper=');
    const control = listed.filter((entry) => entry.includes(`${ROOT}:135`));
    expect(control[0]).toContain('policy_dir=0 tunnel=/ helper=dcerpc vlan_cos=0/255');
  });

  it('the port is opened by an answer of the mapper, once, and not before', async () => {
    const { replica, only135, reaches } = await forestAcrossAFirewall();
    await only135();
    expect(await reaches(LSASS_PORT)).toBe('False');
    expect(mapEndpoint(replica.server.getTcpStack(), ROOT, DRSUAPI)).toMatchObject({ outcome: 'mapped', port: { value: LSASS_PORT } });
    expect(await reaches(LSASS_PORT + 1)).toBe('False');
    expect(await reaches(LSASS_PORT)).toBe('True');
    expect(await reaches(LSASS_PORT)).toBe('False');
  });

  it('a mapper that knows no such interface opens nothing', async () => {
    const { replica, only135, reaches } = await forestAcrossAFirewall();
    await only135();
    const unknown = { uuid: '12345678-1234-abcd-ef00-0123456789ab', major: 1, minor: 0 };
    expect(mapEndpoint(replica.server.getTcpStack(), ROOT, unknown)).toEqual({ outcome: 'not-registered' });
    expect(await reaches(LSASS_PORT)).toBe('False');
  });

  it('entries 17 and 18 deleted, replication is blocked although the mapper answers', async () => {
    const { replica, only135, fw, alice } = await forestAcrossAFirewall();
    await taper(fw, ['config system session-helper', 'delete 17', 'delete 18', 'end']);
    await only135();
    expect(mapEndpoint(replica.server.getTcpStack(), ROOT, DRSUAPI)).toMatchObject({ outcome: 'mapped' });
    expect(replica.server.replicateFrom(ROOT)).toMatchObject({ ok: false, status: 1722 });
    expect(alice()).toBeNull();
  });

  it('the factory service DCE-RPC is TCP and UDP 135', async () => {
    const fw = createDevice('firewall-fortinet', 0, 0) as unknown as Cli;
    const shown = await fw.executeCommand('show firewall service custom DCE-RPC');
    expect(shown).toMatch(/set tcp-portrange 135\n\s+set udp-portrange 135/);
  });
});
