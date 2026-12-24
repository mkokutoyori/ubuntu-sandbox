## Les systèmes de fichiers

Nous avons fermé les services inutiles, mis le système à jour et réglé le noyau. Reste un dernier terrain, que l'on oublie souvent : les **fichiers** eux-mêmes. Pas leur contenu, mais la façon dont ils sont rangés et ce qu'ils ont le droit de faire. Un attaquant qui a réussi à poser le pied sur le serveur cherche toujours trois choses : un endroit où déposer ses outils, un programme qui lui donnera les droits de `root`, et un fichier important qu'il pourra modifier pour s'installer durablement.

Dans ce chapitre, nous allons lui retirer ces trois cartes, une à une. Tout se passe sur `SRV-TILLEULS`, en tant que `root`.

### Où sont rangés les fichiers ?

Sous Linux, il n'y a qu'une seule arborescence, qui commence à `/`. Mais elle peut être faite de plusieurs morceaux : un disque, une partition, ou même un espace pris dans la mémoire vive. Chaque morceau est un **système de fichiers**, et on l'accroche à un dossier de l'arborescence, que l'on appelle son **point de montage**. La commande `findmnt` montre ces morceaux, et `df` leur occupation :

```console
root@srv-tilleuls:/srv/dossiers# findmnt -t ext4,tmpfs
TARGET      SOURCE    FSTYPE OPTIONS
/           /dev/sda1 ext4   rw,relatime,errors=remount-ro
├─/boot     /dev/sda2 ext4   rw,relatime
├─/dev/shm  tmpfs     tmpfs  rw,nosuid,nodev,inode64
├─/run/lock tmpfs     tmpfs  rw,nosuid,nodev,noexec,relatime,size=5120k,inode64
└─/u01      /dev/sdb1 ext4   rw,relatime
root@srv-tilleuls:/srv/dossiers# df -h -x tmpfs
Filesystem      Size  Used Avail Use% Mounted on
/dev/sda1        48G  8.8M   48G   1% /
/dev/sda2       2.0G     0  2.0G   0% /boot
/dev/sdb1       100G     0  100G   0% /u01
```

On y voit la racine `/` sur la première partition du disque (`/dev/sda1`), une petite partition `/boot` pour le démarrage, et un disque de données monté sur `/u01`. Les deux lignes `tmpfs` sont des systèmes de fichiers un peu spéciaux, rangés en mémoire vive : nous y reviendrons.

Regardez surtout la colonne `OPTIONS`. Chaque montage a ses propres réglages, et certains concernent directement la sécurité. Remarquez aussi ce qui **manque** : `/tmp` n'apparaît pas. Ce n'est pas un système de fichiers à part, c'est un simple dossier de la racine.

Au démarrage, la liste des montages est lue dans le fichier `/etc/fstab` (*file systems table*) :

```console
root@srv-tilleuls:/srv/dossiers# grep -v '^#' /etc/fstab
UUID=3db8bdbd-ffa1-cca5-0fee-089e920ca5b9 / ext4 relatime,errors=remount-ro 0 1
UUID=3ab8b904-cfc0-a977-f5c8-f25174905412 /boot ext4 defaults 0 2
UUID=35b6728e-3b64-c823-cb27-3497109c3770 /u01 ext4 defaults 0 2
```

Une ligne par montage, et six colonnes : ce que l'on monte (ici une partition désignée par son identifiant unique, l'`UUID`), le point de montage, le type de système de fichiers, les options, puis deux nombres qui servent à la sauvegarde et à la vérification au démarrage. Nous n'aurons besoin que des quatre premières.

### /tmp, le dépôt de l'attaquant

Nous l'avons vu au chapitre précédent : tout le monde peut écrire dans `/tmp`. C'est donc l'endroit rêvé pour un attaquant qui vient d'entrer avec un compte ordinaire. Il y dépose un programme, le rend exécutable, et le lance. Faisons l'essai avec un petit script inoffensif :

