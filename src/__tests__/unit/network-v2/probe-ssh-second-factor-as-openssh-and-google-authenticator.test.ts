/*
 * ssh with a key and a one-time code: AuthenticationMethods, keyboard-interactive through PAM, pam_google_authenticator, oathtool.
 *
 * Authority: OpenSSH 8.9p1 auth2.c (`auth2_setup_methods_lists()`, `auth2_update_methods_lists()`, partial success not counted as a
 * failure), auth-pam.c (`sshpam_query()`: one INFO_REQUEST per prompt), servconf.c (sAuthenticationMethods); google-authenticator
 * 20191231 src/pam_google_authenticator.c and src/google-authenticator.c; oath-toolkit 2.6.7 oathtool/oathtool.c; the test vectors of
 * RFC 4226 appendix D and RFC 6238 appendix B.
 *
 * Measured before the change: `AuthenticationMethods publickey,keyboard-interactive` was accepted and ignored, so the key alone still
 * opened the door; keyboard-interactive always asked "Password: " whatever /etc/pam.d/sshd said; google-authenticator and oathtool
 * did not exist, and a missing PAM module was passed over without a word.
 *
 * 15 cases, all but the WITNESS fall before the change (the first 11 measured on the base tree; the last 4 name modules it does not
 * have). The digests of the QR codes were computed with python-qrcode 8, same version, level M and mask. The WITNESS: the key alone opens the door.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { sha256Hex } from '@/crypto/hash';
import { qrCode } from '@/network/devices/linux/otp/QrCode';
import { runTutorial, type TutorialStep } from '@/labs/tutorial/engine';

let scheduler: VirtualTimeScheduler;
let server: LinuxServer;
let client: LinuxServer;

beforeEach(async () => {
  scheduler = new VirtualTimeScheduler();
  __setDefaultScheduler(scheduler);
  EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  client = new LinuxServer('linux-server', 'CLI', 0, 0);
  new Cable('c').connect(server.getPorts()[0], client.getPorts()[0]);
  await server.executeCommand('ip addr add 192.0.2.1/24 dev eth0');
  await client.executeCommand('ip addr add 192.0.2.2/24 dev eth0');
  await server.executeCommand('useradd -m -s /bin/bash camille; echo "camille:Oiseau-Bleu-7" | chpasswd; apt install -y libpam-google-authenticator');
  await client.executeCommand('apt install -y oathtool; mkdir -p /root/.ssh; ssh-keygen -q -t ed25519 -N "" -f /root/.ssh/id_ed25519');
  const key = (await client.executeCommand('cat /root/.ssh/id_ed25519.pub')).trim();
  await server.executeCommand(`mkdir -p /home/camille/.ssh; echo '${key}' > /home/camille/.ssh/authorized_keys; chmod 700 /home/camille/.ssh; chmod 600 /home/camille/.ssh/authorized_keys; chown -R camille:camille /home/camille/.ssh`);
});

const step = (id: string, input: string, typed?: string): TutorialStep => (
  { id, device: 'CLI', kind: 'shell', user: 'root', input, expects: [], ...(typed === undefined ? {} : { typed }) } as unknown as TutorialStep);

async function login(typed: string, options = ''): Promise<string> {
  const run = await runTutorial(new Map([['CLI', client], ['SRV', server]]), [step('login', `ssh -o StrictHostKeyChecking=no ${options} camille@192.0.2.1 id -un`, typed)]);
  return run.records.map((record) => record.output).join('\n');
}

async function enrol(): Promise<string> {
  const shown = await server.executeCommand('su - camille -c "google-authenticator -t -d -f -r 3 -R 30 -W -C -Q NONE"');
  return /secret key is: ([A-Z2-7]+)/.exec(shown)![1];
}

async function demandCode(methods = 'publickey,keyboard-interactive'): Promise<void> {
  await server.executeCommand("sed -i 's/^@include common-auth/#&/' /etc/pam.d/sshd; echo 'auth required pam_google_authenticator.so' >> /etc/pam.d/sshd");
  await server.executeCommand(`sed -i 's/^KbdInteractiveAuthentication no/KbdInteractiveAuthentication yes/' /etc/ssh/sshd_config; echo 'AuthenticationMethods ${methods}' >> /etc/ssh/sshd_config; systemctl restart ssh`);
}

const codeOf = async (secret: string): Promise<string> => (await client.executeCommand(`oathtool -b --totp ${secret}`)).trim();
const authLog = (): Promise<string> => server.executeCommand('cat /var/log/auth.log');

describe('a key, then a one-time code', () => {
  it('the key alone is not enough, the code opens the door', async () => {
    const secret = await enrol();
    await demandCode();
    const shown = await login(await codeOf(secret));
    expect(shown).toContain('(camille@192.0.2.1) Verification code:');
    expect(shown).toMatch(/^camille$/m);
    expect(await authLog()).toContain('sshd(pam_google_authenticator)');
  });

  it('a wrong code is refused and written to auth.log', async () => {
    await enrol();
    await demandCode();
    const shown = await login('000000\n000000\n000000');
    expect(shown).toContain('Permission denied (keyboard-interactive).');
    expect(shown).not.toMatch(/^camille$/m);
    expect(await authLog()).toContain('Invalid verification code for camille');
  });

  it('the same code does not open the door twice', async () => {
    const secret = await enrol();
    await demandCode();
    const code = await codeOf(secret);
    expect(await login(code)).toMatch(/^camille$/m);
    expect(await login(`${code}\n${code}\n${code}`)).not.toMatch(/^camille$/m);
    expect(await authLog()).toContain('Trying to reuse a previously used time-based code.');
  });

  it('an emergency code works once', async () => {
    await enrol();
    await demandCode();
    const scratch = (await server.executeCommand('tail -n 1 /home/camille/.google_authenticator')).trim();
    expect(await login(scratch)).toMatch(/^camille$/m);
    expect(await server.executeCommand('cat /home/camille/.google_authenticator')).not.toContain(scratch);
    expect((await server.executeCommand('stat -c "%a %U" /home/camille/.google_authenticator')).trim()).toBe('400 camille');
  });

  it('a password followed by a code when the stack asks for both', async () => {
    const secret = await enrol();
    await demandCode('keyboard-interactive');
    await server.executeCommand("sed -i 's/^#@include common-auth/@include common-auth/' /etc/pam.d/sshd");
    const shown = await login(`Oiseau-Bleu-7\n${await codeOf(secret)}`);
    expect(shown).toContain('(camille@192.0.2.1) Password:');
    expect(shown).toContain('(camille@192.0.2.1) Verification code:');
    expect(shown).toMatch(/^camille$/m);
  });

  it('a list naming a disabled method leaves no way in', async () => {
    await server.executeCommand("echo 'AuthenticationMethods publickey,keyboard-interactive' >> /etc/ssh/sshd_config; systemctl restart ssh");
    expect(await login('')).toContain('no authentication methods enabled');
    expect(await authLog()).toContain('Authentication methods list "publickey,keyboard-interactive" contains disabled method, skipping');
  });

  it('sshd -t and sshd -T know the directive', async () => {
    expect(await server.executeCommand('sshd -T')).toContain('authenticationmethods any');
    await server.executeCommand("echo 'AuthenticationMethods publickey,zorglub' >> /etc/ssh/sshd_config");
    expect(await server.executeCommand('sshd -t')).toMatch(/line \d+: invalid AuthenticationMethods method list\./);
  });

  it('without its package the module is faulty and nobody enters', async () => {
    await server.executeCommand('apt remove -y libpam-google-authenticator');
    await demandCode();
    expect(await login('123456\n123456\n123456')).not.toMatch(/^camille$/m);
    expect(await authLog()).toContain('PAM adding faulty module: pam_google_authenticator.so');
  });

  it('WITNESS: before any of this the key alone opens the door', async () => {
    expect(await login('')).toMatch(/^camille$/m);
  });
});

describe('oathtool 2.6.7', () => {
  it('answers the vectors of RFC 4226 and RFC 6238', async () => {
    const key = '3132333435363738393031323334353637383930';
    expect((await client.executeCommand(`oathtool -w 9 ${key}`)).trim().split('\n')).toEqual([
      '755224', '287082', '359152', '969429', '338314', '254676', '287922', '162583', '399871', '520489',
    ]);
    expect((await client.executeCommand(`oathtool --totp -d 8 -N '1970-01-01 00:00:59 UTC' ${key}`)).trim()).toBe('94287082');
    expect((await client.executeCommand(`oathtool --totp=sha256 -d 8 -N '2005-03-18 01:58:29 UTC' ${'3132333435363738393031323334353637383930313233343536373839303132'}`)).trim()).toBe('68084774');
  });

  it('validates, and refuses in its own words', async () => {
    expect((await client.executeCommand('oathtool -w 5 3132333435363738393031323334353637383930 969429')).trim()).toBe('3');
    expect((await client.executeCommand('oathtool -w 2 3132333435363738393031323334353637383930 000000')).trim()).toBe('oathtool: password "000000" not found in range 0 .. 2');
    expect((await client.executeCommand('oathtool -b zorglub1')).trim()).toBe('oathtool: base32 decoding failed: Base32 string is invalid');
  });
});

describe('google-authenticator on a terminal', () => {
  it('asks its questions and writes the file in the order of FILEFORMAT', async () => {
    const run = await runTutorial(new Map([['SRV', server]]), [{ ...step('enrol', 'google-authenticator', 'y\n-1\ny\ny\nn\ny'), device: 'SRV' }]);
    const shown = run.records[0].output;
    expect(shown).toContain('Do you want authentication tokens to be time-based (y/n) y');
    expect(shown).toContain('Enter code from app (-1 to skip): -1\nCode confirmation skipped');
    expect(shown).toContain('Do you want to enable rate-limiting? (y/n) y');
    const lines = (await server.executeCommand('cat /root/.google_authenticator')).trim().split('\n');
    expect(lines.slice(1, 4)).toEqual(['" RATE_LIMIT 3 30', '" DISALLOW_REUSE', '" TOTP_AUTH']);
    expect(lines).toHaveLength(9);
  });

  it.each([
    [1, 'e8ab680854e4019c4ac89bd0e19dfe1f7e967f3cafd048091b3e3ec474b6f431'],
    [100, '0e097f92c2d824ebff3cc9006338f31b4dc92ad7841fd7c9da4cb2f773c66171'],
    [285, 'f12bc1edb2f5a867b96719e605a6a1eefa2286b30e16ac1417763eb077f0ba88'],
  ])('draws the QR code of %i characters as python-qrcode does', (length, digest) => {
    const text = length === 1 ? 'a' : 'otpauth://totp/x?secret=ABC'.repeat(20).slice(0, length);
    const cells = qrCode(text)!.map((row) => row.map((dark) => (dark ? '1' : '0')).join(''));
    expect(sha256Hex(cells.join('\n'))).toBe(digest);
  });
});
