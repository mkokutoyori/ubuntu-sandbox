## Le prix de la liberté

Un forward ne coûte rien à la signature. Une option, si : elle vous laisse le choix. Combien vaut un choix ? Avant de calculer, comprenons de **quoi** cela dépend.

### Deux étages de valeur

$$ \text{prix de l'option} = \text{valeur d'exercice} + \text{valeur temps} $$

- **Valeur d'exercice** (*exercise value*, *intrinsic value*) : ce qu'elle rapporterait **tout de suite**. Call : max(0, S − X). Put : max(0, X − S).
- **Valeur temps** (*time value*) : le reste. Le prix de l'espoir. Elle fond jusqu'à zéro à l'échéance (*time value decay*).

Pour une option européenne, qu'on ne peut exercer qu'à la fin, on **actualise** X : max(0, S − X ÷ (1 + r)^T^).

Merisier vaut 24. Un call à 22 coûte 3,10 : valeur d'exercice de 2, valeur temps de **1,10**.

**La monnaie** (*moneyness*) :

| | Call | Put |
|---|:---:|:---:|
| **Dans la monnaie** (*in the money*) | S > X | S < X |
| **À la monnaie** (*at the money*) | S = X | S = X |
| **Hors de la monnaie** (*out of the money*) | S < X | S > X |

La valeur temps est la plus forte **à la monnaie** : c'est là que le doute est le plus grand.

### Six curseurs

| Si… augmente | Call | Put | Pourquoi ? |
|--------------|:---:|:---:|------------|
| le cours S | + | − | |
| le prix d'exercice X | − | + | |
| la **durée** T | + | + (presque toujours) | plus de temps pour une surprise |
| le taux r | + | − | on paie X plus tard, donc moins cher |
| la **volatilité** σ | **+** | **+** | plus de surprises, et l'on ne garde que les bonnes |
| les dividendes, avantages | − | + | l'action baisse au détachement |

Les coûts de détention jouent dans l'autre sens : + pour le call, − pour le put.

::: remember
La **volatilité** est l'amie de tous les acheteurs d'options. C'est le seul endroit de la finance où l'incertitude **vaut** de l'argent. Le propriétaire d'un parapluie se moque de savoir s'il pleuvra beaucoup ou peu ; il aime seulement que le temps soit incertain.
:::

Une expérience suffit à s'en convaincre. L'action vaut 24, votre call a un prix d'exercice de 24. Comparons deux mondes, où la hausse et la baisse sont aussi probables l'une que l'autre :

| | Cours final | Call | Put | Gain moyen de chacun |
|---|:---:|:---:|:---:|:---:|
| **Monde calme** | 23 ou 25 | 0 ou 1 | 1 ou 0 | 0,50 |
| **Monde agité** | 14 ou 34 | 0 ou 10 | 10 ou 0 | 5,00 |

Le cours moyen est de 24 dans les deux mondes : l'actionnaire, en moyenne, n'y gagne rien. L'option, elle, rapporte dix fois plus dans le second. La raison tient en un mot : `max(0, …)`. La fonction coupe les mauvais résultats à zéro et laisse courir les bons. Plus on écarte les résultats, plus ce qui reste est gros.

Une exception classique : un put **européen** très dans la monnaie peut perdre de la valeur avec le temps. Il faut attendre pour toucher X, et cette attente coûte.

### Les bornes

Sans aucun modèle, l'arbitrage dit déjà :

| | Minimum | Maximum |
|---|---|---|
| **Call européen** | max(0, S − X ÷ (1 + r)^T^) | S |
| **Put européen** | max(0, X ÷ (1 + r)^T^ − S) | X ÷ (1 + r)^T^ |

Personne ne paie un droit d'acheter plus cher que la chose elle-même.

Exemple : S = 24, X = 22, un an, 3 %. Minimum du call : 24 − 21,36 = **2,64**. S'il se vend 2, on l'achète, on vend l'action à découvert, on place les 22 qui restent. Au pire, on gagne quand même.

Déroulons l'opération, car l'examen en demande la logique. Aujourd'hui : on vend l'action à découvert (+24), on achète le call (−2), on place les 22 à 3 %. Dans un an, on possède 22,66, et il faut rendre l'action.

- Si elle vaut **plus** de 22, on exerce le call : on l'achète 22, on la rend, il reste 0,66.
- Si elle vaut **moins**, disons 15, on laisse le call et on l'achète en bourse : il reste 7,66.

Aucun cas perdant, aucune mise : un prix de 2 est donc impossible.

**L'américaine** vaut toujours **au moins** autant que l'européenne : elle offre plus de liberté. Pour un call sur une action **sans dividende**, la différence est nulle : exercer avant l'heure, c'est jeter la valeur temps. Mieux vaut la revendre. Pour un put, ou un call avant un gros dividende, exercer tôt peut avoir du sens.

### Engagement ou droit : la réplication diffère

Pour copier un **forward**, on achète **une** action à crédit, puis on attend. C'est **statique**.

Pour copier un **call**, on achète une **fraction** d'action à crédit. Cette fraction dépend de la probabilité d'exercice, et change avec le cours. Il faut l'ajuster **sans arrêt**. C'est **dynamique**. Un appel de fonction, contre une boucle.

### À l'examen

::: exam-question
**Question 1.** Une action vaut 52. Un call de prix d'exercice 50 coûte 4,30. Quelle est sa valeur temps ?

**A.** 6,30\
**B.** 2,30\
**C.** 2,00
:::

::: exam-question
**Question 2.** La volatilité d'une action augmente, tout le reste étant constant. Que deviennent les prix du call et du put ?

**A.** Ils diminuent tous les deux.\
**B.** Le call augmente, le put diminue.\
**C.** Ils augmentent tous les deux.
:::

::: exam-question
**Question 3.** Quel est le prix minimal d'un put européen de prix d'exercice 100, à un an, sur une action à 90 sans dividende, au taux de 5 % ?

**A.** 5,24\
**B.** 10,00\
**C.** 0,00
:::

::: exam-answer
**Question 1, réponse B** *(D6)*. 4,30 − (52 − 50).

**A** : On a ajouté les deux au lieu de soustraire.\
**C** : C'est la valeur d'exercice.
:::

::: exam-answer
**Question 2, réponse C** *(D6)*. L'acheteur profite des grands mouvements favorables sans subir les autres.

**A** : L'incertitude donne au contraire de la valeur à un droit.\
**B** : C'est l'effet d'une hausse du cours.
:::

::: exam-answer
**Question 3, réponse A** *(D6)*. 100 ÷ 1,05 − 90.

**B** : On a oublié d'actualiser le prix d'exercice.\
**C** : L'option est dans la monnaie, même après actualisation.
:::

::: summary
- Prix = valeur d'exercice + valeur temps. La valeur temps fond, et culmine à la monnaie.
- Call : monte avec S, T, r, σ. Put : monte avec X, σ, (T), les dividendes.
- Volatilité : bonne pour **les deux**.
- Bornes : call ≥ S − PV(X), put ≥ PV(X) − S.
- Américaine ≥ européenne. Pas de dividende : on n'exerce pas un call tôt.
- Forward : réplication statique. Option : dynamique.
:::
