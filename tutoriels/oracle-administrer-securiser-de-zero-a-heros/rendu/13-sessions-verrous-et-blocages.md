## Sessions, verrous et blocages

Lundi, onze heures. Lucie, de la comptabilité, vous appelle : « L'application est plantée. J'ai cliqué sur *Enregistrer* et le sablier tourne depuis vingt minutes. » Vous vérifiez : la base répond parfaitement, le serveur se tourne les pouces, personne d'autre ne se plaint.

Rien n'est planté. Lucie fait la queue. Elle attend quelqu'un qui est parti déjeuner, et ni elle ni lui ne le savent.

Ce chapitre vous apprend à voir cette file d'attente invisible, à trouver qui la tient, et à décider quoi faire.

### Une session, c'est qui ?

Chaque personne, ou chaque programme, connectée à la base ouvre une **session**. C'est un peu la carte du client à l'hôtel : elle dit qui il est, d'où il vient, ce qu'il est en train de faire. Une session porte deux numéros, `SID` et `SERIAL#`. Le premier est réutilisé quand quelqu'un part ; le second change alors, pour éviter de confondre l'ancien et le nouveau.

Pour ce chapitre, il vous faut **trois terminaux** ouverts côte à côte sur `SRV-ORA` : un pour Karim, un pour Lucie, un pour vous. C'est important : chaque fenêtre est une session, et c'est leur rencontre qui nous intéresse. L'invite est la même dans les trois, alors regardez bien, avant chaque exemple, dans quelle fenêtre nous sommes.

D'abord, dans la vôtre, on donne à Lucie de quoi participer :

```sqlplus
SQL> GRANT UPDATE ON hotel.reservations TO lucie;

Grant succeeded.
```

### Deux personnes, une même ligne

**Fenêtre de Karim.** Un client de la chambre 201 prolonge son séjour. Karim modifie la réservation numéro 5, de quatre nuits à six :

```sqlplus
oracle@srv-ora:~$ sqlplus karim/karim
Last Successful login time: Mon Dec 28 2026 08:16:56 +00:00

Connected to:
Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Version 19.3.0.0.0

SQL> UPDATE hotel.reservations SET nuits = 6 WHERE reservation_id = 5;

1 row updated.

SQL> SELECT reservation_id, nuits FROM hotel.reservations WHERE reservation_id = 5;

RESERVATION_ID      NUITS
-------------- ----------
             5          6
```

Il n'a pas tapé `COMMIT`. Le téléphone a sonné.

**Fenêtre de Lucie.** Elle regarde la même réservation :

```sqlplus
oracle@srv-ora:~$ sqlplus lucie/compta
Last Successful login time: Mon Dec 28 2026 08:16:56 +00:00

Connected to:
Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Version 19.3.0.0.0

SQL> SELECT reservation_id, nuits FROM hotel.reservations WHERE reservation_id = 5;

RESERVATION_ID      NUITS
-------------- ----------
             5          4
```

Quatre nuits. Lucie voit la dernière valeur **validée**, reconstruite grâce à l'annulation (c'était le chapitre 11). Remarquez surtout qu'elle l'a obtenue tout de suite.

::: remember
Dans Oracle, celui qui lit n'attend jamais celui qui écrit, et celui qui écrit n'attend jamais celui qui lit.
:::

Et si elle modifie une **autre** réservation ?

```sqlplus
SQL> UPDATE hotel.reservations SET nuits = 3 WHERE reservation_id = 6;

1 row updated.

SQL> COMMIT;

Commit complete.
```

Aucun problème. Oracle ne ferme pas la table à clé, il ne verrouille que les lignes touchées. C'est un hôtel où chaque chambre a sa propre serrure : le ménage de la 201 n'empêche personne d'entrer dans la 102.

Maintenant, la même ligne que Karim :

```sqlplus
SQL> UPDATE hotel.reservations SET nuits = 5 WHERE reservation_id = 5;
```

Et… rien. Pas d'erreur, pas de réponse, pas même l'invite `SQL>`. Voilà le sablier de Lucie. Deux personnes ne peuvent pas modifier la même ligne en même temps : Karim a posé un **verrou** (*lock*) dessus, et Lucie patiente jusqu'à ce qu'il se décide.

