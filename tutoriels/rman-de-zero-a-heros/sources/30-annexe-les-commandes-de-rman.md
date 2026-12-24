## Annexe B : les commandes à connaître

### Se connecter

| Je veux… | Je tape |
|---|---|
| ouvrir RMAN sur la base locale | `rman target /` |
| avec le catalogue | `rman target /` puis `CONNECT CATALOG rcat@catalogue` |
| garder une trace dans un fichier | `rman target / log=/home/oracle/logs/nuit.log` |
| rejouer un script | `rman target / cmdfile=/home/oracle/rman/nuit.rman` |

### Régler

| Je veux… | Je tape |
|---|---|
| voir tous les réglages | `SHOW ALL;` |
| sauvegarder le fichier de contrôle à chaque fois | `CONFIGURE CONTROLFILE AUTOBACKUP ON;` |
| pouvoir remonter à 7 jours | `CONFIGURE RETENTION POLICY TO RECOVERY WINDOW OF 7 DAYS;` |
| travailler à deux canaux | `CONFIGURE DEVICE TYPE DISK PARALLELISM 2;` |
| protéger les journaux non sauvegardés | `CONFIGURE ARCHIVELOG DELETION POLICY TO BACKED UP 1 TIMES TO DISK;` |
| revenir au réglage d'usine | `CONFIGURE … CLEAR;` |

### Sauvegarder

| Je veux… | Je tape |
|---|---|
| toute la base et ses journaux | `BACKUP DATABASE PLUS ARCHIVELOG;` |
| en plus petit | `BACKUP AS COMPRESSED BACKUPSET DATABASE;` |
| une base incrémentale | `BACKUP INCREMENTAL LEVEL 0 DATABASE;` |
| les changements depuis | `BACKUP INCREMENTAL LEVEL 1 DATABASE;` |
| un tablespace, un fichier | `BACKUP TABLESPACE refuge;` `BACKUP DATAFILE 5;` |
| les journaux pas encore sauvegardés | `BACKUP ARCHIVELOG ALL NOT BACKED UP 1 TIMES;` |
| une copie image | `BACKUP AS COPY DATABASE;` |
| une archive à garder longtemps | `BACKUP DATABASE KEEP UNTIL TIME '…' TAG '…';` |

### Contrôler et ranger

| Je veux… | Je tape |
|---|---|
| la liste de mes sauvegardes | `LIST BACKUP SUMMARY;` |
| savoir ce qui manque | `REPORT NEED BACKUP;` |
| comparer le registre et le disque | `CROSSCHECK BACKUP;` |
| oublier les pièces disparues | `DELETE EXPIRED BACKUP;` |
| jeter ce qui ne sert plus | `DELETE OBSOLETE;` |
| faire relire une sauvegarde | `RESTORE DATABASE VALIDATE;` |
| chercher des blocs corrompus | `BACKUP VALIDATE CHECK LOGICAL DATABASE;` |

### Réparer

| Ce qui est perdu | L'état requis | Je tape |
|---|---|---|
| un fichier de données | base ouverte, fichier hors ligne | `RESTORE DATAFILE 5;` `RECOVER DATAFILE 5;` |
| `SYSTEM` ou `UNDO` | montée | `RESTORE DATAFILE 1;` `RECOVER DATAFILE 1;` |
| tous les fichiers de données | montée | `RESTORE DATABASE;` `RECOVER DATABASE;` |
| un bloc | ouverte | `RECOVER DATAFILE 5 BLOCK 205;` |
| les fichiers de contrôle | non montée | `RESTORE CONTROLFILE FROM AUTOBACKUP;` |
| le SPFILE | non montée | `RESTORE SPFILE FROM AUTOBACKUP;` |
| des données, par erreur | montée | `FLASHBACK DATABASE TO …;` ou `SET UNTIL …` puis `RESTORE` et `RECOVER` |

::: warning
Après une récupération **incomplète**, un Flashback de la base, ou la restauration du fichier de contrôle, l'ouverture se fait avec `ALTER DATABASE OPEN RESETLOGS`. Et la commande suivante est toujours une **sauvegarde**.
:::

### Dupliquer et protéger

| Je veux… | Je tape |
|---|---|
| une copie indépendante | `DUPLICATE TARGET DATABASE TO essai FROM ACTIVE DATABASE …;` |
| une base de secours | `DUPLICATE TARGET DATABASE FOR STANDBY FROM ACTIVE DATABASE DORECOVER …;` |
| qu'elle suive | `ALTER DATABASE RECOVER MANAGED STANDBY DATABASE DISCONNECT;` |
| échanger les rôles | `ALTER DATABASE SWITCHOVER TO secours;` |
| prendre le rôle après une panne | `ALTER DATABASE FAILOVER TO secours;` |

Ces trois dernières commandes se tapent dans SQL\*Plus.
