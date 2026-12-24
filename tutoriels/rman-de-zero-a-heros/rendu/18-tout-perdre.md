## Tout perdre

Lundi, fin de matinée. Le contrôleur de disques du serveur rend l'âme et emporte tout ce qui était rangé derrière lui : les huit fichiers de données de la base. Tous. Le téléphone sonne, et c'est pour vous.

C'est le scénario qui fait peur, celui pour lequel on fait des sauvegardes. La bonne nouvelle, c'est que vous savez déjà presque tout. La mauvaise, c'est que ces pannes-là préfèrent arriver à trois heures du matin, et qu'à cette heure-là, on ne réfléchit pas bien. Alors faisons-le maintenant, une première fois, au calme.

### La catastrophe

Avant l'accident, un dernier don arrive, un gros :

```sqlplus
SQL> INSERT INTO refuge.dons VALUES (9002, 'Mairie de Rennes', 500, DATE '2027-01-18');

1 row created.

SQL> COMMIT;

Commit complete.
```

Retenez-le bien : il n'est dans **aucune** sauvegarde, puisque la dernière date d'avant. Nous verrons s'il survit. Et maintenant, adieu les fichiers, sur les deux disques :

```console
oracle@srv-ora:~$ rm /u01/app/oracle/oradata/ORCL/*.dbf /u02/oradata/ORCL/*.dbf
oracle@srv-ora:~$ ls /u01/app/oracle/oradata/ORCL /u02/oradata/ORCL
/u01/app/oracle/oradata/ORCL:
control01.ctl  redo01.log  redo03.log
control02.ctl  redo02.log  suivi_blocs.chg

/u02/oradata/ORCL:
```

Plus un seul `.dbf`. Regardez tout de même ce qui reste : les fichiers de contrôle (`control01.ctl`, `control02.ctl`) et les journaux en ligne (`redo01.log` et ses frères). Ce sont eux qui vont nous sauver la mise.

::: question
Et s'ils avaient disparu aussi ?
:::

Alors l'histoire serait différente, et un peu plus longue. Le fichier de contrôle aura droit à son propre chapitre, le 20. Quant aux journaux en ligne, ils contiennent les toutes dernières modifications, celles qui ne sont encore archivées nulle part : les perdre, c'est perdre ces modifications-là.

::: remember
Voilà pourquoi, sur une vraie base, on ne range **jamais** tout au même endroit. Les fichiers de données d'un côté ; une copie du fichier de contrôle et des journaux en ligne sur un autre disque ; les sauvegardes sur une autre machine. Notre `srv-sauv` n'est pas un luxe.
:::

### Constater

L'instance tourne encore, mais elle n'a plus rien sous les pieds. On coupe, puis on redémarre pour voir jusqu'où elle arrive :

```sqlplus
SQL> SHUTDOWN ABORT
ORACLE instance shut down.
SQL> STARTUP
ORACLE instance started.

Total System Global Area  536868920 bytes
Fixed Size                  8898616 bytes
Variable Size             205520896 bytes
Database Buffers          314572800 bytes
Redo Buffers                7876608 bytes
Database mounted.
ORA-01157: cannot identify/lock data file 1 - see DBWR trace file
ORA-01110: data file 1: '/u01/app/oracle/oradata/ORCL/system01.dbf'
```

Montée, mais pas ouverte. Oracle s'arrête au premier fichier manquant, le numéro 1. Le premier, mais pas le seul :

```sqlplus
SQL> SELECT file#, online_status, error FROM v$recover_file;

     FILE# ONLINE_
---------- -------
ERROR
-----------------------------------------------------------------
         1 ONLINE
FILE NOT FOUND

         2 ONLINE
FILE NOT FOUND

         3 ONLINE
FILE NOT FOUND

     FILE# ONLINE_
---------- -------
ERROR
-----------------------------------------------------------------
         4 ONLINE
FILE NOT FOUND

         5 ONLINE
FILE NOT FOUND

         6 ONLINE
FILE NOT FOUND

     FILE# ONLINE_
---------- -------
ERROR
-----------------------------------------------------------------
         7 ONLINE
FILE NOT FOUND

         8 ONLINE
FILE NOT FOUND

8 rows selected.
```

Huit fichiers, huit `FILE NOT FOUND`. Le diagnostic est vite fait.

### Regarder avant de sauter