::: question
Combien de temps va-t-elle attendre ?
:::

Jusqu'à la fin de la transaction de Karim. S'il revient dans trois heures, trois heures. Oracle ne se lasse pas.

### Voir la file d'attente

**Votre fenêtre.** Une minute et demie a passé. La vue des sessions est `V$SESSION`, et elle a une centaine de colonnes ; en voici sept :

```sqlplus
SQL> SET LINESIZE 110
SQL> COLUMN username FORMAT a8
SQL> COLUMN event FORMAT a30
SQL> COLUMN machine FORMAT a10
SQL> COLUMN attend FORMAT a8
SQL> COLUMN bloque FORMAT a8
SQL> SELECT sid, serial#, username, status, blocking_session, event, seconds_in_wait AS secondes
  2  FROM v$session WHERE type = 'USER' AND username IS NOT NULL;

       SID    SERIAL# USERNAME STATUS   BLOCKING_SESSION EVENT                            SECONDES
---------- ---------- -------- -------- ---------------- ------------------------------ ----------
        42      32799 KARIM    INACTIVE                  SQL*Net message from client             0
        43      24262 LUCIE    ACTIVE                 42 enq: TX - row lock contention          95
        44      48616 SYS      ACTIVE                    SQL*Net message from client             0
```

Lisons ligne par ligne :

- **Karim** est `INACTIVE`, et il attend `SQL*Net message from client` : en clair, la base attend qu'*il* tape quelque chose. C'est l'événement des gens partis déjeuner ;
- **Lucie** est `ACTIVE`, et bloquée. La colonne `BLOCKING_SESSION` désigne le coupable par son SID, et `EVENT` donne la raison : `enq: TX - row lock contention`, une dispute pour une ligne ;
- et `SYS`, c'est vous.

::: warning
Le piège classique est de chercher le problème chez la session `ACTIVE`, celle qui « travaille ». Ici, le responsable est la session endormie. Une session inactive **avec une transaction ouverte** est la chose la plus dangereuse de la salle.
:::

### Les verrous eux-mêmes

```sqlplus
SQL> SELECT sid, type, lmode, request, block FROM v$lock WHERE type IN ('TM', 'TX') ORDER BY sid, type;

       SID TY      LMODE    REQUEST      BLOCK
---------- -- ---------- ---------- ----------
        42 TM          3          0          0
        42 TX          6          0          1
        43 TM          3          0          0
        43 TX          0          6          0
```

Deux types de verrous nous intéressent :

- `TX`, le verrou de **transaction**. `LMODE` 6 signifie « je le tiens, pour moi tout seul » ; `REQUEST` 6, « je le demande ». Celui de Karim a `BLOCK` à 1 : il en gêne un autre ;
- `TM`, le verrou de **table**, en mode 3. C'est un verrou poli : plusieurs sessions peuvent l'avoir ensemble. Il ne sert qu'à empêcher quelqu'un de supprimer ou de transformer la table pendant qu'on y travaille.

De quelle table parle-t-on, au fait ?

```sqlplus
SQL> SET LINESIZE 110
SQL> COLUMN username FORMAT a8
SQL> COLUMN event FORMAT a30
SQL> COLUMN machine FORMAT a10
SQL> COLUMN attend FORMAT a8
SQL> COLUMN bloque FORMAT a8
SQL> COLUMN object_name FORMAT a16
SQL> COLUMN oracle_username FORMAT a16
SQL> SELECT o.object_name, l.oracle_username, l.session_id, l.locked_mode
  2  FROM v$locked_object l JOIN dba_objects o ON o.object_id = l.object_id;

OBJECT_NAME      ORACLE_USERNAME  SESSION_ID LOCKED_MODE
---------------- ---------------- ---------- -----------
RESERVATIONS     KARIM                    42           3
RESERVATIONS     LUCIE                    43           3
```

### Le dénouement

**Fenêtre de Karim.** Il raccroche, et termine enfin :

```sqlplus
SQL> COMMIT;

Commit complete.
```

**Fenêtre de Lucie.** À la même seconde, sans qu'elle ait touché à rien, sa commande aboutit :

