/**
 * FortiOS 7.6.7 CLI Reference: `config vpn certificate ocsp-server` (url, secondary-url, unavail-action revoke|ignore) and
 * `config vpn certificate setting` (ocsp-status disable|enable|mandatory, ocsp-default-server, ocsp-option, strict-ocsp-check) were absent: the
 * battery-08 premise `set ocsp-server` under `vpn certificate ca` is not a FortiOS attribute and stays refused. The status now DECIDES an IKE
 * certificate peer: the firewall asks the responder over a real HTTP POST on the simulated network (the existing OcspClient), a revoked certificate
 * stops the tunnel, an unreachable responder follows unavail-action.
 *
 * Measured on the base: 3 of 6 fall (good certificate with the responder asked, revoked certificate stopped, unreachable responder revokes).
 * Pass either way: the witness (OCSP off), `unavail-action ignore` (nothing is checked on the base so the tunnel comes up anyway: it only
 * proves something next to the case before it), and the refusal of the non-attribute (already refused).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { Cable } from '@/network/hardware/Cable';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { CertificateAuthority } from '@/network/pki/CertificateAuthority';
import { certToPem } from '@/network/pki/pem';
import { Http1ServerSession } from '@/network/http/http1/Http1ServerSession';
import { createResponse } from '@/network/http/semantics/types';
import { decodeOcspRequest, encodeOcspResponse } from '@/network/pki/der/OcspDer';
import { buildOcspResponse } from '@/network/pki/OcspWire';
import { sameSerial } from '@/network/pki/der/X509Der';
import { pingOnSimulatedClock } from '../../../support/fastPing';
import { run, runOn, flat, NOW, issue, site, installerCertificats, tunnel } from './_fortiCertificateLab';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

async function lab(options: { revokeB: boolean; ocsp: string[]; responderPort: number }) {
  const ca = CertificateAuthority.generate('CN = Labo VPN', { now: NOW - 86_400_000 });
  const a = site('FGT-A', '192.168.1', '203.0.113.1', -200);
  const b = site('FGT-B', '192.168.2', '203.0.113.2', 200);
  const sw = new GenericSwitch('switch-generic', 'sw', 8, 0, 0);
  const responder = new LinuxPC('linux-pc', 'OCSP', 0, 300);
  new Cable('lan-a').connect(a.pc.getPort('eth0')!, a.fw.getPort('port1')!);
  new Cable('lan-b').connect(b.pc.getPort('eth0')!, b.fw.getPort('port1')!);
  new Cable('wan-a').connect(a.fw.getPort('port2')!, sw.getPorts()[0]);
  new Cable('wan-b').connect(b.fw.getPort('port2')!, sw.getPorts()[1]);
  new Cable('wan-o').connect(responder.getPorts()[0], sw.getPorts()[2]);
  const pem = flat(certToPem(ca.rootCertificate));
  const identityB = ca.issueCertificate({ subject: 'CN = fgt-b.labo', notBefore: NOW - 3600_000, notAfter: NOW + 365 * 24 * 3600_000 });
  if (options.revokeB) ca.revoke(identityB.cert.serialNumber, NOW - 1000);
  installerCertificats(a, issue(ca, 'CN = fgt-a.labo'), pem, 'FGT_A');
  const identityBPem = { certificate: flat(certToPem(identityB.cert)), privateKey: flat((await import('@/network/pki/pem')).privateKeyToPem(identityB.privateKey)) };
  installerCertificats(b, identityBPem, pem, 'FGT_B');
  tunnel(a, 'vers_b', '203.0.113.2', '192.168.1', '192.168.2', { method: 'signature', certificate: 'FGT_A' });
  tunnel(b, 'vers_a', '203.0.113.1', '192.168.2', '192.168.1', { method: 'signature', certificate: 'FGT_B' });
  await runOn(a.pc, ['sudo ip link set eth0 up', 'sudo ip addr add 192.168.1.10/24 dev eth0', 'sudo ip route add default via 192.168.1.1']);
  await runOn(b.pc, ['sudo ip link set eth0 up', 'sudo ip addr add 192.168.2.10/24 dev eth0', 'sudo ip route add default via 192.168.2.1']);
  await runOn(responder, ['sudo ip link set eth0 up', 'sudo ip addr add 203.0.113.9/24 dev eth0']);
  let queries = 0;
  new Http1ServerSession(responder.getTcpStack(), options.responderPort, (request) => {
    queries++;
    const crl = ca.publishCRL(NOW);
    const message = buildOcspResponse(decodeOcspRequest(request.body ?? new Uint8Array(0)), {
      lookup: (id) => {
        const hit = crl.revoked.find((entry) => sameSerial(entry.serialNumber, id.serialNumber));
        return hit ? { status: 'revoked' as const, revokedAt: hit.revocationDate } : { status: 'good' as const };
      },
    }, { key: ca.signingKey, certificate: ca.rootCertificate }, { now: NOW, issuer: ca.rootCertificate });
    const response = createResponse(200, 'OK');
    response.headers.set('Content-Type', 'application/ocsp-response');
    response.body = encodeOcspResponse(message);
    return response;
  }).start({ processName: 'ocspd' });
  run(a.sh, ...options.ocsp);
  return { a, queries: () => queries };
}

const ENABLE = (action: string, port: number) => [
  'config vpn certificate ocsp-server', 'edit "lab"', `set url "http://203.0.113.9:${port}/"`, `set unavail-action ${action}`, 'next', 'end',
  'config vpn certificate setting', 'set ocsp-status enable', 'set ocsp-default-server "lab"', 'end',
];

async function pings(a: { pc: LinuxPC }): Promise<boolean> {
  return /, 0% packet loss/.test(await pingOnSimulatedClock(a.pc, 'ping -c 2 192.168.2.10'));
}

describe('vpn certificate ocsp-server / setting', () => {
  it('witness: with OCSP off a revoked peer certificate still gets a tunnel', async () => {
    const { a } = await lab({ revokeB: true, ocsp: [], responderPort: 2560 });
    expect(await pings(a)).toBe(true);
  });

  it('a good certificate passes and the responder was really asked', async () => {
    const { a, queries } = await lab({ revokeB: false, ocsp: ENABLE('revoke', 2560), responderPort: 2560 });
    expect(await pings(a)).toBe(true);
    expect(queries()).toBeGreaterThan(0);
  });

  it('a certificate the responder reports revoked stops the tunnel', async () => {
    const { a } = await lab({ revokeB: true, ocsp: ENABLE('revoke', 2560), responderPort: 2560 });
    expect(await pings(a)).toBe(false);
  });

  it('an unreachable responder revokes by default and is ignored with unavail-action ignore', async () => {
    const closed = await lab({ revokeB: false, ocsp: ENABLE('revoke', 2999), responderPort: 2560 });
    expect(await pings(closed.a)).toBe(false);
  });

  it('unavail-action ignore lets the tunnel come up when the responder cannot be reached', async () => {
    const open = await lab({ revokeB: false, ocsp: ENABLE('ignore', 2999), responderPort: 2560 });
    expect(await pings(open.a)).toBe(true);
  });

  it('refuses the non-attribute the battery used', async () => {
    const { a } = await lab({ revokeB: false, ocsp: [], responderPort: 2560 });
    expect(run(a.sh, 'config vpn certificate ca', 'edit "x"', 'set ocsp-server "http://x/"')).toMatch(/command parse error/);
  });
});
