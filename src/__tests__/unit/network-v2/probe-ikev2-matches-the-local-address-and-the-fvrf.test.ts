/*
 * `match fvrf` and `match address local` select the IKEv2 profile and the IKEv2 policy.
 *
 * Authority: Cisco IOS Security Command Reference (official_docs), pages `match (IKEv2 profile)`, `match (IKEv2 policy)`, `crypto ikev2 policy` ("How a
 * Policy Match Is Performed": best match, then the first configured, and no SA_INIT when none matches), `show crypto ikev2 policy` and `show crypto
 * ikev2 profile`. Default FVRF: global.
 *
 * Measured before the change: `match fvrf` was refused everywhere, `match address local` was refused in the profile and stored without effect in the
 * policy, every proposal of the router was offered whatever the policy, and the view printed "Match fvrf : any".
 *
 * Discriminated on the commit before the change: 12 of the 15 cases fall. The three others pass either way: "witness" proves that the lab carries
 * traffic; "accepts the address and the interface" and "takes one match among several" are non-regressions (the refused lines restricted nothing).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { MACAddress, resetCounters } from '@/network/core/types';
import { Logger } from '@/network/core/Logger';
import type { CiscoRouter } from '@/network/devices/CiscoRouter';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { pingOnSimulatedClock } from '../../support/fastPing';
import { countIke, ipsecLab, type IpsecLab } from './_helpers/ipsecLab';

const R1 = '10.0.12.1';
const R2 = '10.0.12.2';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.reset();
});

const type = async (router: CiscoRouter, ...lines: string[]): Promise<string> => {
  let last = '';
  for (const line of ['end', 'configure terminal', ...lines]) last = await router.executeCommand(line);
  return last;
};
const show = async (router: CiscoRouter, line: string): Promise<string> => { await router.executeCommand('end'); return router.executeCommand(line); };
const reached = async (l: IpsecLab): Promise<boolean> => (await pingOnSimulatedClock(l.pc1, 'ping -c 2 -W 1 192.168.2.10')).includes('2 received');

const PROPOSALS = ['crypto ikev2 proposal FORTE', 'encryption aes-cbc-256', 'integrity sha256', 'group 14', 'exit',
  'crypto ikev2 proposal LEGERE', 'encryption aes-cbc-128', 'integrity sha1', 'group 14', 'exit'];
const POLICY = ['crypto ikev2 policy POL', 'proposal FORTE', 'exit'];

async function ikev2(router: CiscoRouter, peer: string, profile: string[], policies: string[]): Promise<void> {
  await router.executeCommand('enable');
  await type(router, ...PROPOSALS, ...policies, 'crypto ikev2 keyring KR', 'peer P', `address ${peer}`, 'pre-shared-key Meule-77', 'exit', 'exit',
    'crypto ikev2 profile PROF', 'match identity remote any', 'authentication remote pre-share', 'authentication local pre-share', 'keyring local KR',
    ...profile, 'exit', 'crypto map CMAP 10 ipsec-isakmp', 'set ikev2-profile PROF', 'end');
}

async function lab(first: string[] = [], second: string[] = [], policies: string[] = POLICY): Promise<IpsecLab> {
  const l = await ipsecLab();
  await ikev2(l.r1, R2, first, policies);
  await ikev2(l.r2, R1, second, POLICY);
  return l;
}

async function wanInVrf(l: IpsecLab, router: CiscoRouter, address: string, peer: string, remoteLan: string, lan: string): Promise<void> {
  await type(router, 'ip vrf ROUGE', 'exit', 'interface GigabitEthernet0/1', 'ip vrf forwarding ROUGE', `ip address ${address} 255.255.255.252`, 'exit',
    'interface GigabitEthernet0/0', 'ip vrf forwarding ROUGE', `ip address ${lan} 255.255.255.0`, 'exit',
    `ip route vrf ROUGE ${remoteLan} 255.255.255.0 ${peer}`, 'end');
}

describe('match address local', () => {
  it('witness: a profile without local criteria carries the tunnel', async () => {
    expect(await reached(await lab())).toBe(true);
  });

  it('accepts the address and the interface of the tunnel', async () => {
    expect(await reached(await lab([`match address local ${R1}`], ['match address local interface GigabitEthernet0/1']))).toBe(true);
  });

  it('stops the initiator whose address differs, without a frame', async () => {
    const l = await lab(['match address local 10.9.9.9']);
    const sent = countIke(l);
    expect(await reached(l)).toBe(false);
    expect(sent.count).toBe(0);
  });

  it('stops the responder whose interface differs', async () => {
    expect(await reached(await lab([], ['match address local interface GigabitEthernet0/0']))).toBe(false);
  });

  it('takes one match among several of the same type', async () => {
    expect(await reached(await lab(['match address local 10.9.9.9', `match address local ${R1}`]))).toBe(true);
  });
});

describe('match fvrf', () => {
  it('refuses the global table when a VRF is named, and any accepts it', async () => {
    expect(await reached(await lab(['match fvrf ROUGE']))).toBe(false);
    EquipmentRegistry.resetInstance();
    expect(await reached(await lab(['match fvrf any']))).toBe(true);
  });

  it.each([
    ['the VRF of the interface', ['match fvrf ROUGE'], ['match fvrf ROUGE'], true],
    ['any VRF', ['match fvrf any'], ['match fvrf any'], true],
    ['the global table by default', [], [], false],
  ] as const)('on a WAN placed in a VRF, reads %s', async (_name, profile, policy, expected) => {
    const l = await ipsecLab();
    await wanInVrf(l, l.r1, R1, R2, '192.168.2.0', '192.168.1.1');
    await ikev2(l.r1, R2, [...profile], ['crypto ikev2 policy POL', 'proposal FORTE', ...policy, 'exit']);
    await type(l.r1, 'interface GigabitEthernet0/1', 'crypto map CMAP', 'end');
    await ikev2(l.r2, R1, [], POLICY);
    expect(await reached(l)).toBe(expected);
    if (expected) expect(await show(l.r1, 'show crypto ikev2 sa')).toMatch(/10\.0\.12\.1\/500 +10\.0\.12\.2\/500 +ROUGE\/none +READY/);
  });

  it('keeps one statement', async () => {
    const l = await lab(['match fvrf ROUGE', 'match fvrf any']);
    expect(await show(l.r1, 'show running-config | include match fvrf')).toBe(' match fvrf any');
    await type(l.r1, 'crypto ikev2 profile PROF', 'no match fvrf any');
    expect(await show(l.r1, 'show running-config | include match fvrf')).toBe('');
  });
});

describe('the IKEv2 policy', () => {
  const chosen = async (policies: string[]): Promise<string> => {
    const l = await lab([], [], policies);
    await type(l.r2, 'crypto ikev2 policy POL', 'proposal LEGERE');
    return (await reached(l)) ? (/keysize: (\d+)/.exec(await show(l.r1, 'show crypto ikev2 sa')) ?? [])[1] : 'none';
  };

  it('with the best match wins, whatever the order', async () => {
    expect(await chosen(['crypto ikev2 policy LARGE', 'proposal FORTE', 'exit', 'crypto ikev2 policy PRECISE', 'proposal LEGERE', `match address local ${R1}`, 'exit'])).toBe('128');
  });

  it('configured first wins between equals', async () => {
    expect(await chosen(['crypto ikev2 policy UN', 'proposal LEGERE', 'exit', 'crypto ikev2 policy DEUX', 'proposal FORTE', 'exit'])).toBe('128');
  });

  it('that matches nothing starts no exchange', async () => {
    const l = await lab([], [], [...POLICY.slice(0, 2), 'match address local 10.9.9.9', 'exit']);
    const sent = countIke(l);
    expect(await reached(l)).toBe(false);
    expect(sent.count).toBe(0);
  });

  it('is displayed and kept in the configuration', async () => {
    const l = await lab([], [], ['crypto ikev2 policy policy-1', 'proposal FORTE', 'proposal LEGERE', 'match fvrf green', `match address local ${R1}`, 'exit']);
    expect(await show(l.r1, 'show crypto ikev2 policy')).toBe([' IKEv2 policy : policy-1', '      Match fvrf  : green', `      Match address local : ${R1}`,
      '      Proposal    : FORTE', '      Proposal    : LEGERE'].join('\n'));
    expect(await show(l.r1, 'show running-config | section ikev2 policy')).toContain(` match fvrf green\n match address local ${R1}`);
  });
});

it('show crypto ikev2 profile states the local criteria', async () => {
  const l = await lab(['match fvrf any', 'match address local interface GigabitEthernet0/1']);
  expect(await show(l.r1, 'show crypto ikev2 profile')).toContain('  Fvrf: any\n  Local address/interface:\n   interface GigabitEthernet0/1\n');
});
