## Comparer un placement : à quoi, et comment

Camille reçoit deux lettres le même jour. Le fonds dans lequel elle a investi écrit : « Nous avons gagné environ 9 % par an depuis deux ans. » Sa banque écrit : « Vos versements dans ce fonds vous ont fait perdre environ 5 % par an. » Il s'agit du même fonds et des mêmes deux années. L'une des deux lettres est-elle fausse ?

Non, elles sont toutes les deux exactes. Elles répondent à deux questions différentes, et c'est la première chose que nous allons éclaircir. Nous verrons ensuite à quoi comparer un résultat : dire qu'un fonds a gagné 9 % ne suffit pas, encore faut-il savoir ce que le reste du marché a fait pendant ce temps.

### Ce qui s'est passé

Reprenons l'histoire de Camille dans l'ordre.

Au début de la première année, elle verse 1 000 euros dans le fonds. Pendant cette année, le fonds gagne 30 %. Elle possède donc 1 300 euros. Encouragée par ce succès, elle verse 9 000 euros de plus : elle a maintenant 10 300 euros dans le fonds. La deuxième année, le fonds perd 8,6 %. Il lui reste 10 300 × 0,914 = **9 414 euros**.

Faisons les comptes de Camille : elle a versé 10 000 euros au total, elle en possède 9 414. Elle a perdu 586 euros. La lettre de la banque a donc raison sur ce point. Regardons maintenant le fonds.

### Première question : le gérant a-t-il bien travaillé ?

Le gérant du fonds n'a pas choisi le jour où Camille a versé 9 000 euros. Il serait injuste de le lui reprocher. Pour le juger, il faut ignorer les versements et ne regarder que ce qu'il a fait de chaque euro présent.

Suivons donc un seul euro, présent du début à la fin. La première année, il devient 1,30. La deuxième, il est multiplié par 0,914. Au bout de deux ans, il vaut 1,30 × 0,914 = 1,1882. Pour avoir un rendement annuel, on prend la moyenne géométrique (chapitre 4) :

$$ TWR = \sqrt{1{,}30 \times 0{,}914} - 1 $$

soit **9,00 % par an**. Voilà le nombre de la première lettre. On l'appelle le **rendement pondéré par le temps** (*time-weighted rate of return*, TWR), parce que chaque période compte selon sa durée, et jamais selon la somme présente.

Voici la recette générale. On coupe l'histoire à chaque fois que de l'argent entre ou sort. On calcule le rendement de chaque morceau. On multiplie les facteurs (1 + R) entre eux, puis on annualise.

### Deuxième question : qu'a vécu la cliente ?

Camille, elle, n'avait que 1 000 euros dans le fonds pendant la bonne année, et 10 300 euros pendant la mauvaise. Pour décrire **son** expérience, il faut tenir compte des montants.

On cherche le taux annuel unique qui explique tous ses mouvements d'argent. C'est exactement ce que fait le taux de rendement interne, vu à la fin du chapitre précédent. Écrivons que les sommes versées, ramenées au départ, ont la même valeur que la somme retrouvée :

$$ 1\,000 + \frac{9\,000}{1+r} = \frac{9\,414}{(1+r)^2} $$

À gauche, les deux versements : l'un aujourd'hui, l'autre un an plus tard, donc divisé une fois. À droite, ce qu'elle possède au bout de deux ans, donc divisé deux fois.

La calculatrice trouve r avec la feuille `CF` : −1 000, puis −9 000, puis +9 414, et `IRR` `CPT`. Résultat : **−5,35 % par an**. C'est le nombre de la seconde lettre. On l'appelle le **rendement pondéré par l'argent** (*money-weighted rate of return*, MWR).

Le gérant a donc fait du bon travail, et Camille a quand même perdu de l'argent, parce qu'elle a mis l'essentiel de son épargne juste avant la mauvaise année. Cette situation est très répandue : beaucoup de gens investissent après une forte hausse, rassurés par les bons résultats, et subissent la baisse suivante avec une grosse somme.

::: question
Lequel des deux faut-il regarder ?
:::

Cela dépend de la décision à prendre. Pour comparer des gérants entre eux, on prend le rendement pondéré par le temps, puisqu'il ne dépend pas du comportement des clients. C'est celui que les fonds publient. Pour savoir ce que Camille a gagné en réalité, on prend le rendement pondéré par l'argent.

Il existe une exception importante. Dans certains fonds, c'est le gérant lui-même qui décide quand appeler l'argent des clients et quand le rendre. Il est alors responsable du calendrier, et le rendement pondéré par l'argent le juge équitablement.

