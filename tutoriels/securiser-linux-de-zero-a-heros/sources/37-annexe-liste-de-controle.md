# Annexes {.part}

::: part-intro
Trois outils à garder près du clavier : une liste de contrôle pour l'inspection de chaque trimestre, un mémo des commandes du cours, et un glossaire pour les mots qui échappent.
:::

## Annexe A : la liste de contrôle

Vingt minutes par serveur, une fois par trimestre, et après chaque grand changement. Photocopiez ces pages, cochez au crayon, datez, signez. Une case que l'on ne peut pas cocher n'est pas un échec : c'est le programme de la semaine.

### Les comptes (chapitres 5 à 9)

| ✓ | À vérifier | Comment |
|---|------------|---------|
| ☐ | Un seul compte porte l'UID 0 | `awk -F: '$3 == 0' /etc/passwd` |
| ☐ | `root` n'a pas de mot de passe utilisable | `passwd -S root` affiche `L` |
| ☐ | Chaque compte humain a un propriétaire connu et présent | `awk -F: '$3 >= 1000' /etc/passwd` |
| ☐ | Aucun compte sans mot de passe | `awk -F: '$2 == ""' /etc/shadow` |
| ☐ | Longueur minimale imposée, essais ratés bloqués | `/etc/security/pwquality.conf`, `faillock` |
| ☐ | Les membres du groupe `sudo` se comptent sur une main | `getent group sudo` |
| ☐ | Les règles de `sudoers.d` nomment des commandes précises | `visudo -c`, `sudo -l -U nom` |
| ☐ | `su` est réservé à un groupe | `grep pam_wheel /etc/pam.d/su` |

### La porte SSH (chapitres 10 à 14)

| ✓ | À vérifier | Comment |
|---|------------|---------|
| ☐ | Pas de connexion directe en `root` | `sshd -T \| grep permitrootlogin` |
| ☐ | Des clés, pas de mots de passe | `sshd -T \| grep passwordauthentication` |
| ☐ | Une liste de comptes autorisés, et d'où | `sshd -T \| grep allowusers` |
| ☐ | Chaque clé de chaque `authorized_keys` est reconnue | relire, ligne par ligne |
| ☐ | Fail2ban tourne et bannit | `fail2ban-client status sshd` |

### Le réseau (chapitres 15 à 19)

| ✓ | À vérifier | Comment |
|---|------------|---------|
| ☐ | Tout ce qui n'est pas prévu est refusé en entrée | `ufw status verbose` |
| ☐ | Chaque règle a une raison, écrite en commentaire | `ufw status numbered` |
| ☐ | Vu de l'extérieur, seules les portes voulues répondent | `nmap` depuis une autre machine |
| ☐ | Le routeur filtre avant le serveur | `show access-lists` |
| ☐ | La configuration du routeur est enregistrée | `copy running-config startup-config` |

### Le système (chapitres 20 à 23)

| ✓ | À vérifier | Comment |
|---|------------|---------|
| ☐ | Chaque service qui écoute est voulu | `ss -tulnp` |
| ☐ | Aucune mise à jour de sécurité en attente | `apt list --upgradable` |
| ☐ | Les mises à jour automatiques ont tourné cette semaine | `/var/log/unattended-upgrades/` |
| ☐ | Les réglages du noyau sont en place | `sysctl -a \| grep rp_filter`, etc. |
| ☐ | Aucun nouveau fichier SUID | `find / -xdev -perm -4000 -type f` |
| ☐ | `/tmp` est monté `noexec,nosuid,nodev` | `findmnt /tmp` |

### Les données (chapitres 7, 24, 25 et 28)

| ✓ | À vérifier | Comment |
|---|------------|---------|
| ☐ | Les fichiers sensibles ne sont lisibles que par qui il faut | `stat`, `find -perm -o=r` |
| ☐ | Le certificat est valable plus de trente jours | `openssl x509 -checkend 2592000` |
| ☐ | HTTP redirige vers HTTPS | `curl -sI http://…` |
| ☐ | Une sauvegarde de moins de 26 heures existe | `find … -mmin -1560` |
| ☐ | Une copie est hors de la clinique, débranchée | aller la voir |
| ☐ | **Une restauration complète a été faite ce trimestre** | chronomètre en main |

### Les yeux (chapitres 26 et 27)

| ✓ | À vérifier | Comment |
|---|------------|---------|
| ☐ | Les journaux partent vers une autre machine | y lire une ligne envoyée avec `logger` |
| ☐ | `auditd` tourne, ses règles sont verrouillées | `auditctl -s` affiche `enabled 2` |
| ☐ | Quelqu'un lit le rapport du matin | lui demander ce qu'il disait hier |
| ☐ | Tout le monde sait qui appeler un vendredi soir | l'écrire à côté du téléphone |

### Le travail à distance et les cages (chapitres 30 à 36)

| ✓ | À vérifier | Comment |
|---|------------|---------|
| ☐ | Chaque *peer* WireGuard est un appareil connu, un seul | `wg`, relire `/etc/wireguard/wg0.conf` |
| ☐ | Aucun ancien appareil n'a gardé sa clé, **sur aucun serveur** | relire tous les `authorized_keys` |
| ☐ | Un code est demandé à ceux qui viennent de l'extérieur | essayer, sans le téléphone |
| ☐ | Les comptes de dépôt n'ont ni shell ni redirection de port | `sshd -T -C user=nom,host=x,addr=x` |
| ☐ | Aucun service maison ne tourne en `root` sans raison | `ps -eo user,comm`, `systemd-analyze security` |
| ☐ | Aucun profil AppArmor n'est resté en observation | `aa-status --complaining` répond `0` |
| ☐ | AIDE a tourné cette nuit, et quelqu'un a lu son rapport | le courrier de `root` |
| ☐ | L'empreinte de la base AIDE est identique à celle du coffre | `sha256sum /var/lib/aide/aide.db` |
