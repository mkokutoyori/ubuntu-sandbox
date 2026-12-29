import type { TutorialStep } from '@/labs/tutorial/engine';
import { ISSUING_PASS_PHRASE, signWithIssuing } from './authorities';
import { linux } from './builders';

const SHOP = 'https://boutique.combelune.example/';
const WORKSHOP = 'https://artisans.combelune.example/';
const VAULT_PASSWORD = 'Cuivre-et-epicea-1904';

const shopSite = (certificate: string, ...extra: readonly string[]): string => [
  'server {',
  '    listen 443 ssl;',
  '    server_name boutique.combelune.example;',
  `    ssl_certificate     /etc/nginx/tls/${certificate};`,
  '    ssl_certificate_key /etc/nginx/tls/boutique.key;',
  ...extra,
  '    root /var/www/site;',
  '    index index.html;',
  '}',
].join('\n');

const HARDENED = [
  '    ssl_protocols TLSv1.2 TLSv1.3;',
  '    ssl_ciphers ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-ECDSA-CHACHA20-POLY1305;',
  '    ssl_prefer_server_ciphers on;',
  '    add_header Strict-Transport-Security "max-age=31536000" always;',
];

const REDIRECT = ['server {', '    listen 80 default_server;', '    server_name _;', '    return 301 https://boutique.combelune.example$request_uri;', '}'].join('\n');

const WORKSHOP_SITE = [
  'server {',
  '    listen 443 ssl;',
  '    server_name artisans.combelune.example;',
  '    ssl_certificate        /etc/nginx/tls/artisans-complet.crt;',
  '    ssl_certificate_key    /etc/nginx/tls/artisans.key;',
  '    ssl_client_certificate /etc/nginx/tls/chaine-clients.pem;',
  '    ssl_verify_client      on;',
  '    ssl_verify_depth       2;',
  '    location / {',
  '        default_type text/plain;',
  '        return 200 "Bonjour $ssl_client_s_dn\\n";',
  '    }',
  '}',
].join('\n');

const BREAKDOWNS = [
  'cd /root/emettrice',
  'demande() {',
  '  openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout /root/tp/$1.key -out /root/tp/$1.csr \\',
  '    -subj "/C=FR/O=Fruitiere de Combelune/CN=$2" -addext "subjectAltName=DNS:$2" 2> /dev/null',
  '}',
  'signe() {',
  '  openssl ca -config emettrice.cnf -batch -notext -passin env:PHRASE -in /root/tp/$1.csr -out /root/tp/$1.crt "${@:2}" 2> /dev/null',
  '}',
  'demande perime   boutique.combelune.example; signe perime   -extensions serveur -startdate 20260901000000Z -enddate 20261130000000Z',
  'demande voisin   boutik.combelune.example;   signe voisin   -extensions serveur',
  'demande orphelin boutique.combelune.example; signe orphelin -extensions serveur',
  'demande metier   boutique.combelune.example; signe metier   -extensions personne',
  'for nom in perime voisin metier; do cat emettrice.crt >> /root/tp/$nom.crt; done',
  'openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout /root/tp/test.key -out /root/tp/test.pem -days 3650 -subj "/CN=AC de test" 2> /dev/null',
  'demande inconnu  boutique.combelune.example',
  'openssl x509 -req -in /root/tp/inconnu.csr -CA /root/tp/test.pem -CAkey /root/tp/test.key -CAcreateserial -copy_extensions copy -days 90 -out /root/tp/inconnu.crt 2> /dev/null',
  'cat /root/tp/test.pem >> /root/tp/inconnu.crt',
].join('\n');

const write = (path: string, body: string): string => `cat > ${path} <<'FIN'\n${body}\nFIN`;
const SHOP_SITE_PATH = '/etc/nginx/sites-available/boutique-tls.conf';
const RELOAD = 'nginx -t && systemctl reload nginx';

