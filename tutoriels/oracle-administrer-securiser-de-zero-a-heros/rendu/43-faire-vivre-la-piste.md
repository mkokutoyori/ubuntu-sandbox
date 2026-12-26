## Faire vivre la piste d'audit

Un cambrioleur prévoyant entre, prend les bijoux, puis monte à l'étage et emporte aussi le magnétoscope. Plus d'images, plus d'histoire.

Notre piste d'audit a exactement ce défaut : elle est rangée dans la base qu'elle surveille. Elle a aussi un défaut plus banal. Elle grossit, tous les jours, sans jamais maigrir.

Trois questions, donc, pour ce chapitre : où la ranger, où en garder un double, et quand jeter ?

### Lui donner sa propre étagère

```sqlplus
SQL> SELECT COUNT(*) FROM unified_audit_trail;

  COUNT(*)
----------
       191

SQL> SET LINESIZE 100
SQL> COLUMN parameter_name FORMAT a22
SQL> COLUMN parameter_value FORMAT a18
SQL> COLUMN audit_trail FORMAT a22
SQL> SELECT parameter_name, parameter_value, audit_trail
  2  FROM dba_audit_mgmt_config_params
  3  WHERE audit_trail = 'UNIFIED AUDIT TRAIL';

PARAMETER_NAME         PARAMETER_VALUE    AUDIT_TRAIL
---------------------- ------------------ ----------------------
DB AUDIT TABLESPACE    SYSAUX             UNIFIED AUDIT TRAIL
AUDIT WRITE MODE       QUEUED WRITE MODE  UNIFIED AUDIT TRAIL
AUDIT FILE MAX SIZE    10000              UNIFIED AUDIT TRAIL
AUDIT FILE MAX AGE     5                  UNIFIED AUDIT TRAIL
```

La piste habite dans `SYSAUX`, avec les relevés AWR et bien d'autres choses. Si elle remplit la pièce, elle gêne tout le monde. Offrons-lui son tablespace :

```sqlplus
SQL> CREATE TABLESPACE audit_data
  2    DATAFILE '/u01/app/oracle/oradata/ORCL/audit01.dbf'
  3    SIZE 50M AUTOEXTEND ON NEXT 50M MAXSIZE 2G;

Tablespace created.

SQL> BEGIN
  2    DBMS_AUDIT_MGMT.SET_AUDIT_TRAIL_LOCATION(
  3      DBMS_AUDIT_MGMT.AUDIT_TRAIL_UNIFIED, 'AUDIT_DATA');
  4  END;
  5  /

PL/SQL procedure successfully completed.

SQL> SELECT parameter_value FROM dba_audit_mgmt_config_params
  2  WHERE parameter_name = 'DB AUDIT TABLESPACE'
  3    AND audit_trail = 'UNIFIED AUDIT TRAIL';

PARAMETER_VALUE
--------------------------------------------------------------------------------
AUDIT_DATA
```

Le paquet `DBMS_AUDIT_MGMT` est l'outil officiel pour tout ce qui touche à la piste. Retenez son nom, c'est le seul qui ait le droit d'y toucher.

::: info
La table est découpée en **partitions**, une par mois. Le changement vaut pour les prochaines : les mois déjà écrits restent dans `SYSAUX`. Faites-le donc tôt.

Notez aussi le `MAXSIZE 2G`. Une étagère finie se remarque quand elle est pleine, une étagère infinie remplit le disque.
:::

### Un double, dans une autre pièce

Voici le geste le plus important du chapitre. Chaque ligne d'audit va partir, au moment où elle est écrite, vers une autre machine : `SRV-COFFRE`. Un intrus devenu maître de `SRV-ORA` pourra casser ce qu'il veut, les lignes déjà parties ne reviendront pas.

Nous n'allons rien inventer. Tout serveur Linux a un service de journaux, **rsyslog**, qui sait recevoir et transmettre des messages. Chaque message porte une étiquette, par exemple `local5`, l'une des huit laissées libres pour nos usages.

Sur `SRV-COFFRE`, en `root`, on ouvre la boîte aux lettres :

