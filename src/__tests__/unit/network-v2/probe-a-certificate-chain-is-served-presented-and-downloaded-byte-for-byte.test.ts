/*
 * Probe: what an operator does with a certificate chain once it is signed.
 *
 * Authorities: nginx release-1.18.0 `ngx_event_openssl.c` (`$ssl_client_*`) and `ngx_conf_file.c` (`\n`, `\t`, `\"` in a quoted word);
 * curl 8.5.0 `lib/vtls/openssl.c` (`cert_stuff` for --cert-type P12/DER and its messages, `ossl_trace` for the handshake lines of -v);
 * OpenSSL 3.0 `x509_vfy.c` (error 19 when the presented chain ends with an untrusted self-signed root).
 *
 * Measured before the change: a reload kept the old chain when only the intermediate had changed (the leaf's serial was compared, not
 * the chain); `$ssl_client_s_dn` was empty in a `return` and `\n` stayed two characters; `--cert-type` answered "is not implemented in
 * this simulator"; -v told nothing of the handshake; an untrusted root presented by the server read "unable to get local issuer
 * certificate"; a pass phrase prompt followed by `2> /dev/null` or a pipe handed the redirection to openssl as an argument; `read -rsp`
 * was not taken for an interactive read; a DER certificate downloaded by Invoke-WebRequest lost its bytes. Every case falls (git stash)
 * except the witness, which serves the chain from the start and answers a plain text.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, MACAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { parseReadInvocation } from '@/shell/input/interactiveRead';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { play } from './_opensslPlan';

const DETAILED = '[$ssl_client_s_dn]\\t$ssl_client_v_remain\\n';

const SITE = (certificate: string, answer: string): string => `server {
  listen 443 ssl;
  server_name shop.lab;
  ssl_certificate /pki/${certificate};
  ssl_certificate_key /pki/leaf.key;
  ssl_client_certificate /pki/authorities.pem;
  ssl_verify_client optional;
  ssl_verify_depth 2;
  location / { default_type text/plain; return 200 "${answer}"; }
}
`;

const CLIENT = '--resolve shop.lab:443:127.0.0.1 --cacert /pki/root.crt https://shop.lab/';

async function authorities(srv: LinuxServer): Promise<void> {
  const run = (line: string): Promise<string> => srv.executeCommand(line);
  await run('mkdir -p /pki');
  await run('openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout /pki/root.key -out /pki/root.crt -days 3650 -subj "/CN=Root"');
  await run('printf "basicConstraints=critical,CA:TRUE\\n" > /pki/ca.ext');
  await run('printf "subjectAltName=DNS:shop.lab\\n" > /pki/leaf.ext');
  for (const [name, subject, issuer, extensions] of [
    ['inter', '/CN=Intermediate', 'root', '-extfile /pki/ca.ext'], ['leaf', '/CN=shop.lab', 'inter', '-extfile /pki/leaf.ext'], ['user', '/C=FR/O=Lab/CN=Ann', 'inter', ''],
  ]) {
    await run(`openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout /pki/${name}.key -out /pki/${name}.csr -subj "${subject}"`);
    await run(`openssl x509 -req -in /pki/${name}.csr -CA /pki/${issuer}.crt -CAkey /pki/${issuer}.key -CAcreateserial -days 90 ${extensions} -out /pki/${name}.crt`);
  }
  await run('cat /pki/leaf.crt /pki/inter.crt > /pki/full.crt; cat /pki/full.crt /pki/root.crt > /pki/all.crt; cat /pki/inter.crt /pki/root.crt > /pki/authorities.pem');
}

async function web(certificate = 'full.crt', answer = DETAILED): Promise<LinuxServer> {
  const srv = new LinuxServer('linux-server', 'WEB', 0, 0);
  srv.powerOn();
  await authorities(srv);
  await serve(srv, certificate, 'restart', answer);
  return srv;
}

async function serve(srv: LinuxServer, certificate: string, how: 'reload' | 'restart', answer = DETAILED): Promise<void> {
  await srv.executeCommand(`cat > /etc/nginx/conf.d/shop.conf <<'FIN'\n${SITE(certificate, answer)}FIN`);
  await srv.executeCommand(`systemctl ${how} nginx`);
}

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

describe('nginx', () => {
  it('witness: the full chain is accepted by a client that knows the root alone', async () => {
    expect(await (await web('full.crt', 'hello')).executeCommand(`curl -s ${CLIENT}`)).toBe('hello');
  });

  it('a reload serves the intermediate that was added to the same leaf', async () => {
    const srv = await web('leaf.crt');
    expect(await srv.executeCommand(`curl -s -S ${CLIENT}`)).toContain('unable to get local issuer certificate');
    await serve(srv, 'full.crt', 'reload');
    expect(await srv.executeCommand(`curl -s -S ${CLIENT}`)).toMatch(/^\[\]/);
  });

  it('a return text names the client certificate and carries a tab and a newline', async () => {
    const srv = await web();
    expect(await srv.executeCommand(`curl -s --cert /pki/user.crt --key /pki/user.key ${CLIENT} | od -c | head -n 1`)).toContain('C   N   =   A   n   n   ,   O');
    expect(await srv.executeCommand(`curl -s --cert /pki/user.crt --key /pki/user.key ${CLIENT}`)).toMatch(/^\[CN=Ann,O=Lab,C=FR\]\t(89|90)$/);
  });
});

describe('curl', () => {
  it('presents the certificate of a PKCS#12 file, and says why it cannot', async () => {
    const srv = await web();
    await srv.executeCommand('openssl pkcs12 -export -inkey /pki/user.key -in /pki/user.crt -passout pass:secret -out /pki/user.p12');
    expect(await srv.executeCommand(`curl -s --cert-type P12 --cert /pki/user.p12:secret ${CLIENT}`)).toContain('CN=Ann');
    expect(await srv.executeCommand(`curl -s -S --cert-type P12 --cert /pki/user.p12:wrong ${CLIENT}`))
      .toBe('curl: (58) could not parse PKCS12 file, check password, OpenSSL error error:11800071:PKCS12 routines::mac verify failure');
    expect(await srv.executeCommand(`curl -s -S --cert-type P13 --cert /pki/user.p12 ${CLIENT}`)).toBe("curl: (58) not supported file type 'P13' for certificate");
  });

  it('presents a DER certificate with a DER key', async () => {
    const srv = await web();
    await srv.executeCommand('openssl x509 -in /pki/user.crt -outform DER -out /pki/user.cer; openssl pkcs8 -topk8 -nocrypt -in /pki/user.key -outform DER -out /pki/user.der');
    expect(await srv.executeCommand(`curl -s --cert-type DER --cert /pki/user.cer --key-type DER --key /pki/user.der ${CLIENT}`)).toContain('CN=Ann');
  });

  it('tells the handshake under -v, in 1.3 and in 1.2', async () => {
    const srv = await web();
    const told = async (options: string): Promise<string[]> => (await srv.executeCommand(`curl -v ${options} ${CLIENT} 2>&1`)).split('\n').filter((line) => line.startsWith('* TLSv'));
    expect((await told('')).slice(0, 9)).toEqual([
      '* TLSv1.3 (OUT), TLS handshake, Client hello (1):', '* TLSv1.3 (IN), TLS handshake, Server hello (2):',
      '* TLSv1.3 (IN), TLS handshake, Encrypted Extensions (8):', '* TLSv1.3 (IN), TLS handshake, Request CERT (13):',
      '* TLSv1.3 (IN), TLS handshake, Certificate (11):', '* TLSv1.3 (IN), TLS handshake, CERT verify (15):', '* TLSv1.3 (IN), TLS handshake, Finished (20):',
      '* TLSv1.3 (OUT), TLS change cipher, Change cipher spec (1):', '* TLSv1.3 (OUT), TLS handshake, Certificate (11):',
    ]);
    const old = await told('--tls-max 1.2');
    expect(old[0]).toBe('* TLSv1.2 (OUT), TLS handshake, Client hello (1):');
    expect(old).toContain('* TLSv1.2 (IN), TLS handshake, Server key exchange (12):');
    expect(old).toContain('* TLSv1.2 (OUT), TLS handshake, Client key exchange (16):');
  });

  it('names an untrusted root that the server presents', async () => {
    const srv = await web('all.crt');
    expect(await srv.executeCommand('curl -s -S --resolve shop.lab:443:127.0.0.1 https://shop.lab/'))
      .toContain('curl: (60) SSL certificate problem: self-signed certificate in certificate chain\n');
  });
});

describe('at the keyboard', () => {
  it('a pass phrase is asked whatever follows the openssl command on the line', async () => {
    const srv = await web();
    await srv.executeCommand('openssl ec -in /pki/leaf.key -aes256 -passout pass:abcd1234 -out /pki/sealed.key');
    const piped = await play(srv, 'openssl ec -in /pki/sealed.key -noout -text 2> /dev/null | head -n 1', ['abcd1234']);
    expect(piped?.prompts).toEqual(['Enter pass phrase for /pki/sealed.key:']);
    expect(piped?.output).toEqual(['Private-Key: (256 bit)']);
    const chained = await play(srv, 'openssl ec -in /pki/sealed.key -out /pki/open.key 2> /dev/null && echo opened', ['abcd1234']);
    expect(chained?.output).toEqual(['opened']);
  });

  it('read takes its options in one cluster, and a value option is not interactive', () => {
    expect(parseReadInvocation('read -rsp "Phrase : " PHRASE')).toEqual({ silent: true, prompt: 'Phrase : ', vars: ['PHRASE'] });
    expect(parseReadInvocation('read -t 1 X')).toBeNull();
  });
});

describe('Windows', () => {
  it('a downloaded DER certificate keeps its bytes, its digest and its trust', async () => {
    const srv = await web();
    const pc = new WindowsPC('windows-pc', 'PC', 0, 0);
    pc.powerOn();
    new Cable('c').connect(srv.getPorts()[0], pc.getPorts()[0]);
    srv.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
    pc.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
    await srv.executeCommand('openssl x509 -in /pki/root.crt -outform DER -out /var/www/html/root.crt');
    const digest = (await srv.executeCommand('sha256sum /var/www/html/root.crt')).split(' ')[0].toUpperCase();
    const shell = PowerShellSubShell.create(pc).subShell;
    const run = async (line: string): Promise<string> => (await shell.processLine(line)).output.join('\n').trim();
    await run('Invoke-WebRequest http://10.0.0.2/root.crt -OutFile C:\\Users\\Public\\root.crt');
    expect(await run('(Get-FileHash C:\\Users\\Public\\root.crt).Hash')).toBe(digest);
    expect(await run('Import-Certificate -FilePath C:\\Users\\Public\\root.crt -CertStoreLocation Cert:\\LocalMachine\\Root')).toContain('CN=Root');
  });
});
