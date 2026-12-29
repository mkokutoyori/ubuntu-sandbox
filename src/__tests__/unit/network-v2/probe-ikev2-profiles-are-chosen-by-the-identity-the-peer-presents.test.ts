/*
 * The identities of an IKEv2 profile decide.
 *
 * Authority: Cisco IOS Security Command Reference (official_docs), pages `match (IKEv2 profile)`, `identity local`, `crypto ikev2 profile`, `keyring
 * (IKEv2 profile)`, `crypto pki certificate map`, `match certificate`; public captures of `show crypto ikev2 profile`.
 *
 * Measured before the change: `match identity remote address` was stored without its mask and never compared; `fqdn`, `email`, `key-id` and `domain`
 * were refused; `identity local` was accepted, absent from the running configuration, and the peer always received an address; the key was taken from
 * whichever keyring held the address, whatever `keyring` said; a profile without any match statement worked; `set ikev2-profile` of an IPsec profile
 * had no effect; a certificate named nobody: `match certificate` and `crypto pki certificate map` did not exist.
 *
 * Discriminated on the commit before the change: 24 of the 29 cases fall. The five others pass either way: the two "witness" ones prove that the lab
 * carries traffic, and "accepts the network of the peer", "accepts 0.0.0.0" and "accepts one statement out of two" passed because nothing was compared.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { IPAddress, IPv6Address, MACAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { Logger } from '@/network/core/Logger';
import type { CiscoRouter } from '@/network/devices/CiscoRouter';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { addressMatch, ikev2IdentityOf, remoteMatches, type Ikev2RemoteMatch } from '@/network/ipsec/Ikev2Identity';
import { simulationNowMs } from '@/network/core/SystemClock';
import { CertificateAuthority } from '@/network/pki/CertificateAuthority';
import { certToPem, pemToCsr } from '@/network/pki/pem';
import { paste } from './_helpers/manualPki';
import { pingOnSimulatedClock } from '../../support/fastPing';
import { ipsecLab, type IpsecLab } from './_helpers/ipsecLab';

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

async function lab(first: string[], second: string[]): Promise<IpsecLab> {
  const l = await ipsecLab();
  for (const [router, peer, profile] of [[l.r1, R2, first], [l.r2, R1, second]] as const) {
    await router.executeCommand('enable');
    await type(router, 'crypto ikev2 proposal PROP', 'encryption aes-cbc-256', 'integrity sha256', 'group 14', 'exit',
      'crypto ikev2 policy POL', 'proposal PROP', 'exit',
      'crypto ikev2 keyring KR', 'peer P', `address ${peer}`, 'pre-shared-key Meule-Bise-77', 'exit', 'exit',
      'crypto ikev2 keyring AUTRE', 'peer P', `address ${peer}`, 'pre-shared-key Mauvaise-Cle', 'exit', 'exit',
      'crypto ikev2 profile PROF', 'authentication remote pre-share', 'authentication local pre-share', 'keyring local KR', ...profile, 'exit',
      'crypto map CMAP 10 ipsec-isakmp', 'set ikev2-profile PROF', 'end');
  }
  return l;
}

const reached = async (l: IpsecLab): Promise<boolean> => (await pingOnSimulatedClock(l.pc1, 'ping -c 2 -W 1 192.168.2.10')).includes('2 received');
const ANY = ['match identity remote any'];
const byAddress = (peer: string) => [`match identity remote address ${peer} 255.255.255.255`];

describe('match identity remote', () => {
  it('witness: two profiles that name each other bring the tunnel up', async () => {
    const l = await lab(byAddress(R2), byAddress(R1));
    expect(await reached(l)).toBe(true);
    expect(await show(l.r2, 'show crypto ikev2 sa')).toContain('READY');
  });

  it.each([
    ['another address', byAddress(R2), ['match identity remote address 10.0.12.9 255.255.255.255']],
    ['another network', byAddress(R2), ['match identity remote address 10.0.13.0 255.255.255.0']],
    ['the answer of another peer', ['match identity remote address 10.0.12.9'], ANY],
    ['a name while the peer sends an address', byAddress(R2), ['match identity remote fqdn r1.moulin.example']],
    ['nothing at all', byAddress(R2), []],
  ])('refuses %s', async (_name, first, second) => {
    const l = await lab(first, second);
    expect(await reached(l)).toBe(false);
    expect(await show(l.r1, 'show crypto ikev2 sa')).not.toContain('READY');
  });

  it.each([
    ['the network of the peer', ['match identity remote address 10.0.12.0 255.255.255.0'], []],
    ['0.0.0.0, which is every address', ['match identity remote address 0.0.0.0'], []],
    ['one statement out of two', ['match identity remote fqdn x.example', ...byAddress(R1)], []],
    ['a full name', ['match identity remote fqdn r1.moulin.example'], ['identity local fqdn r1.moulin.example']],
    ['the domain of a name', ['match identity remote fqdn domain moulin.example'], ['identity local fqdn r1.moulin.example']],
    ['an e-mail address', ['match identity remote email r1@moulin.example'], ['identity local email r1@moulin.example']],
    ['the domain of an e-mail address', ['match identity remote email domain moulin.example'], ['identity local email r1@moulin.example']],
    ['a key identifier', ['match identity remote key-id MOULIN'], ['identity local key-id MOULIN']],
    ['a chosen address', ['match identity remote address 172.16.0.1'], ['identity local address 172.16.0.1']],
  ])('accepts %s', async (_name, second, identity) => {
    const l = await lab([...byAddress(R2), ...identity], second);
    expect(await reached(l)).toBe(true);
    if (identity.length > 0) expect(await show(l.r2, 'show crypto ikev2 sa detailed')).toContain(`Remote id: ${identity[0].split(' ').at(-1)}`);
  });

  it('compares kinds and values, IPv6 prefixes included', () => {
    const prefix: Ikev2RemoteMatch = { kind: 'prefix', prefix: new IPv6Address('2001:db8:1::'), length: 48 };
    expect(remoteMatches(prefix, ikev2IdentityOf('2001:db8:1:2::9'))).toBe(true);
    expect(remoteMatches(prefix, ikev2IdentityOf('2001:db8:2::9'))).toBe(false);
    expect(remoteMatches({ kind: 'fqdn', domain: false, value: 'MOULIN' }, ikev2IdentityOf('MOULIN', 'key-id'))).toBe(false);
    expect(remoteMatches({ kind: 'fqdn', domain: true, value: 'example' }, ikev2IdentityOf('a.moulin.example'))).toBe(false);
    expect(remoteMatches(addressMatch(new IPAddress('10.1.0.0'), new SubnetMask('255.255.0.0')), ikev2IdentityOf('CN=r1'))).toBe(false);
  });
});

describe('the keyring of the profile', () => {
  it('is the only one searched', async () => {
    const l = await lab([...byAddress(R2), 'keyring local AUTRE'], byAddress(R1));
    expect(await reached(l)).toBe(false);
    await type(l.r1, 'crypto ikev2 profile PROF', 'keyring local KR', 'end');
    expect(await reached(l)).toBe(true);
  });
});

describe('the configuration and its view', () => {
  it('shows and forgets each statement', async () => {
    const l = await lab([...ANY, 'match identity remote fqdn domain moulin.example', 'match identity remote address 10.0.12.0 255.255.255.0', 'identity local fqdn r1.moulin.example'], ANY);
    const config = await show(l.r1, 'show running-config');
    expect(config).toContain(['crypto ikev2 profile PROF', ' match identity remote any', ' match identity remote fqdn domain moulin.example',
      ' match identity remote address 10.0.12.0 255.255.255.0', ' identity local fqdn r1.moulin.example', ''].join('\n'));
    const view = await show(l.r1, 'show crypto ikev2 profile');
    expect(view).toContain(['IKEv2 profile: PROF', ' Ref Count: 1', ' Match criteria:', '  Fvrf: global', '  Local address/interface: none', '  Identities:', '   any',
      '   fqdn domain moulin.example', '   address 10.0.12.0 255.255.255.0', '  Certificate maps: none', ' Local identity: fqdn r1.moulin.example'].join('\n'));
    await type(l.r1, 'crypto ikev2 profile PROF', 'no match identity remote any', 'no match identity remote fqdn domain moulin.example', 'no identity local fqdn r1.moulin.example');
    const after = await show(l.r1, 'show running-config');
    expect(after).toContain('crypto ikev2 profile PROF\n match identity remote address 10.0.12.0 255.255.255.0\n authentication');
  });

  it('refuses what is not an identity', async () => {
    const l = await lab(ANY, ANY);
    for (const line of ['match identity remote address 300.1.1.1', 'match identity remote zorglub', 'identity local address zorglub', 'identity local serial X']) {
      expect(await type(l.r1, 'crypto ikev2 profile PROF', line)).toContain('% Invalid input');
    }
  });

  it('an IPsec profile keeps its IKEv2 profile and its PFS group', async () => {
    const l = await lab(ANY, ANY);
    await type(l.r1, 'crypto ipsec profile TUNNEL', 'set transform-set TSET', 'set pfs group19', 'set ikev2-profile PROF');
    expect(await show(l.r1, 'show running-config')).toMatch(/crypto ipsec profile TUNNEL\n(?: .*\n)* set pfs group19\n set ikev2-profile PROF\n/);
  });
});

describe('certificates', () => {
  async function certified(first: string[], second: string[]): Promise<IpsecLab> {
    const signing = ['authentication remote rsa-sig', 'authentication local rsa-sig', 'pki trustpoint TP', 'no keyring'];
    const l = await lab([...signing, ...first], [...signing, ...second]);
    const authority = CertificateAuthority.generate('CN=Racine,O=Combelune', { now: simulationNowMs() });
    for (const [router, name] of [[l.r1, 'r1'], [l.r2, 'r2']] as const) {
      await type(router, `hostname ${name}`, 'ip domain-name moulin.example', 'crypto pki trustpoint TP', 'enrollment terminal', `subject-name CN=${name},O=Combelune`, 'revocation-check none', 'exit');
      await paste(router, 'crypto pki authenticate TP', certToPem(authority.rootCertificate));
      const printed = await router.executeCommand('crypto pki enroll TP');
      const request = pemToCsr(/-----BEGIN CERTIFICATE REQUEST-----[\s\S]*?-----END CERTIFICATE REQUEST-----/.exec(printed)![0])!;
      await paste(router, 'crypto pki import TP certificate', certToPem(authority.signRequest(request, { notBefore: simulationNowMs(), notAfter: Date.UTC(2032, 0, 1) })!));
    }
    return l;
  }
  const NAMED = 'identity local address';

  it('witness: signatures with an address as identity', async () => {
    expect(await reached(await certified([...byAddress(R2), `${NAMED} ${R1}`], [...byAddress(R1), `${NAMED} ${R2}`]))).toBe(true);
  });

  it('presents the distinguished name by default, which an address does not match', async () => {
    const l = await certified(ANY, byAddress(R1));
    expect(await reached(l)).toBe(false);
    await type(l.r2, 'crypto ikev2 profile PROF', ...ANY, 'end');
    expect(await reached(l)).toBe(true);
    expect(await show(l.r2, 'show crypto ikev2 sa detailed')).toContain('Remote id: CN=r1,O=Combelune');
  });

  it.each([
    [true, ['subject-name co o = combelune', 'issuer-name co cn=racine']],
    [true, ['unstructured-subject-name eq r1.moulin.example', 'expires-on ge Jan 01 2031 00:00:00 utc']],
    [false, ['subject-name co cn=r9']],
    [false, ['subject-name co cn=r1', 'subject-name nc combelune']],
    [false, ['expires-on lt Jan 01 2031 00:00:00 utc']],
    [false, []],
  ])('match certificate: %s for %j', async (accepted, criteria) => {
    const l = await certified(ANY, ['match certificate MOULINS']);
    expect(await type(l.r2, 'crypto pki certificate map MOULINS 10', ...criteria, 'end')).toBe('');
    expect(await reached(l)).toBe(accepted);
    const config = await show(l.r2, 'show running-config');
    expect(config).toContain(['crypto pki certificate map MOULINS 10', ...criteria.map((line) => ` ${line}`)].join('\n'));
    expect(config).toContain(' match certificate MOULINS\n');
  });

  it('the map of the trustpoint is checked too', async () => {
    const l = await certified(ANY, ANY);
    await type(l.r2, 'crypto pki certificate map AUTRE 10', 'subject-name co cn=r9', 'exit', 'crypto pki trustpoint TP', 'match certificate AUTRE', 'end');
    expect(await reached(l)).toBe(false);
    await type(l.r2, 'crypto pki certificate map AUTRE 20', 'subject-name co cn=r1', 'end');
    expect(await reached(l)).toBe(true);
    expect(await type(l.r2, 'crypto pki certificate map AUTRE 20', 'expires-on ge zorglub')).toContain('% Invalid input');
  });
});
