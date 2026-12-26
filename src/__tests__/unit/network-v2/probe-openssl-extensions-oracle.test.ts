/**
 * Les extensions X.509v3 (écriture, affichage, refus), `x509`, `req` et `ca` face à l'outil réel.
 * Chaque cas tape la même commande dans le simulateur et dans l'openssl réel de la machine (3.0.13), sur les
 * mêmes fichiers, et compare sortie, erreurs et code de retour. Le simulateur annonce 3.0.2 : là où un texte
 * a changé entre les deux versions, celui du source openssl-3.0.2 est gardé et `wording` ou la sonde le dit.
 *
 * MESURÉ : avant correctif (d47860df0), 140 des 163 cas tombent. Les 23 qui passent des deux côtés sont des TÉMOINS :
 * affichage de `simple.pem` et `aucun.pem`, 14 refus d'extension que l'ancien moteur formulait déjà bien
 * (sections b0, b3 à b6, b8, b13, b14, b27 à b29, b40, b41, b44), `-email`, `-nocert -subject`, `-alias`,
 * `x509 -req` sans clé, et trois refus de `ca` (fichier absent, durée absente, section absente).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { OpenSslOracle } from './_opensslOracle';

/**
 * Oracle: the v3 extension builders and printers, `x509`, `req` and `ca`, compared with a transcript captured from a real OpenSSL.
 *
 * Discriminated on d47860df0: 140 of 163 cases fall. The 23 that pass either way are witnesses: two plain
 * certificates printed with -text, the fourteen lines of casse.cnf that a real machine accepts or refuses with the
 * one message the simulator already had, `-email`, `-nocert -subject`, `-alias`, and the refusals of `x509 -req`
 * without a key, `ca -config absent`, `ca -name sansjours`, `ca -extensions zz`.
 */
const oracle = new OpenSslOracle();

const EXTENSIONS = `
[complet]
basicConstraints = critical,CA:TRUE,pathlen:2
keyUsage = critical,keyCertSign,cRLSign
extendedKeyUsage = serverAuth,1.2.3.4,emailProtection,msSmartcardLogin
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid:always,issuer:always
subjectAltName = DNS:a.lan,IP:10.0.0.1,IP:2001:db8::1,email:x@y.cm,URI:http://z/,RID:1.2.3.4,dirName:dn,otherName:1.3.6.1.4.1.311.20.2.3;UTF8:jean@banque.cm,otherName:1.2.3.9;UTF8:libre
issuerAltName = URI:http://i/,email:i@y.cm
certificatePolicies = ia5org,1.2.3.4,anyPolicy,@pol
policyConstraints = requireExplicitPolicy:3,inhibitPolicyMapping:0
policyMappings = 1.2.3.4:1.2.3.5,1.2.3.6:1.2.3.7
inhibitAnyPolicy = 2
nameConstraints = critical,permitted;DNS:.banque.cm,permitted;IP:10.0.0.0/255.0.0.0,excluded;email:.mal.cm,excluded;dirName:dn
crlDistributionPoints = dp1,URI:http://crl/2.crl,dp2
freshestCRL = URI:http://crl/delta.crl
authorityInfoAccess = OCSP;URI:http://ocsp/,caIssuers;URI:http://ca/,1.2.3.4;DNS:truc
subjectInfoAccess = caRepository;URI:http://depot/
tlsfeature = status_request,status_request_v2,42
noCheck = ignored
nsCertType = client,sslCA
nsComment = "Un commentaire"
nsBaseUrl = http://base/
1.2.3.4.5 = DER:04:03:01:02:03
1.2.3.4.6 = critical,ASN1:SEQUENCE:seq
[demande]
basicConstraints = CA:FALSE
subjectAltName = DNS:q.lan,otherName:1.3.6.1.4.1.311.20.2.3;UTF8:q@b.cm
certificatePolicies = @pol
tlsfeature = status_request
[proxy]
proxyCertInfo = critical,language:id-ppl-anyLanguage,pathlen:1,policy:text:AB
[proxy2]
proxyCertInfo = @pci
[pci]
language = id-ppl-inheritAll
[simple]
subjectAltName = email:copy
authorityKeyIdentifier = keyid
[aucun]
subjectKeyIdentifier = none
authorityKeyIdentifier = none
basicConstraints = CA:FALSE
[dn]
C = CM
O = Banque
1.OU = Un
2.OU = Deux
[pol]
policyIdentifier = 1.3.5.8
CPS.1 = http://cps1/
CPS.2 = http://cps2/
userNotice.1 = @notice
[notice]
explicitText = UTF8:Texte
organization = Banque
noticeNumbers = 1,2,3
[dp1]
fullname = URI:http://crl/1.crl,DNS:x
CRLissuer = dirName:dn
reasons = keyCompromise,CACompromise
[dp2]
relativename = rel
[rel]
CN = relatif
[seq]
a = INTEGER:5
b = UTF8:ok
`;