Avant de lancer une restauration qui peut durer des heures, prenons une minute pour demander à RMAN ce qu'il **compte** faire. Vous avez croisé `PREVIEW` au chapitre 13 ; le voici dans son vrai rôle :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525, not open)

RMAN> RESTORE DATABASE PREVIEW SUMMARY;
Starting restore at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=564 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=565 device type=DISK

List of Backups
===============
Key     TY LV S Device Type Completion Time #Pieces #Copies Compressed Tag
------- -- -- - ----------- --------------- ------- ------- ---------- ---
93      B  F  A DISK        05-JAN-27       1       1       NO         BILAN_2026
169     B  F  A DISK        18-JAN-27       1       1       NO         TAG20270118T082205
170     B  F  A DISK        18-JAN-27       1       1       NO         TAG20270118T082205
171     B  A  A DISK        18-JAN-27       1       1       NO         TAG20270118T082221

recovery will be done up to SCN 1000959
Media recovery start SCN is 1000956
Recovery must be done beyond SCN 1000957 to clear datafile fuzziness
Finished restore at 18-JAN-27
```

Trois lignes méritent qu'on s'y arrête :

- la première partie de la liste (`F` dans la colonne `LV`) : les jeux qui contiennent les fichiers de données. Il y en a trois. Deux datent de tout à l'heure ; le troisième, plus ancien, contient le fichier 6, celui des dons de 2025. Il est en lecture seule, l'optimisation l'a donc sauté depuis (chapitre 9), et c'est très bien ainsi ;
- les lignes `A` : les journaux archivés à relire ;
- `Media recovery start SCN` : le point d'où la récupération partira.

Attention tout de même : `PREVIEW` ne lit que le fichier de contrôle. Il dit ce que RMAN **croit** avoir, sans aller vérifier que les pièces sont bien là. Pour cela, il existe `VALIDATE HEADER`, qui ouvre chaque pièce et en lit l'en-tête. C'est l'affaire de quelques secondes :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525, not open)

RMAN> RESTORE DATABASE VALIDATE HEADER;
Starting restore at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=568 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=569 device type=DISK

List of Backup Sets
===================

BS Key  Type LV Size       Device Type Elapsed Time Completion Time
------- ---- -- ---------- ----------- ------------ ---------------
93      Full    1.33G      DISK        00:00:27     05-JAN-27
        BP Key: 97   Status: AVAILABLE  Compressed: NO  Tag: BILAN_2026
        Piece Name: /sauvegardes/ORCL_20270105_2t5bpujc_1_1.bkp
        Keep: BACKUP_LOGS        Until: 05-JAN-28
  List of Datafiles in backup set 93
  File LV Type Ckp SCN    Ckp Time  Abs Fuz SCN Sparse Name
  ---- -- ---- ---------- --------- ----------- ------ ----
  6       Full 1000779    21-DEC-26              NO    /u01/app/oracle/oradata/ORCL/archives01.dbf

BS Key  Type LV Size       Device Type Elapsed Time Completion Time
------- ---- -- ---------- ----------- ------------ ---------------
169     Full    555.06M    DISK        00:00:11     18-JAN-27
[... 19 lignes omises ...]
  5       Full 1000956    18-JAN-27              NO    /u01/app/oracle/oradata/ORCL/refuge01.dbf
  7       Full 1000956    18-JAN-27              NO    /u02/oradata/ORCL/photos01.dbf

validation succeeded for backup piece
Finished restore at 18-JAN-27
```

Toutes les pièces répondent présent. On peut y aller.

### Restaurer

La base est montée, les fichiers ne servent à personne : une seule commande.

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525, not open)

RMAN> RESTORE DATABASE;
Starting restore at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=572 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=573 device type=DISK

