/*
 * A Cisco trustpoint enrolled by hand under a subordinate CA, the CRL published over HTTP by a Linux
 * web server whose name only the DNS knows.
 *
 * Authority: Cisco IOS Security Command Reference (official_docs/cisco/ios-security): A to C p. 836-837
 * ("Do you accept this certificate? [yes/no]"), p. 852 (`crypto pki crl request`), p. 405
 * (`chain-validation stop` is the default: the path stops at the first trusted certificate).
 *
 * Every case falls on the tree before the fix except the witness: authenticate never asked, the CA of the
 * trustpoint was itself looked up in a list nobody had, the name of the distribution point was only read
 * in the host table, and `crypto pki crl request` refused a terminal trustpoint.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { restoreProductionDefaults } from '../../support/productionDefaults';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { getSecurityConfig } from '@/network/devices/shells/cisco/CiscoSecurityCommands';
import { paste } from './_helpers/manualPki';

const CA = `mkdir -p /root/ca /var/www/pki && cd /root/ca
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout r.key -out r.crt -days 300 -subj /CN=Racine 2> /dev/null
openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout e.key -subj /CN=Emettrice 2> /dev/null | openssl x509 -req -CA r.crt -CAkey r.key -days 200 -extfile <(echo basicConstraints=critical,CA:TRUE) -out e.crt 2> /dev/null
touch index.txt; echo 01 > crlnumber
printf '[ca]\\ndefault_ca=c\\n[c]\\ndatabase=index.txt\\ncrlnumber=crlnumber\\ncertificate=e.crt\\nprivate_key=e.key\\ndefault_md=sha256\\ndefault_crl_days=7\\n' > ca.cnf
openssl ca -config ca.cnf -gencrl 2> /dev/null | openssl crl -outform DER -out /var/www/pki/e.crl
printf 'server { listen 80; root /var/www/pki; }\\n' > /etc/nginx/sites-enabled/default
chmod 755 /var/www /var/www/pki; chmod 644 /var/www/pki/e.crl; systemctl restart nginx`;

async function typed(router: CiscoRouter, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await router.executeCommand(line);
  return last;
}

async function lab() {
  const server = new LinuxServer('linux-server', 'PKI');
  const dns = new CiscoRouter('DNS');
  const router = new CiscoRouter('R');
  new Cable('a').connect(server.getPort('eth0')!, dns.getPort('GigabitEthernet0/0')!);
  new Cable('b').connect(dns.getPort('GigabitEthernet0/1')!, router.getPort('GigabitEthernet0/0')!);
  const shell = (line: string): Promise<string> => server.executeCommand(`sudo bash -c ${JSON.stringify(line).replace(/\$/g, '\\$')}`);
  await server.executeCommand('sudo ip addr add 10.1.0.10/24 dev eth0');
  await server.executeCommand('sudo ip route add default via 10.1.0.1');
  await typed(dns, 'enable', 'configure terminal', 'ip dns server', 'ip host pki.test.example 10.1.0.10',
    'interface GigabitEthernet0/0', 'ip address 10.1.0.1 255.255.255.0', 'no shutdown', 'exit',
    'interface GigabitEthernet0/1', 'ip address 10.2.0.1 255.255.255.0', 'no shutdown', 'end');
  await typed(router, 'enable', 'configure terminal', 'ip name-server 10.2.0.1', 'ip route 10.1.0.0 255.255.255.0 10.2.0.1',
    'interface GigabitEthernet0/0', 'ip address 10.2.0.2 255.255.255.0', 'no shutdown', 'exit',
    'crypto pki trustpoint TP', 'enrollment terminal', 'subject-name CN=r', 'revocation-check crl', 'exit');
  const script = CA.split('\n');
  await server.executeCommand('sudo apt-get install -y nginx');
  for (const line of script) await server.executeCommandInSession(line, session(server));
  const read = (path: string): Promise<string> => server.executeCommandInSession(`cat ${path}`, session(server));
  return { server, router, shell, read };
}

const sessions = new WeakMap<LinuxServer, ReturnType<LinuxServer['openShellSession']>>();
function session(server: LinuxServer): ReturnType<LinuxServer['openShellSession']> {
  const open = sessions.get(server) ?? server.openShellSession({ user: 'root' });
  sessions.set(server, open);
  return open;
}

async function enrolled() {
  const built = await lab();
  await paste(built.router, 'crypto pki authenticate TP', await built.read('/root/ca/e.crt'));
  const request = /-----BEGIN CERTIFICATE REQUEST-----[\s\S]*?-----END CERTIFICATE REQUEST-----/.exec(await built.router.executeCommand('crypto pki enroll TP'))![0];
  const root = session(built.server);
  await built.server.executeCommandInSession(`cat > r.csr <<'FIN'\n${request}\nFIN`, root);
  await built.server.executeCommandInSession("openssl x509 -req -in r.csr -CA e.crt -CAkey e.key -days 30 -extfile <(echo crlDistributionPoints=URI:http://pki.test.example/e.crl) -out r2.crt", root);
  const imported = await paste(built.router, 'crypto pki import TP certificate', await built.read('/root/ca/r2.crt'));
  return { ...built, imported, trustpoint: getSecurityConfig(built.router).pkiTrustpoints.get('TP')! };
}

describe('an IOS trustpoint and the published revocation list', () => {
  beforeEach(() => { restoreProductionDefaults(); });

  it('witness: the pasted certificate of the subordinate CA enrolls the router', async () => {
    const { imported } = await enrolled();
    expect(imported).toContain('successfully imported');
  });

  it('asks before trusting the CA, and trusts nothing when the answer is no', async () => {
    const { router, read } = await lab();
    const answer = await paste(router, 'crypto pki authenticate TP', await read('/root/ca/e.crt'), 'no');
    expect(answer).toContain('Fingerprint SHA1:');
    expect(answer).not.toContain('accepted');
    expect(getSecurityConfig(router).pkiTrustpoints.get('TP')!.caCert).toBeUndefined();
  });

  it('downloads the list from the distribution point, by a name only the DNS knows', async () => {
    const { router, server, trustpoint } = await enrolled();
    await typed(router, 'crypto pki crl request TP');
    expect(trustpoint.crlOrigin).toBe('http://pki.test.example/e.crl');
    expect(await server.executeCommandInSession('grep -c "GET /e.crl" /var/log/nginx/access.log', session(server))).toMatch(/^[1-9]/);
    await typed(router, 'end');
    expect(await typed(router, 'show crypto pki crls')).toContain('http://pki.test.example/e.crl');
  });

  it('replaces a list that is still fresh when asked to', async () => {
    const { router, server, trustpoint } = await enrolled();
    await typed(router, 'crypto pki crl request TP');
    const before = trustpoint.crl;
    await server.executeCommandInSession('openssl ca -config ca.cnf -gencrl 2> /dev/null | openssl crl -outform DER -out /var/www/pki/e.crl', session(server));
    expect(await typed(router, 'crypto pki crl request TP')).toBe('');
    expect(trustpoint.crl).toBeDefined();
    expect(trustpoint.crl).not.toBe(before);
  });
});
