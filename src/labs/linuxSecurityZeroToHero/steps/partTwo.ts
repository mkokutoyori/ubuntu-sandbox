import type { TutorialStep } from '@/labs/tutorial/engine';
import { TILLEULS } from '../plan';
import { dotted, linux } from './builders';

const { internet: i } = TILLEULS;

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
];