channel ORA_DISK_1: starting datafile backup set restore
channel ORA_DISK_1: specifying datafile(s) to restore from backup set
channel ORA_DISK_1: restoring datafile 00006 to /u01/app/oracle/oradata/ORCL/archives01.dbf
channel ORA_DISK_1: reading from backup piece /sauvegardes/ORCL_20270105_2t5bpujc_1_1.bkp
channel ORA_DISK_2: starting datafile backup set restore
channel ORA_DISK_2: specifying datafile(s) to restore from backup set
channel ORA_DISK_2: restoring datafile 00002 to /u01/app/oracle/oradata/ORCL/sysaux01.dbf
channel ORA_DISK_2: restoring datafile 00003 to /u01/app/oracle/oradata/ORCL/undotbs01.dbf
channel ORA_DISK_2: restoring datafile 00004 to /u01/app/oracle/oradata/ORCL/users01.dbf
channel ORA_DISK_2: restoring datafile 00008 to /u01/app/oracle/oradata/ORCL/soins01.dbf
channel ORA_DISK_2: reading from backup piece /sauvegardes/ORCL_20270118_5a5cr89d_1_1.bkp
channel ORA_DISK_1: piece handle=/sauvegardes/ORCL_20270105_2t5bpujc_1_1.bkp tag=BILAN_2026
channel ORA_DISK_1: restored backup piece 1
channel ORA_DISK_1: restore complete, elapsed time: 00:00:01
channel ORA_DISK_1: starting datafile backup set restore
channel ORA_DISK_1: specifying datafile(s) to restore from backup set
channel ORA_DISK_1: restoring datafile 00001 to /u01/app/oracle/oradata/ORCL/system01.dbf
channel ORA_DISK_1: restoring datafile 00005 to /u01/app/oracle/oradata/ORCL/refuge01.dbf
channel ORA_DISK_1: restoring datafile 00007 to /u02/oradata/ORCL/photos01.dbf
channel ORA_DISK_1: reading from backup piece /sauvegardes/ORCL_20270118_595cr89d_1_1.bkp
channel ORA_DISK_2: piece handle=/sauvegardes/ORCL_20270118_5a5cr89d_1_1.bkp tag=TAG20270118T082205
channel ORA_DISK_2: restored backup piece 1
channel ORA_DISK_2: restore complete, elapsed time: 00:00:18
channel ORA_DISK_1: piece handle=/sauvegardes/ORCL_20270118_595cr89d_1_1.bkp tag=TAG20270118T082205
channel ORA_DISK_1: restored backup piece 1
channel ORA_DISK_1: restore complete, elapsed time: 00:00:18
Finished restore at 18-JAN-27
```

Deux canaux travaillent en parallèle, chacun avec son jeu de sauvegarde. Et chaque fichier retourne chez lui, sur son propre disque : `photos01.dbf` revient bien dans `/u02`, où nous l'avions installé au chapitre précédent. Le fichier de contrôle se souvient de tout.

::: question
Et si la restauration est interrompue au bout de deux heures ? Une coupure, un `Ctrl+C` malheureux… il faut tout recommencer ?
:::

Excellente question, et la réponse va vous plaire. Relancez exactement la même commande :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525, not open)

RMAN> RESTORE DATABASE;
Starting restore at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=576 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=577 device type=DISK

skipping datafile 1; already restored to file /u01/app/oracle/oradata/ORCL/system01.dbf
skipping datafile 2; already restored to file /u01/app/oracle/oradata/ORCL/sysaux01.dbf
skipping datafile 3; already restored to file /u01/app/oracle/oradata/ORCL/undotbs01.dbf
skipping datafile 4; already restored to file /u01/app/oracle/oradata/ORCL/users01.dbf
skipping datafile 5; already restored to file /u01/app/oracle/oradata/ORCL/refuge01.dbf
skipping datafile 6; already restored to file /u01/app/oracle/oradata/ORCL/archives01.dbf
skipping datafile 7; already restored to file /u02/oradata/ORCL/photos01.dbf
skipping datafile 8; already restored to file /u01/app/oracle/oradata/ORCL/soins01.dbf
restore not done; all files read only, offline, excluded, or already restored
Finished restore at 18-JAN-27
```

RMAN lit l'en-tête de chaque fichier déjà en place, le compare à la sauvegarde, et saute ceux qui sont déjà bons. Il ne restaurerait que les manquants. Alors, en cas d'interruption, pas de panique : flèche du haut, `Entrée`.

### Récupérer

Les fichiers sont là, mais ils datent tous du moment de leur sauvegarde. Tous, sauf un :

```sqlplus
SQL> SELECT file#, error, change#, time FROM v$recover_file;

     FILE# ERROR
---------- -----------------------------------------------------------------
   CHANGE# TIME
---------- ---------
         1
   1000956 18-JAN-27

         2
   1000957 18-JAN-27

         3
   1000957 18-JAN-27

     FILE# ERROR
---------- -----------------------------------------------------------------
   CHANGE# TIME
---------- ---------
         4
   1000957 18-JAN-27

         5
   1000956 18-JAN-27

         7
   1000956 18-JAN-27

     FILE# ERROR
---------- -----------------------------------------------------------------
   CHANGE# TIME
---------- ---------
         8
   1000957 18-JAN-27

7 rows selected.
```

