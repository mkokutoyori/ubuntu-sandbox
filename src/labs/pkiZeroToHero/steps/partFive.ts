import type { TutorialStep } from '@/labs/tutorial/engine';
import { ISSUING_PASS_PHRASE, OCSP_URL, PKI_URL, signWithIssuing } from './authorities';
import { SILENT, linux, write } from './builders';

const SHOP = 'https://boutique.combelune.example/';
const WORKSHOP = 'https://artisans.combelune.example/';
const VAULT_PASSWORD = 'Cuivre-et-epicea-1904';
const RELOAD = 'nginx -t && systemctl reload nginx';
const FETCH_LISTS = ['emettrice-e1:e1', 'racine-r1:r1'].map((pair) => {
  const [published, local] = pair.split(':');
  return `curl -s ${PKI_URL}/${published}.crl | openssl crl -inform DER -out ${local}.crl`;
}).join('\n');


const PUBLISH = [
  '#!/bin/bash',
  'set -e',
  'cd /root/emettrice',
  'openssl ca -config emettrice.cnf -gencrl -out emettrice.crl -passin file:private/phrase 2> /dev/null',
  'openssl crl -in emettrice.crl -noout -CAfile emettrice.crt 2>&1 | grep -q "verify OK"',
  'openssl crl -in emettrice.crl -outform DER -out /var/www/pki/.nouvelle',
  'chmod 644 /var/www/pki/.nouvelle',
  'mv /var/www/pki/.nouvelle /var/www/pki/emettrice-e1.crl',
  'openssl crl -in emettrice.crl -noout -crlnumber -nextupdate',
].join('\n');

const RESPONDER_PROFILE = [
  '',
  '[ repondeur ]',
  'basicConstraints       = critical, CA:FALSE',
  'keyUsage               = critical, digitalSignature',
  'extendedKeyUsage       = OCSPSigning',
  'noCheck                = ignored',
  'subjectKeyIdentifier   = hash',
  'authorityKeyIdentifier = keyid:always',
].join('\n');

const RESPONDER_UNIT = [
  '[Unit]',
  'Description=Repondeur OCSP de Combelune Emettrice E1',
  'After=network.target',
  '',
  '[Service]',
  'WorkingDirectory=/root/emettrice',
  'ExecStart=/usr/bin/openssl ocsp -port 2560 -index index.txt -CA emettrice.crt -rsigner ocsp.crt -rkey private/ocsp.key -nmin 60',
  'Restart=always',
  '',
  '[Install]',
  'WantedBy=multi-user.target',
].join('\n');

const RESPONDER_SITE = [
  'server {',
  '    listen 80;',
  '    server_name ocsp.combelune.example;',
  '    location / {',
  '        proxy_pass http://127.0.0.1:2560;',
  '    }',
  '}',
].join('\n');

const REFRESH = [
  '#!/bin/bash',
  'set -e',
  'cd /etc/nginx/tls',
  'for nom in emettrice-e1 racine-r1; do',
  `  curl -sf ${PKI_URL}/$nom.crl | openssl crl -inform DER -out $nom.crl`,
  '  openssl crl -in $nom.crl -noout -CAfile chaine-clients.pem 2>&1 | grep -q "verify OK"',
  'done',
  'cat emettrice-e1.crl racine-r1.crl > revoques.pem',
  'nginx -t 2> /dev/null',
  'systemctl reload nginx',
].join('\n');

const ask = (what: string): string => `openssl ocsp -issuer emettrice.crt ${what} -url ${OCSP_URL}/`;

