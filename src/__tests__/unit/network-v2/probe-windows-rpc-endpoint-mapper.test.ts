/**
 * Probe: port 135 of a Windows machine is the RPC endpoint mapper (interface UUID in, port out), and Active Directory replication and the RID pool
 * request cross the dynamic port of lsass that it returns.
 *
 * References (rule 8). Wire: DCE 1.1 RPC (C706) chapter 12 (bind, bind_ack, request, response, fault), appendices I and L (protocol identifiers,
 * tower encoding), appendix O (interface ept, e1af8308-5d1f-11c9-91a4-08002b14a0fa 3.0, ept_map); [MS-RPCE] 2.2.1.2.5 (0x16C9A0D6, no element
 * satisfies the criteria) and 2.2.4.12 (NDR transfer syntax 2.0); [MS-DRSR] 2.1 (dynamic endpoints, drsuapi 4.0). Errors and the text of
 * repadmin /showrepl: Microsoft Learn "Troubleshoot replication error 1722", "Active Directory replication fails with Win32 error 1753" (1753 when
 * 135 answers and the mapper knows no such interface, 1722 when a connection fails, the dynamic port included) and "error 8456 or 8457".
 * New-NetFirewallRule: the keyword RPC names the dynamic RPC ports, RPCEPMap the mapper.
 *
 * Simplification: the payload on the dynamic port stays the JSON PDU of ReplicationSession, only the mapper speaks DCE/RPC.
 *
 * Measured before the change: every replication exchange went to 135 itself, a rule blocking 49152-65535 changed nothing, the keyword RPC matched
 * no port, and a member server closed the connection without a word.
 *
 * Discrimination: against the base, 9 of 10 cases fall. The witness passes either way: the lab promotes a replica that pulls.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { IPAddress, SubnetMask, type EthernetFrame, type IPv4Packet } from '@/network/core/types';
import type { TcpSegment } from '@/network/core/types';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { buildConnection } from '@/store/networkStore';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { resetForestRegistry } from '@/network/devices/windows/server/ad/forest/Forest';
import { mapEndpoint } from '@/network/dcerpc/EndpointMapper';
import type { RpcSyntaxId } from '@/network/dcerpc/RpcPdu';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';
import type { Equipment } from '@/network';

beforeEach(() => {
  restoreProductionDefaults();
  EquipmentRegistry.getInstance().clear();
  resetForestRegistry();
});

const SAFE = '(ConvertTo-SecureString "Restauration!2026" -AsPlainText -Force)';
const ROOT = '192.168.90.10';
const REPLICA = '192.168.90.11';
const MEMBER = '192.168.90.12';
const LSASS_PORT = 49664;
const DRSUAPI: RpcSyntaxId = { uuid: 'e3514235-4b06-11d1-ab04-00c04fc2dcd2', major: 4, minor: 0 };
const UNKNOWN: RpcSyntaxId = { uuid: '12345678-1234-abcd-ef00-0123456789ab', major: 1, minor: 0 };

const shellOf = (device: WindowsServer | WindowsPC) => {
  const sub = PowerShellSubShell.create(device).subShell;
  return async (line: string): Promise<string> => (await sub.processLine(line)).output.join('\n');
};

interface Dial { readonly port: number; readonly payload: unknown }

function segmentsTo(device: Equipment, address: string): Dial[] {
  const seen: Dial[] = [];
  const port = device.getPorts()[0];
  const send = port.sendFrame.bind(port);
  port.sendFrame = (frame: EthernetFrame) => {
    const packet = frame.payload as IPv4Packet;
    const segment = packet?.payload as TcpSegment | undefined;
    if (packet?.type === 'ipv4' && String(packet.destinationIP) === address && segment?.type === 'tcp') {
      seen.push({ port: segment.destinationPort, payload: segment.payload });
    }
    return send(frame);
  };
  return seen;
}

const portsInOrder = (dials: readonly Dial[]): number[] =>
  dials.map((dial) => dial.port).filter((port, index, all) => index === 0 || all[index - 1] !== port);

async function forest() {
  const root = new WindowsServer('DC1');
  const replica = new WindowsServer('DC2');
  const member = new WindowsServer('SRV1');
  const hub = new GenericSwitch('switch-generic', 'SW1');
  const servers = [root, replica, member];
  const connections = servers.map((s, i) => buildConnection(s, s.getPorts()[0].getName(), hub, hub.getPorts()[i].getName(), 'ethernet')!);
  servers.forEach((s, i) => {
    s.getPorts()[0].configureIP(new IPAddress(`192.168.90.${10 + i}`), new SubnetMask('255.255.255.0'));
    s.setCurrentUser('Administrator');
  });
  const sentByReplica = segmentsTo(replica, ROOT);
  const ps = { root: shellOf(root), replica: shellOf(replica), member: shellOf(member) };
  await ps.root('net user Administrator Restauration!2026');
  await ps.root('Install-WindowsFeature AD-Domain-Services');
  await ps.root(`Install-ADDSForest -DomainName lab.local -SafeModeAdministratorPassword ${SAFE}`);
  await ps.replica('Install-WindowsFeature AD-Domain-Services');
  const promoted = await ps.replica(`Install-ADDSDomainController -DomainName lab.local -Credential "Administrator:Restauration!2026" -Server ${ROOT} -SafeModeAdministratorPassword ${SAFE}`);
  return { root, replica, member, hub, connections, ps, promoted, sentByReplica };
}

async function reopened(lab: Awaited<ReturnType<typeof forest>>) {
  const devices: Equipment[] = [lab.root, lab.replica, lab.member, lab.hub];
  const json = exportTopology('lab', new Map(devices.map((d) => [d.getId(), d])), lab.connections);
  const back = await importTopology(JSON.parse(JSON.stringify(json)));
  const byName = new Map([...back.deviceInstances.values()].map((d) => [d.getName(), d]));
  const root = byName.get('DC1') as WindowsServer;
  const replica = byName.get('DC2') as WindowsServer;
  root.setCurrentUser('Administrator');
  replica.setCurrentUser('Administrator');
  return { root, replica, ps: { root: shellOf(root), replica: shellOf(replica) } };
}

const addUser = (ps: (line: string) => Promise<string>, name: string) =>
  ps(`New-ADUser -Name ${name} -AccountPassword (ConvertTo-SecureString "Passw0rd!123" -AsPlainText -Force) -Enabled $true`);
const listeningPorts = (ps: (line: string) => Promise<string>) =>
  ps('(Get-NetTCPConnection -State Listen | Select-Object -ExpandProperty LocalPort | Sort-Object -Unique) -join " "');
const reach = (ps: (line: string) => Promise<string>, port: number) =>
  ps(`(Test-NetConnection -ComputerName ${ROOT} -Port ${port}).TcpTestSucceeded`);

describe('the endpoint mapper answers on 135 and replication crosses the port it returns', () => {
  it('witness: the lab promotes a replica that pulls what the root wrote', async () => {
    const { replica, ps, promoted } = await forest();
    expect(promoted).toMatch(/Success/);
    await addUser(ps.root, 'alice');
    expect(replica.replicateFrom(ROOT)).toMatchObject({ ok: true });
    expect(replica.getDirectoryStore()!.getUser('alice')).not.toBeNull();
  });

  it('a pull sends frames to 135, then to the port the mapper returned, and the directory data only to the latter', async () => {
    const { replica, ps } = await forest();
    await addUser(ps.root, 'alice');
    const sent = segmentsTo(replica, ROOT);
    replica.replicateFrom(ROOT);
    const toDirectory = sent.filter((dial) => dial.port === 135 || dial.port === LSASS_PORT);
    expect(portsInOrder(toDirectory)).toEqual([135, LSASS_PORT]);
    const carryingPull = sent.filter((dial) => dial.payload instanceof Uint8Array && new TextDecoder().decode(dial.payload).includes('pullRequest'));
    expect(new Set(carryingPull.map((dial) => dial.port))).toEqual(new Set([LSASS_PORT]));
  });

  it('the question put to 135 is a DCE/RPC bind to the ept interface, then ept_map with the drsuapi UUID in its tower', async () => {
    const { replica } = await forest();
    const sent = segmentsTo(replica, ROOT);
    replica.replicateFrom(ROOT);
    const [bind, request] = sent.filter((dial) => dial.port === 135 && dial.payload instanceof Uint8Array && dial.payload.length > 0).map((dial) => dial.payload as Uint8Array);
    const hex = (bytes: Uint8Array) => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    expect([bind[0], bind[2], bind[8] | (bind[9] << 8)]).toEqual([5, 11, bind.length]);
    expect(hex(bind)).toContain('0883afe11f5dc91191a408002b14a0fa03000000');
    expect([request[0], request[2], request[22]]).toEqual([5, 0, 3]);
    expect(hex(request)).toContain('0d354251e3064bd111ab0400c04fc2dcd20400');
  });

  it('a request for identifiers takes the same road', async () => {
    const { ps, sentByReplica } = await forest();
    await addUser(ps.replica, 'bruno');
    const asked = sentByReplica.filter((dial) => dial.payload instanceof Uint8Array && new TextDecoder().decode(dial.payload).includes('ridAllocationRequest'));
    expect(new Set(asked.map((dial) => dial.port))).toEqual(new Set([LSASS_PORT]));
  });

  it('the port the mapper returns belongs to lsass', async () => {
    const { ps } = await forest();
    expect((await listeningPorts(ps.root)).split(' ')).toContain(String(LSASS_PORT));
    expect(await ps.root(`(Get-Process -Id (Get-NetTCPConnection -State Listen -LocalPort ${LSASS_PORT} | Select-Object -First 1).OwningProcess).ProcessName`)).toBe('lsass');
  });

  it('a mapper that knows no such interface says so: a member server, or an interface nobody offers', async () => {
    const { replica } = await forest();
    expect(mapEndpoint(replica.getTcpStack(), ROOT, DRSUAPI)).toMatchObject({ outcome: 'mapped', port: { value: LSASS_PORT } });
    expect(mapEndpoint(replica.getTcpStack(), ROOT, UNKNOWN)).toEqual({ outcome: 'not-registered' });
    expect(mapEndpoint(replica.getTcpStack(), MEMBER, DRSUAPI)).toEqual({ outcome: 'not-registered' });
    expect(replica.replicateFrom(MEMBER)).toMatchObject({
      ok: false, status: 1753, error: 'There are no more endpoints available from the endpoint mapper.',
    });
  });
});

describe('the firewall decides on each of the two ports', () => {
  it('a rule that blocks the dynamic range breaks replication with error 1722 while 135 answers', async () => {
    const { replica, ps } = await forest();
    await addUser(ps.root, 'alice');
    await ps.root('New-NetFirewallRule -Name NoDynamic -DisplayName "No dynamic ports" -Direction Inbound -Protocol TCP -LocalPort 49152-65535 -Action Block');
    expect((await reach(ps.replica, 135)).trim()).toBe('True');
    expect(mapEndpoint(replica.getTcpStack(), ROOT, DRSUAPI)).toMatchObject({ outcome: 'mapped' });
    expect(replica.replicateFrom(ROOT)).toMatchObject({ ok: false, status: 1722, error: 'The RPC server is unavailable.' });
    expect(replica.getDirectoryStore()!.getUser('alice')).toBeNull();
    const report = await ps.replica('repadmin /showrepl');
    expect(report).toMatch(/Last attempt @ .* failed, result 1722 \(0x6ba\):\n\s+The RPC server is unavailable\.\n\s+1 consecutive failure\(s\)\.\n\s+Last success @ /);
    await ps.root('Remove-NetFirewallRule -Name NoDynamic');
    expect(replica.replicateFrom(ROOT)).toMatchObject({ ok: true });
  });

  it('under a default of Block, ADDS-RPC-TCP-In is the rule that opens the port, and it opens no other', async () => {
    const { replica, ps } = await forest();
    await ps.root('Set-NetFirewallProfile -All -DefaultInboundAction Block');
    expect(replica.replicateFrom(ROOT)).toMatchObject({ ok: true });
    await ps.root('Disable-NetFirewallRule -Name ADDS-RPC-TCP-In');
    expect((await reach(ps.replica, 135)).trim()).toBe('True');
    expect(replica.replicateFrom(ROOT)).toMatchObject({ ok: false, status: 1722 });
    await ps.root('Get-NetFirewallRule | Where-Object Direction -eq Inbound | Disable-NetFirewallRule');
    await ps.root('Enable-NetFirewallRule -Name ADDS-RPC-TCP-In');
    expect((await reach(ps.replica, LSASS_PORT)).trim()).toBe('True');
    for (const port of [135, 389, 445, 49665, 49667]) expect(`${port} ${(await reach(ps.replica, port)).trim()}`).toMatch(/ False$|\nFalse$/);
  });

  it('with 135 closed nothing is asked of the port of lsass', async () => {
    const { replica, ps } = await forest();
    await ps.root('New-NetFirewallRule -Name NoMapper -DisplayName "No mapper" -Direction Inbound -Protocol TCP -LocalPort RPCEPMap -Action Block');
    const sent = segmentsTo(replica, ROOT);
    expect(replica.replicateFrom(ROOT)).toMatchObject({ ok: false, status: 1722 });
    expect(sent.filter((dial) => dial.port === LSASS_PORT)).toEqual([]);
  });
});

describe('a saved forest', () => {
  it('reopened from its JSON it replicates in both directions, over the same two ports', async () => {
    const back = await reopened(await forest());
    await addUser(back.ps.root, 'alice');
    const sent = segmentsTo(back.replica, ROOT);
    expect(back.replica.replicateFrom(ROOT)).toMatchObject({ ok: true });
    expect(back.replica.getDirectoryStore()!.getUser('alice')).not.toBeNull();
    expect(portsInOrder(sent.filter((dial) => dial.port === 135 || dial.port === LSASS_PORT))).toEqual([135, LSASS_PORT]);
    await addUser(back.ps.replica, 'chloe');
    expect(back.root.replicateFrom(REPLICA)).toMatchObject({ ok: true });
    expect(back.root.getDirectoryStore()!.getUser('chloe')).not.toBeNull();
  });
});
