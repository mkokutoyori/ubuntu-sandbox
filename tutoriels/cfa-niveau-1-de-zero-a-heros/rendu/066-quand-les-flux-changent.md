## Quand les flux bougent aussi

La duration modifiée suppose que les flux sont **gravés**. Mais une obligation *callable* peut disparaître du jour au lendemain, si les taux baissent. Ses flux dépendent des taux ! Il faut donc un autre instrument.

### La duration effective

On ne fait plus bouger le rendement **de l'obligation**, mais la **courbe de référence**, et l'on recalcule le prix avec un **modèle** qui tient compte des options :

$$ EffDur = \frac{PV_- - PV_+}{2 \times \Delta \text{courbe} \times PV_0} $$

$$ EffCon = \frac{PV_- + PV_+ - 2PV_0}{(\Delta \text{courbe})^2 \times PV_0} $$

La forme ne change pas. Ce qui change : le Δ porte sur la **courbe**, et PV~+~, PV~−~ viennent d'un modèle.

::: question
Pourquoi le rendement de l'obligation ne suffit-il plus ?
:::

Parce qu'elle n'en a pas **un** bien défini : selon la date de rachat, tout change. Pour une obligation à options, le YTM est une fiction.

### Deux animaux étranges

<figure><img src="figures/callable-putable.svg" alt="Prix d'obligations callable, putable et simple"/><figcaption>La callable plafonne quand les taux baissent ; la putable a un plancher quand ils montent</figcaption></figure>

**La *callable*.** Les taux baissent, une obligation simple s'envole. La *callable*, non : personne ne paie 115 un titre qui sera racheté 102. Son prix **plafonne**. Sa duration effective se **réduit**, et sa convexité devient **négative** : elle gagne peu à la baisse, perd beaucoup à la hausse. Le pire des deux mondes ; c'est pour cela qu'elle rapporte plus.

**La *putable*.** Les taux montent, le porteur la rend à 100. Son prix a un **plancher**. Sa duration se réduit aussi, et sa convexité reste **positive**.

::: remember
Une option **réduit** toujours la duration effective, par rapport à la même obligation sans option. *Callable* : quand les taux sont **bas**. *Putable* : quand ils sont **hauts**.
:::

Exemple. Une *callable* vaut 101,06. La courbe monte de 25 pb : 99,05. Elle baisse de 25 pb : 102,89.

- EffDur = (102,89 − 99,05) ÷ (2 × 0,0025 × 101,06) = **7,60**
- EffCon = (102,89 + 99,05 − 202,12) ÷ (0,0025² × 101,06) = **−285**

Si la courbe monte de 1 % : −7,60 + ½ × (−285) × 0,01² × 100 = **−9,02 %**. Ici, la convexité **aggrave** la perte.

Et si elle baisse de 1 % ? +7,60 + ½ × (−285) × 0,01² × 100 = **+6,17 %**. Mettez les deux résultats côte à côte : pour un même mouvement, on perd 9,02 et l'on gagne seulement 6,17. Une obligation simple ferait l'inverse. Voilà ce que veut dire « convexité négative », sans formule : les surprises vous coûtent plus qu'elles ne vous rapportent.

### Et si la courbe se tord ?

Une courbe peut monter d'un bloc (**parallèle**), se **redresser** (*steepen*), s'**aplatir** (*flatten*) ou se **bomber** (*butterfly*).

La **duration par taux clé** (*key rate duration*, *partial duration*) mesure la sensibilité à **un seul point** de la courbe, les autres restant fixes. Leur somme donne la duration effective. Un profil, au lieu d'une moyenne.

Si vous avez déjà calculé un gradient, vous êtes chez vous. La duration effective est la dérivée du prix quand **toutes** les variables avancent ensemble ; les durations par taux clé sont les dérivées **partielles**, une par échéance. Pour estimer l'effet d'une déformation, on multiplie chaque duration par la variation de **son** taux, on change le signe, et l'on additionne.

| Portefeuille | 2 ans | 5 ans | 10 ans | 30 ans | Total |
|--------------|:---:|:---:|:---:|:---:|:---:|
| **Concentré** (*bullet*) | 0 | 0,5 | 6,0 | 0 | 6,5 |
| **Haltères** (*barbell*) | 1,2 | 0 | 0 | 5,3 | 6,5 |

