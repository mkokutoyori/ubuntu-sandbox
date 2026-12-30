import type { TutorialStep } from '@/labs/tutorial/engine';
import { ios, linux, linuxAs, powershell } from './builders';

const KEY_PHRASE = 'Le chat de Moka dort au soleil';
const CAMILLE_PASSWORD = 'Camille2024';
const JULIEN_PASSWORD = 'Velo-Orange-Mardi-Parapluie';
const ROUTER_PASSWORD = 'Tilleuls-Routeur-2024';

const RECEPTION = `cat > /etc/rsyslog.d/10-reception.conf <<'FIN'
module(load="imtcp")
module(load="imudp")

template(name="ParMachine" type="string"
         string="/var/log/distant/%HOSTNAME%/%PROGRAMNAME%.log")

ruleset(name="machines") {
    action(type="omfile" dynaFile="ParMachine")
}
ruleset(name="routeur") {
    action(type="omfile" file="/var/log/distant/routeur.log")
}

input(type="imtcp" port="514" ruleset="machines")
input(type="imudp" port="514" ruleset="routeur")
FIN
rsyslogd -N1
systemctl restart rsyslog
ufw allow proto tcp from 192.168.20.10 to any port 514 comment 'journaux de SRV-TILLEULS'
ufw allow proto udp from 192.168.20.1 to any port 514 comment 'journaux de R-TILLEULS'
ss -tulnp | grep 514`;

const MORNING_REPORT = `cat > /usr/local/sbin/rapport-securite <<'FIN'
#!/bin/bash
echo "Rapport de $(hostname), le $(date '+%d/%m/%Y a %H:%M')"
echo "--- Connexions SSH acceptees"
grep 'Accepted' /var/log/auth.log | awk '{print $9, "depuis", $11}' | sort | uniq -c
echo "--- Comptes inconnus essayes en SSH, par adresse"
grep -oE 'Invalid user .* from [0-9.]+' /var/log/auth.log | awk '{print $NF}' | sort | uniq -c | sort -rn
echo "--- sudo refuses"
grep 'command not allowed' /var/log/auth.log | awk '{print $6}' | sort | uniq -c
echo "--- Pages introuvables, par adresse"
awk '$9 == 404 {print $1}' /var/log/nginx/access.log | sort | uniq -c | sort -rn | head -n 5
FIN
chmod 750 /usr/local/sbin/rapport-securite
rapport-securite
echo '0 7 * * * root /usr/local/sbin/rapport-securite > /root/rapport.txt' > /etc/cron.d/rapport-securite`;

