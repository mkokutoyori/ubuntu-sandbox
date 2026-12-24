## Les tablespaces et leurs fichiers

Lucie, de la comptabilité, vous attrape dans l'escalier. « Dis, la base, elle a encore de la place ? Parce que le classeur des factures, lui, il déborde. »

Bonne question ! Et vous êtes incapable d'y répondre. À la fin de ce chapitre, vous saurez dire combien il reste de place, en ajouter, réparer une base pleine, et empêcher un collègue de tout envahir avec ses photos de vacances.

### Une armoire et ses tiroirs

Reprenons l'image de la réserve, au sous-sol de l'hôtel. On n'y pose pas les choses en vrac : il y a une armoire « linge », une armoire « vaisselle », une armoire « comptabilité ». Quand Lucie dit « range ça dans l'armoire comptabilité », elle ne précise pas sur quelle étagère. Elle s'en moque : elle connaît l'armoire, l'armoire connaît ses étagères.

Chez Oracle, l'armoire s'appelle un **tablespace**, et les étagères sont ses **fichiers de données** (*datafiles*).

::: remember
Un **tablespace** est un espace de rangement qui porte un nom. Il est fait d'un ou plusieurs **fichiers de données**. Une table habite dans un tablespace ; un fichier appartient à un seul tablespace.
:::

Pourquoi cet étage de plus ? Parce qu'il sépare deux métiers. Le développeur dit « ma table va dans `HOTEL_DATA` » et n'a pas à connaître les disques du serveur. L'administrateur, lui, déplace, agrandit ou ajoute des fichiers derrière le rideau, sans que personne ait à changer une ligne de programme.

### Faire l'inventaire

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN tablespace_name FORMAT a14
SQL> SELECT tablespace_name, contents, status, extent_management, segment_space_management
  2  FROM dba_tablespaces;

TABLESPACE_NAM CONTENTS              STATUS    EXTENT_MAN SEGMEN
-------------- --------------------- --------- ---------- ------
SYSTEM         PERMANENT             ONLINE    LOCAL      MANUAL
SYSAUX         PERMANENT             ONLINE    LOCAL      AUTO
UNDOTBS1       UNDO                  ONLINE    LOCAL      MANUAL
TEMP           TEMPORARY             ONLINE    LOCAL      MANUAL
USERS          PERMANENT             ONLINE    LOCAL      AUTO
HOTEL_DATA     PERMANENT             ONLINE    LOCAL      AUTO

6 rows selected.
```

Vous en connaissez déjà la plupart. Lisons les colonnes nouvelles :

- `CONTENTS`, le genre de l'armoire. `PERMANENT` : des tables et des index. `UNDO` : les anciennes versions des données. `TEMPORARY` : le brouillon. Ces deux derniers ont droit à leur chapitre, le 11 ;
- `STATUS` : `ONLINE`, l'armoire est ouverte. On verra qu'on peut la fermer à clé ;
- `EXTENT_MANAGEMENT` et `SEGMENT_SPACE_MANAGEMENT` : la façon dont Oracle note les places libres. `LOCAL` et `AUTO` sont les choix modernes, et ceux qu'Oracle fait tout seul quand on ne dit rien.

Et les fichiers ?

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN tablespace_name FORMAT a14
SQL> COLUMN file_name FORMAT a42
SQL> SELECT file_id, tablespace_name, file_name, bytes/1024/1024 AS mo, autoextensible, maxbytes/1024/1024 AS max_mo
  2  FROM dba_data_files ORDER BY file_id;

   FILE_ID TABLESPACE_NAM FILE_NAME                                          MO AUT     MAX_MO
---------- -------------- ------------------------------------------ ---------- --- ----------
         1 SYSTEM         /u01/app/oracle/oradata/ORCL/system01.dbf         800 YES 32767.9844
         2 SYSAUX         /u01/app/oracle/oradata/ORCL/sysaux01.dbf         550 YES 32767.9844
         3 UNDOTBS1       /u01/app/oracle/oradata/ORCL/undotbs01.dbf        200 YES 32767.9844
         4 USERS          /u01/app/oracle/oradata/ORCL/users01.dbf          100 YES 32767.9844
         5 HOTEL_DATA     /u01/app/oracle/oradata/ORCL/hotel01.dbf           20 NO           0
```

