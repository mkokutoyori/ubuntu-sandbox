## Le planificateur : DBMS_SCHEDULER

Mme Sapin a une nouvelle lubie : elle veut connaître, chaque matin, le nombre de chambres occupées la nuit précédente. « À deux heures et demie, quand tout le monde dort. Vous n'aurez qu'à mettre un réveil. »

Vous n'allez pas mettre de réveil. Vous allez confier la corvée à quelqu'un qui ne dort jamais : la base elle-même. Elle possède un planificateur de tâches intégré, et vous découvrirez à la fin du chapitre qu'il travaille déjà pour vous depuis le premier jour.

### Qui fait quoi ?

::: question
Il y a déjà `cron` sous Linux. Pourquoi un second planificateur ?
:::

Parce que `cron` ne connaît pas la base. Il lancera votre script même si elle est arrêtée, il ne saura pas si le travail a réussi, et il lui faudra un mot de passe écrit quelque part dans un fichier. Le planificateur d'Oracle, lui, n'a besoin d'aucun mot de passe, il garde l'historique de chaque exécution, et ses travaux sont sauvegardés avec la base.

Le vocabulaire est simple. Un travail planifié s'appelle un **job**. Pour le décrire, il faut répondre à trois questions : **quoi** faire, **quand** commencer, et **à quel rythme** recommencer. Tout passe par un paquet, `DBMS_SCHEDULER`.

### Quoi : une petite procédure

Commençons par le travail lui-même. Une table pour ranger les relevés, et une **procédure**, c'est-à-dire un morceau de programme conservé dans la base sous un nom :

```sqlplus
SQL> CREATE TABLE hotel.occupation (
  2    releve_le       DATE,
  3    chambres_prises NUMBER
  4  );

Table created.

SQL> ALTER USER hotel QUOTA UNLIMITED ON hotel_data;

User altered.

SQL> CREATE OR REPLACE PROCEDURE hotel.photo_occupation AS
  2  BEGIN
  3    INSERT INTO hotel.occupation
  4    SELECT SYSDATE, COUNT(*) FROM hotel.reservations
  5    WHERE TRUNC(SYSDATE) BETWEEN arrivee AND arrivee + nuits - 1;
  6    COMMIT;
  7  END;
  8  /

Procedure created.
```

La procédure insère une ligne avec la date et le nombre de réservations en cours, puis valide. N'oubliez pas ce `COMMIT` : personne ne sera là, à deux heures et demie, pour le taper à sa place.

### Quand et à quel rythme : le job

```sqlplus
SQL> BEGIN
  2    DBMS_SCHEDULER.CREATE_JOB(
  3      job_name        => 'HOTEL.PHOTO_DE_NUIT',
  4      job_type        => 'STORED_PROCEDURE',
  5      job_action      => 'HOTEL.PHOTO_OCCUPATION',
  6      start_date      => SYSTIMESTAMP,
  7      repeat_interval => 'FREQ=DAILY; BYHOUR=2; BYMINUTE=30',
  8      enabled         => TRUE,
  9      comments        => 'taux d''occupation, demande de Mme Sapin');
  10  END;
  11  /

PL/SQL procedure successfully completed.
```

Prenons les paramètres dans l'ordre :

- `job_name` : le nom du travail, et avant le point, son propriétaire. Il s'exécutera avec les droits de `HOTEL` ;
- `job_type` et `job_action` : ce qu'il faut lancer. Ici, une procédure ; on peut aussi donner un bloc PL/SQL (`PLSQL_BLOCK`) ou un programme du système (`EXECUTABLE`) ;
- `start_date` : à partir de maintenant ;
- `repeat_interval` : le rythme. Il se lit presque comme une phrase : fréquence quotidienne, à l'heure 2, à la minute 30 ;
- `enabled => TRUE` : en service immédiatement. Sans cela, le job est créé **éteint**. C'est l'oubli le plus courant du chapitre, et vous le ferez aussi.

