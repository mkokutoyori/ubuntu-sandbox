import type { TutorialStep } from '@/labs/tutorial/engine';
import { TILLEULS } from './plan';
import { dotted, ios, linux, linuxAs, powershell } from './steps/builders';

const RECEIVED = /2 packets transmitted, 2 received, 0% packet loss/;
const { router: r, servers: s } = TILLEULS;

const health = (lab: string, steps: readonly TutorialStep[]): readonly TutorialStep[] =>
  steps.map((step) => ({ ...step, id: `${lab}:${step.id}` }));

const departure = (lab: string): readonly TutorialStep[] => health(lab, [
  ios('routeur', 'R-TILLEULS', 'enable\nshow ip interface brief', [
    new RegExp(`GigabitEthernet0/0\\s+${dotted(r.offices)}\\s+YES manual up\\s+up`),
    new RegExp(`GigabitEthernet0/1\\s+${dotted(r.servers)}\\s+YES manual up\\s+up`),
    new RegExp(`GigabitEthernet0/2\\s+${dotted(r.internet)}\\s+YES manual up\\s+up`),
  ]),
  linux('postes-vers-serveur', 'PC-ADMIN', 'ping -c 2 srv-tilleuls', [RECEIVED]),
  linux('serveur-vers-sauvegarde', 'SRV-TILLEULS', 'ping -c 2 srv-sauvegarde', [RECEIVED]),
  linux('internet-vers-serveur', 'PC-PIRATE', `ping -c 2 ${s.clinic}`, [RECEIVED]),
  powershell('accueil-vers-serveur', 'PC-ACCUEIL', 'Test-Connection srv-tilleuls -Count 2', [/Success/], { forbids: [/TimedOut|DestinationHostUnreachable/] }),
  linux('site', 'PC-ADMIN', 'curl -s -m 5 http://srv-tilleuls', [/Clinique veterinaire des Tilleuls/]),
  linux('services', 'SRV-TILLEULS', 'systemctl is-active ssh nginx vsftpd', [/^active\nactive\nactive$/m]),
  linux('serveur-nu', 'SRV-TILLEULS', 'systemctl is-active fail2ban auditd freeradius oracle-ohasd', [/^inactive\ninactive\ninactive\ninactive$/m]),
  linux('fichier-ouvert', 'SRV-TILLEULS', 'stat -c %a /srv/dossiers/patients.csv', [/^666$/m]),
  linux('root-en-ssh', 'SRV-TILLEULS', 'grep "^PermitRootLogin" /etc/ssh/sshd_config', [/^PermitRootLogin yes$/m]),
]);

const accountsInOrder = (lab: string): readonly TutorialStep[] => health(lab, [
  linux('postes-vers-serveur', 'PC-ADMIN', 'ping -c 2 srv-tilleuls', [RECEIVED]),
  linux('site', 'PC-ADMIN', 'curl -s -m 5 http://srv-tilleuls', [/Clinique veterinaire des Tilleuls/]),
  linux('services', 'SRV-TILLEULS', 'systemctl is-active ssh nginx vsftpd', [/^active\nactive\nactive$/m]),
  linux('root-verrouille', 'SRV-TILLEULS', 'passwd -S root', [/^root L /m]),
  linux('stagiaire-parti', 'SRV-TILLEULS', 'id stagiaire', [/no such user/]),
  linux('dossier-des-patients', 'SRV-TILLEULS', "stat -c '%a %U %G %n' /srv/dossiers /srv/dossiers/patients.csv", [
    /^2770 root veto \/srv\/dossiers$/m, /^660 root veto \/srv\/dossiers\/patients\.csv$/m,
  ]),
  linux('regle-de-julien', 'SRV-TILLEULS', 'sudo -l -U julien', [/\(root\) \/usr\/bin\/systemctl restart nginx, \/usr\/bin\/systemctl status nginx/]),
  linux('mots-de-passe', 'SRV-TILLEULS', "grep -E '^(minlen|enforce_for_root)' /etc/security/pwquality.conf\ngrep -c faillock /etc/pam.d/common-auth", [
    /^minlen = 14$/m, /^enforce_for_root$/m, /^2$/m,
  ]),
  linux('umask', 'SRV-TILLEULS', "grep '^UMASK' /etc/login.defs", [/^UMASK\t\t027$/m]),
  linux('root-refuse-en-ssh', 'PC-PIRATE', `sshpass -p tilleuls ssh -o StrictHostKeyChecking=no root@${s.clinic} hostname`, [/Permission denied/], { forbids: [/^srv-tilleuls$/m] }),
]);