Les tailles sont stockées en octets, d'où le petit calcul `bytes/1024/1024` que vous écrirez bientôt les yeux fermés. Les deux dernières colonnes sont les plus importantes :

- `AUTOEXTENSIBLE` : si le fichier est plein, a-t-il le droit de grandir tout seul ?
- `MAX_MO` : jusqu'à quelle taille ? `32767.98`, soit 32 Go, est la limite d'un fichier ordinaire avec des blocs de 8 Ko.

Tous les fichiers peuvent grandir… sauf celui de l'hôtel. `hotel01.dbf` fait 20 Mo et `AUTOEXTENSIBLE` vaut `NO`. Voilà qui sent les ennuis à venir.

::: info
Le fichier temporaire n'apparaît pas dans la liste : il a sa propre vue, `DBA_TEMP_FILES`. Cette séparation agace tout le monde, mais elle a une logique : le contenu du temporaire n'a aucune valeur, on ne le sauvegarde même pas.

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN tablespace_name FORMAT a14
SQL> COLUMN file_name FORMAT a42
SQL> SELECT file_id, tablespace_name, file_name, bytes/1024/1024 AS mo FROM dba_temp_files;

   FILE_ID TABLESPACE_NAM FILE_NAME                                          MO
---------- -------------- ------------------------------------------ ----------
         1 TEMP           /u01/app/oracle/oradata/ORCL/temp01.dbf           100
```
:::

### Combien reste-t-il ?

Un fichier de 20 Mo n'est pas forcément plein. Les morceaux inoccupés sont décrits par la vue `DBA_FREE_SPACE`. En la rapprochant de `DBA_DATA_FILES`, on obtient la réponse à la question de Lucie :

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN tablespace_name FORMAT a14
SQL> SELECT d.tablespace_name, d.mo AS taille_mo, ROUND(f.mo, 1) AS libre_mo
  2  FROM (SELECT tablespace_name, SUM(bytes)/1024/1024 AS mo FROM dba_data_files GROUP BY tablespace_name) d
  3  LEFT JOIN (SELECT tablespace_name, SUM(bytes)/1024/1024 AS mo FROM dba_free_space GROUP BY tablespace_name) f
  4  ON f.tablespace_name = d.tablespace_name
  5  ORDER BY d.tablespace_name;

TABLESPACE_NAM  TAILLE_MO   LIBRE_MO
-------------- ---------- ----------
HOTEL_DATA             20       18.4
SYSAUX                550
SYSTEM                800
UNDOTBS1              200        199
USERS                 100       98.7
```

La requête a l'air impressionnante, mais elle se lit bien : à gauche, la taille totale de chaque tablespace ; à droite, la somme de ses morceaux libres ; et on les marie par le nom.

Dans `HOTEL_DATA`, il reste 18 Mo sur 20. Lucie peut dormir tranquille. Du côté de `SYSTEM` et de `SYSAUX`, la dernière colonne est vide : aucun morceau libre du tout.

::: question
Aïe ! `SYSTEM` est plein ? C'est grave ?
:::

Non, parce que ses fichiers sont en `AUTOEXTENSIBLE`. Oracle leur ajoutera de la place dès qu'il en aura besoin. C'est la leçon à retenir de ce tableau : la place libre ne veut rien dire toute seule, il faut la lire **avec** la possibilité de grandir. Et celle-ci a une limite que la base ignore : la taille du disque.

::: warning
Un fichier autoextensible jusqu'à 32 Go sur un disque où il en reste 10, c'est une promesse impossible à tenir. Surveillez aussi le disque lui-même, avec `df -h`.
:::

### Construire une nouvelle armoire

Il est d'usage de ranger les index à part des tables : on s'y retrouve plus facilement. Créons donc un tablespace pour eux :

```sqlplus
SQL> CREATE TABLESPACE hotel_index
  2    DATAFILE '/u01/app/oracle/oradata/ORCL/hotel_index01.dbf' SIZE 10M
  3    AUTOEXTEND ON NEXT 5M MAXSIZE 50M;

Tablespace created.
```

Décortiquons :

- `DATAFILE '…' SIZE 10M` : le chemin et la taille de départ. Oracle crée le fichier lui-même, il ne doit pas exister avant ;
- `AUTOEXTEND ON NEXT 5M` : quand il est plein, ajouter 5 Mo d'un coup ;
- `MAXSIZE 50M` : mais jamais au-delà de 50.

Le fichier est bien apparu sur le disque :

