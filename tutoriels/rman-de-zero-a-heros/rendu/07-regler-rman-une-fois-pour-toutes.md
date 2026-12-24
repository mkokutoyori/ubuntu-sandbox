## Régler RMAN une fois pour toutes

Au chapitre précédent, nous avons écrit `FORMAT '/sauvegardes/%d_%T_%U.bkp'` à chaque sauvegarde. Trois fois, quatre fois… et à chaque fois, la même longue formule. C'est fastidieux, et surtout c'est **fragile** : le jour où vous oublierez la clause, un soir de fatigue, la sauvegarde repartira dans la FRA, sur `srv-ora`, sans que personne ne s'en aperçoive.

Nous avons aussi laissé un problème en suspens : les sauvegardes automatiques du fichier de contrôle restent dans la FRA, quoi que l'on écrive dans `FORMAT`.

Ce chapitre règle les deux problèmes d'un coup. Nous allons apprendre à RMAN nos préférences **une bonne fois pour toutes**, avec la commande `CONFIGURE`. Après cela, un simple `BACKUP DATABASE;` fera exactement ce que nous voulons.

### RMAN a de la mémoire

Commençons par demander à RMAN ce qu'il sait déjà. Lancez RMAN en tant qu'`oracle`, connectez-vous à la base comme d'habitude, et tapez :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> SHOW CHANNEL;
using target database control file instead of recovery catalog
RMAN configuration parameters for database with db_unique_name ORCL are:
RMAN configuration has no stored or default parameters

RMAN> SHOW CONTROLFILE AUTOBACKUP FORMAT;
RMAN configuration parameters for database with db_unique_name ORCL are:
CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '%F'; # default
```

`SHOW` affiche un **réglage** de RMAN. Nous en avons demandé deux : la configuration des canaux, et le format des sauvegardes automatiques du fichier de contrôle.

Pour les canaux, RMAN répond qu'il n'a « ni paramètre enregistré, ni valeur par défaut » : personne ne lui a jamais rien demandé, et il n'y a rien de particulier à dire. Pour le format, en revanche, il affiche une ligne qui se termine par `# default` : c'est la valeur par défaut, `'%F'`, que RMAN applique tant qu'on ne lui a rien dit d'autre.

Regardez bien cette ligne : elle commence par `CONFIGURE`. Ce n'est pas un hasard. Chaque ligne affichée par `SHOW` est une **commande complète**, que vous pourriez copier et coller telle quelle à l'invite `RMAN>` pour obtenir ce réglage. C'est très pratique, vous verrez.

::: question
Où RMAN range-t-il ces réglages ? Dans un fichier de configuration, comme `/etc/fstab` ?
:::

Non : dans le **fichier de contrôle** de la base. Souvenez-vous du chapitre 3, le fichier de contrôle est le carnet de bord de la base, et RMAN y note tout ce qui le concerne : ses sauvegardes, et ses réglages. Conséquence importante : les réglages appartiennent à **la base**, pas à votre session ni au serveur sur lequel vous tapez. Quittez RMAN, relancez-le, connectez-vous depuis une autre machine : vous retrouverez les mêmes réglages.

### Régler le canal disque

Vous vous souvenez de la clause `FORMAT` du canal `disque1`, au chapitre précédent ? Nous allons faire la même chose, mais pour **tous** les canaux disque que RMAN ouvrira désormais tout seul :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT '/sauvegardes/%d_%T_%U.bkp';
using target database control file instead of recovery catalog
new RMAN configuration parameters:
CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT   '/sauvegardes/%d_%T_%U.bkp';
new RMAN configuration parameters are successfully stored
```

RMAN commence par afficher la nouvelle valeur du réglage, sous forme de commande `CONFIGURE` (avec quelques espaces de plus que ce que nous avons tapé : c'est sa façon d'écrire, il ne faut pas y chercher de sens). Puis il confirme que les nouveaux paramètres de configuration sont « enregistrés avec succès ».

`CONFIGURE CHANNEL DEVICE TYPE DISK` veut dire : « pour les canaux de type disque ». Tout ce qui suit s'applique à chaque canal disque que RMAN allouera **automatiquement**, comme `ORA_DISK_1`. Ici, nous lui donnons un `FORMAT`, mais on pourrait aussi lui fixer d'autres choses, comme la taille maximale de ses morceaux. Nous y reviendrons.

### Le fichier de contrôle aussi

Passons au deuxième problème, la sauvegarde automatique du fichier de contrôle. Elle a son propre réglage, celui que `SHOW` nous a montré tout à l'heure :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '/sauvegardes/%F';
using target database control file instead of recovery catalog
new RMAN configuration parameters:
CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '/sauvegardes/%F';
new RMAN configuration parameters are successfully stored
```

