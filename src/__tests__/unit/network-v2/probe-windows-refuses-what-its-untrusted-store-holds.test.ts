/*
 * The store Cert:\LocalMachine\Disallowed ("Untrusted Certificates") did not exist: `certutil -addstore Disallowed`
 * answered ERROR_INVALID_PARAMETER, and nothing could withdraw the trust a Windows machine gives to an intermediate
 * authority whose key has leaked. An authority placed there now makes every chain that passes through it fail, for all
 * the TLS clients of the machine, because the store is handed to the validator as anchors rejected for every use.
 *
 * Authority: Microsoft Learn, certutil (-addstore) and the "Untrusted Certificates" system store.
 * Measured with the sources of the commit before: 4 of the 5 cases fall. The first one is the witness of the lab.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { Cable } from '@/network/hardware/Cable';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { captureWindowsCertificates, restoreWindowsCertificates } from '@/store/windowsCertificates';

let server: LinuxServer;
let pc: WindowsPC;
const SITE = [
  'server {', '  listen 443 ssl;', '  server_name shop.lab;', '  ssl_certificate /pki/shop.pem;', '  ssl_certificate_key /pki/shop.key;',
  '  location / { return 200 "open"; }', '}',
].join('\n');
const visit = (): Promise<string> => pc.executeCommand('curl.exe -sS --resolve shop.lab:443:10.0.0.2 https://shop.lab/');
const powershell = async (line: string): Promise<string> => {
  const { subShell } = PowerShellSubShell.create(pc);
  return (await subShell.processLine(line)).output.join('\n');
};

beforeAll(async () => {
  server = new LinuxServer('linux-server', 'S', 0, 0);
  pc = new WindowsPC('windows-pc', 'W', 0, 0);
  for (const device of [server, pc]) device.powerOn();
  new Cable('a').connect(server.getPort('eth0')!, pc.getPort('eth0')!);
  await server.executeCommand('sudo ifconfig eth0 10.0.0.2');
  await pc.executeCommand('netsh interface ip set address "Ethernet0" static 10.0.0.3 255.0.0.0');
  await server.executeCommand('sudo apt-get install -y nginx; mkdir -p /pki');
  await server.executeCommand("cd /pki; openssl req -x509 -newkey rsa:2048 -noenc -keyout root.key -out root.crt -days 900 -subj /CN=Root 2> /dev/null");
  await server.executeCommand("cd /pki; for n in sub shop; do openssl req -new -newkey rsa:2048 -noenc -keyout $n.key -out $n.csr -subj /CN=$n 2> /dev/null; done; printf 'basicConstraints=critical,CA:TRUE' > ca.ext; printf 'subjectAltName=DNS:shop.lab' > shop.ext");
  await server.executeCommand('cd /pki; openssl x509 -req -in sub.csr -CA root.crt -CAkey root.key -days 800 -extfile ca.ext -out sub.crt 2> /dev/null; openssl x509 -req -in shop.csr -CA sub.crt -CAkey sub.key -days 700 -extfile shop.ext -out shop.crt 2> /dev/null; cat shop.crt sub.crt > shop.pem');
  await server.executeCommand(`printf '${SITE.replace(/\n/g, '\\n')}\\n' > /etc/nginx/sites-enabled/default; systemctl restart nginx`);
  for (const name of ['root', 'sub', 'shop']) {
    pc.getFileSystem().createFile(`C:\\${name}.crt`, await server.executeCommand(`cat /pki/${name}.crt`));
  }
  await pc.executeCommand('certutil -addstore Root C:\\root.crt');
});

describe('the store of untrusted certificates', () => {
  it('witness: a chain below a trusted root is accepted', async () => {
    expect(await visit()).toContain('open');
  });
  it('makes the chain fail when it holds the authority in the middle', async () => {
    expect(await pc.executeCommand('certutil -addstore Disallowed C:\\sub.crt')).toContain('Disallowed "Untrusted Certificates"');
    expect(await visit()).toMatch(/^curl: \(60\)/);
  });
  it('is listed, saved with the topology and emptied by PowerShell', async () => {
    expect(await powershell('Get-ChildItem Cert:\\LocalMachine\\Disallowed | Format-List Subject')).toContain('CN=sub');
    const reopened = new WindowsPC('windows-pc', 'W2', 0, 0);
    restoreWindowsCertificates(reopened, captureWindowsCertificates(pc, new WindowsPC('windows-pc', 'T', 0, 0))!);
    expect(reopened.getCertStore().listDisallowed().map(({ subject }) => subject)).toEqual(['CN=sub']);
    await powershell('Get-ChildItem Cert:\\LocalMachine\\Disallowed | Remove-Item');
    expect(await visit()).toContain('open');
  });
  it('also refuses the certificate of the server itself', async () => {
    await powershell('Import-Certificate -FilePath C:\\shop.crt -CertStoreLocation Cert:\\LocalMachine\\Disallowed');
    expect(await visit()).toMatch(/^curl: \(60\)/);
    await powershell('Get-ChildItem Cert:\\LocalMachine\\Disallowed | Remove-Item');
  });
  it('wins over the root store', async () => {
    await pc.executeCommand('certutil -addstore Disallowed C:\\root.crt');
    expect(await visit()).toMatch(/^curl: \(60\)/);
  });
});
