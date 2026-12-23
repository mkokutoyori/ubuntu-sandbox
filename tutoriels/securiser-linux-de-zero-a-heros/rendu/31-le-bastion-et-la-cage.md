## Le bastion et la cage

Mercredi matin, chez Camille. Le tunnel fonctionne, elle est entrée sur `SRV-TILLEULS`. Et la sauvegarde ? Elle voudrait vérifier `SRV-SAUVEGARDE`, l'autre serveur :

```console
user@portable-camille:~$ nc -zv -w 2 192.168.20.20 22
nc: connect to 192.168.20.20 port 22 (tcp) failed: No route to host
```

Impossible, et c'est une bonne nouvelle : le coffre ne doit pas être joignable d'Internet. Il ne parle qu'à la clinique. Pour l'atteindre, il faut passer **par** quelqu'un qui est déjà dedans.

### La mauvaise idée, et la bonne

La mauvaise idée vient toute seule : se connecter à `SRV-TILLEULS`, y copier sa clé privée, et de là rebondir vers le coffre. Rappelez-vous le chapitre 29 : un intrus a été `root` sur `SRV-TILLEULS`. Si la clé de Camille y avait traîné, il aurait ouvert le coffre avec, et effacé les sauvegardes. Une clé privée ne se copie pas sur un serveur. Jamais.

La bonne idée s'appelle un **bastion** (on dit aussi *machine de rebond*) : une seule machine accepte les connexions de l'extérieur, et sert de passage vers les autres. Et SSH sait la traverser **sans s'y arrêter**. L'option `-J` (*jump*, sauter) ouvre une première connexion jusqu'au bastion, lui demande d'établir une simple liaison vers la destination, puis ouvre une seconde connexion à l'intérieur de la première :

```
  PORTABLE-CAMILLE ──── SSH n° 1 ──── SRV-TILLEULS ···· SRV-SAUVEGARDE
          └───────────────── SSH n° 2, chiffrée de bout en bout ─────────┘
```

Le bastion transporte des octets qu'il ne peut pas lire. La clé, elle, n'a pas bougé de l'ordinateur de Camille.

### Mise en place

Il faut un compte pour Camille sur le coffre, avec sa clé publique. Nous sommes en `root` sur `SRV-SAUVEGARDE` :

```console
root@srv-sauvegarde:~# useradd -m -s /bin/bash -c 'Camille Roussel' -G sudo camille
root@srv-sauvegarde:~# install -d -m 700 -o camille -g camille /home/camille/.ssh
root@srv-sauvegarde:~# echo 'from="192.168.20.10" ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOs5swXbklIL+CBUAwCcY21+yu6zGmGy3uOMN5J/oGdf camille@portable' > /home/camille/.ssh/authorized_keys
root@srv-sauvegarde:~# chown camille:camille /home/camille/.ssh/authorized_keys
root@srv-sauvegarde:~# chmod 600 /home/camille/.ssh/authorized_keys
root@srv-sauvegarde:~# ls -l /home/camille/.ssh
total 4
-rw------- 1 camille camille 119 Dec 24 02:20 authorized_keys
```

Regardez encore le mot `from=` : cette fois, l'adresse est celle de `SRV-TILLEULS`. Vu du coffre, c'est bien de là que vient la connexion, puisque le bastion fait le dernier pas. Cette clé ne fonctionnera donc qu'en passant par lui.

Deux connexions, donc deux fois la phrase de passe. L'agent du chapitre 11 nous évite de la retaper :

```console
user@portable-camille:~$ eval "$(ssh-agent)"
Agent pid 55
user@portable-camille:~$ ssh-add
Enter passphrase for /home/user/.ssh/id_ed25519:
Identity added: /home/user/.ssh/id_ed25519 (camille@portable)
```

Et l'on saute :

```console
user@portable-camille:~$ ssh -o StrictHostKeyChecking=accept-new -J camille@10.8.0.1 camille@192.168.20.20 hostname
Clinique veterinaire des Tilleuls : acces reserve au personnel.
Toute connexion est journalisee. Un acces non autorise est un delit
(article 323-1 du Code penal).
srv-sauvegarde
```

Une bannière (celle du bastion), puis la réponse du coffre : `srv-sauvegarde`. Une seule commande, et la clé n'a jamais quitté la maison.

### Ne plus rien taper

Personne ne retient ces adresses. Le client SSH lit un fichier de réglages, `~/.ssh/config`, où l'on donne un surnom à chaque machine :

