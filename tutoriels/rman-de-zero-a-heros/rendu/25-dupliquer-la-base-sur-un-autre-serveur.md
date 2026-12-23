## Dupliquer la base sur un autre serveur

Le bureau de l'association veut refaire l'écran des adoptions. L'idée est bonne, et une développeuse bénévole, Inès, est prête à s'y mettre. Il ne lui manque qu'une chose : une base sur laquelle s'entraîner.

Bernard a déjà la solution :

— Elle n'a qu'à essayer directement sur la vraie, on a des sauvegardes !

Respirez. Il existe plus raisonnable : lui donner une **copie** du Refuge, complète, sur une autre machine. Elle pourra tout casser, personne ne s'en apercevra. Et il se trouve que `srv-secours`, dans notre armoire, ne fait rien depuis le premier chapitre.

### Une copie n'est pas une restauration

::: question
Je sais restaurer une base. Pourquoi ne pas restaurer nos sauvegardes sur srv-secours, tout simplement ?
:::

Vous le pourriez, et vous obtiendriez une base qui se prend pour l'originale : même nom, et surtout même **DBID**. Le jour où quelqu'un la connecterait au catalogue de restauration du chapitre 23, celui-ci la confondrait avec le vrai Refuge. Je vous laisse imaginer la suite.

La commande `DUPLICATE` fait tout le travail d'une restauration, puis donne à la copie **sa propre identité** : un nouveau nom, un nouveau DBID, une nouvelle histoire.

Deux mots de vocabulaire, que vous verrez partout dans les messages de RMAN :

| Terme | Chez nous | Son rôle |
|---|---|---|
| base **cible** (*target*) | `ORCL`, sur `srv-ora` | l'original. On ne fait que la lire. |
| base **auxiliaire** (*auxiliary*) | `ESSAI`, sur `srv-secours` | la copie. Au départ, ce n'est qu'une instance vide. |

::: warning
Le mot « cible » est trompeur : la cible de RMAN, c'est la base **dont on part**, pas celle où l'on arrive. Prenez l'habitude de le relire deux fois avant de valider une commande.
:::

### Préparer le terrain

Commençons par faire connaissance avec `srv-secours`. Son horloge est restée au mois de décembre, remettons-la à l'heure :

```console
root@srv-secours:~# date -s '+23 days'
Tue Jan 19 12:51:36 UTC 2027
```

Une installation toute neuve d'Oracle nous attend sur cette machine, avec sa petite base livrée d'usine :

```sqlplus
SQL> SELECT name, dbid, open_mode FROM v$database;

NAME            DBID OPEN_MODE
--------- ---------- --------------------
ORCL      1803167441 READ WRITE

SQL> SELECT COUNT(*) FROM dba_users WHERE username = 'REFUGE';

  COUNT(*)
----------
         0
```

Elle porte le nom `ORCL`, comme la nôtre, mais son DBID est différent : c'est une autre base. Elle est vide, nous pouvons la sacrifier.

Trois préparatifs sont nécessaires.

**Premièrement, des adresses.** RMAN va parler aux deux bases en même temps, et les deux serveurs vont se parler entre eux. Sur `srv-ora`, donnons un nom à chacune dans le `tnsnames.ora`, comme nous l'avions fait pour le catalogue :

```console
oracle@srv-ora:~$ cat >> $ORACLE_HOME/network/admin/tnsnames.ora <<'FIN'
REFUGE =
  (DESCRIPTION =
    (ADDRESS = (PROTOCOL = TCP)(HOST = srv-ora)(PORT = 1521))
    (CONNECT_DATA = (SERVICE_NAME = ORCL))
  )
ESSAI =
  (DESCRIPTION =
    (ADDRESS = (PROTOCOL = TCP)(HOST = srv-secours)(PORT = 1521))
    (CONNECT_DATA = (SERVICE_NAME = ORCL))
  )
FIN
oracle@srv-ora:~$ tnsping refuge | tail -1
OK (0 msec)
oracle@srv-ora:~$ tnsping essai | tail -1
OK (0 msec)
```

