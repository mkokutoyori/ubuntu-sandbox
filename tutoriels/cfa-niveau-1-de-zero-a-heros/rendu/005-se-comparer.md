## Se comparer : à soi-même, et au marché

Camille reçoit deux lettres. Son gérant : « Notre fonds a gagné 9 % par an. » Sa banque : « Vous avez perdu 5 % par an. » Même fonds, mêmes deux ans. Quelqu'un ment ? Non. Ils ne mesurent pas la même chose.

### L'histoire de Camille

- 1ᵉʳ janvier, année 1 : elle verse **1 000** euros.
- Fin de l'année 1 : le fonds a gagné 30 %, elle a 1 300. Ravie, elle verse **9 000** euros de plus : 10 300.
- Fin de l'année 2 : le fonds a perdu 8,6 %. Il lui reste 9 414 euros.

### Le rendement pondéré par le temps : juger le gérant

Le gérant ne choisit pas **quand** Camille verse. Pour le juger, on découpe l'histoire à chaque mouvement d'argent, on calcule le rendement de chaque morceau, et on les enchaîne. C'est le **rendement pondéré par le temps** (*time-weighted rate of return*, TWR).

$$ TWR = \sqrt{1{,}30 \times 0{,}914} - 1 $$

soit **9,00 % par an**. Le montant des versements n'apparaît nulle part. C'est voulu.

### Le rendement pondéré par l'argent : juger l'expérience de Camille

Camille avait 1 000 euros pendant la bonne année, et 10 300 pendant la mauvaise. Son taux personnel est celui qui équilibre tous ses flux. C'est un **taux de rendement interne** (*internal rate of return*, IRR), appelé ici **rendement pondéré par l'argent** (*money-weighted rate of return*, MWR).

$$ 1\,000 + \frac{9\,000}{1+r} = \frac{9\,414}{(1+r)^2} $$

La feuille `CF` de la calculatrice (−1 000 ; −9 000 ; 9 414) donne **−5,35 %**. Camille a perdu de l'argent dans un fonds qui en a gagné. Triste, et très courant : on verse souvent **après** la hausse.

| | TWR | MWR |
|---|---|---|
| Mesure | le gérant | l'expérience de l'investisseur |
| Sensible aux dates des versements | non | oui |
| Calcul | rendements enchaînés | IRR |
| Quand l'utiliser | presque toujours, pour comparer des fonds | quand le gérant **décide** des flux, comme en capital privé |

::: remember
TWR : on coupe à chaque flux, on **enchaîne**. MWR : c'est l'**IRR**. Un gros versement juste avant une baisse : MWR < TWR. Juste avant une hausse : MWR > TWR.
:::

### L'indice, un thermomètre à construire

« Le marché a gagné 7 %. » Quel marché ? Un **indice** (*index*) est un portefeuille imaginaire, calculé selon une recette publique. Il sert de **référence** (*benchmark*), de baromètre et de base à des fonds.

Deux versions d'un même indice coexistent :

- l'indice de **prix** (*price return index*) ne suit que les cours ;
- l'indice de **rendement total** (*total return index*) réinvestit aussi les dividendes. Sur vingt ans, la différence est énorme.

Comparer un fonds, dividendes compris, à un indice de prix : voilà une façon élégante de tricher. Méfiez-vous.

### Quatre recettes, quatre résultats

Trois actions, sur un an :


| Action | Prix au début | Prix à la fin | Rendement | Nombre d'actions |
|:------:|:---:|:---:|:---:|:---:|
| X | 100 | 110 | +10 % | 10 |
| Y | 20 | 24 | +20 % | 100 |
| Z | 10 | 9 | −10 % | 800 |

**Pondération par les prix** (*price weighting*). On additionne les prix : de 130 à 143, soit **+10,0 %**. L'action la plus **chère** domine, pour la seule raison que son prix est élevé. Quand une action est divisée en deux, il faut ajuster le **diviseur** de l'indice pour qu'il ne saute pas.

**Pondération égale** (*equal weighting*). Même somme dans chaque action : (10 + 20 − 10) ÷ 3 = **+6,7 %**. Les petites entreprises pèsent autant que les géantes. Dès que les prix bougent, il faut **rééquilibrer**.

**Pondération par la capitalisation** (*market-capitalization weighting*). Chacun pèse son poids en bourse : prix × nombre. Le total passe de 11 000 à 10 700, soit **−2,7 %**. Z, la plus grosse, tire tout vers le bas.

