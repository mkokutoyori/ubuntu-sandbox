## Exporter et importer avec Data Pump

L'école hôtelière d'à côté aimerait travailler sur de vraies chambres et de vrais séjours. Mme Sapin est d'accord. Vous n'allez tout de même pas recopier soixante mille lignes à la main.

Il nous faut un carton de déménagement : on y range un morceau de la base, on le ferme, on l'ouvre ailleurs. Chez Oracle, le carton s'appelle un **dump**, et le déménageur, **Data Pump**. Il tient en deux commandes, tapées dans le terminal et non dans SQL\*Plus : `expdp` pour emballer, `impdp` pour déballer.

### Le quai de chargement

Premier réflexe à prendre : c'est **le serveur** qui emballe, pas votre poste. Le fichier sera écrit sur la machine de la base, par le processus Oracle. On prépare donc un dossier là-bas :

```console
oracle@srv-ora:~$ mkdir -m 700 /u01/app/oracle/exports
oracle@srv-ora:~$ ls -ld /u01/app/oracle/exports
drwx------ 2 oracle oinstall 4096 Dec 28 08:05 /u01/app/oracle/exports
```

`-m 700` réserve le dossier au compte `oracle`. Vous verrez à la fin du chapitre pourquoi je ne plaisante pas avec ce détail.

Ensuite, on présente ce dossier à la base. Elle ne manipule jamais un chemin directement : elle veut un nom, un objet `DIRECTORY`, sur lequel on peut donner des droits.

```sqlplus
SQL> CREATE DIRECTORY hotel_exports AS '/u01/app/oracle/exports';

Directory created.

SQL> GRANT READ, WRITE ON DIRECTORY hotel_exports TO hotel;

Grant succeeded.
```

Le compte `hotel` a désormais le droit de lire et d'écrire dans `HOTEL_EXPORTS`, et nulle part ailleurs sur le disque.

### Combien de place ?

Avant de remplir un disque, demandons un devis :

```console
oracle@srv-ora:~$ expdp hotel/hotel directory=hotel_exports estimate_only=yes nologfile=yes
Export: Release 19.0.0.0.0 - Production on Mon Dec 28 08:05:00 2026
Version 19.3.0.0.0

Connected to: Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Starting "HOTEL"."SYS_EXPORT_SCHEMA_01":  hotel/******** directory=hotel_exports estimate_only=yes nologfile=yes
Estimate in progress using BLOCKS method...
Processing object type SCHEMA_EXPORT/TABLE/TABLE_DATA
.  estimated "HOTEL"."DOSSIERS"                              7 MB
.  estimated "HOTEL"."SEJOURS"                               7 MB
.  estimated "HOTEL"."CHAMBRES"                             64 KB
.  estimated "HOTEL"."CLIENTS"                              64 KB
.  estimated "HOTEL"."EMPLOYES"                             64 KB
.  estimated "HOTEL"."FACTURES"                             64 KB
.  estimated "HOTEL"."RESERVATIONS"                         64 KB
Total estimation using BLOCKS method: 14.31 MB
Job "HOTEL"."SYS_EXPORT_SCHEMA_01" successfully completed at Mon Dec 28 08:05:00 2026 elapsed 0 00:00:00
```

`estimate_only=yes` ne produit aucun fichier. Le total additionne la place occupée par les tables ; le vrai fichier sera généralement plus petit, car il ne contient pas les blocs vides.

### Emballer

