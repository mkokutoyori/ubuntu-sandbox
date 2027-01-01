/*
 * Client certificates on the AnyConnect gateway of an ASA 9.16, with openconnect 8.20.
 *
 * Authorities. ASA command reference (authentication, authentication-certificate, certificate-group-map, pre-fill-username, username-from-certificate), syslog 717009,
 * 717022, 717037, 717038; openconnect v8.20 auth.c (client-cert-request, client-cert-fail) and gnutls.c (load_certificate, check_certificate_expiry).
 *
 * Before the change these commands were refused and the gateway never asked for a certificate: every case falls but the witness and the
 * refusals of what is not evaluated, which the parser refused already.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { pemToCertChain } from '@/network/pki/pem';
import { lab, pinOf, sh, startClock, type Lab } from '../../../support/anyConnectLab';

beforeEach(startClock);

const CERTIFICATES = [
  'openssl req -x509 -newkey rsa:2048 -nodes -keyout ca.key -out ca.pem -days 3650 -subj "/CN=Lab CA"',
  'openssl req -newkey rsa:2048 -nodes -keyout alice.key -out alice.csr -subj "/O=Bank/OU=Audit/CN=alice"',
  'openssl x509 -req -in alice.csr -CA ca.pem -CAkey ca.key -CAcreateserial -out alice.pem -days 30',
  'openssl pkcs12 -export -in alice.pem -inkey alice.key -out alice.p12 -passout pass:zip',
  'openssl rsa -aes256 -in alice.key -out locked.key -passout pass:zip',
  'openssl req -x509 -newkey rsa:2048 -nodes -keyout stranger.key -out stranger.pem -days 3650 -subj "/CN=alice"',
];

async function certified(...lines: string[]): Promise<Lab & { readonly pin: string }> {
  const network = await lab();
  const { pc, site } = network;
  for (const line of CERTIFICATES) await sh(pc, line);
  site.run('crypto ca trustpoint LAB', 'enrollment terminal', 'exit');
  site.fw.pki().hold(site.fw.pki().pkiTrustpoints.get('LAB')!, { caCert: pemToCertChain(await sh(pc, 'cat ca.pem'))[0] });
  const pin = await pinOf(pc);
  if (lines.length > 0) site.run(...lines);
  return { ...network, pin };
}

const REQUIRED = ['tunnel-group RA webvpn-attributes', 'authentication certificate', 'exit'];

const open = ({ pc, pin }: { readonly pc: Lab['pc']; readonly pin: string }, options: string, input = ''): Promise<string> => sh(pc, `${input === '' ? '' : `printf '${input}' | `}sudo openconnect -b --servercert ${pin} ${options} 203.0.113.1`);

describe('client certificates', () => {
  it('witness: a group that asks for a password ignores the certificate', async () => {
    const network = await certified();
    expect(await open(network, '-u alice --passwd-on-stdin -c alice.pem -k alice.key', 'Secret123\\n')).toContain('Configured as 10.9.9.10');
  });

  it('opens the session with the certificate alone, and says why it does not', async () => {
    const network = await certified(...REQUIRED);
    expect(await open(network, '--non-inter')).toMatch(/Server requested SSL client certificate; none was configured[\s\S]*Certificate Validation Failure\nFailed to complete authentication/);
    expect(await open(network, '--non-inter -c stranger.pem -k stranger.key')).toMatch(/Server requested SSL client certificate after one was provided[\s\S]*Certificate Validation Failure/);
    const said = await open(network, '-c alice.pem -k alice.key');
    expect(said).toContain("Using client certificate 'alice'");
    expect(said).toMatch(/Client certificate expires soon at: \w{3}, \d\d \w{3} \d{4} \d\d:\d\d:\d\d GMT/);
    expect(said).not.toContain('Password:');
    expect(said).toContain('Configured as 10.9.9.10');
    expect(network.site.run('show vpn-sessiondb detail anyconnect')).toMatch(/Username {5}: alice [\s\S]*Auth Mode {4}: Certificate/);
    const log = network.site.run('show logging');
    expect(log).toMatch(/%ASA-6-717022: Certificate was successfully validated\. serial number: [0-9a-f]+, subject name: O=Bank,OU=Audit,CN=alice\./);
    expect(log).toContain('%ASA-3-717009: Certificate validation failed. ');
  });

  it('reads a PKCS#12 file and an encrypted key', async () => {
    const network = await certified(...REQUIRED);
    expect(await open(network, '-c alice.p12', 'wrong\\nzip\\n')).toMatch(/Enter PKCS#12 pass phrase:\nFailed to decrypt PKCS#12 certificate file\nEnter PKCS#12 pass phrase:\n[\s\S]*Configured as/);
    await sh(network.pc, 'sudo pkill openconnect');
    expect(await open(network, '-c alice.pem -k locked.key -p zip')).toContain('Configured as');
    expect(await open(network, '--non-inter -c alice.pem -k locked.key -p zap')).toMatch(/Failed to decrypt PKCS#8 certificate file\nEnter PEM pass phrase:\*\*\*\n[\s\S]*Loading certificate failed\. Aborting\./);
    expect(await open(network, '--non-inter -c alice.pem -k stranger.key')).toContain('No SSL certificate found to match private key');
  });

  it('asks for both proofs, and takes the user name from the certificate', async () => {
    const network = await certified('tunnel-group RA webvpn-attributes', 'authentication certificate aaa', 'pre-fill-username client', 'exit');
    expect(network.site.run('show running-config tunnel-group')).toContain('tunnel-group RA webvpn-attributes\n authentication aaa certificate\n pre-fill-username client');
    const said = await open(network, '-c alice.p12 -p zip --passwd-on-stdin', 'Secret123\\n');
    expect(said).not.toContain('Username:');
    expect(said).toContain('Configured as 10.9.9.10');
    await sh(network.pc, 'sudo pkill openconnect');
    network.site.run('tunnel-group RA general-attributes', 'username-from-certificate OU', 'exit');
    expect(await open(network, '-c alice.p12 -p zip --passwd-on-stdin', 'Secret123\\n')).toMatch(/Login failed\.[\s\S]*fgets \(stdin\): Success/);
    expect(network.site.run('show logging')).toContain('User <Audit> IP <203.0.113.2> Authentication: rejected');
  });

  it('chooses the group with a certificate map', async () => {
    const network = await certified('tunnel-group RA webvpn-attributes', 'group-alias Staff disable', 'group-url https://203.0.113.1/staff disable', 'exit',
      'crypto ca certificate map CARDS 10', 'subject-name attr ou eq audit', 'exit', ...REQUIRED, 'webvpn', 'certificate-group-map CARDS 10 RA', 'exit');
    expect(network.site.run('show running-config webvpn')).toContain(' certificate-group-map CARDS 10 RA');
    expect(await open(network, '-c alice.pem -k alice.key')).toContain('Configured as 10.9.9.10');
    expect(network.site.run('show logging')).toContain('%ASA-7-717038: Tunnel group match found. Tunnel Group: RA, Peer certificate: serial number: ');
  });

  it('closes the connection on an interface that demands a certificate', async () => {
    const network = await certified('webvpn', 'authentication-certificate outside', 'exit');
    expect(await open(network, '--non-inter')).toMatch(/SSL connection failure: [\s\S]*Failed to open HTTPS connection to 203\.0\.113\.1/);
    expect(await open(network, '-u alice --passwd-on-stdin -c alice.pem -k alice.key', 'Secret123\\n')).toContain('Configured as 10.9.9.10');
  });

  it('refuses what it cannot evaluate', async () => {
    const { site } = await certified('tunnel-group RA general-attributes');
    for (const line of ['username-from-certificate UPN', 'username-from-certificate use-script', 'username-from-certificate OU CN']) expect(site.run(line), line).toMatch(/ERROR: %/);
    site.run('exit', 'tunnel-group RA webvpn-attributes');
    for (const line of ['authentication multiple-certificate', 'authentication saml', 'authentication aaa aaa']) expect(site.run(line), line).toMatch(/ERROR: %/);
    site.run('exit', 'webvpn');
    for (const line of ['certificate-group-map NONE 10 RA', 'authentication-certificate nowhere']) expect(site.run(line), line).toMatch(/ERROR: %/);
  });
});