**Deuxièmement, un nom.** L'instance de `srv-secours` doit savoir qu'elle s'appellera désormais `ESSAI`. C'est le paramètre `DB_NAME`, dans son SPFILE.

**Troisièmement, une instance démarrée mais vide.** Vous connaissez cet état depuis le chapitre 20 : `NOMOUNT`, la mémoire est là, aucun fichier n'est ouvert.

```sqlplus
SQL> ALTER SYSTEM SET db_name = 'ESSAI' SCOPE = SPFILE;

System altered.

SQL> SHUTDOWN IMMEDIATE
Database closed.
Database dismounted.
ORACLE instance shut down.
SQL> STARTUP NOMOUNT
ORACLE instance started.

Total System Global Area  536868920 bytes
Fixed Size                  8898616 bytes
Variable Size             205520896 bytes
Database Buffers          314572800 bytes
Redo Buffers                7876608 bytes
```

### Se connecter aux deux bases

Le mot-clé `auxiliary` s'ajoute sur la ligne de commande, à côté de `target` :

```console
oracle@srv-ora:~$ rman target sys/oracle@refuge auxiliary sys/oracle@essai <<'FIN'
EXIT
FIN
connected to target database: ORCL (DBID=1603570525)
connected to auxiliary database: ESSAI (not mounted)

RMAN> EXIT

Recovery Manager complete.
```

Deux connexions, deux états. La cible est ouverte et ses utilisateurs travaillent. L'auxiliaire est `not mounted` : c'est exactement ce que nous voulons.

::: info
Nous écrivons `sys/oracle@refuge`, et non `/`, même pour la base locale. C'est voulu : pendant la copie, **c'est `srv-secours` qui viendra chercher les fichiers** chez `srv-ora`. Il lui faut donc une adresse réseau, et `/` n'en est pas une.
:::

### Premier essai, premier refus

Lançons la duplication. `TO essai` donne le nom de la copie, `FROM ACTIVE DATABASE` demande de lire directement la base en service, sans passer par les sauvegardes :

```console
oracle@srv-ora:~$ rman target sys/oracle@refuge auxiliary sys/oracle@essai <<'FIN'
DUPLICATE TARGET DATABASE TO essai FROM ACTIVE DATABASE;
FIN
connected to target database: ORCL (DBID=1603570525)
connected to auxiliary database: ESSAI (not mounted)
[... 1 ligne omise ...]
RMAN> DUPLICATE TARGET DATABASE TO essai FROM ACTIVE DATABASE;
Starting Duplicate Db at 19-JAN-27
[... 71 lignes omises ...]
sql statement: alter system set  db_name =  ''ESSAI'' comment= ''Reset to original value by RMAN'' scope=spfile
[... 4 lignes omises ...]
RMAN-00571: ===========================================================
RMAN-00569: =============== ERROR MESSAGE STACK FOLLOWS ===============
RMAN-00571: ===========================================================
RMAN-03002: failure of Duplicate Db command at 01/19/2027 12:51:37
RMAN-05501: aborting duplication of target database
RMAN-05001: auxiliary file name /u01/app/oracle/oradata/ORCL/refuge02.dbf conflicts with a file used by the target database
RMAN-05001: auxiliary file name /u01/app/oracle/oradata/ORCL/soins01.dbf conflicts with a file used by the target database
RMAN-05001: auxiliary file name /u02/oradata/ORCL/photos01.dbf conflicts with a file used by the target database
RMAN-05001: auxiliary file name /u01/app/oracle/oradata/ORCL/archives01.dbf conflicts with a file used by the target database
RMAN-05001: auxiliary file name /u01/app/oracle/oradata/ORCL/refuge01.dbf conflicts with a file used by the target database
RMAN-05001: auxiliary file name /u01/app/oracle/oradata/ORCL/users01.dbf conflicts with a file used by the target database
RMAN-05001: auxiliary file name /u01/app/oracle/oradata/ORCL/undotbs01.dbf conflicts with a file used by the target database
RMAN-05001: auxiliary file name /u01/app/oracle/oradata/ORCL/sysaux01.dbf conflicts with a file used by the target database
RMAN-05001: auxiliary file name /u01/app/oracle/oradata/ORCL/system01.dbf conflicts with a file used by the target database
RMAN-05001: auxiliary file name /u01/app/oracle/oradata/ORCL/redo01.log conflicts with a file used by the target database
RMAN-05001: auxiliary file name /u01/app/oracle/oradata/ORCL/redo02.log conflicts with a file used by the target database
RMAN-05001: auxiliary file name /u01/app/oracle/oradata/ORCL/redo03.log conflicts with a file used by the target database
[... 4 lignes omises ...]
```

