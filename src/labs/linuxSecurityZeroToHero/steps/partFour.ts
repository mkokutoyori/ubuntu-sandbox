import type { TutorialStep } from '@/labs/tutorial/engine';
import { ios, linux, linuxAs, powershell } from './builders';

const PIRATE = '203\\.0\\.113\\.66';
const PORTAL = /^<html><body><h1>Clinique veterinaire des Tilleuls - dossiers des patients<\/h1><\/body><\/html>$/m;
const lastRule = 'iptables -S INPUT | tail -n 1';

export const PART_FOUR_STEPS: readonly TutorialStep[] = [
  linux('ch15-portes', 'SRV-TILLEULS', 'ss -tulnp', [
    /0\.0\.0\.0:123 .*"chronyd"/, /127\.0\.0\.53%lo:53 .*"systemd-resolve"/, /0\.0\.0\.0:5355 .*"systemd-resolve"/,
    /0\.0\.0\.0:21 .*"vsftpd"/, /0\.0\.0\.0:80 .*"nginx"/, /0\.0\.0\.0:22 .*"sshd"/,
  ]),
  linux('ch15-scan', 'PC-PIRATE', 'nmap 192.168.20.10', [
    /^Not shown: 997 closed tcp ports \(reset\)$/m, /^21\/tcp open {2}ftp$/m, /^22\/tcp open {2}ssh$/m, /^80\/tcp open {2}http$/m,
  ]),
  linux('ch15-frapper', 'PC-PIRATE', 'nc -zv 192.168.20.10 21\nnc -zv 192.168.20.10 9999', [
    /^Connection to 192\.168\.20\.10 21 port \[tcp\/ftp\] succeeded!$/m, /^nc: connect to 192\.168\.20\.10 port 9999 \(tcp\) failed: Connection refused$/m,
  ]),
  linux('ch15-scan-udp', 'PC-PIRATE', 'nmap -sU -p 53,123,161 192.168.20.10', [
    /^53\/udp {2}closed {8}domain$/m, /^123\/udp open\|filtered ntp$/m, /^161\/udp closed {8}snmp$/m,
  ]),
  linux('ch15-regles', 'SRV-TILLEULS', 'iptables -L -n -v', [
    /^Chain INPUT \(policy ACCEPT \d+ packets, \S+ bytes\)$/m, /f2b-sshd +tcp +-- .*multiport dports 22$/m,
    /^Chain f2b-sshd \(1 references\)$/m, /RETURN +all +--/,
  ]),
  linux('ch15-memoire', 'SRV-TILLEULS', 'conntrack -L -p tcp --dport 21', [
    new RegExp(`^tcp +6 \\d+ TIME_WAIT src=${PIRATE} dst=192\\.168\\.20\\.10 sport=\\d+ dport=21 .*\\[ASSURED\\]`, 'm'),
    /flow entries have been shown\.$/m,
  ]),
  linux('ch16-boucle', 'SRV-TILLEULS', `iptables -A INPUT -i lo -j ACCEPT\n${lastRule}`, [/^-A INPUT -i lo -j ACCEPT$/m]),
  linux('ch16-etabli', 'SRV-TILLEULS', `iptables -A INPUT -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT\n${lastRule}`, [
    /^-A INPUT -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT$/m,
  ]),
  linux('ch16-ping', 'SRV-TILLEULS', `iptables -A INPUT -p icmp --icmp-type echo-request -j ACCEPT\n${lastRule}`, [
    /^-A INPUT -p icmp -m icmp --icmp-type 8 -j ACCEPT$/m,
  ]),
  linux('ch16-ssh', 'SRV-TILLEULS', `iptables -A INPUT -p tcp --dport 22 -s 192.168.10.0/24 -j ACCEPT\n${lastRule}`, [
    /^-A INPUT -s 192\.168\.10\.0\/24 -p tcp -m tcp --dport 22 -j ACCEPT$/m,
  ]),
  linux('ch16-web', 'SRV-TILLEULS', `iptables -A INPUT -p tcp --dport 80 -j ACCEPT\n${lastRule}`, [/^-A INPUT -p tcp -m tcp --dport 80 -j ACCEPT$/m]),
  linux('ch16-liste', 'SRV-TILLEULS', 'iptables -L INPUT --line-numbers', [
    /^Chain INPUT \(policy ACCEPT\)$/m, /^1 +f2b-sshd +tcp .*multiport dports ssh$/m, /^2 +ACCEPT +all +-- +anywhere +anywhere *$/m,
    /^3 +ACCEPT .*ctstate RELATED,ESTABLISHED$/m, /^4 +ACCEPT +icmp .*icmp echo-request$/m, /^5 +ACCEPT +tcp +-- +192\.168\.10\.0\/24 .*tcp dpt:ssh$/m,
    /^6 +ACCEPT +tcp .*tcp dpt:http$/m,
  ]),
  linux('ch16-fermer', 'SRV-TILLEULS', 'iptables -P INPUT DROP\niptables -L INPUT -n | head -n 1', [/^Chain INPUT \(policy DROP\)$/m]),
  linux('ch16-pirate', 'PC-PIRATE', 'nmap 192.168.20.10\nnc -zv -w 2 192.168.20.10 21\ncurl -s http://192.168.20.10', [
    /^Not shown: 999 filtered tcp ports \(no-response\)$/m, /^80\/tcp open {2}http$/m,
    /^nc: connect to 192\.168\.20\.10 port 21 \(tcp\) timed out: Operation now in progress$/m, PORTAL,
  ], { forbids: [/^22\/tcp/m, /^21\/tcp/m] }),
  linuxAs('user', 'ch16-admin', 'PC-ADMIN', 'ssh camille@srv-tilleuls hostname\nping -c 2 srv-tilleuls', [
    /^srv-tilleuls$/m, /^2 packets transmitted, 2 received, 0% packet loss/m,
  ]),
  linux('ch16-journaliser', 'SRV-TILLEULS', 'iptables -A INPUT -m limit --limit 5/min --limit-burst 10 -j LOG --log-prefix "INPUT-REFUSE: "\niptables -L INPUT -n --line-numbers | tail -n 1', [
    /^7 +LOG +all +-- .*limit: avg 5\/min burst 10 LOG flags 0 level 4 prefix "INPUT-REFUSE: "$/m,
  ]),
  linux('ch16-refus', 'PC-PIRATE', 'nc -zv -w 2 192.168.20.10 21', [/timed out: Operation now in progress$/m]),
  linux('ch16-lire-refus', 'SRV-TILLEULS', 'grep INPUT-REFUSE /var/log/kern.log | tail -n 1', [
    new RegExp(`kernel: \\[ *\\d+\\.\\d{6}\\] INPUT-REFUSE: IN=eth0 OUT= MAC=(?:[0-9a-f]{2}:){13}[0-9a-f]{2} SRC=${PIRATE} DST=192\\.168\\.20\\.10 LEN=60 TOS=0x00 PREC=0x00 TTL=63 ID=\\d+ DF PROTO=TCP SPT=\\d+ DPT=21 WINDOW=\\d+ RES=0x00 SYN URGP=0 $`, 'm'),
  ]),
  linux('ch16-compteurs', 'SRV-TILLEULS', 'iptables -L INPUT -n -v --line-numbers', [
    /^Chain INPUT \(policy DROP \d+ packets, \S+ bytes\)$/m, /^3 +\d+ +\S+ ACCEPT +all .*ctstate RELATED,ESTABLISHED$/m, /^7 +[1-9]\d* +\S+ LOG /m,
  ]),
  linux('ch16-mauvais-ordre', 'SRV-TILLEULS', 'iptables -A INPUT -s 203.0.113.66 -j DROP\niptables -L INPUT -n --line-numbers | tail -n 3', [
    new RegExp(`^8 +DROP +all +-- +${PIRATE} +0\\.0\\.0\\.0/0 *$`, 'm'),
  ]),
  linux('ch16-toujours-la', 'PC-PIRATE', 'curl -s -m 3 http://192.168.20.10', [PORTAL]),
  linux('ch16-bon-ordre', 'SRV-TILLEULS', 'iptables -D INPUT -s 203.0.113.66 -j DROP\niptables -I INPUT 1 -s 203.0.113.66 -j DROP\niptables -L INPUT -n --line-numbers | head -n 4', [
    new RegExp(`^1 +DROP +all +-- +${PIRATE} `, 'm'), /^2 +f2b-sshd /m,
  ]),
  linux('ch16-plus-la', 'PC-PIRATE', 'curl -s -m 3 http://192.168.20.10; echo "code de retour : $?"', [/^code de retour : 28$/m], { forbids: [/Clinique/] }),
  linux('ch16-nettoyer', 'SRV-TILLEULS', 'iptables -D INPUT 1\niptables -L INPUT -n --line-numbers | head -n 3', [/^1 +f2b-sshd /m], { forbids: [new RegExp(PIRATE)] }),
  linux('ch16-ipv6', 'SRV-TILLEULS', 'ip6tables -A INPUT -i lo -j ACCEPT\nip6tables -A INPUT -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT\nip6tables -A INPUT -p ipv6-icmp -j ACCEPT\nip6tables -A INPUT -p tcp --dport 80 -j ACCEPT\nip6tables -P INPUT DROP\nip6tables -L INPUT -n', [
    /^Chain INPUT \(policy DROP\)$/m, /^ACCEPT +ipv6-icmp +::\/0 +::\/0/m, /^ACCEPT +tcp +::\/0 +::\/0 +tcp dpt:80$/m,
  ], { forbids: [/dpt:22/] }),
  linux('ch16-installer', 'SRV-TILLEULS', 'apt install -y iptables-persistent', [
    /^The following additional packages will be installed:\n {2}netfilter-persistent$/m,
    /^The following NEW packages will be installed:\n {2}iptables-persistent netfilter-persistent$/m,
    /^Setting up iptables-persistent \(1\.0\.16\) \.\.\.$/m,
  ]),
  linux('ch16-fichiers', 'SRV-TILLEULS', 'ls -l /etc/iptables\nhead -n 12 /etc/iptables/rules.v4', [
    /rules\.v4$/m, /rules\.v6$/m, /^# Generated by iptables-save v1\.8\.7 on /m, /^:INPUT DROP \[\d+:\d+\]$/m, /^:f2b-sshd - \[0:0\]$/m,
    /^-A INPUT -i lo -j ACCEPT$/m,
  ]),
  linux('ch16-redemarrer', 'SRV-TILLEULS', 'reboot\niptables -L INPUT -n --line-numbers\nfail2ban-client status sshd', [
    /^Chain INPUT \(policy DROP\)$/m, /^5 +ACCEPT +tcp +-- +192\.168\.10\.0\/24 /m, /^7 +LOG .*prefix "INPUT-REFUSE: "$/m, /Total banned:\t0$/m,
  ]),
  linux('ch17-etat', 'SRV-TILLEULS', 'ufw status\nufw --version', [/^Status: inactive$/m, /^ufw 0\.36\.1$/m]),
  linux('ch17-defauts', 'SRV-TILLEULS', 'grep -v "^#" /etc/default/ufw | grep -v "^$"', [
    /^IPV6=yes$/m, /^DEFAULT_INPUT_POLICY="DROP"$/m, /^DEFAULT_OUTPUT_POLICY="ACCEPT"$/m, /^DEFAULT_FORWARD_POLICY="DROP"$/m,
  ]),
  linux('ch17-menage', 'SRV-TILLEULS', 'apt purge -y iptables-persistent netfilter-persistent\niptables -P INPUT ACCEPT\niptables -F INPUT\nip6tables -P INPUT ACCEPT\nip6tables -F INPUT\nsystemctl restart fail2ban\niptables -S INPUT', [
    /^ {2}iptables-persistent\* netfilter-persistent\*$/m, /^Purging configuration files for iptables-persistent \(1\.0\.16\) \.\.\.$/m, /^-P INPUT ACCEPT$/m,
  ], { forbids: [/^-A INPUT/m] }),
  linux('ch17-politiques', 'SRV-TILLEULS', 'ufw default deny incoming\nufw default allow outgoing', [
    /^Default incoming policy changed to 'deny'$/m, /^Default outgoing policy changed to 'allow'$/m, /^\(be sure to update your rules accordingly\)$/m,
  ]),
  linux('ch17-regles', 'SRV-TILLEULS', 'ufw allow from 192.168.10.0/24 to any port 22 proto tcp\nufw allow http\nufw show added', [
    /^Rules updated\nRules updated\nRules updated \(v6\)$/m, /^ufw allow from 192\.168\.10\.0\/24 to any port 22 proto tcp$/m, /^ufw allow 80\/tcp$/m,
  ]),
  linux('ch17-allumer', 'SRV-TILLEULS', 'ufw enable\nufw status verbose', [
    /^Firewall is active and enabled on system startup$/m, /^Logging: on \(low\)$/m,
    /^Default: deny \(incoming\), allow \(outgoing\), disabled \(routed\)$/m,
    /^22\/tcp +ALLOW IN +192\.168\.10\.0\/24/m, /^80\/tcp \(v6\) +ALLOW IN +Anywhere \(v6\)/m,
  ], { forbids: [/^22\/tcp \(v6\)/m] }),
  linux('ch17-coulisses', 'SRV-TILLEULS', 'iptables -S INPUT\niptables -S ufw-user-input\ngrep "echo-request" /etc/ufw/before.rules', [
    /^-P INPUT DROP\n-A INPUT -j ufw-before-logging-input\n-A INPUT -j ufw-before-input\n-A INPUT -j ufw-after-input\n-A INPUT -j ufw-after-logging-input\n-A INPUT -j ufw-reject-input\n-A INPUT -j ufw-track-input$/m,
    /^-A ufw-user-input -s 192\.168\.10\.0\/24 -p tcp -m tcp --dport 22 -j ACCEPT$/m,
    /^-A ufw-before-input -p icmp --icmp-type echo-request -j ACCEPT$/m,
  ]),
  linux('ch17-pirate', 'PC-PIRATE', 'ping -c 1 192.168.20.10\nnc -zv -w 2 192.168.20.10 22\ncurl -s -o /dev/null -w "%{http_code}\\n" http://192.168.20.10', [
    /1 packets transmitted, 1 received/, /^nc: connect to 192\.168\.20\.10 port 22 \(tcp\) timed out: Operation now in progress$/m, /^200$/m,
  ]),
  linuxAs('user', 'ch17-admin', 'PC-ADMIN', 'ssh camille@srv-tilleuls hostname', [/^srv-tilleuls$/m], { typed: 'Le chat de Moka dort au soleil' }),
  linux('ch17-journal', 'SRV-TILLEULS', 'tail -n 1 /var/log/ufw.log\ncat /etc/rsyslog.d/20-ufw.conf', [
    /^\w{3} [ \d]\d \d\d:\d\d:\d\d srv-tilleuls kernel: \[ *\d+\.\d{6}\] \[UFW BLOCK\] IN=eth0 OUT= MAC=\S+ SRC=203\.0\.113\.66 DST=192\.168\.20\.10 .* PROTO=TCP SPT=\d+ DPT=22 .*SYN /m,
    /^:msg,contains,"\[UFW " \/var\/log\/ufw\.log$/m,
  ]),
  linux('ch17-limit', 'SRV-TILLEULS', 'ufw limit from 192.168.10.0/24 to any port 22 proto tcp\nufw status numbered', [
    /^Rule updated$/m, /^\[ 1\] 22\/tcp +LIMIT IN +192\.168\.10\.0\/24/m,
  ]),
  linux('ch17-ftp', 'SRV-TILLEULS', 'ufw allow 21/tcp\nufw status numbered', [
    /^Rule added\nRule added \(v6\)$/m, /^\[ 3\] 21\/tcp +ALLOW IN +Anywhere/m, /^\[ 5\] 21\/tcp \(v6\) +ALLOW IN +Anywhere \(v6\)/m,
  ]),
  linux('ch17-supprimer', 'SRV-TILLEULS', 'ufw delete 3\nufw status numbered', [
    /^Deleting:\n allow 21\/tcp\nProceed with operation \(y\|n\)\? y\nRule deleted$/m, /^\[ 4\] 21\/tcp \(v6\) +ALLOW IN +Anywhere \(v6\)/m,
  ], { typed: 'y' }),
  linux('ch17-supprimer-v6', 'SRV-TILLEULS', 'ufw delete allow 21/tcp\nufw status', [/^Could not delete non-existent rule\nRule deleted \(v6\)$/m], { forbids: [/^21\/tcp/m] }),
  linux('ch17-demarrage', 'SRV-TILLEULS', 'grep ^ENABLED /etc/ufw/ufw.conf\nreboot\nufw status\niptables -S INPUT', [
    /^ENABLED=yes$/m, /^Status: active$/m, /^22\/tcp +LIMIT +192\.168\.10\.0\/24/m, /^-A INPUT -j ufw-before-input$/m,
  ]),
  linux('ch18-ouvert', 'PC-PIRATE', 'nmap -Pn 192.168.20.20\nnmap -Pn -p 22 192.168.10.10', [
    /^Nmap scan report for 192\.168\.20\.20$/m, /^22\/tcp open +ssh$/m, /^Nmap scan report for 192\.168\.10\.10$/m,
  ]),
  ios('ch18-interfaces', 'R-TILLEULS', 'enable\nshow ip interface brief\nshow running-config interface GigabitEthernet0/2', [
    /^GigabitEthernet0\/2 +203\.0\.113\.1 +YES manual up +up$/m, /^ description Internet$/m, /^ ip address 203\.0\.113\.1 255\.255\.255\.0$/m,
  ], { forbids: [/access-group/] }),
  ios('ch18-acl', 'R-TILLEULS', 'configure terminal\nip access-list extended DEPUIS-INTERNET\nremark Trafic qui arrive d Internet\ndeny ip 192.168.0.0 0.0.255.255 any\npermit tcp any host 192.168.20.10 eq www\npermit icmp any host 192.168.20.10 echo\npermit tcp any 192.168.0.0 0.0.255.255 established\npermit icmp any 192.168.0.0 0.0.255.255 echo-reply\ndeny ip any any log\nexit\ninterface GigabitEthernet0/2\nip access-group DEPUIS-INTERNET in\nend\nshow access-lists', [
    /^Extended IP access list DEPUIS-INTERNET$/m, /^ {4}10 deny ip 192\.168\.0\.0 0\.0\.255\.255 any$/m, /^ {4}20 permit tcp any host 192\.168\.20\.10 eq 80$/m,
    /^ {4}40 permit tcp any 192\.168\.0\.0 0\.0\.255\.255 established$/m, /^ {4}60 deny ip any any log$/m,
  ]),
  linux('ch18-pirate', 'PC-PIRATE', 'curl -s -o /dev/null -w "%{http_code}\\n" http://192.168.20.10\nping -c 1 -W 1 192.168.20.20\nnc -zv -w 2 192.168.20.20 22\nnmap -Pn 192.168.20.20', [
    /^200$/m, /^From 203\.0\.113\.1 icmp_seq=1 Packet filtered$/m, /^nc: connect to 192\.168\.20\.20 port 22 \(tcp\) failed: No route to host$/m,
    /^All 1000 scanned ports on 192\.168\.20\.20 are in ignored states\.$/m,
  ]),
  ios('ch18-compteurs', 'R-TILLEULS', 'show access-lists DEPUIS-INTERNET', [/^ {4}20 permit tcp any host 192\.168\.20\.10 eq 80 \(\d+ matches\)$/m, /^ {4}60 deny ip any any log \(\d+ matches\)$/m]),
  linux('ch18-dedans', 'SRV-SAUVEGARDE', 'ping -c 1 -W 1 203.0.113.66\nnc -zv -w 2 203.0.113.66 22', [
    /1 packets transmitted, 1 received/, /^Connection to 203\.0\.113\.66 22 port \[tcp\/ssh\] succeeded!$/m,
  ]),
  ios('ch18-acces-routeur', 'R-TILLEULS', 'configure terminal\nenable secret Tilleuls-Routeur-2024\nusername admin privilege 15 secret Camille-Admin-2024\ncrypto key generate rsa modulus 2048\nip ssh version 2\nip access-list standard ADMINISTRATION\npermit 192.168.10.0 0.0.0.255\nexit\nline vty 0 4\nlogin local\ntransport input ssh\naccess-class ADMINISTRATION in\nend\nshow ip ssh', [
    /^% Generating 2048 bit RSA keys, keys will be non-exportable\.\.\.$/m, /^SSH Enabled - version 2\.0$/m,
    /^KEX Algorithms:diffie-hellman-group-exchange-sha1,diffie-hellman-group14-sha1$/m, /^MAC Algorithms:hmac-sha1,hmac-sha1-96$/m,
  ]),
  linuxAs('user', 'ch18-admin-refuse', 'PC-ADMIN', 'ssh admin@192.168.10.1 "show clock"', [
    /^Unable to negotiate with 192\.168\.10\.1 port 22: no matching key exchange method found\. Their offer: diffie-hellman-group-exchange-sha1,diffie-hellman-group14-sha1$/m,
  ], { typed: 'Camille-Admin-2024' }),
  ios('ch18-algorithmes', 'R-TILLEULS', 'configure terminal\nip ssh server algorithm kex ecdh-sha2-nistp256\nip ssh server algorithm mac hmac-sha2-256 hmac-sha2-512\nip ssh server algorithm hostkey rsa-sha2-512 rsa-sha2-256\nip ssh server algorithm encryption aes256-ctr aes128-ctr\nend\nshow ip ssh\nwrite memory', [
    /^Hostkey Algorithms:rsa-sha2-512,rsa-sha2-256$/m, /^Encryption Algorithms:aes256-ctr,aes128-ctr$/m,
    /^MAC Algorithms:hmac-sha2-256,hmac-sha2-512$/m, /^KEX Algorithms:ecdh-sha2-nistp256$/m, /^\[OK\]$/m,
  ]),
  linuxAs('user', 'ch18-admin', 'PC-ADMIN', 'ssh admin@192.168.10.1 "show clock"', [/^\*\d\d:\d\d:\d\d\.\d{3} UTC \w{3} \w{3} \d+ \d{4}$/m], { typed: 'Camille-Admin-2024' }),
  ios('ch18-qui-entre', 'R-TILLEULS', 'show access-lists ADMINISTRATION\nshow running-config | include access-class|transport input', [
    /^Standard IP access list ADMINISTRATION$/m, /^ {4}10 permit 192\.168\.10\.0, wildcard bits 0\.0\.0\.255 \(\d+ match(es)?\)$/m,
    /^ access-class ADMINISTRATION in$/m, /^ transport input ssh$/m,
  ]),
  linux('ch18-pirate-routeur', 'PC-PIRATE', 'nc -zv -w 2 203.0.113.1 22', [/^nc: connect to 203\.0\.113\.1 port 22 \(tcp\) failed: No route to host$/m]),
  linux('ch19-etat', 'SRV-SAUVEGARDE', 'ufw status\nss -tln', [/^Status: inactive$/m, /^LISTEN +0 +128 +0\.0\.0\.0:22 /m]),
  linux('ch19-regles', 'SRV-SAUVEGARDE', "ufw default deny incoming\nufw default allow outgoing\nufw allow from 192.168.10.10 to any port 22 proto tcp comment 'PC-ADMIN'\nufw allow from 192.168.20.10 to any port 22 proto tcp comment 'SRV-TILLEULS sauvegardes'\nufw enable\nufw status numbered", [
    /^Firewall is active and enabled on system startup$/m,
    /^\[ 1\] 22\/tcp +ALLOW IN +192\.168\.10\.10 +# PC-ADMIN$/m, /^\[ 2\] 22\/tcp +ALLOW IN +192\.168\.20\.10 +# SRV-TILLEULS sauvegardes$/m,
  ], { forbids: [/ssh connections/, /\(v6\)/] }),
  linux('ch19-verif-admin', 'PC-ADMIN', 'nc -zv -w 2 192.168.20.20 22', [/^Connection to 192\.168\.20\.20 22 port \[tcp\/ssh\] succeeded!$/m]),
  linux('ch19-verif-tilleuls', 'SRV-TILLEULS', 'nc -zv -w 2 srv-sauvegarde 22', [/^Connection to srv-sauvegarde \(192\.168\.20\.20\) 22 port \[tcp\/ssh\] succeeded!$/m]),
  powershell('ch19-verif-accueil', 'PC-ACCUEIL', 'Test-NetConnection 192.168.20.20 -Port 22\nTest-NetConnection srv-tilleuls -Port 80', [
    /^WARNING: TCP connect to \(192\.168\.20\.20 : 22\) failed$/m, /^PingSucceeded +: True$/m, /^TcpTestSucceeded +: False$/m,
    /^RemotePort +: 80\n(?:.*\n){2}TcpTestSucceeded +: True$/m,
  ]),
  linux('ch19-journal', 'SRV-SAUVEGARDE', "grep 'SRC=192.168.10.20' /var/log/ufw.log | tail -n 1", [
    /\[UFW BLOCK\] IN=eth0 OUT= MAC=\S+ SRC=192\.168\.10\.20 DST=192\.168\.20\.20 .*PROTO=TCP SPT=\d+ DPT=22 .*SYN /,
  ]),
  linux('ch19-redemarrage', 'SRV-SAUVEGARDE', 'reboot\nufw status\nsystemctl is-enabled ufw', [
    /^Status: active$/m, /^22\/tcp +ALLOW +192\.168\.10\.10 +# PC-ADMIN$/m, /^enabled$/m,
  ]),
  ios('ch19-routeur', 'R-TILLEULS', 'show startup-config | include access-group|access-class|ip ssh version', [
    /^ ip access-group DEPUIS-INTERNET in$/m, /^ip ssh version 2$/m, /^ access-class ADMINISTRATION in$/m,
  ]),
  linux('ch19-bilan', 'PC-PIRATE', 'nmap -Pn -p 21,22,80,3389 192.168.20.10 192.168.20.20 192.168.10.10 192.168.10.20', [
    /^Nmap scan report for 192\.168\.20\.10\n(?:.*\n){2}21\/tcp +filtered ftp\n22\/tcp +filtered ssh\n80\/tcp +open +http$/m,
    /^Nmap done: 4 IP addresses \(4 hosts up\)/m,
  ], { forbids: [/^(21|22|3389)\/tcp +open/m] }),
];