::: remember
**TWR** : on coupe à chaque mouvement d'argent et on enchaîne ; il juge le gérant. **MWR** : c'est un taux de rendement interne ; il décrit l'expérience de l'investisseur. Un gros versement juste avant une baisse rend le MWR inférieur au TWR. Juste avant une hausse, c'est l'inverse.
:::

### Comparer au marché : qu'est-ce qu'un indice ?

Supposons que le fonds ait gagné 9 %. Est-ce bien ? Si, au même moment, l'ensemble des actions a gagné 15 %, le gérant a fait moins bien que quelqu'un qui aurait acheté un peu de tout sans réfléchir. Si l'ensemble a perdu 5 %, il a été excellent. Il faut donc un point de comparaison.

Pour l'obtenir, on imagine un portefeuille contenant beaucoup d'actions, choisies selon une règle publique, et l'on suit sa valeur jour après jour. Ce portefeuille imaginaire s'appelle un **indice** (*index*). Le CAC 40 en est un : il suit quarante grandes entreprises de la Bourse de Paris. Quand un indice sert à juger un gérant, on l'appelle sa **référence** (*benchmark*).

Un indice répond aussi à la question « comment va la Bourse aujourd'hui ? », et il sert de modèle à des fonds qui se contentent de le recopier.

Attention à un détail qui change tout. Un indice peut suivre seulement les prix des actions : c'est un indice de **prix** (*price return index*). Il peut aussi faire comme si tous les dividendes reçus étaient réinvestis : c'est un indice de **rendement total** (*total return index*). Si les entreprises versent 3 % de dividendes par an, l'écart entre les deux est de 3 % par an, et il devient énorme sur vingt ans.

::: warning
Un fonds encaisse les dividendes de ses actions. S'il compare son résultat à un indice de prix, il paraît meilleur qu'il n'est, puisque l'indice, lui, ne compte pas les dividendes. La comparaison honnête se fait avec l'indice de rendement total.
:::

### Quelle place donner à chaque action ?

Construisons un indice de trois actions seulement. Voici leurs prix au début et à la fin de l'année.


| Action | Prix au début | Prix à la fin | Rendement | Nombre d'actions existantes |
|:------:|:---:|:---:|:---:|:---:|
| X | 100 | 110 | +10 % | 10 |
| Y | 20 | 24 | +20 % | 100 |
| Z | 10 | 9 | −10 % | 800 |

Combien « le marché » a-t-il gagné ? Deux actions montent, une baisse. Il faut décider de l'importance de chacune, et il y a plusieurs manières raisonnables de le faire.

