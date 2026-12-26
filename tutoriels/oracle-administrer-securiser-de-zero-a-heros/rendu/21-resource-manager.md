## Partager les ressources avec Resource Manager

Fin de mois. Lucie lance le grand bilan annuel à 11 h 30, en plein départ des clients. Le processeur est occupé à cent pour cent, et la réception attend. Personne n'est en tort : Lucie fait son travail, Oracle aussi. Il a deux demandes, il les sert à égalité.

Un grand hôtel règle cela sans se fâcher, avec deux files au comptoir : une pour ceux qui ont un taxi dehors, une pour ceux qui ont le temps. Chez Oracle, ces files portent un nom : **Resource Manager**.

### Le vocabulaire en trois mots

- Un **groupe de consommateurs** (*consumer group*) : une file. On y range des sessions qui méritent le même traitement.
- Un **plan** : le règlement affiché au comptoir. Un seul est en vigueur à la fois.
- Une **directive** : une ligne du règlement. « Dans ce plan, ce groupe a droit à tant. »

::: info
Resource Manager fait partie de l'Enterprise Edition. Il n'existe pas en Standard Edition 2.
:::

### Le règlement actuel

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN name FORMAT a28
SQL> SELECT name, cpu_managed FROM v$rsrc_plan WHERE is_top_plan = 'TRUE';

NAME                         CPU
---------------------------- ---
INTERNAL_PLAN                OFF
```

`INTERNAL_PLAN`, avec `CPU_MANAGED` à `OFF` : autant dire qu'il n'y a pas de règlement. Premier arrivé, premier servi.

Oracle livre pourtant quelques plans tout prêts. Le plus connu :

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN group_or_subplan FORMAT a24
SQL> SELECT group_or_subplan, mgmt_p1 FROM dba_rsrc_plan_directives
  2  WHERE plan = 'DEFAULT_PLAN' ORDER BY mgmt_p1 DESC;

GROUP_OR_SUBPLAN            MGMT_P1
------------------------ ----------
SYS_GROUP                        90
OTHER_GROUPS                      9
ORA$AUTOTASK                      1
```

`MGMT_P1` est la part de processeur au premier niveau, en pourcentage. Ici, les administrateurs (`SYS_GROUP`) ont 90, les autres se partagent le reste. Un plan pensé pour que vous puissiez toujours réparer la base, même débordée.

::: question
La réception ne pourra donc jamais dépasser son pourcentage ?
:::

Si ! C'est le point le plus mal compris de tout le sujet. Ces parts sont des **garanties**, pas des plafonds. Quand le processeur est libre, chacun prend ce qu'il veut. Les pourcentages ne s'appliquent que lorsqu'il n'y en a pas pour tout le monde. À trois heures du matin, Lucie aura toute la machine.

### Un exemple avec des chiffres

Prenons le règlement que nous allons écrire : 70 pour la réception, 20 pour la comptabilité, 10 pour tous les autres. Que se passe-t-il selon l'heure ?

| La situation | Réception | Comptabilité | Les autres |
|--------------|-----------|--------------|------------|
| tout le monde travaille à fond | 70 % | 20 % | 10 % |
| la réception est au calme | presque rien | environ 67 % | environ 33 % |
| seule Lucie travaille | rien | 100 % | rien |

Regardez la deuxième ligne. La part que la réception n'utilise pas n'est pas perdue : elle est redistribuée aux autres, dans les proportions qui restent, vingt pour dix, donc deux pour un. Et la troisième dit l'essentiel : un groupe seul a toute la machine, même s'il n'a que vingt sur le papier.

::: info
C'est aussi pour cela qu'un plan ne rend jamais une base plus rapide. Il ne fabrique pas de processeur. Il choisit seulement **qui attend** quand il n'y en a plus. Si tout le monde attend tout le temps, le remède se trouve dans les chapitres 17 à 19.
:::

### Ouvrir un chantier

Allons-y, créons notre file :