Le fichier 6 n'est pas dans la liste. Il est en lecture seule : rien n'y a changé depuis sa sauvegarde, il est donc déjà à jour. Pour les sept autres, il faut rejouer le journal :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525, not open)

RMAN> RECOVER DATABASE;
Starting recover at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=581 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=582 device type=DISK
datafile 6 not processed because file is read-only

starting media recovery
media recovery complete, elapsed time: 00:00:01

Finished recover at 18-JAN-27
```

Et le moment de vérité :

```sqlplus
SQL> ALTER DATABASE OPEN;

Database altered.

SQL> SELECT donateur, montant, jour FROM refuge.dons WHERE don_id > 9000;

DONATEUR                     MONTANT JOUR
------------------------- ---------- ---------
Bernard                           50 18-JAN-27
Mairie de Rennes                 500 18-JAN-27

SQL> SELECT COUNT(*), SUM(montant) FROM refuge.dons;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3307      33950.5
```

Le don de la mairie est là. Il n'était dans aucune sauvegarde, il n'était même pas encore archivé : `RECOVER` l'a retrouvé dans les journaux en ligne, ceux que la panne avait épargnés. Pas un euro de perdu.

::: remember
Perdre tous les fichiers de données, c'est **quatre commandes** :

1. `STARTUP MOUNT` (après un `SHUTDOWN ABORT` si l'instance tourne encore) ;
2. `RESTORE DATABASE;`
3. `RECOVER DATABASE;`
4. `ALTER DATABASE OPEN;`

Tant que le fichier de contrôle et les journaux ont survécu, **rien** de ce qui était validé n'est perdu.
:::

### Combien de temps ?

Quand tout est réparé, la première question de la présidente sera : « Et ça a pris combien de temps ? ». La seconde : « Et la prochaine fois ? ». RMAN tient le compte dans une vue que vous connaissez, `V$RMAN_STATUS` :

```sqlplus
SQL> COLUMN operation FORMAT a10
SQL> COLUMN status FORMAT a10
SQL> SELECT operation, status,
  2         TO_CHAR(start_time, 'HH24:MI:SS') debut,
  3         ROUND((end_time - start_time) * 86400) secondes
  4    FROM v$rman_status
  5   WHERE object_type = 'DB FULL' AND operation IN ('RESTORE', 'RECOVER')
  6   ORDER BY recid;

