## Segments, extents et blocs

Le serrurier est passé. Toutes les portes de service s'ouvrent désormais avec un badge, et chaque « bip » doit être consigné dans la base. Il promet « deux ou trois lignes par jour ». Vous, vous avez déjà rencontré des serruriers optimistes, et vous préférez savoir combien de place prend **vraiment** une table.

Au chapitre précédent, un pense-bête de vingt caractères réservait 64 Ko. Il est temps d'expliquer ce mystère, et d'en résoudre un second, plus surprenant : pourquoi une table vidée à 97 % reste aussi grosse et aussi lente qu'avant.

### Trois poupées russes

Oracle ne distribue pas la place octet par octet. Il la range dans trois emballages, l'un dans l'autre :

- le **bloc** est le plus petit : 8 Ko chez nous. C'est l'unité de lecture. Pour vous montrer une seule ligne, Oracle lit tout le bloc qui la contient ;
- l'**extent** est un paquet de blocs qui se suivent. C'est l'unité de distribution : une table qui a besoin de place reçoit un extent entier ;
- le **segment** est l'ensemble des extents d'un même objet. Une table a son segment, un index a le sien.

À l'hôtel, le bloc est un carton, l'extent une palette de cartons, et le segment toutes les palettes qui portent l'étiquette « linge ». Quand la lingère manque de place, on ne lui donne pas un carton : on lui livre une palette. Tant pis si elle n'y met qu'une serviette.

::: remember
**Bloc** : on lit. **Extent** : on distribue. **Segment** : tout ce qui appartient à un objet. Et le segment, lui, habite dans un tablespace.
:::

La taille du bloc se choisit à la création de la base, une fois pour toutes :

{{step:ch10-bloc}}

8192 octets, c'est la valeur habituelle. Voyons maintenant tous les segments de l'hôtel :

{{step:ch10-segments}}

Prenez `CHAMBRES` : 1 extent, 8 blocs, 64 Ko. Pour huit chambres ! Voilà l'explication du pense-bête : la première livraison est toujours une palette de 8 blocs, et 8 × 8 Ko = 64 Ko. Une ligne ou cinq cents lignes, c'est le même prix.

Les segments de type `INDEX` ont des noms peu engageants, comme `SYS_C010…`. Personne ne les a créés à la main : Oracle en fabrique un pour chaque clé primaire, afin de vérifier les doublons sans relire toute la table.

### Regarder une table grossir

Créons le journal des badges et regardons aussitôt son segment :

{{step:ch10-creer}}

`no rows selected` : la table existe, mais elle n'a pas de segment. Nous l'avions croisée au chapitre 9, cette paresse bien organisée : la première palette n'arrive qu'avec la première ligne.

Le serrurier avait dit deux ou trois lignes par jour. Mettons-en trente mille, pour voir venir :

{{step:ch10-remplir}}

::: info
`SELECT LEVEL … FROM dual CONNECT BY LEVEL <= 30000` est une petite astuce d'Oracle pour fabriquer autant de lignes qu'on veut à partir de rien. Très commode pour les essais, et parfaitement inutile dans la vraie vie.
:::

3 Mo, 384 blocs, 18 extents. Où sont-ils ? `DBA_EXTENTS` les donne un par un :

{{step:ch10-extents}}

`FILE_ID` dit dans quel fichier, `BLOCK_ID` à partir de quel bloc, `BLOCKS` combien. Et regardez cette dernière colonne : seize fois 8, puis 128 !

C'est la sagesse d'Oracle, lorsqu'on le laisse choisir : tant qu'un objet est petit, il lui donne de petites palettes. Quand il devine que l'objet va devenir grand, à partir de 1 Mo, il passe à des palettes de 1 Mo. Inutile de faire mille livraisons.

Vous comprenez maintenant pourquoi `ORA-01653` réclamait 128 blocs au chapitre 9 : la dix-septième palette n'entrait plus dans le placard.

### L'adresse exacte d'une ligne

Si chaque ligne est dans un bloc et chaque bloc dans un fichier, alors chaque ligne a une adresse. Oracle vous la montre volontiers, il suffit de demander la colonne cachée `ROWID` :

{{step:ch10-rowid}}

