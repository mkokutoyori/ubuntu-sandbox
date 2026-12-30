## Les notes, et les pays

### Les agences de notation

Vous voulez prêter à une entreprise dont vous ignorez tout. Vous n'allez pas éplucher ses comptes pendant trois mois : vous regardez sa note. Des sociétés en ont fait leur métier. Les trois grands noms sont **S&P**, **Moody's** et **Fitch**. Elles résument le risque de crédit par des lettres, du meilleur au pire :

| | S&P et Fitch | Moody's |
|---|---|---|
| **Catégorie investissement** (*investment grade*) | AAA, AA, A, **BBB** | Aaa, Aa, A, **Baa** |
| **Spéculative** (*speculative grade*) | BB, B, CCC, CC, C | Ba, B, Caa, Ca, C |

La frontière est sous **BBB−** / **Baa3**. Beaucoup d'investisseurs n'ont pas le droit de la franchir : une dégradation à cet endroit provoque des ventes forcées.

Une note peut viser l'entreprise entière, l'**émetteur** (*issuer*), ou un seul de ses emprunts, l'**émission** (*issue*). Verrières peut être notée BB, et son obligation garantie par un entrepôt BBB : si tout va mal, l'entrepôt remboursera.

La note s'accompagne souvent d'un avis sur la suite. « Dans un an ou deux, nous la baisserons peut-être » : c'est une **perspective** négative (*outlook*). « Elle vient d'annoncer un rachat, nous trancherons dans quelques semaines » : c'est une **mise sous surveillance** (*watchlist*).

### Lire une table de défauts

Voici des taux de défaut **cumulés**, inventés mais réalistes :

| Années | 1 | 2 | 3 |
|---|:---:|:---:|:---:|
| Défaut cumulé, note BB | 1,2 % | 2,9 % | 4,9 % |

- Probabilité **inconditionnelle** (*unconditional*) de faire défaut **pendant** la 3^e^ année : 4,9 − 2,9 = **2,0 %** ;
- probabilité **conditionnelle** (*conditional*), sachant qu'on a survécu deux ans : 2,0 ÷ (100 − 2,9) = **2,06 %**.

La différence tient au groupe que l'on regarde. Sur 1 000 entreprises, 29 tombent dans les deux premières années, et 20 pendant la troisième. Vingt sur les 1 000 du départ font 2 %. Vingt sur les 971 encore debout font un peu plus.

Prise sur un temps très court, la probabilité conditionnelle s'appelle le **taux de hasard** (*hazard rate*, *default intensity*), noté λ. Un λ de 1,5 % veut dire : à chaque instant, les survivantes disparaissent au rythme de 1,5 % par an. La probabilité de survivre jusqu'à *t* est alors e^−λt^. Défaut avant 5 ans : 1 − e^−0,075^ = **7,23 %**.

Un détail amusant : pour les **bonnes** notes, la probabilité conditionnelle **augmente** avec le temps (il ne peut leur arriver que du mal). Pour les **mauvaises**, elle **diminue** : si l'on a survécu aux deux premières années, le plus dur est passé.

### Faut-il les croire ?

Une récession commence. Verrières vend moins, comme tout le monde, mais elle s'en remettra. Faut-il baisser sa note ?

- L'agence répond : « Non, je juge sa solidité sur tout un cycle, bonnes et mauvaises années comprises. » Sa note est ***through-the-cycle***. Elle est stable, et lente.
- La banque répond : « Moi, je veux savoir si elle me paiera **cette année**. » Sa note est ***point-in-time***. Elle réagit vite. Mais toutes ses notes baissent en même temps pendant la récession, et la banque doit alors trouver plus de capital, justement quand tout va mal. C'est la **procyclicité**.

Les critiques sont connues : l'agence est payée par celui qu'elle note (*issuer-pays*), et l'agence s'est lourdement trompée sur les produits structurés avant 2008.

Une note peut aussi changer. Sur 100 entreprises notées A, 92 le sont encore un an plus tard, 7 sont passées à B, une a fait défaut. Le tableau qui donne ces chiffres pour chaque note de départ est une **matrice de transition** (*transition matrix*). Un exemple complet sur deux ans vous attend plus bas. Il suppose que le passé n'a pas d'influence. Or on observe une **inertie** (*ratings momentum*) : une entreprise que l'on vient de dégrader a plus de chances de l'être encore.