const BROKEN: readonly (readonly [string, string])[] = [
  ['zzz', 'a'], ['crlNumber', '1'], ['CRLReason', 'x'], ['basicConstraints', 'CA:peut-etre'], ['basicConstraints', 'pathlen:x'], ['basicConstraints', 'CA'], ['keyUsage', 'rien'],
  ['subjectAltName', 'dns:a'], ['subjectAltName', 'IP:999.1.1.1'], ['subjectAltName', 'RID:zz'], ['subjectAltName', 'dirName:absent'], ['subjectAltName', 'otherName:zz'],
  ['subjectAltName', 'otherName:1.2.3;ZZ:a'], ['subjectAltName', 'DNS'], ['subjectAltName', 'a,,b'], ['certificatePolicies', '1.2.3:4'], ['certificatePolicies', '@absent'],
  ['certificatePolicies', 'zz'], ['certificatePolicies', '@polvide'], ['certificatePolicies', '@polmauvais'], ['policyConstraints', 'x:1'], ['policyConstraints', 'requireExplicitPolicy:x'],
  ['policyMappings', '1.2.3'], ['policyMappings', '1.2.3:zz'], ['inhibitAnyPolicy', 'x'], ['nameConstraints', 'DNS:a'], ['nameConstraints', 'permitted;IP:10.0.0.0'],
  ['crlDistributionPoints', 'absent'], ['authorityInfoAccess', 'OCSP'], ['authorityInfoAccess', 'zz;URI:a'], ['tlsfeature', 'zz'], ['proxyCertInfo', 'pathlen:1'],
  ['proxyCertInfo', 'language:zz'], ['proxyCertInfo', 'language:id-ppl-inheritAll,policy:text:a'], ['proxyCertInfo', 'language:id-ppl-anyLanguage,policy:a'], ['proxyCertInfo', 'zz'],
  ['1.2.3.4', 'DER:0'], ['1.2.3.4', 'DER:zz'], ['1.2.3.4', 'ASN1:ZZ:a'], ['zz', 'DER:00'], ['subjectKeyIdentifier', 'zz'], ['authorityKeyIdentifier', 'zz'], ['nsCertType', 'zz'],
  ['issuingDistributionPoint', '@idpmauvais'], ['extendedKeyUsage', 'zz'],
];

