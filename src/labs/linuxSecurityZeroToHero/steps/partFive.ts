import type { TutorialStep } from '@/labs/tutorial/engine';
import { linux } from './builders';

export const PART_FIVE_STEPS: readonly TutorialStep[] = [
  linux('ch20-en-marche', 'SRV-TILLEULS', 'systemctl list-units --type=service --state=running', [
    /^  vsftpd\.service +loaded active running vsftpd FTP server$/m, /^  fail2ban\.service +loaded active running Fail2Ban Service$/m, /^13 loaded units listed\.$/m,
  ], { forbids: [/Pass --all/] }),
  linux('ch20-a-l-ecoute', 'SRV-TILLEULS', 'ss -tlnp', [
    /^LISTEN +0 +32 +0\.0\.0\.0:21 +0\.0\.0\.0:\* +users:\(\("vsftpd",pid=\d+,fd=\d+\)\)/m,
    /^LISTEN +0 +511 +0\.0\.0\.0:80 +0\.0\.0\.0:\* +users:\(\("nginx",/m, /127\.0\.0\.53%lo:53 .*systemd-resolve/,
  ]),
  linux('ch20-capture', 'SRV-TILLEULS', 'tcpdump -i lo -c 30 -w /tmp/ftp.pcap tcp port 21 &\ncurl -s ftp://camille:Camille2024@127.0.0.1/\ntcpdump -r /tmp/ftp.pcap -A | grep -E "USER|PASS|230"', [
    /FTP: USER camille$/m, /FTP: PASS Camille2024$/m, /FTP: 230 Login successful\.$/m, /^-rw-r--r-- +1 1000 +1001 +3771 .* \.bashrc$/m,
  ]),
  linux('ch20-ftp-etat', 'SRV-TILLEULS', 'systemctl status vsftpd', [
    /^ +Loaded: loaded \(\/lib\/systemd\/system\/vsftpd\.service; enabled; vendor preset: enabled\)$/m, /^ +Active: (?:\x1b\[[0-9;]*m)?active \(running\)/m,
  ]),
  linux('ch20-ftp-arret', 'SRV-TILLEULS', 'nc -zv 127.0.0.1 21\nsystemctl disable --now vsftpd\nsystemctl is-active vsftpd\nsystemctl is-enabled vsftpd\nnc -zv 127.0.0.1 21', [
    /^Connection to 127\.0\.0\.1 21 port \[tcp\/ftp\] succeeded!$/m, /^Removed \/etc\/systemd\/system\/multi-user\.target\.wants\/vsftpd\.service\.$/m,
    /^inactive\ndisabled$/m, /^nc: connect to 127\.0\.0\.1 port 21 \(tcp\) failed: Connection refused$/m,
  ]),
  linux('ch20-ftp-masque', 'SRV-TILLEULS', 'systemctl mask vsftpd\nsystemctl start vsftpd\nsystemctl status vsftpd', [
    /^Created symlink \/etc\/systemd\/system\/vsftpd\.service → \/dev\/null\.$/m, /^Failed to start vsftpd\.service: Unit vsftpd\.service is masked\.$/m,
    /^ +Loaded: masked \(Reason: Unit vsftpd\.service is masked\.\)$/m,
  ]),
  linux('ch20-ftp-purge', 'SRV-TILLEULS', 'systemctl unmask vsftpd\napt purge -y vsftpd\nls /etc/vsftpd.conf\nsystemctl status vsftpd', [
    /^Removed \/etc\/systemd\/system\/vsftpd\.service\.$/m, /^Purging configuration files for vsftpd \(3\.0\.5-0ubuntu1\) \.\.\.$/m,
    /^ls: cannot access '\/etc\/vsftpd\.conf': No such file or directory$/m, /^Unit vsftpd\.service could not be found\.$/m,
  ]),
  linux('ch20-endormis', 'SRV-TILLEULS', 'dpkg -l | grep -E "snmp|telnet"\nsystemctl is-enabled snmpd\nsystemctl is-active snmpd\napt purge -y snmpd snmptrapd', [
    /^ii  snmpd +5\.9\.1/m, /^ii  inetutils-telnet /m, /^disabled\ninactive$/m, /^  snmpd\* snmptrapd\*$/m,
  ]),
  linux('ch20-etats', 'SRV-TILLEULS', 'systemctl list-unit-files apt-daily.service apt-daily.timer\nsystemctl cat apt-daily.timer', [
    /^apt-daily\.service static +-$/m, /^apt-daily\.timer +enabled enabled$/m, /^2 unit files listed\.$/m,
    /^# \/lib\/systemd\/system\/apt-daily\.timer$/m, /^OnCalendar=\*-\*-\* 6,18:00$/m, /^RandomizedDelaySec=12h$/m, /^WantedBy=timers\.target$/m,
  ]),
  linux('ch20-bilan', 'SRV-TILLEULS', 'systemctl list-units --type=service --state=running\nss -tlnp', [/^12 loaded units listed\.$/m, /0\.0\.0\.0:80 .*nginx/], {
    forbids: [/vsftpd/, /:21 /],
  }),
];
