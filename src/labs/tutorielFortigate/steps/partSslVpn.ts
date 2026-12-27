import type { TutorialStep } from '@/labs/tutorial/engine';
import { fortios, host, ios } from './builders';

const PORTABLE = 'PORTABLE';
const REFUSED = /^(?![\s\S]*(?:error|Unknown action|Command fail|Parsing error|parse error))[\s\S]*$/i;
const PROFILE = '/etc/openfortivpn/agence.conf';

export const SSL_VPN_STEPS: readonly TutorialStep[] = [
  ios('sslvpn-wifi-hotel', [
    'enable', 'configure terminal',
    'ip access-list extended WIFI-HOTEL',
    'permit tcp host 203.0.113.10 any eq www',
    'permit tcp host 203.0.113.10 any eq 443',
    'permit icmp host 203.0.113.10 any',
    'deny ip host 203.0.113.10 any',
    'permit ip any any',
    'exit',
    'interface GigabitEthernet0/2',
    'ip access-group WIFI-HOTEL in',
    'end',
  ].join('\n'), [/^/]),
  host('sslvpn-ipsec-bloque', PORTABLE, 'ping -c 1 203.0.113.2\nipsec up siege', [/1 received/, /establishing connection 'siege' failed/], { head: 14, tail: 3 }),
  ios('sslvpn-preuve-blocage', 'show ip access-lists WIFI-HOTEL', [/deny ip host 203\.0\.113\.10 any \([1-9]\d* match/]),

  fortios('sslvpn-objets', [
    'config firewall address', 'edit "NET-SSLVPN"', 'set type iprange', 'set start-ip 192.168.202.10', 'set end-ip 192.168.202.50', 'next', 'end',
    'config vpn ssl web portal', 'edit "full-access"', 'set tunnel-mode enable', 'set ipv6-tunnel-mode disable', 'set web-mode disable', 'set ip-pools "NET-SSLVPN"',
    'set split-tunneling enable', 'set split-tunneling-routing-address "LAN-Postes"', 'set dns-server1 192.168.10.1', 'set dns-suffix "brumevent.local"', 'next', 'end',
    'show vpn ssl web portal full-access',
  ].join('\n'), [/set tunnel-mode enable/, /set ip-pools "NET-SSLVPN"/]),
  fortios('sslvpn-reglages', [
    'config vpn ssl settings', 'set status enable', 'set servercert "FGT-VPN"', 'set tunnel-ip-pools "NET-SSLVPN"',
    'set port 443', 'set source-interface "wan1"', 'set source-address "all"', 'set default-portal "full-access"',
    'config authentication-rule', 'edit 1', 'set groups "GRP-Teletravailleurs"', 'set portal "full-access"', 'next', 'end', 'end',
    'show vpn ssl settings',
  ].join('\n'), [/set servercert "FGT-VPN"/, /set port 443/, /set portal "full-access"/]),
  fortios('sslvpn-politique', [
    'config firewall policy', 'edit 32', 'set name "SSLVPN-vers-LAN"', 'set srcintf "ssl.root"', 'set dstintf "port1"', 'set srcaddr "NET-SSLVPN"', 'set dstaddr "LAN-Postes"',
    'set groups "GRP-Teletravailleurs"', 'set action accept', 'set schedule "always"', 'set service "ALL"', 'set logtraffic all', 'next', 'end',
    'show firewall policy 32',
  ].join('\n'), [/set srcintf "ssl\.root"/, /set groups "GRP-Teletravailleurs"/]),

  host('sslvpn-installer', PORTABLE, 'apt install -y openfortivpn\nopenfortivpn --version', [/Setting up openfortivpn/, /^1\.17\.1$/m]),
  host('sslvpn-inconnu', PORTABLE, 'openfortivpn 203.0.113.2:443 -u marie.durand -p Direction2026!', [/Gateway certificate validation failed/, /--trusted-cert [0-9a-f]{64}/], { head: 21, tail: 2 }),
  host('sslvpn-autorite', PORTABLE, [
    'curl -s -o /etc/openfortivpn/brumevent-ca.crt http://203.0.113.2/brumevent-ca.crt',
    'openssl x509 -in /etc/openfortivpn/brumevent-ca.crt -noout -subject -fingerprint -sha256',
  ].join('\n'), [/CN = Brumevent Root CA/]),
  host('sslvpn-profil', PORTABLE, [
    `cat <<'EOF' > ${PROFILE}`,
    'host = 203.0.113.2',
    'port = 443',
    'username = marie.durand',
    'password = Direction2026!',
    'ca-file = /etc/openfortivpn/brumevent-ca.crt',
    'EOF',
    `chmod 600 ${PROFILE}`,
    `ls -l ${PROFILE}`,
  ].join('\n'), [/^-rw------- 1 root root/m]),
  host('sslvpn-connexion', PORTABLE, 'systemctl start openfortivpn@agence\njournalctl -u openfortivpn@agence --no-pager -o cat', [/Authenticated\./, /Tunnel is up and running\./]),
  host('sslvpn-interface', PORTABLE, 'ip addr show ppp0\nip route\nhead -n 2 /etc/resolv.conf', [/inet 192\.168\.202\.10 peer/, /192\.168\.10\.0\/24 dev ppp0/, /nameserver 192\.168\.10\.1/]),
  host('sslvpn-ping', PORTABLE, 'ping -c 3 192.168.10.10', [/3 received, 0% packet loss/]),
  host('sslvpn-un-seul-port', PORTABLE, 'ss -tnp state established', [/203\.0\.113\.2:443/]),
  fortios('sslvpn-moniteur', 'get vpn ssl monitor\nget router info routing-table all | grep ssl', [/marie\.durand/, /192\.168\.202\.10/, /ssl\.root/]),
  fortios('sslvpn-journal', 'execute log filter category event\nexecute log filter field subtype vpn\nexecute log filter field action tunnel-up\nexecute log display', [/tunnel established/, /user="marie\.durand"/]),
  host('sslvpn-force-brute', PORTABLE, [
    'systemctl stop openfortivpn@agence',
    'openfortivpn -c /etc/openfortivpn/agence.conf -p azerty',
    'openfortivpn -c /etc/openfortivpn/agence.conf -p 123456',
    'openfortivpn -c /etc/openfortivpn/agence.conf',
  ].join('\n'), [/Could not authenticate to gateway/], { forbids: [/Tunnel is up/] }),
  fortios('sslvpn-journal-echecs', 'execute log filter field action ssl-login-fail\nexecute log display', [/ssl-login-fail/, /remip=203\.0\.113\.10/]),
  fortios('sslvpn-durcir', [
    'config firewall address', 'edit "INTERDITS-SSLVPN"', 'set subnet 198.51.100.0 255.255.255.0', 'next', 'end',
    'config vpn ssl settings', 'set source-address "INTERDITS-SSLVPN"', 'set source-address-negate enable', 'set login-attempt-limit 3', 'set login-block-time 600', 'set idle-timeout 900', 'set auth-timeout 28800', 'end',
    'show vpn ssl settings',
  ].join('\n'), [/set login-block-time 600/, REFUSED]),
  host('sslvpn-origine-refusee', 'INTERNET', 'curl -sk -m 3 https://203.0.113.2/remote/login; echo "[code=$?]"', [/\[code=(28|7)\]/]),
  host('sslvpn-reconnexion', PORTABLE, 'systemctl start openfortivpn@agence\nping -c 2 192.168.10.10', [/2 received, 0% packet loss/], { advanceMs: 601_000 }),
  fortios('sslvpn-raccrocher', 'execute vpn sslvpn list\nexecute vpn sslvpn del-tunnel 1', [/ 1 +marie\.durand/, REFUSED]),
  host('sslvpn-raccroche', PORTABLE, 'systemctl is-active openfortivpn@agence\nip route', [/default via 203\.0\.113\.9/], { forbids: [/ppp0/] }),
];
