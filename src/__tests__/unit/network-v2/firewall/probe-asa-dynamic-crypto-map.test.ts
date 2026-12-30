/*
 * Dynamic crypto maps of an ASA: a hub that does not know the address of its spoke, measured on the wire.
 * Authority: ASA command reference (crypto dynamic-map match address, set ..., crypto map ipsec-isakmp dynamic).
 * Before the change every case falls but the witness (two ASA with static maps protect their traffic).
 */
import { describe, expect, it } from 'vitest';
import type { IPv4Packet } from '@/network/core/types';
import { IP_PROTO_ESP } from '@/network/core/types';
import type { Equipment } from '@/network/equipment/Equipment';
import { framesSentOn } from '../../../support/wireWatch';
import { IKEV1, IKEV2, reaches, twoSites, type AsaSite } from '../../../support/asaTunnelLab';

const OUTSIDE = 'GigabitEthernet0/1';
const REFUSED = /ERROR: %/;

const sealedBy = (site: AsaSite) => {
  const frames = framesSentOn(site.fw as unknown as Equipment, OUTSIDE);
  return (): number => frames.filter(({ payload }) => (payload as IPv4Packet).protocol === IP_PROTO_ESP).length;
};

const hubLines = (lines: readonly string[], choice: string, extra: readonly string[] = []): string[] => [
  ...lines.filter((line) => !line.startsWith('crypto map CMAP 10') && !line.startsWith('crypto map CMAP interface') && !line.includes('type ipsec-l2l')).map((line) => line.replace(/^tunnel-group \S+/, 'tunnel-group DefaultL2LGroup')),
  `crypto dynamic-map DYN 5 set ${choice}`, ...extra, 'crypto map CMAP 65535 ipsec-isakmp dynamic DYN', 'crypto map CMAP interface outside',
];

async function lab(version: 1 | 2, ...extra: string[]) {
  const { left, right } = await twoSites();
  const [lines, choice] = version === 1 ? [IKEV1, 'ikev1 transform-set TS'] as const : [IKEV2, 'ikev2 ipsec-proposal PROP'] as const;
  left.run(...lines('203.0.113.2'));
  right.run(...hubLines(lines('203.0.113.1'), choice, extra));
  return { spoke: left, hub: right };
}

describe('crypto dynamic-map', () => {
  it('witness: two static maps protect the traffic', async () => {
    const { left, right } = await twoSites();
    left.run(...IKEV1('203.0.113.2'));
    right.run(...IKEV1('203.0.113.1'));
    const sealed = sealedBy(left);
    expect(await reaches(left.host, '10.2.2.10')).toBe(true);
    expect(sealed()).toBeGreaterThan(0);
  });

  it.each([1, 2] as const)('answers a spoke it does not know, IKEv%i, in both directions', async (version) => {
    const { spoke, hub } = await lab(version);
    const [there, back] = [sealedBy(spoke), sealedBy(hub)];
    expect(await reaches(spoke.host, '10.2.2.10')).toBe(true);
    expect(there()).toBeGreaterThan(0);
    expect(back()).toBeGreaterThan(0);
    const before = back();
    expect(await reaches(hub.host, '10.1.1.10')).toBe(true);
    expect(back()).toBeGreaterThan(before);
    expect(hub.run('show crypto ipsec sa')).toContain('current_peer: 203.0.113.1');
    expect(hub.run('show crypto ipsec sa')).toContain('Crypto map tag: CMAP, seq num: 65535');
  });

  it('never opens the tunnel itself', async () => {
    const { hub } = await lab(1);
    const sealed = sealedBy(hub);
    await reaches(hub.host, '10.1.1.10', 1);
    expect(sealed()).toBe(0);
    expect(hub.fw.getIpsecEngine().ipsecSecurityAssociations()).toHaveLength(0);
  });

  it('holds the spoke to its access list and to its peer', async () => {
    const refused = await lab(1, 'access-list OTHER extended permit ip 10.2.2.0 255.255.255.0 10.9.9.0 255.255.255.0', 'crypto dynamic-map DYN 5 match address OTHER');
    expect(await reaches(refused.spoke.host, '10.2.2.10')).toBe(false);
    const stranger = await lab(1, 'crypto dynamic-map DYN 5 set peer 203.0.113.9');
    expect(await reaches(stranger.spoke.host, '10.2.2.10')).toBe(false);
    stranger.hub.run('no crypto dynamic-map DYN 5 set peer 203.0.113.9');
    stranger.spoke.run('clear crypto ikev1 sa');
    expect(await reaches(stranger.spoke.host, '10.2.2.10')).toBe(true);
  });

  it('installs the route of the spoke', async () => {
    const { spoke, hub } = await lab(1, 'crypto dynamic-map DYN 5 set reverse-route');
    expect(hub.run('show route')).not.toContain('10.1.1.0');
    await reaches(spoke.host, '10.2.2.10');
    expect(hub.run('show route')).toMatch(/^V +10\.1\.1\.0 255\.255\.255\.0/m);
  });

  it('renders, refuses and clears its lines', async () => {
    const { hub } = await lab(1, 'crypto dynamic-map DYN 5 set pfs group14', 'crypto dynamic-map DYN 5 set security-association lifetime seconds 3600');
    const shown = () => hub.run('show running-config crypto').split('\n').filter((line) => /dynamic/.test(line));
    expect(shown()).toEqual([
      'crypto dynamic-map DYN 5 set pfs ', 'crypto dynamic-map DYN 5 set ikev1 transform-set TS ', 'crypto dynamic-map DYN 5 set security-association lifetime seconds 3600', 'crypto map CMAP 65535 ipsec-isakmp dynamic DYN',
    ].map((line) => (line.endsWith('pfs ') ? expect.stringMatching(/^crypto dynamic-map DYN 5 set pfs/) : expect.stringContaining(line.trimEnd()))));
    for (const line of ['no crypto dynamic-map DYN', 'crypto map CMAP 9 ipsec-isakmp dynamic NONE', 'crypto dynamic-map DYN 5 set connection-type answer-only', 'crypto map CMAP 65535 set pfs', 'no crypto dynamic-map DYN 6']) expect(hub.run(line), line).toMatch(REFUSED);
    hub.run('no crypto map CMAP 65535 ipsec-isakmp dynamic DYN');
    expect(shown()).toHaveLength(3);
    hub.run('no crypto dynamic-map DYN');
    expect(shown()).toEqual([]);
  });
});
