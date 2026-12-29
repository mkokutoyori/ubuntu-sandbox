/*
 * `key config-key password-encryption` and `password encryption aes`: the shared keys of an IOS device stored encrypted with AES (type 6).
 *
 * Authority: Security Command Reference (official_docs), pages `key config-key password-encryption`, `password encryption aes`, `password logging`,
 * `crypto isakmp key`, `pre-shared-key`, `key (config-radius-server)`; Cisco "Encrypted Preshared Key" guide (15-mt) and document 46420 for the prompts;
 * the cipher and its test vector come from CiscoDevNet/Type-6-Password-Encode (encode6.py); the 8 characters of the master key and the question asked
 * without the old key come from CiscoTestAutomation/genielibs (iosxe/aaa/configure.py), the deletion dialogue from genie (docs/lamp/features/dialog.rst).
 *
 * Measured before the change: the three commands were refused, `6 <cipher>` too, `key 7 <cipher>` was used as the literal shared secret, the mask of
 * `crypto isakmp key` was dropped, and `crypto keyring` and `crypto isakmp profile` were absent from the running-config, hence lost by an export.
 *
 * Discriminated on the commit before the change: every case falls but the two "witness" ones.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { decryptType6, encryptType6, encryptType7 } from '@/crypto';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { getSecurityConfig } from '@/network/devices/shells/cisco/CiscoSecurityCommands';
import { isInteractionPlanner } from '@/shell/interaction/CommandInteraction';
import { InteractionPlanRunner } from '@/shell/interaction/InteractionPlanRunner';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { pingOnSimulatedClock } from '../../support/fastPing';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const MASTER = 'maitresse1';
const SECRET = 'cleSite1';

type Ios = CiscoRouter | CiscoSwitch;

async function type(device: Ios, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

async function dialogue(device: Ios, line: string, ...answers: string[]): Promise<string> {
  const shell = device.getShell() as unknown;
  const plan = isInteractionPlanner(shell) ? shell.interactionPlanFor(line, { mode: 'config', device }) : null;
  if (!plan) return 'NO-PLAN';
  const runner = new InteractionPlanRunner(plan, (command) => device.executeCommand(command));
  let progress = await runner.start();
  const screen = [...progress.lines];
  while (progress.pending !== undefined) {
    const answer = answers.shift();
    if (answer === undefined) throw new Error(`no answer left for "${progress.pending.promptText}"`);
    screen.push(progress.pending.promptText);
    progress = await runner.provide(answer);
    screen.push(...progress.lines);
  }
  expect(answers).toEqual([]);
  return screen.join('\n');
}

const running = async (device: Ios): Promise<string> => type(device, 'end', 'show running-config');
const lineOf = (config: string, start: string): string => config.split('\n').find((line) => line.trim().startsWith(start))?.trim() ?? '';
const cipherIn = (line: string): string => / 6 (\S+)/.exec(line)?.[1] ?? '';

async function router(name = 'R1'): Promise<CiscoRouter> {
  const device = new CiscoRouter(name);
  await type(device, 'enable', 'configure terminal', `hostname ${name}`);
  return device;
}

beforeEach(() => restoreProductionDefaults());

describe('the cipher', () => {
  it('opens the password a router produced, and refuses another master key', () => {
    expect(decryptType6('fe_a`iJYE\\DZYJhDhTP[`MYaTgRH_MAAB', 'Cisco123')).toBe('Cisco123');
    expect(decryptType6('fe_a`iJYE\\DZYJhDhTP[`MYaTgRH_MAAB', 'Cisco124')).toBeNull();
    expect(decryptType6('pas du base 41', 'Cisco123')).toBeNull();
  });
});

describe('encrypting what is configured', () => {
  it('witness: a key is shown in clear', async () => {
    const r = await router();
    await type(r, `crypto isakmp key ${SECRET} address 10.0.0.2`);
    expect(lineOf(await running(r), 'crypto isakmp key')).toBe(`crypto isakmp key ${SECRET} address 10.0.0.2`);
  });

  it('encrypts the existing keys as soon as both commands are there', async () => {
    const r = await router();
    await type(r, `crypto isakmp key ${SECRET} address 10.0.0.2`, `key config-key password-encrypt ${MASTER}`, 'password encryption aes');
    const config = await running(r);
    expect(config).toMatch(/^password encryption aes$/m);
    expect(config).not.toContain(SECRET);
    expect(config).not.toContain(MASTER);
    expect(decryptType6(cipherIn(lineOf(config, 'crypto isakmp key')), MASTER)).toBe(SECRET);
  });

  it('encrypts keyrings, group keys, Easy VPN and AAA keys', async () => {
    const r = await router();
    await type(r, `key config-key password-encrypt ${MASTER}`, 'password encryption aes',
      'crypto keyring TROUSSEAU', 'pre-shared-key address 10.0.0.2 key un-secret', 'pre-shared-key hostname site.lab key deux-secret', 'exit',
      'crypto ikev2 keyring K2', 'peer SITE', 'address 10.0.0.3', 'pre-shared-key local trois-secret', 'pre-shared-key remote quatre-secret', 'exit', 'exit',
      'crypto isakmp client configuration group NOMADES', 'key cinq-secret', 'exit',
      'crypto ipsec client ezvpn EZ', 'group NOMADES key six-secret', 'exit',
      'radius server RAD', 'address ipv4 10.0.0.9', 'key sept-secret', 'exit', 'tacacs-server key huit-secret');
    const config = await running(r);
    expect(config).not.toMatch(/-secret/);
    const opened = config.split('\n').map((line) => cipherIn(line)).filter(Boolean).map((cipher) => decryptType6(cipher, MASTER)).sort();
    expect(opened).toEqual(['cinq', 'deux', 'huit', 'quatre', 'sept', 'six', 'trois', 'un'].map((word) => `${word}-secret`));
  });

  it('says that the master key is missing when the configuration is written', async () => {
    const r = await router();
    await type(r, `crypto isakmp key ${SECRET} address 10.0.0.2`, 'password encryption aes', 'end');
    const notice = "Can not encrypt password. Please configure a configuration-key with 'key config-key'";
    expect((await type(r, 'show running-config')).split('\n')[0]).toBe(notice);
    expect((await type(r, 'write memory')).split('\n')[0]).toBe(notice);
    expect(await type(r, 'show running-config')).toContain(`crypto isakmp key ${SECRET} address`);
  });

  it('never decrypts what has been encrypted', async () => {
    const r = await router();
    await type(r, `crypto isakmp key ${SECRET} address 10.0.0.2`, `key config-key password-encrypt ${MASTER}`, 'password encryption aes', 'no password encryption aes');
    const config = await running(r);
    expect(config).not.toMatch(/^password encryption aes$/m);
    expect(decryptType6(cipherIn(lineOf(config, 'crypto isakmp key')), MASTER)).toBe(SECRET);
  });

  it('accepts a foreign cipher with an alert, and refuses a master key under eight characters', async () => {
    const r = await router();
    const foreign = encryptType6(SECRET, 'autre-maitresse', new Uint8Array(8).fill(9));
    expect(await type(r, `crypto isakmp key 6 ${foreign} address 10.0.0.2`)).toBe(`${foreign} is incompatible with the configured master key.`);
    expect(lineOf(await running(r), 'crypto isakmp key')).toBe(`crypto isakmp key 6 ${foreign} address 10.0.0.2`);
    expect(await type(r, 'configure terminal', 'key config-key password-encrypt court')).toContain('% Invalid input');
    await type(r, 'key config-key password-encrypt autre-maitresse');
    expect(await type(r, `crypto isakmp key 6 ${foreign} address 10.0.0.2`)).toBe('');
  });

  it('works on a switch too', async () => {
    const sw = new CiscoSwitch('switch-cisco', 'SW1');
    await type(sw, 'enable', 'configure terminal', 'radius-server key cle-radius', `key config-key password-encrypt ${MASTER}`, 'password encryption aes');
    const config = await running(sw);
    expect(config).toMatch(/^password encryption aes$/m);
    expect(decryptType6(cipherIn(lineOf(config, 'radius-server key')), MASTER)).toBe('cle-radius');
  });
});

describe('the dialogues of the master key', () => {
  it('asks twice, again when the answers differ, and traces the change', async () => {
    const r = await router();
    await type(r, 'password logging', 'logging buffered', 'password encryption aes');
    expect(await dialogue(r, 'key config-key password-encrypt', MASTER, 'autre-chose', MASTER, MASTER)).toBe('New key: \nConfirm key: \nNew key: \nConfirm key: ');
    expect(await type(r, 'do show logging')).toContain('TYPE6_PASS: New Master key configured, encrypting the keys with the new master key');
  });

  it('re-encrypts with the new key when the old one is given', async () => {
    const r = await router();
    await type(r, 'password logging', `crypto isakmp key ${SECRET} address 10.0.0.2`, 'password encryption aes', `key config-key password-encrypt ${MASTER}`);
    expect(await dialogue(r, 'key config-key password-encrypt', MASTER, 'nouvelle-cle', 'nouvelle-cle')).toBe('Old key: \nNew key: \nConfirm key: ');
    expect(await type(r, 'do show logging')).toContain('TYPE6_PASS: Master key change heralded, re-encrypting the keys with the new master key');
    expect(decryptType6(cipherIn(lineOf(await running(r), 'crypto isakmp key')), 'nouvelle-cle')).toBe(SECRET);
  });

  it('leaves the ciphers as they are when the old key is not known', async () => {
    const r = await router();
    await type(r, `crypto isakmp key ${SECRET} address 10.0.0.2`, 'password encryption aes', `key config-key password-encrypt ${MASTER}`);
    const before = lineOf(await running(r), 'crypto isakmp key');
    await type(r, 'configure terminal');
    const question = 'Do you want to proceed without providing old key? [yes/no]: ';
    expect(await dialogue(r, 'key config-key password-encrypt nouvelle-cle', '', 'no')).toBe(`Old key: \n${question}`);
    expect(getSecurityConfig(r).secrets.holds(MASTER)).toBe(true);
    await dialogue(r, 'key config-key password-encrypt nouvelle-cle', '', 'yes');
    expect(getSecurityConfig(r).secrets.holds('nouvelle-cle')).toBe(true);
    expect(lineOf(await running(r), 'crypto isakmp key')).toBe(before);
  });

  it('warns before the deletion, which can be declined', async () => {
    const r = await router();
    await type(r, `key config-key password-encrypt ${MASTER}`);
    const warning = 'WARNING: All type 6 encrypted keys will become unusable\nContinue with master key deletion ? [yes/no]: ';
    expect(await dialogue(r, 'no key config-key password-encrypt', 'no')).toBe(warning);
    expect(getSecurityConfig(r).secrets.hasMasterKey).toBe(true);
    await dialogue(r, 'no key config-key password-encrypt', 'yes');
    expect(getSecurityConfig(r).secrets.hasMasterKey).toBe(false);
  });
});

describe('the encrypted keys at work', () => {
  const TUNNEL = ['crypto isakmp profile PROFIL', 'keyring TROUSSEAU', 'exit', 'crypto map CARTE 10 ipsec-isakmp'];

  async function site(name: string, wan: string, lan: string, peer: string, far: string): Promise<CiscoRouter> {
    const r = await router(name);
    await type(r, 'interface GigabitEthernet0/1', `ip address ${wan} 255.255.255.0`, 'no shutdown', 'exit',
      'interface GigabitEthernet0/0', `ip address ${lan}.1 255.255.255.0`, 'no shutdown', 'exit', `ip route ${far}.0 255.255.255.0 ${peer}`,
      'crypto isakmp policy 10', 'encryption aes', 'hash sha256', 'authentication pre-share', 'group 14', 'exit',
      'crypto ipsec transform-set TS esp-aes esp-sha256-hmac', 'exit', 'ip access-list extended VPN', `permit ip ${lan}.0 0.0.0.255 ${far}.0 0.0.0.255`, 'exit');
    return r;
  }

  async function lab(keysA: string[], keysB: string[]) {
    const [a, b] = [await site('A', '10.0.12.1', '192.168.1', '10.0.12.2', '192.168.2'), await site('B', '10.0.12.2', '192.168.2', '10.0.12.1', '192.168.1')];
    new Cable('wan').connect(a.getPort('GigabitEthernet0/1')!, b.getPort('GigabitEthernet0/1')!);
    const hosts: LinuxPC[] = [];
    for (const [r, lan] of [[a, '192.168.1'], [b, '192.168.2']] as const) {
      const pc = new LinuxPC('linux-pc', `PC-${lan}`);
      new Cable(lan).connect(pc.getPort('eth0')!, r.getPort('GigabitEthernet0/0')!);
      await pc.executeCommand(`sudo ip addr add ${lan}.10/24 dev eth0`);
      await pc.executeCommand(`sudo ip route add default via ${lan}.1`);
      hosts.push(pc);
    }
    for (const [r, keys, peer] of [[a, keysA, '10.0.12.2'], [b, keysB, '10.0.12.1']] as const) {
      const profile = keys.some((line) => line.startsWith('crypto keyring'));
      await type(r, ...keys, ...(profile ? TUNNEL : ['crypto map CARTE 10 ipsec-isakmp']), `set peer ${peer}`, 'set transform-set TS', 'match address VPN',
        ...(profile ? ['set isakmp-profile PROFIL'] : []), 'exit', 'interface GigabitEthernet0/1', 'crypto map CARTE', 'end');
    }
    return { a, b, ping: () => pingOnSimulatedClock(hosts[0], 'ping -c 3 192.168.2.10') };
  }

  const ENCRYPTED = [`key config-key password-encrypt ${MASTER}`, 'password encryption aes'];
  const clearKey = [`crypto isakmp key ${SECRET} address 10.0.12.1`];

  it('witness: two clear keys bring the tunnel up', async () => {
    const { ping } = await lab([`crypto isakmp key ${SECRET} address 10.0.12.2`], clearKey);
    expect(await ping()).toMatch(/[1-3] received/);
  });

  it('a type 6 key speaks to a clear one, as long as the master key exists', async () => {
    const { a, ping } = await lab([`crypto isakmp key ${SECRET} address 10.0.12.2`, ...ENCRYPTED], clearKey);
    expect(lineOf(await running(a), 'crypto isakmp key')).toMatch(/^crypto isakmp key 6 /);
    expect(await ping()).toMatch(/[1-3] received/);
    await type(a, 'configure terminal', 'no key config-key password-encrypt', 'end', 'clear crypto sa', 'clear crypto isakmp');
    expect(await ping()).toContain(' 0 received');
  });

  it('a keyring holds a key for a whole network, and its mask decides', async () => {
    const keyring = (network: string) => ['crypto keyring TROUSSEAU', `pre-shared-key address ${network} 255.255.255.0 key ${SECRET}`, 'exit'];
    const near = await lab(keyring('10.0.12.0'), clearKey);
    expect(await near.ping()).toMatch(/[1-3] received/);
    const far = await lab(keyring('10.0.13.0'), clearKey);
    expect(await far.ping()).toContain(' 0 received');
  });

  it('an exported topology keeps the master key, the keyring and the profile', async () => {
    const { a } = await lab(['crypto keyring TROUSSEAU', `pre-shared-key address 10.0.12.2 key ${SECRET}`, 'exit', ...ENCRYPTED], clearKey);
    const before = await running(a);
    const saved = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[a.id, a]]) as never, [], { moment: 'timePasses' }))) as TopologyExport;
    const reopened = await importTopology(saved);
    const copy = [...reopened.deviceInstances.values()][0] as CiscoRouter;
    await type(copy, 'enable');
    const after = await type(copy, 'show running-config');
    for (const start of ['password encryption aes', 'crypto keyring', 'pre-shared-key', 'crypto isakmp profile', 'keyring TROUSSEAU', 'set isakmp-profile']) {
      expect(lineOf(after, start)).toBe(lineOf(before, start));
      expect(lineOf(after, start)).not.toBe('');
    }
    expect(getSecurityConfig(copy).secrets.holds(MASTER)).toBe(true);
  });
});

describe('the keys of the AAA servers', () => {
  it('opens a hidden key instead of sending it as it is, and hides the clear ones on request', async () => {
    const r = await router();
    const hidden = encryptType7('cle-tacacs', 3);
    await type(r, 'tacacs server TAC', 'address ipv4 10.0.0.9', `key 7 ${hidden}`, 'exit', `radius-server host 10.0.0.8 auth-port 1812 key 7 ${hidden}`, 'tacacs-server key en-clair');
    const security = getSecurityConfig(r);
    expect(security.serverSecret(security.tacacsServers.get('TAC')!, security.tacacsDefaults)).toBe('cle-tacacs');
    expect(security.serverSecret(security.radiusServers.get('10.0.0.8')!, security.radiusDefaults)).toBe('cle-tacacs');
    await type(r, 'service password-encryption');
    const config = await running(r);
    expect(config).toContain(` key 7 ${hidden}`);
    expect(lineOf(config, 'tacacs-server key')).toMatch(/^tacacs-server key 7 [0-9A-F]+$/);
    expect(security.serverSecret({}, security.tacacsDefaults)).toBe('en-clair');
  });
});
