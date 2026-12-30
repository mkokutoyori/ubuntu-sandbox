## Ce qui fait la valeur d'une option

L'action Merisier est à 24 euros. Quelqu'un propose pour 3,10 euros le droit de l'acheter à 22 euros pendant un an. Si l'on s'en servait tout de suite, on ne gagnerait que 2 euros. Pourquoi payer 1,10 euro de plus ?

Parce qu'il reste un an, et que l'action peut encore monter. Ce supplément paie une possibilité. Avant de calculer le prix exact d'une option, au chapitre suivant, cherchons ce qui le fait augmenter ou diminuer. La moitié des questions d'examen portent là-dessus.

### Les deux morceaux du prix

Le premier morceau est ce que l'option rapporterait si l'on s'en servait **maintenant** : 24 − 22 = 2 euros. C'est la **valeur d'exercice** (*exercise value*, ou *intrinsic value*).

Le second est tout le reste : 3,10 − 2 = **1,10 euro**. C'est la **valeur temps** (*time value*). Elle diminue à mesure que l'échéance approche, puis disparaît le dernier jour. On parle d'**érosion** de la valeur temps (*time value decay*).

$$ \text{prix de l'option} = \text{valeur d'exercice} + \text{valeur temps} $$

La valeur d'exercice est nulle quand l'option ne sert à rien pour l'instant. Trois expressions décrivent cette situation.

Prenons un *call* de prix d'exercice 50, qui donne le droit d'acheter à 50.

- L'action vaut 56. Exercer permet de payer 50 une chose qui en vaut 56. L'option est **dans la monnaie** (*in the money*).
- L'action vaut 50. Exercer ne fait ni gagner ni perdre. L'option est **à la monnaie** (*at the money*).
- L'action vaut 44. Personne n'exercerait un droit d'acheter à 50. L'option est **hors de la monnaie** (*out of the money*).

Pour un *put*, qui donne le droit de vendre, tout s'inverse : il est dans la monnaie quand l'action vaut **moins** que le prix d'exercice. Dans tous les cas, ces mots ne tiennent pas compte de la prime payée. Une option dans la monnaie peut donc laisser une perte.

La valeur temps est la plus grande **à la monnaie**. C'est là que l'on sait le moins si l'option servira.

### Ce qui change le prix

Examinons les éléments un par un, en laissant les autres fixes. Pour chacun, essayez de deviner avant de lire.

**Le cours de l'action, S.** S'il monte, le droit d'acheter à 22 devient plus précieux : le *call* monte, le *put* baisse.

**Le prix d'exercice, X.** Le droit d'acheter à 20 vaut plus que le droit d'acheter à 22. Le *call* baisse donc quand X augmente. Pour le *put*, le droit de vendre, c'est l'inverse.

**Le temps qui reste.** Plus il y en a, plus il peut se passer de choses : les deux montent. Il y a une exception, que nous verrons dans un instant.

**Le taux d'intérêt.** Le propriétaire d'un *call* paiera X plus tard. Si les taux sont élevés, cette somme future pèse moins aujourd'hui : le *call* monte. Le propriétaire d'un *put* recevra X plus tard, ce qui vaut moins : le *put* baisse.

**Les dividendes.** Le jour où l'action en verse un, son cours baisse (chapitre 49). C'est mauvais pour le *call*, bon pour le *put*. S'il s'agit d'une matière première, les frais de stockage jouent dans l'autre sens.

**La volatilité**, c'est-à-dire l'ampleur des variations du cours. C'est la plus étonnante. Faisons une expérience.

Une action vaut 24. Vous avez un *call* et un *put*, tous deux au prix d'exercice de 24. Imaginons deux mondes. Dans les deux, la hausse et la baisse sont aussi probables.

| | Cours final possible | Le *call* rapporte | Le *put* rapporte | Moyenne de chacun |
|---|:---:|:---:|:---:|:---:|
| **Monde calme** | 23 ou 25 | 0 ou 1 | 1 ou 0 | 0,50 |
| **Monde agité** | 14 ou 34 | 0 ou 10 | 10 ou 0 | 5,00 |

Le cours moyen est de 24 dans les deux mondes. Celui qui possède l'action n'est pas mieux loti dans le second. Mais l'option y rapporte dix fois plus. Pourquoi ? Parce que son propriétaire ne subit pas les mauvais résultats : il s'arrête à zéro. Il ne garde que les bons, et ceux-ci deviennent plus grands.

::: remember
Une hausse de la volatilité augmente le prix du *call* **et** celui du *put*.
:::

| Si … augmente | *Call* | *Put* |
|--------------|:---:|:---:|
| cours de l'action | monte | baisse |
| prix d'exercice | baisse | monte |
| temps restant | monte | monte (presque toujours) |
| taux sans risque | monte | baisse |
| volatilité | monte | monte |
| dividendes | baisse | monte |

