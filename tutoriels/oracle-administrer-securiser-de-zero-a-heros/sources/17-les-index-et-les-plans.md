## Les index et les plans d'exécution

::: info
Nouvelle partie, nouveau départ. Nous reprenons l'hôtel dans son état d'origine : ouvrez le laboratoire `labs/chapitre-17.json` avec le bouton **Import**. Si vous préférez continuer avec votre propre base, tout fonctionnera aussi, aux noms des tablespaces près.
:::

Vous savez maintenir une base debout. On va maintenant s'occuper de sa santé, et la première plainte que vous entendrez tient en deux mots : « C'est lent. »

La tentation est grande d'acheter un plus gros serveur. Avant de sortir le chéquier, allons voir comment Oracle s'y prend pour répondre. Très souvent, il fait exactement ce qu'on lui a demandé, et c'est bien le problème.

### Dix ans de séjours

Il nous faut de la matière. Mme Sapin a retrouvé l'historique complet des séjours, dix années, soixante mille lignes :

{{step:ch17-table}}

La première commande autorise le fichier du tablespace à grandir, comme au chapitre 9 : dix ans d'archives n'y tiendraient pas. La dernière, `DBMS_STATS.GATHER_TABLE_STATS`, compte la table pour le compte d'Oracle. Le chapitre suivant lui est entièrement consacré ; pour l'instant, faites-moi confiance.

### Demander à Oracle ce qu'il compte faire

« Donnez-moi tous les séjours du client 1234. » Pour une même question, il existe souvent plusieurs façons de chercher. Le composant qui choisit s'appelle l'**optimiseur** (*optimizer*), et la méthode choisie, le **plan d'exécution** (*execution plan*).

On peut lui demander son plan sans lancer la requête :

{{step:ch17-sans-index}}

`EXPLAIN PLAN FOR` calcule le plan, `DBMS_XPLAN.DISPLAY` le met en page. Voici comment lire ce tableau :

- chaque ligne est une **opération**. La plus décalée vers la droite s'exécute en premier ;
- `TABLE ACCESS FULL` : la table est lue **en entier**, du premier bloc au dernier ;
- `Rows` : le nombre de lignes qu'Oracle *s'attend* à trouver. Douze ;
- `Cost` : le prix estimé, dans une unité qui n'appartient qu'à lui. Il ne sert qu'à comparer deux plans d'une même requête ;
- en bas, les **prédicats** : `filter` veut dire que chaque ligne a été lue, puis gardée ou jetée.

Autrement dit : pour retrouver douze séjours, Oracle va ouvrir soixante mille fiches. Mesurons le travail réel :

{{step:ch17-lectures-avant}}

`SET AUTOTRACE TRACEONLY STATISTICS` exécute la requête, cache le résultat et montre l'effort. Le chiffre à regarder est `consistent gets` : le nombre de blocs consultés.

### L'index, ou le répertoire de la réception

Quand un client se présente, Karim n'ouvre pas les huit chambres une à une. Il consulte son registre classé par nom, et y lit un numéro de chambre. Un **index** est exactement cela : une petite structure à part, triée, qui donne pour chaque valeur l'adresse des lignes concernées.

{{step:ch17-index}}

Et la même question :

{{step:ch17-avec-index}}

Le plan a changé du tout au tout. On le lit de l'intérieur vers l'extérieur :

