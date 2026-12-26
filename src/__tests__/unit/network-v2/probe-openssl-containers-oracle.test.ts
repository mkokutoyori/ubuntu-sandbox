import { describe, it, beforeAll } from 'vitest';
import { OpenSslOracle } from './_opensslOracle';

const oracle = new OpenSslOracle();

beforeAll(() => {
  oracle.write('bad1.der', Uint8Array.of(0x30, 5, 2, 1, 5));
  oracle.write('bad3.der', Uint8Array.of(0x30));
  oracle.write('inf.der', Uint8Array.of(0x30, 0x80, 2, 1, 5, 4, 0, 1, 1, 0xff, 0x1e, 4, 0, 0x41, 0, 0x42, 0, 0));
  oracle.write('misc.der', Uint8Array.of(
    0x5f, 0x81, 1, 1, 5, 3, 2, 0, 0xff, 4, 3, 1, 2, 3, 0x0a, 1, 2, 2, 2, 0xff, 1, 2, 1, 0, 0xa0, 3, 2, 1, 1, 6, 1, 0x80, 1, 2, 0, 0,
  ));
  oracle.write('court', 'zzz');
  oracle.write('ca.cnf', [
    '[ca]', 'default_ca=d', '[d]', 'new_certs_dir=.', 'database=idx', 'serial=ser', 'crlnumber=crln', 'certificate=c.pem', 'private_key=k.pem',
    'default_md=sha256', 'default_crl_days=7', 'policy=p', 'crl_extensions=ce', '[p]', 'commonName=supplied', '[ce]', 'authorityKeyIdentifier=keyid', '',
  ].join('\n'));
  oracle.write('idx', '');
  oracle.write('ser', '01\n');
  oracle.write('crln', '05\n');
  oracle.write('e1', 'a = 1\n[ x\nb=2\n');
  oracle.write('e2', 'a = $zz\n');
  oracle.write('e3', 'a = ${zz\n');
  oracle.write('e4', 'a = $ENV::HOME\nb=$ENV::NOPE');
  oracle.write('e5', 'v = "un # deux"  # trois\n.include e6\nasn1=UTF8:$v \\\n${t::w}\\n$(v)\n');
  oracle.write('e6', '[t]\nw = z\nt::w = y\n[default]\n');
  oracle.write('oids.txt', '1.2.3.4.5\tbanque\tBanque de la place\n');
  oracle.write('gen.cnf', 'asn1 = SEQUENCE:corps\n[corps]\nversion = EXPLICIT:0,INTEGER:2\nnom = UTF8:Banque\nset = SET:ens\nvide = NULL\n[ens]\nb = IA5:zz\na = IA5:aa\nc = OID:1.2.3.4.5\n');
  oracle.prepare([
    'req -x509 -newkey rsa:2048 -nodes -keyout k.pem -out c.pem -subj /C=CM/O=Banque/CN=srv.lan -days 30 -addext subjectAltName=DNS:srv.lan',
    'genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out ec.pem',
    'req -new -key ec.pem -subj /CN=poste/emailAddress=a@b.cm -out r.pem',
    'req -x509 -key ec.pem -out ecc.pem -subj /CN=ec.lan -days 30', 'pkey -in k.pem -pubout -out pub.pem', 'pkey -in k.pem -aes256 -passout pass:abcd -out kenc.pem',
    "req -x509 -key k.pem -out u.pem -utf8 -days 30 -subj '/C=CM/O=Société, SA/OU=#a \"b\\\\z/CN=x+OU=k'",
    'pkcs12 -export -in c.pem -inkey k.pem -name web -out a.p12 -passout pass:abc',
    'pkcs12 -export -in c.pem -inkey k.pem -legacy -out l.p12 -passout pass:abc', 'pkcs12 -export -in c.pem -inkey k.pem -nomac -out n.p12 -passout pass:abc',
    'pkcs12 -export -in c.pem -inkey k.pem -certfile ecc.pem -LMK -keyex -CSP truc -name longuenometiquette -caname z -out x.p12 -passout pass:abc',
    'pkcs12 -export -in c.pem -inkey k.pem -keypbe NONE -certpbe NONE -macalg sha512 -out p.p12 -passout pass:abc',
    'pkcs12 -export -in c.pem -inkey k.pem -certpbe camellia-128-cbc -keypbe PBE-SHA1-2DES -iter 100 -macalg sha1 -out m.p12 -passout pass:',
    'pkcs12 -export -in c.pem -inkey k.pem -legacy -certpbe PBE-MD5-DES -keypbe PBE-SHA1-RC4-128 -out o.p12 -passout pass:abc',
    'crl2pkcs7 -nocrl -certfile c.pem -certfile ecc.pem -out p7.pem',
    'ca -config ca.cnf -gencrl -out r1.crl', 'req -new -newkey rsa:1024 -nodes -keyout v.key -subj /CN=v -out v.csr', 'ca -batch -config ca.cnf -in v.csr -days 5 -out v.pem -notext',
    'ca -config ca.cnf -revoke v.pem -crl_reason keyCompromise', 'ca -config ca.cnf -gencrl -out r2.crl', 'crl2pkcs7 -in r2.crl -certfile c.pem -outform DER -out p7crl.der',
    'nseq -toseq -in c.pem -out seq.pem',
  ]);
  oracle.write('kc.pem', `${oracle.text('k.pem')}${oracle.text('c.pem')}`);
  oracle.write('all.pem', ['pub.pem', 'k.pem', 'r2.crl', 'c.pem'].map((name) => oracle.text(name)).join(''));
  oracle.publish();
}, 60_000);

