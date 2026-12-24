## Les profils et les mots de passe

« Choisissez un bon mot de passe » : tout le monde l'a déjà lu, personne ne le fait. Ce n'est pas de la mauvaise volonté, c'est humain. Il faut donc que la base l'**exige**.

Chez Oracle, les règles sur les mots de passe sont rangées dans un **profil** (*profile*), une petite fiche de règles que l'on attache à chaque compte.

### Le profil que tout le monde a déjà

Tout compte possède un profil. Si vous n'en dites rien, c'est `DEFAULT` :

{{step:ch25-defaut}}

Traduisons :

| Limite | Ce qu'elle décide |
|--------|-------------------|
| `FAILED_LOGIN_ATTEMPTS` | combien d'erreurs avant de verrouiller le compte |
| `PASSWORD_LOCK_TIME` | combien de **jours** dure ce verrouillage |
| `PASSWORD_LIFE_TIME` | combien de jours vit un mot de passe |
| `PASSWORD_GRACE_TIME` | le sursis, pendant lequel on entre encore, avec un avertissement |
| `PASSWORD_REUSE_TIME`, `PASSWORD_REUSE_MAX` | quand a-t-on le droit de reprendre un ancien mot de passe |
| `PASSWORD_VERIFY_FUNCTION` | la fonction qui juge les nouveaux mots de passe |
| `INACTIVE_ACCOUNT_TIME` | après combien de jours sans connexion le compte se verrouille tout seul |

Regardez la dernière ligne affichée par Oracle : la fonction de vérification vaut `NULL`. Personne ne juge rien. Voilà pourquoi `tom/tom` a été accepté sans un murmure.

### Un videur à l'entrée

Oracle livre des fonctions de vérification toutes prêtes, et un script qui installe la principale dans le profil `DEFAULT` :

{{step:ch25-utlpwdmg}}

Le `?` au début du chemin est un raccourci de SQL*Plus pour `$ORACLE_HOME`. Essayons maintenant de choisir de mauvais mots de passe pour Karim :

{{step:ch25-refus}}

Trop court ; contient le nom du compte ; pas de chiffre. La fonction `ORA12C_VERIFY_FUNCTION` demande au moins huit caractères, une lettre, un chiffre et un caractère spécial. Elle refuse aussi le nom de la base et le mot `oracle`. Le quatrième essai est le bon.

::: info
Oracle livre aussi `ORA12C_STRONG_VERIFY_FUNCTION`, plus sévère, et `ORA12C_STIG_VERIFY_FUNCTION`, qui suit les règles de l'armée américaine : quinze caractères au moins. Le script `utlpwdmg.sql` ne vérifie que les mots de passe **à venir** : ceux qui existent déjà ne sont pas jugés. Lucie a donc toujours le mot de passe `compta`.
:::

### Un profil pour le personnel

Modifier `DEFAULT` touche tout le monde, y compris les comptes techniques. Il vaut mieux créer un profil par type d'utilisateur. Voici celui du personnel de l'hôtel :

{{step:ch25-profil}}

`1/24` ? La durée se compte en jours, et une heure, c'est un vingt-quatrième de jour. Les deux dernières lignes ne concernent plus les mots de passe, mais les **ressources** : pas plus de trois connexions à la fois par personne, et une session qui ne fait rien pendant trente minutes est coupée.

::: info
Les limites de ressources ne comptent que si le paramètre `RESOURCE_LIMIT` vaut `TRUE`. C'est le cas par défaut depuis la version 12c. Les limites de mots de passe, elles, s'appliquent toujours.
:::

### Trois erreurs, et c'est la porte

Mettons-nous à la place de notre visiteur, qui essaie de deviner le mot de passe de Karim :

{{step:ch25-verrou}}

Au troisième échec, le compte se verrouille. Et la quatrième tentative échoue **alors que le mot de passe est bon** : c'est tout l'intérêt. Deviner un mot de passe demande des milliers d'essais ; à trois par heure, l'attaquant a le temps de prendre sa retraite.

L'état `LOCKED(TIMED)` signifie que le verrou s'ouvrira tout seul au bout d'une heure. Si Karim est pressé :

{{step:ch25-deverrouiller}}

::: question
Alors, n'importe qui peut bloquer Karim en se trompant exprès trois fois ?
:::

Vous avez l'esprit mal tourné, et c'est une qualité dans ce métier. Oui ! C'est même une attaque connue : empêcher les gens de travailler. D'où le verrou d'une heure seulement, et d'où l'idée de **ne pas** appliquer une limite trop basse au compte de l'application : il suffirait de trois essais pour fermer l'hôtel.

### Le mot de passe provisoire

Lucie a oublié son mot de passe. Vous lui en donnez un nouveau au téléphone… et vous le connaissez donc tous les deux. Ce n'est pas bon. La parade est de le faire expirer dès sa naissance :

{{step:ch25-expirer}}

`EXPIRED` : à sa prochaine connexion, Lucie devra en choisir un autre avant de pouvoir faire quoi que ce soit. Et ce mot de passe-là, vous ne le connaîtrez pas.

Remarquez la date d'expiration de Karim, dans 180 jours : c'est la `PASSWORD_LIFE_TIME` de son profil qui l'a fixée.

### Écrire sa propre règle

Les longues phrases sont plus faciles à retenir, et bien plus difficiles à deviner, que `P@ssw0rd1`. C'est d'ailleurs ce que recommandent aujourd'hui les agences de sécurité : de la longueur plutôt que des acrobaties. Écrivons donc notre propre juge :

{{step:ch25-maison}}

La fonction doit appartenir à `SYS`, recevoir trois textes (le nom, le nouveau mot de passe, l'ancien) et répondre `TRUE` ou `FALSE`. Avec `RAISE_APPLICATION_ERROR`, on peut en plus **expliquer** le refus. Un message clair épargne bien des appels au support !

Avec ce genre de profil, un utilisateur qui change son propre mot de passe doit prouver qu'il connaît l'ancien :

{{step:ch25-remplacer}}

Sans cette précaution, il suffirait de passer derrière un poste resté ouvert pour voler le compte. Dans un terminal, la commande `PASSWORD` de SQL*Plus pose les trois questions sans rien afficher à l'écran : préférez-la toujours à `ALTER USER`, qui laisse le mot de passe lisible par-dessus votre épaule.

### Et l'application ?

Un piège attend tous les débutants. Vous mettez en place une belle règle, tous les mots de passe expirent au bout de 180 jours, et six mois plus tard, un dimanche matin, l'application s'arrête. Le mot de passe du compte `HOTEL` vient d'expirer, et une application ne sait pas en choisir un autre.

Les comptes techniques ont donc leur propre profil :

{{step:ch25-application}}

La colonne `EXPIRY_DATE` de `HOTEL` est vide : il n'expirera pas. En échange, on lui donnera un mot de passe très long, et on surveillera d'où il se connecte.

### En résumé

- Un **profil** est une fiche de règles attachée à un compte. Sans précision, c'est `DEFAULT`.
- `@?/rdbms/admin/utlpwdmg.sql` arme la vérification livrée par Oracle.
- `FAILED_LOGIN_ATTEMPTS` et `PASSWORD_LOCK_TIME` découragent les devinettes.
- `PASSWORD EXPIRE` oblige à changer un mot de passe provisoire.
- Les comptes des applications ont un profil à part, sans expiration.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| les règles de chaque profil | `DBA_PROFILES` |
| le profil d'un compte, sa date d'expiration | `DBA_USERS` |
| les règles qui s'appliquent à vous | `USER_PASSWORD_LIMITS`, `USER_RESOURCE_LIMITS` |
