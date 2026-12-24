## UNDO, TEMP et les journaux

Ce matin, un stagiaire a voulu offrir une chambre. Une seule. Il a oublié le `WHERE`. Depuis neuf heures, **toutes** les chambres de l'hôtel sont à zéro euro, et le site de réservation n'a jamais eu autant de succès.

Peut-on revenir en arrière ? Oui, et pour comprendre comment, il faut visiter trois pièces discrètes de la base, où ne se trouve aucune donnée de l'hôtel, mais sans lesquelles rien ne marcherait :

- l'**UNDO**, le carnet où l'on note comment défaire ;
- le **TEMP**, la table de brouillon ;
- les **journaux** (*redo logs*), le registre où l'on note comment refaire.

### UNDO, ou comment changer d'avis

Avant de modifier une ligne, Oracle recopie l'ancienne valeur dans un endroit réservé. Un comptable de l'ancien temps faisait pareil : il ne gommait pas, il barrait, et l'ancien chiffre restait lisible dessous. Cet endroit est un tablespace spécial, de genre `UNDO` :

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> SELECT tablespace_name, contents, retention FROM dba_tablespaces WHERE contents = 'UNDO';

TABLESPACE_NAME                CONTENTS              RETENTION
------------------------------ --------------------- -----------
UNDOTBS1                       UNDO                  NOGUARANTEE

SQL> SHOW PARAMETER undo

NAME                                 TYPE        VALUE
------------------------------------ ----------- ------------------------------
temp_undo_enabled                    boolean     FALSE
undo_management                      string      AUTO
undo_retention                       integer     3600
undo_tablespace                      string      UNDOTBS1
```

Il y en a un seul, `UNDOTBS1`, et Oracle s'en occupe tout seul (`undo_management` vaut `AUTO`). Vous retrouvez aussi `undo_retention`, que nous avons porté à 3600 secondes au chapitre 8.

Regardons ce carnet servir :

```sqlplus
SQL> UPDATE hotel.chambres SET prix_nuit = 0 WHERE chambre_id = 101;

1 row updated.

SQL> SELECT status, used_ublk, used_urec FROM v$transaction;

STATUS            USED_UBLK  USED_UREC
---------------- ---------- ----------
ACTIVE                    1          1

SQL> SELECT chambre_id, prix_nuit FROM hotel.chambres WHERE chambre_id = 101;

CHAMBRE_ID  PRIX_NUIT
---------- ----------
       101          0

SQL> ROLLBACK;

Rollback complete.

SQL> SELECT chambre_id, prix_nuit FROM hotel.chambres WHERE chambre_id = 101;

CHAMBRE_ID  PRIX_NUIT
---------- ----------
       101         68

SQL> SELECT COUNT(*) FROM v$transaction;

  COUNT(*)
----------
         0
```

Prenons cette séquence pas à pas, car elle contient tout :

1. La mise à jour ouvre une **transaction** : un groupe de modifications qui sera accepté ou refusé en bloc ;
2. `V$TRANSACTION` la montre, `ACTIVE`. `USED_UREC` compte les anciennes versions mises de côté : une seule, puisque nous n'avons touché qu'une ligne. `USED_UBLK` compte les blocs d'UNDO qu'elles occupent ;
3. Nous relisons la chambre : 0 euro. Mais **nous sommes les seuls à le voir**. N'importe quel collègue connecté au même instant verrait encore l'ancien prix ;
4. `ROLLBACK` : Oracle relit son carnet et remet l'ancienne valeur ;
5. La transaction a disparu de la vue.

::: question
Comment un collègue peut-il voir l'ancien prix, si la ligne a déjà été modifiée ?
:::

Grâce au même carnet. Quand Oracle lit pour quelqu'un une ligne modifiée mais pas encore validée, il va chercher l'ancienne valeur dans l'UNDO. C'est ce que l'on appelle la **lecture cohérente** : chacun voit une image nette de la base, telle qu'elle était au moment où sa requête a commencé, et personne n'attend personne pour lire.

::: remember
L'UNDO sert à deux choses : **annuler** (`ROLLBACK`) et **montrer aux autres** l'état d'avant.
:::

### Remonter le temps

Et si la modification a été validée ? Reproduisons le drame du stagiaire :

```sqlplus
SQL> UPDATE hotel.chambres SET prix_nuit = 0;

8 rows updated.

SQL> COMMIT;

Commit complete.

SQL> ROLLBACK;

Rollback complete.

SQL> SELECT chambre_id, prix_nuit FROM hotel.chambres ORDER BY chambre_id;

CHAMBRE_ID  PRIX_NUIT
---------- ----------
       101          0
       102          0
       103          0
       104          0
       201          0
       202          0
       203          0
       301          0

