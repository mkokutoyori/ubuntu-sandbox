import type { TutorialStep } from '@/labs/tutorial/engine';
import { dotted, fortios, ios, linux, powershell, vrp } from '@/labs/tutorial/deviceSteps';
import { PRE_SHARED_KEYS } from '../keys';
import { MILLS, RECIPE_FILE, SALES_ACCOUNT } from '../plan';
import { IOS_CONFIGURED, VRP_CONFIGURED, listen, stopAndRead } from './listening';

const { treval, hotel, extranet, kermaric, ancelin, brezac, core } = MILLS;
const DROPBOX = `ftp://${SALES_ACCOUNT.login}:${SALES_ACCOUNT.password}@${extranet.public}`;
const HEX_KEY = /^[0-9a-f]{64}$/m;
const NO_LOSS = /, 0% packet loss/;
const ALL_LOST = /, 100% packet loss/;
const DUMP_LINE = /^00000000: (?:[0-9a-f]{4} ){8} .{16}$/m;
const SHA256_LINE = (name: string): RegExp => new RegExp(`^[0-9a-f]{64}  ${dotted(name)}$`, 'm');
const HMAC_LINE = (name: string): RegExp => new RegExp(`^HMAC-SHA2-256\\(${dotted(name)}\\)= [0-9a-f]{64}$`, 'm');
const PUBLIC_KEY = /-----BEGIN PUBLIC KEY-----\n(?:[A-Za-z0-9+/=]+\n)+-----END PUBLIC KEY-----/;
const CLOSES = (file: string): string => `kill %1\nls -l ${file}`;
const PRE_SHARED_KEY = 'Epeautre-Bise-Meule-1902';

const FOREWORD: readonly TutorialStep[] = [
  linux('avant-propos-invite', 'SRV-ERP', 'hostname', [/^srv-erp$/m]),
];

const WHY_ENCRYPT: readonly TutorialStep[] = [
  linux('ch01-chemin', 'NOMADE-LNX', `traceroute -n ${extranet.public}`, [new RegExp(`^ 2 +${dotted(hotel.gateway)} `, 'm'), new RegExp(`^ 3 +${dotted(core.west)} `, 'm'), new RegExp(`^ 4 +${dotted(extranet.public)} `, 'm')]),
  linux('ch01-ecoute', 'ECOUTE', 'tcpdump -i eth0 -n -w lundi.pcap &', [/^tcpdump: listening on eth0/m]),
  linux('ch01-commande', 'NOMADE-LNX', `cat > commande.txt <<'EOF'\nCommande 1187 - Boulangerie Le Gall\nFroment tendre : 40 tonnes\nEOF\ncurl -s -T commande.txt ${DROPBOX}/`, [/^$/]),
  linux('ch01-recette', 'NOMADE-LNX', `curl -s ${DROPBOX}/${RECIPE_FILE}`, [/CONFIDENTIEL$/m, /^Le secret : torrefier/m]),
  linux('ch01-arret', 'ECOUTE', CLOSES('lundi.pcap'), [/ lundi\.pcap$/m], { forbids: [/no such job/] }),
  linux('ch01-mot-de-passe', 'ECOUTE', "tcpdump -n -r lundi.pcap 'tcp port 21' | grep -oE 'FTP: (USER|PASS|230).*'", [new RegExp(`^FTP: USER ${SALES_ACCOUNT.login}\\nFTP: PASS ${SALES_ACCOUNT.password}\\nFTP: 230 Login successful`, 'm')]),
  linux('ch01-recette-volee', 'ECOUTE', "strings lundi.pcap | grep -E 'Commande|tonnes|\\.\\.\\. |secret'", [/^Froment tendre : 40 tonnes$/m, /^Froment tendre de Kermaric \.+ 70 %$/m, /^Le secret : torrefier/m]),
  linux('ch01-imposture', 'ECOUTE', `curl -s ${DROPBOX}/commande.txt | sed 's/40 tonnes/400 tonnes/' > fausse.txt\ncurl -s -T fausse.txt ${DROPBOX}/commande.txt`, [/^$/]),
  linux('ch01-fausse-commande', 'NOMADE-LNX', `curl -s ${DROPBOX}/commande.txt`, [/^Froment tendre : 400 tonnes$/m]),
  linux('ch01-ex-fichiers', 'ECOUTE', "tcpdump -n -r lundi.pcap 'tcp port 21' | grep -E 'STOR|RETR'", [new RegExp(`IP ${dotted(hotel.public)}\\.\\d+ > ${dotted(extranet.public)}\\.21: .* FTP: STOR commande\\.txt$`, 'm'), new RegExp(`FTP: RETR ${dotted(RECIPE_FILE)}$`, 'm')]),
];