beforeAll(() => {
  oracle.write('v3.cnf', EXTENSIONS);
  oracle.write('casse.cnf', [
    ...BROKEN.map(([name, value], index) => `[b${index}]\n${name} = ${value.replace(/;/g, ';')}\n`), '[polvide]\nCPS = a', '[polmauvais]\npolicyIdentifier=1.2.3\nzz=1', '[idpmauvais]\nzz=1', '',
  ].join('\n'));
  oracle.write('ca.cnf', [
    '[ca]', 'default_ca=d', '[d]', 'new_certs_dir=.', 'database=idx', 'serial=ser', 'crlnumber=crln', 'certificate=ca.pem', 'private_key=k.pem', 'default_md=sha256',
    'default_crl_days=7', 'default_days=9', 'policy=p', 'x509_extensions=feuille', 'unique_subject=no',
    '[p]', 'countryName=optional', 'commonName=supplied', '[strict]', 'countryName=match', 'commonName=supplied', '[feuille]', 'basicConstraints=CA:FALSE',
    '[details]', 'new_certs_dir=.', 'database=idx', 'serial=ser', 'certificate=ca.pem', 'private_key=k.pem', 'default_md=sha256', 'default_days=9', 'policy=p', 'name_opt=ca_default',
    'cert_opt=ca_default', 'copy_extensions=copy', 'unique_subject=no', '[sansjours]', 'new_certs_dir=.', 'database=idx', 'serial=ser', 'certificate=ca.pem', 'private_key=k.pem',
    'default_md=sha256', 'policy=p', '[idp]', 'issuingDistributionPoint = critical,@idpsec', 'authorityKeyIdentifier=keyid,issuer', 'issuerAltName=email:a@b', '[idpsec]',
    'fullname = URI:http://crl/idp.crl', 'onlyuser = TRUE', 'indirectCRL = TRUE', 'onlysomereasons = superseded,keyCompromise', '',
  ].join('\n'));
  oracle.write('idx', [
    'V\t491231235959Z\t\t11\tunknown\t/CN=valide', 'R\t491231235959Z\t240101000000Z,keyCompromise\t12\tunknown\t/CN=revoque', 'E\t200101000000Z\t\t13\tunknown\t/CN=expire',
    'V\t200101000000Z\t\t14\tunknown\t/CN=perime', 'R\t491231235959Z\t240101000000Z,holdInstruction,holdInstructionReject\t15\tunknown\t/CN=garde',
    'R\t491231235959Z\t240101000000Z,CAkeyTime,20231201000000Z\t16\tunknown\t/CN=compromis', '',
  ].join('\n'));
  oracle.write('ser', '20\n');
  oracle.write('crln', '05\n');
  oracle.prepare([
    'genrsa -out k.pem 2048', 'genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out ec.pem',
    'req -x509 -key k.pem -subj /C=CM/O=Banque/CN=racine -days 30 -out ca.pem -addext keyUsage=critical,keyCertSign,cRLSign',
    'req -new -key ec.pem -subj /C=CM/CN=poste/emailAddress=a@b.cm -addext subjectAltName=DNS:poste.lan -addext basicConstraints=critical,CA:FALSE -out r.csr',
    'pkey -in ec.pem -pubout -out ec.pub',
    ...['complet', 'proxy', 'proxy2', 'simple', 'aucun'].map((name) => `x509 -req -in r.csr -CA ca.pem -CAkey k.pem -set_serial 7 -days 20 -extfile v3.cnf -extensions ${name} -out ${name}.pem`),
    'req -new -key ec.pem -subj /CN=q -reqexts demande -config v3.cnf -out complet.csr',
    'x509 -in ca.pem -trustout -setalias Racine -addtrust serverAuth -addtrust emailProtection -addreject clientAuth -out sure.pem',
  ]);
}, 60_000);