OPERATION  STATUS     DEBUT      SECONDES
---------- ---------- -------- ----------
RESTORE    COMPLETED  08:22:23         19
RESTORE    COMPLETED  08:22:42          0
RECOVER    COMPLETED  08:22:42          1
```

Voici un chiffre qui vaut de l'or. Au chapitre 1, nous avions parlé du **RTO** : le temps maximal que l'on s'accorde pour redémarrer. Tant qu'on n'a jamais restauré, ce n'est qu'un vœu. Maintenant, vous avez une **mesure**. Notez-la, refaites l'exercice tous les six mois sur une machine de test, et regardez-la grandir avec la base.

::: info
Pour raccourcir ce temps, vous avez déjà tous les leviers en main : davantage de canaux (chapitre 15), des sauvegardes incrémentales pour rejouer moins de journaux (chapitre 11), des copies images prêtes à l'emploi (chapitre 17). Et s'il faut vraiment redémarrer en deux minutes, il existe une base jumelle toujours prête : nous l'installerons sur `srv-secours` dans la dernière partie.
:::

### Et si les disques sont vraiment morts ?

Nous avons restauré les fichiers à leur place, parce que leurs dossiers existaient encore. Si `/u01` n'est plus qu'un souvenir, on combine avec les outils du chapitre 17 :

```rman
RUN {
  SET NEWNAME FOR DATABASE TO '/u02/oradata/ORCL/%b';
  RESTORE DATABASE;
  SWITCH DATAFILE ALL;
  RECOVER DATABASE;
}
```

Rien de neuf : la même idée, appliquée à toute la base au lieu d'un seul fichier.

### Exercice

Une heure plus tard. Un technicien a remplacé le contrôleur de disques, et il a redémarré quelques petites choses au passage. Résultat : les fichiers ont de nouveau disparu. Préparez la scène, d'abord en `root` :

```console
root@srv-ora:~# umount /sauvegardes
root@srv-ora:~# ls -la /sauvegardes
total 8
drwxr-xr-x  2 root root 4096 Dec 21 17:08 .
drwxr-xr-x 20 root root 4096 Jan 18 08:21 ..
```

puis en `oracle` :

```console
oracle@srv-ora:~$ rm /u01/app/oracle/oradata/ORCL/*.dbf /u02/oradata/ORCL/*.dbf
oracle@srv-ora:~$ ls /u01/app/oracle/oradata/ORCL /u02/oradata/ORCL
/u01/app/oracle/oradata/ORCL:
control01.ctl  redo01.log  redo03.log
control02.ctl  redo02.log  suivi_blocs.chg

/u02/oradata/ORCL:
```

1. Montez la base et lancez la restauration. Cette fois, elle va échouer, et très bruyamment. Lisez ce qu'elle affiche **depuis le début**, pas seulement la fin.
2. Avant d'accuser RMAN, regardez dans `/sauvegardes`. Que manque-t-il ?
3. Réparez, puis terminez la restauration.
4. Quelle ligne ajouteriez-vous à votre fiche de procédure ?

#### Correction

Peut-on démarrer directement depuis RMAN ? Oui, et `STARTUP FORCE MOUNT` fait même le `SHUTDOWN ABORT` à notre place :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> STARTUP FORCE MOUNT;
Oracle instance started
database mounted

Total System Global Area     536868920 bytes

Fixed Size                     8898616 bytes
Variable Size                205520896 bytes
Database Buffers             314572800 bytes
Redo Buffers                   7876608 bytes

RMAN> RESTORE DATABASE;
Starting restore at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=587 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=588 device type=DISK

channel ORA_DISK_1: starting datafile backup set restore
channel ORA_DISK_1: specifying datafile(s) to restore from backup set
channel ORA_DISK_1: restoring datafile 00006 to /u01/app/oracle/oradata/ORCL/archives01.dbf
channel ORA_DISK_1: reading from backup piece /sauvegardes/ORCL_20270105_2t5bpujc_1_1.bkp
channel ORA_DISK_2: starting datafile backup set restore
channel ORA_DISK_2: specifying datafile(s) to restore from backup set
channel ORA_DISK_2: restoring datafile 00002 to /u01/app/oracle/oradata/ORCL/sysaux01.dbf
channel ORA_DISK_2: restoring datafile 00003 to /u01/app/oracle/oradata/ORCL/undotbs01.dbf
channel ORA_DISK_2: restoring datafile 00004 to /u01/app/oracle/oradata/ORCL/users01.dbf
channel ORA_DISK_2: restoring datafile 00008 to /u01/app/oracle/oradata/ORCL/soins01.dbf
channel ORA_DISK_2: reading from backup piece /sauvegardes/ORCL_20270118_5a5cr89d_1_1.bkp
channel ORA_DISK_1: ORA-19870: error while restoring backup piece /sauvegardes/ORCL_20270105_2t5bpujc_1_1.bkp
ORA-19505: failed to identify file "/sauvegardes/ORCL_20270105_2t5bpujc_1_1.bkp"
ORA-27037: unable to obtain file status
Linux-x86_64 Error: 2: No such file or directory
Additional information: 7

channel ORA_DISK_1: starting datafile backup set restore
channel ORA_DISK_1: specifying datafile(s) to restore from backup set
channel ORA_DISK_1: restoring datafile 00001 to /u01/app/oracle/oradata/ORCL/system01.dbf
channel ORA_DISK_1: restoring datafile 00005 to /u01/app/oracle/oradata/ORCL/refuge01.dbf
channel ORA_DISK_1: restoring datafile 00007 to /u02/oradata/ORCL/photos01.dbf
channel ORA_DISK_1: reading from backup piece /sauvegardes/ORCL_20270118_595cr89d_1_1.bkp
channel ORA_DISK_1: ORA-19870: error while restoring backup piece /sauvegardes/ORCL_20270118_595cr89d_1_1.bkp
ORA-19505: failed to identify file "/sauvegardes/ORCL_20270118_595cr89d_1_1.bkp"
ORA-27037: unable to obtain file status
Linux-x86_64 Error: 2: No such file or directory
Additional information: 7

channel ORA_DISK_2: ORA-19870: error while restoring backup piece /sauvegardes/ORCL_20270118_5a5cr89d_1_1.bkp
ORA-19505: failed to identify file "/sauvegardes/ORCL_20270118_5a5cr89d_1_1.bkp"
ORA-27037: unable to obtain file status
Linux-x86_64 Error: 2: No such file or directory
Additional information: 7

failover to previous backup

creating datafile file number=8 name=/u01/app/oracle/oradata/ORCL/soins01.dbf
channel ORA_DISK_1: starting datafile backup set restore
channel ORA_DISK_1: specifying datafile(s) to restore from backup set
channel ORA_DISK_1: restoring datafile 00001 to /u01/app/oracle/oradata/ORCL/system01.dbf
channel ORA_DISK_1: reading from backup piece /sauvegardes/ORCL_20270118_4r5cr87r_1_1.bkp
channel ORA_DISK_2: starting datafile backup set restore
channel ORA_DISK_2: specifying datafile(s) to restore from backup set
channel ORA_DISK_2: restoring datafile 00002 to /u01/app/oracle/oradata/ORCL/sysaux01.dbf
channel ORA_DISK_2: reading from backup piece /sauvegardes/ORCL_20270118_4s5cr87r_1_1.bkp
channel ORA_DISK_1: ORA-19870: error while restoring backup piece /sauvegardes/ORCL_20270118_4r5cr87r_1_1.bkp
ORA-19505: failed to identify file "/sauvegardes/ORCL_20270118_4r5cr87r_1_1.bkp"
[... 230 lignes omises ...]
Linux-x86_64 Error: 2: No such file or directory
Additional information: 7

failover to previous backup

RMAN-00571: ===========================================================
RMAN-00569: =============== ERROR MESSAGE STACK FOLLOWS ===============
RMAN-00571: ===========================================================
RMAN-03002: failure of restore command at 01/18/2027 08:22:55
RMAN-06026: some targets not found - aborting restore
RMAN-06023: no backup or copy of datafile 5 found to restore
RMAN-06023: no backup or copy of datafile 4 found to restore
RMAN-06023: no backup or copy of datafile 3 found to restore
RMAN-06023: no backup or copy of datafile 1 found to restore
```

Quelle avalanche ! Nous n'en montrons que le début et la fin. Prenons les choses dans l'ordre :

- RMAN demande la sauvegarde la plus récente, dans `/sauvegardes`, et le système lui répond `No such file or directory` ;
- il ne se décourage pas : `failover to previous backup`, il se **replie** sur la sauvegarde précédente. Puis sur celle d'avant, et ainsi de suite ;
- au bout du compte, il ne reste plus rien à essayer pour certains fichiers, et il abandonne : `no backup or copy of datafile … found to restore`.

Cette dernière phrase est effrayante, et c'est la seule que l'on voit à l'écran. Mais elle ne dit pas que les sauvegardes sont détruites : seulement que RMAN n'en trouve aucune de lisible. La vraie cause est tout en haut : **toutes** les pièces introuvables sont dans `/sauvegardes`. Allons voir :

```console
oracle@srv-ora:~$ ls -l /sauvegardes
total 0
oracle@srv-ora:~$ df -h /sauvegardes
Filesystem      Size  Used Avail Use% Mounted on
/dev/sda1        48G   25M   48G   1% /
```

Le dossier est vide, et `df` nous dit pourquoi : `/sauvegardes` n'est plus le partage de `srv-sauv`, mais un simple dossier du disque local. Le partage n'a pas été remonté.

::: warning
Surtout, dans cette situation, ne lancez pas `CROSSCHECK` suivi de `DELETE EXPIRED` ! RMAN marquerait toutes les pièces comme disparues, puis les effacerait de son répertoire. Les sauvegardes, elles, vont très bien : c'est le chemin qui est coupé.
:::

```console
root@srv-ora:~# mount /sauvegardes
root@srv-ora:~# df -h /sauvegardes
Filesystem                 Size  Used Avail Use% Mounted on
srv-sauv:/srv/sauvegardes   48G   13G   36G  27% /sauvegardes
```

Le partage est revenu. Il suffit de relancer la même commande :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525, not open)

RMAN> RESTORE DATABASE;
Starting restore at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=591 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=592 device type=DISK

skipping datafile 6; already restored to file /u01/app/oracle/oradata/ORCL/archives01.dbf
channel ORA_DISK_1: starting datafile backup set restore
channel ORA_DISK_1: specifying datafile(s) to restore from backup set
channel ORA_DISK_1: restoring datafile 00002 to /u01/app/oracle/oradata/ORCL/sysaux01.dbf
channel ORA_DISK_1: restoring datafile 00003 to /u01/app/oracle/oradata/ORCL/undotbs01.dbf
channel ORA_DISK_1: restoring datafile 00004 to /u01/app/oracle/oradata/ORCL/users01.dbf
channel ORA_DISK_1: restoring datafile 00008 to /u01/app/oracle/oradata/ORCL/soins01.dbf
[... 1 ligne omise ...]
channel ORA_DISK_2: starting datafile backup set restore
channel ORA_DISK_2: specifying datafile(s) to restore from backup set
channel ORA_DISK_2: restoring datafile 00001 to /u01/app/oracle/oradata/ORCL/system01.dbf
channel ORA_DISK_2: restoring datafile 00005 to /u01/app/oracle/oradata/ORCL/refuge01.dbf
channel ORA_DISK_2: restoring datafile 00007 to /u02/oradata/ORCL/photos01.dbf
channel ORA_DISK_2: reading from backup piece /sauvegardes/ORCL_20270118_595cr89d_1_1.bkp
channel ORA_DISK_1: piece handle=/sauvegardes/ORCL_20270118_5a5cr89d_1_1.bkp tag=TAG20270118T082205
channel ORA_DISK_1: restored backup piece 1
channel ORA_DISK_1: restore complete, elapsed time: 00:00:18
channel ORA_DISK_2: piece handle=/sauvegardes/ORCL_20270118_595cr89d_1_1.bkp tag=TAG20270118T082205
channel ORA_DISK_2: restored backup piece 1
channel ORA_DISK_2: restore complete, elapsed time: 00:00:18
Finished restore at 18-JAN-27

RMAN> RECOVER DATABASE;
Starting recover at 18-JAN-27
using channel ORA_DISK_1
using channel ORA_DISK_2
datafile 6 not processed because file is read-only

starting media recovery
media recovery complete, elapsed time: 00:00:01

Finished recover at 18-JAN-27

RMAN> ALTER DATABASE OPEN;
Statement processed
```

Et la ligne à ajouter en haut de votre fiche, avant toute autre commande : **vérifier que les sauvegardes sont accessibles** (`df -h /sauvegardes`, puis un `RESTORE DATABASE VALIDATE HEADER`). Dix secondes, qui en économisent beaucoup.

```sqlplus
SQL> SELECT file#, online_status, error FROM v$recover_file;

no rows selected

SQL> SELECT COUNT(*), SUM(montant) FROM refuge.dons;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3307      33950.5
```

Nous avons perdu la base deux fois dans la même journée, et pas un don ne manque. Mais jusqu'ici, nous avons toujours voulu revenir **au présent**. Que faire quand c'est le présent qui pose problème ? Quand quelqu'un, avec tous les droits et beaucoup d'assurance, vient de vider la mauvaise table ? Il va falloir remonter le temps.

::: summary
- Tous les fichiers de données perdus : **`STARTUP MOUNT`, `RESTORE DATABASE`, `RECOVER DATABASE`, `ALTER DATABASE OPEN`**.
- Si le fichier de contrôle et les journaux en ligne ont survécu, la récupération est **complète** : aucune donnée validée n'est perdue, même celles d'après la sauvegarde.
- **`RESTORE DATABASE PREVIEW`** annonce les sauvegardes et les journaux qui serviront, d'après le fichier de contrôle seulement ; **`RESTORE DATABASE VALIDATE HEADER`** vérifie que les pièces sont bien là.
- Une restauration interrompue se relance telle quelle : RMAN saute les fichiers **`already restored`**.
- Un fichier en **lecture seule** restauré est déjà à jour : pas de `RECOVER` pour lui.
- **`V$RMAN_STATUS`** donne la durée réelle : c'est votre RTO mesuré, et non plus espéré.
- **`failover to previous backup`** : la meilleure sauvegarde est illisible, RMAN se replie sur la précédente. Si tout échoue, `no backup or copy of datafile n found to restore` ne veut pas dire que les sauvegardes sont détruites : bien souvent, c'est leur partage qui n'est pas monté. On vérifie l'accès **avant** tout `CROSSCHECK`.
:::