Même résultat : la nouvelle valeur, puis la confirmation. Les sauvegardes automatiques du fichier de contrôle partiront désormais dans `/sauvegardes`, sous le nom donné par `%F`.

Ce `%F`, nous l'avons croisé dans le tableau du chapitre précédent sans nous y arrêter. C'est une variable un peu spéciale, qui fabrique un nom de la forme :

```
c-IIIIIIIIII-AAAAMMJJ-QQ
```

- `c-` est un préfixe fixe (c comme *controlfile*) ;
- `IIIIIIIIII` est le **DBID**, le numéro d'identité de la base, que RMAN affiche à chaque connexion ;
- `AAAAMMJJ` est la date du jour ;
- `QQ` est un numéro d'ordre **en hexadécimal**, qui commence à `00` et augmente à chaque sauvegarde automatique de la journée : `00`, `01`, … `09`, `0a`, `0b`, … jusqu'à `ff`.

::: question
Pourquoi un nom aussi compliqué ? `%U` ne suffisait pas ?
:::

C'est une très bonne question, et la réponse est jolie. Imaginez le pire : `srv-ora` a perdu tous ses fichiers de contrôle. Pour retrouver ses sauvegardes, RMAN a besoin… du fichier de contrôle, qui note où elles sont. C'est le problème de l'œuf et de la poule du chapitre 5.

Avec `%F`, RMAN n'a besoin de **rien** pour retrouver la dernière sauvegarde automatique : il connaît le DBID de la base, il connaît la date du jour, il peut donc **deviner** le nom du fichier. Il essaie le numéro d'ordre le plus haut, puis le précédent, puis la veille, et ainsi de suite. Avec `%U`, impossible de deviner quoi que ce soit : le nom dépend d'informations qui sont… dans le fichier de contrôle perdu.

C'est pour cela que RMAN **refuse** un format de sauvegarde automatique qui ne contient pas `%F`. Essayez, pour voir :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '/sauvegardes/cf_%U';
using target database control file instead of recovery catalog
RMAN-00571: ===========================================================
RMAN-00569: =============== ERROR MESSAGE STACK FOLLOWS ===============
RMAN-00571: ===========================================================
RMAN-03002: failure of configure command at 12/21/2026 17:10:25
RMAN-06492: control file AUTOBACKUP format "/sauvegardes/cf_%U" must specify a "%F" format specifier
```

Refusé : RMAN nous rappelle que le format doit contenir `%F`. Notre réglage précédent, lui, n'a pas bougé.

::: remember
Le format des sauvegardes automatiques du fichier de contrôle doit contenir **`%F`** : c'est ce qui permet à RMAN de retrouver la dernière sauvegarde automatique même quand il a perdu le fichier de contrôle. Et notez quelque part le **DBID** de vos bases : il fait partie du nom.
:::

::: info
La sauvegarde automatique ne suit pas seulement vos `BACKUP`. Sur une base en ARCHIVELOG, l'instance la refait **toute seule** quand le contenu du fichier de contrôle change pour de bon : quelques minutes après l'ajout ou la suppression d'un tablespace, l'ajout d'un fichier ou d'un groupe de journaux, et à chaque ouverture `RESETLOGS` (nous y viendrons au chapitre 19). Aucune session RMAN n'est ouverte, personne ne vous prévient : seul le journal d'alerte en garde la trace, avec la ligne `Control autobackup written to DISK device`. Ne soyez donc pas surpris si, un jour, un numéro d'ordre semble avoir été sauté.
:::

### Le bilan : SHOW ALL

Pour voir tous les réglages d'un coup, il y a `SHOW ALL`. Pour bien vérifier qu'ils sont enregistrés dans la base et pas dans notre session, quittez RMAN, relancez-le et reconnectez-vous avant de taper :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> SHOW ALL;
using target database control file instead of recovery catalog
RMAN configuration parameters for database with db_unique_name ORCL are:
CONFIGURE RETENTION POLICY TO REDUNDANCY 1; # default
CONFIGURE BACKUP OPTIMIZATION OFF; # default
CONFIGURE DEFAULT DEVICE TYPE TO DISK; # default
CONFIGURE CONTROLFILE AUTOBACKUP ON; # default
CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '/sauvegardes/%F';
CONFIGURE DEVICE TYPE DISK PARALLELISM 1 BACKUP TYPE TO BACKUPSET; # default
CONFIGURE DATAFILE BACKUP COPIES FOR DEVICE TYPE DISK TO 1; # default
CONFIGURE ARCHIVELOG BACKUP COPIES FOR DEVICE TYPE DISK TO 1; # default
CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT   '/sauvegardes/%d_%T_%U.bkp';
CONFIGURE MAXSETSIZE TO UNLIMITED; # default
CONFIGURE ENCRYPTION FOR DATABASE OFF; # default
CONFIGURE ENCRYPTION ALGORITHM 'AES128'; # default
CONFIGURE COMPRESSION ALGORITHM 'BASIC' AS OF RELEASE 'DEFAULT' OPTIMIZE FOR LOAD TRUE ; # default
CONFIGURE RMAN OUTPUT TO KEEP FOR 7 DAYS; # default
CONFIGURE ARCHIVELOG DELETION POLICY TO NONE; # default
CONFIGURE SNAPSHOT CONTROLFILE NAME TO '/u01/app/oracle/product/19c/dbhome_1/dbs/snapcf_ORCL.f'; # default
```