```console
root@srv-tilleuls:/srv/dossiers# printf '#!/bin/sh\necho Le programme tourne en tant que $(whoami)\n' > /tmp/outil.sh
root@srv-tilleuls:/srv/dossiers# chmod +x /tmp/outil.sh
root@srv-tilleuls:/srv/dossiers# ls -l /tmp/outil.sh
-rwxr-xr-x 1 root root 57 Dec 24 05:55 /tmp/outil.sh
root@srv-tilleuls:/srv/dossiers# /tmp/outil.sh
Le programme tourne en tant que root
```

Rien ne s'y oppose. Or `/tmp` n'a aucune raison d'héberger des programmes : on y range des fichiers de travail, pas des outils. Nous allons donc en faire un système de fichiers à part, avec des options qui interdisent ce genre d'usage. Trois options nous intéressent :

- `noexec` : aucun programme de ce système de fichiers ne peut être exécuté ;
- `nosuid` : les bits *SUID* et *SGID*, que nous verrons dans un instant, n'y ont aucun effet ;
- `nodev` : les fichiers spéciaux de périphérique (ceux qui donnent accès au matériel, comme le disque) n'y fonctionnent pas.

Pour `/tmp`, le type idéal s'appelle `tmpfs` : un système de fichiers rangé en **mémoire vive**. Il est très rapide, et il est vidé à chaque redémarrage, ce qui est exactement ce que l'on attend d'un dossier temporaire. Nous ajoutons une ligne à `/etc/fstab` (l'option `size=512M` limite sa taille, pour qu'on ne puisse pas remplir toute la mémoire), puis nous demandons à `mount` de monter `/tmp` d'après cette ligne :

```console
root@srv-tilleuls:/srv/dossiers# echo 'tmpfs /tmp tmpfs defaults,noexec,nosuid,nodev,size=512M 0 0' >> /etc/fstab
root@srv-tilleuls:/srv/dossiers# mount /tmp
root@srv-tilleuls:/srv/dossiers# findmnt /tmp
TARGET SOURCE FSTYPE OPTIONS
/tmp   tmpfs  tmpfs  rw,nosuid,nodev,noexec,relatime,size=524288k,inode64
root@srv-tilleuls:/srv/dossiers# ls -A /tmp
```

`findmnt` confirme : `/tmp` est maintenant un `tmpfs`, avec nos trois options. Et `ls -A` (qui montre aussi les fichiers cachés) ne montre plus rien : le nouveau système de fichiers est vide. Les fichiers qui se trouvaient dans l'ancien dossier `/tmp` n'ont pas disparu, ils sont simplement **cachés** sous le montage, et redeviendraient visibles si l'on démontait `/tmp`.

::: warning
Sur un serveur en service, montez un nouveau `/tmp` à un moment calme, ou mieux, redémarrez juste après avoir modifié `/etc/fstab` : un programme qui travaillait dans l'ancien `/tmp` pourrait perdre la trace de ses fichiers.
:::

Rejouons notre attaque :

```console
root@srv-tilleuls:/srv/dossiers# printf '#!/bin/sh\necho Le programme tourne en tant que $(whoami)\n' > /tmp/outil.sh
root@srv-tilleuls:/srv/dossiers# chmod +x /tmp/outil.sh
root@srv-tilleuls:/srv/dossiers# /tmp/outil.sh
bash: /tmp/outil.sh: Permission denied
root@srv-tilleuls:/srv/dossiers# echo "code de retour : $?"
code de retour : 126
root@srv-tilleuls:/srv/dossiers# sh /tmp/outil.sh
Le programme tourne en tant que root
```

Refusé : le code de retour 126 signifie « trouvé, mais impossible à exécuter ». En revanche, la dernière ligne montre que le script tourne quand même si on le donne à lire à `sh`. C'est normal : ce n'est plus le script que l'on exécute, c'est `sh`, qui se trouve dans `/usr/bin`, et qui se contente de **lire** le script. `noexec` n'est donc pas une barrière infranchissable. C'est un ralentisseur, qui casse beaucoup d'attaques automatiques et oblige un attaquant à se dévoiler davantage. Comme toujours en sécurité, c'est l'accumulation des protections qui compte.

Les options d'un montage peuvent être changées à chaud, sans démonter, avec `mount -o remount`. Attention toutefois, cela ne fonctionne que sur un point de montage :