Le prix des obligations réagit surtout aux **mauvaises** nouvelles : une dégradation surprend, une amélioration beaucoup moins.

### Le risque pays

Prêter à un pays, ou y investir, c'est supporter son économie, sa politique, son droit et sa monnaie.

| Source | Question |
|--------|----------|
| **croissance** | l'économie dépend-elle d'une seule matière première ? |
| **politique** | démocratie bruyante, ou régime stable… jusqu'au jour où ? corruption ? expropriation ? |
| **juridique** | un contrat y est-il respecté, dans un délai raisonnable ? |
| **économique** | dette, déficit, inflation, balance extérieure |

### Un État peut-il faire défaut ?

Oui, et souvent. Le **risque souverain** (*sovereign risk*) existe dans deux versions :

- dette en **devise étrangère** : l'État ne peut pas imprimer des dollars. C'est le défaut classique ;
- dette en **monnaie locale** : il pourrait imprimer… et pourtant il fait parfois défaut, car l'inflation peut coûter plus cher que le défaut.

Les conséquences : une économie qui recule, des marchés fermés pour des années, une monnaie qui chute, des banques fragilisées, des gouvernements qui tombent.

Pour le mesurer, on regarde la **dette rapportée au PIB**, les engagements sociaux, les recettes fiscales, la stabilité politique, les soutiens possibles. Puis deux thermomètres :

| | Notes des agences | **Écarts de CDS** souverains |
|---|---|---|
| Vitesse | lentes | immédiats |
| Bruit | peu | beaucoup : spéculation, liquidité, risque de contrepartie |

::: warning
L'écart de rendement entre deux États dans la **même** monnaie mesure le risque de crédit. Entre deux monnaies **différentes**, il mélange aussi l'inflation et le change. On ne compare que des choux avec des choux.
:::

### Deux ans de transitions

Un monde simplifié à trois états : bonne note (A), mauvaise note (B), défaut (D). En un an :

| De \ vers | A | B | D |
|:---------:|:---:|:---:|:---:|
| **A** | 92 % | 7 % | 1 % |
| **B** | 8 % | 86 % | 6 % |
| **D** | 0 | 0 | 100 % |

Une entreprise notée A : quelle probabilité de défaut en **deux** ans ? Trois chemins mènent au désastre :

- A → D tout de suite : 1 % ;
- A → A → D : 92 % × 1 % = 0,92 % ;
- A → B → D : 7 % × 6 % = 0,42 %.

Total : **2,34 %**, plus du double de la première année. Une bonne note a surtout peur de cesser d'en être une. Et le défaut est un état **absorbant** : une fois dedans, on n'en sort pas.

### Le taux de hasard, dans les deux sens

La probabilité de survie est e^−λt^. L'examen donne souvent un cumul et demande λ :

Défaut cumulé de 8 % à 5 ans. Alors e^−5λ^ = 0,92, et λ = −ln(0,92) ÷ 5 = **1,67 %** par an. La probabilité de faire défaut entre la 5^e^ et la 6^e^ année, vue d'aujourd'hui, vaut e^−5λ^ − e^−6λ^ = **1,52 %**.

### Noter un pays : le total et ses morceaux

Des services spécialisés donnent aux pays une note **composite**, moyenne pondérée de notes politique, financière et économique. C'est commode, et trompeur :

- les pondérations conviennent à un usage, pas à tous. Un créancier regarde la dette, une usine regarde le droit et les grèves ;
- deux pays à 65 sur 100 peuvent n'avoir **aucun** défaut en commun ;
- ces notes servent à **classer**. Un pays à 80 n'est pas « deux fois plus sûr » qu'un pays à 40.

Et n'oubliez pas où l'entreprise **gagne** son argent. Une société dont le siège est à Paris, mais dont les ventes sont au Nigeria, porte un risque nigérian. L'adresse sur le papier à en-tête ne protège de rien.

### Noter sans les agences

Trois autres façons d'estimer un défaut :

