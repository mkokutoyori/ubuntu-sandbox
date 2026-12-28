import type { TutorialStep } from '@/labs/tutorial/engine';
import { REPLIES } from '@/labs/tutorial/pingResults';
import { fortios, host, powershell } from './builders';

const ACCEPTED = /^(?![\s\S]*(?:error|Unknown action|Command fail|Parsing error|parse error))[\s\S]*$/i;
const FGT2 = 'FGT-02';
const KEY = 'CleDeLaCaisse2026!';

const phase1 = (device: string, remote: string, key = KEY) => fortios(`${device === FGT2 ? 'ch14-p1-valmont' : 'ch14-p1-brumevent'}`, [
  'config vpn ipsec phase1-interface', 'edit "VPN-Valmont"', 'set interface "wan1"', 'set ike-version 2', 'set peertype any', 'set net-device disable',
  'set proposal aes256-sha256', 'set dhgrp 14', `set remote-gw ${remote}`, `set psksecret "${key}"`, 'set dpd on-idle', 'next', 'end',
  'show vpn ipsec phase1-interface',
].join('\n'), [/set remote-gw/, /set ike-version 2/], {}, device);

export const PART_FOUR_STEPS: readonly TutorialStep[] = [
  fortios('ch14-valmont-base', [
    'config system global', 'set hostname FGT-02', 'end',
    'config system interface',
    'edit wan1', 'set alias "INTERNET"', 'set mode static', 'set ip 203.0.113.6 255.255.255.252', 'set allowaccess ping', 'next',
    'edit port1', 'set alias "LAN-Valmont"', 'set mode static', 'set ip 10.50.0.1 255.255.255.0', 'set allowaccess ping https ssh', 'next', 'end',
    'config router static', 'edit 1', 'set gateway 203.0.113.5', 'set device "wan1"', 'next', 'end',
  ].join('\n'), [ACCEPTED], {}, FGT2),
  fortios('ch14-ping-valmont', 'execute ping 203.0.113.6', [/5 packets transmitted, 5 packets received, 0% packet loss/], { head: 2, tail: 3 }),
  host('ch14-avant-tunnel', 'PC-ADMIN', 'ping -c 2 -W 1 10.50.0.10', [/100% packet loss/]),
  phase1('FGT-01', '203.0.113.6'),
  phase1(FGT2, '203.0.113.2'),
  fortios('ch14-p2-brumevent', [
    'config vpn ipsec phase2-interface', 'edit "VPN-Valmont-P2"', 'set phase1name "VPN-Valmont"', 'set proposal aes256-sha256', 'set pfs enable', 'set dhgrp 14',
    'set src-subnet 192.168.10.0 255.255.255.0', 'set dst-subnet 10.50.0.0 255.255.255.0', 'set auto-negotiate enable', 'next', 'end',
    'show vpn ipsec phase2-interface',
  ].join('\n'), [/set dst-subnet 10\.50\.0\.0 255\.255\.255\.0/]),
  fortios('ch14-p2-valmont', [
    'config vpn ipsec phase2-interface', 'edit "VPN-Valmont-P2"', 'set phase1name "VPN-Valmont"', 'set proposal aes256-sha256', 'set pfs enable', 'set dhgrp 14',
    'set src-subnet 10.50.0.0 255.255.255.0', 'set dst-subnet 192.168.10.0 255.255.255.0', 'set auto-negotiate enable', 'next', 'end',
  ].join('\n'), [ACCEPTED], {}, FGT2),
  fortios('ch14-objets-routes-brumevent', [
    'config firewall address', 'edit "NET-VALMONT"', 'set subnet 10.50.0.0 255.255.255.0', 'next', 'end',
    'config router static', 'edit 10', 'set dst 10.50.0.0 255.255.255.0', 'set device "VPN-Valmont"', 'next', 'end',
    'config firewall policy',
    'edit 20', 'set name "Brumevent-vers-Valmont"', 'set srcintf "port1"', 'set dstintf "VPN-Valmont"', 'set srcaddr "LAN-Postes"', 'set dstaddr "NET-VALMONT"',
    'set action accept', 'set schedule "always"', 'set service "ALL"', 'set logtraffic all', 'next',
    'edit 21', 'set name "Valmont-vers-Brumevent"', 'set srcintf "VPN-Valmont"', 'set dstintf "port1"', 'set srcaddr "NET-VALMONT"', 'set dstaddr "LAN-Postes"',
    'set action accept', 'set schedule "always"', 'set service "ALL"', 'set logtraffic all', 'next', 'end',
  ].join('\n'), [ACCEPTED]),
  fortios('ch14-objets-routes-valmont', [
    'config firewall address', 'edit "NET-VALMONT"', 'set subnet 10.50.0.0 255.255.255.0', 'next', 'edit "NET-BRUMEVENT"', 'set subnet 192.168.10.0 255.255.255.0', 'next', 'end',
    'config router static', 'edit 10', 'set dst 192.168.10.0 255.255.255.0', 'set device "VPN-Valmont"', 'next', 'end',
    'config firewall policy',
    'edit 20', 'set name "Valmont-vers-Brumevent"', 'set srcintf "port1"', 'set dstintf "VPN-Valmont"', 'set srcaddr "NET-VALMONT"', 'set dstaddr "NET-BRUMEVENT"',
    'set action accept', 'set schedule "always"', 'set service "ALL"', 'set logtraffic all', 'next',
    'edit 21', 'set name "Brumevent-vers-Valmont"', 'set srcintf "VPN-Valmont"', 'set dstintf "port1"', 'set srcaddr "NET-BRUMEVENT"', 'set dstaddr "NET-VALMONT"',
    'set action accept', 'set schedule "always"', 'set service "ALL"', 'set logtraffic all', 'next', 'end',
  ].join('\n'), [ACCEPTED], {}, FGT2),
  host('ch14-ping-tunnel', 'PC-ADMIN', 'ping -c 3 -W 1 10.50.0.10', [/3 received, 0% packet loss/]),
  fortios('ch14-resume-tunnel', 'get vpn ipsec tunnel summary', [/selectors\(total,up\): 1\/1/]),
  fortios('ch14-detail-tunnel', 'diagnose vpn tunnel list', [/VPN-Valmont/], { head: 14, tail: 4 }),
  fortios('ch14-sniffer-esp', "diagnose sniffer packet wan1 'udp port 4500 or esp' 4 4", [ACCEPTED]),

  fortios('tp4-panne1-cle', 'config vpn ipsec phase1-interface\nedit "VPN-Valmont"\nset psksecret "UneAutreCle0000!"\nnext\nend\ndiagnose vpn ike gateway clear name VPN-Valmont', [ACCEPTED]),
  fortios('tp4-panne1-etat', 'get vpn ipsec tunnel summary', [/selectors\(total,up\): 1\/0/]),
  host('tp4-panne1-ping', 'PC-ADMIN', 'ping -c 2 -W 1 10.50.0.10', [/100% packet loss/]),
  fortios('tp4-panne1-reparation', 'config vpn ipsec phase1-interface\nedit "VPN-Valmont"\nset psksecret "CleDeLaCaisse2026!"\nnext\nend\ndiagnose vpn ike gateway clear name VPN-Valmont', [ACCEPTED]),
  host('tp4-panne1-verif', 'PC-ADMIN', 'ping -c 2 -W 1 10.50.0.10', [/received, 0% packet loss/]),
  fortios('tp4-panne2-selecteur', 'config vpn ipsec phase2-interface\nedit "VPN-Valmont-P2"\nset dst-subnet 192.168.99.0 255.255.255.0\nnext\nend\ndiagnose vpn ike gateway clear name VPN-Valmont', [ACCEPTED], {}, FGT2),
  fortios('tp4-panne2-etat', 'get vpn ipsec tunnel summary', [/selectors\(total,up\): 1\/0/]),
  fortios('tp4-panne2-reparation', 'config vpn ipsec phase2-interface\nedit "VPN-Valmont-P2"\nset dst-subnet 192.168.10.0 255.255.255.0\nnext\nend\ndiagnose vpn ike gateway clear name VPN-Valmont', [ACCEPTED], {}, FGT2),
  host('tp4-panne2-verif', 'PC-ADMIN', 'ping -c 2 -W 1 10.50.0.10', [/received, 0% packet loss/]),
  fortios('tp4-panne3-politique', 'config firewall policy\ndelete 21\nend', [ACCEPTED], {}, FGT2),
  host('tp4-panne3-ping', 'PC-ADMIN', 'ping -c 2 -W 1 10.50.0.10', [/100% packet loss/]),
  fortios('tp4-panne3-etat', 'get vpn ipsec tunnel summary', [/selectors\(total,up\): 1\/1/]),
  fortios('tp4-panne3-reparation', [
    'config firewall policy', 'edit 21', 'set name "Brumevent-vers-Valmont"', 'set srcintf "VPN-Valmont"', 'set dstintf "port1"', 'set srcaddr "NET-BRUMEVENT"', 'set dstaddr "NET-VALMONT"',
    'set action accept', 'set schedule "always"', 'set service "ALL"', 'set logtraffic all', 'next', 'end',
  ].join('\n'), [ACCEPTED], {}, FGT2),
  host('tp4-panne3-verif', 'PC-ADMIN', 'ping -c 2 -W 1 10.50.0.10', [/received, 0% packet loss/]),
];