```console
root@srv-tilleuls:/srv/dossiers# df -h /tmp
Filesystem      Size  Used Avail Use% Mounted on
tmpfs           512M  4.0K  512M   1% /tmp
root@srv-tilleuls:/srv/dossiers# mount -o remount,noexec /var/tmp; echo "code de retour : $?"
mount: /var/tmp: mount point not mounted or bad option.
code de retour : 32
```

`df` montre notre `/tmp` de 512 Mo (le script y occupe 4 Ko). Quant à `/var/tmp`, l'autre dossier temporaire du système, ce n'est pas un point de montage : `mount` refuse de le « remonter » (le code 32 signifie que le montage a échoué). Pour le protéger, il faudrait lui aussi une ligne dans `/etc/fstab`.

### Les programmes qui changent d'identité

Ouvrons maintenant la deuxième carte de l'attaquant. Au chapitre 7, nous avons vu les droits `r`, `w` et `x`. Il en existe un quatrième, plus discret et beaucoup plus puissant : le bit **SUID** (*Set User ID*). Un programme qui le porte ne s'exécute pas avec l'identité de la personne qui le lance, mais avec celle de son **propriétaire**.

À quoi cela peut-il bien servir ? Prenez `passwd`. Quand Camille change son mot de passe, le programme doit écrire dans `/etc/shadow`, que seul `root` peut modifier. `passwd` appartient donc à `root` et porte le bit SUID : le temps de son exécution, il agit en `root`, et il est écrit pour ne faire qu'une seule chose, changer le mot de passe de la personne qui l'a lancé. Cherchons tous les programmes SUID du serveur avec `find`. L'option `-perm -4000` signifie « dont le bit SUID est allumé », `-xdev` empêche de descendre dans les autres systèmes de fichiers, et `2>/dev/null` fait taire les messages d'erreur :

```console
root@srv-tilleuls:/srv/dossiers# find / -xdev -perm -4000 -type f 2>/dev/null
/usr/bin/sudo
/usr/bin/mount
/usr/bin/umount
/usr/bin/chfn
/usr/bin/chsh
/usr/bin/gpasswd
/usr/bin/newgrp
/usr/bin/su
/usr/bin/passwd
root@srv-tilleuls:/srv/dossiers# ls -l /usr/bin/passwd
-rwsr-xr-x 1 root root 10 Dec 24 03:53 /usr/bin/passwd
```

Dans l'affichage de `ls -l`, le bit SUID remplace le `x` du propriétaire par un `s` : `-rwsr-xr-x`. La liste est courte, et chacun a une bonne raison d'être là : `sudo` et `su` pour changer d'identité, `passwd`, `chsh`, `chfn` et `gpasswd` pour modifier son propre compte, `newgrp` pour changer de groupe, `mount` et `umount` pour monter un disque autorisé.

Son cousin, le bit **SGID** (*Set Group ID*), fait la même chose avec le groupe. On le cherche avec `-perm -2000` :

```console
root@srv-tilleuls:/srv/dossiers# find / -xdev -perm -2000 -type f 2>/dev/null -exec ls -l {} \;
-rwxr-sr-x 1 root shadow 10 Dec 24 03:53 /usr/bin/chage
-rwxr-sr-x 1 root shadow 10 Dec 24 03:53 /usr/bin/expiry
-rwxr-sr-x 1 root tty 10 Dec 24 03:53 /usr/bin/wall
-rwxr-sr-x 1 root _ssh 10 Dec 24 03:53 /usr/bin/ssh-agent
-rwxr-sr-x 1 root crontab 10 Dec 24 03:53 /usr/bin/crontab
-rwxr-sr-x 1 root shadow 10 Dec 24 03:53 /usr/sbin/unix_chkpwd
-rwxr-sr-x 1 root shadow 10 Dec 24 03:53 /usr/sbin/pam_extrausers_chkpwd
```