Le `ROWID` est l'adresse postale complète d'une ligne, sous forme codée. Le paquet `DBMS_ROWID` la décode : les trois premiers passages sont dans le même bloc, aux places 0, 1 et 2. Le vingt millième est bien plus loin.

À quoi sert cette adresse ? C'est elle qui est notée dans les index. « Badge 7 ? Bloc tant, place tant. » Gardez cela en tête, car tout à l'heure nous allons déménager les lignes, et les adresses vont changer.

### Qui prend toute la place ?

La question revient tous les mois. Elle tient en une requête :

{{step:ch10-gourmands}}

Le serrurier est en tête. En trente secondes, son journal a dépassé tout le reste de l'hôtel réuni.

### Le mystère de la table vide et lente

Mme Sapin estime qu'il suffit de garder les mille premiers passages. Avant de nettoyer, mesurons ce que coûte la lecture de la table entière. SQL\*Plus sait compter, avec `SET AUTOTRACE` :

{{step:ch10-mesure}}

`TRACEONLY STATISTICS` signifie : exécute la requête, ne me montre pas son résultat, donne-moi seulement les compteurs. Un seul nous intéresse aujourd'hui, `consistent gets` : le nombre de blocs qu'il a fallu consulter. Il y en a plusieurs centaines.

Et maintenant, le grand ménage :

{{step:ch10-delete}}

29 000 lignes supprimées sur 30 000… et le segment fait toujours 384 blocs, 3 Mo. Rien n'a bougé ! Mesurons à nouveau la lecture :

{{step:ch10-mesure-delete}}

Exactement le même effort, pour trente fois moins de lignes.

::: question
C'est absurde ! Pourquoi Oracle lit-il des blocs vides ?
:::

Parce qu'il ne sait pas qu'ils sont vides. Il sait seulement jusqu'où la table est allée **au maximum**. Cette limite s'appelle la **marque des hautes eaux** (*high water mark*) : comme le trait laissé sur un mur par la dernière inondation, elle reste là quand la rivière est redescendue. Et lire toute la table, pour Oracle, c'est lire jusqu'au trait.

De son point de vue, garder la place n'est pas idiot non plus : une table qui a eu trente mille lignes en aura probablement encore trente mille. Les prochains `INSERT` rempliront les blocs libérés, sans demander de nouvelle palette.

::: remember
`DELETE` libère de la place **à l'intérieur** du segment, pour les futures lignes de cette table. Il ne rend rien au tablespace, et n'accélère pas la lecture complète.
:::

### Faire redescendre le trait

Il faut tasser les lignes qui restent au début du segment, puis abaisser le trait. C'est `SHRINK SPACE`, « rétrécir » :

{{step:ch10-shrink-refus}}

Refusé. `ROW MOVEMENT is not enabled` : tasser les lignes, c'est changer leur `ROWID`, et une table n'a pas le droit de le faire sans votre permission explicite. Donnons-la :

{{step:ch10-shrink}}

De 384 blocs à 16. Et la lecture ?

{{step:ch10-mesure-shrink}}

Quelques blocs au lieu de plusieurs centaines. C'est le genre de correction qui vous vaut un café offert.

`SHRINK SPACE` travaille pendant que l'application tourne et tient les index à jour. Il ne marche toutefois que dans les tablespaces en gestion `AUTO`, la colonne `SEGMENT_SPACE_MANAGEMENT` que vous aviez vue au chapitre 9.

### L'autre méthode : déménager

`ALTER TABLE … MOVE` reconstruit toute la table dans un segment neuf. Vous l'avez utilisé pour changer de tablespace ; sans préciser de destination, elle est reconstruite sur place, bien tassée. Mais il y a un piège, et vous l'avez déjà aperçu :

{{step:ch10-move}}

`UNUSABLE`, inutilisable ! Les lignes ont toutes changé d'adresse, et l'index ne contient plus que des adresses périmées. Plutôt que de le laisser mentir, Oracle ne s'en sert plus.

Sur un index ordinaire comme celui-ci, la panne est sournoise : aucune erreur, mais les recherches par badge relisent désormais toute la table, et l'application devient lente sans que personne comprenne pourquoi. Sur l'index d'une **clé primaire**, elle est brutale. Souvenez-vous des factures de Lucie, déménagées au chapitre 9 :

