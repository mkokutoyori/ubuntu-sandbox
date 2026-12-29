/*
 * `match certificate LABEL [allow expired-certificate | skip revocation-check | skip authorization-check]` and the PKI integration with an AAA server
 * (`authorization list`, `authorization username subjectname FIELD`) in a trustpoint.
 *
 * Authority: Cisco IOS Security Command Reference (official_docs), pages `match certificate (ca-trustpoint)`, `authorization list (global)`,
 * `authorization username`; PKI Configuration Guide 15-mt, "Configuring Authorization and Revocation of Certificates in a PKI" (password "cisco" towards
 * RADIUS, service=pki towards TACACS+, AV pairs cert-application, cert-trustpoint, cert-serial, cert-serial-not, cert-lifetime-end, refusal when the
 * server is silent, %CRYPTO-5-IKMP_INVAL_CERT).
 *
 * Measured before the change: the three options, `authorization list` and `authorization username` were refused, a map without attributes aside; a peer
 * certificate was never submitted to AAA; `crypto pki server CS revoke` read a bare number as hexadecimal and refused the 0x prefix.
 *
 * Discriminated on the commit before the change: 16 of the 18 cases fall. The two others pass either way: "witness" proves that the lab
 * carries a tunnel and refuses one, and "is skipped for the certificates of the map" passed by accident, no request existing before.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { MACAddress, resetCounters } from '@/network/core/types';
import type { EthernetFrame, IPv4Packet } from '@/network/core/types';
import { Logger } from '@/network/core/Logger';
import type { CiscoRouter } from '@/network/devices/CiscoRouter';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import type { IkeCertAuthConfig } from '@/network/ipsec/IkeCertAuthConfig';
import { CISCO_VENDOR_ID } from '@/network/radius/dictionary';
import type { LinuxPC } from '@/network/devices/LinuxPC';
import { installVirtualClock } from '../../support/ntpTime';
import { pingOnSimulatedClock } from '../../support/fastPing';
import { buildCa, buildLab, configureBase, configureX509Profile, enrollTrustpoint, seedPcs } from './_helpers/pkiIpsecLab';

const YEARS = 3 * 365 * 24 * 3600 * 1000;
const AAA = '10.0.13.1';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.reset();
});

interface Lab { r1: CiscoRouter; r2: CiscoRouter; ca: CiscoRouter; pc1: LinuxPC }

const type = async (router: CiscoRouter, ...lines: string[]): Promise<string> => {
  let last = '';
  for (const line of ['end', 'configure terminal', ...lines]) last = await router.executeCommand(line);
  await router.executeCommand('end');
  return last;
};
const trustpoint = (l: Lab, ...lines: string[]): Promise<string> => type(l.r1, 'crypto pki trustpoint TP', ...lines);
const reached = async (l: Lab): Promise<boolean> => (await pingOnSimulatedClock(l.pc1, 'ping -c 3 -W 1 192.168.2.10')).includes('bytes from');

async function lab(revocation = 'none'): Promise<Lab> {
  const { r1, r2, pc1, pc2 } = await buildLab();
  await configureBase(r1, '10.0.12.1', '10.0.12.2', '192.168.1.1', '192.168.1.0', '192.168.2.0');
  await configureBase(r2, '10.0.12.2', '10.0.12.1', '192.168.2.1', '192.168.2.0', '192.168.1.0');
  const ca = await buildCa('CA', [
    { peer: r1, caIp: AAA, peerIp: '10.0.13.2', caPort: 'GigabitEthernet0/0' },
    { peer: r2, caIp: '10.0.23.1', peerIp: '10.0.23.2', caPort: 'GigabitEthernet0/1' },
  ]);
  await enrollTrustpoint(r1, `http://${AAA}:80`, 'CN=r1.lab,O=Site', revocation);
  await enrollTrustpoint(r2, 'http://10.0.23.1:80', 'CN=r2.lab,O=Filiale');
  await configureX509Profile(r1, '10.0.12.2');
  await configureX509Profile(r2, '10.0.12.1');
  await seedPcs(pc1, pc2);
  await type(r1, 'crypto pki certificate map FILIALE 10', 'subject-name co o=filiale', 'exit', 'crypto pki certificate map AUTRE 10', 'subject-name co o=autre');
  return { r1, r2, ca, pc1 };
}

const pair = (value: string) => ({ type: 'vendor-specific' as const, value: `pki:${value}`, vendor: { id: CISCO_VENDOR_ID, type: 1 } });

async function radius(l: Lab, pairs: string[] | null, username = 'r2.lab'): Promise<{ count: number }> {
  const server = l.ca.getRadiusServer();
  server.start();
  server.setSharedSecret('secret');
  server.authorizeClient('10.0.13.2');
  if (pairs !== null) server.addUser(username, 'cisco', pairs.map(pair));
  server.setEnabled(true);
  l.r1.getRadiusClient().start();
  await type(l.r1, 'aaa new-model', `radius-server host ${AAA} auth-port 1812 key secret`, 'radius-server timeout 1', 'radius-server retransmit 0',
    'aaa authorization network PKI group radius');
  await trustpoint(l, 'authorization list PKI', 'authorization username subjectname commonname');
  const asked = { count: 0 };
  l.ca.getPort('GigabitEthernet0/0')!.attachTap(({ direction, frame }: { direction: string; frame: EthernetFrame }) => {
    const udp = direction === 'in' ? (frame.payload as IPv4Packet | undefined)?.payload as { type?: string; destinationPort?: number } | undefined : undefined;
    if (udp?.type === 'udp' && udp.destinationPort === 1812) asked.count++;
  });
  return asked;
}

const serialOfR2 = async (l: Lab): Promise<string> =>
  (/Certificate Serial Number[^:]*: (\S+)/.exec(await l.r2.executeCommand('show crypto pki certificates')) ?? [])[1];

describe('allow expired-certificate', () => {
  const late = async (...lines: string[]): Promise<boolean> => {
    const l = await lab();
    l.r1._stepSystemClock(YEARS);
    if (lines.length > 0) await trustpoint(l, ...lines);
    const own = l.r1._getOrCreateIPSecEngine() as unknown as { ikeCertAuth: { verifyPeer(cert: unknown): { ok: boolean; reason?: string } } };
    const peer = l.r2._getOrCreateIPSecEngine() as unknown as { ikeCertAuth: { localCert: unknown } };
    return own.ikeCertAuth.verifyPeer(peer.ikeCertAuth.localCert).ok;
  };

  it('is needed for a certificate out of its dates, and only for the matching ones', async () => {
    expect(await late()).toBe(false);
    expect(await late('match certificate FILIALE allow expired-certificate')).toBe(true);
    expect(await late('match certificate AUTRE allow expired-certificate')).toBe(false);
  });
});

describe('skip revocation-check', () => {
  const revoked = async (...lines: string[]): Promise<boolean> => {
    const l = await lab('crl');
    await l.ca.executeCommand('enable');
    await l.ca.executeCommand(`crypto pki server CS revoke 0x${await serialOfR2(l)}`);
    await type(l.r1, 'crypto pki crl request TP');
    if (lines.length > 0) await trustpoint(l, ...lines);
    return reached(l);
  };

  it('leaves the list unread for the matching certificates only', async () => {
    expect(await revoked()).toBe(false);
    expect(await revoked('match certificate FILIALE skip revocation-check')).toBe(true);
    expect(await revoked('match certificate AUTRE skip revocation-check')).toBe(false);
  });
});

describe('crypto pki server revoke', () => {
  it('reads a bare number as decimal and 0x as hexadecimal', async () => {
    const l = await lab();
    await l.ca.executeCommand('enable');
    const serial = await serialOfR2(l);
    expect(await l.ca.executeCommand(`crypto pki server CS revoke ${serial}`)).toContain('was not issued by this server');
    expect(await l.ca.executeCommand(`crypto pki server CS revoke ${parseInt(serial, 16)}`)).toBe('');
    expect(await l.ca.executeCommand(`crypto pki server CS unrevoke 0x${serial}`)).not.toContain('was not issued');
  });
});

describe('a plain map', () => {
  it('witness: without a map the tunnel comes up; with one, only a matching certificate passes', async () => {
    const l = await lab();
    await trustpoint(l, 'match certificate AUTRE');
    expect(await reached(l)).toBe(false);
    await trustpoint(l, 'no match certificate AUTRE', 'match certificate FILIALE');
    expect(await reached(l)).toBe(true);
  });
});

describe('the authorization of the certificate by an AAA server', () => {
  const answered = async (pairs: string[] | null, ...lines: string[]): Promise<{ up: boolean; asked: number }> => {
    const l = await lab();
    const asked = await radius(l, pairs);
    if (lines.length > 0) await trustpoint(l, ...lines);
    return { up: await reached(l), asked: asked.count };
  };

  it('is asked on the wire and grants with cert-application=all', async () => {
    const { up, asked } = await answered(['cert-application=all']);
    expect(up).toBe(true);
    expect(asked).toBeGreaterThan(0);
  });

  it.each([
    ['the label none', ['cert-application=none']],
    ['no label at all', []],
    ['another trustpoint', ['cert-application=all', 'cert-trustpoint=AUTRE']],
    ['another serial number', ['cert-application=all', 'cert-trustpoint=TP', 'cert-serial=7777']],
    ['an unknown user', null],
  ] as const)('refuses on %s', async (_name, pairs) => {
    expect((await answered(pairs === null ? null : [...pairs])).up).toBe(false);
  });

  it.each([
    ['is extended to the date the server gives', '1:00 jan 1, 2035', true],
    ['is refused when that date is over', '1:00 jan 1, 2003', false],
    ['is refused when the date is not readable', 'tomorrow', false],
  ] as const)('an expired certificate %s', async (_name, end, accepted) => {
    const l = await lab();
    l.r1._stepSystemClock(YEARS);
    const serial = await serialOfR2(l);
    await radius(l, ['cert-application=all', 'cert-trustpoint=TP', `cert-serial=${serial}`, `cert-lifetime-end=${end}`]);
    const { ikeCertAuth: own } = l.r1._getOrCreateIPSecEngine() as unknown as { ikeCertAuth: IkeCertAuthConfig };
    const { ikeCertAuth: peer } = l.r2._getOrCreateIPSecEngine() as unknown as { ikeCertAuth: IkeCertAuthConfig };
    const verdict = await own.authorizePeer!(peer.localCert);
    expect(verdict.granted).toBe(accepted);
    expect(own.verifyPeer!(peer.localCert, verdict).ok).toBe(accepted);
  });

  it('refuses and says so when the server is silent', async () => {
    const clock = installVirtualClock();
    const l = await lab();
    const asked = await radius(l, ['cert-application=all']);
    l.ca.getRadiusServer().setEnabled(false);
    expect(await reached(l)).toBe(false);
    let journal = '';
    for (let second = 0; second < 4; second++) {
      await clock.advance(1000);
      journal = await l.r1.executeCommand('show logging');
    }
    expect(asked.count).toBe(1);
    expect(journal).toContain('%CRYPTO-5-IKMP_INVAL_CERT: Certificate received from 10.0.12.2 is bad: certificate invalid');
  });

  it('is skipped for the certificates of the map, without a frame', async () => {
    const { up, asked } = await answered(null, 'match certificate FILIALE skip authorization-check');
    expect(up).toBe(true);
    expect(asked).toBe(0);
  });

  it('applies on the responder too', async () => {
    const l = await lab();
    await radius(l, null);
    const fromPeer = async (): Promise<string> => { await l.r2.executeCommand('enable'); return l.r2.executeCommand('ping 192.168.1.1 source 192.168.2.1 repeat 2 timeout 1'); };
    expect(await fromPeer()).not.toContain('!');
    l.ca.getRadiusServer().addUser('r2.lab', 'cisco', [pair('cert-application=all'), pair('cert-trustpoint=TP')]);
    await fromPeer();
    expect(await fromPeer()).toContain('!');
  });

  it('works through TACACS+ with the pki service', async () => {
    const l = await lab();
    const server = l.ca.getTacacsServer();
    server.setEnabled(true);
    server.setSharedSecret('secret');
    server.addUser('r2.lab', 'sans-importance');
    await type(l.r1, 'aaa new-model', 'tacacs server TAC', `address ipv4 ${AAA}`, 'key secret', 'exit', 'aaa authorization network PKI group tacacs+');
    await trustpoint(l, 'authorization list PKI', 'authorization username subjectname commonname');
    expect(await reached(l)).toBe(false);
    server.permitService('r2.lab', 'pki', ['cert-application=all']);
    expect(await reached(l)).toBe(true);
  });
});

it('the running configuration keeps every line', async () => {
  const l = await lab();
  await trustpoint(l, 'authorization list PKI', 'authorization username subjectname organization', 'match certificate FILIALE allow expired-certificate',
    'match certificate FILIALE skip authorization-check', 'match certificate AUTRE');
  await trustpoint(l, 'no match certificate AUTRE');
  const config = await l.r1.executeCommand('show running-config | section trustpoint TP');
  expect(config).toContain([' authorization list PKI', ' authorization username subjectname organization',
    ' match certificate FILIALE allow expired-certificate', ' match certificate FILIALE skip authorization-check'].join('\n'));
  expect(config).not.toContain('AUTRE');
});
