import type { TutorialStep } from '@/labs/tutorial/engine';
import { ISSUING_PASS_PHRASE, ROOT_PASS_PHRASE } from './authorities';
import { administrator, linux, pasted, pem, write } from './builders';

const SECOND_ROOT_PASS_PHRASE = 'Le chaudron attendra la prochaine neige';
const SUCCESSOR_PASS_PHRASE = 'Trois cloches neuves sonnent avant midi';
const SHOP = 'https://boutique.combelune.example/';
const TO_THE_FORGER = '--resolve boutique.combelune.example:443:203.0.113.66';

const TREE = [
  'feuille() { { printf \'\\x00\'; openssl x509 -in $1 -outform DER; } | openssl dgst -sha256 -r | cut -c 1-64; }',
  'noeud() { { printf \'\\x01\'; echo $1$2 | xxd -r -p; } | openssl dgst -sha256 -r | cut -c 1-64; }',
].join('\n');

const REFRESH = [
  '#!/bin/bash',
  'set -e',
  'cd /etc/nginx/tls',
  'for nom in emettrice-e2 racine-r1; do',
  '  curl -sf http://pki.combelune.example/$nom.crl | openssl crl -inform DER -out $nom.crl',
  '  openssl crl -in $nom.crl -noout -CAfile chaine-clients.pem 2>&1 | grep -q "verify OK"',
  'done',
  'cat emettrice-e2.crl racine-r1.crl > revoques.pem',
  'nginx -t 2> /dev/null',
  'systemctl reload nginx',
].join('\n');

