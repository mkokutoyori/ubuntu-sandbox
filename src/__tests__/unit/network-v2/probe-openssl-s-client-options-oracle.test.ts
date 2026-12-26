/*
 * Probe - every s_client option that is decided before a connection exists, compared with a real openssl run on the same files. Ported from
 * openssl-3.0.2 apps/s_client.c, apps/lib/s_cb.c and apps/lib/apps.c.
 * Excluded: -CRLform DER on a PEM file, whose decoder errors come in a different order from one run of the real tool to the next.
 * Measured against the commit before (54810d2d7, in a copy): 95 of the 120 cases fall. The option list was not read, so unknown words, contradictory
 * families, unreadable files, bad TLSA records, bad sizes and bad profiles were accepted in silence. The 25 that pass either way are witnesses: valid
 * options in front of a port nobody listens on (-cert with -key, -build_chain, -sigalgs, -ciphersuites, -no_comp, -maxfraglen, -attime and the like).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { OpenSslOracle } from './_opensslOracle';

const hasOpenssl = spawnSync('openssl', ['version']).status === 0;

const wording = (text: string): string => text.replace(/^T:error:0A080106:SSL routines:gid_cb:.*\n?/gm, '');

describe.skipIf(!hasOpenssl)('openssl s_client avant toute connexion, face à un openssl réel', () => {
  let oracle: OpenSslOracle;

  beforeAll(() => {
    oracle = new OpenSslOracle();
    oracle.write('junk', 'hello\n');
    oracle.write('database', '');
    oracle.write('ca.cnf', '[ca]\ndefault_ca=d\n[d]\ndatabase=database\ndefault_md=sha256\n');
    oracle.prepare([
      'req -x509 -newkey rsa:2048 -nodes -subj /C=FR/CN=Autorite -keyout ca.key -out ca.crt -days 3650',
      'req -newkey rsa:2048 -nodes -subj /CN=client -keyout c.key -out c.csr', 'x509 -req -in c.csr -CA ca.crt -CAkey ca.key -days 900 -out c.crt',
      'genrsa -aes128 -passout pass:abcd -out e.key 2048', 'ca -gencrl -keyfile ca.key -cert ca.crt -crldays 30 -out l.crl -config ca.cnf',
    ]);
  }, 60_000);

  afterAll(() => { if (oracle) rmSync(oracle.work, { recursive: true, force: true }); });

  it.each([
    's_client -host a -unix b', 's_client -unix b -port 4', 's_client -unix b -host a', 's_client -connect 127.0.0.1:1 -unix b', 's_client -tls1_2 -tls1_3', 's_client -tls1_2 -no_tls1_3',
    's_client -no_tls1_3 -tls1_2', 's_client -no_tls1_3 -no_tls1_2 -connect 127.0.0.1:1', 's_client -4 -6 -connect 127.0.0.1:1', 's_client -connect 127.0.0.1:1 127.0.0.1:2', 's_client a b',
    's_client -noservername -servername x -connect 127.0.0.1:1', 's_client -noservername -dane_tlsa_domain x -connect 127.0.0.1:1', 's_client -tls1_3 -nextprotoneg a -connect 127.0.0.1:1',
    's_client -connect 1:2:3', 's_client -connect 127.0.0.1', 's_client -connect', 's_client -connect [::1', 's_client -proxy 127.0.0.1:1', 's_client -proxy 1:2:3 -connect a:1',
    's_client -bind 1:2:3 -connect a:1', 's_client -unix b -dtls', 's_client -sctp -connect a:1', 's_client -nextprotoneg , -connect 127.0.0.1:1', 's_client -alpn , -connect 127.0.0.1:1',
    's_client -alpn a,,b -connect 127.0.0.1:1', 's_client -pass zz -connect 127.0.0.1:1', 's_client -proxy_pass zz -connect 127.0.0.1:1', 's_client -proxy_pass pass:a -connect 127.0.0.1:1',
    's_client -cert absent -connect 127.0.0.1:1', 's_client -cert c.crt -connect 127.0.0.1:1', 's_client -cert c.crt -key absent -connect 127.0.0.1:1', 's_client -cert c.crt -key ca.key -connect 127.0.0.1:1',
    's_client -cert c.crt -key c.key -connect 127.0.0.1:1', 's_client -cert c.crt -key e.key -pass pass:zz -connect 127.0.0.1:1', 's_client -key c.key -connect 127.0.0.1:1',
    's_client -cert junk -key c.key -connect 127.0.0.1:1', 's_client -cert c.crt -key c.key -cert_chain absent -connect 127.0.0.1:1', 's_client -cert c.crt -key c.key -cert_chain junk -connect 127.0.0.1:1',
    's_client -cert c.crt -key c.key -cert_chain ca.crt -connect 127.0.0.1:1', 's_client -cert c.crt -key c.key -build_chain -connect 127.0.0.1:1',
    's_client -cert c.crt -key c.key -build_chain -CAfile ca.crt -connect 127.0.0.1:1', 's_client -cert c.crt -key c.key -build_chain -chainCAfile ca.crt -connect 127.0.0.1:1',
    's_client -CRL absent -connect 127.0.0.1:1', 's_client -CRL junk -connect 127.0.0.1:1', 's_client -CRL l.crl -connect 127.0.0.1:1', 's_client -CRLfile l.crl -connect 127.0.0.1:1',
    's_client -CAfile absent -connect 127.0.0.1:1', 's_client -CAfile junk -connect 127.0.0.1:1', 's_client -CApath absent -connect 127.0.0.1:1', 's_client -CAstore absent -connect 127.0.0.1:1',
    's_client -verifyCAfile absent -connect 127.0.0.1:1', 's_client -chainCAfile junk -connect 127.0.0.1:1', 's_client -requestCAfile absent -connect 127.0.0.1:1',
    's_client -requestCAfile junk -connect 127.0.0.1:1', 's_client -verify 3 -connect 127.0.0.1:1', 's_client -verify 0 -connect 127.0.0.1:1', 's_client -quiet -verify 3 -connect 127.0.0.1:1',
    's_client -psk zz -connect 127.0.0.1:1', 's_client -psk_session absent -connect 127.0.0.1:1', 's_client -psk_session junk -connect 127.0.0.1:1', 's_client -sess_in absent -connect 127.0.0.1:1',
    's_client -sess_in junk -connect 127.0.0.1:1', 's_client -srp_strength 1024 -connect 127.0.0.1:1', 's_client -cipher zz -connect 127.0.0.1:1', 's_client -ciphersuites zz -connect 127.0.0.1:1',
    's_client -ciphersuites TLS_AES_128_GCM_SHA256 -connect 127.0.0.1:1', 's_client -curves zz -connect 127.0.0.1:1', 's_client -groups X25519:zz -connect 127.0.0.1:1',
    's_client -sigalgs zz -connect 127.0.0.1:1', 's_client -client_sigalgs zz -connect 127.0.0.1:1', 's_client -sigalgs RSA+SHA256:rsa_pss_rsae_sha256 -connect 127.0.0.1:1',
    's_client -min_protocol zz -connect 127.0.0.1:1', 's_client -min_protocol TLSv1.3 -max_protocol TLSv1.2 -connect 127.0.0.1:1', 's_client -record_padding zz -connect 127.0.0.1:1',
    's_client -record_padding 20000 -connect 127.0.0.1:1', 's_client -named_curve X25519 -connect 127.0.0.1:1', 's_client -serverpref -connect 127.0.0.1:1',
    's_client -client_renegotiation -connect 127.0.0.1:1', 's_client -bugs -no_comp -comp -no_ticket -legacy_renegotiation -connect 127.0.0.1:1', 's_client -maxfraglen 700 -connect 127.0.0.1:1',
    's_client -maxfraglen 512 -connect 127.0.0.1:1', 's_client -max_send_frag 100 -connect 127.0.0.1:1', 's_client -max_send_frag 512 -split_send_frag 600 -connect 127.0.0.1:1',
    's_client -split_send_frag 20000 -connect 127.0.0.1:1', 's_client -max_pipelines 40 -connect 127.0.0.1:1', 's_client -use_srtp zz -connect 127.0.0.1:1',
    's_client -use_srtp SRTP_AES128_CM_SHA1_80 -connect 127.0.0.1:1', 's_client -starttls zz -connect 127.0.0.1:1', 's_client -msgfile /absent/x -connect 127.0.0.1:1',
    's_client -keylogfile /absent/x -connect 127.0.0.1:1', 's_client -dane_tlsa_rrdata zz -connect 127.0.0.1:1', 's_client -dane_tlsa_domain x -connect 127.0.0.1:1',
    's_client -dane_tlsa_domain x -dane_tlsa_rrdata zz -connect 127.0.0.1:1', 's_client -ssl_config zz -connect 127.0.0.1:1', 's_client -xcert absent -connect 127.0.0.1:1',
    's_client -xkey c.key -connect 127.0.0.1:1', 's_client -xcert c.crt -xkey c.key -connect 127.0.0.1:1', 's_client -purpose zz -connect 127.0.0.1:1', 's_client -verify_ip zz -connect 127.0.0.1:1',
    's_client -nameopt zz -connect 127.0.0.1:1', 's_client -engine zz -connect 127.0.0.1:1', 's_client -ssl_client_engine zz -connect 127.0.0.1:1', 's_client -ctlogfile absent -ct -connect 127.0.0.1:1',
    's_client -ct -connect 127.0.0.1:1', 's_client -ssl3 -connect 127.0.0.1:1', 's_client -zorg', 's_client -unix absent', 's_client -unix junk', 's_client -connect 127.0.0.1:zz',
    's_client -connect 127.0.0.1:1 -port 2', 's_client -host 127.0.0.1 -port 1', 's_client -serverinfo 10 -connect 127.0.0.1:1', 's_client -early_data absent -connect 127.0.0.1:1',
    's_client -attime 5 -no_check_time -crl_check -connect 127.0.0.1:1', 's_client -certform DER -cert c.crt -key c.key -connect 127.0.0.1:1',
    's_client -keymatexportlen 0 -connect 127.0.0.1:1', 's_client -bind 127.0.0.9 -connect 127.0.0.1:1', 's_client -bind 10.99.99.9:0 -connect 127.0.0.1:1',
    's_client -help',
  ])('openssl %s', async (command) => { await oracle.sameAnswer(command, undefined, wording); });
});