Voici l'exception. Vous possédez un *put* européen à 25 sur une action qui vaut 1 euro. Vous gagnerez presque 24 euros, mais seulement à l'échéance, puisqu'une option européenne ne s'exerce que le dernier jour. Plus il reste de temps, plus vous attendez cet argent. Ici, le temps vous coûte.

### Entre quelles limites se trouve le prix ?

Même sans savoir calculer le prix exact, on peut affirmer deux choses.

**Un *call* ne vaut jamais plus que l'action.** Qui paierait 30 euros le droit d'acheter une chose à 24 ?

**Un *call* européen vaut au moins S − X ÷ (1 + r)^T^** (ou zéro si ce nombre est négatif). C'est la valeur de l'action moins la valeur actuelle de ce que l'on paiera pour elle.

Avec S = 24, X = 22, un an et 3 %, le minimum est de 24 − 21,36 = **2,64**. Supposons que quelqu'un vende ce *call* à 2 euros. Montrons que l'on gagne à coup sûr.

*Aujourd'hui.* Vous empruntez une action et vous la vendez : +24. Vous achetez le *call* : −2. Vous placez les 22 restants à 3 %.

*Dans un an.* Votre placement vaut 22,66. Vous devez rendre l'action.

- Si elle vaut 30, vous vous servez du *call* pour l'acheter 22. Il vous reste 0,66.
- Si elle vaut 15, vous oubliez le *call* et l'achetez 15. Il vous reste 7,66.

Vous gagnez dans tous les cas, sans avoir rien mis. Un tel prix ne peut donc pas durer.

Pour le *put* européen, le même raisonnement donne un minimum de X ÷ (1 + r)^T^ − S, et un maximum de X ÷ (1 + r)^T^, puisqu'au mieux il rapportera X à la fin.

### Exercer plus tôt ?

Une option américaine peut être utilisée à tout moment. Elle vaut donc au moins autant que l'européenne. Vaut-elle davantage ?

Pour un *call* sur une action **sans dividende**, non. Reprenons le *call* à 3,10. Si vous l'exercez, vous gagnez 2. Si vous le revendez, vous gagnez 3,10. Personne n'a donc intérêt à l'exercer avant la fin.

Pour un *put*, cela peut avoir un sens : dans notre exemple de l'action à 1 euro, mieux vaut encaisser 24 euros tout de suite. Pour un *call* juste avant un gros dividende, aussi : on exerce pour toucher le dividende.

### Peut-on copier une option ?

Au chapitre 73, nous avons copié un contrat à terme : acheter l'action à crédit et attendre. On le fait une fois, et l'on n'y touche plus.

Copier un *call* est plus difficile. On achète seulement une **fraction** de l'action à crédit. Si l'action monte, l'option servira plus probablement, et il faut en acheter davantage. Si elle baisse, il faut en revendre. Il faut donc ajuster sans cesse. La copie d'un engagement est **statique**, celle d'une option est **dynamique**.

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
**Question 1, réponse B** *(D6)*. Exercer tout de suite rapporterait 52 − 50 = 2. Le reste du prix est la valeur temps : 4,30 − 2.

**A** : On a ajouté les deux au lieu de soustraire.\
**C** : C'est la valeur d'exercice.
:::

::: exam-answer
**Question 2, réponse C** *(D6)*. L'acheteur profite des grands mouvements favorables sans subir les autres.

**A** : L'incertitude donne au contraire de la valeur à un droit.\
**B** : C'est l'effet d'une hausse du cours.
:::

::: exam-answer
**Question 3, réponse A** *(D6)*. Le put vaut au moins la valeur actuelle du prix d'exercice, moins celle de l'action : 100 ÷ 1,05 − 90.

**B** : On a oublié d'actualiser le prix d'exercice.\
**C** : L'option est dans la monnaie, même après actualisation.
:::

Nous savons ce qui fait monter ou baisser une option. Il est temps de trouver son prix.

::: summary
- Prix = valeur d'exercice + valeur temps. La valeur temps est maximale à la monnaie et nulle à l'échéance.
- *Call* : monte avec le cours, le temps, le taux, la volatilité. *Put* : monte avec le prix d'exercice, la volatilité, les dividendes, et presque toujours le temps.
- La volatilité augmente les **deux**.
- *Call* européen : entre max(0, S − X ÷ (1 + r)^T^) et S. *Put* européen : entre max(0, X ÷ (1 + r)^T^ − S) et X ÷ (1 + r)^T^.
- Américaine ≥ européenne. Sans dividende, on n'exerce pas un *call* avant la fin.
- Copie d'un *forward* : statique. D'une option : dynamique.
:::