```console
oracle@srv-ora:~$ ls -lh /u01/app/oracle/oradata/ORCL
total 2.0G
-rw-r----- 1 oracle oinstall  16M Dec 28 08:05 control01.ctl
-rw-r----- 1 oracle oinstall  16M Dec 28 08:05 control02.ctl
-rw-r----- 1 oracle oinstall  11M Dec 28 08:05 hotel_index01.dbf
-rw-r----- 1 oracle oinstall  21M Dec 28 08:05 hotel01.dbf
-rw-r----- 1 oracle oinstall  51M Dec 28 08:05 redo01.log
-rw-r----- 1 oracle oinstall  51M Dec 28 08:05 redo02.log
-rw-r----- 1 oracle oinstall  51M Dec 28 08:05 redo03.log
-rw-r----- 1 oracle oinstall 551M Dec 28 08:05 sysaux01.dbf
-rw-r----- 1 oracle oinstall 801M Dec 28 08:05 system01.dbf
-rw-r----- 1 oracle oinstall 101M Dec 28 08:05 temp01.dbf
-rw-r----- 1 oracle oinstall 201M Dec 28 08:05 undotbs01.dbf
-rw-r----- 1 oracle oinstall 101M Dec 28 08:05 users01.dbf
```

::: info
`ls` annonce 11 Mo pour un fichier de 10. Rien de mystérieux : Oracle ajoute un bloc d'en-tête au début du fichier, et `ls -h` arrondit toujours vers le haut.
:::

Le réglage `NEXT` mérite une seconde d'attention. Trop petit, la base passera son temps à agrandir le fichier par miettes. Trop grand, chaque agrandissement fera une pause que les utilisateurs remarqueront. Et `MAXSIZE` est votre garde-fou : sans lui, une seule table devenue folle peut remplir tout le disque du serveur, et bloquer du même coup tout ce qui s'y trouve.

### Agrandir : deux façons

Quand une armoire est trop petite, on peut soit la remplacer par une plus haute, soit en poser une deuxième à côté. Première façon, agrandir le fichier existant :

```sqlplus
SQL> ALTER DATABASE DATAFILE '/u01/app/oracle/oradata/ORCL/hotel01.dbf' RESIZE 40M;

Database altered.
```

Seconde façon, ajouter un fichier au tablespace :

```sqlplus
SQL> ALTER TABLESPACE hotel_data ADD DATAFILE '/u01/app/oracle/oradata/ORCL/hotel02.dbf' SIZE 20M
  2    AUTOEXTEND ON NEXT 10M MAXSIZE 200M;

Tablespace altered.
```

Résultat :

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN tablespace_name FORMAT a14
SQL> COLUMN file_name FORMAT a42
SQL> SELECT file_id, file_name, bytes/1024/1024 AS mo, autoextensible, maxbytes/1024/1024 AS max_mo
  2  FROM dba_data_files WHERE tablespace_name = 'HOTEL_DATA';

   FILE_ID FILE_NAME                                          MO AUT     MAX_MO
---------- ------------------------------------------ ---------- --- ----------
         5 /u01/app/oracle/oradata/ORCL/hotel01.dbf           40 NO           0
         7 /u01/app/oracle/oradata/ORCL/hotel02.dbf           20 YES        200
```

Deux fichiers, un seul tablespace. Les tables de l'hôtel n'ont rien vu passer, l'application non plus : tout s'est fait en plein service.

Notez la différence entre les deux instructions. La taille est une affaire de **fichier**, donc `ALTER DATABASE DATAFILE`. Le nombre de fichiers est une affaire de **tablespace**, donc `ALTER TABLESPACE`.

### La panne la plus banale du monde

Provoquons maintenant ce qui réveille les administrateurs la nuit. Un tout petit tablespace, deux mégaoctets, sans autorisation de grandir, pour y noter les objets trouvés dans les chambres. Et vingt mille parapluies noirs :

```sqlplus
SQL> CREATE TABLESPACE placard DATAFILE '/u01/app/oracle/oradata/ORCL/placard01.dbf' SIZE 2M;

Tablespace created.

SQL> CREATE TABLE hotel.objets_trouves (id NUMBER, description VARCHAR2(200)) TABLESPACE placard;

Table created.

SQL> ALTER USER hotel QUOTA UNLIMITED ON placard;

User altered.

