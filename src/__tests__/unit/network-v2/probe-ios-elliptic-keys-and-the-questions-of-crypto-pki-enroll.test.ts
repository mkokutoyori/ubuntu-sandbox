/*
 * Elliptic curve key pairs of IOS and the questions of `crypto pki enroll`.
 *
 * Authority: Cisco IOS Security Command Reference (official_docs), pages of `crypto key generate ec keysize`, `crypto key export ec`,
 * `crypto key import ec`, `crypto key zeroize ec`, `eckeypair`, `password (ca-trustpoint)`, `ip-address (ca-trustpoint)`, `subject-alt-name`
 * (the self-signed dialogue), and public console captures of enrollments by SCEP and by cut and paste.
 *
 * Measured before the change: no EC key pair could be made, so `eckeypair` had nothing to bind; `crypto pki enroll` asked nothing; `serial-number`
 * and `ip-address` were stored, shown and never put in the request; `fqdn none` asked for a certificate named "none"; a certificate asked with
 * `rsakeypair` carried another key than the one `show crypto key mypubkey rsa` displays; `enrollment selfsigned` was accepted and enroll refused.
 *
 * Discriminated on mandeng before this change: all the cases fall but one, "witness", which proves that the lab itself is sound.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { CertificateAuthority } from '@/network/pki/CertificateAuthority';
import { certToPem, pemToCsr, publicKeyToPem } from '@/network/pki/pem';
import { verifyCertificateRequest } from '@/network/pki/CertificateSigningRequest';
import { publicKeyOf } from '@/network/pki/PkiKeyPair';
import { encodePublicKeySpki } from '@/network/pki/der/KeyDer';
import { bytesToHex } from '@/crypto/encoding';
import { simulationNowMs } from '@/network/core/SystemClock';
import { isInteractionPlanner } from '@/shell/interaction/CommandInteraction';
import { InteractionPlanRunner } from '@/shell/interaction/InteractionPlanRunner';
import { getSecurityConfig } from '@/network/devices/shells/cisco/CiscoSecurityCommands';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { restoreProductionDefaults } from '../../support/productionDefaults';
import { paste } from './_helpers/manualPki';

const REQUEST = /-----BEGIN CERTIFICATE REQUEST-----[\s\S]*?-----END CERTIFICATE REQUEST-----/;
const PHRASE = 'phrase de passe';

let router: CiscoRouter;
let authority: CertificateAuthority;

const type = async (...lines: string[]): Promise<string> => {
  let last = '';
  for (const line of lines) last = await router.executeCommand(line);
  return last;
};

async function dialogue(line: string, ...answers: string[]): Promise<string> {
  const shell = router.getShell() as unknown;
  const plan = isInteractionPlanner(shell) ? shell.interactionPlanFor(line, { mode: 'config', device: router }) : null;
  if (!plan) return 'NO-PLAN';
  const runner = new InteractionPlanRunner(plan, (command) => router.executeCommand(command));
  let progress = await runner.start();
  const screen = [...progress.lines];
  while (progress.pending !== undefined) {
    const answer = answers.shift();
    if (answer === undefined) throw new Error(`no answer left for "${progress.pending.promptText}"\n${screen.join('\n')}`);
    screen.push(`${progress.pending.promptText}${progress.pending.kind === 'password' ? '' : answer}`);
    progress = await runner.provide(answer);
    screen.push(...progress.lines);
  }
  expect(answers).toEqual([]);
  return screen.join('\n');
}

const requestIn = (screen: string) => pemToCsr(REQUEST.exec(screen)?.[0] ?? '');

async function trustpoint(...settings: string[]): Promise<void> {
  await type('crypto pki trustpoint TP', 'enrollment terminal', 'revocation-check none', ...settings, 'exit');
  await paste(router, 'crypto pki authenticate TP', certToPem(authority.rootCertificate));
}

beforeEach(async () => {
  restoreProductionDefaults();
  router = new CiscoRouter('R1');
  router.getPort('GigabitEthernet0/0')!.configureIP(new IPAddress('192.0.2.1'), new SubnetMask('255.255.255.0'));
  authority = CertificateAuthority.generate('CN=Racine', { now: simulationNowMs() });
  await type('enable', 'configure terminal', 'hostname R1', 'ip domain-name lab.example');
});

describe('EC key pairs', () => {
  it('witness: an RSA pair is made and shown', async () => {
    expect(await type('crypto key generate rsa label VPN modulus 1024')).toContain('The name for the keys will be: VPN');
    expect(await type('end', 'show crypto key mypubkey rsa')).toContain('Key name: VPN');
  });

  it.each([[256, 'Key type: EC KEYS\n', '30593013 06072A86 48CE3D02'], [384, 'Key type: EC KEYS      p384 curve\n', '30763010 06072A86 48CE3D02'],
    [521, 'Key type: EC KEYS      p521 curve\n', '30819B30 1006072A']])('a %i bit pair is shown with its curve and its real public key', async (size, title, start) => {
    expect(await type(`crypto key generate ec keysize ${size} label EC1`)).toBe('The name for the keys will be: EC1\n\n EC key pair created successfully');
    const shown = await type('end', 'show crypto key mypubkey ec');
    expect(shown).toContain('Key name: EC1');
    expect(shown).toContain(title);
    expect(shown).toContain(` Key Data:\n  ${start}`);
    const [key] = getSecurityConfig(router).ecKeys;
    expect(shown.split('Key Data:')[1].replace(/\s/g, '').toLowerCase()).toBe(bytesToHex(encodePublicKeySpki({ ...key.privateKey, material: publicOf(key.privateKey) })));
  });

  it('takes the name of the router by default, and refuses another size', async () => {
    expect(await type('crypto key generate ec keysize 256')).toContain('The name for the keys will be: R1.lab.example');
    expect(await type('crypto key generate ec keysize 192')).toContain('% Invalid input');
  });

  it('zeroize removes the named pair only, then all of them', async () => {
    await type('crypto key generate ec keysize 256 label A', 'crypto key generate ec keysize 256 label B', 'crypto key generate ec keysize 256 label C');
    await type('crypto key zeroize ec A');
    expect(getSecurityConfig(router).ecKeys.map((key) => key.label)).toEqual(['B', 'C']);
    await type('crypto key zeroize ec');
    expect(getSecurityConfig(router).ecKeys).toEqual([]);
  });

  it('exports to two files and imports under another name, no longer exportable', async () => {
    await type('crypto key generate ec keysize 256 exportable label D1');
    const saved = await dialogue(`crypto key export ec D1 pem url nvram: 3des ${PHRASE}`, '', '');
    expect(saved).toContain(['% Key name: D1', '   Usage: Signature Key', 'Exporting public key...', 'Destination filename [D1-sign.pub]? ',
      'Writing file to nvram:D1-sign.pub', 'Exporting private key...', 'Destination filename [D1-sign.prv]? ', 'Writing file to nvram:D1-sign.prv'].join('\n'));
    expect(await dialogue('crypto key import ec D2 url nvram:D1 mauvaise phrase', '', '')).toContain('wrong password phrase');
    expect(await dialogue(`crypto key import ec D2 url nvram:D1 ${PHRASE}`, '', '')).toMatch(/% Key pair import succeeded\.$/);
    const [first, second] = getSecurityConfig(router).ecKeys;
    expect(second).toMatchObject({ label: 'D2', exportable: false, privateKey: first.privateKey });
    expect(await type(`crypto key export ec D2 pem terminal 3des ${PHRASE}`)).toBe('% Key pair D2 is not exportable');
  });

  it('exports on the terminal and pastes back', async () => {
    await type('crypto key generate ec keysize 384 exportable label D1');
    const shown = await type(`crypto key export ec D1 pem terminal 3des ${PHRASE}`);
    const [publicPem, privatePem] = shown.match(/-----BEGIN [\s\S]*?-----END [A-Z ]+-----/g)!;
    expect(privatePem).toContain('DEK-Info: DES-EDE3-CBC');
    const screen = await dialogue(`crypto key import ec D3 exportable terminal ${PHRASE}`, ...publicPem.split('\n'), '', ...privatePem.split('\n'), 'quit');
    expect(screen).toContain('% Enter PEM-formatted encrypted private Signature key.\n% End with "quit" on a line by itself.');
    expect(screen).toMatch(/% Key pair import succeeded\.$/);
    expect(await type('crypto key export ec D3 pem terminal des court')).toContain('at least 8 characters');
  });

  it('survives the export of the lab', async () => {
    await type('crypto key generate ec keysize 256 label EC1', 'crypto pki trustpoint TP', 'eckeypair EC1', 'end');
    const before = await type('show crypto key mypubkey ec');
    const saved = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[router.id, router]]) as never, [], { moment: 'timePasses' }))) as TopologyExport;
    const { deviceInstances, warnings } = await importTopology(saved);
    expect(warnings).toEqual([]);
    router = [...deviceInstances.values()][0] as CiscoRouter;
    expect(await type('enable', 'show crypto key mypubkey ec')).toBe(before);
    expect(await type('show running-config')).toContain(' eckeypair EC1');
  });
});

describe('the questions of crypto pki enroll', () => {
  it('cut and paste: serial number, address, then the request, and the certificate shows them', async () => {
    await trustpoint('subject-name CN=R1,O=Combelune');
    const screen = await dialogue('crypto pki enroll TP', '', 'yes', 'yes', 'GigabitEthernet0/9', 'GigabitEthernet0/0', 'yes', 'no');
    const serial = /Processor board ID (\S+)/.exec(await type('end', 'show version'))![1];
    expect(screen).toContain(['% Start certificate enrollment .. ', '', '% The subject name in the certificate will include: CN=R1,O=Combelune',
      '% The subject name in the certificate will include: R1.lab.example', '% Include the router serial number in the subject name? [yes/no]: ',
      "% Please answer 'yes' or 'no'.", '% Include the router serial number in the subject name? [yes/no]: yes',
      `% The serial number in the certificate will be: ${serial}`, '% Include an IP address in the subject name? [no]: yes',
      'Enter Interface name or IP Address[]: GigabitEthernet0/9', '% Bad interface or address. Try again.',
      'Enter Interface name or IP Address[]: GigabitEthernet0/0', 'Display Certificate Request to terminal? [yes/no]: yes', 'Certificate Request follows:'].join('\n'));
    const request = requestIn(screen)!;
    expect(verifyCertificateRequest(request)).toBe(true);
    for (const part of ['CN=R1', 'O=Combelune', `serialNumber=${serial}`, 'unstructuredAddress=192.0.2.1', 'unstructuredName=R1.lab.example']) expect(request.subject).toContain(part);
    const issued = authority.signRequest(request, { notBefore: simulationNowMs(), notAfter: simulationNowMs() + 86_400_000 })!;
    await type('configure terminal');
    expect(await paste(router, 'crypto pki import TP certificate', certToPem(issued))).toContain('successfully imported');
    const shown = await type('end', 'show crypto pki certificates TP verbose');
    expect(shown).toContain(`    Name: R1.lab.example\n    IP Address: 192.0.2.1\n    Serial Number: ${serial}\n`);
    expect(shown).toMatch(/hostname=R1\.lab\.example/);
    expect(shown).toContain('    o=Combelune');
  });

  it('what the trustpoint already says is not asked', async () => {
    await trustpoint('subject-name CN=R1', 'fqdn none', 'serial-number none', 'ip-address none');
    const screen = await dialogue('crypto pki enroll TP', 'yes', 'no');
    expect(requestIn(screen)!.subject).toBe('CN=R1');
    expect(requestIn(screen)!.extensions?.subjectAltName).toBeUndefined();
  });

  it('serial-number, ip-address and password are written in the request and in the configuration', async () => {
    await trustpoint('subject-name CN=R1', 'serial-number', 'ip-address GigabitEthernet0/0', 'password revoque-moi');
    const request = requestIn(await type('crypto pki enroll TP'))!;
    expect(request.subject).toMatch(/serialNumber=\w+/);
    expect(request.subject).toContain('unstructuredAddress=192.0.2.1');
    expect(request.attributes).toEqual([{ type: 'challengePassword', value: 'revoque-moi' }]);
    const config = await type('end', 'show running-config');
    expect(config).toMatch(/\n serial-number\n/);
    expect(config).toContain('\n ip-address GigabitEthernet0/0\n');
    const line = /\n (password 7 \S+)/.exec(config)![1];
    await type('configure terminal', 'crypto pki trustpoint TP', 'no password', 'no serial-number', 'no ip-address');
    expect(getSecurityConfig(router).pkiTrustpoints.get('TP')).not.toHaveProperty('serialNumber');
    await type(line);
    expect(getSecurityConfig(router).pkiTrustpoints.get('TP')?.password).toBe('revoque-moi');
    expect(await type('ip-address Gibberish9')).toContain('% Invalid input');
  });

  it('eckeypair: the request carries the EC key and an ECDSA signature', async () => {
    await trustpoint('subject-name CN=R1', 'eckeypair EC1');
    expect(await type('crypto pki enroll TP')).toContain('EC key pair EC1 does not exist');
    await type('crypto key generate ec keysize 256 label EC1');
    const request = requestIn(await type('crypto pki enroll TP'))!;
    expect(request.signatureAlgorithm).toMatch(/ecdsa/i);
    expect(verifyCertificateRequest(request)).toBe(true);
    expect(request.publicKey.material).toBe(publicOf(getSecurityConfig(router).ecKeys[0].privateKey));
  });

  it('rsakeypair: the request carries the key that show crypto key mypubkey displays', async () => {
    await type('crypto key generate rsa label VPN modulus 1024');
    await trustpoint('subject-name CN=R1', 'rsakeypair VPN');
    const request = requestIn(await type('crypto pki enroll TP'))!;
    const modulus = /Key Data:\n([\s\S]*)/.exec(await type('end', 'show crypto key mypubkey rsa'))![1].replace(/\s/g, '').toLowerCase();
    expect(bytesToHex(encodePublicKeySpki(request.publicKey))).toBe(modulus);
    expect(publicKeyToPem(request.publicKey)).toContain('BEGIN PUBLIC KEY');
  });

  it('enrollment selfsigned makes the certificate', async () => {
    await type('crypto pki trustpoint SOI', 'enrollment selfsigned', 'subject-name CN=soi', 'exit');
    const screen = await dialogue('crypto pki enroll SOI', 'no', '', 'yes');
    expect(screen).toContain('Generate Self Signed Router Certificate? [yes/no]: yes\n\nRouter Self Signed Certificate successfully created');
    const shown = await type('end', 'show crypto pki certificates SOI');
    expect(shown).toContain('Router Self-Signed Certificate');
    expect(getSecurityConfig(router).pkiTrustpoints.get('SOI')?.localCert?.subject).toBe('CN=soi,unstructuredName=R1.lab.example');
  });
});

function publicOf(key: { readonly algorithm: string; readonly material: string }): string {
  return publicKeyOf(key as never).material;
}