const COMMANDS: Readonly<Record<string, readonly string[]>> = {
  'extensions affichees': [
    ...['complet', 'proxy', 'proxy2', 'simple', 'aucun'].map((name) => `x509 -in ${name}.pem -noout -text`), 'req -in complet.csr -noout -text',
    'x509 -in complet.pem -noout -ext subjectAltName,nameConstraints', 'x509 -in complet.pem -noout -ext certificatePolicies', 'x509 -in complet.pem -noout -ext zz', 'x509 -in complet.pem -noout -ext ,',
    'x509 -in complet.pem -noout -text -certopt ext_parse', 'x509 -in complet.pem -noout -text -certopt ext_dump', 'x509 -in complet.pem -noout -text -certopt ext_error',
  ],
  'extensions refusees': BROKEN.map((_, index) => `x509 -req -in r.csr -key ec.pem -noout -extfile casse.cnf -extensions b${index}`),
  'x509 : affichage': [
    ...['no_header', 'no_version,no_serial', 'no_signame,no_sigdump', 'no_validity,no_subject,no_issuer', 'no_pubkey,no_extensions', 'ca_default', 'compatible', 'no_aux', 'ca_default,-no_header', 'zz']
      .map((view) => `x509 -in ca.pem -noout -text -certopt ${view}`),
    'x509 -in ca.pem -noout -ocspid', 'x509 -in complet.pem -noout -email -ocsp_uri', 'x509 -in simple.pem -noout -email', 'x509 -in complet.pem -noout -checkemail x@y.cm -checkemail z@y.cm',
    'x509 -in simple.pem -noout -checkemail A@B.CM', 'x509 -in ca.pem -noout -subject -serial -subject', 'x509 -in ca.pem -noout -dates -fingerprint -zz', 'x509 -in ca.pem -noout -serial -fingerprint -zz',
    'x509 -in complet.pem -noout -checkhost a.lan -checkip 10.0.0.1 -checkemail x@y.cm', 'x509 -in ca.pem -nocert -subject', 'x509 -in ca.pem -badsig',
  ],
  'x509 : confiance': [
    'x509 -in sure.pem', 'x509 -in sure.pem -trustout', 'x509 -in sure.pem -noout -text', 'x509 -in sure.pem -noout -alias', 'x509 -in ca.pem -noout -alias', 'x509 -in sure.pem -clrtrust -clrreject -trustout',
    'x509 -in ca.pem -trustout', 'x509 -in ca.pem -setalias x', 'x509 -in ca.pem -addtrust zz', 'x509 -in ca.pem -addreject zz', 'x509 -in sure.pem -noout -text -certopt no_aux',
    'x509 -in ca.pem -addtrust 1.2.3 -noout -text -certopt ca_default,no_extensions',
  ],
  'x509 : combinaisons refusees': [
    'x509 -new', 'x509 -new -subj /CN=a', 'x509 -new -subj a -key k.pem', 'x509 -new -in ca.pem', 'x509 -new -req', 'x509 -in ca.pem -signkey k.pem -CA ca.pem', 'x509 -req -in r.csr',
    'x509 -in ca.pem -days 5 -preserve_dates', 'x509 -in ca.pem -days -5', 'x509 -in ca.pem -copy_extensions zz', 'x509 -in ca.pem -copy_extensions copy -noout', 'x509 -in ca.pem -x509toreq',
    'x509 -in ca.pem -x509toreq -key k.pem -clrext', 'x509 -req -in r.csr -key ec.pem -clrext -copy_extensions copy', 'x509 -in ca.pem -set_serial zz', 'x509 -in ca.pem -set_serial 1 -set_serial 2',
    'x509 -in simple.pem -CA ca.pem -CAkey k.pem -set_serial 1', 'x509 -in ca.pem -force_pubkey absent', 'x509 -in ca.pem -extensions a -noout',
    'x509 -in ca.pem -set_serial 255 -noout -serial', 'x509 -in ca.pem -subj /CN=z -noout -subject -issuer', 'x509 -in ca.pem -clrext -noout -text -certopt no_sigdump',
  ],
  'x509 -x509toreq': [
    'x509 -in ca.pem -x509toreq -key k.pem', 'x509 -in ca.pem -x509toreq -key k.pem -copy_extensions copy', 'x509 -in ca.pem -x509toreq -key k.pem -copy_extensions copyall -ext keyUsage,subjectKeyIdentifier',
    'x509 -in ca.pem -x509toreq -key k.pem -extfile v3.cnf -extensions proxy', 'x509 -in ca.pem -x509toreq -key k.pem -noout -subject', 'x509 -in ca.pem -x509toreq -key k.pem -preserve_dates -outform DER',
  ],
  'req : -reqopt et -nameopt': [
    'req -in complet.csr -noout -text -reqopt no_attributes,no_pubkey', 'req -in r.csr -noout -text -reqopt no_header,no_version,no_subject', 'req -in r.csr -noout -text -reqopt ext_parse,no_sigdump',
    'req -in r.csr -noout -text -subject -nameopt multiline', 'req -in r.csr -noout -subject -nameopt compat', 'req -in r.csr -reqopt zz', 'req -new -key ec.pem -subj /CN=q -reqexts complet -config v3.cnf', 'req -in r.csr -nameopt zz',
  ],
  'ca : etat de la base': [
    'ca', 'ca -help', 'ca -config absent', 'ca -config ca.cnf -name zz -status 11', ...['11', '12', '13', 'f', '1'].map((serial) => `ca -config ca.cnf -status ${serial}`),
    'ca -config ca.cnf -crl_reason zz -revoke ca.pem', 'ca -config ca.cnf -crl_compromise zz -revoke ca.pem', 'ca -config ca.cnf -crl_hold zz -revoke ca.pem', 'ca -config ca.cnf -revoke absent',
    'ca -config ca.cnf -name sansjours -in r.csr', 'ca -config ca.cnf -policy strict -in r.csr -batch -md zz', 'ca -config ca.cnf -policy zz -in r.csr -batch', 'ca -config ca.cnf -in absent -batch',
    'ca -config ca.cnf -in r.csr -batch -startdate zz', 'ca -config ca.cnf -in r.csr -batch -enddate zz', 'ca -config ca.cnf -in r.csr -batch -extensions zz', 'ca -config ca.cnf -keyfile ec.pem -in r.csr -batch',
    'ca -config ca.cnf -gencrl -crlexts zz', 'ca -config ca.cnf -gencrl -crl_lastupdate zz', 'ca -config ca.cnf -in r.csr -outdir absent',
  ],
};

