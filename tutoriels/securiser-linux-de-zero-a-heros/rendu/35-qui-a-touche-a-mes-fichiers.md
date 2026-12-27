## Qui a touché à mes fichiers ?

Au chapitre 29, l'intrus avait caché un programme dans `/usr/local/bin/.maj`. Nous l'avons trouvé, parce que nous savions **quand** chercher, et à peu près quoi. Un autre jour, vous n'aurez pas cette chance. Il vous faut une réponse à une question toute simple : *qu'est-ce qui a changé sur ce serveur depuis hier ?*

`dpkg -V` ne répond que pour les fichiers livrés par les paquets. `auditd` ne raconte que ce qu'on lui a demandé de regarder. **AIDE** (*Advanced Intrusion Detection Environment*) prend le problème autrement : il photographie **tout**, et compare.

### Le principe

C'est le chapitre 24, appliqué à un disque entier. Un jour où l'on est sûr de soi, AIDE parcourt le serveur et note, pour chaque fichier, ses droits, son propriétaire, sa taille, ses dates et son **empreinte**. Tout cela va dans une base de données. Le lendemain, il recommence et compare. Un fichier ajouté, retiré, modifié d'un seul octet, ou dont les droits ont bougé : il le dit.

::: info
Il ne dit pas **qui** l'a fait, ni si c'est grave. C'est le travail d'`auditd`, et le vôtre. AIDE est un détecteur de mouvement, pas un détective.
:::

```console
root@srv-tilleuls:~# apt-get install -y aide | tail -n 2
Setting up liblockfile1 (1.17-1build2) ...
Setting up aide-common (0.17.4-1ubuntu0.2) ...
root@srv-tilleuls:~# ls /etc/aide/aide.conf.d | wc -l
202
```

Le paquet de Debian et d'Ubuntu apporte plus de deux cents petits fichiers de règles : chacun décrit ce qui change **normalement** pour un programme connu (les journaux de `nginx`, les fichiers de travail d'`apt`…). C'est ce qui rend l'outil vivable.

### Dire ce qui est normal chez nous

Personne n'a écrit de règle pour la clinique. Demandons à AIDE ce qu'il ferait du fichier des patients :

```console
root@srv-tilleuls:~# aide --config=/etc/aide/aide.conf --path-check=f:/srv/dossiers/patients.csv
[X] f '/srv/dossiers/patients.csv': selective rule: '/ (none) l+p+u+g+s+c+m+i+b+n+rmd160+tiger+crc32+haval+gost+acl+sha256+sha512+selinux+xattrs+whirlpool+ftype+e2fsattrs+caps' (/etc/aide/aide.conf.d/99_aide_root:3: '/ Full')
root@srv-tilleuls:~# cat > /etc/aide/aide.conf.d/40_clinique <<'FIN'
/srv/dossiers$ d VarDir
!/srv/dossiers/
/srv/radios/depot$ d VarDir
!/srv/radios/depot/
!/var/lib/rappels/
/var/log/audit/audit\.log$ f Log
FIN
root@srv-tilleuls:~# aide --config=/etc/aide/aide.conf --path-check=f:/srv/dossiers/patients.csv
[ ] f '/srv/dossiers/patients.csv': negative rule: '!/srv/dossiers/ (none)' (/etc/aide/aide.conf.d/40_clinique:2: '!/srv/dossiers/')
```

La première réponse, `[X]`, dit : ce fichier sera surveillé, par la règle générale `/ Full`, avec toutes les empreintes. Or les dossiers changent vingt fois par jour ! Chaque matin, AIDE crierait au loup, et au bout d'une semaine plus personne ne lirait ses messages. Une alarme qui sonne tout le temps ne protège de rien.

D'où nos six lignes, dans un fichier à nous. Une règle commence par un chemin, écrit comme une expression régulière :