RMAN a travaillé quelques secondes, puis il a tout arrêté. Pourquoi ? Il a comparé les noms : `system01.dbf` de la copie irait dans `/u01/app/oracle/oradata/ORCL`, là où se trouve déjà celui de l'original. Il craint d'écraser l'original.

::: question
Mais ce n'est pas le même serveur !
:::

Vous le savez. RMAN, lui, ne voit que des noms de fichiers, et dans le doute il s'abstient. Imaginez les deux bases sur la même machine : cette prudence vient de vous sauver la vie.

Vous avez deux façons de répondre :

- **les fichiers sont sur un autre serveur** : on ajoute `NOFILENAMECHECK`, « je sais ce que je fais, ne vérifie pas les noms » ;
- **les deux bases sont sur le même serveur** : on change les chemins, avec `DB_FILE_NAME_CONVERT 'ancien morceau','nouveau morceau'`.

::: error
N'écrivez **jamais** `NOFILENAMECHECK` quand la copie est sur la même machine que l'original. C'est la seule protection entre votre commande et les fichiers de production.
:::

Remarquez aussi la fin de la sortie : `Reset to original value by RMAN`, puis `Oracle instance shut down`. RMAN a remis les paramètres comme il les avait trouvés et a éteint l'auxiliaire. Avant chaque nouvel essai, il faut donc la rallumer :

```sqlplus
SQL> STARTUP NOMOUNT
ORACLE instance started.

Total System Global Area  536868920 bytes
Fixed Size                  8898616 bytes
Variable Size             205520896 bytes
Database Buffers          314572800 bytes
Redo Buffers                7876608 bytes
```

### Deuxième essai

```console
oracle@srv-ora:~$ rman target sys/oracle@refuge auxiliary sys/oracle@essai <<'FIN'
DUPLICATE TARGET DATABASE TO essai
  FROM ACTIVE DATABASE NOFILENAMECHECK;
FIN
connected to target database: ORCL (DBID=1603570525)
connected to auxiliary database: ESSAI (not mounted)
[... 1 ligne omise ...]
RMAN> DUPLICATE TARGET DATABASE TO essai
2> FROM ACTIVE DATABASE NOFILENAMECHECK;
Starting Duplicate Db at 19-JAN-27
[... 156 lignes omises ...]
sql statement: alter system set  db_name =  ''ESSAI'' comment= ''Reset to original value by RMAN'' scope=spfile
[... 4 lignes omises ...]
RMAN-00571: ===========================================================
RMAN-00569: =============== ERROR MESSAGE STACK FOLLOWS ===============
RMAN-00571: ===========================================================
RMAN-03002: failure of Duplicate Db command at 01/19/2027 12:51:38
RMAN-05501: aborting duplication of target database
RMAN-03015: error occurred in stored script Memory Script
ORA-19660: some files in the backup set could not be verified
ORA-19661: datafile 7 could not be verified
ORA-19849: error while reading backup piece from service refuge
ORA-19504: failed to create file "/u02/oradata/ORCL/photos01.dbf"
ORA-27040: file create error, unable to create file
Linux-x86_64 Error: 13: Permission denied
Additional information: 3
[... 4 lignes omises ...]
```

La copie est allée beaucoup plus loin. Lisez les erreurs en partant du bas, comme toujours : `Permission denied`, sur `/u02/oradata/ORCL/photos01.dbf`.

