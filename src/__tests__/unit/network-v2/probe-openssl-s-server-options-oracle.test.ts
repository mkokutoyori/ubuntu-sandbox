/*
 * Probe - every s_server option that is decided before a client arrives, compared with a real openssl run on the same files. The commands that would listen
 * bind an address the machine does not own, so both sides stop at the same place. Ported from openssl-3.0.2 apps/s_server.c, apps/lib/s_socket.c.
 * Measured against the commit before (2097aa5cc, in a copy): the 101 cases fall, the option table of the command was not read at all.
 */
import { afterAll, beforeAll, describe, it } from 'vitest';
import { rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { OpenSslOracle } from './_opensslOracle';

const hasOpenssl = spawnSync('openssl', ['version']).status === 0;

const wording = (text: string): string => text.replace(/^T:error:0A080106:SSL routines:gid_cb:.*\n?/gm, '');

describe.skipIf(!hasOpenssl)('openssl s_server before it listens, as the real one', () => {
  let oracle: OpenSslOracle;

  beforeAll(() => {
    oracle = new OpenSslOracle();
    oracle.write('junk', 'hello\n');
    oracle.write('database', '');
    oracle.write('ca.cnf', '[ca]\ndefault_ca=d\n[d]\ndatabase=database\ndefault_md=sha256\n');
    oracle.prepare([
      'req -x509 -newkey rsa:2048 -nodes -subj /C=FR/CN=Autorite -keyout ca.key -out ca.crt -days 3650',
      'req -newkey rsa:2048 -nodes -subj /CN=client -keyout c.key -out c.csr', 'x509 -req -in c.csr -CA ca.crt -CAkey ca.key -days 900 -out c.crt',
      'dhparam -out dh.pem 512', 'genrsa -aes128 -passout pass:abcd -out e.key 2048', 'ca -gencrl -keyfile ca.key -cert ca.crt -crldays 30 -out l.crl -config ca.cnf',
    ]);
  }, 60_000);

  afterAll(() => { if (oracle) rmSync(oracle.work, { recursive: true, force: true }); });

  const refused = ([
    '-cert absent', '-cert junk', '-cert c.crt -key absent', '-cert c.crt -key ca.key', '-cert c.crt -key e.key -pass pass:zz', '-cert c.crt', '-accept x:y:z',
    '-verify zz', '-tls1_2 -tls1_3', '-tls1_2 -no_tls1_3', 'extra', '-early_data -www', '-early_data -rev', '-listen', '-sendfile', '-sendfile -www', '-psk zz',
    '-status_url foo://bar', '-max_early_data -1', '-recv_max_early_data -1', '-naccept 0', '-tls1_3 -nextprotoneg a', '-www -dtls', '-unix a -dtls',
    '-stateless -dtls', '-pass zz', '-dpass zz', '-msgfile /absent/x', '-nameopt zz', '-zorg', '-help', '-ssl3 -cert absent', '-dcert absent -cert c.crt -key c.key',
    '-dcert c.crt -dkey ca.key -cert c.crt -key c.key -accept 10.99.99.9:5000', '-xcert absent',
  ] as const).map((options) => `s_server ${options}`);
  const unbound = ([
    '', '-CAfile ca.crt -Verify 3', '-verify 0 -quiet', '-brief -Verify 1', '-dhparam absent', '-dhparam junk', '-dhparam dh.pem', '-no_dhe', '-servername a',
    '-servername a -cert2 absent', '-servername a -cert2 ca.crt -key2 ca.key', '-servername a -cert2 ca.crt -key2 ca.key -id_prefix ab', '-id_prefix ab',
    '-id_prefix aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '-CAfile absent', '-CAfile junk', '-verifyCAfile absent', '-chainCAfile junk', '-CRL absent', '-CRL junk',
    '-CRL l.crl', '-alpn ,', '-alpn a,b', '-nextprotoneg ,', '-cipher zz', '-ciphersuites zz', '-curves zz', '-sigalgs zz', '-client_sigalgs zz',
    '-serverpref -prioritize_chacha -no_renegotiation', '-num_tickets 0 -no_ticket -anti_replay', '-min_protocol zz', '-max_send_frag 100', '-split_send_frag 20000',
    '-max_pipelines 40', '-use_srtp zz', '-use_srtp SRTP_AES128_CM_SHA1_80', '-keylogfile /absent/x', '-ssl_config zz', '-cert_chain absent', '-cert_chain ca.crt',
    '-build_chain', '-build_chain -CAfile ca.crt', '-xcert ca.crt -xkey ca.key', '-dcert ca.crt -dkey ca.key', '-status', '-status_file absent',
    '-keymatexport a -keymatexportlen 0', '-psk ab', '-psk ab -psk_hint h', '-psk_session absent', '-psk_session junk', '-srpvfile absent', '-context abc',
    '-no_cache', '-ext_cache', '-nbio -async', '-engine zz', '-purpose zz', '-WWW -http_server_binmode', '-rev', '-nocert', '-record_padding 20000', '-debug -quiet',
  ] as const).map((options) => `s_server -cert c.crt -key c.key -accept 10.99.99.9:5000 ${options}`);

  it.each([...refused, ...unbound, 's_server -cert c.crt -key c.key -accept 127.0.0.1:zz', 's_server -cert c.crt -key c.key -accept unknown.example:5000'])('openssl %s', async (command) => { await oracle.sameAnswer(command, undefined, wording); });
});