Vérifions qu'il attend sagement son heure :

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN job_name FORMAT a16
SQL> COLUMN repeat_interval FORMAT a36
SQL> COLUMN debut FORMAT a16
SQL> COLUMN duree FORMAT a14
SQL> COLUMN status FORMAT a10
SQL> COLUMN errors FORMAT a50
SQL> SELECT job_name, enabled, state, TO_CHAR(next_run_date, 'DD/MM/YYYY HH24:MI') AS prochain, repeat_interval
  2  FROM dba_scheduler_jobs WHERE owner = 'HOTEL';

JOB_NAME         ENABL STATE           PROCHAIN         REPEAT_INTERVAL
---------------- ----- --------------- ---------------- ------------------------------------
PHOTO_DE_NUIT    TRUE  SCHEDULED       29/12/2026 02:30 FREQ=DAILY; BYHOUR=2; BYMINUTE=30
```

`SCHEDULED`, prochaine exécution le 29 à 2 h 30.

### Essayer avant d'aller dormir

Ne découvrez jamais demain matin qu'un job ne marche pas. `RUN_JOB` le lance tout de suite, sous vos yeux :

```sqlplus
SQL> EXEC DBMS_SCHEDULER.RUN_JOB('HOTEL.PHOTO_DE_NUIT')

PL/SQL procedure successfully completed.

SQL> ALTER SESSION SET NLS_DATE_FORMAT = 'DD/MM/YYYY HH24:MI';

Session altered.

SQL> SELECT * FROM hotel.occupation;

RELEVE_LE        CHAMBRES_PRISES
---------------- ---------------
28/12/2026 09:17               4
```

Une ligne dans la table : le travail est fait. S'il y avait eu une erreur, elle se serait affichée ici, dans votre session.

### Le lendemain, et le surlendemain

Laissons passer deux nuits. (Dans le simulateur, avancez l'horloge ; dans la vraie vie, partez en week-end.)

```sqlplus
SQL> ALTER SESSION SET NLS_DATE_FORMAT = 'DD/MM/YYYY HH24:MI';

Session altered.

SQL> SELECT * FROM hotel.occupation ORDER BY releve_le;

RELEVE_LE        CHAMBRES_PRISES
---------------- ---------------
28/12/2026 09:17               4
29/12/2026 02:30               3
30/12/2026 02:30               3
```

Deux nouvelles lignes, prises toutes les deux à 2 h 30 précises. Et le planificateur a tenu son propre registre :

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN job_name FORMAT a16
SQL> COLUMN repeat_interval FORMAT a36
SQL> COLUMN debut FORMAT a16
SQL> COLUMN duree FORMAT a14
SQL> COLUMN status FORMAT a10
SQL> COLUMN errors FORMAT a50
SQL> SELECT TO_CHAR(actual_start_date, 'DD/MM/YYYY HH24:MI') AS debut, status, error#, run_duration AS duree
  2  FROM dba_scheduler_job_run_details
  3  WHERE owner = 'HOTEL' AND job_name = 'PHOTO_DE_NUIT'
  4  ORDER BY log_id;

DEBUT            STATUS         ERROR# DUREE
---------------- ---------- ---------- --------------
28/12/2026 09:17 SUCCEEDED           0 +000 00:00:00
29/12/2026 02:30 SUCCEEDED           0 +000 00:00:00
30/12/2026 02:30 SUCCEEDED           0 +000 00:00:00
```

`DBA_SCHEDULER_JOB_RUN_DETAILS` est la vue à connaître : une ligne par exécution, avec l'heure, le résultat, le numéro d'erreur et la durée. Voilà ce que `cron` ne vous aurait jamais dit.

### Quand un job échoue en silence

Un collègue plein de bonne volonté renomme la table des relevés « pour faire propre » :

```sqlplus
SQL> ALTER TABLE hotel.occupation RENAME TO occupation_2026;

Table altered.
```