describe('openssl : extensions X.509v3, x509, req et ca comme un openssl reel', () => {
  for (const [title, commands] of Object.entries(COMMANDS)) {
    describe(title, () => {
      for (const command of commands) it(command, async () => { await oracle.sameAnswer(command); });
    });
  }
});

const withoutTime = (text: string): string => text
  .replace(/\b[A-Z][a-z]{2} [ \d]\d \d\d:\d\d:\d\d \d{4} GMT/g, 'DATE').replace(/\b\d{12}Z\b/g, 'DATE').replace(/^        [0-9a-f:]+$/gm, 'SIG')
  .replace(/-----BEGIN[\s\S]*?-----END [A-Z0-9 ]+-----/g, 'PEM').replace(/40[0-9A-F]{14}:/g, 'T:').replace(/(\.c):\d+:/g, '$1:N:');

describe('openssl ca : les memes gestes laissent la meme base que le vrai', () => {
  const steps: readonly (readonly [string, string?])[] = [
    ['ca -config ca.cnf -updatedb'], ['ca -config ca.cnf -in r.csr -out n1.pem', 'y\ny\n'], ['ca -config ca.cnf -in r.csr -out n2.pem', 'n\n'], ['ca -config ca.cnf -in r.csr -out n2.pem', 'y\nn\n'],
    ['ca -config ca.cnf -in r.csr -out n2.pem', ''], ['ca -config ca.cnf -batch -name details -in r.csr -out n3.pem'], ['ca -config ca.cnf -batch -notext -policy strict -noemailDN -infiles r.csr r.csr'],
    ['ca -config ca.cnf -revoke n1.pem -crl_compromise 20250101000000Z'], ['ca -config ca.cnf -revoke n1.pem'], ['ca -config ca.cnf -valid ca.pem'], ['ca -config ca.cnf -valid ca.pem'],
    ['ca -config ca.cnf -batch -verbose -in r.csr -subj /CN=autre -preserveDN -days 3 -out n4.pem'], ['ca -config ca.cnf -batch -ss_cert ca.pem -policy p -out n5.pem'],
    ['ca -config ca.cnf -batch -selfsign -in complet.csr -keyfile ec.pem -out n6.pem -extfile v3.cnf -extensions simple'], ['ca -config ca.cnf -gencrl -crlsec 90 -out l1.crl'],
    ['ca -config ca.cnf -gencrl -crlexts idp -out l2.crl'],
  ];

  it('messages, base, numeros et certificats', async () => {
    oracle.publish();
    for (const [command, input] of steps) {
      const real = oracle.real(command, input ?? '');
      const simulated = await oracle.simulated(command, input ?? '');
      const seen = ({ out, err, status }: typeof real) => ({ command, out: withoutTime(out), err: withoutTime(err), status });
      expect(seen(simulated)).toEqual(seen(real));
      for (const file of ['idx', 'idx.attr', 'ser', 'crln']) expect({ command, file, text: withoutTime(oracle.simulatedText(file)) }).toEqual({ command, file, text: withoutTime(oracle.text(file)) });
    }
    for (const file of ['n1', 'n3', 'n4', 'n5', 'n6']) {
      const exported = oracle.export(`${file}.pem`);
      const own = oracle.real(`x509 -in ${exported} -noout -text`).out;
      expect({ file, text: withoutTime(own) }).toEqual({ file, text: withoutTime(oracle.real(`x509 -in ${file}.pem -noout -text`).out) });
    }
    for (const file of ['l1', 'l2']) {
      const exported = oracle.export(`${file}.crl`);
      expect(oracle.real(`crl -in ${exported} -noout -CAfile ca.pem`).err).toBe('verify OK\n');
      expect(withoutTime(oracle.real(`crl -in ${exported} -noout -text`).out)).toBe(withoutTime(oracle.real(`crl -in ${file}.crl -noout -text`).out));
    }
  }, 60_000);
});