| Règle | Se lit |
|-------|--------|
| `/srv/dossiers$ d VarDir` | le dossier lui-même (`$` : rien après, `d` : un dossier) doit garder son propriétaire et ses droits, mais son contenu peut bouger |
| `!/srv/dossiers/` | tout ce qui se trouve dedans est ignoré |
| `/var/log/audit/audit\.log$ f Log` | ce fichier (`f`) est un journal : il a le droit de **grossir**, jamais de rétrécir |

La dernière ligne vaut son pesant d'or : un journal qui grossit, c'est un serveur qui vit ; un journal qui **rétrécit**, c'est quelqu'un qui efface ses traces, comme au chapitre 29.

La même question donne maintenant `[ ]` : ignoré, par la règle de la ligne 2 de notre fichier. `--path-check` est un excellent réflexe pour tester ses règles **avant** d'attendre le lendemain.

::: warning
Une exception est un angle mort. Un intrus qui lirait ce fichier saurait où se cacher. Faites-les petites, et surveillez ces dossiers autrement : ici, c'est `auditd` qui garde `/srv/dossiers`, depuis le chapitre 27.
:::

### Un facteur qui ne parle qu'à nous

Chaque matin, AIDE voudra envoyer son rapport à `root`. Il lui faut un facteur : un programme qui prend une lettre et la dépose dans la bonne boîte. Sur Ubuntu, c'est **Postfix**. Il est installé, mais il dort. Réveillons-le, en lui interdisant d'abord de parler au réseau :

```console
root@srv-tilleuls:~# postconf -e 'inet_interfaces = loopback-only' 'myhostname = srv-tilleuls'
root@srv-tilleuls:~# systemctl enable --now postfix
Synchronizing state of postfix.service with SysV service script with /lib/systemd/systemd-sysv-install.
Executing: /lib/systemd/systemd-sysv-install enable postfix
Created symlink /etc/systemd/system/multi-user.target.wants/postfix.service → /lib/systemd/system/postfix.service.
root@srv-tilleuls:~# ss -ltn | grep ':25 '
LISTEN 0      100        127.0.0.1:25        0.0.0.0:*
LISTEN 0      100            [::1]:25           [::]:*
```

`inet_interfaces = loopback-only` veut dire : n'écoute que sur la boucle locale. La dernière commande le confirme, le port 25 est ouvert sur `127.0.0.1` et `::1`, et nulle part ailleurs. `myhostname` lui donne le nom actuel de la machine : sans lui, le facteur chercherait encore l'ancien nom sur la boîte aux lettres, et garderait le rapport dans sa sacoche. Un serveur de messagerie ouvert à tous est un cadeau pour les expéditeurs de courrier indésirable ; un facteur qui ne sert que la maison ne gêne personne. C'est la leçon du chapitre 20, appliquée au moment même où l'on allume un service.

### La photo de référence

`aideinit` lance la photographie et range le résultat :

```console
root@srv-tilleuls:~# aideinit -y -f | head -n 7
Running aide --init...
Start timestamp: 2026-12-23 17:28:56 +0000 (AIDE 0.17.4)
AIDE initialized database at /var/lib/aide/aide.db.new
Ignored e2fs attributes: EIh

Number of entries:	3195

---------------------------------------------------
root@srv-tilleuls:~# ls -l /var/lib/aide
total 1808
-rw------- 1 root root 925083 Dec 23 17:28 aide.db
-rw------- 1 root root 925083 Dec 23 17:28 aide.db.new
```

Plus de deux mille fichiers. `aide.db.new` est la base qu'il vient d'écrire, `aide.db` celle à laquelle on se comparera ; l'option `-y` a fait la copie.

::: question
Et si le serveur était **déjà** compromis au moment de la photo ?
:::

Alors l'intrus serait sur la photo, et ferait partie du décor. C'est la grande règle de cet outil : la base se construit sur un serveur **propre**, idéalement juste après l'installation, avant de le brancher sur Internet. Le nôtre sort du grand nettoyage du chapitre 29, nous savons ce qu'il contient.

Premier contrôle :