Voici la carte d'identité complète de RMAN pour la base `ORCL`. Nos deux réglages sont là, et ce sont les seuls à ne **pas** porter la mention `# default` : un coup d'œil suffit pour repérer ce qui a été modifié.

Les autres lignes vous paraissent peut-être mystérieuses. Rassurez-vous : nous les rencontrerons presque toutes dans la suite de ce livre.

| Réglage | Ce qu'il décide | Chapitre |
|---|---|---|
| `RETENTION POLICY` | combien de temps garder les sauvegardes | 12 |
| `BACKUP OPTIMIZATION` | ne pas resauvegarder ce qui l'est déjà | 9 |
| `DEFAULT DEVICE TYPE` | disque ou bande, quand on ne précise rien | aucun : le lab n'a pas de bande |
| `CONTROLFILE AUTOBACKUP` | la sauvegarde automatique du fichier de contrôle | 5 et ce chapitre |
| `DEVICE TYPE DISK PARALLELISM` | combien de canaux ouvrir en même temps | 15 |
| `DATAFILE BACKUP COPIES` | combien d'exemplaires de chaque morceau | 10 |
| `ENCRYPTION` | chiffrer les sauvegardes | partie 4 |
| `COMPRESSION ALGORITHM` | l'algorithme de compression | 10 |
| `ARCHIVELOG DELETION POLICY` | quand effacer les journaux archivés | 8 |
| `SNAPSHOT CONTROLFILE NAME` | voir ci-dessous | ce chapitre |

Un mot sur la dernière ligne, la **copie instantanée** du fichier de contrôle (*snapshot controlfile*). Le fichier de contrôle change sans arrêt pendant que la base tourne ; pour en lire une version cohérente, RMAN commence par en faire une copie, puis travaille sur la copie. Vous n'aurez presque jamais à vous en soucier : sachez seulement que ce fichier existe, et qu'il ne faut pas l'effacer.

### Une sauvegarde sans rien préciser

Le moment de vérité. Sauvegardons toute la base, sans `FORMAT`, sans canal, sans rien. Juste un tag, pour la retrouver :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATABASE TAG 'reglee';
Starting backup at 21-DEC-26
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=107 device type=DISK
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00001 name=/u01/app/oracle/oradata/ORCL/system01.dbf
input datafile file number=00002 name=/u01/app/oracle/oradata/ORCL/sysaux01.dbf
input datafile file number=00003 name=/u01/app/oracle/oradata/ORCL/undotbs01.dbf
input datafile file number=00004 name=/u01/app/oracle/oradata/ORCL/users01.dbf
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
channel ORA_DISK_1: starting piece 1 at 21-DEC-26
channel ORA_DISK_1: finished piece 1 at 21-DEC-26
piece handle=/sauvegardes/ORCL_20261221_0f5aico1_1_1.bkp tag=REGLEE comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:27
Finished backup at 21-DEC-26

