import type { TutorialStep } from '@/labs/tutorial/engine';
import { administrator, fortios, ios, linux, powershell } from '@/labs/tutorial/deviceSteps';
import { ESSAY_KEY } from '../keys';
import { MILLS, SALES_ACCOUNT } from '../plan';
import { FORTIOS_REFUSED, IOS_CONFIGURED, REFUSED, SILENT, listen, stopAndRead } from './listening';

const { treval, hotel, extranet, kermaric, ancelin, brezac } = MILLS;
const NO_LOSS = /, 0% packet loss/;
const ALL_LOST = /, 100% packet loss/;
const ROAMER = '10.99.0.10';
const CONNECTED = /^connection 'moulins' established successfully$/m;

const CROSSING_A_NAT: readonly TutorialStep[] = [
  ios('ch16-boite', 'BOX-HOTEL', 'enable\nshow ip nat translations', [/No NAT translations|Inside global/]),
  linux('ch16-traduit', 'NOMADE-LNX', `ping -c 1 ${treval.public}`, [NO_LOSS]),
  ios('ch16-traduit-table', 'BOX-HOTEL', 'show ip nat translations', [/icmp +203\.0\.113\.6:\d+ +192\.168\.1\.21:\d+/]),

  fortios('ch16-fgt-phase1', 'FGT-TREVAL', `config vpn ipsec phase1-interface\nedit "VPN-ESSAI"\nset type dynamic\nset interface "wan1"\nset ike-version 2\nset peertype any\nset net-device disable\nset proposal aes256-sha256\nset dhgrp 14\nset nattraversal disable\nset mode-cfg enable\nset ipv4-start-ip ${ROAMER}\nset ipv4-end-ip 10.99.0.50\nset ipv4-netmask 255.255.255.0\nset psksecret "${ESSAY_KEY}"\nnext\nend`, [/new entry 'VPN-ESSAI' added/], FORTIOS_REFUSED),
  fortios('ch16-fgt-suite', 'FGT-TREVAL', 'config vpn ipsec phase2-interface\nedit "VPN-ESSAI-P2"\nset phase1name "VPN-ESSAI"\nset proposal aes256-sha256\nset pfs disable\nnext\nend\nconfig firewall policy\nedit 30\nset name "Essai-vers-Treval"\nset srcintf "VPN-ESSAI"\nset dstintf "port1"\nset srcaddr "all"\nset dstaddr "NET-TREVAL"\nset action accept\nset schedule "always"\nset service "ALL"\nnext\nedit 31\nset name "Treval-vers-Essai"\nset srcintf "port1"\nset dstintf "VPN-ESSAI"\nset srcaddr "NET-TREVAL"\nset dstaddr "all"\nset action accept\nset schedule "always"\nset service "ALL"\nnext\nend', [/new entry '31' added/], FORTIOS_REFUSED),
  linux('ch16-installer', 'NOMADE-LNX', 'apt install -y strongswan', [/Setting up strongswan/]),
  linux('ch16-configurer', 'NOMADE-LNX', `cat > /etc/ipsec.conf <<'EOF'\nconn moulins\n    keyexchange=ikev2\n    left=%defaultroute\n    leftsourceip=%config\n    right=${treval.public}\n    rightsubnet=10.10.0.0/24\n    authby=secret\n    ike=aes256-sha256-modp2048!\n    esp=aes256-sha256!\n    auto=add\nEOF\necho '${treval.public} : PSK "${ESSAY_KEY}"' >> /etc/ipsec.secrets\nipsec restart`, [/Starting strongSwan 5\.9\.5 IPsec/]),
  listen('ch16-sans-ecoute', 'sans-natt.pcap', `host ${hotel.public}`),
  linux('ch16-sans-monter', 'NOMADE-LNX', 'ipsec up moulins', [CONNECTED]),
  linux('ch16-sans-ping', 'NOMADE-LNX', `ping -c 3 ${treval.server}`, [ALL_LOST]),
  stopAndRead('ch16-sans-lecture', 'tcpdump -n -r sans-natt.pcap', [/203\.0\.113\.6 > 203\.0\.113\.2: ESP/, /203\.0\.113\.2 > 203\.0\.113\.6: ESP/], [/4500/]),
  linux('ch16-sans-compteurs', 'NOMADE-LNX', 'ipsec statusall | grep bytes_i', [/ 0 bytes_i, 252 bytes_o \(3 pkts/]),
  ios('ch16-sans-table', 'BOX-HOTEL', 'show ip nat translations', [/^50 +203\.0\.113\.6:\d+ +192\.168\.1\.21:0/m]),

  linux('ch16-avec-fermer', 'NOMADE-LNX', 'ipsec down moulins', [/closed successfully/]),
  fortios('ch16-avec-natt', 'FGT-TREVAL', 'config vpn ipsec phase1-interface\nedit "VPN-ESSAI"\nset nattraversal enable\nnext\nend', SILENT, FORTIOS_REFUSED),
  listen('ch16-avec-ecoute', 'avec-natt.pcap', `host ${hotel.public}`),
  linux('ch16-avec-monter', 'NOMADE-LNX', `ipsec up moulins\nping -c 3 ${treval.server}`, [CONNECTED, NO_LOSS]),
  stopAndRead('ch16-avec-lecture', 'tcpdump -n -r avec-natt.pcap', [/203\.0\.113\.6\.4500 > 203\.0\.113\.2\.4500: NONESP-encap: isakmp: child_sa  ikev2_auth\[I\]/, /203\.0\.113\.6\.4500 > 203\.0\.113\.2\.4500: UDP-encap: ESP/]),
  linux('ch16-avec-empreintes', 'ECOUTE', "tcpdump -n -v -r avec-natt.pcap udp port 500 | grep -E 'isakmp|nat_detection'", [/nat_detection_source_ip/]),
  linux('ch16-avec-taille', 'ECOUTE', "tcpdump -n -v -r avec-natt.pcap | grep 'length 164' | head -n 1", [/proto UDP \(17\), length 164/]),
  ios('ch16-avec-table', 'BOX-HOTEL', 'show ip nat translations', [/203\.0\.113\.6:4500 +192\.168\.1\.21:4500/]),
  fortios('ch16-avec-passerelle', 'FGT-TREVAL', 'diagnose vpn ike gateway list name VPN-ESSAI', [/203\.0\.113\.2:4500 -> 203\.0\.113\.6:4500/, /assigned IPv4 address: 10\.99\.0\.10/]),

  ios('ch16-silence-boite', 'BOX-HOTEL', 'configure terminal\nip nat translation udp-timeout 60\nend', [IOS_CONFIGURED], REFUSED),
  linux('ch16-silence-client', 'NOMADE-LNX', "grep 'keep_alive =' /etc/strongswan.d/charon.conf\nsed -i 's/# keep_alive = 20s/keep_alive = 0/' /etc/strongswan.d/charon.conf\nipsec restart\nipsec up moulins", [/# keep_alive = 20s/, CONNECTED]),
  linux('ch16-silence-avant', 'SRV-ERP', `ping -c 2 ${ROAMER}`, [NO_LOSS]),
  linux('ch16-silence-apres', 'SRV-ERP', `ping -c 2 ${ROAMER}`, [ALL_LOST], { advanceMs: 90_000 }),
  ios('ch16-silence-table', 'BOX-HOTEL', 'show ip nat translations', [/No NAT translations/]),
  linux('ch16-vivant-client', 'NOMADE-LNX', "sed -i 's/keep_alive = 0/keep_alive = 20s/' /etc/strongswan.d/charon.conf\nipsec restart\nipsec up moulins", [CONNECTED]),
  listen('ch16-vivant-ecoute', 'vivant.pcap', `host ${hotel.public}`),
  linux('ch16-vivant-apres', 'SRV-ERP', `ping -c 2 ${ROAMER}`, [NO_LOSS], { advanceMs: 90_000 }),
  stopAndRead('ch16-vivant-lecture', 'tcpdump -n -r vivant.pcap | head -n 4', [/isakmp-nat-keep-alive/]),
  linux('ch16-vivant-journal', 'NOMADE-LNX', "grep 'keep alive' /var/log/syslog | tail -n 3", [/sending keep alive to 203\.0\.113\.2\[4500\]/]),

  ios('ch16-exo-coulisses', 'BOX-HOTEL', 'configure terminal\nip access-list extended HOTEL\ndeny udp any any eq 4500\npermit ip any any\nexit\ninterface GigabitEthernet0/1\nip access-group HOTEL in\nend', [IOS_CONFIGURED], REFUSED),
  linux('ch16-exo-panne', 'NOMADE-LNX', 'ipsec down moulins\nipsec up moulins', [/giving up after/]),
  listen('ch16-exo-ecoute', 'hotel.pcap', `host ${hotel.public}`),
  linux('ch16-exo-essai', 'NOMADE-LNX', `ping -c 1 ${treval.public}\nipsec up moulins | tail -n 3`, [NO_LOSS, /failed/]),
  stopAndRead('ch16-exo-lecture', 'tcpdump -n -r hotel.pcap', [/ikev2_init\[I\]/, /ikev2_init\[R\]/], [/4500/]),
  ios('ch16-exo-coupable', 'BOX-HOTEL', 'show access-lists HOTEL', [/deny udp any any eq (?:4500|non500-isakmp) \(\d+ matches\)/]),
  ios('ch16-exo-reparer', 'BOX-HOTEL', 'configure terminal\ninterface GigabitEthernet0/1\nno ip access-group HOTEL in\nexit\nno ip access-list extended HOTEL\nno ip nat translation udp-timeout\nend\nwrite memory', [/^\[OK\]$/m], REFUSED),
  linux('ch16-exo-verifier', 'NOMADE-LNX', `ipsec up moulins | tail -n 1\nping -c 2 ${treval.server}`, [CONNECTED, NO_LOSS]),
  linux('ch16-ranger-client', 'NOMADE-LNX', "ipsec down moulins\nsed -i '/Biscotte/d' /etc/ipsec.secrets\nipsec restart", [/closed successfully/]),
  fortios('ch16-ranger-fgt', 'FGT-TREVAL', 'config firewall policy\ndelete 30\ndelete 31\nend\nconfig vpn ipsec phase2-interface\ndelete "VPN-ESSAI-P2"\nend\nconfig vpn ipsec phase1-interface\ndelete "VPN-ESSAI"\nend\nget vpn ipsec tunnel summary', [/'VPN-BREZAC'/], { forbids: [/ESSAI'|Command fail|parse error/] }),
];

const PKI = '/root/pki';
const PEM = (label: string): RegExp => new RegExp(`(-----BEGIN ${label}-----[\\s\\S]*?-----END ${label}-----)`);
const READ_CERTIFICATE = '-noout -serial -subject -issuer -dates -ext basicConstraints,keyUsage,extendedKeyUsage,crlDistributionPoints';
const SIGN = 'openssl ca -config ca.cnf -batch -notext';
const EDGES = { head: 2, tail: 2 };
const HASH = /([0-9a-f]{64})/;
const DROPBOX = `ftp://${SALES_ACCOUNT.login}:${SALES_ACCOUNT.password}@${extranet.public}`;
const BREZAC_NAMES = `-subj "/C=FR/O=Les Moulins de Treval/CN=${brezac.public}" -addext "subjectAltName=IP:${brezac.public}"`;

const THE_AUTHORITY: readonly TutorialStep[] = [
  linux('ch17-atelier', 'SRV-ERP', `mkdir -p -m 700 ${PKI}\ncd ${PKI}\nmkdir emis\ntouch index.txt\necho 1000 > serial\necho 1000 > crlnumber`, SILENT),
  linux('ch17-cle', 'SRV-ERP', 'openssl genrsa -out ca.key 4096\nls -l ca.key', [/^-rw------- 1 root root/m]),
  linux('ch17-racine', 'SRV-ERP', 'openssl req -x509 -new -key ca.key -sha256 -days 3650 -subj "/C=FR/O=Les Moulins de Treval/CN=Moulins Root CA" -out moulins-ca.crt', SILENT),
  linux('ch17-racine-lire', 'SRV-ERP', `openssl x509 -in moulins-ca.crt ${READ_CERTIFICATE}`, [/issuer=C = FR, O = Les Moulins de Treval, CN = Moulins Root CA/, /CA:TRUE/]),
  linux('ch17-reglement', 'SRV-ERP', `cat > ca.cnf <<'EOF'
[ ca ]
default_ca = moulins

[ moulins ]
dir              = ${PKI}
certificate      = $dir/moulins-ca.crt
private_key      = $dir/ca.key
database         = $dir/index.txt
serial           = $dir/serial
crlnumber        = $dir/crlnumber
new_certs_dir    = $dir/emis
default_md       = sha256
default_days     = 825
default_crl_days = 7
policy           = politique
x509_extensions  = passerelle
copy_extensions  = copy
unique_subject   = no

[ politique ]
countryName            = optional
stateOrProvinceName    = optional
localityName           = optional
organizationName       = match
organizationalUnitName = optional
commonName             = supplied

[ passerelle ]
basicConstraints      = critical, CA:FALSE
keyUsage              = critical, digitalSignature
extendedKeyUsage      = serverAuth, clientAuth
crlDistributionPoints = URI:http://${extranet.public}/moulins.crl
EOF`, SILENT),
  linux('ch17-guichet', 'SRV-ERP', `apt install -y tftpd-hpa > /dev/null 2>&1\nsed -i 's/--secure"/--secure --create"/' /etc/default/tftpd-hpa\nmkdir -p /srv/tftp\nchown tftp:tftp /srv/tftp\nsystemctl restart tftpd-hpa\ncp moulins-ca.crt /srv/tftp/`, SILENT),

  fortios('ch17-fgt-demande', 'FGT-TREVAL', `execute vpn certificate local generate rsa FGT-VPN 2048 ${treval.public} FR Bretagne Treval "Les Moulins de Treval" Informatique\nexecute vpn certificate local export tftp FGT-VPN csr FGT-VPN.csr ${treval.server}`, SILENT, FORTIOS_REFUSED),
  linux('ch17-fgt-demande-lire', 'SRV-ERP', 'openssl req -in /srv/tftp/FGT-VPN.csr -noout -verify -subject', [/CN = 203\.0\.113\.2/]),
  linux('ch17-fgt-signer', 'SRV-ERP', `${SIGN} -in /srv/tftp/FGT-VPN.csr -out /srv/tftp/FGT-VPN.crt`, [/^Signature ok$/m, /^Database updated$/m]),
  linux('ch17-fgt-lire', 'SRV-ERP', `openssl x509 -in /srv/tftp/FGT-VPN.crt ${READ_CERTIFICATE}`, [/^serial=1000$/m, /CA:FALSE/]),
  linux('ch17-registre', 'SRV-ERP', 'cat index.txt\nls emis\ncat serial', [/^V\t/m, /^1000\.pem$/m, /^1001$/m]),
  linux('ch17-verifier', 'SRV-ERP', 'openssl verify -CAfile moulins-ca.crt /srv/tftp/FGT-VPN.crt', [/FGT-VPN\.crt: OK$/m]),
  fortios('ch17-fgt-importer', 'FGT-TREVAL', `execute vpn certificate ca import tftp moulins-ca.crt ${treval.server}\nexecute vpn certificate local import tftp FGT-VPN.crt ${treval.server}`, SILENT, FORTIOS_REFUSED),
  fortios('ch17-fgt-vue', 'FGT-TREVAL', 'get vpn certificate ca\nget vpn certificate local | grep FGT', [/CA_Cert_1/, /FGT-VPN/]),

  ios('ch17-cisco-cle', 'R-KERMARIC', 'enable\nconfigure terminal\nip domain-name moulins.example\ncrypto key generate rsa general-keys label KERMARIC modulus 2048', [/The name for the keys will be: KERMARIC/], { forbids: [/^% (?:Invalid|Please)/m] }),
  ios('ch17-cisco-confiance', 'R-KERMARIC', `crypto pki trustpoint MOULINS\nenrollment terminal\nsubject-name CN=${kermaric.public},O=Les Moulins de Treval,C=FR\nrsakeypair KERMARIC\nrevocation-check crl\nexit`, SILENT, REFUSED),
  linux('ch17-racine-pem', 'SRV-ERP', 'cat moulins-ca.crt', [PEM('CERTIFICATE')], { capture: { CA: PEM('CERTIFICATE') }, ...EDGES }),
  ios('ch17-cisco-ca', 'R-KERMARIC', 'crypto pki authenticate MOULINS', [/Trustpoint CA certificate accepted\./], { typed: '$CA\nquit' }),
  linux('ch17-empreinte', 'SRV-ERP', 'openssl x509 -in moulins-ca.crt -noout -fingerprint -md5\nopenssl x509 -in moulins-ca.crt -noout -fingerprint -sha1', [/^sha1 Fingerprint=/im]),
  ios('ch17-cisco-demande', 'R-KERMARIC', 'crypto pki enroll MOULINS', [PEM('CERTIFICATE REQUEST')], { capture: { KERMARIC: PEM('CERTIFICATE REQUEST') } }),
  linux('ch17-cisco-signer', 'SRV-ERP', `cat > kermaric.csr <<'EOF'\n$KERMARIC\nEOF\n${SIGN} -in kermaric.csr -out kermaric.crt\ncat kermaric.crt`, [/^Database updated$/m], { capture: { SIGNED: PEM('CERTIFICATE') }, head: 14, tail: 2 }),
  ios('ch17-cisco-importer', 'R-KERMARIC', 'crypto pki import MOULINS certificate', [/% Router Certificate successfully imported/], { typed: '$SIGNED\nquit' }),
  ios('ch17-cisco-vue', 'R-KERMARIC', 'end\nwrite memory\nshow crypto pki certificates MOULINS verbose', [/^Certificate$/m, /^CA Certificate$/m, /Associated Trustpoints: MOULINS/], { ...REFUSED, head: 24, tail: 1 }),

  fortios('ch17-sortie', 'FGT-TREVAL', `config firewall address\nedit "SRV-ERP"\nset subnet ${treval.server} 255.255.255.255\nnext\nedit "SRV-EXTRANET"\nset subnet ${extranet.public} 255.255.255.255\nnext\nend\nconfig firewall policy\nedit 50\nset name "ERP-vers-Extranet"\nset srcintf "port1"\nset dstintf "wan1"\nset srcaddr "SRV-ERP"\nset dstaddr "SRV-EXTRANET"\nset action accept\nset schedule "always"\nset service "FTP" "HTTP" "SSH"\nset nat enable\nnext\nend`, [/new entry '50' added/], FORTIOS_REFUSED),
  linux('ch17-publier-racine', 'SRV-ERP', `CASIER=${DROPBOX}\ncurl -s -T moulins-ca.crt $CASIER/`, SILENT),
  linux('ch17-faux-direct', 'ECOUTE', `CASIER=${DROPBOX}\ncurl -s $CASIER/moulins-ca.crt -o moulins-ca.crt\nopenssl req -x509 -newkey rsa:2048 -nodes -keyout faux.key -days 825 -subj "/C=FR/O=Les Moulins de Treval/CN=${treval.public}" -out faux.crt 2> /dev/null\nopenssl verify -CAfile moulins-ca.crt faux.crt`, [/error 18/, /verification failed/]),
  linux('ch17-faux-ca', 'ECOUTE', `openssl req -x509 -newkey rsa:2048 -nodes -keyout fausse-ca.key -days 3650 -subj "/C=FR/O=Les Moulins de Treval/CN=Moulins Root CA" -out fausse-ca.crt 2> /dev/null\nopenssl req -new -key faux.key -subj "/C=FR/O=Les Moulins de Treval/CN=${treval.public}" -out faux.csr\nopenssl x509 -req -in faux.csr -CA fausse-ca.crt -CAkey fausse-ca.key -CAcreateserial -days 825 -out faux.crt\nopenssl x509 -in faux.crt -noout -issuer\nopenssl verify -CAfile moulins-ca.crt faux.crt`, [/issuer=C = FR, O = Les Moulins de Treval, CN = Moulins Root CA/, /error 7/, /verification failed/]),
  linux('ch17-duree', 'SRV-ERP', 'openssl x509 -in moulins-ca.crt -noout -enddate\nopenssl x509 -in kermaric.crt -noout -enddate\nopenssl x509 -in kermaric.crt -noout -checkend 31536000', [/^Certificate will not expire$/m]),

  linux('ch17-exo-gaspard', 'SRV-EXTRANET', `openssl req -new -newkey rsa:2048 -nodes -keyout secours.key ${BREZAC_NAMES} -out /home/yannick/demande-1.csr 2> /dev/null`, SILENT),
  linux('ch17-exo-brezac', 'GW-BREZAC', `cd /etc/ipsec.d\nopenssl req -new -newkey rsa:2048 -nodes -keyout private/brezac.key ${BREZAC_NAMES} -out brezac.csr 2> /dev/null\nchmod 600 private/brezac.key\nCASIER=${DROPBOX}\ncurl -s -T brezac.csr $CASIER/demande-2.csr`, SILENT),
  linux('ch17-exo-lire', 'SRV-ERP', 'for n in 1 2; do curl -s $CASIER/demande-$n.csr -o demande-$n.csr; openssl req -in demande-$n.csr -noout -verify -subject; done', [/^subject=.*203\.0\.113\.18\n[\s\S]*^subject=.*203\.0\.113\.18$/m]),
  linux('ch17-exo-telephone', 'GW-BREZAC', 'openssl pkey -in private/brezac.key -pubout | openssl sha256', [HASH], { capture: { DICTEE: HASH } }),
  linux('ch17-exo-empreintes', 'SRV-ERP', 'for n in 1 2; do echo "demande $n"; openssl req -in demande-$n.csr -noout -pubkey | openssl sha256; done', [/^demande 2$/m]),
  linux('ch17-exo-signer', 'SRV-ERP', `rm demande-1.csr\n${SIGN} -in demande-2.csr -out brezac.crt 2> /dev/null\nopenssl x509 -in brezac.crt -noout -serial -subject -ext subjectAltName,extendedKeyUsage\ncurl -s -T brezac.crt $CASIER/\ncat index.txt`, [/IP Address:203\.0\.113\.18/, /(?:^V\t.*\n?){3}/m]),
  linux('ch17-exo-installer', 'GW-BREZAC', 'curl -s $CASIER/moulins-ca.crt -o cacerts/moulins-ca.crt\ncurl -s $CASIER/brezac.crt -o certs/brezac.crt\nopenssl verify -CAfile cacerts/moulins-ca.crt certs/brezac.crt\nopenssl x509 -in cacerts/moulins-ca.crt -noout -fingerprint -sha1\nipsec rereadall\nipsec listcacerts', [/brezac\.crt: OK/, /Moulins Root CA/]),
];

const CRL_URL = `http://${extranet.public}/moulins.crl`;
const SHOW_LAST_PKI_LINES = 'show logging | include PKI|CRYPTO';

const CERTIFICATE_TUNNEL: readonly TutorialStep[] = [
  linux('ch18-site-crl', 'SRV-EXTRANET', 'systemctl enable --now nginx\nchown yannick /var/www/html', [/nginx/]),
  linux('ch18-crl', 'SRV-ERP', 'openssl ca -config ca.cnf -gencrl -out moulins.crl\nopenssl crl -in moulins.crl -noout -issuer -lastupdate -nextupdate\nopenssl crl -in moulins.crl -outform DER -out moulins.der', [/^nextUpdate=/m]),
  linux('ch18-ssh', 'SRV-ERP', `ssh-keygen -q -t ed25519 -N '' -f /root/.ssh/id_ed25519\nssh-copy-id -o StrictHostKeyChecking=accept-new yannick@${extranet.public}`, [/Number of key\(s\) added: 1/], { typed: SALES_ACCOUNT.password }),
  linux('ch18-script', 'SRV-ERP', `cat > /root/pki/publier-crl.sh <<'EOF'\n#!/bin/bash\ncd /root/pki || exit 1\nopenssl ca -config ca.cnf -gencrl -out moulins.crl\nopenssl crl -in moulins.crl -outform DER -out moulins.der\nscp -q moulins.der yannick@${extranet.public}:/var/www/html/moulins.crl\nEOF\nchmod 700 publier-crl.sh\n./publier-crl.sh\ncurl -sI ${CRL_URL} | head -n 1`, [/200 OK/]),
  linux('ch18-cron', 'SRV-ERP', "echo '0 3 * * * root /root/pki/publier-crl.sh' > /etc/cron.d/publier-crl\ncat /etc/cron.d/publier-crl", [/0 3 \* \* \*/]),
  fortios('ch18-fgt-pair', 'FGT-TREVAL', `config user peer\nedit "PAIR-KERMARIC"\nset ca "CA_Cert_1"\nset cn "${kermaric.public}"\nnext\nend\nconfig vpn ipsec phase1-interface\nedit "VPN-KERMARIC"\nset authmethod signature\nset certificate "FGT-VPN"\nset peertype peer\nset peer "PAIR-KERMARIC"\nnext\nend`, [/new entry 'PAIR-KERMARIC' added/], FORTIOS_REFUSED),
  fortios('ch18-fgt-lire', 'FGT-TREVAL', 'show vpn ipsec phase1-interface VPN-KERMARIC', [/set authmethod signature/]),
  ios('ch18-cisco-relancer', 'R-KERMARIC', 'clear crypto session', SILENT),
  powershell('ch18-moitie', 'PC-KERMARIC', `ping -n 2 ${treval.desk}`, [/Received = 0/]),
  ios('ch18-cisco-profil', 'R-KERMARIC', 'configure terminal\ncrypto ikev2 profile PROFIL-TREVAL\nno authentication local pre-share\nno authentication remote pre-share\nauthentication local rsa-sig\nauthentication remote rsa-sig\nno keyring local CLES\npki trustpoint MOULINS\nend\nwrite memory\nshow running-config | section ikev2 profile', [/pki trustpoint MOULINS/], REFUSED),
  listen('ch18-ecoute', 'certificats.pcap', `host ${treval.public} and host ${kermaric.public}`),
  powershell('ch18-pings', 'PC-KERMARIC', `ping -n 2 ${treval.desk}`, [/Received = 2/]),
  stopAndRead('ch18-lecture', "tcpdump -n -v -r certificats.pcap udp | grep -E 'proto|isakmp|v2e'", [/length 12\d\d\)/, /v2e/]),
  ios('ch18-cisco-sa', 'R-KERMARIC', 'show crypto ikev2 sa', [/Auth sign: RSA, Auth verify: RSA/]),
  ios('ch18-cisco-crl', 'R-KERMARIC', 'show crypto pki crls', [/203\.0\.113\.22\/moulins\.crl/]),
  linux('ch18-nginx', 'SRV-EXTRANET', 'cat /var/log/nginx/access.log', [/^203\.0\.113\.10 .*GET \/moulins\.crl/m]),
  powershell('ch18-ancelin', 'PC-KERMARIC', `ping -n 2 ${ancelin.desk}`, [/Received = 2/]),
  ios('ch18-oublier-cle-cisco', 'R-KERMARIC', 'configure terminal\nno crypto ikev2 keyring CLES\nend\nwrite memory\nshow running-config | include Froment', [/\[OK\]/], REFUSED),
  fortios('ch18-oublier-cle-fgt', 'FGT-TREVAL', 'config vpn ipsec phase1-interface\nedit "VPN-KERMARIC"\nunset psksecret\nnext\nend\nshow vpn ipsec phase1-interface VPN-KERMARIC', [/authmethod signature/], FORTIOS_REFUSED),

  fortios('ch18-fgt-crl', 'FGT-TREVAL', `config vpn certificate crl\nedit "MOULINS-CRL"\nset http-url "${CRL_URL}"\nset update-interval 86400\nnext\nend\nconfig vpn certificate setting\nconfig crl-verification\nset leaf-crl-absence revoke\nset expiry revoke\nend\nend\nexecute vpn certificate crl import auto MOULINS-CRL`, [/new entry 'MOULINS-CRL' added/], FORTIOS_REFUSED),

  linux('ch18-revoquer', 'SRV-ERP', 'openssl ca -config ca.cnf -revoke emis/1000.pem -crl_reason keyCompromise\nhead -n 1 index.txt\n./publier-crl.sh\nopenssl crl -in moulins.crl -noout -text | sed -n "/Revoked Certificates/,/Signature/p"', [/^R\t/m, /Serial Number: 1000/]),
  ios('ch18-toujours-crl', 'R-KERMARIC', 'clear crypto session\nshow crypto pki crls', [/NextUpdate/]),
  powershell('ch18-toujours', 'PC-KERMARIC', `ping -n 2 ${treval.desk}`, [/Received = 2/]),
  ios('ch18-relire-crl', 'R-KERMARIC', 'clear crypto pki crls\nclear crypto session', SILENT),
  powershell('ch18-refuse', 'PC-KERMARIC', `ping -n 2 ${treval.desk}`, [/Received = 0/]),
  ios('ch18-refuse-journal', 'R-KERMARIC', SHOW_LAST_PKI_LINES, [/%PKI-3-CERTIFICATE_REVOKED/]),
  fortios('ch18-renouveler', 'FGT-TREVAL', `execute vpn certificate local generate rsa FGT-VPN-2 2048 ${treval.public} FR Bretagne Treval "Les Moulins de Treval" Informatique\nexecute vpn certificate local export tftp FGT-VPN-2 csr FGT-VPN-2.csr ${treval.server}`, SILENT, FORTIOS_REFUSED),
  linux('ch18-renouveler-signer', 'SRV-ERP', `${SIGN} -in /srv/tftp/FGT-VPN-2.csr -out /srv/tftp/FGT-VPN-2.crt 2> /dev/null\ncut -c 1-60 index.txt`, [/^R\t[\s\S]*^V\t/m]),
  fortios('ch18-renouveler-poser', 'FGT-TREVAL', `execute vpn certificate local import tftp FGT-VPN-2.crt ${treval.server}\nconfig vpn ipsec phase1-interface\nedit "VPN-KERMARIC"\nset certificate "FGT-VPN-2"\nnext\nend\nconfig vpn certificate local\ndelete "FGT-VPN"\nend`, SILENT, FORTIOS_REFUSED),
  powershell('ch18-renouveler-pings', 'PC-KERMARIC', `ping -n 2 ${treval.desk}`, [/Received = 2/]),

  fortios('ch18-exo-fgt', 'FGT-TREVAL', `config user peer\nedit "PAIR-BREZAC"\nset ca "CA_Cert_1"\nset cn "${brezac.public}"\nnext\nend\nconfig vpn ipsec phase1-interface\nedit "VPN-BREZAC"\nset authmethod signature\nset certificate "FGT-VPN-2"\nset peertype peer\nset peer "PAIR-BREZAC"\nunset psksecret\nnext\nend`, [/new entry 'PAIR-BREZAC' added/], FORTIOS_REFUSED),
  linux('ch18-exo-conf', 'GW-BREZAC', `sed -i 's/authby=secret/authby=pubkey/' /etc/ipsec.conf\ncat >> /etc/ipsec.conf <<'EOF'\n    leftcert=brezac.crt\n    rightid="C=FR, ST=*, L=*, O=Les Moulins de Treval, OU=*, CN=${treval.public}"\nEOF\necho ': RSA brezac.key' > /etc/ipsec.secrets\ncat /etc/ipsec.conf`, [/leftcert=brezac\.crt/]),
  linux('ch18-exo-monter', 'GW-BREZAC', `ipsec restart\nipsec up treval`, [/^connection 'treval' established successfully$/m, /with RSA signature successful/]),
  linux('ch18-exo-coulisses', 'SRV-ERP', 'openssl ca -config ca.cnf -revoke emis/1002.pem\n./publier-crl.sh', [/Database updated/]),
  fortios('ch18-exo-coulisses-fgt', 'FGT-TREVAL', 'execute vpn certificate crl import auto MOULINS-CRL', SILENT, FORTIOS_REFUSED),
  linux('ch18-exo-panne', 'GW-BREZAC', 'ipsec restart\nipsec up treval | tail -n 4', [/received AUTHENTICATION_FAILED/]),
  fortios('ch18-exo-journal', 'FGT-TREVAL', 'execute log filter reset\nexecute log filter category event\nexecute log filter field subtype vpn\nexecute log filter field action negotiate\nexecute log filter view-lines 200\nexecute log display | grep revoked', [/vpntunnel="VPN-BREZAC".*Certificate revoked/], FORTIOS_REFUSED),
  linux('ch18-exo-registre', 'SRV-ERP', 'cut -c 1-60 index.txt\nopenssl crl -in moulins.crl -noout -text | grep Serial', [/^R\t.*1002/m, /Serial Number: 1002/]),
  linux('ch18-exo-refaire', 'SRV-ERP', `${SIGN} -in demande-2.csr -out brezac.crt 2> /dev/null\nopenssl x509 -in brezac.crt -noout -serial -subject\ncurl -s -T brezac.crt $CASIER/`, [/^serial=1004$/m]),
  linux('ch18-exo-installer', 'GW-BREZAC', 'curl -s $CASIER/brezac.crt -o certs/brezac.crt\nopenssl verify -CAfile cacerts/moulins-ca.crt certs/brezac.crt\nipsec restart\nipsec up treval | tail -n 1', [/brezac\.crt: OK/, /established successfully/]),
  linux('ch18-exo-verifier', 'SRV-LABO', `ping -c 2 ${treval.server}`, [NO_LOSS]),
];

const SOLENE = { login: 'solene', password: 'Sarrasin-2026' } as const;
const YANNICK = { login: 'yannick', password: 'Epeautre-2026' } as const;
const NEW_SOLENE_PASSWORD = 'Levain-Chef-7';
const PROFILE = 'Moulins';
const DIAL = `rasdial ${PROFILE} ${SOLENE.login} ${SOLENE.password}`;
const VPN_JOURNAL = 'execute log filter reset\nexecute log filter category event\nexecute log filter field subtype vpn\nexecute log filter view-lines 100';

const SOLENE_AT_THE_HOTEL: readonly TutorialStep[] = [
  powershell('ch19-avant', 'NOMADE-WIN', `ping -n 2 ${treval.server}`, [/Received = 0|unreachable/]),
  fortios('ch19-comptes', 'FGT-TREVAL', `config user local\nedit "${SOLENE.login}"\nset type password\nset passwd "${SOLENE.password}"\nnext\nedit "${YANNICK.login}"\nset type password\nset passwd "${YANNICK.password}"\nnext\nend\nconfig user group\nedit "GRP-NOMADES"\nset member "${SOLENE.login}" "${YANNICK.login}"\nnext\nend`, [/new entry 'GRP-NOMADES' added/], FORTIOS_REFUSED),
  fortios('ch19-phase1', 'FGT-TREVAL', `config vpn ipsec phase1-interface\nedit "VPN-NOMADES"\nset type dynamic\nset interface "wan1"\nset ike-version 2\nset authmethod signature\nset certificate "FGT-VPN-2"\nset peertype any\nset net-device disable\nset proposal aes256-sha256\nset dhgrp 14\nset eap enable\nset eap-identity send-request\nset authusrgrp "GRP-NOMADES"\nset mode-cfg enable\nset ipv4-start-ip ${ROAMER}\nset ipv4-end-ip 10.99.0.50\nset ipv4-netmask 255.255.255.0\nset ipv4-dns-server1 ${treval.server}\nset dpd on-idle\nset dpd-retryinterval 20\nnext\nend\nconfig vpn ipsec phase2-interface\nedit "VPN-NOMADES-P2"\nset phase1name "VPN-NOMADES"\nset proposal aes256-sha256\nset pfs enable\nset dhgrp 14\nnext\nend`, [/new entry 'VPN-NOMADES' added/], FORTIOS_REFUSED),
  fortios('ch19-politique', 'FGT-TREVAL', 'config firewall address\nedit "NET-NOMADES"\nset subnet 10.99.0.0 255.255.255.0\nnext\nend\nconfig firewall policy\nedit 60\nset name "Nomades-vers-Treval"\nset srcintf "VPN-NOMADES"\nset dstintf "port1"\nset srcaddr "NET-NOMADES"\nset dstaddr "NET-TREVAL"\nset action accept\nset schedule "always"\nset service "HTTP" "PING" "DNS"\nnext\nend', [/new entry '60' added/], FORTIOS_REFUSED),
  administrator('ch19-profil', 'NOMADE-WIN', `Add-VpnConnection -Name "${PROFILE}" -ServerAddress "${treval.public}" -TunnelType Ikev2 -AuthenticationMethod Eap -SplitTunneling -AllUserConnection\nGet-VpnConnection -Name "${PROFILE}" -AllUserConnection`, [/TunnelType +: Ikev2/]),
  administrator('ch19-essai-1', 'NOMADE-WIN', DIAL, [/error 13868 - Policy match error/]),
  administrator('ch19-algorithmes', 'NOMADE-WIN', `Set-VpnConnectionIPsecConfiguration -ConnectionName "${PROFILE}" -AllUserConnection -EncryptionMethod AES256 -IntegrityCheckMethod SHA256 -DHGroup Group14 -CipherTransformConstants AES256 -AuthenticationTransformConstants SHA256128 -PfsGroup PFS2048 -Force`, SILENT),
  administrator('ch19-essai-2', 'NOMADE-WIN', DIAL, [/error 13801 - IKE authentication credentials are unacceptable/]),
  administrator('ch19-racine', 'NOMADE-WIN', `curl.exe -s ${DROPBOX}/moulins-ca.crt -o C:\\moulins-ca.crt\nImport-Certificate -FilePath C:\\moulins-ca.crt -CertStoreLocation Cert:\\LocalMachine\\Root`, [/CN=Moulins Root CA/]),
  linux('ch19-empreinte', 'SRV-ERP', 'openssl x509 -in /root/pki/moulins-ca.crt -noout -fingerprint -sha1', [/^sha1 Fingerprint=/m]),
  administrator('ch19-route', 'NOMADE-WIN', `Add-VpnConnectionRoute -ConnectionName "${PROFILE}" -AllUserConnection -DestinationPrefix 10.10.0.0/24`, SILENT),
  listen('ch19-ecoute', 'solene.pcap', `host ${hotel.public}`),
  administrator('ch19-connexion', 'NOMADE-WIN', DIAL, [/Successfully connected to Moulins\./]),
  administrator('ch19-pings', 'NOMADE-WIN', `ping -n 2 ${treval.server}\ncurl.exe -s http://${treval.server}/`, [/Received = 2/, /commandes de farine/]),
  stopAndRead('ch19-lecture', "tcpdump -n -r solene.pcap | head -n 14", [/4500/]),
  administrator('ch19-adresse', 'NOMADE-WIN', 'ipconfig', [/10\.99\.0\.10/]),
  administrator('ch19-routes', 'NOMADE-WIN', 'Get-NetRoute -AddressFamily IPv4 | Where-Object DestinationPrefix -in "0.0.0.0/0","10.10.0.0/24" | Format-Table DestinationPrefix, NextHop, InterfaceAlias', [/10\.10\.0\.0\/24/]),
  administrator('ch19-internet', 'NOMADE-WIN', `tracert -d ${extranet.public}`, [/192\.168\.1\.1/, /203\.0\.113\.22/]),
  fortios('ch19-passerelle', 'FGT-TREVAL', 'diagnose vpn ike gateway list name VPN-NOMADES', [/eap-user: solene/]),
  fortios('ch19-journal', 'FGT-TREVAL', `${VPN_JOURNAL}\nexecute log filter field action tunnel-up\nexecute log display | grep NOMADES`, [/user="solene"/]),
  administrator('ch19-raccrocher', 'NOMADE-WIN', `rasdial ${PROFILE} /disconnect`, [/completed successfully/]),
  administrator('ch19-faux-mot', 'NOMADE-WIN', `rasdial ${PROFILE} ${SOLENE.login} Sarrasin-2025`, [/691/]),
  fortios('ch19-faux-journal', 'FGT-TREVAL', `${VPN_JOURNAL}\nexecute log filter field level error\nexecute log display | grep NOMADES`, [/eapuser="solene"/]),

  administrator('ch19-exo-coulisses', 'NOMADE-WIN', DIAL, [/Successfully connected/]),
  fortios('ch19-exo-fermer', 'FGT-TREVAL', `config user local\nedit "${SOLENE.login}"\nset status disable\nnext\nend`, SILENT, FORTIOS_REFUSED),
  administrator('ch19-exo-toujours', 'NOMADE-WIN', `ping -n 2 ${treval.server}`, [/Received = 2/]),
  fortios('ch19-exo-couper', 'FGT-TREVAL', 'diagnose vpn ike gateway list name VPN-NOMADES\ndiagnose vpn ike gateway clear name VPN-NOMADES_0\ndiagnose vpn ike gateway list name VPN-NOMADES', [/eap-user: solene/]),
  administrator('ch19-exo-refuse', 'NOMADE-WIN', `ping -n 2 ${treval.server}\n${DIAL}`, [/Received = 0/, /691/]),
  fortios('ch19-exo-journal', 'FGT-TREVAL', `${VPN_JOURNAL}\nexecute log filter field action tunnel-down\nexecute log display | grep NOMADES`, [/tunnel-down.*user="solene"/]),
  fortios('ch19-exo-retablir', 'FGT-TREVAL', `config user local\nedit "${SOLENE.login}"\nset passwd "${NEW_SOLENE_PASSWORD}"\nset status enable\nnext\nend`, SILENT, FORTIOS_REFUSED),
  administrator('ch19-exo-verifier', 'NOMADE-WIN', `rasdial ${PROFILE} ${SOLENE.login} ${NEW_SOLENE_PASSWORD}\nping -n 2 ${treval.server}\nrasdial ${PROFILE} /disconnect`, [/Successfully connected/, /Received = 2/]),
];

const CONN_NOMADE = `cat > /etc/ipsec.conf <<'EOF'\nconn moulins\n    keyexchange=ikev2\n    left=%defaultroute\n    leftsourceip=%config\n    leftauth=eap-mschapv2\n    eap_identity=${YANNICK.login}\n    right=${treval.public}\n    rightauth=pubkey\n    rightid="C=FR, ST=*, L=*, O=Les Moulins de Treval, OU=*, CN=${treval.public}"\n    rightsubnet=10.10.0.0/24\n    ike=aes256-sha256-modp2048!\n    esp=aes256-sha256-modp2048!\n    dpdaction=restart\n    dpddelay=30s\n    auto=add\nEOF`;

const YANNICK_NEXT_DOOR: readonly TutorialStep[] = [
  administrator('ch20-solene', 'NOMADE-WIN', `rasdial ${PROFILE} ${SOLENE.login} ${NEW_SOLENE_PASSWORD}`, [/Successfully connected/]),
  linux('ch20-racine', 'NOMADE-LNX', `curl -s ${DROPBOX}/moulins-ca.crt -o /etc/ipsec.d/cacerts/moulins-ca.crt\nopenssl x509 -in /etc/ipsec.d/cacerts/moulins-ca.crt -noout -fingerprint -sha1`, [/sha1 Fingerprint/]),
  linux('ch20-conf', 'NOMADE-LNX', `${CONN_NOMADE}\necho '${YANNICK.login} : EAP "${YANNICK.password}"' > /etc/ipsec.secrets\nchmod 600 /etc/ipsec.secrets\nipsec restart`, [/Starting strongSwan/]),
  linux('ch20-monter', 'NOMADE-LNX', 'ipsec up moulins', [CONNECTED, /EAP method EAP_MSCHAPV2 succeeded/]),
  linux('ch20-commandes', 'NOMADE-LNX', `curl -s http://${treval.server}/`, [/commandes de farine/]),
  administrator('ch20-solene-encore', 'NOMADE-WIN', `ping -n 2 ${treval.server}`, [/Received = 2/]),
  fortios('ch20-passerelles', 'FGT-TREVAL', 'diagnose vpn ike gateway list', [/eap-user: solene/, /eap-user: yannick/]),
  ios('ch20-carnet', 'BOX-HOTEL', 'show ip nat translations', [/4500/]),
  linux('ch20-adresse', 'NOMADE-LNX', 'ip -br address\nip route show table 220\ncat /etc/resolv.conf', [/10\.99\.0\.11/]),
  linux('ch20-dehors', 'NOMADE-LNX', `traceroute -n -q 1 ${extranet.public}`, [/203\.0\.113\.22/]),
  linux('ch20-ailleurs', 'NOMADE-LNX', `ping -c 1 ${kermaric.desk}`, [ALL_LOST]),
  linux('ch20-dns-serveur', 'SRV-ERP', `apt install -y bind9 > /dev/null 2>&1\ncat >> /etc/bind/named.conf.local <<'EOF'\nzone "moulins.example" {\n    type master;\n    file "/etc/bind/db.moulins.example";\n};\nEOF\ncat > /etc/bind/db.moulins.example <<'EOF'\n$TTL 3600\n@          IN SOA srv-erp.moulins.example. admin.moulins.example. ( 1 3600 600 604800 3600 )\n           IN NS  srv-erp.moulins.example.\nsrv-erp    IN A   ${treval.server}\ncommandes  IN A   ${treval.server}\ncompta     IN A   ${treval.server}\nEOF\nnamed-checkzone moulins.example /etc/bind/db.moulins.example\nsystemctl restart bind9\ndig +short @${treval.server} commandes.moulins.example`, [/^OK$/m, /^10\.10\.0\.20$/m]),
  linux('ch20-dns-client', 'NOMADE-LNX', 'curl -s http://commandes.moulins.example/', [/commandes de farine/]),
  administrator('ch20-dns-windows', 'NOMADE-WIN', 'curl.exe -s http://commandes.moulins.example/', [/commandes de farine/]),
  linux('ch20-compta', 'SRV-ERP', `mkdir -p /var/www/compta\necho 'Moulins de Treval - comptabilite' > /var/www/compta/index.html\ncat > /etc/nginx/conf.d/compta.conf <<'EOF'\nserver {\n    listen 8080;\n    root /var/www/compta;\n}\nEOF\nnginx -t\nsystemctl reload nginx\ncurl -s http://127.0.0.1:8080/`, [/^Moulins de Treval - comptabilite$/m]),
  fortios('ch20-droits', 'FGT-TREVAL', `config firewall service custom\nedit "COMPTA"\nset tcp-portrange 8080\nnext\nend\nconfig user group\nedit "GRP-COMPTA"\nset member "${SOLENE.login}"\nnext\nend\nconfig firewall policy\nedit 61\nset name "Compta-vers-Treval"\nset srcintf "VPN-NOMADES"\nset dstintf "port1"\nset srcaddr "NET-NOMADES"\nset dstaddr "SRV-ERP"\nset groups "GRP-COMPTA"\nset action accept\nset schedule "always"\nset service "COMPTA"\nnext\nend`, [/new entry '61' added/], FORTIOS_REFUSED),
  administrator('ch20-droits-solene', 'NOMADE-WIN', `curl.exe -s -m 5 http://compta.moulins.example:8080/\nrasdial ${PROFILE} /disconnect\nrasdial ${PROFILE} ${SOLENE.login} ${NEW_SOLENE_PASSWORD}\ncurl.exe -s http://compta.moulins.example:8080/`, [/comptabilite/]),
  linux('ch20-droits-yannick', 'NOMADE-LNX', "curl -s -m 5 http://compta.moulins.example:8080/ || echo 'refuse'", [/^refuse$/m]),

  linux('ch20-exo-raccrocher', 'NOMADE-LNX', 'ipsec down moulins', [/closed successfully/]),
  fortios('ch20-exo-coulisses', 'FGT-TREVAL', `config vpn ipsec phase1-interface\nedit "VPN-NOMADES"\nset ipv4-end-ip ${ROAMER}\nnext\nend`, SILENT, FORTIOS_REFUSED),
  linux('ch20-exo-panne', 'NOMADE-LNX', 'ipsec up moulins | tail -n 4', [/received INTERNAL_ADDRESS_FAILURE notify/]),
  fortios('ch20-exo-plage', 'FGT-TREVAL', 'show vpn ipsec phase1-interface VPN-NOMADES | grep ipv4\ndiagnose vpn ike gateway list name VPN-NOMADES', [/ipv4-end-ip 10\.99\.0\.10/]),
  fortios('ch20-exo-reparer', 'FGT-TREVAL', `config vpn ipsec phase1-interface\nedit "VPN-NOMADES"\nset ipv4-end-ip 10.99.0.50\nnext\nend`, SILENT, FORTIOS_REFUSED),
  linux('ch20-exo-verifier', 'NOMADE-LNX', 'ipsec up moulins | tail -n 1\ncurl -s http://commandes.moulins.example/', [CONNECTED, /commandes de farine/]),
  administrator('ch20-exo-solene', 'NOMADE-WIN', `ping -n 2 ${treval.server}`, [/Received = 2/]),
];

const LOAN_PASSWORD = 'Avoine-Grillee-58';

const THE_LOST_LAPTOP: readonly TutorialStep[] = [
  fortios('ch21-qui', 'FGT-TREVAL', 'diagnose vpn ike gateway list name VPN-NOMADES', [/eap-user: solene/, /eap-user: yannick/]),
  fortios('ch21-fermer', 'FGT-TREVAL', `config user local\nedit "${YANNICK.login}"\nset status disable\nnext\nend`, SILENT, FORTIOS_REFUSED),
  fortios('ch21-couper', 'FGT-TREVAL', 'diagnose vpn ike gateway clear name VPN-NOMADES_1\ndiagnose vpn ike gateway list name VPN-NOMADES', [/eap-user: solene/], { forbids: [/yannick/] }),
  linux('ch21-voleur', 'NOMADE-LNX', `ping -c 2 ${treval.server} | tail -n 2\nipsec restart > /dev/null\nsleep 2\nipsec up moulins | tail -n 3`, [/100% packet loss/, /establishing connection 'moulins' failed/]),
  administrator('ch21-solene', 'NOMADE-WIN', `ping -n 2 ${treval.server}`, [/Received = 2/]),
  fortios('ch21-journal', 'FGT-TREVAL', `${VPN_JOURNAL}\nexecute log filter field level error\nexecute log display | grep yannick`, [/reason="EAP authentication failed" eapuser="yannick"/]),

  fortios('ch21-nouveau-mot', 'FGT-TREVAL', `config user local\nedit "${YANNICK.login}"\nset passwd "${LOAN_PASSWORD}"\nset status enable\nnext\nend`, SILENT, FORTIOS_REFUSED),
  linux('ch21-portable-prete', 'NOMADE-LNX', `echo '${YANNICK.login} : EAP "${LOAN_PASSWORD}"' > /etc/ipsec.secrets\nchmod 600 /etc/ipsec.secrets\nipsec rereadsecrets\nipsec up moulins | tail -n 1\ncurl -s http://commandes.moulins.example/`, [CONNECTED, /commandes de farine/]),

  listen('ch21-ecoute-avant', 'chambre.pcap', `host ${hotel.public} and not udp port 4500`),
  administrator('ch21-avant', 'NOMADE-WIN', `tracert -d ${extranet.public}`, [/203\.0\.113\.22/]),
  stopAndRead('ch21-lecture-avant', 'tcpdump -n -r chambre.pcap | head -n 4', [/203\.0\.113\.6 > 203\.0\.113\.22/]),
  fortios('ch21-sortie', 'FGT-TREVAL', `config firewall policy\nedit 62\nset name "Nomades-vers-Internet"\nset srcintf "VPN-NOMADES"\nset dstintf "wan1"\nset srcaddr "NET-NOMADES"\nset dstaddr "all"\nset action accept\nset schedule "always"\nset service "HTTP" "HTTPS" "PING"\nset nat enable\nset logtraffic all\nnext\nend`, [/new entry '62' added/], FORTIOS_REFUSED),
  administrator('ch21-tout', 'NOMADE-WIN', `rasdial ${PROFILE} /disconnect\nSet-VpnConnection -Name "${PROFILE}" -AllUserConnection -SplitTunneling $false\nrasdial ${PROFILE} ${SOLENE.login} ${NEW_SOLENE_PASSWORD}`, [/Successfully connected/]),
  listen('ch21-ecoute-apres', 'chambre-2.pcap', `host ${hotel.public} and not udp port 4500`),
  administrator('ch21-apres', 'NOMADE-WIN', `ping -n 2 ${extranet.public}\ncurl.exe -sI http://${extranet.public}/moulins.crl`, [/Received = 2/, /200 OK/]),
  stopAndRead('ch21-lecture-apres', 'tcpdump -n -r chambre-2.pcap | wc -l', [/^0$/m]),
  administrator('ch21-commandes', 'NOMADE-WIN', `curl.exe -s http://commandes.moulins.example/`, [/commandes de farine/]),

  linux('ch21-casier', 'SRV-EXTRANET', `ls -l /home/${SALES_ACCOUNT.login}\nrm -rf /home/${SALES_ACCOUNT.login}/*\npasswd -l ${SALES_ACCOUNT.login}\nsystemctl disable --now vsftpd\nss -lnt`, [/:80 /], { forbids: [/:21 /] }),
  linux('ch21-espion', 'ECOUTE', `curl -s -m 5 ${DROPBOX}/ || echo 'casier ferme'\ncurl -sI http://${extranet.public}/moulins.crl | head -n 1`, [/casier ferme/, /200 OK/]),
];

const READING_PAUSE_MS = 20_000;

export const PART_THREE_STEPS: readonly TutorialStep[] = [
  ...CROSSING_A_NAT, ...THE_AUTHORITY, ...CERTIFICATE_TUNNEL,
  ...SOLENE_AT_THE_HOTEL, ...YANNICK_NEXT_DOOR, ...THE_LOST_LAPTOP,
].map((step) => ({ advanceMs: READING_PAUSE_MS, ...step }));
