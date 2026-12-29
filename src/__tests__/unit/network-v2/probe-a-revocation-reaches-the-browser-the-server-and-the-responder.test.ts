/*
 * Probe: a certificate is revoked, and each program that must know it learns it.
 *
 * Authorities: OpenSSL 3.0.2 `apps/ocsp.c` (`-port` serves until it is killed or `-nrequest` is reached); curl 8.5.0 `lib/vtls/openssl.c`
 * (`--crlfile`: CRL_CHECK|CRL_CHECK_ALL, no partial chain, error 82); nginx release-1.18.0 `ngx_event_openssl.c` (`ngx_ssl_crl` never sets
 * X509_V_FLAG_PARTIAL_CHAIN) and `ngx_event_openssl_stapling.c` (the staple belongs to the certificate of the selected server).
 *
 * Measured before the change: `openssl ocsp -port` ended at once under systemd (auto-restart) and in the background (Done) while its port
 * stayed open; a kill did not close it; `--crlfile` was not evaluated; a CRL piped out of curl lost its bytes; `ssl_crl` with an
 * intermediate in ssl_client_certificate refused every client; nginx stapled, and asked a client certificate, for the first server of the
 * port only. Every case falls (git stash) except the witness.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

const AUTHORITY = (name: string): string => `[ca]
default_ca = d
[d]
new_certs_dir = /pki
database = /pki/${name}.txt
serial = /pki/${name}.srl
crlnumber = /pki/${name}.num
certificate = /pki/${name}.crt
private_key = /pki/${name}.key
default_md = sha256
default_days = 90
default_crl_days = 7
policy = p
copy_extensions = copy
unique_subject = no
[p]
commonName = supplied
[sub]
basicConstraints = critical,CA:TRUE
keyUsage = critical,keyCertSign,cRLSign
subjectKeyIdentifier = hash
[leaf]
basicConstraints = CA:FALSE
authorityInfoAccess = OCSP;URI:http://127.0.0.1:2560/
[ocsp]
extendedKeyUsage = OCSPSigning
`;

const SITE = `server {
  listen 443 ssl;
  server_name cards.lab;
  ssl_certificate /pki/cards.full;
  ssl_certificate_key /pki/cards.key;
  ssl_client_certificate /pki/authorities.pem;
  ssl_verify_client on;
  ssl_verify_depth 2;
  ssl_crl /pki/lists.pem;
  return 200 "welcome";
}
server {
  listen 443 ssl;
  server_name shop.lab;
  ssl_certificate /pki/shop.full;
  ssl_certificate_key /pki/shop.key;
  ssl_stapling on;
  ssl_stapling_verify on;
  ssl_trusted_certificate /pki/authorities.pem;
  return 200 "shop";
}
server { listen 80; root /var/www/html; }
`;

const UNIT = `[Service]
WorkingDirectory=/pki
ExecStart=/usr/bin/openssl ocsp -port 2560 -index inter.txt -CA inter.crt -rsigner ocsp.crt -rkey ocsp.key -nmin 60
Restart=always
`;

const KEY = 'openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc';
const RESPONDER = 'openssl ocsp -index inter.txt -CA inter.crt -rsigner ocsp.crt -rkey ocsp.key';
const browse = (host: string, options = ''): string => `curl -s -S --cacert /pki/root.crt --resolve ${host}:443:127.0.0.1 ${options} https://${host}/ 2>&1`;

let srv: LinuxServer;
const run = (line: string): Promise<string> => srv.executeCommand(line);

async function publishLists(): Promise<void> {
  for (const name of ['root', 'inter']) await run(`openssl ca -config /pki/${name}.cnf -gencrl -out /pki/${name}.crl`);
  await run('cat /pki/inter.crl /pki/root.crl > /pki/lists.pem; openssl crl -in /pki/inter.crl -outform DER -out /var/www/html/inter.crl');
}

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
  srv = new LinuxServer('linux-server', 'WEB', 0, 0);
  srv.powerOn();
  await run('mkdir -p /pki; cd /pki');
  for (const name of ['root', 'inter']) await run(`cat > ${name}.cnf <<'FIN'\n${AUTHORITY(name)}FIN\ntouch ${name}.txt; echo 1000 > ${name}.srl; echo 01 > ${name}.num`);
  await run(`${KEY.replace('-new', '-new -x509')} -keyout root.key -out root.crt -days 3650 -subj "/CN=Root" -addext "keyUsage=critical,keyCertSign,cRLSign"`);
  for (const [name, subject, issuer, extensions] of [
    ['inter', 'Intermediate', 'root', 'sub'], ['cards', 'cards.lab', 'inter', 'leaf'], ['shop', 'shop.lab', 'inter', 'leaf'], ['ann', 'Ann', 'inter', 'leaf'], ['ocsp', 'Responder', 'inter', 'ocsp'],
  ]) {
    await run(`${KEY} -keyout ${name}.key -out ${name}.csr -subj "/CN=${subject}" ${subject.endsWith('.lab') ? `-addext "subjectAltName=DNS:${subject}"` : ''}`);
    await run(`openssl ca -batch -notext -config ${issuer}.cnf -extensions ${extensions} -in ${name}.csr -out ${name}.crt`);
  }
  await run('cat inter.crt root.crt > authorities.pem; cat cards.crt inter.crt > cards.full; cat shop.crt inter.crt > shop.full');
  await publishLists();
  await run(`cat > /etc/nginx/conf.d/lab.conf <<'FIN'\n${SITE}FIN`);
  await run(`cat > /etc/systemd/system/responder.service <<'FIN'\n${UNIT}FIN`);
  await run('systemctl daemon-reload; systemctl restart nginx');
});

describe('a revocation list', () => {
  it('witness: the shop answers a client that knows the root', async () => {
    expect(await run(browse('shop.lab'))).toBe('shop');
  });

  it('keeps its bytes from curl to openssl through a pipe', async () => {
    expect(await run('curl -s http://127.0.0.1/inter.crl | openssl crl -inform DER -noout -issuer')).toBe('issuer=CN = Intermediate');
  });

  it('is asked of every authority by curl --crlfile, and refuses a revoked server', async () => {
    expect(await run(browse('shop.lab', '--crlfile /pki/lists.pem'))).toBe('shop');
    expect(await run(browse('shop.lab', '--crlfile /pki/inter.crl'))).toContain('curl: (60) SSL certificate problem: unable to get certificate CRL');
    expect(await run(browse('shop.lab', '--crlfile /pki/none'))).toBe('curl: (82) error loading CRL file: /pki/none');
    await run('openssl ca -config /pki/inter.cnf -revoke /pki/shop.crt');
    await publishLists();
    expect(await run(browse('shop.lab', '--crlfile /pki/lists.pem'))).toContain('curl: (60) SSL certificate problem: certificate revoked');
  });

  it('lets a valid card through nginx, and stops it once it is listed', async () => {
    const card = browse('cards.lab', '--cert /pki/ann.crt --key /pki/ann.key');
    expect(await run(card)).toBe('welcome');
    await run('openssl ca -config /pki/inter.cnf -revoke /pki/ann.crt -crl_reason keyCompromise');
    await publishLists();
    await run('systemctl reload nginx');
    expect(await run(card)).toContain('The SSL certificate error');
  });
});

describe('an OCSP responder', () => {
  it('runs as a service and closes its port when it stops', async () => {
    await run('systemctl start responder');
    expect(await run('systemctl status responder --no-pager')).toContain('Active: active (running)');
    expect(await run('ss -tlnp')).toMatch(/:2560 .*"openssl",pid=\d+/);
    expect(await run('cd /pki; openssl ocsp -issuer inter.crt -cert shop.crt -CAfile root.crt -url http://127.0.0.1:2560/ 2>&1')).toContain('shop.crt: good');
    await run('systemctl stop responder');
    expect(await run('ss -tlnp')).not.toContain(':2560');
  });

  it('is a background job until it is killed', async () => {
    await run(`cd /pki; ${RESPONDER} -port 2561 > /tmp/log 2>&1 &`);
    expect(await run('jobs')).toContain('Running');
    expect(await run('cat /tmp/log')).toContain('waiting for OCSP client connections');
    await run('pkill openssl');
    expect(await run('ss -tlnp')).not.toContain(':2561');
  });
});

describe('two servers behind one port', () => {
  it('nginx staples for the server that asks it, not only for the first one', async () => {
    await run('systemctl start responder');
    expect(await run(browse('shop.lab', '--cert-status'))).toBe('shop');
    expect(await run(browse('cards.lab', '--cert-status --cert /pki/ann.crt --key /pki/ann.key'))).toContain('curl: (91) No OCSP response received');
  });

  it('nginx asks for a card at the door that wants one only', async () => {
    expect(await run(`${browse('cards.lab', '-v')} | grep -c "Request CERT"`)).toBe('1');
    expect(await run(`${browse('shop.lab', '-v')} | grep -c "Request CERT"`)).toBe('0');
  });
});