Souvenez-vous, au chapitre 17 nous avions déménagé les photos sur `/u02`, un second disque. `srv-secours` n'a pas de `/u02`, et l'utilisateur `oracle` n'a pas le droit de créer un répertoire à la racine. C'est le grand classique des duplications : **les chemins de l'original doivent exister sur la copie**. RMAN crée volontiers les derniers sous-répertoires, mais il lui faut un disque où il ait le droit d'écrire.

::: remember
Avant de dupliquer, demandez à la cible la liste de ses répertoires : `V$DATAFILE`, `V$TEMPFILE`, `V$LOGFILE`. Vérifiez ensuite, sur l'autre serveur, que chacun existe, qu'il appartient à `oracle` et qu'il y reste assez de place.
:::

Créons le répertoire, en `root`, et rallumons l'instance :

```console
root@srv-secours:~# mkdir -p /u02/oradata/ORCL
root@srv-secours:~# chown -R oracle:oinstall /u02
root@srv-secours:~# ls -ld /u02/oradata/ORCL
drwxr-xr-x 2 oracle oinstall 4096 Jan 19 12:51 /u02/oradata/ORCL
```

```sqlplus
SQL> STARTUP NOMOUNT
ORACLE instance started.

Total System Global Area  536868920 bytes
Fixed Size                  8898616 bytes
Variable Size             205520896 bytes
Database Buffers          314572800 bytes
Redo Buffers                7876608 bytes
```

### Le bon

Une duplication réussie est bavarde : plus de trois cents lignes. Cette fois, envoyons tout cela dans un journal, avec l'option `log=` du chapitre 14 :

```console
oracle@srv-ora:~$ rman target sys/oracle@refuge auxiliary sys/oracle@essai log=/home/oracle/logs/copie.log <<'FIN'
DUPLICATE TARGET DATABASE TO essai
  FROM ACTIVE DATABASE NOFILENAMECHECK;
FIN
RMAN> 2> RMAN>
oracle@srv-ora:~$ echo $?
0
```

Zéro, tout s'est bien passé. Le journal nous raconte la suite. En ne gardant que les grandes étapes :

```console
oracle@srv-ora:~$ grep -E '^(Starting|Finished|database|media recovery)' /home/oracle/logs/copie.log
Starting Duplicate Db at 19-JAN-27
Starting restore at 19-JAN-27
Finished restore at 19-JAN-27
database mounted
Starting restore at 19-JAN-27
Finished restore at 19-JAN-27
Starting restore at 19-JAN-27
Finished restore at 19-JAN-27
Starting recover at 19-JAN-27
media recovery complete, elapsed time: 00:00:01
Finished recover at 19-JAN-27
database opened
Finished Duplicate Db at 19-JAN-27
```

`Finished Duplicate Db`. Voyons ce que nous avons obtenu, sur `srv-secours` :

```sqlplus
SQL> SELECT name, dbid, open_mode FROM v$database;

NAME            DBID OPEN_MODE
--------- ---------- --------------------
ESSAI     3423496003 READ WRITE

SQL> SELECT COUNT(*), SUM(montant) FROM refuge.dons;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3313      34430.5
```

Tout y est : les 3313 dons, et leur total au centime près. Mais la base s'appelle `ESSAI` et son DBID n'est ni celui de l'original ni celui de la petite base d'usine.

### Ce que RMAN a fait à votre place

Ouvrez le journal : il est long, mais facile à lire, car RMAN y écrit lui-même son programme, dans des blocs appelés `Memory Script`. En voici un :

```console
oracle@srv-ora:~$ grep -B2 -A6 'set until scn' /home/oracle/logs/copie.log
contents of Memory Script:
{
   set until scn  1001281;
   recover
   clone database
    delete archivelog
   ;
}
executing Memory Script
```

Vous reconnaissez le `SET UNTIL` et le `RECOVER` du chapitre 19. Chaque bloc est ainsi un petit script RMAN, que vous sauriez presque tous écrire :