SQL> INSERT INTO hotel.objets_trouves
  2  SELECT LEVEL, RPAD('parapluie noir', 200, '.') FROM dual CONNECT BY LEVEL <= 20000;
INSERT INTO hotel.objets_trouves
                  *
ERROR at line 1:
ORA-01653: unable to extend table HOTEL.OBJETS_TROUVES by 128 in tablespace
PLACARD
```

`ORA-01653` : *unable to extend table*. Oracle a voulu agrandir la table, il a demandé 128 blocs de plus dans le tablespace `PLACARD`, et il ne les a pas trouvés. L'instruction entière est annulée : il n'y a pas « la moitié des parapluies » dans la table, il n'y en a aucun.

Apprenez à lire ce message, car il contient tout : **quelle table** (`HOTEL.OBJETS_TROUVES`) et surtout **quel tablespace** (`PLACARD`). C'est ce dernier qu'il faut soigner, pas la table. Donnons-lui le droit de grandir et recommençons :

```sqlplus
SQL> ALTER DATABASE DATAFILE '/u01/app/oracle/oradata/ORCL/placard01.dbf' AUTOEXTEND ON NEXT 1M MAXSIZE 20M;

Database altered.

SQL> INSERT INTO hotel.objets_trouves
  2  SELECT LEVEL, RPAD('parapluie noir', 200, '.') FROM dual CONNECT BY LEVEL <= 20000;

20000 rows created.

SQL> COMMIT;

Commit complete.
```

Vingt mille lignes. L'hôtel est officiellement paré pour l'automne.

### Des quotas pour les gourmands

Vous avez peut-être remarqué, tout à l'heure, cette ligne glissée au milieu : `ALTER USER hotel QUOTA UNLIMITED ON placard`. Qu'est-ce que c'est ?

Karim voudrait se créer un petit pense-bête dans la base. Vous lui accordez le privilège `CREATE TABLE`, et il se lance :

```sqlplus
SQL> GRANT CREATE TABLE TO karim;

Grant succeeded.

SQL> CONNECT karim/karim
Connected.
SQL> CREATE TABLE pense_bete (note VARCHAR2(100)) TABLESPACE hotel_data;

Table created.

SQL> INSERT INTO pense_bete VALUES ('rappeler le plombier');
INSERT INTO pense_bete VALUES ('rappeler le plombier')
            *
ERROR at line 1:
ORA-01950: no privileges on tablespace 'HOTEL_DATA'
```

La table est créée, mais la première ligne est refusée ! `ORA-01950`, pas de privilège sur le tablespace.

C'est que créer une table et **occuper de la place** sont deux droits différents. Le second s'appelle un **quota** : une surface, accordée à un utilisateur, dans un tablespace donné. Tant qu'il n'en a pas, il peut dessiner des meubles, mais pas les poser.

::: question
Pourquoi la table a-t-elle pu être créée, alors ?
:::

Parce qu'Oracle est paresseux, dans le bon sens du terme. Une table vide n'occupe rien ; il ne lui réserve de la place qu'à l'arrivée de la première ligne. C'est à ce moment-là que le quota est vérifié. On appelle cela la **création différée du segment**, et le prochain chapitre vous dira ce qu'est un segment.

Accordons cinq mégaoctets à Karim :

```sqlplus
SQL> ALTER USER karim QUOTA 5M ON hotel_data;

User altered.

SQL> CONNECT karim/karim
Connected.
SQL> INSERT INTO pense_bete VALUES ('rappeler le plombier');

1 row created.

SQL> COMMIT;

Commit complete.

SQL> COLUMN tablespace_name FORMAT a14
SQL> SELECT tablespace_name, bytes, max_bytes FROM user_ts_quotas;