8 rows selected.
```

`Commit complete.`, puis `ROLLBACK` : trop tard, il n'y a plus rien à annuler. Les huit chambres sont à zéro.

Le carnet, en revanche, contient encore les anciennes valeurs ! Oracle ne les efface pas au moment du `COMMIT` : il essaie de les garder pendant la durée fixée par `undo_retention`. On peut donc lui demander la table **telle qu'elle était** il y a un quart d'heure :

```sqlplus
SQL> SELECT chambre_id, prix_nuit FROM hotel.chambres
  2  AS OF TIMESTAMP SYSTIMESTAMP - INTERVAL '15' MINUTE
  3  ORDER BY chambre_id;

CHAMBRE_ID  PRIX_NUIT
---------- ----------
       101         68
       102         68
       103         92
       104         92
       201         98
       202         98
       203        135
       301        210

8 rows selected.
```

Tous les prix sont là. `AS OF TIMESTAMP`, « à la date de », s'appelle une **requête flashback**. `SYSTIMESTAMP - INTERVAL '15' MINUTE` se lit tout seul : maintenant, moins quinze minutes.

Il ne reste qu'à recopier le passé dans le présent :

```sqlplus
SQL> UPDATE hotel.chambres c SET prix_nuit = (
  2    SELECT a.prix_nuit FROM hotel.chambres AS OF TIMESTAMP SYSTIMESTAMP - INTERVAL '15' MINUTE a
  3    WHERE a.chambre_id = c.chambre_id);

8 rows updated.

SQL> COMMIT;

Commit complete.

SQL> SELECT chambre_id, prix_nuit FROM hotel.chambres ORDER BY chambre_id;

CHAMBRE_ID  PRIX_NUIT
---------- ----------
       101         68
       102         68
       103         92
       104         92
       201         98
       202         98
       203        135
       301        210

8 rows selected.
```

Pour chaque chambre `c`, on va chercher le prix de la même chambre dans l'image ancienne `a`. Durée de la réparation : une minute. Le stagiaire vous apportera des croissants jusqu'à la fin de son contrat.

::: warning
La machine à remonter le temps n'est pas garantie. `undo_retention` est un **objectif** : si le tablespace UNDO n'a plus de place, Oracle recycle les anciennes versions plus tôt que prévu. C'est le sens du `NOGUARANTEE` affiché tout à l'heure. Ne remettez donc pas ces réparations au lendemain.
:::

### Quand le carnet est trop petit

Imaginez la grande requête annuelle de Lucie, qui dure deux heures. Pour lui montrer une image nette de 9 h 00, Oracle a besoin des anciennes versions de tout ce qui a été modifié depuis. Si elles ont été recyclées entre-temps, il ne peut plus reconstituer l'image, et il abandonne :

> ORA-01555: snapshot too old

« Photo trop ancienne ». C'est l'une des erreurs les plus célèbres d'Oracle, et l'une des plus mal comprises : la requête n'a rien de faux, elle a simplement duré plus longtemps que la mémoire du carnet. Les remèdes découlent de l'explication :

- agrandir le tablespace UNDO, ou le laisser grandir ;
- augmenter `undo_retention` ;
- et surtout, rendre la requête plus rapide, ou la lancer la nuit.

### TEMP, la table de brouillon

Pour trier un petit jeu de cartes, vos mains suffisent. Pour en trier dix mille, il vous faut une grande table. Oracle fait de même : il trie dans la mémoire de la session, et quand cela déborde, il étale le travail dans le tablespace temporaire.

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN tablespace_name FORMAT a14
SQL> SELECT tablespace_name, tablespace_size/1024/1024 AS taille_mo, free_space/1024/1024 AS libre_mo
  2  FROM dba_temp_free_space;

TABLESPACE_NAM  TAILLE_MO   LIBRE_MO
-------------- ---------- ----------
TEMP                  100         99
```

Presque tout est libre. A-t-il déjà servi ? Le compteur de tris le dit :

```sqlplus
SQL> COLUMN name FORMAT a16
SQL> SELECT name, value FROM v$sysstat WHERE name IN ('sorts (memory)', 'sorts (disk)');

NAME                  VALUE
---------------- ----------
sorts (memory)            3
sorts (disk)              0
```

`sorts (disk)` vaut zéro : aucun tri n'a débordé jusqu'ici. Avec huit chambres et six clients, le contraire aurait été inquiétant.

Quand une requête mal écrite trie des centaines de millions de lignes, `TEMP` se remplit et l'erreur est `ORA-01652`. Avant d'agrandir, demandez-vous toujours **qui** le remplit. La vue `V$TEMPSEG_USAGE` donne les coupables, et très souvent il s'agit d'une jointure dont quelqu'un a oublié la condition.

::: info
Il n'y a rien à sauvegarder dans `TEMP`. Si ses fichiers disparaissent, on les recrée, et la vie continue.
:::

