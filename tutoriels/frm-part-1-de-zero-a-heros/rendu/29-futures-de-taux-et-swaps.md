## Futures de taux et swaps

Dernier chapitre avant le TP, et peut-être le plus utile de toute la partie : c'est avec ces outils que Malik aurait pu se couvrir.

### Compter les jours

Sujet ingrat, points faciles. L'**intérêt couru** (*accrued interest*) dépend d'une convention (*day count*) :

| Convention | Marché américain |
|------------|------------------|
| **réel/réel** (*actual/actual*) | obligations du Trésor |
| **30/360** | obligations d'entreprises et de collectivités |
| **réel/360** (*actual/360*) | marché monétaire |

Le prix affiché est le prix **pied de coupon** (*clean, quoted price*). Le prix payé est le prix **plein** (*dirty, cash price*) :

$$ \text{prix payé} = \text{prix affiché} + \text{intérêt couru} $$

### Le futures sur obligation

Qui a vendu un futures sur obligations du Trésor américain peut livrer l'une de **plusieurs** obligations. Pour les rendre comparables, chacune a un **facteur de conversion** (*conversion factor*, CF), calculé comme si son rendement était de 6 %. Le vendeur reçoit :

$$ \text{prix futures} \times CF + \text{intérêt couru} $$

Il choisira évidemment la **moins chère à livrer** (*cheapest to deliver*, **CTD**), celle qui minimise :

