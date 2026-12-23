# Annexes {.part}

::: part-intro
Trois aide-mémoire, à garder près du clavier : les vues, les commandes, les messages d'erreur. On ne les lit pas d'une traite, on y revient. Le numéro de chapitre, dans la dernière colonne, vous ramène à l'explication complète.
:::

## Annexe A : quelle vue pour quelle question ?

Tout ce que RMAN et la base savent d'eux-mêmes se lit dans des vues. Il y en a des centaines, et personne ne les connaît toutes par cœur. On retient plutôt la **question**, et l'on vient chercher ici la vue qui y répond.

::: info
**Reconnaître une vue à son nom.** `V$…` : l'état présent, lu dans la mémoire et le fichier de contrôle. La plupart répondent même quand la base est seulement montée. `DBA_…` : le dictionnaire, lisible uniquement quand la base est **ouverte**. `RC_…` : le catalogue de restauration, à interroger sur le serveur du catalogue.
:::

### Dans quel état est ma base ?

| La question | La vue | Les colonnes à lire | Chap. |
|---|---|---|---|
| L'instance est-elle démarrée, montée, ouverte ? | `V$INSTANCE` | `STATUS` | 3 |
| Archivage, Flashback, DBID, rôle ? | `V$DATABASE` | `LOG_MODE`, `FLASHBACK_ON`, `DBID`, `DATABASE_ROLE` | 2, 20 |
| Où sont les fichiers de contrôle ? | `V$CONTROLFILE` | `NAME` | 3, 20 |
| Où sont les fichiers de données ? | `V$DATAFILE` | `FILE#`, `NAME`, `STATUS` | 16 |
| À quel tablespace appartiennent-ils ? | `DBA_DATA_FILES` | `TABLESPACE_NAME`, `FILE_NAME` | 3 |
| Où sont les fichiers temporaires ? | `V$TEMPFILE` | `FILE#`, `NAME` | 3 |
| Quel journal est en cours d'écriture ? | `V$LOG` | `GROUP#`, `SEQUENCE#`, `STATUS` | 4 |
| Où sont ses membres ? | `V$LOGFILE` | `GROUP#`, `MEMBER` | 4 |
| Que vaut ce paramètre **maintenant** ? | `V$PARAMETER` | `NAME`, `VALUE` | 20 |
| Que vaudra-t-il au **prochain** démarrage ? | `V$SPPARAMETER` | `NAME`, `VALUE`, `ISSPECIFIED` | 20 |

Les deux dernières méritent un mot. `V$PARAMETER` montre l'instance en marche, `V$SPPARAMETER` montre ce qui est écrit dans le SPFILE. Après un `ALTER SYSTEM … SCOPE = SPFILE`, elles diffèrent, et c'est justement ainsi que l'on repère un redémarrage en attente :

```sqlplus
SQL> ALTER SYSTEM SET processes = 400 SCOPE = SPFILE;

System altered.

SQL> COLUMN en_memoire FORMAT a12
SQL> COLUMN au_demarrage FORMAT a12
SQL> SELECT p.name, p.value AS en_memoire, s.value AS au_demarrage
  2    FROM v$parameter p JOIN v$spparameter s ON s.name = p.name
  3   WHERE p.name = 'processes';

NAME
--------------------------------------------------------------------------------
EN_MEMOIRE   AU_DEMARRAGE
------------ ------------
processes
300          400
```

### Mes sauvegardes ont-elles réussi ?

| La question | La vue | Les colonnes à lire | Chap. |
|---|---|---|---|
| Les derniers travaux ont-ils réussi ? | `V$RMAN_BACKUP_JOB_DETAILS` | `END_TIME`, `INPUT_TYPE`, `STATUS` | 14 |
| Et commande par commande ? | `V$RMAN_STATUS` | `OPERATION`, `STATUS` | 14 |
| Qu'a affiché RMAN ce jour-là ? | `V$RMAN_OUTPUT` | `OUTPUT` | 14 |
| Où en est la sauvegarde qui tourne ? | `V$SESSION_LONGOPS` | `SOFAR`, `TOTALWORK` | 15 |
| À quelle vitesse lit-elle et écrit-elle ? | `V$BACKUP_ASYNC_IO` | `TYPE`, `BYTES`, `EFFECTIVE_BYTES_PER_SECOND` | 15 |
| Quels réglages RMAN sont enregistrés ? | `V$RMAN_CONFIGURATION` | `NAME`, `VALUE` | 23 |

### Que contiennent mes sauvegardes ?

| La question | La vue | Les colonnes à lire | Chap. |
|---|---|---|---|
| Quels jeux de sauvegarde ai-je ? | `V$BACKUP_SET` | `RECID`, `BACKUP_TYPE`, `INCREMENTAL_LEVEL` | 15 |
| Dans quels fichiers ? | `V$BACKUP_PIECE` | `HANDLE`, `STATUS`, `TAG` | 13 |
| Quels fichiers de données, à quel niveau ? | `V$BACKUP_DATAFILE` | `FILE#`, `INCREMENTAL_LEVEL`, `BLOCKS_READ` | 11 |
| Quels journaux ? | `V$BACKUP_REDOLOG` | `SEQUENCE#`, `FIRST_CHANGE#` | 22 |
| Un SPFILE ? | `V$BACKUP_SPFILE` | `COMPLETION_TIME` | 20 |
| Quelles copies images ? | `V$DATAFILE_COPY` | `NAME`, `TAG`, `STATUS` | 23 |
| Le suivi des blocs modifiés est-il actif ? | `V$BLOCK_CHANGE_TRACKING` | `STATUS`, `FILENAME` | 11 |
| Combien de temps le fichier de contrôle se souvient-il ? | `V$CONTROLFILE_RECORD_SECTION` | `TYPE`, `RECORDS_USED`, `RECORDS_TOTAL` | 20 |