const LABORATORY: readonly TutorialStep[] = [
  linux('ch02-ecoute', 'ECOUTE', 'hostname\nip -br address', [/^ecoute$/m, new RegExp(`^eth0 +UP +${dotted(core.listener)}/24`, 'm')]),
  ios('ch02-cisco-visite', 'R-KERMARIC', 'enable\nshow ip interface brief', [/^GigabitEthernet0\/0 +unassigned +YES unset +administratively down down$/m]),
  ios('ch02-cisco-adresses', 'R-KERMARIC', `configure terminal\ninterface GigabitEthernet0/0\ndescription Vers l'operateur\nip address ${kermaric.public} ${MILLS.pointToPointMask}\nno shutdown\nexit\ninterface GigabitEthernet0/1\ndescription Moulin de Kermaric\nip address ${kermaric.lanGateway} ${MILLS.lanMask}\nno shutdown\nexit\nip route 0.0.0.0 0.0.0.0 ${kermaric.gateway}\nend\nwrite memory`, [/^\[OK\]$/m, /Interface GigabitEthernet0\/1, changed state to up/], { forbids: [/^%/m] }),
  ios('ch02-cisco-verif', 'R-KERMARIC', `show ip interface brief\nping ${kermaric.gateway}`, [new RegExp(`^GigabitEthernet0/0 +${dotted(kermaric.public)} +YES manual up +up$`, 'm'), new RegExp(`^GigabitEthernet0/1 +${dotted(kermaric.lanGateway)} +YES manual up +up$`, 'm'), /^\.!!!!$/m]),
  vrp('ch02-huawei-adresses', 'R-ANCELIN', `system-view\ninterface GigabitEthernet0/0/0\ndescription Vers l'operateur\nip address ${ancelin.public} 30\nquit\ninterface GigabitEthernet0/0/1\ndescription Moulin d'Ancelin\nip address ${ancelin.lanGateway} 24\nquit\nip route-static 0.0.0.0 0 ${ancelin.gateway}\nquit\nsave`, [/Save the configuration successfully\./], { forbids: [/^Error/m] }),
  vrp('ch02-huawei-verif', 'R-ANCELIN', `display ip interface brief\nping -c 3 ${ancelin.gateway}`, [new RegExp(`^GigabitEthernet0/0/0 +${dotted(ancelin.public)}/30 +up +up$`, 'm'), /3 packet\(s\) transmitted, 2 packet\(s\) received/]),
  fortios('ch02-fortigate-adresses', 'FGT-TREVAL', `config system interface\nedit "wan1"\nset mode static\nset ip ${treval.public} ${MILLS.pointToPointMask}\nset allowaccess ping\nset alias "Operateur"\nnext\nedit "port1"\nset ip ${treval.lanGateway} ${MILLS.lanMask}\nset allowaccess ping https ssh\nset alias "Moulin de Treval"\nnext\nend\nconfig router static\nedit 1\nset gateway ${treval.gateway}\nset device "wan1"\nnext\nend`, [/^new entry '1' added$/m], { forbids: [/fail|error/i] }),
  fortios('ch02-fortigate-verif', 'FGT-TREVAL', `get router info routing-table static\nexecute ping ${treval.gateway}`, [new RegExp(`^S\\* +0\\.0\\.0\\.0/0 \\[10/0\\] via ${dotted(treval.gateway)}, wan1`, 'm'), /5 packets transmitted, 5 packets received, 0% packet loss/]),
  linux('ch02-linux-visite', 'GW-BREZAC', 'ip -br address\ncat /etc/netplan/01-netcfg.yaml', [/^eth0 +UP +fe80/m, /dhcp4: true/]),
  linux('ch02-linux-adresses', 'GW-BREZAC', `hostnamectl set-hostname gw-brezac\ncat > /etc/netplan/01-netcfg.yaml <<'EOF'\nnetwork:\n  version: 2\n  ethernets:\n    eth0:\n      addresses: [${brezac.public}/30]\n      routes:\n        - to: default\n          via: ${brezac.gateway}\n    eth1:\n      addresses: [${brezac.lanGateway}/24]\nEOF\nnetplan apply\nip -br address\nip route`, [new RegExp(`^eth0 +UP +${dotted(brezac.public)}/30 `, 'm'), new RegExp(`^eth1 +UP +${dotted(brezac.lanGateway)}/24 `, 'm'), new RegExp(`^default via ${dotted(brezac.gateway)} dev eth0`, 'm')]),
  linux('ch02-linux-relais', 'GW-BREZAC', "sysctl net.ipv4.ip_forward\necho 'net.ipv4.ip_forward = 1' > /etc/sysctl.d/90-passerelle.conf\nsysctl -p /etc/sysctl.d/90-passerelle.conf", [/^net\.ipv4\.ip_forward = 0$/m, /^net\.ipv4\.ip_forward = 1$/m]),
  powershell('ch02-windows', 'PC-DIRECTION', 'ipconfig', [new RegExp(`IPv4 Address[ .]*: ${dotted(treval.desk)}$`, 'm'), new RegExp(`Default Gateway[ .]*: ${dotted(treval.lanGateway)}$`, 'm')], { head: 9, tail: 0 }),
  powershell('ch02-windows-ping', 'PC-DIRECTION', `ping -n 2 ${treval.lanGateway}`, [/Received = 2, Lost = 0 \(0% loss\)/]),
  linux('ch02-tour', 'GW-BREZAC', `for ip in ${treval.public} ${kermaric.public} ${ancelin.public} ${extranet.public}; do echo "$ip : $(ping -c 2 -q $ip | grep packets)"; done`, [/(?:^203\.0\.113\.\d+ : 2 packets transmitted, 2 received, 0% packet loss, time \d+ms\n?){4}/m]),
  linux('ch02-prive-refuse', 'PC-ANCELIN', `ping -c 2 ${ancelin.lanGateway}\nping -c 2 ${brezac.server}`, [NO_LOSS, ALL_LOST]),
  ios('ch02-pas-de-route', 'R-EST', `show ip route ${brezac.server}`, [/^% (?:Network|Subnet) not in table$/m]),
  linux('ch02-capture', 'ECOUTE', 'tcpdump -i eth0 -n icmp -w ping.pcap &', [/^tcpdump: listening on eth0/m]),
  fortios('ch02-capture-ping', 'FGT-TREVAL', `execute ping ${brezac.public}`, [/0% packet loss/]),
  linux('ch02-capture-lecture', 'ECOUTE', 'kill %1\ntcpdump -n -r ping.pcap | head -n 4', [new RegExp(`IP ${dotted(treval.public)} > ${dotted(brezac.public)}: ICMP echo request`), new RegExp(`IP ${dotted(brezac.public)} > ${dotted(treval.public)}: ICMP echo reply`)]),
  linux('ch02-ex-capture', 'ECOUTE', 'tcpdump -i eth0 -n icmp -w enigme.pcap &', [/^tcpdump: listening on eth0/m]),
  linux('ch02-ex-ping', 'SRV-LABO', `ping -c 2 ${treval.public}`, [ALL_LOST]),
  linux('ch02-ex-lecture', 'ECOUTE', 'kill %1\ntcpdump -n -r enigme.pcap', [new RegExp(`IP ${dotted(brezac.server)} > ${dotted(treval.public)}: ICMP echo request`)], { forbids: [/echo reply/] }),
];

