# RMAN sur Oracle : From Zero to Hero
## Un concept, un exercice : sauvegarder, restaurer et auditer la base *Lumière Boutique* pas à pas

---

Le site e-commerce *Lumière Boutique* (`www.lumiere-boutique.com`) encaisse des commandes toute la journée via ses frontaux `WEB-1`, `WEB-2` et son serveur applicatif `APP-1`. Toutes les fiches clients, commandes et paiements par carte sont enregistrés dans une seule base Oracle : **`ORA-PRD`**, isolée dans la zone bases de données du siège (`10.10.30.10`).

Un mardi à 14h07, trois scénarios sont possibles :
1. Le disque contenant les commandes grille brutalement.
2. Un opérateur lance un `DELETE FROM shop.payments;` sans `WHERE` et valide (`COMMIT`).
3. Tout le siège (`10.10.0.0/16`) devient inaccessible, et il faut repartir sur le site de reprise (**`ORA-STB`**, en `10.20.30.10`).

Et le lendemain, un auditeur vous demande : *« Prouvez-moi que vous pouvez restaurer à la seconde près, que personne ne peut effacer vos sauvegardes en cas de rançongiciel, et que vos sauvegardes du site de reprise fonctionnent vraiment. »*

Copier les fichiers avec `cp` sur le serveur de sauvegarde `BKP-HQ` ne marche pas : sur une base vivante, `cp` fabrique des sauvegardes **corrompues**. Pour cela, Oracle fournit **RMAN** (*Recovery Manager*).

## Comment ce tuto fonctionne

**Aucune notion n'est donnée avant d'être utilisée.** Chaque étape suit toujours le même rythme :

```
1. Un PROBLÈME qu'on vient de rencontrer dans le lab Lumière Boutique
2. Le CONCEPT minimal qui le résout (et rien d'autre)
3. Un EXERCICE : on configure, on observe, on prouve
4. Ce qu'il faut RETENIR (avec le regard de l'auditeur)
```

Le vocabulaire Oracle (*SCN, Backup Set, Archivelog, Force Logging, FRA, Incarnation...*) arrive donc au compte-gouttes, uniquement quand vous en avez besoin.

> ⚠️ **À propos des commandes.** Elles correspondent à Oracle Database (19c / 21c / 23ai) et s'appuient sur la topologie exacte du lab **Lumière Boutique**. Les sorties d'écran sont des **exemples de format** : vos dates, numéros de fichiers, tailles et `DBID` varieront. Rejouez toutes les manipulations dans votre lab : les commandes de preuve et le script `/home/oracle/scripts/health.sql` servent précisément à cela. **N'exécutez jamais les exercices destructeurs (étapes 7, 8, 9, 12) sur une base de production.**

---

## Plan

```
Étape 0   Le lab : la topologie Lumière Boutique et l'état de départ
Étape 1   Copier avec « cp », ça corrompt la base      (fichiers Oracle, SCN)
Étape 2   Première sauvegarde RMAN : à froid             (Backup Set, Backup Piece, MOUNT)
Étape 3   Sauvegarder sans couper la boutique : à chaud  (ARCHIVELOG, FORCE LOGGING)
Étape 4   Sauvegarder la carte d'identité de la base     (Control File, SPFILE, Autobackup, DBID)
Étape 5   Ne copier que ce qui a changé                  (incrémentales Level 0 / Level 1, BCT)
Étape 6   Gérer le disque et la rétention                (FRA, rétention, OBSOLETE vs EXPIRED)
Étape 7   Panne n°1 : « shop_data01.dbf » disparaît      (RESTORE vs RECOVER, zéro perte)
Étape 8   Le cauchemar : effacer les paiements à 14h07   (PITR, UNTIL TIME, RESETLOGS, incarnation)
Étape 9   Sinistre au siège : repartir sur ORA-STB (DR)  (bare-metal recovery depuis le DBID)
Étape 10  Sécuriser et tester les sauvegardes            (chiffrement, validation, faille NFS)
Étape 11  Journaliser et superviser avec LOG-HQ          (logs, V$RMAN_BACKUP_JOB_DETAILS, audit)
Étape 12  Dépanner : 5 pannes à diagnostiquer
Étape 13  Pour aller plus loin (sans lab) et check-list complète d'audit
Aide-mémoire, glossaire
```

---

## Étape 0 : Le lab — la topologie Lumière Boutique et l'état de départ

Voici la partie du réseau *Lumière Boutique* qui nous concerne pour la sauvegarde et la reprise :

```
      [ SITE SIÈGE (HQ) ]                                      [ SITE DE REPRISE (DR) ]
  LAN Serveurs 10.10.10.0/24                               LAN Serveurs 10.20.10.0/24
  ├── DC1    10.10.10.10 (AD / DNS)                        ├── DC2    10.20.10.10
  └── LOG-HQ 10.10.10.40 (Syslog :514)                     └── ...
           │                                                        │
         R-HQ  ◄──► FGT-HQ ══════ Tunnel IPsec "to-dr" ══════ FGT-DR ◄──► R-DR
           │        (DMZ 172.16.10.0/24: WEB-1/2, APP-1)            │
  Zone Bases 10.10.30.0/24                                 Zone Bases 10.20.30.0/24
  ├── ORA-PRD 10.10.30.10  (Base ORCL)                     ├── ORA-STB 10.20.30.10 (Reprise)
  │     └── monte /backup via NFS                          │     └── monte /backup via NFS
  └── BKP-HQ  10.10.30.20  (Serveur NFS)                   └── BKP-DR  10.20.30.20 (Serveur NFS)
        └── /srv/backup/rman                                     └── /srv/backup/rman
```

### Ce qui existe déjà sur `ORA-PRD` (`10.10.30.10`)

```
Instance / Base :  ORACLE_SID = ORCL
Stockage local  :  /u01/app/oracle/oradata/ORCL/
                     ├── shop_data01.dbf   (200M, tablespace SHOP_DATA)
                     └── shop_idx01.dbf    (100M, tablespace SHOP_IDX)
Stockage backup :  /backup  ──► monté en NFS depuis 10.10.30.20:/srv/backup/rman (BKP-HQ)
Scripts prêts   :  /home/oracle/scripts/
                     ├── 01_schema.sql     (tablespace SHOP_DATA, SHOP_IDX, utilisateur SHOP)
                     ├── 02_seed.sql       (6 clients, 6 produits, 12 commandes, 6 paiements)
                     ├── 03_archivelog.sql (bascule en ARCHIVELOG + FORCE LOGGING)
                     └── health.sql        (bilan de santé rapide)
Journaux        :  /home/oracle/logs/      (et rsyslog transfère vers LOG-HQ 10.10.10.40)
```

Notez aussi un détail crucial sur **`BKP-HQ` (`10.10.30.20`)** dans `/etc/exports` :
```
/srv/backup/rman 10.10.30.0/24(rw,sync,no_root_squash) 10.20.30.0/24(ro,sync,no_root_squash)
```
Le réseau du siège (`ORA-PRD`) écrit dessus (`rw`), et le réseau du DR (`ORA-STB`) peut le lire (`ro`). Nous verrons à l'étape 10 et 13 pourquoi cette ligne intéressera beaucoup l'auditeur !

### 🧪 Exercice 0 — vérifier l'état de départ

Connectez-vous sur **`ORA-PRD`** (`10.10.30.10`) en tant qu'utilisateur `oracle` (ou `su - oracle`), puis vérifiez les variables et le montage NFS :

```bash
export ORACLE_SID=ORCL
export NLS_DATE_FORMAT='YYYY-MM-DD HH24:MI:SS'   # Indispensable pour lire/taper les heures sans erreur

# 1. Vérifier que /backup pointe bien sur le serveur BKP-HQ (10.10.30.20)
df -h /backup
# 10.10.30.20:/srv/backup/rman   ...   /backup

# 2. Vérifier l'état de la base avec le script déjà présent sur le serveur
sqlplus / as sysdba @/home/oracle/scripts/health.sql
```

*(Si `shop.orders` n'est pas encore créé dans votre instance, exécutez d'abord `@/home/oracle/scripts/01_schema.sql` puis `@/home/oracle/scripts/02_seed.sql`.)*

Sortie attendue de `health.sql` :
```
NAME      LOG_MODE     FORCE_LOG OPEN_MODE
--------- ------------ --------- ----------
ORCL      NOARCHIVELOG NO        READ WRITE      ← Attention : NOARCHIVELOG et FORCE_LOG = NO !

TABLESPACE_NAME                STATUS
------------------------------ ---------
SHOP_DATA                      ONLINE
SHOP_IDX                       ONLINE
SYSTEM                         ONLINE
SYSAUX                         ONLINE
UNDOTBS1                       ONLINE
...

 COMMANDES
----------
        12

STATUS          NB    MONTANT
------------ ----- ----------
NEW              6      337.9
PAID             3      127.2
SHIPPED          3        343
```

Nous avons 12 commandes (n° `1001` à `1012`) et 6 paiements (`5002` à `5011`). Le bilan montre déjà deux faiblesses critiques : `NOARCHIVELOG` et `FORCE_LOGGING = NO`. Avant de les corriger, voyons pourquoi une simple copie Linux échoue.

---

## Étape 1 : Copier avec `cp`, ça corrompt la base

### Le problème

Le fichier des clients et des commandes est là : `/u01/app/oracle/oradata/ORCL/shop_data01.dbf`, et `/backup` est juste à côté (sur `BKP-HQ`). Pourquoi ne pas mettre une tâche `cron` qui lance `cp /u01/app/oracle/oradata/ORCL/*.dbf /backup/` à minuit ?

### Le concept : les 4 fichiers d'Oracle, le SCN et les blocs fracturés

Une base Oracle repose sur **quatre types de fichiers** qui doivent tous être d'accord sur la même « seconde logique » :

```
1. Datafiles (.dbf)     Les armoires de données : shop_data01.dbf (tables), shop_idx01.dbf (index),
                        system01.dbf (dictionnaire interne)...
2. Redo Logs (.log)     Le brouillon immédiat : toute commande passée sur la boutique y est
                        notée AVANT d'être rangée dans les Datafiles.
3. Control File (.ctl)  La carte d'identité et l'index : liste tous les fichiers, leur état,
                        et l'historique RMAN.
4. SPFILE (spfile.ora)  Les réglages mémoire et chemins de démarrage de l'instance ORCL.
```

Pour synchroniser tout le monde, Oracle utilise un compteur croissant appelé le **SCN** (*System Change Number*). Chaque validation (`COMMIT`) d'une commande sur `APP-1` incrémente le SCN : `51001`, `51002`, `51003`... Chaque fichier porte son SCN dans son en-tête.

Voici ce qui arrive si vous lancez `cp` pendant que des clients commandent des lampes sur `WEB-1` :