La variante la plus répandue ne compte que le **flottant** (*free float*) : les actions réellement échangeables, sans celles que la famille fondatrice garde au coffre.

**Pondération fondamentale** (*fundamental weighting*). On pèse par le chiffre d'affaires, les bénéfices ou les dividendes. L'indice penche alors vers les actions **bon marché** par rapport à leurs comptes (*value tilt*).

| Recette | Avantage | Défaut |
|---------|----------|--------|
| prix | très simple | poids arbitraires |
| égale | diversifiée | penche vers les petites, coûte cher à suivre |
| capitalisation | se rééquilibre presque seule | se remplit d'actions déjà chères |
| fondamentale | penche vers les actions bon marché | poids liés au choix du critère |

::: warning
La **même** année, le **même** marché, et trois rendements : 10,0 %, 6,7 %, −2,7 %. Avant de comparer un fonds à un indice, demandez la recette.
:::

### Entretenir un indice

- **Rééquilibrer** (*rebalancing*) : remettre les poids prévus. Surtout nécessaire en pondération égale.
- **Reconstituer** (*reconstitution*) : changer la **liste**. Une entreprise a fusionné, une autre a disparu, une troisième a grandi.

Quand une action entre dans un grand indice, tous les fonds qui le copient doivent l'acheter en même temps. Son prix monte souvent **avant** l'événement. Rien n'a changé dans l'entreprise : seulement dans la liste.

Calculons enfin une valeur d'indice. L'indice pondéré par la capitalisation valait 1 000 au départ : il vaut 1 000 × 10 700 ÷ 11 000 = **972,7**. Si les entreprises ont versé 220 euros de dividendes en tout, l'indice de rendement total vaut 1 000 × (10 700 + 220) ÷ 11 000 = **992,7**. Une perte devient presque un match nul.

### À l'examen

::: exam-question
**Question 1.** Un gérant reçoit de ses clients un gros versement juste avant une forte baisse du marché. Quelle affirmation est juste ?

**A.** Les deux mesures sont égales, car les titres détenus sont les mêmes.\
**B.** Son rendement pondéré par l'argent est inférieur à celui pondéré par le temps.\
**C.** Son rendement pondéré par le temps baisse à cause de ce versement.
:::

::: exam-question
**Question 2.** Deux actions composent un indice pondéré par les prix : A passe de 50 à 60, B de 10 à 8. A a 100 titres, B en a 1 000. Quel est le rendement de l'indice ?

**A.** 13,3 %\
**B.** 0,0 %\
**C.** −6,7 %
:::

::: exam-question
**Question 3.** Quel type d'indice exige le plus de rééquilibrages ?

**A.** Pondéré par la capitalisation\
**B.** Pondéré par les prix\
**C.** Équipondéré
:::

::: exam-answer
**Question 1, réponse B** *(Q1)*. La mauvaise période pèse plus lourd, car plus d'argent y était exposé.

**A** : Elles ne sont égales que sans flux, ou si les rendements sont constants.\
**C** : Le TWR ignore la taille et la date des versements.
:::

::: exam-answer
**Question 2, réponse A** *(Q1)*. (60 + 8) ÷ (50 + 10) − 1 : le nombre de titres n'intervient pas.

**B** : C'est la moyenne de +20 % et de −20 %, donc l'indice équipondéré.\
**C** : C'est le rendement pondéré par la capitalisation.
:::

::: exam-answer
**Question 3, réponse C** *(Q1)*. Les poids s'écartent de l'égalité dès que les prix bougent.

**A** : Les poids suivent les prix d'eux-mêmes.\
**B** : Les poids y suivent aussi les prix, sans intervention.
:::

::: summary
- **TWR** : juge le gérant, on enchaîne les sous-périodes. **MWR** : juge l'expérience de l'investisseur, c'est un IRR.
- Versement avant une baisse : MWR < TWR.
- Indice de **prix** : sans dividendes. De **rendement total** : dividendes réinvestis.
- Poids par le **prix** (arbitraire), **égaux** (penche vers les petites), par la **capitalisation** (penche vers ce qui a monté), **fondamentaux** (penche vers le bon marché).
- **Rééquilibrer** = remettre les poids ; **reconstituer** = changer la liste.
:::
