## L'instance et la base

Voici le chapitre qui sépare ceux qui *utilisent* Oracle de ceux qui le *comprennent*. Il parle de mémoire, de processus et de fichiers. Ne partez pas ! Avec une bonne image en tête, tout devient limpide.

### Le restaurant de l'hôtel

Imaginez la cuisine de l'hôtel. Il y a :

- une **réserve**, au sous-sol, avec toutes les provisions. Elle est immense, mais il faut descendre l'escalier à chaque fois ;
- un **plan de travail**, dans la cuisine, où l'on pose ce dont on a besoin maintenant. Il est petit, mais tout y est à portée de main ;
- une **brigade** : le cuisinier, le commis, le plongeur, chacun avec sa tâche.

Quand un client commande une omelette, on ne descend pas chercher les œufs un par un. On monte une boîte, on la pose sur le plan de travail, et les commandes suivantes seront servies bien plus vite.

Une base Oracle fonctionne exactement comme cela :

| Au restaurant | Chez Oracle |
|---------------|-------------|
| la réserve au sous-sol | les **fichiers** sur le disque : c'est la **base** |
| le plan de travail | la **mémoire** partagée, qu'on appelle la **SGA** |
| la brigade | les **processus d'arrière-plan** |
| la cuisine en service (plan de travail + brigade) | l'**instance** |

Et voilà la distinction que je vous avais promise :

::: remember
La **base** (*database*), ce sont des fichiers sur un disque. L'**instance**, c'est de la mémoire et des processus. Quand on arrête Oracle, l'instance disparaît ; la base, elle, reste sur le disque.
:::

La nuit, la cuisine est éteinte et la brigade est rentrée chez elle. La réserve, elle, est toujours pleine. « Démarrer la base », c'est donc rallumer la cuisine : créer une instance, puis lui ouvrir la porte de la réserve.

### L'instance

Une vue nous parle de l'instance : `V$INSTANCE`.

```sqlplus
SQL> COLUMN host_name FORMAT a12
SQL> SELECT instance_name, status, host_name, startup_time FROM v$instance;

INSTANCE_NAME    STATUS       HOST_NAME    STARTUP_T
---------------- ------------ ------------ ---------
ORCL             OPEN         srv-ora      28-DEC-26
```

L'instance s'appelle `ORCL`, elle est ouverte (`OPEN`), elle tourne sur la machine `srv-ora`, et `STARTUP_TIME` nous dit depuis quand.

::: info
Vous avez remarqué la première ligne, `COLUMN host_name FORMAT a12` ? C'est une commande de SQL*Plus qui règle la largeur d'affichage d'une colonne. Le prochain chapitre est consacré à ce genre d'astuces ; en attendant, recopiez-les sans vous inquiéter.
:::

### Le plan de travail : la SGA

La **SGA** (*System Global Area*) est la grande zone de mémoire que tous les utilisateurs se partagent. SQL*Plus a une commande pour l'afficher :

```sqlplus
SQL> SHOW SGA

Total System Global Area  536868920 bytes
Fixed Size                  8898616 bytes
Variable Size             205520896 bytes
Database Buffers          314572800 bytes
Redo Buffers                7876608 bytes
```

Un peu plus de cinq cents mégaoctets, donc. De quoi est-elle faite ? La vue `V$SGAINFO` donne le détail :

```sqlplus
SQL> COLUMN name FORMAT a34
SQL> SELECT name, ROUND(bytes/1024/1024) AS mo FROM v$sgainfo ORDER BY bytes DESC FETCH FIRST 6 ROWS ONLY;

NAME                                       MO
---------------------------------- ----------
Maximum SGA Size                          512
Buffer Cache Size                         300
Shared Pool Size                          192
Startup overhead in Shared Pool           182
Fixed SGA Size                              8
Redo Buffers                                8

6 rows selected.
```

Trois zones méritent d'être connues par leur nom :

- le **Buffer Cache** : le plan de travail proprement dit. Les données lues sur le disque y sont gardées, pour ne pas redescendre les chercher. C'est la plus grosse part ;
- le **Shared Pool** : le carnet de recettes. Quand quelqu'un pose une question en SQL, Oracle doit la comprendre et choisir la meilleure façon d'y répondre. Ce travail est coûteux, alors il en garde le résultat : si la même question revient, la recette est déjà écrite ;
- les **Redo Buffers** : le petit carnet où l'on note chaque modification avant de la recopier au propre. Il est minuscule, et pourtant vital, comme vous allez le voir.