```sqlplus
SQL> UPDATE hotel.reservations SET nuits = 5 WHERE reservation_id = 5;

1 row updated.

SQL> ROLLBACK;

Rollback complete.
```

Attention, pourtant : elle vient d'écrire « 5 nuits » par-dessus les « 6 nuits » de Karim, sans jamais avoir vu sa modification. Elle a bien fait d'annuler. Ce petit drame porte un nom, la **mise à jour perdue**, et on l'évite en réservant la ligne *avant* de réfléchir.

### Réserver une ligne : FOR UPDATE

**Fenêtre de Karim.** `FOR UPDATE` lit une ligne et pose le verrou en même temps. « Je la regarde, et personne n'y touche » :

```sqlplus
SQL> SELECT reservation_id, nuits FROM hotel.reservations WHERE reservation_id = 5 FOR UPDATE;

RESERVATION_ID      NUITS
-------------- ----------
             5          6
```

**Fenêtre de Lucie.** On peut aussi choisir comment réagir quand la place est prise :

```sqlplus
SQL> SELECT nuits FROM hotel.reservations WHERE reservation_id = 5 FOR UPDATE NOWAIT;
SELECT nuits FROM hotel.reservations WHERE reservation_id = 5 FOR UPDATE NOWAIT
                        *
ERROR at line 1:
ORA-00054: resource busy and acquire with NOWAIT specified or timeout expired

SQL> SELECT nuits FROM hotel.reservations WHERE reservation_id = 5 FOR UPDATE WAIT 5;
SELECT nuits FROM hotel.reservations WHERE reservation_id = 5 FOR UPDATE WAIT 5
                        *
ERROR at line 1:
ORA-30006: resource busy; acquire with WAIT timeout expired

SQL> SELECT reservation_id, nuits FROM hotel.reservations WHERE reservation_id >= 4 FOR UPDATE SKIP LOCKED;

RESERVATION_ID      NUITS
-------------- ----------
             4          1
             6          3
             7          7
             8          2

SQL> ROLLBACK;

Rollback complete.
```

Trois tempéraments :

- `NOWAIT` : « Occupé ? Tant pis, je reviendrai. » La réponse est immédiate, `ORA-00054` ;
- `WAIT 5` : « Je patiente cinq secondes, pas une de plus », puis `ORA-30006` ;
- `SKIP LOCKED` : « Donnez-moi ce qui est libre. » La réservation 5 manque dans la liste. C'est idéal quand plusieurs personnes se partagent une pile de travail.

Une application bien écrite utilise l'un des trois, et affiche « Karim modifie déjà cette réservation » au lieu d'un sablier.

::: info
Vous rencontrerez aussi `ORA-00054` en administrateur. Un `ALTER TABLE` ou un `DROP TABLE` a besoin de la table pour lui seul, et il n'attend pas : si quelqu'un y a une transaction ouverte, il échoue aussitôt.
:::

### L'étreinte mortelle

Karim modifie la réservation 1. Lucie, la 3. Jusque-là, tout va bien :

```sqlplus
SQL> ROLLBACK;

Rollback complete.

SQL> UPDATE hotel.reservations SET nuits = 2 WHERE reservation_id = 1;

1 row updated.
```

```sqlplus
SQL> UPDATE hotel.reservations SET nuits = 2 WHERE reservation_id = 3;

1 row updated.
```

Maintenant, Karim a besoin de la 3, que tient Lucie. Il attend.

```sqlplus
SQL> UPDATE hotel.reservations SET nuits = 2 WHERE reservation_id = 3;
```

Et Lucie a besoin de la 1, que tient Karim. Elle attend aussi.

```sqlplus
SQL> UPDATE hotel.reservations SET nuits = 2 WHERE reservation_id = 1;
```

Chacun attend que l'autre s'en aille. C'est un **interblocage** (*deadlock*) : deux clients très polis devant une porte, « après vous », « je n'en ferai rien », jusqu'à la fin des temps. Oracle surveille ce genre de situation, et en quelques secondes il tranche. **Fenêtre de Karim** :

