/*
 * Probe - openssl s_server, compared with a real openssl serving the same files. A real s_client talks to both servers with the same options, and what each
 * server prints on its terminal is compared: connection report, verification, failures, statistics, the letters typed at the server, the answers of -www,
 * -WWW, -HTTP and -rev, and the external pre-shared key of TLS 1.3 on both sides. Ported from openssl-3.0.2 apps/s_server.c and apps/lib/s_cb.c.
 * Masked: the encoded session, the exported keys, the thread identifier, the source line numbers, the port, and the DELAY lines of -nbio, which depend on
 * the moment the bytes arrive.
 * Measured against the commit before (2097aa5cc, in a copy): 66 of the 71 cases fall. The 5 that pass either way are the ones of the simulated s_client: the
 * old server ignored -psk, so both clients met the same certificate; they hold the client to the real one now that the server answers.
 * The old command printed nothing of a connection, refused every option it did not know in silence, asked nobody for -CAfile, and invented its refusals.
 * The witness is openssl-s-server-probe (the page of -www reaches a real client), green on both sides.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { answerOf, masked, newPort, OWN, prepareServer, realClient, realServer, relayTo, run, simulatedServer, talk, type Exchange, type Talk } from './_opensslServerLab';

beforeAll(prepareServer, 120000);

const CONVERSATIONS: readonly (readonly [string, string, Talk])[] = [
  ['a client that says one line', OWN, talk()],
  ['the same in TLS 1.2', `${OWN} -tls1_2`, talk()],
  ['the authority sent with the certificate', `${OWN} -CAfile ca.crt`, talk('-CAfile ca.crt')],
  ['a client certificate required and given', `${OWN} -Verify 2 -CAfile ca.crt`, talk('-cert c.crt -key c.key')],
  ['the same in TLS 1.2', `${OWN} -Verify 2 -CAfile ca.crt`, talk('-tls1_2 -cert c.crt -key c.key')],
  ['a client certificate required and missing', `${OWN} -Verify 1 -CAfile ca.crt`, talk()],
  ['the same in TLS 1.2', `${OWN} -Verify 1 -CAfile ca.crt`, talk('-tls1_2')],
  ['a client certificate asked for and missing', `${OWN} -verify 1 -CAfile ca.crt`, talk()],
  ['a client certificate of an unknown authority, tolerated', `${OWN} -Verify 1`, talk('-cert c.crt -key c.key')],
  ['the same with -verify_return_error', `${OWN} -Verify 1 -verify_return_error`, talk('-cert c.crt -key c.key')],
  ['-verify_quiet', `${OWN} -Verify 1 -verify_quiet`, talk('-cert c.crt -key c.key')],
  ['no common version', `${OWN} -tls1_2`, talk('-tls1_3')],
  ['no common suite', `${OWN} -tls1_2 -cipher ECDHE-RSA-AES128-GCM-SHA256`, talk('-cipher AES256-SHA')],
  ['-brief', `${OWN} -brief`, talk()],
  ['-brief with a client certificate', `${OWN} -brief -Verify 1 -CAfile ca.crt -tls1_2`, talk('-cert c.crt -key c.key')],
  ['-quiet', `${OWN} -quiet`, talk()],
  ['-rev', `${OWN} -rev`, talk('', 'abc def\nCLOSE\n')],
  ['-naccept 1', `${OWN} -naccept 1`, talk()],
  ['-naccept 2, two connections resuming nothing', `${OWN} -naccept 2 -tls1_2`, talk('', 'x\n', [], 2)],
  ['-alpn', `${OWN} -alpn h2,http/1.1`, talk('-alpn http/1.1,h2')],
  ['-alpn without agreement', `${OWN} -alpn h2`, talk('-alpn foo')],
  ['-servername with the expected name', `${OWN} -servername lab.example -cert2 c.crt -key2 c.key`, talk('-servername lab.example')],
  ['-servername with another name', `${OWN} -servername lab.example -cert2 c.crt -key2 c.key`, talk('-servername other.example')],
  ['-servername_fatal with another name', `${OWN} -servername lab.example -cert2 c.crt -key2 c.key -servername_fatal`, talk('-servername other.example')],
  ['-keymatexport', `${OWN} -keymatexport lbl -keymatexportlen 12`, talk()],
  ['-keymatexport in TLS 1.2', `${OWN} -keymatexport lbl -tls1_2`, talk()],
  ['-dhparam', `${OWN} -dhparam dh.pem -tls1_2 -cipher DHE-RSA-AES128-SHA`, talk()],
  ['-no_dhe', `${OWN} -no_dhe -tls1_2`, talk('-cipher DHE-RSA-AES128-SHA')],
  ['-serverpref', `${OWN} -serverpref -tls1_2`, talk('-cipher AES128-SHA:AES256-GCM-SHA384')],
  ['the order of the client by default', `${OWN} -tls1_2`, talk('-cipher AES128-SHA:AES256-GCM-SHA384')],
  ['-sigalgs', `${OWN} -sigalgs RSA-PSS+SHA384`, talk()],
  ['-groups', `${OWN} -groups P-521:P-384`, talk()],
  ['a second certificate by -dcert', `${OWN} -dcert ec.crt -dkey ec.key`, talk('-sigalgs ECDSA+SHA256')],
  ['a second certificate by -xcert', `${OWN} -xcert ec.crt -xkey ec.key`, talk('-tls1_2 -cipher ECDHE-ECDSA-AES128-GCM-SHA256')],
  ['-no_ticket and -num_tickets', `${OWN} -no_ticket -num_tickets 1`, talk()],
  ['-id_prefix', `${OWN} -id_prefix ab -tls1_2`, talk()],
  ['-early_data without early data', `${OWN} -early_data`, talk()],
  ['-status_verbose without a responder', `${OWN} -status_verbose`, talk('-status')],
  ['-nbio', `${OWN} -nbio`, talk()],
  ['-state', `${OWN} -state`, talk()],
  ['-state in TLS 1.2 with a client certificate', `${OWN} -state -tls1_2 -Verify 1 -CAfile ca.crt`, talk('-cert c.crt -key c.key')],
  ['a resumed session', `${OWN} -tls1_2`, talk('-reconnect', '')],
  ['a pre-shared key', `${OWN} -psk 1a2b -psk_identity me -ciphersuites TLS_AES_128_GCM_SHA256`, talk('-psk 1a2b -psk_identity me -tls1_3')],
  ['a pre-shared key whose digest is not the one of the suite', `${OWN} -psk 1a2b -psk_identity me`, talk('-psk 1a2b -psk_identity me -tls1_3')],
  ['another pre-shared key', `${OWN} -psk 1a2b -psk_identity me`, talk('-psk 1a2c -psk_identity me -tls1_3')],
  ['another identity', `${OWN} -psk 1a2b -psk_identity me`, talk('-psk 1a2b -psk_identity you -tls1_3')],
  ['a client that speaks no TLS', OWN, talk('', 'x\n')],
];

const TYPED: readonly (readonly [string, string, readonly string[], string])[] = [
  ['a line, then q', '', ['from the server', 'q'], ''], ['the statistics', '', ['S', 'q'], ''], ['the statistics in TLS 1.2', '-tls1_2', ['S', 'q'], ''],
  ['Q', '', ['Q'], ''], ['r in TLS 1.3', '', ['r', 'q'], ''], ['k in TLS 1.3', '', ['k', 'q'], ''], ['K in TLS 1.2', '-tls1_2', ['K', 'q'], ''], ['c in TLS 1.2', '-tls1_2', ['c', 'q'], ''],
];

describe('openssl s_server, as the real one', () => {
  it.each(CONVERSATIONS)('%s', async (_name, options, conversation) => {
    const [mine, real] = [await simulatedServer(options, conversation), await realServer(options, conversation)];
    expect(masked(mine.server)).toEqual(masked(real.server));
  }, 40000);

  it.each(TYPED)('typed at the server: %s', async (_name, options, typed, client) => {
    const conversation = talk(client, 'hello\n', typed);
    const [mine, real] = [await simulatedServer(`${OWN} ${options}`, conversation), await realServer(`${OWN} ${options}`, conversation)];
    expect(masked(mine.server)).toEqual(masked(real.server));
  }, 40000);

  it.each([
    '-ciphersuites TLS_AES_128_GCM_SHA256 -psk 1a2b -psk_identity me', '-psk 1a2b -psk_identity me', '-ciphersuites TLS_AES_128_GCM_SHA256 -psk 1a2b -psk_identity you',
    '-ciphersuites TLS_AES_128_GCM_SHA256 -psk ffff -psk_identity me', '-brief -ciphersuites TLS_AES_128_GCM_SHA256 -psk 1a2b -psk_identity me',
  ])('the simulated s_client meets a pre-shared key as the real one: %s', async (options) => {
    const port = newPort();
    await run(`cd /root; openssl s_server -accept ${port} ${OWN} -www -psk 1a2b -psk_identity me`);
    const relay = await relayTo(port);
    const real = await realClient(relay.port, `-tls1_3 ${options}`, '', () => Promise.resolve());
    relay.stop();
    const mine = await run(`cd /root; openssl s_client -connect 127.0.0.1:${port} -tls1_3 ${options} </dev/null 2>&1`);
    const shape = (text: string): string[] => masked(text.replace(/---\nPost-Handshake New Session Ticket arrived:[^]*?\n---\nread R BLOCK\n/g, '')).replace(/has read \d+ bytes and written \d+/, 'has read R')
      .split('\n').sort();
    expect(shape(mine)).toEqual(shape(real));
  }, 40000);

  it.each([
    ['-www', 'GET / HTTP/1.0\r\n\r\n'], ['-www -tls1_2', 'GET / HTTP/1.0\r\n\r\n'], ['-www -Verify 1 -CAfile ca.crt', 'GET / HTTP/1.0\r\n\r\n'], ['-WWW', 'GET /page.html HTTP/1.0\r\n\r\n'],
    ['-WWW', 'GET /note.txt HTTP/1.0\r\n\r\n'], ['-WWW', 'GET /absent HTTP/1.0\r\n\r\n'], ['-WWW', 'GET /sub HTTP/1.0\r\n\r\n'], ['-WWW', 'GET /../x HTTP/1.0\r\n\r\n'], ['-WWW', 'GET /x\r\n\r\n'],
    ['-HTTP', 'GET /note.txt HTTP/1.0\r\n\r\n'], ['-rev', 'abc\nxyz\n'],
  ])('%s answers %j', async (options, request) => {
    const conversation = talk('-cert c.crt -key c.key -quiet', request);
    const shape = ({ client, server: said }: Exchange) => ({ answer: options === '-rev' ? client.includes('cba\nzyx') : answerOf(client), said: masked(said) });
    expect(shape(await simulatedServer(`${OWN} ${options}`, conversation))).toEqual(shape(await realServer(`${OWN} ${options}`, conversation)));
  }, 40000);
});