::: question
Et chaque utilisateur, il n'a pas un peu de mémoire à lui ?
:::

Si ! C'est la **PGA** (*Program Global Area*), la mémoire privée de chaque session : le petit torchon de chaque cuisinier, en quelque sorte. Elle sert surtout à trier. La vue `V$PGASTAT` en fait le bilan :

```sqlplus
SQL> COLUMN name FORMAT a34
SQL> SELECT name, ROUND(value/1024/1024) AS mo FROM v$pgastat WHERE name IN ('aggregate PGA target parameter', 'total PGA allocated');

NAME                                       MO
---------------------------------- ----------
aggregate PGA target parameter            128
total PGA allocated                        28
```

La première ligne est l'objectif que l'on a donné à Oracle pour l'ensemble des sessions, la seconde ce qu'il utilise vraiment.

### La brigade : les processus d'arrière-plan

Quittons la base un instant. Depuis le terminal Linux, l'utilisateur `oracle` peut voir la brigade au travail :

```console
oracle@srv-ora:~$ ps -ef | grep -E "ora_(pmon|smon|dbw0|lgwr|ckpt|mmon|reco)" | grep -v grep
oracle        62       1  0 08:05 ?        00:00:00 ora_pmon_ORCL
oracle        63       1  0 08:05 ?        00:00:00 ora_smon_ORCL
oracle        64       1  0 08:05 ?        00:00:00 ora_dbw0_ORCL
oracle        65       1  0 08:05 ?        00:00:00 ora_lgwr_ORCL
oracle        66       1  0 08:05 ?        00:00:00 ora_ckpt_ORCL
oracle        67       1  0 08:05 ?        00:00:00 ora_reco_ORCL
oracle        69       1  0 08:05 ?        00:00:00 ora_mmon_ORCL
```

Chaque ligne est un programme qui tourne en permanence. Leur nom se lit en trois morceaux : `ora`, le métier, et le nom de l'instance. Présentations :

| Processus | Son métier |
|-----------|------------|
| `PMON` (*process monitor*) | le surveillant : quand un utilisateur est coupé brutalement, il fait le ménage derrière lui |
| `SMON` (*system monitor*) | le réparateur : après un arrêt brutal, c'est lui qui remet la base d'aplomb |
| `DBW0` (*database writer*) | le magasinier : il redescend dans les fichiers les données modifiées en mémoire |
| `LGWR` (*log writer*) | le greffier : il écrit chaque modification dans le journal |
| `CKPT` (*checkpoint*) | le chef d'orchestre : il note jusqu'où le magasinier est arrivé |
| `MMON` (*manageability monitor*) | le statisticien : il relève les mesures de performance |
| `RECO` (*recoverer*) | le diplomate : il s'occupe des opérations à cheval sur plusieurs bases |

La même liste existe à l'intérieur de la base, dans `V$BGPROCESS` :

```sqlplus
SQL> COLUMN name FORMAT a6
SQL> COLUMN description FORMAT a40
SQL> SELECT name, description FROM v$bgprocess WHERE paddr <> '00' AND name IN ('PMON','SMON','DBW0','LGWR','CKPT','MMON','RECO') ORDER BY name;

NAME   DESCRIPTION
------ ----------------------------------------
CKPT   checkpoint
DBW0   db writer process 0
LGWR   Redo etc.
MMON   Manageability Monitor Process
PMON   process cleanup
RECO   distributed recovery
SMON   System Monitor Process

7 rows selected.
```

::: question
`LGWR` a pour description « Redo etc. ». C'est une blague ?
:::

Pas du tout, c'est vraiment ce qui est écrit dans le logiciel. Même les ingénieurs d'Oracle ont parfois la flemme d'écrire la documentation.

#### Pourquoi deux façons d'écrire ?

Regardons de plus près le magasinier et le greffier, car leur duo explique une bonne part du fonctionnement d'Oracle.

