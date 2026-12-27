## Le journal d'alerte et le diagnostic

« Il s'est passé quelque chose cette nuit, mais je ne sais pas quoi. »

Cette phrase, vous l'entendrez souvent, et vous la prononcerez aussi. Heureusement, la base de données tient un journal intime. Elle y raconte tout : ses réveils, ses travaux, ses petites contrariétés et ses grosses colères. Ce chapitre vous apprend à le lire, à y chercher vite, et à ne plus jamais commencer une enquête par une supposition.

### Le cahier de nuit

À l'hôtel, le veilleur tient un cahier : « 23 h 10, livraison du boulanger. 2 h 40, alarme de la chaufferie, coupée. » Celui d'Oracle s'appelle le **journal d'alerte** (*alert log*). Il est unique, il est en texte, et il grandit toujours par la fin.

Où est-il ? La base le sait :

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN name FORMAT a22
SQL> COLUMN value FORMAT a66
SQL> SELECT name, value FROM v$diag_info;

NAME                   VALUE
---------------------- ------------------------------------------------------------------
Diag Enabled           TRUE
ADR Base               /u01/app/oracle
ADR Home               /u01/app/oracle/diag/rdbms/orcl/ORCL
Diag Trace             /u01/app/oracle/diag/rdbms/orcl/ORCL/trace
Diag Alert             /u01/app/oracle/diag/rdbms/orcl/ORCL/alert
Diag Incident          /u01/app/oracle/diag/rdbms/orcl/ORCL/incident
Diag Cdump             /u01/app/oracle/diag/rdbms/orcl/ORCL/cdump
Health Monitor         /u01/app/oracle/diag/rdbms/orcl/ORCL/hm
Default Trace File     /u01/app/oracle/diag/rdbms/orcl/ORCL/trace/ORCL_ora_99.trc
Active Problem Count   0
Active Incident Count  0
ORACLE_HOME            /u01/app/oracle/product/19c/dbhome_1

12 rows selected.
```

Tout part de `ADR Base`. L'**ADR** (*Automatic Diagnostic Repository*) est l'armoire où Oracle range tout ce qui sert au diagnostic, dans une arborescence toujours identique, d'une base à l'autre :

- `Diag Trace` : le répertoire qui contient le journal d'alerte, `alert_ORCL.log`, et les fichiers de trace ;
- `Diag Alert` : le même journal, en version XML, pour les outils ;
- `Diag Incident` : les dossiers des accidents graves ;
- `Active Problem Count` et `Active Incident Count` : les deux chiffres à regarder en premier. Zéro et zéro, la nuit a été calme.

::: remember
Le répertoire se retrouve toujours avec `SELECT value FROM v$diag_info WHERE name = 'Diag Trace'`. Ne l'apprenez pas par cœur, apprenez la question.
:::

### Première lecture

On commence par la fin, avec `tail` :

```console
oracle@srv-ora:~$ tail -n 15 /u01/app/oracle/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log
Completed: ALTER DATABASE ADD LOGFILE MEMBER '/u01/app/oracle/fast_recovery_area/redo02b.log' TO GROUP 2
ALTER DATABASE ADD LOGFILE MEMBER '/u01/app/oracle/fast_recovery_area/redo03b.log' TO GROUP 3
Completed: ALTER DATABASE ADD LOGFILE MEMBER '/u01/app/oracle/fast_recovery_area/redo03b.log' TO GROUP 3
ALTER DATABASE ADD LOGFILE MEMBER '/u01/app/oracle/fast_recovery_area/redo04b.log' TO GROUP 4
Completed: ALTER DATABASE ADD LOGFILE MEMBER '/u01/app/oracle/fast_recovery_area/redo04b.log' TO GROUP 4
Started service reception/reception/reception
Started service compta/compta/compta
2026-12-28T08:49:01.000000+00:00
Process termination requested for pid 101 [source = rdbms], [info = 2] [request issued by pid: 128, uid: 54321]
KILL SESSION for sid=(26, 17302):
  Reason = alter system kill session
  Mode = KILL HARD SAFE -/-/-
  Requestor = USER (orapid = 14, ospid = 128, inst = 1)
  Owner = Process: USER (orapid = 12, ospid = 101)
  Result = ORA-0