```console
root@srv-coffre:~# cat > /etc/rsyslog.d/10-audit-oracle.conf <<'FIN'
module(load="imudp")
input(type="imudp" port="514")
local5.*  /var/log/audit-oracle.log
FIN
root@srv-coffre:~# systemctl restart rsyslog
root@srv-coffre:~# ss -lun | grep --color=never 514
UNCONN 0      0            0.0.0.0:514       0.0.0.0:*
UNCONN 0      0               [::]:514          [::]:*
```

On écoute sur le port 514, et ce qui porte l'étiquette `local5` va dans son propre fichier. Sur `SRV-ORA`, on expédie tout ce qui porte cette étiquette :

```console
root@srv-ora:~# echo 'local5.*  @192.168.60.30:514' > /etc/rsyslog.d/60-audit-oracle.conf
root@srv-ora:~# systemctl restart rsyslog
root@srv-ora:~# logger -p local5.notice 'essai de liaison'
```

Le `@` veut dire « vers cette machine ». La lettre d'essai est-elle arrivée ?

```console
root@srv-coffre:~# cat /var/log/audit-oracle.log
Dec 28 08:05:15 srv-ora root: essai de liaison
```

Le tuyau est posé. Reste à y brancher Oracle. Un seul paramètre, mais il ne se lit qu'au démarrage, d'où le redémarrage (à faire à une heure calme, vous connaissez la chanson) :

```sqlplus
SQL> ALTER SYSTEM SET unified_audit_systemlog = 'LOCAL5.NOTICE' SCOPE = SPFILE;

System altered.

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
SQL> SHOW PARAMETER unified_audit_systemlog

NAME                                 TYPE        VALUE
------------------------------------ ----------- ------------------------------
unified_audit_systemlog              string      LOCAL5.NOTICE
SQL> SELECT COUNT(carte) FROM hotel.clients;

COUNT(CARTE)
------------
           6
```

Le dernier `SELECT` n'est pas là pour décorer : après chaque redémarrage, on vérifie que le coffre des clés s'est bien rouvert et que les cartes se lisent.

### Le magnétoscope est à l'abri

Jouons le mauvais rôle. L'intrus est devenu `SYS`. Il est malin : il éteint la caméra, lit, puis la rallume.

```sqlplus
SQL> NOAUDIT POLICY lecture_clients;

Noaudit succeeded.

SQL> SELECT carte FROM hotel.clients WHERE nom LIKE 'A%';

CARTE
-------------------
4970-1012-3456-7890

SQL> AUDIT POLICY lecture_clients EXCEPT appli;

Audit succeeded.
```

Et sur `SRV-COFFRE` ?

```console
root@srv-coffre:~# grep --color=never -o 'DBUSER.*' /var/log/audit-oracle.log | tail -n 4
DBUSER:"SYS" CURUSER:"SYS" ACTION:"31" RETCODE:"0" SCHEMA:"SYS" OBJNAME:"LECTURE_CLIENTS"
DBUSER:"SYS" CURUSER:"SYS" ACTION:"3" RETCODE:"0" SCHEMA:"HOTEL" OBJNAME:"CLIENTS"
DBUSER:"SYS" CURUSER:"SYS" ACTION:"30" RETCODE:"0" SCHEMA:"SYS" OBJNAME:"LECTURE_CLIENTS"
DBUSER:"SYS" CURUSER:"SYS" ACTION:"101" RETCODE:"0" SCHEMA:"" OBJNAME:""
root@srv-coffre:~# ls -l /var/log/audit-oracle.log
-rw-r----- 1 syslog adm 2534 Dec 28 08:05 /var/log/audit-oracle.log
```

Lisez les trois premières lignes de haut en bas. La caméra éteinte, la lecture, la caméra rallumée : tout y est. La lecture aussi, car notre politique `GESTES_SYS` veillait toujours. L'intrus ne connaissait pas toutes les caméras.

Les actions sont des numéros. La vue `AUDIT_ACTIONS` les traduit :

```sqlplus
SQL> SELECT action, name FROM audit_actions
  2  WHERE action IN (3, 30, 31, 43, 100, 101) ORDER BY 1;

    ACTION NAME
---------- ----------------------------
         3 SELECT
        30 AUDIT OBJECT
        31 NOAUDIT OBJECT
        43 ALTER USER
       100 LOGON
       101 LOGOFF

6 rows selected.
```