Quand Karim enregistre une arrivée et valide avec `COMMIT`, que se passe-t-il ? On pourrait croire qu'Oracle écrit aussitôt la nouvelle ligne dans le fichier de données. Eh bien non : ce serait trop lent, car il faudrait aller écrire un peu partout sur le disque.

À la place, le greffier `LGWR` note la modification **à la suite** des autres, dans un journal. C'est très rapide : il n'y a qu'à ajouter une ligne au bout. Dès que c'est fait, Karim reçoit sa confirmation. Le magasinier `DBW0`, lui, rangera la donnée à sa vraie place plus tard, quand il aura un moment.

Et si le courant se coupe entre les deux ? La donnée n'est pas encore à sa place… mais elle est dans le journal. Au redémarrage, `SMON` relit le journal et refait ce qui manquait. Rien n'est perdu.

::: remember
Au moment du `COMMIT`, Oracle garantit que la modification est écrite dans le **journal**, pas dans le fichier de données. C'est ce journal qui permet de tout reconstituer après une panne.
:::

### La réserve : les fichiers

Descendons maintenant au sous-sol. Une base Oracle est faite de trois familles de fichiers.

#### Les fichiers de données

Ce sont les plus gros : ils contiennent les tables, les index, et tout le reste. La vue `DBA_DATA_FILES` en donne la liste :

```sqlplus
SQL> COLUMN tablespace_name FORMAT a12
SQL> COLUMN file_name FORMAT a44
SQL> SELECT file_id, tablespace_name, file_name, bytes/1024/1024 AS mo FROM dba_data_files ORDER BY file_id;

   FILE_ID TABLESPACE_N FILE_NAME                                            MO
---------- ------------ -------------------------------------------- ----------
         1 SYSTEM       /u01/app/oracle/oradata/ORCL/system01.dbf           800
         2 SYSAUX       /u01/app/oracle/oradata/ORCL/sysaux01.dbf           550
         3 UNDOTBS1     /u01/app/oracle/oradata/ORCL/undotbs01.dbf          200
         4 USERS        /u01/app/oracle/oradata/ORCL/users01.dbf            100
         5 HOTEL_DATA   /u01/app/oracle/oradata/ORCL/hotel01.dbf             20
```

Chaque fichier appartient à un **tablespace**, c'est-à-dire un espace de rangement auquel on donne un nom. Dans la vie courante, on parle du tablespace (« mets cette table dans `HOTEL_DATA` ») sans se soucier du fichier qui est derrière. Voici ceux que l'on trouve dans presque toutes les bases :

- `SYSTEM` : le catalogue d'Oracle, c'est-à-dire la description de tous les objets de la base. Sans lui, plus rien ;
- `SYSAUX` : son assistant, qui héberge les outils annexes, comme les relevés de performance ;
- `UNDOTBS1` : les anciennes versions des données modifiées, pour pouvoir revenir en arrière ;
- `USERS` : le tiroir par défaut des utilisateurs.

Et `HOTEL_DATA`, qui est propre à notre hôtel. Nous passerons tout le chapitre 9 avec les tablespaces.

#### Les autres fichiers

```sqlplus
SQL> COLUMN name FORMAT a50
SQL> COLUMN member FORMAT a50
SQL> SELECT name FROM v$controlfile;

NAME
--------------------------------------------------
/u01/app/oracle/oradata/ORCL/control01.ctl
/u01/app/oracle/oradata/ORCL/control02.ctl

SQL> SELECT group#, member FROM v$logfile ORDER BY group#;

    GROUP# MEMBER
---------- --------------------------------------------------
         1 /u01/app/oracle/oradata/ORCL/redo01.log
         2 /u01/app/oracle/oradata/ORCL/redo02.log
         3 /u01/app/oracle/oradata/ORCL/redo03.log

SQL> SELECT name FROM v$tempfile;

NAME
--------------------------------------------------
/u01/app/oracle/oradata/ORCL/temp01.dbf
```

- Les **fichiers de contrôle** (*control files*) : tout petits, et absolument essentiels. Ils contiennent la fiche d'identité de la base et la liste de tous ses autres fichiers. Il y en a deux, identiques, parce qu'on ne plaisante pas avec la carte d'identité ;
- les **journaux** (*redo logs*), où écrit le greffier. Ils sont trois, et servent à tour de rôle : quand le premier est plein, on passe au deuxième, puis au troisième, puis on revient au premier ;
- le **fichier temporaire** (*tempfile*), un brouillon pour les gros tris, quand la mémoire ne suffit pas.