Personne ne se plaint. Aucun écran ne devient rouge. La nuit passe, et voici ce qu'il s'est produit :

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN job_name FORMAT a16
SQL> COLUMN repeat_interval FORMAT a36
SQL> COLUMN debut FORMAT a16
SQL> COLUMN duree FORMAT a14
SQL> COLUMN status FORMAT a10
SQL> COLUMN errors FORMAT a50
SQL> SELECT TO_CHAR(actual_start_date, 'DD/MM/YYYY HH24:MI') AS debut, status, error#, errors
  2  FROM dba_scheduler_job_run_details
  3  WHERE owner = 'HOTEL' AND job_name = 'PHOTO_DE_NUIT' AND status <> 'SUCCEEDED';

DEBUT            STATUS         ERROR# ERRORS
---------------- ---------- ---------- --------------------------------------------------
31/12/2026 02:30 FAILED           6575 ORA-06575: Package or function PHOTO_OCCUPATION is
                                        in an invalid state
```

`FAILED`, avec la raison dans la colonne `ERRORS` : la procédure ne trouve plus sa table, elle est devenue invalide. Oracle n'a téléphoné à personne. Un job qui échoue ne réveille pas l'administrateur, il se contente de le noter.

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN job_name FORMAT a16
SQL> COLUMN repeat_interval FORMAT a36
SQL> COLUMN debut FORMAT a16
SQL> COLUMN duree FORMAT a14
SQL> COLUMN status FORMAT a10
SQL> COLUMN errors FORMAT a50
SQL> SELECT job_name, run_count, failure_count, state FROM dba_scheduler_jobs WHERE owner = 'HOTEL';

JOB_NAME          RUN_COUNT FAILURE_COUNT STATE
---------------- ---------- ------------- ---------------
PHOTO_DE_NUIT             3             1 SCHEDULED
```

`FAILURE_COUNT` vaut 1, et l'état est toujours `SCHEDULED` : le planificateur recommencera la nuit prochaine, et la suivante, et encore la suivante, avec le même succès.

::: remember
Un job est muet. C'est à **vous** d'aller chercher les échecs. Ajoutez à votre ronde du matin : `SELECT … FROM dba_scheduler_job_run_details WHERE status <> 'SUCCEEDED'`.
:::

On rend son nom à la table, et on vérifie aussitôt :

```sqlplus
SQL> ALTER TABLE hotel.occupation_2026 RENAME TO occupation;

Table altered.

SQL> EXEC DBMS_SCHEDULER.RUN_JOB('HOTEL.PHOTO_DE_NUIT')

PL/SQL procedure successfully completed.
```

Aucune erreur. Oracle a recompilé la procédure tout seul au moment de l'appeler.

### Le langage des calendriers

`repeat_interval` sait décrire presque n'importe quel rythme. Quelques recettes :

| Expression | Rythme |
|------------|--------|
| `FREQ=HOURLY; BYMINUTE=0` | toutes les heures pile |
| `FREQ=MINUTELY; INTERVAL=15` | tous les quarts d'heure |
| `FREQ=WEEKLY; BYDAY=MON,THU; BYHOUR=6` | le lundi et le jeudi à 6 h |
| `FREQ=MONTHLY; BYMONTHDAY=1; BYHOUR=5` | le premier du mois à 5 h |
| `FREQ=MONTHLY; BYMONTHDAY=-1; BYHOUR=23` | le **dernier** jour du mois à 23 h |

Comment être sûr de ne pas s'être trompé ? En regardant la colonne `NEXT_RUN_DATE` juste après la création du job : si Oracle vous répond mardi alors que vous pensiez jeudi, mieux vaut l'apprendre maintenant. Votre moi du mois prochain vous remerciera.

### Changer, mettre en pause, supprimer

Mme Sapin préfère finalement quatre heures. Inutile de tout recréer :

