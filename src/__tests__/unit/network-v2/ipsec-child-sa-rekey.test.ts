/**
 * Rekeying, both ends at once. Measured before the fix: the end whose IKE SA expired drew NEW child SPIs and keys alone and only told the
 * peer to renew its own IKE SA, so the two ends no longer shared an SPI and the tunnel carried nothing until it was cleared; the child
 * lifetime itself was never checked by the clock, and "PFS" was a word mixed into the key seed without any second Diffie-Hellman.
 *
 * RFC 7296 section 2.8 and RFC 2409: renewing the IKE SA leaves the child SAs alone; a child SA is renewed at ITS lifetime by a Quick Mode
 * (IKEv1) or a CREATE_CHILD_SA (IKEv2), with a fresh Diffie-Hellman when PFS is configured. The first version of this file pinned the
 * former behaviour (child SPIs changing with the IKE SA) and is corrected here.
 *
 * Discriminated on the previous commit: the 7 cases fall.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters, type EthernetFrame, type IPv4Packet } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import type { IKE_SA, IKEv2_SA, IPSec_SA } from '@/network/ipsec/IPSecTypes';
import { isIkeExchange, type IkeExchangeMessage } from '@/network/ipsec/exchange/IkeExchange';
import { simulationNowMs } from '@/network/core/SystemClock';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  Logger.reset();
});

interface Cmd { executeCommand(cmd: string): Promise<string> }
const run = (d: Cmd, cmds: string[]) =>
  cmds.reduce(async (p, c) => { await p; await d.executeCommand(c); }, Promise.resolve<unknown>(undefined));

async function buildTunnel(pfsGroup?: string) {
  const r1 = new CiscoRouter('R1');
  const r2 = new CiscoRouter('R2');
  const wan = new Cable('wan');
  wan.connect(r1.getPort('GigabitEthernet0/1')!, r2.getPort('GigabitEthernet0/1')!);

  for (const [router, outside, peer] of [
    [r1, '10.0.12.1', '10.0.12.2'],
    [r2, '10.0.12.2', '10.0.12.1'],
  ] as [CiscoRouter, string, string][]) {
    await run(router, [
      'enable', 'configure terminal',
      'interface GigabitEthernet0/1', `ip address ${outside} 255.255.255.252`, 'no shutdown', 'exit',
      'crypto isakmp policy 10', 'encryption aes 256', 'hash sha256',
      'authentication pre-share', 'group 14', 'lifetime 86400', 'exit',
      `crypto isakmp key ChildRekey1 address ${peer}`,
      'crypto ipsec transform-set TSET esp-aes 256 esp-sha256-hmac', 'mode tunnel', 'exit',
      'ip access-list extended VPN_ACL', `permit ip host ${outside} host ${peer}`, 'exit',
      'crypto map CMAP 10 ipsec-isakmp', `set peer ${peer}`,
      'set transform-set TSET', 'match address VPN_ACL',
      ...(pfsGroup ? [`set pfs ${pfsGroup}`] : []),
      'exit',
      'interface GigabitEthernet0/1', 'crypto map CMAP', 'exit', 'end',
    ]);
  }

  await r1.executeCommand('ping 10.0.12.2');
  return { r1, r2, wan };
}

interface RekeyEngine {
  ikeSADB: Map<string, IKE_SA>;
  ikev2SADB: Map<string, IKEv2_SA>;
  ipsecSADB: Map<string, IPSec_SA[]>;
  recheckIKESALifetimes(): void;
  rekeyExpiredChildren(): void;
}

const engineOf = (router: CiscoRouter): RekeyEngine =>
  (router as unknown as { _getIPSecEngineInternal(): RekeyEngine })._getIPSecEngineInternal();

const childSa = (router: CiscoRouter, peerIp: string): IPSec_SA => engineOf(router).ipsecSADB.get(peerIp)![0];

function exchangesOn(router: CiscoRouter): IkeExchangeMessage[] {
  const seen: IkeExchangeMessage[] = [];
  router.getPort('GigabitEthernet0/1')!.attachTap(({ frame }: { frame: EthernetFrame }) => {
    const udp = (frame.payload as IPv4Packet | undefined)?.payload as { type?: string; payload?: unknown } | undefined;
    if (udp?.type === 'udp' && isIkeExchange(udp.payload)) seen.push(udp.payload);
  });
  return seen;
}

async function buildIkev2Tunnel() {
  const r1 = new CiscoRouter('R1');
  const r2 = new CiscoRouter('R2');
  new Cable('wan').connect(r1.getPort('GigabitEthernet0/1')!, r2.getPort('GigabitEthernet0/1')!);
  for (const [router, outside, peer] of [
    [r1, '10.0.12.1', '10.0.12.2'],
    [r2, '10.0.12.2', '10.0.12.1'],
  ] as [CiscoRouter, string, string][]) {
    await run(router, [
      'enable', 'configure terminal',
      'interface GigabitEthernet0/1', `ip address ${outside} 255.255.255.252`, 'no shutdown', 'exit',
      'crypto ikev2 proposal PROP', 'encryption aes-cbc-256', 'integrity sha256', 'group 14', 'exit',
      'crypto ikev2 policy POL', 'proposal PROP', 'exit',
      'crypto ikev2 keyring KR', 'peer P', `address ${peer}`, 'pre-shared-key ChildRekeyV2', 'exit', 'exit',
      'crypto ikev2 profile PROF',
      `match identity remote address ${peer} 255.255.255.255`,
      'authentication remote pre-share', 'authentication local pre-share', 'keyring local KR', 'exit',
      'crypto ipsec transform-set TSET esp-aes 256 esp-sha256-hmac', 'mode tunnel', 'exit',
      'ip access-list extended VPN_ACL', `permit ip host ${outside} host ${peer}`, 'exit',
      'crypto map CMAP 10 ipsec-isakmp', `set peer ${peer}`, 'set ikev2-profile PROF',
      'set transform-set TSET', 'match address VPN_ACL', 'exit',
      'interface GigabitEthernet0/1', 'crypto map CMAP', 'exit', 'end',
    ]);
  }
  await r1.executeCommand('ping 10.0.12.2');
  return { r1, r2 };
}

function expireChild(router: CiscoRouter, peerIp: string): void {
  const sa = childSa(router, peerIp);
  sa.created = simulationNowMs() - (sa.lifetime + 1) * 1000;
  engineOf(router).rekeyExpiredChildren();
}

function expectPaired(r1: CiscoRouter, r2: CiscoRouter): void {
  const left = childSa(r1, '10.0.12.2');
  const right = childSa(r2, '10.0.12.1');
  expect([left.spiIn, left.spiOut]).toEqual([right.spiOut, right.spiIn]);
  expect(left.cryptoKeys).toEqual(right.inboundKeys);
  expect(left.inboundKeys).toEqual(right.cryptoKeys);
  expect(left.cryptoKeys.espEncKey).not.toBe(left.inboundKeys.espEncKey);
}

it('the smaller traffic volume of the two crypto maps ends the child', async () => {
  const { r1, r2 } = await buildIkev2Tunnel();
  await run(r2, ['enable', 'configure terminal', 'crypto map CMAP 10 ipsec-isakmp', 'set security-association lifetime kilobytes 2560', 'end', 'clear crypto session']);
  await r1.executeCommand('ping 10.0.12.2');
  const before = childSa(r1, '10.0.12.2');
  expect([before.lifetimeKB, childSa(r2, '10.0.12.1').lifetimeKB]).toEqual([2560, 2560]);
  before.bytesEncaps = 2560 * 1024;
  engineOf(r1).rekeyExpiredChildren();
  expect(childSa(r1, '10.0.12.2').spiIn).not.toBe(before.spiIn);
  expectPaired(r1, r2);
});

describe('renewing the IKE SA', () => {
  it('IKEv1: a new Main Mode replaces the IKE SA on both ends and leaves the child alone', async () => {
    const { r1, r2 } = await buildTunnel();
    const before = childSa(r1, '10.0.12.2').spiIn;
    const oldSpi = engineOf(r2).ikeSADB.get('10.0.12.1')!.spi;
    const seen = exchangesOn(r1);
    const sa = engineOf(r1).ikeSADB.get('10.0.12.2')!;
    sa.created = simulationNowMs() - (sa.lifetime + 1) * 1000;
    engineOf(r1).recheckIKESALifetimes();

    expect(seen.map((m) => `${m.kind}${m.number}`)).toEqual(['main1', 'main2', 'main3', 'main4', 'main5', 'main6']);
    expect(engineOf(r2).ikeSADB.get('10.0.12.1')!.spi).not.toBe(oldSpi);
    expect(childSa(r1, '10.0.12.2').spiIn).toBe(before);
    expect(await r1.executeCommand('ping 10.0.12.2')).toContain('Success rate is 100 percent');
  });

  it('IKEv2: one CREATE_CHILD_SA renews the SPIs on both ends and the tunnel still carries traffic', async () => {
    const { r1, r2 } = await buildIkev2Tunnel();
    const before = childSa(r1, '10.0.12.2').spiIn;
    const seen = exchangesOn(r1);
    const sa = engineOf(r1).ikev2SADB.get('10.0.12.2')!;
    const oldLocal = sa.spiLocal;
    sa.created = simulationNowMs() - (sa.lifetime + 1) * 1000;
    engineOf(r1).recheckIKESALifetimes();

    expect(seen.map((m) => `${m.kind}${m.number}`)).toEqual(['create-child-sa1', 'create-child-sa2']);
    const left = engineOf(r1).ikev2SADB.get('10.0.12.2')!;
    const right = engineOf(r2).ikev2SADB.get('10.0.12.1')!;
    expect(left.spiLocal).not.toBe(oldLocal);
    expect([left.spiLocal, left.spiRemote]).toEqual([right.spiRemote, right.spiLocal]);
    expect(childSa(r1, '10.0.12.2').spiIn).toBe(before);
    expect(await r1.executeCommand('ping 10.0.12.2')).toContain('Success rate is 100 percent');
  });
});

describe('renewing the child SA at its own lifetime', () => {
  it('IKEv1: one Quick Mode, new SPIs and new keys shared by both ends', async () => {
    const { r1, r2 } = await buildTunnel();
    const before = childSa(r1, '10.0.12.2');
    const seen = exchangesOn(r1);
    expireChild(r1, '10.0.12.2');

    expect(seen.map((m) => `${m.kind}${m.number}`)).toEqual(['quick1', 'quick2', 'quick3']);
    expect(childSa(r1, '10.0.12.2').spiIn).not.toBe(before.spiIn);
    expect(childSa(r1, '10.0.12.2').cryptoKeys.espEncKey).not.toBe(before.cryptoKeys.espEncKey);
    expectPaired(r1, r2);
    expect(await r1.executeCommand('ping 10.0.12.2')).toContain('Success rate is 100 percent');
  });

  it('IKEv2: one CREATE_CHILD_SA', async () => {
    const { r1, r2 } = await buildIkev2Tunnel();
    const before = childSa(r1, '10.0.12.2').spiIn;
    const seen = exchangesOn(r1);
    expireChild(r1, '10.0.12.2');

    expect(seen.map((m) => `${m.kind}${m.number}`)).toEqual(['create-child-sa1', 'create-child-sa2']);
    expect(childSa(r1, '10.0.12.2').spiIn).not.toBe(before);
    expectPaired(r1, r2);
  });
});

describe('perfect forward secrecy is a second Diffie-Hellman in the Quick Mode', () => {
  const quickShares = (seen: readonly IkeExchangeMessage[]) => seen.filter((m) => m.kind === 'quick' && m.number < 3)
    .map((m) => (m.offer ?? m.accept)?.keyExchange?.group);

  it('without PFS the Quick Mode carries no key exchange', async () => {
    const { r1 } = await buildTunnel();
    const seen = exchangesOn(r1);
    expireChild(r1, '10.0.12.2');
    expect(quickShares(seen)).toEqual([undefined, undefined]);
  });

  it('with PFS group14 both messages carry a group 14 share and the ends agree on the keys', async () => {
    const { r1, r2 } = await buildTunnel('group14');
    const seen = exchangesOn(r1);
    expireChild(r1, '10.0.12.2');
    expect(quickShares(seen)).toEqual([14, 14]);
    expectPaired(r1, r2);
  });

  it('with PFS group2 the shares are of group 2', async () => {
    const { r1 } = await buildTunnel('group2');
    const seen = exchangesOn(r1);
    expireChild(r1, '10.0.12.2');
    expect(quickShares(seen)).toEqual([2, 2]);
  });
});