Starting Control File and SPFILE Autobackup at 21-DEC-26
piece handle=/sauvegardes/c-1603570525-20261221-00 comment=NONE
Finished Control File and SPFILE Autobackup at 21-DEC-26
```

Regardez les deux lignes `piece handle`. Le morceau de la sauvegarde va dans `/sauvegardes`, avec notre beau nom `ORCL_…_1_1.bkp` : le canal `ORA_DISK_1` a appliqué le `FORMAT` que nous lui avons configuré. Et la sauvegarde automatique du fichier de contrôle, à la fin, va elle aussi dans `/sauvegardes`, sous un nom en `c-…-00` : c'est la première de la journée.

Vérifions depuis `srv-sauv` :

```console
root@srv-sauv:~# ls -lt /srv/sauvegardes | head -3
total 5566480
-rw-r----- 1 oracle oinstall    9650176 Dec 21 17:10 c-1603570525-20261221-00
-rw-r----- 1 oracle oinstall 1421410304 Dec 21 17:10 ORCL_20261221_0f5aico1_1_1.bkp
```

Les deux fichiers sont arrivés. Cette fois, si `srv-ora` brûle cette nuit, nous aurons sur `srv-sauv` à la fois les données **et** le fichier de contrôle. Le problème de l'œuf et de la poule est réglé.

### Qui a le dernier mot ?

Un réglage n'est qu'une valeur **par défaut** : on peut toujours le contourner pour une commande précise. Par exemple, en donnant un `FORMAT` à la commande `BACKUP`, comme au chapitre précédent :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATAFILE 4 FORMAT '/home/oracle/users_%U.bkp';
Starting backup at 21-DEC-26
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=110 device type=DISK
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00004 name=/u01/app/oracle/oradata/ORCL/users01.dbf
channel ORA_DISK_1: starting piece 1 at 21-DEC-26
channel ORA_DISK_1: finished piece 1 at 21-DEC-26
piece handle=/home/oracle/users_0h5aicot_1_1.bkp tag=TAG20261221T171053 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
Finished backup at 21-DEC-26

Starting Control File and SPFILE Autobackup at 21-DEC-26
piece handle=/sauvegardes/c-1603570525-20261221-01 comment=NONE
Finished Control File and SPFILE Autobackup at 21-DEC-26
```

Le morceau va là où la commande l'a demandé. Le `FORMAT` d'une commande l'emporte toujours sur celui du canal. Par contre, la sauvegarde automatique du fichier de contrôle suit, elle, son propre réglage, et part dans `/sauvegardes` : la clause `FORMAT` ne concerne que les morceaux de la commande qui la porte.

Plus subtil : que se passe-t-il si l'on ouvre un canal soi-même, dans un bloc `RUN`, **sans** lui donner de `FORMAT` ?

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> RUN {
2>   ALLOCATE CHANNEL c1 DEVICE TYPE DISK;
3>   BACKUP DATAFILE 4;
4> }
using target database control file instead of recovery catalog
allocated channel: c1
channel c1: SID=113 device type=DISK

Starting backup at 21-DEC-26
channel c1: starting full datafile backup set
channel c1: specifying datafile(s) in backup set
input datafile file number=00004 name=/u01/app/oracle/oradata/ORCL/users01.dbf
channel c1: starting piece 1 at 21-DEC-26
channel c1: finished piece 1 at 21-DEC-26
piece handle=/u01/app/oracle/fast_recovery_area/ORCL/backupset/2026_12_21/o1_mf_nnndf_TAG20261221T171055_xm8omghv_.bkp tag=TAG20261221T171055 comment=NONE
channel c1: backup set complete, elapsed time: 00:00:01
Finished backup at 21-DEC-26

Starting Control File and SPFILE Autobackup at 21-DEC-26
piece handle=/sauvegardes/c-1603570525-20261221-02 comment=NONE
Finished Control File and SPFILE Autobackup at 21-DEC-26
released channel: c1
```

Surprise : le morceau est reparti dans la FRA ! Le réglage `CONFIGURE CHANNEL` ne concerne que les canaux que RMAN ouvre **automatiquement**. Un canal ouvert à la main avec `ALLOCATE CHANNEL` part de zéro : sans `FORMAT`, il écrit là où il écrirait si rien n'était configuré, c'est-à-dire dans la FRA.

::: warning
C'est un piège classique avec les vieux scripts. Vous configurez soigneusement `CONFIGURE CHANNEL … FORMAT`, mais le script de sauvegarde de la nuit, écrit il y a dix ans, ouvre ses canaux avec `ALLOCATE CHANNEL` sans `FORMAT` : il ignore votre réglage. Quand vous reprenez un script, cherchez ses `ALLOCATE CHANNEL`… ou mieux, supprimez-les : avec une bonne configuration, ils ne servent plus à rien.
:::

Résumons qui a le dernier mot, du plus fort au plus faible :

1. le `FORMAT` de la commande `BACKUP` ;
2. le `FORMAT` d'un canal ouvert par `ALLOCATE CHANNEL` ;
3. le `FORMAT` configuré par `CONFIGURE CHANNEL`, mais seulement pour les canaux automatiques ;
4. à défaut de tout cela, la FRA.

### Revenir en arrière

Et si l'on veut retrouver la valeur par défaut d'un réglage ? Il suffit d'ajouter `CLEAR` à la fin de sa commande `CONFIGURE` :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CONFIGURE CHANNEL DEVICE TYPE DISK CLEAR;
using target database control file instead of recovery catalog
old RMAN configuration parameters:
CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT   '/sauvegardes/%d_%T_%U.bkp';
old RMAN configuration parameters are successfully deleted

RMAN> SHOW CHANNEL;
RMAN configuration parameters for database with db_unique_name ORCL are:
RMAN configuration has no stored or default parameters
```