### Les journaux : noter avant de faire

Voici la troisième pièce, la plus importante des trois. Au chapitre 3, nous avons vu que les modifications restent d'abord en mémoire et ne sont écrites dans les fichiers de données que plus tard. Que se passe-t-il si le courant est coupé entre les deux ?

Rien de grave, car à chaque `COMMIT`, Oracle écrit immédiatement un petit résumé de la modification dans un **journal** : « chambre 101, prix, 68 devient 0 ». Au redémarrage, il relit le journal et refait ce qui manquait.

::: question
Pourquoi ne pas écrire directement les données, alors ?
:::

Parce que les données sont éparpillées. Écrire dans cinquante blocs situés à cinquante endroits du disque est lent ; ajouter une ligne à la fin d'un cahier est rapide. C'est exactement la technique d'un serveur de restaurant : il griffonne votre commande sur son carnet tout de suite, et met la caisse à jour quand il a une minute.

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> SELECT group#, sequence#, bytes/1024/1024 AS mo, members, status FROM v$log ORDER BY group#;

    GROUP#  SEQUENCE#         MO    MEMBERS STATUS
---------- ---------- ---------- ---------- ----------------
         1          1         50          1 CURRENT
         2          0         50          1 UNUSED
         3          0         50          1 UNUSED

SQL> COLUMN member FORMAT a46
SQL> SELECT group#, member FROM v$logfile ORDER BY group#;

    GROUP# MEMBER
---------- ----------------------------------------------
         1 /u01/app/oracle/oradata/ORCL/redo01.log
         2 /u01/app/oracle/oradata/ORCL/redo02.log
         3 /u01/app/oracle/oradata/ORCL/redo03.log
```

Trois **groupes** de journaux, de 50 Mo chacun. Oracle écrit dans un seul à la fois, celui qui est `CURRENT`. Quand il est plein, il passe au suivant ; après le dernier, il revient au premier et **réécrit par-dessus**. Le numéro de séquence augmente à chaque passage.

Provoquons un changement de groupe à la main, pour voir le manège tourner :

```sqlplus
SQL> ALTER SYSTEM SWITCH LOGFILE;

System altered.

SQL> SELECT group#, sequence#, status FROM v$log ORDER BY group#;

    GROUP#  SEQUENCE# STATUS
---------- ---------- ----------------
         1          1 ACTIVE
         2          2 CURRENT
         3          0 UNUSED
```

Le groupe 2 est devenu `CURRENT`. Le premier est `ACTIVE`, un mot trompeur : cela ne veut pas dire qu'Oracle écrit dedans, mais qu'il en **aurait encore besoin** après une panne, car certaines de ses modifications ne sont pas encore arrivées dans les fichiers de données. Demandons à Oracle de les y porter tout de suite :

```sqlplus
SQL> ALTER SYSTEM CHECKPOINT;

System altered.

SQL> SELECT group#, sequence#, status FROM v$log ORDER BY group#;

    GROUP#  SEQUENCE# STATUS
---------- ---------- ----------------
         1          1 INACTIVE
         2          2 CURRENT
         3          0 UNUSED
```

Le groupe 1 est `INACTIVE`, il peut être réutilisé.

| `STATUS` | Ce que cela veut dire |
|----------|-----------------------|
| `CURRENT` | Oracle écrit dedans en ce moment |
| `ACTIVE` | terminé, mais indispensable en cas de panne |
| `INACTIVE` | plus nécessaire à un redémarrage, réutilisable |
| `UNUSED` | tout neuf, jamais servi |

L'opération que nous avons demandée s'appelle un **point de contrôle** (*checkpoint*). Oracle en fait régulièrement sans vous.

### Ajouter un groupe

Si l'activité est forte et que les journaux tournent trop vite, Oracle peut se retrouver à attendre qu'un groupe se libère. Le journal d'alerte (chapitre 14) s'en plaint alors avec un `Checkpoint not complete`. Un groupe de plus, ou des groupes plus gros, et l'attente disparaît :

```sqlplus
SQL> ALTER DATABASE ADD LOGFILE GROUP 4 ('/u01/app/oracle/oradata/ORCL/redo04.log') SIZE 50M;

Database altered.

SQL> SELECT group#, sequence#, members, status FROM v$log ORDER BY group#;

    GROUP#  SEQUENCE#    MEMBERS STATUS
---------- ---------- ---------- ----------------
         1          1          1 INACTIVE
         2          2          1 CURRENT
         3          0          1 UNUSED
         4          0          1 UNUSED
```

Et pour en retirer un, `DROP LOGFILE GROUP`. Pas n'importe lequel, heureusement :

```sqlplus
SQL> COLUMN g NEW_VALUE g NOPRINT
SQL> SELECT group# AS g FROM v$log WHERE status = 'CURRENT';