```

Si vous avez suivi les chapitres précédents, vous reconnaissez vos propres gestes ! Chaque instruction qui touche à la structure de la base y laisse deux lignes : l'instruction, puis `Completed:` si elle a réussi. Et quand elle échoue, `signalled during:` précédé du numéro de l'erreur.

::: info
Dans la vraie vie, gardez une fenêtre ouverte avec `tail -f` sur ce fichier pendant toute opération délicate. Les lignes s'y ajoutent sous vos yeux, et le journal en dit souvent plus que la réponse affichée à l'écran.
:::

### Quatre questions, quatre recherches

Un journal de plusieurs années fait des centaines de milliers de lignes. On ne le lit pas, on l'interroge.

**La base a-t-elle redémarré, et combien de fois ?**

```console
oracle@srv-ora:~$ grep -n "Starting ORACLE instance" /u01/app/oracle/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log
2:Starting ORACLE instance (normal)
19:Starting ORACLE instance (normal)
36:Starting ORACLE instance (normal)
```

Le nombre au début de chaque ligne est son numéro dans le fichier. Si un matin vous trouvez ici un démarrage que personne n'a demandé, vous tenez le début de votre enquête.

**Qui a changé un réglage ?** Ou du moins, quel réglage a été changé :

```console
oracle@srv-ora:~$ grep "ALTER SYSTEM SET" /u01/app/oracle/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log
ALTER SYSTEM SET open_cursors=500 COMMENT='logiciel de caisse' SCOPE=BOTH;
ALTER SYSTEM SET job_queue_processes=20 SCOPE=MEMORY;
ALTER SYSTEM SET processes=400 SCOPE=SPFILE;
ALTER SYSTEM SET sga_max_size=1G SCOPE=SPFILE;
ALTER SYSTEM SET sga_target=8G SCOPE=SPFILE;
ALTER SYSTEM SET undo_retention=3600 COMMENT='corrections de la reception' SCOPE=BOTH;
```

Voilà toute l'histoire du chapitre 8, avec nos commentaires, nos portées, et même notre gaffe de 8 Go. Le jour où l'on vous jure que « personne n'a rien touché », c'est ici que vous vérifiez.

**Y a-t-il eu des erreurs ?** Provoquons-en une. Mme Sapin fait compter les cacahuètes des minibars, dans un tablespace beaucoup trop petit :

```sqlplus
SQL> CREATE TABLESPACE minibar DATAFILE '/u01/app/oracle/oradata/ORCL/minibar01.dbf' SIZE 2M;

Tablespace created.

SQL> CREATE TABLE sys.minibar_journal (texte VARCHAR2(200)) TABLESPACE minibar;

Table created.

SQL> INSERT INTO sys.minibar_journal SELECT RPAD('cacahuetes', 200, '.') FROM dual CONNECT BY LEVEL <= 20000;
INSERT INTO sys.minibar_journal SELECT RPAD('cacahuetes', 200, '.') FROM dual CONNECT BY LEVEL <= 20000
                *
ERROR at line 1:
ORA-01653: unable to extend table SYS.MINIBAR_JOURNAL by 128 in tablespace
MINIBAR
```

L'utilisateur a vu l'erreur à l'écran. Il a peut-être cliqué sur « OK » sans la lire. Le journal, lui, l'a notée :

```console
oracle@srv-ora:~$ grep -B 1 "ORA-" /u01/app/oracle/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log | tail -n 8
ALTER DATABASE DROP LOGFILE GROUP          2
ORA-1623 signalled during: ALTER DATABASE DROP LOGFILE GROUP          2...
--
  Owner = Process: USER (orapid = 12, ospid = 101)
  Result = ORA-0
