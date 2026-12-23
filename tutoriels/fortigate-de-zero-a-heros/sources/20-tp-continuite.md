## TP : trois pannes, trois réflexes

Trois chapitres, trois laboratoires : OSPF, SD-WAN, haute disponibilité. Vous les avez montés pas à pas, avec moi. Il est temps de les reprendre seul, et dans des conditions plus réalistes : quelque chose ne va pas, ou quelqu'un vous demande quelque chose.

Ce TP comporte trois missions indépendantes. Prenez-les dans l'ordre que vous voulez.

### Les consignes

**Mission 1 : le voisin disparu** (`05-routage-dynamique.json`). Un collègue zélé a lu qu'il fallait « mettre les interfaces OSPF en passive ». Il l'a fait, puis il est parti en congé. Depuis, plus personne n'a Internet.

1. Reproduisez son geste (la commande est donnée ci-dessous), puis trouvez la preuve de la panne **sans regarder la configuration en premier**.
2. Réparez.
3. Profitez-en pour que l'opérateur connaisse aussi le réseau de la salle de réunion, `192.168.30.0/24`, sans qu'un routeur branché dans cette salle puisse se faire passer pour un voisin.

**Mission 2 : la sauvegarde prend l'autre route** (`06-sdwan.json`). Chaque nuit, la sauvegarde vers `100.64.0.11` sature le lien A, celui des utilisateurs. Faites-la passer par le lien B, **sans** perdre la sauvegarde le jour où le lien B tombe.

**Mission 3 : prouver le cluster** (`07-ha.json`). L'auditeur doute : « Votre second pare-feu a-t-il vraiment la même configuration que le premier ? Et s'il prend la main, applique-t-il vos dernières règles ? » Démontrez-le, puis faites de `FGT-B` le primaire habituel.

Je vous laisse chercher. La correction est juste en dessous, mais vous savez ce que j'en pense !

### Mission 1 : le voisin disparu

Le geste du collègue :

{{step:tp5-ospf-incident}}

Une minute plus tard, le poste d'administration n'a plus Internet :

{{step:tp5-ospf-symptome}}

Le réflexe ? Remonter la chaîne : pas d'Internet, donc pas de route par défaut ; pas de route, donc pas de voisin.

{{step:tp5-ospf-voisins}}

La liste des voisins est vide et aucune route n'est apprise. Le problème n'est donc ni une politique, ni le NAT : c'est la conversation OSPF elle-même. **Maintenant** seulement, on ouvre la configuration :

{{step:tp5-ospf-config}}

`wan1` est passive. Souvenez-vous de l'encadré du chapitre 17 : une interface passive annonce son réseau, mais n'envoie aucun Hello. Pas de Hello, pas de voisin. On corrige, et on répond du même coup à la troisième question :

{{step:tp5-ospf-reparation}}

{{step:tp5-ospf-retour}}

Le voisin est de nouveau `Full` et la route par défaut est revenue. Quant à la salle de réunion, c'est l'opérateur qu'il faut interroger, puisque c'est lui qui devait apprendre quelque chose :

{{step:tp5-ospf-annonce}}

{{step:tp5-ospf-preuve}}

::: remember
Avant d'ouvrir la configuration, demandez-vous **ce qui devrait exister et qui n'existe pas** : une route, un voisin, une session. Vous saurez alors quelle page lire.
:::

### Mission 2 : la sauvegarde prend l'autre route

Vérifions d'abord ce qu'on nous dit. La sauvegarde passe-t-elle vraiment par le lien A ?

{{step:tp5-sdwan-avant}}

Le deuxième saut est `198.18.1.1`, l'opérateur A. Le plaignant a raison.

Il nous faut une règle SD-WAN pour cette destination. En mode `manual`, on choisit soi-même l'ordre des membres : le 2 (lien B) d'abord, le 1 ensuite.

{{step:tp5-sdwan-regle}}

::: question
Pourquoi cette ligne `move 2 before 1` ?
:::

Les règles SD-WAN se lisent comme les politiques : de haut en bas, la première qui correspond l'emporte. Or notre ancienne règle a pour destination `all` : placée avant, elle avalerait la sauvegarde. Une règle précise passe toujours **avant** une règle générale.

{{step:tp5-sdwan-apres}}

La sauvegarde (`.11`) passe par l'opérateur B, le reste (`.10`) par l'opérateur A. Il reste à prouver la dernière exigence. Coupons le lien B :

{{step:tp5-sdwan-panne}}

{{step:tp5-sdwan-panne-vue}}

`port4` est `dead`, `port1` est `selected`. La sauvegarde continue :

{{step:tp5-sdwan-secours}}

On rebranche avant de partir :

{{step:tp5-sdwan-retour}}

::: warning
Une règle qui n'aurait listé qu'**un seul** membre (`set priority-members 2`) n'aurait pas eu de second choix à proposer. Quand vous écrivez une préférence, écrivez aussi le plan B.
:::

### Mission 3 : prouver le cluster

Qui est le primaire en ce moment ?

{{step:tp5-ha-roles}}

`FGT-A`. Faisons-y un changement, utile de surcroît : une politique qui **journalise** les tentatives de la DMZ vers le LAN (elles sont déjà refusées, mais en silence).

{{step:tp5-ha-changement}}

Et posons la question à l'autre membre, sans rien y avoir tapé :

{{step:tp5-ha-replique}}

La politique y est, à l'identique. Pour une preuve qui tient en une ligne, les **sommes de contrôle** :

{{step:tp5-ha-somme}}

Les deux membres donnent la même valeur : leurs configurations sont identiques, ligne à ligne. C'est la meilleure capture à joindre à un dossier d'audit.

Reste à faire de `FGT-B` le primaire habituel. Il faut deux choses : une priorité plus haute, et `override`, sans quoi l'ancienneté passe avant la priorité (chapitre 19).

{{step:tp5-ha-preference}}

{{step:tp5-ha-verdict}}

La raison est écrite noir sur blanc : `its override priority is larger`. Et les utilisateurs ?

{{step:tp5-ha-trafic}}

Ils n'ont rien vu.

::: info
La **priorité** et l'`override` font partie des rares réglages qui ne se synchronisent **pas** entre les membres, comme le nom de la machine : chacun a sa priorité, c'est tout l'intérêt. Voilà pourquoi nous l'avons modifiée directement sur `FGT-B`.
:::

### Pour aller plus loin

- Mission 1 : et si le collègue avait plutôt mis `wan1` dans la mauvaise aire ? Essayez avec `edit 1.1.1.1` : que montre `get router info ospf neighbor` ?
- Mission 2 : ajoutez une règle pour que la sauvegarde ne prenne le lien A **que** s'il respecte le SLA.
- Mission 3 : supprimez, sur le canevas, le câble LAN de `FGT-B`. Sa priorité de 250 lui permet-elle de rester primaire ?

Les points de contrôle `17-tp5-ospf.json`, `18-tp5-sdwan.json` et `19-tp5-ha.json` contiennent les corrections.

::: summary
- On diagnostique OSPF dans l'ordre : route, voisin, puis configuration ; une interface **passive** ne forme jamais d'adjacence.
- Les règles SD-WAN se lisent **de haut en bas** ; on déplace une règle avec `move`, et on lui donne toujours un second membre.
- `diagnose sys ha checksum cluster` prouve en une capture que deux membres ont la même configuration.
- Une réparation n'est finie que lorsqu'on a rejoué le test qui échouait.
:::
