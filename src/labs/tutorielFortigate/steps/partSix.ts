import type { TutorialStep } from '@/labs/tutorial/engine';
import { fortios, host } from './builders';

const ACCEPTED = /^(?![\s\S]*(?:error|Unknown action|Command fail|Parsing error|parse error|not found))[\s\S]*$/i;

export const LOGS_STEPS: readonly TutorialStep[] = [
  fortios('ch20-disque', 'get log disk setting | grep status\nconfig log disk setting\nset maximum-log-age 365\nend\nshow log disk setting', [/status\s+: enable/, /set maximum-log-age 365/], { advanceMs: 60_000 }),
  host('ch20-collecteur', 'PC-ADMIN', [
    "sudo sed -i 's/^#module(load=\"imudp\")/module(load=\"imudp\")/' /etc/rsyslog.conf",
    "sudo sed -i 's/^#input(type=\"imudp\" port=\"514\")/input(type=\"imudp\" port=\"514\")/' /etc/rsyslog.conf",
    'sudo systemctl restart rsyslog',
    'sudo systemctl is-active rsyslog',
  ].join('\n'), [/^active$/m]),
  fortios('ch20-syslog', [
    'config log syslogd setting', 'set status enable', 'set server "192.168.10.10"', 'set facility local7', 'set format default', 'end',
    'config log syslogd filter', 'set severity information', 'set forward-traffic enable', 'end',
    'show log syslogd setting',
  ].join('\n'), [/set server "192\.168\.10\.10"/]),
  host('ch20-trafic', 'PC-ADMIN', 'curl -s -m 5 http://198.51.100.10/', [/Bienvenue/]),
  host('ch20-reception', 'PC-ADMIN', 'sudo grep -a "type=\\"traffic\\"" /var/log/syslog | tail -n 1', [/devname="FGT-01"/, /policyid=1/], { advanceMs: 15_000 }),
  fortios('ch20-refus-actif', 'config log setting\nset fwpolicy-implicit-log enable\nend\nshow log setting', [/set fwpolicy-implicit-log enable/]),
  host('ch20-refus-essai', 'SRV-WEB', 'curl -s --connect-timeout 3 http://192.168.10.10/; echo "code=$?"', [/code=28/]),
  fortios('ch20-refus-vu', 'execute log filter reset\nexecute log filter category 0\nexecute log filter field policyid 0\nexecute log filter field srcip 192.168.20.10\nexecute log display', [/srcip=192\.168\.20\.10 .*dstip=192\.168\.10\.10 .*action="deny" policyid=0/], { head: 7, tail: 1 }),
  fortios('ch20-evenement', 'config system global\nset admintimeout 10\nend\nexecute log filter reset\nexecute log filter category 1\nexecute log display', [/cfgattr="admintimeout"/, /user="admin"/], { head: 3, tail: 2 }),
];

const ARM = (filter: string): string => [
  'diagnose debug reset', 'diagnose debug flow filter clear', filter, 'diagnose debug flow show function-name disable', 'diagnose debug flow trace start 20', 'diagnose debug enable',
].join('\n');

