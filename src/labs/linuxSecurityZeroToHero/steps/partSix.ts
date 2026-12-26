import type { TutorialStep } from '@/labs/tutorial/engine';
import { administrator, ios, linux, linuxAs } from './builders';

const DEPOT = 'depot@192.168.20.20';
const DEPOT_PASSWORD = 'Sept-souris-grises-42';

const KEY_PHRASE = 'Le chat de Moka dort au soleil';
const AUTHORITY_PHRASE = 'Les tilleuls fleurissent en juin';
const SITE = /<h1>Clinique veterinaire des Tilleuls - dossiers des patients<\/h1>/;
const UNKNOWN_AUTHORITY = /^curl: \(60\) SSL certificate problem: unable to get local issuer certificate$/m;
const ROUTER_PASSWORD = 'Tilleuls-Routeur-2024';

export const PART_SIX_STEPS: readonly TutorialStep[] = [
  linux('ch24-empreinte', 'SRV-TILLEULS', 'cd /srv/dossiers\nwc -c patients.csv\nsha256sum patients.csv\necho -n "Moka" | sha256sum\necho -n "moka" | sha256sum', [
    /^[0-9a-f]{64} {2}patients\.csv\n[0-9a-f]{64} {2}-\n[0-9a-f]{64} {2}-$/m,
  ]),
  linux('ch24-controle', 'SRV-TILLEULS', 'cd /srv/dossiers\nsha256sum patients.csv > /root/empreintes.txt\nsha256sum -c /root/empreintes.txt\nsed -i "s/vaccin rage/vaccin typhus/" patients.csv\nsha256sum -c /root/empreintes.txt\necho "code de retour : $?"', [
    /^patients\.csv: OK\npatients\.csv: FAILED\nsha256sum: WARNING: 1 computed checksum did NOT match\ncode de retour : 1$/m,
  ]),
  linux('ch24-reparer', 'SRV-TILLEULS', 'cd /srv/dossiers\nsed -i "s/vaccin typhus/vaccin rage/" patients.csv\nsha256sum -c /root/empreintes.txt', [/^patients\.csv: OK$/m]),
  linux('ch24-symetrique', 'SRV-TILLEULS', 'cd /root\nopenssl enc -aes-256-cbc -pbkdf2 -pass pass:Moka-dort-au-soleil -in /srv/dossiers/patients.csv -out patients.enc\nls -l patients.enc\nhead -c 48 patients.enc | xxd', [
    /^-rw-r--r-- 1 root root \d+ .* patients\.enc$/m, /^00000000: 5361 6c74 6564 5f5f .* {2}Salted__/m,
  ]),
  linux('ch24-dechiffrer', 'SRV-TILLEULS', 'cd /root\nopenssl enc -d -aes-256-cbc -pbkdf2 -pass pass:Moka-dort-au-soleil -in patients.enc | head -n 2\nopenssl enc -d -aes-256-cbc -pbkdf2 -pass pass:moka-dort-au-soleil -in patients.enc -out rate.csv\necho "code de retour : $?"', [
    /^id;animal;espece;proprietaire;telephone;dernier_soin\n1;Moka;chat;/m, /^bad decrypt\n[0-9A-F]{16}:error:1C800064:Provider routines:/m, /^code de retour : 1$/m,
  ]),
  linux('ch24-paire', 'SRV-SAUVEGARDE', 'cd /root\nopenssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -quiet -out clinique.key\nopenssl pkey -in clinique.key -pubout -out clinique.pub\nls -l clinique.key clinique.pub\ncat clinique.pub', [
    /^-rw------- 1 root root +\d+ .* clinique\.key$/m, /^-rw-r--r-- 1 root root +\d+ .* clinique\.pub$/m, /^-----BEGIN PUBLIC KEY-----$/m,
  ]),
  linux('ch24-dans-la-cle', 'SRV-SAUVEGARDE', 'cd /root\nopenssl pkey -in clinique.key -noout -check\nopenssl pkey -in clinique.key -noout -text_pub | head -n 4\nopenssl pkey -in clinique.key -noout -text_pub | tail -n 1', [
    /^Key is valid\nPublic-Key: \(3072 bit\)\nModulus:$/m, /^Exponent: 65537 \(0x10001\)$/m,
  ]),
  linux('ch24-depot', 'SRV-SAUVEGARDE', `useradd -m -s /bin/bash -c "Depot des sauvegardes" depot\necho "depot:${DEPOT_PASSWORD}" | chpasswd\ncp /root/clinique.pub /home/depot/\nls -l /home/depot`, [
    /^-rw-r--r-- 1 root root +\d+ .* clinique\.pub$/m,
  ]),
  linux('ch24-recuperer', 'SRV-TILLEULS', `cd /root\nscp ${DEPOT}:clinique.pub .\nls -l clinique.pub`, [/^-rw-r--r-- 1 root root +\d+ .* clinique\.pub$/m], { typed: DEPOT_PASSWORD }),
  linux('ch24-direct', 'SRV-TILLEULS', 'cd /root\necho "Le code du coffre est 4807" > message.txt\nopenssl pkeyutl -encrypt -pubin -inkey clinique.pub -in message.txt -out message.enc\nls -l message.txt message.enc\nopenssl pkeyutl -decrypt -pubin -inkey clinique.pub -in message.enc', [
    /^-rw-r--r-- 1 root root +384 .* message\.enc$/m, /^A private key is needed for this operation\npkeyutl: Error initializing context$/m,
  ]),
  linux('ch24-trop-gros', 'SRV-TILLEULS', 'cd /root\ntar czf dossiers.tgz -C /srv dossiers\nls -l dossiers.tgz\nopenssl pkeyutl -encrypt -pubin -inkey clinique.pub -in dossiers.tgz -out dossiers.enc', [
    /^Public Key operation error$/m, /data too large for key size/,
  ]),
  linux('ch24-enveloppe', 'SRV-TILLEULS', 'cd /root\nopenssl rand -hex 32 > session.key\ncat session.key\nopenssl enc -aes-256-cbc -pbkdf2 -pass file:session.key -in dossiers.tgz -out dossiers.tgz.enc\nopenssl pkeyutl -encrypt -pubin -inkey clinique.pub -in session.key -out session.key.enc\nshred -u session.key\nls -l dossiers.tgz.enc session.key*', [
    /^[0-9a-f]{64}$/m, /^-rw-r--r-- 1 root root +384 .* session\.key\.enc$/m,
  ], { forbids: [/ session\.key$/m] }),
  linux('ch24-signer', 'SRV-TILLEULS', 'cd /root\nopenssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out tilleuls.key\nopenssl pkey -in tilleuls.key -pubout -out tilleuls.pub\nopenssl dgst -sha256 -sign tilleuls.key -out dossiers.sig dossiers.tgz.enc\nls -l tilleuls.key dossiers.sig\ncat tilleuls.pub', [
    /^-rw------- 1 root root +\d+ .* tilleuls\.key$/m, /^-rw-r--r-- 1 root root +(?:6[89]|7[0-2]) .* dossiers\.sig$/m,
  ]),
  linux('ch24-envoyer', 'SRV-TILLEULS', `cd /root\nscp dossiers.tgz.enc session.key.enc dossiers.sig tilleuls.pub ${DEPOT}:`, [/dossiers\.tgz\.enc/, /tilleuls\.pub/], { typed: DEPOT_PASSWORD }),
  linux('ch24-verifier', 'SRV-SAUVEGARDE', 'cd /home/depot\nopenssl dgst -sha256 -verify tilleuls.pub -signature dossiers.sig dossiers.tgz.enc\ncp dossiers.tgz.enc copie.enc\necho x >> copie.enc\nopenssl dgst -sha256 -verify tilleuls.pub -signature dossiers.sig copie.enc\necho "code de retour : $?"\nrm copie.enc', [
    /^Verified OK\nVerification failure\ncode de retour : 1$/m,
  ]),
  linux('ch24-ouvrir', 'SRV-SAUVEGARDE', 'cd /home/depot\nopenssl pkeyutl -decrypt -inkey /root/clinique.key -in session.key.enc -out /root/session.key\nopenssl enc -d -aes-256-cbc -pbkdf2 -pass file:/root/session.key -in dossiers.tgz.enc -out /root/dossiers.tgz\ntar tzf /root/dossiers.tgz\nshred -u /root/session.key', [
    /^dossiers\/patients\.csv$/m,
  ]),
  linux('ch24-menage', 'SRV-TILLEULS', 'cd /root\nshred -u message.txt dossiers.tgz\nrm -f patients.enc rate.csv message.enc dossiers.enc\nls', [/clinique\.pub/, /tilleuls\.key/], { forbids: [/message/] }),
  linux('ch25-enregistrer', 'SRV-TILLEULS', 'cd /root\ntcpdump -i eth0 -w web.pcap tcp port 80 &', [/^\[1\] \d+$/m]),
  linux('ch25-visite', 'PC-ADMIN', 'curl -s "http://srv-tilleuls/?animal=Moka&telephone=0612345678"', [SITE]),
  linux('ch25-en-clair', 'SRV-TILLEULS', 'kill %1\ntcpdump -r web.pcap -A | grep -E "GET|<h1>"\nrm web.pcap', [
    /GET \/\?animal=Moka&telephone=0612345678 HTTP\/1\.1$/m, SITE,
  ]),
  linuxAs('user', 'ch25-autorite', 'PC-ADMIN', 'mkdir -m 700 ~/ac\ncd ~/ac\nopenssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -aes256 -out ac.key\nls -l', [
    /^Enter PEM pass phrase:\nVerifying - Enter PEM pass phrase:$/m, /^-rw------- 1 user user +\d+ .* ac\.key$/m,
  ], { typed: `${AUTHORITY_PHRASE}\n${AUTHORITY_PHRASE}` }),
  linuxAs('user', 'ch25-certificat-autorite', 'PC-ADMIN', 'cd ~/ac\nopenssl req -x509 -new -key ac.key -sha256 -days 3650 -subj "/C=FR/O=Clinique des Tilleuls/CN=Autorite des Tilleuls" -out ac.crt\nopenssl x509 -in ac.crt -noout -subject -issuer -dates -ext basicConstraints', [
    /^Enter pass phrase for ac\.key:$/m, /^subject=C = FR, O = Clinique des Tilleuls, CN = Autorite des Tilleuls\nissuer=C = FR, O = Clinique des Tilleuls, CN = Autorite des Tilleuls$/m,
    /^X509v3 Basic Constraints: critical\n +CA:TRUE$/m,
  ], { typed: AUTHORITY_PHRASE }),
  linux('ch25-demande', 'SRV-TILLEULS', 'ls -ld /etc/ssl/private\ncd /etc/ssl/private\nopenssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out srv-tilleuls.key\nopenssl req -new -key srv-tilleuls.key -subj "/C=FR/O=Clinique des Tilleuls/CN=srv-tilleuls" -out /home/camille/srv-tilleuls.csr\nls -l srv-tilleuls.key /home/camille/srv-tilleuls.csr\ncd', [
    /^drwx------ 2 root root .*\/etc\/ssl\/private/m, /^-rw------- 1 root root .* srv-tilleuls\.key$/m, /^-rw-r--r-- 1 root root .* \/home\/camille\/srv-tilleuls\.csr$/m,
  ]),
  linuxAs('user', 'ch25-chercher', 'PC-ADMIN', 'cd ~/ac\nscp camille@srv-tilleuls:srv-tilleuls.csr .\nopenssl req -in srv-tilleuls.csr -noout -subject -verify', [
    /^subject=C = FR, O = Clinique des Tilleuls, CN = srv-tilleuls$/m, /^Certificate request self-signature verify OK$/m,
  ], { typed: KEY_PHRASE }),
  linuxAs('user', 'ch25-extensions', 'PC-ADMIN', "cd ~/ac\ncat > srv-tilleuls.ext <<'FIN'\nsubjectAltName = DNS:srv-tilleuls, IP:192.168.20.10\nbasicConstraints = CA:FALSE\nkeyUsage = critical, digitalSignature\nextendedKeyUsage = serverAuth\nFIN", [/^$/]),
  linuxAs('user', 'ch25-signer', 'PC-ADMIN', 'cd ~/ac\nopenssl x509 -req -in srv-tilleuls.csr -CA ac.crt -CAkey ac.key -CAcreateserial -days 365 -extfile srv-tilleuls.ext -out srv-tilleuls.crt\nls', [
    /^Enter pass phrase for ac\.key:\nCertificate request self-signature ok\nsubject=C = FR, O = Clinique des Tilleuls, CN = srv-tilleuls$/m, /ac\.srl/, /srv-tilleuls\.crt/,
  ], { typed: AUTHORITY_PHRASE }),
  linuxAs('user', 'ch25-verifier', 'PC-ADMIN', 'cd ~/ac\nopenssl x509 -in srv-tilleuls.crt -noout -subject -issuer -dates -ext subjectAltName\nopenssl verify srv-tilleuls.crt\nopenssl verify -CAfile ac.crt srv-tilleuls.crt', [
    /^issuer=C = FR, O = Clinique des Tilleuls, CN = Autorite des Tilleuls$/m, /^ +DNS:srv-tilleuls, IP Address:192\.168\.20\.10$/m,
    /^error 20 at 0 depth lookup: unable to get local issuer certificate$/m, /^srv-tilleuls\.crt: OK$/m,
  ]),
  linuxAs('user', 'ch25-rapporter', 'PC-ADMIN', 'cd ~/ac\nscp srv-tilleuls.crt ac.crt camille@srv-tilleuls:', [/^srv-tilleuls\.crt +100%/m, /^ac\.crt +100%/m], { typed: KEY_PHRASE }),
  linux('ch25-installer', 'SRV-TILLEULS', 'install -m 644 /home/camille/srv-tilleuls.crt /etc/ssl/certs/\nopenssl x509 -in /etc/ssl/certs/srv-tilleuls.crt -noout -pubkey | sha256sum\nopenssl pkey -in /etc/ssl/private/srv-tilleuls.key -pubout | sha256sum', [/^([0-9a-f]{64}) {2}-\n\1 {2}-$/m]),
  linux('ch25-nginx', 'SRV-TILLEULS', `cat > /etc/nginx/sites-available/clinique-https <<'FIN'
server {
    listen 443 ssl;
    server_name srv-tilleuls;

    ssl_certificate     /etc/ssl/certs/srv-tilleuls.crt;
    ssl_certificate_key /etc/ssl/private/srv-tilleuls.key;
    ssl_protocols       TLSv1.2 TLSv1.3;

    root /var/www/site;
    index index.html;
}
FIN
ln -s /etc/nginx/sites-available/clinique-https /etc/nginx/sites-enabled/
nginx -t
systemctl reload nginx
ss -tlnp | grep nginx`, [/^nginx: configuration file \/etc\/nginx\/nginx\.conf test is successful$/m, /0\.0\.0\.0:80 /, /0\.0\.0\.0:443 /]),
  linux('ch25-ferme', 'PC-ADMIN', 'curl -m 3 https://srv-tilleuls', [/^curl: \(28\) /m]),
  linux('ch25-ufw', 'SRV-TILLEULS', 'ufw allow 443/tcp\nufw status', [/^Rule added$/m, /^443\/tcp +ALLOW +Anywhere *$/m]),
  linux('ch25-inconnue', 'PC-ADMIN', 'curl https://srv-tilleuls', [UNKNOWN_AUTHORITY], { forbids: [SITE] }),
  linux('ch25-confiance', 'PC-ADMIN', 'cp /home/user/ac/ac.crt /usr/local/share/ca-certificates/clinique-tilleuls.crt\nupdate-ca-certificates\ncurl -s https://srv-tilleuls', [/^1 added, 0 removed; done\.$/m, SITE]),
  linux('ch25-publier', 'SRV-TILLEULS', 'install -m 644 /home/camille/ac.crt /var/www/site/\nopenssl x509 -in /var/www/site/ac.crt -noout -fingerprint -sha1', [/^sha1 Fingerprint=([0-9A-F]{2}:){19}[0-9A-F]{2}$/m]),
  administrator('ch25-accueil', 'PC-ACCUEIL', 'Invoke-WebRequest http://srv-tilleuls/ac.crt -OutFile $HOME\\ac.crt\nImport-Certificate -FilePath $HOME\\ac.crt -CertStoreLocation Cert:\\LocalMachine\\Root\n(Invoke-WebRequest https://srv-tilleuls).StatusCode', [/^[0-9A-F]{40} +CN=Autorite des/m, /^200$/m]),
  linux('ch25-mauvais-nom', 'PC-ADMIN', 'curl -s -o /dev/null -w "%{http_code}\\n" https://192.168.20.10\ncurl --resolve banque.example:443:192.168.20.10 https://banque.example', [
    /^200$/m, /^curl: \(60\) SSL: no alternative certificate subject name matches target host name 'banque\.example'$/m,
  ]),
  linux('ch25-redirection', 'SRV-TILLEULS', `cat > /etc/nginx/sites-available/site.conf <<'FIN'
server {
    listen 80 default_server;
    server_name _;
    return 301 https://$host$request_uri;
}
FIN
sed -i '/ssl_protocols/a\\    add_header Strict-Transport-Security "max-age=31536000" always;' /etc/nginx/sites-available/clinique-https
grep -A 1 ssl_protocols /etc/nginx/sites-available/clinique-https
nginx -t && systemctl reload nginx`, [/^ {4}add_header Strict-Transport-Security "max-age=31536000" always;$/m, /test is successful$/m]),
  linux('ch25-suivre', 'PC-ADMIN', 'curl -sI http://srv-tilleuls/ | grep -E "^HTTP|^Location"\ncurl -sIL http://srv-tilleuls/ | grep -E "^HTTP|^Location|^Strict"', [
    /^HTTP\/1\.1 301 Moved Permanently\r?\nLocation: https:\/\/srv-tilleuls\/\r?\nHTTP\/1\.1 301 Moved Permanently\r?\nLocation: https:\/\/srv-tilleuls\/\r?\nHTTP\/1\.1 200 OK\r?\nStrict-Transport-Security: max-age=31536000\r?$/m,
  ]),
  linux('ch25-tunnel', 'PC-ADMIN', 'openssl s_client -connect srv-tilleuls:443 -servername srv-tilleuls -brief </dev/null\nopenssl s_client -connect srv-tilleuls:443 -servername srv-tilleuls -brief -tls1_1 </dev/null', [/^Protocol version: TLSv1\.3$/m, /^Verification: OK$/m, /no protocols available/]),
  linux('ch25-enregistrer-chiffre', 'SRV-TILLEULS', 'tcpdump -i eth0 -w web.pcap tcp port 443 &', [/^\[1\] \d+$/m]),
  linux('ch25-visite-chiffree', 'PC-ADMIN', 'curl -s "https://srv-tilleuls/?animal=Moka&telephone=0612345678"', [SITE]),
  linux('ch25-chiffre', 'SRV-TILLEULS', 'kill %1\ntcpdump -r web.pcap -A | grep -cE "GET|Moka|<h1>"\nrm web.pcap', [/^0$/m]),
  linux('ch25-dehors-avant', 'PC-PIRATE', 'curl -m 3 https://192.168.20.10', [/^curl: \(7\) /m]),
  ios('ch25-routeur', 'R-TILLEULS', 'enable\nconfigure terminal\nip access-list extended DEPUIS-INTERNET\n25 permit tcp any host 192.168.20.10 eq 443\nend\nshow access-lists DEPUIS-INTERNET\ncopy running-config startup-config', [
    /^ {4}20 permit tcp any host 192\.168\.20\.10 eq www.*\n {4}25 permit tcp any host 192\.168\.20\.10 eq 443/m,
  ], { typed: ROUTER_PASSWORD }),
  linux('ch25-dehors-apres', 'PC-PIRATE', 'curl -m 3 https://192.168.20.10', [UNKNOWN_AUTHORITY]),
  linux('ch25-expiration', 'SRV-TILLEULS', 'cd /etc/ssl/certs\nopenssl x509 -in srv-tilleuls.crt -noout -enddate -checkend 2592000\necho "code de retour : $?"\nopenssl x509 -in srv-tilleuls.crt -noout -checkend 34560000\necho "code de retour : $?"\ncd', [
    /^Certificate will not expire\ncode de retour : 0\nCertificate will expire\ncode de retour : 1$/m,
  ]),
  linux('ch25-surveiller', 'SRV-TILLEULS', `cat > /etc/cron.weekly/certificat-clinique <<'FIN'
#!/bin/sh
openssl x509 -in /etc/ssl/certs/srv-tilleuls.crt -noout -checkend 2592000 >/dev/null ||
    logger -p daemon.warning "Le certificat du site expire dans moins de 30 jours"
FIN
chmod 755 /etc/cron.weekly/certificat-clinique
/etc/cron.weekly/certificat-clinique; echo "code de retour : $?"
run-parts --test /etc/cron.weekly`, [/^code de retour : 0$/m, /^\/etc\/cron\.weekly\/certificat-clinique$/m]),
  linux('ch25-bilan', 'SRV-TILLEULS', 'nginx -t\nss -tlnp | grep nginx | wc -l\nstat -c "%a %U %n" /etc/ssl/private /etc/ssl/private/srv-tilleuls.key\nopenssl verify -CAfile /var/www/site/ac.crt /etc/ssl/certs/srv-tilleuls.crt\nufw status | grep 443', [
    /^2\n700 root \/etc\/ssl\/private\n600 root \/etc\/ssl\/private\/srv-tilleuls\.key\n\/etc\/ssl\/certs\/srv-tilleuls\.crt: OK\n443\/tcp +ALLOW +Anywhere *$/m,
  ]),
];
