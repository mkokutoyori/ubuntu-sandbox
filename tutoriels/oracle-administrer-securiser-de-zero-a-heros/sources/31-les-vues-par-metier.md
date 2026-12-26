# Partie 5 : Protéger les données elles-mêmes {.part}

::: part-intro
Nos portes sont bien gardées. Mais une fois entré, chacun voit encore beaucoup trop de choses : Karim lit les numéros de carte des clients, et n'importe qui peut emporter le fichier de la base sous le bras. Dans cette partie, nous allons protéger non plus l'accès aux tables, mais **les données qu'elles contiennent** : cacher des colonnes, filtrer des lignes, masquer des valeurs, chiffrer des fichiers. Et nous finirons par l'attaque la plus célèbre du monde, l'injection SQL.
:::

## Une vue par métier

Dans la partie précédente, nous avons donné à la réception le droit de lire la table des clients. Karim en a besoin : il doit pouvoir retrouver un nom, envoyer un courriel. Regardons ce qu'il voit :

{{step:ch31-probleme}}

Le numéro de carte de Mme Dupin, en entier. Karim n'en a pas besoin. S'il n'en a pas besoin, il ne devrait pas le voir. Pas parce que nous nous méfions de Karim, mais parce que Karim peut se faire voler son mot de passe, laisser son écran allumé, ou imprimer la liste des clients et l'oublier dans le train.

Le problème, c'est que `GRANT SELECT` donne la table **entière**. Comment faire pour n'en donner qu'un morceau ?

::: info
**Prenez le train ici.** Le lab de ce chapitre est `labs/chapitre-31.json` : les comptes, les rôles et les profils de la partie 4 y sont déjà en place.
:::

### Une vitrine devant l'entrepôt

Vous connaissez déjà les **vues** : une vue est une requête à laquelle on a donné un nom. On l'interroge comme une table, mais elle ne contient rien. À chaque lecture, Oracle rejoue la requête.

Pensez à une boutique. Derrière, il y a l'entrepôt, avec tout le stock, les factures, le coffre. Devant, il y a la vitrine, où le commerçant a choisi ce qu'il montre. Le client regarde la vitrine ; il n'entre jamais dans l'entrepôt.

Fabriquons la vitrine de la réception :

{{step:ch31-vue}}

Trois ordres, trois idées :

- la vue ne garde que les colonnes utiles, et **fabrique** une version abrégée de la carte : douze étoiles, puis les quatre derniers chiffres. C'est ce qu'on lit sur un ticket de caisse, et c'est bien suffisant pour demander « la carte qui finit par 7890 ? » ;
- on donne à la réception des droits sur la vue, colonne par colonne pour l'écriture ;
- on lui **retire** tous ses droits sur la table.

Le troisième ordre est celui que tout le monde oublie. Une vitrine ne protège rien si la porte de l'entrepôt reste ouverte juste à côté !

{{step:ch31-karim}}

Karim voit la vitrine, et la table n'existe plus pour lui.

::: question
**Karim n'a aucun droit sur la table. Comment la vue peut-elle la lire ?**

Pour la même raison que la procédure `encaisser` du chapitre 29 : la vue travaille avec les droits de son **propriétaire**, `HOTEL`, qui possède les deux. Karim a besoin d'un droit sur la vue, et sur elle seule.
:::

### Écrire à travers la vitrine

Une vue simple n'est pas seulement faite pour lire. Karim peut corriger un courriel et inscrire une nouvelle cliente, et tout cela arrive dans la vraie table :

{{step:ch31-ecrire}}

Le dernier ordre échoue, et heureusement : personne à la réception n'a reçu le droit de modifier la carte. D'ailleurs, quel sens cela aurait-il ? La colonne `CARTE` de la vue est le résultat d'un calcul. Oracle ne saurait pas quoi écrire dans la table à partir de `x`.

Une vue de dictionnaire dit, colonne par colonne, ce qui peut être écrit :

{{step:ch31-colonnes}}

::: info
Pour qu'une vue accepte l'écriture, chaque ligne de la vue doit correspondre à **une** ligne de la table. Dès qu'elle contient un `GROUP BY`, un `DISTINCT` ou un `SUM`, c'est fini : comment modifier une moyenne ?
:::

### La vitrine qui vérifie

Lucie, à la comptabilité, saisit les factures à payer. Nous lui préparons une vue qui ne montre que celles-là, c'est-à-dire celles dont la colonne `PAYEE` vaut `N`. Mais que se passe-t-il si elle saisit par cette vue une facture **déjà payée** ? Elle entrerait dans la table, et disparaîtrait aussitôt de la vue. Une facture fantôme.

`WITH CHECK OPTION` l'interdit :

{{step:ch31-check}}

En français, `ORA-01402` dit : « tu essaies d'écrire par cette vue une ligne que cette vue ne montrerait pas ». Avec `N`, tout va bien.

Remarquez que nous avons, là encore, retiré à la comptabilité le droit d'écrire directement dans la table. La seule façon d'ajouter une facture est désormais de passer par la vitrine, donc par le contrôle.

### La vitrine sous verre

Enfin, certaines vues ne doivent servir qu'à regarder. L'annuaire du personnel, par exemple : le nom et le service de chacun, mais ni le salaire ni quoi que ce soit d'autre.

{{step:ch31-lecture}}

`WITH READ ONLY` ferme l'écriture pour tout le monde, même pour le propriétaire de la vue.

### Retrouver ses vitrines

Dans six mois, quelqu'un vous demandera : « qui a créé cette vue, et que lit-elle ? » Le dictionnaire le sait :

{{step:ch31-dictionnaire}}

`DBA_DEPENDENCIES` est précieuse. Avant de modifier une table, elle vous dit quelles vues et quelles procédures en dépendent, et risquent de se casser.

### À vous de jouer

La direction voudrait connaître le nombre de factures payées et impayées, et leur total. Mais elle n'a pas besoin d'en voir le détail. Créez la vue `HOTEL.BILAN` et donnez-la au rôle `DIRECTION`.

::: question
**Correction**

{{step:ch31-exo}}

Une vue d'addition est un excellent outil de confidentialité : elle répond à la question sans montrer les lignes. Et comme elle contient un `GROUP BY`, personne ne peut écrire à travers elle.
:::

### En résumé

- `GRANT SELECT` sur une table la donne tout entière. Une **vue** permet de n'en montrer qu'une partie.
- La vue travaille avec les droits de son propriétaire : il faut donc retirer aux utilisateurs leurs droits sur la table.
- `WITH CHECK OPTION` refuse d'écrire une ligne que la vue ne montrerait pas.
- `WITH READ ONLY` interdit toute écriture.
- Une vue protège des **colonnes** facilement, et des **lignes** tant que la règle est la même pour tout le monde.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| les vues et leur requête | `DBA_VIEWS` (colonne `TEXT`) |
| les colonnes modifiables d'une vue | `DBA_UPDATABLE_COLUMNS` |
| ce dont une vue dépend | `DBA_DEPENDENCIES` |
| les droits donnés sur une vue | `DBA_TAB_PRIVS`, `DBA_COL_PRIVS` |

« Tant que la règle est la même pour tout le monde » : c'est là que les vues s'essoufflent. Si chacun doit voir **sa propre** fiche de paie, faut-il créer une vue par employé ? Il y a beaucoup mieux.