const CTR = 'openssl enc -aes-256-ctr -K $(cat cle.txt) -iv $(cat iv.txt)';
const CBC = 'openssl enc -aes-256-cbc -K $(cat cle.txt) -iv $(cat iv.txt)';
const HMAC = 'openssl dgst -sha256 -mac HMAC -macopt hexkey:$(cat cle-hmac.txt)';

const TOOLBOX: readonly TutorialStep[] = [
  linux('ch03-paillasse', 'SRV-LABO', "mkdir chimie && cd chimie\ncat > recette.txt <<'EOF'\nFroment tendre de Kermaric : 70 %\nPetit epeautre d'Ancelin : 22 %\nSeigle de Brezac, torrefie 12 minutes : 8 %\nEOF\nopenssl version", [/^OpenSSL 3\.0\.2 /m]),
  linux('ch03-cle', 'SRV-LABO', 'openssl rand -hex 32 > cle.txt\nopenssl rand -hex 16 > iv.txt\ncat cle.txt iv.txt', [HEX_KEY, /^[0-9a-f]{32}$/m]),
  linux('ch03-chiffrer', 'SRV-LABO', `${CBC} -in recette.txt -out recette.enc\nxxd recette.enc`, [DUMP_LINE], { forbids: [/Froment|padding/] }),
  linux('ch03-dechiffrer', 'SRV-LABO', `${CBC} -d -in recette.enc`, [/^Froment tendre de Kermaric : 70 %$/m]),
  linux('ch03-mauvaise-cle', 'SRV-LABO', 'openssl enc -aes-256-cbc -K $(openssl rand -hex 32) -iv $(cat iv.txt) -d -in recette.enc -out /dev/null', [/bad decrypt|^\s*$/], { forbids: [/Froment/] }),
  linux('ch03-tailles', 'SRV-LABO', 'ls -l recette.txt recette.enc', [/ 110 .* recette\.txt$/m, / 112 .* recette\.enc$/m]),
  linux('ch03-ecb', 'SRV-LABO', "printf 'Froment : 40 t.\\n%.0s' 1 2 3 > semaine.txt\ncat semaine.txt\nopenssl enc -aes-256-ecb -K $(cat cle.txt) -in semaine.txt | xxd", [/^00000000: ((?:[0-9a-f]{4} ){8}).*\n00000010: \1.*\n00000020: \1/m]),
  linux('ch03-cbc', 'SRV-LABO', `${CBC} -in semaine.txt | xxd`, [DUMP_LINE], { forbids: [/^00000000: ((?:[0-9a-f]{4} ){8}).*\n00000010: \1/m] }),
  linux('ch03-ctr', 'SRV-LABO', `printf 'Froment : 40 t.\\n' > commande.txt\n${CTR} -in commande.txt -out commande.enc\nxxd commande.enc`, [DUMP_LINE]),
  linux('ch03-octet', 'SRV-LABO', "octet=$(xxd -p -s 10 -l 1 commande.enc)\nfaux=$(printf '%02x' $(( 0x$octet ^ 0x34 ^ 0x39 )))\necho \"$octet devient $faux\"", [/^[0-9a-f]{2} devient [0-9a-f]{2}$/m], { capture: { OCTET: /^([0-9a-f]{2}) devient/m, OCTET_FAUX: /devient ([0-9a-f]{2})$/m } }),
  linux('ch03-falsifier', 'SRV-LABO', '(head -c 10 commande.enc; echo $faux | xxd -r -p; tail -c +12 commande.enc) > falsifiee.enc\nxxd falsifiee.enc', [DUMP_LINE]),
  linux('ch03-falsifiee-lue', 'SRV-LABO', `${CTR} -d -in falsifiee.enc`, [/^Froment : 90 t\.$/m]),
  linux('ch03-empreinte', 'SRV-LABO', 'sha256sum recette.txt\nsed \'s/12 minutes/13 minutes/\' recette.txt | sha256sum', [SHA256_LINE('recette.txt'), SHA256_LINE('-')]),
  linux('ch03-empreinte-inutile', 'SRV-LABO', 'sha256sum commande.enc falsifiee.enc', [SHA256_LINE('commande.enc'), SHA256_LINE('falsifiee.enc')]),
  linux('ch03-hmac', 'SRV-LABO', `openssl rand -hex 32 > cle-hmac.txt\n${HMAC} commande.enc falsifiee.enc`, [HMAC_LINE('commande.enc'), HMAC_LINE('falsifiee.enc')]),
  linux('ch03-ex-coulisses', 'SRV-LABO', `for n in 1 2 3; do echo "Livraison $n : $((n * 10)) sacs de seigle" > livraison-$n.txt; done\n${HMAC} livraison-*.txt > sceaux.txt\nsed -i 's/20 sacs/12 sacs/' livraison-2.txt\nsha256sum livraison-*.txt > empreintes.txt\ncat sceaux.txt`, [HMAC_LINE('livraison-1.txt'), HMAC_LINE('livraison-3.txt')]),
  linux('ch03-ex-empreintes', 'SRV-LABO', 'sha256sum -c empreintes.txt', [/^livraison-1\.txt: OK\nlivraison-2\.txt: OK\nlivraison-3\.txt: OK$/m]),
  linux('ch03-ex-sceaux', 'SRV-LABO', `${HMAC} livraison-*.txt | diff sceaux.txt -\ncat livraison-2.txt`, [/^2c2$/m, /^< HMAC-SHA2-256\(livraison-2\.txt\)/m, /^Livraison 2 : 12 sacs/m]),
];

