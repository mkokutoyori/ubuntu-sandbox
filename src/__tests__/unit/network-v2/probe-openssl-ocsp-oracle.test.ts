/**
 * `openssl ocsp` (requêtes, réponses, vérification, résumé, répondeur) face à l'outil réel.
 * Chaque cas tape la même commande dans le simulateur et dans l'openssl réel de la machine (3.0.13), sur les
 * mêmes fichiers, et compare sortie, erreurs et code de retour. Le simulateur annonce 3.0.2 : là où un texte
 * a changé entre les deux versions, celui du source openssl-3.0.2 est gardé et `wording` ou la sonde le dit.
 *
 * MESURÉ : avant correctif (d47860df0), 188 des 236 cas tombent. Les 48 qui passent des deux côtés sont des TÉMOINS :
 * 29 vérifications acceptées (`-respin s1.der -CAfile ac.pem`…), 7 requêtes affichées, 6 réponses affichées,
 * 5 résumés et 1 réponse du répondeur.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { OpenSslOracle } from './_opensslOracle';

/**
 * Oracle: `openssl ocsp` compared with a transcript captured from a real OpenSSL, then the messages written by the simulator read back by it.
 * Source ported: apps/ocsp.c, crypto/ocsp/ocsp_vfy.c, ocsp_prn.c, ocsp_srv.c and ocsp_cl.c of tag openssl-3.0.2.
 *
 * Discriminated on d47860df0: 188 of 236 cases fall. The 48 that pass either way are witnesses: the text of plain SHA-1 requests and of the
 * responses without a single extension, the answers signed by the CA or by its delegated responder when every check succeeds, the summary of a
 * good certificate, `-cert` without `-issuer`, an empty request file and a plain local answer.
 */
const oracle = new OpenSslOracle();

const PROFILES: Readonly<Record<string, readonly string[]>> = {
  ac: ['basicConstraints=critical,CA:TRUE', 'keyUsage=critical,keyCertSign,cRLSign', 'subjectKeyIdentifier=hash'],
  repondeur: ['extendedKeyUsage=OCSPSigning', 'noCheck=ignored'], sansusage: ['basicConstraints=CA:FALSE'],
};

const certificate = (name: string, key: string, issuer: string | null, serial: number, profile?: string): string[] => [
  `req -new -key ${key}.pem -subj '/O=Banque/CN=${name}' -out r.csr`,
  `x509 -req -in r.csr ${issuer === null ? `-key ${key}.pem` : `-CA ${issuer}.pem -CAkey ${issuer}-k.pem`} -set_serial ${serial} -days 60 -out ${name}.pem${profile === undefined ? '' : ` -extfile ext.cnf -extensions ${profile}`}`,
];

const RESPONDER = '-index idx -CA ac.pem -rsigner rep.pem -rkey rep-k.pem';