```sqlplus
SQL> BEGIN
  2    DBMS_SCHEDULER.SET_ATTRIBUTE('HOTEL.PHOTO_DE_NUIT', 'repeat_interval', 'FREQ=DAILY; BYHOUR=4; BYMINUTE=0');
  3  END;
  4  /

PL/SQL procedure successfully completed.

SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN job_name FORMAT a16
SQL> COLUMN repeat_interval FORMAT a36
SQL> COLUMN debut FORMAT a16
SQL> COLUMN duree FORMAT a14
SQL> COLUMN status FORMAT a10
SQL> COLUMN errors FORMAT a50
SQL> SELECT job_name, enabled, TO_CHAR(next_run_date, 'DD/MM/YYYY HH24:MI') AS prochain, repeat_interval
  2  FROM dba_scheduler_jobs WHERE owner = 'HOTEL';

JOB_NAME         ENABL PROCHAIN         REPEAT_INTERVAL
---------------- ----- ---------------- ------------------------------------
PHOTO_DE_NUIT    TRUE  31/12/2026 04:00 FREQ=DAILY; BYHOUR=4; BYMINUTE=0
```

Le changement s'applique à la prochaine exécution. Et pendant les travaux de la semaine prochaine, on met le job en pause plutôt que de le supprimer :

```sqlplus
SQL> EXEC DBMS_SCHEDULER.DISABLE('HOTEL.PHOTO_DE_NUIT')

PL/SQL procedure successfully completed.

SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN job_name FORMAT a16
SQL> COLUMN repeat_interval FORMAT a36
SQL> COLUMN debut FORMAT a16
SQL> COLUMN duree FORMAT a14
SQL> COLUMN status FORMAT a10
SQL> COLUMN errors FORMAT a50
SQL> SELECT job_name, enabled, state FROM dba_scheduler_jobs WHERE owner = 'HOTEL';

JOB_NAME         ENABL STATE
---------------- ----- ---------------
PHOTO_DE_NUIT    FALSE DISABLED

SQL> EXEC DBMS_SCHEDULER.ENABLE('HOTEL.PHOTO_DE_NUIT')

PL/SQL procedure successfully completed.
```

`DISABLE`, puis `ENABLE` pour le remettre en service. Pour s'en débarrasser tout à fait, il y a `DBMS_SCHEDULER.DROP_JOB`.

### Les travaux qu'Oracle fait sans vous

Le planificateur n'a pas attendu votre arrivée. Chaque nuit, Oracle fait son propre ménage :

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN client_name FORMAT a34
SQL> SELECT client_name, status FROM dba_autotask_client ORDER BY client_name;

CLIENT_NAME                        STATUS
---------------------------------- --------
auto optimizer stats collection    ENABLED
auto space advisor                 ENABLED
sql tuning advisor                 ENABLED
```

Trois tâches automatiques : la collecte des statistiques de l'optimiseur (nous en parlerons au chapitre 18, elle est essentielle), un conseiller qui cherche la place perdue (souvenez-vous des tables trouées du chapitre 10), et un conseiller qui examine les requêtes les plus lourdes.

Elles ne tournent pas n'importe quand, mais pendant des **fenêtres de maintenance** :

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN window_name FORMAT a18
SQL> COLUMN repeat_interval FORMAT a56
SQL> COLUMN duration FORMAT a14
SQL> SELECT window_name, repeat_interval, duration FROM dba_scheduler_windows WHERE enabled = 'TRUE';

WINDOW_NAME        REPEAT_INTERVAL                                          DURATION
------------------ -------------------------------------------------------- --------------
MONDAY_WINDOW      freq=daily;byday=MON;byhour=22;byminute=0; bysecond=0    +000 04:00:00
TUESDAY_WINDOW     freq=daily;byday=TUE;byhour=22;byminute=0; bysecond=0    +000 04:00:00
WEDNESDAY_WINDOW   freq=daily;byday=WED;byhour=22;byminute=0; bysecond=0    +000 04:00:00
THURSDAY_WINDOW    freq=daily;byday=THU;byhour=22;byminute=0; bysecond=0    +000 04:00:00
FRIDAY_WINDOW      freq=daily;byday=FRI;byhour=22;byminute=0; bysecond=0    +000 04:00:00
SATURDAY_WINDOW    freq=daily;byday=SAT;byhour=6;byminute=0; bysecond=0     +000 20:00:00
SUNDAY_WINDOW      freq=daily;byday=SUN;byhour=6;byminute=0; bysecond=0     +000 20:00:00

7 rows selected.
```

En semaine, de 22 heures à 2 heures du matin ; le week-end, à partir de 6 heures et pour vingt heures.