```console
user@portable-camille:~$ cat > ~/.ssh/config <<'FIN'
Host clinique
    HostName 10.8.0.1
    User camille

Host sauvegarde
    HostName 192.168.20.20
    User camille
    ProxyJump clinique
FIN
user@portable-camille:~$ chmod 600 ~/.ssh/config
user@portable-camille:~$ ssh sauvegarde 'hostname; echo $SSH_CONNECTION'
Clinique veterinaire des Tilleuls : acces reserve au personnel.
Toute connexion est journalisee. Un acces non autorise est un delit
(article 323-1 du Code penal).
srv-sauvegarde
192.168.20.10 47476 192.168.20.20 22
```

`ssh sauvegarde`, et voilà. Chaque bloc `Host` porte un surnom, et les réglages qui vont avec : la vraie adresse (`HostName`), le compte (`User`), et le chemin (`ProxyJump`), qui peut utiliser le surnom d'un autre bloc. Les réglages s'appliquent aussi à `scp` et à `sftp`. C'est l'un des fichiers qui font gagner le plus de temps dans une vie d'administrateur.

`SSH_CONNECTION` confirme ce que nous disions : pour le coffre, le visiteur vient de `192.168.20.10`. Son journal dit la même chose :

```console
root@srv-sauvegarde:~# grep "Accepted publickey for camille" /var/log/auth.log | tail -n 1
Dec 24 02:20:59 srv-sauvegarde sshd[60]: Accepted publickey for camille from 192.168.20.10 port 47476 ssh2: ED25519 SHA256:kQMzMmlTUzaTKNHN2G6oIveIfI0AD9+wlu178PsPK2w
```

::: info
Pour savoir **qui** se cache derrière le bastion, on compare les deux journaux : celui du bastion donne l'heure et l'adresse d'origine, celui du coffre donne l'heure et l'empreinte de la clé. C'est une bonne raison de donner à chacun sa clé, et de synchroniser les horloges.
:::

Vérifions enfin que nous n'avons rien laissé sur le bastion :

```console
user@portable-camille:~$ ssh clinique 'ls -a ~/.ssh; echo "agent : [$SSH_AUTH_SOCK]"'
Clinique veterinaire des Tilleuls : acces reserve au personnel.
Toute connexion est journalisee. Un acces non autorise est un delit
(article 323-1 du Code penal).
.  ..  authorized_keys
agent : []
```

Aucune clé privée, et `agent : []` : l'agent de Camille n'est pas visible de là-bas.

::: error
Vous croiserez souvent, sur Internet, une autre méthode : `ssh -A`, le *transfert d'agent*. Elle prête votre agent au serveur traversé. Pratique, et dangereux : pendant que vous êtes connecté, quiconque est `root` sur ce serveur peut **se servir** de votre agent pour ouvrir toutes les portes que vous pouvez ouvrir. Avec `-J`, le bastion ne reçoit rien. Oubliez `-A`.
:::

### Un autre visiteur : le poste de l'accueil

Changement de décor. La clinique s'est offert un appareil de radiographie. Il est relié à `PC-ACCUEIL`, et les images doivent être déposées sur le serveur. Il faut donc un accès pour… une machine, tenue par des gens pressés.

Que lui donner ? Un compte ordinaire ouvrirait un terminal, le droit de lire `/etc`, de se promener. Or ce poste n'a besoin que d'une chose : **déposer des fichiers dans un dossier**. C'est l'occasion d'appliquer à la lettre le principe du moindre privilège.

SSH transporte aussi des fichiers : c'est **SFTP**, un petit programme qui ressemble au FTP du chapitre 1, le chiffrement en plus. Et `sshd` sait enfermer un compte dans SFTP, et enfermer SFTP dans un dossier.

```console
root@srv-tilleuls:~# useradd -M -d /depot -s /usr/sbin/nologin -c 'Depot des radiographies' radios
root@srv-tilleuls:~# install -d -m 755 /srv/radios /etc/ssh/cles
root@srv-tilleuls:~# install -d -m 2770 -o radios -g veto /srv/radios/depot
root@srv-tilleuls:~# ls -ld /srv/radios /srv/radios/depot
drwxr-xr-x 3 root   root 4096 Dec 24 02:20 /srv/radios
drwxrws--- 2 radios veto 4096 Dec 24 02:20 /srv/radios/depot
```