beforeAll(() => {
  oracle.write('ext.cnf', Object.entries(PROFILES).map(([name, lines]) => `[${name}]\n${lines.join('\n')}\n`).join(''));
  oracle.prepare([
    ...['ac', 'autre', 'rep', 'sans', 'f'].map((name) => `genrsa -out ${name}-k.pem 1024`), 'ecparam -name prime256v1 -genkey -noout -out ec-k.pem',
    ...certificate('ac', 'ac-k', null, 1, 'ac'), ...certificate('autre', 'autre-k', null, 2, 'ac'), ...certificate('rep', 'rep-k', 'ac', 3, 'repondeur'),
    ...certificate('sans', 'sans-k', 'ac', 4, 'sansusage'), ...certificate('repautre', 'rep-k', 'autre', 5, 'repondeur'), ...certificate('repec', 'ec-k', 'ac', 6, 'repondeur'),
    ...['bon', 'revoque', 'perdu', 'garde', 'date', 'inconnu'].flatMap((name, index) => certificate(name, 'f-k', 'ac', 16 + index)), ...certificate('dehors', 'f-k', 'autre', 16),
    'x509 -in autre.pem -addtrust OCSPSigning -out autretrust.pem',
  ]);
  oracle.write('deux.pem', oracle.text('ac.pem') + oracle.text('autre.pem'));
  oracle.write('idx', [
    'V\t301231000000Z\t\t10\tunknown\t/CN=bon', 'R\t301231000000Z\t260101000000Z,keyCompromise\t11\tunknown\t/CN=revoque', 'R\t301231000000Z\t260101000000Z\t12\tunknown\t/CN=perdu',
    'R\t301231000000Z\t260101000000Z,holdInstruction,holdInstructionReject\t13\tunknown\t/CN=garde', 'R\t301231000000Z\t260101000000Z,CAkeyTime,20251231000000Z\t14\tunknown\t/CN=date', '',
  ].join('\n'));
  oracle.write('mauvais', 'V\tzz\n');
  oracle.write('vide.der', '');
  oracle.prepare([
    'ocsp -issuer ac.pem -cert bon.pem -no_nonce -reqout q1.der', 'ocsp -issuer ac.pem -cert bon.pem -cert revoque.pem -cert perdu.pem -cert garde.pem -cert date.pem -cert inconnu.pem -reqout q6.der',
    'ocsp -issuer ac.pem -cert bon.pem -signer f.pem -signkey f-k.pem -reqout q2.der'.replace('-signer f.pem -signkey f-k.pem', '-signer bon.pem -signkey f-k.pem -sign_other ac.pem'),
    'ocsp -issuer autre.pem -cert dehors.pem -no_nonce -reqout q3.der', 'ocsp -sha256 -issuer ac.pem -cert bon.pem -no_nonce -reqout q4.der', 'ocsp -sha512 -issuer ac.pem -serial 16 -no_nonce -reqout q5.der',
    `ocsp ${RESPONDER} -reqin q1.der -ndays 1 -respout s1.der`, `ocsp ${RESPONDER} -reqin q6.der -nmin 5 -respout s6.der`, `ocsp ${RESPONDER} -reqin q1.der -resp_no_certs -resp_key_id -respout s2.der`,
    `ocsp ${RESPONDER} -reqin q1.der -badsig -respout s3.der`, 'ocsp -index idx -CA ac.pem -rsigner sans.pem -rkey sans-k.pem -reqin q1.der -respout s4.der',
    'ocsp -index idx -CA ac.pem -rsigner repautre.pem -rkey rep-k.pem -reqin q1.der -respout s5.der', 'ocsp -index idx -CA ac.pem -rsigner ac.pem -rkey ac-k.pem -reqin q1.der -respout s7.der',
    'ocsp -index idx -CA ac.pem -rsigner repec.pem -rkey ec-k.pem -reqin q1.der -respout s8.der', `ocsp ${RESPONDER} -reqin q3.der -respout s9.der`,
    `ocsp ${RESPONDER} -rother ac.pem -reqin q5.der -rcid sha256 -rmd sha384 -rsigopt rsa_padding_mode:pss -respout s10.der`,
  ]);
  oracle.write('mal.der', Uint8Array.of(0x30, 3, 0x0a, 1, 1));
  oracle.publish();
}, 60_000);

const ASK = 'ocsp -issuer ac.pem -cert bon.pem -no_nonce';
const responses = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((number) => `s${number}.der`);
const WORDING = (text: string): string => text.replaceAll('unsuitable certificate purpose', 'unsupported certificate purpose').replace('loaded OCSP response', 'loaded OSCP response');

const NOW = Math.floor(Date.now() / 1000);