RMAN affiche l'ancienne valeur, et confirme que les anciens paramètres ont été « effacés avec succès ». Un `SHOW CHANNEL` le confirme : plus rien d'enregistré pour les canaux. Remettons tout de suite notre réglage, car nous en aurons besoin dans les chapitres suivants :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT '/sauvegardes/%d_%T_%U.bkp';
using target database control file instead of recovery catalog
new RMAN configuration parameters:
CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT   '/sauvegardes/%d_%T_%U.bkp';
new RMAN configuration parameters are successfully stored
```

::: info
Avant de modifier la configuration d'une base que vous ne connaissez pas, faites un `SHOW ALL` et gardez-en la sortie dans un fichier. Comme chaque ligne est une commande `CONFIGURE` complète, ce fichier vous permettra de tout remettre dans l'état d'origine en un copier-coller.
:::

### Exercice

Sauvegardez le tablespace `REFUGE_DATA`, celui qui contient les données du Refuge, **sans rien préciser** d'autre que son nom. Avant de regarder le résultat, essayez de deviner :

- dans quel répertoire ira le morceau de sauvegarde, et à quoi ressemblera son nom ;
- le nom exact de la sauvegarde automatique du fichier de contrôle, y compris son numéro d'ordre.

Puis vérifiez depuis `srv-sauv`.

#### Correction

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP TABLESPACE refuge_data;
Starting backup at 21-DEC-26
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=120 device type=DISK
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
channel ORA_DISK_1: starting piece 1 at 21-DEC-26
channel ORA_DISK_1: finished piece 1 at 21-DEC-26
piece handle=/sauvegardes/ORCL_20261221_0l5aicp1_1_1.bkp tag=TAG20261221T171057 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
Finished backup at 21-DEC-26

Starting Control File and SPFILE Autobackup at 21-DEC-26
piece handle=/sauvegardes/c-1603570525-20261221-03 comment=NONE
Finished Control File and SPFILE Autobackup at 21-DEC-26
```

Le morceau va dans `/sauvegardes`, sous le nom `ORCL_AAAAMMJJ_…_1_1.bkp`, grâce au canal configuré. La sauvegarde automatique du fichier de contrôle aussi, et pour son numéro d'ordre, il fallait compter : `00` après la sauvegarde complète, `01` après celle de `/home/oracle`, `02` à la fin du bloc `RUN`… et donc `03` maintenant. Chaque commande qui sauvegarde quelque chose déclenche sa sauvegarde automatique, même quand le morceau, lui, part ailleurs. (Si vous avez fait d'autres essais entre-temps, votre numéro sera plus grand : c'est normal.)

```console
root@srv-sauv:~# ls -lt /srv/sauvegardes | head -3
total 5596416
-rw-r----- 1 oracle oinstall    9650176 Dec 21 17:10 c-1603570525-20261221-03
-rw-r----- 1 oracle oinstall    1703936 Dec 21 17:10 ORCL_20261221_0l5aicp1_1_1.bkp
```

Les deux fichiers sont sur `srv-sauv`. Et la commande pour sauvegarder toute la base est désormais aussi courte que possible : `BACKUP DATABASE;`. Toute l'intelligence est dans la configuration.

::: summary
- **`SHOW`** affiche un réglage de RMAN, **`SHOW ALL`** les affiche tous ; chaque ligne est une commande `CONFIGURE` complète, et `# default` signale une valeur par défaut.
- Les réglages sont enregistrés dans le **fichier de contrôle** : ils appartiennent à la base et survivent à la fin de la session.
- **`CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT '…'`** fixe le format de tous les canaux disque ouverts **automatiquement**.
- **`CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '…'`** fixe celui des sauvegardes automatiques du fichier de contrôle ; il doit contenir **`%F`**, qui donne un nom en `c-DBID-AAAAMMJJ-QQ` que RMAN sait retrouver sans fichier de contrôle.
- Le `FORMAT` d'une commande l'emporte sur celui du canal ; un canal ouvert par `ALLOCATE CHANNEL` **ignore** `CONFIGURE CHANNEL`.
- **`CONFIGURE … CLEAR`** rend à un réglage sa valeur par défaut.
:::