Un compte sans terminal (`nologin`), sans mot de passe, et deux dossiers :

- `/srv/radios` : la **cage**. Elle appartient à `root`, et personne d'autre ne peut y écrire ;
- `/srv/radios/depot` : le seul endroit où le compte `radios` peut déposer. Le `2` de `2770`, vu au chapitre 7, donne au groupe `veto` les fichiers déposés : Julien pourra lire les radiographies.

La cage se décrit dans un nouveau fichier de `sshd_config.d` :

```console
root@srv-tilleuls:~# cat > /etc/ssh/sshd_config.d/20-radios.conf <<'FIN'
Match User radios
    AuthorizedKeysFile /etc/ssh/cles/%u
    ChrootDirectory /srv/radios
    ForceCommand internal-sftp -d /depot -u 0007
    AllowTcpForwarding no
    PermitTTY no
FIN
root@srv-tilleuls:~# sed -i 's/^AllowUsers .*/& radios@192.168.10.20/' /etc/ssh/sshd_config.d/10-tilleuls.conf
root@srv-tilleuls:~# sshd -t && systemctl reload ssh
root@srv-tilleuls:~# sshd -T -C user=radios,host=pc-accueil,addr=192.168.10.20 | grep -E "^(chroot|force|allowtcp)"
allowtcpforwarding no
forcecommand internal-sftp -d /depot -u 0007
chrootdirectory /srv/radios
```

`Match` ouvre un **bloc** : ce qui suit ne vaut que pour les connexions qui remplissent la condition, ici l'utilisateur `radios`. Ligne par ligne :

| Directive | Effet |
|-----------|-------|
| `AuthorizedKeysFile /etc/ssh/cles/%u` | sa clé est rangée hors de son dossier, qu'il ne contrôle pas (`%u` est remplacé par le nom du compte) |
| `ChrootDirectory /srv/radios` | pour lui, la racine `/` du serveur **est** ce dossier ; rien d'autre n'existe |
| `ForceCommand internal-sftp` | quoi qu'il demande, il obtient SFTP, et rien d'autre ; `-d` choisit le dossier de départ, `-u` le masque des droits |
| `AllowTcpForwarding no` | il ne peut pas se servir du serveur comme bastion |
| `PermitTTY no` | pas de terminal |

La dernière commande est précieuse : `sshd -T -C user=…,addr=…` affiche la configuration effective **pour ce visiteur-là**. Avec des blocs `Match`, c'est le seul moyen d'être sûr.

### Première livraison

Sur le poste Windows de l'accueil, on fabrique la clé. Sans phrase de passe, cette fois : c'est un programme qui s'en servira, et personne ne sera là pour la taper.

```powershell
PS C:\Users\User> ssh-keygen -t ed25519 -f $HOME\.ssh\radios -C radios@pc-accueil
Generating public/private ed25519 key pair.
Enter passphrase (empty for no passphrase):
Enter same passphrase again:
Your identification has been saved in C:\Users\User\.ssh\radios
Your public key has been saved in C:\Users\User\.ssh\radios.pub
The key fingerprint is:
SHA256:qkEMaIhQC4ZwbZXq+acQKzW1g4eoNYq1bALxRksF9oY radios@pc-accueil
The key's randomart image is:
+--[ED25519 256]--+
|*o=o....         |
|*= =o .          |
|=.E.o..          |
|.= *.+ .         |
|. O.O.+ S        |
|oB =o= o         |
|= = +..          |
| o . +. .        |
|    . .o         |
+----[SHA256]-----+
PS C:\Users\User> Get-Content $HOME\.ssh\radios.pub
ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIBkHxjcymxoYi7Plo8TQbzF3H+zhlpTS26hqETP7NHGH radios@pc-accueil
```

C'est un compromis, et il faut le compenser. Voilà pourquoi la cage est si étroite, et pourquoi la clé est posée avec le mot `restrict`, qui coupe d'avance tout ce qu'une clé peut permettre d'autre :

```console
root@srv-tilleuls:~# echo "restrict ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIBkHxjcymxoYi7Plo8TQbzF3H+zhlpTS26hqETP7NHGH radios@pc-accueil" > /etc/ssh/cles/radios
root@srv-tilleuls:~# chmod 644 /etc/ssh/cles/radios
root@srv-tilleuls:~# ls -l /etc/ssh/cles
total 4
-rw-r--r-- 1 root root 108 Dec 24 02:20 radios
```

