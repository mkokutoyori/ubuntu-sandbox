import type { TutorialStep } from '@/labs/tutorial/engine';
import { ROOT_PASSWORD, TILLEULS } from '../plan';
import { dotted, ios, linux, powershell } from './builders';

const { router: r, offices: o, servers: s, internet: i } = TILLEULS;
const RECEIVED = /2 packets transmitted, 2 received, 0% packet loss/;

export const PART_ONE_STEPS: readonly TutorialStep[] = [
  linux('avant-propos-invite', 'SRV-TILLEULS', 'hostname', [/^srv-tilleuls$/m]),

  linux('ch01-nmap', 'PC-PIRATE', `nmap ${s.clinic}`, [/^21\/tcp\s+open\s+ftp$/m, /^22\/tcp\s+open\s+ssh$/m, /^80\/tcp\s+open\s+http$/m], { forbids: [/1521/] }),
  linux('ch01-entree', 'PC-PIRATE', `sshpass -p ${ROOT_PASSWORD} ssh -o StrictHostKeyChecking=no -t root@${s.clinic} "hostname; head -n 3 /srv/dossiers/patients.csv"`, [
    /^srv-tilleuls$/m, /^1;Moka;chat;Louise Bernard;06 12 34 56 78;vaccin rage$/m,
  ]),

  linux('ch02-pc-admin', 'PC-ADMIN', 'hostname\nip -br address', [/^pc-admin$/m, new RegExp(`^eth0\\s+UP\\s+${dotted(o.admin)}/${o.prefix}`, 'm'), /^lo\s+UNKNOWN\s+127\.0\.0\.1\/8/m]),
  linux('ch02-ping-serveur', 'PC-ADMIN', 'ping -c 2 srv-tilleuls', [new RegExp(`^PING srv-tilleuls \\(${dotted(s.clinic)}\\)`, 'm'), /ttl=63 /, RECEIVED]),
  ios('ch02-routeur', 'R-TILLEULS', 'enable\nshow ip interface brief', [
    new RegExp(`^GigabitEthernet0/0\\s+${dotted(r.offices)}\\s+YES manual up\\s+up$`, 'm'),
    new RegExp(`^GigabitEthernet0/1\\s+${dotted(r.servers)}\\s+YES manual up\\s+up$`, 'm'),
    new RegExp(`^GigabitEthernet0/2\\s+${dotted(r.internet)}\\s+YES manual up\\s+up$`, 'm'),
  ]),
  powershell('ch02-accueil', 'PC-ACCUEIL', 'hostname\nipconfig', [/^PC-ACCUEIL$/m, new RegExp(`IPv4 Address[ .]*: ${dotted(o.reception)}$`, 'm'), new RegExp(`Default Gateway[ .]*: ${dotted(r.offices)}$`, 'm')]),
  powershell('ch02-accueil-ping', 'PC-ACCUEIL', 'Test-Connection srv-tilleuls -Count 2', [new RegExp(`^\\s+2 PC-ACCUEIL\\s+${dotted(s.clinic)}\\s+\\d+\\s+32 Success$`, 'm')]),
  linux('ch02-site', 'PC-ADMIN', 'curl -s http://srv-tilleuls', [/<h1>Clinique veterinaire des Tilleuls - dossiers des patients<\/h1>/]),
  linux('ch02-pirate', 'PC-PIRATE', `ip -br address show eth0\nping -c 2 ${s.clinic}`, [new RegExp(`^eth0\\s+UP\\s+${dotted(i.attacker)}/${i.prefix}`, 'm'), RECEIVED]),

  linux('ch03-pwd', 'SRV-TILLEULS', 'pwd', [/^\/root$/m]),
  linux('ch03-ls-racine', 'SRV-TILLEULS', 'ls /', [/etc/, /home/, /srv/, /tmp/, /var/]),
  linux('ch03-cd', 'SRV-TILLEULS', 'cd /srv/dossiers\npwd', [/^\/srv\/dossiers$/m]),
  linux('ch03-ls-la', 'SRV-TILLEULS', 'ls -la', [/^-rw-rw-rw- 1 root root +\d+ .+ patients\.csv$/m]),
  linux('ch03-cat', 'SRV-TILLEULS', 'cat /etc/hostname', [/^srv-tilleuls$/m]),
  linux('ch03-head', 'SRV-TILLEULS', 'head -n 3 patients.csv', [/^id;animal;espece;proprietaire;telephone;dernier_soin$/m, /^2;Pirouette;chien;/m]),
  linux('ch03-tail', 'SRV-TILLEULS', 'tail -n 3 /var/log/auth.log', [/^\w{3} [ \d]\d \d\d:\d\d:\d\d srv-tilleuls \S+/m]),
  linux('ch03-grep', 'SRV-TILLEULS', 'grep julien /etc/passwd', [/^julien:x:\d+:\d+:Julien Mercier:\/home\/julien:\/bin\/bash$/m]),
  linux('ch03-tube', 'SRV-TILLEULS', 'cat /etc/passwd | grep bash | wc -l', [/^4$/m]),
  linux('ch03-redirection', 'SRV-TILLEULS', 'cd\necho "Audit du serveur de la clinique" > notes.txt\necho "Probleme 1 : patients.csv modifiable par tous" >> notes.txt\ncat notes.txt', [
    /^Audit du serveur de la clinique\nProbleme 1 : patients\.csv modifiable par tous$/m,
  ]),
  linux('ch03-copie', 'SRV-TILLEULS', 'cp -p /etc/ssh/sshd_config /etc/ssh/sshd_config.orig\nls -l /etc/ssh/sshd_config*', [
    /^-rw-r--r-- 1 root root +\d+ .+ \/etc\/ssh\/sshd_config$/m, /^-rw-r--r-- 1 root root +\d+ .+ \/etc\/ssh\/sshd_config\.orig$/m,
  ]),
  linux('ch03-sed', 'SRV-TILLEULS', "sed -i 's/Probleme 1/PROBLEME 1/' notes.txt\ncat notes.txt", [/^PROBLEME 1 : patients\.csv modifiable par tous$/m]),
  linux('ch03-tee', 'SRV-TILLEULS', "tee /root/a-faire.txt <<'EOF'\n1. Proteger le fichier des patients\n2. Interdire root en SSH\n3. Changer tous les mots de passe\nEOF", [
    /^1\. Proteger le fichier des patients\n2\. Interdire root en SSH\n3\. Changer tous les mots de passe$/m,
  ]),
  linux('ch03-help', 'SRV-TILLEULS', 'ls --help | head -n 4', [/^Usage: ls \[OPTION\]\.\.\. \[FILE\]\.\.\.$/m]),
  linux('ch03-apropos', 'SRV-TILLEULS', 'apropos "copy files"\nwhatis passwd', [/^cp \(1\) +- copy files and directories$/m, /^passwd \(5\) +- the password file$/m]),
  linux('ch03-whoami', 'SRV-TILLEULS', 'whoami\nid', [/^root$/m, /^uid=0\(root\) gid=0\(root\) groups=0\(root\)$/m]),
  linux('ch03-su', 'SRV-TILLEULS', 'su - camille\nwhoami\ncat /etc/shadow\nexit', [/^camille$/m, /^cat: \/etc\/shadow: Permission denied$/m]),

  linux('ch04-systeme', 'SRV-TILLEULS', 'cat /etc/os-release\nuname -r', [/^PRETTY_NAME="Ubuntu 22\.04\.\d LTS"$/m, /Jammy Jellyfish/, /^5\.15\.0-\d+-generic$/m]),
  linux('ch04-comptes', 'SRV-TILLEULS', 'grep bash /etc/passwd', [/^root:x:0:0:/m, /^camille:/m, /^julien:/m, /^stagiaire:x:\d+:\d+:Stagiaire ete 2023:/m], { forbids: [/^(alice|bob|carl|dave):/m] }),
  linux('ch04-sudo', 'SRV-TILLEULS', 'getent group sudo', [/^sudo:x:27:camille$/m]),
  linux('ch04-uid0', 'SRV-TILLEULS', "awk -F: '$3 == 0' /etc/passwd", [/^root:x:0:0:root:\/root:\/bin\/bash$/m], { forbids: [/^(?!root:)[^:\n]+:x:0:/m] }),
  linux('ch04-ecoute', 'SRV-TILLEULS', 'ss -tlnp', [/0\.0\.0\.0:80 .*"nginx"/, /0\.0\.0\.0:21 .*"vsftpd"/, /0\.0\.0\.0:22 .*"sshd"/, /127\.0\.0\.53%lo:53/], { forbids: [/1521/] }),
  linux('ch04-equipe-nginx', 'SRV-TILLEULS', 'ps -ef | grep nginx', [
    /^root +\d+ +1 .*nginx: master process \/usr\/sbin\/nginx -g daemon on; master_process on;$/m, /^www-data .*nginx: worker process$/m,
  ]),
  linux('ch04-services', 'SRV-TILLEULS', 'systemctl list-units --type=service --state=running', [/nginx\.service +loaded active running/, /ssh\.service +loaded active running/, /vsftpd\.service +loaded active running/], { forbids: [/fail2ban|auditd|freeradius|oracle/] }),
  linux('ch04-pare-feu', 'SRV-TILLEULS', 'ufw status\niptables -L -n', [/^Status: inactive$/m, /^Chain INPUT \(policy ACCEPT\)$/m, /^Chain FORWARD \(policy ACCEPT\)$/m]),
  linux('ch04-ssh', 'SRV-TILLEULS', "sshd -T | grep -E 'permitrootlogin|passwordauthentication'", [/^permitrootlogin yes$/m, /^passwordauthentication yes$/m]),
  linux('ch04-fichiers', 'SRV-TILLEULS', 'find /srv /etc /home -type f -perm -o+w', [/^\/srv\/dossiers\/patients\.csv$/m]),
  linux('ch04-suid', 'SRV-TILLEULS', 'find / -perm -4000 -type f 2>/dev/null', [/^\/usr\/bin\/sudo$/m, /^\/usr\/bin\/passwd$/m]),
  linux('ch04-nmap-version', 'PC-PIRATE', `nmap -sV ${s.clinic}`, [
    /^21\/tcp open {2}ftp {5}vsftpd 3\.0\.5$/m, /^22\/tcp open {2}ssh {5}OpenSSH 8\.9p1 Ubuntu \S+ \(Ubuntu Linux; protocol 2\.0\)$/m,
    /^80\/tcp open {2}http {4}nginx [\d.]+$/m, /^Service Info: OSs: Unix, Linux;/m,
  ]),
];