Et le fichier appartient au compte `syslog` de `SRV-COFFRE`, une machine où ni `oracle` ni les administrateurs de la base n'ont d'accès. C'est cette séparation qui fait la solidité du dispositif, bien plus que le logiciel.

::: warning
Le message envoyé est court : qui, quoi, sur quel objet, quel résultat. Le texte de la requête n'y est pas.

Et notre envoi est en UDP, comme une carte postale : si `SRV-COFFRE` est éteint, elle est perdue, et n'importe qui peut la lire en route. En production, on utilise TCP (`@@` au lieu de `@`) avec TLS.
:::

### Archiver, puis jeter

Combien de temps garder ? Ce n'est pas à vous d'en décider seul. La loi, votre contrat d'assurance ou les règles des cartes bancaires fixent souvent une durée. Posez la question avant de jeter.

La méthode tient en trois temps, toujours dans cet ordre : **copier, dater, purger**.

On copie d'abord :

```sqlplus
SQL> CREATE TABLE archives.piste_audit AS
  2    SELECT event_timestamp, dbusername, userhost, action_name,
  3           object_schema, object_name, return_code, unified_audit_policies
  4    FROM unified_audit_trail;

Table created.

SQL> SELECT COUNT(*) FROM archives.piste_audit;

  COUNT(*)
----------
       229
```

Puis on indique jusqu'où l'archive est sûre, et on purge jusque-là, pas plus loin :

```sqlplus
SQL> DECLARE
  2    derniere TIMESTAMP;
  3  BEGIN
  4    SELECT MAX(event_timestamp) INTO derniere FROM archives.piste_audit;
  5    DBMS_AUDIT_MGMT.SET_LAST_ARCHIVE_TIMESTAMP(
  6      DBMS_AUDIT_MGMT.AUDIT_TRAIL_UNIFIED, derniere);
  7    DBMS_AUDIT_MGMT.CLEAN_AUDIT_TRAIL(
  8      DBMS_AUDIT_MGMT.AUDIT_TRAIL_UNIFIED, use_last_arch_timestamp => TRUE);
  9  END;
 10  /

PL/SQL procedure successfully completed.

SQL> SELECT COUNT(*) FROM unified_audit_trail;

  COUNT(*)
----------
       228

SQL> SET LINESIZE 100
SQL> COLUMN dbusername FORMAT a10
SQL> COLUMN action_name FORMAT a12
SQL> COLUMN object_name FORMAT a16
SQL> SELECT dbusername, action_name, object_name FROM unified_audit_trail
  2  WHERE object_name = 'DBMS_AUDIT_MGMT';

DBUSERNAME ACTION_NAME  OBJECT_NAME
---------- ------------ ----------------
SYS        EXECUTE      DBMS_AUDIT_MGMT
SYS        EXECUTE      DBMS_AUDIT_MGMT
```

`SET_LAST_ARCHIVE_TIMESTAMP` pose un marque-page : « tout ce qui précède est archivé ». `CLEAN_AUDIT_TRAIL` ne supprime que ce qui est avant le marque-page.

Remarquez la dernière réponse : la purge a laissé sa propre trace. Pas moyen de faire le ménage en cachette ! Oracle note d'office tout usage de ce paquet, sans la moindre politique.

::: question
**Et si j'oublie le marque-page ?**

Avec `use_last_arch_timestamp => TRUE`, rien n'est supprimé. Avec `FALSE`, **tout** l'est, archivé ou non. Vous devinez lequel écrire.
:::

### Le ménage automatique

La purge peut être confiée à un job, comme au chapitre 15. `DBMS_AUDIT_MGMT` le crée lui-même :

```sqlplus
SQL> BEGIN
  2    DBMS_AUDIT_MGMT.CREATE_PURGE_JOB(
  3      audit_trail_type           => DBMS_AUDIT_MGMT.AUDIT_TRAIL_UNIFIED,
  4      audit_trail_purge_interval => 24,
  5      audit_trail_purge_name     => 'MENAGE_AUDIT',
  6      use_last_arch_timestamp    => TRUE);
  7  END;
  8  /

PL/SQL procedure successfully completed.

SQL> SET LINESIZE 100
SQL> COLUMN job_name FORMAT a14
SQL> COLUMN job_frequency FORMAT a24
SQL> COLUMN audit_trail FORMAT a20
SQL> SELECT job_name, job_status, audit_trail, job_frequency
  2  FROM dba_audit_mgmt_cleanup_jobs;

JOB_NAME       JOB_STAT AUDIT_TRAIL          JOB_FREQUENCY
-------------- -------- -------------------- ------------------------
MENAGE_AUDIT   ENABLED  UNIFIED AUDIT TRAIL  FREQ=HOURLY;INTERVAL=24
```