Ici, le `s` apparaît à la place du `x` du groupe. `chage`, qui affiche les dates d'expiration d'un mot de passe, appartient au groupe `shadow`, le seul groupe autorisé à lire `/etc/shadow`. `crontab`, qui enregistre les tâches planifiées d'un utilisateur, appartient au groupe `crontab`, le seul autorisé à écrire dans le dossier `/var/spool/cron/crontabs` : chacun peut y déposer sa liste de tâches, personne ne peut lire celle du voisin. `expiry` lit lui aussi `/etc/shadow` pour vous dire quand votre mot de passe expire, `wall` appartient au groupe `tty` pour écrire un message sur le terminal de chaque utilisateur connecté, et `unix_chkpwd` est l'aide de PAM qui vérifie le mot de passe d'un programme qui ne tourne pas en `root`, un économiseur d'écran par exemple. Chacun reçoit un seul droit, celui d'un groupe, jamais celui de `root` : c'est la bonne façon de donner un pouvoir.

Et `ping` ? Il a besoin d'envoyer des paquets ICMP bruts, ce qu'un utilisateur ordinaire n'a pas le droit de faire, et il fut longtemps SUID `root` pour cette seule raison. Ubuntu lui donne aujourd'hui beaucoup moins : une **capacité**, c'est-à-dire un seul des pouvoirs de `root`, ici `cap_net_raw`, le droit d'ouvrir une socket brute. Les capacités ne se voient pas dans `ls -l`, il faut les demander à `getcap` :

```console
root@srv-tilleuls:/srv/dossiers# getcap -r / 2>/dev/null
/usr/bin/ping cap_net_raw=ep
/usr/bin/mtr-packet cap_net_raw=ep
```

`=ep` signifie que la capacité est *permise* et *effective* dès le lancement du programme. Si `ping` contenait une faille, l'attaquant n'obtiendrait que le droit d'envoyer des paquets bruts, pas celui de lire `/etc/shadow`. Ajoutez donc `getcap -r /` à votre ronde : une capacité inattendue, `cap_setuid` ou `cap_dac_override` sur un programme inconnu, vaut une copie SUID de `bash`.

Pourquoi tant d'attention ? Parce qu'un programme SUID `root` est un **raccourci vers les pleins pouvoirs**. S'il contient une faille, n'importe qui peut l'exploiter pour devenir `root`. Et un attaquant qui a été `root` un instant aime laisser derrière lui une copie de `bash` avec le bit SUID, bien cachée : elle lui rendra les pleins pouvoirs à la prochaine visite. Jouons le rôle de cet attaquant, puis celui de l'administrateur qui fait sa ronde. L'option `-newer /usr/bin/passwd` ne garde que les fichiers modifiés **après** `passwd`, c'est-à-dire après l'installation du système :

```console
root@srv-tilleuls:/srv/dossiers# cp /usr/bin/bash /var/tmp/.cache-x
root@srv-tilleuls:/srv/dossiers# chmod 4755 /var/tmp/.cache-x
root@srv-tilleuls:/srv/dossiers# find / -xdev -perm -4000 -type f -newer /usr/bin/passwd 2>/dev/null
/var/tmp/.cache-x
root@srv-tilleuls:/srv/dossiers# rm /var/tmp/.cache-x
```

Le nom commence par un point, pour se cacher dans un `ls` ordinaire, et le dossier `/var/tmp` n'attire pas l'attention. Mais `find` l'a trouvé en une seconde. La bonne pratique est simple : **gardez la liste des programmes SUID et SGID de votre serveur**, et comparez-la régulièrement. Tout nouveau venu doit avoir une explication.

### Les fichiers que tout le monde peut modifier

Troisième carte : un fichier important que n'importe qui peut modifier. L'erreur classique est un script lancé chaque nuit par `root`, et laissé avec les droits `777` (lecture, écriture et exécution pour tout le monde) « parce que ça ne marchait pas ». Il suffit alors d'y ajouter une ligne pour qu'elle soit exécutée en `root` la nuit suivante. Créons ce piège, puis cherchons les fichiers ordinaires modifiables par tous avec `-perm -0002` :

```console
root@srv-tilleuls:/srv/dossiers# printf '#!/bin/sh\ntar czf /srv/sauvegarde.tgz /srv/dossiers\n' > /usr/local/bin/sauvegarde.sh
root@srv-tilleuls:/srv/dossiers# chmod 777 /usr/local/bin/sauvegarde.sh
root@srv-tilleuls:/srv/dossiers# find / -xdev -type f -perm -0002 2>/dev/null
/usr/local/bin/sauvegarde.sh
root@srv-tilleuls:/srv/dossiers# chmod 755 /usr/local/bin/sauvegarde.sh
root@srv-tilleuls:/srv/dossiers# find / -xdev \( -nouser -o -nogroup \) 2>/dev/null | head
```