```console
root@srv-tilleuls:~# aide --check --config=/etc/aide/aide.conf | sed -n '1,18p'
Start timestamp: 2026-12-23 17:28:57 +0000 (AIDE 0.17.4)
AIDE found differences between database and filesystem!!
Ignored e2fs attributes: EIh

Summary:
  Total number of entries:	3196
  Added entries:		1
  Removed entries:		0
  Changed entries:		0

---------------------------------------------------
Added entries:
---------------------------------------------------

f+++++++++++++++++: /var/lib/aide/aide.db

---------------------------------------------------
The attributes of the (uncompressed) database(s):
```

Une différence ! Avant de paniquer, lisons : le fichier ajouté est… `aide.db`, la base elle-même, qui n'existait pas encore au moment de la photo. Cette petite surprise arrive à tout le monde. On reprend une photo, avec la base dans le cadre :

```console
root@srv-tilleuls:~# aideinit -y -f > /dev/null
Running aide --init...
root@srv-tilleuls:~# aide --check --config=/etc/aide/aide.conf | sed -n '1,8p'
Start timestamp: 2026-12-23 17:28:57 +0000 (AIDE 0.17.4)
AIDE found NO differences between database and filesystem. Looks okay!!
Ignored e2fs attributes: EIh

Number of entries:	3196

---------------------------------------------------
The attributes of the (uncompressed) database(s):
```

`found NO differences`. Retenez cette phrase, vous l'aimerez.

### L'intrus revient

Jouons le rôle du méchant : une porte dérobée, comme au chapitre 29, et une modification plus sournoise. Dans la configuration de SSH, je change un `no` en `yes`, deux lettres pour trois :

```console
root@srv-tilleuls:~# cp /bin/bash /usr/local/bin/.maj
root@srv-tilleuls:~# chmod 4755 /usr/local/bin/.maj
root@srv-tilleuls:~# sed -i 's/^PasswordAuthentication no/PasswordAuthentication yes/' /etc/ssh/sshd_config.d/10-tilleuls.conf
root@srv-tilleuls:~# aide --check --config=/etc/aide/aide.conf | sed -n '1,42p'
Start timestamp: 2026-12-23 17:28:57 +0000 (AIDE 0.17.4)
AIDE found differences between database and filesystem!!
Ignored e2fs attributes: EIh

Summary:
  Total number of entries:	3197
  Added entries:		1
  Removed entries:		0
  Changed entries:		3

---------------------------------------------------
Added entries:
---------------------------------------------------

f+++++++++++++++++: /usr/local/bin/.maj

---------------------------------------------------
Changed entries:
---------------------------------------------------

d =.... mc.. .. . : /etc/ssh/sshd_config.d
f >.... mci.H.. . : /etc/ssh/sshd_config.d/10-tilleuls.conf
d =.... mc.. .. . : /usr/local/bin

---------------------------------------------------
Detailed information about changes:
---------------------------------------------------

Directory: /etc/ssh/sshd_config.d
 Mtime     : 2026-12-23 17:27:55 +0000        | 2026-12-23 17:28:57 +0000
 Ctime     : 2026-12-23 17:27:55 +0000        | 2026-12-23 17:28:57 +0000

File: /etc/ssh/sshd_config.d/10-tilleuls.conf
 Size      : 285                              | 286
 Mtime     : 2026-12-23 17:27:55 +0000        | 2026-12-23 17:28:57 +0000
 Ctime     : 2026-12-23 17:27:55 +0000        | 2026-12-23 17:28:57 +0000
 Inode     : 658929                           | 666124
 SHA256    : 7DcMT1rwJAIVgXEjCzcTwFlmYXORoGBd | xETKjKT5nzzoOaHwQzNCzC3Dd0HcVVJs
             TlN2y3t6pZo=                     | 779205HU6/Q=
 SHA512    : Fi1L/cvbbRBahLz9diFpeAjbISJnkaV+ | 12Z6e5TrIj45Pr4WUyDTDRwpIRxgIYq8
             qfMJ2C5XCUCmvbLY9xhYxXdn7NJl3Cbg | PpugXk09B+VA0XYlb5rqyX67ZVJP6gxJ
             cIJv+375WkdsHS3of8cNBQ==         | 7eSOdJYrcW1/eAoDJM992g==
```