`sftp` sait lire ses ordres dans un fichier (`-b`). J'en profite pour glisser à la fin deux ordres malhonnêtes : se promener dans `/etc`, et rapporter `/etc/passwd`.

```powershell
PS C:\Users\User> Set-Content moka-thorax.txt 'Radiographie de Moka, thorax, profil gauche'
PS C:\Users\User> Set-Content depot.txt 'pwd','put moka-thorax.txt','ls -l','cd /etc','get /etc/passwd'
PS C:\Users\User> sftp -i $HOME\.ssh\radios -b depot.txt radios@srv-tilleuls
Clinique veterinaire des Tilleuls : acces reserve au personnel.
Toute connexion est journalisee. Un acces non autorise est un delit
(article 323-1 du Code penal).
sftp> pwd
Remote working directory: /depot
sftp> put moka-thorax.txt
sftp> ls -l
-rw-r-----   1 radios   veto           44 Dec 24 02:20 moka-thorax.txt
sftp> cd /etc
stat remote: No such file or directory
```

La radiographie est arrivée. Puis `cd /etc` échoue : `No such file or directory`. Ce n'est pas une interdiction, c'est mieux : dans la cage, `/etc` **n'existe pas**. Le lot s'arrête à la première erreur, et le dernier ordre n'est même pas tenté.

Et si le voleur de la clé voulait un terminal ?

```powershell
PS C:\Users\User> ssh -i $HOME\.ssh\radios radios@srv-tilleuls id
This service allows sftp connections only.
```

Côté serveur, le fichier est là, lisible par les vétérinaires et par eux seuls :

```console
root@srv-tilleuls:~# ls -l /srv/radios/depot
total 4
-rw-r----- 1 radios veto 44 Dec 24 02:20 moka-thorax.txt
root@srv-tilleuls:~# cat /srv/radios/depot/moka-thorax.txt
Radiographie de Moka, thorax, profil gauche
```

### Le piège de la cage

Celui-ci coûte une heure à tout le monde, une fois. Un collègue zélé remarque que le dossier `/srv/radios` appartient à `root` et le « corrige » :

```console
root@srv-tilleuls:~# chown radios /srv/radios
root@srv-tilleuls:~# ls -ld /srv/radios
drwxr-xr-x 3 radios root 4096 Dec 24 02:20 /srv/radios
```

```powershell
PS C:\Users\User> sftp -i $HOME\.ssh\radios -b depot.txt radios@srv-tilleuls
Clinique veterinaire des Tilleuls : acces reserve au personnel.
Toute connexion est journalisee. Un acces non autorise est un delit
(article 323-1 du Code penal).
Connection closed
```

`Connection closed`, sans un mot d'explication pour le client. Comme toujours, c'est le journal du **serveur** qui sait :

```console
root@srv-tilleuls:~# grep chroot /var/log/auth.log | tail -n 1
Dec 24 02:20:59 srv-tilleuls sshd[46]: fatal: bad ownership or modes for chroot directory "/srv/radios" [postauth]
root@srv-tilleuls:~# chown root /srv/radios
```

`bad ownership or modes for chroot directory`. La cage, et tous les dossiers au-dessus d'elle, doivent appartenir à `root` et n'être modifiables par personne d'autre. La raison est saine : si le prisonnier possédait sa cellule, il pourrait en refaire les murs. On rend le dossier à `root`, et l'on retient la phrase : « **la cage appartient au gardien** ».

::: summary
- Un **bastion** est la seule machine joignable de l'extérieur ; `ssh -J bastion cible` le traverse sans lui confier ni clé, ni agent.
- On ne copie jamais une clé privée sur un serveur, et l'on évite `ssh -A`.
- `~/.ssh/config` donne des surnoms : `Host`, `HostName`, `User`, `ProxyJump` ; `scp` et `sftp` les suivent aussi.
- Un bloc `Match` applique des réglages à certains visiteurs ; `sshd -T -C user=…,addr=…` montre le résultat pour l'un d'eux.
- `ForceCommand internal-sftp` et `ChrootDirectory` : un compte qui dépose des fichiers, et ne voit rien d'autre.
- Le dossier du chroot appartient à `root`, et personne d'autre n'y écrit ; sinon, `Connection closed`, et l'explication est dans `auth.log`.
- Une clé sans phrase de passe se compense : `restrict`, `from=`, et une cage.
:::
