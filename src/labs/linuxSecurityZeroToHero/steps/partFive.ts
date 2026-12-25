import type { TutorialStep } from '@/labs/tutorial/engine';
import { linux, linuxAs } from './builders';

export const PART_FIVE_STEPS: readonly TutorialStep[] = [
  linux('ch20-en-marche', 'SRV-TILLEULS', 'systemctl list-units --type=service --state=running', [
    /^ {2}vsftpd\.service +loaded active running vsftpd FTP server$/m, /^ {2}fail2ban\.service +loaded active running Fail2Ban Service$/m, /^13 loaded units listed\.$/m,
  ], { forbids: [/Pass --all/] }),
  linux('ch20-a-l-ecoute', 'SRV-TILLEULS', 'ss -tlnp', [
    /^LISTEN +0 +32 +0\.0\.0\.0:21 +0\.0\.0\.0:\* +users:\(\("vsftpd",pid=\d+,fd=\d+\)\)/m,
    /^LISTEN +0 +511 +0\.0\.0\.0:80 +0\.0\.0\.0:\* +users:\(\("nginx",/m, /127\.0\.0\.53%lo:53 .*systemd-resolve/,
  ]),
  linux('ch20-capture', 'SRV-TILLEULS', 'tcpdump -i lo -c 30 -w /tmp/ftp.pcap tcp port 21 &\ncurl -s ftp://camille:Camille2024@127.0.0.1/\ntcpdump -r /tmp/ftp.pcap -A | grep -E "USER|PASS|230 "', [
    /FTP: USER camille$/m, /FTP: PASS Camille2024$/m, /FTP: 230 Login successful\.$/m, /^-rw-r--r-- +1 1000 +1001 +3771 .* \.bashrc$/m,
  ]),
  linux('ch20-ftp-etat', 'SRV-TILLEULS', 'systemctl status vsftpd', [
    /^ +Loaded: loaded \(\/lib\/systemd\/system\/vsftpd\.service; enabled; vendor preset: enabled\)$/m, /^ +Active: active \(running\)/m,
  ]),
  linux('ch20-ftp-arret', 'SRV-TILLEULS', 'nc -zv 127.0.0.1 21\nsystemctl disable --now vsftpd\nsystemctl is-active vsftpd\nsystemctl is-enabled vsftpd\nnc -zv 127.0.0.1 21', [
    /^Connection to 127\.0\.0\.1 21 port \[tcp\/ftp\] succeeded!$/m, /^Executing: \/lib\/systemd\/systemd-sysv-install disable vsftpd$/m, /^Removed \/etc\/systemd\/system\/multi-user\.target\.wants\/vsftpd\.service\.$/m,
    /^inactive\ndisabled$/m, /^nc: connect to 127\.0\.0\.1 port 21 \(tcp\) failed: Connection refused$/m,
  ]),
  linuxAs('julien', 'ch20-julien', 'SRV-TILLEULS', 'systemctl is-active fail2ban\nsystemctl stop fail2ban\nsystemctl disable ufw\nsystemctl is-active fail2ban', [
    /^Failed to stop fail2ban\.service: Interactive authentication required\.\nSee system logs and 'systemctl status fail2ban\.service' for details\.$/m,
    /^Synchronizing state of ufw\.service with SysV service script with \/lib\/systemd\/systemd-sysv-install\.$/m,
    /^Failed to reload daemon: Interactive authentication required\.\nupdate-rc\.d: error: Permission denied$/m, /^active$/m,
  ]),
  linux('ch20-ftp-masque', 'SRV-TILLEULS', 'systemctl mask vsftpd\nsystemctl start vsftpd\nsystemctl status vsftpd', [
    /^Created symlink \/etc\/systemd\/system\/vsftpd\.service → \/dev\/null\.$/m, /^Failed to start vsftpd\.service: Unit vsftpd\.service is masked\.$/m,
    /^ +Loaded: masked \(Reason: Unit vsftpd\.service is masked\.\)$/m,
  ]),
  linux('ch20-ftp-purge', 'SRV-TILLEULS', 'systemctl unmask vsftpd\napt purge -y vsftpd\nls /etc/vsftpd.conf\nsystemctl status vsftpd', [
    /^Removed \/etc\/systemd\/system\/vsftpd\.service\.$/m, /^Purging configuration files for vsftpd \(3\.0\.5-0ubuntu1\.1\) \.\.\.$/m,
    /^ls: cannot access '\/etc\/vsftpd\.conf': No such file or directory$/m, /^Unit vsftpd\.service could not be found\.$/m,
  ]),
  linux('ch20-endormis', 'SRV-TILLEULS', 'dpkg -l | grep -E "snmp|telnet"\nsystemctl is-enabled snmpd\nsystemctl is-active snmpd\napt purge -y snmpd snmptrapd', [
    /^ii {2}snmpd +5\.9\.1/m, /^ii {2}inetutils-telnet /m, /^disabled\ninactive$/m, /^ {2}snmpd\* snmptrapd\*$/m,
  ]),
  linux('ch20-etats', 'SRV-TILLEULS', 'systemctl list-unit-files apt-daily.service apt-daily.timer\nsystemctl cat apt-daily.timer', [
    /^apt-daily\.service static +- *$/m, /^apt-daily\.timer +enabled enabled *$/m, /^2 unit files listed\.$/m,
    /^# \/lib\/systemd\/system\/apt-daily\.timer$/m, /^OnCalendar=\*-\*-\* 6,18:00$/m, /^RandomizedDelaySec=12h$/m, /^WantedBy=timers\.target$/m,
  ]),
  linux('ch20-bilan', 'SRV-TILLEULS', 'systemctl list-units --type=service --state=running\nss -tlnp', [/^12 loaded units listed\.$/m, /0\.0\.0\.0:80 .*nginx/], {
    forbids: [/vsftpd/, /:21 /],
  }),
  linux('ch21-version', 'SRV-TILLEULS', 'ssh -V\nnc -w 2 127.0.0.1 22 </dev/null | head -n 1', [
    /^OpenSSH_8\.9p1 Ubuntu-3ubuntu0\.6, OpenSSL 3\.0\.2 15 Mar 2022$/m, /^SSH-2\.0-OpenSSH_8\.9p1 Ubuntu-3ubuntu0\.6\r?$/m,
  ]),
  linux('ch21-sources', 'SRV-TILLEULS', 'grep -v "^#" /etc/apt/sources.list | grep -v "^$"', [
    /^deb http:\/\/archive\.ubuntu\.com\/ubuntu jammy main restricted$/m, /^deb http:\/\/archive\.ubuntu\.com\/ubuntu jammy-updates main restricted$/m,
    /^deb http:\/\/security\.ubuntu\.com\/ubuntu jammy-security main restricted$/m,
  ]),
  linux('ch21-update', 'SRV-TILLEULS', 'apt update', [
    /^Hit:1 http:\/\/archive\.ubuntu\.com\/ubuntu jammy InRelease$/m, /^Hit:4 http:\/\/security\.ubuntu\.com\/ubuntu jammy-security InRelease$/m,
    /^\d+ packages can be upgraded\. Run 'apt list --upgradable' to see them\.$/m,
  ], { capture: { EN_RETARD: /^(\d+) packages can be upgraded/m } }),
  linux('ch21-liste', 'SRV-TILLEULS', 'apt list --upgradable 2>/dev/null | grep -E "^(openssh-server|sudo|chrony)/"', [
    /^chrony\/jammy-updates 4\.2-2ubuntu2\.1 amd64 \[upgradable from: 4\.2-2ubuntu2\]$/m,
    /^openssh-server\/jammy-updates,jammy-security 1:8\.9p1-3ubuntu0\.18 amd64 \[upgradable from: 1:8\.9p1-3ubuntu0\.6\]$/m,
    /^sudo\/jammy-updates,jammy-security 1\.9\.9-1ubuntu2\.8 amd64 \[upgradable from: 1\.9\.9-1ubuntu2\.4\]$/m,
  ]),
  linux('ch21-accueil', 'SRV-TILLEULS', 'cat /var/lib/update-notifier/updates-available', [
    /^\d+ updates can be applied immediately\.\n\d+ of these updates are standard security updates\.$/m,
  ]),
  linux('ch21-politique', 'SRV-TILLEULS', 'apt-cache policy openssh-server', [
    /^ {2}Installed: 1:8\.9p1-3ubuntu0\.6\n {2}Candidate: 1:8\.9p1-3ubuntu0\.18$/m, /^ \*\*\* 1:8\.9p1-3ubuntu0\.6 100\n {8}100 \/var\/lib\/dpkg\/status$/m,
    /^ {8}500 http:\/\/security\.ubuntu\.com\/ubuntu jammy-security\/main amd64 Packages$/m,
  ]),
  linux('ch21-comparer', 'SRV-TILLEULS', 'dpkg --compare-versions 1:8.9p1-3ubuntu0.18 gt 1:8.9p1-3ubuntu0.6 && echo "0.18 vient après 0.6"\ndpkg --compare-versions 2.0~rc1 lt 2.0 && echo "2.0~rc1 vient avant 2.0"\ndpkg --compare-versions 1:1.0 gt 9.9 && echo "l\'époque l\'emporte"', [
    /^0\.18 vient après 0\.6\n2\.0~rc1 vient avant 2\.0\nl'époque l'emporte$/m,
  ]),
  linux('ch21-simulation', 'SRV-TILLEULS', 'apt-get -s upgrade | grep -E "^(Inst|Conf) openssh-server"', [
    /^Inst openssh-server \[1:8\.9p1-3ubuntu0\.6\] \(1:8\.9p1-3ubuntu0\.18 Ubuntu:22\.04\/jammy-updates, Ubuntu:22\.04\/jammy-security \[amd64\]\)$/m,
    /^Conf openssh-server \(1:8\.9p1-3ubuntu0\.18 /m,
  ]),
  linux('ch21-automatique', 'SRV-TILLEULS', 'cat /etc/apt/apt.conf.d/20auto-upgrades\ngrep -v "^\\s*//" /etc/apt/apt.conf.d/50unattended-upgrades | grep -v "^\\s*$"', [
    /^APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";$/m, /^\t"\$\{distro_id\}:\$\{distro_codename\}-security";$/m,
    /^Unattended-Upgrade::Package-Blacklist \{\n\};$/m,
  ]),
  linux('ch21-minuteries', 'SRV-TILLEULS', 'systemctl list-timers apt-daily.timer apt-daily-upgrade.timer', [
    /^\w{3} \d{4}-\d\d-\d\d 06:\d\d:\d\d UTC .* left .* apt-daily-upgrade\.timer +apt-daily-upgrade\.service$/m, /^2 timers listed\.$/m,
  ]),
  linux('ch21-a-blanc', 'SRV-TILLEULS', 'unattended-upgrade --dry-run -v', [
    /^Allowed origins are: o=Ubuntu,a=jammy, o=Ubuntu,a=jammy-security, o=UbuntuESMApps,a=jammy-apps-security, o=UbuntuESM,a=jammy-infra-security$/m,
    /^Option --dry-run given, \*not\* performing real actions$/m, /^Packages that will be upgraded: .*\bopenssh-server\b.*\bsystemd systemd-sysv\b/m,
  ], { forbids: [/Packages that will be upgraded: .*\bchrony\b/] }),
  linux('ch21-liste-noire', 'SRV-TILLEULS', 'cat > /etc/apt/apt.conf.d/51clinique <<\'EOF\'\nUnattended-Upgrade::Package-Blacklist {\n    "systemd";\n};\nEOF\nunattended-upgrade --dry-run -v | grep -E "blacklist|will be upgraded"', [
    /^Initial blacklist: systemd$/m, /^Packages that will be upgraded: .*\bopenssh-server\b/m,
  ], { forbids: [/will be upgraded: .*\bsystemd\b/] }),
  linux('ch21-retenir', 'SRV-TILLEULS', 'apt-mark hold rsyslog\napt-mark showhold\napt-mark unhold rsyslog', [
    /^rsyslog set on hold\.\nrsyslog\nCanceled hold on rsyslog\.$/m,
  ]),
  linux('ch21-pour-de-bon', 'SRV-TILLEULS', 'unattended-upgrade\necho $?\ntail -n 3 /var/log/unattended-upgrades/unattended-upgrades.log\nssh -V', [
    /^0$/m, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d,\d{3} INFO All upgrades installed$/m, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d,\d{3} INFO Package systemd is blacklisted\.\n\d{4}-\d\d-\d\d \d\d:\d\d:\d\d,\d{3} INFO Package systemd-sysv is blacklisted\.$/m,
    /^OpenSSH_8\.9p1 Ubuntu-3ubuntu0\.18, OpenSSL 3\.0\.2 15 Mar 2022$/m,
  ]),
  linux('ch21-historique', 'SRV-TILLEULS', 'grep -c "^Commandline: /usr/bin/unattended-upgrade$" /var/log/apt/history.log\ngrep "^Upgrade: openssh-server" /var/log/apt/history.log', [
    /^\d+$/m, /^Upgrade: openssh-server:amd64 \(1:8\.9p1-3ubuntu0\.6, 1:8\.9p1-3ubuntu0\.18\)$/m,
  ], { capture: { AUTOMATIQUES: /^(\d+)$/m } }),
  linux('ch21-reste', 'SRV-TILLEULS', 'apt list --upgradable 2>/dev/null', [
    /^systemd\/jammy-updates,jammy-security 249\.11-0ubuntu3\.23 amd64 \[upgradable from: 249\.11-0ubuntu3\]$/m,
    /^tcpdump\/jammy-updates 4\.99\.1-3ubuntu0\.2 amd64 \[upgradable from: 4\.99\.1-3build2\]$/m,
  ], { forbids: [/openssh/] }),
  linux('ch21-a-la-main', 'SRV-TILLEULS', 'apt upgrade', [
    /^ {2}apparmor base-files chrony dmidecode dnsmasq e2fsprogs ethtool ifupdown$/m, /^\d+ upgraded, 0 newly installed, 0 to remove and 0 not upgraded\.$/m,
    /^Do you want to continue\? \[Y\/n\] Y$/m, /^Unpacking systemd \(249\.11-0ubuntu3\.23\) over \(249\.11-0ubuntu3\) \.\.\.$/m, /^Setting up tcpdump \(4\.99\.1-3ubuntu0\.2\) \.\.\.$/m,
  ], { typed: 'Y', capture: { A_LA_MAIN: /^(\d+) upgraded/m } }),
  linux('ch21-bilan', 'SRV-TILLEULS', 'apt list --upgradable\nsystemctl --version | head -n 1\nsystemctl is-active chrony nginx ssh', [
    /^Listing\.\.\. Done\nsystemd 249 \(249\.11-0ubuntu3\.23\)\nactive\nactive\nactive$/m,
  ]),
  linux('ch22-proc', 'SRV-TILLEULS', 'ls /proc/sys\ncat /proc/sys/net/ipv4/ip_forward\nsysctl net.ipv4.ip_forward', [
    /fs\S* {2}\S*kernel\S* {2}\S*net\S* {2}\S*vm/, /^0\nnet\.ipv4\.ip_forward = 0$/m,
  ]),
  linux('ch22-dmesg', 'SRV-TILLEULS', 'su camille -c "dmesg | head -n 3"\nsysctl kernel.dmesg_restrict', [
    /^dmesg: read kernel buffer failed: Operation not permitted$/m, /^kernel\.dmesg_restrict = 1$/m,
  ]),
  linux('ch22-ubuntu', 'SRV-TILLEULS', 'ls /etc/sysctl.d\ngrep -v "^#" /etc/sysctl.d/10-network-security.conf | grep -v "^$"\nsysctl kernel.kptr_restrict kernel.yama.ptrace_scope', [
    /10-kernel-hardening\.conf/, /10-network-security\.conf/, /^net\.ipv4\.conf\.all\.rp_filter=2$/m, /^kernel\.kptr_restrict = 1\nkernel\.yama\.ptrace_scope = 1$/m,
  ]),
  linux('ch22-redirections', 'SRV-TILLEULS', 'sysctl net.ipv4.conf.all.accept_redirects net.ipv4.conf.all.send_redirects\ngrep -E "^IPT_SYSCTL" /etc/default/ufw\ngrep "accept_redirects" /etc/ufw/sysctl.conf', [
    /^net\.ipv4\.conf\.all\.accept_redirects = 0\nnet\.ipv4\.conf\.all\.send_redirects = 1$/m, /^IPT_SYSCTL=\/etc\/ufw\/sysctl\.conf$/m,
    /^net\/ipv4\/conf\/all\/accept_redirects=0$/m,
  ]),
  linux('ch22-temporaire', 'SRV-TILLEULS', 'sysctl -w net.ipv4.conf.all.send_redirects=0\ncat /proc/sys/net/ipv4/conf/all/send_redirects', [
    /^net\.ipv4\.conf\.all\.send_redirects = 0\n0$/m,
  ]),
  linux('ch22-persistant', 'SRV-TILLEULS', 'cat > /etc/sysctl.d/60-clinique.conf <<\'EOF\'\n# Clinique des Tilleuls : ce serveur n\'est pas un routeur\nnet.ipv4.conf.all.send_redirects = 0\nnet.ipv4.conf.default.send_redirects = 0\n# et il note les paquets aux adresses impossibles\nnet.ipv4.conf.all.log_martians = 1\nnet.ipv4.conf.default.log_martians = 1\nEOF\nsysctl --system | grep -A 4 "60-clinique"', [
    /^\* Applying \/etc\/sysctl\.d\/60-clinique\.conf \.\.\.\nnet\.ipv4\.conf\.all\.send_redirects = 0\nnet\.ipv4\.conf\.default\.send_redirects = 0\nnet\.ipv4\.conf\.all\.log_martians = 1\nnet\.ipv4\.conf\.default\.log_martians = 1$/m,
  ]),
  linux('ch22-usurpe', 'SRV-SAUVEGARDE', 'hping3 -1 -c 1 -a 127.0.0.1 192.168.20.10', [
    /^1 packets transmitted, 0 packets received, 100% packet loss$/m,
  ]),
  linux('ch22-martien', 'SRV-TILLEULS', 'dmesg | grep -A 1 martian', [
    /^\[ *\d+\.\d+\] IPv4: martian source 192\.168\.20\.10 from 127\.0\.0\.1, on dev eth0\n\[ *\d+\.\d+\] ll header: 00000000: (?:[0-9a-f]{2} ){12}08 00$/m,
  ]),
  linux('ch22-piege-ufw', 'SRV-TILLEULS', 'ufw reload\nsysctl net.ipv4.conf.all.log_martians\ngrep log_martians /etc/ufw/sysctl.conf', [
    /^Firewall reloaded\nnet\.ipv4\.conf\.all\.log_martians = 0\nnet\/ipv4\/conf\/all\/log_martians=0\nnet\/ipv4\/conf\/default\/log_martians=0$/m,
  ]),
  linux('ch22-ufw-martiens', 'SRV-TILLEULS', 'sed -i "s/log_martians=0/log_martians=1/" /etc/ufw/sysctl.conf\nufw reload\nsysctl net.ipv4.conf.all.log_martians', [
    /^Firewall reloaded\nnet\.ipv4\.conf\.all\.log_martians = 1$/m,
  ]),
  linux('ch22-lien-dur', 'SRV-TILLEULS', 'su camille -c "ln /etc/shadow /tmp/ombre"\nsysctl fs.protected_hardlinks', [
    /^ln: failed to create hard link '\/tmp\/ombre' => '\/etc\/shadow': Operation not permitted$/m, /^fs\.protected_hardlinks = 1$/m,
  ]),
  linux('ch22-lien-symbolique', 'SRV-TILLEULS', 'su camille -c "ln -s /etc/shadow /tmp/journal"\nls -l /tmp/journal\necho test > /tmp/journal\nsysctl fs.protected_symlinks', [
    /^lrwxrwxrwx 1 camille camille 11 .+journal\S* -> \/etc\/shadow$/m, /^bash: \/tmp\/journal: Permission denied\nfs\.protected_symlinks = 1$/m,
  ]),
  linux('ch22-piege', 'SRV-TILLEULS', 'su camille -c "echo bonjour > /tmp/rapport"\nls -l /tmp/rapport\necho secret > /tmp/rapport\ncat /tmp/rapport\nsysctl fs.protected_regular', [
    /^-rw-rw---- 1 camille camille \d+ .* \/tmp\/rapport$/m, /^bash: \/tmp\/rapport: Permission denied\nbonjour$/m, /^fs\.protected_regular = 2$/m,
  ]),
  linux('ch22-aleatoire', 'SRV-TILLEULS', 'sysctl kernel.randomize_va_space\nbash -c "grep stack /proc/self/maps"\nbash -c "grep stack /proc/self/maps"\nsysctl -w kernel.randomize_va_space=0\nbash -c "grep stack /proc/self/maps"\nbash -c "grep stack /proc/self/maps"\nsysctl -w kernel.randomize_va_space=2', [
    /^kernel\.randomize_va_space = 2\n7ff[0-9a-f]{9}-7ff[0-9a-f]{9} rw-p 00000000 00:00 0 +\[stack\]\n7ff[0-9a-f]{9}-7ff[0-9a-f]{9} rw-p 00000000 00:00 0 +\[stack\]\nkernel\.randomize_va_space = 0\n(7ff[0-9a-f]{9}-7ffffffff000 rw-p 00000000 00:00 0 +\[stack\])\n\1\nkernel\.randomize_va_space = 2$/m,
  ]),
  linux('ch22-llmnr', 'SRV-TILLEULS', 'grep LLMNR /etc/systemd/resolved.conf\nss -ulnp | grep -c 5355\nresolvectl status | head -n 2', [
    /^#LLMNR=no\n0\nGlobal\n +Protocols: -LLMNR -mDNS -DNSOverTLS DNSSEC=no\/unsupported$/m,
  ]),
  linux('ch22-llmnr-ouvert', 'SRV-TILLEULS', 'sed -i "s/^#LLMNR=no/LLMNR=yes/" /etc/systemd/resolved.conf\nsystemctl restart systemd-resolved\nss -ulnp | grep 5355\nresolvectl status | head -n 2', [
    /^UNCONN +0 +0 +0\.0\.0\.0:5355 +0\.0\.0\.0:\* +users:\(\("systemd-resolve"/m, /^Global\n +Protocols: \+LLMNR -mDNS -DNSOverTLS DNSSEC=no\/unsupported$/m,
  ]),
  linux('ch22-llmnr-coupe', 'SRV-TILLEULS', 'sed -i "s/^LLMNR=yes/#LLMNR=no/" /etc/systemd/resolved.conf\nsystemctl restart systemd-resolved\nss -ulnp | grep -c 5355\nresolvectl status | head -n 2', [
    /^0\nGlobal\n +Protocols: -LLMNR -mDNS -DNSOverTLS DNSSEC=no\/unsupported$/m,
  ]),
  linux('ch22-bilan', 'SRV-TILLEULS', 'sysctl net.ipv4.ip_forward net.ipv4.conf.all.accept_redirects net.ipv4.conf.all.send_redirects net.ipv4.conf.all.rp_filter net.ipv4.tcp_syncookies kernel.dmesg_restrict kernel.randomize_va_space fs.protected_hardlinks fs.protected_symlinks fs.protected_regular net.ipv4.conf.all.log_martians\nss -ulnp', [
    /^net\.ipv4\.ip_forward = 0\nnet\.ipv4\.conf\.all\.accept_redirects = 0\nnet\.ipv4\.conf\.all\.send_redirects = 0\nnet\.ipv4\.conf\.all\.rp_filter = 2\nnet\.ipv4\.tcp_syncookies = 1\nkernel\.dmesg_restrict = 1\nkernel\.randomize_va_space = 2\nfs\.protected_hardlinks = 1\nfs\.protected_symlinks = 1\nfs\.protected_regular = 2\nnet\.ipv4\.conf\.all\.log_martians = 1$/m,
    /127\.0\.0\.53%lo:53 /,
  ], { forbids: [/:5355 /] }),
  linux('ch23-montages', 'SRV-TILLEULS', "findmnt -t ext4,tmpfs\ndf -h -x tmpfs", [/^├─\/boot +\/dev\/sda2 +ext4 +rw,relatime$/m, /^\/dev\/sda1 +48G /m], { forbids: [/^.*\/tmp /m] }),
  linux('ch23-fstab', 'SRV-TILLEULS', "grep -v '^#' /etc/fstab", [/^UUID=\S+ \/ ext4 relatime,errors=remount-ro 0 1$/m]),
  linux('ch23-tmp-avant', 'SRV-TILLEULS', "printf '#!/bin/sh\\necho Le programme tourne en tant que $(whoami)\\n' > /tmp/outil.sh\nchmod +x /tmp/outil.sh\nls -l /tmp/outil.sh\n/tmp/outil.sh", [/^Le programme tourne en tant que root$/m]),
  linux('ch23-tmp-fstab', 'SRV-TILLEULS', "echo 'tmpfs /tmp tmpfs defaults,noexec,nosuid,nodev,size=512M 0 0' >> /etc/fstab\nmount /tmp\nfindmnt /tmp\nls -A /tmp", [/^\/tmp +tmpfs +tmpfs +rw,nosuid,nodev,noexec,relatime,size=524288k,inode64$/m], { forbids: [/^outil\.sh$/m] }),
  linux('ch23-tmp-apres', 'SRV-TILLEULS', "printf '#!/bin/sh\\necho Le programme tourne en tant que $(whoami)\\n' > /tmp/outil.sh\nchmod +x /tmp/outil.sh\n/tmp/outil.sh\necho \"code de retour : $?\"\nsh /tmp/outil.sh", [/^bash: \/tmp\/outil\.sh: Permission denied\ncode de retour : 126\nLe programme tourne en tant que root$/m]),
  linux('ch23-remount', 'SRV-TILLEULS', "df -h /tmp\nmount -o remount,noexec /var/tmp; echo \"code de retour : $?\"", [/^tmpfs +512M +4\.0K +512M +1% \/tmp$/m, /^mount: \/var\/tmp: mount point not mounted or bad option\.\ncode de retour : 32$/m]),
  linux('ch23-suid', 'SRV-TILLEULS', "find / -xdev -perm -4000 -type f 2>/dev/null\nls -l /usr/bin/passwd", [/^\/usr\/bin\/sudo\n\/usr\/bin\/mount\n\/usr\/bin\/umount\n\/usr\/bin\/chfn\n\/usr\/bin\/chsh\n\/usr\/bin\/gpasswd\n\/usr\/bin\/newgrp\n\/usr\/bin\/su\n\/usr\/bin\/passwd$/m, /^-rwsr-xr-x 1 root root +\d+ .+passwd/m]),
  linux('ch23-sgid', 'SRV-TILLEULS', "find / -xdev -perm -2000 -type f 2>/dev/null -exec ls -l {} \\;", [/^-rwxr-sr-x 1 root shadow +\d+ .+chage/m, /^-rwxr-sr-x 1 root crontab +\d+ .+\/usr\/bin\/crontab$/m]),
  linux('ch23-capacites', 'SRV-TILLEULS', "getcap -r / 2>/dev/null", [/^\/usr\/bin\/mtr-packet cap_net_raw=ep$/m, /^\/usr\/bin\/ping cap_net_raw=ep$/m]),
  linux('ch23-porte', 'SRV-TILLEULS', "cp /usr/bin/bash /var/tmp/.cache-x\nchmod 4755 /var/tmp/.cache-x\nfind / -xdev -perm -4000 -type f -newer /usr/bin/passwd 2>/dev/null\nrm /var/tmp/.cache-x", [/^\/var\/tmp\/\.cache-x$/m]),
  linux('ch23-ecrivable', 'SRV-TILLEULS', "printf '#!/bin/sh\\ntar czf /srv/sauvegarde.tgz /srv/dossiers\\n' > /usr/local/bin/sauvegarde.sh\nchmod 777 /usr/local/bin/sauvegarde.sh\nfind / -xdev -type f -perm -0002 2>/dev/null\nchmod 755 /usr/local/bin/sauvegarde.sh\nfind / -xdev \\( -nouser -o -nogroup \\) 2>/dev/null | head", [/^\/usr\/local\/bin\/sauvegarde\.sh$/m]),
  linux('ch23-proprietaire', 'SRV-TILLEULS', "dpkg -S /usr/bin/passwd\ndpkg -S /usr/local/bin/sauvegarde.sh", [/^passwd: \/usr\/bin\/passwd\ndpkg-query: no path found matching pattern \/usr\/local\/bin\/sauvegarde\.sh$/m]),
  linux('ch23-verifier', 'SRV-TILLEULS', "echo '# une porte derobee' >> /usr/bin/id\ndpkg -V", [/^\?\?5\?{6} {3}\/usr\/bin\/id$/m, /^\?\?5\?{6} c \/etc\/\S+$/m]),
  linux('ch23-remettre', 'SRV-TILLEULS', "apt install --reinstall coreutils\ndpkg -V coreutils\necho \"code de retour : $?\"", [/1 reinstalled/, /^code de retour : 0$/m], { forbids: [/^\?\?5/m] }),
  linux('ch23-immuable', 'SRV-TILLEULS', "chattr +i /etc/passwd\nlsattr /etc/passwd\nuseradd intrus\necho 'intrus:x:0:0::/root:/bin/bash' >> /etc/passwd\nrm -f /etc/passwd\nchattr -i /etc/passwd\nlsattr /etc/passwd", [/^----i---------e------- \/etc\/passwd\nuseradd: cannot open \/etc\/passwd\nbash: \/etc\/passwd: Operation not permitted\nrm: cannot remove '\/etc\/passwd': Operation not permitted\n--------------e------- \/etc\/passwd$/m]),
  linux('ch23-ajout', 'SRV-TILLEULS', "touch /srv/dossiers/acces.log\nchattr +a /srv/dossiers/acces.log\necho \"$(date +%F) camille a ouvert le dossier 42\" >> /srv/dossiers/acces.log\necho efface > /srv/dossiers/acces.log\nrm -f /srv/dossiers/acces.log\ncat /srv/dossiers/acces.log\nlsattr /srv/dossiers/acces.log", [/^bash: \/srv\/dossiers\/acces\.log: Operation not permitted\nrm: cannot remove '\/srv\/dossiers\/acces\.log': Operation not permitted\n\d{4}-\d\d-\d\d camille a ouvert le dossier 42\n-----a--------e------- \/srv\/dossiers\/acces\.log$/m]),
  linux('ch23-bilan', 'SRV-TILLEULS', "findmnt -n -o OPTIONS /tmp\nfind / -xdev -type f -perm -0002 2>/dev/null | wc -l\nlsattr /srv/dossiers/acces.log\ngrep tmpfs /etc/fstab", [
    /^rw,nosuid,nodev,noexec,relatime,size=524288k,inode64\n0\n-----a--------e------- \/srv\/dossiers\/acces\.log\ntmpfs \/tmp tmpfs defaults,noexec,nosuid,nodev,size=512M 0 0$/m,
  ]),
];