const SAME: Readonly<Record<string, readonly string[]>> = {
  'les requetes': [
    ...[1, 2, 3, 4, 5, 6].map((number) => `ocsp -reqin q${number}.der -req_text`), `${ASK} -req_text`, `${ASK} -serial 0x1F -serial 12 -serial zz`, 'ocsp -issuer ac.pem -serial 31 -no_nonce -text',
    'ocsp -cert bon.pem', 'ocsp', 'ocsp zz', `${ASK} zz`, 'ocsp -foo -issuer ac.pem -cert bon.pem', `${ASK} -sha1`, 'ocsp -sha1 -sha256 -issuer ac.pem -cert bon.pem', 'ocsp -issuer absent -cert bon.pem',
    'ocsp -issuer ac.pem -cert absent', 'ocsp -reqin absent', 'ocsp -reqin ac.pem', 'ocsp -reqin vide.der', 'ocsp -respin s1.der -nonce', `${ASK} -signer absent`, `${ASK} -signer bon.pem`, `${ASK} -signer bon.pem -signkey ac-k.pem`,
    `${ASK} -header a`, `${ASK} -url zz://a/`, `${ASK} -url http://a:99999/`, `${ASK} -out /nulle/part`, `${ASK} -reqout /nulle/part`, 'ocsp -help',
  ],
  'les reponses affichees': [...responses, 'mal.der'].flatMap((name) => [`ocsp -respin ${name} -noverify -resp_text`, `ocsp -respin ${name} -noverify -text -ignore_err`]),
  'la verification': [
    ...responses.flatMap((name) => ['', '-CAfile ac.pem', '-CAfile autre.pem', '-CAfile deux.pem', '-CAfile autretrust.pem', '-VAfile rep.pem', '-verify_other rep.pem -CAfile ac.pem', '-trust_other -verify_other deux.pem']
      .map((option) => `ocsp -respin ${name} ${option}`)),
    ...['s1.der', 's3.der', 's4.der', 's5.der', 's7.der'].flatMap((name) => ['-no_signature_verify', '-no_cert_verify', '-no_chain', '-no_cert_checks', '-no_explicit', '-no_intern', '-partial_chain', '-crl_check', `-attime ${NOW + 90 * 86400}`, '-purpose sslserver', '-x509_strict']
      .map((option) => `ocsp -respin ${name} -CAfile deux.pem ${option}`)),
    'ocsp -respin absent', 'ocsp -respin ac.pem', 'ocsp -respin mal.der', 'ocsp -respin mal.der -ignore_err', 'ocsp -respin s1.der -CAfile absent', 'ocsp -respin s1.der -VAfile absent', 'ocsp -respin s1.der -purpose zz',
  ],
  'le resume': [
    ...responses.map((name) => `${ASK} -respin ${name} -CAfile ac.pem`), ...responses.map((name) => `ocsp -issuer ac.pem -cert bon.pem -respin ${name} -CAfile ac.pem`),
    'ocsp -issuer ac.pem -cert revoque.pem -cert perdu.pem -cert garde.pem -cert date.pem -cert inconnu.pem -cert dehors.pem -no_nonce -respin s6.der -CAfile ac.pem', 'ocsp -sha256 -issuer ac.pem -cert bon.pem -no_nonce -respin s1.der -noverify',
    'ocsp -sha256 -issuer ac.pem -serial 16 -no_nonce -respin s10.der -CAfile ac.pem', 'ocsp -issuer ac.pem -serial 0x10 -no_nonce -respin s1.der -noverify', 'ocsp -issuer ac.pem -issuer rep.pem -serial 0x10 -no_nonce -respin s2.der',
  ],
  'le repondeur': [
    'ocsp -index idx -reqin q1.der', 'ocsp -index idx -CA ac.pem -rsigner absent -reqin q1.der', 'ocsp -index idx -CA absent -rsigner rep.pem -rkey rep-k.pem -reqin q1.der', 'ocsp -index absent -CA ac.pem -rsigner rep.pem -rkey rep-k.pem -reqin q1.der',
    'ocsp -index mauvais -CA ac.pem -rsigner rep.pem -rkey rep-k.pem -reqin q1.der', 'ocsp -index idx -CA ac.pem -rsigner rep.pem -rkey ac-k.pem -reqin q1.der', `ocsp ${RESPONDER} -reqin q1.der -rsigopt zz:a`, `ocsp ${RESPONDER} -reqin q1.der -rmd zz`,
    `ocsp ${RESPONDER} -reqin q1.der -rcid zz`, `ocsp ${RESPONDER} -reqin q1.der -rmd shake128`, `ocsp ${RESPONDER}`, `ocsp ${RESPONDER} -reqin q1.der`,
  ],
};

describe('openssl ocsp : meme reponse que le vrai', () => {
  for (const [title, commands] of Object.entries(SAME)) {
    describe(title, () => {
      for (const command of commands) it(command, async () => { await oracle.sameAnswer(command.replace(/ +/g, ' '), undefined, WORDING); });
    });
  }
});

describe('openssl ocsp : le vrai openssl relit ce que le simulateur ecrit', () => {
  const written = async (command: string, name: string): Promise<string> => {
    expect((await oracle.simulated(command)).status).toBe(0);
    return oracle.export(name);
  };

  it('une requete signee', async () => {
    const request = await written('ocsp -issuer ac.pem -cert bon.pem -signer bon.pem -signkey f-k.pem -sign_other ac.pem -reqout n1.der', 'n1.der');
    const shown = oracle.real(`ocsp -reqin ${request} -req_text`);
    expect(shown.status).toBe(0);
    expect(shown.out).toContain('Requestor Name: DirName:');
    expect(shown.out).toMatch(/OCSP Nonce: \n {12}0410[0-9A-F]{32}\n/);
  });

  for (const [title, options] of [['par defaut', ''], ['avec cle et sans certificat', '-resp_key_id -resp_no_certs'], ['en PSS', '-rmd sha384 -rsigopt rsa_padding_mode:pss']] as const) {
    it(`une reponse ${title}`, async () => {
      const response = await written(`ocsp ${RESPONDER} -reqin q6.der ${options} -respout n2.der`.replace(/ +/g, ' '), 'n2.der');
      const read = oracle.real(`ocsp -issuer ac.pem -cert bon.pem -cert revoque.pem -cert garde.pem -no_nonce -respin ${response} -verify_other rep.pem -CAfile ac.pem`);
      expect(read).toMatchObject({ err: 'Response verify OK\n', status: 0 });
      expect(read.out).toMatch(/bon\.pem: good[\s\S]*revoque\.pem: revoked[\s\S]*Reason: keyCompromise[\s\S]*garde\.pem: revoked[\s\S]*Reason: certificateHold/);
    });
  }
});
