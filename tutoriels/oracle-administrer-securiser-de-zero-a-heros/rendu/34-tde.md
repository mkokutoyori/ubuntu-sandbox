## Les fichiers illisibles : TDE

Depuis trois chapitres, nous posons des filtres et des masques. Tous ont un point commun : ils agissent quand quelqu'un interroge la base. Mais que se passe-t-il si quelqu'un **ne l'interroge pas** ?

Essayons. Pas de `SELECT`, pas de mot de passe Oracle. Juste la commande Linux `strings`, qui cherche du texte lisible dans un fichier :

```console
oracle@srv-ora:~$ sqlplus -s / as sysdba <<'FIN'
ALTER SYSTEM CHECKPOINT;
FIN
System altered.
oracle@srv-ora:~$ strings /u01/app/oracle/oradata/ORCL/hotel01.dbf | grep -o '4970-[0-9-]*' | sort -u
4970-1012-3456-7890
4970-2023-4567-8901
4970-3034-5678-9012
4970-4045-6789-0123
4970-5056-7890-1234
4970-6067-8901-2345
```

Voilà. Les vues, VPD, le marqueur noir : rien de tout cela n'a servi. Le numéro de carte d'Anne Dupin dort en toutes lettres dans un fichier. Il suffit d'une copie du disque, d'une vieille sauvegarde oubliée dans un tiroir, ou d'un disque remplacé et jeté à la poubelle.

(La commande `ALTER SYSTEM CHECKPOINT`, vue au chapitre 3, force simplement Oracle à écrire tout de suite les blocs dans les fichiers.)

### Un coffre, et une clé dans le coffre

**TDE**, pour *Transparent Data Encryption*, chiffre les données au moment où elles partent vers le disque, et les déchiffre au moment où elles reviennent en mémoire. « Transparent » veut dire que vos requêtes ne changent pas d'une virgule.

Le mécanisme utilise deux clés, comme dans une agence bancaire :

