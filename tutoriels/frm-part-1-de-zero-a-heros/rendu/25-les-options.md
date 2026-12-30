## Les options : le droit de changer d'avis

Vous visitez un appartement. Le vendeur vous propose, contre 1 000 euros, de vous le réserver trois mois à 200 000 euros. Vous achetez le **droit** d'acheter. S'il en vaut 230 000 dans trois mois, vous êtes ravi. S'il en vaut 170 000, vous le laissez, et vous n'avez perdu que 1 000 euros. Félicitations : vous venez d'acheter un ***call***.

### Le vocabulaire

| Terme | Anglais | Sens |
|-------|---------|------|
| option d'achat | ***call*** | droit d'**acheter** |
| option de vente | ***put*** | droit de **vendre** |
| prix d'exercice | *strike*, K | le prix convenu |
| prime | *premium* | ce que coûte l'option |
| **européenne** | *European* | exercice à l'échéance **seulement** |
| **américaine** | *American* | exercice **à tout moment** |

La géographie n'a rien à voir là-dedans : on négocie des options américaines à Paris.

À l'échéance, les gains sont :

$$ \text{call} = \max(S_T - K,\ 0) \qquad \text{put} = \max(K - S_T,\ 0) $$

<figure><img src="figures/gains-options.svg" alt="Gain net d'un call et d'un put achetés"/><figcaption>Prix d'exercice de 100, prime de 5 : perte limitée, gain ouvert</figcaption></figure>

Le **vendeur** (*writer*) a l'image inverse : un gain limité à la prime, et une perte possible très grande. C'est pour cela que lui seul doit déposer une marge.

- **Dans la monnaie** (*in the money*, ITM) : l'exercer maintenant rapporterait.
- **À la monnaie** (*at the money*, ATM) : S ≈ K.
- **En dehors** (*out of the money*, OTM) : l'exercer coûterait.

La prime se décompose en **valeur intrinsèque** (ce que rapporterait l'exercice immédiat, au moins 0) et **valeur temps** (le reste, l'espoir).

### Six facteurs

Reprenons la réservation de l'appartement, à 200 000 euros pendant trois mois, et changeons une seule chose à la fois.

- L'appartement prend de la valeur : votre droit de l'acheter à 200 000 vaut **plus**.
- Le prix réservé était de 220 000, et non de 200 000 : votre droit vaut **moins**.
- Le quartier est imprévisible, les prix y bougent beaucoup : il vaut **plus**. Une forte hausse vous enrichit, une forte baisse ne vous coûte rien de plus.
- La réservation dure six mois au lieu de trois : **plus** de temps pour une bonne surprise.
- Les taux montent : vous paierez les 200 000 euros plus tard, et entre-temps cet argent vous rapporte davantage. Votre droit vaut **plus**.
- L'appartement verse un loyer… au propriétaire, pas à vous. C'est le rôle du **dividende** : il profite à celui qui a l'action, et fait baisser son prix. Votre droit vaut **moins**.

Pour un *put*, le droit de vendre, le prix, le prix d'exercice, les taux et le dividende jouent dans l'autre sens.

Que se passe-t-il si **un seul** facteur augmente ?

| Facteur en hausse | *Call* européen | *Put* européen | *Call* américain | *Put* américain |
|---|:---:|:---:|:---:|:---:|
| prix S | + | − | + | − |
| prix d'exercice K | − | + | − | + |
| **volatilité** σ | **+** | **+** | **+** | **+** |
| durée T | ? | ? | + | + |
| taux sans risque r | + | − | + | − |
| dividendes | − | + | − | + |

::: question
Pourquoi la volatilité plaît-elle à tout le monde ?
:::

Parce que l'acheteur d'une option profite des bonnes surprises et ignore les mauvaises. Plus il y a de surprises, mieux c'est.

Et les points d'interrogation ? Une option **américaine** plus longue donne tous les droits de la plus courte, et davantage : elle vaut au moins autant. Pour une **européenne**, un gros dividende versé entre les deux échéances peut tout changer.

### Des bornes que l'on ne franchit pas

Un *call* peut-il coûter plus cher que l'action ? Non : autant acheter l'action. Peut-il être gratuit quand l'action vaut 52 et le prix d'exercice 50 ? Non plus : tout le monde se jetterait dessus. Entre ces deux évidences, on trouve des limites précises, sans aucun modèle (ici, sans dividende) :

