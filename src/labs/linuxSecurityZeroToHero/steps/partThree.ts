import type { TutorialStep } from '@/labs/tutorial/engine';
import { STAFF, TILLEULS } from '../plan';
import { dotted, linux, linuxAs } from './builders';

const { offices: o } = TILLEULS;
const CAMILLE_PASSWORD = STAFF.find((member) => member.login === 'camille')?.password ?? '';

export const PART_THREE_STEPS: readonly TutorialStep[] = [
  linux('ch10-ecoute', 'SRV-TILLEULS', 'ss -tlnp | grep :22', [/0\.0\.0\.0:22 .*"sshd"/, /\[::\]:22 .*"sshd"/]),
  linux('ch10-empreinte-serveur', 'SRV-TILLEULS', 'ls /etc/ssh/*.pub\nssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub', [/ssh_host_ed25519_key\.pub/, /^256 SHA256:\S{43} root@\S+ \(ED25519\)$/m], {
    capture: { EMPREINTE: /^256 (SHA256:\S{43}) /m },
  }),
  linux('ch10-premiere-fois', 'SRV-SAUVEGARDE', 'ssh -o StrictHostKeyChecking=yes camille@srv-tilleuls', [
    /^No ED25519 host key is known for srv-tilleuls and you have requested strict checking\.\nHost key verification failed\.$/m,
  ]),
  linux('ch10-known-hosts', 'PC-ADMIN', 'ssh-keygen -F srv-tilleuls -l', [/^# Host srv-tilleuls found: line \d+ ?$/m, /^srv-tilleuls ED25519 SHA256:\S{43}$/m]),
  linux('ch10-commande', 'PC-ADMIN', `sshpass -p ${CAMILLE_PASSWORD} ssh camille@srv-tilleuls 'hostname; whoami; uptime'`, [/^srv-tilleuls\ncamille\n.* up .*load average/m]),
  linux('ch10-config', 'SRV-TILLEULS', "grep -Ev '^#|^$' /etc/ssh/sshd_config", [/^Include \/etc\/ssh\/sshd_config\.d\/\*\.conf$/m, /^PermitRootLogin yes$/m, /^UsePAM yes$/m], { forbids: [/^PasswordAuthentication/m] }),
  linux('ch10-journal', 'SRV-TILLEULS', `grep 'Accepted password for camille from ${dotted(o.admin)}' /var/log/auth.log | tail -n 1`, [new RegExp(`sshd\\[\\d+\\]: Accepted password for camille from ${dotted(o.admin)} port \\d+ ssh2$`, 'm')]),
  linuxAs('user', 'ch11-qui', 'PC-ADMIN', 'whoami\nls -la ~/.ssh', [/^user$/m, /No such file or directory/]),
  linuxAs('user', 'ch11-keygen', 'PC-ADMIN', "ssh-keygen -t ed25519 -N 'Le chat de Moka dort au soleil' -C camille@pc-admin -f ~/.ssh/id_ed25519", [/^Created directory '\/home\/user\/\.ssh'\.$/m, /^Your identification has been saved in \/home\/user\/\.ssh\/id_ed25519$/m, /^SHA256:\S{43} camille@pc-admin$/m]),
  linuxAs('user', 'ch11-cles', 'PC-ADMIN', 'ls -l ~/.ssh\ncat ~/.ssh/id_ed25519.pub', [/^-rw------- .* id_ed25519\b/m, /^-rw-r--r-- .* id_ed25519\.pub\b/m, /^ssh-ed25519 AAAA\S+ camille@pc-admin$/m]),
  linuxAs('user', 'ch11-copy-id', 'PC-ADMIN', `sshpass -p ${CAMILLE_PASSWORD} ssh-copy-id -i ~/.ssh/id_ed25519.pub camille@srv-tilleuls`, [/^Number of key\(s\) added: 1$/m]),
  linuxAs('camille', 'ch11-authorized-keys', 'SRV-TILLEULS', 'ls -ld ~/.ssh\nls -l ~/.ssh\ncat ~/.ssh/authorized_keys', [/^drwx------ .*\/home\/camille\/\.ssh\b/m, /^-rw------- .* authorized_keys\b/m, /^ssh-ed25519 AAAA\S+ camille@pc-admin$/m]),
  linuxAs('user', 'ch11-sans-agent', 'PC-ADMIN', 'ssh camille@srv-tilleuls hostname', [/^Enter passphrase for key '\/home\/user\/\.ssh\/id_ed25519': $/m, /^srv-tilleuls$/m], { typed: 'Le chat de Moka dort au soleil' }),
  linuxAs('user', 'ch11-agent', 'PC-ADMIN', 'eval $(ssh-agent)\nssh-add ~/.ssh/id_ed25519\nssh-add -l\nssh camille@srv-tilleuls hostname', [/^Agent pid \d+$/m, /^Identity added: \/home\/user\/\.ssh\/id_ed25519 \(camille@pc-admin\)$/m, /^256 SHA256:\S{43} camille@pc-admin \(ED25519\)$/m, /^srv-tilleuls$/m], { typed: 'Le chat de Moka dort au soleil' }),
];
