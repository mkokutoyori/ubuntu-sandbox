import type { TutorialStep } from '@/labs/tutorial/engine';
import { linux } from './builders';

const PLATE_CONFIG = [
  '[ req ]',
  'prompt             = no',
  'distinguished_name = titulaire',
  'x509_extensions    = plaque',
  '',
  '[ titulaire ]',
  'C  = FR',
  'O  = Fruitiere de Combelune',
  'CN = Etal du marche',
  '',
  '[ plaque ]',
  'basicConstraints = critical, CA:FALSE',
  'keyUsage         = critical, digitalSignature',
  'extendedKeyUsage = serverAuth',
  'subjectAltName   = DNS:etal.combelune.example, DNS:*.marches.combelune.example, IP:192.168.50.10',
].join('\n');

const check = (kind: string, name: string): string => `openssl x509 -in etal.crt -noout -${kind} ${name}`;

export const PART_TWO_STEPS: readonly TutorialStep[] = [
  linux('ch07-fabriquer', 'PC-ADMIN', "cd /root/atelier\nopenssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout premier.key -out premier.crt -days 30 -subj '/C=FR/O=Fruitiere de Combelune/CN=Anselme'\ncat premier.crt", [/BEGIN CERTIFICATE/]),
  linux('ch07-lire', 'PC-ADMIN', 'openssl x509 -in premier.crt -noout -text', [/Version: 3 \(0x2\)/, /Signature Algorithm: ecdsa-with-SHA256/, /CA:TRUE/]),
  linux('ch07-bout', 'PC-ADMIN', 'openssl x509 -in premier.crt -noout -subject -issuer -serial -dates\nopenssl x509 -in premier.crt -noout -fingerprint -sha256', [/^subject=/m, /^serial=/m, /^notAfter=/m, /sha256 Fingerprint=/i]),
  linux('ch07-poupees', 'PC-ADMIN', 'openssl asn1parse -in premier.crt | head -n 14', [/SEQUENCE/]),
  linux('ch07-trois-morceaux', 'PC-ADMIN', 'openssl asn1parse -in premier.crt | grep -E "d=[01] "', [/d=0/, /BIT STRING/], { capture: { TBS: /^ *(\d+):d=1 .*SEQUENCE/m, SIGNATURE: /^ *(\d+):d=1 .*BIT STRING/m } }),
  linux('ch07-a-la-main', 'PC-ADMIN', 'openssl asn1parse -in premier.crt -strparse $TBS -out contenu.der -noout\nopenssl asn1parse -in premier.crt -strparse $SIGNATURE -out signature.der -noout\nopenssl x509 -in premier.crt -noout -pubkey > premier.pub\nopenssl dgst -sha256 -verify premier.pub -signature signature.der contenu.der', [/^Verified OK$/m]),

  linux('ch08-formulaire', 'PC-ADMIN', `cat > etal.cnf <<'FIN'\n${PLATE_CONFIG}\nFIN\nopenssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout etal.key -out etal.crt -days 90 -config etal.cnf`, [/./]),
  linux('ch08-extensions', 'PC-ADMIN', 'openssl x509 -in etal.crt -noout -ext basicConstraints,keyUsage,extendedKeyUsage,subjectAltName', [/CA:FALSE/, /TLS Web Server Authentication/, /DNS:etal\.combelune\.example/]),
  linux('ch08-metiers', 'PC-ADMIN', 'openssl x509 -in etal.crt -noout -purpose | head -n 8', [/SSL server : Yes/, /SSL client : No/]),
  linux('ch08-inconnue', 'PC-ADMIN', "openssl req -x509 -key etal.key -out etrange.crt -subj '/CN=Etrange' -addext '1.2.3.4=critical,ASN1:UTF8String:pleine lune uniquement'\nopenssl verify -CAfile etrange.crt etrange.crt\nopenssl verify -ignore_critical -CAfile etrange.crt etrange.crt", [/unhandled critical extension/, /etrange\.crt: OK/]),

  linux('ch09-hotes', 'PC-ADMIN', [check('checkhost', 'etal.combelune.example'), check('checkhost', 'lons.marches.combelune.example'), check('checkhost', 'marches.combelune.example'), check('checkhost', 'place.lons.marches.combelune.example'), check('checkip', '192.168.50.10')].join('\n'), [/etal\.combelune\.example does match certificate/, /lons\.marches\.combelune\.example does match/, /marches\.combelune\.example does NOT match/, /place\.lons\.\S+ does NOT match/, /192\.168\.50\.10 does match/]),
  linux('ch09-cn', 'PC-ADMIN', "openssl req -x509 -key etal.key -out ancien.crt -subj '/CN=etal.combelune.example'\nopenssl req -x509 -key etal.key -out trompeur.crt -subj '/CN=etal.combelune.example' -addext 'subjectAltName=DNS:autre.combelune.example'\nopenssl x509 -in ancien.crt -noout -checkhost etal.combelune.example\nopenssl x509 -in trompeur.crt -noout -checkhost etal.combelune.example", [/does match/, /does NOT match/]),

  linux('ch10-der', 'PC-ADMIN', 'openssl x509 -in etal.crt -outform DER -out etal.der\nls -l etal.crt etal.der | awk \'{print $5, $9}\'\nhead -c 16 etal.der | xxd\nopenssl x509 -in etal.der -noout -subject', [/^00000000: 3082 /m, /^subject=/m]),
  linux('ch10-base64', 'PC-ADMIN', 'grep -v CERTIFICATE etal.crt | base64 -d | cmp - etal.der && echo identiques', [/^identiques$/m]),
  linux('ch10-cles', 'PC-ADMIN', 'head -n 1 etal.key\nopenssl ec -in etal.key -out etal-sec1.key\nhead -n 1 etal-sec1.key\nopenssl pkcs8 -topk8 -in etal.key -passout pass:Reblochon-non-merci -out etal-chiffree.key\nhead -n 1 etal-chiffree.key', [/BEGIN PRIVATE KEY/, /BEGIN EC PRIVATE KEY/, /BEGIN ENCRYPTED PRIVATE KEY/]),
  linux('ch10-p12', 'PC-ADMIN', 'openssl pkcs12 -export -inkey etal.key -in etal.crt -name "Etal du marche" -passout pass:Reblochon-non-merci -out etal.p12\nopenssl pkcs12 -in etal.p12 -passin pass:Reblochon-non-merci -info -nokeys', [/MAC: sha256/, /friendlyName: Etal du marche/]),
  linux('ch10-p7b', 'PC-ADMIN', 'openssl crl2pkcs7 -nocrl -certfile etal.crt -certfile premier.crt -out plateau.p7b\nhead -n 1 plateau.p7b\nopenssl pkcs7 -in plateau.p7b -print_certs -noout', [/BEGIN PKCS7/, /subject=.*Etal du marche/, /subject=.*Anselme/]),
  linux('ch10-la-paire', 'PC-ADMIN', 'openssl x509 -in etal.crt -noout -pubkey | sha256sum\nopenssl pkey -in etal.key -pubout | sha256sum\nopenssl pkey -in premier.key -pubout | sha256sum', [/^([0-9a-f]{64}) {2}-\n\1 {2}-\n(?!\1)/m]),
  linux('ch10-mystere', 'PC-ADMIN', 'mkdir mystere\ncp etal.der mystere/un; cp etal.p12 mystere/deux; cp premier.pub mystere/trois; cp plateau.p7b mystere/quatre; cp etal-chiffree.key mystere/cinq', [/^$/]),
  linux('ch10-regarder', 'PC-ADMIN', 'for f in un deux trois quatre cinq; do\n  echo "$f : $(grep -a -m 1 BEGIN mystere/$f || head -c 8 mystere/$f | xxd -p)"\ndone', [/^un : 3082[0-9a-f]{4}3082/m, /^deux : 3082[0-9a-f]{4}0201/m, /^trois : -----BEGIN PUBLIC KEY/m, /^quatre : -----BEGIN PKCS7/m, /^cinq : -----BEGIN ENCRYPTED PRIVATE KEY/m]),
  linux('ch10-ouvrir', 'PC-ADMIN', 'openssl x509 -inform DER -in mystere/un -noout -subject\nopenssl pkcs12 -in mystere/deux -passin pass:Reblochon-non-merci -nokeys | grep friendlyName\nopenssl x509 -inform DER -in mystere/un -noout -pubkey | sha256sum\nopenssl pkey -in mystere/cinq -passin pass:Reblochon-non-merci -pubout | sha256sum\nrm -r mystere', [/Etal du marche/, /([0-9a-f]{64}) {2}-\n\1 {2}-/]),
];