| Étape | Dans la sortie | Vous l'avez vue au chapitre |
|---|---|---|
| Donner provisoirement à la copie le nom de l'original | `alter system set db_name = ''ORCL''` | |
| Rapporter le fichier de contrôle et monter | `restore clone … primary controlfile` | 20 |
| Choisir l'emplacement de chaque fichier | `set newname for datafile` | 17 |
| Copier les fichiers de données | `restore … from service` | 18 |
| Rapporter les journaux et les rejouer | `recover clone database` | 18 |
| Effacer les journaux devenus inutiles | `delete clone force archivelog all` | 8 |
| Rendre à la copie son vrai nom | `Reset to original value by RMAN` | |
| Lui fabriquer un fichier de contrôle neuf | `CREATE CONTROLFILE REUSE SET DATABASE "ESSAI"` | 20 |
| L'ouvrir | `open resetlogs` | 19 |

Le mot `clone`, dans ces scripts, signifie simplement « à exécuter sur l'auxiliaire ».

::: question
Pourquoi rejouer des journaux ? Nous venons de copier la base telle qu'elle est.
:::

Parce que la copie a duré un moment, et que l'original n'a pas cessé de travailler. Le premier fichier copié et le dernier ne datent pas du même instant. C'est exactement le problème de la sauvegarde à chaud du chapitre 7, et il se règle de la même façon.

### Deux bases, deux vies

Une copie destinée aux essais ne devrait **jamais** contenir de vraies données personnelles. Les donateurs du Refuge n'ont pas donné leur nom pour qu'il circule sur le poste d'Inès. Le premier geste, avant même de lui donner le mot de passe, est de les remplacer :

```sqlplus
SQL> UPDATE refuge.dons SET donateur = 'Donateur ' || don_id;

3313 rows updated.

SQL> UPDATE refuge.adoptants SET nom = 'Adoptant ' || adoptant_id;

4 rows updated.

SQL> COMMIT;

Commit complete.

SQL> SELECT don_id, donateur, montant FROM refuge.dons
  2   WHERE don_id >= 9008 ORDER BY don_id;

    DON_ID DONATEUR                     MONTANT
---------- ------------------------- ----------
      9008 Donateur 9008                     60
      9009 Donateur 9009                    150
```

::: question
Et les vrais donateurs, alors ?
:::

Vérifions, sur `srv-ora` :

```sqlplus
SQL> SELECT don_id, donateur, montant FROM refuge.dons
  2   WHERE don_id >= 9008 ORDER BY don_id;

    DON_ID DONATEUR                     MONTANT
---------- ------------------------- ----------
      9008 Ecole des Tilleuls                60
      9009 Garage Morel                     150
```

Personne n'a perdu son nom. Les deux bases sont nées de la même mère, mais elles ne se connaissent plus.

::: warning
Pensez aussi à tout ce qui **sort** de la base : tâches planifiées, liens vers d'autres bases, envois de courriels. Une copie de production qui se réveille et envoie 3 000 reçus aux donateurs, cela s'est vu ailleurs qu'au Refuge.
:::

### Dupliquer à partir des sauvegardes

`FROM ACTIVE DATABASE` est commode, mais il fait lire **toute** la base de production, puis traverser le réseau à chaque octet. En pleine journée, sur une grosse base, vos utilisateurs s'en apercevront.

Or nous avons déjà une copie de tout cela : les sauvegardes. Sans `FROM ACTIVE DATABASE`, c'est elles que RMAN utilise. Il y a deux avantages de plus :

- on peut choisir **l'instant** de la copie, avec `UNTIL` ;
- on vérifie, pour de vrai, que les sauvegardes sont restaurables.

Une seule condition : l'auxiliaire doit lire les sauvegardes **au même endroit** que l'original. Chez nous, c'est `/sauvegardes`, un répertoire partagé par `srv-sauv`. Montons-le sur `srv-secours` :

```console
root@srv-secours:~# mkdir /sauvegardes
root@srv-secours:~# mount -t nfs srv-sauv:/srv/sauvegardes /sauvegardes
root@srv-secours:~# ls /sauvegardes | wc -l
181
```

Pendant ce temps, Bernard a de nouveau frappé. Il a voulu « enlever les gros dons, qui faussent la moyenne » :

```sqlplus
SQL> DELETE FROM refuge.dons WHERE montant > 100;

6 rows deleted.

SQL> COMMIT;

Commit complete.

SQL> SELECT COUNT(*), SUM(montant) FROM refuge.dons;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3307        31840
```