`find` le désigne aussitôt, et un `chmod 755` remet les choses en ordre : seul `root` peut désormais le modifier. La seconde recherche, avec `-nouser` et `-nogroup`, liste les fichiers dont le propriétaire ou le groupe n'existe plus, souvent les restes d'un compte supprimé : un futur compte qui recevrait le même numéro en hériterait. Ici, la liste est vide, grâce au grand ménage du chapitre 9.

### Les programmes sont-ils toujours d'origine ?

Un attaquant devenu `root` a une autre idée : au lieu d'ajouter un fichier, il en **remplace** un. Un faux `ls` qui oublie d'afficher ses fichiers, un faux `sudo` qui note les mots de passe... Le nom est bon, l'emplacement est bon, `find` n'y verra rien. Comment savoir ?

Le gestionnaire de paquets connaît la réponse, car il a installé presque tous les fichiers du système et il en garde la liste. La commande `dpkg -S` (*search*, chercher) dit à quel paquet appartient un fichier :

```console
root@srv-tilleuls:/srv/dossiers# dpkg -S /usr/bin/passwd
passwd: /usr/bin/passwd
root@srv-tilleuls:/srv/dossiers# dpkg -S /usr/local/bin/sauvegarde.sh
dpkg-query: no path found matching pattern /usr/local/bin/sauvegarde.sh
```

`/usr/bin/passwd` vient du paquet qui porte le même nom. Notre script de sauvegarde, lui, n'appartient à aucun paquet : normal, c'est nous qui l'avons écrit. Mais la même réponse pour un programme trouvé dans `/usr/bin` ou `/usr/sbin` doit vous faire lever un sourcil : qui l'a mis là ?

::: info
Un piège, tout de même. Sur Ubuntu, `/bin` n'est plus qu'un raccourci vers `/usr/bin` (et `/sbin` vers `/usr/sbin`), mais certains paquets annoncent encore l'ancien nom. `dpkg -S /usr/bin/ls` ne trouve rien, alors que `dpkg -S /bin/ls` répond `coreutils`. Avant d'accuser qui que ce soit, essayez donc les deux écritures.
:::

`dpkg` garde aussi l'**empreinte** de chaque fichier au moment de son installation : un petit nombre calculé à partir du contenu, et qui change du tout au tout si l'on modifie une seule lettre (nous verrons comment au chapitre 24). La commande `dpkg -V` (*verify*, vérifier) recalcule toutes les empreintes et signale les différences. Jouons l'attaquant en ajoutant une ligne à la fin du programme `id` :

```console
root@srv-tilleuls:/srv/dossiers# echo '# une porte derobee' >> /usr/bin/id
root@srv-tilleuls:/srv/dossiers# dpkg -V
??5?????? c /etc/issue.net
??5??????   /usr/bin/id
??5?????? c /etc/security/faillock.conf
??5?????? c /etc/security/pwquality.conf
??5?????? c /etc/login.defs
??5?????? c /etc/ufw/sysctl.conf
```

