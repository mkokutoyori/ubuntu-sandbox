## TP : l'état des lieux

Premier TP ! Odile passe la tête par la porte : « Alors, cette base, elle est en bon état ? Vous me faites un petit rapport pour ce soir ? »

Vous ne connaissez pas cette base. Vous allez devoir en dresser le portrait, comme un agent immobilier qui visite un appartement avant de le louer : on note tout, le beau comme le moche, et **on ne touche à rien**.

### Le sujet

En n'utilisant que des requêtes `SELECT`, répondez aux questions suivantes :

1. Quelle est la version exacte du logiciel ? Quel est l'identifiant (DBID) de la base ? Quand a-t-elle été créée ? Garde-t-elle ses journaux pour plus tard (mode *archivelog*) ?
2. Quels sont les tablespaces, et quelle taille occupent-ils sur le disque ?
3. Quels schémas contiennent des données, en dehors de ceux livrés avec Oracle ? Combien d'objets et combien de place ?
4. Quels comptes existent, en dehors de ceux livrés avec Oracle ? Sont-ils ouverts ?
5. Qui a le rôle `DBA`, c'est-à-dire les pleins pouvoirs ?
6. Y a-t-il des objets invalides ? Y a-t-il des sauvegardes ?

Deux coups de pouce :

- une colonne très pratique de `DBA_USERS`, nommée `ORACLE_MAINTAINED`, vaut `'N'` pour les comptes qui n'ont pas été créés par Oracle lui-même ;
- les vues dont vous aurez besoin sont `V$INSTANCE`, `V$DATABASE`, `DBA_TABLESPACES`, `DBA_DATA_FILES`, `DBA_SEGMENTS`, `DBA_USERS`, `DBA_ROLE_PRIVS`, `DBA_OBJECTS` et `V$BACKUP_SET`. Un petit `DESC` vous dira quelles colonnes choisir.

À vous de jouer ! La correction est juste en dessous, mais vous vous priveriez de l'essentiel en la lisant tout de suite.

### Correction

#### 1. La carte d'identité

```sqlplus
SQL> COLUMN host_name FORMAT a10
SQL> SELECT instance_name, host_name, version_full, status FROM v$instance;

INSTANCE_NAME    HOST_NAME  VERSION_FULL      STATUS
---------------- ---------- ----------------- ------------
ORCL             srv-ora    19.3.0.0.0        OPEN

SQL> SELECT dbid, name, created, log_mode, open_mode FROM v$database;

      DBID NAME      CREATED   LOG_MODE     OPEN_MODE
---------- --------- --------- ------------ --------------------
1052093951 ORCL      28-DEC-26 NOARCHIVELOG READ WRITE
```

La version est la 19.3, sans la moindre mise à jour depuis. La base est ouverte en lecture et en écriture. Et la colonne `LOG_MODE` porte une mention qui devrait vous faire tiquer : `NOARCHIVELOG`.

Souvenez-vous des trois journaux qui servent à tour de rôle. Quand on revient au premier, on écrase ce qu'il contenait. En mode *archivelog*, Oracle en fait d'abord une copie ; en mode *noarchivelog*, l'histoire est perdue. Conséquence : en cas de panne de disque, on ne pourrait revenir qu'à la dernière sauvegarde complète, en perdant tout ce qui s'est passé depuis.

#### 2. La place

```sqlplus
SQL> SELECT t.tablespace_name, ROUND(SUM(d.bytes)/1024/1024) AS mo FROM dba_tablespaces t JOIN dba_data_files d ON d.tablespace_name = t.tablespace_name GROUP BY t.tablespace_name ORDER BY 1;

TABLESPACE_NAME                        MO
------------------------------ ----------
HOTEL_DATA                             20
SYSAUX                                550
SYSTEM                                800
UNDOTBS1                              200
USERS                                 100
```

Il faut une petite jointure pour partir de `DBA_TABLESPACES`, mais `DBA_DATA_FILES` seule suffisait, puisqu'elle contient déjà le nom du tablespace. Si vous avez fait plus simple que moi, bravo !

Les données de l'hôtel tiennent dans un fichier de 20 Mo. C'est minuscule, et c'est fait exprès : nous le remplirons dans la partie 2.

#### 3. Les schémas

```sqlplus
SQL> SET PAGESIZE 50
SQL> COLUMN owner FORMAT a12
SQL> SELECT s.owner, COUNT(*) AS segments, SUM(s.bytes)/1024 AS ko FROM dba_segments s JOIN dba_users u ON u.username = s.owner WHERE u.oracle_maintained = 'N' GROUP BY s.owner ORDER BY 1;

OWNER          SEGMENTS         KO
------------ ---------- ----------
HOTEL                10        640
SCOTT                 5        320
```

`HOTEL`, on connaît. Mais qui est ce `SCOTT` ?