Six dons envolés, et validés. Quand Bernard vient enfin nous l'avouer, vingt-cinq minutes ont passé. Peu importe : demandons une copie du Refuge **tel qu'il était il y a une demi-heure**.

Avant de lancer la commande, une vérification. RMAN va devoir rejouer les journaux jusqu'à l'instant demandé, et il ne peut prendre que ceux qui sont **déjà sauvegardés** :

```sqlplus
SQL> SELECT TO_CHAR(SYSDATE, 'HH24:MI') AS maintenant,
  2         TO_CHAR(MAX(next_time), 'HH24:MI') AS dernier_journal
  3    FROM v$archived_log;

MAINT DERNI
----- -----
14:07 14:00
```

Le dernier journal a été fermé à 14 h, quand notre tâche horaire du chapitre 14 est passée le sauvegarder. L'instant qui nous intéresse est plus ancien : tout est là. Si ce n'était pas le cas, RMAN s'arrêterait sur `RMAN-06053: unable to perform media recovery because of missing log`, et il suffirait de lancer un `BACKUP ARCHIVELOG ALL` avant de recommencer.

L'auxiliaire est ouverte, avec les noms anonymisés de tout à l'heure. Nous allons l'écraser, il faut donc la ramener en `NOMOUNT` :

```sqlplus
SQL> SHUTDOWN IMMEDIATE
Database closed.
Database dismounted.
ORACLE instance shut down.
SQL> STARTUP NOMOUNT
ORACLE instance started.

Total System Global Area  536868920 bytes
Fixed Size                  8898616 bytes
Variable Size             205520896 bytes
Database Buffers          314572800 bytes
Redo Buffers                7876608 bytes
```

```console
oracle@srv-ora:~$ rman target sys/oracle@refuge auxiliary sys/oracle@essai log=/home/oracle/logs/copie.log <<'FIN'
DUPLICATE TARGET DATABASE TO essai
  UNTIL TIME 'SYSDATE - 30/1440' NOFILENAMECHECK;
FIN
RMAN> 2> RMAN>
oracle@srv-ora:~$ echo $?
0
oracle@srv-ora:~$ grep 'reading from' /home/oracle/logs/copie.log
channel ORA_AUX_DISK_1: reading from backup piece /sauvegardes/c-1603570525-20270119-08
channel ORA_AUX_DISK_1: reading from backup piece /sauvegardes/ORCL_20270119_8c5cuce6_1_1.bkp
channel ORA_AUX_DISK_2: reading from backup piece /sauvegardes/ORCL_20270119_8d5cuce6_1_1.bkp
channel ORA_AUX_DISK_1: reading from backup piece /sauvegardes/ORCL_20270118_7a5cse7s_1_1.bkp
channel ORA_AUX_DISK_1: reading from backup piece /sauvegardes/ORCL_20270119_8e5cucem_1_1.bkp
channel ORA_AUX_DISK_2: reading from backup piece /sauvegardes/ORCL_20270119_8g5cud00_1_1.bkp
channel ORA_AUX_DISK_1: reading from backup piece /sauvegardes/ORCL_20270119_8h5cud00_1_1.bkp
channel ORA_AUX_DISK_2: reading from backup piece /sauvegardes/ORCL_20270119_8j5cuggi_1_1.bkp
oracle@srv-ora:~$ grep -E '^(Starting|Finished|database|media recovery)' /home/oracle/logs/copie.log
Starting Duplicate Db at 19-JAN-27
Starting restore at 19-JAN-27
Finished restore at 19-JAN-27
database mounted
Starting restore at 19-JAN-27
Finished restore at 19-JAN-27
Starting recover at 19-JAN-27
media recovery complete, elapsed time: 00:00:01
Finished recover at 19-JAN-27
database opened
Finished Duplicate Db at 19-JAN-27
```

Repérez la différence : les fichiers ne viennent plus de `srv-ora` par le réseau, RMAN lit des pièces dans `/sauvegardes`. La production n'a presque rien senti.