export const PART_FOUR_STEPS: readonly TutorialStep[] = [
  linux('ch18-ranger', 'SRV-WEB', 'mkdir -p -m 700 /etc/nginx/tls\ninstall -m 600 boutique.key artisans.key /etc/nginx/tls/\ninstall -m 644 boutique.crt boutique-complet.crt artisans-complet.crt /etc/nginx/tls/\nls -l /etc/nginx/tls', [/-rw------- .*boutique\.key/]),
  linux('ch18-site', 'SRV-WEB', `${write(SHOP_SITE_PATH, shopSite('boutique.crt'))}\nln -s ${SHOP_SITE_PATH} /etc/nginx/sites-enabled/\n${RELOAD}\nss -tln | grep 443`, [/test is successful/, /:443/]),
  linux('ch18-echec', 'PC-CLIENT', `curl ${SHOP}`, [/unable to get local issuer certificate/]),
  linux('ch18-montrer', 'PC-CLIENT', 'openssl s_client -connect boutique.combelune.example:443 -servername boutique.combelune.example < /dev/null 2>/dev/null | sed -n "/Certificate chain/,/^---/p"', [/ 0 s:.*CN = boutique\.combelune\.example/], { forbids: [/ 1 s:/] }),
  linux('ch18-chaine', 'SRV-WEB', `sed -i 's|tls/boutique.crt|tls/boutique-complet.crt|' ${SHOP_SITE_PATH}\n${RELOAD}`, [/test is successful/]),
  linux('ch18-cadenas', 'PC-CLIENT', `curl ${SHOP}`, [/^<html><body><h1>Fruitiere de Combelune - la boutique/m]),
  linux('ch18-verifier', 'PC-CLIENT', 'openssl s_client -connect boutique.combelune.example:443 -servername boutique.combelune.example -verify_hostname boutique.combelune.example -CApath /etc/ssl/certs < /dev/null 2>/dev/null | grep -E "^ [0-9] s:|^   i:|Verif"', [/ 1 s:.*Combelune Emettrice E1/, /Verification: OK/, /Verified peername: boutique\.combelune\.example/]),
  linux('ch18-imposteur', 'PC-FAUSSAIRE', "mkdir -p -m 700 /etc/nginx/tls\nopenssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout /etc/nginx/tls/boutique.key -out /etc/nginx/tls/boutique.crt -days 90 -subj '/C=FR/O=Fruitiere de Combelune/CN=boutique.combelune.example' -addext 'subjectAltName=DNS:boutique.combelune.example'\n" + write('/etc/nginx/sites-enabled/faux.conf', shopSite('boutique.crt').replace('/var/www/site', '/var/www/html')) + '\nnginx -t && systemctl reload nginx', [/test is successful/]),
  linux('ch18-imposteur-refuse', 'PC-CLIENT', `curl --resolve boutique.combelune.example:443:203.0.113.66 ${SHOP}`, [/self.signed certificate/]),

  linux('ch19-verbeux', 'PC-CLIENT', `curl -v -o /dev/null -s ${SHOP} 2>&1 | grep -E "^\\* (TLSv|SSL conn|ALPN| subject| issuer| SSL cert)"`, [/Client hello \(1\)/, /Certificate \(11\)/, /CERT verify \(15\)/, /SSL certificate verify ok/]),
  linux('ch19-parametres', 'PC-CLIENT', 'openssl s_client -connect boutique.combelune.example:443 -servername boutique.combelune.example -brief < /dev/null', [/Protocol version: TLSv1\.3/, /Ciphersuite: TLS_AES_256_GCM_SHA384/, /Server Temp Key: X25519, 253 bits/]),
  linux('ch19-douze', 'PC-CLIENT', 'openssl s_client -connect boutique.combelune.example:443 -servername boutique.combelune.example -tls1_2 -brief < /dev/null', [/Protocol version: TLSv1\.2/, /ECDHE-ECDSA/]),
  linux('ch19-capture', 'SRV-WEB', 'tcpdump -i eth0 -w /tmp/visite.pcap port 443 > /dev/null 2>&1 &', [/^\[1\] \d+$/m]),
  linux('ch19-visites', 'PC-CLIENT', `curl -s --tlsv1.3 -o /dev/null ${SHOP}\ncurl -s --tls-max 1.2 -o /dev/null ${SHOP}\necho fini`, [/^fini$/m]),
  linux('ch19-curieux', 'SRV-WEB', 'kill %1\nstrings -n 12 /tmp/visite.pcap | sort | uniq -c | grep -i combelune', [/boutique\.combelune\.example/]),

  linux('ch20-avant', 'PC-CLIENT', 'for version in tls1 tls1_1 tls1_2 tls1_3; do\n  echo -n "$version : "\n  openssl s_client -connect boutique.combelune.example:443 -servername boutique.combelune.example -$version -cipher ALL:@SECLEVEL=0 < /dev/null 2>/dev/null | grep -E "^New, TLS" || echo refuse\ndone', [/tls1_3 : New, TLSv1\.3/]),
  linux('ch20-durcir', 'SRV-WEB', `${write(SHOP_SITE_PATH, shopSite('boutique-complet.crt', ...HARDENED))}\n${write('/etc/nginx/sites-available/site.conf', REDIRECT)}\n${RELOAD}`, [/test is successful/]),
  linux('ch20-apres', 'PC-CLIENT', 'for version in tls1 tls1_1 tls1_2 tls1_3; do\n  echo -n "$version : "\n  openssl s_client -connect boutique.combelune.example:443 -servername boutique.combelune.example -$version -cipher ALL:@SECLEVEL=0 < /dev/null 2>/dev/null | grep -E "^New, TLS" || echo refuse\ndone', [/tls1 : refuse/, /tls1_1 : refuse/, /tls1_2 : New/, /tls1_3 : New/]),
  linux('ch20-panneau', 'PC-CLIENT', 'curl -sI http://boutique.combelune.example/commande | grep -E "HTTP|Location"\ncurl -sIL http://boutique.combelune.example/ | grep -E "HTTP|Strict"', [/301 Moved Permanently/, /Location: https:\/\/boutique\.combelune\.example\/commande/, /Strict-Transport-Security: max-age=31536000/]),

  linux('ch21-cle', 'PC-ADMIN', "openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout anselme-tls.key -out anselme-tls.csr -subj '/C=FR/O=Fruitiere de Combelune/CN=Anselme Vuillet' -addext 'subjectAltName=email:anselme@combelune.example'\nscp anselme-tls.csr root@srv-ac:/root/emettrice/", [/100%/]),
  linux('ch21-signer', 'SRV-AC', `${signWithIssuing('anselme-tls.csr', 'anselme-tls.crt', 'personne')} 2> /dev/null\nopenssl x509 -in anselme-tls.crt -noout -subject -ext extendedKeyUsage,subjectAltName`, [/TLS Web Client Authentication/, /email:anselme@combelune\.example/], { typed: ISSUING_PASS_PHRASE }),
  linux('ch21-livrer', 'PC-ADMIN', 'scp root@srv-ac:/root/emettrice/anselme-tls.crt root@srv-ac:/root/emettrice/chaine.pem .\nscp chaine.pem root@srv-web:/etc/nginx/tls/chaine-clients.pem', [/chaine\.pem +100%/]),
  linux('ch21-porte', 'SRV-WEB', `${write('/etc/nginx/sites-available/artisans.conf', WORKSHOP_SITE)}\nln -s /etc/nginx/sites-available/artisans.conf /etc/nginx/sites-enabled/\n${RELOAD}`, [/test is successful/]),
  linux('ch21-sans-carte', 'PC-ADMIN', `curl -s ${WORKSHOP} | grep title`, [/400 No required SSL certificate was sent/]),
  linux('ch21-avec-carte', 'PC-ADMIN', `curl -s --cert anselme-tls.crt --key anselme-tls.key ${WORKSHOP}`, [/^Bonjour CN=Anselme Vuillet,O=Fruitiere de Combelune,C=FR$/m]),
  linux('ch21-mauvais-metier', 'PC-ADMIN', `scp root@srv-web:/root/tls/boutique.key emprunt.key\ncurl -s --cert boutique.crt --key emprunt.key ${WORKSHOP} | grep title\nrm emprunt.key`, [/400 The SSL certificate error/]),
  linux('ch21-faussaire', 'PC-FAUSSAIRE', `openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout /root/faux.key -out /root/faux.crt -subj '/C=FR/O=Fruitiere de Combelune/CN=Anselme Vuillet'\ncurl -s -k --cert /root/faux.crt --key /root/faux.key ${WORKSHOP} | grep title`, [/400 The SSL certificate error/]),
  linux('ch21-coffre', 'PC-ADMIN', `openssl pkcs12 -export -inkey anselme-tls.key -in anselme-tls.crt -certfile chaine.pem -name "Anselme Vuillet" -passout pass:${VAULT_PASSWORD} -out anselme.p12\nopenssl pkcs12 -in anselme.p12 -passin pass:${VAULT_PASSWORD} -nokeys | grep subject\ncurl -s --cert-type P12 --cert anselme.p12:${VAULT_PASSWORD} ${WORKSHOP}`, [/^Bonjour CN=Anselme Vuillet/m]),
  linux('ch21-annonce', 'PC-ADMIN', 'openssl s_client -connect artisans.combelune.example:443 -servername artisans.combelune.example < /dev/null 2>/dev/null | sed -n "/Acceptable client/,/Requested/p"', [/Acceptable client certificate CA names/, /Combelune Emettrice E1/]),

  linux('ch22-phrase', 'SRV-AC', 'read -rsp "Phrase de E1 : " PHRASE', [/^Phrase de E1 :/], { typed: ISSUING_PASS_PHRASE }),
  linux('ch22-coulisses', 'SRV-AC', `export PHRASE
mkdir -p /root/tp && cat > /root/tp/preparer.sh <<'FIN'
${BREAKDOWNS}
FIN
bash /root/tp/preparer.sh
unset PHRASE
ls /root/tp/*.crt`, [/\/root\/tp\/perime\.crt/, /\/root\/tp\/metier\.crt/, /\/root\/tp\/orphelin\.crt/, /\/root\/tp\/inconnu\.crt/]),
  linux('ch22-coulisses-web', 'PC-ADMIN', `mkdir -p tp\nscp root@srv-ac:/root/tp/*.crt root@srv-ac:/root/tp/*.key tp/ > /dev/null\nssh root@srv-web mkdir -p /etc/nginx/tls/tp\nscp tp/* root@srv-web:/etc/nginx/tls/tp/ > /dev/null\nrm -r tp\necho pose`, [/^pose$/m]),
  linux('ch22-coulisses-sites', 'SRV-WEB', `port=8441\nfor nom in perime voisin orphelin metier inconnu; do\n  sed -e "s/443/$port/" -e "s|tls/boutique-complet.crt|tls/tp/$nom.crt|" -e "s|tls/boutique.key|tls/tp/$nom.key|" ${SHOP_SITE_PATH} > /etc/nginx/sites-enabled/tp-$nom.conf\n  port=$((port + 1))\ndone\n${RELOAD}`, [/test is successful/]),
  linux('ch22-symptomes', 'PC-CLIENT', 'for port in 8441 8442 8443 8444 8445; do\n  echo -n "$port : "\n  curl -sS https://boutique.combelune.example:$port/ 2>&1 | head -n 1\ndone', [/8441 : curl: \(60\).*certificate has expired/, /8442 : curl: \(60\) SSL: no alternative certificate subject name matches/, /8443 : curl: \(60\).*unable to get local issuer/, /8444 : curl: \(60\)/, /8445 : curl: \(60\).*self.signed certificate in certificate chain/]),
  linux('ch22-voir', 'PC-CLIENT', `voir() {\n  openssl s_client -connect boutique.combelune.example:$1 -servername boutique.combelune.example -showcerts < /dev/null 2>/dev/null\n}\nvoir 8441 | openssl x509 -noout -subject -dates\nvoir 8442 | openssl x509 -noout -ext subjectAltName\nvoir 8443 | grep -c BEGIN\nvoir 8444 | openssl x509 -noout -ext extendedKeyUsage\nvoir 8445 | grep -E "^ [0-9] s:|^   i:"`, [/notAfter=Nov 30/, /DNS:boutik\.combelune\.example/, /^1$/m, /TLS Web Client Authentication/, /AC de test/]),
  linux('ch22-mauvaise-cle', 'SRV-WEB', `cp /etc/nginx/sites-enabled/tp-perime.conf /root/tp-perime.bak\nsed -i 's|tls/tp/perime.crt|tls/boutique-complet.crt|' /etc/nginx/sites-enabled/tp-perime.conf\nnginx -t`, [/key values mismatch/]),
  linux('ch22-reparer', 'SRV-WEB', `sed -i -e 's|tls/tp/[a-z]*.crt|tls/boutique-complet.crt|' -e 's|tls/tp/[a-z]*.key|tls/boutique.key|' /etc/nginx/sites-enabled/tp-*.conf\n${RELOAD}`, [/test is successful/]),
  linux('ch22-bilan', 'PC-CLIENT', 'for port in 8441 8442 8443 8444 8445; do\n  curl -s -o /dev/null -w "$port : %{http_code}\\n" https://boutique.combelune.example:$port/\ndone', [/8441 : 200\n8442 : 200\n8443 : 200\n8444 : 200\n8445 : 200/]),
  linux('ch22-nettoyer', 'SRV-WEB', `rm /etc/nginx/sites-enabled/tp-*.conf /etc/nginx/tls/tp/* /root/tp-perime.bak\n${RELOAD}`, [/test is successful/]),
];
