## Les notes, et les pays

### Les agences de notation

Trois grands noms : **S&P**, **Moody's**, **Fitch**. Elles résument le risque de crédit par des lettres :

| | S&P et Fitch | Moody's |
|---|---|---|
| **Catégorie investissement** (*investment grade*) | AAA, AA, A, **BBB** | Aaa, Aa, A, **Baa** |
| **Spéculative** (*speculative grade*) | BB, B, CCC, CC, C | Ba, B, Caa, Ca, C |

La frontière est sous **BBB−** / **Baa3**. Beaucoup d'investisseurs n'ont pas le droit de la franchir : une dégradation à cet endroit provoque des ventes forcées.

Une note peut viser un **émetteur** (*issuer*) ou une **émission** précise (*issue*), selon ses garanties. Elle s'accompagne d'une **perspective** (*outlook*) à moyen terme, et parfois d'une **mise sous surveillance** (*watchlist*) à court terme.

### Lire une table de défauts

Voici des taux de défaut **cumulés**, inventés mais réalistes :

{{let c1 = 1.2}}
{{let c2 = 2.9}}
{{let c3 = 4.9}}
| Années | 1 | 2 | 3 |
|---|:---:|:---:|:---:|
| Défaut cumulé, note BB | 1,2 % | 2,9 % | 4,9 % |

- Probabilité **inconditionnelle** (*unconditional*) de faire défaut **pendant** la 3^e^ année : 4,9 − 2,9 = **{{= 2 ; 1}} %** ;
- probabilité **conditionnelle** (*conditional*), sachant qu'on a survécu deux ans : 2,0 ÷ (100 − 2,9) = **{{= 2/97.1*100 ; 2}} %**.

La seconde, prise sur un temps très court, s'appelle le **taux de hasard** (*hazard rate*, *default intensity*) λ. La probabilité de survivre jusqu'à *t* est alors e^−λt^. Avec λ = 1,5 % : défaut avant 5 ans = 1 − e^−0,075^ = **{{= (1-exp(-0.075))*100 ; 2}} %**.

Un détail amusant : pour les **bonnes** notes, la probabilité conditionnelle **augmente** avec le temps (il ne peut leur arriver que du mal). Pour les **mauvaises**, elle **diminue** : si l'on a survécu aux deux premières années, le plus dur est passé.

### Faut-il les croire ?

Les agences veulent des notes **stables**. Elles notent *through-the-cycle*, en lissant le cycle économique. Une banque préférera peut-être une note *point-in-time*, qui dit la situation d'aujourd'hui. La première ne change pas à chaque bourrasque ; la seconde réagit vite, mais demande plus de capital justement quand tout va mal (**procyclicité**).

Les critiques sont connues : l'agence est payée par celui qu'elle note (*issuer-pays*), et l'agence s'est lourdement trompée sur les produits structurés avant 2008.

Une **matrice de transition** (*transition matrix*) donne la probabilité de passer d'une note à une autre en un an. Pour deux ans, on multiplie la matrice par elle-même… en supposant que le passé n'a pas d'influence. Or on observe une **inertie** (*ratings momentum*) : une entreprise dégradée a plus de chances de l'être encore.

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
- A → A → D : 92 % × 1 % = {{= 0.92 ; 2}} % ;
- A → B → D : 7 % × 6 % = {{= 0.42 ; 2}} %.

Total : **{{= 1+0.92+0.42 ; 2}} %**, plus du double de la première année. Une bonne note a surtout peur de cesser d'en être une. Et le défaut est un état **absorbant** : une fois dedans, on n'en sort pas.

### Le taux de hasard, dans les deux sens

La probabilité de survie est e^−λt^. L'examen donne souvent un cumul et demande λ :

{{let xl = -ln(1-0.08)/5}}
Défaut cumulé de 8 % à 5 ans. Alors e^−5λ^ = 0,92, et λ = −ln(0,92) ÷ 5 = **{{= xl*100 ; 2}} %** par an. La probabilité de faire défaut entre la 5^e^ et la 6^e^ année, vue d'aujourd'hui, vaut e^−5λ^ − e^−6λ^ = **{{= (exp(-5*xl)-exp(-6*xl))*100 ; 2}} %**.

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

{{drill:ch33}}

::: summary
- Investissement : jusqu'à **BBB−/Baa3**.
- Défaut **inconditionnel** : différence des cumuls. **Conditionnel** : divisé par la survie. Survie : e^−λt^.
- *Through-the-cycle* : stable. *Point-in-time* : réactive, procyclique.
- Risque pays : économie, politique, droit. Souverain : devise étrangère **ou** monnaie locale.
- **Écarts de CDS** : rapides, mais bruyants.
- Deux ans de transition : on additionne tous les **chemins** vers le défaut. λ = **−ln(survie) ÷ t**.
:::
