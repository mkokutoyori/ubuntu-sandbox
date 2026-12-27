/*
 * Probe - the switches of a TLS server that were read without effect: -client_renegotiation (off by default since OpenSSL 3), -no_renegotiation,
 * -prioritize_chacha, -no_anti_replay, -recv_max_early_data and -allow_no_dhe_kex, compared with a real openssl by a real s_client; and the R of the simulated
 * s_client compared with the real one. Ported from openssl-3.0.2 ssl/record/rec_layer_s3.c (no_renegotiation), ssl/record/ssl3_record.c
 * (early_data_count_ok), ssl/s3_lib.c (ssl3_choose_cipher), ssl/statem/extensions_srvr.c (tickets, key share) and apps/s_server.c.
 * Masked: what _opensslServerLab masks. Measured against the commit before (bcde75b6f, in a copy): 14 of the 20 cases fall. The 6 that pass either way are
 * witnesses of what must not move: -serverpref alone, a client that prefers AES, early data refused the second time (tickets were always used once), a common
 * group, R in TLS 1.3, and the real client stopped by its own -no_renegotiation.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { masked, newPort, OWN, prepareServer, realClient, realServer, relayTo, run, simulatedServer, talk, work, type Talk } from './_opensslServerLab';

beforeAll(async () => {
  await prepareServer();
  writeFileSync(join(work, 'early.txt'), 'early words\n');
  writeFileSync(join(work, 'long.txt'), `${'z'.repeat(3000)}\n`);
}, 120000);

const after = (first: string, ...then: readonly string[]): Talk => ({ ...talk(first), then });
const SAVED = '-sess_out s.pem';
const RESUMED = '-sess_in s.pem';
const RENEGOTIATING = '\fhello\n\fR\n\fbye\n';
const CHACHA_FIRST = '-ciphersuites TLS_CHACHA20_POLY1305_SHA256:TLS_AES_256_GCM_SHA384 -cipher ECDHE-RSA-CHACHA20-POLY1305:ECDHE-RSA-AES256-GCM-SHA384';

const SERVED: readonly (readonly [string, string, Talk])[] = [
  ['a client renegotiates', `${OWN} -tls1_2`, talk('', RENEGOTIATING)],
  ['a client renegotiates with -client_renegotiation', `${OWN} -tls1_2 -client_renegotiation`, talk('', RENEGOTIATING)],
  ['a client renegotiates with -client_renegotiation -no_renegotiation', `${OWN} -tls1_2 -client_renegotiation -no_renegotiation`, talk('', RENEGOTIATING)],
  ['a client whose own -no_renegotiation stops it', `${OWN} -tls1_2 -client_renegotiation`, talk('-no_renegotiation', RENEGOTIATING)],
  ['-prioritize_chacha', `${OWN} -serverpref -prioritize_chacha`, talk(CHACHA_FIRST)],
  ['-serverpref alone', `${OWN} -serverpref`, talk(CHACHA_FIRST)],
  ['-prioritize_chacha in TLS 1.2', `${OWN} -tls1_2 -serverpref -prioritize_chacha`, talk(`${CHACHA_FIRST} -tls1_2`)],
  ['-prioritize_chacha for a client that prefers AES', `${OWN} -tls1_2 -serverpref -prioritize_chacha`, talk('-tls1_2')],
  ['one ticket presented twice', OWN, after(SAVED, RESUMED, RESUMED)],
  ['early data presented twice', `${OWN} -early_data`, after(SAVED, `${RESUMED} -early_data early.txt`, `${RESUMED} -early_data early.txt`)],
  ['early data presented twice with -no_anti_replay', `${OWN} -early_data -no_anti_replay`, after(SAVED, `${RESUMED} -early_data early.txt`, `${RESUMED} -early_data early.txt`)],
  ['-recv_max_early_data exceeded', `${OWN} -early_data -max_early_data 16384 -recv_max_early_data 100`, after(SAVED, `${RESUMED} -early_data long.txt`)],
  ['-recv_max_early_data exceeded by refused early data', `${OWN} -early_data -max_early_data 16384 -recv_max_early_data 100`, after(SAVED, `${RESUMED} -early_data early.txt`, `${RESUMED} -early_data long.txt`)],
  ['-allow_no_dhe_kex without a common group', `${OWN} -allow_no_dhe_kex -groups P-256`, after(SAVED, `${RESUMED} -allow_no_dhe_kex -groups X25519`)],
  ['no common group without -allow_no_dhe_kex', `${OWN} -groups P-256`, after(SAVED, `${RESUMED} -allow_no_dhe_kex -groups X25519`)],
  ['-allow_no_dhe_kex with a common group', `${OWN} -allow_no_dhe_kex`, after(SAVED, `${RESUMED} -allow_no_dhe_kex`)],
];

const MET: readonly (readonly [string, string, string, string])[] = [
  ['R', '-tls1_2', '-tls1_2', 'R\n'], ['R with -client_renegotiation', '-tls1_2 -client_renegotiation', '-tls1_2', 'R\n'],
  ['R with its own -no_renegotiation', '-tls1_2 -client_renegotiation', '-tls1_2 -no_renegotiation', 'R\n'], ['R in TLS 1.3', '', '', 'R\n'],
];

const said = (text: string): string[] => masked(text.replace(/---\nPost-Handshake New Session Ticket arrived:[^]*?\n---\nread R BLOCK\n/g, '')).replace(/has read \d+ bytes and written \d+/, 'has read R').split('\n').sort();

describe('the switches of a TLS server, as the real openssl', () => {
  it.each(SERVED)('the server: %s', async (_name, options, conversation) => {
    const [mine, real] = [await simulatedServer(options, conversation), await realServer(options, conversation)];
    expect(masked(mine.server)).toEqual(masked(real.server));
  }, 60000);

  it.each(MET)('the client types %s', async (_name, served, options, input) => {
    const port = newPort();
    await run(`cd /root; openssl s_server -accept ${port} ${OWN} ${served} -www`);
    const relay = await relayTo(port);
    const real = await realClient(relay.port, options, input, () => Promise.resolve());
    relay.stop();
    const mine = await run(`cd /root; printf '${input.replace('\n', '\\n')}' | openssl s_client -connect 127.0.0.1:${port} ${options} 2>&1`);
    expect(said(mine)).toEqual(said(real));
  }, 40000);
});
