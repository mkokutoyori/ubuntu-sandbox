## Les rôles

Au chapitre précédent, nous avons accordé à Karim cinq droits bien choisis. Nadia fait le même métier : il faut donc recommencer. Puis viendra le saisonnier de février, et celui de juillet. Et le jour où la réception aura besoin d'une table de plus, il faudra repasser sur chaque compte sans en oublier un.

On ne donne pas des droits à une personne. On les donne à un **métier**, et l'on donne le métier à la personne. Chez Oracle, un métier s'appelle un **rôle**.

### Le premier rôle

Un rôle est un simple trousseau : on y accroche des clés, puis on remet le trousseau.

{{step:ch27-creer}}

La dernière ligne a servi deux personnes d'un coup. Les anciens droits de Karim font maintenant double emploi, et nous les retirons. Que lui reste-t-il ?

{{step:ch27-menage}}

Il travaille comme avant. `SESSION_ROLES` montre les rôles actifs de la session : un seul, `RECEPTION`.

::: info
Un rôle ajouté ou retiré n'est pris en compte qu'à la **prochaine connexion** de la personne (ou après un `SET ROLE`). Un droit accroché à un rôle déjà actif, lui, compte tout de suite. C'est pour cela que nous nous sommes reconnectés avant de vérifier.
:::

### Des rôles qui contiennent des rôles

Lucie tient la comptabilité. Et Odile, la directrice, doit pouvoir faire ce que font les deux équipes. Allons-nous tout recopier ? Bien sûr que non : un trousseau peut s'accrocher à un autre.

{{step:ch27-metiers}}

`DIRECTION` contient `RECEPTION` et `COMPTABILITE`. Odile n'a reçu qu'un rôle, elle en obtient trois :

{{step:ch27-heritage}}

Et nous en avons profité pour lui retirer `SELECT ANY TABLE`, qui ne lui servait plus à rien. Personne ne perd jamais un droit avec plaisir : il vaut mieux donner le bon rôle **avant** de retirer le mauvais.

### Deux vues pour s'y retrouver

{{step:ch27-vues}}

`DBA_ROLE_PRIVS` répond à « qui a quel rôle ? », et `ROLE_TAB_PRIVS` à « qu'y a-t-il dans ce trousseau ? ». Dans la première, remarquez `SYS` : celui qui crée un rôle le reçoit d'office, avec le droit de le distribuer (`ADMIN_OPTION`).

### Démasquer Tom

Au chapitre 23, la recherche des droits en `ANY` avait oublié `TOM`. Vous savez maintenant pourquoi. Comparez :

{{step:ch27-tom}}

Un seul privilège direct… et plus de deux cents en suivant ses rôles ! La seconde requête est un peu plus savante : `CONNECT BY` descend de rôle en rôle, comme on descendrait un arbre généalogique. Gardez-la précieusement. C'est elle, et non la première, qui répond à la question « que peut faire cette personne ? ».

### Un rôle sous clé

Une fois par an, Lucie supprime des factures annulées. Le reste du temps, ce droit ne lui sert à rien, sinon à commettre une erreur. On peut ranger une clé dans un tiroir fermé, avec un rôle **protégé par un mot de passe** :

{{step:ch27-mot-de-passe}}

`DEFAULT ROLE ALL EXCEPT cloture` dit : « à la connexion, active tous ses rôles, sauf celui-là ». Le `DELETE` est refusé, jusqu'à ce que Lucie demande elle-même le rôle avec `SET ROLE`.

::: warning
`SET ROLE` **remplace** la liste des rôles actifs, il n'y ajoute rien. Si Lucie n'avait demandé que `cloture`, elle aurait perdu `comptabilite` pour le reste de la session. D'où les deux noms.
:::

### Le piège des procédures

Voici sans doute la question la plus posée sur les forums Oracle. Lucie peut lire les factures. Elle écrit une procédure qui lit les factures. Et…

{{step:ch27-procedure}}

« Table ou vue inexistante », alors qu'elle vient de la lire ! L'explication tient en une phrase : **dans une procédure, une fonction, un trigger ou une vue, les droits reçus par un rôle ne comptent pas.**

Est-ce un caprice ? Non. Un rôle peut être actif à dix heures et éteint à onze. Un programme enregistré dans la base doit, lui, marcher toujours. Oracle exige donc un droit solide, donné directement à la personne.

::: remember
Un ordre qui marche dans SQL*Plus et qui répond `ORA-00942` dans une procédure : cherchez un droit reçu par un rôle. Le remède est un `GRANT` direct au propriétaire de la procédure.
:::

### Les rôles livrés avec la base

Oracle arrive avec quelques dizaines de rôles déjà faits. Les trois plus célèbres :

{{step:ch27-oracle}}

- `CONNECT` ne contient presque plus que `CREATE SESSION` ;
- `RESOURCE` permet de créer des tables, des procédures… : c'est un rôle de **développeur** ;
- `DBA` contient plus de deux cents privilèges. C'était le rôle de Tom, le stagiaire.

::: error
« Donne-lui `DBA`, on verra plus tard » est la phrase la plus chère de l'informatique. Ce rôle ne se donne qu'à un administrateur, nommément, et plus tard n'arrive jamais.
:::

### En résumé

- Un **rôle** regroupe les droits d'un métier ; on donne le rôle, pas les droits.
- Un rôle peut en contenir d'autres.
- `DBA_SYS_PRIVS` et `DBA_TAB_PRIVS` ne montrent que les droits **directs** : il faut aussi descendre les rôles.
- `SET ROLE` remplace la liste des rôles actifs.
- Les droits reçus par un rôle ne valent rien dans une procédure ou une vue.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| les rôles qui existent | `DBA_ROLES` |
| qui a reçu quel rôle | `DBA_ROLE_PRIVS` |
| les droits objet d'un rôle | `ROLE_TAB_PRIVS` |
| les privilèges système d'un rôle | `ROLE_SYS_PRIVS` |
| les rôles contenus dans un rôle | `ROLE_ROLE_PRIVS` |
| les rôles actifs maintenant | `SESSION_ROLES` |