export const TROUBLESHOOTING_STEPS: readonly TutorialStep[] = [
  fortios('tp5-p1-casse', 'config firewall policy\nedit 3\nset status disable\nnext\nend', [ACCEPTED], { advanceMs: 60_000 }),
  fortios('tp5-p1-armer', ARM('diagnose debug flow filter daddr 203.0.113.2'), [ACCEPTED]),
  host('tp5-p1-symptome', 'INTERNET', 'curl -sS -m 5 http://203.0.113.2/; echo "[code=$?]"', [/^\[code=28\]$/m]),
  host('tp5-p1-rejouer', 'INTERNET', 'curl -sS -m 5 http://203.0.113.2/; echo "[code=$?]"', [/^\[code=28\]$/m]),
  fortios('tp5-p1-trace', 'diagnose debug enable', [/Denied by forward policy check \(policy 0\)/], { head: 4, tail: 1 }),
  fortios('tp5-p1-lecture', 'show firewall policy 3', [/set status disable/]),
  fortios('tp5-p1-reparation', 'config firewall policy\nedit 3\nset status enable\nnext\nend\ndiagnose debug reset', [ACCEPTED]),
  host('tp5-p1-verif', 'INTERNET', 'curl -sS -m 5 http://203.0.113.2/', [/prise de rendez-vous/]),

  fortios('tp5-p2-casse', 'config firewall policy\nedit 1\nset dstintf "port3"\nnext\nend', [ACCEPTED]),
  fortios('tp5-p2-armer', ARM('diagnose debug flow filter saddr 192.168.10.10'), [ACCEPTED]),
  host('tp5-p2-symptome', 'PC-ADMIN', 'curl -sS -m 5 http://198.51.100.10/; echo "[code=$?]"', [/^\[code=28\]$/m]),
  fortios('tp5-p2-trace', 'diagnose debug enable', [/via wan1/, /Denied by forward policy check \(policy 0\)/], { head: 4, tail: 1 }),
  fortios('tp5-p2-reparation', 'config firewall policy\nedit 1\nset dstintf "wan1"\nnext\nend\ndiagnose debug reset', [ACCEPTED]),
  host('tp5-p2-verif', 'PC-ADMIN', 'curl -sS -m 5 http://198.51.100.10/', [/Bienvenue/]),

  fortios('tp5-p3-casse', 'config firewall vip\nedit "VIP-WEB"\nset mappedip "192.168.20.99"\nnext\nend', [ACCEPTED]),
  host('tp5-p3-symptome', 'INTERNET', 'curl -sS -m 5 http://203.0.113.2/; echo "[code=$?]"', [/^\[code=28\]$/m]),
  fortios('tp5-p3-session', 'diagnose sys session filter clear\ndiagnose sys session filter src 198.51.100.10\ndiagnose sys session list\ndiagnose sys session filter clear', [/act=dnat 198\.51\.100\.10:\d+->203\.0\.113\.2:80\(192\.168\.20\.99:80\)/], { head: 12, tail: 6 }),
  fortios('tp5-p3-reparation', 'config firewall vip\nedit "VIP-WEB"\nset mappedip "192.168.20.10"\nnext\nend\ndiagnose sys session clear', [ACCEPTED]),
  host('tp5-p3-verif', 'INTERNET', 'curl -sS -m 5 http://203.0.113.2/', [/prise de rendez-vous/]),
];

export const HARDENING_STEPS: readonly TutorialStep[] = [
  fortios('ch22-audit-acces', 'show system interface wan1\nshow system interface port1', [/set allowaccess ping$/m, /set allowaccess ping https ssh/], { advanceMs: 60_000 }),
  fortios('ch22-mots-de-passe', [
    'config system password-policy', 'set status enable', 'set apply-to admin-password', 'set minimum-length 12',
    'set min-lower-case-letter 1', 'set min-upper-case-letter 1', 'set min-non-alphanumeric 1', 'set min-number 1', 'end',
    'show system password-policy',
  ].join('\n'), [/set minimum-length 12/]),
  fortios('ch22-mot-de-passe-faible', 'config system admin\nedit "stagiaire"\nset password "1234"\nabort', [/./]),
  fortios('ch22-profil', [
    'config system accprofile', 'edit "lecture-seule"', 'set secfabgrp read', 'set ftviewgrp read', 'set authgrp read', 'set sysgrp read', 'set netgrp read', 'set loggrp read',
    'set fwgrp read', 'set vpngrp read', 'set utmgrp read', 'set wifi read', 'next', 'end',
    'config system admin', 'edit "auditeur"', 'set accprofile "lecture-seule"', 'set password "AuditeurBrumevent#2026"', 'set trusthost1 192.168.10.10 255.255.255.255', 'next', 'end',
    'show system admin auditeur',
  ].join('\n'), [/set accprofile "lecture-seule"/, /set trusthost1 192\.168\.10\.10 255\.255\.255\.255/]),
  fortios('ch22-verrouillage', 'config system global\nset admin-lockout-threshold 3\nset admin-lockout-duration 300\nset admin-sport 8443\nset admin-ssh-port 2222\nend\nshow full-configuration system global', [/set admin-lockout-threshold 3/, /set admin-sport 8443/], { head: 1, tail: 0, shows: [/set admin-lockout-/, /set admin-sport /, /set admin-ssh-port /] }),
  fortios('ch22-banniere', [
    'config system global', 'set pre-login-banner enable', 'end',
    'config system replacemsg admin "pre_admin-disclaimer-text"', 'set buffer "ACCES RESERVE AUX PERSONNES AUTORISEES. TOUTE ACTION EST JOURNALISEE."', 'next', 'end',
  ].join('\n'), [ACCEPTED]),
  fortios('ch22-sauvegarde', 'execute backup config tftp brumevent-durci.conf 192.168.10.10 MotDePasseSauvegarde2026', [ACCEPTED]),
  host('ch22-fichier', 'PC-ADMIN', 'ls -l /srv/tftp\nhead -c 120 /srv/tftp/brumevent-durci.conf; echo', [/tftp\s+tftp\s+\d+ .* brumevent-durci\.conf/], { forbids: [/config system interface/, /CleDeLaCaisse/] }),
];

