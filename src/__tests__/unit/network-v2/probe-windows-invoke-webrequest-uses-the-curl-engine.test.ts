/*
 * Probe: Invoke-WebRequest on Windows went through a private plain-HTTP dialler (HttpClient.dialHttp): `https://` URLs without a port went to
 * port 80 in clear text, no TLS was spoken, `Host` carried the address instead of the URL host, and -SkipCertificateCheck/-Method/-Headers/-Body
 * did not exist. It now runs on the curl engine that curl.exe already uses (CurlTransfer, one engine for both platforms): TLS on 443, the
 * certificate verified against Cert:\LocalMachine\Root unless -SkipCertificateCheck, the URL host sent as Host, and the PowerShell 7 error
 * wording for a refused status ("Response status code does not indicate success: 404 (Not Found).").
 *
 * -Certificate presents a store certificate (thumbprint lookup in Cert:\LocalMachine\My) through the curl client-certificate path;
 * New-SelfSignedCertificate -TextExtension takes the 2.5.29.37 purposes (the page documents `SSLServerAuthentication`, server only, as the default).
 *
 * Measured before the change: 8 of 10 cases fall (https went to port 80 in clear text, the certificate switch, -Method, -Headers, -Certificate and -TextExtension did not exist,
 * the status wording differed); the two witnesses (http to 80, closed port) pass either way. The message keeps the `Invoke-WebRequest :` prefix
 * the other cmdlets of this simulator put in their error text.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress, IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { certToPem } from '@/network/pki/pem';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

type Shell = ReturnType<typeof PowerShellSubShell.create>['subShell'];
const run = async (sh: Shell, line: string) => (await sh.processLine(line)).output.join('\n').trim();

async function lab(requireClientCertificate?: string) {
  const server = new LinuxServer('linux-server', 'WEB', 0, 0);
  const client = new WindowsPC('windows-pc', 'CLI', 0, 0);
  server.powerOn(); client.powerOn();
  new Cable('c').connect(server.getPorts()[0], client.getPorts()[0]);
  server.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
  for (const line of [
    'mkdir -p /etc/ssl/lab',
    'openssl req -x509 -newkey rsa:2048 -nodes -keyout /etc/ssl/lab/s.key -out /etc/ssl/lab/s.crt -days 30 -subj "/CN=10.0.0.2" -addext "subjectAltName=IP:10.0.0.2"',
    `printf 'server {\\n listen 80;\\n location /missing { return 404; }\\n location / { return 200 "plain-80"; }\\n}\\nserver {\\n listen 443 ssl;\\n ssl_certificate /etc/ssl/lab/s.crt;\\n ssl_certificate_key /etc/ssl/lab/s.key;\\n location /echo { return 200 "probe=$http_x_probe method=$request_method"; }\n location /missing { return 404; }\\n location / { return 200 "tls-443"; }\\n}\\n' > /etc/nginx/conf.d/lab.conf`,
    'rm -f /etc/nginx/sites-enabled/default',
    'systemctl restart nginx',
  ]) await server.executeCommand(line);
  const shell = PowerShellSubShell.create(client).subShell;
  if (requireClientCertificate !== undefined) {
    const thumbprint = await run(shell, `(New-SelfSignedCertificate -DnsName "client.lab" ${requireClientCertificate}).Thumbprint`);
    const pem = certToPem(client.getCertStore().get(thumbprint)!.cert);
    await server.executeCommand(`printf '%s' '${pem}' > /etc/ssl/lab/client.crt`);
    await server.executeCommand(`sed -i 's#listen 443 ssl;#listen 443 ssl;\\n ssl_client_certificate /etc/ssl/lab/client.crt;\\n ssl_verify_client on;#' /etc/nginx/conf.d/lab.conf`);
    await server.executeCommand('systemctl restart nginx');
    return { shell, thumbprint };
  }
  return { shell, thumbprint: '' };
}

const body = (url: string, flags = '') => `try { (Invoke-WebRequest -Uri ${url} ${flags}).Content } catch { $_.Exception.Message }`;

describe('Invoke-WebRequest', () => {
  it('witness: http reaches port 80', async () => {
    const { shell } = await lab();
    expect(await run(shell, body('http://10.0.0.2/'))).toBe('plain-80');
  });

  it('witness: a closed port is a connection error', async () => {
    const { shell } = await lab();
    expect(await run(shell, body('http://10.0.0.2:81/'))).toContain('Unable to connect to the remote server');
  });

  it('https goes to 443 and speaks TLS with -SkipCertificateCheck', async () => {
    const { shell } = await lab();
    expect(await run(shell, body('https://10.0.0.2/', '-SkipCertificateCheck'))).toBe('tls-443');
  });

  it('an untrusted self-signed certificate is refused without -SkipCertificateCheck', async () => {
    const { shell } = await lab();
    expect(await run(shell, body('https://10.0.0.2/'))).toContain('The remote certificate is invalid');
  });

  it('-Headers reach the server', async () => {
    const { shell } = await lab();
    expect(await run(shell, body('https://10.0.0.2/echo', '-SkipCertificateCheck -Headers @{"X-Probe"="42"}'))).toContain('probe=42');
  });

  it('-Method is sent to the server', async () => {
    const { shell } = await lab();
    expect(await run(shell, body('https://10.0.0.2/echo', '-SkipCertificateCheck -Method Post'))).toContain('method=POST');
  });

  it('a refused status carries the PowerShell 7 wording', async () => {
    const { shell } = await lab();
    expect(await run(shell, body('http://10.0.0.2/missing'))).toContain('Response status code does not indicate success: 404 (Not Found).');
  });

  it('-Certificate presents a client certificate that carries the client authentication purpose', async () => {
    const { shell, thumbprint } = await lab('-TextExtension @("2.5.29.37={text}1.3.6.1.5.5.7.3.2")');
    expect(await run(shell, body('https://10.0.0.2/', '-SkipCertificateCheck'))).toContain('400 (Bad Request)');
    expect(await run(shell, `$c = Get-ChildItem Cert:\\LocalMachine\\My\\${thumbprint}; (Invoke-WebRequest -Uri https://10.0.0.2/ -Certificate $c -SkipCertificateCheck).Content`)).toBe('tls-443');
  });

  it('the default New-SelfSignedCertificate purpose is server authentication only, so nginx refuses it as a client certificate', async () => {
    const { shell, thumbprint } = await lab('');
    expect(await run(shell, `$c = Get-ChildItem Cert:\\LocalMachine\\My\\${thumbprint}; try { (Invoke-WebRequest -Uri https://10.0.0.2/ -Certificate $c -SkipCertificateCheck).Content } catch { $_.Exception.Message }`)).toContain('400 (Bad Request)');
  });

  it('an extension the simulator does not evaluate is refused', async () => {
    const { shell } = await lab();
    expect(await run(shell, 'New-SelfSignedCertificate -DnsName x.lab -TextExtension @("2.5.29.19={text}ca=true")')).toContain('is not evaluated by this simulator');
  });
});
