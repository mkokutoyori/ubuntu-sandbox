import type { TutorialStep } from '@/labs/tutorial/engine';
import { ISSUING_CONFIG, ISSUING_PASS_PHRASE, ROOT_CONFIG, ROOT_PASS_PHRASE, signWithIssuing } from './authorities';
import { administrator, linux, pasted, pem } from './builders';

const ISSUING_REQUEST_SECTIONS = '/C=FR/O=Fruitiere de Combelune/CN=Combelune Emettrice E1';

const PKI_SITE = [
  'server {',
  '    listen 80 default_server;',
  '    server_name pki.combelune.example;',
  '    root /var/www/pki;',
  '    types {',
  '        application/pkix-cert crt;',
  '        application/pkix-crl  crl;',
  '        text/plain            txt;',
  '    }',
  '}',
].join('\n');

export const PART_THREE_STEPS: readonly TutorialStep[] = [
  linux('ch12-horloge', 'AC-RACINE', 'date\nip -br link show eth0', [/2027/, /NO-CARRIER/], { advanceMs: 86_400_000 }),
  linux('ch12-dossiers', 'AC-RACINE', 'umask 077\nmkdir -p /root/racine/private /root/racine/emis\ncd /root/racine\ntouch index.txt\nopenssl rand -hex 16 > serial\necho 01 > crlnumber\nls -l', [/drwx------ .* private$/m, /-rw------- .* serial$/m]),
  linux('ch12-reglement', 'AC-RACINE', `cat > racine.cnf <<'FIN'\n${ROOT_CONFIG}\nFIN\nwc -l racine.cnf`, [/^\d+ racine\.cnf$/m]),
  linux('ch12-cle', 'AC-RACINE', 'openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-384 -aes-256-cbc -out private/racine.key\nls -l private\nhead -n 1 private/racine.key', [/Verifying - Enter PEM pass phrase:/, /BEGIN ENCRYPTED PRIVATE KEY/], { typed: `${ROOT_PASS_PHRASE}\n${ROOT_PASS_PHRASE}` }),
  linux('ch12-racine', 'AC-RACINE', 'openssl req -x509 -new -config racine.cnf -extensions v3_racine -key private/racine.key -sha384 -days 7300 -out racine.crt', [/Enter pass phrase for private\/racine\.key:/], { typed: ROOT_PASS_PHRASE }),
  linux('ch12-lire', 'AC-RACINE', 'openssl x509 -in racine.crt -noout -subject -issuer -dates -ext basicConstraints,keyUsage', [/^subject=.*Combelune Racine R1$/m, /^issuer=.*Combelune Racine R1$/m, /CA:TRUE/, /Certificate Sign, CRL Sign/]),
  linux('ch12-empreinte', 'AC-RACINE', 'openssl x509 -in racine.crt -noout -fingerprint -sha256', [/Fingerprint=([0-9A-F:]{95})/], { capture: { EMPREINTE: /Fingerprint=([0-9A-F:]{95})/ } }),

  linux('ch13-demande', 'SRV-AC', `umask 077\nmkdir -p /root/emettrice/private /root/emettrice/emis\ncd /root/emettrice\ntouch index.txt\necho 01 > crlnumber\nopenssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-384 -sha384 -keyout private/emettrice.key -out emettrice.csr -subj '${ISSUING_REQUEST_SECTIONS}'`, [/Enter PEM pass phrase:/], { typed: `${ISSUING_PASS_PHRASE}\n${ISSUING_PASS_PHRASE}` }),
  linux('ch13-porter', 'SRV-AC', 'cat emettrice.csr', [/BEGIN CERTIFICATE REQUEST/], { capture: { DEMANDE_E1: pem('CERTIFICATE REQUEST') } }),
  linux('ch13-recevoir', 'AC-RACINE', `${pasted('emettrice.csr', 'DEMANDE_E1')}\nopenssl req -in emettrice.csr -noout -verify -subject\nopenssl req -in emettrice.csr -noout -pubkey | openssl pkey -pubin -noout -text | head -n 1`, [/self-signature verify OK/, /Combelune Emettrice E1/, /384 bit/]),
  linux('ch13-signer', 'AC-RACINE', 'openssl ca -config racine.cnf -extensions v3_emettrice -days 1825 -in emettrice.csr -out emettrice.crt -notext', [/Signature ok/, /Database updated/], { typed: `${ROOT_PASS_PHRASE}\ny\ny` }),
  linux('ch13-registre', 'AC-RACINE', 'cat index.txt\nls emis', [/^V\t.*Combelune Emettrice E1$/m]),
  linux('ch13-rapporter', 'AC-RACINE', 'cat emettrice.crt racine.crt', [/BEGIN CERTIFICATE/], { capture: { CERT_E1: pem('CERTIFICATE'), CERT_R1: /-----END CERTIFICATE-----\s+(-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----)/ } }),
  linux('ch13-coller', 'SRV-AC', `${pasted('emettrice.crt', 'CERT_E1')}\n${pasted('racine.crt', 'CERT_R1')}\nopenssl x509 -in racine.crt -noout -fingerprint -sha256`, [/Fingerprint=/]),
  linux('ch13-verifier', 'SRV-AC', 'openssl verify -CAfile racine.crt emettrice.crt\nopenssl x509 -in emettrice.crt -noout -subject -issuer -enddate -ext basicConstraints\ncat emettrice.crt racine.crt > chaine.pem', [/^emettrice\.crt: OK$/m, /pathlen:0/]),

  linux('ch14-reglement', 'SRV-AC', `cat > emettrice.cnf <<'FIN'\n${ISSUING_CONFIG}\nFIN\nwc -l emettrice.cnf`, [/emettrice\.cnf/]),
  linux('ch14-demande', 'SRV-WEB', "mkdir -p -m 700 /root/tls && cd /root/tls\numask 077\nopenssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout boutique.key -out boutique.csr -subj '/C=FR/O=Fruitiere de Combelune/CN=boutique.combelune.example' -addext 'subjectAltName=DNS:boutique.combelune.example,DNS:srv-web.combelune.example'\nls -l", [/boutique\.csr/, /-rw------- .*boutique\.key/]),
  linux('ch14-transporter', 'PC-ADMIN', 'cd /root/atelier\nscp root@srv-web:/root/tls/boutique.csr .\nscp boutique.csr root@srv-ac:/root/emettrice/', [/boutique\.csr +100%/]),
  linux('ch14-lire', 'SRV-AC', 'openssl req -in boutique.csr -noout -verify -subject\nopenssl req -in boutique.csr -noout -text | grep -A 1 "Alternative Name"', [/self-signature verify OK/, /DNS:boutique\.combelune\.example, DNS:srv-web/]),
  linux('ch14-signer', 'SRV-AC', signWithIssuing('boutique.csr', 'boutique.crt', 'serveur').replace(' -batch', ''), [/Certificate is to be certified until/, /Database updated/i], { typed: `${ISSUING_PASS_PHRASE}\ny\ny` }),
  linux('ch14-verifier', 'SRV-AC', 'openssl verify -CAfile racine.crt boutique.crt\nopenssl verify -CAfile racine.crt -untrusted emettrice.crt boutique.crt', [/unable to get local issuer certificate/, /^boutique\.crt: OK$/m]),
  linux('ch14-ambitieux', 'SRV-WEB', "openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout /tmp/chef.key -out chef.csr -subj '/C=FR/O=Fruitiere de Combelune/CN=Petit chef' -addext 'basicConstraints=critical,CA:TRUE' -addext 'subjectAltName=DNS:chef.combelune.example'\nopenssl req -new -key /tmp/chef.key -out voisin.csr -subj '/C=FR/O=Fromagerie du Voisin/CN=voisin.example'\nls *.csr", [/chef\.csr/, /voisin\.csr/]),
  linux('ch14-ambitieux-transport', 'PC-ADMIN', 'scp root@srv-web:/root/tls/chef.csr root@srv-web:/root/tls/voisin.csr .\nscp chef.csr voisin.csr root@srv-ac:/root/emettrice/', [/voisin\.csr +100%/]),
  linux('ch14-refus', 'SRV-AC', signWithIssuing('voisin.csr', 'voisin.crt', 'serveur'), [/organizationName field is different/i], { typed: ISSUING_PASS_PHRASE }),
  linux('ch14-rabaisse', 'SRV-AC', `${signWithIssuing('chef.csr', 'chef.crt', 'serveur')}\nopenssl x509 -in chef.crt -noout -subject -ext basicConstraints`, [/CA:FALSE/], { typed: ISSUING_PASS_PHRASE, forbids: [/CA:TRUE/] }),
  linux('ch14-registre', 'SRV-AC', 'cat index.txt', [/CN=boutique\.combelune\.example$/m, /CN=Petit chef$/m]),

  linux('ch15-crl-racine', 'AC-RACINE', 'openssl ca -config racine.cnf -gencrl -out racine.crl\ncat racine.crl', [/BEGIN X509 CRL/], { typed: ROOT_PASS_PHRASE, capture: { CRL_R1: pem('X509 CRL') } }),
  linux('ch15-crl-emettrice', 'SRV-AC', `${pasted('racine.crl', 'CRL_R1')}\nopenssl ca -config emettrice.cnf -gencrl -out emettrice.crl\nopenssl crl -in emettrice.crl -noout -issuer -lastupdate -nextupdate`, [/nextUpdate=/], { typed: ISSUING_PASS_PHRASE }),
  linux('ch15-vitrine', 'SRV-AC', `apt install -y nginx > /dev/null 2>&1\nmkdir -p /var/www/pki\nchmod 755 /var/www/pki\nopenssl x509 -in racine.crt -outform DER -out /var/www/pki/racine-r1.crt\nopenssl x509 -in emettrice.crt -outform DER -out /var/www/pki/emettrice-e1.crt\nopenssl crl -in racine.crl -outform DER -out /var/www/pki/racine-r1.crl\nopenssl crl -in emettrice.crl -outform DER -out /var/www/pki/emettrice-e1.crl\nchmod 644 /var/www/pki/*\nls -l /var/www/pki`, [/-rw-r--r-- .*racine-r1\.crl/]),
  linux('ch15-nginx', 'SRV-AC', `cat > /etc/nginx/sites-available/pki.conf <<'FIN'\n${PKI_SITE}\nFIN\nrm /etc/nginx/sites-enabled/default\nln -s /etc/nginx/sites-available/pki.conf /etc/nginx/sites-enabled/\nnginx -t\nsystemctl enable --now nginx\nsystemctl reload nginx`, [/test is successful/]),
  linux('ch15-visiter', 'PC-CLIENT', 'cd /root/achats\ncurl -s -o racine-r1.crt -D - http://pki.combelune.example/racine-r1.crt | grep -E "HTTP|Type"\ncurl -s -O http://pki.combelune.example/emettrice-e1.crl\nopenssl crl -inform DER -in emettrice-e1.crl -noout -text | head -n 12', [/application\/pkix-cert/, /Certificate Revocation List/, /Combelune Emettrice E1/]),

  linux('ch16-telecharger', 'PC-ADMIN', 'curl -s -o /usr/local/share/ca-certificates/combelune-r1.der http://pki.combelune.example/racine-r1.crt\ncd /usr/local/share/ca-certificates\nopenssl x509 -inform DER -in combelune-r1.der -out combelune-r1.crt\nrm combelune-r1.der\nopenssl x509 -in combelune-r1.crt -noout -fingerprint -sha256', [/Fingerprint=/]),
  linux('ch16-installer', 'PC-ADMIN', 'update-ca-certificates\nls -l /etc/ssl/certs | grep -i combelune', [/1 added, 0 removed/, /combelune-r1\.pem/]),
  linux('ch16-tester', 'PC-ADMIN', 'cd /root/atelier\nscp root@srv-ac:/root/emettrice/boutique.crt root@srv-ac:/root/emettrice/emettrice.crt .\nopenssl verify -untrusted emettrice.crt boutique.crt', [/^boutique\.crt: OK$/m]),
  linux('ch16-partout', 'PC-ADMIN', 'for serveur in srv-ac srv-web; do\n  scp /usr/local/share/ca-certificates/combelune-r1.crt root@$serveur:/usr/local/share/ca-certificates/\n  ssh root@$serveur update-ca-certificates\ndone', [/1 added[\s\S]*1 added/]),
  linux('ch16-client', 'PC-CLIENT', 'openssl x509 -inform DER -in racine-r1.crt -out /usr/local/share/ca-certificates/combelune-r1.crt\nopenssl x509 -in /usr/local/share/ca-certificates/combelune-r1.crt -noout -fingerprint -sha256\nupdate-ca-certificates', [/1 added/]),
  administrator('ch16-windows', 'PC-BLANCHE', 'Invoke-WebRequest http://pki.combelune.example/racine-r1.crt -OutFile racine-r1.crt\n(Get-FileHash racine-r1.crt).Hash\nImport-Certificate -FilePath racine-r1.crt -CertStoreLocation Cert:\\LocalMachine\\Root', [/^[0-9A-F]{64}$/m, /CN=Combelune Racine/]),
  administrator('ch16-magasin', 'PC-BLANCHE', "Get-ChildItem Cert:\\LocalMachine\\Root | Where-Object Subject -match 'Combelune' | Format-List Subject, NotAfter, Thumbprint", [/Combelune Racine R1/, /Thumbprint/]),

  linux('ch17-demande', 'SRV-WEB', "openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout artisans.key -out artisans.csr -subj '/C=FR/O=Fruitiere de Combelune/CN=artisans.combelune.example' -addext 'subjectAltName=DNS:artisans.combelune.example'\nls artisans.*", [/artisans\.csr/]),
  linux('ch17-porter', 'PC-ADMIN', 'scp root@srv-web:/root/tls/artisans.csr .\nscp artisans.csr root@srv-ac:/root/emettrice/', [/100%/]),
  linux('ch17-signer', 'SRV-AC', `openssl req -in artisans.csr -noout -verify -subject\n${signWithIssuing('artisans.csr', 'artisans.crt', 'serveur')}\nopenssl verify -CAfile racine.crt -untrusted emettrice.crt -verify_hostname artisans.combelune.example -purpose sslserver artisans.crt\ncat artisans.crt emettrice.crt > artisans-complet.crt\ncat boutique.crt emettrice.crt > boutique-complet.crt`, [/^artisans\.crt: OK$/m], { typed: ISSUING_PASS_PHRASE }),
  linux('ch17-livrer', 'PC-ADMIN', 'scp root@srv-ac:/root/emettrice/boutique-complet.crt root@srv-ac:/root/emettrice/artisans-complet.crt root@srv-ac:/root/emettrice/boutique.crt .\nscp boutique-complet.crt artisans-complet.crt boutique.crt root@srv-web:/root/tls/', [/artisans-complet\.crt +100%/]),
  linux('ch17-paire', 'SRV-WEB', 'for nom in boutique artisans; do\n  openssl x509 -in $nom-complet.crt -noout -pubkey | sha256sum\n  openssl pkey -in $nom.key -pubout | sha256sum\ndone\ngrep -c BEGIN boutique-complet.crt artisans-complet.crt', [/^([0-9a-f]{64}) {2}-\n\1 {2}-\n([0-9a-f]{64}) {2}-\n\2 {2}-$/m, /artisans-complet\.crt:2/]),
  linux('ch17-bilan', 'SRV-AC', 'grep -c ^V index.txt\ncut -f 2,4,6 index.txt', [/^3$/m]),
];