```sqlplus
SQL> UPDATE hotel.reservations SET nuits = 2 WHERE reservation_id = 3;
UPDATE hotel.reservations SET nuits = 2 WHERE reservation_id = 3
                              *
ERROR at line 1:
ORA-00060: deadlock detected while waiting for resource

SQL> ROLLBACK;

Rollback complete.
```

`ORA-00060`. Lisez bien ce qui est annulé : **la dernière instruction seulement**. La modification de la réservation 1 est toujours là, avec son verrou, et Lucie attend encore. C'est à Karim, ou à son application, de faire `ROLLBACK`. Alors, et alors seulement :

```sqlplus
SQL> UPDATE hotel.reservations SET nuits = 2 WHERE reservation_id = 1;

1 row updated.

SQL> ROLLBACK;

Rollback complete.
```

::: info
Un interblocage n'est pas une panne de la base, c'est un défaut du programme. Le remède est presque toujours le même : que tout le monde prenne les lignes **dans le même ordre**, par exemple par numéro croissant.
:::

### Quand il faut trancher soi-même

Karim recommence. Il modifie la réservation 5, et cette fois il rentre chez lui.

```sqlplus
SQL> UPDATE hotel.reservations SET nuits = 7 WHERE reservation_id = 5;

1 row updated.
```

```sqlplus
SQL> UPDATE hotel.reservations SET nuits = 5 WHERE reservation_id = 5;
```

Vingt minutes plus tard, Lucie vous appelle. **Votre fenêtre** : une jointure de `V$SESSION` avec elle-même, d'un côté celui qui attend, de l'autre celui qui bloque :

```sqlplus
SQL> SET LINESIZE 110
SQL> COLUMN username FORMAT a8
SQL> COLUMN event FORMAT a30
SQL> COLUMN machine FORMAT a10
SQL> COLUMN attend FORMAT a8
SQL> COLUMN bloque FORMAT a8
SQL> SELECT a.username AS attend, b.username AS bloque, b.sid, b.serial#, b.machine, b.status
  2  FROM v$session a JOIN v$session b ON b.sid = a.blocking_session;

ATTEND   BLOQUE          SID    SERIAL# MACHINE    STATUS
-------- -------- ---------- ---------- ---------- --------
LUCIE    KARIM            42      32799 srv-ora    INACTIVE
```

Avant toute chose, on **téléphone**. « Karim, vous avez une modification en cours, je peux ? » Fermer une session, c'est annuler tout ce qu'elle n'a pas validé. Peut-être une ligne, peut-être une matinée de saisie.

Karim ne répond pas. La transaction dure depuis vingt minutes, la comptabilité est arrêtée : vous tranchez.

```sqlplus
SQL> ALTER SYSTEM KILL SESSION '42,32799' IMMEDIATE;

System altered.
```

Il faut les deux numéros, `SID` et `SERIAL#`. Sans le second, vous risqueriez d'expulser le client suivant, arrivé entre-temps avec le même SID. Le mot `IMMEDIATE` demande de couper la connexion sans attendre.

**Fenêtre de Lucie** :

```sqlplus
SQL> UPDATE hotel.reservations SET nuits = 5 WHERE reservation_id = 5;

1 row updated.

SQL> COMMIT;

Commit complete.

SQL> SELECT reservation_id, nuits FROM hotel.reservations WHERE reservation_id = 5;

RESERVATION_ID      NUITS
-------------- ----------
             5          5
```

Et quand Karim reviendra demain matin, sa fenêtre lui apprendra la nouvelle :

```sqlplus
SQL> SELECT nuits FROM hotel.reservations WHERE reservation_id = 5;
SELECT nuits FROM hotel.reservations WHERE reservation_id = 5
*
ERROR at line 1:
ORA-03135: connection lost contact
Process ID: 103
Session ID: 42 Serial number: 32799
```

::: error
On ne supprime jamais une session sur la foi d'un simple SID griffonné il y a une heure. Relisez toujours `USERNAME`, `MACHINE` et `STATUS` juste avant. Et ne touchez jamais à une session dont la colonne `TYPE` vaut `BACKGROUND` : c'est un processus d'Oracle, et pour certains, l'instance entière s'arrête avec.
:::