```console
oracle@srv-ora:~$ expdp hotel/hotel directory=hotel_exports dumpfile=hotel.dmp logfile=hotel_exp.log
Export: Release 19.0.0.0.0 - Production on Mon Dec 28 08:05:00 2026
Version 19.3.0.0.0

Connected to: Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Starting "HOTEL"."SYS_EXPORT_SCHEMA_01":  hotel/******** directory=hotel_exports dumpfile=hotel.dmp logfile=hotel_exp.log
Processing object type SCHEMA_EXPORT/TABLE/TABLE_DATA
Processing object type SCHEMA_EXPORT/TABLE/INDEX/STATISTICS/INDEX_STATISTICS
Processing object type SCHEMA_EXPORT/TABLE/STATISTICS/TABLE_STATISTICS
Processing object type SCHEMA_EXPORT/STATISTICS/MARKER
Processing object type SCHEMA_EXPORT/PRE_SCHEMA/PROCACT_SCHEMA
Processing object type SCHEMA_EXPORT/TABLE/TABLE
Processing object type SCHEMA_EXPORT/TABLE/GRANT/OWNER_GRANT/OBJECT_GRANT
Processing object type SCHEMA_EXPORT/TABLE/COMMENT
Processing object type SCHEMA_EXPORT/TABLE/INDEX/INDEX
Processing object type SCHEMA_EXPORT/TABLE/CONSTRAINT/CONSTRAINT
Processing object type SCHEMA_EXPORT/TABLE/CONSTRAINT/REF_CONSTRAINT
. . exported "HOTEL"."DOSSIERS"                          4.880 MB   70000 rows
. . exported "HOTEL"."SEJOURS"                           5.781 MB   60000 rows
. . exported "HOTEL"."CHAMBRES"                          6.021 KB       8 rows
. . exported "HOTEL"."CLIENTS"                           6.654 KB       6 rows
. . exported "HOTEL"."EMPLOYES"                          6.886 KB       5 rows
. . exported "HOTEL"."FACTURES"                          6.372 KB       5 rows
. . exported "HOTEL"."RESERVATIONS"                      6.917 KB       8 rows
Master table "HOTEL"."SYS_EXPORT_SCHEMA_01" successfully loaded/unloaded
******************************************************************************
Dump file set for HOTEL.SYS_EXPORT_SCHEMA_01 is:
  /u01/app/oracle/exports/hotel.dmp
Job "HOTEL"."SYS_EXPORT_SCHEMA_01" successfully completed at Mon Dec 28 08:05:00 2026 elapsed 0 00:00:00
```

C'est long, mais régulier. Trois morceaux à repérer :

1. `Starting "HOTEL"."SYS_EXPORT_SCHEMA_01"` : Data Pump crée un vrai travail, avec un nom. `SCHEMA`, parce que sans autre consigne il emporte **tout le schéma** de celui qui se connecte.
2. Les lignes `Processing object type` : les tables, les index, les contraintes, les droits, les statistiques. Un schéma n'est pas qu'un tas de lignes.
3. Les lignes `. . exported` : chaque table, sa taille, son nombre de lignes. C'est cette liste qu'il faut comparer à ce que vous attendiez.

Et la toute dernière ligne, celle qui compte : `successfully completed`.

::: warning
J'écris le mot de passe dans la commande pour garder des exemples courts. Sur un vrai serveur, ne le faites pas : il reste dans l'historique du shell et s'affiche dans la liste des processus. Tapez `expdp hotel directory=…`, sans mot de passe, et Data Pump vous le demandera.
:::

```console
oracle@srv-ora:~$ ls -lh /u01/app/oracle/exports
total 12M
-rw-rw-rw- 1 oracle oinstall 2.0K Dec 28 08:05 hotel_exp.log
-rw-rw---- 1 oracle oinstall  12M Dec 28 08:05 hotel.dmp
```

Le carton d'un côté, le journal de l'autre. Gardez toujours les deux ensemble.

::: question
Et si quelqu'un modifie la base pendant l'export ?
:::

Chaque table est cohérente, mais deux tables peuvent être photographiées à quelques minutes d'écart : une facture sans son client, par exemple. Sur une base en activité, ajoutez `flashback_time=systimestamp` : toutes les tables seront lues telles qu'elles étaient à la même seconde, grâce à l'undo du chapitre 11.

### Quand le carton est un semi-remorque

Notre export tient en quelques secondes. Sur une base de production, il peut durer des heures, et une question se pose vite : peut-on fermer son terminal ?