SQL> SET VERIFY OFF
SQL> ALTER DATABASE DROP LOGFILE GROUP &g;
ALTER DATABASE DROP LOGFILE GROUP          2
*
ERROR at line 1:
ORA-01623: log 2 is current log for instance ORCL (thread 1) - cannot drop
ORA-00312: online log 2 thread 1: '/u01/app/oracle/oradata/ORCL/redo02.log'
```

`ORA-01623` : on ne retire pas le cahier sous le stylo de celui qui écrit.

::: info
La petite construction `COLUMN g NEW_VALUE g` range la valeur lue par le `SELECT` dans une variable, que `&g` réutilise juste après. Ainsi, l'exemple s'adresse toujours au bon groupe.
:::

### À vous de jouer

Dans la vue `V$LOG`, une colonne aurait dû vous inquiéter : `MEMBERS`. Chaque groupe n'a qu'un seul membre, c'est-à-dire un seul fichier. Si ce fichier est perdu, les dernières réservations validées le sont aussi.

Un groupe peut avoir plusieurs **membres**, des copies identiques qu'Oracle écrit en même temps.

1. Vérifiez le nombre de membres de chaque groupe.
2. Donnez à chacun un second membre, dans un autre répertoire : `/u01/app/oracle/fast_recovery_area`.
3. Vérifiez.

#### Correction

```sqlplus
SQL> SELECT group#, members FROM v$log ORDER BY group#;

    GROUP#    MEMBERS
---------- ----------
         1          1
         2          1
         3          1
         4          1
```

```sqlplus
SQL> ALTER DATABASE ADD LOGFILE MEMBER '/u01/app/oracle/fast_recovery_area/redo01b.log' TO GROUP 1;

Database altered.

SQL> ALTER DATABASE ADD LOGFILE MEMBER '/u01/app/oracle/fast_recovery_area/redo02b.log' TO GROUP 2;

Database altered.

SQL> ALTER DATABASE ADD LOGFILE MEMBER '/u01/app/oracle/fast_recovery_area/redo03b.log' TO GROUP 3;

Database altered.

SQL> ALTER DATABASE ADD LOGFILE MEMBER '/u01/app/oracle/fast_recovery_area/redo04b.log' TO GROUP 4;

Database altered.
```

```sqlplus
SQL> SELECT group#, members FROM v$log ORDER BY group#;

    GROUP#    MEMBERS
---------- ----------
         1          2
         2          2
         3          2
         4          2

SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN member FORMAT a56
SQL> SELECT group#, member FROM v$logfile ORDER BY group#, member;

    GROUP# MEMBER
---------- --------------------------------------------------------
         1 /u01/app/oracle/fast_recovery_area/redo01b.log
         1 /u01/app/oracle/oradata/ORCL/redo01.log
         2 /u01/app/oracle/fast_recovery_area/redo02b.log
         2 /u01/app/oracle/oradata/ORCL/redo02.log
         3 /u01/app/oracle/fast_recovery_area/redo03b.log
         3 /u01/app/oracle/oradata/ORCL/redo03.log
         4 /u01/app/oracle/fast_recovery_area/redo04b.log
         4 /u01/app/oracle/oradata/ORCL/redo04.log

8 rows selected.
```

Huit fichiers, deux par groupe, dans deux répertoires. Dans la vraie vie, choisissez deux **disques** différents : deux copies sur le même disque meurent ensemble.

::: remember
Des journaux à membre unique dans une base de production, c'est une anomalie à corriger le jour même. Cela ne coûte que quelques dizaines de mégaoctets.
:::

### En résumé

- L'**UNDO** garde les anciennes versions. Il permet le `ROLLBACK`, la lecture cohérente et les requêtes `AS OF TIMESTAMP`.
- `undo_retention` est un objectif, pas une promesse. `ORA-01555` : la requête a duré plus longtemps que la mémoire de l'UNDO.
- **TEMP** accueille les tris trop gros pour la mémoire. Rien à y sauvegarder.
- Les **journaux** notent chaque modification avant qu'elle n'arrive dans les fichiers de données. C'est ce qui rend un `COMMIT` incassable.
- Ils tournent : `CURRENT`, puis `ACTIVE`, puis `INACTIVE`.
- Chaque groupe mérite au moins **deux membres**, sur deux disques.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| les transactions en cours | `V$TRANSACTION` |
| la consommation d'UNDO dans le temps | `V$UNDOSTAT` |
| la place dans le temporaire | `DBA_TEMP_FREE_SPACE` |
| qui utilise le temporaire | `V$TEMPSEG_USAGE` |
| l'état des groupes de journaux | `V$LOG` |
| leurs fichiers | `V$LOGFILE` |