Même duration. Si le taux à 30 ans monte seul de 0,5 % : le premier ne perd rien ; le second perd 5,3 × 0,5 = **2,65 %**. La moyenne cachait tout.

Un cas plus réaliste : la courbe se **redresse**. Le taux à 2 ans baisse de 0,3 %, celui à 10 ans monte de 0,1 %, celui à 30 ans de 0,4 %.

- Concentré : −6,0 × 0,1 = **−0,60 %**.
- Haltères : −1,2 × (−0,3) − 5,3 × 0,4 = 0,36 − 2,12 = **−1,76 %**.

Le petit gain sur le court terme ne compense pas la perte sur le long.

### Ce que disent les données

Tout ce qui précède est de la duration **analytique** (*analytical*) : une formule. La duration **empirique** (*empirical*) se mesure sur le passé, par régression du rendement de l'obligation sur la variation des taux d'État.

Pour une obligation d'État, les deux se valent. Pour du *high yield*, non. Quand l'économie panique, les taux d'État **baissent** (tout le monde s'y réfugie), et les marges de crédit **montent**. Les deux effets se combattent, et la duration empirique est bien plus **petite** que l'analytique.

La leçon dépasse la finance : un modèle dérivé d'une seule cause se trompe quand deux causes sont corrélées.

### À l'examen

::: exam-question
**Question 1.** Quelle mesure convient le mieux au risque de taux d'une obligation *callable* ?

**A.** La duration de Macaulay\
**B.** La duration effective\
**C.** La duration modifiée
:::

::: exam-question
**Question 2.** Les taux baissent fortement. Quelle convexité une obligation *callable* présente-t-elle alors ?

**A.** Négative\
**B.** Positive et plus forte que celle d'une obligation simple\
**C.** Nulle, comme une obligation à taux variable
:::

::: exam-question
**Question 3.** Un portefeuille a des durations par taux clé de 0,8 à 2 ans, 1,5 à 5 ans et 4,0 à 10 ans. Le taux à 2 ans monte de 0,50 %, celui à 10 ans baisse de 0,20 %. Quelle est la variation approximative ?

**A.** −1,20 %\
**B.** −1,89 %\
**C.** +0,40 %
:::

::: exam-question
**Question 4.** Pourquoi la duration empirique d'une obligation *high yield* est-elle souvent plus faible que sa duration analytique ?

**A.** Les marges de crédit montent souvent quand les taux d'État baissent.\
**B.** La duration analytique tient compte du risque de crédit.\
**C.** Les obligations *high yield* n'ont pas de coupon.
:::

::: exam-answer
**Question 1, réponse B** *(O9)*. Ses flux dépendent des taux, il faut déplacer la courbe et réévaluer.

**A** : Elle aussi suppose des dates de paiement connues.\
**C** : Elle suppose des flux fixes.
:::

::: exam-answer
**Question 2, réponse A** *(O9)*. Son prix bute sur le prix de rachat.

**B** : Elle ne profite justement pas de la hausse des prix.\
**C** : Le plafonnement crée une vraie courbure vers le bas.
:::

::: exam-answer
**Question 3, réponse C** *(O9)*. −0,8 × 0,50 + 4,0 × 0,20.

**A** : Une baisse du taux à 10 ans fait gagner, elle ne fait pas perdre.\
**B** : On a appliqué la somme des deux chocs, 0,30 %, à la duration totale de 6,3.
:::

::: exam-answer
**Question 4, réponse A** *(O9)*. Les deux effets se compensent en partie.

**B** : Elle ne considère que l'effet des taux.\
**C** : Elles en ont, en général élevés.
:::

::: summary
- Options cachées → **duration effective**, avec un choc sur la **courbe de référence**.
- *Callable* : plafond, convexité **négative** à taux bas. *Putable* : plancher, convexité positive.
- L'option réduit la duration effective.
- **Taux clés** : sensibilité à chaque point ; leur somme = duration effective.
- **Empirique** < analytique pour une obligation risquée, car taux et marges bougent en sens contraires.
:::
