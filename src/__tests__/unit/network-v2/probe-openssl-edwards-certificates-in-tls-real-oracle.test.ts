/*
 * Probe - Ed25519 and Ed448 certificates in TLS 1.2 and 1.3, on the server and on the client, compared with a real openssl by a real s_client; and the simulated
 * s_client compared with the real one. Ported from openssl-3.0.2 ssl/ssl_lib.c (ssl_set_masks) and ssl/t1_lib.c (tls_choose_sigalg).
 * Measured against the commit before (569510524, in a copy): 13 of the 16 cases fall. The 3 that pass either way are the Ed25519 witnesses: the server in TLS
 * 1.3, and the two clients, which end the same way against the old server in TLS 1.2 (no shared cipher).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { masked, newPort, prepareServer, realClient, realServer, relayTo, run, simulatedServer, talk } from './_opensslServerLab';

beforeAll(prepareServer, 120000);

const CASES: readonly (readonly [string, string, string])[] = [
  ['Ed448 in TLS 1.3', '-cert ed448.crt -key ed448.key', ''], ['Ed448 in TLS 1.2', '-cert ed448.crt -key ed448.key', '-tls1_2'],
  ['Ed25519 in TLS 1.3', '-cert ed.crt -key ed.key', ''], ['Ed25519 in TLS 1.2', '-cert ed.crt -key ed.key', '-tls1_2'],
  ['Ed448 for a client that does not offer it', '-cert ed448.crt -key ed448.key', '-sigalgs ECDSA+SHA256'],
  ['Ed448 for a TLS 1.2 client that does not offer it', '-cert ed448.crt -key ed448.key', '-tls1_2 -sigalgs ECDSA+SHA256'],
  ['an Ed448 client certificate', '-cert srv.crt -key srv.key -Verify 1 -CAfile ed448.crt', '-cert ed448.crt -key ed448.key'],
  ['an Ed448 client certificate in TLS 1.2', '-cert srv.crt -key srv.key -Verify 1 -CAfile ed448.crt', '-tls1_2 -cert ed448.crt -key ed448.key'],
];

const said = (text: string): string[] => masked(text.replace(/---\nPost-Handshake New Session Ticket arrived:[^]*?\n---\nread R BLOCK\n/g, '')).replace(/has read \d+ bytes and written \d+/, 'has read R').split('\n').sort();

describe('Edwards certificates in TLS, as the real openssl', () => {
  it.each(CASES)('the server: %s', async (_name, served, options) => {
    const [mine, real] = [await simulatedServer(served, talk(options)), await realServer(served, talk(options))];
    expect(masked(mine.server)).toEqual(masked(real.server));
  }, 40000);

  it.each(CASES)('the client: %s', async (_name, served, options) => {
    const port = newPort();
    await run(`cd /root; openssl s_server -accept ${port} ${served} -www`);
    const relay = await relayTo(port);
    const real = await realClient(relay.port, options, '', () => Promise.resolve());
    relay.stop();
    const mine = await run(`cd /root; openssl s_client -connect 127.0.0.1:${port} ${options} </dev/null 2>&1`);
    expect(said(mine)).toEqual(said(real));
  }, 40000);
});
