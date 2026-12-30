import type { TutorialStep } from '@/labs/tutorial/engine';
import { ROOT_PASS_PHRASE } from './authorities';
import { linux, pasted, pem } from './builders';

const ALONE = 'openssl verify -no-CApath -CAfile racine.crt';

const MOUNTAIN_PROFILE = [
  '',
  '[ v3_alpage ]',
  'basicConstraints       = critical, CA:TRUE, pathlen:0',
  'keyUsage               = critical, digitalSignature, keyCertSign, cRLSign',
  'subjectKeyIdentifier   = hash',
  'authorityKeyIdentifier = keyid:always',
  'extendedKeyUsage       = serverAuth',
  'nameConstraints        = critical, @laisse',
  'authorityInfoAccess    = caIssuers;URI:http://pki.combelune.example/racine-r1.crt',
  'crlDistributionPoints  = URI:http://pki.combelune.example/racine-r1.crl',
  '',
  '[ laisse ]',
  'permitted;DNS.1 = alpage.combelune.example',
  'excluded;IP.1   = 0.0.0.0/0.0.0.0',
  'excluded;IP.2   = 0:0:0:0:0:0:0:0/0:0:0:0:0:0:0:0',
].join('\n');

const MOUNTAIN_LEAF = [
  'feuille() {',
  "  openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout $1.key -subj \"/C=FR/O=Fruitiere de Combelune/CN=$1\" -addext \"subjectAltName=$2\" 2> /dev/null |",
  '    openssl x509 -req -CA alpage.crt -CAkey alpage.key -days 90 -copy_extensions copy -out $1.crt 2> /dev/null',
  '}',
].join('\n');