- la **clé du tablespace** chiffre les blocs. Elle est rangée dans la base, juste à côté des données ;
- la **clé maître** (*master key*) chiffre la clé du tablespace. Elle, elle est rangée **ailleurs** : dans un petit fichier à part, le **coffre** (*keystore*, que l'on appelle aussi *wallet*, portefeuille).

::: question
**Pourquoi deux clés ? Une seule ne suffirait pas ?**

Elle suffirait, mais imaginez le jour où il faut la changer. Avec une seule clé, vous devriez relire et réécrire chaque bloc de la base. Avec deux, on change la clé maître, et on ne rechiffre qu'une chose minuscule : la clé du tablespace. C'est comme changer le code du coffre plutôt que toutes les serrures de l'hôtel.
:::

::: warning
**TDE est une option payante** (*Advanced Security*) de l'Enterprise Edition, tout comme Data Redaction. Rien ne vous empêchera de taper les commandes, mais la facture arrivera un jour. Demandez avant.
:::

### Fabriquer le coffre

Où Oracle s'attend-il à le trouver ? Une vue répond :

```sqlplus
SQL> SET LINESIZE 100
SQL> COLUMN wrl_parameter FORMAT a36
SQL> SELECT wrl_parameter, status, wallet_type FROM v$encryption_wallet;

WRL_PARAMETER                        STATUS                         WALLET_TYPE
------------------------------------ ------------------------------ --------------------
/u01/app/oracle/admin/ORCL/wallet    NOT_AVAILABLE                  UNKNOWN
```

`NOT_AVAILABLE` : il a regardé, et il n'y a rien. Créons d'abord le dossier, lisible par `oracle` et par personne d'autre :

```console
oracle@srv-ora:~$ mkdir -p /u01/app/oracle/admin/ORCL/wallet
oracle@srv-ora:~$ chmod 700 /u01/app/oracle/admin/ORCL/wallet
oracle@srv-ora:~$ ls -ld /u01/app/oracle/admin/ORCL/wallet
drwx------ 2 oracle oinstall 4096 Dec 28 08:05 /u01/app/oracle/admin/ORCL/wallet
```

Puis le coffre lui-même, protégé par un mot de passe, et ouvrons-le :

```sqlplus
SQL> ADMINISTER KEY MANAGEMENT CREATE KEYSTORE
  2    '/u01/app/oracle/admin/ORCL/wallet'
  3    IDENTIFIED BY "Marmotte-Blindee-26";

keystore altered.

SQL> ADMINISTER KEY MANAGEMENT SET KEYSTORE OPEN
  2    IDENTIFIED BY "Marmotte-Blindee-26";

keystore altered.

SQL> SELECT status, wallet_type FROM v$encryption_wallet;

STATUS                         WALLET_TYPE
------------------------------ --------------------
OPEN_NO_MASTER_KEY             PASSWORD
```

`OPEN_NO_MASTER_KEY` : le coffre est ouvert, mais il est vide. Mettons-y une clé maître :

```sqlplus
SQL> ADMINISTER KEY MANAGEMENT SET KEY
  2    USING TAG 'premiere cle'
  3    IDENTIFIED BY "Marmotte-Blindee-26"
  4    WITH BACKUP USING 'avant_premiere';

keystore altered.

SQL> SELECT status, wallet_type FROM v$encryption_wallet;

STATUS                         WALLET_TYPE
------------------------------ --------------------
OPEN                           PASSWORD
```

Oracle fabrique la clé tout seul, au hasard : vous ne la verrez jamais. Le mot de passe, lui, sert à ouvrir le coffre. `WITH BACKUP` est obligatoire : avant de toucher au coffre, Oracle en garde une copie.

```console
oracle@srv-ora:~$ ls -l /u01/app/oracle/admin/ORCL/wallet
total 8
-rw------- 1 oracle oinstall 2555 Dec 28 08:05 ewallet_2026122808051000_avant_premiere.p12
-rw------- 1 oracle oinstall 3995 Dec 28 08:05 ewallet.p12
```

Ce fichier `ewallet.p12` est minuscule. C'est pourtant, à partir de maintenant, le fichier le plus précieux de tout le serveur. Gardez cette phrase en tête, nous y reviendrons.

### Chiffrer le tablespace

```sqlplus
SQL> ALTER TABLESPACE hotel_data ENCRYPTION ONLINE USING 'AES256' ENCRYPT;

Tablespace altered.

SQL> COLUMN name FORMAT a12
SQL> SELECT t.name, e.encryptionalg, e.key_version, e.status
  2  FROM v$encrypted_tablespaces e JOIN v$tablespace t ON t.ts# = e.ts#;

NAME         ENCRYPT KEY_VERSION STATUS
------------ ------- ----------- ----------
HOTEL_DATA   AES256            1 NORMAL
```

`ONLINE` : pendant le travail, l'hôtel continue de tourner. Oracle recopie chaque fichier en version chiffrée, puis efface l'ancien en le remplissant de zéros. (Prévoyez donc la place d'une copie du plus gros fichier.)

Refaisons le voleur :

```console
oracle@srv-ora:~$ strings /u01/app/oracle/oradata/ORCL/hotel01.dbf | grep -c 4970
0
```

Zéro. Et du côté d'Odile ?

```sqlplus
SQL> CONNECT odile/"trois sapins dans la brume"
Connected.
SQL> SELECT nom, carte FROM hotel.clients WHERE client_id <= 2;

NOM                  CARTE
-------------------- -------------------
Anne Dupin           4970-1012-3456-7890
Paul Roche           4970-2023-4567-8901
```

Rien n'a changé. C'est tout l'intérêt, et c'est aussi la limite : **TDE ne protège pas contre quelqu'un qui est connecté**. Pour Oracle, Odile a le droit de lire, donc on déchiffre pour elle. TDE garde les fichiers ; ce sont les droits, VPD et les masques qui gardent les données contre les utilisateurs.

::: info
**Et pour une seule colonne ?**

On peut aussi ne chiffrer qu'une colonne : `ALTER TABLE … MODIFY (carte ENCRYPT)`. C'est l'ancienne façon de faire. Elle a des défauts : une colonne chiffrée avec *sel* ne peut pas être indexée, et la valeur reste chiffrée en mémoire, donc on la déchiffre à chaque lecture. Sauf cas particulier, chiffrez le tablespace entier.
:::

### Oh non, plus personne ne peut entrer !

Trois jours plus tard, le serveur redémarre pour une mise à jour de Linux.

```sqlplus
SQL> SHUTDOWN IMMEDIATE
Database closed.
Database dismounted.
ORACLE instance shut down.
SQL> STARTUP
ORACLE instance started.

Total System Global Area  536868920 bytes
Fixed Size                  8898616 bytes
Variable Size             205520896 bytes
Database Buffers          314572800 bytes
Redo Buffers                7876608 bytes
Database mounted.
Database opened.
SQL> SELECT status, wallet_type FROM v$encryption_wallet;

STATUS                         WALLET_TYPE
------------------------------ --------------------
CLOSED                         UNKNOWN

SQL> SELECT nom FROM hotel.clients;
SELECT nom FROM hotel.clients
                      *
ERROR at line 1:
ORA-28365: wallet is not open
```

La base est ouverte, mais le **coffre est fermé**. Il s'est refermé avec l'arrêt, et personne n'est venu taper son mot de passe. La base sait que les données sont là ; elle ne sait plus les lire.

Pire encore, essayons d'entrer avec le compte de Karim :

```console
oracle@srv-ora:~$ sqlplus -L -s 'karim/"Neige-Bleue-26"' <<'FIN'
SELECT nom FROM hotel.clients_reception;
FIN
ERROR:
ORA-04088: error during execution of trigger 'SYS.A_LA_CONNEXION'
ORA-00604: error occurred at recursive SQL level 1
ORA-28365: wallet is not open
ORA-06512: at "HOTEL.OUVRIR_SESSION", line 4
ORA-06512: at line 2

SP2-0751: Unable to connect to Oracle.  Exiting SQL*Plus
```

Il n'arrive même pas à se connecter ! Lisez le message de bas en haut, comme d'habitude. `ORA-28365` : le coffre est fermé. Qui lisait la table ? Notre procédure `OUVRIR_SESSION`, celle du chapitre 32. Et qui l'a appelée ? Le déclencheur de connexion. Une petite commodité, deux chapitres plus tôt, vient de fermer la porte de l'hôtel entier. `SYS`, lui, entre toujours : Oracle laisse passer les administrateurs quand un déclencheur de connexion échoue, précisément pour qu'ils puissent réparer.

Réparons :

```sqlplus
SQL> ADMINISTER KEY MANAGEMENT SET KEYSTORE OPEN
  2    IDENTIFIED BY "Marmotte-Blindee-26";

keystore altered.

SQL> CONNECT karim/"Neige-Bleue-26"
Connected.
SQL> SELECT nom FROM hotel.clients_reception WHERE client_id = 1;

NOM
--------------------
Anne Dupin
```

### Un coffre qui s'ouvre tout seul

Se lever à trois heures du matin pour taper un mot de passe, très peu pour nous. Oracle propose un coffre à **ouverture automatique** :

```sqlplus
SQL> ADMINISTER KEY MANAGEMENT CREATE AUTO_LOGIN KEYSTORE
  2    FROM KEYSTORE '/u01/app/oracle/admin/ORCL/wallet'
  3    IDENTIFIED BY "Marmotte-Blindee-26";

keystore altered.

SQL> SHUTDOWN IMMEDIATE
Database closed.
Database dismounted.
ORACLE instance shut down.
SQL> STARTUP
ORACLE instance started.

Total System Global Area  536868920 bytes
Fixed Size                  8898616 bytes
Variable Size             205520896 bytes
Database Buffers          314572800 bytes
Redo Buffers                7876608 bytes
Database mounted.
Database opened.
SQL> SELECT status, wallet_type FROM v$encryption_wallet;

STATUS                         WALLET_TYPE
------------------------------ --------------------
OPEN                           AUTOLOGIN

SQL> SELECT nom FROM hotel.clients WHERE client_id = 1;

NOM
--------------------
Anne Dupin
```

Un second fichier est apparu dans le dossier, `cwallet.sso`. Il contient les mêmes clés, sans mot de passe, et Oracle l'ouvre au besoin.

::: question
**Attendez… un coffre sans mot de passe, posé à côté de ce qu'il protège ? N'est-ce pas laisser la clé sous le paillasson ?**

Un peu, oui. Celui qui vole le disque entier emporte les données **et** le coffre. C'est un choix à faire en connaissance de cause :

- **avec mot de passe** : plus sûr, mais quelqu'un doit être là à chaque démarrage ;
- **automatique** : la base redémarre seule, mais le fichier `cwallet.sso` doit être surveillé de près.

La plupart des entreprises choisissent le second, en rangeant le coffre sur un autre disque que les données. Une variante, `LOCAL AUTO_LOGIN`, donne un coffre qui ne s'ouvre que sur ce serveur-là.
:::

::: error
**Ne rangez jamais le coffre avec les sauvegardes de la base.**

C'est l'erreur la plus répandue. Une bande qui contient à la fois les données chiffrées et `cwallet.sso` est une bande en clair, avec une étape de plus.
:::

### Le jour où l'on perd le coffre

Au premier chapitre, nous nous demandions ce qui arrive si l'on chiffre tout et que l'on perd la clé. Voyons cela, mais prenons d'abord nos précautions : une copie du coffre, dans un autre dossier. (Dans la vraie vie : sur une autre machine, dans un autre bâtiment.)

```console
oracle@srv-ora:~$ mkdir -p /home/oracle/coffre_copie
oracle@srv-ora:~$ chmod 700 /home/oracle/coffre_copie
oracle@srv-ora:~$ ls -ld /home/oracle/coffre_copie
drwx------ 2 oracle oinstall 4096 Dec 28 08:05 /home/oracle/coffre_copie
```

```sqlplus
SQL> ADMINISTER KEY MANAGEMENT BACKUP KEYSTORE USING 'coffre_fort'
  2    FORCE KEYSTORE IDENTIFIED BY "Marmotte-Blindee-26"
  3    TO '/home/oracle/coffre_copie';

keystore altered.
```

`FORCE KEYSTORE` ouvre pour un instant le coffre à mot de passe, car c'est le coffre automatique qui est ouvert en ce moment, et lui ne sait que lire.

Et maintenant, la catastrophe. Quelqu'un fait du ménage :

```console
oracle@srv-ora:~$ mkdir /tmp/perdu
oracle@srv-ora:~$ mv /u01/app/oracle/admin/ORCL/wallet/* /tmp/perdu
oracle@srv-ora:~$ ls -l /u01/app/oracle/admin/ORCL/wallet
total 0
```

Le plus sournois est que… rien ne se passe. La clé est encore en mémoire, l'hôtel travaille normalement. On ne découvrira le désastre qu'au prochain redémarrage :

```sqlplus
SQL> SHUTDOWN IMMEDIATE
Database closed.
Database dismounted.
ORACLE instance shut down.
SQL> STARTUP
ORACLE instance started.

Total System Global Area  536868920 bytes
Fixed Size                  8898616 bytes
Variable Size             205520896 bytes
Database Buffers          314572800 bytes
Redo Buffers                7876608 bytes
Database mounted.
Database opened.
SQL> SELECT status FROM v$encryption_wallet;

STATUS
------------------------------
NOT_AVAILABLE

SQL> SELECT nom FROM hotel.clients;
SELECT nom FROM hotel.clients
                      *
ERROR at line 1:
ORA-28365: wallet is not open

SQL> ADMINISTER KEY MANAGEMENT SET KEYSTORE OPEN
  2    IDENTIFIED BY "Marmotte-Blindee-26";
ADMINISTER KEY MANAGEMENT SET KEYSTORE OPEN
*
ERROR at line 1:
ORA-28367: wallet does not exist
```

Il n'y a **rien** à faire. Pas de commande secrète, pas de support technique, pas de mot de passe de secours. RMAN ne vous aidera pas non plus : ses sauvegardes contiennent les mêmes blocs, chiffrés par la même clé. Fabriquer un coffre neuf ne servirait à rien, la clé serait différente. Sans la copie, l'hôtel aurait perdu ses clients, ses réservations et ses factures.

Heureusement, nous avons la copie :

```console
oracle@srv-ora:~$ cp /home/oracle/coffre_copie/ewallet_*_coffre_fort.p12 /u01/app/oracle/admin/ORCL/wallet/ewallet.p12
oracle@srv-ora:~$ ls /u01/app/oracle/admin/ORCL/wallet
ewallet.p12
```

```sqlplus
SQL> ADMINISTER KEY MANAGEMENT SET KEYSTORE OPEN
  2    IDENTIFIED BY "Marmotte-Blindee-26";

keystore altered.

SQL> SELECT nom FROM hotel.clients WHERE client_id = 1;

NOM
--------------------
Anne Dupin

SQL> ADMINISTER KEY MANAGEMENT CREATE AUTO_LOGIN KEYSTORE
  2    FROM KEYSTORE '/u01/app/oracle/admin/ORCL/wallet'
  3    IDENTIFIED BY "Marmotte-Blindee-26";

keystore altered.
```

::: remember
**Perdre le coffre, c'est perdre les données.**

Copiez-le après **chaque** changement de clé. Rangez la copie loin des sauvegardes de la base. Et notez le mot de passe dans un endroit où une autre personne que vous pourra le trouver.
:::

### Les copies aussi sont protégées… presque toutes

Les sauvegardes RMAN copient les blocs tels qu'ils sont sur le disque. Donc :

```console
oracle@srv-ora:~$ rman target / <<'FIN'
BACKUP TABLESPACE hotel_data FORMAT '/tmp/hotel_data.bkp';
FIN
connected to target database: ORCL (DBID=1052093951)

RMAN>
Starting backup at 28-DEC-26
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=57 device type=DISK
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/hotel01.dbf
channel ORA_DISK_1: starting piece 1 at 28-DEC-26
channel ORA_DISK_1: finished piece 1 at 28-DEC-26
piece handle=/tmp/hotel_data.bkp tag=TAG20261228T080510 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
Finished backup at 28-DEC-26

Starting Control File and SPFILE Autobackup at 28-DEC-26
piece handle=/u01/app/oracle/fast_recovery_area/ORCL/autobackup/2026_12_28/o1_mf_s_1253174711_25uzcday_.bkp comment=NONE
Finished Control File and SPFILE Autobackup at 28-DEC-26

RMAN>

Recovery Manager complete.
oracle@srv-ora:~$ strings /tmp/hotel_data.bkp | grep -c 4970
0
```

Zéro : voilà l'objection du chapitre 28 réglée. Celui qui emporte la sauvegarde n'emporte rien de lisible.

Data Pump, lui, ne copie pas des blocs. Il lit les **lignes**, comme un utilisateur :

```console
oracle@srv-ora:~$ expdp \"/ as sysdba\" tables=hotel.clients dumpfile=clients.dmp nologfile=y
Export: Release 19.0.0.0.0 - Production on Mon Dec 28 08:05:12 2026
Version 19.3.0.0.0

Connected to: Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Starting "SYS"."SYS_EXPORT_TABLE_01":  "/******** AS SYSDBA" tables=hotel.clients dumpfile=clients.dmp nologfile=y
Processing object type TABLE_EXPORT/TABLE/TABLE_DATA
Processing object type TABLE_EXPORT/TABLE/INDEX/STATISTICS/INDEX_STATISTICS
Processing object type TABLE_EXPORT/TABLE/STATISTICS/TABLE_STATISTICS
Processing object type TABLE_EXPORT/TABLE/STATISTICS/MARKER
Processing object type TABLE_EXPORT/TABLE/TABLE
Processing object type TABLE_EXPORT/TABLE/GRANT/OWNER_GRANT/OBJECT_GRANT
Processing object type TABLE_EXPORT/TABLE/CONSTRAINT/CONSTRAINT
. . exported "HOTEL"."CLIENTS"                           6.690 KB       7 rows
ORA-39173: Encrypted data has been stored unencrypted in dump file set.
Master table "SYS"."SYS_EXPORT_TABLE_01" successfully loaded/unloaded
******************************************************************************
Dump file set for SYS.SYS_EXPORT_TABLE_01 is:
  /u01/app/oracle/admin/ORCL/dpdump/clients.dmp
Job "SYS"."SYS_EXPORT_TABLE_01" successfully completed at Mon Dec 28 08:05:12 2026 elapsed 0 00:00:00
oracle@srv-ora:~$ strings /u01/app/oracle/admin/ORCL/dpdump/clients.dmp | grep -o '4970-[0-9-]*' | head -2
4970-1012-3456-7890
4970-2023-4567-8901
```

Lisez bien l'avertissement `ORA-39173` : les données étaient chiffrées, elles ne le sont plus dans le fichier d'export. L'export a réussi, alors beaucoup de gens ne regardent pas cette ligne. Demandez toujours un export chiffré, avec son propre mot de passe :

```console
oracle@srv-ora:~$ expdp \"/ as sysdba\" tables=hotel.clients dumpfile=clients2.dmp nologfile=y encryption_password=Edelweiss-26
Export: Release 19.0.0.0.0 - Production on Mon Dec 28 08:05:12 2026
Version 19.3.0.0.0

Connected to: Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Starting "SYS"."SYS_EXPORT_TABLE_01":  "/******** AS SYSDBA" tables=hotel.clients dumpfile=clients2.dmp nologfile=y encryption_password=********
Processing object type TABLE_EXPORT/TABLE/TABLE_DATA
Processing object type TABLE_EXPORT/TABLE/INDEX/STATISTICS/INDEX_STATISTICS
Processing object type TABLE_EXPORT/TABLE/STATISTICS/TABLE_STATISTICS
Processing object type TABLE_EXPORT/TABLE/STATISTICS/MARKER
Processing object type TABLE_EXPORT/TABLE/TABLE
Processing object type TABLE_EXPORT/TABLE/GRANT/OWNER_GRANT/OBJECT_GRANT
Processing object type TABLE_EXPORT/TABLE/CONSTRAINT/CONSTRAINT
. . exported "HOTEL"."CLIENTS"                           6.690 KB       7 rows
Master table "SYS"."SYS_EXPORT_TABLE_01" successfully loaded/unloaded
******************************************************************************
Dump file set for SYS.SYS_EXPORT_TABLE_01 is:
  /u01/app/oracle/admin/ORCL/dpdump/clients2.dmp
Job "SYS"."SYS_EXPORT_TABLE_01" successfully completed at Mon Dec 28 08:05:12 2026 elapsed 0 00:00:00
oracle@srv-ora:~$ strings /u01/app/oracle/admin/ORCL/dpdump/clients2.dmp | grep -c 4970
0
oracle@srv-ora:~$ rm /u01/app/oracle/admin/ORCL/dpdump/clients.dmp
```

À l'écran, le mot de passe est remplacé par des étoiles. Il reste malheureusement visible dans l'historique de votre terminal. Nous avons aussi effacé le premier export, bien sûr : un fichier en clair oublié annule tout le travail du chapitre.

### À vous de jouer

L'auditeur demande que la clé maître change une fois par an. Créez une nouvelle clé, avec l'étiquette `cle 2027`, alors que le coffre automatique est ouvert. Affichez ensuite les clés du coffre avec `V$ENCRYPTION_KEYS`, et vérifiez que les clients sont toujours lisibles.

::: question
**Correction**

```sqlplus
SQL> ADMINISTER KEY MANAGEMENT SET KEY
  2    USING TAG 'cle 2027'
  3    FORCE KEYSTORE
  4    IDENTIFIED BY "Marmotte-Blindee-26"
  5    WITH BACKUP USING 'avant_2027';

keystore altered.

SQL> COLUMN tag FORMAT a14
SQL> COLUMN creator FORMAT a8
SQL> SELECT tag, creator, backed_up FROM v$encryption_keys ORDER BY creation_time;

TAG            CREATOR  BACKED_UP
-------------- -------- ---------
premiere cle   SYS      YES
cle 2027       SYS      NO

SQL> SELECT nom FROM hotel.clients WHERE client_id = 1;

NOM
--------------------
Anne Dupin
```

La commande est immédiate, même sur une base énorme : seule la clé du tablespace a été rechiffrée. L'ancienne clé **reste** dans le coffre, et il ne faut surtout pas l'enlever, car vos anciennes sauvegardes en ont encore besoin. Regardez enfin la colonne `BACKED_UP` : `NO` pour la nouvelle clé. Vous savez ce qu'il vous reste à faire…
:::

### En résumé

- TDE chiffre les fichiers de données, les journaux et les sauvegardes RMAN. Les requêtes ne changent pas.
- Il ne protège pas contre un utilisateur connecté : ce travail revient aux droits, à VPD et aux masques.
- La clé maître vit dans un coffre, hors de la base. Un coffre à mot de passe se referme à chaque arrêt ; un coffre automatique s'ouvre seul.
- Coffre perdu, données perdues. Copiez-le, et jamais à côté des sauvegardes.
- Un export Data Pump sort les données en clair, sauf avec `ENCRYPTION_PASSWORD`.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| l'état et l'emplacement du coffre | `V$ENCRYPTION_WALLET` |
| les clés maîtres, leur date et leur sauvegarde | `V$ENCRYPTION_KEYS` |
| les tablespaces chiffrés et leur algorithme | `V$ENCRYPTED_TABLESPACES`, `DBA_TABLESPACES.ENCRYPTED` |
| les colonnes chiffrées | `DBA_ENCRYPTED_COLUMNS` |
| le déroulement d'un chiffrement en ligne | le journal d'alerte (chapitre 14) |