const armouredDoor = (lab: string): readonly TutorialStep[] => health(lab, [
  linux('services', 'SRV-TILLEULS', 'systemctl is-active ssh fail2ban nginx', [/^active\nactive\nactive$/m]),
  linux('prison-sshd', 'SRV-TILLEULS', 'fail2ban-client get sshd maxretry\nfail2ban-client get sshd bantime', [/^3\n3600$/m]),
  linux('sshd-effectif', 'SRV-TILLEULS', "sshd -T | grep -Ei '^(permitrootlogin|passwordauthentication|allowusers)'", [
    /^permitrootlogin no$/m, /^passwordauthentication no$/m, /^allowusers camille@192\.168\.10\.\*\nallowusers julien@192\.168\.10\.\*$/m,
  ]),
  linuxAs('user', 'camille-avec-sa-cle', 'PC-ADMIN', 'ssh camille@srv-tilleuls hostname', [/^srv-tilleuls$/m], { typed: 'Le chat de Moka dort au soleil' }),
  linux('mot-de-passe-refuse', 'PC-ADMIN', `sshpass -p Camille2024 ssh -o StrictHostKeyChecking=no -o PubkeyAuthentication=no camille@${s.clinic} hostname`, [/Permission denied \(publickey\)/], { forbids: [/^srv-tilleuls$/m] }),
  linux('sauvegarde-refusee', 'SRV-SAUVEGARDE', 'ssh -o BatchMode=yes -o StrictHostKeyChecking=no camille@srv-tilleuls hostname', [/Permission denied \(publickey\)/], { forbids: [/^srv-tilleuls$/m] }),
  linux('cle-de-julien', 'SRV-TILLEULS', 'stat -c "%a %U" /home/julien/.ssh /home/julien/.ssh/authorized_keys\ngrep -c julien@pc-accueil /home/julien/.ssh/authorized_keys', [/^700 julien\n600 julien\n1$/m]),
]);

const lockedClinic = (lab: string): readonly TutorialStep[] => health(lab, [
  linux('pare-feu-du-serveur', 'SRV-TILLEULS', 'ufw status\nsystemctl is-active ssh fail2ban nginx', [
    /^Status: active$/m, /^22\/tcp +LIMIT +192\.168\.10\.0\/24/m, /^active\nactive\nactive$/m,
  ]),
  linux('pare-feu-de-la-sauvegarde', 'SRV-SAUVEGARDE', 'ufw status', [
    /^Status: active$/m, /^22\/tcp +ALLOW +192\.168\.10\.10 +# PC-ADMIN$/m, /^22\/tcp +ALLOW +192\.168\.20\.10 +# SRV-TILLEULS sauvegardes$/m,
  ]),
  linux('admin-vers-sauvegarde', 'PC-ADMIN', 'nc -zv -w 2 192.168.20.20 22', [/succeeded!$/m]),
  powershell('accueil-refuse', 'PC-ACCUEIL', 'Test-NetConnection 192.168.20.20 -Port 22', [/^TcpTestSucceeded +: False$/m]),
  powershell('accueil-vers-le-site', 'PC-ACCUEIL', 'Test-NetConnection srv-tilleuls -Port 80', [/^TcpTestSucceeded +: True$/m]),
  ios('acl-appliquee', 'R-TILLEULS', 'enable\nshow running-config | include access-group|access-class', [
    /^ ip access-group DEPUIS-INTERNET in$/m, /^ access-class ADMINISTRATION in$/m,
  ], { typed: 'Tilleuls-Routeur-2024' }),
  linux('internet-voit-le-site', 'PC-PIRATE', `curl -s -o /dev/null -w "%{http_code}\\n" http://${s.clinic}`, [/^200$/m]),
  linux('internet-ne-voit-pas-la-sauvegarde', 'PC-PIRATE', 'nc -zv -w 2 192.168.20.20 22', [/^nc: connect to 192\.168\.20\.20 port 22 \(tcp\) failed: No route to host$/m], { forbids: [/succeeded/] }),
]);

const reducedSurface = (lab: string): readonly TutorialStep[] => health(lab, [
  ...lockedClinic(lab),
  linux('tmp-en-memoire', 'SRV-TILLEULS', 'findmnt -n -o FSTYPE,OPTIONS /tmp', [/^tmpfs +rw,nosuid,nodev,noexec,relatime,size=524288k,inode64$/m]),
  linux('tmp-sans-execution', 'SRV-TILLEULS', "printf '#!/bin/sh\\necho lance\\n' > /tmp/essai.sh\nchmod +x /tmp/essai.sh\n/tmp/essai.sh", [/^bash: \/tmp\/essai\.sh: Permission denied$/m], { forbids: [/^lance$/m] }),
  linux('journal-en-ajout', 'SRV-TILLEULS', 'lsattr /srv/dossiers/acces.log\necho efface > /srv/dossiers/acces.log', [
    /^-----a--------e------- \/srv\/dossiers\/acces\.log\nbash: \/srv\/dossiers\/acces\.log: Operation not permitted$/m,
  ]),
  linux('reglages-du-noyau', 'SRV-TILLEULS', 'sysctl net.ipv4.conf.all.send_redirects net.ipv4.conf.all.log_martians', [
    /^net\.ipv4\.conf\.all\.send_redirects = 0\nnet\.ipv4\.conf\.all\.log_martians = 1$/m,
  ]),
  linux('llmnr-coupe', 'SRV-TILLEULS', 'ss -ulnp | grep -c 5355', [/^0$/m]),
  linux('pas-de-nouveau-suid', 'SRV-TILLEULS', 'find / -xdev -perm -4000 -type f -newer /usr/bin/passwd 2>/dev/null | wc -l', [/^0$/m]),
]);

export const LAB_HEALTH: Readonly<Record<string, readonly TutorialStep[]>> = {
  '00-clinique.json': departure('00'),
  '09-comptes-en-ordre.json': accountsInOrder('09'),
  '14-porte-blindee.json': armouredDoor('14'),
  '19-clinique-verrouillee.json': lockedClinic('19'),
  '23-surface-reduite.json': reducedSurface('23'),
};
