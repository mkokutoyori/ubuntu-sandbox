/*
 * `openssl ca -config ca.cnf` : la section `[ ca ]`, puis la section designee par `default_ca`, donnent la cle, le certificat, l'index, la
 * serie, la politique, les extensions et les durees. MESURE avant correctif : « openssl: ca: -cert and -keyfile are required », `-config`
 * etait lu et ignore, et l'index vivait toujours dans /etc/ssl/CA.
 * Autorite : OpenSSL 3.0.2, apps/ca.c (ca_main, lookup_conf, do_body, do_revoke) et apps/lib/apps.c (load_index) ; « Database updated »
 * reste le texte deja mesure par openssl-ca-confirmation-probe.
 * Avant correctif (git stash), 8 cas tombent sur 9 ; passe dans les deux etats : le TEMOIN, `-cert`/`-keyfile` sur la ligne de commande.
 * `unique_subject` : index.txt.attr, ecrit a la premiere signature, l'emporte ensuite sur la configuration (load_index), comme sur le vrai.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { CA_COMMAND } from './_caConfiguration';

let server: LinuxServer;
const type = async (...lines: string[]): Promise<string> => {
  const said: string[] = [];
  for (const line of lines) said.push(await server.executeCommand(line));
  return said.join('\n');
};

const CONFIGURATION = (extra = '', organisation = 'match'): string => `cat > /root/pki/ca.cnf <<'EOF'
[ ca ]
default_ca = moulins

[ moulins ]
dir = /root/pki
certificate = $dir/ca.crt
private_key = $dir/ca.key
database = $dir/index.txt
serial = $dir/serial
crlnumber = $dir/crlnumber
new_certs_dir = $dir/emis
default_md = sha256
default_days = 825
default_crl_days = 7
policy = politique
x509_extensions = passerelle
${extra}

[ politique ]
countryName = optional
organizationName = ${organisation}
commonName = supplied

[ passerelle ]
basicConstraints = critical, CA:FALSE
extendedKeyUsage = serverAuth
crlDistributionPoints = URI:http://192.0.2.1/m.crl
EOF`;

const request = (name: string, subject: string, ...more: string[]): string[] => [
  `openssl genrsa -out /root/pki/${name}.key 1024`,
  `openssl req -new -key /root/pki/${name}.key -subj "${subject}" -out /root/pki/${name}.csr ${more.join(' ')}`,
];
const sign = (name: string): string => `openssl ca -config /root/pki/ca.cnf -batch -notext -in /root/pki/${name}.csr -out /root/pki/${name}.crt`;

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'AC');
  server.powerOn();
  await type('mkdir -p /root/pki/emis', 'touch /root/pki/index.txt', 'echo 1000 > /root/pki/serial', 'echo 0A > /root/pki/crlnumber',
    'openssl req -x509 -newkey rsa:1024 -nodes -keyout /root/pki/ca.key -out /root/pki/ca.crt -days 3650 -subj "/C=FR/O=Moulins/CN=Racine"',
    CONFIGURATION(), ...request('a', '/C=FR/ST=Bretagne/O=Moulins/CN=a.lab'));
});

describe('openssl ca reads its configuration', () => {
  it('WITNESS: -cert and -keyfile given on the command line are used', async () => {
    expect(await type(`${CA_COMMAND} -batch -cert /root/pki/ca.crt -keyfile /root/pki/ca.key -in /root/pki/a.csr -out /tmp/a.crt`)).toContain('Database updated');
  });

  it('signs with the key, the serial, the duration and the extensions it names', async () => {
    expect(await type(sign('a'))).toContain('Using configuration from /root/pki/ca.cnf');
    const text = await type('openssl x509 -in /root/pki/a.crt -noout -text');
    expect(text).toContain('Serial Number: 4096 (0x1000)');
    expect(text).toContain('URI:http://192.0.2.1/m.crl');
    expect(text).toContain('TLS Web Server Authentication');
    expect(await type('cat /root/pki/serial', 'ls /root/pki/emis')).toBe('1001\n1000.pem');
  });

  it('leaves out of the subject what the policy does not mention', async () => {
    await type(sign('a'));
    expect((await type('openssl x509 -in /root/pki/a.crt -noout -subject')).trim()).toBe('subject=C = FR, O = Moulins, CN = a.lab');
    expect(await type('cat /root/pki/index.txt')).toMatch(/^V\t\d{12}Z\t\t1000\tunknown\t\/C=FR\/O=Moulins\/CN=a\.lab$/);
  });

  it('refuses an organisation other than its own when the policy says match', async () => {
    await type(...request('b', '/O=Autre/CN=b.lab'));
    expect(await type(sign('b'))).toContain('The organizationName field is different between\nCA certificate (Moulins) and the request (Autre)');
    await type(...request('c', '/O=Moulins'));
    expect(await type(sign('c'))).toContain('The commonName field needed to be supplied and was missing');
  });

  it('refuses a second valid certificate for one subject, unless its attribute file says unique_subject = no', async () => {
    await type(sign('a'));
    expect(await type(sign('a'))).toContain('ERROR:There is already a certificate for /C=FR/O=Moulins/CN=a.lab');
    await type(CONFIGURATION('unique_subject = no'));
    expect(await type(sign('a'))).toContain('ERROR:There is already a certificate for');
    await type("echo 'unique_subject = no' > /root/pki/index.txt.attr");
    expect(await type(sign('a'))).toContain('Database updated');
  });

  it('copies the names of the request only when told to', async () => {
    await type(...request('d', '/O=Moulins/CN=d.lab', '-addext "subjectAltName = DNS:d.lab"'), sign('d'));
    expect(await type('openssl x509 -in /root/pki/d.crt -noout -text')).not.toContain('DNS:d.lab');
    await type("echo 'unique_subject = no' > /root/pki/index.txt.attr", CONFIGURATION('copy_extensions = copy'), sign('d'));
    expect(await type('openssl x509 -in /root/pki/d.crt -noout -text')).toContain('DNS:d.lab');
  });

  it('revokes in its own index and publishes a list valid for default_crl_days', async () => {
    await type(sign('a'));
    expect(await type('openssl ca -config /root/pki/ca.cnf -revoke /root/pki/a.crt')).toContain('Revoking Certificate 1000.');
    expect(await type('openssl ca -config /root/pki/ca.cnf -revoke /root/pki/a.crt')).toContain('ERROR:Already revoked, serial number 1000');
    await type('openssl ca -config /root/pki/ca.cnf -gencrl -out /root/pki/m.crl');
    const list = await type('openssl crl -in /root/pki/m.crl -noout -text');
    expect(list).toContain('Serial Number: 1000');
    const [, from, until] = /Last Update: (.*) GMT\n\s*Next Update: (.*) GMT/.exec(list)!;
    expect(Date.parse(`${until} UTC`) - Date.parse(`${from} UTC`)).toBe(7 * 86_400_000);
    expect(await type('cat /root/pki/crlnumber')).toBe('0B');
  });

  it('names the variable it does not find', async () => {
    await type("sed -i '/^private_key/d' /root/pki/ca.cnf");
    expect(await type(sign('a'))).toContain('variable lookup failed for moulins::private_key');
  });

  it('says that the index cannot be read', async () => {
    await type('rm /root/pki/index.txt');
    expect(await type(sign('a'))).toContain('Problem with index file: /root/pki/index.txt (could not load/parse file)');
  });
});