- **le score statistique** : le ***Z-score*** d'Altman combine cinq ratios du bilan (liquidité, bénéfices accumulés, rentabilité, valeur en bourse face à la dette, ventes). Plus il est haut, mieux l'entreprise se porte ;
- **le modèle de marché** : partir du prix de l'action et de la dette, selon l'idée de **Merton** (chapitre 34). Il réagit chaque jour, et s'affole donc aussi pour rien ;
- **l'écart de crédit** : lire la probabilité dans le prix des obligations ou des CDS.

Les agences sont stables et lentes ; le marché est rapide et nerveux. On regarde les deux.

### À l'examen

::: exam-question
**Question 1.** Les taux de défaut cumulés d'une catégorie sont de 3,0 % à 3 ans, 4,6 % à 4 ans et 6,5 % à 5 ans. Quelle est la probabilité de faire défaut pendant la cinquième année, sachant que l'entreprise a survécu quatre ans ?

**A.** 2,03 %\
**B.** 1,90 %\
**C.** 1,30 %\
**D.** 1,99 %
:::

::: exam-question
**Question 2.** Pourquoi un État fait-il parfois défaut sur une dette libellée dans sa propre monnaie ?

**A.** Parce que créer de la monnaie coûterait trop cher en inflation.\
**B.** Parce qu'il n'a pas le droit d'imposer ses propres citoyens.\
**C.** Parce que sa dette est toujours garantie par un autre État.\
**D.** Parce que les agences refusent de noter ce type de dette.
:::

::: exam-question
**Question 3.** En un an, une entreprise notée A a 90 % de chances de le rester, 8 % de passer à B et 2 % de faire défaut. Une entreprise notée B a 10 % de chances de faire défaut. Quelle est la probabilité que l'entreprise A fasse défaut en deux ans ?

**A.** 3,80 %\
**B.** 4,00 %\
**C.** 4,60 %\
**D.** 2,60 %
:::

::: exam-question
**Question 4.** La probabilité de survie à 3 ans est de 94 %. Quelle est l'intensité de défaut constante ?

**A.** 93,78 %\
**B.** 2,06 %\
**C.** 6,19 %\
**D.** 6,00 %
:::

::: exam-answer
**Question 1, réponse D** *(V4)*. 1,9 % des entreprises tombent la cinquième année, mais seulement parmi les 95,4 % encore debout : (6,5 − 4,6) ÷ (100 − 4,6).

**A** : On divise par la survie à quatre ans, pas à cinq.\
**B** : C'est la probabilité inconditionnelle, vue d'aujourd'hui.\
**C** : Une moyenne annuelle ignore la forme de la courbe.
:::

::: exam-answer
**Question 2, réponse A** *(V5)*. L'inflation et la dépréciation peuvent faire plus de dégâts qu'un défaut.

**B** : Il en a le pouvoir, même s'il peut hésiter à l'utiliser.\
**C** : Ce n'est pas le cas en général.\
**D** : Elles notent aussi bien la dette locale que la dette en devises.
:::

::: exam-answer
**Question 3, réponse C** *(V4)*. Trois chemins mènent au défaut : tout de suite (2 %), en restant A (0,90 × 2 %) ou en passant par B (0,08 × 10 %).

**A** : Ce calcul oublie le chemin qui passe par B.\
**B** : Doubler la première année oublie la dégradation, et la survie.\
**D** : C'est la seule deuxième année : 1,8 % + 0,8 %.
:::

::: exam-answer
**Question 4, réponse B** *(V4)*. La survie vaut e^−3λ^ = 0,94. On isole λ avec le logarithme : −ln(0,94) ÷ 3.

**A** : On prend le logarithme de la survie, pas celui du défaut.\
**C** : Il faut diviser par la durée.\
**D** : C'est la probabilité de défaut cumulée sur trois ans.
:::

::: summary
- Investissement : jusqu'à **BBB−/Baa3**.
- Défaut **inconditionnel** : différence des cumuls. **Conditionnel** : divisé par la survie. Survie : e^−λt^.
- *Through-the-cycle* : stable. *Point-in-time* : réactive, procyclique.
- Risque pays : économie, politique, droit. Souverain : devise étrangère **ou** monnaie locale.
- **Écarts de CDS** : rapides, mais bruyants.
- Deux ans de transition : on additionne tous les **chemins** vers le défaut. λ = **−ln(survie) ÷ t**.
:::
