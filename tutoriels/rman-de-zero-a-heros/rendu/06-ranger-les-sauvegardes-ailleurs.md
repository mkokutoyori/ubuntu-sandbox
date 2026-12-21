# Partie 2 : Sauvegarder comme un pro {.part}

::: part-intro
Une sauvegarde, c'est bien. Une **stratégie** de sauvegarde, c'est mieux. Dans cette deuxième partie, nous allons apprendre à choisir où et sous quel nom RMAN écrit ses sauvegardes, à le régler une fois pour toutes, à sauvegarder les journaux archivés, à ne sauvegarder que ce qui a changé, à faire le ménage dans les vieilles sauvegardes, à vérifier qu'elles sont lisibles, et enfin à tout automatiser. À la fin de la partie, le Refuge aura une sauvegarde digne d'une entreprise, qui tourne toute seule chaque nuit.
:::

## Ranger les sauvegardes ailleurs

Au chapitre précédent, RMAN a rangé nos sauvegardes dans la zone de récupération rapide, `/u01/app/oracle/fast_recovery_area`. C'est pratique, c'est rangé, c'est géré par Oracle… et c'est sur `srv-ora`.

Relisez cette phrase. Les sauvegardes de la base sont sur **le même serveur** que la base. Si le disque de `srv-ora` lâche, ou si quelqu'un renverse un café dans la baie, la base et ses sauvegardes disparaissent ensemble. Souvenez-vous de la règle du 3-2-1 du chapitre 1 : au moins une copie doit vivre ailleurs.

Le Refuge a justement un serveur prévu pour cela, `srv-sauv`. Dans ce chapitre, nous allons envoyer nos sauvegardes chez lui à travers le réseau, et en profiter pour apprendre à choisir **le nom** des fichiers que RMAN écrit.

### Le partage du serveur de sauvegarde

Comment `srv-ora` peut-il écrire sur le disque de `srv-sauv` ? Grâce à **NFS** (*Network File System*), le système de fichiers en réseau de Linux. Le principe est simple :