const NEW_KEY = (name: string): string => `openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out ${name}.key\nopenssl pkey -in ${name}.key -pubout -out ${name}.pub`;
const SEND = (file: string, as = ''): string => `curl -s -T ${file} $CASIER/${as}`;
const FETCH = (file: string, as = file): string => `curl -s $CASIER/${file} -o ${as}`;
const AGREE = (mine: string, theirs: string, secret = 'secret'): string => `openssl pkeyutl -derive -inkey ${mine}.key -peerkey ${theirs}.pub -out ${secret}.bin`;
const SHOW_SECRET = (secret = 'secret'): string => `xxd -p -c 32 ${secret}.bin`;
const SEAL = (secret: string, from: string, to: string): string => `openssl enc -aes-256-cbc -K $(xxd -p -c 32 ${secret}.bin) -iv $(cat iv.txt) -in ${from} -out ${to}`;
const UNSEAL = (secret: string, file: string): string => `openssl enc -d -aes-256-cbc -K $(xxd -p -c 32 ${secret}.bin) -iv $(cat iv.txt) -in ${file}`;
const PROOF = (key: string, file: string): string => `openssl dgst -sha256 -hmac '${key}' ${file}`;

const AGREEING_IN_PUBLIC: readonly TutorialStep[] = [
  linux('ch04-petit-yannick', 'NOMADE-LNX', 'a=6\necho $(( 5**a % 23 ))', [/^8$/m]),
  linux('ch04-petit-brezac', 'GW-BREZAC', 'b=15\necho $(( 5**b % 23 ))', [/^19$/m]),
  linux('ch04-petit-secret-yannick', 'NOMADE-LNX', 'echo $(( 19**a % 23 ))', [/^2$/m]),
  linux('ch04-petit-secret-brezac', 'GW-BREZAC', 'echo $(( 8**b % 23 ))', [/^2$/m]),
  linux('ch04-petit-espion', 'ECOUTE', 'for x in $(seq 1 22); do [ $(( 5**x % 23 )) -eq 8 ] && echo "a = $x"; done', [/^a = 6$/m]),

  linux('ch04-ecoute', 'ECOUTE', 'tcpdump -i eth0 -n -w cles.pcap &', [/^tcpdump: listening on eth0/m]),
  linux('ch04-cle-yannick', 'NOMADE-LNX', `CASIER=${DROPBOX}\n${NEW_KEY('yannick')}\ncat yannick.pub\n${SEND('yannick.pub')}`, [PUBLIC_KEY]),
  linux('ch04-cle-brezac', 'GW-BREZAC', `CASIER=${DROPBOX}\n${NEW_KEY('brezac')}\n${SEND('brezac.pub')}\n${FETCH('yannick.pub')}\n${AGREE('brezac', 'yannick')}\n${SHOW_SECRET()}`, [HEX_KEY]),
  linux('ch04-secret-yannick', 'NOMADE-LNX', `${FETCH('brezac.pub')}\n${AGREE('yannick', 'brezac')}\n${SHOW_SECRET()}`, [HEX_KEY]),
  linux('ch04-envoi', 'NOMADE-LNX', `echo 'Le Gall : 40 tonnes de froment' > commande.txt\nopenssl rand -hex 16 > iv.txt\n${SEAL('secret', 'commande.txt', 'commande.enc')}\n${SEND('iv.txt')}\n${SEND('commande.enc')}`, [/^$/]),
  linux('ch04-reception', 'GW-BREZAC', `${FETCH('iv.txt')}\n${FETCH('commande.enc')}\n${UNSEAL('secret', 'commande.enc')}`, [/^Le Gall : 40 tonnes de froment$/m]),
  linux('ch04-espion-bredouille', 'ECOUTE', "kill %1\nstrings cles.pcap | grep -A 3 'BEGIN PUBLIC KEY' | head -n 9\nstrings cles.pcap | grep -c tonnes", [/-----BEGIN PUBLIC KEY-----$/m, /^0$/m]),

  linux('ch04-mitm-yannick', 'NOMADE-LNX', `${NEW_KEY('yannick')}\n${SEND('yannick.pub')}`, [/^$/]),
  linux('ch04-mitm-espion-1', 'ECOUTE', `CASIER=${DROPBOX}\n${NEW_KEY('espion')}\n${FETCH('yannick.pub', 'vrai-yannick.pub')}\n${SEND('espion.pub', 'yannick.pub')}`, [/^$/]),
  linux('ch04-mitm-brezac', 'GW-BREZAC', `${NEW_KEY('brezac')}\n${SEND('brezac.pub')}\n${FETCH('yannick.pub')}\n${AGREE('brezac', 'yannick')}\n${SHOW_SECRET()}`, [HEX_KEY]),
  linux('ch04-mitm-espion-2', 'ECOUTE', `${FETCH('brezac.pub', 'vrai-brezac.pub')}\n${SEND('espion.pub', 'brezac.pub')}\n${AGREE('espion', 'vrai-yannick', 'cote-yannick')}\n${AGREE('espion', 'vrai-brezac', 'cote-brezac')}\n${SHOW_SECRET('cote-yannick')}\n${SHOW_SECRET('cote-brezac')}`, [/^[0-9a-f]{64}\n[0-9a-f]{64}$/m]),
  linux('ch04-mitm-envoi', 'NOMADE-LNX', `${FETCH('brezac.pub')}\n${AGREE('yannick', 'brezac')}\n${SHOW_SECRET()}\n${SEAL('secret', 'commande.txt', 'commande.enc')}\n${SEND('commande.enc')}`, [HEX_KEY]),
  linux('ch04-mitm-lecture', 'ECOUTE', `${FETCH('iv.txt')}\n${FETCH('commande.enc')}\n${UNSEAL('cote-yannick', 'commande.enc')} | tee vraie.txt\nsed 's/40/400/' vraie.txt > fausse.txt\n${SEAL('cote-brezac', 'fausse.txt', 'commande.enc')}\n${SEND('commande.enc')}`, [/^Le Gall : 40 tonnes de froment$/m]),
  linux('ch04-mitm-reception', 'GW-BREZAC', `${FETCH('commande.enc')}\n${UNSEAL('secret', 'commande.enc')}`, [/^Le Gall : 400 tonnes de froment$/m]),

  linux('ch04-psk-yannick', 'NOMADE-LNX', PROOF(PRE_SHARED_KEY, 'yannick.pub'), [HMAC_LINE('yannick.pub')]),
  linux('ch04-psk-brezac', 'GW-BREZAC', PROOF(PRE_SHARED_KEY, 'yannick.pub'), [HMAC_LINE('yannick.pub')]),
  linux('ch04-psk-faible', 'NOMADE-LNX', `${PROOF('treval', 'yannick.pub')} > preuve.txt\n${SEND('preuve.txt')}`, [/^$/]),
  linux('ch04-psk-dictionnaire', 'ECOUTE', `${FETCH('preuve.txt')}\ncp vrai-yannick.pub yannick.pub\nfor mot in farine moulin froment seigle kermaric ancelin brezac treval yannick; do openssl dgst -sha256 -hmac $mot yannick.pub | cmp -s - preuve.txt && echo "la cle est : $mot"; done`, [/^la cle est : treval$/m]),

  linux('ch04-identite', 'GW-BREZAC', `${NEW_KEY('identite')}\ncat identite.pub`, [PUBLIC_KEY], { capture: { IDENTITE: new RegExp(`(${PUBLIC_KEY.source})`) } }),
  linux('ch04-identite-remise', 'NOMADE-LNX', "cat > identite-brezac.pub <<'EOF'\n$IDENTITE\nEOF", [/^$/]),
  linux('ch04-signer', 'GW-BREZAC', `openssl dgst -sha256 -sign identite.key -out brezac.sig brezac.pub\n${SEND('brezac.sig')}`, [/^$/]),
  linux('ch04-verifier', 'NOMADE-LNX', `${FETCH('brezac.sig')}\nopenssl dgst -sha256 -verify identite-brezac.pub -signature brezac.sig brezac.pub`, [/^Verification failure$/m]),
  linux('ch04-verifier-vraie', 'GW-BREZAC', 'openssl dgst -sha256 -verify identite.pub -signature brezac.sig brezac.pub', [/^Verified OK$/m]),

  linux('ch04-ex-brezac', 'GW-BREZAC', `${NEW_KEY('brezac')}\nopenssl dgst -sha256 -sign identite.key -out brezac.sig brezac.pub\n${SEND('brezac.pub')}\n${SEND('brezac.sig')}`, [/^$/]),
  linux('ch04-ex-yannick', 'NOMADE-LNX', `${FETCH('brezac.pub')}\n${FETCH('brezac.sig')}\nopenssl dgst -sha256 -verify identite-brezac.pub -signature brezac.sig brezac.pub\n${NEW_KEY('yannick')}\n${AGREE('yannick', 'brezac')}\n${SHOW_SECRET()}\n${PROOF(PRE_SHARED_KEY, 'yannick.pub')} > preuve.txt\n${SEND('yannick.pub')}\n${SEND('preuve.txt')}`, [/^Verified OK$/m, HEX_KEY]),
  linux('ch04-ex-brezac-verif', 'GW-BREZAC', `${FETCH('yannick.pub')}\n${FETCH('preuve.txt')}\n${PROOF(PRE_SHARED_KEY, 'yannick.pub')} | cmp - preuve.txt && echo "c'est bien Yannick"\n${AGREE('brezac', 'yannick')}\n${SHOW_SECRET()}`, [/^c'est bien Yannick$/m, HEX_KEY]),
];

const UNDER_THE_HOOD: readonly TutorialStep[] = [
  linux('ch05-protocoles', 'SRV-LABO', "grep -E '^(icmp|tcp|udp|esp|ah)\\s' /etc/protocols", [/^esp\s+50\s/m, /^ah\s+51\s/m]),
  linux('ch05-ports', 'SRV-LABO', "grep -E '^(isakmp|ipsec-nat-t)' /etc/services", [/^isakmp\s+500\/udp/m, /^ipsec-nat-t\s+4500\/udp/m]),
  linux('ch05-clair', 'SRV-LABO', "printf 'Froment : 40 t.\\n' > interieur\nprintf '0102030405060708090a0b0c0d0e0e04' | xxd -r -p > remorque\ncat interieur remorque > clair\nxxd clair", [/^00000010: 0102 0304 0506 0708 090a 0b0c 0d0e 0e04 /m]),
  linux('ch05-chiffre', 'SRV-LABO', `openssl rand -hex 16 > iv.txt\n${CBC} -nopad -in clair -out chiffre\nxxd -r -p iv.txt > iv\nls -l iv chiffre`, [/ 32 .* chiffre$/m, / 16 .* iv$/m]),
  linux('ch05-assembler', 'SRV-LABO', `echo 'c0ffee01 00000001' | xxd -r -p > entete\ncat entete iv chiffre > corps\n${HMAC} -binary corps | head -c 16 > sceau\ncat corps sceau > paquet.esp\nxxd paquet.esp`, [/^00000000: c0ff ee01 0000 0001 /m, /^00000040: (?:[0-9a-f]{4} ){4}/m]),
  linux('ch05-spi', 'SRV-LABO', 'xxd -p -l 4 paquet.esp\nxxd -p -s 4 -l 4 paquet.esp', [/^c0ffee01\n00000001$/m]),
  linux('ch05-verifier', 'SRV-LABO', `tail -c 16 paquet.esp | xxd -p\nhead -c -16 paquet.esp > corps-recu\n${HMAC} -binary corps-recu | head -c 16 | xxd -p`, [/^([0-9a-f]{32})\n\1$/m]),
  linux('ch05-ouvrir', 'SRV-LABO', 'openssl enc -d -aes-256-cbc -nopad -K $(cat cle.txt) -iv $(xxd -p -s 8 -l 16 paquet.esp) -in <(tail -c +25 corps-recu) | xxd', [/^00000000: 4672 6f6d 656e 7420 3a20 3430 2074 2e0a {2}Froment : 40 t\.\.$/m]),
  linux('ch05-ex-coulisses', 'SRV-LABO', "(head -c 7 paquet.esp; printf '\\x02'; tail -c +9 paquet.esp) > suspect.esp\nxxd -l 16 suspect.esp", [/^00000000: c0ff ee01 0000 0002 /m]),
  linux('ch05-ex-verifier', 'SRV-LABO', `tail -c 16 suspect.esp | xxd -p\nhead -c -16 suspect.esp > corps-suspect\n${HMAC} -binary corps-suspect | head -c 16 | xxd -p`, [/^([0-9a-f]{32})\n(?!\1)[0-9a-f]{32}$/m]),
];

const LINK_LAN = '0.0.0.255';
const REPLIES = (count: number): RegExp => new RegExp(`Received = ${count}, Lost = 0 \\(0% loss\\)`);
const ESP = /IP 203\.0\.113\.10 > 203\.0\.113\.14: ESP\(spi=0x[0-9a-f]{8},seq=0x1\), length 104$/m;
const PING_ANCELIN = `ping -n 4 ${ancelin.desk}`;

const FIRST_TUNNEL: readonly TutorialStep[] = [
  ios('ch06-cisco-phase1', 'R-KERMARIC', `configure terminal\ncrypto isakmp policy 10\nencryption aes 256\nhash sha256\nauthentication pre-share\ngroup 14\nlifetime 28800\nexit\ncrypto isakmp key ${PRE_SHARED_KEYS.kermaricAncelin} address ${ancelin.public}\nend`, [IOS_CONFIGURED], { forbids: [/^%/m] }),
  ios('ch06-cisco-phase1-verif', 'R-KERMARIC', 'show crypto isakmp policy', [/AES - Advanced Encryption Standard \(256 bit keys\)/, /#14 \(2048 bit\)/, /28800 seconds/]),
  ios('ch06-cisco-phase2', 'R-KERMARIC', `configure terminal\ncrypto ipsec transform-set AES256-SHA256 esp-aes 256 esp-sha256-hmac\nmode tunnel\nexit\nip access-list extended KERMARIC-ANCELIN\npermit ip 10.20.0.0 ${LINK_LAN} 10.30.0.0 ${LINK_LAN}\nexit`, [IOS_CONFIGURED], { forbids: [/^%/m] }),
  ios('ch06-cisco-map', 'R-KERMARIC', `crypto map MOULINS 10 ipsec-isakmp\nset peer ${ancelin.public}\nset transform-set AES256-SHA256\nmatch address KERMARIC-ANCELIN\nexit\ninterface GigabitEthernet0/0\ncrypto map MOULINS\nend\nwrite memory`, [/^\[OK\]$/m], { forbids: [/^%/m] }),
  ios('ch06-cisco-map-verif', 'R-KERMARIC', 'show crypto map', [/Peer = 203\.0\.113\.14/, /AES256-SHA256: \{ esp-aes 256 esp-sha256-hmac \}/, /Interfaces using crypto map MOULINS:\n\s+GigabitEthernet0\/0/]),
  vrp('ch06-huawei-phase1', 'R-ANCELIN', `system-view\nike proposal 10\nencryption-algorithm aes-256\nauthentication-algorithm sha2-256\nauthentication-method pre-share\ndh group14\nsa duration 28800\nquit\nike peer KERMARIC\nundo version 2\nexchange-mode main\npre-shared-key cipher ${PRE_SHARED_KEYS.kermaricAncelin}\nike-proposal 10\nremote-address ${kermaric.public}\nquit`, [VRP_CONFIGURED], { forbids: [/^Error/m] }),
  vrp('ch06-huawei-phase2', 'R-ANCELIN', `acl number 3000\nrule 5 permit ip source 10.30.0.0 ${LINK_LAN} destination 10.20.0.0 ${LINK_LAN}\nquit\nipsec proposal AES256-SHA256\nencapsulation-mode tunnel\ntransform esp\nesp authentication-algorithm sha2-256\nesp encryption-algorithm aes-256\nquit\nipsec policy MOULINS 10 isakmp\nsecurity acl 3000\nike-peer KERMARIC\nproposal AES256-SHA256\nquit\ninterface GigabitEthernet0/0/0\nipsec policy MOULINS\nquit\nquit\nsave`, [/Save the configuration successfully\./], { forbids: [/^Error/m] }),
  vrp('ch06-huawei-verif', 'R-ANCELIN', 'display ike proposal number 10\ndisplay ipsec policy', [/DH group +: MODP-2048/, /Encryption algorithm +: AES-CBC-256/, /Security data flow: 3000/, /Peer name +: +KERMARIC/]),
  ios('ch06-rien-encore', 'R-KERMARIC', 'show crypto isakmp sa\nshow crypto ipsec sa', [/^No IPSec SAs established\.$/m], { forbids: [/QM_IDLE/] }),

  listen('ch06-ecoute', 'premier.pcap', 'ip'),
  powershell('ch06-premier-ping', 'PC-KERMARIC', PING_ANCELIN, [REPLIES(4)]),
  stopAndRead('ch06-ecoute-lecture', 'tcpdump -n -r premier.pcap', [/isakmp: phase 1 I ident$/m, /oakley-quick\[E\]$/m, ESP], [/ICMP|10\.[23]0\./]),
  ios('ch06-isakmp-sa', 'R-KERMARIC', 'show crypto isakmp sa', [/^203\.0\.113\.14 +203\.0\.113\.10 +QM_IDLE +1001 +ACTIVE$/m]),
  ios('ch06-ipsec-sa', 'R-KERMARIC', 'show crypto ipsec sa', [/#pkts encaps: 4, #pkts encrypt: 4/, /#pkts decaps: 4, #pkts decrypt: 4/, /plaintext mtu 1438/, /Status: ACTIVE\(ACTIVE\)/]),
  vrp('ch06-huawei-ike-sa', 'R-ANCELIN', 'display ike sa', [/^ +1001 +203\.0\.113\.10:500 +RD\|A +v1:1 /m, /^ +1 +203\.0\.113\.10:500 +RD\|A +v1:2 /m]),
  vrp('ch06-huawei-ipsec-sa', 'R-ANCELIN', 'display ipsec sa', [/Outpacket count +: 4/, /Inpacket count +: 4/, /Flow source +: 10\.30\.0\.0/]),
  ios('ch06-ping-routeur', 'R-KERMARIC', `ping ${ancelin.desk}\nping ${ancelin.desk} source GigabitEthernet0/1`, [/Success rate is 0 percent \(0\/5\)/, /Success rate is 100 percent \(5\/5\)/]),

  linux('ch06-tp-recette', 'PC-ANCELIN', "apt install -y nginx > /dev/null 2>&1\ncat > /var/www/html/recette.txt <<'EOF'\nFARINE DE TREVAL\nLe secret : torrefier le seigle 12 minutes a 160 degres.\nEOF\ncurl -s http://localhost/recette.txt", [/^FARINE DE TREVAL$/m]),
  listen('ch06-tp-ecoute', 'preuve.pcap', 'ip'),
  powershell('ch06-tp-telecharger', 'PC-KERMARIC', `curl.exe -s http://${ancelin.desk}/recette.txt`, [/^FARINE DE TREVAL$/m]),
  stopAndRead('ch06-tp-preuve', "strings preuve.pcap | grep -c -E 'FARINE|secret|HTTP'\ntcpdump -n -r preuve.pcap | cut -d ' ' -f 2-5 | sort | uniq -c", [/^0$/m, /^ +\d+ IP 203\.0\.113\.10 > 203\.0\.113\.14:$/m], [/10\.[23]0\./]),
  vrp('ch06-tp-coulisses', 'R-ANCELIN', `system-view\nacl number 3000\nundo rule 5\nrule 5 permit ip source 10.30.0.0 0.0.255.255 destination 10.20.0.0 ${LINK_LAN}\nquit\nquit`, [VRP_CONFIGURED], { forbids: [/^Error/m] }),
  ios('ch06-tp-coulisses-reset', 'R-KERMARIC', 'clear crypto session', [/^\s*$/]),
  linux('ch06-tp-ancelin-appelle', 'PC-ANCELIN', `ping -c 3 ${kermaric.desk}`, [ALL_LOST]),
  ios('ch06-tp-constat', 'R-KERMARIC', 'show crypto isakmp sa\nshow crypto ipsec sa', [/QM_IDLE/, /^No IPSec SAs established\.$/m]),
  powershell('ch06-tp-kermaric-appelle', 'PC-KERMARIC', `ping -n 2 ${ancelin.desk}`, [REPLIES(2)]),
  linux('ch06-tp-ancelin-rappelle', 'PC-ANCELIN', `ping -c 3 ${kermaric.desk}`, [NO_LOSS]),
  vrp('ch06-tp-acl-huawei', 'R-ANCELIN', 'display acl 3000', [/rule 5 permit ip source 10\.30\.0\.0 0\.0\.255\.255/]),
  ios('ch06-tp-acl-cisco', 'R-KERMARIC', 'show access-lists KERMARIC-ANCELIN', [/10 permit ip 10\.20\.0\.0 0\.0\.0\.255 10\.30\.0\.0 0\.0\.0\.255/]),
  vrp('ch06-tp-reparer', 'R-ANCELIN', `system-view\nacl number 3000\nundo rule 5\nrule 5 permit ip source 10.30.0.0 ${LINK_LAN} destination 10.20.0.0 ${LINK_LAN}\nquit\nquit\nsave`, [/Save the configuration successfully\./], { forbids: [/^Error/m] }),
  ios('ch06-tp-repartir', 'R-KERMARIC', 'clear crypto session', [/^\s*$/]),
  linux('ch06-tp-verifier', 'PC-ANCELIN', `ping -c 3 ${kermaric.desk}`, [NO_LOSS]),
];

const READING_PAUSE_MS = 20_000;

export const PART_ONE_STEPS: readonly TutorialStep[] = [
  ...FOREWORD, ...WHY_ENCRYPT, ...LABORATORY, ...TOOLBOX, ...AGREEING_IN_PUBLIC, ...UNDER_THE_HOOD, ...FIRST_TUNNEL,
].map((step) => ({ advanceMs: READING_PAUSE_MS, ...step }));