1. `INDEX RANGE SCAN` : Oracle descend dans l'index `SEJOURS_CLIENT` et y ramasse les entrées du client 1234. Le prédicat n'est plus un `filter`, c'est un `access` : on va **directement** au bon endroit ;
2. `TABLE ACCESS BY INDEX ROWID` : muni des adresses, il va chercher les lignes dans la table. (`BATCHED` signifie qu'il regroupe les visites aux mêmes blocs.)

{{step:ch17-lectures-apres}}

Comparez les deux nombres de blocs. Même question, même réponse, et une fraction de l'effort. Pour deux personnes, la différence ne se voit pas ; pour deux cents en même temps, c'est la différence entre une base qui respire et une base à genoux.

### L'index que vous aviez déjà

{{step:ch17-unique}}

`INDEX UNIQUE SCAN` sur `SEJOURS_PK` : vous n'avez jamais créé cet index. Oracle l'a fait tout seul pour surveiller la clé primaire. Et comme la valeur est unique, il sait qu'il n'y aura qu'une ligne au plus.

### Quand l'optimiseur boude votre index

::: question
Alors, j'indexe toutes les colonnes ?
:::

Surtout pas ! Essayons avec le pays :

{{step:ch17-pays}}

L'index existe, il est tout neuf, et Oracle l'ignore. Il a raison : les clients français remplissent l'essentiel de la table. Faire l'aller-retour entre l'index et la table des milliers de fois coûterait bien plus cher que de tout lire d'une traite. Pour appeler huit clients sur dix, on ne cherche pas dans le registre, on fait le tour des étages.

::: remember
Un index est rentable quand il désigne une **petite** partie de la table. Un `TABLE ACCESS FULL` n'est pas une erreur en soi : sur une petite table, ou pour lire presque tout, c'est la meilleure solution.
:::

Deuxième raison de bouder, plus sournoise. On indexe la date d'arrivée, puis on cherche une journée précise :

{{step:ch17-fonction}}

Pas d'index ! L'index est trié selon `ARRIVEE`, pas selon `TRUNC(ARRIVEE)`. En enveloppant la colonne dans une fonction, on a demandé une information que le registre ne contient pas. Remarquez aussi l'estimation : 600 lignes, un chiffre au doigt mouillé (un pour cent de la table), car Oracle n'a aucune idée du résultat.

Reformulons en laissant la colonne tranquille :

{{step:ch17-intervalle}}

L'index revient, et l'estimation est sérieuse. C'est le conseil le plus rentable de ce chapitre.

::: warning
**Ne transformez jamais la colonne, transformez la valeur.** `WHERE TRUNC(arrivee) = …`, `WHERE prix * 1.1 > 100` ou `WHERE TO_CHAR(client_id) = '42'` rendent l'index inutilisable.
:::

### Encore mieux : ne pas ouvrir la table

{{step:ch17-compter}}

Plus aucune ligne `TABLE ACCESS`. Pour compter, l'index suffit : la réponse est déjà dans le registre. On peut provoquer ce cadeau en indexant plusieurs colonnes ensemble, avec un index **composite** :

{{step:ch17-composite}}

Deux victoires d'un coup. La date se trouve dans l'index, donc on n'ouvre pas la table ; et pour un même client, les dates y sont déjà rangées dans l'ordre : il n'y a pas d'opération `SORT`, malgré le `ORDER BY`.

L'ordre des colonnes compte. Un annuaire trié par nom puis par prénom est parfait pour trouver « Dupin, Anne », et parfait pour trouver tous les Dupin. Pour trouver toutes les Anne, il ne sert à rien.

### Le prix d'un index

Un index accélère les lectures et **ralentit les écritures**, puisque chaque `INSERT` doit aussi mettre à jour le registre. Et il prend de la place. Faisons l'inventaire :

{{step:ch17-inventaire}}

`DISTINCT_KEYS` est le nombre de valeurs différentes : trois pays, cinq mille clients. `LEAF_BLOCKS` est sa taille en blocs. Il y a ici deux candidats au départ : `SEJOURS_PAYS`, dont personne ne se sert, et `SEJOURS_CLIENT`, qui fait double emploi avec l'index composite, dont la première colonne est la même.

Supprimer un index en production fait toujours un peu peur. On peut d'abord le rendre **invisible** : il continue d'être tenu à jour, mais l'optimiseur fait comme s'il n'existait pas.

{{step:ch17-invisible}}

L'index composite a pris le relais. Si quelqu'un s'était plaint, un simple `ALTER INDEX … VISIBLE` aurait tout remis en place à la seconde. Personne ne se plaint, donc on fait le ménage :

{{step:ch17-menage}}

### À vous de jouer

1. Demandez le plan de cette recherche : les séjours de la chambre 103 commençant le 14 juillet 2024. Quel index est utilisé, et que devient la condition sur la chambre ?
2. La réception cherche les clients par leur nom, sans se soucier des majuscules : `WHERE UPPER(nom) = 'DUPIN'`. Nous venons de voir que la fonction gêne l'index. Trouvez la parade. (Indice : rien n'interdit d'indexer la fonction elle-même.)

#### Correction

{{step:ch17-exo-plan}}

L'index sur la date fait le tri principal (`access`), et la chambre est vérifiée ensuite, ligne par ligne, dans la table (`filter`). Les deux mots cohabitent dans un même plan, et cette combinaison est très courante.

{{step:ch17-exo-nom}}

Un **index de fonction** range les valeurs de `UPPER(nom)`. La recherche insensible à la casse peut désormais s'appuyer dessus. Sur six clients, Oracle ne prendra d'ailleurs pas la peine de l'utiliser : lire un seul bloc est imbattable !

### En résumé

- L'**optimiseur** choisit un **plan d'exécution**. On le consulte avec `EXPLAIN PLAN` et `DBMS_XPLAN.DISPLAY`.
- On lit un plan de l'intérieur vers l'extérieur. `access` : on va droit au but. `filter` : on trie après avoir lu.
- `consistent gets` mesure le vrai travail.
- Un index est rentable quand il désigne peu de lignes.
- Une fonction sur la colonne neutralise l'index ; on transforme la valeur, ou on indexe la fonction.
- Un index composite peut éviter la table et le tri. L'ordre de ses colonnes compte.
- Chaque index ralentit les écritures. `INVISIBLE` permet de tester une suppression sans risque.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| le plan prévu | `EXPLAIN PLAN FOR …`, puis `DBMS_XPLAN.DISPLAY` |
| l'effort réel | `SET AUTOTRACE TRACEONLY STATISTICS` |
| les index d'une table | `DBA_INDEXES`, `DBA_IND_COLUMNS` |
| les expressions indexées | `DBA_IND_EXPRESSIONS` |