Toutes les vingt-quatre heures, il purge ce qui précède le marque-page. Mais il ne déplace **pas** le marque-page ! C'est à votre script d'archivage de le faire, une fois la copie vérifiée. Si l'archivage tombe en panne, le ménage n'a plus rien à jeter : la piste grossit, mais rien n'est perdu. C'est la bonne façon de tomber en panne.

### À vous de jouer

La piste de l'audit fin (chapitre 42) contient un numéro de carte en clair. Archivez-en l'essentiel, sans les valeurs, puis videz-la. Son petit nom est `AUDIT_TRAIL_FGA_STD`. Attention, elle vous opposera une petite résistance.

::: question
**Correction**

Foncer ne marche pas :

```sqlplus
SQL> EXEC DBMS_AUDIT_MGMT.CLEAN_AUDIT_TRAIL(DBMS_AUDIT_MGMT.AUDIT_TRAIL_FGA_STD, FALSE)
BEGIN DBMS_AUDIT_MGMT.CLEAN_AUDIT_TRAIL(DBMS_AUDIT_MGMT.AUDIT_TRAIL_FGA_STD, FALSE); END;

*
ERROR at line 1:
ORA-46258: Cleanup not initialized for the audit trail
ORA-06512: at line 1
```

Les pistes de l'ancienne génération doivent être *préparées* une fois au nettoyage, avec `INIT_CLEANUP`. Le nombre est l'intervalle prévu entre deux ménages, en heures.

```sqlplus
SQL> CREATE TABLE archives.piste_fine AS
  2    SELECT timestamp, db_user, policy_name, object_name FROM dba_fga_audit_trail;

Table created.

SQL> EXEC DBMS_AUDIT_MGMT.INIT_CLEANUP(DBMS_AUDIT_MGMT.AUDIT_TRAIL_FGA_STD, 24)

PL/SQL procedure successfully completed.

SQL> EXEC DBMS_AUDIT_MGMT.CLEAN_AUDIT_TRAIL(DBMS_AUDIT_MGMT.AUDIT_TRAIL_FGA_STD, FALSE)

PL/SQL procedure successfully completed.

SQL> SELECT COUNT(*) FROM dba_fga_audit_trail;

  COUNT(*)
----------
         0

SQL> SELECT COUNT(*) FROM archives.piste_fine;

  COUNT(*)
----------
         7
```

Le numéro a disparu de la piste, et l'archive sait toujours qui a regardé, et quand. Nous n'avions gardé ni `SQL_TEXT` ni `SQL_BIND`.
:::

::: remember
**Une piste d'audit vit ailleurs que dans ce qu'elle surveille.** Un double part aussitôt vers une machine que l'administrateur de la base ne maîtrise pas. Et l'on ne purge que ce qui est archivé.
:::

### En résumé

| Vous cherchez… | Regardez… |
|----------------|-----------|
| où est rangée la piste, et ses réglages | `DBA_AUDIT_MGMT_CONFIG_PARAMS` |
| jusqu'où l'archive est sûre | `DBA_AUDIT_MGMT_LAST_ARCH_TS` |
| les jobs de ménage | `DBA_AUDIT_MGMT_CLEANUP_JOBS` |
| les ménages déjà faits (anciennes pistes) | `DBA_AUDIT_MGMT_CLEAN_EVENTS` |
| ce que veut dire un numéro d'action | `AUDIT_ACTIONS` |
| l'envoi vers rsyslog | paramètre `UNIFIED_AUDIT_SYSTEMLOG` |

Nous savons qui entre et ce qu'il fait. Mais une serrure connue pour être défectueuse reste une serrure défectueuse, même filmée. Il est temps de parler des correctifs.
