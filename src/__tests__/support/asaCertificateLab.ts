import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { CA_COMMAND } from '../unit/network-v2/_caConfiguration';
import type { Port } from '@/network/hardware/Port';
import { asaSite, IKEV1, IKEV2, LEFT, RIGHT, type AsaSite } from './asaTunnelLab';

export const OUTSIDE = 'GigabitEthernet0/1';

export async function type(device: { executeCommand(line: string): Promise<string> }, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

export const configuring = (device: { executeCommand(line: string): Promise<string> }): Promise<string> => type(device, 'enable', 'configure terminal');

export async function sitesWith(third: Port): Promise<{ left: AsaSite; right: AsaSite }> {
  const [left, right] = [await asaSite('ASA1', LEFT), await asaSite('ASA2', RIGHT)];
  const middle = new GenericSwitch('switch-generic', 'SW', 8).getPorts();
  [left.fw.getPort(OUTSIDE)!, right.fw.getPort(OUTSIDE)!, third].forEach((port, at) => new Cable(`m${at}`).connect(port, middle[at]));
  for (const { fw } of [left, right]) await configuring(fw);
  return { left, right };
}

export async function certificateLab() {
  const ca = new CiscoRouter('CA');
  const sites = await sitesWith(ca.getPort('GigabitEthernet0/0')!);
  await type(ca, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 203.0.113.100 255.255.255.0', 'no shutdown', 'exit', 'ip http server', 'crypto pki server CS', 'issuer-name CN=LAB-ROOT', 'grant auto', 'no shutdown', 'end');
  return { ...sites, ca };
}

export const TRUSTPOINT = (name: string): string[] => ['enable', 'configure terminal', `crypto key generate rsa label ${name}-key modulus 2048 noconfirm`, 'crypto ca trustpoint LAB', 'enrollment url http://203.0.113.100', `subject-name CN=${name}`, `keypair ${name}-key`, 'exit'];

export async function enrolled(site: AsaSite, name: string): Promise<string> {
  return type(site.fw, ...TRUSTPOINT(name), 'crypto ca authenticate LAB nointeractive', 'crypto ca enroll LAB noconfirm');
}

export const withCertificates = (version: 1 | 2, peer: string): string[] => (version === 1 ? IKEV1 : IKEV2)(peer).flatMap((line) => {
  if (line === 'authentication pre-share') return ['authentication rsa-sig'];
  if (line.startsWith('ikev1 pre-shared-key')) return ['ikev1 trust-point LAB'];
  if (line.startsWith('ikev2 local')) return ['ikev2 local-authentication certificate LAB'];
  if (line.startsWith('ikev2 remote')) return ['ikev2 remote-authentication certificate'];
  return [line];
});

export function forgetTunnels(...sites: AsaSite[]): void {
  for (const site of sites) { site.run('clear crypto isakmp sa'); site.run('clear crypto ipsec sa'); }
}

const DIRECTORY = '/etc/ssl/CA';
export const PASSPHRASE = 'Wh0ist';

export class OpensslAuthority {
  readonly server = new LinuxServer('linux-server', 'PKI');
  private count = 0;

  async prepare(address: string): Promise<void> {
    this.server.powerOn();
    await type(this.server, `sudo ip addr add ${address}/24 dev eth0`, 'sudo ip link set eth0 up', `mkdir -p ${DIRECTORY}`,
      `openssl req -x509 -newkey rsa:2048 -keyout ${DIRECTORY}/ca.key -out ${DIRECTORY}/ca.crt -days 365 -nodes -subj "/CN=Lab CA"`, `sh -c 'printf "" > ${DIRECTORY}/index.txt'`, `sh -c 'printf "01\\n" > ${DIRECTORY}/serial'`);
  }

  async issue(subject: string, extensions = 'basicConstraints=CA:FALSE'): Promise<string> {
    const name = `id${++this.count}`;
    await type(this.server, `sh -c 'printf "${extensions}\\n" > /tmp/${name}.ext'`,
      `openssl req -new -newkey rsa:2048 -nodes -keyout /tmp/${name}.key -out /tmp/${name}.csr -subj "${subject}"`,
      `${CA_COMMAND} -batch -cert ${DIRECTORY}/ca.crt -keyfile ${DIRECTORY}/ca.key -in /tmp/${name}.csr -extfile /tmp/${name}.ext -out /tmp/${name}.crt -days 30`);
    return name;
  }

  async bundle(name: string): Promise<string> {
    return type(this.server, `openssl pkcs12 -export -in /tmp/${name}.crt -inkey /tmp/${name}.key -certfile ${DIRECTORY}/ca.crt -out /tmp/${name}.p12 -passout pass:${PASSPHRASE}`, `openssl base64 -in /tmp/${name}.p12`);
  }

  async revoke(name: string): Promise<void> { await type(this.server, `${CA_COMMAND} -batch -cert ${DIRECTORY}/ca.crt -keyfile ${DIRECTORY}/ca.key -revoke /tmp/${name}.crt`); }

  async respond(port: number, options = ''): Promise<void> {
    await type(this.server, `openssl ocsp -index ${DIRECTORY}/index.txt -CA ${DIRECTORY}/ca.crt -rsigner ${DIRECTORY}/ca.crt -rkey ${DIRECTORY}/ca.key -port ${port} ${options}&`);
  }

  private async serve(name: string, content: string): Promise<void> {
    await type(this.server, 'sudo systemctl start nginx', `sudo mkdir -p /var/www/html`, `sudo cp ${content} /var/www/html/${name}`);
  }

  async publishList(name: string, options = ''): Promise<void> {
    await type(this.server, `${CA_COMMAND} -gencrl -cert ${DIRECTORY}/ca.crt -keyfile ${DIRECTORY}/ca.key ${options} -out /tmp/list.pem`, 'openssl crl -in /tmp/list.pem -outform DER -out /tmp/list.der');
    await this.serve(name, '/tmp/list.der');
  }

  async publishAuthority(name: string): Promise<void> { await this.serve(name, `${DIRECTORY}/ca.crt`); }
}

export async function importBundle(site: AsaSite, trustpoint: string, bundle: string): Promise<string> {
  return type(site.fw, 'enable', 'configure terminal', `crypto ca trustpoint ${trustpoint}`, 'enrollment terminal', 'exit', `crypto ca import ${trustpoint} pkcs12 ${PASSPHRASE}`, ...bundle.trim().split('\n'), 'quit');
}