Tout ce petit monde est rangé au même endroit, et vous pouvez le voir de vos yeux depuis Linux :

```console
oracle@srv-ora:~$ ls -l /u01/app/oracle/oradata/ORCL
total 1997276
-rw-r----- 1 oracle oinstall  15941632 Dec 28 08:05 control01.ctl
-rw-r----- 1 oracle oinstall  15941632 Dec 28 08:05 control02.ctl
-rw-r----- 1 oracle oinstall  20979712 Dec 28 08:05 hotel01.dbf
-rw-r----- 1 oracle oinstall  52429312 Dec 28 08:05 redo01.log
-rw-r----- 1 oracle oinstall  52429312 Dec 28 08:05 redo02.log
-rw-r----- 1 oracle oinstall  52429312 Dec 28 08:05 redo03.log
-rw-r----- 1 oracle oinstall 576724992 Dec 28 08:05 sysaux01.dbf
-rw-r----- 1 oracle oinstall 838868992 Dec 28 08:05 system01.dbf
-rw-r----- 1 oracle oinstall 104865792 Dec 28 08:05 temp01.dbf
-rw-r----- 1 oracle oinstall 209723392 Dec 28 08:05 undotbs01.dbf
-rw-r----- 1 oracle oinstall 104865792 Dec 28 08:05 users01.dbf
```

::: warning
Regardez la première colonne : `-rw-r-----`. Le propriétaire, `oracle`, peut lire et écrire ; son groupe peut lire ; les autres ne peuvent **rien** faire. C'est essentiel ! Quelqu'un qui pourrait copier ces fichiers emporterait toute la base sous le bras, sans avoir besoin du moindre mot de passe. Ne changez jamais ces droits « pour que ça marche ».
:::

::: question
Je vois deux fichiers de contrôle et trois journaux, mais ils sont tous sur le même disque. Si le disque meurt ?
:::

Alors on perd tout en même temps, et les doubles n'auront servi à rien. Sur un serveur sérieux, on répartit les copies sur des disques différents. Notre hôtel n'a qu'un disque ; c'est une raison de plus pour lire le cours sur RMAN.

### Quelle version, au juste ?

Dernière fiche d'identité, celle du logiciel :

```sqlplus
SQL> COLUMN banner_full FORMAT a70
SQL> SELECT banner_full FROM v$version;

BANNER_FULL
----------------------------------------------------------------------
Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Version 19.3.0.0.0
```

La vue `V$VERSION` donne le nom commercial (19c), l'édition (Enterprise Edition) et le numéro complet, `19.3.0.0.0`. Le deuxième chiffre est celui des mises à jour trimestrielles. Nous verrons au chapitre 44 pourquoi ce petit « 3 » devrait faire froncer les sourcils de tout responsable de la sécurité.

### En résumé

- La **base**, ce sont les fichiers sur le disque ; l'**instance**, c'est la mémoire et les processus.
- La **SGA** est la mémoire partagée : *Buffer Cache* pour les données, *Shared Pool* pour les requêtes déjà comprises, *Redo Buffers* pour les modifications en attente d'écriture. La **PGA** est la mémoire privée de chaque session.
- Les processus d'arrière-plan ont chacun leur métier : `PMON`, `SMON`, `DBW0`, `LGWR`, `CKPT`, `MMON`…
- Au `COMMIT`, c'est le journal qui est écrit. Les fichiers de données suivent plus tard.
- Trois familles de fichiers : données (rangées par tablespace), contrôle, journaux. Plus un fichier temporaire.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| l'état de l'instance | `V$INSTANCE` |
| l'état de la base | `V$DATABASE` |
| la mémoire | `SHOW SGA`, `V$SGAINFO`, `V$PGASTAT` |
| les processus d'arrière-plan | `V$BGPROCESS` |
| les fichiers | `DBA_DATA_FILES`, `V$CONTROLFILE`, `V$LOGFILE`, `V$TEMPFILE` |
| la version | `V$VERSION` |
