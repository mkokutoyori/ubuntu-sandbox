import type { TutorialStep } from '@/labs/tutorial/engine';
import { STAFF, TILLEULS } from '../plan';
import { administrator, dotted, linux, linuxAs, powershell } from './builders';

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
  linux('ch10-commande', 'PC-ADMIN', `sshpass -p ${CAMILLE_PASSWORD} ssh -o StrictHostKeyChecking=no camille@srv-tilleuls 'hostname; whoami; uptime'`, [/^srv-tilleuls\ncamille\n.* up .*load average/m]),
  linux('ch10-config', 'SRV-TILLEULS', "grep -Ev '^#|^$' /etc/ssh/sshd_config", [/^Include \/etc\/ssh\/sshd_config\.d\/\*\.conf$/m, /^PermitRootLogin yes$/m, /^UsePAM yes$/m], { forbids: [/^PasswordAuthentication/m] }),
  linux('ch10-journal', 'SRV-TILLEULS', `grep 'Accepted password for camille from ${dotted(o.admin)}' /var/log/auth.log | tail -n 1`, [new RegExp(`sshd\\[\\d+\\]: Accepted password for camille from ${dotted(o.admin)} port \\d+ ssh2$`, 'm')]),
  linuxAs('user', 'ch11-qui', 'PC-ADMIN', 'whoami\nls -la ~/.ssh', [/^user$/m, /No such file or directory/]),
  linuxAs('user', 'ch11-keygen', 'PC-ADMIN', "ssh-keygen -t ed25519 -N 'Le chat de Moka dort au soleil' -C camille@pc-admin -f ~/.ssh/id_ed25519", [/^Created directory '\/home\/user\/\.ssh'\.$/m, /^Your identification has been saved in \/home\/user\/\.ssh\/id_ed25519$/m, /^SHA256:\S{43} camille@pc-admin$/m]),
  linuxAs('user', 'ch11-cles', 'PC-ADMIN', 'ls -l ~/.ssh\ncat ~/.ssh/id_ed25519.pub', [/^-rw------- .* id_ed25519\b/m, /^-rw-r--r-- .* id_ed25519\.pub\b/m, /^ssh-ed25519 AAAA\S+ camille@pc-admin$/m]),
  linuxAs('user', 'ch11-copy-id', 'PC-ADMIN', `sshpass -p ${CAMILLE_PASSWORD} ssh-copy-id -o StrictHostKeyChecking=no -i ~/.ssh/id_ed25519.pub camille@srv-tilleuls`, [/^Number of key\(s\) added: 1$/m]),
  linuxAs('camille', 'ch11-authorized-keys', 'SRV-TILLEULS', 'ls -ld ~/.ssh\nls -l ~/.ssh\ncat ~/.ssh/authorized_keys', [/^drwx------ .*\/home\/camille\/\.ssh\b/m, /^-rw------- .* authorized_keys\b/m, /^ssh-ed25519 AAAA\S+ camille@pc-admin$/m]),
  linuxAs('user', 'ch11-sans-agent', 'PC-ADMIN', 'ssh camille@srv-tilleuls hostname', [/^Enter passphrase for key '\/home\/user\/\.ssh\/id_ed25519': $/m, /^srv-tilleuls$/m], { typed: 'Le chat de Moka dort au soleil' }),
  linuxAs('user', 'ch11-agent', 'PC-ADMIN', 'eval $(ssh-agent)\nssh-add ~/.ssh/id_ed25519\nssh-add -l\nssh camille@srv-tilleuls hostname', [/^Agent pid \d+$/m, /^Identity added: \/home\/user\/\.ssh\/id_ed25519 \(camille@pc-admin\)$/m, /^256 SHA256:\S{43} camille@pc-admin \(ED25519\)$/m, /^srv-tilleuls$/m], { typed: 'Le chat de Moka dort au soleil' }),
  linux('ch12-effectif', 'SRV-TILLEULS', "sshd -T | grep -Ei '^(permitrootlogin|passwordauthentication|pubkeyauthentication|kbdinteractiveauthentication|maxauthtries|logingracetime|x11forwarding|allowusers)'", [/^permitrootlogin yes$/m, /^passwordauthentication yes$/m, /^maxauthtries 6$/m, /^logingracetime 120$/m], { forbids: [/^allowusers/m] }),
  linux('ch12-faute', 'SRV-TILLEULS', "tee /etc/ssh/sshd_config.d/10-tilleuls.conf <<'EOF'\nPermitRootLogn no\nEOF\nsshd -t\necho $?", [/^\/etc\/ssh\/sshd_config\.d\/10-tilleuls\.conf: line 1: Bad configuration option: PermitRootLogn$/m, /^\/etc\/ssh\/sshd_config\.d\/10-tilleuls\.conf: terminating, 1 bad configuration options\n255$/m]),
  linux('ch12-filet', 'SRV-TILLEULS', 'systemctl reload ssh\njournalctl -u ssh -n 4 --no-pager\nsystemctl is-active ssh', [
    /^Job for ssh\.service failed\.$/m,
    /sshd\[\d+\]: \/etc\/ssh\/sshd_config\.d\/10-tilleuls\.conf: line 1: Bad configuration option: PermitRootLogn$/m,
    /systemd\[1\]: ssh\.service: Control process exited, code=exited, status=255\/EXCEPTION$/m,
    /systemd\[1\]: Reload failed for OpenBSD Secure Shell server\.$/m,
    /^active$/m,
  ]),
  linux('ch12-fichier', 'SRV-TILLEULS', "tee /etc/ssh/sshd_config.d/10-tilleuls.conf <<'EOF'\nPermitRootLogin no\nPasswordAuthentication no\nKbdInteractiveAuthentication no\nMaxAuthTries 3\nLoginGraceTime 30\nX11Forwarding no\nAllowUsers camille julien\nEOF\nsshd -t\necho $?\nsystemctl reload ssh\nsystemctl is-active ssh", [/^0\nactive$/m]),
  linux('ch12-verif', 'SRV-TILLEULS', "sshd -T | grep -Ei '^(permitrootlogin|passwordauthentication|maxauthtries|logingracetime|x11forwarding|allowusers)'", [/^permitrootlogin no$/m, /^passwordauthentication no$/m, /^maxauthtries 3$/m, /^logingracetime 30$/m, /^x11forwarding no$/m, /^allowusers camille\nallowusers julien$/m]),
  linux('ch12-pirate', 'PC-PIRATE', 'ssh -o StrictHostKeyChecking=no root@192.168.20.10', [/^root@192\.168\.20\.10: Permission denied \(publickey\)\.$/m]),
  linuxAs('user', 'ch12-camille', 'PC-ADMIN', 'ssh camille@srv-tilleuls hostname', [/^srv-tilleuls$/m], { typed: 'Le chat de Moka dort au soleil' }),
  linuxAs('user', 'ch12-mdp', 'PC-ADMIN', `sshpass -p ${CAMILLE_PASSWORD} ssh -o StrictHostKeyChecking=no -o PubkeyAuthentication=no camille@srv-tilleuls hostname`, [/^camille@srv-tilleuls: Permission denied \(publickey\)\.$/m], { forbids: [/^srv-tilleuls$/m] }),
  linux('ch12-lea', 'SRV-SAUVEGARDE', 'ssh -o StrictHostKeyChecking=no lea@srv-tilleuls', [/^lea@srv-tilleuls: Permission denied \(publickey\)\.$/m]),
  linux('ch12-journal', 'SRV-TILLEULS', 'grep sshd /var/log/auth.log | tail -n 8', [/Accepted publickey for camille from 192\.168\.10\.10 port \d+ ssh2: ED25519 SHA256:/, /Connection closed by authenticating user camille 192\.168\.10\.10 port \d+ \[preauth\]/, /User lea from 192\.168\.20\.20 not allowed because not listed in AllowUsers/, /Connection closed by invalid user lea 192\.168\.20\.20 port \d+ \[preauth\]/]),
  linux('ch13-installe', 'SRV-TILLEULS', 'apt install -y fail2ban\nsystemctl is-active fail2ban', [/^Setting up fail2ban \(0\.11\.2-6\) \.\.\.$/m, /^active$/m], { advanceMs: 2 * 3600 * 1000 }),
  linux('ch13-fichiers', 'SRV-TILLEULS', 'ls /etc/fail2ban /etc/fail2ban/jail.d\ncat /etc/fail2ban/jail.d/defaults-debian.conf', [/jail\.conf/, /^defaults-debian\.conf$/m, /^\[sshd\]\nenabled = true$/m], { forbids: [/jail\.local/] }),
  linux('ch13-defauts', 'SRV-TILLEULS', "grep -E '^(bantime|findtime|maxretry) ' /etc/fail2ban/jail.conf | head -n 3", [/^bantime {2}= 10m\nfindtime {2}= 10m\nmaxretry = 5$/m]),
  linux('ch13-status', 'SRV-TILLEULS', 'fail2ban-client status\nfail2ban-client status sshd', [/^`- Jail list:\tsshd$/m, /^\| {2}`- File list:\t\/var\/log\/auth\.log$/m, /^ {3}`- Banned IP list:\t$/m]),
  linux('ch13-local', 'SRV-TILLEULS', "tee /etc/fail2ban/jail.local <<'EOF'\n[DEFAULT]\nbantime  = 1h\nfindtime = 10m\nmaxretry = 3\nignoreip = 127.0.0.1/8 ::1 192.168.10.0/24\nEOF\nsystemctl restart fail2ban\nfail2ban-client get sshd bantime\nfail2ban-client get sshd maxretry\nfail2ban-client get sshd ignoreip", [/^3600\n3\nThese IP addresses\/networks are ignored:\n\|- 127\.0\.0\.1\/8\n\|- ::1\n`- 192\.168\.10\.0\/24$/m]),
  linux('ch13-attaque', 'PC-PIRATE', 'for compte in admin test oracle; do ssh -o BatchMode=yes $compte@192.168.20.10; done\nssh -o BatchMode=yes admin@192.168.20.10', [/^oracle@192\.168\.20\.10: Permission denied \(publickey\)\.$/m, /^ssh: connect to host 192\.168\.20\.10 port 22: Connection refused$/m]),
  linux('ch13-constat', 'SRV-TILLEULS', 'fail2ban-client status sshd\ntail -n 4 /var/log/fail2ban.log\niptables -L f2b-sshd -n', [/^ {3}`- Banned IP list:\t203\.0\.113\.66$/m, /INFO {4}\[sshd\] Found 203\.0\.113\.66 - /, /NOTICE {2}\[sshd\] Ban 203\.0\.113\.66$/m, /^REJECT +all +-- +203\.0\.113\.66 +0\.0\.0\.0\/0 +reject-with icmp-port-unreachable$/m]),
  linuxAs('user', 'ch13-epargne', 'PC-ADMIN', 'for compte in admin test oracle guest; do ssh -o BatchMode=yes $compte@srv-tilleuls; done', [/^guest@srv-tilleuls: Permission denied \(publickey\)\.$/m], { forbids: [/Connection refused/] }),
  linux('ch13-ignore', 'SRV-TILLEULS', "grep Ignore /var/log/fail2ban.log\nfail2ban-client status sshd | grep 'Banned IP'", [/INFO {4}\[sshd\] Ignore 192\.168\.10\.10 by ip$/m, /^ {3}`- Banned IP list:\t203\.0\.113\.66$/m]),
  linux('ch13-unban', 'SRV-TILLEULS', 'fail2ban-client set sshd unbanip 203.0.113.66\niptables -L f2b-sshd -n\ntail -n 1 /var/log/fail2ban.log', [/^1$/m, /NOTICE {2}\[sshd\] Unban 203\.0\.113\.66$/m], { forbids: [/^REJECT/m] }),
  powershell('ch14-julien-cle', 'PC-ACCUEIL', "ssh-keygen -t ed25519 -N 'Le facteur sonne toujours deux fois' -C julien@pc-accueil -f $HOME\\.ssh\\id_ed25519\nGet-Content $HOME\\.ssh\\id_ed25519.pub", [
    /^Your identification has been saved in C:\\Users\\User\\\.ssh\\id_ed25519$/m, /^ssh-ed25519 AAAA\S+ julien@pc-accueil$/m,
  ], { capture: { CLE_JULIEN: /^(ssh-ed25519 \S+ julien@pc-accueil)$/m } }),
  linux('ch14-julien-pose', 'SRV-TILLEULS', "install -d -m 700 -o julien -g julien /home/julien/.ssh\necho '$CLE_JULIEN' >> /home/julien/.ssh/authorized_keys\nchown julien:julien /home/julien/.ssh/authorized_keys\nchmod 600 /home/julien/.ssh/authorized_keys\nls -la /home/julien/.ssh", [
    /^drwx------ 2 julien julien .*\.\S*$/m, /^-rw------- 1 julien julien .* authorized_keys\b/m,
  ]),
  administrator('ch14-agent', 'PC-ACCUEIL', 'Get-Service ssh-agent\nSet-Service ssh-agent -StartupType Manual\nStart-Service ssh-agent\nGet-Service ssh-agent', [
    /^Stopped\s+ssh-agent\s+OpenSSH Authentication Agent/m, /^Running\s+ssh-agent\s+OpenSSH Authentication Agent/m,
  ]),
  powershell('ch14-julien-entre', 'PC-ACCUEIL', 'ssh-add $HOME\\.ssh\\id_ed25519\nssh-add -l\nssh -o StrictHostKeyChecking=accept-new julien@srv-tilleuls hostname', [
    /^Identity added: C:\\Users\\User\\\.ssh\\id_ed25519 \(julien@pc-accueil\)$/m, /^256 SHA256:\S{43} julien@pc-accueil \(ED25519\)$/m, /^srv-tilleuls$/m,
  ], { typed: 'Le facteur sonne toujours deux fois' }),
  linux('ch14-banniere', 'SRV-TILLEULS', "tee /etc/issue.net <<'EOF'\nClinique veterinaire des Tilleuls : acces reserve au personnel.\nToute connexion est journalisee. Un acces non autorise est un delit\n(article 323-1 du Code penal).\nEOF", [/^\(article 323-1 du Code penal\)\.$/m]),
  linux('ch14-additif', 'SRV-TILLEULS', "tee /etc/ssh/sshd_config.d/20-essai.conf <<'EOF'\nAllowUsers camille@192.168.10.*\nEOF\nsshd -T | grep -i '^allowusers'\nrm /etc/ssh/sshd_config.d/20-essai.conf", [
    /^allowusers camille\nallowusers julien\nallowusers camille@192\.168\.10\.\*$/m,
  ]),
  linux('ch14-reglages', 'SRV-TILLEULS', "sed -i 's/^AllowUsers .*/AllowUsers camille@192.168.10.* julien@192.168.10.*/' /etc/ssh/sshd_config.d/10-tilleuls.conf\ntee -a /etc/ssh/sshd_config.d/10-tilleuls.conf <<'EOF'\nClientAliveInterval 300\nClientAliveCountMax 2\nBanner /etc/issue.net\nEOF\nsshd -t && systemctl reload ssh\nsshd -T | grep -Ei '^(allowusers|clientalive|banner)'", [
    /^clientaliveinterval 300$/m, /^clientalivecountmax 2$/m, /^banner \/etc\/issue\.net$/m,
    /^allowusers camille@192\.168\.10\.\*\nallowusers julien@192\.168\.10\.\*$/m,
  ], { forbids: [/^allowusers camille$/m] }),
  linuxAs('user', 'ch14-verif-admin', 'PC-ADMIN', 'ssh camille@srv-tilleuls hostname', [/^Clinique veterinaire des Tilleuls : acces reserve au personnel\.$/m, /^srv-tilleuls$/m]),
  linux('ch14-verif-sauvegarde', 'SRV-SAUVEGARDE', 'ssh -o BatchMode=yes camille@srv-tilleuls hostname', [/^camille@srv-tilleuls: Permission denied \(publickey\)\.$/m], { forbids: [/^srv-tilleuls$/m] }),
  linux('ch14-journal', 'SRV-TILLEULS', "grep 'not allowed' /var/log/auth.log | tail -n 1", [/User camille from 192\.168\.20\.20 not allowed because not listed in AllowUsers$/m]),
  linux('ch14-bilan', 'SRV-TILLEULS', "sshd -T | grep -Ei '^(permitrootlogin|passwordauthentication|maxauthtries)'\nfail2ban-client status sshd | head -n 1\nsystemctl is-active ssh fail2ban", [
    /^maxauthtries 3$/m, /^permitrootlogin no$/m, /^passwordauthentication no$/m, /^Status for the jail: sshd$/m, /^active\nactive$/m,
  ]),
];
