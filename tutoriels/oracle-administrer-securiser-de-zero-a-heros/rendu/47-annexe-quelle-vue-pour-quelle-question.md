## Annexe B : quelle vue pour quelle question ?

Personne ne connaît toutes les vues par cœur. On retient la **question**, et l'on vient chercher le nom ici.

::: info
**Reconnaître une vue à son préfixe.** `V$…` montre l'instant présent, et une partie de ces vues répond même quand la base est seulement montée. `DBA_…` montre tout le dictionnaire. `ALL_…` montre ce à quoi vous avez accès, et `USER_…` ce qui vous appartient. Et si le nom vous échappe, demandez-le à `DICTIONARY`.
:::

### L'instance et la base

| La question | Regardez… | Chap. |
|--------------------|--------------------|----|
| L'instance est-elle démarrée, montée, ouverte ? | `V$INSTANCE` | 3 |
| Nom, archivage, mode d'ouverture ? | `V$DATABASE` | 3 |
| Quelle version, exactement ? | `V$INSTANCE.VERSION_FULL` | 44 |
| Que vaut ce paramètre maintenant ? | `V$PARAMETER` | 8 |
| Que vaudra-t-il au prochain démarrage ? | `V$SPPARAMETER` | 8 |
| Combien de mémoire ? | `V$SGAINFO`, `V$PGASTAT` | 3 |
| Où sont le journal d'alerte et les traces ? | `V$DIAG_INFO` | 14 |
| Quels incidents ont été notés ? | `V$DIAG_INCIDENT`, `V$DIAG_PROBLEM` | 14 |

### Le stockage

| La question | Regardez… | Chap. |
|--------------------|--------------------|----|
| Quels tablespaces ? | `DBA_TABLESPACES` | 9 |
| Quels fichiers, quelle taille, quelle limite ? | `DBA_DATA_FILES`, `DBA_TEMP_FILES` | 9 |
| Combien de place libre ? | `DBA_FREE_SPACE`, `DBA_TEMP_FREE_SPACE` | 9, 11 |
| Combien pèse cette table ? | `DBA_SEGMENTS` | 10 |
| Qui a droit à combien ? | `DBA_TS_QUOTAS` | 9 |
| Qui remplit l'UNDO ? | `V$TRANSACTION`, `V$UNDOSTAT` | 11 |
| Quel journal est en cours d'écriture ? | `V$LOG`, `V$LOGFILE` | 11 |

### Les sessions et les performances

| La question | Regardez… | Chap. |
|--------------------|--------------------|----|
| Qui est connecté, d'où, et que fait-il ? | `V$SESSION` | 13 |
| Qui bloque qui ? | `DBA_WAITERS`, `V$LOCK` | 13 |
| Quels ordres coûtent cher en ce moment ? | `V$SQL` | 19, 22 |
| Et la nuit dernière ? | `DBA_HIST_SQLSTAT`, `DBA_HIST_SNAPSHOT` | 19 |
| Cet index est-il utilisable ? | `DBA_INDEXES.STATUS` | 10, 17 |
| Les statistiques sont-elles à jour ? | `DBA_TAB_STATISTICS` | 18 |
| Quelles tâches sont planifiées ? | `DBA_SCHEDULER_JOBS` | 15 |
| Ont-elles réussi ? | `DBA_SCHEDULER_JOB_RUN_DETAILS` | 15 |

### Les comptes et les droits

| La question | Regardez… | Chap. |
|--------------------|--------------------|----|
| Quels comptes, dans quel état ? | `DBA_USERS` | 24 |
| Lesquels ont un mot de passe d'usine ? | `DBA_USERS_WITH_DEFPWD` | 24 |
| Quelles règles de mot de passe ? | `DBA_PROFILES` | 25 |
| Quels privilèges système ? | `DBA_SYS_PRIVS` | 26 |
| Quels droits sur les objets ? | `DBA_TAB_PRIVS`, `DBA_COL_PRIVS` | 26 |
| Quels rôles, pour qui ? | `DBA_ROLES`, `DBA_ROLE_PRIVS` | 27 |
| Que contient ce rôle ? | `ROLE_SYS_PRIVS`, `ROLE_TAB_PRIVS`, `ROLE_ROLE_PRIVS` | 27 |
| Que puis-je faire, moi, maintenant ? | `SESSION_PRIVS`, `SESSION_ROLES` | 26, 27 |
| Qui peut devenir administrateur à distance ? | `V$PWFILE_USERS` | 28 |
| Quels privilèges ne servent à rien ? | `DBA_UNUSED_PRIVS` | 29 |

### La protection des données

| La question | Regardez… | Chap. |
|--------------------|--------------------|----|
| Quelles tables ont une colonne `CARTE` ? | `DBA_TAB_COLUMNS` | 36 |
| Quelles vues, et de quoi dépendent-elles ? | `DBA_VIEWS`, `DBA_DEPENDENCIES` | 31 |
| Quelles politiques filtrent les lignes ? | `DBA_POLICIES` | 32 |
| Quelles colonnes sont masquées ? | `REDACTION_POLICIES`, `REDACTION_COLUMNS` | 33 |
| Qui échappe aux politiques ? | `DBA_SYS_PRIVS`, privilèges `EXEMPT …` | 32, 33 |
| Le coffre est-il ouvert ? | `V$ENCRYPTION_WALLET` | 34 |
| Qu'est-ce qui est chiffré ? | `V$ENCRYPTED_TABLESPACES`, `DBA_ENCRYPTED_COLUMNS` | 34 |
| Que contient cette procédure ? | `DBA_SOURCE` | 35 |
| Avec quels droits s'exécute-t-elle ? | `DBA_PROCEDURES.AUTHID` | 29, 35 |
| Ma connexion est-elle chiffrée ? | `V$SESSION_CONNECT_INFO` | 38 |

### L'audit et les correctifs

| La question | Regardez… | Chap. |
|--------------------|--------------------|----|
| Que s'est-il passé ? | `UNIFIED_AUDIT_TRAIL` | 41 |
| Quelles politiques sont allumées ? | `AUDIT_UNIFIED_ENABLED_POLICIES` | 41 |
| Que contiennent-elles ? | `AUDIT_UNIFIED_POLICIES` | 41 |
| Qui a regardé cette colonne ? | `DBA_FGA_AUDIT_TRAIL` | 42 |
| Quelles politiques fines ? | `DBA_AUDIT_POLICIES` | 42 |
| Où la piste est-elle rangée ? | `DBA_AUDIT_MGMT_CONFIG_PARAMS` | 43 |
| Qui fait le ménage, et quand ? | `DBA_AUDIT_MGMT_CLEANUP_JOBS` | 43 |
| Quels correctifs dans le dictionnaire ? | `DBA_REGISTRY_SQLPATCH` | 44 |
| Quels composants installés ? | `DBA_REGISTRY` | 44 |