::: warning
Ces horaires supposent que votre base se repose la nuit. Un hôtel en ville, oui. Un site de vente qui sert le monde entier, ou une base dont les gros traitements démarrent à 22 h 05, beaucoup moins. Si « tout est lent vers dix heures du soir », vous savez maintenant où regarder.
:::

### À vous de jouer

Les relevés vont s'accumuler pendant des années, et l'hôtel n'a besoin que des douze derniers mois.

1. Écrivez une procédure `hotel.menage_occupation` qui supprime les relevés de plus de 365 jours.
2. Planifiez-la le premier de chaque mois à 5 heures, sous le nom `MENAGE_DU_MOIS`.
3. Essayez-la sans attendre, puis vérifiez l'historique et la date de la prochaine exécution.

#### Correction

```sqlplus
SQL> CREATE OR REPLACE PROCEDURE hotel.menage_occupation AS
  2  BEGIN
  3    DELETE FROM hotel.occupation WHERE releve_le < SYSDATE - 365;
  4    COMMIT;
  5  END;
  6  /

Procedure created.

SQL> BEGIN
  2    DBMS_SCHEDULER.CREATE_JOB(
  3      job_name        => 'HOTEL.MENAGE_DU_MOIS',
  4      job_type        => 'STORED_PROCEDURE',
  5      job_action      => 'HOTEL.MENAGE_OCCUPATION',
  6      start_date      => SYSTIMESTAMP,
  7      repeat_interval => 'FREQ=MONTHLY; BYMONTHDAY=1; BYHOUR=5; BYMINUTE=0',
  8      enabled         => TRUE);
  9  END;
  10  /

PL/SQL procedure successfully completed.
```

```sqlplus
SQL> EXEC DBMS_SCHEDULER.RUN_JOB('HOTEL.MENAGE_DU_MOIS')

PL/SQL procedure successfully completed.

SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN job_name FORMAT a16
SQL> COLUMN repeat_interval FORMAT a36
SQL> COLUMN debut FORMAT a16
SQL> COLUMN duree FORMAT a14
SQL> COLUMN status FORMAT a10
SQL> COLUMN errors FORMAT a50
SQL> SELECT job_name, state, TO_CHAR(next_run_date, 'DD/MM/YYYY HH24:MI') AS prochain FROM dba_scheduler_jobs WHERE owner = 'HOTEL' ORDER BY job_name;

JOB_NAME         STATE           PROCHAIN
---------------- --------------- ----------------
MENAGE_DU_MOIS   SCHEDULED       01/01/2027 05:00
PHOTO_DE_NUIT    SCHEDULED       31/12/2026 04:00

SQL> SELECT job_name, status FROM dba_scheduler_job_run_details WHERE owner = 'HOTEL' AND job_name = 'MENAGE_DU_MOIS';

JOB_NAME         STATUS
---------------- ----------
MENAGE_DU_MOIS   SUCCEEDED
```

Prochaine exécution le premier janvier à 5 heures. Vous, vous dormirez. C'est tout l'intérêt.

### En résumé

- Un **job** répond à trois questions : quoi (`job_type`, `job_action`), quand (`start_date`), à quel rythme (`repeat_interval`).
- Sans `enabled => TRUE`, un job est créé éteint.
- `RUN_JOB` l'essaie immédiatement. `NEXT_RUN_DATE` montre si le calendrier a été compris comme vous le pensiez.
- Un job qui échoue ne prévient personne : c'est à vous de consulter l'historique.
- Oracle a ses propres tâches de nuit, dans des **fenêtres de maintenance**.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| les jobs, leur état, leur prochaine exécution | `DBA_SCHEDULER_JOBS` |
| l'historique et les erreurs | `DBA_SCHEDULER_JOB_RUN_DETAILS` |
| les jobs qui tournent en ce moment | `DBA_SCHEDULER_RUNNING_JOBS` |
| les tâches automatiques d'Oracle | `DBA_AUTOTASK_CLIENT` |
| les fenêtres de maintenance | `DBA_SCHEDULER_WINDOWS` |