$$ \text{prix affiché de l'obligation} - \text{prix futures} \times CF $$

Futures à 96,50 :

| Obligation | Prix | CF | Coût |
|:----------:|:----:|:--:|-----:|
| 1 | 99,00 | 1,0100 | 1,535 |
| 2 | 108,40 | 1,1150 | **0,803** |
| 3 | 92,30 | 0,9450 | 1,108 |

L'obligation **2** est la moins chère à livrer.

### Le futures sur taux court

Le **futures SOFR à trois mois** cote **100 moins le taux**. Une cotation de 95,20 correspond à un taux de 4,80 %. Quand les taux **montent**, le prix **baisse**. Un point de base vaut **25 dollars** par contrat (1 million × 0,01 % × ¼).

Vous avez vendu 500 contrats et les taux montent de 12 points de base : 500 × 25 × 12 = **150 000 dollars** de gain.

Le taux d'un futures est légèrement **supérieur** au taux *forward* équivalent. La correction s'appelle l'**ajustement de convexité** (*convexity adjustment*) ; elle est d'autant plus grande que l'échéance est lointaine.

### Couvrir un portefeuille d'obligations

$$ N = \frac{P\,D_P}{V_F\,D_F} $$

P : valeur du portefeuille ; D~P~ : sa duration ; V~F~ et D~F~ : valeur et duration du futures (celles de l'obligation la moins chère à livrer).

**Voilà la couverture de Malik.** Ses 50 millions d'obligations ont une duration de 8,2. Un contrat vaut 120 000 euros, avec une duration de 7,5. N = 50 000 000 × 8,2 ÷ (120 000 × 7,5) = **455,6** : il faut vendre environ 456 contrats. Nous verrons au chapitre 37 ce que « duration » veut dire exactement, et ce que cette formule oublie.

### Le swap de taux

Deux entreprises échangent leurs intérêts, **sans** jamais échanger le capital. L'une paie un taux **fixe**, l'autre un taux **variable**. C'est le **swap de taux** (*interest rate swap*).

- Celui qui **paie le fixe** gagne quand les taux **montent**.
- Il sert à transformer un prêt fixe en prêt variable, ou l'inverse, sans déranger le banquier.

Un swap vaut zéro à la signature. Ensuite, on l'évalue comme **deux obligations** :

$$ V_{\text{reçoit le fixe}} = B_{\text{fixe}} - B_{\text{variable}} $$

Un raccourci précieux : juste après un paiement, l'obligation à taux variable vaut exactement son **nominal**.

Swap de 100 millions, encore 3 ans, fixe **reçu** de 4 % par an, un paiement vient d'avoir lieu. Taux zéro : 3,0, 3,4 et 3,6 %. B~fixe~ = 4 e^−0,03^ + 4 e^−0,068^ + 104 e^−0,108^ = **100,972**. Valeur : 100,972 − 100 = **0,972 million**.

Autre méthode, même résultat : supposer que les taux à terme se réaliseront, calculer chaque échange, actualiser.

### L'avantage comparatif

Deux entreprises peuvent emprunter ainsi :

| | Fixe | Variable |
|---|:---:|:---:|
| Alpha | 4,8 % | SOFR + 0,3 % |
| Bêta | 6,0 % | SOFR + 0,9 % |

Alpha est meilleure partout. Mais son avance est de 1,2 en fixe, et de 0,6 en variable. La différence, 1,2 − 0,6 = **0,6 %**, est le gain total à se partager : Alpha emprunte à taux fixe, Bêta à taux variable, et elles échangent. Si le partage est égal et sans banque, chacune gagne 0,3 %.

::: info
Est-ce vraiment un repas gratuit ? Pas tout à fait. Le taux variable de Bêta peut être **revu** si sa santé se dégrade, alors que le fixe d'Alpha est garanti. Une partie du « gain » est la rémunération de ce risque.
:::

### Le swap de devises

Dans un **swap de devises** (*currency swap*), on échange aussi le **capital**, au début et à la fin, dans deux monnaies différentes. Son risque de crédit est donc bien plus grand que celui d'un swap de taux. Il s'évalue comme deux obligations, l'une convertie au cours comptant.

Et les cousins : swap de matières premières, d'actions, de volatilité… Toujours la même idée : échanger deux séries de flux.

### À l'examen

::: exam-question
**Question 1.** Un futures sur obligations cote 104,00. Trois obligations sont livrables : A (prix 110,20, facteur 1,0500), B (prix 98,90, facteur 0,9450) et C (prix 125,00, facteur 1,1900). Laquelle est la moins chère à livrer ?

**A.** A ou B, car leurs coûts sont égaux.\
**B.** A, avec un coût de 1,00\
**C.** C, car son facteur est le plus élevé.\
**D.** B, avec un coût de 0,62
:::

::: exam-question
**Question 2.** Une entreprise paie un taux fixe de 5 % et reçoit un taux variable, sur 20 millions. Les taux du marché baissent nettement. Que devient la valeur du swap pour elle ?

**A.** Elle devient négative.\
**B.** Elle reste nulle.\
**C.** Elle devient positive.\
**D.** Elle perd 20 millions.
:::

::: exam-answer
**Question 1, réponse D** *(M19)*. 98,90 − 104 × 0,9450 ; A coûte 1,00 et C 1,24.

**A** : Les deux coûts diffèrent : on livre le plus faible.\
**B** : Une autre obligation coûte moins.\
**C** : Son prix est aussi plus élevé : son coût est de 1,24.
:::

::: exam-answer
**Question 2, réponse A** *(M20)*. Elle paie un fixe devenu supérieur au marché.

**B** : Elle n'est nulle qu'à la signature, aux conditions du marché.\
**C** : Ce serait le cas de celui qui reçoit le fixe.\
**D** : Le nominal n'est jamais échangé dans un swap de taux.
:::

::: summary
- Prix payé = prix affiché + **couru**. Réel/réel, 30/360, réel/360.
- Vendeur du futures : reçoit F × CF + couru, et livre la **CTD**, minimum de prix − F × CF.
- SOFR à 3 mois : 100 − taux, **25 dollars** par point de base.
- Couverture : **N = P D~P~ ÷ (V~F~ D~F~)**.
- Swap = obligation fixe − obligation variable ; la variable vaut le **nominal** après un paiement. Payeur du fixe : gagne si les taux montent.
- Swap de devises : on échange le **capital**.
:::
