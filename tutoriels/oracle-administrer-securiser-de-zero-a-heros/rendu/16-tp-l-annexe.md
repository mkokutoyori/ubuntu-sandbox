## TP : l'hôtel ouvre une annexe

Mme Sapin arrive avec un plan roulé sous le bras et le sourire des grands jours. Elle a acheté le terrain d'à côté. Six cabanes en bois au bord de l'étang : l'Annexe des Roseaux.

« Les premiers clients arrivent ce soir. Vous vous occupez de l'informatique, n'est-ce pas ? »

Ce soir. Bien sûr. Heureusement, vous avez passé huit chapitres à vous préparer à cette phrase.

### Le sujet

1. **Avant de toucher à quoi que ce soit**, vérifiez que la base est en forme : les tablespaces sont-ils tous en ligne ? Y a-t-il eu des erreurs dans la dernière heure ?
2. Créez un tablespace `annexe_data` : un fichier de 5 Mo, qui grandit de 5 Mo en 5 Mo, sans jamais dépasser 100 Mo. Le compte `hotel` pourra y occuper 50 Mo au plus.
3. Créez-y deux tables : `annexe_chambres`, avec les six cabanes (numéros 401 à 406, catégorie `CABANE`, 119 euros la nuit), et `annexe_passages`, qui reprendra l'ancien cahier du propriétaire. L'index de la clé primaire ira dans `hotel_index`.
4. Chargez les 40 000 lignes du cahier. (Nous vous donnons la requête, il n'est pas question de les taper.) Combien de place occupent-elles ? Le fichier a-t-il grandi ?
5. Ouvrez un service réseau `annexe`, et vérifiez depuis `PC-ADMIN` que la réception peut s'y connecter.
6. Chaque matin à 5 heures, Mme Sapin veut le nombre de passages de la veille, dans une table `annexe_releves`. Automatisez, et **essayez**.
7. À peine tout cela terminé, le téléphone sonne : « Je n'arrive pas à changer le prix de la cabane 403, ça tourne depuis dix minutes ! » Diagnostiquez et réparez.
8. Terminez par un petit rapport de contrôle, en une seule requête si vous vous sentez en forme.

Voici la requête de l'étape 4 :

```sql
INSERT INTO hotel.annexe_passages
SELECT LEVEL, 401 + MOD(LEVEL, 6), TRUNC(SYSDATE) - LEVEL / 100,
       RPAD('reprise de l''ancien cahier', 90, '.')
FROM dual CONNECT BY LEVEL <= 40000;
```

La table `annexe_passages` a donc quatre colonnes : `passage_id`, `chambre_id`, `entree` (une date) et `remarque` (cent caractères).

::: info
Pour provoquer vous-même la panne de l'étape 7, ouvrez deux fenêtres SQL\*Plus avec `hotel/hotel`. Dans la première, `UPDATE hotel.annexe_chambres SET prix_nuit = 129;` sans rien valider. Dans la seconde, passez la cabane 403 à 139 euros. Puis oubliez que c'est vous.
:::

Prenez votre temps, relisez les chapitres si besoin : un administrateur qui consulte sa documentation n'est pas un mauvais administrateur, c'est un administrateur qui dort bien. À tout à l'heure !

### Correction

#### 1. L'état des lieux

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN tablespace_name FORMAT a16
SQL> SELECT tablespace_name, status FROM dba_tablespaces ORDER BY tablespace_name;

TABLESPACE_NAME  STATUS
---------------- ---------
HOTEL_DATA       ONLINE
HOTEL_FACTURES   ONLINE
HOTEL_INDEX      ONLINE
SYSAUX           ONLINE
SYSTEM           ONLINE
TEMP             ONLINE
UNDOTBS1         ONLINE
USERS            ONLINE

8 rows selected.

SQL> SELECT COUNT(*) AS erreurs FROM v$diag_alert_ext WHERE message_text LIKE '%ORA-%' AND originating_timestamp > SYSTIMESTAMP - INTERVAL '1' HOUR;

   ERREURS
----------
         0
```

Tous les tablespaces sont en ligne. Si vous avez trouvé des erreurs récentes dans le journal, demandez-vous seulement si vous les connaissez déjà : nous en avons provoqué quelques-unes exprès dans les chapitres précédents.

Pourquoi commencer par là ? Parce que si quelque chose ne marche pas ce soir, vous saurez dire si c'était déjà le cas ce matin.

#### 2. La place

```sqlplus
SQL> CREATE TABLESPACE annexe_data
  2    DATAFILE '/u01/app/oracle/oradata/ORCL/annexe01.dbf' SIZE 5M
  3    AUTOEXTEND ON NEXT 5M MAXSIZE 100M;

Tablespace created.

SQL> ALTER USER hotel QUOTA 50M ON annexe_data;

User altered.
```

Un tablespace à part, c'est la possibilité de sauvegarder l'annexe, de la déplacer ou de la mettre hors ligne sans déranger l'hôtel. Et deux garde-fous : le fichier s'arrêtera à 100 Mo, et le compte `hotel` à 50.

#### 3. Les tables

```sqlplus
SQL> CREATE TABLE hotel.annexe_chambres (
  2    chambre_id NUMBER PRIMARY KEY USING INDEX TABLESPACE hotel_index,
  3    categorie  VARCHAR2(12) NOT NULL,
  4    prix_nuit  NUMBER(6,2)  NOT NULL
  5  ) TABLESPACE annexe_data;

Table created.

SQL> CREATE TABLE hotel.annexe_passages (
  2    passage_id NUMBER,
  3    chambre_id NUMBER REFERENCES hotel.annexe_chambres,
  4    entree     DATE,
  5    remarque   VARCHAR2(100)
  6  ) TABLESPACE annexe_data;

Table created.

SQL> INSERT INTO hotel.annexe_chambres SELECT 400 + LEVEL, 'CABANE', 119 FROM dual CONNECT BY LEVEL <= 6;

6 rows created.

SQL> COMMIT;

Commit complete.
```

`USING INDEX TABLESPACE` range l'index de la clé primaire où on le veut. Sans cette précision, il suivrait le tablespace par défaut du compte.

#### 4. Le cahier

```sqlplus
SQL> INSERT INTO hotel.annexe_passages
  2  SELECT LEVEL, 401 + MOD(LEVEL, 6), TRUNC(SYSDATE) - LEVEL / 100, RPAD('reprise de l''ancien cahier', 90, '.')
  3  FROM dual CONNECT BY LEVEL <= 40000;

40000 rows created.

SQL> COMMIT;

Commit complete.
```

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN owner FORMAT a8
SQL> COLUMN segment_name FORMAT a16
SQL> COLUMN segment_type FORMAT a12
SQL> COLUMN tablespace_name FORMAT a14
SQL> COLUMN segment_name FORMAT a20
SQL> COLUMN tablespace_name FORMAT a16
SQL> SELECT segment_name, segment_type, tablespace_name, bytes/1024/1024 AS mo
  2  FROM dba_segments WHERE owner = 'HOTEL' AND segment_name LIKE 'ANNEXE%';

SEGMENT_NAME         SEGMENT_TYPE TABLESPACE_NAME          MO
-------------------- ------------ ---------------- ----------
ANNEXE_CHAMBRES      TABLE        ANNEXE_DATA           .0625
ANNEXE_PASSAGES      TABLE        ANNEXE_DATA               5

SQL> COLUMN file_name FORMAT a48
SQL> SELECT file_name, bytes/1024/1024 AS mo, maxbytes/1024/1024 AS max_mo FROM dba_data_files WHERE tablespace_name = 'ANNEXE_DATA';

FILE_NAME                                                MO     MAX_MO
------------------------------------------------ ---------- ----------
/u01/app/oracle/oradata/ORCL/annexe01.dbf                10        100
```

Le fichier était né à 5 Mo, et le voilà qui a pris une marche de plus : `AUTOEXTEND` a fait son travail pendant le chargement, sans que personne s'en aperçoive. L'index, lui, n'apparaît pas dans la liste : il porte un nom généré, `SYS_C` suivi d'un numéro.

::: question
Et si le fichier avait été fixe ?
:::

Vous auriez reçu un `ORA-01653` au milieu du chargement, et les 40 000 lignes auraient été annulées. C'est la panne du chapitre 9.

#### 5. La porte d'entrée

```sqlplus
SQL> BEGIN
  2    DBMS_SERVICE.CREATE_SERVICE(service_name => 'annexe', network_name => 'annexe');
  3    DBMS_SERVICE.START_SERVICE('annexe');
  4  END;
  5  /

PL/SQL procedure successfully completed.
```

```sqlplus
user@pc-admin:~$ sqlplus karim/karim@srv-ora/annexe
Last Successful login time: Mon Dec 28 2026 08:17:03 +00:00

Connected to:
Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Version 19.3.0.0.0

SQL> COLUMN service FORMAT a10
SQL> SELECT SYS_CONTEXT('USERENV', 'SERVICE_NAME') AS service FROM dual;

SERVICE
----------
annexe

SQL> SELECT COUNT(*) AS cabanes FROM hotel.annexe_chambres;

   CABANES
----------
         6
```

Karim entre par le service `annexe` et compte ses six cabanes. Notez qu'il n'a pas fallu toucher au listener : l'instance l'a prévenu elle-même.

::: warning
Un service démarré ainsi ne revient pas tout seul après un redémarrage de la base. Il faut le relancer avec `DBMS_SERVICE.START_SERVICE`. Notez-le dans la procédure de redémarrage de l'hôtel.
:::

#### 6. Le relevé de cinq heures

```sqlplus
SQL> CREATE TABLE hotel.annexe_releves (jour DATE, passages NUMBER) TABLESPACE annexe_data;

Table created.

SQL> CREATE OR REPLACE PROCEDURE hotel.releve_annexe AS
  2  BEGIN
  3    INSERT INTO hotel.annexe_releves SELECT TRUNC(SYSDATE) - 1, COUNT(*) FROM hotel.annexe_passages
  4    WHERE entree >= TRUNC(SYSDATE) - 1 AND entree < TRUNC(SYSDATE);
  5    COMMIT;
  6  END;
  7  /

Procedure created.

SQL> BEGIN
  2    DBMS_SCHEDULER.CREATE_JOB(
  3      job_name        => 'HOTEL.RELEVE_DE_L_ANNEXE',
  4      job_type        => 'STORED_PROCEDURE',
  5      job_action      => 'HOTEL.RELEVE_ANNEXE',
  6      start_date      => SYSTIMESTAMP,
  7      repeat_interval => 'FREQ=DAILY; BYHOUR=5; BYMINUTE=0; BYSECOND=0',
  8      enabled         => TRUE);
  9  END;
  10  /

PL/SQL procedure successfully completed.
```

```sqlplus
SQL> EXEC DBMS_SCHEDULER.RUN_JOB('HOTEL.RELEVE_DE_L_ANNEXE')

PL/SQL procedure successfully completed.

SQL> SELECT * FROM hotel.annexe_releves;

JOUR        PASSAGES
--------- ----------
30-DEC-26        100
```

Cent passages la veille. L'essai immédiat prouve que la procédure marche **et** qu'elle a les droits nécessaires. Les deux raisons qui, sinon, vous auraient réveillé à cinq heures.

#### 7. La panne

```sqlplus
oracle@srv-ora:~$ sqlplus hotel/hotel
Last Successful login time: Mon Dec 28 2026 09:08:03 +00:00

Connected to:
Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Version 19.3.0.0.0

SQL> UPDATE hotel.annexe_chambres SET prix_nuit = 129;

6 rows updated.
```

```sqlplus
oracle@srv-ora:~$ sqlplus hotel/hotel
Last Successful login time: Thu Dec 31 2026 03:01:27 +00:00

Connected to:
Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Version 19.3.0.0.0

SQL> UPDATE hotel.annexe_chambres SET prix_nuit = 139 WHERE chambre_id = 403;
```

Un sablier. Le réflexe : ni redémarrer, ni accuser le réseau. On demande à la base qui attend qui.

```sqlplus
SQL> SET LINESIZE 110
SQL> COLUMN username FORMAT a8
SQL> COLUMN event FORMAT a30
SQL> COLUMN machine FORMAT a10
SQL> COLUMN attend FORMAT a8
SQL> COLUMN bloque FORMAT a8
SQL> SELECT b.username AS bloque, b.sid, b.serial#, b.status, b.machine, a.seconds_in_wait AS secondes, a.event
  2  FROM v$session a JOIN v$session b ON b.sid = a.blocking_session;

BLOQUE          SID    SERIAL# STATUS   MACHINE      SECONDES EVENT
-------- ---------- ---------- -------- ---------- ---------- ------------------------------
HOTEL            37      24050 INACTIVE srv-ora           600 enq: TX - row lock contention
```

Tout est là. La session bloquante est `INACTIVE` depuis un bon moment : quelqu'un a voulu passer **toutes** les cabanes à 129 euros (regardez, il manquait un `WHERE`…) et n'a jamais validé. Dans la vraie vie, vous téléphonez. Ici, c'est vous, et vous vous donnez l'autorisation :

```sqlplus
SQL> ALTER SYSTEM KILL SESSION '37,24050' IMMEDIATE;

System altered.
```

Dans l'autre fenêtre, le sablier disparaît :

```sqlplus
SQL> UPDATE hotel.annexe_chambres SET prix_nuit = 139 WHERE chambre_id = 403;

1 row updated.

SQL> COMMIT;

Commit complete.

SQL> SELECT * FROM hotel.annexe_chambres WHERE chambre_id IN (402, 403);

CHAMBRE_ID CATEGORIE     PRIX_NUIT
---------- ------------ ----------
       402 CABANE              119
       403 CABANE              139
```

La 403 est à 139 euros. Et la 402 est restée à 119 : la modification sans `WHERE` a été annulée avec sa session. Tout le monde l'a échappé belle.

#### 8. Le rapport

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN controle FORMAT a34
SQL> COLUMN resultat FORMAT a20
SQL> SELECT 'Tablespace ANNEXE_DATA' AS controle, status AS resultat FROM dba_tablespaces WHERE tablespace_name = 'ANNEXE_DATA'
  2  UNION ALL
  3  SELECT 'Service annexe', MAX(name) FROM v$active_services WHERE name = 'annexe'
  4  UNION ALL
  5  SELECT 'Releve de 5 heures', state FROM dba_scheduler_jobs WHERE job_name = 'RELEVE_DE_L_ANNEXE'
  6  UNION ALL
  7  SELECT 'Objets invalides', TO_CHAR(COUNT(*)) FROM dba_objects WHERE owner = 'HOTEL' AND status = 'INVALID'
  8  UNION ALL
  9  SELECT 'Sessions bloquees', TO_CHAR(COUNT(*)) FROM v$session WHERE blocking_session IS NOT NULL;

CONTROLE                           RESULTAT
---------------------------------- --------------------
Tablespace ANNEXE_DATA             ONLINE
Service annexe                     annexe
Releve de 5 heures                 SCHEDULED
Objets invalides                   0
Sessions bloquees                  0
```

`UNION ALL` empile les résultats de plusieurs requêtes, pourvu qu'elles aient le même nombre de colonnes et des types compatibles ; d'où les `TO_CHAR` autour des nombres.

Vous pouvez éteindre la lumière du bureau. Au bord de l'étang, les premiers clients posent leurs valises.

### Pour aller plus loin

- Transformez le rapport en script, `controle_annexe.sql`, et rangez-le à côté de `ronde.sh`.
- Planifiez une vérification qui insère dans une table le nombre de sessions bloquées toutes les cinq minutes. Au bout d'une semaine, vous saurez à quelle heure l'hôtel se bloque.
- Écrivez la procédure de démontage de l'annexe, au cas où : arrêter le service, supprimer le job, puis le tablespace. Dans quel ordre ?

### En résumé

- On relève l'état des lieux **avant** d'intervenir.
- Un nouveau besoin = son tablespace, son quota, son service, ses tâches.
- Tout ce qui est automatique s'essaie à la main le jour même.
- Une lenteur soudaine et totale est, une fois sur deux, un verrou.

Vous savez maintenant faire tourner une base. Dans la partie suivante, vous allez apprendre à la faire tourner **vite**.
