import type { TutorialStep } from '@/labs/tutorial/engine';
import { administrator, dotted, ios, linux, linuxAs, powershell } from './builders';
import { TILLEULS } from '../plan';

const CAMILLE_KEY_PHRASE = 'Le chat de Moka dort au soleil';
const LAPTOP_KEY_PHRASE = 'Un train jaune passe sous la pluie';
const ROUTER_PASSWORD = 'Tilleuls-Routeur-2024';

const { tunnel, servers } = TILLEULS;

const VPN_STEPS: readonly TutorialStep[] = [
  linuxAs('user', 'ch30-dehors', 'PORTABLE-CAMILLE', `curl -sko /dev/null -w "%{http_code}\\n" https://${servers.clinic}\nnc -zv -w 2 ${servers.clinic} 22`, [/^200$/m, /port 22 \(tcp\) failed: No route to host$/m]),
  linux('ch30-installer-serveur', 'SRV-TILLEULS', 'apt-get install -y wireguard | tail -n 2', [/^Setting up wireguard /m]),
  linux('ch30-installer-portable', 'PORTABLE-CAMILLE', 'apt-get install -y wireguard | tail -n 2', [/^Setting up wireguard /m]),
  linux('ch30-cles-serveur', 'SRV-TILLEULS', 'cd /etc/wireguard\numask 077\nwg genkey > serveur.key\nwg pubkey < serveur.key > serveur.pub\nls -l\ncat serveur.pub', [/^-rw------- 1 root root 45 .* serveur\.key$/m], { capture: { SERVEUR: /^([A-Za-z0-9+/]{43}=)$/m } }),
  linux('ch30-cles-portable', 'PORTABLE-CAMILLE', 'cd /etc/wireguard\numask 077\nwg genkey > portable.key\nwg pubkey < portable.key > portable.pub\ncat portable.pub', [/^[A-Za-z0-9+/]{43}=$/m], { capture: { PORTABLE: /^([A-Za-z0-9+/]{43}=)$/m } }),
  linux('ch30-conf-serveur', 'SRV-TILLEULS', `cat > wg0.conf <<FIN
[Interface]
Address = ${tunnel.server}/${tunnel.prefix}
ListenPort = 51820
PrivateKey = $(cat serveur.key)

[Peer]
# Portable de Camille
PublicKey = $PORTABLE
AllowedIPs = ${tunnel.laptop}/32
FIN
ls -l wg0.conf`, [/^-rw------- 1 root root \d+ .* wg0\.conf$/m]),
  linux('ch30-demarrer-serveur', 'SRV-TILLEULS', 'umask 027\nsystemctl enable --now wg-quick@wg0\nip -br address show wg0\nwg', [/^wg0 +UNKNOWN +10\.8\.0\.1\/24/m, /listening port: 51820$/m, /allowed ips: 10\.8\.0\.2\/32$/m]),
  linux('ch30-ufw', 'SRV-TILLEULS', "ufw allow 51820/udp comment 'WireGuard'\nufw allow in on wg0 from 10.8.0.2 to any port 22 proto tcp comment 'SSH par le tunnel'\nufw status", [/^51820\/udp +ALLOW +Anywhere +# WireGuard$/m, /^22\/tcp on wg0 +ALLOW +10\.8\.0\.2 +# SSH par le tunnel$/m]),
  ios('ch30-routeur', 'R-TILLEULS', `enable\nconfigure terminal\nip access-list extended DEPUIS-INTERNET\n27 permit udp any host ${servers.clinic} eq 51820\nend\nshow access-lists DEPUIS-INTERNET\nwrite memory`, [/27 permit udp any host 192\.168\.20\.10 eq 51820/], { typed: ROUTER_PASSWORD }),
  linux('ch30-conf-portable', 'PORTABLE-CAMILLE', `cat > wg0.conf <<FIN
[Interface]
Address = ${tunnel.laptop}/${tunnel.prefix}
PrivateKey = $(cat portable.key)

[Peer]
# Clinique des Tilleuls
PublicKey = $SERVEUR
Endpoint = ${servers.clinic}:51820
AllowedIPs = 10.8.0.0/24
FIN
wg-quick up wg0`, [/^\[#\] ip link add wg0 type wireguard$/m, /^\[#\] ip link set mtu \d+ up dev wg0$/m]),
  linux('ch30-ping', 'PORTABLE-CAMILLE', `ping -c 3 ${tunnel.server}\nwg`, [/3 received, 0% packet loss/, /latest handshake: /m, /transfer: .* received, .* sent$/m]),
  linux('ch30-ecoute-lancer', 'SRV-TILLEULS', 'cd\ntcpdump -nn -i eth0 udp port 51820 -c 4 -w /root/tunnel.pcap &', [/^\[1\] \d+$/m]),
  linux('ch30-ecoute-parler', 'PORTABLE-CAMILLE', `ping -c 2 -p 4d6f6b61 ${tunnel.server}`, [/0% packet loss/]),
  linux('ch30-ecoute-lire', 'SRV-TILLEULS', 'tcpdump -nn -r /root/tunnel.pcap\ntcpdump -nn -X -r /root/tunnel.pcap | grep -c Moka\nrm /root/tunnel.pcap', [/IP 203\.0\.113\.50\.\d+ > 192\.168\.20\.10\.51820: UDP, length 128$/m, /^0$/m]),
  linux('ch30-silence', 'PC-PIRATE', `nmap -sU -p 51820 ${servers.clinic}`, [/^51820\/udp open\|filtered/m]),
  linuxAs('user', 'ch30-cle-ssh', 'PORTABLE-CAMILLE', `ssh-keygen -t ed25519 -C camille@portable -f ~/.ssh/id_ed25519\ncat ~/.ssh/id_ed25519.pub`, [/^ssh-ed25519 \S+ camille@portable$/m], { typed: `${LAPTOP_KEY_PHRASE}\n${LAPTOP_KEY_PHRASE}`, capture: { CLE_PORTABLE: /^(ssh-ed25519 \S+ camille@portable)$/m } }),
  linuxAs('user', 'ch30-autoriser', 'PC-ADMIN', `ssh camille@srv-tilleuls "echo 'from=\\"${tunnel.laptop}\\" $CLE_PORTABLE' >> .ssh/authorized_keys; cut -c 1-60 .ssh/authorized_keys"`, [/^from="10\.8\.0\.2" ssh-ed25519 /m], { typed: CAMILLE_KEY_PHRASE }),
  linux('ch30-allowusers', 'SRV-TILLEULS', "sed -i 's/^AllowUsers .*/AllowUsers camille@192.168.10.* julien@192.168.10.* camille@10.8.0.2/' /etc/ssh/sshd_config.d/10-tilleuls.conf\nsshd -t && systemctl reload ssh\nsshd -T | grep -i allowusers", [/^allowusers camille@10\.8\.0\.2$/m]),
  linuxAs('user', 'ch30-entrer', 'PORTABLE-CAMILLE', `ssh -o StrictHostKeyChecking=accept-new camille@${tunnel.server} 'hostname; echo $SSH_CONNECTION'`, [/^srv-tilleuls$/m, new RegExp(`^${dotted(tunnel.laptop)} \\d+ ${dotted(tunnel.server)} 22$`, 'm')], { typed: LAPTOP_KEY_PHRASE }),
  linuxAs('user', 'ch30-direct', 'PORTABLE-CAMILLE', `nc -zv -w 2 ${servers.clinic} 22`, [/failed: No route to host$/m]),
  linux('ch30-demarrage', 'PORTABLE-CAMILLE', 'systemctl enable wg-quick@wg0\nwg-quick down wg0\nsystemctl start wg-quick@wg0\nsystemctl is-active wg-quick@wg0', [/^active$/m]),
];

const BASTION_STEPS: readonly TutorialStep[] = [
  linuxAs('user', 'ch31-trop-loin', 'PORTABLE-CAMILLE', `nc -zv -w 2 ${servers.backup} 22`, [/failed: No route to host$/m]),
  linux('ch31-compte', 'SRV-SAUVEGARDE', `useradd -m -s /bin/bash -c 'Camille Roussel' -G sudo camille
install -d -m 700 -o camille -g camille /home/camille/.ssh
echo 'from="${servers.clinic}" $CLE_PORTABLE' > /home/camille/.ssh/authorized_keys
chown camille:camille /home/camille/.ssh/authorized_keys
chmod 600 /home/camille/.ssh/authorized_keys
ls -l /home/camille/.ssh`, [/^-rw------- 1 camille camille \d+ .* authorized_keys$/m]),
  linuxAs('user', 'ch31-agent', 'PORTABLE-CAMILLE', 'eval "$(ssh-agent)"\nssh-add', [/^Agent pid \d+$/m, /^Identity added: /m], { typed: LAPTOP_KEY_PHRASE }),
  linuxAs('user', 'ch31-saut', 'PORTABLE-CAMILLE', `ssh -o StrictHostKeyChecking=accept-new -J camille@${tunnel.server} camille@${servers.backup} hostname`, [/^srv-sauvegarde$/m]),
  linuxAs('user', 'ch31-config', 'PORTABLE-CAMILLE', `cat > ~/.ssh/config <<'FIN'
Host clinique
    HostName ${tunnel.server}
    User camille

Host sauvegarde
    HostName ${servers.backup}
    User camille
    ProxyJump clinique
FIN
chmod 600 ~/.ssh/config
ssh sauvegarde 'hostname; echo $SSH_CONNECTION'`, [/^srv-sauvegarde$/m, /^192\.168\.20\.10 \d+ 192\.168\.20\.20 22$/m]),
  linux('ch31-traces', 'SRV-SAUVEGARDE', 'grep "Accepted publickey for camille" /var/log/auth.log | tail -n 1', [/Accepted publickey for camille from 192\.168\.20\.10 port \d+ ssh2/]),
  linuxAs('user', 'ch31-rien-ici', 'PORTABLE-CAMILLE', "ssh clinique 'ls -a ~/.ssh; echo \"agent : [$SSH_AUTH_SOCK]\"'", [/^agent : \[\]$/m]),
  linux('ch31-cage', 'SRV-TILLEULS', `useradd -M -d /depot -s /usr/sbin/nologin -c 'Depot des radiographies' radios
install -d -m 755 /srv/radios /etc/ssh/cles
install -d -m 2770 -o radios -g veto /srv/radios/depot
ls -ld /srv/radios /srv/radios/depot`, [/^drwxr-xr-x \d+ root +root .* \/srv\/radios$/m, /^drwxrws--- \d+ radios veto .* \/srv\/radios\/depot$/m]),
  linux('ch31-match', 'SRV-TILLEULS', `cat > /etc/ssh/sshd_config.d/20-radios.conf <<'FIN'
Match User radios
    AuthorizedKeysFile /etc/ssh/cles/%u
    ChrootDirectory /srv/radios
    ForceCommand internal-sftp -d /depot -u 0007
    AllowTcpForwarding no
    PermitTTY no
FIN
sed -i 's/^AllowUsers .*/& radios@192.168.10.20/' /etc/ssh/sshd_config.d/10-tilleuls.conf
sshd -t && systemctl reload ssh
sshd -T -C user=radios,host=pc-accueil,addr=192.168.10.20 | grep -E "^(chroot|force|allowtcp)"`, [/^chrootdirectory \/srv\/radios$/m, /^forcecommand internal-sftp -d \/depot -u 0007$/m, /^allowtcpforwarding no$/m]),
  powershell('ch31-cle-radios', 'PC-ACCUEIL', 'ssh-keygen -t ed25519 -f $HOME\\.ssh\\radios -C radios@pc-accueil\nGet-Content $HOME\\.ssh\\radios.pub', [/^ssh-ed25519 \S+ radios@pc-accueil$/m], { typed: '\n', capture: { CLE_RADIOS: /^(ssh-ed25519 \S+ radios@pc-accueil)$/m } }),
  linux('ch31-poser-cle', 'SRV-TILLEULS', 'echo "restrict $CLE_RADIOS" > /etc/ssh/cles/radios\nchmod 644 /etc/ssh/cles/radios\nls -l /etc/ssh/cles', [/^-rw-r--r-- 1 root root \d+ .* radios$/m]),
  powershell('ch31-deposer', 'PC-ACCUEIL', `Set-Content moka-thorax.txt 'Radiographie de Moka, thorax, profil gauche'
Set-Content depot.txt 'pwd','put moka-thorax.txt','ls -l','cd /etc','get /etc/passwd'
sftp -i $HOME\\.ssh\\radios -b depot.txt radios@srv-tilleuls`, [/moka-thorax\.txt/]),
  powershell('ch31-pas-de-shell', 'PC-ACCUEIL', 'ssh -i $HOME\\.ssh\\radios radios@srv-tilleuls id', [/This service allows sftp connections only\./]),
  linux('ch31-recu', 'SRV-TILLEULS', 'ls -l /srv/radios/depot\ncat /srv/radios/depot/moka-thorax.txt', [/^-rw-r----- 1 radios veto \d+ .* moka-thorax\.txt$/m]),
  linux('ch31-piege', 'SRV-TILLEULS', 'chown radios /srv/radios\nls -ld /srv/radios', [/^drwxr-xr-x 3 radios root /m]),
  powershell('ch31-piege-essai', 'PC-ACCUEIL', 'sftp -i $HOME\\.ssh\\radios -b depot.txt radios@srv-tilleuls', [/^Connection closed$/m]),
  linux('ch31-piege-log', 'SRV-TILLEULS', 'grep chroot /var/log/auth.log | tail -n 1\nchown root /srv/radios', [/bad ownership or modes for chroot directory/]),
];

const CODE_STEPS: readonly TutorialStep[] = [
  linux('ch32-installer', 'SRV-TILLEULS', 'apt-get install -y libpam-google-authenticator | tail -n 2', [/^Setting up libpam-google-authenticator /m]),
  linuxAs('camille', 'ch32-enroler', 'SRV-TILLEULS', 'google-authenticator -t -d -f -r 3 -R 30 -W -C', [/^Your new secret key is: [A-Z2-7]{26}$/m, /^Your emergency scratch codes are:$/m], { capture: { SECRET: /^Your new secret key is: ([A-Z2-7]{26})$/m, SECOURS: /scratch codes are:\n\s+(\d{8})$/m } }),
  linuxAs('camille', 'ch32-fichier', 'SRV-TILLEULS', 'ls -l ~/.google_authenticator\ngrep \'^"\' ~/.google_authenticator', [/^-r-------- 1 camille camille \d+ .* \/home\/camille\/\.google_authenticator$/m, /^" TOTP_AUTH$/m, /^" DISALLOW_REUSE/m, /^" RATE_LIMIT 3 30/m]),
  linux('ch32-telephone', 'PC-ADMIN', 'apt-get install -y oathtool | tail -n 1\noathtool --totp -b $SECRET', [/^\d{6}$/m]),
  linux('ch32-pam', 'SRV-TILLEULS', "sed -i 's/^@include common-auth/auth       required     pam_google_authenticator.so/' /etc/pam.d/sshd\ngrep -n '^auth' /etc/pam.d/sshd", [/^\d+:auth +required +pam_google_authenticator\.so$/m]),
  linux('ch32-sshd', 'SRV-TILLEULS', `cat > /etc/ssh/sshd_config.d/30-code.conf <<'FIN'
Match User camille Address 10.8.0.0/24
    KbdInteractiveAuthentication yes
    AuthenticationMethods publickey,keyboard-interactive
FIN
sshd -t && systemctl reload ssh
sshd -T -C user=camille,host=portable,addr=${tunnel.laptop} | grep -i authenticationmethods
sshd -T -C user=camille,host=pc-admin,addr=192.168.10.10 | grep -i authenticationmethods`, [/^authenticationmethods publickey,keyboard-interactive$/m, /^authenticationmethods any$/m]),
  linux('ch32-code', 'PC-ADMIN', 'oathtool --totp -b $SECRET', [/^\d{6}$/m], { capture: { CODE: /^(\d{6})$/m } }),
  linuxAs('user', 'ch32-entrer', 'PORTABLE-CAMILLE', 'ssh clinique hostname', [/Verification code: /, /^srv-tilleuls$/m], { typed: '$CODE' }),
  linuxAs('user', 'ch32-rejouer', 'PORTABLE-CAMILLE', 'ssh clinique hostname', [/Verification code: /, /Permission denied \(keyboard-interactive\)\./], { typed: '$CODE\n$CODE\n$CODE', forbids: [/^srv-tilleuls$/m] }),
  linux('ch32-journal', 'SRV-TILLEULS', 'grep google_authenticator /var/log/auth.log | tail -n 3', [/Trying to reuse a previously used time-based code/]),
  linuxAs('user', 'ch32-secours', 'PORTABLE-CAMILLE', 'ssh clinique "grep -cE \'^[0-9]{8}$\' ~/.google_authenticator"', [/^4$/m], { typed: '$SECOURS', advanceMs: 60_000 }),
  linuxAs('user', 'ch32-bureau', 'PC-ADMIN', 'ssh camille@srv-tilleuls hostname', [/^srv-tilleuls$/m], { typed: CAMILLE_KEY_PHRASE, forbids: [/Verification code/] }),
];

const CAGE_DIRECTIVES = `[Service]
User=rappels
SupplementaryGroups=veto
UMask=0027
NoNewPrivileges=yes
CapabilityBoundingSet=
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectKernelLogs=yes
ProtectControlGroups=yes
ProtectClock=yes
ProtectHostname=yes
RestrictSUIDSGID=yes
RestrictNamespaces=yes
RestrictRealtime=yes
LockPersonality=yes
MemoryDenyWriteExecute=yes
IPAddressDeny=any
RestrictAddressFamilies=AF_UNIX
SystemCallArchitectures=native
SystemCallFilter=@system-service`;

const SERVICE_STEPS: readonly TutorialStep[] = [
  linux('ch33-programme', 'SRV-TILLEULS', `cat > /usr/local/bin/rappels <<'FIN'
#!/bin/bash
sortie=/var/lib/rappels/a-rappeler.txt
grep vaccin /srv/dossiers/patients.csv | cut -d';' -f2,4,5 > "$sortie"
echo "$(wc -l < "$sortie") rappel a faire"
FIN
chmod 755 /usr/local/bin/rappels
cat > /etc/systemd/system/rappels.service <<'FIN'
[Unit]
Description=Rappels de vaccins

[Service]
Type=oneshot
StateDirectory=rappels
ExecStart=/usr/local/bin/rappels
FIN
systemctl daemon-reload
systemctl start rappels
cat /var/lib/rappels/a-rappeler.txt
journalctl -u rappels -n 3 --no-pager`, [/^Moka;Louise Bernard;06 12 34 56 78$/m, /rappels\[\d+\]: 1 rappel a faire$/m]),
  linux('ch33-note', 'SRV-TILLEULS', 'systemd-analyze security rappels.service --no-pager | tail -n 1\nsystemd-analyze security --no-pager | head -n 12', [/^→ Overall exposure level for rappels\.service: 9\.\d UNSAFE/m]),
  linux('ch33-cobaye', 'SRV-TILLEULS', `cat > /usr/local/bin/cobaye <<'FIN'
#!/bin/bash
id
head -n 1 /etc/shadow
touch /etc/cron.d/porte-derobee && echo "piege pose dans /etc/cron.d"
ls /home/camille
nc -z -w 2 ${servers.backup} 22 && echo "le coffre repond"
true
FIN
chmod 755 /usr/local/bin/cobaye
cat > /etc/systemd/system/cobaye.service <<'FIN'
[Unit]
Description=Cobaye

[Service]
Type=oneshot
ExecStart=/usr/local/bin/cobaye
FIN
systemctl daemon-reload
systemctl start cobaye
journalctl -u cobaye -n 14 --no-pager
rm -f /etc/cron.d/porte-derobee`, [/uid=0\(root\)/, /piege pose dans \/etc\/cron\.d/, /le coffre repond/]),
  linux('ch33-compte', 'SRV-TILLEULS', 'useradd --system --no-create-home --shell /usr/sbin/nologin rappels\ngetent passwd rappels', [/^rappels:x:\d+:\d+::\/home\/rappels:\/usr\/sbin\/nologin$/m]),
  linux('ch33-cage', 'SRV-TILLEULS', `mkdir -p /etc/systemd/system/rappels.service.d
cat > /etc/systemd/system/rappels.service.d/cage.conf <<'FIN'
${CAGE_DIRECTIVES}
FIN
systemctl daemon-reload
rm /var/lib/rappels/a-rappeler.txt
systemctl start rappels
journalctl -u rappels -n 3 --no-pager
ls -l /var/lib/rappels
systemd-analyze security rappels.service --no-pager | tail -n 1`, [/1 rappel a faire$/m, /^-rw-r----- 1 rappels rappels \d+ .* a-rappeler\.txt$/m, /^→ Overall exposure level for rappels\.service: [01]\.\d OK/m]),
  linux('ch33-cobaye-cage', 'SRV-TILLEULS', `mkdir -p /etc/systemd/system/cobaye.service.d
cp /etc/systemd/system/rappels.service.d/cage.conf /etc/systemd/system/cobaye.service.d/
systemctl daemon-reload
systemctl start cobaye
journalctl -u cobaye -n 7 --no-pager
ls /etc/cron.d`, [/uid=\d+\(rappels\) gid=\d+\(rappels\) groups=\d+\(rappels\),1000\(veto\)$/m, /head: cannot open '\/etc\/shadow' for reading: Permission denied/, /touch: cannot touch '\/etc\/cron\.d\/porte-derobee': Read-only file system/], { forbids: [/le coffre repond/] }),
  linux('ch33-piege', 'SRV-TILLEULS', `cp /usr/local/bin/rappels /home/camille/rappels
sed -i 's|/usr/local/bin/rappels|/home/camille/rappels|' /etc/systemd/system/rappels.service
systemctl daemon-reload
systemctl start rappels
systemctl status rappels --no-pager | head -n 8`, [/status=203\/EXEC/]),
  linux('ch33-reparer', 'SRV-TILLEULS', `rm /home/camille/rappels
sed -i 's|/home/camille/rappels|/usr/local/bin/rappels|' /etc/systemd/system/rappels.service
rm -r /etc/systemd/system/cobaye.service /etc/systemd/system/cobaye.service.d /usr/local/bin/cobaye
systemctl daemon-reload
systemctl reset-failed
systemctl start rappels && systemctl show -p Result rappels`, [/^Result=success$/m]),
  linux('ch33-minuterie', 'SRV-TILLEULS', `cat > /etc/systemd/system/rappels.timer <<'FIN'
[Unit]
Description=Rappels de vaccins, chaque lundi matin

[Timer]
OnCalendar=Mon *-*-* 07:30:00
Persistent=true

[Install]
WantedBy=timers.target
FIN
systemctl daemon-reload
systemctl enable --now rappels.timer
systemctl list-timers rappels.timer --no-pager`, [/^Mon 2026-12-28 07:30:00 UTC .* rappels\.timer +rappels\.service$/m]),
];

const FENCE_STEPS: readonly TutorialStep[] = [
  linux('ch34-etat', 'SRV-TILLEULS', 'aa-enabled\naa-status | head -n 14', [/^Yes$/m, /^\d+ profiles are in enforce mode\.$/m, /^ {3}tcpdump$/m]),
  linux('ch34-tcpdump', 'SRV-TILLEULS', 'tcpdump -i lo -c 1 -w /srv/capture\nls -ld /srv\nid -un', [/^tcpdump: \/srv\/capture: Permission denied$/m, /^root$/m]),
  linux('ch34-fiche', 'SRV-TILLEULS', `cat > /usr/local/bin/fiche <<'FIN'
#!/bin/bash
echo "Recherche : $1"
grep -i $1 /srv/dossiers/patients.csv
FIN
chmod 755 /usr/local/bin/fiche
echo 'julien ALL=(root) NOPASSWD: /usr/local/bin/fiche' > /etc/sudoers.d/fiche
chmod 440 /etc/sudoers.d/fiche
visudo -c`, [/^\/etc\/sudoers\.d\/fiche: parsed OK$/m]),
  linuxAs('julien', 'ch34-usage', 'SRV-TILLEULS', 'sudo fiche moka', [/^1;Moka;chat;/m]),
  linuxAs('julien', 'ch34-abus', 'SRV-TILLEULS', 'sudo fiche "root: /etc/shadow"', [/^\/etc\/shadow:root:/m]),
  linux('ch34-profil', 'SRV-TILLEULS', `cat > /etc/apparmor.d/usr.local.bin.fiche <<'FIN'
abi <abi/3.0>,
include <tunables/global>

/usr/local/bin/fiche flags=(complain) {
  include <abstractions/base>
  include <abstractions/bash>

  /usr/local/bin/fiche r,
}
FIN
apparmor_parser -r /etc/apparmor.d/usr.local.bin.fiche
aa-status --complaining`, [/^1$/m]),
  linux('ch34-apprendre', 'SRV-TILLEULS', `fiche moka
grep 'apparmor="ALLOWED"' /var/log/audit/audit.log | grep -o 'operation=.* denied_mask="[a-z]*"' | cut -d ' ' -f 1,3,6`, [/^1;Moka;chat;/m, /name="\/usr\/bin\/grep"/, /name="\/srv\/dossiers\/patients\.csv"/]),
  linux('ch34-cloture', 'SRV-TILLEULS', `cat > /etc/apparmor.d/usr.local.bin.fiche <<'FIN'
abi <abi/3.0>,
include <tunables/global>

/usr/local/bin/fiche {
  include <abstractions/base>
  include <abstractions/bash>

  /usr/local/bin/fiche r,
  /usr/bin/grep ix,
  /srv/dossiers/patients.csv r,
}
FIN
apparmor_parser -r /etc/apparmor.d/usr.local.bin.fiche
grep fiche /sys/kernel/security/apparmor/profiles`, [/^\/usr\/local\/bin\/fiche \(enforce\)$/m]),
  linuxAs('julien', 'ch34-verdict', 'SRV-TILLEULS', 'sudo fiche moka\nsudo fiche "root: /etc/shadow"', [/^1;Moka;chat;/m, /^grep: \/etc\/shadow: Permission denied$/m], { forbids: [/shadow:root:/] }),
  linux('ch34-journal', 'SRV-TILLEULS', 'grep \'apparmor="DENIED"\' /var/log/audit/audit.log | tail -n 1', [/operation="open" profile="\/usr\/local\/bin\/fiche" name="\/etc\/shadow" pid=\d+ comm="grep" requested_mask="r" denied_mask="r" fsuid=0 ouid=0/]),
  linux('ch34-erreur', 'SRV-TILLEULS', `sed 's/patients.csv r,/patients.csv r/' /etc/apparmor.d/usr.local.bin.fiche > /root/essai
apparmor_parser -r /root/essai
rm /root/essai
aa-status --enforced`, [/^AppArmor parser error for \/root\/essai in profile \/root\/essai at line 11: syntax error, unexpected TOK_CLOSE$/m]),
  linux('ch34-copie', 'SRV-TILLEULS', 'cp /usr/local/bin/fiche /root/fiche\n/root/fiche "root: /etc/shadow" | tail -n 1 | cut -c 1-17\nrm /root/fiche', [/^\/etc\/shadow:root:/m]),
  linux('ch34-correction', 'SRV-TILLEULS', "sed -i 's/grep -i $1/grep -i -- \"$1\"/' /usr/local/bin/fiche\ncat /usr/local/bin/fiche\nfiche 'root: /etc/shadow'", [/^grep -i -- "\$1" \/srv\/dossiers\/patients\.csv$/m, /^Recherche : root: \/etc\/shadow$/m], { forbids: [/Permission denied/] }),
];

const INTEGRITY_STEPS: readonly TutorialStep[] = [
  linux('ch35-installer', 'SRV-TILLEULS', 'apt-get install -y aide | tail -n 2\nls /etc/aide/aide.conf.d | wc -l', [/^Setting up aide-common /m, /^\d{3}$/m]),
  linux('ch35-regle', 'SRV-TILLEULS', `aide --config=/etc/aide/aide.conf --path-check=f:/srv/dossiers/patients.csv
cat > /etc/aide/aide.conf.d/40_clinique <<'FIN'
/srv/dossiers$ d VarDir
!/srv/dossiers/
/srv/radios/depot$ d VarDir
!/srv/radios/depot/
!/var/lib/rappels/
/var/log/audit/audit\\.log$ f Log
FIN
aide --config=/etc/aide/aide.conf --path-check=f:/srv/dossiers/patients.csv`, [/^\[X\] f '\/srv\/dossiers\/patients\.csv'/m, /^\[ \] f '\/srv\/dossiers\/patients\.csv'/m]),
  linux('ch35-facteur', 'SRV-TILLEULS', "postconf -e 'inet_interfaces = loopback-only' 'myhostname = srv-tilleuls'\nsystemctl enable --now postfix\nss -ltn | grep ':25 '", [
    /^LISTEN +0 +100 +127\.0\.0\.1:25 /m, /^LISTEN +0 +100 +\[::1\]:25 /m,
  ], { forbids: [/0\.0\.0\.0:25 /] }),
  linux('ch35-init', 'SRV-TILLEULS', 'aideinit -y -f | head -n 7\nls -l /var/lib/aide', [/^Running aide --init\.\.\.$/m, /aide\.db$/m, /aide\.db\.new$/m]),
  linux('ch35-premier', 'SRV-TILLEULS', "aide --check --config=/etc/aide/aide.conf | sed -n '1,18p'", [/found differences between database and filesystem/, /^f\+{17}: \/var\/lib\/aide\/aide\.db$/m]),
  linux('ch35-calme', 'SRV-TILLEULS', "aideinit -y -f > /dev/null\naide --check --config=/etc/aide/aide.conf | sed -n '1,8p'", [/found NO differences between database and filesystem/]),
  linux('ch35-intrus', 'SRV-TILLEULS', "cp /bin/bash /usr/local/bin/.maj\nchmod 4755 /usr/local/bin/.maj\nsed -i 's/^PasswordAuthentication no/PasswordAuthentication yes/' /etc/ssh/sshd_config.d/10-tilleuls.conf\naide --check --config=/etc/aide/aide.conf | sed -n '1,42p'", [/^f\+{17}: \/usr\/local\/bin\/\.maj$/m, /: \/etc\/ssh\/sshd_config\.d\/10-tilleuls\.conf$/m]),
  linux('ch35-nettoyer', 'SRV-TILLEULS', "rm /usr/local/bin/.maj\nsed -i 's/^PasswordAuthentication yes/PasswordAuthentication no/' /etc/ssh/sshd_config.d/10-tilleuls.conf\naide --check --config=/etc/aide/aide.conf | sed -n '1,26p'", [/^f =\.\.\.\. mci\.\.\.\. \. : \/etc\/ssh\/sshd_config\.d\/10-tilleuls\.conf$/m]),
  linux('ch35-accepter', 'SRV-TILLEULS', 'aide --update --config=/etc/aide/aide.conf > /dev/null\ncp /var/lib/aide/aide.db.new /var/lib/aide/aide.db\naide --check --config=/etc/aide/aide.conf > /dev/null; echo "code $?"', [/^code 0$/m]),
  linux('ch35-quotidien', 'SRV-TILLEULS', 'run-parts --test /etc/cron.daily\ngrep -E "^(MAILTO|COMMAND|COPYNEWDB)" /etc/default/aide\necho "203.0.113.66 mises-a-jour" >> /etc/hosts\n/etc/cron.daily/aide\ngrep -E "^(Subject|AIDE found|f )" /var/mail/root', [/^\/etc\/cron\.daily\/aide$/m, /^COMMAND=update$/m, /^Subject: Daily AIDE report for srv-tilleuls/m, /: \/etc\/hosts$/m]),
  linux('ch35-hosts', 'SRV-TILLEULS', "sed -i '/mises-a-jour/d' /etc/hosts\naide --update --config=/etc/aide/aide.conf > /dev/null\ncp /var/lib/aide/aide.db.new /var/lib/aide/aide.db\nsha256sum /var/lib/aide/aide.db", [/^[0-9a-f]{64} +\/var\/lib\/aide\/aide\.db$/m], { capture: { EMPREINTE: /^([0-9a-f]{64}) / } }),
  linux('ch35-code', 'PC-ADMIN', 'oathtool --totp -b $SECRET', [/^\d{6}$/m], { capture: { CODE_AIDE: /^(\d{6})$/m }, advanceMs: 120_000 }),
  linuxAs('user', 'ch35-coffre', 'PORTABLE-CAMILLE', `ssh sauvegarde 'echo "$EMPREINTE  /var/lib/aide/aide.db" > empreinte-aide.txt; cat empreinte-aide.txt'`, [/^[0-9a-f]{64} {2}\/var\/lib\/aide\/aide\.db$/m], { typed: '$CODE_AIDE' }),
];

const THEFT_STEPS: readonly TutorialStep[] = [
  linux('ch36-couper-tunnel', 'SRV-TILLEULS', "wg set wg0 peer '$PORTABLE' remove\nsed -i '/^\\[Peer\\]/,$d' /etc/wireguard/wg0.conf\nwg\ncat /etc/wireguard/wg0.conf | grep -c Peer", [/^0$/m], { forbids: [/^peer: /m] }),
  linuxAs('user', 'ch36-voleur', 'PORTABLE-CAMILLE', `ping -c 2 -W 1 ${tunnel.server}`, [/100% packet loss/]),
  linux('ch36-revoquer', 'SRV-TILLEULS', `grep camille@portable /home/camille/.ssh/authorized_keys | sed 's/^from="[^"]*" //' > /etc/ssh/cles-revoquees
sed -i '/camille@portable$/d' /home/camille/.ssh/authorized_keys
echo 'RevokedKeys /etc/ssh/cles-revoquees' > /etc/ssh/sshd_config.d/05-revocation.conf
sshd -t && systemctl reload ssh
sshd -T | grep -i revoked
ssh-keygen -lf /etc/ssh/cles-revoquees`, [/^revokedkeys \/etc\/ssh\/cles-revoquees$/m, /^256 SHA256:\S+ camille@portable \(ED25519\)$/m]),
  linux('ch36-revoquer-coffre', 'SRV-SAUVEGARDE', `sed -i '/camille@portable$/d' /home/camille/.ssh/authorized_keys
wc -l < /home/camille/.ssh/authorized_keys`, [/^0$/m]),
  linux('ch36-traces', 'SRV-TILLEULS', "grep 'Accepted' /var/log/auth.log | grep -c '10\\.8\\.0\\.2'\ngrep 'Accepted' /var/log/auth.log | tail -n 3\nlast -n 5 camille", [/from 10\.8\.0\.2 port/]),
  linux('ch36-codes', 'SRV-TILLEULS', "rm /home/camille/.google_authenticator\nsed -i 's/ camille@10\\.8\\.0\\.2//' /etc/ssh/sshd_config.d/10-tilleuls.conf\nsshd -t && systemctl reload ssh\nufw --force delete allow in on wg0 from 10.8.0.2 to any port 22 proto tcp\nufw status", [/^Rule deleted$/m], { forbids: [/on wg0/] }),
  linux('ch36-nginx', 'SRV-TILLEULS', `systemd-analyze security nginx.service --no-pager | tail -n 1
mkdir -p /etc/systemd/system/nginx.service.d
cat > /etc/systemd/system/nginx.service.d/cage.conf <<'FIN'
[Service]
ProtectSystem=strict
ReadWritePaths=/var/log/nginx /var/lib/nginx /run
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
NoNewPrivileges=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictSUIDSGID=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
CapabilityBoundingSet=CAP_NET_BIND_SERVICE CAP_SETUID CAP_SETGID CAP_CHOWN CAP_DAC_OVERRIDE
FIN
systemctl daemon-reload
systemctl restart nginx
systemctl is-active nginx
systemd-analyze security nginx.service --no-pager | tail -n 1`, [/^→ Overall exposure level for nginx\.service: 9\.6 UNSAFE/m, /^active$/m, /^→ Overall exposure level for nginx\.service: 5\.4 MEDIUM/m]),
  linuxAs('user', 'ch36-site', 'PC-ADMIN', 'curl -sko /dev/null -w "%{http_code}\\n" https://srv-tilleuls', [/^200$/m]),
  linux('ch36-controle', 'SRV-TILLEULS', "aide --check --config=/etc/aide/aide.conf | sed -n '/^Added entries/,/^Detailed/p'", [/nginx\.service\.d\/cage\.conf$/m, /sshd_config\.d\/05-revocation\.conf|sshd_config\.d\/10-tilleuls\.conf/]),
  linux('ch36-repartir', 'SRV-TILLEULS', 'aide --update --config=/etc/aide/aide.conf > /dev/null\ncp /var/lib/aide/aide.db.new /var/lib/aide/aide.db\nsha256sum /var/lib/aide/aide.db', [/^[0-9a-f]{64} +\/var\/lib\/aide\/aide\.db$/m]),
  linux('ch36-vu-du-dehors', 'PC-PIRATE', `nmap -Pn ${servers.clinic}`, [/^443\/tcp open +https$/m], { forbids: [/^22\/tcp open/m] }),
];

export const PART_NINE_STEPS: readonly TutorialStep[] = [...VPN_STEPS, ...BASTION_STEPS, ...CODE_STEPS, ...SERVICE_STEPS, ...FENCE_STEPS, ...INTEGRITY_STEPS, ...THEFT_STEPS];