```sqlplus
SQL> SELECT name, dbid, open_mode FROM v$database;

NAME            DBID OPEN_MODE
--------- ---------- --------------------
ESSAI     3761888804 READ WRITE

SQL> SELECT COUNT(*), SUM(montant) FROM refuge.dons;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3313      34430.5

SQL> SELECT COUNT(*) FROM refuge.dons WHERE montant > 100;

  COUNT(*)
----------
         6
```

Les gros dons sont là. Cela devrait vous donner une idée.

### Récupérer quelques lignes sans toucher à la production

Récapitulons. La production tourne, mais il lui manque quelques lignes. À côté, une copie contient ces lignes. Nul besoin d'arrêter le Refuge : il suffit de les faire passer de l'une à l'autre.

Créons, dans la production, un lien vers la copie, puis recopions ce qui manque :

```sqlplus
SQL> CREATE DATABASE LINK copie
  2    CONNECT TO system IDENTIFIED BY oracle USING 'essai';

Database link created.

SQL> SELECT don_id, donateur, montant FROM refuge.dons@copie
  2  MINUS
  3  SELECT don_id, donateur, montant FROM refuge.dons;

    DON_ID DONATEUR                     MONTANT
---------- ------------------------- ----------
         1 Boulangerie Le Fournil           200
         3 Ecole Jules Verne              120.5
         5 Mairie de Rennes                1500
      9002 Mairie de Rennes                 500
      9005 Garage des Lilas                 120
      9009 Garage Morel                     150

6 rows selected.
```

```sqlplus
SQL> INSERT INTO refuge.dons
  2    SELECT * FROM refuge.dons@copie
  3    MINUS
  4    SELECT * FROM refuge.dons;

6 rows created.

SQL> COMMIT;

Commit complete.

SQL> SELECT COUNT(*), SUM(montant) FROM refuge.dons;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3313      34430.5

SQL> DROP DATABASE LINK copie;

Database link dropped.
```

Le compte est bon, et personne n'a été déconnecté. C'est souvent la **meilleure** réponse à un « j'ai effacé des lignes avant-hier » : trop ancien pour le Flashback du chapitre 24, trop peu grave pour arrêter toute la base comme au chapitre 19.

### Les options à connaître

| Option | Ce qu'elle fait |
|---|---|
| `FROM ACTIVE DATABASE` | copie la base en service, par le réseau |
| `UNTIL TIME`, `UNTIL SCN`, `UNTIL SEQUENCE` | s'arrête à un instant passé (depuis les sauvegardes) |
| `NOFILENAMECHECK` | accepte les mêmes noms de fichiers, **sur un autre serveur** |
| `DB_FILE_NAME_CONVERT 'a','b'` | remplace `a` par `b` dans les chemins des fichiers |
| `NOOPEN` | prépare la copie mais ne l'ouvre pas |
| `FOR STANDBY` | fabrique une base de secours. C'est le chapitre suivant ! |

Pour les journaux en ligne, le paramètre `LOG_FILE_NAME_CONVERT` joue le même rôle que `DB_FILE_NAME_CONVERT`. Il se règle dans le SPFILE de l'auxiliaire, avant de la démarrer.

### Exercice : une copie par semaine

Inès est ravie, et elle en redemande : elle voudrait une copie fraîche chaque lundi. Écrivez un script `/home/oracle/rman/copie_essai.sh`, sur `srv-ora`, qui :

1. redémarre l'auxiliaire en `NOMOUNT`, à distance ;
2. refait la copie à partir des sauvegardes, telle que la base était il y a dix minutes ;
3. remplace les noms des donateurs et des adoptants ;
4. s'arrête avec un code d'erreur si la duplication a échoué.

Essayez avant de regarder.

#### Correction