const journalSteps: readonly TutorialStep[] = [
  linux('ch26-robot', 'PC-PIRATE', 'for page in admin wp-login.php phpmyadmin/ .env backup.zip .git/config; do curl -sk -A "Scanner/1.0" -o /dev/null -w "%{http_code} /$page\\n" https://192.168.20.10/$page; done\nnc -zv -w 2 192.168.20.10 22', [
    /^404 \/admin\n404 \/wp-login\.php\n404 \/phpmyadmin\/\n404 \/\.env\n404 \/backup\.zip\n404 \/\.git\/config$/m, /^nc: connect to 192\.168\.20\.10 port 22 \(tcp\) failed: No route to host$/m,
  ], { advanceMs: 45_000 }),
  powershell('ch26-accueil', 'PC-ACCUEIL', 'foreach ($nom in "admin", "directeur") { ssh -o BatchMode=yes -o StrictHostKeyChecking=no "$nom@srv-tilleuls" }', [
    /^admin@srv-tilleuls: Permission denied \(publickey\)\.$/m, /^directeur@srv-tilleuls: Permission denied \(publickey\)\.$/m,
  ], { advanceMs: 5_000 }),
  linuxAs('julien', 'ch26-julien', 'SRV-TILLEULS', `sudo cat /etc/shadow`, [/^Sorry, user julien is not allowed to execute '\/usr\/bin\/cat \/etc\/shadow' as root on srv-tilleuls\.$/m], { advanceMs: 8_000, typed: JULIEN_PASSWORD }),
  linuxAs('user', 'ch26-camille', 'PC-ADMIN', "ssh -t camille@srv-tilleuls 'sudo systemctl status nginx | head -n 3'", [
    /^\[sudo\] password for camille: $/m, /^ +Active: active \(running\)/m,
  ], { typed: `${KEY_PHRASE}\n${CAMILLE_PASSWORD}`, advanceMs: 20_000 }),
  linux('ch26-dossier', 'SRV-TILLEULS', 'ls -l /var/log | grep -E "auth.log|kern.log|syslog|ufw.log|btmp|wtmp|nginx"', [/^-rw-r----- +1 syslog +adm +.* auth\.log$/m, /btmp$/m, /wtmp$/m], { advanceMs: 5_000 }),
  linux('ch26-auth', 'SRV-TILLEULS', 'tail -n 20 /var/log/auth.log', [
    /sshd\[\d+\]: Invalid user admin from 192\.168\.10\.20 port \d+$/m, /sshd\[\d+\]: Accepted publickey for camille from 192\.168\.10\.10/m, /sudo: +camille : TTY=(?:tty1|pts\/\d+) ; PWD=\/home\/camille ; USER=root ; COMMAND=\/usr\/bin\/systemctl status nginx$/m,
  ]),
  linux('ch26-entrees', 'SRV-TILLEULS', 'last -n 3\ngrep Accepted /var/log/auth.log | tail -n 3', [/^camille +pts\/\d+ +192\.168\.10\.10 /m, /Accepted publickey for camille/]),
  linux('ch26-refus', 'SRV-TILLEULS', "lastb\ngrep 'Invalid user' /var/log/auth.log\nfail2ban-client status sshd", [
    /^directeu ssh:notty +192\.168\.10\.20 /m, /^admin +ssh:notty +192\.168\.10\.20 /m, /Currently banned:\t0$/m,
  ]),
  linux('ch26-compter', 'SRV-TILLEULS', "grep -oE 'Invalid user .* from [0-9.]+' /var/log/auth.log | awk '{print $5}' | sort | uniq -c | sort -rn", [/^ +2 192\.168\.10\.20$/m]),
  linux('ch26-sudo', 'SRV-TILLEULS', "grep 'sudo:.*COMMAND=' /var/log/auth.log | tail -n 2", [
    /sudo: +julien : command not allowed ; TTY=(?:tty1|pts\/\d+) ; PWD=\/home\/julien ; USER=root ; COMMAND=\/usr\/bin\/cat \/etc\/shadow$/m, /sudo: +camille : TTY=(?:tty1|pts\/\d+)/m,
  ]),
  linux('ch26-site', 'SRV-TILLEULS', "tail -n 3 /var/log/nginx/access.log\nawk '$9 == 404 {print $1}' /var/log/nginx/access.log | sort | uniq -c | sort -rn\nawk -F'\"' '{print $6}' /var/log/nginx/access.log | sort | uniq -c | sort -rn", [
    /^203\.0\.113\.66 - - \[.*\] "GET \/\.git\/config HTTP\/1\.1" 404 153 "-" "Scanner\/1\.0"$/m, /^ +6 203\.0\.113\.66$/m, /^ +6 Scanner\/1\.0$/m,
  ]),
  linux('ch26-journalctl', 'SRV-TILLEULS', 'journalctl -u ssh -n 3 --no-pager\njournalctl -p err --since today --no-pager\njournalctl _COMM=sudo -n 3 --no-pager\njournalctl -g "Invalid user" --no-pager', [
    /sudo\[\d+\]: +camille : TTY=(?:tty1|pts\/\d+)/m, /Invalid user directeur from 192\.168\.10\.20/,
  ]),
  linux('ch26-rapport', 'SRV-TILLEULS', MORNING_REPORT, [/^Rapport de srv-tilleuls, le /m, /^ +2 192\.168\.10\.20$/m, /^ +\d+ julien$/m, /^ +6 203\.0\.113\.66$/m]),
  linux('ch26-effacer', 'SRV-TILLEULS', "sed -i '/julien/d' /var/log/auth.log\ngrep -c julien /var/log/auth.log", [/^0$/m]),
  linux('ch26-recevoir', 'SRV-SAUVEGARDE', RECEPTION, [/^rsyslogd: End of config validation run\. Bye\.$/m, /^tcp +LISTEN .*0\.0\.0\.0:514 .*rsyslogd/m, /^udp +UNCONN .*0\.0\.0\.0:514 .*rsyslogd/m]),
  linux('ch26-envoyer', 'SRV-TILLEULS', `cat > /etc/rsyslog.d/90-copie.conf <<'FIN'
*.* action(type="omfwd" target="192.168.20.20" port="514" protocol="tcp"
           queue.type="LinkedList" queue.size="10000"
           action.resumeRetryCount="-1")
FIN
rsyslogd -N1
systemctl restart rsyslog
logger -p auth.notice "premier message envoye a SRV-SAUVEGARDE"`, [/^rsyslogd: End of config validation run\. Bye\.$/m]),
  ios('ch26-routeur', 'R-TILLEULS', 'enable\nconfigure terminal\nlogging host 192.168.20.20\nlogging trap informational\nend\nshow logging | include Trap|Logging to\ncopy running-config startup-config', [
    /^ +Logging to 192\.168\.20\.20/m, /^\[OK\]$/m,
  ], { typed: ROUTER_PASSWORD }),
  linux('ch26-pirate2', 'PC-PIRATE', 'nc -zv -w 2 192.168.20.10 22', [/failed: No route to host$/m], { advanceMs: 10_000 }),
  linuxAs('julien', 'ch26-julien2', 'SRV-TILLEULS', `sudo cat /etc/shadow`, [/^Sorry, user julien is not allowed/m], { advanceMs: 4_000, typed: JULIEN_PASSWORD }),
  linux('ch26-coffre', 'SRV-SAUVEGARDE', 'ls -R /var/log/distant\ncat /var/log/distant/srv-tilleuls/root.log\ngrep COMMAND /var/log/distant/srv-tilleuls/sudo.log\ngrep SEC /var/log/distant/routeur.log', [
    /premier message envoye a SRV-SAUVEGARDE$/m, /julien : command not allowed/, /%SEC-6-IPACCESSLOGP: list DEPUIS-INTERNET denied tcp 203\.0\.113\.66\(\d+\) -> 192\.168\.20\.10\(22\), 1 packet$/m,
  ]),
  linux('ch26-effacer2', 'SRV-TILLEULS', '> /var/log/auth.log\nls -l /var/log/auth.log', [/^-rw-r----- 1 syslog adm 0 .* \/var\/log\/auth\.log$/m]),
  linux('ch26-coffre2', 'SRV-SAUVEGARDE', 'grep -c julien /var/log/distant/srv-tilleuls/sudo.log', [/^[1-9]\d*$/m]),
  linux('ch26-rotation', 'SRV-TILLEULS', "sed -n '/{/,/}/p' /etc/logrotate.d/rsyslog", [/^\trotate 4$/m, /^\tweekly$/m, /^\tcompress$/m]),
  linux('ch26-exercice', 'SRV-TILLEULS', "grep -oE 'SRC=[0-9.]+' /var/log/ufw.log | sort | uniq -c | sort -rn | head -n 3\nawk '{print $7}' /var/log/nginx/access.log | sort | uniq -c | sort -rn | head -n 3", [/^ +\d+ SRC=192\.168\./m, /^ +\d+ \/$/m]),
];