Oui. Le travail ne se fait pas dans votre fenêtre, il se fait dans la base. `expdp` n'est qu'un spectateur qui recopie les messages à l'écran. Si votre connexion tombe, l'export continue. Pour revenir vous asseoir dans la salle, il suffit du nom de la première ligne :

```
$ expdp hotel attach=SYS_EXPORT_SCHEMA_01
```

Vous obtenez alors une petite invite, `Export>`, qui comprend quelques mots :

| Vous tapez… | Il se passe… |
|-------------|--------------|
| `STATUS` | l'avancement s'affiche, table par table |
| `CONTINUE_CLIENT` | les messages défilent à nouveau |
| `STOP_JOB` | le travail s'arrête proprement, on pourra le reprendre |
| `START_JOB` | il reprend là où il en était |
| `KILL_JOB` | tout est abandonné, les fichiers sont effacés |

La combinaison Ctrl-C, pendant un export, mène à cette même invite : elle n'arrête rien. C'est déroutant la première fois, et très rassurant ensuite.

### L'accident

Un bon carton se teste. Supprimons les factures. Vraiment, sans passer par la corbeille :

```sqlplus
SQL> SELECT COUNT(*) FROM hotel.factures;

  COUNT(*)
----------
         5

SQL> DROP TABLE hotel.factures PURGE;

Table dropped.

SQL> SELECT COUNT(*) FROM hotel.factures;
SELECT COUNT(*) FROM hotel.factures
                           *
ERROR at line 1:
ORA-00942: table or view does not exist
```

Respirez. On déballe **une seule** table :

```console
oracle@srv-ora:~$ impdp hotel/hotel directory=hotel_exports dumpfile=hotel.dmp logfile=hotel_imp.log tables=factures
Import: Release 19.0.0.0.0 - Production on Mon Dec 28 08:05:00 2026
Version 19.3.0.0.0

Connected to: Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Master table "HOTEL"."SYS_IMPORT_TABLE_01" successfully loaded/unloaded
Starting "HOTEL"."SYS_IMPORT_TABLE_01":  hotel/******** directory=hotel_exports dumpfile=hotel.dmp logfile=hotel_imp.log tables=factures
Processing object type SCHEMA_EXPORT/TABLE/TABLE
Processing object type SCHEMA_EXPORT/TABLE/TABLE_DATA
. . imported "HOTEL"."FACTURES"                          6.372 KB       5 rows
Processing object type SCHEMA_EXPORT/TABLE/CONSTRAINT/CONSTRAINT
Processing object type SCHEMA_EXPORT/TABLE/INDEX/STATISTICS/INDEX_STATISTICS
Processing object type SCHEMA_EXPORT/TABLE/CONSTRAINT/REF_CONSTRAINT
Processing object type SCHEMA_EXPORT/TABLE/STATISTICS/TABLE_STATISTICS
Processing object type SCHEMA_EXPORT/STATISTICS/MARKER
Job "HOTEL"."SYS_IMPORT_TABLE_01" successfully completed at Mon Dec 28 08:05:00 2026 elapsed 0 00:00:00
```

```sqlplus
SQL> SELECT COUNT(*) FROM hotel.factures;

  COUNT(*)
----------
         5
```

Les cinq factures sont revenues, avec leur clé primaire, le lien vers leurs réservations et leurs statistiques.

::: error
Data Pump **n'est pas une sauvegarde**. Le carton contient les factures telles qu'elles étaient au moment de l'export. Tout ce qui a été saisi depuis est perdu, et rien ne permet d'avancer jusqu'à la seconde qui précède l'accident. Pour cela, il faut l'outil de sauvegarde d'Oracle, RMAN, et les journaux archivés. C'est un métier à part entière, auquel un autre livre de cette collection est consacré : « RMAN de zéro à héros ». Un export est un excellent complément, jamais un remplaçant.
:::

