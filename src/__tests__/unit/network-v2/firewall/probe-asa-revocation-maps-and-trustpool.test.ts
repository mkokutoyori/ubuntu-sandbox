/*
 * How an ASA judges the certificate of a peer: OCSP (responder of the certificate, `ocsp url`, `match certificate ... override ocsp`, nonce),
 * revocation lists fetched from the published or the static points (`crl configure`), the order of `revocation-check`, the certificate maps with
 * `tunnel-group-map`, and the trustpool. The responder, the lists and the bundles come from a Linux server running openssl and nginx, over the wire.
 * Authority: ASA command reference (ocsp url, ocsp disable-nonce, match certificate, crl configure, policy, cache-time, enforcenextupdate,
 * revocation-check, crypto ca certificate map, subject-name, tunnel-group-map, crypto ca trustpool import/export/remove, show crypto ca trustpool).
 * On the previous sources the 8 cases fall: the lab itself installs its identities with `crypto ca import ... pkcs12`. The case named witness
 * proves that the lab opens a tunnel, so that a refusal comes from the revocation and not from the lab.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Equipment } from '@/network/equipment/Equipment';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { reaches, resetLab } from '../../../support/asaTunnelLab';
import { forgetTunnels, importBundle, OpensslAuthority, sitesWith, type, withCertificates } from '../../../support/asaCertificateLab';

beforeEach(resetLab);

const REFUSED = /ERROR: %/;
const SERVER = '203.0.113.100';

async function lab(extensions?: string, subject = '/CN=asa2.lab/OU=SALES') {
  const authority = new OpensslAuthority();
  await authority.prepare(SERVER);
  const { left, right } = await sitesWith(authority.server.getPort('eth0')!);
  const peer = await authority.issue(subject, extensions);
  await importBundle(left, 'LAB', await authority.bundle(await authority.issue('/CN=asa1.lab')));
  await importBundle(right, 'LAB', await authority.bundle(peer));
  left.run(...withCertificates(2, '203.0.113.2'));
  right.run(...withCertificates(2, '203.0.113.1'));
  const opens = async (): Promise<boolean> => { forgetTunnels(left, right); return reaches(left.host, '10.2.2.10'); };
  const trustpoint = (...lines: string[]): Promise<string> => type(left.fw, 'crypto ca trustpoint LAB', ...lines, 'exit');
  return { authority, left, right, peer, opens, trustpoint };
}

describe('OCSP', () => {
  it('witness: without revocation checking a revoked peer is accepted', async () => {
    const { authority, peer, opens } = await lab();
    await authority.revoke(peer);
    expect(await opens()).toBe(true);
  });

  it('asks the responder named by the certificate', async () => {
    const { authority, peer, opens, trustpoint } = await lab(`authorityInfoAccess=OCSP;URI:http://${SERVER}:2560`);
    await trustpoint('revocation-check ocsp');
    expect(await opens()).toBe(false);
    await authority.respond(2560);
    expect(await opens()).toBe(true);
    await authority.revoke(peer);
    expect(await opens()).toBe(false);
  });

  it('prefers the matching rule, then `ocsp url`, to the certificate, and forgets the method that does not answer', async () => {
    const { authority, left, opens, trustpoint } = await lab(`authorityInfoAccess=OCSP;URI:http://${SERVER}:9`);
    await authority.respond(2561);
    await trustpoint('revocation-check ocsp');
    expect(await opens()).toBe(false);
    await trustpoint('revocation-check ocsp none');
    expect(await opens()).toBe(true);
    await trustpoint('revocation-check ocsp', `ocsp url http://${SERVER}:2561`);
    expect(await opens()).toBe(true);
    await type(left.fw, 'crypto ca certificate map PEERS 10', 'subject-name attr cn eq asa2.lab', 'exit');
    await trustpoint(`match certificate PEERS override ocsp 1 url http://${SERVER}:9`);
    expect(await opens()).toBe(false);
    await type(left.fw, 'crypto ca certificate map PEERS 10', 'no subject-name attr cn eq asa2.lab', 'subject-name attr cn eq other', 'exit');
    expect(await opens()).toBe(true);
    const shown = await type(left.fw, 'show running-config crypto ca');
    for (const line of [' revocation-check ocsp', ` ocsp url http://${SERVER}:2561`, ` match certificate PEERS override ocsp 1 url http://${SERVER}:9`, 'crypto ca certificate map PEERS 10', ' subject-name attr cn eq other']) expect(shown.split('\n')).toContain(line);
    for (const line of ['ocsp url https://x', 'revocation-check none crl', 'match certificate NOBODY override ocsp 1 url http://x']) expect(await type(left.fw, 'crypto ca trustpoint LAB', line), line).toMatch(REFUSED);
    expect(await type(left.fw, 'exit', 'no crypto ca certificate map PEERS 10')).toMatch(REFUSED);
  });

  it('sends a nonce, unless told not to', async () => {
    const { authority, opens, trustpoint } = await lab();
    await authority.respond(2562);
    const received = async (): Promise<number> => {
      const { bytesIn } = authority.server.getPort('eth0')!.getCounters();
      expect(await opens()).toBe(true);
      return authority.server.getPort('eth0')!.getCounters().bytesIn - bytesIn;
    };
    await trustpoint('revocation-check ocsp', `ocsp url http://${SERVER}:2562`, 'ocsp disable-nonce');
    await opens();
    const bare = await received();
    expect(bare).toBeGreaterThan(0);
    await trustpoint('no ocsp disable-nonce');
    expect(await received()).toBeGreaterThan(bare + 16);
  });
});

describe('revocation lists', () => {
  const PUBLISHED = `http://${SERVER}/lab.crl`;

  it('fetches the published list again once it is too old for the cache', async () => {
    const { authority, left, peer, opens, trustpoint } = await lab(`crlDistributionPoints=URI:${PUBLISHED}`);
    await trustpoint('revocation-check crl');
    expect(await opens()).toBe(false);
    await authority.publishList('lab.crl');
    expect(await opens()).toBe(true);
    await authority.revoke(peer);
    await authority.publishList('lab.crl');
    expect(await opens()).toBe(true);
    await type(left.fw, 'clear crypto ca crls');
    expect(await opens()).toBe(false);
    await trustpoint('crl configure', 'no protocol http');
    await type(left.fw, 'clear crypto ca crls');
    await trustpoint('revocation-check crl none');
    expect(await opens()).toBe(true);
  });

  it('reads the static points only when the policy says so', async () => {
    const { authority, left, peer, opens, trustpoint } = await lab();
    await authority.publishList('static.crl');
    await type(left.fw, 'crypto ca certificate map ALL 1', 'issuer-name co lab', 'exit');
    await trustpoint('revocation-check crl', `match certificate ALL override cdp 1 url http://${SERVER}/static.crl`);
    expect(await opens()).toBe(false);
    await trustpoint('crl configure', 'policy both', 'cache-time 1');
    expect(await opens()).toBe(true);
    expect((await type(left.fw, 'show running-config crypto ca trustpoint')).split('\n')).toEqual(expect.arrayContaining([' crl configure', '  policy both', '  cache-time 1']));
    await authority.revoke(peer);
    await authority.publishList('static.crl');
    left.fw.pki().revocation.noteCached(left.fw.pki().pkiTrustpoints.get('LAB')!);
    await type(left.fw, 'clear crypto ca crls trustpoint LAB');
    expect(await opens()).toBe(false);
    await type(left.fw, 'write memory', 'reload noconfirm', 'enable', 'configure terminal');
    expect((await type(left.fw, 'show running-config crypto ca')).split('\n')).toEqual(expect.arrayContaining([' crl configure', '  policy both', '  cache-time 1', 'crypto ca certificate map ALL 1', ' issuer-name co lab']));
    expect(await opens()).toBe(false);
    for (const line of ['cache-time 0', 'policy ldap', 'protocol ldap']) expect(await type(left.fw, 'crypto ca trustpoint LAB', 'crl configure', line), line).toMatch(REFUSED);
  });
});

describe('certificate maps and tunnel groups', () => {
  it('gives the session to the tunnel group of the rule, then of the organizational unit', async () => {
    const { left, right } = await lab();
    const dials = async (): Promise<string | undefined> => {
      forgetTunnels(left, right);
      await reaches(right.host, '10.1.1.10');
      return left.fw.vpnSessions().all()[0]?.group;
    };
    expect(await dials()).toBe('203.0.113.2');
    const members = (name: string): string[] => [`tunnel-group ${name} type ipsec-l2l`, `tunnel-group ${name} ipsec-attributes`, 'ikev2 local-authentication certificate LAB', 'ikev2 remote-authentication certificate', 'exit'];
    left.run(...members('SALES'), ...members('RULED'));
    expect(await dials()).toBe('SALES');
    await type(left.fw, 'crypto ca certificate map PEERS 10', 'subject-name attr cn co asa2', 'exit');
    left.run('tunnel-group-map PEERS 10 RULED');
    expect(await dials()).toBe('SALES');
    left.run('tunnel-group-map enable rules');
    expect(await dials()).toBe('RULED');
    expect(left.run('show running-config tunnel-group-map')).toBe('tunnel-group-map enable rules\ntunnel-group-map PEERS 10 RULED');
    left.run('tunnel-group RULED ipsec-attributes', 'no ikev2 remote-authentication certificate', 'exit');
    expect(await dials()).toBeUndefined();
    left.run('no tunnel-group-map enable rules', 'no tunnel-group-map enable ou');
    expect(await dials()).toBe('203.0.113.2');
    for (const line of ['no tunnel-group RULED', 'tunnel-group-map PEERS 20 RULED', 'tunnel-group-map PEERS 10 NOBODY', 'tunnel-group-map enable colour']) expect(left.run(line), line).toMatch(REFUSED);
  });
});

describe('trustpool', () => {
  it('imports, lists, exports and removes a bundle', async () => {
    const { authority, left } = await lab();
    await authority.publishAuthority('bundle.pem');
    expect(await type(left.fw, 'show crypto ca trustpool')).toBe('');
    expect(await type(left.fw, `crypto ca trustpool import url http://${SERVER}/bundle.pem noconfirm`)).toBe('');
    const shown = await type(left.fw, 'show crypto ca trustpool');
    expect(shown).toMatch(/^CA Certificate\n {2}Status: Available\n[\s\S]*cn=Lab CA/);
    expect(await type(left.fw, 'crypto ca trustpool export disk0:/pool.pem')).toBe('Trustpool certificates exported to disk0:/pool.pem');
    expect(await type(left.fw, 'more disk0:/pool.pem')).toMatch(/^-----BEGIN CERTIFICATE-----/);
    const fingerprint = /Fingerprint: (.*)/.exec(shown)![1].replace(/\s/g, '');
    expect(await type(left.fw, `crypto ca trustpool remove ${'0'.repeat(32)} noconfirm`)).toMatch(REFUSED);
    expect(await type(left.fw, `crypto ca trustpool remove ${fingerprint} noconfirm`, 'show crypto ca trustpool')).toBe('');
    await type(left.fw, 'crypto ca trustpool import clean url disk0:/pool.pem noconfirm');
    expect(await type(left.fw, 'show crypto ca trustpool')).toContain('cn=Lab CA');
    const topology = exportTopology('lab', new Map<string, Equipment>([[left.fw.getId(), left.fw]]), []);
    const [reopened] = (await importTopology(JSON.parse(JSON.stringify(topology)))).deviceInstances.values();
    expect(await type(reopened, 'enable', 'show crypto ca trustpool')).toBe(await type(left.fw, 'show crypto ca trustpool'));
    expect(await type(left.fw, `crypto ca trustpool import url http://${SERVER}/bundle.pem noconfirm signature-required`)).toMatch(REFUSED);
    expect(await type(left.fw, 'clear crypto ca trustpool noconfirm', 'show crypto ca trustpool')).toBe('');
  });
});
