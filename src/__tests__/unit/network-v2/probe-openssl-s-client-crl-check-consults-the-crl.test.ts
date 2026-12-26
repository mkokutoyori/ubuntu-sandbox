/**
 * OpenSSL 3.0.13 `s_client -crl_check -CRL crl.pem` (apps/s_client.c via the verify store options): the leaf is checked against the CRL; a revoked
 * certificate stops the verification with code 23 "certificate revoked". `openssl ca -revoke` + `-gencrl` produce the list.
 *
 * Measured on the base: both options were ignored, a revoked leaf verified "ok" or failed only on the missing issuer (1 of 3 cases falls: the revoked
 * leaf under -crl_check); the witness (no -crl_check, the revoked leaf is trusted by the chain alone) and the good-leaf case pass either way.
 *
 * The option was first written `-CRLfile`, which belongs to `openssl verify`: s_client refuses it ("Unknown option: -CRLfile"), its own is `-CRL`.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { IPAddress, SubnetMask, resetCounters, MACAddress } from '@/network/core/types';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { CA_COMMAND } from './_caConfiguration';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

const CA = '/etc/ssl/CA';

async function lab() {
  const sw = new GenericSwitch('switch-generic', 'sw', 8, 0, 0);
  const server = new LinuxServer('linux-server', 'S', 0, 0);
  const client = new LinuxPC('linux-pc', 'C', 0, 0);
  new Cable('1').connect(server.getPorts()[0], sw.getPorts()[0]);
  new Cable('2').connect(client.getPorts()[0], sw.getPorts()[1]);
  server.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
  const lines = [
    `mkdir -p ${CA} /etc/ssl/lab`,
    `openssl req -x509 -newkey rsa:2048 -keyout ${CA}/ca.key -out ${CA}/ca.crt -days 365 -nodes -subj "/CN=Lab CA"`,
  ];
  for (const name of ['good', 'bad']) {
    lines.push(`openssl req -new -newkey rsa:2048 -nodes -keyout /etc/ssl/lab/${name}.key -out /etc/ssl/lab/${name}.csr -subj "/CN=${name}.lab"`);
    lines.push(`${CA_COMMAND} -batch -cert ${CA}/ca.crt -keyfile ${CA}/ca.key -in /etc/ssl/lab/${name}.csr -out /etc/ssl/lab/${name}.crt -days 30`);
  }
  lines.push(`${CA_COMMAND} -batch -cert ${CA}/ca.crt -keyfile ${CA}/ca.key -revoke /etc/ssl/lab/bad.crt`);
  lines.push(`${CA_COMMAND} -batch -cert ${CA}/ca.crt -keyfile ${CA}/ca.key -gencrl -out /etc/ssl/lab/ca.crl`);
  for (const [name, port] of [['good', 443], ['bad', 8443]] as const) {
    lines.push(`printf 'server {\\n listen ${port} ssl;\\n ssl_certificate /etc/ssl/lab/${name}.crt;\\n ssl_certificate_key /etc/ssl/lab/${name}.key;\\n location / { return 200 "ok"; }\\n}\\n' > /etc/nginx/conf.d/${name}.conf`);
  }
  lines.push('systemctl restart nginx');
  for (const line of lines) await server.executeCommand(line);
  await client.executeCommand('sudo mkdir -p /etc/ssl/lab');
  for (const [source, target] of [[`${CA}/ca.crt`, 'ca.crt'], ['/etc/ssl/lab/ca.crl', 'ca.crl']]) {
    const text = (await server.executeCommand(`cat ${source}`)).trim();
    await client.executeCommand(`sudo tee /etc/ssl/lab/${target} > /dev/null <<'EOF'\n${text}\nEOF`);
  }
  return client;
}

const check = '-crl_check -CAfile /etc/ssl/lab/ca.crt -CRL /etc/ssl/lab/ca.crl';

describe('openssl s_client -crl_check', () => {
  it('witness: without -crl_check the revoked leaf is accepted by its chain', async () => {
    const client = await lab();
    expect(await client.executeCommand('openssl s_client -connect 10.0.0.1:8443 -CAfile /etc/ssl/lab/ca.crt </dev/null 2>&1')).toContain('Verify return code: 0 (ok)');
  });

  it('a certificate that is not on the list passes', async () => {
    const client = await lab();
    expect(await client.executeCommand(`openssl s_client -connect 10.0.0.1:443 ${check} </dev/null 2>&1`)).toContain('Verify return code: 0 (ok)');
  });

  it('a revoked certificate is refused with code 23', async () => {
    const client = await lab();
    expect(await client.executeCommand(`openssl s_client -connect 10.0.0.1:8443 ${check} </dev/null 2>&1`)).toContain('Verify return code: 23 (certificate revoked)');
  });
});