Tout y est. Dans `Added entries`, la ligne de signes `+` : un fichier nouveau, `/usr/local/bin/.maj`. Dans `Changed entries`, chaque lettre compte. La colonne de gauche donne la nature (`f` pour un fichier, `d` pour un dossier) et le sens de variation de la taille (`>` plus gros, `<` plus petit, `=` pareil). Ensuite : `m` et `c` sont les dates, `i` le numéro du fichier sur le disque, et `H`, le plus important, l'**empreinte** : le contenu a changé.

Plus bas, le détail : 285 octets avant, 286 après. Un octet de différence, et toutes les empreintes sont méconnaissables. L'intrus peut remettre la date d'origine avec `touch`, il ne peut pas fabriquer un fichier différent qui ait la même empreinte.

On nettoie :

```console
root@srv-tilleuls:~# rm /usr/local/bin/.maj
root@srv-tilleuls:~# sed -i 's/^PasswordAuthentication yes/PasswordAuthentication no/' /etc/ssh/sshd_config.d/10-tilleuls.conf
root@srv-tilleuls:~# aide --check --config=/etc/aide/aide.conf | sed -n '1,26p'
Start timestamp: 2026-12-23 17:28:57 +0000 (AIDE 0.17.4)
AIDE found differences between database and filesystem!!
Ignored e2fs attributes: EIh

Summary:
  Total number of entries:	3196
  Added entries:		0
  Removed entries:		0
  Changed entries:		3

---------------------------------------------------
Changed entries:
---------------------------------------------------

d =.... mc.. .. . : /etc/ssh/sshd_config.d
f =.... mci.... . : /etc/ssh/sshd_config.d/10-tilleuls.conf
d =.... mc.. .. . : /usr/local/bin

---------------------------------------------------
Detailed information about changes:
---------------------------------------------------

Directory: /etc/ssh/sshd_config.d
 Mtime     : 2026-12-23 17:27:55 +0000        | 2026-12-23 17:28:57 +0000
 Ctime     : 2026-12-23 17:27:55 +0000        | 2026-12-23 17:28:57 +0000
```

Le `H` a disparu : le contenu est redevenu identique. Restent les dates et le numéro du fichier, car `sed -i` a fabriqué un nouveau fichier. AIDE a raison de le signaler : quelqu'un est passé par là.

### Accepter un changement

Les serveurs changent, et c'est normal : une mise à jour, un réglage. Après avoir **lu** le rapport, on photographie le nouvel état :

```console
root@srv-tilleuls:~# aide --update --config=/etc/aide/aide.conf > /dev/null
root@srv-tilleuls:~# cp /var/lib/aide/aide.db.new /var/lib/aide/aide.db
root@srv-tilleuls:~# aide --check --config=/etc/aide/aide.conf > /dev/null; echo "code $?"
code 0
```

`--update` compare **et** écrit une nouvelle base ; la copier par-dessus l'ancienne revient à dire : « je sais, c'est moi ». Le code de retour `0` confirme que tout est calme.

::: error
Le geste dangereux est de mettre à jour la base sans lire. Le jour où vous le faites machinalement, vous tamponnez vous-même le passeport de l'intrus.
:::

### Tous les matins

Le paquet a déjà installé la tâche quotidienne. Regardons ses réglages, provoquons un changement (une ligne dans `/etc/hosts`, qui enverrait les visiteurs de `mises-a-jour` chez le pirate), et lançons-la sans attendre demain :

