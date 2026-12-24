/**
 * FortiOS 7.6.7 CLI Reference `config user local` (two-factor disable|fortitoken|fortitoken-cloud|email|sms, fortitoken, email-to, sms-phone),
 * `config user fortitoken`, `config system email-server`. `email-to` was stored and never read, and `two-factor` was an unknown attribute: a
 * password alone opened the session. Now a user with two-factor is admitted only with a second proof: a TOTP (RFC 6238) of the assigned active
 * token, or the code the firewall mailed to `email-to` through the configured email server over a real SMTP exchange (single use). SMS has no
 * delivery channel here and a mail with no server cannot be sent: both refuse the login (fail closed). A path that has no way to ask for the
 * code (IPsec XAuth with the plain password) refuses a two-factor user too.
 *
 * Measured on the base: `set two-factor` and `config user fortitoken` are refused, so 6 of the 7 cases fall; the witness (a
 * user without two-factor) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { FortiShell } from '@/network/devices/firewall/vendors/fortios/FortiShell';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { SmtpServer } from '@/network/smtp/SmtpServer';
import { totp, base32Decode } from '@/crypto/mac';
import { simulationNowMs } from '@/network/core/SystemClock';
import { run, runOn } from './_fortiCertificateLab';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

const SEED = 'JBSWY3DPEHPK3PXP';
const CLIENT = '192.168.1.10';

async function lab(extra: string[] = []) {
  const fw = new FortiGate('firewall-fortinet', 'FGT1', 0, 0);
  const sh = new FortiShell(fw);
  const mail = new LinuxServer('linux-server', 'MAIL', 100, 0);
  new Cable('m').connect(fw.getPort('port2')!, mail.getPort('eth0')!);
  run(sh, 'config system interface', 'edit "port1"', 'set mode static', 'set ip 192.168.1.1 255.255.255.0', 'next',
    'edit "port2"', 'set mode static', 'set ip 203.0.113.1 255.255.255.0', 'next', 'end');
  await runOn(mail, ['ip link set eth0 up', 'ip addr add 203.0.113.25/24 dev eth0', 'ip route add default via 203.0.113.1']);
  const received: string[] = [];
  new SmtpServer(mail.getTcpStack(), { hostname: 'mail.lab' }, 25, { onMessageAccepted: (m) => { received.push(m.rawMessage); } }).start();
  run(sh, 'config user fortitoken', 'edit "FTK0000000001"', `set seed "${SEED}"`, 'set status active', 'next', 'end', ...extra);
  return { fw, sh, received };
}

const user = (name: string, ...lines: string[]) => ['config user local', `edit "${name}"`, 'set type password', 'set passwd "Secret2026!"', ...lines, 'next', 'end'];
const EMAIL_SERVER = ['config system email-server', 'set server "203.0.113.25"', 'set security none', 'set reply-to "fgt@lab"', 'end'];
const portal = (fw: FortiGate, name: string, token?: string) =>
  fw.getAuthPortal().authenticate(CLIENT, { username: name, password: 'Secret2026!', ...(token !== undefined ? { token } : {}) });

describe('two-factor on local users', () => {
  it('witness: a user without two-factor is admitted by the password', async () => {
    const { fw, sh } = await lab(user('plain'));
    expect((await portal(fw, 'plain')).ok).toBe(true);
    expect(sh.execute('show user local plain')).not.toContain('two-factor');
  });

  it('fortitoken: the password alone asks for a code, a wrong code is refused, the current TOTP admits', async () => {
    const { fw } = await lab(user('ft', 'set two-factor fortitoken', 'set fortitoken "FTK0000000001"'));
    expect(await portal(fw, 'ft')).toMatchObject({ ok: false, reason: 'token-required' });
    expect(await portal(fw, 'ft', '000000')).toMatchObject({ ok: false, reason: 'bad-token' });
    const code = totp(base32Decode(SEED), simulationNowMs());
    expect((await portal(fw, 'ft', code)).ok).toBe(true);
  });

  it('a locked token cannot admit', async () => {
    const { fw, sh } = await lab(user('ft', 'set two-factor fortitoken', 'set fortitoken "FTK0000000001"'));
    run(sh, 'config user fortitoken', 'edit "FTK0000000001"', 'set status lock', 'next', 'end');
    const code = totp(base32Decode(SEED), simulationNowMs());
    expect((await portal(fw, 'ft', code)).ok).toBe(false);
  });

  it('email: the code is mailed over SMTP to email-to, admits once, and cannot be replayed', async () => {
    const { fw, received } = await lab([...EMAIL_SERVER, ...user('em', 'set two-factor email', 'set email-to "em@lab.local"')]);
    expect(await portal(fw, 'em')).toMatchObject({ ok: false, reason: 'token-required' });
    expect(received).toHaveLength(1);
    const code = /authentication code is (\d{6})/.exec(received[0])?.[1] ?? '';
    expect(code).toMatch(/^\d{6}$/);
    expect(received[0]).toContain('To: em@lab.local');
    expect((await portal(fw, 'em', code)).ok).toBe(true);
    expect((await portal(fw, 'em', code)).ok).toBe(false);
  });

  it('email with no email server cannot be delivered: the login is refused', async () => {
    const { fw } = await lab(user('em', 'set two-factor email', 'set email-to "em@lab.local"'));
    expect(await portal(fw, 'em')).toMatchObject({ ok: false, reason: 'no-second-factor-channel' });
  });

  it('sms has no delivery channel: the login is refused', async () => {
    const { fw } = await lab(user('sm', 'set two-factor sms', 'set sms-phone "+237600000000"'));
    expect(await portal(fw, 'sm')).toMatchObject({ ok: false, reason: 'no-second-factor-channel' });
  });

  it('the password-only check used by XAuth refuses a two-factor user', async () => {
    const { fw } = await lab(user('ft', 'set two-factor fortitoken', 'set fortitoken "FTK0000000001"'));
    expect(fw.getUserDirectory().authenticateLocal('ft', 'Secret2026!')).toBe(false);
  });
});
