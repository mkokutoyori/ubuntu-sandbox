/**
 * FortiOS 7.6.7 CLI reference (official_docs/forti-cli-ref-767.txt): `config vpn certificate crl` with `http-url` and
 * `update-interval` ("Set to 0 to update only when it expires"), `execute vpn certificate crl import auto <name>`
 * ("Update CRL."), and `config crl-verification` under `config vpn certificate setting` (`expiry`, `leaf-crl-absence`,
 * `chain-crl-absence`, all `ignore` by default). `ocsp-status enable`: "OCSP is performed if CRL is not checked."
 *
 * Lab: a FortiGate cabled to a web server that publishes the DER list of an offline CA; the policy store that every
 * certificate tunnel of the FortiGate asks is read through the device.
 *
 * Measured with src stashed to HEAD: every case falls (checked on 00722939d). The table existed, was rendered and was never read: a revoked
 * peer was accepted, `execute vpn certificate crl` and `crl-verification` were unknown.
 * The last case was added with its own fix: `root` was refused although the unit prints it, so a saved lab could not be reopened.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { CertificateAuthority } from '@/network/pki/CertificateAuthority';
import { crlToPem } from '@/network/pki/pem';
import { resetCounters } from '@/network/core/types';

const DAY = 86_400_000;
const CRL_TABLE = ['config vpn certificate crl', 'edit "LIST"', 'set http-url "http://10.0.0.2/ca.crl"', 'next', 'end'];
const strict = (setting: string): string[] => ['config vpn certificate setting', 'config crl-verification', `set ${setting} revoke`, 'end', 'end'];

beforeEach(() => resetCounters());

async function lab() {
  const gateway = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const web = new LinuxServer('linux-server', 'WEB');
  new Cable('wan').connect(gateway.getPort('wan1')!, web.getPort('eth0')!);
  const type = async (lines: readonly string[]): Promise<string> => {
    const out: string[] = [];
    for (const line of lines) out.push(await gateway.executeCommand(line));
    return out.join('\n');
  };
  await type(['config system interface', 'edit "wan1"', 'set mode static', 'set ip 10.0.0.1 255.255.255.0', 'next', 'end']);
  for (const line of ['ip addr add 10.0.0.2/24 dev eth0', 'ip link set eth0 up', 'apt install -y nginx', 'systemctl start nginx']) await web.executeCommand(line);
  const now = (): number => gateway.getSystemClockMs();
  const authority = CertificateAuthority.generate('CN=OfflineCA', { now: now() });
  const { cert } = authority.issueCertificate({ subject: 'CN=10.0.0.9', notBefore: now(), notAfter: now() + 365 * DAY });
  const publish = async (validity = 7 * DAY): Promise<void> => {
    await web.executeCommand(`cat > /root/ca.pem <<'EOF'\n${crlToPem(authority.publishCRL(now(), validity)).trimEnd()}\nEOF`);
    await web.executeCommand('openssl crl -in /root/ca.pem -outform DER -out /var/www/html/ca.crl');
  };
  const verdict = () => gateway.crlVerdictFor(cert, authority.rootCertificate);
  return { type, publish, verdict, revoke: () => authority.revoke(cert.serialNumber, now()) };
}

describe('the revocation list of a FortiGate', () => {
  it('is downloaded from its http-url and accepts a certificate it does not name', async () => {
    const l = await lab();
    await l.publish();
    await l.type(CRL_TABLE);
    expect(l.verdict()).toEqual({ checked: true, refusal: null });
  });

  it('refuses a revoked certificate once the list has been updated', async () => {
    const l = await lab();
    await l.publish();
    await l.type(CRL_TABLE);
    l.verdict();
    l.revoke();
    await l.publish();
    expect(l.verdict().refusal).toBeNull();
    expect((await l.type(['execute vpn certificate crl import auto LIST'])).trim()).toBe('');
    expect(l.verdict().refusal).toBe('Certificate revoked');
  });

  it('lets a certificate through when no list can be read, unless leaf-crl-absence says revoke', async () => {
    const l = await lab();
    await l.type(CRL_TABLE);
    expect(l.verdict()).toEqual({ checked: false, refusal: null });
    await l.type(strict('leaf-crl-absence'));
    expect(l.verdict().refusal).toBe('CRL absent');
  });

  it('keeps an expired list by default and refuses with expiry revoke', async () => {
    const l = await lab();
    await l.publish(-1000);
    await l.type(CRL_TABLE);
    expect(l.verdict().refusal).toBeNull();
    await l.type(strict('expiry'));
    expect(l.verdict().refusal).toBe('CRL stale');
  });

  it('names a list that does not exist', async () => {
    const l = await lab();
    expect(await l.type(['execute vpn certificate crl import auto NOPE'])).toContain('CRL "NOPE" does not exist.');
  });

  it('takes back the update-vdom its own configuration prints, and refuses an unknown one', async () => {
    const l = await lab();
    const open = CRL_TABLE.slice(0, 2);
    expect(await l.type([...open, 'set update-vdom "root"', 'end'])).not.toContain('datasource');
    expect(await l.type([...open, 'set update-vdom "nope"', 'end'])).toContain('entry not found in datasource');
  });
});