| | Minimum | Maximum |
|---|---|---|
| *call* européen ou américain | max(S − K e^−rT^, 0) | S |
| *put* européen | max(K e^−rT^ − S, 0) | K e^−rT^ |
| *put* américain | max(K − S, 0) | K |

*Call* : S = 52, K = 50, r = 5 %, six mois. Minimum : 52 − 50 e^−0,025^ = **3,23**. S'il cote 2,80, on l'achète, on vend l'action, et l'on place le reste. Gain assuré.

### La parité *call-put*

La relation la plus utile du chapitre. Comparons deux paniers :

- un *call* européen, et K e^−rT^ en espèces ;
- un *put* européen de mêmes caractéristiques, et l'action.

À l'échéance, les deux valent exactement max(S~T~, K). Ils ont donc le même prix aujourd'hui :

$$ c + K\,e^{-rT} = p + S $$

S = 98, K = 95, taux de 4 %, six mois, *call* à 6,20. Le *put* vaut 6,20 + 95 e^−0,02^ − 98 = **1,32**.

Avec des dividendes de valeur présente *D*, remplacez S par S − D. Avec un rendement continu *q*, par S e^−qT^.

::: remember
**c + K e^−rT^ = p + S.** Européennes, même K, même T. Vous pouvez y retrouver n'importe quel morceau : un *call*, c'est une action, un *put* et un emprunt.
:::

Pour les **américaines**, on n'a qu'un encadrement : S − K ≤ C − P ≤ S − K e^−rT^.

### Exercer trop tôt ?

- ***Call* américain sans dividende** : **jamais** avant l'échéance. Exercer, c'est payer K plus tôt et jeter la valeur temps. Mieux vaut le vendre. Il vaut donc autant que l'européen.
- ***Call* américain avec dividende** : parfois, **juste avant** le détachement d'un gros dividende.
- ***Put* américain** : parfois, même sans dividende. Si l'action ne vaut presque plus rien, autant encaisser K tout de suite et le placer.

### Dans les bourses

Une option sur action porte en général sur **100** actions. Lors d'une division d'actions de *n* pour 1 (*stock split*), le prix d'exercice est divisé par *n*, et le nombre d'actions multiplié par *n*. En revanche, un dividende ordinaire en espèces ne change **rien** au contrat. Les options sur indice se règlent en espèces. Les **warrants** et les **options des salariés** sont émis par l'entreprise elle-même : leur exercice crée de **nouvelles** actions, et dilue les anciennes.

### Exploiter une parité cassée

Même exemple : S = 98, K = 95, 4 %, six mois, *call* à 6,20. Le *put* devrait valoir 1,32. Il cote **2,00**. Trop cher. Comparons les deux paniers :

- *call* + espèces : 6,20 + 93,12 = 99,32 ;
- *put* + action : 2,00 + 98 = 100,00.

Le second panier est trop cher : on le **vend**, et l'on achète le premier.

| | Aujourd'hui | Si S~T~ > 95 | Si S~T~ < 95 |
|---|---:|:---:|:---:|
| vendre le *put* | +2,00 | 0 | −(95 − S~T~) |
| vendre l'action | +98,00 | −S~T~ | −S~T~ |
| acheter le *call* | −6,20 | S~T~ − 95 | 0 |
| placer | −93,12 | +95 | +95 |
| **Total** | **+0,68** | **0** | **0** |

De l'argent aujourd'hui, et rien à payer demain, quoi qu'il arrive. Le tableau est long, mais la question ne demande en général que la première colonne.

### Ce que doit déposer un vendeur

L'acheteur paie sa prime et dort. Le vendeur, lui, dépose une marge. Pour une option sur action vendue **à nu** (*naked*), la règle classique retient le plus **grand** de deux montants :