--
2026-12-28T09:23:25.000000+00:00
ORA-1653: unable to extend table SYS.MINIBAR_JOURNAL by 128 in tablespace MINIBAR
```

L'option `-B 1` de `grep` ajoute la ligne qui précède chaque résultat : l'instruction fautive, ou la date.

::: warning
Regardez bien l'orthographe. À l'écran, l'erreur s'appelait `ORA-01653`, avec cinq chiffres ; dans le journal, `ORA-1653`, sans le zéro. Si vous cherchez la première forme, vous ne trouverez rien et vous conclurez, à tort, que tout va bien. Cherchez `ORA-` tout court.
:::

**Que veut dire ce numéro ?** Oracle fournit un petit dictionnaire, `oerr` :

```console
oracle@srv-ora:~$ oerr ora 1653
01653, 00000, "unable to extend table %s.%s by %s in tablespace %s"
// *Cause:  Failed to allocate an extent of the required number of blocks for
//          a table segment in the tablespace indicated.
// *Action: Use ALTER TABLESPACE ADD DATAFILE statement to add one or more
//          files to the tablespace indicated.
```

`Cause`, puis `Action`. La réponse n'est pas toujours aussi limpide que celle-ci, mais elle est toujours meilleure qu'un forum de 2004.

### Lire le journal en SQL

Vous n'avez pas toujours un accès au serveur. La vue `V$DIAG_ALERT_EXT` donne le même contenu depuis SQL\*Plus, et avec elle, tout ce que vous savez faire en SQL : trier, filtrer, compter.

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN quand FORMAT a17
SQL> COLUMN message_text FORMAT a78 WORD_WRAPPED
SQL> SELECT TO_CHAR(originating_timestamp, 'DD/MM HH24:MI:SS') AS quand, message_text
  2  FROM v$diag_alert_ext
  3  WHERE message_text LIKE '%ORA-%'
  4  ORDER BY originating_timestamp DESC FETCH FIRST 3 ROWS ONLY;

QUAND             MESSAGE_TEXT
----------------- ------------------------------------------------------------------------------
28/12 09:23:25    ORA-1653: unable to extend table SYS.MINIBAR_JOURNAL by 128 in tablespace
                  MINIBAR

28/12 08:49:01    KILL SESSION for sid=(26, 17302):
                  Reason = alter system kill session
                  Mode = KILL HARD SAFE -/-/-
                  Requestor = USER (orapid = 14, ospid = 128, inst = 1)
                  Owner = Process: USER (orapid = 12, ospid = 101)
                  Result = ORA-0

28/12 08:17:03    ORA-1623 signalled during: ALTER DATABASE DROP LOGFILE GROUP          2...
```

Les trois dernières erreurs, de la plus récente à la plus ancienne. Remplacez le filtre par une date et vous répondrez à « que s'est-il passé entre deux et trois heures du matin ? ».

### adrci, le bibliothécaire

L'ADR contient plus que le journal, et il a son propre outil, `adrci`. Il commence par vous demander de quelle « maison » (*home*) vous voulez parler, car la base et le listener ont chacun la leur :

```console
oracle@srv-ora:~$ adrci exec="show homes"
ADR Homes:
diag/rdbms/orcl/ORCL
diag/tnslsnr/srv-ora/listener
```

On en choisit une, et on demande par exemple les dernières lignes du journal :

```console
oracle@srv-ora:~$ adrci exec="set home diag/rdbms/orcl/ORCL; show alert -tail 5"
2026-12-28 08:49:01.000000 +00:00
Process termination requested for pid 101 [source = rdbms], [info = 2] [request issued by pid: 128, uid: 54321]
KILL SESSION for sid=(26, 17302):
  Reason = alter system kill session
  Mode = KILL HARD SAFE -/-/-
  Requestor = USER (orapid = 14, ospid = 128, inst = 1)
  Owner = Process: USER (orapid = 12, ospid = 101)
  Result = ORA-0
2026-12-28 09:23:01.000000 +00:00
CREATE TABLESPACE minibar DATAFILE '/u01/app/oracle/oradata/ORCL/minibar01.dbf' SIZE 2M
Completed: CREATE TABLESPACE minibar DATAFILE '/u01/app/oracle/oradata/ORCL/minibar01.dbf' SIZE 2M
2026-12-28 09:23:25.000000 +00:00
ORA-1653: unable to extend table SYS.MINIBAR_JOURNAL by 128 in tablespace MINIBAR
```

Mais son vrai talent est ailleurs. Quand Oracle rencontre une erreur interne, un défaut qui n'est pas de votre fait, comme `ORA-00600` ou `ORA-07445`, il ouvre un **incident** : un dossier complet avec tout ce qu'il savait à cet instant. `adrci` les liste :

```console
oracle@srv-ora:~$ adrci exec="set home diag/rdbms/orcl/ORCL; show incident"
ADR Home = /u01/app/oracle/diag/rdbms/orcl/ORCL:
*************************************************************************
0 rows fetched
```

