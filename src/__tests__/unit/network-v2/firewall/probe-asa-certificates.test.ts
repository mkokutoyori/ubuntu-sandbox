/*
 * Certificates of the ASA: key pairs, trustpoints, enrollment with an IOS certificate server over HTTP on real frames, by paste,
 * self-signed; tunnels authenticated by certificate in IKEv1 and IKEv2; revocation; saved topology.
 * Authority: ASA command reference (crypto key generate, crypto ca trustpoint, authenticate, enroll, import, export, crl request,
 * show crypto ca certificates, trustpoints, crl, ikev1 trust-point, ikev2 local/remote-authentication, crypto map set trustpoint).
 * On the previous sources every case falls but the witness (the pre-shared key tunnel of the same lab).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import type { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { AsaShell } from '@/network/devices/firewall/vendors/asa/AsaShell';
import type { Equipment } from '@/network/equipment/Equipment';
import { Cable } from '@/network/hardware/Cable';
import type { CommandInteractionPlan } from '@/shell/interaction/CommandInteraction';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { asaSite, IKEV1, IKEV2, LEFT, reaches, resetLab, RIGHT, type AsaSite } from '../../../support/asaTunnelLab';

beforeEach(resetLab);

const OUTSIDE = 'GigabitEthernet0/1';
const REFUSED = /ERROR: %/;

async function type(device: { executeCommand(line: string): Promise<string> }, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

async function lab() {
  const [left, right] = [await asaSite('ASA1', LEFT), await asaSite('ASA2', RIGHT)];
  const ca = new CiscoRouter('CA');
  const middle = new GenericSwitch('switch-generic', 'SW', 8).getPorts();
  [left.fw.getPort(OUTSIDE)!, right.fw.getPort(OUTSIDE)!, ca.getPort('GigabitEthernet0/0')!].forEach((port, at) => new Cable(`m${at}`).connect(port, middle[at]));
  await type(ca, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 203.0.113.100 255.255.255.0', 'no shutdown', 'exit', 'ip http server', 'crypto pki server CS', 'issuer-name CN=LAB-ROOT', 'grant auto', 'no shutdown', 'end');
  return { left, right, ca };
}

const TRUSTPOINT = (name: string): string[] => ['enable', 'configure terminal', `crypto key generate rsa label ${name}-key modulus 2048 noconfirm`, 'crypto ca trustpoint LAB', 'enrollment url http://203.0.113.100', `subject-name CN=${name}`, `keypair ${name}-key`, 'exit'];

async function enrolled(site: AsaSite, name: string): Promise<string> {
  return type(site.fw, ...TRUSTPOINT(name), 'crypto ca authenticate LAB nointeractive', 'crypto ca enroll LAB noconfirm');
}

const withCertificates = (version: 1 | 2, peer: string): string[] => (version === 1 ? IKEV1 : IKEV2)(peer).flatMap((line) => {
  if (line === 'authentication pre-share') return ['authentication rsa-sig'];
  if (line.startsWith('ikev1 pre-shared-key')) return ['ikev1 trust-point LAB'];
  if (line.startsWith('ikev2 local')) return ['ikev2 local-authentication certificate LAB'];
  if (line.startsWith('ikev2 remote')) return ['ikev2 remote-authentication certificate'];
  return [line];
});

async function answered(plan: CommandInteractionPlan | null, ...answers: string[]): Promise<string[]> {
  const said: string[] = [];
  const values = new Map<string, string>();
  const steps = plan!.steps;
  for (let at = 0; at < steps.length; at++) {
    const step = steps[at];
    if (step.kind === 'output') said.push(...step.lines);
    else if (step.kind === 'text') { said.push(step.prompt); values.set(step.storeAs, answers.shift()!); }
    else if (step.kind === 'collect') { values.set(step.storeAs, answers.shift()!); }
    else if (step.kind === 'run') await step.run({ values, output: (text: string) => { said.push(text); } } as never);
    else if (step.kind === 'branch') { const to = step.to(values); if (to !== null) at = steps.findIndex((each) => each.kind === 'label' && each.name === to); }
  }
  return said;
}

describe('trustpoints of the ASA', () => {
  it('enrolls with a certificate server over the wire', async () => {
    const { left } = await lab();
    const before = left.fw.getPort(OUTSIDE)!.getCounters().framesOut;
    const said = await enrolled(left, 'asa1.lab');
    expect(said).toContain('% Start certificate enrollment ..\n% The subject name in the certificate will be: CN=asa1.lab\n% The fully-qualified domain name in the certificate will be: ASA1');
    expect(said).toContain('The certificate has been granted by CA!');
    expect(left.fw.getPort(OUTSIDE)!.getCounters().framesOut - before).toBeGreaterThan(6);
    const shown = await type(left.fw, 'show crypto ca certificates LAB');
    expect(shown).toMatch(/^Certificate\n {2}Status: Available[\s\S]*cn=asa1\.lab[\s\S]*\n\nCA Certificate\n[\s\S]*cn=LAB-ROOT/);
    expect(await type(left.fw, 'show crypto ca trustpoints')).toMatch(/^Trustpoint LAB:\n {4}Subject Name:\n {8}CN=LAB-ROOT\n {4}Serial Number: .+\n {4}CA Certificate configured\.$/);
    expect(await type(left.fw, 'crypto ca export LAB identity-certificate')).toMatch(/^Exported LAB follows:\n-----BEGIN CERTIFICATE-----/);
  });

  it('asks before trusting, and refuses another fingerprint or a silent server', async () => {
    const { left } = await lab();
    await type(left.fw, ...TRUSTPOINT('asa1.lab'));
    const shell = new AsaShell(left.fw);
    shell.execute('enable');
    shell.execute('configure terminal');
    const said = await answered(shell.interactionPlanFor('crypto ca authenticate LAB'), 'no');
    expect(said.join('\n')).toMatch(/INFO: Certificate has the following attributes:\nFingerprint: {5}([\da-f]{8} ?){4}\nDo you accept this certificate\? \[yes\/no\]: $/);
    expect(await type(left.fw, 'show crypto ca trustpoints')).toContain('Not authenticated.');
    await type(left.fw, `crypto ca authenticate LAB fingerprint ${'0'.repeat(32)} nointeractive`);
    expect(await type(left.fw, 'show crypto ca trustpoints')).toContain('Not authenticated.');
    expect((await answered(shell.interactionPlanFor('crypto ca authenticate LAB'), 'yes')).join('\n')).toContain('Trustpoint CA certificate accepted.');
    expect((await answered(shell.interactionPlanFor('crypto ca enroll LAB'), 'yes')).join('\n')).toContain('The certificate has been granted by CA!');
    await type(left.fw, 'crypto ca trustpoint FAR', 'enrollment url http://203.0.113.77', 'exit');
    expect(await type(left.fw, 'crypto ca authenticate FAR nointeractive')).toBe('ERROR: receiving Certificate Authority certificate: status = FAIL, cert length = 0');
  });

  it('makes a self-signed certificate and a request to paste', async () => {
    const { left } = await lab();
    await type(left.fw, 'enable', 'configure terminal', 'crypto ca trustpoint SELF', 'enrollment self', 'subject-name CN=self.lab', 'exit', 'crypto ca enroll SELF noconfirm');
    expect(await type(left.fw, 'show crypto ca certificates SELF')).toMatch(/Issuer Name:\n[\s\S]*cn=self\.lab[\s\S]*Subject Name:\n[\s\S]*cn=self\.lab/);
    await enrolled(left, 'asa1.lab');
    const authority = left.fw.pki().pkiTrustpoints.get('LAB')!.caCert!;
    await type(left.fw, 'crypto ca trustpoint PASTE', 'enrollment terminal', 'subject-name CN=paste.lab', 'exit');
    left.fw.pki().pkiTrustpoints.get('PASTE')!.caCert = authority;
    expect(await type(left.fw, 'crypto ca enroll PASTE noconfirm')).toMatch(/Certificate Request follows:\n[\s\S]*---End - This line not part of the certificate request---/);
  });
});

describe('tunnels authenticated by certificate', () => {
  it('witness: the pre-shared key tunnel of the same lab', async () => {
    const { left, right } = await lab();
    left.run(...IKEV1('203.0.113.2'));
    right.run(...IKEV1('203.0.113.1'));
    expect(await reaches(left.host, '10.2.2.10')).toBe(true);
  });

  it.each([1, 2] as const)('opens in IKEv%i, and not with a stranger', async (version) => {
    const { left, right } = await lab();
    await enrolled(left, 'asa1.lab');
    await enrolled(right, 'asa2.lab');
    left.run(...withCertificates(version, '203.0.113.2'));
    right.run(...withCertificates(version, '203.0.113.1'));
    expect(await reaches(left.host, '10.2.2.10')).toBe(true);
    expect(left.run('show crypto ipsec sa')).toContain('current_peer: 203.0.113.2');
    await type(right.fw, 'crypto ca trustpoint LAB', 'enrollment self', 'exit', 'crypto ca enroll LAB noconfirm');
    left.run('clear crypto isakmp sa');
    right.run('clear crypto isakmp sa');
    left.run('clear crypto ipsec sa');
    right.run('clear crypto ipsec sa');
    expect(await reaches(left.host, '10.2.2.10')).toBe(false);
  });

  it('refuses a revoked peer once the list is asked for', async () => {
    const { left, right, ca } = await lab();
    await enrolled(left, 'asa1.lab');
    await enrolled(right, 'asa2.lab');
    left.run(...withCertificates(2, '203.0.113.2'));
    right.run(...withCertificates(2, '203.0.113.1'));
    await type(left.fw, 'crypto ca trustpoint LAB', 'revocation-check crl', 'exit', 'crypto ca crl request LAB');
    expect(await type(left.fw, 'show crypto ca crl trustpoint LAB')).toMatch(/^CRL Issuer Name:\n {4}CN=LAB-ROOT\n {4}LastUpdate: /);
    expect(await reaches(left.host, '10.2.2.10')).toBe(true);
    await type(ca, `crypto pki server CS revoke 0x${right.fw.pki().pkiTrustpoints.get('LAB')!.localCert!.serialNumber}`);
    await type(left.fw, 'crypto ca crl request LAB');
    for (const site of [left, right]) { site.run('clear crypto isakmp sa'); site.run('clear crypto ipsec sa'); }
    expect(await reaches(left.host, '10.2.2.10')).toBe(false);
  });
});

describe('certificate configuration', () => {
  it('renders, refuses, shows the keys and survives a reload and a saved topology', async () => {
    const { left } = await lab();
    await enrolled(left, 'asa1.lab');
    const section = async (fw: AsaFirewall) => (await type(fw, 'show running-config crypto')).split('\n').filter((line) => /trustpoint|enrollment|subject|keypair/.test(line));
    const expected = ['crypto ca trustpoint LAB', ' enrollment url http://203.0.113.100', ' subject-name CN=asa1.lab', ' keypair asa1.lab-key'];
    expect(await section(left.fw)).toEqual(expected);
    expect(await type(left.fw, 'show crypto key mypubkey rsa')).toMatch(/Key name: asa1\.lab-key\n[\s\S]*Modulus Size \(bits\): 2048/);
    for (const line of ['crypto key generate rsa modulus 1024', 'crypto ca enroll NONE noconfirm', 'crypto ca authenticate NONE nointeractive', 'no crypto ca trustpoint NONE', 'crypto map CMAP 10 set trustpoint NONE']) expect(await type(left.fw, line), line).toMatch(REFUSED);
    await type(left.fw, 'write memory', 'reload noconfirm');
    await type(left.fw, 'enable', 'configure terminal');
    expect(await section(left.fw)).toEqual(expected);
    expect(await type(left.fw, 'show crypto ca certificates LAB')).toContain('cn=asa1.lab');
    const topology = exportTopology('lab', new Map<string, Equipment>([[left.fw.getId(), left.fw]]), []);
    const serial = left.fw.pki().pkiTrustpoints.get('LAB')!.localCert!.serialNumber;
    resetLab();
    const back = await importTopology(JSON.parse(JSON.stringify(topology)));
    expect(back.warnings ?? []).toEqual([]);
    const reopened = [...back.deviceInstances.values()][0] as unknown as AsaFirewall;
    await type(reopened, 'enable', 'configure terminal');
    expect(await section(reopened)).toEqual(expected);
    expect(reopened.pki().pkiTrustpoints.get('LAB')!.localCert!.serialNumber).toBe(serial);
    await type(reopened, 'crypto key zeroize rsa noconfirm', 'no crypto ca trustpoint LAB noconfirm');
    expect(await type(reopened, 'show crypto key mypubkey rsa')).toBe('');
    expect(await section(reopened)).toEqual([]);
  });
});