```
14:00:00  cp copie shop_data01.dbf    (copié au SCN 51000)
14:00:04  Un client paie la commande  (la base passe au SCN 51040 : modifie shop_data + shop_idx)
14:00:08  cp copie shop_idx01.dbf     (copié au SCN 51040)
14:00:10  cp copie control01.ctl      (copié au SCN 51045)
```

Vous venez de fabriquer un monstre incohérent : l'index `shop_idx01.dbf` connaît une commande qui n'existe pas encore dans `shop_data01.dbf` !
Pire encore : Oracle écrit par blocs de **8 Ko**, tandis que `cp` lit le disque par morceaux de **4 Ko**. Si `cp` lit la *première moitié* d'un bloc juste avant qu'Oracle n'écrive la *seconde moitié*, le bloc copié est coupé en deux époques différentes : c'est un **bloc fracturé (*split block*)**, irrécupérable.

### 🧪 Exercice 1 — prouver que l'horloge interne (SCN) bouge à chaque commande

**Manipulation.** Sur `ORA-PRD`, regardons le SCN avancer pendant une transaction sur `shop.orders` :

```sql
sqlplus / as sysdba

-- Lire le SCN actuel et la taille des blocs Oracle
SELECT current_scn FROM v$database;
-- Ex : 1948201

SHOW PARAMETER db_block_size;
-- db_block_size   integer   8192      ← 8 Ko par bloc Oracle (vs 4 Ko côté OS)

-- Simuler une nouvelle commande en cours (l'utilisateur SHOP)
UPDATE shop.products SET stock = stock - 1 WHERE product_id = 1;
COMMIT;

-- Relire le SCN
SELECT current_scn FROM v$database;
-- Ex : 1948205                        ← Le SCN a avancé !
```
*(Remettez le stock à 120 si vous voulez garder le jeu de données d'origine : `UPDATE shop.products SET stock = 120 WHERE product_id = 1; COMMIT;`)*

**Preuve côté audit :** Si vous lancez `cp` sur un fichier de 200 Mo (`shop_data01.dbf`) suivi de `shop_idx01.dbf` (100 Mo) pendant que `current_scn` avance toutes les secondes, il est mathématiquement impossible que les fichiers copiés appartiennent au même instant.

**Ce qu'il faut retenir.** Copier avec `cp` ou `tar` une base Oracle ouverte produit des sauvegardes **incohérentes et corrompues** (désynchronisation des SCN + *split blocks*). On ne sauvegarde une base Oracle qu'à froid (complètement arrêtée) ou via **RMAN**, qui sait lire les blocs de 8 Ko proprement et gérer le décalage temporel.

---

## Étape 2 : Première sauvegarde RMAN — à froid

### Le problème

Nous voulons réaliser notre première sauvegarde RMAN vers `BKP-HQ` (`/backup/`). Actuellement, `health.sql` nous a montré que `ORCL` est en mode `NOARCHIVELOG`. Que se passe-t-il si on essaie de sauvegarder tout de suite ?

### Le concept : les 3 états d'Oracle, Backup Set et Backup Piece

Pour démarrer ou sauvegarder, Oracle passe par trois étages :

```
  NOMOUNT   Oracle démarre la mémoire et lit le SPFILE (ne connaît pas encore les fichiers).
     │
     ▼
  MOUNT     Oracle lit le Control File (connaît tous les fichiers et les SCN, mais aucun client
     │      ne peut s'y connecter : les Datafiles sont fermés et figés).
     ▼
  OPEN      Oracle ouvre tous les Datafiles : la boutique Lumière est ouverte aux achats.
```

En mode **`NOARCHIVELOG`**, Oracle n'archive pas ses anciens journaux. Il est donc **strictement interdit** de sauvegarder tant que la base est `OPEN` : il faut descendre à l'étage `MOUNT` pour faire une **sauvegarde à froid (*cold backup*)**.

Lorsqu'il sauvegarde, RMAN fabrique :
- Un **Backup Set** : le « colis » logique. RMAN inspecte les fichiers et **ignore les blocs vides** (si `shop_data01.dbf` fait 200 Mo sur disque mais ne contient que 1 Mo de commandes, RMAN ne copie que 1 Mo !).
- Des **Backup Pieces** : les vrais fichiers créés dans `/backup/` (donc stockés physiquement sur `BKP-HQ` dans `/srv/backup/rman/`).

### 🧪 Exercice 2a — constater le garde-fou de RMAN

Lançons RMAN sur `ORA-PRD` :

```bash
rman target /
```
*(Mot à mot : `rman` démarre l'outil ; `target /` le connecte en administrateur à la base locale désignée par `ORACLE_SID=ORCL`.)*

Essayons de sauvegarder pendant que la base est ouverte (`OPEN`) :
```
RMAN> BACKUP DATABASE FORMAT '/backup/test_%U';
```
Résultat immédiat :
```
RMAN-00571: ===========================================================
RMAN-00569: =============== ERROR MESSAGE STACK FOLLOWS ===============
RMAN-00571: ===========================================================
RMAN-03002: failure of backup command at ...
ORA-19602: cannot backup or copy active file in NOARCHIVELOG mode
```
RMAN refuse de fabriquer une sauvegarde incohérente.

### 🧪 Exercice 2b — faire une sauvegarde à froid sur `BKP-HQ`

Toujours dans RMAN, on ferme proprement la base, on la passe en `MOUNT`, on sauvegarde vers `/backup/` (le montage NFS de `BKP-HQ`), puis on rouvre :

```
RMAN> SHUTDOWN IMMEDIATE;
RMAN> STARTUP MOUNT;
RMAN> BACKUP DATABASE FORMAT '/backup/cold_%U';
RMAN> ALTER DATABASE OPEN;
```

Lecture mot à mot :
```
BACKUP DATABASE   FORMAT '/backup/cold_%U'
       │                   │            │
       │                   │            └ %U : génère un nom de fichier unique garanti
       │                   └ /backup (montage NFS vers BKP-HQ 10.10.30.20:/srv/backup/rman)
       └ sauvegarde tous les Datafiles (+ Control File et SPFILE si inclus)
```

**Preuve 1 : vérifier dans l'inventaire RMAN.**
```
RMAN> LIST BACKUP SUMMARY;

List of Backups
===============
Key     TY LV S Device Type Completion Time     #Pieces #Copies Compressed Tag
------- -- -- - ----------- ------------------- ------- ------- ---------- ---
1       B  F  A DISK        2026-12-01 10:05:12 1       1       NO         TAG20261201T100450
```
- `TY = B` : *Backup Set*.
- `LV = F` : *Full* (complète, mais pas encore utilisable comme base incrémentale — on verra pourquoi à l'étape 5).
- `S = A` : *Available* (disponible et valide).

**Preuve 2 : vérifier de l'autre côté, sur `BKP-HQ` (`10.10.30.20`).**
```bash
# Sur BKP-HQ
ls -lh /srv/backup/rman/
# -rw-r----- 1 oracle oinstall 980M ... cold_0132abc1_1_1
```
Les fichiers sont bien stockés hors du serveur `ORA-PRD`, sur `BKP-HQ` !

**Ce qu'il faut retenir.** RMAN empêche les sauvegardes incohérentes en `NOARCHIVELOG`. **Limite majeure :** pour sauvegarder, on a dû couper la boutique (`SHUTDOWN IMMEDIATE`) et refuser les paiements des clients pendant toute la durée de la copie. Pour un site e-commerce 24h/24, c'est inacceptable : c'est le problème de l'étape 3.

---

## Étape 3 : Sauvegarder sans couper la boutique — `ARCHIVELOG` et `FORCE LOGGING`

### Le problème

`WEB-1`, `WEB-2` et `APP-1` doivent vendre 24h/24. Impossible d'arrêter `ORA-PRD` la nuit. De plus, à l'étape 0, `health.sql` nous a signalé `FORCE_LOGGING = NO` : un développeur pressé pourrait créer une table avec l'option `NOLOGGING`, ce qui empêcherait toute restauration de ses données !

### Les concepts : `ARCHIVELOG` et `FORCE LOGGING`

Lorsque `APP-1` valide une commande, Oracle l'écrit dans ses **Redo Logs** (un petit carnet circulaire de quelques fichiers, par exemple 3 groupes : `Log 1`, `Log 2`, `Log 3`).

```
Mode NOARCHIVELOG (actuel) :
  Log 1 plein ──► écrit dans Log 2 ──► écrit dans Log 3 ──► ÉCRASE Log 1 (histoire perdue !)

Mode ARCHIVELOG :
  Log 1 plein ──► copié dans un Archive Log numéroté ──► écrit dans Log 2 ...
```

En mode **`ARCHIVELOG`**, Oracle recopie chaque Redo Log plein dans un fichier d'**Archive Log** avant de le réutiliser. Ainsi, Oracle conserve l'historique exact de *chaque seconde* de travail.

Grâce à cet historique, RMAN peut sauvegarder **à chaud** (`OPEN`) :
1. RMAN note le SCN du début de la sauvegarde.
2. Il copie les Datafiles pendant que les clients continuent d'acheter.
3. Il sauvegarde aussi les **Archive Logs** générés *pendant* la copie.
Lors d'une future restauration, Oracle utilisera les Archive Logs pour recoller tous les blocs à une date cohérente.

Quant à **`ALTER DATABASE FORCE LOGGING`**, il oblige Oracle à tout écrire dans les Redo Logs, même si un script applicatif demande `NOLOGGING`. **C'est un prérequis systématique en audit et pour tout site de reprise (`ORA-STB`).**

### 🧪 Exercice 3 — activer `ARCHIVELOG` + `FORCE LOGGING` et sauvegarder à chaud

Regardez d'abord le script `/home/oracle/scripts/03_archivelog.sql` déjà présent sur `ORA-PRD` :
```sql
SHUTDOWN IMMEDIATE
STARTUP MOUNT
ALTER DATABASE ARCHIVELOG;
ALTER DATABASE FORCE LOGGING;
ALTER DATABASE OPEN;
ARCHIVE LOG LIST
EXIT
```

**Manipulation 1 : exécuter la bascule (un seul redémarrage, définitif).**

Définissons d'abord un répertoire dédié pour stocker les Archive Logs locaux avant qu'ils ne soient sauvegardés sur `BKP-HQ` (ou utilisons la FRA à l'étape 6) :

```bash
mkdir -p /u01/app/oracle/archivelog/ORCL

sqlplus / as sysdba <<EOF
ALTER SYSTEM SET log_archive_dest_1='LOCATION=/u01/app/oracle/archivelog/ORCL' SCOPE=SPFILE;
@/home/oracle/scripts/03_archivelog.sql
EOF
```

**Preuve 1 : vérifier avec `health.sql`.**
```bash
sqlplus / as sysdba @/home/oracle/scripts/health.sql
```
```
NAME      LOG_MODE     FORCE_LOG OPEN_MODE
--------- ------------ --------- ----------
ORCL      ARCHIVELOG   YES       READ WRITE     ← Les deux indicateurs critiques sont au vert !
```

**Manipulation 2 : sauvegarder la boutique OUVERTE pendant qu'une commande arrive.**

Créons la commande `1013` pour Awa Ndiaye pendant que la base est ouverte :
```sql
sqlplus shop/"Shop#2026"@localhost:1521/ORCL <<EOF
INSERT INTO orders VALUES (1013, 1, SYSDATE, 'NEW', 89.00);
INSERT INTO order_items VALUES (1013, 1, 2, 1, 89.00);
COMMIT;
EOF
```

Puis lançons une sauvegarde **à chaud** avec RMAN :
```bash
rman target /
```
```
RMAN> BACKUP DATABASE PLUS ARCHIVELOG FORMAT '/backup/hot_%U';
```

Ce que `PLUS ARCHIVELOG` fait automatiquement dans les coulisses :
1. Clôture et archive le Redo Log actuel.
2. Sauvegarde tous les Archive Logs existants vers `/backup/`.
3. Sauvegarde tous les Datafiles (à chaud, sans couper `APP-1`).
4. Clôture et archive le Redo Log généré pendant la sauvegarde.
5. Sauvegarde ce dernier Archive Log pour que la sauvegarde soit 100 % autosuffisante.

**Preuve 2 : vérifier sur `ORA-PRD` et sur `BKP-HQ`.**
```bash
ls -lh /u01/app/oracle/archivelog/ORCL/
# Des fichiers .arc / .dbf numérotés sont apparus

# Sur BKP-HQ (10.10.30.20)
ls -lh /srv/backup/rman/hot_*
```

**Ce qu'il faut retenir.** Le couple **`ARCHIVELOG` + `FORCE LOGGING`** est la fondation obligatoire d'une base de production : il permet la sauvegarde à chaud sans coupure et garantit qu'aucune donnée n'échappe aux journaux. **Nouveau risque à surveiller :** si `/u01/app/oracle/archivelog/ORCL/` se remplit à 100 %, la base s'arrête net. On apprendra à purger proprement ces Archive Logs à l'étape 6.

---

## Étape 4 : Sauvegarder la carte d'identité — Control File, SPFILE et DBID

### Le problème

Par défaut, RMAN écrit l'inventaire de toutes vos sauvegardes (`hot_...` sur `BKP-HQ`) **dans le Control File** de `ORA-PRD`. Si le disque `/u01` de `ORA-PRD` grille complètement et emporte le Control File et le SPFILE, RMAN aura beau avoir les fichiers sur `BKP-HQ`, il aura oublié comment les assembler !

### Le concept : `CONTROLFILE AUTOBACKUP` et le `DBID`

En activant **`CONFIGURE CONTROLFILE AUTOBACKUP ON`**, RMAN sauvegarde **automatiquement** le Control File et le SPFILE dans un petit fichier séparé à la fin de *chaque* sauvegarde (et dès que vous ajoutez un tablespace).

Le nom généré contient le **DBID** (*Database Identifier*, le numéro de série unique à 10 chiffres de `ORCL`), la date et un compteur : `c-<DBID>-YYYYMMDD-NN`.

> 💡 **Règle d'audit n°1 :** Le `DBID` de chaque base critique doit être documenté **en dehors du serveur** (dans le dossier d'exploitation / PRA). En cas de perte totale, c'est la seule clé qui permet de retrouver ses sauvegardes.

### 🧪 Exercice 4 — inspecter `SHOW ALL`, activer l'Autobackup et relever le `DBID`

**Manipulation 1 : lire toute la configuration persistante de RMAN.**

```bash
rman target /
```
```
RMAN> SHOW ALL;
```
Vous obtenez la liste de tous les réglages actuels de RMAN (c'est une des premières commandes qu'un auditeur vous demandera d'exporter). Repérez :
```
CONFIGURE CONTROLFILE AUTOBACKUP OFF; # default
```

**Manipulation 2 : activer l'Autobackup vers `/backup/` (`BKP-HQ`).**

```
RMAN> CONFIGURE CONTROLFILE AUTOBACKUP ON;
RMAN> CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '/backup/cf_%F';
```

Déclenchons une petite sauvegarde du SPFILE pour vérifier l'Autobackup en action :
```
RMAN> BACKUP SPFILE FORMAT '/backup/sp_%U';
```

Observez les dernières lignes affichées par RMAN :
```
Starting Control File and SPFILE Autobackup at 2026-12-01 10:25:04
piece handle=/backup/cf_c-2910485712-20261201-00 comment=NONE
Finished Control File and SPFILE Autobackup at 2026-12-01 10:25:05
```

**Preuve 1 : relever et vérifier le `DBID`.**

Le nom du fichier indique `2910485712`. Vérifions côté SQL :
```sql
sqlplus -s / as sysdba <<< "SELECT dbid, name FROM v\$database;"
--       DBID NAME
-- ---------- ---------
-- 2910485712 ORCL
```

**Preuve 2 : le fichier est bien arrivé sur `BKP-HQ` (`10.10.30.20`).**
```bash
ls -lh /srv/backup/rman/cf_*
# -rw-r----- 1 oracle oinstall 18M ... cf_c-2910485712-20261201-00
```

**Ce qu'il faut retenir.** Sans `CONTROLFILE AUTOBACKUP ON` et sans `DBID` noté à l'extérieur, une perte totale de `ORA-PRD` devient un cauchemar. Vérifiez toujours ces deux éléments lors d'un audit.

---

## Étape 5 : Ne copier que ce qui a changé — incrémentales et BCT

### Le problème

Aujourd'hui `shop_data01.dbf` fait 200 Mo et `shop_idx01.dbf` fait 100 Mo. Dans deux ans, ils pèseront 800 Go. Envoyer 800 Go chaque nuit à travers le réseau vers `BKP-HQ` (`10.10.30.20`) va saturer l'interface réseau et le disque de `BKP-HQ`. Comment ne sauvegarder que les **blocs modifiés depuis la dernière sauvegarde** ?

### Les concepts : Level 0, Level 1 (Différentielle vs Cumulative) et BCT

RMAN gère des sauvegardes incrémentales au niveau du **bloc** (8 Ko) :

```
Dimanche : INCREMENTAL LEVEL 0   Copie 100 % des blocs utilisés. C'est la FONDATION.
                                 (Piège : « BACKUP DATABASE » sans « INCREMENTAL LEVEL 0 »
                                  NE PEUT PAS servir de base à une Level 1 !)

Lundi    : INCREMENTAL LEVEL 1   Ne copie que les blocs modifiés depuis dimanche (L0).
Mardi    : INCREMENTAL LEVEL 1   Ne copie que les blocs modifiés depuis LUNDI (Différentielle, par défaut).
Mercredi : LEVEL 1 CUMULATIVE    Copie tout ce qui a changé depuis DIMANCHE (L0).
```

```
Différentielle (défaut) :  [L0] ◄── [L1 lun] ◄── [L1 mar] ◄── [L1 mer]
  + Sauvegardes quotidiennes minuscules et rapides.
  - Restauration mercredi = L0 + lun + mar + mer + Archive Logs.

Cumulative :               [L0] ◄── [L1 lun]
                           [L0] ◄─────────────── [L1C mar]
                           [L0] ◄──────────────────────────── [L1C mer]
  + Restauration mercredi = L0 + mer uniquement (plus rapide, RTO meilleur).
  - Sauvegardes quotidiennes de plus en plus grosses.
```

*(En option Enterprise Edition : le **Block Change Tracking (BCT)** crée un petit fichier où Oracle note en temps réel quels blocs ont changé, afin que RMAN n'ait même pas à relire les 800 Go pour chercher les modifications.)*

### 🧪 Exercice 5 — comparer une Level 0 et une Level 1 sur `BKP-HQ`

**Manipulation.**

1. Créer la fondation **Level 0** (avec compression pour gagner encore plus d'espace sur `BKP-HQ`) :
```bash
rman target /
```
```
RMAN> BACKUP INCREMENTAL LEVEL 0 AS COMPRESSED BACKUPSET DATABASE PLUS ARCHIVELOG FORMAT '/backup/L0_%U';
```

2. Simuler l'activité de la journée (Awa paie sa commande `1013`) :
```sql
sqlplus shop/"Shop#2026"@localhost:1521/ORCL <<EOF
UPDATE orders SET status = 'PAID' WHERE order_id = 1013;
INSERT INTO payments VALUES (5012, 1013, 89.00, 'CARD', SYSDATE);
COMMIT;
EOF
```

3. Lancer une incrémentale **Level 1** :
```
RMAN> BACKUP INCREMENTAL LEVEL 1 AS COMPRESSED BACKUPSET DATABASE PLUS ARCHIVELOG FORMAT '/backup/L1_%U';
```

**Preuve : comparer les tailles sur `BKP-HQ` et dans RMAN.**

```bash
# Sur BKP-HQ (10.10.30.20)
ls -lh /srv/backup/rman/L0_* /srv/backup/rman/L1_*
# L0_... : ~320M (toute la base compressée)
# L1_... : ~1.8M (uniquement les blocs modifiés par le paiement 5012 + archivelogs !)
```

```
RMAN> LIST BACKUP SUMMARY;
-- Observez la colonne LV : « 0 » pour la base, « 1 » pour l'incrémentale, et Compressed = YES.
```

*(Optionnel si vous êtes sur Oracle Enterprise Edition — active le Block Change Tracking :)*
```sql
ALTER DATABASE ENABLE BLOCK CHANGE TRACKING USING FILE '/u01/app/oracle/oradata/ORCL/bct.chg';
SELECT status, filename FROM v$block_change_tracking;
```

**Ce qu'il faut retenir.** En entreprise, on combine **Level 0** hebdomadaire et **Level 1** quotidienne (ou cumulative). Un auditeur vérifie toujours que la fréquence des Level 0 et Level 1 est cohérente avec le **RTO** (temps maximum de restauration) accepté par l'entreprise.

---

## Étape 6 : Gérer le disque et la rétention — `OBSOLETE` vs `EXPIRED`

### Le problème

Regardez `/srv/backup/rman/` sur `BKP-HQ` et `/u01/app/oracle/archivelog/ORCL/` sur `ORA-PRD` : les sauvegardes et les journaux archivés s'empilent. Si vous effacez les vieux fichiers avec `rm` sur Linux, vous risquez de casser la chaîne d'une `Level 0` dont dépend une `Level 1`, **et** RMAN continuera de croire que les fichiers existent !

### Les concepts : Rétention, FRA, `OBSOLETE` vs `EXPIRED`, `CROSSCHECK`

**1. Politique de rétention (`RETENTION POLICY`).** Vous indiquez à RMAN combien de temps il doit être capable de revenir en arrière :
- `RECOVERY WINDOW OF 7 DAYS` : *« Garde tout le nécessaire (L0 + L1 + Archive Logs) pour restaurer la base à n'importe quelle seconde des 7 derniers jours. »* (Standard d'audit).
- `REDUNDANCY 2` : *« Garde au moins 2 sauvegardes complètes valides pour chaque fichier. »*

**2. La FRA (*Fast Recovery Area*).** C'est une zone gérée automatiquement par Oracle avec un plafond de taille (`db_recovery_file_dest_size`). Si la FRA approche de sa limite, Oracle sait purger tout seul les vieux Archive Logs déjà sauvegardés. *(On peut mettre la FRA sur disque local rapide pour les Archive Logs/Flashback, et envoyer les Backup Sets vers `/backup` sur `BKP-HQ`, ou pointer la FRA vers le stockage de sauvegarde).*

**3. La différence vitale entre `OBSOLETE` et `EXPIRED` :**
- **`OBSOLETE`** : *« Selon ma règle des 7 jours, cette vieille sauvegarde n'est plus utile. »* → Normal. On la supprime proprement avec `DELETE OBSOLETE;`.
- **`EXPIRED`** : *« Mon Control File me dit que cette sauvegarde est sur `BKP-HQ`, mais je viens de vérifier le disque et le fichier a disparu (effacé par `rm` ou panne NAS) ! »* → Anormal. On le détecte avec **`CROSSCHECK`**.

### 🧪 Exercice 6a — configurer la rétention et la FRA locale pour les Archive Logs

**Manipulation 1 : basculer les Archive Logs sous gestion de la FRA (sur `ORA-PRD`).**
> ⚠️ **Piège classique :** Définissez toujours `db_recovery_file_dest_size` **AVANT** `db_recovery_file_dest`, sinon Oracle renvoie `ORA-19802`.

```bash
mkdir -p /u01/app/oracle/fra
```
```sql
sqlplus / as sysdba
ALTER SYSTEM SET db_recovery_file_dest_size = 10G SCOPE=BOTH;
ALTER SYSTEM SET db_recovery_file_dest = '/u01/app/oracle/fra' SCOPE=BOTH;
ALTER SYSTEM SET log_archive_dest_1 = 'LOCATION=USE_DB_RECOVERY_FILE_DEST' SCOPE=BOTH;
EXIT;
```

**Manipulation 2 : définir la fenêtre de rétention à 7 jours et nettoyer les vieilles sauvegardes.**

```bash
rman target /
```
```
RMAN> CONFIGURE RETENTION POLICY TO RECOVERY WINDOW OF 7 DAYS;

-- Pour voir l'effet immédiat sur nos tests d'aujourd'hui, testons temporairement REDUNDANCY 1 :
RMAN> CONFIGURE RETENTION POLICY TO REDUNDANCY 1;
RMAN> REPORT OBSOLETE;
-- RMAN liste les vieilles sauvegardes (cold_..., hot_...) devenues inutiles !

-- Les supprimer proprement (efface sur BKP-HQ ET met à jour le Control File)
RMAN> DELETE NOPROMPT OBSOLETE;

-- Rétablir immédiatement la vraie règle d'audit : 7 jours
RMAN> CONFIGURE RETENTION POLICY TO RECOVERY WINDOW OF 7 DAYS;
```

**Astuce pour ne jamais remplir `/u01/app/oracle/fra` avec les Archive Logs :**
Utilisez `DELETE INPUT` quand vous sauvegardez les Archive Logs vers `BKP-HQ` :
```
RMAN> BACKUP ARCHIVELOG ALL FORMAT '/backup/arch_%U' DELETE INPUT;
```
Cela copie les Archive Logs sur `BKP-HQ`, vérifie que la copie est bonne, puis les supprime du disque local `ORA-PRD` !

### 🧪 Exercice 6b — l'erreur classique : supprimer un fichier à la main sur `BKP-HQ`

Faisons une petite sauvegarde jetable sur `BKP-HQ`, puis simulons un admin qui lance `rm` directement sur `BKP-HQ` :

```
RMAN> BACKUP SPFILE TAG 'JETABLE' FORMAT '/backup/jetable_%U';
```

Sur **`BKP-HQ` (`10.10.30.20`)**, supprimez ce fichier avec `rm` :
```bash
rm -f /srv/backup/rman/jetable_*
```

Revenez dans RMAN sur **`ORA-PRD`** et vérifiez l'état réel du stockage NFS :
```
RMAN> CROSSCHECK BACKUP;
-- ...
-- validation failed for backup piece
-- backup piece handle=/backup/jetable_...   ← marqué EXPIRED !

RMAN> LIST EXPIRED BACKUP;
-- Montre la pièce fantôme disparue du serveur BKP-HQ

-- Nettoyer l'index de RMAN (et non le fichier déjà mort) :
RMAN> DELETE NOPROMPT EXPIRED BACKUP;
```

**Ce qu'il faut retenir.** Ne faites **jamais** `rm` dans `/backup/` ou `/srv/backup/rman/`. Tout ménage passe par RMAN (`DELETE OBSOLETE` ou `BACKUP ARCHIVELOG ALL DELETE INPUT`). En audit, un grand nombre d'entrées `EXPIRED` lors d'un `CROSSCHECK` prouve que des sauvegardes ont disparu silencieusement ou qu'un script Linux supprime des fichiers dans le dos d'Oracle.

---

## Étape 7 : Panne n°1 — `shop_data01.dbf` disparaît (`RESTORE` + `RECOVER`)

### Le problème

Notre dernière sauvegarde est dans `/backup/` (`BKP-HQ`). Entre-temps, un client achète une lampe (commande `1014`, paiement `5013`). Soudain, le fichier `/u01/app/oracle/oradata/ORCL/shop_data01.dbf` (qui contient les clients, produits, commandes et paiements) est supprimé ou corrompu par une panne disque. Comment le réparer **sans perdre la commande `1014`**, et si possible **sans même arrêter les autres tablespaces** ?

### Le concept : `RESTORE` vs `RECOVER`

C'est la différence fondamentale à connaître sur Oracle :

```
1. RESTORE   Copier le fichier « shop_data01.dbf » tel qu'il était au moment de la
             sauvegarde depuis BKP-HQ (/backup) vers /u01/app/oracle/oradata/ORCL/.
             ──► Le fichier est revenu, mais il est dans le PASSÉ.

2. RECOVER   Lire tous les Archive Logs + Redo Logs en cours depuis la sauvegarde,
             et rejouer chaque transaction validée jusqu'à la seconde de la panne.
             ──► Le fichier rattrape le PRÉSENT : ZÉRO PERTE DE DONNÉES (RPO = 0) !
```

### 🧪 Exercice 7 — casser `shop_data01.dbf` et le restaurer avec zéro perte

**Manipulation 1 : prendre une sauvegarde propre, puis ajouter la commande `1014` APRÈS.**

```bash
rman target / <<EOF
BACKUP INCREMENTAL LEVEL 0 AS COMPRESSED BACKUPSET DATABASE PLUS ARCHIVELOG FORMAT '/backup/bkp_s7_%U';
EOF
```

Maintenant, **après** cette sauvegarde, Paul Mbarga passe une nouvelle commande (`1014`) :
```sql
sqlplus shop/"Shop#2026"@localhost:1521/ORCL <<EOF
INSERT INTO orders VALUES (1014, 2, SYSDATE, 'PAID', 49.00);
INSERT INTO order_items VALUES (1014, 1, 6, 1, 49.00);
INSERT INTO payments VALUES (5013, 1014, 49.00, 'CARD', SYSDATE);
COMMIT;
EOF
```
*(La commande `1014` et le paiement `5013` ne sont **dans aucune sauvegarde** sur `BKP-HQ` : ils n'existent que dans les Redo Logs / Archive Logs d'Oracle.)*

**Manipulation 2 : simuler la perte du fichier `shop_data01.dbf`.**

Mettons le tablespace `SHOP_DATA` hors ligne (pour que Linux ferme le fichier sans éteindre toute la base), puis détruisons le fichier physique :
```sql
sqlplus / as sysdba
ALTER TABLESPACE shop_data OFFLINE IMMEDIATE;
EXIT;
```
```bash
rm -f /u01/app/oracle/oradata/ORCL/shop_data01.dbf
```

Essayons de remettre le tablespace en ligne :
```sql
sqlplus / as sysdba
ALTER TABLESPACE shop_data ONLINE;
```
Résultat immédiat :
```
ORA-01157: cannot identify/lock data file 5 - see DBWR trace file
ORA-01110: data file 5: '/u01/app/oracle/oradata/ORCL/shop_data01.dbf'
```
*(Notez le numéro du fichier affiché — ici `5`, vérifiez le vôtre.)*

**Manipulation 3 : réparer avec RMAN.**

```bash
rman target /
```
```
-- Vérifier le numéro du fichier (au besoin)
RMAN> REPORT SCHEMA;

-- Étape 1 : Copier le fichier depuis BKP-HQ
RMAN> RESTORE TABLESPACE shop_data;       -- (ou RESTORE DATAFILE 5;)

-- Étape 2 : Rejouer les Archive Logs + Redo Logs par-dessus
RMAN> RECOVER TABLESPACE shop_data;       -- (ou RECOVER DATAFILE 5;)

-- Étape 3 : Remettre en ligne
RMAN> SQL 'ALTER TABLESPACE shop_data ONLINE';
```

**Preuve : vérifier avec `health.sql` et retrouver la commande `1014`.**

```bash
ls -lh /u01/app/oracle/oradata/ORCL/shop_data01.dbf    # Le fichier physique est de retour !

sqlplus -s shop/"Shop#2026"@localhost:1521/ORCL <<EOF
SELECT order_id, customer_id, status, total FROM orders WHERE order_id >= 1012 ORDER BY order_id;
SELECT * FROM payments WHERE payment_id >= 5011 ORDER BY payment_id;
EOF
```
```
  ORDER_ID CUSTOMER_ID STATUS            TOTAL
---------- ----------- ------------ ----------
      1012           6 SHIPPED             147
      1013           1 PAID                 89
      1014           2 PAID                 49     ← Sauvé à 100 % grâce aux Redo/Archive Logs !

PAYMENT_ID   ORDER_ID     AMOUNT METHOD       PAID_AT
---------- ---------- ---------- ------------ -------------------
      5011       1012        147 CARD         2026-12-01 10:15:00
      5012       1013         89 CARD         2026-12-01 10:35:00
      5013       1014         49 CARD         2026-12-01 14:02:11   ← Présent !
```

**Ce qu'il faut retenir.** `RESTORE` recopie les blocs depuis la sauvegarde ; `RECOVER` rejoue les journaux jusqu'à l'instant présent. Tant que vos Archive Logs et Redo Logs sont intacts, la perte d'un fichier de données sur `ORA-PRD` entraîne **zéro perte de commandes**.

---

## Étape 8 : Le cauchemar — effacer les paiements à 14h07 (PITR)

### Le problème

Un opérateur se connecte sur `ORA-PRD` à 14h07 et lance par erreur :
`DELETE FROM shop.payments; COMMIT;`
Toute la table `SHOP.PAYMENTS` est vide, et il a validé (`COMMIT`) ! Si on fait un `RECOVER` normal comme à l'étape 7, Oracle va rejouer les journaux jusqu'au présent... et **rejouer aussi le `DELETE`**. Comment obliger Oracle à s'arrêter quelques secondes **avant** l'erreur ?

### Les concepts : PITR, `RUN { SET UNTIL TIME ... }`, `OPEN RESETLOGS` et Incarnation

C'est le **PITR** (*Point-In-Time Recovery* — restauration à un instant T). On encadre la restauration dans un bloc **`RUN { ... }`** en précisant une limite de temps avec **`SET UNTIL TIME`**.

Comme on jette les dernières minutes de l'histoire (après 14h07), Oracle ne peut pas simplement continuer sur les mêmes Redo Logs : il doit les remettre à zéro avec **`ALTER DATABASE OPEN RESETLOGS;`**.
Cela crée une nouvelle branche temporelle, appelée une **Incarnation**.

```
Incarnation 1 :  [Sauvegarde] ───► [14:06:50 Sain] ───► [14:07:00 DELETE payments !] (rejeté)
                                          │
                                          ▼ (OPEN RESETLOGS)
Incarnation 2 :                     [14:06:50 Sain] ───► [Nouveau futur propre]
```

### 🧪 Exercice 8 — vider `shop.payments` et remonter le temps

**Préparation : noter l'heure exacte AVANT la catastrophe.**

```bash
# Sur ORA-PRD, notez l'heure Oracle exacte :
sqlplus -s / as sysdba <<< "SELECT TO_CHAR(SYSDATE, 'YYYY-MM-DD HH24:MI:SS') AS heure_saine FROM dual;"
# Exemple : 2026-12-01 14:06:30   ← GARDEZ CETTE HEURE PRÉCIEUSEMENT !
```

Attendez 10 secondes, puis **commettez l'erreur** :
```bash
sleep 10
sqlplus -s shop/"Shop#2026"@localhost:1521/ORCL <<EOF
DELETE FROM payments;
COMMIT;
SELECT COUNT(*) AS nb_paiements FROM payments;
EOF
#   NB_PAIEMENTS : 0    ← Tous les paiements ont disparu !
```

**Réparation : rembobiner toute la base à `heure_saine`.**

Vérifiez que `NLS_DATE_FORMAT='YYYY-MM-DD HH24:MI:SS'` est bien défini dans votre terminal, puis :
```bash
rman target /
```
```
-- 1. Passer la base en MOUNT (obligatoire pour un PITR complet)
RMAN> SHUTDOWN IMMEDIATE;
RMAN> STARTUP MOUNT;

-- 2. Restaurer et rejouer UNIQUEMENT jusqu'à l'heure saine (remplacez par VOTRE heure !)
RMAN> RUN {
  SET UNTIL TIME "TO_DATE('2026-12-01 14:06:30', 'YYYY-MM-DD HH24:MI:SS')";
  RESTORE DATABASE;
  RECOVER DATABASE;
}

-- 3. Ouvrir la nouvelle ligne temporelle
RMAN> ALTER DATABASE OPEN RESETLOGS;
```

**Preuve 1 : tous les paiements (`5002` à `5013`) sont revenus !**

```bash
sqlplus -s shop/"Shop#2026"@localhost:1521/ORCL <<EOF
SELECT COUNT(*) AS nb_paiements FROM payments;
SELECT * FROM payments ORDER BY payment_id;
EOF
# NB_PAIEMENTS : 8 (5002, 5003, 5006, 5007, 5010, 5011, 5012, 5013)
```

**Preuve 2 : observer la nouvelle Incarnation.**

```
RMAN> LIST INCARNATION;

List of Database Incarnations
DB Key  Inc Key DB Name  DB ID            STATUS  Reset SCN  Reset Time
------- ------- -------- ---------------- ------- ---------- -------------------
1       1       ORCL     2910485712       PARENT  1          2026-11-27 18:00:00
2       2       ORCL     2910485712       CURRENT 1951402    2026-12-01 14:06:30  ← nouvelle branche !
```

**Réflexe obligatoire après un `RESETLOGS` :** Reprenez immédiatement une sauvegarde complète **Level 0** (pour que la nouvelle incarnation ait une fondation propre sur `BKP-HQ`) :
```
RMAN> BACKUP INCREMENTAL LEVEL 0 AS COMPRESSED BACKUPSET DATABASE PLUS ARCHIVELOG FORMAT '/backup/L0_inc2_%U';
```

**Ce qu'il faut retenir.** Un PITR est l'arme absolue contre les erreurs humaines validées (`COMMIT`) ou les attaques applicatives. Mais il impose un arrêt de toute la base pour revenir en arrière (d'où la perte des transactions légitimes faites entre 14h06:30 et le moment où on s'en rend compte). En audit, on vérifie aussi si des mécanismes plus rapides (`FLASHBACK` ou `RECOVER TABLE`) sont disponibles pour éviter un `RESETLOGS` complet.

---

## Étape 9 : Sinistre au siège — tout reconstruire sur `ORA-STB` (Site DR)

### Le problème

Regardez la topologie de *Lumière Boutique* : le siège a un site de secours (**DR**) de l'autre côté du tunnel IPsec `to-dr` (`FGT-HQ` ⇄ `FGT-DR`), avec un serveur Oracle vierge : **`ORA-STB`** (`10.20.30.10`) et un serveur de sauvegarde **`BKP-DR`** (`10.20.30.20`).
Supposons que le serveur `ORA-PRD` brûle complètement (plus de Datafiles, plus de Redo Logs, plus de Control File, plus de SPFILE). Comment reconstruire la base `ORCL` à neuf sur `ORA-STB` (ou sur un `ORA-PRD` vierge) uniquement à partir des sauvegardes et du `DBID` ?

### Le concept : la pyramide du réveil (`Bare-Metal Recovery`)

Quand on part d'un serveur vide, Oracle n'a ni paramètres mémoire (`SPFILE`), ni carte des fichiers (`Control File`). Il faut remonter l'escalier marche par marche :

```
1. Récupérer les pièces de sauvegarde vers le site DR (ou monter BKP-HQ en lecture seule :
   souvenez-vous de « 10.20.30.0/24(ro,sync,no_root_squash) » sur BKP-HQ !).
2. Donner le DBID à RMAN (`SET DBID ...`).
3. Démarrer une instance temporaire vide (`STARTUP FORCE NOMOUNT`).
4. Restaurer le SPFILE depuis l'Autobackup  ──► redémarrer NOMOUNT avec le vrai SPFILE.
5. Restaurer le Control File depuis l'Autobackup  ──► passer en MOUNT.
6. CATALOG START WITH '/backup/'; (pour que RMAN re-scanne les pièces disponibles si besoin).
7. RESTORE DATABASE  ──►  RECOVER DATABASE  ──►  ALTER DATABASE OPEN RESETLOGS.
```

### 🧪 Exercice 9 — restaurer `ORCL` sur `ORA-STB` (`10.20.30.10`) depuis les sauvegardes

*(Cet exercice peut être exécuté sur `ORA-STB` (`10.20.30.10`), sans casser `ORA-PRD` !)*

**Étape préliminaire : rendre les sauvegardes de `BKP-HQ` accessibles sur le site DR.**

Deux options existent dans notre topologie :
- **Option A (réplication vers `BKP-DR`) :** Copier `/srv/backup/rman/` de `BKP-HQ` (`10.10.30.20`) vers `BKP-DR` (`10.20.30.20`), puisque `/etc/fstab` sur `ORA-STB` monte déjà `10.20.30.20:/srv/backup/rman` sur `/backup` !
- **Option B (montage direct en urgence via le tunnel IPsec) :** Grâce au `ro` autorisé par `BKP-HQ` pour `10.20.30.0/24`, `ORA-STB` peut monter temporairement `10.10.30.20:/srv/backup/rman` sur `/backup`.

Pour ce lab, copions proprement depuis `BKP-HQ` vers `BKP-DR` (ou `rsync`), et vérifions sur **`ORA-STB`** (`10.20.30.10`) :
```bash
# Sur ORA-STB (10.20.30.10) en tant qu'oracle
export ORACLE_SID=ORCL
export NLS_DATE_FORMAT='YYYY-MM-DD HH24:MI:SS'

# Créer les répertoires d'accueil attendus par le SPFILE et les Datafiles
mkdir -p /u01/app/oracle/oradata/ORCL
mkdir -p /u01/app/oracle/archivelog/ORCL
mkdir -p /u01/app/oracle/fra
mkdir -p /u01/app/oracle/admin/ORCL/adump

# Vérifier que les sauvegardes et l'autobackup (cf_c-...) sont visibles dans /backup
ls -lh /backup/
```

**La résurrection sur `ORA-STB` :**

```bash
rman target /
```
```
-- 1. Donner le DBID noté à l'étape 4
RMAN> SET DBID 2910485712;             -- mettez VOTRE DBID !

-- 2. Démarrer l'instance coquille vide
RMAN> STARTUP FORCE NOMOUNT;

-- 3. Restaurer le SPFILE depuis le dernier fichier Autobackup (cf_c-...)
RMAN> RESTORE SPFILE FROM '/backup/cf_c-2910485712-20261201-01';

-- 4. Redémarrer NOMOUNT avec le vrai SPFILE restauré
RMAN> SHUTDOWN IMMEDIATE;
RMAN> STARTUP NOMOUNT;

-- 5. Restaurer le Control File depuis ce même Autobackup
RMAN> RESTORE CONTROLFILE FROM '/backup/cf_c-2910485712-20261201-01';

-- 6. Monter la base (Oracle connaît maintenant la structure de ORCL)
RMAN> ALTER DATABASE MOUNT;

-- 7. (Sécurité) Demander à RMAN de ré-indexer tout ce qui est dans /backup/
RMAN> CATALOG START WITH '/backup/' NOPROMPT;

-- 8. Restaurer tous les fichiers de données
RMAN> RESTORE DATABASE;

-- 9. Rejouer tous les Archive Logs disponibles
RMAN> RECOVER DATABASE;
```

**Observation attendue à l'étape 9 :** RMAN s'arrête à la fin sur :
```
RMAN-06054: media recovery requesting unknown archived log for thread 1 with sequence XX
```
C'est **normal** : les derniers Redo Logs en cours sur `ORA-PRD` (non encore archivés au moment de la copie vers `BKP-DR`) ne sont pas présents. On ouvre donc avec `RESETLOGS` :

```
RMAN> ALTER DATABASE OPEN RESETLOGS;
```

**Preuve sur `ORA-STB` : le script `health.sql` fonctionne à l'identique !**

```bash
sqlplus / as sysdba @/home/oracle/scripts/health.sql
```
Toutes les tables (`CUSTOMERS`, `PRODUCTS`, `ORDERS`, `ORDER_ITEMS`, `PAYMENTS`) sont vivantes sur le site DR `ORA-STB` !
*(Attention : si `ORA-PRD` tourne encore en parallèle dans votre lab, ne connectez pas `APP-1` aux deux en même temps ; gardez `ORA-STB` comme base de test PRA ou éteignez-la après preuve.)*

**Ce qu'il faut retenir.** Un PRA (*Plan de Reprise d'Activité*) n'existe sur le papier que le jour où vous avez réussi cet exercice sur `ORA-STB`. Sans test sur `ORA-STB`, vous ignorez peut-être qu'un dossier manque (`/u01/.../adump`), que le chemin NFS diffère ou que le dernier Autobackup n'a pas été répliqué sur `BKP-DR`.

---

## Étape 10 : Sécuriser et tester les sauvegardes — chiffrement, validation et faille NFS

### Le problème

Regardons maintenant le lab *Lumière Boutique* avec les yeux d'un **auditeur cybersécurité** :
1. Nos sauvegardes contiennent les noms, emails et montants des commandes des clients (`SHOP.CUSTOMERS`, `SHOP.PAYMENTS`) **en clair** sur le réseau `10.10.30.0/24` (NFS) et sur `BKP-HQ`.
2. Regardez `/etc/exports` sur **`BKP-HQ` (`10.10.30.20`)** :
   ```
   /srv/backup/rman 10.10.30.0/24(rw,sync,no_root_squash) 10.20.30.0/24(ro,sync,no_root_squash)
   ```
   C'est une **faille critique** : `ORA-PRD` a les droits d'écriture (`rw`) permanents sur `/srv/backup/rman` et `no_root_squash` donne les droits `root` distants ! Si un rançongiciel prend le contrôle de `ORA-PRD`, il chiffre **en même temps** la base et toutes ses sauvegardes sur `BKP-HQ` !
3. Comment vérifier que nos sauvegardes sur `BKP-HQ` ne sont pas corrompues sans casser `ORA-PRD` ?

### Les concepts : Chiffrement RMAN, Validation et Durcissement du stockage

- **Chiffrement RMAN :** `SET ENCRYPTION ON IDENTIFIED BY "..." ONLY;` chiffre chaque Backup Piece avant même qu'elle ne traverse le câble réseau vers `BKP-HQ`. (En entreprise avancée, on utilise *Transparent Encryption* avec un Oracle Wallet, pour que les jobs nocturnes soient chiffrés sans mot de passe en clair dans les scripts).
- **Validation (`VALIDATE`) :** RMAN relit les fichiers de sauvegarde et vérifie les sommes de contrôle pour prouver l'absence de corruption physique ou logique.
- **Immutabilité / Isolation :** Même si `ORA-PRD` écrit sur `BKP-HQ`, `BKP-HQ` doit faire des snapshots en lecture seule (ZFS/LVM/NAS WORM) et pousser/tirer (`pull`) les copies vers `BKP-DR` dans un espace que `ORA-PRD` **ne peut jamais modifier**.

### 🧪 Exercice 10a — chiffrer une sauvegarde avant qu'elle ne parte sur `BKP-HQ`

Sur **`ORA-PRD`** :
```bash
rman target /
```
```
-- Activer le chiffrement par mot de passe pour cette session
RMAN> SET ENCRYPTION ON IDENTIFIED BY "LumiereAudit2026!" ONLY;

-- Sauvegarder le tablespace sensible SHOP_DATA compressé et chiffré
RMAN> BACKUP AS COMPRESSED BACKUPSET TABLESPACE shop_data TAG 'SEC_AUDIT' FORMAT '/backup/enc_%U';
```

**Preuve :** Essayons de lister ou de simuler une restauration sans mot de passe dans une nouvelle session RMAN :
```bash
rman target /
```
```
RMAN> RESTORE TABLESPACE shop_data VALIDATE FROM TAG 'SEC_AUDIT';
-- Erreur attendue : ORA-19914 / ORA-19913: unable to decrypt backup !

-- Avec le mot de passe :
RMAN> SET DECRYPTION IDENTIFIED BY "LumiereAudit2026!";
RMAN> RESTORE TABLESPACE shop_data VALIDATE FROM TAG 'SEC_AUDIT';
-- Passe sans erreur !
```

### 🧪 Exercice 10b — contrôler l'intégrité des sauvegardes et des blocs

```
-- 1. Lister ce dont RMAN a besoin pour tout restaurer (sans rien lire sur disque)
RMAN> RESTORE DATABASE PREVIEW SUMMARY;

-- 2. Lire physiquement chaque Backup Piece sur BKP-HQ et vérifier son intégrité
RMAN> SET DECRYPTION IDENTIFIED BY "LumiereAudit2026!";   -- si des pièces chiffrées sont sélectionnées
RMAN> RESTORE DATABASE VALIDATE;
-- Succès = toutes les sauvegardes nécessaires sont lisibles et sans octet corrompu.

-- 3. Vérifier l'absence de corruption silencieuse dans les Datafiles de ORA-PRD
RMAN> BACKUP VALIDATE CHECK LOGICAL DATABASE;
```

Puis côté SQL :
```sql
sqlplus -s / as sysdba <<< "SELECT * FROM v\$database_block_corruption;"
-- no rows selected   ← Aucun bloc corrompu !
```
*(Si un bloc apparaissait ici, `RECOVER CORRUPTION LIST;` dans RMAN le réparerait à chaud depuis la sauvegarde.)*

### 🧪 Exercice 10c — inspecter les failles de stockage sur `BKP-HQ` (regard d'auditeur)

Sur **`BKP-HQ` (`10.10.30.20`)**, inspectez :
```bash
cat /etc/exports
# /srv/backup/rman 10.10.30.0/24(rw,sync,no_root_squash) 10.20.30.0/24(ro,sync,no_root_squash)
```
Relevez les **4 constats immédiats** à remonter dans un rapport d'audit :
1. **`no_root_squash`** : autorise l'utilisateur `root` de `ORA-PRD` (ou de toute machine sur `10.10.30.0/24`) à agir en `root` sur le partage NFS de `BKP-HQ`. À remplacer par `root_squash` (ou restriction stricte UID `54321` d'`oracle` + IP précise `10.10.30.10/32` au lieu du `/24` entier).
2. **Montage `rw` permanent** : `ORA-PRD` peut supprimer tout `/backup/` à tout moment (rançongiciel ou fausse manip). Solution : réplication *pull* depuis `BKP-DR` + snapshots en lecture seule côté `BKP-HQ`.
3. **NFS non chiffré** : si la sauvegarde RMAN n'est pas chiffrée (exercice 10a), les données bancaires/clients circulent en clair sur le réseau.
4. **Absence de tâche automatisée de copie vers `BKP-DR`** : en l'état du lab, `BKP-DR` ne reçoit pas automatiquement les sauvegardes de `BKP-HQ`.

**Ce qu'il faut retenir.** Sécuriser les sauvegardes, ce n'est pas seulement taper `BACKUP`. C'est chiffrer les données, valider régulièrement les pièces, et s'assurer que le serveur sauvegardé (`ORA-PRD`) ne peut pas être le bourreau de ses propres sauvegardes (`BKP-HQ` / `BKP-DR`).

---

## Étape 11 : Journaliser et superviser avec `LOG-HQ`

### Le problème

Regardez `/home/oracle/logs` sur `ORA-PRD` et le serveur central **`LOG-HQ` (`10.10.10.40`)**. Actuellement, `FGT-HQ`, `R-HQ`, `ORA-PRD` et `BKP-HQ` envoient leurs journaux système vers `LOG-HQ` (`*.* @10.10.10.40:514`). Mais si la sauvegarde RMAN nocturne échoue à 02h00, qui est prévenu ? Et si `ORA-PRD` brûle, où sont les logs prouvant que la sauvegarde de la veille avait réussi ?

### Le concept : logs RMAN, transfert Syslog vers `LOG-HQ` et vues SQL d'audit

Un processus de sauvegarde professionnel produit trois traces :
1. Le **journal détaillé RMAN** dans `/home/oracle/logs/` (via `log=...`).
2. Un **événement Syslog** envoyé à **`LOG-HQ` (`10.10.10.40`)** à la fin du script (succès ou échec, via `logger`), conservé hors de `ORA-PRD`.
3. L'historique interne dans Oracle via la vue **`V$RMAN_BACKUP_JOB_DETAILS`**.

De plus, toute trace n'a de valeur en audit que si les horloges de `ORA-PRD`, `BKP-HQ` et `LOG-HQ` sont **synchronisées** (NTP / `chrony`, `DC1` étant le contrôleur de domaine AD).

### 🧪 Exercice 11 — exécuter une sauvegarde auditée et vérifier sur `LOG-HQ`

**Manipulation 1 : lancer un script complet avec journalisation et alerte vers `LOG-HQ`.**

```bash
# Sur ORA-PRD (en tant qu'oracle)
LOG_FILE="/home/oracle/logs/rman_daily_$(date +%F_%H%M).log"

rman target / log="$LOG_FILE" <<EOF
RUN {
  BACKUP INCREMENTAL LEVEL 1 AS COMPRESSED BACKUPSET DATABASE PLUS ARCHIVELOG FORMAT '/backup/daily_%U' DELETE INPUT;
  CROSSCHECK BACKUP;
  DELETE NOPROMPT OBSOLETE;
}
EOF

RC=$?
if [ $RC -eq 0 ]; then
  logger -p local6.info -t RMAN-ORCL "SUCCES sauvegarde RMAN (log=$LOG_FILE)"
else
  logger -p local6.err -t RMAN-ORCL "ECHEC sauvegarde RMAN code=$RC (log=$LOG_FILE)"
fi
```

**Preuve 1 : vérifier le journal local et les erreurs éventuelles.**
```bash
grep -E "Starting|Finished|RMAN-|ORA-" "$LOG_FILE"
```

**Preuve 2 : vérifier l'arrivée sur `LOG-HQ` (`10.10.10.40`).**
```bash
# Sur LOG-HQ (10.10.10.40)
grep "RMAN-ORCL" /var/log/syslog | tail -n 5
# Dec  1 14:20:05 ora-prd RMAN-ORCL: SUCCES sauvegarde RMAN (log=/home/oracle/logs/rman_daily_...)
```

**Preuve 3 : interroger l'historique officiel dans Oracle (la preuve favorite des auditeurs).**

```sql
sqlplus -s / as sysdba <<EOF
SET PAGESIZE 100 LINESIZE 160
COL start_time FORMAT A20
COL input_type FORMAT A13
COL status FORMAT A23
COL taille FORMAT A10

SELECT session_key,
       TO_CHAR(start_time, 'YYYY-MM-DD HH24:MI:SS') AS start_time,
       input_type,
       status,
       ROUND(elapsed_seconds/60, 1) AS min,
       output_bytes_display AS taille
FROM v\$rman_backup_job_details
ORDER BY start_time DESC
FETCH FIRST 10 ROWS ONLY;
EOF
```

**Preuve 4 : détecter les angles morts avec `REPORT`.**
```
RMAN> REPORT NEED BACKUP;     -- Y a-t-il des fichiers hors politique des 7 jours ? (doit être vide !)
RMAN> REPORT UNRECOVERABLE;   -- Y a-t-il des objets créés en NOLOGGING impossibles à restaurer ? (doit être vide !)
```

**Ce qu'il faut retenir.** Un bon processus de sauvegarde est **traçable hors du serveur** (`LOG-HQ`), supervisé sur son statut réel (`COMPLETED`, et non juste « le cron s'est lancé »), et vérifié contre les angles morts (`REPORT NEED BACKUP` et `REPORT UNRECOVERABLE`).

---

## Étape 12 : Dépanner — cinq pannes à diagnostiquer

### Le problème

Vous connaissez maintenant toutes les pièces du puzzle. Reste à diagnostiquer vite quand une sauvegarde de nuit échoue sur *Lumière Boutique*.

### Le concept : une méthode en cinq questions

```
1. Quel est le code d'erreur exact dans /home/oracle/logs/ ou alert.log ?
     grep -E "ORA-|RMAN-" /home/oracle/logs/rman_*.log

2. Dans quel état sont l'instance et le mode ARCHIVELOG ?
     sqlplus / as sysdba @/home/oracle/scripts/health.sql

3. Le montage NFS /backup vers BKP-HQ (10.10.30.20) répond-il, et a-t-il de la place ?
     df -h /backup  ;  showmount -e 10.10.30.20  ;  SELECT * FROM v$recovery_area_usage;

4. Ce que RMAN croit avoir correspond-il au disque de BKP-HQ ?
     CROSSCHECK BACKUP;  ;  LIST EXPIRED BACKUP;

5. Que disent la config RMAN et le réseau (tunnel to-dr / pare-feu FGT) ?
     SHOW ALL;  ;  ping 10.10.30.20  /  ping 10.20.30.20
```

### 🧪 Exercice 12 — cinq pannes injectées dans le lab

Injectez une panne à la fois, cherchez la cause avec les 5 questions **sans regarder la solution**, puis réparez.

**Panne A — « La sauvegarde nocturne sur BKP-HQ échoue brutalement »**

Sur `BKP-HQ` (`10.10.30.20`), arrêtez temporairement le serveur NFS :
```bash
sudo systemctl stop nfs-kernel-server
```
<details><summary>Diagnostic et solution</summary>

```
Question 1 : dans RMAN, la commande BACKUP ... FORMAT '/backup/...' bloque ou échoue avec
             « ORA-19504: failed to create file "/backup/..." » ou « ORA-27054: NFS file system ... »
Question 3 : sur ORA-PRD, « ls /backup » fige ou « showmount -e 10.10.30.20 » échoue.
             Sur BKP-HQ, « systemctl status nfs-kernel-server » montre le service arrêté.
Cause : le serveur de sauvegarde BKP-HQ ne partage plus /srv/backup/rman.
Solution : sudo systemctl start nfs-kernel-server sur BKP-HQ (et vérifier que l'écriture repart).
```
</details>

**Panne B — « Un développeur a chargé 1 million de commandes très vite, l'audit sonne l'alerte »**

Sur `ORA-PRD`, si `FORCE LOGGING` était désactivé, un développeur lance :
```sql
-- (Simuler si FORCE LOGGING est OFF, ou observer le concept)
CREATE TABLE shop.archive_test NOLOGGING AS SELECT * FROM shop.orders;
```
<details><summary>Diagnostic et solution</summary>

```
Question / Audit : RMAN> REPORT UNRECOVERABLE; liste le fichier contenant la table créée en NOLOGGING.
Cause : sans « ALTER DATABASE FORCE LOGGING », une opération NOLOGGING n'écrit pas dans les Redo Logs.
        Si le disque casse avant la prochaine sauvegarde, cette table restera remplie de blocs vides/corrompus !
Solution :
  1. Activer « ALTER DATABASE FORCE LOGGING; » (inclus dans 03_archivelog.sql).
  2. Lancer immédiatement une sauvegarde du tablespace concerné pour sécuriser la table créée.
```
</details>

**Panne C — « Le disque local de `ORA-PRD` gèle : plus aucune commande client n'est acceptée »**

Réduisez temporairement la FRA locale sous son usage :
```sql
ALTER SYSTEM SET db_recovery_file_dest_size = 50M;
ALTER SYSTEM SWITCH LOGFILE;
```
<details><summary>Diagnostic et solution</summary>

```
Question 1 : alert.log affiche « ORA-19809: limit exceeded for recovery files » / « ORA-19804 ».
             Les insertions sur SHOP.ORDERS restent figées en attente.
Question 3 : SELECT space_limit, space_used FROM v$recovery_file_dest; → 100 % utilisé.
Cause : les Archive Logs ont saturé la limite de la FRA sur ORA-PRD.
Solution :
  1. Agrandir la FRA : ALTER SYSTEM SET db_recovery_file_dest_size = 10G;
  2. Sauvegarder vers BKP-HQ et purger : RMAN> BACKUP ARCHIVELOG ALL FORMAT '/backup/arch_%U' DELETE INPUT;
```
</details>

**Panne D — « Impossible de restaurer sur `ORA-STB` : RMAN ne reconnaît pas le fichier d'Autobackup »**

Sur `ORA-STB` (`10.20.30.10`), vous lancez `RESTORE CONTROLFILE FROM AUTOBACKUP;` sans avoir fait `SET DBID <votre_dbid>;` (ou en tapant un mauvais `DBID`).
<details><summary>Diagnostic et solution</summary>

```
Question 1 : « RMAN-06172: no AUTOBACKUP found or specified handle is not a valid copy or piece »
             ou « ORA-19870: error while restoring backup piece ».
Cause : sans le bon DBID, RMAN ne sait pas quel préfixe « c-<DBID>-... » chercher,
        ou il n'a pas accès au chemin NFS où se trouve le fichier.
Solution :
  1. Donner le bon DBID noté dans la documentation PRA : SET DBID 2910485712;
  2. Ou indiquer le chemin exact : RESTORE CONTROLFILE FROM '/backup/cf_c-2910485712-...';
```
</details>

**Panne E — « Une sauvegarde a été effacée sur `BKP-HQ`, le `RESTORE` échoue »**

Un fichier `L0_...` est supprimé via `rm` sur `BKP-HQ:/srv/backup/rman/`.
<details><summary>Diagnostic et solution</summary>

```
Question 1 : « ORA-19505: failed to identify file "/backup/L0_..." » lors du RESTORE.
Question 4 : RMAN> CROSSCHECK BACKUP; → marque la pièce manquante comme EXPIRED.
Solution :
  1. Nettoyer le catalogue : RMAN> DELETE NOPROMPT EXPIRED BACKUP;
  2. Si une Level 0 plus ancienne est toujours présente (grâce à RECOVERY WINDOW OF 7 DAYS),
     RMAN l'utilisera automatiquement avec les Archive Logs.
  3. Sinon, lancer tout de suite un nouveau BACKUP INCREMENTAL LEVEL 0 DATABASE.
```
</details>

---

## Étape 13 : Pour aller plus loin et check-list complète d'audit

### Quatre briques d'entreprise (hors lab) à connaître en tant qu'auditeur

**1. Recovery Catalog.** Sur *Lumière Boutique*, `ORA-PRD` stocke son historique RMAN dans son propre Control File (limité en taille et en jours via `CONTROL_FILE_RECORD_KEEP_TIME`, 7 jours par défaut). Si l'entreprise grossit à 20 bases Oracle, on déploie une petite base externe dédiée appelée *Recovery Catalog* pour conserver 1 an d'historique centralisé.

**2. `RMAN DUPLICATE` (clonage automatique).** RMAN permet avec une seule commande de cloner `ORA-PRD` vers un serveur de pré-production ou de rafraîchir `ORA-STB` pour vérifier que les sauvegardes produisent une base utilisable par `APP-1`.

**3. Oracle Data Guard (`ORA-PRD` → `ORA-STB`).** Dans notre lab actuel, `ORA-STB` est un serveur de reprise à restaurer *après* la panne (RTO de plusieurs minutes/heures, RPO égal à la fréquence d'envoi des Archive Logs vers `BKP-HQ`/`BKP-DR`). Avec **Data Guard**, `ORA-PRD` envoie ses Redo Logs en continu à travers le tunnel IPsec `to-dr` vers `ORA-STB` qui les applique en temps réel : en cas de panne du siège, la bascule prend quelques secondes et le RPO approche de **0**.

**4. RPO, RTO et la règle 3-2-1.**
- **RPO** (*Recovery Point Objective*) : combien de minutes de commandes accepte-t-on de perdre ? (Ex : si RPO = 15 min, les Archive Logs doivent être sauvegardés et sortis hors de `ORA-PRD` toutes les 15 min maximum !).
- **RTO** (*Recovery Time Objective*) : en combien de temps la boutique doit-elle rouvrir ? (Ex : si RTO = 2 heures, un `RESTORE` depuis `BKP-HQ` + ré-application de 6 jours de `Level 1` différentielles risque de dépasser 2 heures : il faudra passer aux `Level 1 Cumulative` ou à Data Guard).
- **Règle 3-2-1-1** : **3** copies, sur **2** supports différents, **1** hors site (`BKP-DR`), et **1** copie **immuable / hors ligne** (intouchable par `ORA-PRD` en cas de rançongiciel).

---

### La check-list de l'auditeur (opérationnelle & cybersécurité)

Voici la grille complète que vous pouvez dérouler face à n'importe quelle base Oracle (et appliquer telle quelle à *Lumière Boutique*) :

```
Domaine         Contrôle d'audit                              Preuve / Commande à demander
─────────────── ───────────────────────────────────────────── ────────────────────────────────────────────────
Gouvernance     RPO et RTO formalisés et validés par          Document PRA / BIA ; comparer RPO à la fréquence
                le métier (e-commerce) ?                      réelle de sauvegarde des Archive Logs.
─────────────── ───────────────────────────────────────────── ────────────────────────────────────────────────
Configuration   Base en mode ARCHIVELOG ?                     SQL> SELECT log_mode FROM v$database;
Oracle          FORCE LOGGING activé ?                        SQL> SELECT force_logging FROM v$database;
                Objets NOLOGGING à risque ?                   RMAN> REPORT UNRECOVERABLE;
                Durée de rétention du Control File adaptée ?  SHOW PARAMETER control_file_record_keep_time;
─────────────── ───────────────────────────────────────────── ────────────────────────────────────────────────
Configuration   Autobackup Control File + SPFILE activé ?     RMAN> SHOW CONTROLFILE AUTOBACKUP; (doit être ON)
RMAN            DBID documenté hors du serveur de prod ?      Vérifier le dossier d'exploitation / coffre.
                Politique de rétention cohérente avec RPO/RTO?RMAN> SHOW RETENTION POLICY;
                Fichiers non couverts par la rétention ?      RMAN> REPORT NEED BACKUP; (doit être vide)
                Présence de pièces manquantes (EXPIRED) ?     RMAN> CROSSCHECK BACKUP; LIST EXPIRED BACKUP;
─────────────── ───────────────────────────────────────────── ────────────────────────────────────────────────
Stockage &      Sauvegardes sur un stockage séparé de la DB ? df -h /backup vs /u01 (ici BKP-HQ distinct)
Cybersécurité   Droits d'accès protégés contre ransomware ?   Vérifier /etc/exports sur BKP-HQ (éviter rw +
                                                              no_root_squash sans snapshots immuables !)
                Sauvegardes chiffrées (réseau + repos) ?      RMAN> SHOW ENCRYPTION FOR DATABASE; / scripts
                Réplication effective vers site DR (BKP-DR)?  Comparer ls -lh BKP-HQ vs BKP-DR (horodatage).
─────────────── ───────────────────────────────────────────── ────────────────────────────────────────────────
Exploitation &  Sauvegardes journalisées et centralisées ?    Vérifier /home/oracle/logs + remontée LOG-HQ.
Supervision     Statut des jobs suivi et alerté ?             SELECT status FROM v$rman_backup_job_details;
                Horloges synchronisées (NTP) pour les PITR ?  chronyc tracking / ntpstat sur ORA-PRD & LOG-HQ.
─────────────── ───────────────────────────────────────────── ────────────────────────────────────────────────
Preuves de      Tests de validation technique réguliers ?     Logs de RESTORE DATABASE VALIDATE;
Restaurabilité  Tests PRA réels avec mesure du RTO ?          PV de test complet sur ORA-STB (étape 9) daté
                                                              de moins de 6-12 mois, incluant tests APP-1.
```

### Constats d'audit réels relevés sur la topologie *Lumière Boutique*

Si vous auditiez aujourd'hui l'infrastructure fournie dans le lab, voici les **5 constats majeurs** que vous écririez dans votre rapport :

1. **[CRITIQUE] Exposition aux rançongiciels sur `BKP-HQ` (`10.10.30.20`) :** `/etc/exports` partage `/srv/backup/rman` avec `10.10.30.0/24(rw,sync,no_root_squash)`. Une compromission de `ORA-PRD` (ou de n'importe quel hôte sur le VLAN `10.10.30.0/24`) permet de chiffrer ou supprimer toutes les sauvegardes HQ. *Recommandation : retirer `no_root_squash`, restreindre à `10.10.30.10`, mettre en place des snapshots immuables sur `BKP-HQ` et une réplication tirée (`pull`) par `BKP-DR`.*
2. **[ÉLEVÉ] Absence de réplication automatisée et isolée vers `BKP-DR` (`10.20.30.20`) :** En cas de sinistre total du siège, `ORA-STB` pointe sur `BKP-DR:/srv/backup/rman`, mais aucun mécanisme automatisé n'y garantit la présence à jour des sauvegardes de `BKP-HQ`.
3. **[ÉLEVÉ] Risque de données non récupérables au démarrage :** Par défaut (`01_schema.sql`), `ORCL` démarre en `NOARCHIVELOG` avec `FORCE_LOGGING = NO` sur `SHOP_DATA` et `SHOP_IDX`. L'exécution et le maintien de `03_archivelog.sql` doivent être contrôlés en continu.
4. **[MOYEN] Sauvegardes en clair sur le réseau :** Les flux NFS entre `ORA-PRD` et `BKP-HQ` ne sont pas chiffrés. Sans chiffrement RMAN activé, les données clients (`SHOP.CUSTOMERS`) et paiements (`SHOP.PAYMENTS`) circulent et dorment en clair.
5. **[MOYEN] Supervision des jobs RMAN incomplète :** `ORA-PRD` transfère les logs OS vers `LOG-HQ` (`10.10.10.40`), mais sans script redirigeant explicitement le résultat des jobs RMAN vers syslog et sans alerte sur `V$RMAN_BACKUP_JOB_DETAILS`, un échec nocturne peut passer inaperçu pendant plusieurs jours.

---

## Aide-mémoire

```
╔══════════════════════════════════════════════════════════════════════════════╗
║ CONNEXION & CONTEXTE (ORA-PRD)                                               ║
║   export ORACLE_SID=ORCL                                                     ║
║   export NLS_DATE_FORMAT='YYYY-MM-DD HH24:MI:SS'                             ║
║   rman target / [log=/home/oracle/logs/rman.log]                             ║
║   sqlplus / as sysdba @/home/oracle/scripts/health.sql                       ║
║                                                                              ║
║ AUDIT & ÉTAT RMAN                                                            ║
║   SHOW ALL;                           LIST BACKUP SUMMARY;                   ║
║   LIST INCARNATION;                   REPORT SCHEMA;                         ║
║   REPORT NEED BACKUP;                 REPORT UNRECOVERABLE;                  ║
║   CROSSCHECK BACKUP;                  LIST EXPIRED BACKUP;                   ║
║                                                                              ║
║ CONFIGURATION PERMANENTE                                                     ║
║   CONFIGURE CONTROLFILE AUTOBACKUP ON;                                       ║
║   CONFIGURE RETENTION POLICY TO RECOVERY WINDOW OF 7 DAYS;                   ║
║                                                                              ║
║ SAUVEGARDES                                                                  ║
║   BACKUP INCREMENTAL LEVEL 0 AS COMPRESSED BACKUPSET DATABASE PLUS ARCHIVELOG;║
║   BACKUP INCREMENTAL LEVEL 1 AS COMPRESSED BACKUPSET DATABASE PLUS ARCHIVELOG;║
║   BACKUP ARCHIVELOG ALL FORMAT '/backup/arch_%U' DELETE INPUT;               ║
║                                                                              ║
║ ENTRETIEN & TESTS À BLANC                                                    ║
║   DELETE NOPROMPT OBSOLETE;           DELETE NOPROMPT EXPIRED BACKUP;        ║
║   RESTORE DATABASE PREVIEW SUMMARY;   RESTORE DATABASE VALIDATE;             ║
║   BACKUP VALIDATE CHECK LOGICAL DATABASE;                                    ║
║                                                                              ║
║ RÉPARATIONS                                                                  ║
║   1 fichier perdu : RESTORE DATAFILE <N>; RECOVER DATAFILE <N>;              ║
║   PITR (base MOUNT) :                                                        ║
║     RUN { SET UNTIL TIME "TO_DATE('YYYY-MM-DD HH24:MI:SS','YYYY-MM-DD HH24:MI:SS')";
║           RESTORE DATABASE; RECOVER DATABASE; }                              ║
║     ALTER DATABASE OPEN RESETLOGS;                                           ║
║   Perte totale (ORA-STB) :                                                   ║
║     SET DBID <id>; STARTUP FORCE NOMOUNT;                                    ║
║     RESTORE SPFILE FROM '/backup/cf_c-...'; SHUTDOWN IMMEDIATE; STARTUP NOMOUNT;
║     RESTORE CONTROLFILE FROM '/backup/cf_c-...'; ALTER DATABASE MOUNT;       ║
║     CATALOG START WITH '/backup/' NOPROMPT;                                  ║
║     RESTORE DATABASE; RECOVER DATABASE; ALTER DATABASE OPEN RESETLOGS;       ║
╚══════════════════════════════════════════════════════════════════════════════╝
```

---

## Glossaire

```
ARCHIVELOG       Mode où Oracle copie les Redo Logs avant de les écraser (sauvegarde à chaud, RPO=0)
AUTOBACKUP       Sauvegarde automatique du Control File + SPFILE après chaque sauvegarde RMAN
Backup Piece     Fichier physique créé par RMAN (ici dans /backup/, soit BKP-HQ:/srv/backup/rman)
Backup Set       Conteneur logique RMAN qui ignore les blocs vides
Control File     Index central d'Oracle : liste des fichiers, SCN courants et historique RMAN
CROSSCHECK       Vérification par RMAN que les sauvegardes listées sont bien présentes sur disque
Datafile         Fichier de données (.dbf), ex : shop_data01.dbf, shop_idx01.dbf
DBID             Numéro d'identification unique de la base ORCL (indispensable en reprise totale)
EXPIRED          Sauvegarde attendue par RMAN mais disparue du disque (ex : rm sur BKP-HQ)
FORCE LOGGING    Paramètre obligeant la journalisation de toutes les opérations (bloque NOLOGGING)
FRA              Fast Recovery Area : espace disque géré automatiquement par Oracle
Incarnation      Branche temporelle de la base créée à chaque OPEN RESETLOGS
Level 0 / 1      Sauvegarde incrémentale complète de base (0) ou différentielle/cumulative (1)
no_root_squash   Option NFS dangereuse donnant les droits root distants sur le serveur de backup
OBSOLETE         Sauvegarde devenue inutile selon la RETENTION POLICY (à nettoyer via RMAN)
PITR             Point-In-Time Recovery : restauration arrêtée à une date ou un SCN exact
RECOVER          Application des Archive Logs et Redo Logs par-dessus des fichiers restaurés
Redo Log         Journal circulaire enregistrant toutes les transactions validées en temps réel
RESETLOGS        Réinitialisation des Redo Logs après un PITR ou une perte des journaux en ligne
RESTORE          Recopie des fichiers physiques depuis une sauvegarde RMAN
RPO / RTO        Perte de données maximale tolérée (RPO) / Durée d'interruption maximale (RTO)
SCN              System Change Number : horloge logique interne d'Oracle
```

## Pour aller plus loin

```
Oracle Database Backup and Recovery User's Guide (documentation officielle Oracle)
Suites possibles dans la topologie Lumière Boutique :
  - Mettre en place Oracle Data Guard entre ORA-PRD (10.10.30.10) et ORA-STB (10.20.30.10)
  - Sécuriser BKP-HQ (10.10.30.20) et automatiser la réplication tirée vers BKP-DR (10.20.30.20)
  - Centraliser et alerter les journaux RMAN + pare-feu FGT sur LOG-HQ (10.10.10.40)
  - Mettre en place un Oracle Wallet (TDE) pour le chiffrement automatique sans mot de passe
```