describe('openssl : ce que le simulateur emet, le vrai le lit pareil', () => {
  const emitted: readonly (readonly [string, string])[] = [
    ['x509 -req -in r.csr -CA ca.pem -CAkey k.pem -set_serial 7 -days 20 -extfile v3.cnf -extensions complet -out %', 'x509'],
    ['x509 -req -in r.csr -CA ca.pem -CAkey k.pem -set_serial 7 -copy_extensions copyall -extfile v3.cnf -extensions simple -out %', 'x509'],
    ['x509 -in ca.pem -signkey k.pem -days 3 -sha512 -out %', 'x509'], ['x509 -new -subj /CN=neuf -key ec.pem -set_serial 3 -out %', 'x509'],
    ['x509 -new -subj /CN=neuf -force_pubkey ec.pub -CA ca.pem -CAkey k.pem -set_serial 3 -extfile v3.cnf -extensions simple -out %', 'x509'],
    ['x509 -in ca.pem -signkey ec.pem -preserve_dates -clrext -set_serial 9 -out %', 'x509'], ['x509 -in complet.pem -signkey ec.pem -ext keyUsage,subjectAltName -set_serial 9 -out %', 'x509'],
    ['req -new -key ec.pem -subj /CN=q -reqexts demande -config v3.cnf -out %', 'req'], ['req -x509 -key ec.pem -subj /CN=q -set_serial 5 -extensions complet -config v3.cnf -out %', 'x509'],
    ['req -x509 -precert -key ec.pem -subj /CN=q -set_serial 5 -out %', 'x509'], ['x509 -in ca.pem -trustout -setalias z -addreject serverAuth -out %', 'x509'],
  ];
  for (const [template, reader] of emitted) {
    it(template, async () => {
      const outcome = await oracle.simulated(template.replace('%', 'emis.pem'));
      expect({ status: outcome.status, err: outcome.err }).toEqual({ status: 0, err: oracle.real(template.replace('%', 'vrai.pem')).err });
      const text = (file: string): string => withoutTime(oracle.real(`${reader} -in ${file} -noout -text`).out);
      expect(text(oracle.export('emis.pem'))).toBe(text('vrai.pem'));
    });
  }
});