**Première manière : additionner les prix.** On achète une action de chaque. Le panier coûte 100 + 20 + 10 = 130 au début et 110 + 24 + 9 = 143 à la fin, soit **+10,0 %**. C'est la **pondération par les prix** (*price weighting*). Elle est simple, mais X compte dix fois plus que Z uniquement parce que son prix est plus élevé. Or ce prix ne dit rien de la taille de l'entreprise : il suffit de couper chaque action en deux pour qu'il soit divisé par deux, sans que rien n'ait changé. (Quand cela arrive, on corrige le nombre par lequel on divise la somme des prix, le **diviseur**, pour que l'indice ne saute pas.)

**Deuxième manière : mettre la même somme dans chaque action.** Avec 100 euros dans chacune, on gagne 10, on gagne 20 et on perd 10 : +20 sur 300, soit **+6,7 %**. C'est la **pondération égale** (*equal weighting*). Elle donne beaucoup de place aux petites entreprises. Elle demande aussi du travail : dès que les prix bougent, les sommes ne sont plus égales, et il faut acheter et vendre pour rétablir l'égalité.

**Troisième manière : donner à chaque entreprise sa vraie taille.** La taille d'une entreprise en Bourse est sa capitalisation : prix multiplié par nombre d'actions (chapitre 2). X vaut 100 × 10 = 1 000, Y vaut 2 000 et Z vaut 8 000. Le total passe de 11 000 à 10 700, soit **−2,7 %**. C'est la **pondération par la capitalisation** (*market-capitalization weighting*), la plus utilisée. Z, de loin la plus grosse, entraîne l'indice à la baisse. Cet indice décrit bien ce qu'ont vécu les investisseurs dans leur ensemble. Son défaut : plus une action monte, plus elle y prend de place, même si elle est devenue trop chère.

En pratique, on ne compte que les actions réellement disponibles à la vente. Si la famille fondatrice garde 60 % des actions et ne les vendra jamais, on ne retient que les 40 % restants, appelés le **flottant** (*free float*).

**Quatrième manière : peser selon les résultats de l'entreprise**, par exemple son chiffre d'affaires ou son bénéfice, et non selon son prix. C'est la **pondération fondamentale** (*fundamental weighting*). Une entreprise qui gagne beaucoup d'argent mais dont l'action est peu chère y a une grande place. L'indice penche donc vers les actions bon marché.

Même année, mêmes actions, et pourtant 10,0 %, 6,7 % et −2,7 %. Avant d'utiliser un indice, il faut donc savoir comment il est construit.

| Pondération | Ce qui donne du poids | Point faible |
|---------|----------|--------|
| par les prix | un prix élevé | le poids est arbitraire |
| égale | rien : même poids pour toutes | beaucoup d'achats et de ventes à faire |
| par la capitalisation | la taille en Bourse | se remplit de ce qui a déjà monté |
| fondamentale | les résultats de l'entreprise | dépend du critère choisi |

### Faire vivre un indice

Un indice demande de l'entretien. Il y a deux opérations, que leurs noms permettent de confondre.

**Rééquilibrer** (*rebalancing*), c'est remettre les poids à leur valeur prévue, sans changer la liste. C'est surtout nécessaire en pondération égale. Avec la capitalisation, les poids suivent les prix d'eux-mêmes.

**Reconstituer** (*reconstitution*), c'est changer la liste. Une entreprise a été rachetée, une autre est devenue trop petite, une troisième a assez grandi pour entrer. Quand une action entre dans un grand indice, tous les fonds qui le recopient doivent l'acheter à la même date. Son prix monte donc souvent un peu avant, alors que rien n'a changé dans l'entreprise.

Terminons par un calcul que l'examen demande volontiers. On fixe en général la valeur de départ d'un indice à un nombre rond, disons 1 000. Notre indice pondéré par la capitalisation vaut donc à la fin 1 000 × 10 700 ÷ 11 000 = **972,7**. Si les trois entreprises ont en plus versé 220 euros de dividendes, l'indice de rendement total vaut 1 000 × (10 700 + 220) ÷ 11 000 = **992,7**. La perte est presque effacée, ce qui montre à quel point les dividendes comptent.

### À l'examen

::: exam-question
**Question 1.** Un gérant reçoit de ses clients un gros versement juste avant une forte baisse du marché. Quelle affirmation est juste ?

**A.** Son rendement pondéré par le temps baisse à cause de ce versement.\
**B.** Les deux mesures sont égales, car les titres détenus sont les mêmes.\
**C.** Son rendement pondéré par l'argent est inférieur à celui pondéré par le temps.
:::

::: exam-question
**Question 2.** Deux actions composent un indice pondéré par les prix : A passe de 50 à 60, B de 10 à 8. A a 100 titres, B en a 1 000. Quel est le rendement de l'indice ?

**A.** 0,0 %\
**B.** 13,3 %\
**C.** −6,7 %
:::

::: exam-question
**Question 3.** Quel type d'indice exige le plus de rééquilibrages ?

**A.** À pondération égale\
**B.** Pondéré par la capitalisation\
**C.** Pondéré par les prix
:::

::: exam-answer
**Question 1, réponse C** *(Q1)*. La mauvaise période pèse plus lourd, car plus d'argent y était exposé.

**A** : Le TWR ignore la taille et la date des versements.\
**B** : Elles ne sont égales que sans flux, ou si les rendements sont constants.
:::

::: exam-answer
**Question 2, réponse B** *(Q1)*. On compare la somme des prix avant et après : (60 + 8) ÷ (50 + 10) − 1. Le nombre de titres n'intervient pas.

**A** : C'est la moyenne de +20 % et de −20 %, donc l'indice à pondération égale.\
**C** : C'est le rendement pondéré par la capitalisation.
:::

::: exam-answer
**Question 3, réponse A** *(Q1)*. Les poids s'écartent de l'égalité dès que les prix bougent.

**B** : Les poids suivent les prix d'eux-mêmes.\
**C** : Les poids y suivent aussi les prix, sans intervention.
:::

Nous avons beaucoup comparé dans ce chapitre. Le suivant pousse cette idée jusqu'au bout : si deux placements donnent exactement la même chose, ils doivent avoir le même prix. Cela paraît évident, et pourtant on peut en tirer des résultats surprenants.

::: summary
- Le rendement pondéré par le **temps** enchaîne les périodes et ignore les versements : il juge le gérant.
- Le rendement pondéré par l'**argent** est un taux de rendement interne : il décrit ce qu'a vécu l'investisseur.
- Gros versement avant une baisse : MWR < TWR.
- Un indice est un portefeuille imaginaire construit selon une règle publique ; il sert de référence.
- Indice de **prix** : sans les dividendes. De **rendement total** : dividendes réinvestis.
- Pondération par les prix, égale, par la capitalisation, fondamentale : le même marché donne des résultats différents.
- **Rééquilibrer** : remettre les poids. **Reconstituer** : changer la liste.
:::