```console
root@srv-tilleuls:~# run-parts --test /etc/cron.daily
/etc/cron.daily/0anacron
/etc/cron.daily/aide
/etc/cron.daily/apport
/etc/cron.daily/apt-compat
/etc/cron.daily/dpkg
/etc/cron.daily/logrotate
/etc/cron.daily/man-db
root@srv-tilleuls:~# grep -E "^(MAILTO|COMMAND|COPYNEWDB)" /etc/default/aide
MAILTO=root
COMMAND=update
COPYNEWDB=no
root@srv-tilleuls:~# echo "203.0.113.66 mises-a-jour" >> /etc/hosts
root@srv-tilleuls:~# /etc/cron.daily/aide
root@srv-tilleuls:~# grep -E "^(Subject|AIDE found|f )" /var/mail/root
Subject: Daily AIDE report for srv-tilleuls
AIDE found differences between database and filesystem!!
f >.... mc..H.. . : /etc/hosts
```

Le rapport est arrivé dans le courrier de `root`, avec la ligne `/etc/hosts` et son `H`. Sur un vrai serveur, un alias dans `/etc/aliases` enverrait ces messages à une adresse que quelqu'un **lit**. `COPYNEWDB=no` est le bon réglage : la base n'est jamais remplacée toute seule.

Remettons les choses en ordre, et relevons l'empreinte de la base :

```console
root@srv-tilleuls:~# sed -i '/mises-a-jour/d' /etc/hosts
root@srv-tilleuls:~# aide --update --config=/etc/aide/aide.conf > /dev/null
root@srv-tilleuls:~# cp /var/lib/aide/aide.db.new /var/lib/aide/aide.db
root@srv-tilleuls:~# sha256sum /var/lib/aide/aide.db
1eca67c8709c01aafcd4408246e9e0a2f164556e98f5b3b9d0cd27ecc91c1592  /var/lib/aide/aide.db
```

### Et si l'on trafique la base ?

C'est la première idée d'un intrus sérieux : devenir `root`, installer ses outils, puis relancer `aideinit`. Le lendemain matin : *NO differences*. La base est sur la machine qu'elle surveille ; c'est la même faiblesse que les journaux du chapitre 26, et le remède est le même : **ce qui prouve ne reste pas chez la victime**.

Pas besoin de déplacer toute la base : son empreinte suffit. Camille la note dans le coffre, en passant par le bastion :

```console
root@pc-admin:~# oathtool --totp -b 5NIXLACEB3KGO7A4FKL65EURXM
832201
```

```console
user@portable-camille:~$ ssh sauvegarde 'echo "1eca67c8709c01aafcd4408246e9e0a2f164556e98f5b3b9d0cd27ecc91c1592  /var/lib/aide/aide.db" > empreinte-aide.txt; cat empreinte-aide.txt'
Clinique veterinaire des Tilleuls : acces reserve au personnel.
Toute connexion est journalisee. Un acces non autorise est un delit
(article 323-1 du Code penal).
(camille@10.8.0.1) Verification code:
1eca67c8709c01aafcd4408246e9e0a2f164556e98f5b3b9d0cd27ecc91c1592  /var/lib/aide/aide.db
```

Le code est demandé par le bastion, comme au chapitre 32. Le jour du doute, on recalcule `sha256sum` sur le serveur, et l'on compare avec la valeur du coffre. Si elles diffèrent sans que personne ait accepté de changement, ce n'est plus un rapport qu'il faut lire : c'est le chapitre 29.

::: summary
- AIDE photographie les fichiers (droits, dates, **empreintes**) et compare chaque jour.
- La base de référence se construit sur un serveur **propre**.
- `aideinit -y` crée la base ; `aide --check --config=/etc/aide/aide.conf` compare ; `--path-check` teste une règle.
- Dans un rapport : `+` ajouté, `-` retiré, `H` contenu modifié, `>` et `<` pour la taille.
- Excluez ce qui change tous les jours, le moins possible, et surveillez-le autrement.
- `aide --update` puis la copie de `aide.db.new` **après** avoir lu : accepter, c'est signer.
- L'empreinte de la base se garde ailleurs, dans le coffre.
:::
