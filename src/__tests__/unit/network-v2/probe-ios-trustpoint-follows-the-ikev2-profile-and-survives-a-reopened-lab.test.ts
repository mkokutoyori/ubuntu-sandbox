/**
 * Cisco IOS Security Command Reference (official_docs/cisco/ios-security): `pki trustpoint <name> [sign | verify]`
 * under `crypto ikev2 profile` names the trustpoint of the RSA signature method; without a keyword it serves both.
 * `revocation-check crl` downloads the list from the CRL distribution point of the peer certificate; RFC 5280
 * section 4.2.1.13 says an http URI points at a DER encoded list.
 *
 * Lab: PC1 - R1 - R2 - PC2, both routers enrolled by hand with an offline CA whose certificates name
 * http://10.9.0.2/ca.crl, a web server cabled to R1. R1 reads the list, R2 checks nothing.
 *
 * Measured with src stashed to HEAD: every case but the last falls. The profile refused `pki trustpoint`, `no
 * keyring` and `no authentication`; a router holding a certificate presented it to a peer whose profile asked for
 * a pre-shared key; the CRL was only ever read over SCEP, so `revocation-check crl` refused every peer; the
 * refusal was logged under an invented mnemonic; and certificate, private key and RSA key pair were gone once the
 * lab was saved and opened again. The last case passes either way: it is the witness that `revocation-check
 * none` brings the same tunnel up.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { LinuxServer } from '@/network/devices/LinuxServer';
import type { CiscoRouter } from '@/network/devices/CiscoRouter';
import type { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { Logger } from '@/network/core/Logger';
import { simulationNowMs } from '@/network/core/SystemClock';
import { installVirtualClock } from '@/__tests__/support/ntpTime';
import type { VirtualTimeScheduler } from '@/events/Scheduler';
import { CertificateAuthority } from '@/network/pki/CertificateAuthority';
import { certToPem, crlToPem, pemToCsr } from '@/network/pki/pem';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { buildLab, configureBase, seedPcs } from './_helpers/pkiIpsecLab';
import { paste } from './_helpers/manualPki';
import { run } from './_helpers/ezvpnClientLab';

vi.setConfig({ testTimeout: 60_000 });

const CDP = 'http://10.9.0.2/ca.crl';
const DAY = 86_400_000;
let clock: VirtualTimeScheduler;

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
  clock = installVirtualClock();
});

async function enroll(router: CiscoRouter, authority: CertificateAuthority, name: string, revocation: string): Promise<X509Certificate> {
  await run(router, ['ip domain-name lab.test', `crypto key generate rsa general-keys label ${name} modulus 2048`,
    'crypto pki trustpoint TP', 'enrollment terminal', `subject-name CN=${name}`, `rsakeypair ${name}`, `revocation-check ${revocation}`, 'exit']);
  await paste(router, 'crypto pki authenticate TP', certToPem(authority.rootCertificate));
  const [, , printed] = await run(router, ['crypto pki enroll TP']);
  const request = pemToCsr(/-----BEGIN CERTIFICATE REQUEST-----[\s\S]*?-----END CERTIFICATE REQUEST-----/.exec(printed)![0])!;
  const issued = authority.signRequest(request, { notBefore: simulationNowMs(), notAfter: simulationNowMs() + 365 * DAY, crlDistributionPoints: [CDP] })!;
  await paste(router, 'crypto pki import TP certificate', certToPem(issued));
  return issued;
}

const cryptoMap = (peer: string): string[] => ['crypto map CMAP 10 ipsec-isakmp', `set peer ${peer}`, 'set ikev2-profile PROF',
  'set transform-set TSET', 'match address VPN_ACL', 'exit', 'interface GigabitEthernet0/1', 'crypto map CMAP', 'exit'];

const signatureProfile = (peer: string): string[] => ['crypto ikev2 profile PROF', `match identity remote address ${peer} 255.255.255.255`,
  `identity local address ${peer === '10.0.12.2' ? '10.0.12.1' : '10.0.12.2'}`, 'authentication remote rsa-sig', 'authentication local rsa-sig', 'pki trustpoint TP', 'exit', ...cryptoMap(peer)];

const sharedKeyProfile = (peer: string): string[] => ['crypto ikev2 keyring KEYS', 'peer OTHER', `address ${peer}`, 'pre-shared-key Meule-Bise', 'exit', 'exit',
  'crypto ikev2 profile PROF', `match identity remote address ${peer} 255.255.255.255`,
  'authentication remote pre-share', 'authentication local pre-share', 'keyring local KEYS', 'exit', ...cryptoMap(peer)];

async function lab(profile: (peer: string) => string[], revocation = 'crl') {
  const l = await buildLab();
  await configureBase(l.r1, '10.0.12.1', '10.0.12.2', '192.168.1.1', '192.168.1.0', '192.168.2.0');
  await configureBase(l.r2, '10.0.12.2', '10.0.12.1', '192.168.2.1', '192.168.2.0', '192.168.1.0');
  await run(l.r1, ['interface GigabitEthernet0/2', 'ip address 10.9.0.1 255.255.255.252', 'no shutdown', 'exit']);
  const web = new LinuxServer('linux-server', 'WEB');
  new Cable('web').connect(web.getPort('eth0')!, l.r1.getPort('GigabitEthernet0/2')!);
  for (const line of ['ip addr add 10.9.0.2/30 dev eth0', 'ip link set eth0 up', 'apt install -y nginx', 'systemctl start nginx']) await web.executeCommand(line);
  const authority = CertificateAuthority.generate('CN=OfflineCA', { now: simulationNowMs() });
  await enroll(l.r1, authority, 'R1', revocation);
  const second = await enroll(l.r2, authority, 'R2', 'none');
  await run(l.r1, profile('10.0.12.2'));
  await run(l.r2, profile('10.0.12.1'));
  await seedPcs(l.pc1, l.pc2);
  const publish = async () => {
    await web.executeCommand(`cat > /root/ca.pem <<'EOF'\n${crlToPem(authority.publishCRL(simulationNowMs(), 7 * DAY)).trimEnd()}\nEOF`);
    await web.executeCommand('openssl crl -in /root/ca.pem -outform DER -out /var/www/html/ca.crl');
  };
  return { ...l, web, authority, second, publish };
}

const reaches = async (pc: LinuxPC): Promise<boolean> =>
  /[12] received/.test(await clock.advanceUntilSettled(pc.executeCommand('ping -c 2 192.168.2.10')));

async function exec(router: CiscoRouter, line: string): Promise<string> {
  await router.executeCommand('enable');
  return router.executeCommand(line);
}

describe('the trustpoint of an IKEv2 profile', () => {
  it('is named by the profile, rendered by the running configuration and taken back by `no`', async () => {
    const l = await lab(signatureProfile);
    expect(await exec(l.r1, 'show running-config')).toMatch(/crypto ikev2 profile PROF\n[\s\S]*? pki trustpoint TP\n/);
    await run(l.r1, ['crypto ikev2 profile PROF', 'no pki trustpoint TP', 'pki trustpoint TP sign', 'no authentication remote']);
    const text = await exec(l.r1, 'show running-config');
    expect(text).toContain(' pki trustpoint TP sign\n');
    expect(text).not.toContain('authentication remote');
  });

  it('does not lend its certificate to a profile that asks for a pre-shared key', async () => {
    const l = await lab(sharedKeyProfile);
    expect(await reaches(l.pc1)).toBe(true);
    expect(await exec(l.r1, 'show crypto ikev2 sa')).toContain('Auth sign: PSK, Auth verify: PSK');
  });

  it('downloads the revocation list from the distribution point of the peer certificate', async () => {
    const l = await lab(signatureProfile);
    await l.publish();
    expect(await reaches(l.pc1)).toBe(true);
    expect(await exec(l.r1, 'show crypto pki crls')).toContain(CDP);
  });

  it('refuses the peer when no list can be read, and says so in the words of IOS', async () => {
    const l = await lab(signatureProfile);
    expect(await reaches(l.pc1)).toBe(false);
    expect(await exec(l.r1, 'show logging')).toContain('%CRYPTO-5-IKMP_INVAL_CERT: Certificate received from 10.0.12.2 is bad: CA request failed!');
    await run(l.r1, ['crypto pki trustpoint TP', 'revocation-check none']);
    expect(await reaches(l.pc1)).toBe(true);
  });

  it('refuses a revoked peer once the new list has been read', async () => {
    const l = await lab(signatureProfile);
    l.authority.revoke(l.second.serialNumber, simulationNowMs());
    await l.publish();
    expect(await reaches(l.pc1)).toBe(false);
    expect(await exec(l.r1, 'show logging')).toMatch(/%PKI-3-CERTIFICATE_REVOKED: Certificate chain validation has failed\. The certificate \(SN: [0-9a-f]+\) is revoked/);
  });

  it('keeps its certificate and its keys when the lab is saved and opened again', async () => {
    const l = await lab(signatureProfile);
    await l.publish();
    const devices = new Map([l.r1, l.r2, l.pc1, l.pc2, l.web].map((device) => [device.getId(), device]));
    const reopened = await importTopology(JSON.parse(JSON.stringify(exportTopology('lab', devices, []))));
    const router = [...reopened.deviceInstances.values()].find((device) => device.getName() === 'R1') as CiscoRouter;
    expect(await exec(router, 'show crypto pki certificates')).toContain('Certificate Serial Number');
    expect(await exec(router, 'show crypto key mypubkey rsa')).toContain('Key name: R1');
  });

  it('witness: the same tunnel comes up when nothing is checked', async () => {
    const l = await lab((peer) => signatureProfile(peer).filter((line) => line !== 'pki trustpoint TP'), 'none');
    expect(await reaches(l.pc1)).toBe(true);
  });
});