{{step:ch10-facture-refusee}}

`ORA-01502` : sans index valide, Oracle ne peut plus vérifier que la facture 9001 n'existe pas déjà. Il refuse donc toute nouvelle facture. Nous réparerons celui-là dans l'exercice.

La réparation est simple, on reconstruit l'index. Voici pour les badges :

{{step:ch10-rebuild}}

Et depuis la version 12.2, on peut éviter l'incident en ajoutant un mot, `ONLINE` : Oracle entretient alors les index pendant le déménagement, et laisse les utilisateurs travailler.

{{step:ch10-move-online}}

L'index est resté `VALID`.

| | `SHRINK SPACE` | `MOVE` | `MOVE ONLINE` |
|---|---|---|---|
| Autorisation préalable | `ENABLE ROW MOVEMENT` | aucune | aucune |
| Changer de tablespace | non | oui | oui |
| Index après coup | utilisables | à reconstruire | utilisables |
| Place nécessaire | presque rien | une seconde copie de la table | une seconde copie de la table |

### Tout vider d'un coup

Et si l'on veut supprimer **toutes** les lignes ? `DELETE` sans condition le ferait, une par une, en gardant la trace de chacune pour pouvoir revenir en arrière. `TRUNCATE` est bien plus radical : il rend les palettes et remet le trait à zéro.

{{step:ch10-truncate}}

Instantané, et les deux segments sont revenus à leur taille minimale. Mais regardez les deux lignes suivantes : nous avons tapé `ROLLBACK`, et la table contient toujours 0 ligne.

::: error
`TRUNCATE` est une instruction qui modifie la **structure**, comme `CREATE` ou `DROP`. Elle est validée aussitôt : aucun `ROLLBACK` ne la rattrapera. À réserver aux tables dont vous êtes absolument certain.
:::

### À vous de jouer

Au chapitre 9, vous avez déménagé les factures de Lucie, et vous avez laissé un index en morceaux derrière vous. Il est temps de réparer.

1. Combien pèsent les tables de `HOTEL` en tout ? Et ses index ?
2. Écrivez une requête qui trouve les index inutilisables de l'hôtel, et qui **écrit elle-même** les instructions pour les reconstruire. (Indice : `||` colle des morceaux de texte.)
3. Reconstruisez l'index des factures, en profitant de l'occasion pour le ranger dans `HOTEL_INDEX`.

#### Correction

{{step:ch10-exo-taille}}

Pour la deuxième question, la requête fabrique du SQL. L'idée surprend la première fois, puis on ne peut plus s'en passer : quand il y a quarante index à reconstruire, personne n'a envie de taper quarante lignes.

{{step:ch10-exo-ecrire}}

Il ne reste qu'à copier la ligne, en ajoutant le tablespace :

{{step:ch10-exo-reconstruire}}

Zéro index inutilisable. Lucie peut à nouveau enregistrer des factures, et avec un peu de chance, elle ne saura jamais qu'elle ne le pouvait plus.

### En résumé

- Un **segment** (une table, un index) est fait d'**extents**, eux-mêmes faits de **blocs** de 8 Ko.
- Oracle livre de petits extents de 8 blocs aux petits objets, puis de 128 blocs quand ils grandissent.
- Le **ROWID** est l'adresse d'une ligne. C'est ce que les index contiennent.
- `DELETE` ne réduit pas le segment et n'accélère pas la lecture complète : la **marque des hautes eaux** ne redescend pas.
- Pour récupérer la place : `SHRINK SPACE` (avec `ENABLE ROW MOVEMENT`), ou `MOVE` suivi d'un `REBUILD` des index, ou `MOVE ONLINE`.
- `TRUNCATE` vide tout, immédiatement et sans retour possible.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| la taille d'une table ou d'un index | `DBA_SEGMENTS` |
| le détail de ses extents | `DBA_EXTENTS` |
| les index à reconstruire | `DBA_INDEXES`, colonne `STATUS` |
| l'adresse d'une ligne | la colonne `ROWID` et le paquet `DBMS_ROWID` |
| le nombre de blocs lus par une requête | `SET AUTOTRACE TRACEONLY STATISTICS` |