export const PART_EIGHT_SEQUEL_STEPS: readonly TutorialStep[] = [
  linux('ch38-chercher', 'SRV-AC', "grep -rl 'PRIVATE KEY' /etc /root 2> /dev/null | while read -r f; do\n  grep -q ENCRYPTED $f && etat='chiffree' || etat='en clair'\n  echo \"$etat  $f\"\ndone", [/^chiffree {2}\/root\/emettrice\/private\/emettrice\.key$/m, /^en clair {2}\/root\/emettrice\/private\/ocsp\.key$/m]),
  linux('ch38-agent', 'SRV-WEB', 'eval $(ssh-agent)\nssh-add /root/.ssh/robot\nmv /root/.ssh/robot /root/.ssh/robot.absente\nssh root@srv-ac.combelune.example defi boutique.combelune.example\nssh-add -L', [/Identity added/, /^[0-9a-f]{32}$/m, /^ssh-ed25519 .* robot$/m]),
  linux('ch38-agent-fin', 'SRV-WEB', 'ssh-add -D\nssh -o BatchMode=yes root@srv-ac.combelune.example defi boutique.combelune.example\nmv /root/.ssh/robot.absente /root/.ssh/robot\neval $(ssh-agent -k)', [/All identities removed/, /Permission denied/]),
  linux('ch38-parts', 'PC-ADMIN', 'P=9973 CODE=4817 PENTE=2306\nfor x in 1 2 3; do echo "part $x : $(( (CODE + PENTE * x) % P ))"; done\nunset CODE PENTE', [/part 1 : 7123\npart 2 : 9429\npart 3 : 1762/]),
  linux('ch38-deux', 'PC-ADMIN', 'echo "parts 1 et 2 : $(( ((2 * 7123 - 9429) % P + P) % P ))"\necho "parts 2 et 3 : $(( ((3 * 9429 - 2 * 1762) % P + P) % P ))"\necho "parts 1 et 3 : $(( ((3 * 7123 - 1762) * 4987 % P + P) % P ))"', [/1 et 2 : 4817\nparts 2 et 3 : 4817\nparts 1 et 3 : 4817/]),
  linux('ch38-seul', 'PC-ADMIN', 'for pente in 1 2 3 2306 9000; do echo "pente $pente : le code serait $(( ((7123 - pente) % P + P) % P ))"; done', [/pente 2306 : le code serait 4817/]),

  linux('ch39-chercher', 'SRV-AC', "cd /root/emettrice\ncut -f 1,4,6 index.txt | grep 'CN=boutique'", [/^V\t[0-9A-F]+\t.*boutique/m]),
  linux('ch39-feuilles', 'SRV-AC', `${TREE}\nA=$(feuille boutique.crt); B=$(feuille artisans.crt); C=$(feuille r-combelune.crt); D=$(feuille ocsp.crt)\nprintf '%.16s...\\n' $A $B $C $D`, [/^([0-9a-f]{16}\.{3}\n?){4}$/]),
  linux('ch39-tete', 'SRV-AC', "AB=$(noeud $A $B); CD=$(noeud $C $D)\nTETE=$(noeud $AB $CD)\necho $TETE", [/^[0-9a-f]{64}$/]),
  linux('ch39-preuve', 'SRV-AC', 'echo "ce que la cliente a : $(feuille boutique.crt | cut -c 1-16)"\necho "ce qu\'on lui envoie : ${B:0:16} ${CD:0:16}"\n[ "$(noeud $(noeud $(feuille boutique.crt) $B) $CD)" = "$TETE" ] && echo "il est bien dans le journal"', [/il est bien dans le journal/]),
  linux('ch39-tricher', 'SRV-AC', 'AUTRE=$(noeud $AB $(noeud $(feuille chef.crt) $D))\necho "avant : ${TETE:0:32}"\necho "apres : ${AUTRE:0:32}"', [/avant : ([0-9a-f]{32})\napres : (?!\1)[0-9a-f]{32}/]),

  linux('ch42-tailles', 'SRV-AC', 'echo essai > /tmp/essai\necho "cle publique : $(openssl pkey -in private/ocsp.key -pubout -outform DER | tail -c 65 | wc -c) octets"\necho "signature    : $(openssl dgst -sha256 -sign private/ocsp.key /tmp/essai | wc -c) octets"\necho "certificat   : $(openssl x509 -in boutique.crt -outform DER | wc -c) octets"\nrm /tmp/essai', [/cle publique : 65 octets/, /signature {4}: 7[0-2] octets/]),
  linux('ch42-secrets', 'PC-ADMIN', 'for r in oui non; do\n  openssl rand -hex 32 > secret-$r\n  openssl dgst -sha256 -r secret-$r | cut -c 1-64 > public-$r\ndone\necho "oui : $(cat public-oui)"; echo "non : $(cat public-non)"', [/^oui : [0-9a-f]{64}\nnon : [0-9a-f]{64}$/], { capture: { PUBLIC_OUI: /^oui : ([0-9a-f]{64})$/m } }),
  linux('ch42-signer', 'PC-ADMIN', 'cat secret-oui', [/^[0-9a-f]{64}$/], { capture: { SECRET_OUI: /^([0-9a-f]{64})$/ } }),
  linux('ch42-verifier', 'PC-CLIENT', "echo $SECRET_OUI | openssl dgst -sha256 -r | cut -c 1-64\necho $PUBLIC_OUI", [/^([0-9a-f]{64})\n\1$/]),

  linux('ch43-sauvegarde', 'SRV-AC', 'cd /root\ntar czf - emettrice/emettrice.crt emettrice/private | base64 -w 64', [/^[A-Za-z0-9+/=\n]+$/], { capture: { SAUVEGARDE: /([A-Za-z0-9+/=\n]+)/ } }),
  linux('ch43-forger', 'PC-FAUSSAIRE', "mkdir -p /root/butin && cd /root/butin\nbase64 -d <<'FIN' | tar xzf -\n$SAUVEGARDE\nFIN\nls emettrice/private\nopenssl req -new -key /etc/nginx/tls/boutique.key -subj '/C=FR/O=Fruitiere de Combelune/CN=boutique.combelune.example' -out faux.csr\nprintf 'subjectAltName=DNS:boutique.combelune.example\\nextendedKeyUsage=serverAuth\\n' > nom.ext\nopenssl x509 -req -in faux.csr -CA emettrice/emettrice.crt -CAkey emettrice/private/emettrice.key -passin file:emettrice/private/phrase -days 365 -extfile nom.ext -out faux.crt\ncat faux.crt emettrice/emettrice.crt > /etc/nginx/tls/boutique.crt\necho '<h1>Fruitiere de Combelune - la boutique</h1> <p>Payez ici.</p>' > /var/www/html/index.html\nsystemctl reload nginx", [/phrase/, /Certificate request self-signature ok/]),
  linux('ch43-piege', 'PC-CLIENT', `curl -s ${TO_THE_FORGER} ${SHOP}`, [/Payez ici/]),
  linux('ch43-montrer', 'PC-CLIENT', 'openssl s_client -connect 203.0.113.66:443 -servername boutique.combelune.example < /dev/null 2> /dev/null | openssl x509 -noout -serial -issuer -startdate | tee /root/suspect.txt', [/^serial=[0-9A-F]+\nissuer=.*Emettrice E1/], { capture: { SUSPECT: /^serial=([0-9A-F]+)$/m } }),
  linux('ch43-registre', 'SRV-AC', 'cd /root/emettrice\ngrep -c $SUSPECT index.txt\nopenssl ocsp -issuer emettrice.crt -CAfile chaine.pem -serial 0x$SUSPECT -url http://ocsp.combelune.example/ 2> /dev/null | head -n 1', [/^0$/m, /unknown/]),
  linux('ch43-valides', 'SRV-AC', 'echeances index.txt', [/CN=Ines/, /boutique/]),

  linux('ch43-cle-e2', 'SRV-AC', "umask 077\nmkdir -p /root/emettrice2/private /root/emettrice2/emis /root/emettrice2/defis && cd /root/emettrice2\ntouch index.txt; echo 01 > crlnumber\nopenssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-384 -sha384 -keyout private/emettrice.key -out emettrice.csr -subj '/C=FR/O=Fruitiere de Combelune/CN=Combelune Emettrice E2'", [/Enter PEM pass phrase:/], { typed: `${SUCCESSOR_PASS_PHRASE}\n${SUCCESSOR_PASS_PHRASE}` }),
  linux('ch43-demande', 'SRV-AC', 'cat emettrice.csr', [/BEGIN CERTIFICATE REQUEST/], { capture: { DEMANDE_E2: pem('CERTIFICATE REQUEST') } }),
  linux('ch43-signer', 'AC-RACINE', `cd /root/racine\n${pasted('e2.csr', 'DEMANDE_E2')}\nopenssl req -in e2.csr -noout -pubkey | openssl dgst -sha256\nopenssl ca -config racine.cnf -extensions v3_emettrice -days 1825 -in e2.csr -out e2.crt -notext -batch`, [/Database updated/i], { typed: ROOT_PASS_PHRASE }),
  linux('ch43-rayer-r1', 'AC-RACINE', 'openssl ca -config racine.cnf -revoke emettrice.crt -crl_reason CACompromise', [/Revoking Certificate/, /Database updated/i], { typed: ROOT_PASS_PHRASE }),
  linux('ch43-liste-r1', 'AC-RACINE', 'openssl ca -config racine.cnf -gencrl -out racine.crl\nopenssl crl -in racine.crl -noout -text | grep -A 5 "Revoked Certificates"', [/CA Compromise/], { typed: ROOT_PASS_PHRASE }),
  linux('ch43-rayer-r2', 'AC-RACINE', 'cd /root/racine2\nopenssl ca -config racine.cnf -revoke e1-par-r2.crt -crl_reason CACompromise', [/Database updated/i], { typed: SECOND_ROOT_PASS_PHRASE }),
  linux('ch43-liste-r2', 'AC-RACINE', 'openssl ca -config racine.cnf -gencrl -out racine.crl', [/Enter pass phrase/], { typed: SECOND_ROOT_PASS_PHRASE }),
  linux('ch43-rapporter', 'AC-RACINE', 'cat /root/racine/e2.crt /root/racine/racine.crl racine.crl', [/BEGIN CERTIFICATE[\s\S]*BEGIN X509 CRL[\s\S]*BEGIN X509 CRL/], { capture: { CERT_E2: pem('CERTIFICATE'), LISTE_R1: pem('X509 CRL'), LISTE_R2: /-----END X509 CRL-----\s+(-----BEGIN X509 CRL-----[\s\S]*?-----END X509 CRL-----)/ } }),
  linux('ch43-coller', 'SRV-AC', `cd /root/emettrice2\n${pasted('emettrice.crt', 'CERT_E2')}\n${pasted('racine.crl', 'LISTE_R1')}\n${pasted('racine-r2.crl', 'LISTE_R2')}\ncp ../emettrice/racine.crt .\ncat emettrice.crt racine.crt > chaine.pem\nopenssl verify -CAfile racine.crt -crl_check -CRLfile racine.crl emettrice.crt\nopenssl verify -CAfile racine.crt -crl_check -CRLfile racine.crl ../emettrice/emettrice.crt`, [/^emettrice\.crt: OK$/m, /error 23 at 0 depth lookup: certificate revoked/]),
  linux('ch43-publier-racines', 'SRV-AC', 'for n in 1:racine 2:racine-r2; do openssl crl -in ${n#*:}.crl -outform DER -out /var/www/pki/racine-r${n%%:*}.crl; done\nopenssl x509 -in emettrice.crt -outform DER -out /var/www/pki/emettrice-e2.crt\nchmod 644 /var/www/pki/*\nls /var/www/pki', [/racine-r2\.crl/, /emettrice-e2\.crt/]),
  linux('ch43-reglement', 'SRV-AC', "sed -e 's|/root/emettrice|/root/emettrice2|' -e 's|emettrice-e1|emettrice-e2|g' ../emettrice/emettrice.cnf > emettrice.cnf\ngrep -c emettrice-e2 emettrice.cnf\nsed -i -e 's|/root/emettrice$|/root/emettrice2|' -e 's|/root/emettrice;|/root/emettrice2;|' -e 's|emettrice-e1|emettrice-e2|' /usr/local/sbin/publier-crl /usr/local/sbin/guichet /usr/local/sbin/veilleur\ngrep -n emettrice2 /usr/local/sbin/*", [/publier-crl:\d+:cd \/root\/emettrice2/, /guichet:\d+:cd \/root\/emettrice2;/, /veilleur:\d+:cd \/root\/emettrice2/]),
  linux('ch43-phrase', 'SRV-AC', 'read -rsp "Phrase de E2 : " PHRASE', [/^Phrase de E2 :/], { typed: SUCCESSOR_PASS_PHRASE }),
  linux('ch43-liste-e2', 'SRV-AC', 'echo "$PHRASE" > private/phrase; unset PHRASE\npublier-crl', [/^crlNumber=0x0?1/m]),
  linux('ch43-ocsp', 'SRV-AC', "openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout private/ocsp.key -out ocsp.csr -subj '/C=FR/O=Fruitiere de Combelune/CN=Combelune OCSP E2' 2> /dev/null\nopenssl ca -config emettrice.cnf -extensions repondeur -days 90 -batch -notext -passin file:private/phrase -in ocsp.csr -out ocsp.crt 2>&1 | tail -n 1\nsed -e 's|/root/emettrice|/root/emettrice2|' -e 's|E1|E2|' /etc/systemd/system/ocsp-e1.service > /etc/systemd/system/ocsp-e2.service\nsystemctl daemon-reload\nsystemctl disable --now ocsp-e1 2> /dev/null\nsystemctl enable --now ocsp-e2 2> /dev/null\nsystemctl is-active ocsp-e2", [/Database updated/i, /^active$/m]),

  linux('ch43-porter-chaine', 'PC-ADMIN', 'cd /root/atelier\nscp root@srv-ac:/root/emettrice2/chaine.pem chaine.pem\nscp chaine.pem root@srv-web:/etc/nginx/tls/chaine-clients.pem', [/100%/]),
  linux('ch43-serveurs', 'SRV-WEB', `${write('/usr/local/sbin/rafraichir-crl', REFRESH)}\nrafraichir-crl && renouveler boutique && renouveler artisans`, [/^boutique : notAfter=/m, /^artisans : notAfter=/m]),
  linux('ch43-personnes', 'PC-ADMIN', "ssh root@srv-ac mkdir -m 700 -p /root/emettrice2/reprise\nscp anselme-tls.csr ines-mail.csr blanche-mail.csr root@srv-ac:/root/emettrice2/reprise/ > /dev/null\nssh root@srv-ac 'cd /root/emettrice2; cp /root/horodatage/tsa.csr reprise/\nsigner() { openssl ca -config emettrice.cnf -batch -notext -passin file:private/phrase -extensions $1 -days $2 -in reprise/$3.csr -out reprise/$3.crt 2> /dev/null; }\nsigner personne 90 anselme-tls; signer v3_courrier 365 ines-mail; signer v3_courrier 365 blanche-mail; signer v3_horodatage 365 tsa\ncp reprise/tsa.crt /root/horodatage/tsa.crt; ls reprise/*.crt'\nscp root@srv-ac:/root/emettrice2/reprise/anselme-tls.crt root@srv-ac:/root/emettrice2/reprise/ines-mail.crt root@srv-ac:/root/emettrice2/reprise/blanche-mail.crt . > /dev/null\ncurl -s --cert anselme-tls.crt --key anselme-tls.key https://artisans.combelune.example/", [/reprise\/tsa\.crt/, /^Bonjour CN=Anselme Vuillet/m]),

  linux('ch43-vraie', 'PC-CLIENT', `curl -s ${SHOP}\nopenssl s_client -connect boutique.combelune.example:443 -servername boutique.combelune.example < /dev/null 2> /dev/null | openssl x509 -noout -issuer`, [/la boutique/, /Emettrice E2/]),
  linux('ch43-fausse', 'PC-CLIENT', `curl -s ${TO_THE_FORGER} ${SHOP}`, [/Payez ici/]),
  linux('ch43-avec-liste', 'PC-CLIENT', `curl -s http://pki.combelune.example/racine-r1.crl | openssl crl -inform DER -out r1.crl\ncurl -s http://pki.combelune.example/emettrice-e1.crl | openssl crl -inform DER -out e1.crl\ncat r1.crl e1.crl > listes.pem\ncurl -sS ${TO_THE_FORGER} --crlfile listes.pem ${SHOP} 2>&1 | head -n 1`, [/certificate revoked/]),
  administrator('ch43-blanche', 'PC-BLANCHE', `curl.exe -s ${TO_THE_FORGER} ${SHOP}`, [/Payez ici/]),
  administrator('ch43-interdire', 'PC-BLANCHE', "Invoke-WebRequest http://pki.combelune.example/emettrice-e1.crt -OutFile C:\\e1.crt\nInvoke-WebRequest http://pki.combelune.example/e1-par-r2.crt -OutFile C:\\e1-r2.crt\ncertutil -addstore Disallowed C:\\e1.crt\ncertutil -addstore Disallowed C:\\e1-r2.crt\nGet-ChildItem Cert:\\LocalMachine\\Disallowed | Format-List Subject, Issuer", [/Disallowed "Untrusted Certificates"/, /Issuer +: CN=Combelune Racine R2/]),
  administrator('ch43-blanche-apres', 'PC-BLANCHE', `curl.exe -sS ${TO_THE_FORGER} ${SHOP}\ncurl.exe -s ${SHOP}`, [/curl: \(60\)/, /la boutique/], { forbids: [/Payez ici/] }),
];