### Et mes journaux archivés ?

| La question | La vue | Les colonnes à lire | Chap. |
|---|---|---|---|
| Quels journaux ont été archivés, et où ? | `V$ARCHIVED_LOG` | `SEQUENCE#`, `NAME`, `DELETED` | 4 |
| Où part l'archivage, et va-t-il bien ? | `V$ARCHIVE_DEST` | `DEST_ID`, `STATUS`, `ERROR` | 26 |
| La zone de récupération est-elle pleine ? | `V$RECOVERY_FILE_DEST` | `SPACE_LIMIT`, `SPACE_USED` | 24 |
| Qui l'occupe ? | `V$RECOVERY_AREA_USAGE` | `FILE_TYPE`, `PERCENT_SPACE_USED` | 24 |

### Qu'est-ce qui est cassé ?

| La question | La vue | Les colonnes à lire | Chap. |
|---|---|---|---|
| Quels fichiers réclament une récupération ? | `V$RECOVER_FILE` | `FILE#`, `ERROR`, `CHANGE#` | 16 |
| De quels journaux a-t-elle besoin ? | `V$RECOVERY_LOG` | `SEQUENCE#`, `ARCHIVE_NAME` | 16 |
| Où en est la récupération ? | `V$RECOVERY_PROGRESS` | `ITEM`, `SOFAR` | 16 |
| À quel SCN chaque fichier s'est-il arrêté ? | `V$DATAFILE_HEADER` | `FILE#`, `CHECKPOINT_CHANGE#` | 16 |
| Quels blocs sont corrompus ? | `V$DATABASE_BLOCK_CORRUPTION` | `FILE#`, `BLOCK#`, `BLOCKS` | 21 |
| À quelle table appartient ce bloc ? | `DBA_EXTENTS` | `SEGMENT_NAME`, `BLOCK_ID` | 21 |
| Que conseille Oracle ? | `V$IR_FAILURE` | `PRIORITY`, `STATUS`, `DESCRIPTION` | 21 |

### Puis-je remonter le temps ?

| La question | La vue | Les colonnes à lire | Chap. |
|---|---|---|---|
| Quelles sont les vies de cette base ? | `V$DATABASE_INCARNATION` | `INCARNATION#`, `RESETLOGS_CHANGE#`, `STATUS` | 19 |
| Jusqu'où le Flashback peut-il reculer ? | `V$FLASHBACK_DATABASE_LOG` | `OLDEST_FLASHBACK_TIME` | 24 |
| Quels points de restauration ai-je posés ? | `V$RESTORE_POINT` | `NAME`, `SCN`, `TIME` | 19 |
| Qu'y a-t-il dans la corbeille ? | `DBA_RECYCLEBIN` | `ORIGINAL_NAME`, `DROPTIME` | 24 |

### Ma base de secours suit-elle ?

| La question | La vue | Les colonnes à lire | Chap. |
|---|---|---|---|
| L'envoi fonctionne-t-il ? | `V$ARCHIVE_DEST_STATUS` | `STATUS`, `GAP_STATUS`, `ERROR` | 26 |
| Combien de retard ? | `V$DATAGUARD_STATS` | `NAME`, `VALUE` | 26 |
| Que font les processus ? | `V$MANAGED_STANDBY` | `PROCESS`, `STATUS`, `SEQUENCE#` | 26 |
| Manque-t-il des journaux ? | `V$ARCHIVE_GAP` | `LOW_SEQUENCE#`, `HIGH_SEQUENCE#` | 26 |
| Que s'est-il passé ? | `V$DATAGUARD_STATUS` | `MESSAGE` | 26 |

### Et dans le catalogue ?

Presque chaque vue `V$` de sauvegarde a sa jumelle `RC_`, qui couvre **toutes** les bases enregistrées. Pensez donc à filtrer sur `DB_NAME` ou `DB_KEY` (chapitre 23).

| Dans la base | Dans le catalogue |
|---|---|
| `V$DATABASE` | `RC_DATABASE` |
| `V$DATABASE_INCARNATION` | `RC_DATABASE_INCARNATION` |
| `V$DATAFILE` | `RC_DATAFILE` |
| `V$BACKUP_SET` | `RC_BACKUP_SET` |
| `V$BACKUP_PIECE` | `RC_BACKUP_PIECE` |
| `V$BACKUP_DATAFILE` | `RC_BACKUP_DATAFILE` |
| `V$BACKUP_REDOLOG` | `RC_BACKUP_REDOLOG` |
| `V$ARCHIVED_LOG` | `RC_ARCHIVED_LOG` |
| `V$DATAFILE_COPY` | `RC_DATAFILE_COPY` |
| `V$RMAN_CONFIGURATION` | `RC_RMAN_CONFIGURATION` |
| `V$RMAN_STATUS` | `RC_RMAN_STATUS` |
| `V$RMAN_BACKUP_JOB_DETAILS` | `RC_RMAN_BACKUP_JOB_DETAILS` |

Quelques-unes n'existent que là : `RC_STORED_SCRIPT` et `RC_STORED_SCRIPT_LINE`, pour les scripts enregistrés, et `RC_RESYNC`, pour l'historique des synchronisations.
