## Les comptes utilisateurs

Nadia Costa, la collègue de Karim à la réception, travaille à l'hôtel depuis trois ans. Elle n'a jamais eu de compte : elle utilise celui de Karim. Et cela explique une phrase que vous entendrez dans toutes les entreprises : « ce n'est pas moi, c'est quelqu'un qui s'est servi de mon compte ».

**Une personne, un compte.** C'est la première règle, car sans elle toutes les autres sont inutiles : on ne peut ni retirer un droit à quelqu'un, ni savoir qui a fait quoi. Créons donc celui de Nadia.

### Créer un compte

{{step:ch24-creer}}

Le compte existe, le mot de passe est bon, et Nadia reste à la porte. Oracle part d'un principe très sain : un nouveau compte n'a **aucun** droit, pas même celui d'entrer. Ce droit s'appelle `CREATE SESSION` :

{{step:ch24-session}}

Cette fois elle entre, et c'est tout. Pas question de créer une table.

::: info
Le mot de passe est entre guillemets, car il contient des tirets. Il distingue les majuscules et les minuscules. Le nom du compte, lui, ne les distingue pas : `nadia` et `NADIA`, c'est pareil.
:::

### Le quota : le droit à un peu de place

Supposons que Nadia ait besoin d'une petite table pour ses notes. Donnons-lui le droit de créer des tables :

{{step:ch24-quota}}

Surprise : la table est créée, mais on ne peut rien y mettre ! Dans Oracle, le droit de *faire* et le droit d'*occuper de la place* sont deux choses différentes. C'est comme avoir l'autorisation de garer sa voiture, sans qu'on vous ait attribué de place. Le nombre de mégaoctets accordés à un compte dans un tablespace s'appelle un **quota** :

{{step:ch24-quota-donne}}

Dans `DBA_TS_QUOTAS`, `BYTES` est ce qui est occupé, `MAX_BYTES` ce qui est permis. Et `-1` ? C'est la manière d'Oracle d'écrire « illimité ».

Un quota n'est pas de la radinerie. Sans lui, une seule personne maladroite peut remplir le disque de tout le monde.

### Qui sont ces gens ?

La vue à connaître est `DBA_USERS`. Sa colonne `ORACLE_MAINTAINED` permet d'écarter les comptes internes d'Oracle, et `LAST_LOGIN` donne la date de la dernière connexion :

{{step:ch24-liste}}

`LAST_LOGIN` est une mine d'or. Un compte qui ne s'est pas connecté depuis six mois ne sert probablement plus à personne.

::: question
Tom s'est connecté aujourd'hui ? Mais il est parti en août !
:::

C'est exactement la bonne réaction, et dans la vraie vie il faudrait tout arrêter pour enquêter. Rassurez-vous : ici, c'était nous, au chapitre précédent, depuis la machine du visiteur. Mais notez le réflexe. Une dernière connexion inattendue, c'est de la boue sur le tapis.

### Verrouiller avant de supprimer

Nous l'avions promis dans le premier TP : on ne supprime pas un compte suspect, on le **verrouille**.

{{step:ch24-tom}}

La porte est fermée, mais tout ce que possède Tom est intact. Si demain matin un programme tombe en panne parce qu'il utilisait son compte en cachette, un `ALTER USER tom ACCOUNT UNLOCK` répare tout en une seconde. Attendez quelques semaines. Si personne n'a crié, vous pourrez supprimer.

### Supprimer pour de bon

`SCOTT`, lui, est un compte de démonstration : personne ne le regrettera.

{{step:ch24-scott}}

Oracle refuse d'abord, car `SCOTT` possède des tables. Il faut ajouter `CASCADE`, qui signifie « et tout ce qui lui appartient ».

::: warning
`DROP USER … CASCADE` détruit les tables du compte, **sans passer par la corbeille**. Faites une sauvegarde logique avant (nous avons vu `expdp`), et relisez le nom deux fois. Ce n'est pas une instruction que l'on tape à dix-huit heures un vendredi.
:::

### Un compte sans porte

Beaucoup de schémas ne sont pas des personnes : ils ne servent qu'à ranger des tables. Personne n'a besoin de s'y connecter. Pourquoi leur donner un mot de passe, que quelqu'un finira par deviner ?

Depuis Oracle 18c, on peut créer un compte **sans aucun moyen d'authentification** :

{{step:ch24-sans-mot-de-passe}}

Le mot de passe d'`ARCHIVES` ne risque pas de fuiter : il n'existe pas. L'administrateur y crée les tables, donne à chacun les droits nécessaires, et c'est tout.

### Entrer au nom d'un autre

Il arrive tout de même que l'on ait besoin de travailler *en tant que* `HOTEL`, par exemple pour une mise à jour de l'application. La mauvaise solution consiste à donner le mot de passe de `HOTEL` à toute l'équipe. La bonne s'appelle le **compte mandataire** (*proxy*) :

{{step:ch24-mandataire}}

Odile s'est connectée avec **son** mot de passe, et elle se retrouve dans la peau de `HOTEL`. La syntaxe `odile[hotel]` se lit « Odile, au nom de HOTEL ». Et Oracle garde les deux noms : on sait toujours qui se cachait derrière. L'autorisation se retire en une ligne, sans changer aucun mot de passe.

### Les comptes d'Oracle

Combien de comptes Oracle a-t-il créés pour ses propres besoins ?

{{step:ch24-comptes-oracle}}

Plus de trente, presque tous verrouillés d'office. Les deux qui restent ouverts sont `SYS` et `SYSTEM`.

::: error
Ne supprimez **jamais** un compte dont `ORACLE_MAINTAINED` vaut `Y`, même si son nom ne vous dit rien. Des morceaux de la base cesseraient de fonctionner. Verrouillé, il ne gêne personne.
:::

### En résumé

- Une personne, un compte. Jamais de compte partagé.
- Un compte neuf n'a aucun droit : il faut `CREATE SESSION` pour entrer, et un **quota** pour occuper de la place.
- On verrouille (`ACCOUNT LOCK`) d'abord, on supprime (`DROP USER … CASCADE`) plus tard.
- `NO AUTHENTICATION` : un schéma que personne ne peut ouvrir.
- `odile[hotel]` : travailler au nom d'un autre sans connaître son mot de passe.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| les comptes, leur état, leur dernière connexion | `DBA_USERS` |
| les quotas | `DBA_TS_QUOTAS` (ou `USER_TS_QUOTAS` pour les vôtres) |
| qui peut se connecter au nom de qui | `PROXY_USERS` |
| les mots de passe d'usine | `DBA_USERS_WITH_DEFPWD` |