TABLESPACE_NAM      BYTES  MAX_BYTES
-------------- ---------- ----------
HOTEL_DATA          65536    5242880
```

Cette fois, la ligne passe. Et la vue `USER_TS_QUOTAS` lui montre où il en est : 65536 octets utilisés, soit 64 Ko, sur 5242880 autorisés. Un simple pense-bête de vingt caractères réserve donc 64 Ko ? Oui, et là encore, patience jusqu'au chapitre 10. L'administrateur voit les quotas de tout le monde dans `DBA_TS_QUOTAS`.

### L'armoire par défaut

Et si Karim n'avait pas écrit `TABLESPACE hotel_data` ? Sa table serait allée dans son tablespace **par défaut** :

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN property_name FORMAT a28
SQL> COLUMN property_value FORMAT a14
SQL> SELECT property_name, property_value FROM database_properties WHERE property_name LIKE 'DEFAULT%TABLESPACE';

PROPERTY_NAME                PROPERTY_VALUE
---------------------------- --------------
DEFAULT_PERMANENT_TABLESPACE USERS
DEFAULT_TEMP_TABLESPACE      TEMP

SQL> COLUMN username FORMAT a10
SQL> COLUMN default_tablespace FORMAT a18
SQL> COLUMN temporary_tablespace FORMAT a20
SQL> SELECT username, default_tablespace, temporary_tablespace FROM dba_users WHERE username IN ('HOTEL', 'KARIM');

USERNAME   DEFAULT_TABLESPACE TEMPORARY_TABLESPACE
---------- ------------------ --------------------
HOTEL      HOTEL_DATA         TEMP
KARIM      USERS              TEMP
```

Chaque utilisateur a deux adresses : l'une pour ses objets, l'autre pour ses brouillons. Quand on crée un compte sans rien préciser, il hérite des réglages de la base, ceux que montre `DATABASE_PROPERTIES`.

::: warning
Personne ne devrait jamais avoir `SYSTEM` comme tablespace par défaut. C'est l'armoire du catalogue d'Oracle : si une application la remplit, c'est toute la base qui étouffe. Si vous en croisez un, corrigez-le avec `ALTER USER … DEFAULT TABLESPACE users`.
:::

### Déménager un fichier sans réveiller personne

Le disque est presque plein, ou bien le nom du fichier est mal choisi. `placard01.dbf` ? Franchement… Depuis la version 12c, on peut déplacer ou renommer un fichier **pendant que la base travaille** :

```sqlplus
SQL> ALTER DATABASE MOVE DATAFILE '/u01/app/oracle/oradata/ORCL/placard01.dbf' TO '/u01/app/oracle/oradata/ORCL/objets_trouves01.dbf';

Database altered.
```

Oracle a recopié le fichier à sa nouvelle adresse, y a reporté les modifications faites entre-temps, puis a supprimé l'ancien. Autrefois, il fallait fermer le tablespace, copier le fichier à la main, corriger le catalogue et croiser les doigts.

### Fermer une armoire à clé

On peut aussi mettre un tablespace **hors ligne**. Ses données existent toujours, mais personne ne peut plus y accéder :

```sqlplus
SQL> ALTER TABLESPACE placard OFFLINE;

Tablespace altered.

SQL> SELECT COUNT(*) FROM hotel.objets_trouves;
SELECT COUNT(*) FROM hotel.objets_trouves
                           *
ERROR at line 1:
ORA-00376: file 8 cannot be read at this time
ORA-01110: data file 8: '/u01/app/oracle/oradata/ORCL/objets_trouves01.dbf'

SQL> ALTER TABLESPACE placard ONLINE;

Tablespace altered.

SQL> SELECT COUNT(*) FROM hotel.objets_trouves;

  COUNT(*)
----------
     20000
```

`ORA-00376`, le fichier ne peut pas être lu pour l'instant, et `ORA-01110` précise lequel. Dès le retour en ligne, les vingt mille parapluies sont là.

À quoi cela sert-il ? À intervenir sur un morceau de la base sans tout arrêter. Le reste de l'hôtel continue de tourner pendant que vous réparez une seule armoire. Seuls quelques tablespaces refusent d'être fermés, `SYSTEM` en tête : sans son catalogue, Oracle ne sait plus rien.

### Mettre au rebut

Finalement, les parapluies ont été donnés à une association. Supprimons le tablespace :

```sqlplus
SQL> DROP TABLESPACE placard;
DROP TABLESPACE placard
*
ERROR at line 1:
ORA-01549: tablespace not empty, use INCLUDING CONTENTS option

SQL> DROP TABLESPACE placard INCLUDING CONTENTS AND DATAFILES;

Tablespace dropped.
```

La première tentative échoue : `ORA-01549`, il n'est pas vide. Oracle vous demande de dire clairement que vous acceptez de perdre le contenu. C'est le rôle de la seconde phrase :

- `INCLUDING CONTENTS` : supprimer aussi les tables qui sont dedans ;
- `AND DATAFILES` : et effacer les fichiers du disque.