1. la prime + 20 % du cours de l'action − ce qui manque à l'option pour être à la monnaie ;
2. la prime + 10 % du cours (pour un *put*, 10 % du prix d'exercice).

*Call* vendu à 2,50, action à 57, prix d'exercice de 60. Premier calcul : 2,50 + 11,40 − 3 = 10,90. Second : 2,50 + 5,70 = 8,20. Marge pour un contrat de 100 : **1 090 dollars**, dont 250 viennent de la prime encaissée.

Et si le vendeur **possède** l'action ? Le *call* est **couvert** (*covered*) : il a déjà de quoi livrer, et on ne lui demande presque rien.

### Exercer un *put* : la preuve par l'absurde

L'action d'une entreprise en faillite vaut 0,50. Vous avez un *put* américain, K = 40, un an, taux de 5 %. En l'exerçant, vous encaissez **39,50** tout de suite, et 41,53 dans un an avec les intérêts. En attendant, vous aurez au mieux… **40**. Exercez, et allez dîner.

Un *call* n'offre jamais ce plaisir : une action n'a pas de plafond, il reste toujours quelque chose à espérer.

### Les cousines émises par l'entreprise

Une **obligation convertible** (*convertible bond*) est une dette que son porteur peut échanger contre des actions **nouvelles**. Pensez : obligation + *call*. Comme l'investisseur reçoit une option, il accepte un coupon plus faible.

Avec un ratio de conversion de 20 et une action à 58, convertir donne 20 × 58 = **1 160**. Si l'obligation se vend 1 100, quelqu'un va convertir. L'émetteur garde souvent le droit de la rembourser, justement pour pousser à cette décision.

Les bourses, elles, plafonnent le nombre de contrats qu'une même personne peut détenir du même côté du marché (*position limit*) ou exercer en quelques jours (*exercise limit*) : personne ne doit pouvoir manipuler l'action à lui seul.

### À l'examen

::: exam-question
**Question 1.** Une action sans dividende vaut 40. Un *put* européen à un an, de prix d'exercice 42, coûte 4,10. Le taux continu est de 5 %. Quel est le prix du *call* de mêmes caractéristiques ?

**A.** 4,10\
**B.** 4,05\
**C.** 2,10\
**D.** 4,15
:::

::: exam-question
**Question 2.** Une action ne verse pas de dividende. Quand est-il optimal d'exercer un *call* américain avant l'échéance ?

**A.** Quand la volatilité augmente fortement.\
**B.** Quand il est très largement dans la monnaie.\
**C.** Jamais.\
**D.** Quand on prévoit une baisse prochaine de l'action.
:::

::: exam-question
**Question 3.** Un investisseur vend à nu un *call* à 3,00. L'action vaut 90, le prix d'exercice est de 95. Selon la règle « prime + 20 % du cours − écart hors de la monnaie, au moins prime + 10 % du cours », quelle est la marge par action ?

**A.** 12,00\
**B.** 16,00\
**C.** 21,00\
**D.** 13,00
:::

::: exam-question
**Question 4.** Quelle est la borne inférieure d'un *put* européen à six mois sur une action sans dividende à 37, avec un prix d'exercice de 42 et un taux continu de 6 % ?

**A.** 3,76\
**B.** 0,00\
**C.** 5,00\
**D.** 6,09
:::

::: exam-answer
**Question 1, réponse D** *(M13)*. La parité donne c = p + S − K e^−rT^, soit 4,10 + 40 − 42 e^−0,05^.

**A** : Le *call* et le *put* n'ont le même prix que si S = K e^−rT^.\
**B** : Les signes de l'action et du prix d'exercice sont inversés.\
**C** : Ce calcul oublie d'actualiser le prix d'exercice.
:::

::: exam-answer
**Question 2, réponse C** *(M13)*. Le vendre rapporte au moins S − K e^−rT^, plus que S − K.

**A** : Cela augmente la valeur de l'option vivante.\
**B** : Même dans ce cas, l'option vaut plus que son exercice immédiat.\
**D** : On vend alors l'option, ce qui rapporte davantage.
:::

::: exam-answer
**Question 3, réponse B** *(M12)*. Premier calcul : 3 + 18 − 5 = 16. Second : 3 + 9 = 12. On retient le plus grand des deux.

**A** : C'est le minimum ; on garde le plus grand des deux montants.\
**C** : Ce calcul oublie que l'option est hors de la monnaie de 5.\
**D** : Ce calcul oublie la prime.
:::

::: exam-answer
**Question 4, réponse A** *(M13)*. On compare le prix d'exercice actualisé au cours : 42 e^−0,03^ − 37.

**B** : L'option est dans la monnaie : sa borne est positive.\
**C** : C'est la borne d'un *put* américain, que l'on peut exercer tout de suite.\
**D** : C'est le prix d'exercice que l'on actualise, pas l'action.
:::

::: summary
- *Call* : max(S − K, 0). *Put* : max(K − S, 0). Seul le **vendeur** est obligé.
- La **volatilité** augmente toutes les options.
- Bornes : c ≥ S − K e^−rT^ ; p ≥ K e^−rT^ − S.
- **Parité : c + K e^−rT^ = p + S** (européennes).
- *Call* américain sans dividende : ne jamais l'exercer avant l'échéance. *Put* américain : parfois.
:::
