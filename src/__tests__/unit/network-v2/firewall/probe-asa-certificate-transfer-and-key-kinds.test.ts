/*
 * What an ASA holds as certificates, beyond the enrollment: PKCS12 bundles exchanged with a real openssl, the certificate chain written in the
 * running configuration and read back, the chain sent to the peer, EdDSA keys, the SSH server showing the pairs of `crypto key generate`,
 * and a tunnel group whose two IKE versions do not authenticate the same way.
 * Authority: ASA command reference (crypto ca import, crypto ca export, crypto ca certificate chain, certificate, chain, crypto map set trustpoint,
 * accept-subordinates, crypto key generate, ssh key-exchange hostkey, ikev2 local-authentication, ikev2 remote-authentication).
 * On the previous sources 10 of the 11 cases fall; the witness (the pre-shared key tunnel of the same group) passes either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CertificateAuthority } from '@/network/pki/CertificateAuthority';
import { identityPkcs12 } from '@/network/devices/router/pki/TrustpointPem';
import { bytesToBase64 } from '@/crypto/encoding';
import { asaSite, IKEV1, IKEV2, LEFT, reaches, resetLab, twoSites, type AsaSite } from '../../../support/asaTunnelLab';
import { certificateLab, configuring, enrolled, forgetTunnels, importBundle, OpensslAuthority, PASSPHRASE, sitesWith, type, withCertificates } from '../../../support/asaCertificateLab';

beforeEach(resetLab);

const REFUSED = /ERROR: %/;

async function opensslLab() {
  const authority = new OpensslAuthority();
  await authority.prepare('203.0.113.100');
  return { authority, ...await sitesWith(authority.server.getPort('eth0')!) };
}

const chainOf = async (site: AsaSite): Promise<string[]> => (await type(site.fw, 'show running-config crypto')).split('\n').filter((line, at, all) => all.slice(0, at + 1).some((each) => each.startsWith('crypto ca certificate chain')) && (line.startsWith(' ') || line.startsWith('crypto ca certificate chain')));

describe('PKCS12 bundles', () => {
  it('reads the bundle of openssl, refuses another passphrase, and openssl reads the bundle of the ASA', async () => {
    const { authority, left } = await opensslLab();
    const bundle = await authority.bundle(await authority.issue('/CN=asa1.lab'));
    await type(left.fw, 'crypto ca trustpoint LAB', 'enrollment terminal', 'exit');
    expect(await type(left.fw, 'crypto ca import LAB pkcs12 another', ...bundle.trim().split('\n'), 'quit')).toBe('ERROR: Import PKCS12 operation failed');
    expect(await importBundle(left, 'LAB', bundle)).toBe('INFO: Import PKCS12 operation completed successfully');
    expect(await type(left.fw, 'show crypto ca certificates LAB')).toMatch(/cn=asa1\.lab[\s\S]*\nCA Certificate\n[\s\S]*cn=Lab CA/);
    expect(await type(left.fw, 'show crypto key mypubkey rsa')).toContain('Key name: LAB\n');
    const exported = await type(left.fw, 'crypto ca export LAB pkcs12 Another1');
    expect(exported).toMatch(/^Exported pkcs12 follows:\n-----BEGIN PKCS12-----\n[\s\S]*\n-----END PKCS12-----$/);
    const body = exported.split('\n').slice(2, -1).join('\n');
    await type(authority.server, `cat > /tmp/back.b64 <<'EOF'\n${body}\nEOF`, 'openssl base64 -d -in /tmp/back.b64 -out /tmp/back.p12');
    expect(await type(authority.server, 'openssl pkcs12 -in /tmp/back.p12 -passin pass:Another1 -nokeys')).toContain('CN = asa1.lab');
    for (const line of ['crypto ca export NONE pkcs12 Another1', 'crypto ca import NONE pkcs12 Another1']) expect(await type(left.fw, line), line).toMatch(REFUSED);
  });

  it('opens a tunnel with imported identities', async () => {
    const { authority, left, right } = await opensslLab();
    await importBundle(left, 'LAB', await authority.bundle(await authority.issue('/CN=asa1.lab')));
    await importBundle(right, 'LAB', await authority.bundle(await authority.issue('/CN=asa2.lab')));
    left.run(...withCertificates(2, '203.0.113.2'));
    right.run(...withCertificates(2, '203.0.113.1'));
    expect(await reaches(left.host, '10.2.2.10')).toBe(true);
  });
});

describe('certificate chain', () => {
  it('is written in the running configuration and read back by another ASA', async () => {
    const { left } = await certificateLab();
    await enrolled(left, 'asa1.lab');
    const chain = await chainOf(left);
    expect(chain[0]).toBe('crypto ca certificate chain LAB');
    expect(chain[1]).toMatch(/^ certificate [\dA-Fa-f]+$/);
    expect(chain[2]).toMatch(/^ {4}(?:[\dA-F]{8} ){7}[\dA-F]{8}$/);
    expect(chain.filter((line) => line === '  quit')).toHaveLength(2);
    const other = await asaSite('ASA9', LEFT);
    await configuring(other.fw);
    await type(other.fw, 'crypto ca trustpoint LAB', 'enrollment terminal', 'exit', ...chain, 'exit');
    expect(await chainOf(other)).toEqual(chain);
    expect(await type(other.fw, 'show crypto ca certificates LAB')).toBe(await type(left.fw, 'show crypto ca certificates LAB'));
    const serial = chain[1].trim().split(' ')[1];
    expect(await type(other.fw, 'crypto ca certificate chain LAB', 'certificate 1234', ...chain.slice(2, chain.indexOf('  quit') + 1))).toMatch(REFUSED);
    await type(other.fw, 'crypto ca certificate chain LAB', `no certificate ${serial}`, 'exit');
    expect(await chainOf(other)).toHaveLength(chain.length - chain.indexOf('  quit') - 0);
  });

  it.each([1, 2] as const)('lets a peer that knows only the root accept the identity of a subordinate CA (IKEv%i)', async (version) => {
    const { left, right } = await twoSites();
    const now = Math.floor(left.fw.getSystemClockMs());
    const validity = { notBefore: now - 1000, notAfter: now + 86_400_000 };
    const root = CertificateAuthority.generate('CN=ROOT', { now });
    const branch = root.issueSubordinateCA({ subject: 'CN=BRANCH', ...validity });
    const give = async (site: AsaSite, authority: CertificateAuthority, subject: string): Promise<void> => {
      const { cert, privateKey } = authority.issueCertificate({ subject, ...validity });
      expect(await importBundle(site, 'LAB', bytesToBase64(identityPkcs12('x', cert, privateKey, authority.rootCertificate, PASSPHRASE)).match(/.{1,64}/g)!.join('\n'))).toContain('successfully');
    };
    await give(left, branch, 'CN=asa1.lab');
    await give(right, root, 'CN=asa2.lab');
    await type(left.fw, 'crypto ca trustpoint ROOT', 'enrollment terminal', 'exit');
    left.fw.pki().hold(left.fw.pki().pkiTrustpoints.get('ROOT')!, { caCert: root.rootCertificate });
    left.run(...withCertificates(version, '203.0.113.2'));
    right.run(...withCertificates(version, '203.0.113.1'));
    expect(await reaches(left.host, '10.2.2.10')).toBe(false);
    left.run('tunnel-group 203.0.113.2 ipsec-attributes', 'chain', 'exit');
    expect(await type(left.fw, 'show running-config tunnel-group')).toContain('\n chain\n');
    expect(await reaches(left.host, '10.2.2.10')).toBe(true);
    await type(right.fw, 'crypto ca trustpoint LAB', 'no accept-subordinates', 'exit');
    forgetTunnels(left, right);
    expect(await reaches(left.host, '10.2.2.10')).toBe(false);
  });

  it('is sent by the crypto map entry that asks for it', async () => {
    const { left } = await certificateLab();
    await enrolled(left, 'asa1.lab');
    left.run(...withCertificates(1, '203.0.113.2'), 'crypto map CMAP 10 set trustpoint LAB chain');
    expect(left.run('show running-config crypto map')).toContain('crypto map CMAP 10 set trustpoint LAB chain\n');
    expect(left.fw.getIpsecEngine().getCryptoMap('CMAP')!.staticEntries.get(10)!.versionCertAuth![1]!.localChain).toHaveLength(1);
  });
});

describe('key pairs', () => {
  it('certifies an EdDSA key and authenticates a tunnel with it', async () => {
    const { left, right } = await certificateLab();
    for (const [site, name] of [[left, 'asa1.lab'], [right, 'asa2.lab']] as const) {
      expect(await type(site.fw, 'crypto key generate eddsa label ED noconfirm')).toContain('INFO: The name for the keys will be: ED');
      await type(site.fw, 'crypto ca trustpoint LAB', 'enrollment url http://203.0.113.100', `subject-name CN=${name}`, 'keypair ED', 'exit', 'crypto ca authenticate LAB nointeractive');
      expect(await type(site.fw, 'crypto ca enroll LAB noconfirm')).toContain('The certificate has been granted by CA!');
    }
    expect(await type(left.fw, 'show crypto ca certificates LAB')).toContain('Public Key Type: EdDSA');
    left.run(...withCertificates(2, '203.0.113.2'));
    right.run(...withCertificates(2, '203.0.113.1'));
    expect(await reaches(left.host, '10.2.2.10')).toBe(true);
  });

  it('shows to SSH clients the default pairs, in the documented order, or the one that is asked for', async () => {
    const { left } = await certificateLab();
    await type(left.fw, 'ssh 10.1.1.0 255.255.255.0 inside');
    const shown = async (kind: string): Promise<string> => (await left.host.executeCommand(`ssh-keyscan -t ${kind} 10.1.1.1`)).split('\n').filter((line) => !line.startsWith('#')).join('').trim().split(' ').slice(1).join(' ');
    const before = await shown('rsa');
    expect(before).toMatch(/^ssh-rsa /);
    expect(await shown('ed25519')).toBe('');
    await type(left.fw, 'crypto key generate rsa noconfirm', 'crypto key generate eddsa noconfirm', 'crypto key generate ecdsa elliptic-curve 256 noconfirm');
    const pair = await shown('rsa');
    expect(pair).not.toBe(before);
    expect(await shown('ed25519')).toMatch(/^ssh-ed25519 /);
    expect(await shown('ecdsa')).toMatch(/^ecdsa-sha2-nistp256 /);
    await type(left.fw, 'ssh key-exchange hostkey rsa');
    expect(await type(left.fw, 'show running-config ssh')).toContain('ssh key-exchange hostkey rsa');
    expect([await shown('ed25519'), await shown('rsa')]).toEqual(['', pair]);
    await type(left.fw, 'no ssh key-exchange hostkey rsa', 'crypto key zeroize eddsa noconfirm');
    expect(await shown('ed25519')).toBe('');
    expect(await type(left.fw, 'ssh key-exchange hostkey dsa')).toMatch(REFUSED);
  });
});

describe('authentication methods of a tunnel group', () => {
  it('witness: both versions of a group with pre-shared keys', async () => {
    const { left, right } = await twoSites();
    left.run(...IKEV1('203.0.113.2'));
    right.run(...IKEV1('203.0.113.1'));
    expect(await reaches(left.host, '10.2.2.10')).toBe(true);
  });

  it('keeps the certificate of one version away from the pre-shared key of the other', async () => {
    const { left, right } = await certificateLab();
    await enrolled(left, 'asa1.lab');
    await enrolled(right, 'asa2.lab');
    for (const [site, peer] of [[left, '203.0.113.2'], [right, '203.0.113.1']] as const) site.run(...withCertificates(2, peer), ...IKEV1(peer).filter((line) => !line.includes(' type ')));
    expect(await reaches(left.host, '10.2.2.10')).toBe(true);
    expect(left.run('show crypto ikev2 sa detail')).toContain('Auth sign: RSA, Auth verify: RSA');
    for (const site of [left, right]) site.run('no crypto ikev2 enable outside');
    forgetTunnels(left, right);
    expect(await reaches(left.host, '10.2.2.10')).toBe(true);
    expect(left.run('show crypto ikev1 sa detail')).toMatch(/MM_Active .* preshrd/);
  });

  it('lets each side prove itself its own way in IKEv2, with a hexadecimal key', async () => {
    const { left, right } = await certificateLab();
    await enrolled(left, 'asa1.lab');
    await enrolled(right, 'asa2.lab');
    const secret = '536563726574';
    left.run(...IKEV2('203.0.113.2').flatMap((line) => (line.startsWith('ikev2 local') ? ['ikev2 local-authentication certificate LAB'] : line.startsWith('ikev2 remote') ? [`ikev2 remote-authentication pre-shared-key hex ${secret}`] : [line])));
    right.run(...IKEV2('203.0.113.1').flatMap((line) => (line.startsWith('ikev2 local') ? ['ikev2 local-authentication pre-shared-key Secret'] : line.startsWith('ikev2 remote') ? ['ikev2 remote-authentication certificate'] : [line])));
    expect(await type(left.fw, 'more system:running-config')).toContain(` ikev2 remote-authentication pre-shared-key hex ${secret}`);
    expect(await type(left.fw, 'show running-config tunnel-group')).toContain(' ikev2 remote-authentication pre-shared-key hex *****');
    expect(await reaches(left.host, '10.2.2.10')).toBe(true);
    right.run('tunnel-group 203.0.113.1 ipsec-attributes', 'no ikev2 remote-authentication certificate', 'ikev2 remote-authentication pre-shared-key Secret', 'exit');
    forgetTunnels(left, right);
    expect(await reaches(left.host, '10.2.2.10')).toBe(false);
    expect(await type(left.fw, 'tunnel-group 203.0.113.2 ipsec-attributes', 'ikev2 local-authentication pre-shared-key hex 123')).toMatch(REFUSED);
  });
});

