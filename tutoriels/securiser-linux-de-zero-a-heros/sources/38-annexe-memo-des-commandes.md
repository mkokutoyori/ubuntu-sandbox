## Annexe B : le mémo des commandes

Toutes les commandes du cours qui servent au quotidien, avec le chapitre où elles sont expliquées. À garder à portée de main, à côté du clavier.

### Regarder

| Je veux savoir… | Commande | Ch. |
|-----------------|----------|-----|
| qui est connecté, qui l'a été | `who`, `w`, `last`, `lastb` | 5, 26 |
| qui je suis, dans quels groupes | `id` | 5 |
| ce que j'ai le droit de lancer | `sudo -l` | 8 |
| qui peut lire ce fichier | `ls -l`, `stat` | 7 |
| quels services écoutent | `ss -tulnp` | 20 |
| si un service tourne, et pourquoi il ne tourne plus | `systemctl status nom`, `journalctl -u nom` | 20, 26 |
| ce qui passe sur le câble | `tcpdump -i eth0 port 80` | 20, 25 |
| ce que voit un inconnu | `nmap adresse` | 1 |
| quels paquets sont en retard | `apt list --upgradable` | 21 |

### Comptes et droits

| Je veux… | Commande | Ch. |
|----------|----------|-----|
| créer un compte | `useradd -m -s /bin/bash nom` puis `passwd nom` | 5 |
| ajouter à un groupe, **sans perdre les autres** | `usermod -aG groupe nom` | 5 |
| fermer un compte tout de suite | `usermod -L nom` et `chage -E 0 nom` | 5 |
| supprimer un compte et son dossier | `userdel -r nom` | 9 |
| changer le propriétaire, les droits | `chown qui:groupe f`, `chmod 640 f` | 7 |
| inviter quelqu'un sur un fichier (ACL) | `setfacl -m u:qui:r f`, `getfacl f` | 7 |
| modifier les règles de `sudo` sans me piéger | `visudo -f /etc/sudoers.d/nom` | 8 |

### SSH

| Je veux… | Commande | Ch. |
|----------|----------|-----|
| fabriquer une clé | `ssh-keygen -t ed25519` | 11 |
| la déposer sur un serveur | `ssh-copy-id nom@serveur` | 11 |
| vérifier la configuration **avant** de recharger | `sshd -t && systemctl reload ssh` | 12 |
| voir la configuration qui s'applique vraiment | `sshd -T` | 12 |
| savoir qui est banni, libérer quelqu'un | `fail2ban-client status sshd`, `… unban adresse` | 13 |

### Pare-feu

| Je veux… | Commande | Ch. |
|----------|----------|-----|
| voir l'état, avec les numéros | `ufw status numbered` | 17 |
| ouvrir une porte à un réseau | `ufw allow from 192.168.10.0/24 to any port 22 proto tcp` | 17 |
| retirer une règle | `ufw delete numéro` | 17 |
| voir les règles brutes et leurs compteurs | `iptables -L -v -n` | 16 |

### Chiffrer, vérifier

| Je veux… | Commande | Ch. |
|----------|----------|-----|
| l'empreinte d'un fichier, puis la contrôler | `sha256sum f > e.txt`, `sha256sum -c e.txt` | 24 |
| lire un certificat | `openssl x509 -in c.crt -noout -subject -enddate` | 25 |
| voir le certificat que présente un site | `openssl s_client -connect site:443 -brief` | 25 |
| vérifier nginx avant de le recharger | `nginx -t && systemctl reload nginx` | 25 |

### Enquêter

| Je veux… | Commande | Ch. |
|----------|----------|-----|
| les connexions refusées, comptées par adresse | `grep … auth.log \| sort \| uniq -c \| sort -rn` | 26 |
| les messages d'un service depuis ce matin | `journalctl -u nom --since today` | 26 |
| qui a touché à ce qui porte cette étiquette | `ausearch -k étiquette -i` | 27 |
| tout ce qu'une personne a fait, même après `su` | `ausearch -ul nom -i` | 27, 29 |
| les fichiers modifiés depuis un moment donné | `find / -xdev -newer témoin -type f` | 29 |

### Travailler de loin, mettre en cage

| Je veux… | Commande | Ch. |
|----------|----------|-----|
| fabriquer une paire de clés WireGuard | `wg genkey \| tee cle \| wg pubkey > cle.pub` | 30 |
| monter, voir, démonter le tunnel | `wg-quick up wg0`, `wg`, `wg-quick down wg0` | 30 |
| couper un appareil tout de suite | `wg set wg0 peer CLÉ remove` | 36 |
| passer par un bastion | `ssh -J nom@bastion nom@interne` | 31 |
| créer un secret pour les codes | `google-authenticator` | 32 |
| interdire une clé pour toujours | `RevokedKeys fichier` dans `sshd_config` | 36 |
| noter les dégâts possibles d'un service | `systemd-analyze security nom` | 33 |
| voir les minuteries et leur prochain passage | `systemctl list-timers` | 33 |
| voir les profils AppArmor chargés | `aa-status` | 34 |
| charger un profil, ou le recharger | `apparmor_parser -r /etc/apparmor.d/nom` | 34 |
| savoir ce qu'AppArmor a refusé | `grep 'apparmor="DENIED"' /var/log/audit/audit.log` | 34 |
| comparer les fichiers avec la photo de référence | `aide --check --config=/etc/aide/aide.conf` | 35 |

### Quand rien ne va plus

1. Une seconde session SSH ouverte avant de toucher à SSH ou au pare-feu.
2. Lire le message d'erreur. En entier.
3. `journalctl -xe`, puis `journalctl -u service`.
4. Défaire la **dernière** chose faite, une seule à la fois.
5. Si le serveur est compromis : couper le réseau, pas le courant (chapitre 29).