### Quand la table existe déjà

Une erreur que vous rencontrerez tôt ou tard :

```console
oracle@srv-ora:~$ impdp hotel/hotel directory=hotel_exports dumpfile=hotel.dmp nologfile=yes tables=clients
Import: Release 19.0.0.0.0 - Production on Mon Dec 28 08:05:00 2026
Version 19.3.0.0.0

Connected to: Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Master table "HOTEL"."SYS_IMPORT_TABLE_01" successfully loaded/unloaded
Starting "HOTEL"."SYS_IMPORT_TABLE_01":  hotel/******** directory=hotel_exports dumpfile=hotel.dmp nologfile=yes tables=clients
Processing object type SCHEMA_EXPORT/TABLE/TABLE
ORA-39151: Table "HOTEL"."CLIENTS" exists. All dependent metadata and data will be skipped due to table_exists_action of skip

Processing object type SCHEMA_EXPORT/TABLE/TABLE_DATA
Processing object type SCHEMA_EXPORT/TABLE/INDEX/INDEX
Processing object type SCHEMA_EXPORT/TABLE/CONSTRAINT/CONSTRAINT
Processing object type SCHEMA_EXPORT/TABLE/INDEX/STATISTICS/INDEX_STATISTICS
Processing object type SCHEMA_EXPORT/TABLE/STATISTICS/TABLE_STATISTICS
Processing object type SCHEMA_EXPORT/STATISTICS/MARKER
Job "HOTEL"."SYS_IMPORT_TABLE_01" completed with 1 error(s) at Mon Dec 28 08:05:00 2026 elapsed 0 00:00:00
```

`ORA-39151` : la table `CLIENTS` existe, Data Pump n'y touche pas. Prudent ! Le paramètre `table_exists_action` lui dit quoi faire à la place :

| Valeur | Effet |
|--------|-------|
| `skip` | ne rien faire (le choix par défaut) |
| `append` | ajouter les lignes à celles qui existent |
| `truncate` | vider la table, puis la remplir |
| `replace` | supprimer la table et la recréer |

Relisez les deux dernières lignes avant de les utiliser un vendredi soir.

### Lire l'étiquette sans ouvrir le carton

Vous recevez un fichier d'un collègue. Que contient-il ? `sqlfile` écrit dans un fichier texte tous les ordres que l'import *exécuterait*, sans rien importer :

```console
oracle@srv-ora:~$ impdp hotel/hotel directory=hotel_exports dumpfile=hotel.dmp nologfile=yes sqlfile=hotel.sql
Import: Release 19.0.0.0.0 - Production on Mon Dec 28 08:05:00 2026
Version 19.3.0.0.0

Connected to: Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Master table "HOTEL"."SYS_SQL_FILE_FULL_01" successfully loaded/unloaded
Starting "HOTEL"."SYS_SQL_FILE_FULL_01":  hotel/******** directory=hotel_exports dumpfile=hotel.dmp nologfile=yes sqlfile=hotel.sql
Processing object type SCHEMA_EXPORT/PRE_SCHEMA/PROCACT_SCHEMA
Processing object type SCHEMA_EXPORT/TABLE/TABLE
Processing object type SCHEMA_EXPORT/TABLE/GRANT/OWNER_GRANT/OBJECT_GRANT
Processing object type SCHEMA_EXPORT/TABLE/INDEX/INDEX
Processing object type SCHEMA_EXPORT/TABLE/CONSTRAINT/CONSTRAINT
Processing object type SCHEMA_EXPORT/TABLE/CONSTRAINT/REF_CONSTRAINT
Job "HOTEL"."SYS_SQL_FILE_FULL_01" successfully completed at Mon Dec 28 08:05:00 2026 elapsed 0 00:00:00
oracle@srv-ora:~$ grep -c 'CREATE TABLE' /u01/app/oracle/exports/hotel.sql
7
```