export const AUDIT_STEPS: readonly TutorialStep[] = [
  fortios('ch23-version', 'get system status', [/^Version: FortiGate-VM64-KVM v7\.6/m, /^Virus-DB: 1\.00000/m], { head: 6, tail: 0, advanceMs: 60_000 }),
  fortios('ch23-comptes', 'show system admin', [/edit "admin"/, /edit "auditeur"/]),
  fortios('ch23-politiques-larges', 'show firewall policy | grep service', [/set service "ALL"/]),
  fortios('ch23-utm', 'show firewall policy | grep -f utm-status', [ACCEPTED]),
  fortios('ch23-ntp', 'diagnose sys ntp status', [/synchronized: no/]),
  host('ch23-vpn-trafic', 'PC-ADMIN', 'ping -c 2 -W 1 10.50.0.10', [/received, 0% packet loss/]),
  fortios('ch23-vpn', 'get vpn ipsec tunnel summary', [/VPN-Valmont.*selectors\(total,up\): 1\/1/]),
];

const AUDITOR_SSH = 'sshpass -e ssh -p 2222 -o StrictHostKeyChecking=accept-new auditeur@192.168.10.1';

export const AUDIT_FILE_STEPS: readonly TutorialStep[] = [
  host('ch36-lecture-seule', 'PC-ADMIN', `export SSHPASS='AuditeurBrumevent#2026'\n${AUDITOR_SSH} "get system status" | grep ^Version\n${AUDITOR_SSH} "config system global"`, [/Version: FortiGate-VM64-KVM/]),
  host('ch36-collecte', 'PC-ADMIN', `mkdir -p /root/audit/preuves
cd /root/audit/preuves
cat > ../collecte.sh <<'FIN'
while read -r numero commande; do
  fichier="$numero-$(echo "$commande" | tr ' ' '-').txt"
  echo "# $(date '+%F %T') - $commande" > "$fichier"
  ${AUDITOR_SSH} "$commande" < /dev/null >> "$fichier"
done <<'LISTE'
01 get system status
02 show system admin
03 show system interface
04 show system password-policy
05 show firewall policy
07 diagnose sys ntp status
08 show log syslogd setting
09 show vpn ipsec phase1-interface
LISTE
FIN
bash ../collecte.sh
ls`, [/01-get-system-status\.txt/, /09-show-vpn-ipsec-phase1-interface\.txt/]),
  host('ch36-apercu', 'PC-ADMIN', 'cd /root/audit/preuves\nhead -n 4 05-show-firewall-policy.txt\ngrep -c "set name" 05-show-firewall-policy.txt', [/# \d{4}-\d\d-\d\d .* - show firewall policy/, /^[1-9]\d*$/m]),
  host('ch36-empreintes', 'PC-ADMIN', 'cd /root/audit\nsha256sum preuves/*.txt > empreintes.sha256\nhead -n 2 empreintes.sha256\nsha256sum -c empreintes.sha256', [/05-show-firewall-policy\.txt: OK/]),
  host('ch36-alteration', 'PC-ADMIN', 'cd /root/audit\ncp preuves/05-show-firewall-policy.txt /tmp/original.txt\nsed -i \'s/"ALL"/"HTTPS"/\' preuves/05-show-firewall-policy.txt\nsha256sum -c empreintes.sha256 | grep -v ": OK"\ncp /tmp/original.txt preuves/05-show-firewall-policy.txt\nsha256sum -c --quiet empreintes.sha256 && echo "dossier intact"', [/05-show-firewall-policy\.txt: FAILED/, /^dossier intact$/m]),
  host('ch36-constat', 'PC-ADMIN', 'cd /root/audit/preuves\nawk \'/^    edit/ {p=$2} /set service "ALL"/ {print "politique " p ": tous les services"}\' 05-show-firewall-policy.txt', [/politique 1: tous les services/]),
];