const PORTABLE = 'PORTABLE';
const WINDOWS = 'PORTABLE-WIN';
const ADMIN = 'PC-ADMIN';
const REMOTE_KEY = 'CleTeletravail2026!';

export const TELEWORK_STEPS: readonly TutorialStep[] = [
  host('ch16-portable-base', PORTABLE, 'ip -4 addr show eth0\nip route\nping -c 2 203.0.113.2', [/inet 203\.0\.113\.10\/30/, /default via 203\.0\.113\.9/, /2 received/]),
  fortios('ch16-utilisateur', [
    'config user local', 'edit "marie.durand"', 'set type password', 'set passwd "Direction2026!"', 'set status enable', 'next', 'end',
    'config user group', 'edit "GRP-Teletravailleurs"', 'set member "marie.durand"', 'next', 'end',
    'show user group "GRP-Teletravailleurs"',
  ].join('\n'), [/set member "marie\.durand"/]),
  fortios('ch16-phase1-dialup', [
    'config firewall address', 'edit "NET-VPN-Clients"', 'set subnet 192.168.200.0 255.255.255.0', 'next', 'end',
    'config vpn ipsec phase1-interface', 'edit "VPN-Teletravail"', 'set type dynamic', 'set interface "wan1"', 'set ike-version 1', 'set mode aggressive',
    'set peertype any', 'set net-device disable', 'set mode-cfg enable', 'set proposal aes256-sha256', 'set dhgrp 14', 'set xauthtype auto',
    'set authusrgrp "GRP-Teletravailleurs"', `set psksecret "${REMOTE_KEY}"`,
    'set ipv4-start-ip 192.168.200.10', 'set ipv4-end-ip 192.168.200.50', 'set ipv4-netmask 255.255.255.0', 'set ipv4-split-include "LAN-Postes"', 'set ipv4-dns-server1 192.168.10.1', 'set dpd on-idle', 'next', 'end',
    'config vpn ipsec phase2-interface', 'edit "VPN-Teletravail-P2"', 'set phase1name "VPN-Teletravail"', 'set proposal aes256-sha256', 'set pfs enable', 'set dhgrp 14', 'next', 'end',
    'config firewall policy', 'edit 30', 'set name "Teletravail-vers-LAN"', 'set srcintf "VPN-Teletravail"', 'set dstintf "port1"', 'set srcaddr "NET-VPN-Clients"', 'set dstaddr "LAN-Postes"',
    'set groups "GRP-Teletravailleurs"', 'set action accept', 'set schedule "always"', 'set service "ALL"', 'set logtraffic all', 'next', 'end',
    'show vpn ipsec phase1-interface VPN-Teletravail',
  ].join('\n'), [/set type dynamic/, /set mode aggressive/, /set xauthtype auto/, /set ipv4-start-ip 192\.168\.200\.10/]),
  host('ch16-installer', PORTABLE, 'apt install -y strongswan\nipsec version', [/Setting up strongswan/, /Linux strongSwan U5\.9\.5/]),
  host('ch16-ipsec-conf', PORTABLE, [
    "cat <<'EOF' >> /etc/ipsec.conf",
    '',
    'conn siege',
    '    keyexchange=ikev1',
    '    aggressive=yes',
    '    left=%defaultroute',
    '    leftsourceip=%config',
    '    leftauth=psk',
    '    leftauth2=xauth',
    '    xauth_identity=marie.durand',
    '    right=203.0.113.2',
    '    rightauth=psk',
    '    rightsubnet=192.168.10.0/24',
    '    ike=aes256-sha256-modp2048!',
    '    esp=aes256-sha256-modp2048!',
    '    auto=add',
    'EOF',
    "cat <<'EOF' >> /etc/ipsec.secrets",
    `: PSK "${REMOTE_KEY}"`,
    'marie.durand : XAUTH "Direction2026!"',
    'EOF',
    'ipsec reload',
    'ipsec statusall siege',
  ].join('\n'), [/siege:\s+%any\.\.\.203\.0\.113\.2\s+IKEv1 Aggressive/, /XAuth authentication: any with XAuth identity 'marie\.durand'/]),
  host('ch16-client', PORTABLE, 'ipsec up siege', [/^connection 'siege' established successfully$/m, /installing new virtual IP 192\.168\.200\.10/]),
  host('ch16-adresse-recue', PORTABLE, 'ip -4 addr show eth0', [/inet 192\.168\.200\.10\/32/]),
  fortios('ch16-clients-connectes', 'diagnose vpn ike gateway list', [/VPN-Teletravail/, /assigned/i], { head: 18, tail: 4 }),
  host('ch16-ping-lan', PORTABLE, 'ping -c 3 192.168.10.10', [/3 received, 0% packet loss/]),
  host('ch16-routes-split', PORTABLE, 'ip route\nip rule\nip route show table 220', [/default via 203\.0\.113\.9/, /220:\s+from all lookup 220/, /192\.168\.10\.0\/24 via 203\.0\.113\.9 dev eth0 proto static src 192\.168\.200\.10/]),
  host('ch16-deconnexion', PORTABLE, 'ipsec down siege\nip -4 addr show eth0', [/IKE_SA \[\d+\] closed successfully/], { forbids: [/inet 192\.168\.200\.10/] }),

  powershell('ch16w-poste', WINDOWS, 'ipconfig\nping -n 2 203.0.113.2', [/IPv4 Address[ .]*: 203\.0\.113\.14/, REPLIES(2)]),
  host('ch16w-tftp', ADMIN, [
    'apt install -y tftpd-hpa',
    'sed -i \'s/TFTP_OPTIONS="--secure"/TFTP_OPTIONS="--secure --create"/\' /etc/default/tftpd-hpa',
    'systemctl restart tftpd-hpa',
    'cat /etc/default/tftpd-hpa',
    'systemctl is-active tftpd-hpa',
  ].join('\n'), [/Setting up tftpd-hpa/, /TFTP_DIRECTORY="\/srv\/tftp"/, /TFTP_OPTIONS="--secure --create"/, /^active$/m]),
  host('ch16w-autorite', ADMIN, [
    'mkdir -p /root/pki',
    'cd /root/pki',
    'openssl genrsa -out brumevent-ca.key 2048',
    'openssl req -x509 -new -key brumevent-ca.key -sha256 -days 3650 -subj "/C=FR/O=Caisse locale de Brumevent/CN=Brumevent Root CA" -out brumevent-ca.crt',
    'openssl x509 -in brumevent-ca.crt -noout -subject -issuer -dates',
  ].join('\n'), [/^subject=C = FR, O = Caisse locale de Brumevent, CN = Brumevent Root CA$/m, /^issuer=C = FR, O = Caisse locale de Brumevent, CN = Brumevent Root CA$/m]),
  fortios('ch16w-demande', [
    'execute vpn certificate local generate rsa FGT-VPN 2048 203.0.113.2 FR Brumevent Brumevent "Caisse locale de Brumevent" Informatique',
    'execute vpn certificate local export tftp FGT-VPN csr FGT-VPN.csr 192.168.10.10',
  ].join('\n'), [ACCEPTED]),
  host('ch16w-signature', ADMIN, [
    'openssl req -in /srv/tftp/FGT-VPN.csr -noout -subject',
    'openssl x509 -req -in /srv/tftp/FGT-VPN.csr -CA brumevent-ca.crt -CAkey brumevent-ca.key -CAcreateserial -days 825 -sha256 -out /srv/tftp/FGT-VPN.crt',
    'cp brumevent-ca.crt /srv/tftp/',
    'openssl verify -CAfile brumevent-ca.crt /srv/tftp/FGT-VPN.crt',
  ].join('\n'), [/CN = 203\.0\.113\.2/, /^\/srv\/tftp\/FGT-VPN\.crt: OK$/m]),
  fortios('ch16w-import', [
    'execute vpn certificate local import tftp FGT-VPN.crt 192.168.10.10',
    'execute vpn certificate ca import tftp brumevent-ca.crt 192.168.10.10',
    'show vpn certificate ca | grep edit',
  ].join('\n'), [ACCEPTED, /edit "CA_Cert_1"/]),
  fortios('ch16w-utilisateur', [
    'config user local', 'edit "paul.martin"', 'set type password', 'set passwd "Clientele2026!"', 'set status enable', 'next', 'end',
    'config user group', 'edit "GRP-Teletravailleurs"', 'append member "paul.martin"', 'next', 'end',
    'show user group "GRP-Teletravailleurs"',
  ].join('\n'), [/set member "marie\.durand" "paul\.martin"/]),
  fortios('ch16w-phase1', [
    'config firewall address', 'edit "NET-VPN-Nomades"', 'set subnet 192.168.201.0 255.255.255.0', 'next', 'end',
    'config vpn ipsec phase1-interface', 'edit "VPN-Nomades"', 'set type dynamic', 'set interface "wan1"', 'set ike-version 2',
    'set authmethod signature', 'set certificate "FGT-VPN"', 'set peertype any', 'set net-device disable', 'set mode-cfg enable',
    'set proposal aes256-sha256', 'set dhgrp 14', 'set eap enable', 'set eap-identity send-request', 'set authusrgrp "GRP-Teletravailleurs"',
    'set ipv4-start-ip 192.168.201.10', 'set ipv4-end-ip 192.168.201.50', 'set ipv4-netmask 255.255.255.0', 'set ipv4-dns-server1 192.168.10.1', 'set dpd on-idle', 'next', 'end',
    'config vpn ipsec phase2-interface', 'edit "VPN-Nomades-P2"', 'set phase1name "VPN-Nomades"', 'set proposal aes256-sha256', 'set pfs enable', 'set dhgrp 14', 'next', 'end',
    'config firewall policy', 'edit 31', 'set name "Nomades-vers-LAN"', 'set srcintf "VPN-Nomades"', 'set dstintf "port1"', 'set srcaddr "NET-VPN-Nomades"', 'set dstaddr "LAN-Postes"',
    'set groups "GRP-Teletravailleurs"', 'set action accept', 'set schedule "always"', 'set service "ALL"', 'set logtraffic all', 'next', 'end',
    'show vpn ipsec phase1-interface VPN-Nomades',
  ].join('\n'), [/set ike-version 2/, /set authmethod signature/, /set eap enable/, /set certificate "FGT-VPN"/]),
  powershell('ch16w-profil', WINDOWS, [
    'Add-VpnConnection -Name "Siege" -ServerAddress "203.0.113.2" -TunnelType Ikev2 -AuthenticationMethod Eap -SplitTunneling',
    'Add-VpnConnectionRoute -ConnectionName "Siege" -DestinationPrefix 192.168.10.0/24',
    'Set-VpnConnectionIPsecConfiguration -ConnectionName "Siege" -EncryptionMethod AES256 -IntegrityCheckMethod SHA256 -DHGroup Group14 -CipherTransformConstants AES256 -AuthenticationTransformConstants SHA256128 -PfsGroup PFS2048 -Force',
    'Get-VpnConnection -Name "Siege"',
  ].join('\n'), [/^TunnelType\s+: Ikev2$/m, /^SplitTunneling\s+: True$/m, /^ConnectionStatus\s+: Disconnected$/m]),
  powershell('ch16w-echec', WINDOWS, 'rasdial Siege paul.martin Clientele2026!', [/Remote Access error 13801 - IKE authentication credentials are unacceptable\./]),
  fortios('ch16w-ssh-dmz', 'config firewall policy\nedit 4\nappend service "SSH"\nnext\nend\nshow firewall policy 4', [/set service "HTTP" "HTTPS" "PING" "SSH"/]),
  host('ch16w-compte-web', 'SRV-WEB', "useradd -m -s /bin/bash webmaster\necho 'webmaster:Publication2026!' | chpasswd\nchown -R webmaster /var/www/site\nsystemctl is-active ssh", [/^active$/m]),
  host('ch16w-publication', ADMIN, 'scp /root/pki/brumevent-ca.crt webmaster@192.168.20.10:/var/www/site/', [/brumevent-ca\.crt\s+100%/], { typed: 'Publication2026!' }),
  host('ch16w-publiee', ADMIN, 'curl -s http://192.168.20.10/brumevent-ca.crt | head -n 2', [/-----BEGIN CERTIFICATE-----/]),
  powershell('ch16w-confiance', WINDOWS, [
    'Invoke-WebRequest -Uri http://203.0.113.2/brumevent-ca.crt -OutFile C:\\Users\\Administrator\\brumevent-ca.crt',
    'Import-Certificate -FilePath C:\\Users\\Administrator\\brumevent-ca.crt -CertStoreLocation Cert:\\LocalMachine\\Root',
  ].join('\n'), [/Certificate::LocalMachine\\Root/, /CN=Brumevent Root C/]),
  powershell('ch16w-connexion', WINDOWS, 'rasdial Siege paul.martin Clientele2026!', [/Successfully connected to Siege\./]),
  powershell('ch16w-adresse', WINDOWS, 'ipconfig', [/PPP adapter Siege:[\s\S]*192\.168\.201\.10/], { head: 7, tail: 7 }),
  fortios('ch16w-passerelle', 'diagnose vpn ike gateway list name VPN-Nomades', [/paul\.martin/, /192\.168\.201\.10/]),
  powershell('ch16w-ping', WINDOWS, 'ping -n 3 192.168.10.10\nroute print -4', [REPLIES(3), /192\.168\.10\.0\s+255\.255\.255\.0\s+On-link\s+192\.168\.201\.10/]),
  powershell('ch16w-deconnexion', WINDOWS, 'rasdial Siege /disconnect', [/Command completed successfully\./]),
  fortios('ch16w-liberee', 'diagnose vpn ike gateway list name VPN-Nomades', [/^\s*$/]),
];
