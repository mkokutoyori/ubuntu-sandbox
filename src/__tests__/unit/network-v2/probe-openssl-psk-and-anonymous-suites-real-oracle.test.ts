/*
 * Probe - the suites of TLS 1.2 that a certificate alone does not carry: PSK, DHE-PSK, ECDHE-PSK, RSA-PSK (RFC 4279, RFC 5489), anonymous DH and ECDH, no
 * encryption, DSS, and encrypt-then-mac (RFC 7366). `openssl ciphers` is compared with the real one line for line; s_server is met by a real s_client, and the
 * simulated s_client is compared with the real one against the same server. Ported from openssl-3.0.2 ssl/s3_lib.c (table and choice of the suite),
 * ssl/ssl_ciph.c, ssl/statem/statem_clnt.c, statem_srvr.c, ssl/t1_lib.c (automatic DH parameters), apps/s_client.c and s_server.c (PSK callbacks).
 * Masked: what _opensslServerLab masks, lengths, random values and the close_notify that the real client leaves unread; ed448, which only the real client offers.
 * Measured against the commit before (e9faecb9a, in a copy): 101 of the 109 cases fall. The 8 that pass either way:
 * `ciphers LOW`, `EDH+aNULL` (an empty list or a word both refuse), `-s` and `-s aNULL:AES128-SHA` (what is usable without a key did not change), `a server
 * without a key` and the DSA certificate with the default list (both end in "no shared cipher"), and the two s_client cases of encrypt-then-mac, where the old
 * server ignored the extension of both clients: they hold the client to the real one now that the server answers it.
 * The old listing had 64 suites, three of them (3DES) absent from the Ubuntu build; -psk was ignored below TLS 1.3 and -nocert refused.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { masked, newPort, OWN, prepareServer, realClient, realServer, relayTo, run, simulatedServer, talk, type Talk } from './_opensslServerLab';

beforeAll(prepareServer, 120000);

const PSK = '-psk 1a2b3c4d -psk_identity me';
const ANY = '-tls1_2 -cipher ALL:COMPLEMENTOFALL:@SECLEVEL=0';

const RULES: readonly string[] = [
  'ALL', 'DEFAULT', 'COMPLEMENTOFALL', 'COMPLEMENTOFDEFAULT', 'ALL:COMPLEMENTOFALL', 'ALL:COMPLEMENTOFALL:@STRENGTH', 'PSK', 'kPSK', 'kRSAPSK', 'kDHEPSK', 'kECDHEPSK', 'aPSK', 'SRP', 'aSRP', 'kSRP',
  'aNULL', 'ADH', 'AECDH', 'NULL', 'eNULL', 'eNULL+SHA384', 'aDSS', 'DSS', 'MD5', 'SHA1:-PSK', 'CBC', 'HIGH:!aNULL:!PSK', 'FIPS', 'LOW', 'MEDIUM', 'ALL:!RSA:+AESGCM', 'kDHEPSK+AESCCM8', 'EDH+aNULL', 'DHE',
  'TLSv1.0', 'TLSv1.2+PSK', 'SSLv3', 'PSK-NULL-SHA256', 'DES-CBC3-SHA', '3DES', 'ARIA:CAMELLIA', 'SHA256+PSK:SHA384+kRSAPSK', 'aNULL:PSK:@SECLEVEL=2',
];

const LISTINGS: readonly string[] = [
  '-v ALL:COMPLEMENTOFALL', '-V PSK', '-stdname aNULL', '-s', '-s -psk', '-s -srp', '-s -psk -srp -v', '-s -tls1 -psk ALL', '-s ALL:COMPLEMENTOFALL:@SECLEVEL=0', '-s -tls1_1 ALL:COMPLEMENTOFALL:@SECLEVEL=0',
  '-s -psk ALL:@SECLEVEL=3', '-s aNULL:AES128-SHA', '-convert TLS_PSK_WITH_AES_128_CBC_SHA', '-convert TLS_DH_anon_WITH_AES_128_CBC_SHA', '-convert TLS_SRP_SHA_WITH_AES_128_CBC_SHA',
];

const SERVED: readonly (readonly [string, string, Talk])[] = [
  ['the suite of its choice', `${OWN} ${PSK} ${ANY}`, talk(`${PSK} ${ANY}`)],
  ['PSK', `${OWN} ${PSK} -tls1_2 -cipher kPSK`, talk(`${PSK} -tls1_2`)],
  ['PSK with a hint', `${OWN} ${PSK} -psk_hint indice -tls1_2 -cipher kPSK`, talk(`${PSK} -tls1_2`)],
  ['DHE-PSK', `${OWN} ${PSK} -tls1_2 -cipher kDHEPSK`, talk(`${PSK} -tls1_2`)],
  ['DHE-PSK of 128 bits', `${OWN} ${PSK} -tls1_2 -cipher DHE-PSK-AES128-GCM-SHA256`, talk(`${PSK} -tls1_2`)],
  ['ECDHE-PSK', `${OWN} ${PSK} -psk_hint indice -tls1_2 -cipher kECDHEPSK`, talk(`${PSK} -tls1_2`)],
  ['RSA-PSK', `${OWN} ${PSK} -tls1_2 -cipher kRSAPSK`, talk(`${PSK} -tls1_2`)],
  ['RSA-PSK with a hint', `${OWN} ${PSK} -psk_hint indice -tls1_2 -cipher kRSAPSK`, talk(`${PSK} -tls1_2`)],
  ['-debug tells the pre-shared key', `${OWN} ${PSK} -tls1_2 -cipher kPSK`, talk(`${PSK} -tls1_2`)],
  ['another identity', `${OWN} ${PSK} -tls1_2 -cipher kPSK`, talk('-psk 1a2b3c4d -psk_identity you -tls1_2')],
  ['another key', `${OWN} ${PSK} -tls1_2 -cipher kPSK`, talk('-psk 1a2b3c4e -psk_identity me -tls1_2')],
  ['a client without a key', `${OWN} ${PSK} -tls1_2 -cipher kPSK`, talk('-tls1_2')],
  ['a server without a key', `${OWN} -tls1_2`, talk(`${PSK} -tls1_2 -cipher PSK`)],
  ['a suite of certificates preferred', `${OWN} ${PSK} -tls1_2`, talk(`${PSK} -tls1_2`)],
  ['a client certificate asked for, RSA-PSK', `${OWN} ${PSK} -tls1_2 -cipher kRSAPSK -Verify 1 -CAfile ca.crt`, talk(`${PSK} -tls1_2 -cert c.crt -key c.key`)],
  ['a client certificate asked for, PSK', `${OWN} ${PSK} -tls1_2 -cipher kPSK -Verify 1 -CAfile ca.crt`, talk(`${PSK} -tls1_2 -cert c.crt -key c.key`)],
  ['no certificate at all, PSK', `-nocert ${PSK} -tls1_2`, talk(`${PSK} -tls1_2`)],
  ['no certificate at all, TLS 1.3', `-nocert ${PSK}`, talk(PSK)],
  ['no certificate and no key', '-nocert', talk()],
  ['no certificate and no key, TLS 1.2', '-nocert -tls1_2', talk()],
  ['a resumed pre-shared session', `${OWN} ${PSK} -tls1_2 -cipher kPSK`, talk(`${PSK} -tls1_2 -reconnect`, '')],
  ['anonymous Diffie-Hellman', '-nocert -tls1_2 -cipher ADH:@SECLEVEL=0', talk('-cipher ALL:@SECLEVEL=0')],
  ['anonymous Diffie-Hellman of 128 bits', '-nocert -tls1_2 -cipher ADH-AES128-SHA:@SECLEVEL=0', talk('-cipher ALL:@SECLEVEL=0')],
  ['anonymous elliptic curves', '-nocert -tls1_2 -cipher AECDH:@SECLEVEL=0', talk('-cipher ALL:@SECLEVEL=0')],
  ['anonymous with a certificate required', `${OWN} -tls1_2 -cipher ADH:@SECLEVEL=0 -Verify 1 -CAfile ca.crt`, talk('-cipher ALL:@SECLEVEL=0 -cert c.crt -key c.key')],
  ['anonymous with a certificate asked for', `${OWN} -tls1_2 -cipher ADH:@SECLEVEL=0 -verify 1 -CAfile ca.crt`, talk('-cipher ALL:@SECLEVEL=0 -cert c.crt -key c.key')],
  ['anonymous above level 0', '-nocert -tls1_2 -cipher ADH', talk('-cipher ALL:@SECLEVEL=0')],
  ['no encryption', `${OWN} -tls1_2 -cipher eNULL:@SECLEVEL=0`, talk('-cipher eNULL:@SECLEVEL=0')],
  ['no encryption, MD5', `${OWN} -tls1_2 -cipher NULL-MD5:@SECLEVEL=0`, talk('-cipher eNULL:@SECLEVEL=0')],
  ['a DSA certificate, whose suites are out of the default list', '-cert dsa.crt -key dsa.key -tls1_2', talk('-cipher aDSS')],
  ['a DSA certificate', '-cert dsa.crt -key dsa.key -tls1_2 -cipher aDSS', talk('-cipher aDSS')],
  ['encrypt-then-mac', `${OWN} -tls1_2 -cipher AES128-SHA -tlsextdebug`, talk()],
  ['-no_etm', `${OWN} -tls1_2 -cipher AES128-SHA -tlsextdebug -no_etm`, talk()],
  ['a client with -no_etm', `${OWN} -tls1_2 -cipher ECDHE-RSA-AES256-SHA384 -tlsextdebug`, talk('-no_etm')],
  ['-dhparam with DHE-PSK', `${OWN} ${PSK} -dhparam dh.pem -tls1_2 -cipher kDHEPSK`, talk(`${PSK} -tls1_2`)],
];

const MET: readonly (readonly [string, string, string])[] = [
  ['PSK', `${OWN} ${PSK} -tls1_2 -cipher kPSK`, `${PSK} -tls1_2`], ['a hint', `${OWN} ${PSK} -psk_hint indice -tls1_2 -cipher kPSK`, `${PSK} -tls1_2`],
  ['DHE-PSK', `${OWN} ${PSK} -tls1_2 -cipher kDHEPSK`, `${PSK} -tls1_2`], ['ECDHE-PSK', `${OWN} ${PSK} -tls1_2 -cipher kECDHEPSK`, `${PSK} -tls1_2`],
  ['RSA-PSK', `${OWN} ${PSK} -tls1_2 -cipher kRSAPSK`, `${PSK} -tls1_2`], ['another key', `${OWN} ${PSK} -tls1_2 -cipher kPSK`, '-psk ffff -psk_identity me -tls1_2'],
  ['anonymous', '-nocert -tls1_2 -cipher ADH:@SECLEVEL=0', '-cipher ALL:@SECLEVEL=0'], ['anonymous curves', '-nocert -tls1_2 -cipher AECDH:@SECLEVEL=0', '-cipher ALL:@SECLEVEL=0'],
  ['no encryption', `${OWN} -tls1_2 -cipher eNULL:@SECLEVEL=0`, '-cipher eNULL:@SECLEVEL=0'], ['a DSA certificate', '-cert dsa.crt -key dsa.key -tls1_2 -cipher aDSS', '-cipher aDSS'],
  ['-brief', `${OWN} ${PSK} -tls1_2 -cipher kPSK`, `${PSK} -tls1_2 -brief`], ['-state', `${OWN} ${PSK} -tls1_2 -cipher kPSK`, `${PSK} -tls1_2 -state`],
  ['-trace of ECDHE-PSK', `${OWN} ${PSK} -psk_hint indice -tls1_2 -cipher kECDHEPSK`, `${PSK} -tls1_2 -trace`], ['-debug', `${OWN} ${PSK} -tls1_2 -cipher kPSK`, `${PSK} -tls1_2 -debug`],
  ['encrypt-then-mac', `${OWN} -tls1_2 -cipher AES128-SHA`, '-tls1_2 -tlsextdebug'], ['-no_etm', `${OWN} -tls1_2 -cipher AES128-SHA`, '-tls1_2 -tlsextdebug -no_etm'],
];

const realCiphers = (words: readonly string[]): string => {
  const { stdout, stderr } = spawnSync('openssl', ['ciphers', ...words], { encoding: 'utf8' });
  return masked(`${stdout}${stderr}`);
};

const withoutValues = (text: string): string[] => masked(text.replace(/Can't use SSL_get_servername\n/g, '')).replace(/has read \d+ bytes and written \d+/, 'has read R')
  .replace(/\(len=\d+\): [0-9A-F]+/g, '(len=N): X').replace(/(Random|gmt_unix_time|random_bytes|session_id|ticket|verify_data|signature)\b.*/gi, '$1').replace(/length ?= ?\d+/gi, 'length = N').replace(/^ *ed448 .*\n/gm, '')
  .replace(/^(write to|read from) .*$/gm, '$1')
  .replace(/^SSL3 alert read:warning:close notify\n/gm, '').replace(/^[0-9a-f]{4} - .*\n?/gm, '').replace(/(length|lifetime_hint)=\d+/g, '$1=N').split('\n').sort();