```sqlplus
SQL> EXEC DBMS_RESOURCE_MANAGER.CREATE_CONSUMER_GROUP('RECEPTION', 'La reception')
BEGIN DBMS_RESOURCE_MANAGER.CREATE_CONSUMER_GROUP('RECEPTION', 'La reception'); END;

*
ERROR at line 1:
ORA-29371: pending area is not active
ORA-06512: at "SYS.DBMS_RMIN_SYS", line 1503
ORA-06512: at "SYS.DBMS_RMIN_SYS", line 834
ORA-06512: at "SYS.DBMS_RMIN_SYS", line 1453
ORA-06512: at "SYS.DBMS_RESOURCE_MANAGER", line 175
ORA-06512: at line 1
```

Refusé. `ORA-29371` : aucune **zone d'attente** n'est ouverte. (Les lignes `ORA-06512` qui suivent racontent seulement par où l'erreur est passée ; la première suffit.)

On ne réécrit pas un règlement ligne par ligne, sous les yeux des clients. On le rédige au bureau, on le relit, puis on l'affiche d'un coup. Trois étapes :

1. `CREATE_PENDING_AREA` ouvre le brouillon ;
2. on y écrit tout ce qu'on veut ;
3. `SUBMIT_PENDING_AREA` relit et publie.

```sqlplus
SQL> BEGIN
  2    DBMS_RESOURCE_MANAGER.CREATE_PENDING_AREA;
  3    DBMS_RESOURCE_MANAGER.CREATE_CONSUMER_GROUP('RECEPTION', 'Les clients attendent');
  4    DBMS_RESOURCE_MANAGER.CREATE_CONSUMER_GROUP('COMPTABILITE', 'Peut attendre un peu');
  5    DBMS_RESOURCE_MANAGER.CREATE_PLAN('PLAN_HOTEL', 'La reception d''abord');
  6    DBMS_RESOURCE_MANAGER.CREATE_PLAN_DIRECTIVE('PLAN_HOTEL', 'RECEPTION', 'Priorite', mgmt_p1 => 70);
  7    DBMS_RESOURCE_MANAGER.CREATE_PLAN_DIRECTIVE('PLAN_HOTEL', 'COMPTABILITE', 'Le reste', mgmt_p1 => 20);
  8    DBMS_RESOURCE_MANAGER.SUBMIT_PENDING_AREA;
  9  END;
 10  /
BEGIN
*
ERROR at line 1:
ORA-29377: consumer group OTHER_GROUPS is not part of top-plan PLAN_HOTEL
ORA-06512: at "SYS.DBMS_RMIN_SYS", line 3743
ORA-06512: at "SYS.DBMS_SYS_ERROR", line 95
ORA-06512: at "SYS.DBMS_RMIN_SYS", line 3733
ORA-06512: at "SYS.DBMS_RMIN_SYS", line 3794
ORA-06512: at "SYS.DBMS_RMIN_SYS", line 3806
ORA-06512: at "SYS.DBMS_RMIN_SYS", line 4451
ORA-06512: at "SYS.DBMS_RESOURCE_MANAGER", line 679
ORA-06512: at line 8
```

Encore refusé, mais cette fois c'est une bonne nouvelle : Oracle a **relu**. `ORA-29377` : le groupe `OTHER_GROUPS` ne figure pas dans notre plan. Et que deviennent les sessions qui n'entrent dans aucune de nos files ? Nous n'avions rien prévu. Tout plan doit contenir une ligne pour « tous les autres ».

Le brouillon n'est pas perdu, il est resté ouvert. On ajoute la ligne manquante et on publie :

```sqlplus
SQL> BEGIN
  2    DBMS_RESOURCE_MANAGER.CREATE_PLAN_DIRECTIVE('PLAN_HOTEL', 'OTHER_GROUPS', 'Tous les autres', mgmt_p1 => 10);
  3    DBMS_RESOURCE_MANAGER.SUBMIT_PENDING_AREA;
  4  END;
  5  /

PL/SQL procedure successfully completed.
```

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN group_or_subplan FORMAT a16
SQL> COLUMN comments FORMAT a24
SQL> SELECT group_or_subplan, mgmt_p1, comments FROM dba_rsrc_plan_directives
  2  WHERE plan = 'PLAN_HOTEL' ORDER BY mgmt_p1 DESC;

GROUP_OR_SUBPLAN    MGMT_P1 COMMENTS
---------------- ---------- ------------------------
RECEPTION                70 Priorite
COMPTABILITE             20 Le reste
OTHER_GROUPS             10 Tous les autres
```

::: remember
Un `SUBMIT` en échec garde le brouillon ouvert. Un nouveau `CREATE_PENDING_AREA`, au contraire, recommence à zéro. Et pour tout abandonner : `CLEAR_PENDING_AREA`.
:::

### Qui va dans quelle file ?

Le règlement existe, encore faut-il orienter les gens. On associe chaque compte à un groupe :

```sqlplus
SQL> BEGIN
  2    DBMS_RESOURCE_MANAGER.CREATE_PENDING_AREA;
  3    DBMS_RESOURCE_MANAGER.SET_CONSUMER_GROUP_MAPPING('ORACLE_USER', 'KARIM', 'RECEPTION');
  4    DBMS_RESOURCE_MANAGER.SET_CONSUMER_GROUP_MAPPING('ORACLE_USER', 'HOTEL', 'RECEPTION');
  5    DBMS_RESOURCE_MANAGER.SET_CONSUMER_GROUP_MAPPING('ORACLE_USER', 'LUCIE', 'COMPTABILITE');
  6    DBMS_RESOURCE_MANAGER.SUBMIT_PENDING_AREA;
  7  END;
  8  /

PL/SQL procedure successfully completed.
```

`ORACLE_USER` signifie « d'après le compte Oracle ». Il y a d'autres critères : le service (`SERVICE_NAME`), le programme (`CLIENT_PROGRAM`), la machine (`CLIENT_MACHINE`). Très utile quand toute une application se connecte avec le même compte.

### Afficher le règlement

Rien n'a encore changé pour personne. Un plan ne sert que lorsqu'il est en vigueur, et c'est un simple paramètre :

```sqlplus
SQL> ALTER SYSTEM SET resource_manager_plan = 'PLAN_HOTEL';

System altered.

SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN name FORMAT a28
SQL> SELECT name, cpu_managed FROM v$rsrc_plan WHERE is_top_plan = 'TRUE';

NAME                         CPU
---------------------------- ---
PLAN_HOTEL                   ON
```

`CPU_MANAGED` est passé à `ON`. Lucie se connecte :

```sqlplus
oracle@srv-ora:~$ sqlplus lucie/compta

Connected to:
Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Version 19.3.0.0.0

SQL> SELECT COUNT(*) FROM hotel.factures;

  COUNT(*)
----------
         5
```

Karim aussi :

```sqlplus
oracle@srv-ora:~$ sqlplus karim/karim

Connected to:
Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Version 19.3.0.0.0

SQL> SELECT COUNT(*) FROM hotel.chambres;

  COUNT(*)
----------
         8
```

Où Oracle les a-t-il rangés ?

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN username FORMAT a10
SQL> COLUMN resource_consumer_group FORMAT a24
SQL> SELECT username, resource_consumer_group FROM v$session
  2  WHERE username IN ('KARIM', 'LUCIE', 'SYS') AND type = 'USER' ORDER BY username;

USERNAME   RESOURCE_CONSUMER_GROUP
---------- ------------------------
KARIM      RECEPTION
LUCIE      COMPTABILITE
SYS        OTHER_GROUPS
```

Chacun dans sa file. Et regardez la dernière ligne : `SYS`, c'est-à-dire vous, est dans `OTHER_GROUPS`. Notre plan ne parle pas du groupe des administrateurs, nous voilà donc avec « tous les autres », à dix pour cent.

::: warning
Le jour où la base sera débordée, c'est vous qui en aurez besoin en premier. Dans un vrai plan, donnez toujours une bonne part à `SYS_GROUP`.
:::

### Le règlement qui change tout seul

Voici un piège qui a occupé bien des lundis matin. Vous souvenez-vous des fenêtres de maintenance du chapitre 15 ? Chaque soir à 22 heures, une fenêtre s'ouvre **et installe son propre plan**, `DEFAULT_MAINTENANCE_PLAN`. Le vôtre est mis de côté jusqu'à la fermeture, à 2 heures.

Souvent, c'est ce que l'on veut. Quand ça ne l'est pas, on ajoute un préfixe :

```sqlplus
SQL> ALTER SYSTEM SET resource_manager_plan = 'FORCE:PLAN_HOTEL';

System altered.

SQL> SHOW PARAMETER resource_manager_plan

NAME                                 TYPE        VALUE
------------------------------------ ----------- ------------------------------
resource_manager_plan                string      FORCE:PLAN_HOTEL
```

`FORCE:` interdit au planificateur de changer le plan.

### Au-delà du processeur

Une directive accepte bien d'autres limites. Les plus utiles :

| Paramètre | Ce qu'il règle |
|-----------|----------------|
| `active_sess_pool_p1` | nombre de sessions du groupe actives en même temps ; les suivantes attendent |
| `max_idle_time` | durée d'inactivité, en secondes, avant qu'une session soit coupée |
| `switch_time` et `switch_group` | après tant de secondes de calcul, la session change de file |
| `utilization_limit` | un vrai plafond, cette fois, en pourcentage |

Commencez sans elles. Un plan simple, compris de tous, vaut mieux qu'un chef-d'œuvre que personne n'ose modifier.

::: warning
**Dans votre laboratoire, une seule de ces quatre lignes agit : `max_idle_time`.** Une seconde après la limite, la session est coupée ; à sa commande suivante, l'utilisateur lit `ORA-03135: connection lost contact`, et le journal d'alerte note `Reason = resource manager max_idle_time`. Les trois autres apparaissent dans `DBA_RSRC_PLAN_DIRECTIVES`, mais aucune session n'attendra ni ne sera changée de file. Il en va de même des pourcentages, puisque le processeur du simulateur n'est jamais saturé. Sur une vraie base 19c, tout cela s'applique. Un profil sait lui aussi couper les sessions inactives, avec `IDLE_TIME` : nous en parlerons au chapitre 25.
:::

### À vous de jouer

La nuit, les priorités s'inversent : les gros traitements passent d'abord. Créez un groupe `NUIT` et un plan `PLAN_NUIT` qui lui donne 60, et 40 à tous les autres. Mettez-le en vigueur, puis revenez à la situation du début du chapitre, sans plan du tout.

#### Correction

```sqlplus
SQL> BEGIN
  2    DBMS_RESOURCE_MANAGER.CREATE_PENDING_AREA;
  3    DBMS_RESOURCE_MANAGER.CREATE_CONSUMER_GROUP('NUIT', 'Les travaux de nuit');
  4    DBMS_RESOURCE_MANAGER.CREATE_PLAN('PLAN_NUIT', 'De minuit a six heures');
  5    DBMS_RESOURCE_MANAGER.CREATE_PLAN_DIRECTIVE('PLAN_NUIT', 'NUIT', 'Les gros traitements', mgmt_p1 => 60);
  6    DBMS_RESOURCE_MANAGER.CREATE_PLAN_DIRECTIVE('PLAN_NUIT', 'OTHER_GROUPS', 'Les autres', mgmt_p1 => 40);
  7    DBMS_RESOURCE_MANAGER.SUBMIT_PENDING_AREA;
  8  END;
  9  /

PL/SQL procedure successfully completed.

SQL> ALTER SYSTEM SET resource_manager_plan = 'PLAN_NUIT';

System altered.

SQL> ALTER SYSTEM SET resource_manager_plan = '';

System altered.
```

Un plan vide, `''`, et la base revient à `INTERNAL_PLAN`. Pour changer de plan matin et soir, vous savez déjà faire : deux jobs du planificateur, un à 6 heures, un à minuit.

### En résumé

- Un **groupe** réunit des sessions, un **plan** est un règlement, une **directive** relie les deux.
- Les pourcentages sont des garanties : ils ne jouent que lorsque le processeur est saturé.
- Tout se modifie dans une zone d'attente, publiée d'un coup par `SUBMIT_PENDING_AREA`.
- Chaque plan doit prévoir `OTHER_GROUPS`. Pensez aussi à `SYS_GROUP`.
- Les fenêtres de maintenance changent le plan, sauf avec le préfixe `FORCE:`.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| le plan en vigueur | `V$RSRC_PLAN`, `resource_manager_plan` |
| le contenu d'un plan | `DBA_RSRC_PLAN_DIRECTIVES` |
| le groupe d'une session | `V$SESSION.RESOURCE_CONSUMER_GROUP` |
| qui va où | `DBA_RSRC_GROUP_MAPPINGS` |
| la consommation par groupe | `V$RSRC_CONSUMER_GROUP` |