Chaque ligne désigne un fichier qui a changé. Le `5` signifie que son empreinte (de type MD5, d'où le `5`) n'est plus la bonne, et les `?` correspondent à des vérifications que `dpkg` ne sait pas faire. La colonne suivante sépare deux mondes :

- avec un `c`, il s'agit d'un fichier de **configuration**. Il est normal qu'il change : c'est nous qui l'avons réglé au fil des chapitres. Vérifiez seulement que vous reconnaissez chacun d'eux ;
- sans `c`, c'est un **programme** ou une donnée du paquet, que personne n'est censé modifier. `/usr/bin/id` saute aux yeux.

Inutile de chercher à réparer le programme à la main. `apt install --reinstall` va rechercher le paquet dans le dépôt et remet ses fichiers d'origine, sans toucher à votre configuration :

```console
root@srv-tilleuls:/srv/dossiers# apt install --reinstall coreutils
Reading package lists... Done
Building dependency tree... Done
Reading state information... Done
0 upgraded, 0 newly installed, 1 reinstalled, 0 to remove and 0 not upgraded.
Preparing to unpack .../coreutils_8.32-4.1ubuntu1.4_amd64.deb ...
Unpacking coreutils (8.32-4.1ubuntu1.4) over (8.32-4.1ubuntu1.4) ...
Setting up coreutils (8.32-4.1ubuntu1.4) ...
root@srv-tilleuls:/srv/dossiers# dpkg -V coreutils
root@srv-tilleuls:/srv/dossiers# echo "code de retour : $?"
code de retour : 0
```

`id` fait partie du paquet `coreutils` (`dpkg -S /usr/bin/id` vous l'aurait dit), et `dpkg -V coreutils` n'a plus rien à redire. En situation réelle, remettre le programme ne suffirait pas : il resterait à comprendre **comment** l'intrus a pu l'écrire.

::: warning
`dpkg -V` compare avec des empreintes rangées sur le serveur lui-même, dans `/var/lib/dpkg/info`. Un attaquant soigneux, devenu `root`, peut les réécrire. L'outil démasque les intrus pressés et les accidents ; il ne prouve pas l'innocence d'une machine. Pour cela, il faut garder les empreintes **ailleurs**, ou réinstaller à partir d'une sauvegarde sûre, comme nous le ferons au chapitre 29.
:::

### Les attributs : quand même root ne peut plus rien

Les droits classiques ont une limite : ils ne s'appliquent pas à `root`. Or un attaquant qui est devenu `root` essaiera de modifier les fichiers sensibles, par exemple d'ajouter un compte dans `/etc/passwd`. Les systèmes de fichiers `ext4` proposent pour cela des **attributs**, des réglages supplémentaires que l'on pose avec `chattr` et que l'on lit avec `lsattr`. Le plus connu est l'attribut `i`, pour **immuable** : le fichier ne peut plus être modifié, renommé ni supprimé, **par personne**, `root` compris. Essayons sur `/etc/passwd` :

```console
root@srv-tilleuls:/srv/dossiers# chattr +i /etc/passwd
root@srv-tilleuls:/srv/dossiers# lsattr /etc/passwd
----i---------e------- /etc/passwd
root@srv-tilleuls:/srv/dossiers# useradd intrus
useradd: cannot open /etc/passwd
root@srv-tilleuls:/srv/dossiers# echo 'intrus:x:0:0::/root:/bin/bash' >> /etc/passwd
bash: /etc/passwd: Operation not permitted
root@srv-tilleuls:/srv/dossiers# rm -f /etc/passwd
rm: cannot remove '/etc/passwd': Operation not permitted
root@srv-tilleuls:/srv/dossiers# chattr -i /etc/passwd
root@srv-tilleuls:/srv/dossiers# lsattr /etc/passwd
--------------e------- /etc/passwd
```

L'attribut `i` apparaît dans la liste de `lsattr` (le `e` qui le suit indique simplement que le fichier est rangé en « extents », la méthode normale d'`ext4`). Ensuite, plus rien ne passe : `useradd` ne peut pas ouvrir le fichier, l'ajout direct d'une ligne échoue, et la suppression aussi. Le message `Operation not permitted` est différent du `Permission denied` habituel : ce ne sont pas les droits qui bloquent, c'est l'attribut.

Bien sûr, `root` peut retirer l'attribut avec `chattr -i`, comme nous venons de le faire. L'attribut ne protège donc pas d'un attaquant patient, mais il l'oblige à une manipulation de plus, que l'on peut surveiller (nous le ferons avec `auditd` au chapitre 27), et il protège très bien des erreurs et des scripts automatiques. Il a aussi un inconvénient : tant qu'il est posé, vous ne pouvez plus créer de compte vous-même. Réservez-le aux fichiers qui ne doivent vraiment plus bouger.

Un autre attribut est précieux pour les journaux : `a`, pour **ajout seulement** (*append only*). On peut écrire à la fin du fichier, mais ni effacer ni réécrire ce qui s'y trouve déjà. C'est exactement ce qu'on attend d'un journal, qu'un intrus aimerait bien nettoyer de ses traces. La clinique tient justement, à côté des dossiers des patients, un petit journal des consultations, `/srv/dossiers/acces.log` :

```console
root@srv-tilleuls:/srv/dossiers# touch /srv/dossiers/acces.log
root@srv-tilleuls:/srv/dossiers# chattr +a /srv/dossiers/acces.log
root@srv-tilleuls:/srv/dossiers# echo "$(date +%F) camille a ouvert le dossier 42" >> /srv/dossiers/acces.log
root@srv-tilleuls:/srv/dossiers# echo efface > /srv/dossiers/acces.log
bash: /srv/dossiers/acces.log: Operation not permitted
root@srv-tilleuls:/srv/dossiers# rm -f /srv/dossiers/acces.log
rm: cannot remove '/srv/dossiers/acces.log': Operation not permitted
root@srv-tilleuls:/srv/dossiers# cat /srv/dossiers/acces.log
2026-12-24 camille a ouvert le dossier 42
root@srv-tilleuls:/srv/dossiers# lsattr /srv/dossiers/acces.log
-----a--------e------- /srv/dossiers/acces.log
```

L'ajout d'une ligne (avec `>>`) a fonctionné, mais l'écrasement (avec `>`) et la suppression ont été refusés. La ligne de Camille est toujours là.

::: info
Les attributs sont une fonction des systèmes de fichiers `ext2`, `ext3` et `ext4` (et de quelques autres). Notre nouveau `/tmp` en `tmpfs` ne les connaît pas : `lsattr` y répond `Operation not supported`.
:::

### Le bilan

```console
root@srv-tilleuls:/srv/dossiers# findmnt -n -o OPTIONS /tmp
rw,nosuid,nodev,noexec,relatime,size=524288k,inode64
root@srv-tilleuls:/srv/dossiers# find / -xdev -type f -perm -0002 2>/dev/null | wc -l
0
root@srv-tilleuls:/srv/dossiers# lsattr /srv/dossiers/acces.log
-----a--------e------- /srv/dossiers/acces.log
root@srv-tilleuls:/srv/dossiers# grep tmpfs /etc/fstab
tmpfs /tmp tmpfs defaults,noexec,nosuid,nodev,size=512M 0 0
```

`/tmp` est un système de fichiers à part, qui refuse d'exécuter les programmes qu'on y dépose, et la ligne de `/etc/fstab` le remontera ainsi à chaque démarrage. Aucun fichier ordinaire n'est modifiable par tout le monde, la liste des programmes SUID et SGID est connue, et le journal des accès aux dossiers ne peut plus qu'être complété.

::: summary
- Un système de fichiers est accroché à l'arborescence en un **point de montage** ; `findmnt` et `df` les listent, `/etc/fstab` les décrit pour le démarrage.
- Les options `noexec`, `nosuid` et `nodev` retirent des pouvoirs à un montage ; on les pose sur les dossiers ouverts à tous, comme `/tmp`, que l'on monte en `tmpfs`.
- `noexec` est un ralentisseur, pas un mur : `sh script` lit un script sans l'exécuter.
- `mount -o remount` change les options d'un point de montage existant, et seulement d'un point de montage.
- Un programme **SUID** s'exécute avec l'identité de son propriétaire, un programme **SGID** avec celle de son groupe ; on les recense avec `find / -xdev -perm -4000` et `-perm -2000`, et tout nouveau venu doit être expliqué.
- Une **capacité** de fichier ne donne qu'un des pouvoirs de `root` (`cap_net_raw` pour `ping`) ; `getcap -r /` les recense.
- `find / -xdev -type f -perm -0002` trouve les fichiers modifiables par tous, `-nouser -o -nogroup` ceux dont le propriétaire a disparu.
- `dpkg -S` donne le paquet auquel appartient un fichier ; `dpkg -V` signale les fichiers modifiés depuis leur installation, `c` marquant ceux de configuration.
- `chattr +i` rend un fichier immuable, même pour `root` ; `chattr +a` n'autorise que l'ajout, idéal pour un journal ; `lsattr` affiche les attributs.
:::