- `srv-sauv` **partage** (on dit qu'il *exporte*) un de ses répertoires, `/srv/sauvegardes` ;
- `srv-ora` **monte** ce partage sur un de ses propres répertoires, `/sauvegardes`.

Une fois le partage monté, tout ce que `srv-ora` écrit dans `/sauvegardes` voyage sur le réseau et atterrit sur le disque de `srv-sauv`. Pour les programmes de `srv-ora`, RMAN compris, `/sauvegardes` est un répertoire comme un autre : ils ne savent même pas que les données partent ailleurs.

Le partage a déjà été déclaré dans le fichier `/etc/fstab` de `srv-ora`, le fichier qui liste les systèmes de fichiers à monter. Connectez-vous en `root` sur `srv-ora`, et regardons cela :

```console
root@srv-ora:~# grep sauvegardes /etc/fstab
srv-sauv:/srv/sauvegardes /sauvegardes nfs defaults 0 0
root@srv-ora:~# mount -a
root@srv-ora:~# mount | grep /sauvegardes
srv-sauv:/srv/sauvegardes on /sauvegardes type nfs (rw,relatime)
root@srv-ora:~# df -h /sauvegardes
Filesystem                 Size  Used Avail Use% Mounted on
srv-sauv:/srv/sauvegardes   48G  8.3M   48G   1% /sauvegardes
root@srv-ora:~# ls -ld /sauvegardes
drwxrwxr-x 2 oracle oinstall 4096 Dec 19 22:36 /sauvegardes
```

La première commande affiche la ligne de `/etc/fstab` qui nous intéresse. Elle se lit de gauche à droite : **quoi** monter (le répertoire `/srv/sauvegardes` du serveur `srv-sauv`), **où** le monter (`/sauvegardes`), avec **quel type** de système de fichiers (`nfs`) et **quelles options** (`defaults`, les options par défaut). Les deux zéros de la fin ne concernent pas NFS ; ils disent simplement de ne jamais sauvegarder ni vérifier ce système de fichiers au démarrage.

`mount -a` monte tout ce qui est déclaré dans `/etc/fstab` et qui ne l'est pas encore. Elle n'a rien affiché : sous Linux, pas de nouvelles, bonnes nouvelles.

`mount | grep` confirme que le partage est bien monté, en NFS et en lecture-écriture (`rw`). Et `df -h` nous donne sa taille : 48 Go. Ce n'est pas le disque de `srv-ora`, c'est celui de `srv-sauv`, vu à travers le réseau.

Enfin, `ls -ld` montre que le répertoire appartient à `oracle` et au groupe `oinstall`, qui ont le droit d'y écrire. C'est indispensable : ce sont les processus de la base, qui tournent sous l'identité `oracle`, qui écriront les sauvegardes.

::: info
Sur un vrai serveur, la ligne de `/etc/fstab` suffit : le partage est monté automatiquement à chaque démarrage. Le lab fait de même : chaque fois que vous l'ouvrez, `srv-ora` monte le partage tout seul, et c'est pour cela que `mount -a` n'avait rien à faire. Gardez pourtant ce réflexe : après avoir ajouté une ligne à `/etc/fstab`, `mount -a` la teste tout de suite, au lieu de vous laisser découvrir une faute de frappe au prochain redémarrage.
:::

Vérifions que `oracle` peut vraiment écrire dans le partage. Passez sous l'identité `oracle`, créez un fichier vide, regardez-le, puis effacez-le :

```console
oracle@srv-ora:~$ touch /sauvegardes/essai
oracle@srv-ora:~$ ls -l /sauvegardes
total 0
-rw-r--r-- 1 oracle oinstall 0 Dec 19 22:37 essai
oracle@srv-ora:~$ rm /sauvegardes/essai
```

Le fichier a bien été créé, et il appartient à `oracle`. Nous pouvons travailler.

::: question
Comment `srv-sauv` sait-il que le fichier appartient à `oracle` ? C'est un autre serveur, avec ses propres utilisateurs !
:::

Excellente question. NFS ne transmet pas le **nom** des utilisateurs, mais leur **numéro**. Au chapitre 2, `id` nous a montré que `oracle` porte le numéro 54321 sur `srv-ora`. Sur `srv-sauv`, l'utilisateur `oracle` a été créé avec le même numéro, et c'est pour cela que tout le monde est d'accord. Si les numéros différaient, les fichiers sembleraient appartenir à quelqu'un d'autre de l'autre côté du réseau, et les droits ne voudraient plus rien dire.

::: remember
Pour partager des fichiers en NFS entre deux serveurs Oracle, l'utilisateur `oracle` et le groupe `oinstall` doivent porter **les mêmes numéros** sur les deux machines.
:::

### La clause FORMAT

Le partage est prêt ; reste à dire à RMAN de s'en servir. C'est le rôle de la clause `FORMAT` de la commande `BACKUP` : elle donne le chemin **et le modèle de nom** des morceaux de sauvegarde. Lancez RMAN en tant qu'`oracle` et tapez :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATABASE FORMAT '/sauvegardes/%U';
Starting backup at 19-DEC-26
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00001 name=/u01/app/oracle/oradata/ORCL/system01.dbf
input datafile file number=00002 name=/u01/app/oracle/oradata/ORCL/sysaux01.dbf
input datafile file number=00003 name=/u01/app/oracle/oradata/ORCL/undotbs01.dbf
input datafile file number=00004 name=/u01/app/oracle/oradata/ORCL/users01.dbf
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
channel ORA_DISK_1: starting piece 1 at 19-DEC-26
channel ORA_DISK_1: finished piece 1 at 19-DEC-26
piece handle=/sauvegardes/055adn55_1_1 tag=TAG20261219T223725 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:34
Finished backup at 19-DEC-26

Starting Control File and SPFILE Autobackup at 19-DEC-26
piece handle=/u01/app/oracle/fast_recovery_area/ORCL/autobackup/2026_12_19/o1_mf_s_1252449479_qm1h3q13_.bkp comment=NONE
Finished Control File and SPFILE Autobackup at 19-DEC-26
```

Comparez la ligne `piece handle` avec celle du chapitre 5. Le morceau n'est plus dans la FRA, il est dans `/sauvegardes`. Et son nom n'a plus rien à voir avec les noms `o1_mf_…` d'Oracle : c'est une suite de caractères comme `055adkhb_1_1` (le vôtre sera différent).

C'est le travail de `%U`. Dans un modèle de nom, tout ce qui commence par `%` est une **variable** que RMAN remplace au moment d'écrire le fichier, et `%U` veut dire « un nom **unique** ». RMAN le fabrique en mettant bout à bout :

- un nom de huit caractères, calculé à partir du numéro du jeu de sauvegarde et de l'heure à laquelle il a été créé (c'est la variable `%u`, en minuscule) ;
- le numéro du morceau dans le jeu (`%p`) ;
- le numéro de l'exemplaire du morceau (`%c`), utile quand on demande à RMAN d'écrire plusieurs copies de chaque morceau.

Le résultat est garanti unique : deux morceaux ne porteront jamais le même nom.

::: info
`%U` est donc le raccourci de `%u_%p_%c`, comme le dit la documentation d'Oracle pour la version 19c de ce laboratoire. Les versions 23ai y glissent en plus le numéro du jeu (`%u_%s_%p_%c`) : ne soyez pas surpris de voir un morceau de plus sur une base plus récente. Peu importe : ce qui compte, c'est que le nom soit unique.
:::

Remarquez aussi la fin du compte rendu : la sauvegarde automatique du fichier de contrôle, elle, est **restée dans la FRA**. La clause `FORMAT` ne concerne que les morceaux de la commande `BACKUP` qui la porte ; la sauvegarde automatique a ses propres réglages. Gardez ce détail dans un coin de votre tête, nous y reviendrons à la fin du chapitre.

Allons voir de l'autre côté du réseau. Connectez-vous en `root` sur `srv-sauv` et listez le répertoire partagé :

```console
root@srv-sauv:~# ls -l /srv/sauvegardes
total 1740800
-rw-r----- 1 oracle oinstall 1782579200 Dec 19 22:37 055adn55_1_1
```

Le morceau est bien là, sur le disque de `srv-sauv`, avec la taille que RMAN a écrite et les mêmes droits `-rw-r-----` que dans la FRA. Si `srv-ora` disparaissait maintenant, cette sauvegarde lui survivrait.

### Les variables de FORMAT

`%U` n'est pas la seule variable. Voici celles que vous rencontrerez le plus souvent :

| Variable | Remplacée par |
|---|---|
| `%U` | un nom unique (la combinaison ci-dessus) |
| `%u` | huit caractères tirés du numéro du jeu et de son heure de création |
| `%d` | le nom de la base (`ORCL`) |
| `%T` | la date du jour, sous la forme `AAAAMMJJ` |
| `%s` | le numéro du jeu de sauvegarde |
| `%p` | le numéro du morceau dans le jeu |
| `%c` | le numéro de l'exemplaire du morceau |
| `%t` | l'heure de création du jeu, sous la forme d'un nombre |
| `%F` | le nom spécial des sauvegardes automatiques du fichier de contrôle, construit à partir du DBID |

On peut les combiner librement, et les entourer de texte fixe. Tout l'art consiste à obtenir des noms **uniques** et **lisibles**.

### Le piège du nom fixe

Commençons par un contre-exemple. Sauvegardons le fichier de données numéro 4, celui du tablespace `USERS`, sous un nom choisi par nous, sans aucune variable :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATAFILE 4 FORMAT '/sauvegardes/users.bkp';
Starting backup at 19-DEC-26
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00004 name=/u01/app/oracle/oradata/ORCL/users01.dbf
channel ORA_DISK_1: starting piece 1 at 19-DEC-26
channel ORA_DISK_1: finished piece 1 at 19-DEC-26
piece handle=/sauvegardes/users.bkp tag=TAG20261219T223800 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:02
Finished backup at 19-DEC-26

Starting Control File and SPFILE Autobackup at 19-DEC-26
piece handle=/u01/app/oracle/fast_recovery_area/ORCL/autobackup/2026_12_19/o1_mf_s_1252449482_0djeli68_.bkp comment=NONE
Finished Control File and SPFILE Autobackup at 19-DEC-26
```

Tout s'est bien passé : le morceau s'appelle exactement `users.bkp`. Pratique, non ? Le lendemain, vous relancez la même commande pour avoir une sauvegarde fraîche :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATAFILE 4 FORMAT '/sauvegardes/users.bkp';
Starting backup at 19-DEC-26
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00004 name=/u01/app/oracle/oradata/ORCL/users01.dbf
channel ORA_DISK_1: starting piece 1 at 19-DEC-26
RMAN-00571: ===========================================================
RMAN-00569: =============== ERROR MESSAGE STACK FOLLOWS ===============
RMAN-00571: ===========================================================
RMAN-03009: failure of backup command on ORA_DISK_1 channel at 12/19/2026 22:38:03
ORA-19504: failed to create file "/sauvegardes/users.bkp"
ORA-27038: created file already exists
Additional information: 1
```

Patatras. RMAN a commencé le travail, puis s'est arrêté net au moment de créer le morceau, avec une pile d'erreurs.

Prenons l'habitude de lire ces piles, car vous en verrez d'autres. Les trois lignes `RMAN-00571` et `RMAN-00569` ne sont qu'un encadré qui annonce « voici les erreurs ». Vient ensuite `RMAN-03009`, qui dit **quelle** commande a échoué, sur **quel** canal et **à quelle heure**. Puis les erreurs `ORA-`, renvoyées par la base, qui disent **pourquoi**, de la plus générale à la plus précise : `ORA-19504`, impossible de créer le fichier `/sauvegardes/users.bkp`, parce que (`ORA-27038`) ce fichier existe déjà.

RMAN **refuse d'écraser** un fichier existant. Et c'est tant mieux ! Imaginez qu'il l'ait écrasé, et que la nouvelle sauvegarde échoue à moitié : vous auriez perdu l'ancienne sans avoir la nouvelle. Mais cela veut dire qu'un nom fixe ne fonctionne qu'**une seule fois**. Dans un script lancé chaque nuit, la sauvegarde de la deuxième nuit échouerait… et toutes les suivantes avec elle.

::: remember
Un modèle de nom doit garantir l'**unicité** : mettez toujours `%U` dans vos clauses `FORMAT`, ou au minimum une combinaison comme `%s_%p` qui change à chaque morceau.
:::

### Des noms lisibles

`%U` garantit l'unicité, mais `055adkhb_1_1` ne dit pas grand-chose à un humain. Dans six mois, en listant le répertoire, vous aimeriez savoir d'un coup d'œil de quelle base et de quel jour date chaque fichier. Ajoutons donc le nom de la base et la date devant `%U`, et profitons-en pour poser un tag :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATABASE FORMAT '/sauvegardes/%d_%T_%U.bkp' TAG 'refuge_complet';
Starting backup at 19-DEC-26
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00001 name=/u01/app/oracle/oradata/ORCL/system01.dbf
input datafile file number=00002 name=/u01/app/oracle/oradata/ORCL/sysaux01.dbf
input datafile file number=00003 name=/u01/app/oracle/oradata/ORCL/undotbs01.dbf
input datafile file number=00004 name=/u01/app/oracle/oradata/ORCL/users01.dbf
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
channel ORA_DISK_1: starting piece 1 at 19-DEC-26
channel ORA_DISK_1: finished piece 1 at 19-DEC-26
piece handle=/sauvegardes/ORCL_20261219_095adn6b_1_1.bkp tag=REFUGE_COMPLET comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:34
Finished backup at 19-DEC-26

Starting Control File and SPFILE Autobackup at 19-DEC-26
piece handle=/u01/app/oracle/fast_recovery_area/ORCL/autobackup/2026_12_19/o1_mf_s_1252449517_g0z1a7dd_.bkp comment=NONE
Finished Control File and SPFILE Autobackup at 19-DEC-26
```

Le morceau s'appelle maintenant `ORCL_20261215_…_1_1.bkp` : la base, la date, puis le nom unique. L'extension `.bkp` n'a aucune signification pour RMAN, c'est une simple convention qui aide les humains à reconnaître une sauvegarde.

::: info
Vous pouvez mettre plusieurs bases sur le même serveur de sauvegarde, dans le même répertoire : grâce à `%d`, chacune y reconnaîtra ses petits. En pratique, on préfère tout de même un sous-répertoire par base, plus facile à surveiller et à nettoyer.
:::

### Les canaux, à la main

Au chapitre 5, nous avons vu que RMAN ouvre un **canal** pour faire le travail, `ORA_DISK_1`, et nous l'avons laissé faire. On peut aussi ouvrir ses canaux soi-même, avec la commande `ALLOCATE CHANNEL`. Elle ne s'emploie qu'à l'intérieur d'un **bloc `RUN`**, une suite de commandes entre accolades que RMAN exécute d'un seul tenant :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> RUN {
2> ALLOCATE CHANNEL disque1 DEVICE TYPE DISK FORMAT '/sauvegardes/%d_%T_%U.bkp';
3> BACKUP DATABASE TAG 'canal_manuel';
4> }
using target database control file instead of recovery catalog
allocated channel: disque1
channel disque1: SID=100 device type=DISK

Starting backup at 19-DEC-26
channel disque1: starting full datafile backup set
channel disque1: specifying datafile(s) in backup set
input datafile file number=00001 name=/u01/app/oracle/oradata/ORCL/system01.dbf
input datafile file number=00002 name=/u01/app/oracle/oradata/ORCL/sysaux01.dbf
input datafile file number=00003 name=/u01/app/oracle/oradata/ORCL/undotbs01.dbf
input datafile file number=00004 name=/u01/app/oracle/oradata/ORCL/users01.dbf
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
channel disque1: starting piece 1 at 19-DEC-26
channel disque1: finished piece 1 at 19-DEC-26
piece handle=/sauvegardes/ORCL_20261219_0b5adn7e_1_1.bkp tag=CANAL_MANUEL comment=NONE
channel disque1: backup set complete, elapsed time: 00:00:34
Finished backup at 19-DEC-26

Starting Control File and SPFILE Autobackup at 19-DEC-26
piece handle=/u01/app/oracle/fast_recovery_area/ORCL/autobackup/2026_12_19/o1_mf_s_1252449552_yk5kxw2d_.bkp comment=NONE
Finished Control File and SPFILE Autobackup at 19-DEC-26
released channel: disque1
```

Plusieurs choses à remarquer.

D'abord, les invites `2>`, `3>` et `4>` : un bloc `RUN` s'écrit sur plusieurs lignes, et RMAN n'exécute rien avant l'accolade fermante. Vous reconnaissez le mécanisme du point-virgule, à une échelle plus grande.

Ensuite, le canal s'appelle `disque1`, le nom que nous lui avons donné, et RMAN n'a pas ouvert son canal automatique `ORA_DISK_1` : quand vous allouez un canal vous-même, il vous fait confiance. La clause `FORMAT` est attachée au **canal** et non à la commande `BACKUP` : tout ce que ce canal écrit suit ce modèle.

Enfin, la dernière ligne, `released channel: disque1` : un canal ouvert à la main ne vit que le temps de son bloc `RUN`. À l'accolade fermante, RMAN le referme.

::: question
À quoi bon, puisque `BACKUP … FORMAT` fait la même chose en une ligne ?
:::

Pour une seule commande, aucun intérêt, c'est vrai. Mais un bloc `RUN` peut contenir plusieurs commandes qui partagent les mêmes canaux, et l'on peut y ouvrir **plusieurs** canaux pour que RMAN travaille sur plusieurs fichiers à la fois. Et surtout, vous croiserez des blocs `RUN { ALLOCATE CHANNEL … }` dans presque tous les vieux scripts de sauvegarde : pendant longtemps, c'était la seule façon de choisir où écrire. Au prochain chapitre, nous verrons comment s'en passer, en réglant les canaux une fois pour toutes.

### Faisons le point

Demandons à RMAN la liste de nos sauvegardes :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> LIST BACKUP SUMMARY;
using target database control file instead of recovery catalog

List of Backups
===============
Key     TY LV S Device Type Completion Time #Pieces #Copies Compressed Tag
------- -- -- - ----------- --------------- ------- ------- ---------- ---
1       B  F  A DISK        19-DEC-26       1       1       NO         TAG20261219T223615
2       B  F  A DISK        19-DEC-26       1       1       NO         TAG20261219T223649
3       B  F  A DISK        19-DEC-26       1       1       NO         PORTES_OUVERTES
4       B  F  A DISK        19-DEC-26       1       1       NO         TAG20261219T223724
5       B  F  A DISK        19-DEC-26       1       1       NO         TAG20261219T223725
6       B  F  A DISK        19-DEC-26       1       1       NO         TAG20261219T223759
7       B  F  A DISK        19-DEC-26       1       1       NO         TAG20261219T223800
8       B  F  A DISK        19-DEC-26       1       1       NO         TAG20261219T223802
9       B  F  A DISK        19-DEC-26       1       1       NO         REFUGE_COMPLET
10      B  F  A DISK        19-DEC-26       1       1       NO         TAG20261219T223837
11      B  F  A DISK        19-DEC-26       1       1       NO         CANAL_MANUEL
12      B  F  A DISK        19-DEC-26       1       1       NO         TAG20261219T223912
```

On retrouve nos tags `REFUGE_COMPLET` et `CANAL_MANUEL`, au milieu des tags fabriqués par RMAN. Et la tentative ratée du nom fixe ? Elle n'a laissé **aucune** trace : RMAN ne note dans son référentiel que les sauvegardes qui ont réussi.

Maintenant, posons la question qui fâche : où sont les sauvegardes du **fichier de contrôle** ?

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> LIST BACKUP OF CONTROLFILE;
using target database control file instead of recovery catalog

List of Backup Sets
===================

BS Key  Type LV Size       Device Type Elapsed Time Completion Time
------- ---- -- ---------- ----------- ------------ ---------------
2       Full    9.20M      DISK        00:00:01     19-DEC-26
        BP Key: 2   Status: AVAILABLE  Compressed: NO  Tag: TAG20261219T223649
        Piece Name: /u01/app/oracle/fast_recovery_area/ORCL/autobackup/2026_12_19/o1_mf_s_1252449409_kpgzc3qj_.bkp
  Control File Included: Ckp SCN: 1000677      Ckp time: 19-DEC-26
[... 29 lignes omises ...]
BS Key  Type LV Size       Device Type Elapsed Time Completion Time
------- ---- -- ---------- ----------- ------------ ---------------
12      Full    9.20M      DISK        00:00:01     19-DEC-26
        BP Key: 12   Status: AVAILABLE  Compressed: NO  Tag: TAG20261219T223912
        Piece Name: /u01/app/oracle/fast_recovery_area/ORCL/autobackup/2026_12_19/o1_mf_s_1252449552_yk5kxw2d_.bkp
  Control File Included: Ckp SCN: 1000683      Ckp time: 19-DEC-26
```

Toutes dans la FRA, sur `srv-ora`. Faites le compte : si `srv-ora` brûle cette nuit, nous aurons sur `srv-sauv` toutes les données de la base… mais aucune copie du fichier de contrôle, celui qui sait où sont les sauvegardes. Le problème de l'œuf et de la poule du chapitre 5 revient au galop. Pas de panique, nous le réglerons au prochain chapitre.

Pour finir, jetons un œil au répertoire partagé depuis `srv-ora` :

```console
oracle@srv-ora:~$ ls -l /sauvegardes
total 5324800
-rw-r----- 1 oracle oinstall 1782579200 Dec 19 22:37 055adn55_1_1
-rw-r----- 1 oracle oinstall 1782579200 Dec 19 22:38 ORCL_20261219_095adn6b_1_1.bkp
-rw-r----- 1 oracle oinstall 1782579200 Dec 19 22:38 ORCL_20261219_0b5adn7e_1_1.bkp
-rw-r----- 1 oracle oinstall  104857600 Dec 19 22:38 users.bkp
```

Trois sauvegardes complètes de la base et notre `users.bkp`, toutes avec des droits `-rw-r-----`. Le partage commence à se remplir.

::: warning
Une sauvegarde complète du Refuge pèse ici plus de 1,7 Go, et nous en avons déjà fait trois en quelques minutes. Sur un vrai serveur, l'espace de sauvegarde n'est pas infini : `df -h /sauvegardes` doit faire partie de votre routine. Nous verrons au chapitre sur la politique de conservation comment laisser RMAN faire le ménage lui-même.
:::

### Exercice

Avant de passer au chapitre suivant, un petit exercice pour vérifier que vous avez tout compris.

Le fichier de données numéro 5, celui du tablespace `REFUGE_DATA`, contient toutes les données du Refuge. Sauvegardez-le dans `/sauvegardes`, sous un nom de la forme `refuge_` suivi du nom de la base, du numéro du jeu et du numéro du morceau, séparés par des tirets bas, avec l'extension `.bkp` et le tag `REFUGE_DONNEES`. Puis vérifiez depuis `srv-sauv` que le morceau est bien arrivé.

#### Correction

Il suffit d'assembler les bonnes variables : `%d` pour la base, `%s` pour le jeu, `%p` pour le morceau.

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATAFILE 5 FORMAT '/sauvegardes/refuge_%d_%s_%p.bkp' TAG 'refuge_donnees';
Starting backup at 19-DEC-26
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
channel ORA_DISK_1: starting piece 1 at 19-DEC-26
channel ORA_DISK_1: finished piece 1 at 19-DEC-26
piece handle=/sauvegardes/refuge_ORCL_13_1.bkp tag=REFUGE_DONNEES comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
Finished backup at 19-DEC-26

Starting Control File and SPFILE Autobackup at 19-DEC-26
piece handle=/u01/app/oracle/fast_recovery_area/ORCL/autobackup/2026_12_19/o1_mf_s_1252449554_lybiq35v_.bkp comment=NONE
Finished Control File and SPFILE Autobackup at 19-DEC-26
```

Ce nom est unique : deux jeux de sauvegarde n'ont jamais le même numéro, et deux morceaux d'un même jeu non plus. Et sur `srv-sauv` :

```console
root@srv-sauv:~# ls -l /srv/sauvegardes/refuge_*
-rw-r----- 1 oracle oinstall 52428800 Dec 19 22:39 /srv/sauvegardes/refuge_ORCL_13_1.bkp
```

Le morceau est là. Attention aux majuscules en écrivant vos modèles : les variables de `FORMAT` sont sensibles à la casse, et `%T` (la date) ne veut pas dire la même chose que `%t` (l'heure de création du jeu).

::: summary
- Une sauvegarde rangée sur le même serveur que la base disparaît avec lui : envoyez-la **ailleurs**.
- Un partage **NFS** permet à `srv-ora` d'écrire sur le disque de `srv-sauv` comme dans un répertoire local ; il se déclare dans `/etc/fstab` et se monte avec `mount -a`.
- En NFS, les utilisateurs sont identifiés par leur **numéro** : `oracle` doit porter le même sur les deux machines.
- La clause **`FORMAT`** de `BACKUP` choisit le répertoire et le modèle de nom des morceaux.
- `%U` produit un nom **unique** ; `%d`, `%T`, `%s`, `%p` et leurs amies le rendent lisible.
- RMAN **n'écrase jamais** un fichier existant (`ORA-19504`, `ORA-27038`) : un nom fixe ne marche qu'une fois.
- `ALLOCATE CHANNEL`, dans un bloc **`RUN`**, ouvre un canal à la main, avec son propre `FORMAT` ; il est refermé à la fin du bloc.
- `FORMAT` ne concerne pas la sauvegarde automatique du fichier de contrôle, qui reste dans la FRA.
:::