### À vous de jouer

Vous en avez assez de réécrire cette jointure à chaque appel.

1. Avec le compte `hotel`, modifiez le prix de la chambre 101 sans valider. Vérifiez que Lucie peut toujours le lire.
2. Dans une autre fenêtre, toujours avec `hotel`, réservez la même chambre avec `FOR UPDATE`.
3. Écrivez une requête qui montre qui bloque qui, seulement si l'attente dépasse cinq minutes, et qui **rédige toute seule** l'ordre `ALTER SYSTEM KILL SESSION`.
4. Ne l'exécutez pas ! Libérez tout le monde proprement.

#### Correction

```sqlplus
oracle@srv-ora:~$ sqlplus hotel/hotel

Connected to:
Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Version 19.3.0.0.0

SQL> UPDATE hotel.chambres SET prix_nuit = 72 WHERE chambre_id = 101;

1 row updated.
```

```sqlplus
SQL> SELECT prix_nuit FROM hotel.chambres WHERE chambre_id = 101;

 PRIX_NUIT
----------
        68
```

```sqlplus
oracle@srv-ora:~$ sqlplus hotel/hotel
Last Successful login time: Mon Dec 28 2026 08:55:01 +00:00

Connected to:
Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Version 19.3.0.0.0

SQL> SELECT chambre_id FROM hotel.chambres WHERE chambre_id = 101 FOR UPDATE;
```

Sept minutes plus tard :

```sqlplus
SQL> SET LINESIZE 110
SQL> COLUMN username FORMAT a8
SQL> COLUMN event FORMAT a30
SQL> COLUMN machine FORMAT a10
SQL> COLUMN attend FORMAT a8
SQL> COLUMN bloque FORMAT a8
SQL> COLUMN ordre FORMAT a50
SQL> SELECT b.username AS bloque, a.username AS attend, a.seconds_in_wait AS secondes,
  2         'ALTER SYSTEM KILL SESSION ''' || b.sid || ',' || b.serial# || ''';' AS ordre
  3  FROM v$session a JOIN v$session b ON b.sid = a.blocking_session
  4  WHERE a.seconds_in_wait > 300;

BLOQUE   ATTEND     SECONDES ORDRE
-------- -------- ---------- --------------------------------------------------
HOTEL    HOTEL           420 ALTER SYSTEM KILL SESSION '49,28531';
```

Pour écrire une apostrophe dans un texte SQL, on la double : c'est ce qui donne ces drôles de `'''`. Gardez cette requête sous la main, elle vous servira toute votre carrière.

Voyez aussi que les deux sessions portent le même nom : on peut parfaitement se bloquer soi-même, avec deux fenêtres ouvertes. C'est même très fréquent.

Et on termine sans violence :

```sqlplus
SQL> ROLLBACK;

Rollback complete.

SQL> EXIT
Disconnected from Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Version 19.3.0.0.0
```

```sqlplus
SQL> SELECT chambre_id FROM hotel.chambres WHERE chambre_id = 101 FOR UPDATE;

CHAMBRE_ID
----------
       101

SQL> ROLLBACK;

Rollback complete.

SQL> EXIT
Disconnected from Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Version 19.3.0.0.0
```

### En résumé

- Une **session** se désigne par son `SID` et son `SERIAL#`.
- Les lecteurs et les écrivains ne se gênent pas. Deux écrivains sur la **même ligne**, si.
- Le verrou dure jusqu'au `COMMIT` ou au `ROLLBACK`. Des transactions courtes évitent presque tous les blocages.
- Le coupable est souvent `INACTIVE`. `BLOCKING_SESSION` le désigne.
- `FOR UPDATE` réserve une ligne ; `NOWAIT`, `WAIT n` et `SKIP LOCKED` évitent le sablier.
- `ORA-00060` annule une instruction, pas la transaction.
- `KILL SESSION` annule le travail en cours. On téléphone d'abord.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| qui est connecté, et ce qu'il attend | `V$SESSION` |
| les verrous tenus et demandés | `V$LOCK` |
| sur quelle table | `V$LOCKED_OBJECT` |
| qui attend qui, en une ligne | `DBA_WAITERS` |