export const PART_FIVE_STEPS: readonly TutorialStep[] = [
  linux('ch23-avant', 'PC-ADMIN', 'scp root@srv-ac:/root/emettrice/chef.crt . > /dev/null\nopenssl verify -untrusted emettrice.crt chef.crt', [/^chef\.crt: OK$/m]),
  linux('ch23-revoquer', 'SRV-AC', 'openssl ca -config emettrice.cnf -revoke chef.crt -crl_reason cessationOfOperation', [/Revoking Certificate/, /Database updated/i], { typed: ISSUING_PASS_PHRASE }),
  linux('ch23-registre', 'SRV-AC', 'grep "Petit chef" index.txt', [/^R\t.*cessationOfOperation/m]),
  linux('ch23-rien', 'PC-ADMIN', `${FETCH_LISTS}\nopenssl verify -untrusted emettrice.crt chef.crt\nopenssl verify -untrusted emettrice.crt -crl_check -CRLfile e1.crl chef.crt`, [/^chef\.crt: OK\nchef\.crt: OK$/m]),
  linux('ch23-phrase', 'SRV-AC', 'read -rsp "Phrase de E1 : " PHRASE', [/^Phrase de E1 :/], { typed: ISSUING_PASS_PHRASE }),
  linux('ch23-menage', 'SRV-AC', 'export PHRASE\nfor nom in perime voisin orphelin metier; do\n  openssl ca -config emettrice.cnf -passin env:PHRASE -revoke /root/tp/$nom.crt -crl_reason superseded 2>&1 | grep Revoking\ndone\nunset PHRASE\nrm -r /root/tp\ncut -c 1-60 index.txt', [/(Revoking Certificate [0-9A-F]+\.\n){4}/, /^R\t/m]),
  linux('ch23-liste', 'SRV-AC', 'openssl ca -config emettrice.cnf -gencrl -out emettrice.crl\nopenssl crl -in emettrice.crl -noout -text | head -n 35', [/X509v3 CRL Number: \n\s+2/, /Revoked Certificates:/, /Cessation Of Operation/], { typed: ISSUING_PASS_PHRASE }),
  linux('ch23-publier', 'SRV-AC', 'openssl crl -in emettrice.crl -outform DER -out /var/www/pki/emettrice-e1.crl\nls -l /var/www/pki/emettrice-e1.crl', [/-rw-r--r--/]),
  linux('ch23-apres', 'PC-ADMIN', `${FETCH_LISTS.split('\n')[0]}\nopenssl verify -untrusted emettrice.crt chef.crt\nopenssl verify -untrusted emettrice.crt -crl_check -CRLfile e1.crl chef.crt`, [/^chef\.crt: OK$/m, /error 23 at 0 depth lookup: certificate revoked/]),
  linux('ch23-toute-la-chaine', 'PC-ADMIN', 'openssl verify -untrusted emettrice.crt -crl_check_all -CRLfile e1.crl boutique.crt\ncat e1.crl r1.crl > listes.pem\nopenssl verify -untrusted emettrice.crt -crl_check_all -CRLfile listes.pem boutique.crt', [/error 3 at 1 depth lookup: unable to get certificate CRL/, /^boutique\.crt: OK$/m]),
  linux('ch23-curl', 'PC-ADMIN', `curl -s --crlfile e1.crl ${SHOP} || curl -sS --crlfile e1.crl ${SHOP} 2>&1 | head -n 1\ncurl -s --crlfile listes.pem ${SHOP}`, [/unable to get certificate CRL/, /la boutique/]),
  linux('ch23-courte', 'SRV-AC', 'openssl ca -config emettrice.cnf -gencrl -crlsec 60 -out /tmp/courte.crl\nopenssl crl -in /tmp/courte.crl -noout -lastupdate -nextupdate', [/nextUpdate=/], { typed: ISSUING_PASS_PHRASE }),
  linux('ch23-perimee', 'SRV-AC', 'date\nopenssl verify -CAfile racine.crt -untrusted emettrice.crt -crl_check -CRLfile /tmp/courte.crl boutique.crt\nrm /tmp/courte.crl', [/error 12 at 0 depth lookup: CRL has expired/], { advanceMs: 120_000 }),
  linux('ch23-script', 'SRV-AC', `${write('/usr/local/sbin/publier-crl', PUBLISH)}\nchmod 700 /usr/local/sbin/publier-crl`, SILENT),
  linux('ch23-phrase-encore', 'SRV-AC', 'read -rsp "Phrase de E1 : " PHRASE', [/^Phrase de E1 :/], { typed: ISSUING_PASS_PHRASE }),
  linux('ch23-fichier', 'SRV-AC', 'echo "$PHRASE" > private/phrase\nunset PHRASE\nls -l private', [/-rw------- .* phrase$/m]),
  linux('ch23-cron', 'SRV-AC', 'publier-crl\necho "0 6 * * * root /usr/local/sbin/publier-crl | logger -t crl" > /etc/cron.d/crl\nchmod 644 /etc/cron.d/crl\ncat /etc/cron.d/crl', [/^crlNumber=0x0?4/m, /publier-crl \| logger/]),

  linux('ch23-piege', 'SRV-AC', "openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-384 -noenc -keyout /tmp/faux.key -out /tmp/faux.crt -subj '/C=FR/O=Fruitiere de Combelune/CN=Combelune Emettrice E1' 2> /dev/null\nopenssl crl -in emettrice.crl -noout -CAfile /tmp/faux.crt; echo \"code $?\"\nrm /tmp/faux.key /tmp/faux.crt", [/verify failure/, /^code 0$/m]),

  linux('ch24-certificat', 'SRV-AC', `cat >> emettrice.cnf <<'FIN'\n${RESPONDER_PROFILE}\nFIN\nopenssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout private/ocsp.key -out ocsp.csr -subj '/C=FR/O=Fruitiere de Combelune/CN=Combelune OCSP E1' 2> /dev/null\n${signWithIssuing('ocsp.csr', 'ocsp.crt', 'repondeur', ' -days 30 -passin file:private/phrase')} 2> /dev/null\nopenssl x509 -in ocsp.crt -noout -subject -enddate -ext extendedKeyUsage,noCheck`, [/OCSP Signing/, /OCSP No Check/]),
  linux('ch24-service', 'SRV-AC', `${write('/etc/systemd/system/ocsp-e1.service', RESPONDER_UNIT)}\nsystemctl daemon-reload\nsystemctl enable --now ocsp-e1\nsystemctl status ocsp-e1 --no-pager | head -n 5\nss -tlnp | grep 2560`, [/Active: active \(running\)/, /:2560 .*openssl/]),
  linux('ch24-facade', 'SRV-AC', `${write('/etc/nginx/sites-available/ocsp.conf', RESPONDER_SITE)}\nln -s /etc/nginx/sites-available/ocsp.conf /etc/nginx/sites-enabled/\n${RELOAD}`, [/test is successful/]),
  linux('ch24-bonne', 'PC-ADMIN', `openssl x509 -in boutique.crt -noout -ocsp_uri\n${ask('-cert boutique.crt')}`, [/^http:\/\/ocsp\.combelune\.example\/$/m, /^boutique\.crt: good$/m]),
  linux('ch24-revoquee', 'PC-ADMIN', ask('-cert chef.crt'), [/^chef\.crt: revoked$/m, /Reason: cessationOfOperation/]),
  linux('ch24-inconnue', 'PC-ADMIN', ask('-serial 0xC0FFEE'), [/^0xC0FFEE: unknown$/m]),
  linux('ch24-detail', 'PC-ADMIN', `${ask('-cert boutique.crt -resp_text')} 2> /dev/null | sed -n '/OCSP Response Data/,/Nonce/p'`, [/Responder Id: .*Combelune OCSP E1/, /Cert Status: good/, /OCSP Nonce/]),
  linux('ch24-absent', 'SRV-AC', 'systemctl stop ocsp-e1', SILENT),
  linux('ch24-silence', 'PC-ADMIN', `${ask('-cert boutique.crt')}\ncurl -s ${SHOP}`, [/Error querying OCSP responder/, /la boutique/]),
  linux('ch24-retour', 'SRV-AC', 'systemctl start ocsp-e1\nsystemctl is-active ocsp-e1', [/^active$/m]),

  linux('ch25-avant', 'PC-CLIENT', `curl -sS --cert-status ${SHOP}`, [/curl: \(91\) No OCSP response received/]),
  linux('ch25-agrafer', 'SRV-WEB', `sed -i '/ssl_prefer_server_ciphers/a\\\n    ssl_stapling            on;\\\n    ssl_stapling_verify     on;\\\n    ssl_trusted_certificate /etc/nginx/tls/chaine-clients.pem;' /etc/nginx/sites-available/boutique-tls.conf\ngrep -A 3 prefer /etc/nginx/sites-available/boutique-tls.conf\n${RELOAD}`, [/ssl_stapling_verify +on;/, /test is successful/]),
  linux('ch25-apres', 'PC-CLIENT', `curl -sS --cert-status ${SHOP}\nopenssl s_client -connect boutique.combelune.example:443 -servername boutique.combelune.example -status < /dev/null 2> /dev/null | grep -E "OCSP Response Status|Cert Status|Update"`, [/la boutique/, /Cert Status: good/]),

  linux('ch26-vol', 'PC-ADMIN', 'base64 -w 64 anselme.p12', [/^[A-Za-z0-9+/=\n]+$/], { capture: { SAC: /([A-Za-z0-9+/=\n]+)/ } }),
  linux('ch26-voleur', 'PC-FAUSSAIRE', `base64 -d > /root/butin.p12 <<'FIN'\n$SAC\nFIN\ncurl -s -k --cert-type P12 --cert /root/butin.p12:${VAULT_PASSWORD} ${WORKSHOP}`, [/^Bonjour CN=Anselme Vuillet/m]),
  linux('ch26-trouver', 'SRV-AC', 'grep "^V.*Anselme" index.txt\nls emis | head -n 3', [/^V\t.*CN=Anselme Vuillet$/m]),
  linux('ch26-revoquer', 'SRV-AC', `serie=$(awk -F'\\t' '/^V.*Anselme/ { print $4 }' index.txt)\nopenssl ca -config emettrice.cnf -passin file:private/phrase -revoke emis/$serie.pem -crl_reason keyCompromise\npublier-crl`, [/Database updated/i, /^crlNumber=0x0?5/m]),
  linux('ch26-toujours-la', 'PC-FAUSSAIRE', `curl -s -k --cert-type P12 --cert /root/butin.p12:${VAULT_PASSWORD} ${WORKSHOP}`, [/^Bonjour CN=Anselme Vuillet/m]),
  linux('ch26-prevenir', 'SRV-WEB', `${write('/usr/local/sbin/rafraichir-crl', REFRESH)}\nchmod 700 /usr/local/sbin/rafraichir-crl\nsed -i '/ssl_verify_depth/a\\    ssl_crl                /etc/nginx/tls/revoques.pem;\\\n    error_log              /var/log/nginx/artisans.log info;' /etc/nginx/sites-available/artisans.conf\nrafraichir-crl\necho "*/10 * * * * root /usr/local/sbin/rafraichir-crl" > /etc/cron.d/crl\ngrep -E "ssl_|error_log" /etc/nginx/sites-available/artisans.conf\nls -l /etc/nginx/tls/revoques.pem`, [/ssl_crl +\/etc\/nginx\/tls\/revoques\.pem;/, /revoques\.pem$/m]),
  linux('ch26-dehors', 'PC-FAUSSAIRE', `curl -s -k --cert-type P12 --cert /root/butin.p12:${VAULT_PASSWORD} ${WORKSHOP} | grep title`, [/400 The SSL certificate error/]),
  linux('ch26-journal', 'SRV-WEB', 'cat /var/log/nginx/artisans.log\ngrep 203.0.113.66 /var/log/nginx/access.log', [/certificate revoked/, /203\.0\.113\.66 .* 200 /, /203\.0\.113\.66 .* 400 /]),
  linux('ch26-nouvelle-cle', 'PC-ADMIN', "rm anselme.p12 anselme-tls.*\nopenssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout anselme-tls.key -out anselme-tls.csr -subj '/C=FR/O=Fruitiere de Combelune/CN=Anselme Vuillet' -addext 'subjectAltName=email:anselme@combelune.example'\nscp anselme-tls.csr root@srv-ac:/root/emettrice/", [/100%/]),
  linux('ch26-nouvelle-carte', 'SRV-AC', `${signWithIssuing('anselme-tls.csr', 'anselme-tls.crt', 'personne', ' -passin file:private/phrase')} 2> /dev/null\ngrep Anselme index.txt`, [/^R\t.*keyCompromise/m, /^V\t.*Anselme/m]),
  linux('ch26-retour', 'PC-ADMIN', `scp root@srv-ac:/root/emettrice/anselme-tls.crt . > /dev/null\ncurl -s --cert anselme-tls.crt --key anselme-tls.key ${WORKSHOP}`, [/^Bonjour CN=Anselme Vuillet/m]),
];
