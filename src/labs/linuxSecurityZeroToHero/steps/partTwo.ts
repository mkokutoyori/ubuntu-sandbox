import type { TutorialStep } from '@/labs/tutorial/engine';
import { ROOT_PASSWORD, STAFF, TILLEULS } from '../plan';
import { dotted, linux, linuxAs } from './builders';

const { internet: i, servers: s } = TILLEULS;
const JULIEN_PHRASE = 'Velo-Orange-Mardi-Parapluie';
const CAMILLE_PASSWORD = STAFF.find((member) => member.login === 'camille')?.password ?? '';

export const PART_TWO_STEPS: readonly TutorialStep[] = [
  linux('ch05-passwd-debut', 'SRV-TILLEULS', 'head -n 5 /etc/passwd', [
    /^root:x:0:0:root:\/root:\/bin\/bash$/m, /^daemon:x:1:1:daemon:\/usr\/sbin:\/usr\/sbin\/nologin$/m, /^sync:x:4:65534:sync:\/bin:\/bin\/sync$/m,
  ]),
  linux('ch05-compte-systeme', 'SRV-TILLEULS', "grep -E '^(ftp|www-data):' /etc/passwd", [
    /^www-data:x:33:33:www-data:\/var\/www:\/usr\/sbin\/nologin$/m, /^ftp:x:\d{3}:\d{3}:ftp daemon,,,:\/srv\/ftp:\/usr\/sbin\/nologin$/m,
  ]),
  linux('ch05-group', 'SRV-TILLEULS', "grep -E '^(sudo|veto|camille|julien):' /etc/group", [
    /^sudo:x:27:camille$/m, /^veto:x:1000:camille,julien,stagiaire$/m, /^camille:x:1001:$/m,
  ]),
  linux('ch05-id', 'SRV-TILLEULS', 'id julien\ngroups camille', [
    /^uid=1001\(julien\) gid=1002\(julien\) groups=1002\(julien\),1000\(veto\)$/m, /^camille : camille sudo veto$/m,
  ]),
  linux('ch05-useradd', 'SRV-TILLEULS', 'useradd -m -s /bin/bash -c "Léa Dubois" -G veto lea\nid lea', [
    /^uid=1003\(lea\) gid=1004\(lea\) groups=1004\(lea\),1000\(veto\)$/m,
  ]),
  linux('ch05-skel', 'SRV-TILLEULS', 'ls -la /home/lea', [
    /^drwxr-x--- 2 lea {2}lea /m, /\s3771 .*\.bashrc/, /\s807 .*\.profile/, /\s220 .*\.bash_logout/,
  ]),
  linux('ch05-chpasswd', 'SRV-TILLEULS', "echo 'lea:Bienvenue2024' | chpasswd\npasswd -S lea", [/^lea P \d\d\/\d\d\/\d{4} 0 99999 7 -1$/m]),
  linux('ch05-usermod', 'SRV-TILLEULS', 'groupadd labo\nusermod -aG labo lea\nid lea', [
    /^uid=1003\(lea\) gid=1004\(lea\) groups=1004\(lea\),1000\(veto\),1005\(labo\)$/m,
  ]),
  linux('ch05-verrouiller', 'SRV-TILLEULS', 'usermod -L lea\nchage -E 0 lea\npasswd -S lea', [/^lea L \d\d\/\d\d\/\d{4} 0 99999 7 -1$/m]),
  linux('ch05-verrouille-ssh', 'PC-ADMIN', 'sshpass -p Bienvenue2024 ssh -o StrictHostKeyChecking=no lea@srv-tilleuls whoami', [
    /^Permission denied, please try again\.$/m,
  ], { forbids: [/^lea$/m] }),
  linux('ch05-deverrouiller', 'SRV-TILLEULS', 'usermod -U lea\nchage -E -1 lea\npasswd -S lea', [/^lea P \d\d\/\d\d\/\d{4} 0 99999 7 -1$/m]),
  linux('ch05-last', 'SRV-TILLEULS', 'who\nlast', [
    /^root {5}tty1 {9}\d{4}-\d\d-\d\d \d\d:\d\d$/m, new RegExp(`^root {5}pts/0 {8}${dotted(i.attacker)} `, 'm'), /^reboot {3}system boot /m,
  ]),
  linux('ch06-force-brute', 'PC-PIRATE', `for p in 123456 password azerty admin chaton; do sshpass -p "$p" ssh -o StrictHostKeyChecking=no julien@${s.clinic} true && echo "Trouvé : $p"; done`, [
    /^(Permission denied, please try again\.\n){4}Trouvé : chaton$/m,
  ]),
  linux('ch06-traces', 'SRV-TILLEULS', "grep julien /var/log/auth.log | grep -E 'Failed password|Accepted password'", [
    new RegExp(`(sshd\\[\\d+\\]: Failed password for julien from ${dotted(i.attacker)} port \\d+ ssh2\\n.*){4}sshd\\[\\d+\\]: Accepted password for julien from ${dotted(i.attacker)} port \\d+ ssh2$`, 'm'),
  ]),
  linux('ch06-shadow', 'SRV-TILLEULS', "grep -E '^(root|julien|daemon):' /etc/shadow", [
    /^root:\$6\$[^$]+\$[./\w]+:\d+:0:99999:7:::$/m, /^daemon:\*:\d+:0:99999:7:::$/m, /^julien:\$6\$[^$]+\$[./\w]{86}:\d+:0:99999:7:::$/m,
  ], { capture: { SEL: /^julien:\$6\$([^$]+)\$/m, HASH: /^julien:\$6\$[^$]+\$(.{8})/m } }),
  linux('ch06-sel', 'SRV-TILLEULS', 'openssl passwd -6 -salt Ab3dEf9h chaton\nopenssl passwd -6 -salt Q7rTz2Lp chaton\nopenssl passwd -6 -salt $SEL chaton', [
    /^\$6\$Ab3dEf9h\$[./\w]{86}$/m, /^\$6\$Q7rTz2Lp\$[./\w]{86}$/m,
  ]),
  linux('ch06-pam-password', 'SRV-TILLEULS', "grep '^password' /etc/pam.d/common-password", [/^password\t\[success=1 default=ignore\]\tpam_unix\.so obscure yescrypt$/m], { forbids: [/pwquality/] }),
  linux('ch06-pwquality-paquet', 'SRV-TILLEULS', "apt-get install -y libpam-pwquality | tail -n 1\ngrep '^password' /etc/pam.d/common-password", [
    /^Setting up libpam-pwquality \(1\.4\.4-1build2\) \.\.\.$/m, /^password\trequisite\t+pam_pwquality\.so retry=3$/m, /pam_unix\.so obscure use_authtok try_first_pass yescrypt$/m,
  ]),
  linux('ch06-pwquality', 'SRV-TILLEULS', [
    "sed -i -e 's/^# minlen = 8/minlen = 14/' -e 's/^# minclass = 0/minclass = 3/' -e 's/^# usercheck = 1/usercheck = 1/' -e 's/^# dictcheck = 1/dictcheck = 1/' -e 's/^# enforce_for_root/enforce_for_root/' /etc/security/pwquality.conf",
    "grep -v '^#' /etc/security/pwquality.conf | grep -v '^$'",
  ].join('\n'), [/^minlen = 14\nminclass = 3\ndictcheck = 1\nusercheck = 1\nenforce_for_root$/m]),
  linuxAs('julien', 'ch06-passwd-refuse', 'SRV-TILLEULS', "printf 'chaton\\nChaton2024!\\nChaton2024!\\nChaton2024!\\n' | passwd", [
    /^(New password: )?BAD PASSWORD: The password is shorter than 14 characters$/m, /^passwd: Have exhausted maximum number of retries for service$/m, /^passwd: password unchanged$/m,
  ]),
  linuxAs('julien', 'ch06-passwd-accepte', 'SRV-TILLEULS', `printf 'chaton\\n${JULIEN_PHRASE}\\n${JULIEN_PHRASE}\\n' | passwd`, [/passwd: password updated successfully$/m]),
  linux('ch06-yescrypt', 'SRV-TILLEULS', "grep '^julien:' /etc/shadow", [/^julien:\$y\$j9T\$[./\w]+\$[./\w]{43}:\d+:0:99999:7:::$/m]),
  linux('ch06-chage-l', 'SRV-TILLEULS', 'chage -l julien', [/^Password expires\t+: never$/m, /^Maximum number of days between password change\t+: 99999$/m]),
  linux('ch06-chage-d0', 'SRV-TILLEULS', 'chage -d 0 lea\nchage -l lea | head -n 1', [/^Last password change\t+: password must be changed$/m]),
  linux('ch06-faillock-conf', 'SRV-TILLEULS', "sed -i -e 's/^# deny = 3/deny = 5/' -e 's/^# unlock_time = 600/unlock_time = 900/' /etc/security/faillock.conf\ngrep -E '^(deny|unlock_time)' /etc/security/faillock.conf", [/^deny = 5\nunlock_time = 900$/m]),
  linux('ch06-common-auth', 'SRV-TILLEULS', [
    "cat > /etc/pam.d/common-auth <<'EOF'",
    'auth    requisite                       pam_faillock.so preauth',
    'auth    [success=2 default=ignore]      pam_unix.so nullok',
    'auth    [default=die]                   pam_faillock.so authfail',
    'auth    requisite                       pam_deny.so',
    'auth    required                        pam_permit.so',
    'auth    optional                        pam_cap.so',
    'EOF',
    'grep -c faillock /etc/pam.d/common-auth',
  ].join('\n'), [/^2$/m]),
  linux('ch06-faillock-attaque', 'PC-PIRATE', `for p in a1 b2 c3 d4 e5 f6 g7 h8 i9 j0 ${JULIEN_PHRASE}; do sshpass -p "$p" ssh -o StrictHostKeyChecking=no julien@${s.clinic} true && echo "Trouvé : $p" || echo "Refusé : $p"; done`, [
    /^Refusé : a1$/m, /^Refusé : j0$/m, new RegExp(`^Refusé : ${JULIEN_PHRASE}$`, 'm'),
  ], { forbids: [/^Trouvé/m] }),
  linux('ch06-faillock-reset', 'SRV-TILLEULS', 'faillock --user julien\nfaillock --user julien --reset\nfaillock --user julien', [
    new RegExp(`^julien:\\nWhen +Type +Source +Valid\\n(\\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d:\\d\\d RHOST ${dotted(i.attacker)} +V\\n){4}\\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d:\\d\\d RHOST ${dotted(i.attacker)} +V\\njulien:\\nWhen +Type +Source +Valid$`, 'm'),
  ]),
  linux('ch07-chgrp', 'SRV-TILLEULS', 'cd /srv/dossiers\nchgrp veto patients.csv\nls -l patients.csv', [/^-rw-rw-rw- 1 root veto \d+ .* patients\.csv$/m]),
  linux('ch07-chmod-symbolique', 'SRV-TILLEULS', 'chmod o-rw patients.csv\nls -l patients.csv', [/^-rw-rw---- 1 root veto \d+ .* patients\.csv$/m]),
  linux('ch07-verification', 'SRV-TILLEULS', 'sudo -u julien head -n 2 /srv/dossiers/patients.csv\nsudo -u nobody head -n 2 /srv/dossiers/patients.csv', [
    /^1;Moka;chat;/m, /^head: cannot open '\/srv\/dossiers\/patients\.csv' for reading: Permission denied$/m,
  ]),
  linux('ch07-stat', 'SRV-TILLEULS', "stat -c '%a %U %G %n' /srv/dossiers/patients.csv /etc/passwd /etc/shadow", [/^660 root veto \/srv\/dossiers\/patients\.csv\n644 root root \/etc\/passwd\n640 root shadow \/etc\/shadow$/m]),
  linux('ch07-dossier', 'SRV-TILLEULS', 'ls -ld /srv/dossiers', [/^drwxr-xr-x 2 root root \d+ .*\/srv\/dossiers\b/m]),
  linux('ch07-dossier-ferme', 'SRV-TILLEULS', 'chgrp veto /srv/dossiers\nchmod 750 /srv/dossiers\nls -ld /srv/dossiers\nsudo -u nobody ls /srv/dossiers', [
    /^drwxr-x--- 2 root veto \d+ .*\/srv\/dossiers\b/m, /^ls: cannot open directory '\/srv\/dossiers': Permission denied$/m,
  ]),
  linux('ch07-umask', 'SRV-TILLEULS', 'umask\ntouch /tmp/essai.txt\nmkdir /tmp/essai.d\nls -ld /tmp/essai.txt /tmp/essai.d', [/^0022$/m, /^drwxr-xr-x 2 root root .*\/tmp\/essai\.d\b/m, /^-rw-r--r-- 1 root root .* \/tmp\/essai\.txt$/m]),
  linux('ch07-suid', 'SRV-TILLEULS', "stat -c '%A %a %U %n' /usr/bin/passwd", [/^-rwsr-xr-x 4755 root \/usr\/bin\/passwd$/m]),
  linux('ch07-tmp', 'SRV-TILLEULS', 'ls -ld /tmp', [/^drwxrwxrwt \d+ root root .*\/tmp\b/m]),
  linux('ch07-acl', 'SRV-TILLEULS', 'echo "samedi : Julien, dimanche : Camille" > /srv/planning.txt\nchown camille:camille /srv/planning.txt\nchmod 600 /srv/planning.txt\nsudo -u stagiaire cat /srv/planning.txt\nsetfacl -m u:stagiaire:r /srv/planning.txt\nsudo -u stagiaire cat /srv/planning.txt\ngetfacl /srv/planning.txt\nls -l /srv/planning.txt', [
    /Permission denied[\s\S]*samedi : Julien/, /^user:stagiaire:r--$/m, /^group::---$/m, /^mask::r--$/m, /^-rw-r-----\+ 1 camille camille .* \/srv\/planning\.txt$/m,
  ]),
  linux('ch07-acl-masque', 'SRV-TILLEULS', 'chmod 600 /srv/planning.txt\ngetfacl -c -p /srv/planning.txt\nsudo -u stagiaire cat /srv/planning.txt', [
    /^user:stagiaire:r--\s+#effective:---$/m, /^mask::---$/m, /Permission denied/,
  ]),
  linux('ch07-acl-fin', 'SRV-TILLEULS', 'setfacl -b /srv/planning.txt\nls -l /srv/planning.txt\nrm /srv/planning.txt', [/^-rw------- 1 camille camille /m]),
  linux('ch07-final', 'SRV-TILLEULS', 'chmod 2770 /srv/dossiers\nchmod 660 /srv/dossiers/patients.csv\nls -ld /srv/dossiers\nls -l /srv/dossiers', [/^drwxrws--- 2 root veto .*\/srv\/dossiers\b/m, /^-rw-rw---- 1 root veto .* patients\.csv$/m]),
  linuxAs('julien', 'ch07-sgid-julien', 'SRV-TILLEULS', 'touch /srv/dossiers/consultation-moka.txt\nls -l /srv/dossiers/consultation-moka.txt', [/^-rw-rw-r-- 1 julien veto 0 .* \/srv\/dossiers\/consultation-moka\.txt$/m]),
  linuxAs('camille', 'ch08-camille-sudo', 'SRV-TILLEULS', `head -n 1 /etc/shadow\nsudo head -n 1 /etc/shadow`, [
    /^head: cannot open '\/etc\/shadow' for reading: Permission denied$/m, /^root:\$6\$/m,
  ], { typed: CAMILLE_PASSWORD }),
  linuxAs('julien', 'ch08-julien-refuse', 'SRV-TILLEULS', `sudo head -n 1 /etc/shadow`, [/^julien is not in the sudoers file\. {2}This incident will be reported\.$/m], { forbids: [/^root:/m], typed: JULIEN_PHRASE }),
  linux('ch08-journal', 'SRV-TILLEULS', "grep 'COMMAND=' /var/log/auth.log | tail -n 2", [
    /sudo: +camille : TTY=pts\/\d+ ; PWD=\/home\/camille ; USER=root ; COMMAND=\/usr\/bin\/head -n 1 \/etc\/shadow$/m,
    /sudo: +julien : user NOT in sudoers ; TTY=pts\/\d+ ; PWD=\/home\/julien ; USER=root ; COMMAND=\/usr\/bin\/head -n 1 \/etc\/shadow$/m,
  ]),
  linuxAs('camille', 'ch08-sudoers', 'SRV-TILLEULS', "sudo grep -Ev '^#|^$' /etc/sudoers", [
    /^Defaults\tsecure_path="\/usr\/local\/sbin:/m, /^Defaults\tuse_pty$/m, /^%admin ALL=\(ALL\) ALL$/m, /^%sudo\tALL=\(ALL:ALL\) ALL$/m, /^@includedir \/etc\/sudoers\.d$/m,
  ]),
  linux('ch08-which', 'SRV-TILLEULS', 'which systemctl', [/^\/usr\/bin\/systemctl$/m]),
  linux('ch08-regle-julien', 'SRV-TILLEULS', "echo 'julien ALL=(root) /usr/bin/systemctl restart nginx, /usr/bin/systemctl status nginx' > /etc/sudoers.d/julien-web\nchmod 440 /etc/sudoers.d/julien-web\nvisudo -c", [/^\/etc\/sudoers: parsed OK\n\/etc\/sudoers\.d\/README: parsed OK\n\/etc\/sudoers\.d\/julien-web: parsed OK$/m]),
  linuxAs('julien', 'ch08-julien-liste', 'SRV-TILLEULS', `sudo -l`, [
    /^ {4}secure_path=\/usr\/local\/sbin\\:/m, /^User julien may run the following commands on srv-tilleuls:\n {4}\(root\) \/usr\/bin\/systemctl restart nginx, \/usr\/bin\/systemctl status nginx$/m,
  ], { typed: JULIEN_PHRASE }),
  linuxAs('julien', 'ch08-julien-essaie', 'SRV-TILLEULS', `sudo systemctl restart nginx\nsudo head -n 1 /etc/shadow\nsudo systemctl stop nginx`, [
    /^Sorry, user julien is not allowed to execute '\/usr\/bin\/head -n 1 \/etc\/shadow' as root on srv-tilleuls\.$/m,
    /^Sorry, user julien is not allowed to execute '\/usr\/bin\/systemctl stop nginx' as root on srv-tilleuls\.$/m,
  ], { forbids: [/^root:/m], typed: JULIEN_PHRASE }),
  linuxAs('camille', 'ch08-redirection', 'SRV-TILLEULS', `sudo echo "${s.backup} srv-sauvegarde" >> /etc/hosts`, [/^-bash: \/etc\/hosts: Permission denied$/m]),
  linuxAs('camille', 'ch08-tee', 'SRV-TILLEULS', `echo "${s.backup} srv-sauvegarde" | sudo tee -a /etc/hosts > /dev/null\ntail -n 1 /etc/hosts`, [
    new RegExp(`^${dotted(s.backup)} srv-sauvegarde$`, 'm'),
  ]),
  linux('ch09-find-stagiaire', 'SRV-TILLEULS', 'find / -user stagiaire 2>/dev/null', [/^\/home\/stagiaire$/m, /^\/home\/stagiaire\/\.bashrc$/m], { forbids: [/^\/(srv|tmp|var)\//m] }),
  linux('ch09-userdel', 'SRV-TILLEULS', 'who\nuserdel -r stagiaire\nid stagiaire\nfind / -nouser 2>/dev/null', [
    /^root {5}tty1 /m, /^userdel: stagiaire mail spool \(\/var\/mail\/stagiaire\) not found$/m, /^id: ‘stagiaire’: no such user$/m,
  ], { forbids: [/^\//m] }),
  linux('ch09-sans-mot-de-passe', 'SRV-TILLEULS', "awk -F: '$2 == \"\"' /etc/shadow", [/^$/], { forbids: [/:/] }),
  linux('ch09-passwd-sa', 'SRV-TILLEULS', "passwd -Sa | grep -E '^(root|daemon|www-data|camille|julien|lea) '", [
    /^root P /m, /^daemon L /m, /^www-data L /m, /^camille P /m, /^julien P /m, /^lea P 01\/01\/1970 /m,
  ]),
  linux('ch09-uid0', 'SRV-TILLEULS', "awk -F: '$3 == 0' /etc/passwd", [/^root:x:0:0:root:\/root:\/bin\/bash$/m], { forbids: [/^(?!root:)[^:\n]+:x:0:/m] }),
  linux('ch09-sudo-camille', 'SRV-TILLEULS', 'sudo -l -U camille', [/^User camille may run the following commands on srv-tilleuls:\n {4}\(ALL : ALL\) ALL$/m]),
  linux('ch09-passwd-l-root', 'SRV-TILLEULS', 'passwd -l root\npasswd -S root', [/^passwd: password expiry information changed\.$/m, /^root L /m]),
  linux('ch09-pirate-root', 'PC-PIRATE', `sshpass -p ${ROOT_PASSWORD} ssh -o StrictHostKeyChecking=no root@${s.clinic} hostname`, [/^Permission denied, please try again\.$/m], { forbids: [/^srv-tilleuls$/m] }),
  linuxAs('camille', 'ch09-camille-root', 'SRV-TILLEULS', `sudo whoami`, [/^root$/m], { typed: CAMILLE_PASSWORD }),
  linux('ch09-umask', 'SRV-TILLEULS', "sed -i 's/^UMASK\\t\\t022/UMASK\\t\\t027/' /etc/login.defs\ngrep '^UMASK' /etc/login.defs", [/^UMASK\t\t027$/m]),
  linux('ch09-umask-julien', 'SRV-TILLEULS', "su - julien -c 'umask; touch /tmp/note-julien.txt; ls -l /tmp/note-julien.txt'", [/^0007$/m, /^-rw-rw---- 1 julien julien 0 .*\/tmp\/note-julien\.txt/m]),
];