describe('the suites of TLS 1.2 that need no certificate, as the real openssl', () => {
  it.each(RULES)('openssl ciphers %s', async (rule) => {
    expect(masked(await run(`openssl ciphers '${rule}' 2>&1`))).toEqual(realCiphers([rule]));
  });

  it.each(LISTINGS)('openssl ciphers %s', async (options) => {
    expect(masked(await run(`openssl ciphers ${options} 2>&1`))).toEqual(realCiphers(options.split(' ')));
  });

  it.each(SERVED)('the server: %s', async (name, options, conversation) => {
    const given = name.startsWith('-debug') ? `${options} -debug` : options;
    const kept = (text: string): string => masked(text).replace(/^(write to|read from) .*$/gm, '').replace(/^[0-9a-f]{4} - .*$/gm, '').replace(/\n+/g, '\n');
    const [mine, real] = [await simulatedServer(given, conversation), await realServer(given, conversation)];
    expect(kept(mine.server)).toEqual(kept(real.server));
  }, 40000);

  it.each(MET)('the client: %s', async (_name, served, options) => {
    const port = newPort();
    await run(`cd /root; openssl s_server -accept ${port} ${served} -www`);
    const relay = await relayTo(port);
    const real = await realClient(relay.port, options, '', () => Promise.resolve());
    relay.stop();
    const mine = await run(`cd /root; openssl s_client -connect 127.0.0.1:${port} ${options} </dev/null 2>&1`);
    expect(withoutValues(mine)).toEqual(withoutValues(real));
  }, 40000);
});