`grep -c` compte les lignes qui contiennent `CREATE TABLE`. Vous pouvez ouvrir `hotel.sql` et tout lire tranquillement.

### Livrer l'école

L'école n'a pas à travailler dans le schéma de l'hôtel. On lui en crée un :

```sqlplus
SQL> CREATE USER ecole IDENTIFIED BY ardoise DEFAULT TABLESPACE hotel_data
  2    QUOTA UNLIMITED ON hotel_data;

User created.

SQL> GRANT CREATE SESSION, CREATE TABLE TO ecole;

Grant succeeded.
```

Puis on déballe, en changeant l'adresse sur le carton. `remap_schema=hotel:ecole` se lit « ce qui appartenait à `hotel` appartiendra à `ecole` » :

```console
oracle@srv-ora:~$ impdp tom/tom directory=hotel_exports dumpfile=hotel.dmp logfile=ecole_imp.log remap_schema=hotel:ecole tables=hotel.chambres,hotel.sejours
Import: Release 19.0.0.0.0 - Production on Mon Dec 28 08:05:00 2026
Version 19.3.0.0.0

Connected to: Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Master table "TOM"."SYS_IMPORT_TABLE_01" successfully loaded/unloaded
Starting "TOM"."SYS_IMPORT_TABLE_01":  tom/******** directory=hotel_exports dumpfile=hotel.dmp logfile=ecole_imp.log remap_schema=hotel:ecole tables=hotel.chambres,hotel.sejours
Processing object type SCHEMA_EXPORT/TABLE/TABLE
Processing object type SCHEMA_EXPORT/TABLE/TABLE_DATA
. . imported "ECOLE"."SEJOURS"                           5.781 MB   60000 rows
. . imported "ECOLE"."CHAMBRES"                          6.021 KB       8 rows
Processing object type SCHEMA_EXPORT/TABLE/INDEX/INDEX
Processing object type SCHEMA_EXPORT/TABLE/CONSTRAINT/CONSTRAINT
Processing object type SCHEMA_EXPORT/TABLE/INDEX/STATISTICS/INDEX_STATISTICS
Processing object type SCHEMA_EXPORT/TABLE/STATISTICS/TABLE_STATISTICS
Processing object type SCHEMA_EXPORT/STATISTICS/MARKER
Job "TOM"."SYS_IMPORT_TABLE_01" successfully completed at Mon Dec 28 08:05:00 2026 elapsed 0 00:00:00
```

C'est Tom, l'administrateur, qui lance l'import : écrire chez quelqu'un d'autre demande des droits que `hotel` n'a pas. Remarquez aussi que nous ne livrons que **deux tables**. Ni les clients, ni leurs cartes bancaires, ni les factures.

```sqlplus
SQL> SELECT table_name FROM dba_tables WHERE owner = 'ECOLE' ORDER BY table_name;

TABLE_NAME
--------------------------------------------------------------------------------
CHAMBRES
SEJOURS

SQL> SELECT COUNT(*) FROM ecole.sejours;

  COUNT(*)
----------
     60000
```

Il existe un cousin, `remap_tablespace=hotel_data:users`, pour le cas où l'autre base n'a pas les mêmes tablespaces.

### Le carton est transparent

Dernière démonstration. `strings` affiche les morceaux de texte lisibles d'un fichier binaire. Aucun mot de passe Oracle, aucun compte dans la base, juste le fichier :

```console
oracle@srv-ora:~$ strings /u01/app/oracle/exports/hotel.dmp | grep -c 'Anne Dupin'
1
```

Anne Dupin est dedans, en clair. Son adresse et sa carte bancaire aussi.

::: error
Un dump contient **toutes vos données, sans aucune protection**. Les comptes, les rôles et les droits que vous réglez avec soin dans la base n'existent plus une fois le fichier copié sur une clé USB. Dossier fermé (`700`), transfert chiffré, suppression dès que possible. Data Pump sait chiffrer ses fichiers (`encryption_password`), mais cela demande l'option payante *Advanced Security*.
:::