const COMMANDS: Readonly<Record<string, readonly string[]>> = {
  asn1parse: [
    'asn1parse -in c.pem', 'asn1parse -in c.pem -i', 'asn1parse -in k.pem', 'asn1parse -in r.pem -dump', 'asn1parse -in c.pem -dlimit 8',
    'asn1parse -inform DER -in misc.der', 'asn1parse -inform DER -in misc.der -dump', 'asn1parse -inform DER -in bad1.der', 'asn1parse -inform DER -in bad3.der',
    'asn1parse -inform DER -in inf.der', 'asn1parse -in c.pem -strparse 4 -i', 'asn1parse -in c.pem -strparse 9999', 'asn1parse -in c.pem -strparse 48',
    'asn1parse -in k.pem -strparse 22', 'asn1parse -in c.pem -offset 9999', 'asn1parse -in c.pem -offset 4 -length 40', 'asn1parse -in absent', 'asn1parse -in court',
    'asn1parse -strictpem -in court', 'asn1parse -strictpem -in c.pem -noout', 'asn1parse -in c.pem extra', 'asn1parse -foo', 'asn1parse -help',
    'asn1parse -inform DER -in c.pem',
  ],
  'asn1parse -genstr': [
    'asn1parse -genstr UTF8:bonjour', 'asn1parse -genstr FOO:x', 'asn1parse -genstr INTEGER:x', 'asn1parse -genstr INTEGER:-129', 'asn1parse -genstr INTEGER:0xff00',
    'asn1parse -genstr BOOL:yes', 'asn1parse -genstr BOOL:oui', 'asn1parse -genstr OID:1.2.840.113549.1.1.11', 'asn1parse -genstr OID:sha256', 'asn1parse -genstr OID:foo',
    'asn1parse -genstr EXP:1,IMP:0A,UTF8:a', 'asn1parse -genstr OCTWRAP,BITWRAP,INTEGER:3', 'asn1parse -genstr FORMAT:HEX,OCT:0102ff', 'asn1parse -genstr FORMAT:HEX,OCT:xy',
    'asn1parse -genstr FORMAT:BITLIST,BITSTR:1,5 -dump', 'asn1parse -genstr UTC:260101000000Z', 'asn1parse -genstr UTC:hier', 'asn1parse -genstr PRINTABLE:a@b',
    'asn1parse -genstr SEQUENCE:x', 'asn1parse -genstr NULL:x', 'asn1parse -genconf gen.cnf', 'asn1parse -genconf gen.cnf -oid oids.txt', 'asn1parse -genconf court',
    'asn1parse -genstr BMP:ab', 'asn1parse -genstr IMP:40,INTEGER:5', 'asn1parse -genstr EXP:1Z,INTEGER:5',
  ],
  'fichier de configuration': [
    ...['e1', 'e2', 'e3', 'e4', 'e5'].map((name) => `asn1parse -genconf ${name}`), 'req -new -key k.pem -config e2', 'x509 -in c.pem -signkey k.pem -extfile e1',
  ],
  'pkcs12 : lire': [
    'pkcs12 -in a.p12 -passin pass:abc -nodes', 'pkcs12 -in a.p12 -passin pass:abc -nodes -info', 'pkcs12 -in a.p12 -passin pass:bad -nodes', 'pkcs12 -in a.p12 -nodes',
    'pkcs12 -in a.p12 -passin pass:abc', 'pkcs12 -in a.p12 -passin pass:abc -nokeys', 'pkcs12 -in a.p12 -passin pass:abc -nocerts -nodes',
    'pkcs12 -in x.p12 -passin pass:abc -nodes -info', 'pkcs12 -in x.p12 -passin pass:abc -clcerts -nokeys', 'pkcs12 -in x.p12 -passin pass:abc -cacerts -nokeys',
    'pkcs12 -in l.p12 -passin pass:abc -nodes -info', 'pkcs12 -in l.p12 -legacy -passin pass:abc -nodes -info', 'pkcs12 -in n.p12 -passin pass:abc -nodes -info',
    'pkcs12 -in p.p12 -passin pass:abc -nodes -info', 'pkcs12 -in m.p12 -passin pass: -nodes -info', 'pkcs12 -in o.p12 -legacy -passin pass:abc -nodes -info',
    'pkcs12 -in o.p12 -passin pass:abc -noout -info', 'pkcs12 -in a.p12 -passin pass:bad -nomacver -nodes', 'pkcs12 -in k.pem -passin pass:abc', 'pkcs12 -in absent -passin pass:abc',
    'pkcs12 -in a.p12 -passin foo', 'pkcs12 -in a.p12 -passin pass:abc -nodes -foo', 'pkcs12 -in a.p12 -passin pass:abc reste', 'pkcs12 -in a.p12 -passin pass:abc -nodes -out /absent/x',
    'pkcs12 -in a.p12 -passin pass:abc -inkey z -name a -macalg md5 -iter 3 -nomac -noout', 'pkcs12 -in a.p12 -passin pass:abc -twopass',
  ],
  'pkcs12 -export : les refus': [
    'pkcs12 -export -in c.pem -inkey ec.pem -passout pass:a', 'pkcs12 -export -in k.pem -passout pass:a', 'pkcs12 -export -in absent -passout pass:a',
    'pkcs12 -export -in c.pem -passout pass:a', 'pkcs12 -export -in kc.pem -passout pass:a -info -nomacver -noenc -out q', 'pkcs12 -export -in kc.pem -passout pass:a -nokeys -nocerts',
    'pkcs12 -export -in kc.pem -passout pass:a -nocerts -out q', 'pkcs12 -export -in kc.pem -chain -passout pass:a', 'pkcs12 -export -in c.pem -inkey kenc.pem -passout pass:a -passin pass:zz',
    'pkcs12 -export -in kc.pem -passout pass:a -keypbe foo', 'pkcs12 -export -in kc.pem -passout pass:a -keypbe sha256 -out q', 'pkcs12 -export -in kc.pem -passout pass:a -macalg foo',
    'pkcs12 -export -in kc.pem -passout pass:a -certpbe PBE-SHA1-RC4-128 -out q', 'pkcs12 -export -in kc.pem -passout pass:a -certfile absent -out q',
    'pkcs12 -export -in kc.pem -passout pass:a -out /absent/q', 'pkcs12 -export -in kc.pem -passout pass:a -CAfile absent -chain -out q',
    'pkcs12 -export -in kc.pem -passout pass:a -CAfile c.pem -chain -out q', 'pkcs12 -export -in kc.pem', 'pkcs12 -export -in kc.pem -passout pass:a -twopass',
  ],
  'pkcs7, crl2pkcs7, nseq': [
    'pkcs7 -in p7.pem', 'pkcs7 -in p7.pem -print_certs', 'pkcs7 -in p7.pem -print_certs -noout', 'pkcs7 -in p7.pem -print_certs -noout -text', 'pkcs7 -in p7.pem -noout -print',
    'pkcs7 -in p7.pem -outform DER', 'pkcs7 -inform DER -in p7crl.der -print_certs', 'pkcs7 -inform DER -in p7crl.der -print -noout', 'pkcs7 -in k.pem', 'pkcs7 -inform DER -in k.pem',
    'pkcs7 -in absent', 'pkcs7 -help', 'crl2pkcs7 -nocrl -certfile c.pem', 'crl2pkcs7 -in r2.crl', 'crl2pkcs7 -in c.pem', 'crl2pkcs7 -nocrl -certfile absent', 'crl2pkcs7 -nocrl',
    'crl2pkcs7 -nocrl -certfile k.pem', 'nseq -in seq.pem', 'nseq -toseq -in c.pem', 'nseq -toseq -in k.pem', 'nseq -in k.pem',
  ],
  crl: [
    'crl -in r2.crl', 'crl -in r2.crl -noout -text', 'crl -in r1.crl -noout -text', 'crl -in r2.crl -noout -hash -hash_old -issuer -fingerprint -crlnumber -lastupdate -nextupdate -CAfile c.pem',
    'crl -in r2.crl -noout -verify', 'crl -in r2.crl -noout -CAfile ecc.pem', 'crl -in r2.crl -noout -nameopt multiline -text -issuer', 'crl -in r2.crl -noout -fingerprint -sha256',
    'crl -in r2.crl -outform DER', 'crl -in absent', 'crl -in k.pem', 'crl -in court', 'crl -in r2.crl -noout -hash', 'crl -in r2.crl -noout -dateopt iso_8601 -lastupdate', 'crl -in r2.crl -foo',
    'crl -help',
  ],
  'x509 -nameopt et -dateopt': [
    ...['oneline', 'compat', 'RFC2253', 'multiline', 'oneline,-esc_msb', 'oneline,-esc_msb,utf8,show_type', 'lname,sep_multiline,dn_rev', 'oid,sep_semi_plus_space', 'nofname', 'ca_default',
      'dump_all', 'esc_ctrl', 'foo'].map((style) => `x509 -in u.pem -noout -subject -issuer -nameopt ${style}`),
    'x509 -in u.pem -noout -text', 'x509 -in u.pem -noout -text -nameopt multiline', 'x509 -in u.pem -noout -subject -dateopt iso_8601 -dates', 'x509 -in u.pem -noout -dates -dateopt hier',
    'verify u.pem',
  ],
  storeutl: [
    'storeutl -noout all.pem', 'storeutl -crls -noout r2.crl', 'storeutl -certs -noout k.pem', 'storeutl -noout -passin pass:abc a.p12', 'storeutl -noout -passin pass:zz a.p12', 'storeutl -noout a.p12',
    'storeutl -noout -subject /CN=x c.pem', 'storeutl -certs -keys c.pem', 'storeutl -noout -issuer /CN=a c.pem', 'storeutl -noout -alias z c.pem',
    'storeutl -noout -fingerprint zz c.pem', 'storeutl -noout -fingerprint aabb c.pem', 'storeutl -noout -sha256 -fingerprint aabb c.pem', 'storeutl -noout court', 'storeutl -noout kenc.pem',
    'storeutl -noout -passin pass:abcd kenc.pem', 'storeutl', 'storeutl -foo c.pem', 'storeutl -subject x c.pem', 'storeutl -noout file:c.pem', 'storeutl absent', 'storeutl -text c.pem', 'storeutl -text k.pem',
    'storeutl -text r2.crl', 'storeutl -noout -text pub.pem', 'storeutl -help',
  ],
  'asn1parse -item': [
    'asn1parse -in c.pem -item X509', 'asn1parse -in r.pem -item X509_REQ', 'asn1parse -in k.pem -item PKCS8_PRIV_KEY_INFO', 'asn1parse -in c.pem -item X509_ALGOR',
    'asn1parse -in c.pem -item PKCS7', 'asn1parse -in c.pem -item rien', 'asn1parse -in c.pem -strparse 4 -item X509_CINF', 'asn1parse -genstr INTEGER:7 -item ASN1_INTEGER',
  ],
};

describe('openssl : les conteneurs repondent comme un openssl reel', () => {
  for (const [title, commands] of Object.entries(COMMANDS)) {
    describe(title, () => {
      for (const command of commands) it(command, async () => { await oracle.sameAnswer(command); });
    });
  }
});