`0 rows fetched` : aucun dossier ouvert. Le jour où il y en a un, c'est ce dossier que le support d'Oracle vous réclamera, et `adrci` sait l'emballer dans un fichier zip (les commandes `ips`).

::: info
Pour s'y retrouver : un **incident** est un accident, un **problème** est une famille d'accidents. Cinquante fois la même erreur interne dans la nuit, c'est un problème et cinquante incidents.
:::

### Les fichiers de trace

À côté du journal, le répertoire contient des fichiers `.trc`. Ce sont des **traces** : le récit détaillé d'un seul processus. Le journal d'alerte est le cahier du veilleur ; la trace est le rapport complet de l'intervention des pompiers.

Le chemin de la vôtre est déjà affiché plus haut, à la ligne `Default Trace File` : le nom de l'instance, `ora`, puis le numéro de votre processus. Quand le journal d'alerte écrit `Errors in file …`, il vous donne l'adresse exacte du rapport à ouvrir.

Faisons un peu de ménage avant l'exercice :

```sqlplus
SQL> DROP TABLESPACE minibar INCLUDING CONTENTS AND DATAFILES;

Tablespace dropped.
```

### À vous de jouer

Un bon veilleur fait une ronde. Le vôtre sera un script.

1. Écrivez `/home/oracle/scripts/ronde.sh`, qui affiche le nombre d'erreurs du journal d'alerte, puis les plus fréquentes. (Indice : `sort | uniq -c | sort -rn`.)
2. Question bonus : combien de fois la base a-t-elle changé de groupe de journaux depuis le début ? Au moment du changement, le journal écrit `advanced to log sequence`.

#### Correction

```console
oracle@srv-ora:~$ cat > /home/oracle/scripts/ronde.sh <<'EOF'
#!/bin/bash
JOURNAL=/u01/app/oracle/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log
NOMBRE=$(grep -c "ORA-" $JOURNAL)
echo "Erreurs dans le journal d'alerte : $NOMBRE"
grep "ORA-" $JOURNAL | sort | uniq -c | sort -rn | head -n 5
EOF
oracle@srv-ora:~$ chmod +x /home/oracle/scripts/ronde.sh
oracle@srv-ora:~$ /home/oracle/scripts/ronde.sh
Erreurs dans le journal d'alerte : 5
      1 ORA-1653: unable to extend table SYS.MINIBAR_JOURNAL by 128 in tablespace MINIBAR
      1 ORA-1653: unable to extend table HOTEL.OBJETS_TROUVES by 128 in tablespace PLACARD
      1 ORA-1623 signalled during: ALTER DATABASE DROP LOGFILE GROUP          2...
      1 ORA-1549 signalled during: DROP TABLESPACE placard...
      1   Result = ORA-0
```

`uniq -c` compte les lignes identiques qui se suivent, d'où le premier `sort` ; le second les range de la plus fréquente à la plus rare. Nous confierons ce genre de tâche à un planificateur au chapitre suivant.

```console
oracle@srv-ora:~$ grep -c "advanced to log sequence" /u01/app/oracle/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log
1
```

Ce second chiffre paraît anodin. Dans une base de production, s'il passe soudain de dix par jour à deux cents, quelque chose s'est mis à écrire énormément, et vous aurez envie de savoir quoi.

### En résumé

- Le **journal d'alerte** raconte la vie de la base : démarrages, changements de réglage, opérations de structure, erreurs.
- Son emplacement se demande à `V$DIAG_INFO`.
- Dedans, les erreurs perdent leurs zéros : `ORA-1653`. Cherchez `ORA-`.
- `oerr ora numéro` explique une erreur, avec sa cause et l'action conseillée.
- `adrci` gère l'armoire du diagnostic. Un **incident** est le dossier d'une erreur interne, à transmettre au support.
- Le premier réflexe devant une panne n'est pas de redémarrer. C'est de **lire**.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| où sont le journal et les traces | `V$DIAG_INFO` |
| le contenu du journal, en SQL | `V$DIAG_ALERT_EXT` |
| les incidents et les problèmes | `V$DIAG_INCIDENT`, `V$DIAG_PROBLEM`, `adrci` |
| le sens d'une erreur | `oerr ora numéro` |
