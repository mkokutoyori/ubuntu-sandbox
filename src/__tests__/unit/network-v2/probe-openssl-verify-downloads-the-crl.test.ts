/**
 * `openssl verify -crl_check -crl_download` (OpenSSL 3.0.2, apps/lib/apps.c crls_http_cb): the list named by the certificate is fetched over HTTP.
 *
 * Discriminated on d47860df0: 4 of 5 cases fall (the option answered "not implemented in this simulator"). The witness, the same chain
 * verified without -crl_check, passes either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { prepareAuthority } from './_caConfiguration';

let authority: LinuxServer;
let client: LinuxServer;
let cable: Cable;

async function machine(name: string, address: string): Promise<LinuxServer> {
  const server = new LinuxServer('linux-server', name);
  server.powerOn();
  server.configureInterface('eth0', new IPAddress(address), new SubnetMask('255.255.255.0'));
  return server;
}

const type = async (server: LinuxServer, ...lines: string[]): Promise<string> => {
  const said: string[] = [];
  for (const line of lines) said.push(await server.executeCommand(line));
  return said.join('\n');
};

async function certificate(name: string, location: string): Promise<void> {
  await type(authority, `printf 'crlDistributionPoints=URI:${location}\\n' > ${name}.ext`, `openssl req -new -key f.key -subj /CN=${name} -out ${name}.csr`,
    `openssl ca -config ca.cnf -batch -notext -cert ca.pem -keyfile ca.key -extfile ${name}.ext -in ${name}.csr -out ${name}.pem`);
}

async function copy(name: string): Promise<void> {
  await client.executeCommand(`cat > ${name} <<'EOF'\n${await authority.executeCommand(`cat ${name}`)}\nEOF`);
}

const verify = (name: string, options = '-crl_check -crl_download'): Promise<string> => client.executeCommand(`openssl verify -CAfile ca.pem ${options} ${name}.pem 2>&1`);

beforeEach(async () => {
  EquipmentRegistry.getInstance().clear();
  authority = await machine('AC', '10.0.0.1');
  client = await machine('POSTE', '10.0.0.2');
  cable = new Cable('c1');
  cable.connect(authority.getPorts()[0], client.getPorts()[0]);
  await type(authority, 'openssl req -x509 -newkey rsa:1024 -nodes -keyout ca.key -out ca.pem -subj /CN=Racine -days 300', 'openssl genrsa -out f.key 1024');
  await prepareAuthority(authority, '/root/ac');
  await certificate('bon', 'http://crl.banque.cm/ac.crl');
  await certificate('revoque', 'http://10.0.0.1/ac.crl');
  await certificate('perdu', 'http://10.0.0.1/rien.crl');
  await type(authority, 'openssl ca -config ca.cnf -cert ca.pem -keyfile ca.key -revoke revoque.pem', 'openssl ca -config ca.cnf -cert ca.pem -keyfile ca.key -gencrl -out ac.pem',
    'openssl crl -in ac.pem -outform DER -out /var/www/html/ac.crl', 'systemctl start nginx');
  await type(client, "echo '10.0.0.1 crl.banque.cm' >> /etc/hosts");
  for (const name of ['ca.pem', 'bon.pem', 'revoque.pem', 'perdu.pem']) await copy(name);
}, 30_000);

describe('openssl verify -crl_download', () => {
  it('WITNESS: the chain holds without a list', async () => {
    expect(await verify('bon', '')).toBe('bon.pem: OK');
  });

  it('fetches the list from the named server and accepts the certificate', async () => {
    expect(await verify('bon')).toBe('bon.pem: OK');
  });

  it('refuses the revoked one, and the exchange is on the wire', async () => {
    const before = client.getPorts()[0].getCounters().framesOut;
    expect(await verify('revoque')).toBe('CN = revoque\nerror 23 at 0 depth lookup: certificate revoked\nerror revoque.pem: verification failed');
    expect(client.getPorts()[0].getCounters().framesOut).toBeGreaterThan(before);
  });

  it('says that the server has no such file', async () => {
    const said = await verify('perdu');
    expect(said).toMatch(/^Unable to load CRL via CDP\n\w+:error:1E800069:HTTP routines:parse_http_line1:received error:\S+:code=404, reason=Not Found\n/);
    expect(said).toContain('error 3 at 0 depth lookup: unable to get certificate CRL');
  });

  it('says so when nothing answers', async () => {
    cable.disconnect();
    expect(await verify('revoque')).toMatch(/^Unable to load CRL via CDP\n.*connect error[\s\S]*error 3 at 0 depth lookup: unable to get certificate CRL/);
  });
});