const AUDIT_RULES = `cat > /etc/audit/rules.d/50-clinique.rules <<'FIN'
# Les dossiers des patients
-w /srv/dossiers -p rwa -k dossiers

# Les comptes et les pouvoirs
-w /etc/passwd -p wa -k comptes
-w /etc/shadow -p wa -k comptes
-w /etc/group -p wa -k comptes
-w /etc/sudoers -p wa -k comptes
-w /etc/sudoers.d -p wa -k comptes

# Les serrures
-w /etc/ssh/sshd_config -p wa -k serrures
-w /etc/ufw -p wa -k serrures
-w /etc/rsyslog.d -p wa -k serrures

# Tout ce qu'une personne lance avec les pouvoirs de root
-a always,exit -F arch=b64 -S execve -F auid>=1000 -F auid!=unset -F euid=0 -k racine
FIN
augenrules --load > /dev/null
auditctl -l`;

const auditSteps: readonly TutorialStep[] = [
  linux('ch27-installer', 'SRV-TILLEULS', 'apt-get install -y auditd\nsystemctl is-active auditd\nauditctl -l', [/^Setting up auditd /m, /^active\nNo rules$/m], { advanceMs: 60_000 }),
  linux('ch27-premiere', 'SRV-TILLEULS', 'auditctl -w /srv/dossiers -p rwa -k dossiers\nauditctl -l', [/^-w \/srv\/dossiers -p rwa -k dossiers$/m]),
  linuxAs('user', 'ch27-lecture', 'PC-ADMIN', 'ssh camille@srv-tilleuls head -n 2 /srv/dossiers/patients.csv', [/^1;Moka;chat;/m], { typed: KEY_PHRASE, advanceMs: 5_000 }),
  linux('ch27-ausearch', 'SRV-TILLEULS', 'ausearch -k dossiers -i | tail -n 5', [/proctitle=head -n 2 \/srv\/dossiers\/patients\.csv/, /syscall=openat success=yes .* auid=camille uid=camille .* comm=head exe=\/usr\/bin\/head .* key=dossiers/]),
  linux('ch27-site-pirate', 'SRV-TILLEULS', 'sudo -u www-data cat /srv/dossiers/patients.csv', [/Permission denied$/m], { advanceMs: 5_000 }),
  linux('ch27-refus', 'SRV-TILLEULS', 'ausearch -k dossiers --success no -i | grep -oE "proctitle=.*|success=no|exit=[A-Z]+| uid=[^ ]+"', [/^proctitle=cat \/srv\/dossiers\/patients\.csv *$/m, /^success=no$/m, /^exit=EACCES/m, /^ uid=www-data$/m]),
  linuxAs('user', 'ch27-sudo', 'PC-ADMIN', "ssh -t camille@srv-tilleuls 'sudo grep Moka /srv/dossiers/patients.csv'", [/^1;Moka;chat;/m], { typed: `${KEY_PHRASE}\n${CAMILLE_PASSWORD}`, advanceMs: 20_000 }),
  linux('ch27-auid', 'SRV-TILLEULS', 'ausearch -k dossiers -i | tail -n 1 | grep -oE " (auid|uid|euid|exe)=[^ ]+"', [/^ auid=camille\n uid=root\n euid=root\n exe=\/usr\/bin\/grep$/m]),
  linux('ch27-regles', 'SRV-TILLEULS', AUDIT_RULES, [/^-w \/etc\/sudoers\.d -p wa -k comptes$/m, /^-a always,exit -F arch=b64 -S execve -F auid>=1000 -F auid!=-1 -F euid=0 -F key=racine$/m]),
  linuxAs('user', 'ch27-intrus', 'PC-ADMIN', "ssh -t camille@srv-tilleuls 'sudo usermod -aG sudo lea'", [/^\[sudo\] password for camille: $/m], { typed: `${KEY_PHRASE}\n${CAMILLE_PASSWORD}`, advanceMs: 20_000 }),
  linux('ch27-enquete', 'SRV-TILLEULS', 'ausearch -k comptes -i | grep -o "proctitle=.*" | sort -u\nausearch -k racine -i | grep -oE "proctitle=.*|auid=[^ ]+"', [/^proctitle=usermod -aG sudo lea *$/m, /^auid=camille$/m]),
  linux('ch27-reparer', 'SRV-TILLEULS', 'gpasswd -d lea sudo\nid lea', [/^Removing user lea from group sudo$/m, /^uid=\d+\(lea\)/m], { forbids: [/groups=.*sudo/] }),
  linux('ch27-rapports', 'SRV-TILLEULS', 'aureport -k --summary\naureport -x --summary | head -n 9\naureport -l -i', [/^\d+ +dossiers$/m, /^\d+ +\/usr\/sbin\/sshd$/m, /camille 192\.168\.10\.10 \/dev\/pts\/\d+ \/usr\/sbin\/sshd yes/]),
  linux('ch27-copier', 'SRV-TILLEULS', "sed -i 's/^active = no/active = yes/' /etc/audit/plugins.d/syslog.conf\nsystemctl restart auditd\nauditctl -l | wc -l", [/^10$/m]),
  linux('ch27-site-pirate2', 'SRV-TILLEULS', 'sudo -u www-data cat /srv/dossiers/patients.csv', [/Permission denied$/m], { advanceMs: 5_000 }),
  linux('ch27-coffre', 'SRV-SAUVEGARDE', 'ls /var/log/distant/srv-tilleuls\ngrep -c "key=.dossiers" /var/log/distant/srv-tilleuls/audisp-syslog.log\ngrep "key=.dossiers" /var/log/distant/srv-tilleuls/audisp-syslog.log | grep -oE "success=no|comm=[^ ]+| UID=.[a-z-]+"', [/^success=no$/m, /^ UID="www-data$/m]),
  linux('ch27-verrou', 'SRV-TILLEULS', 'echo "-e 2" > /etc/audit/rules.d/99-verrou.rules\naugenrules --load > /dev/null\nauditctl -s | head -n 1\nauditctl -D', [/^enabled 2$/m, /Operation not permitted/]),
  linux('ch27-bilan', 'SRV-TILLEULS', 'systemctl is-enabled auditd\nauditctl -s | head -n 1\nauditctl -l | wc -l\nstat -c "%a %U:%G %n" /var/log/audit/audit.log', [/^enabled\nenabled 2\n10\n\d+ root:adm \/var\/log\/audit\/audit\.log$/m]),
];

const DEPOT_PASSWORD = 'Sept-souris-grises-42';

const RECEIVER = `mkdir -m 700 /srv/depots
chown depot: /srv/depots
cat > /usr/local/bin/recevoir-sauvegarde <<'FIN'
#!/bin/sh
umask 077
fichier=$(mktemp --suffix=.tar "/srv/depots/$(date +%Y-%m-%d_%H-%M-%S).XXXXXX")
cat > "$fichier"
if [ -s "$fichier" ]; then
    echo "recu : $(basename "$fichier"), $(stat -c %s "$fichier") octets"
else
    rm "$fichier"
    echo "rien recu"
fi
FIN
chmod 755 /usr/local/bin/recevoir-sauvegarde
mkdir -p -m 700 /home/depot/.ssh
echo "restrict,from=\\"192.168.20.10\\",command=\\"/usr/local/bin/recevoir-sauvegarde\\" $(cat /home/depot/sauvegarde.pub)" > /home/depot/.ssh/authorized_keys
chown -R depot: /home/depot/.ssh
chmod 600 /home/depot/.ssh/authorized_keys
cat /home/depot/.ssh/authorized_keys`;

const BACKUP = `cat > /usr/local/sbin/sauvegarde <<'FIN'
#!/bin/bash
set -e -o pipefail
umask 077
travail=$(mktemp -d)
trap 'rm -rf "$travail"' EXIT
cd "$travail"

tar czf dossiers.tgz -C / srv/dossiers etc var/www/site
openssl rand -hex 32 > session.key
openssl enc -aes-256-cbc -pbkdf2 -pass file:session.key -in dossiers.tgz -out dossiers.tgz.enc
openssl pkeyutl -encrypt -pubin -inkey /root/clinique.pub -in session.key -out session.key.enc
openssl dgst -sha256 -sign /root/tilleuls.key -out dossiers.sig dossiers.tgz.enc

tar cf - dossiers.tgz.enc session.key.enc dossiers.sig | ssh -i /root/.ssh/sauvegarde depot@192.168.20.20 deposer
FIN
chmod 700 /usr/local/sbin/sauvegarde
sauvegarde`;

const backupSteps: readonly TutorialStep[] = [
  linux('ch28-cle', 'SRV-TILLEULS', 'ssh-keygen -q -t ed25519 -N "" -C "sauvegarde automatique" -f /root/.ssh/sauvegarde\nls -l /root/.ssh/sauvegarde*\nscp /root/.ssh/sauvegarde.pub depot@192.168.20.20:', [/^-rw------- 1 root root +\d+ .* \/root\/\.ssh\/sauvegarde$/m, /sauvegarde\.pub +100%/], { typed: DEPOT_PASSWORD, advanceMs: 60_000 }),
  linux('ch28-recevoir', 'SRV-SAUVEGARDE', RECEIVER, [/^restrict,from="192\.168\.20\.10",command="\/usr\/local\/bin\/recevoir-sauvegarde" ssh-ed25519 /m]),
  linux('ch28-essai', 'SRV-TILLEULS', 'echo "ceci est un essai" | ssh -i /root/.ssh/sauvegarde depot@192.168.20.20 deposer\nssh -i /root/.ssh/sauvegarde depot@192.168.20.20 "rm -rf /srv/depots" < /dev/null', [/^recu : \d{4}-\d\d-\d\d_\d\d-\d\d-\d\d\.\w{6}\.tar, 18 octets$/m, /^rien recu$/m]),
  linux('ch28-intact', 'SRV-SAUVEGARDE', 'ls -l /srv/depots\nrm /srv/depots/*', [/^-rw------- 1 depot depot 18 .*\.tar$/m]),
  linux('ch28-script', 'SRV-TILLEULS', BACKUP, [/^recu : .*\.tar, \d{4,} octets$/m]),
  linux('ch28-cron', 'SRV-TILLEULS', 'echo "30 2 * * * root /usr/local/sbin/sauvegarde 2>&1 | logger -t sauvegarde" > /etc/cron.d/sauvegarde\nchmod 644 /etc/cron.d/sauvegarde\ncat /etc/cron.d/sauvegarde', [/^30 2 \* \* \* root /m]),
  linux('ch28-desastre', 'SRV-TILLEULS', 'rm -rf /srv/dossiers\nls -A /srv/dossiers', [/^rm: cannot remove '\/srv\/dossiers\/acces\.log': Operation not permitted$/m, /^acces\.log$/m], { forbids: [/^patients\.csv$/m] }),
  linux('ch28-ouvrir', 'SRV-SAUVEGARDE', 'mkdir -m 700 /root/restauration\ncd /root/restauration\ntar xf "$(ls /srv/depots/*.tar | tail -n 1)"\nopenssl dgst -sha256 -verify /home/depot/tilleuls.pub -signature dossiers.sig dossiers.tgz.enc\nopenssl pkeyutl -decrypt -inkey /root/clinique.key -in session.key.enc -out session.key\nopenssl enc -d -aes-256-cbc -pbkdf2 -pass file:session.key -in dossiers.tgz.enc -out dossiers.tgz\nshred -u session.key\ntar tzf dossiers.tgz | grep dossiers', [/^Verified OK$/m, /^srv\/dossiers\/patients\.csv$/m]),
  linux('ch28-preparer', 'SRV-SAUVEGARDE', 'install -m 600 -o depot -g depot /root/restauration/dossiers.tgz /home/depot/\nrm -r /root/restauration\nls -l /home/depot/dossiers.tgz', [/^-rw------- 1 depot depot /m]),
  linuxAs('user', 'ch28-aller', 'PC-ADMIN', 'scp depot@192.168.20.20:dossiers.tgz .', [/dossiers\.tgz +100%/], { typed: DEPOT_PASSWORD }),
  linuxAs('user', 'ch28-retour', 'PC-ADMIN', 'scp dossiers.tgz camille@srv-tilleuls:\nrm dossiers.tgz', [/dossiers\.tgz +100%/], { typed: KEY_PHRASE }),
  linux('ch28-restaurer', 'SRV-TILLEULS', "tar xzf /home/camille/dossiers.tgz -C / srv/dossiers\nshred -u /home/camille/dossiers.tgz\ncd /srv/dossiers\nls -l\nsha256sum -c /root/empreintes.txt\ncd", [/^tar: srv\/dossiers\/acces\.log: Cannot open: File exists$/m, /^-rw-rw---- 1 root +veto .* patients\.csv$/m, /^patients\.csv: OK$/m]),
  linux('ch28-fraicheur', 'SRV-SAUVEGARDE', `rm /home/depot/dossiers.tgz
cat > /etc/cron.d/depots <<'FIN'
0 8 * * * root find /srv/depots -name '*.tar' -mmin -1560 | grep -q . || logger -p user.err "Aucune sauvegarde depuis 26 heures"
0 9 * * * root find /srv/depots -name '*.tar' -mtime +30 -delete
FIN
find /srv/depots -name '*.tar' -mmin -1560 | grep -q . && echo "la derniere sauvegarde est fraiche"`, [/^la derniere sauvegarde est fraiche$/m]),
  linux('ch28-bilan', 'SRV-TILLEULS', 'sauvegarde\nstat -c "%a %U %n" /usr/local/sbin/sauvegarde /root/.ssh/sauvegarde\nstat -c "%a %U:%G %n" /srv/dossiers/patients.csv', [/^recu : /m, /^700 root \/usr\/local\/sbin\/sauvegarde\n600 root \/root\/\.ssh\/sauvegarde\n660 root:veto \/srv\/dossiers\/patients\.csv$/m], { advanceMs: 60_000 }),
];

export const PART_SEVEN_STEPS: readonly TutorialStep[] = [...journalSteps, ...auditSteps, ...backupSteps];