Joignons le geste à la parole. L'école est livrée, le carton n'a plus de raison d'être :

```console
oracle@srv-ora:~$ rm /u01/app/oracle/exports/hotel.dmp /u01/app/oracle/exports/hotel.sql
oracle@srv-ora:~$ ls /u01/app/oracle/exports
ecole_imp.log  hotel_exp.log  hotel_imp.log
```

Les journaux restent : ils racontent ce qui est parti, sans rien révéler des clients.

### À vous de jouer

Le comptable veut les clients et les réservations à venir, celles dont l'arrivée est prévue à partir du 28 décembre 2026. Produisez un fichier `semaine.dmp` qui ne contient que cela. Deux indices : le paramètre `query` accepte une clause `WHERE`, et une commande longue se range très bien dans un **fichier de paramètres** (`parfile`).

#### Correction

```console
oracle@srv-ora:~$ cat > /home/oracle/semaine.par <<'FIN'
directory=hotel_exports
dumpfile=semaine.dmp
logfile=semaine.log
tables=clients,reservations
query=reservations:"WHERE arrivee >= DATE '2026-12-28'"
FIN
oracle@srv-ora:~$ expdp hotel/hotel parfile=/home/oracle/semaine.par
Export: Release 19.0.0.0.0 - Production on Mon Dec 28 08:05:00 2026
Version 19.3.0.0.0

Connected to: Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Starting "HOTEL"."SYS_EXPORT_TABLE_01":  hotel/******** parfile=/home/oracle/semaine.par
Processing object type TABLE_EXPORT/TABLE/TABLE_DATA
Processing object type TABLE_EXPORT/TABLE/INDEX/STATISTICS/INDEX_STATISTICS
Processing object type TABLE_EXPORT/TABLE/STATISTICS/TABLE_STATISTICS
Processing object type TABLE_EXPORT/TABLE/STATISTICS/MARKER
Processing object type TABLE_EXPORT/TABLE/TABLE
Processing object type TABLE_EXPORT/TABLE/INDEX/INDEX
Processing object type TABLE_EXPORT/TABLE/CONSTRAINT/CONSTRAINT
Processing object type TABLE_EXPORT/TABLE/CONSTRAINT/REF_CONSTRAINT
. . exported "HOTEL"."CLIENTS"                           6.654 KB       6 rows
. . exported "HOTEL"."RESERVATIONS"                      6.835 KB       5 rows
Master table "HOTEL"."SYS_EXPORT_TABLE_01" successfully loaded/unloaded
******************************************************************************
Dump file set for HOTEL.SYS_EXPORT_TABLE_01 is:
  /u01/app/oracle/exports/semaine.dmp
Job "HOTEL"."SYS_EXPORT_TABLE_01" successfully completed at Mon Dec 28 08:05:00 2026 elapsed 0 00:00:00
```

Un paramètre par ligne, et plus de guillemets à protéger du shell. Le fichier se garde, se relit et se rejoue le mois prochain. Un planificateur vous vient à l'esprit ? Relisez le chapitre 15 : un job de type `EXECUTABLE` ferait très bien l'affaire.

### En résumé

- `expdp` emballe, `impdp` déballe. Les fichiers sont écrits **sur le serveur**, dans un `DIRECTORY`.
- Sans précision, on emporte tout son schéma. `tables=` et `query=` choisissent, `remap_schema=` change le propriétaire.
- `table_exists_action` décide de ce qui arrive aux tables déjà présentes.
- Un export n'est pas une sauvegarde : il s'arrête à l'heure de l'export.
- Un dump est lisible par quiconque met la main dessus.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| les dossiers connus de la base | `DBA_DIRECTORIES` |
| le résultat d'un export | son fichier `.log`, dernière ligne |
| le contenu d'un dump | `impdp … sqlfile=` |
| un travail en cours | `DBA_DATAPUMP_JOBS` |
| toutes les options | `expdp help=yes` |