::: error
Ces quatre mots sont définitifs. Pas de corbeille, pas de `ROLLBACK`. Relisez deux fois le nom du tablespace avant d'appuyer sur Entrée, et demandez-vous de quand date votre dernière sauvegarde.
:::

Si vous oubliez `AND DATAFILES`, le tablespace disparaît de la base, mais ses fichiers restent sur le disque, orphelins, à occuper de la place pour rien. Vérifions que tout est propre :

```console
oracle@srv-ora:~$ ls /u01/app/oracle/oradata/ORCL
control01.ctl	   hotel01.dbf	redo02.log    system01.dbf   users01.dbf
control02.ctl	   hotel02.dbf	redo03.log    temp01.dbf
hotel_index01.dbf  redo01.log	sysaux01.dbf  undotbs01.dbf
```

Plus de trace d'`objets_trouves01.dbf`.

### À vous de jouer

Lucie est formelle : elle veut que **ses** factures soient rangées à part, pour savoir à tout moment combien de place elles prennent.

1. Créez un tablespace `hotel_factures`, de 5 Mo, qui grandit par 5 Mo sans dépasser 30.
2. Autorisez `hotel` à y occuper toute la place voulue.
3. Déménagez-y la table `hotel.factures`. L'instruction est `ALTER TABLE … MOVE TABLESPACE …`.
4. Allez voir dans `DBA_INDEXES` ce qu'est devenu l'index de sa clé primaire. Surprise !

#### Correction

```sqlplus
SQL> CREATE TABLESPACE hotel_factures
  2    DATAFILE '/u01/app/oracle/oradata/ORCL/factures01.dbf' SIZE 5M AUTOEXTEND ON NEXT 5M MAXSIZE 30M;

Tablespace created.

SQL> ALTER USER hotel QUOTA UNLIMITED ON hotel_factures;

User altered.

SQL> ALTER TABLE hotel.factures MOVE TABLESPACE hotel_factures;

Table altered.
```

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN index_name FORMAT a14
SQL> COLUMN tablespace_name FORMAT a14
SQL> SELECT index_name, tablespace_name, status FROM dba_indexes WHERE owner = 'HOTEL' AND table_name = 'FACTURES';

INDEX_NAME     TABLESPACE_NAM STATUS
-------------- -------------- --------
SYS_C010056    HOTEL_DATA     UNUSABLE
```

L'index est resté dans `HOTEL_DATA`, c'est le premier point : une table et ses index sont des objets distincts, et déménager l'une ne déménage pas les autres.

Le second est plus ennuyeux : `STATUS` vaut `UNUSABLE`. Un index est un carnet d'adresses, il note où se trouve chaque ligne. En déplaçant la table, vous avez changé toutes les adresses, et le carnet ne vaut plus rien. Il faut le réécrire avec `ALTER INDEX … REBUILD`, et c'est ce que nous ferons au chapitre suivant. En attendant, l'application serait bien en peine d'ajouter une facture !

::: remember
Après un `ALTER TABLE … MOVE`, reconstruisez **toujours** les index de la table.
:::

### En résumé

- Un **tablespace** est une armoire, ses **fichiers de données** sont les étagères.
- Pour connaître la place restante, on rapproche `DBA_FREE_SPACE` de `DBA_DATA_FILES`, et on regarde si les fichiers peuvent grandir.
- `CREATE TABLESPACE … DATAFILE … SIZE … AUTOEXTEND ON NEXT … MAXSIZE …`, toujours avec une limite.
- On agrandit avec `ALTER DATABASE DATAFILE … RESIZE`, ou en ajoutant un fichier avec `ALTER TABLESPACE … ADD DATAFILE`.
- `ORA-01653` : le tablespace nommé dans le message est plein.
- `ORA-01950` : l'utilisateur n'a pas de **quota** dans ce tablespace.
- `DROP TABLESPACE … INCLUDING CONTENTS AND DATAFILES` supprime tout, pour toujours.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| les tablespaces et leur genre | `DBA_TABLESPACES`, `V$TABLESPACE` |
| les fichiers, leur taille, leur limite | `DBA_DATA_FILES`, `V$DATAFILE` |
| les fichiers temporaires | `DBA_TEMP_FILES`, `V$TEMPFILE` |
| la place libre | `DBA_FREE_SPACE` |
| les quotas | `USER_TS_QUOTAS`, `DBA_TS_QUOTAS` |
| les valeurs par défaut de la base | `DATABASE_PROPERTIES` |
