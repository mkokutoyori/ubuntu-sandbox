/*
 * The IKEv2 keyring finds the key of a peer the way the documentation says.
 *
 * Authority: Cisco IOS Security Command Reference (official_docs), pages `crypto ikev2 keyring`, `address`, `hostname`, `identity` and
 * `pre-shared-key (IKEv2 keyring)`: hostname then address on the initiator, identity then address on the responder, best match for addresses,
 * symmetric or asymmetric keys, hexadecimal keys.
 *
 * Measured before the change: the mask of `address` was accepted and dropped, so a network block never matched; the first peer block won over a more
 * precise one; a block without an address matched everybody; `pre-shared-key remote X` stored the word "remote" as the key and `pre-shared-key hex X`
 * the word "hex"; `hostname`, `identity`, `description` and `no peer` were refused.
 *
 * Discriminated on the commit before the change: 11 of the 16 cases fall. The five others pass either way: "witness" proves that the
 * lab carries traffic and "does not cover another network" is a non-regression; "the responder reads the identity", "a domain covers its names" and
 * "may differ in each direction" passed by accident, the refused lines leaving a block that matched everybody, or the word "remote" as the key of both.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { MACAddress, resetCounters } from '@/network/core/types';
import { Logger } from '@/network/core/Logger';
import type { CiscoRouter } from '@/network/devices/CiscoRouter';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { pingOnSimulatedClock } from '../../support/fastPing';
import { ipsecLab, type IpsecLab } from './_helpers/ipsecLab';

const R1 = '10.0.12.1';
const R2 = '10.0.12.2';
const KEY = 'Meule-Bise-77';
const WRONG = 'Mauvaise-Cle';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.reset();
});

const type = async (router: CiscoRouter, ...lines: string[]): Promise<string> => {
  let last = '';
  for (const line of ['end', 'configure terminal', ...lines]) last = await router.executeCommand(line);
  return last;
};
const show = async (router: CiscoRouter, line: string): Promise<string> => { await router.executeCommand('end'); return router.executeCommand(line); };

async function lab(first: string[], second: string[], profile: string[] = []): Promise<IpsecLab> {
  const l = await ipsecLab();
  for (const [router, keyring] of [[l.r1, first], [l.r2, second]] as const) {
    await router.executeCommand('enable');
    await type(router, 'crypto ikev2 proposal PROP', 'encryption aes-cbc-256', 'integrity sha256', 'group 14', 'exit',
      'crypto ikev2 policy POL', 'proposal PROP', 'exit', 'crypto ikev2 keyring KR', ...keyring, 'exit', 'exit',
      'crypto ikev2 profile PROF', 'match identity remote any', 'authentication remote pre-share', 'authentication local pre-share', 'keyring local KR',
      ...(router === l.r1 ? profile : []), 'exit', 'crypto map CMAP 10 ipsec-isakmp', 'set ikev2-profile PROF', 'end');
  }
  return l;
}

const keyringLines = async (router: CiscoRouter): Promise<string> =>
  (await show(router, 'show running-config | section ikev2 keyring')).replace(/\n!\s*$/, '');
const reached = async (l: IpsecLab): Promise<boolean> => (await pingOnSimulatedClock(l.pc1, 'ping -c 2 -W 1 192.168.2.10')).includes('2 received');
const plain = (address: string, key = KEY): string[] => ['peer P', `address ${address}`, `pre-shared-key ${key}`];

describe('the address of a peer block', () => {
  it('witness: one block for each end', async () => {
    expect(await reached(await lab(plain(R2), plain(R1)))).toBe(true);
  });

  it('covers the network its mask describes', async () => {
    expect(await reached(await lab(plain('10.0.12.0 255.255.255.0'), plain('0.0.0.0 0.0.0.0')))).toBe(true);
  });

  it('does not cover another network', async () => {
    expect(await reached(await lab(plain(R2), plain('10.0.13.0 255.255.255.0')))).toBe(false);
  });

  it('gives way to a more precise one, whatever the order', async () => {
    const blocks = (peer: string): string[] => ['peer TOUS', 'address 0.0.0.0 0.0.0.0', `pre-shared-key ${WRONG}`, 'exit',
      'peer RESEAU', 'address 10.0.0.0 255.255.0.0', `pre-shared-key ${WRONG}`, 'exit', ...plain(peer)];
    expect(await reached(await lab(blocks(R2), plain(R1)))).toBe(true);
  });

  it('is needed: a block without one names nobody', async () => {
    expect(await reached(await lab(plain(R2), ['peer P', `pre-shared-key ${KEY}`]))).toBe(false);
  });
});

describe('the identity and the hostname of a peer block', () => {
  const named = ['peer NOM', 'identity fqdn r1.moulin.example', `pre-shared-key ${KEY}`, 'exit', ...plain(R1, WRONG)];
  const announced = ['identity local fqdn r1.moulin.example'];

  it('the responder reads the identity before the address', async () => {
    expect(await reached(await lab(plain(R2), named, announced))).toBe(true);
  });

  it('an identity that nobody presents changes nothing', async () => {
    expect(await reached(await lab(plain(R2), named))).toBe(false);
  });

  it('a domain covers its names', async () => {
    const domain = ['peer NOM', 'identity fqdn domain moulin.example', `pre-shared-key ${KEY}`];
    expect(await reached(await lab(plain(R2), domain, announced))).toBe(true);
  });

  it('the identity does not serve the initiator', async () => {
    expect(await reached(await lab(['peer P', `identity address ${R2}`, `pre-shared-key ${KEY}`], plain(R1)))).toBe(false);
  });

  it('the initiator reads the hostname of the crypto map before the address', async () => {
    const l = await lab(['peer NOM', 'hostname r2.moulin.example', `pre-shared-key ${KEY}`, 'exit', ...plain(R2, WRONG)], plain(R1));
    expect(await reached(l)).toBe(false);
    await type(l.r1, `ip host r2.moulin.example ${R2}`, 'crypto map CMAP 10 ipsec-isakmp', `no set peer ${R2}`, 'set peer r2.moulin.example dynamic', 'end');
    expect(await reached(l)).toBe(true);
  });
});

describe('the keys of a peer block', () => {
  const pair = (address: string, local: string, remote: string): string[] =>
    ['peer P', `address ${address}`, `pre-shared-key local ${local}`, `pre-shared-key remote ${remote}`];

  it('may differ in each direction', async () => {
    expect(await reached(await lab(pair(R2, 'Aller-1', 'Retour-2'), pair(R1, 'Retour-2', 'Aller-1')))).toBe(true);
  });

  it('must cross: the same pair typed on both sides fails', async () => {
    expect(await reached(await lab(pair(R2, 'Aller-1', 'Retour-2'), pair(R1, 'Aller-1', 'Retour-2')))).toBe(false);
  });

  it('may be written in hexadecimal', async () => {
    expect(await reached(await lab(['peer P', `address ${R2}`, `pre-shared-key hex ${Buffer.from(KEY).toString('hex')}`], plain(R1)))).toBe(true);
  });

  it('refuses a hexadecimal key that is not one', async () => {
    const { r1 } = await ipsecLab();
    await r1.executeCommand('enable');
    expect(await type(r1, 'crypto ikev2 keyring KR', 'peer P', 'pre-shared-key hex zorglub')).toContain('Invalid input');
  });
});

describe('the configuration', () => {
  it('offers both address families', async () => {
    const { r1 } = await ipsecLab();
    await r1.executeCommand('enable');
    await type(r1, 'crypto ikev2 keyring KR', 'peer P');
    const help = r1.cliHelp('address ');
    expect(help).toContain('A.B.C.D');
    expect(help).toContain('X:X:X:X::X/<0-128>');
  });

  it('is written back as it was typed, and undone line by line', async () => {
    const { r1 } = await ipsecLab();
    await r1.executeCommand('enable');
    const typed = ['description Le moulin d en face', 'hostname r2.moulin.example', 'address 10.0.12.0 255.255.255.0', 'identity email domain moulin.example',
      'pre-shared-key local Aller-1', 'pre-shared-key remote Retour-2'];
    expect(await type(r1, 'crypto ikev2 keyring KR', 'peer P', ...typed)).toBe('');
    expect(await keyringLines(r1)).toBe(['crypto ikev2 keyring KR', ' peer P', ...typed.map((line) => `  ${line}`)].join('\n'));
    await type(r1, 'crypto ikev2 keyring KR', 'peer P', 'no description', 'no hostname', 'no address', 'no identity email domain moulin.example', 'no pre-shared-key local', 'no pre-shared-key remote',
      'address 2001:DB8::1/64', 'pre-shared-key hex 4d');
    expect(await keyringLines(r1)).toBe('crypto ikev2 keyring KR\n peer P\n  address 2001:db8::1/64\n  pre-shared-key hex 4d');
    expect(r1.getHostname()).toBe('R1');
    await type(r1, 'crypto ikev2 keyring KR', 'no peer P');
    expect(await keyringLines(r1)).toBe('crypto ikev2 keyring KR');
  });
});
