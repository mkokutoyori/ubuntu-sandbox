/**
 * What an `ike peer` of a Huawei AR decides when the router INITIATES: the IKE version, the proposals it offers and the address
 * it speaks from. Everything is read on the wire, in the frames that leave the WAN port of the AR.
 *
 * Authorities: Huawei AR V200R009 command reference and configuration guide (EDOC1000174046, EDOC1000174118): both versions are
 * enabled by default, the router initiates with IKEv2 and answers both; `ike-proposal` names the proposal the peer uses;
 * `local-address` sets the local address of the IKE negotiation. RFC 7296 section 2.11: a responder answers from the address the
 * request was sent to.
 *
 * Discriminated with `git stash` of src: 11 of the 15 cases fall. The four that pass either way: the WITNESS (undo version 2, main
 * mode, tunnel up), "it still answers an IKEv1 initiator" (non-regression), and the two cases of `ike-proposal N` offering only the
 * named proposal in IKEv1 and IKEv2, which the engine already did; what was missing there was `undo ike-proposal`.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createIPv4Packet, IPAddress, MACAddress, resetCounters, type IPv4Packet, type UDPPacket } from '@/network/core/types';
import { Logger } from '@/network/core/Logger';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { isIkeExchange, type IkeExchangeMessage } from '@/network/ipsec/exchange/IkeExchange';
import type { HuaweiRouter } from '@/network/devices/HuaweiRouter';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';
import { ciscoVrpIpsecLab, type CiscoVrpLab } from './_helpers/ciscoVrpIpsecLab';

beforeEach(() => {
  restoreProductionDefaults();
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
});

const LOOPBACK = '198.51.100.2';

function sentOnWan(vrp: HuaweiRouter): IPv4Packet[] {
  const sent: IPv4Packet[] = [];
  const wan = vrp.getPort(vrp.getPortNames()[0])!;
  vrp.getBus().subscribe('port.frame.tx-requested', (event) => {
    if (event.payload.portName !== wan.getName()) return;
    const packet = event.payload.frame.payload as IPv4Packet | undefined;
    if (packet?.type === 'ipv4') sent.push(packet);
  });
  return sent;
}

const exchangesOf = (packets: readonly IPv4Packet[]): IkeExchangeMessage[] => packets
  .map((packet) => (packet.payload as UDPPacket | undefined)?.payload)
  .filter(isIkeExchange);

async function configure(device: { executeCommand(line: string): Promise<string> }, ...lines: string[]): Promise<void> {
  for (const line of lines) expect(await device.executeCommand(line), line).not.toMatch(/Error|Invalid/);
}

const pingFromVrp = ({ vrpHost }: CiscoVrpLab): Promise<string> => vrpHost.executeCommand('ping -c 2 -W 1 10.20.0.10');
const pingFromCisco = ({ ciscoHost }: CiscoVrpLab): Promise<string> => ciscoHost.executeCommand('ping -c 2 -W 1 10.30.0.10');

async function vrpSpeaksFromItsLoopback(lab: CiscoVrpLab, ikeVersion: 1 | 2): Promise<void> {
  await configure(lab.vrp, 'system-view', 'interface LoopBack0', `ip address ${LOOPBACK} 32`, 'quit',
    'ike peer CISCO', `local-address ${LOOPBACK}`, 'return');
  await configure(lab.cisco, 'configure terminal', 'ip route 198.51.100.2 255.255.255.255 203.0.113.2',
    ...(ikeVersion === 1 ? [`crypto isakmp key Farine2026! address ${LOOPBACK}`] : [
      'crypto ikev2 keyring KR', 'peer LOOP', `address ${LOOPBACK}`, 'pre-shared-key Farine2026!', 'exit', 'exit',
      'crypto ikev2 profile PROF', `match identity remote address ${LOOPBACK}`, 'exit']),
    'crypto map CMAP 10 ipsec-isakmp', 'no set peer 203.0.113.2', `set peer ${LOOPBACK}`, 'end');
}

describe('the IKE version a Huawei AR initiates with', () => {
  it('WITNESS — undo version 2 opens a main mode and the tunnel comes up', async () => {
    const lab = await ciscoVrpIpsecLab({ ikeVersion: 1 });
    const sent = sentOnWan(lab.vrp);
    expect(await pingFromVrp(lab)).toContain('2 received');
    expect(exchangesOf(sent)[0].kind).toBe('main');
  });

  it('a peer without a version line opens an IKE_SA_INIT and the tunnel comes up in IKEv2', async () => {
    const lab = await ciscoVrpIpsecLab({ ikeVersion: 2, vrpPeerLines: [] });
    const sent = sentOnWan(lab.vrp);
    expect(await pingFromVrp(lab)).toContain('2 received');
    expect(exchangesOf(sent)[0].kind).toBe('sa-init');
    expect(await lab.vrp.executeCommand('display ike sa')).toMatch(/v2:2[\s\S]*v2:1/);
  });

  it('the IKEv2 SA it opens takes the lifetime of the ike proposal', async () => {
    const lab = await ciscoVrpIpsecLab({ ikeVersion: 2, vrpPeerLines: [] });
    await pingFromVrp(lab);
    expect(lab.vrp._getIPSecEngineInternal()!.ikev2SAFor('203.0.113.1')?.lifetime).toBe(28800);
  });

  it('towards an IKEv1-only peer it does not fall back: no tunnel, and no main mode on the wire', async () => {
    const lab = await ciscoVrpIpsecLab({ ikeVersion: 1, vrpPeerLines: [] });
    const sent = sentOnWan(lab.vrp);
    expect(await pingFromVrp(lab)).toContain('0 received');
    const kinds = exchangesOf(sent).map((message) => message.kind);
    expect(kinds).toContain('sa-init');
    expect(kinds).not.toContain('main');
  });

  it('a tunnel protected by an ipsec profile follows the ike-peer the profile names', async () => {
    const lab = await ciscoVrpIpsecLab({ ikeVersion: 2, vrpPeerLines: [] });
    await configure(lab.vrp, 'system-view', 'ipsec profile PRO', 'ike-peer CISCO', 'proposal P-AES', 'pfs dh-group14', 'quit',
      'interface Tunnel0/0/1', 'ip address 10.99.0.1 30', 'tunnel-protocol ipsec', 'source 203.0.113.2', 'destination 203.0.113.1',
      'ipsec profile PRO', 'return');
    const engine = lab.vrp._getIPSecEngineInternal()!;
    const packet = createIPv4Packet(new IPAddress('10.99.0.1'), new IPAddress('10.99.0.2'), 1, 64, null, 0);
    const entry = engine.findMatchingCryptoEntry(packet, engine.protectedTunnels()[0].interfaceName);
    expect(entry).toMatchObject({ initiatedIkeVersion: 2, isakmpPolicyPriority: 10, pfsGroup: 'group14', transformSets: ['P-AES'] });
  });

  it('it still answers an IKEv1 initiator', async () => {
    const lab = await ciscoVrpIpsecLab({ ikeVersion: 1, vrpPeerLines: [] });
    expect(await pingFromCisco(lab)).toContain('2 received');
    expect(await lab.vrp.executeCommand('display ike sa')).toMatch(/v1:2[\s\S]*v1:1/);
  });
});

describe('ike-proposal restricts the offer', () => {
  const OTHER_PROPOSAL = ['system-view', 'ike proposal 5', 'encryption-algorithm aes-128', 'authentication-algorithm sha2-256', 'dh group14', 'return'];

  it('IKEv1: only the named proposal is offered', async () => {
    const lab = await ciscoVrpIpsecLab({ ikeVersion: 1 });
    await configure(lab.vrp, ...OTHER_PROPOSAL);
    const sent = sentOnWan(lab.vrp);
    await pingFromVrp(lab);
    expect(exchangesOf(sent)[0].offer?.policies?.map((policy) => policy.priority)).toEqual([10]);
  });

  it('IKEv1: without ike-proposal every proposal is offered', async () => {
    const lab = await ciscoVrpIpsecLab({ ikeVersion: 1 });
    await configure(lab.vrp, ...OTHER_PROPOSAL, 'system-view', 'ike peer CISCO', 'undo ike-proposal', 'return');
    const sent = sentOnWan(lab.vrp);
    await pingFromVrp(lab);
    expect(exchangesOf(sent)[0].offer?.policies?.map((policy) => policy.priority)).toEqual([5, 10]);
  });

  it('IKEv2: only the named proposal is offered', async () => {
    const lab = await ciscoVrpIpsecLab({ ikeVersion: 2 });
    await configure(lab.vrp, ...OTHER_PROPOSAL);
    const sent = sentOnWan(lab.vrp);
    await pingFromVrp(lab);
    expect(exchangesOf(sent)[0].offer?.ikev2Proposals).toHaveLength(1);
  });
});

describe('local-address is the address the AR speaks from', () => {
  for (const ikeVersion of [1, 2] as const) {
    it(`IKEv${ikeVersion}: IKE and ESP leave from the loopback and the tunnel comes up`, async () => {
      const lab = await ciscoVrpIpsecLab({ ikeVersion });
      await vrpSpeaksFromItsLoopback(lab, ikeVersion);
      const sent = sentOnWan(lab.vrp);
      expect(await pingFromVrp(lab)).toContain('2 received');
      const ike = sent.filter((packet) => isIkeExchange((packet.payload as UDPPacket | undefined)?.payload));
      const esp = sent.filter((packet) => packet.protocol === 50);
      expect(ike.length).toBeGreaterThan(0);
      expect(esp).toHaveLength(2);
      expect(new Set([...ike, ...esp].map((packet) => packet.sourceIP.toString()))).toEqual(new Set([LOOPBACK]));
    });

    it(`IKEv${ikeVersion}: called on its loopback, it answers from the loopback`, async () => {
      const lab = await ciscoVrpIpsecLab({ ikeVersion });
      await vrpSpeaksFromItsLoopback(lab, ikeVersion);
      const sent = sentOnWan(lab.vrp);
      expect(await pingFromCisco(lab)).toContain('2 received');
      expect(new Set(sent.filter((packet) => packet.protocol === 50 || packet.protocol === 17)
        .map((packet) => packet.sourceIP.toString()))).toEqual(new Set([LOOPBACK]));
    });
  }

  it('an address the router does not own opens nothing', async () => {
    const lab = await ciscoVrpIpsecLab({ ikeVersion: 1 });
    await configure(lab.vrp, 'system-view', 'ike peer CISCO', 'local-address 198.51.100.99', 'return');
    const sent = sentOnWan(lab.vrp);
    expect(await pingFromVrp(lab)).toContain('0 received');
    expect(exchangesOf(sent)).toHaveLength(0);
  });

  it('undo local-address gives the address of the outgoing interface back', async () => {
    const lab = await ciscoVrpIpsecLab({ ikeVersion: 1 });
    await configure(lab.vrp, 'system-view', 'ike peer CISCO', 'local-address 198.51.100.99', 'undo local-address', 'return');
    const sent = sentOnWan(lab.vrp);
    expect(await pingFromVrp(lab)).toContain('2 received');
    expect(sent[0].sourceIP.toString()).toBe('203.0.113.2');
  });
});