```console
oracle@srv-ora:~$ cat > /home/oracle/rman/copie_essai.sh <<'SCRIPT'
#!/bin/bash
export ORACLE_SID=ORCL
export ORACLE_HOME=/u01/app/oracle/product/19c/dbhome_1
export PATH=$ORACLE_HOME/bin:/usr/bin:/bin
JOURNAL=/home/oracle/logs/copie_$(date +%Y%m%d).log

sqlplus -s sys/oracle@essai as sysdba > /dev/null <<'FIN'
SHUTDOWN IMMEDIATE
STARTUP NOMOUNT
FIN

rman target sys/oracle@refuge auxiliary sys/oracle@essai log=$JOURNAL > /dev/null <<'FIN'
BACKUP ARCHIVELOG ALL;
DUPLICATE TARGET DATABASE TO essai
  UNTIL TIME 'SYSDATE - 10/1440' NOFILENAMECHECK;
FIN
if [ $? -ne 0 ]; then
  echo "Copie ratee, voir $JOURNAL"
  exit 1
fi

sqlplus -s sys/oracle@essai as sysdba > /dev/null <<'FIN'
UPDATE refuge.dons SET donateur = 'Donateur ' || don_id;
UPDATE refuge.adoptants SET nom = 'Adoptant ' || adoptant_id;
COMMIT;
FIN
echo "Copie prete"
SCRIPT
oracle@srv-ora:~$ chmod 700 /home/oracle/rman/copie_essai.sh
oracle@srv-ora:~$ ls -l /home/oracle/rman/copie_essai.sh
-rwx------ 1 oracle oinstall 766 Jan 19 14:22 /home/oracle/rman/copie_essai.sh
```

Rien de neuf, sauf peut-être deux choses. SQL*Plus se connecte à l'auxiliaire avec `sys/oracle@essai as sysdba` : il peut donc éteindre et rallumer une base qui se trouve sur une autre machine. Et le script commence par un `BACKUP ARCHIVELOG ALL`, car les dix dernières minutes ne sont pas forcément sauvegardées : c'est la vérification de tout à l'heure, faite d'avance.

::: warning
Le mot de passe de `SYS` est écrit en clair dans ce script. Au minimum, protégez le fichier avec `chmod 700`, comme ici. Dans une vraie entreprise, on le range dans un portefeuille Oracle (*wallet*).
:::

```console
oracle@srv-ora:~$ /home/oracle/rman/copie_essai.sh
Copie prete
oracle@srv-ora:~$ echo $?
0
oracle@srv-ora:~$ tail -3 /home/oracle/logs/copie_*.log
RMAN>

Recovery Manager complete.
```

```sqlplus
SQL> SELECT name, dbid, open_mode FROM v$database;

NAME            DBID OPEN_MODE
--------- ---------- --------------------
ESSAI     1939656809 READ WRITE

SQL> SELECT COUNT(*), SUM(montant) FROM refuge.dons;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3313      34430.5

SQL> SELECT don_id, donateur, montant FROM refuge.dons
  2   WHERE don_id >= 9008 ORDER BY don_id;

    DON_ID DONATEUR                     MONTANT
---------- ------------------------- ----------
      9008 Donateur 9008                     60
      9009 Donateur 9009                    150
```

Aucun vrai nom, et la copie est à jour. Avant de quitter les lieux, éteignons-la : nous avons d'autres projets pour `srv-secours`.

```sqlplus
SQL> SHUTDOWN IMMEDIATE
Database closed.
Database dismounted.
ORACLE instance shut down.
```

::: summary
- **`DUPLICATE`** fabrique une copie autonome d'une base : son nom, son **DBID** et son histoire lui sont propres.
- La **cible** est l'original, que l'on ne fait que lire. L'**auxiliaire** est la copie, une instance démarrée en **`NOMOUNT`** dont le `DB_NAME` est le nom voulu.
- **`FROM ACTIVE DATABASE`** lit la base en service. Sans cette option, RMAN part des sauvegardes, que l'auxiliaire doit voir **au même endroit**.
- **`NOFILENAMECHECK`** seulement si la copie est sur **un autre serveur**. Sinon, `DB_FILE_NAME_CONVERT`.
- Les répertoires de l'original doivent exister sur la copie, et appartenir à `oracle`.
- Après un échec, RMAN éteint l'auxiliaire : relancez `STARTUP NOMOUNT`.
- On **anonymise** une copie de production avant de la confier à qui que ce soit.
- Une copie à un instant passé permet de **récupérer quelques lignes** sans arrêter la production.
:::
