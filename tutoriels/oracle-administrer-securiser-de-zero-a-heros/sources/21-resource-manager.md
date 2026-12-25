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

{{step:ch21-avant}}

`INTERNAL_PLAN`, avec `CPU_MANAGED` à `OFF` : autant dire qu'il n'y a pas de règlement. Premier arrivé, premier servi.

Oracle livre pourtant quelques plans tout prêts. Le plus connu :

{{step:ch21-livres}}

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

{{step:ch21-sans-chantier}}

Refusé. `ORA-29371` : aucune **zone d'attente** n'est ouverte. (Les lignes `ORA-06512` qui suivent racontent seulement par où l'erreur est passée ; la première suffit.)

On ne réécrit pas un règlement ligne par ligne, sous les yeux des clients. On le rédige au bureau, on le relit, puis on l'affiche d'un coup. Trois étapes :

1. `CREATE_PENDING_AREA` ouvre le brouillon ;
2. on y écrit tout ce qu'on veut ;
3. `SUBMIT_PENDING_AREA` relit et publie.

{{step:ch21-groupes}}

Encore refusé, mais cette fois c'est une bonne nouvelle : Oracle a **relu**. `ORA-29377` : le groupe `OTHER_GROUPS` ne figure pas dans notre plan. Et que deviennent les sessions qui n'entrent dans aucune de nos files ? Nous n'avions rien prévu. Tout plan doit contenir une ligne pour « tous les autres ».

Le brouillon n'est pas perdu, il est resté ouvert. On ajoute la ligne manquante et on publie :

{{step:ch21-autres}}

{{step:ch21-directives}}

::: remember
Un `SUBMIT` en échec garde le brouillon ouvert. Un nouveau `CREATE_PENDING_AREA`, au contraire, recommence à zéro. Et pour tout abandonner : `CLEAR_PENDING_AREA`.
:::

### Qui va dans quelle file ?

Le règlement existe, encore faut-il orienter les gens. On associe chaque compte à un groupe :

{{step:ch21-ranger}}

`ORACLE_USER` signifie « d'après le compte Oracle ». Il y a d'autres critères : le service (`SERVICE_NAME`), le programme (`CLIENT_PROGRAM`), la machine (`CLIENT_MACHINE`). Très utile quand toute une application se connecte avec le même compte.

### Afficher le règlement

Rien n'a encore changé pour personne. Un plan ne sert que lorsqu'il est en vigueur, et c'est un simple paramètre :

{{step:ch21-activer}}

`CPU_MANAGED` est passé à `ON`. Lucie se connecte :

{{step:ch21-lucie}}

Karim aussi :

{{step:ch21-karim}}

Où Oracle les a-t-il rangés ?

{{step:ch21-qui}}

Chacun dans sa file. Et regardez la dernière ligne : `SYS`, c'est-à-dire vous, est dans `OTHER_GROUPS`. Notre plan ne parle pas du groupe des administrateurs, nous voilà donc avec « tous les autres », à dix pour cent.

::: warning
Le jour où la base sera débordée, c'est vous qui en aurez besoin en premier. Dans un vrai plan, donnez toujours une bonne part à `SYS_GROUP`.
:::

### Le règlement qui change tout seul

Voici un piège qui a occupé bien des lundis matin. Vous souvenez-vous des fenêtres de maintenance du chapitre 15 ? Chaque soir à 22 heures, une fenêtre s'ouvre **et installe son propre plan**, `DEFAULT_MAINTENANCE_PLAN`. Le vôtre est mis de côté jusqu'à la fermeture, à 2 heures.

Souvent, c'est ce que l'on veut. Quand ça ne l'est pas, on ajoute un préfixe :

{{step:ch21-forcer}}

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

{{step:ch21-exo}}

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