::: info
Bruce Scott fut l'un des tout premiers employés d'Oracle. Le schéma de démonstration qui porte son nom contient quatre petites tables, et son mot de passe d'origine est connu du monde entier : `tiger`, le nom du chat de la maison. Des générations d'informaticiens ont appris le SQL avec `scott/tiger`. Des générations de pirates aussi : c'est la première chose qu'ils essaient.
:::

Un schéma de démonstration n'a rien à faire sur une base de production. À noter dans le rapport.

#### 4. Les comptes

```sqlplus
SQL> SET PAGESIZE 50
SQL> COLUMN username FORMAT a12
SQL> COLUMN account_status FORMAT a16
SQL> COLUMN profile FORMAT a10
SQL> SELECT username, account_status, created, profile FROM dba_users WHERE oracle_maintained = 'N' ORDER BY username;

USERNAME     ACCOUNT_STATUS   CREATED   PROFILE
------------ ---------------- --------- ----------
HOTEL        OPEN             28-DEC-26 DEFAULT
KARIM        OPEN             28-DEC-26 DEFAULT
LUCIE        OPEN             28-DEC-26 DEFAULT
ODILE        OPEN             28-DEC-26 DEFAULT
SCOTT        OPEN             28-DEC-26 DEFAULT
TOM          OPEN             28-DEC-26 DEFAULT

6 rows selected.
```

Six comptes, tous ouverts, tous avec le profil `DEFAULT`. Odile, Karim et Lucie travaillent ici. `HOTEL` est le propriétaire des tables. Restent `SCOTT`, dont nous venons de parler, et `TOM`. Tom, le stagiaire. Celui qui est parti en août.

#### 5. Les pleins pouvoirs

```sqlplus
SQL> COLUMN grantee FORMAT a12
SQL> SELECT grantee, admin_option FROM dba_role_privs WHERE granted_role = 'DBA' ORDER BY 1;

GRANTEE      ADM
------------ ---
SYS          YES
SYSTEM       NO
TOM          NO
```

`SYS` et `SYSTEM` sont livrés avec Oracle, c'est normal. Mais Tom… Le stagiaire parti l'été dernier peut toujours tout lire, tout modifier et tout supprimer. On imagine la scène : « il lui manquait un droit, on ne savait pas lequel, alors on lui a donné `DBA`, provisoirement ».

#### 6. La santé et les sauvegardes

```sqlplus
SQL> SELECT owner, object_type, object_name FROM dba_objects WHERE status = 'INVALID';

no rows selected

SQL> SELECT COUNT(*) AS sauvegardes FROM v$backup_set;

SAUVEGARDES
-----------
          0
```

Aucun objet invalide : tant mieux. Mais zéro sauvegarde. Aucune. Jamais.

### Le rapport

Voici à quoi pourrait ressembler votre compte rendu pour Odile. Remarquez qu'il ne contient aucun mot de jargon, et que chaque constat dit **ce qu'on risque** :

| Constat | Ce qu'on risque | Urgence |
|---------|-----------------|---------|
| Aucune sauvegarde | tout perdre en cas de panne | immédiate |
| Le compte d'un ancien stagiaire a tous les pouvoirs | vol ou destruction de toutes les données | immédiate |
| Un compte de démonstration est ouvert | une porte d'entrée connue de tous | haute |
| Les journaux ne sont pas conservés | perdre une journée ou plus de réservations | haute |
| Le logiciel n'a jamais été mis à jour | des failles connues restent ouvertes | haute |
| Les numéros de carte sont lisibles en clair | une fuite, une amende, et la réputation de l'hôtel | haute |

::: question
On ne supprime pas le compte de Tom tout de suite ?
:::

J'ai vu votre main partir vers le clavier ! Dans la vraie vie, un compte aussi dangereux se verrouille dans la minute. Mais un DBA expérimenté se pose d'abord une question : ce compte ne sert-il vraiment qu'à Tom ? Il arrive très souvent qu'une tâche automatique ou un logiciel oublié s'en serve en secret, et qu'en le supprimant on arrête la facturation. Verrouiller est réversible, supprimer ne l'est pas. Nous ferons les choses dans l'ordre, dans la partie 4.

Odile lit le rapport, devient toute pâle, et vous dit : « Bon. Faites ce qu'il faut. »

### En résumé

- Devant une base inconnue, on observe d'abord, on ne modifie rien.
- Quelques vues suffisent à dresser un portrait complet : `V$INSTANCE`, `V$DATABASE`, `DBA_DATA_FILES`, `DBA_SEGMENTS`, `DBA_USERS`, `DBA_ROLE_PRIVS`.
- `ORACLE_MAINTAINED = 'N'` isole ce que des humains ont ajouté.
- Un bon rapport dit le constat, le risque et l'urgence, dans des mots que tout le monde comprend.

Vous savez maintenant ce qu'est cette base et dans quel état on vous l'a laissée. Dans la prochaine partie, nous allons apprendre à la faire vivre au quotidien.