export const PART_SIX_STEPS: readonly TutorialStep[] = [
  linux('ch27-maillons', 'SRV-AC', 'for nom in boutique emettrice racine; do\n  echo "== $nom"\n  openssl x509 -in $nom.crt -noout -ext subjectKeyIdentifier,authorityKeyIdentifier\ndone', [/== boutique/, /Authority Key Identifier/]),
  linux('ch27-chaine', 'SRV-AC', `${ALONE} -untrusted emettrice.crt -show_chain boutique.crt`, [/depth=2: .*Combelune Racine R1$/m, /depth=1: .*\(untrusted\)/]),
  linux('ch27-homonyme', 'SRV-AC', "mkdir -p /root/essais\nopenssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-384 -noenc -keyout /root/essais/faux.key -out /root/essais/homonyme.crt -days 30 -subj '/C=FR/O=Fruitiere de Combelune/CN=Combelune Emettrice E1' 2> /dev/null\nopenssl verify -no-CApath -CAfile /root/essais/homonyme.crt boutique.crt", [/authority and subject key identifier mismatch/]),
  linux('ch27-abime', 'SRV-AC', "openssl x509 -in boutique.crt -outform DER -out /root/essais/abime.der\nprintf '\\x00' | dd of=/root/essais/abime.der bs=1 seek=$(($(stat -c %s /root/essais/abime.der) - 1)) conv=notrunc 2> /dev/null\nopenssl x509 -inform DER -in /root/essais/abime.der -out /root/essais/abime.crt\n" + `${ALONE} -untrusted emettrice.crt /root/essais/abime.crt`, [/certificate signature failure/]),
  linux('ch27-dates', 'SRV-AC', `${ALONE} -untrusted emettrice.crt -attime $(date -d 2028-01-01 +%s) boutique.crt`, [/certificate has expired/]),
  linux('ch27-metier', 'SRV-AC', `${ALONE} -untrusted emettrice.crt -purpose sslclient boutique.crt`, [/unsupported certificate purpose/]),
  linux('ch27-nom', 'SRV-AC', `${ALONE} -untrusted emettrice.crt -verify_hostname banque.example boutique.crt\n${ALONE} -untrusted emettrice.crt -verify_hostname boutique.combelune.example boutique.crt`, [/hostname mismatch/, /^boutique\.crt: OK$/m]),
  linux('ch27-ancre', 'SRV-AC', 'openssl verify -no-CApath -CAfile emettrice.crt boutique.crt\nopenssl verify -no-CApath -CAfile emettrice.crt -partial_chain boutique.crt', [/unable to get issuer certificate/, /^boutique\.crt: OK$/m]),

  linux('ch28-trop-loin', 'SRV-AC', "cd /root/essais\nopenssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout sous.key -subj '/C=FR/O=Fruitiere de Combelune/CN=Sous-autorite' 2> /dev/null |\n  openssl x509 -req -CA ../emettrice/emettrice.crt -CAkey ../emettrice/private/emettrice.key -passin file:../emettrice/private/phrase -days 30 -extfile <(echo basicConstraints=critical,CA:TRUE) -out sous.crt 2> /dev/null\nopenssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout bout.key -subj '/CN=bout.example' 2> /dev/null |\n  openssl x509 -req -CA sous.crt -CAkey sous.key -days 30 -out bout.crt 2> /dev/null\ncat ../emettrice/emettrice.crt sous.crt > intermediaires.pem\nopenssl verify -no-CApath -CAfile ../emettrice/racine.crt -untrusted intermediaires.pem bout.crt", [/path length constraint exceeded/]),
  linux('ch28-demande', 'SRV-AC', "rm sous.* bout.* intermediaires.pem\nmkdir -m 700 /root/alpage && cd /root/alpage\nopenssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-384 -noenc -keyout alpage.key -out alpage.csr -subj '/C=FR/O=Fruitiere de Combelune/CN=Combelune Alpage A1' 2> /dev/null\ncat alpage.csr", [/BEGIN CERTIFICATE REQUEST/], { capture: { DEMANDE_A1: pem('CERTIFICATE REQUEST') } }),
  linux('ch28-profil', 'AC-RACINE', `${pasted('alpage.csr', 'DEMANDE_A1')}\ncat >> racine.cnf <<'FIN'\n${MOUNTAIN_PROFILE}\nFIN\nopenssl req -in alpage.csr -noout -verify -subject`, [/self-signature verify OK/, /Combelune Alpage A1/]),
  linux('ch28-signer', 'AC-RACINE', 'openssl ca -config racine.cnf -extensions v3_alpage -days 730 -in alpage.csr -out alpage.crt -notext', [/Database updated/i], { typed: `${ROOT_PASS_PHRASE}\ny\ny` }),
  linux('ch28-lire', 'AC-RACINE', 'openssl x509 -in alpage.crt -noout -ext nameConstraints,basicConstraints\ncat alpage.crt', [/Permitted:\s+DNS:alpage\.combelune\.example/, /Excluded:/], { capture: { CERT_A1: pem('CERTIFICATE') } }),
  linux('ch28-feuilles', 'SRV-AC', `${pasted('alpage.crt', 'CERT_A1')}\n${MOUNTAIN_LEAF}\nfeuille vaches DNS:vaches.alpage.combelune.example\nfeuille boutique DNS:boutique.combelune.example\nfeuille melange DNS:vaches.alpage.combelune.example,DNS:banque.example\nfeuille adresse IP:192.168.60.20\nls *.crt`, [/vaches\.crt/, /adresse\.crt/]),
  linux('ch28-juger', 'SRV-AC', 'for nom in vaches boutique melange adresse; do\n  openssl verify -no-CApath -CAfile ../emettrice/racine.crt -untrusted alpage.crt $nom.crt 2>&1 | grep -E "OK|lookup"\ndone', [/^vaches\.crt: OK$/m, /(permitted subtree violation[\s\S]*){2}/, /excluded subtree violation/]),

  linux('ch29-r2', 'AC-RACINE', "mkdir -p /root/racine2/private /root/racine2/emis && cd /root/racine2\ntouch index.txt\nopenssl rand -hex 16 > serial\necho 01 > crlnumber\nsed -e 's|/root/racine|/root/racine2|' -e 's|racine-r1|racine-r2|' -e 's|Racine R1|Racine R2|' ../racine/racine.cnf > racine.cnf\nopenssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-384 -aes-256-cbc -out private/racine.key", [/Verifying - Enter PEM pass phrase:/], { typed: 'Le chaudron attendra la prochaine neige\nLe chaudron attendra la prochaine neige' }),
  linux('ch29-r2-certificat', 'AC-RACINE', 'openssl req -x509 -new -config racine.cnf -extensions v3_racine -key private/racine.key -sha384 -days 7300 -out racine.crt', [/Enter pass phrase/], { typed: 'Le chaudron attendra la prochaine neige' }),
  linux('ch29-r2-demande', 'AC-RACINE', 'openssl req -new -config racine.cnf -key private/racine.key -sha384 -out racine.csr\nopenssl req -in racine.csr -noout -verify -subject', [/self-signature verify OK/, /Combelune Racine R2/], { typed: 'Le chaudron attendra la prochaine neige' }),
  linux('ch29-croiser', 'AC-RACINE', `cd /root/racine\ncat >> racine.cnf <<'FIN'\n\n[ v3_croise ]\nbasicConstraints       = critical, CA:TRUE\nkeyUsage               = critical, keyCertSign, cRLSign\nsubjectKeyIdentifier   = hash\nauthorityKeyIdentifier = keyid:always\ncrlDistributionPoints  = URI:http://pki.combelune.example/racine-r1.crl\nFIN\nopenssl ca -config racine.cnf -extensions v3_croise -days 1825 -in ../racine2/racine.csr -out ../racine2/r2-par-r1.crt -notext -batch`, [/Database updated/i], { typed: ROOT_PASS_PHRASE }),
  linux('ch29-emettrice', 'AC-RACINE', 'cd /root/racine2\nopenssl ca -config racine.cnf -extensions v3_emettrice -days 1825 -in ../racine/emettrice.csr -out e1-par-r2.crt -notext -batch', [/Database updated/i], { typed: 'Le chaudron attendra la prochaine neige' }),
  linux('ch29-comparer', 'AC-RACINE', 'for c in racine.crt r2-par-r1.crt ../racine/emettrice.crt e1-par-r2.crt; do\n  echo "== $c"\n  openssl x509 -in $c -noout -subject -issuer -ext subjectKeyIdentifier\ndone', [/== r2-par-r1\.crt\nsubject=.*Racine R2\nissuer=.*Racine R1/, /== e1-par-r2\.crt\nsubject=.*Emettrice E1\nissuer=.*Racine R2/]),
  linux('ch29-rapporter', 'AC-RACINE', 'cat racine.crt r2-par-r1.crt e1-par-r2.crt', [/BEGIN CERTIFICATE/], { capture: { CERTS_R2: /((?:-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----\s*){3})/ } }),
  linux('ch29-coller', 'SRV-AC', `mkdir -p /root/releve && cd /root/releve\ncat > trois.pem <<'FIN'\n$CERTS_R2\nFIN\nawk '/BEGIN/ { n++ } NF { print > ("c" n ".crt") }' trois.pem\nmv c1.crt racine-r2.crt; mv c2.crt r2-par-r1.crt; mv c3.crt e1-par-r2.crt; rm trois.pem\nfor c in *.crt; do echo "$c : $(openssl x509 -in $c -noout -subject)"; done`, [/e1-par-r2\.crt : subject=.*Emettrice E1/, /racine-r2\.crt : subject=.*Racine R2/]),
  linux('ch29-moderne', 'SRV-AC', 'openssl verify -no-CApath -CAfile racine-r2.crt -untrusted e1-par-r2.crt -show_chain ../emettrice/boutique.crt', [/OK$/m, /depth=2: .*Racine R2$/m]),
  linux('ch29-ancien', 'SRV-AC', 'openssl verify -no-CApath -CAfile ../emettrice/racine.crt -untrusted ../emettrice/emettrice.crt -show_chain ../emettrice/boutique.crt', [/depth=2: .*Racine R1$/m]),
  linux('ch29-detour', 'SRV-AC', 'cat e1-par-r2.crt r2-par-r1.crt > detour.pem\nopenssl verify -no-CApath -CAfile ../emettrice/racine.crt -untrusted detour.pem -show_chain ../emettrice/boutique.crt', [/depth=3: .*Racine R1$/m, /depth=2: .*Racine R2 \(untrusted\)/]),
  linux('ch29-publier', 'SRV-AC', 'for c in racine-r2 r2-par-r1 e1-par-r2; do openssl x509 -in $c.crt -outform DER -out /var/www/pki/$c.crt; done\nchmod 644 /var/www/pki/*\nls /var/www/pki', [/racine-r2\.crt/]),
  linux('ch29-exercice', 'SRV-AC', 'openssl verify -no-CApath -CAfile racine-r2.crt -untrusted ../emettrice/emettrice.crt ../emettrice/boutique.crt\ncat ../emettrice/emettrice.crt r2-par-r1.crt > essai.pem\nopenssl verify -no-CApath -CAfile racine-r2.crt -untrusted essai.pem ../emettrice/boutique.crt\ncat ../emettrice/emettrice.crt e1-par-r2.crt > essai.pem\nopenssl verify -no-CApath -CAfile racine-r2.crt -untrusted essai.pem ../emettrice/boutique.crt\ncat e1-par-r2.crt ../emettrice/emettrice.crt > essai.pem\nopenssl verify -no-CApath -CAfile racine-r2.crt -untrusted essai.pem ../emettrice/boutique.crt\nrm essai.pem', [/(?:error 20 at 1 depth lookup: unable to get local issuer certificate[\s\S]*){3}boutique\.crt: OK/]),
];
