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

Sans aucun modèle, seulement par arbitrage (sans dividende) :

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

### À l'examen

::: exam-question
**Question 1.** Une action sans dividende vaut 40. Un *put* européen à un an, de prix d'exercice 42, coûte 4,10. Le taux continu est de 5 %. Quel est le prix du *call* de mêmes caractéristiques ?

**A.** 2,10\
**B.** 4,10\
**C.** 4,15\
**D.** 4,05
:::

::: exam-question
**Question 2.** Une action ne verse pas de dividende. Quand est-il optimal d'exercer un *call* américain avant l'échéance ?

**A.** Quand la volatilité augmente fortement.\
**B.** Jamais.\
**C.** Quand on prévoit une baisse prochaine de l'action.\
**D.** Quand il est très largement dans la monnaie.
:::

::: exam-answer
**Question 1, réponse C** *(M13)*. c = p + S − K e^−rT^ = 4,10 + 40 − 42 e^−0,05^.

**A** : Ce calcul oublie d'actualiser le prix d'exercice.\
**B** : Le *call* et le *put* n'ont le même prix que si S = K e^−rT^.\
**D** : Les signes de l'action et du prix d'exercice sont inversés.
:::

::: exam-answer
**Question 2, réponse B** *(M13)*. Le vendre rapporte au moins S − K e^−rT^, plus que S − K.

**A** : Cela augmente la valeur de l'option vivante.\
**C** : On vend alors l'option, ce qui rapporte davantage.\
**D** : Même dans ce cas, l'option vaut plus que son exercice immédiat.
:::

::: summary
- *Call* : max(S − K, 0). *Put* : max(K − S, 0). Seul le **vendeur** est obligé.
- La **volatilité** augmente toutes les options.
- Bornes : c ≥ S − K e^−rT^ ; p ≥ K e^−rT^ − S.
- **Parité : c + K e^−rT^ = p + S** (européennes).
- *Call* américain sans dividende : ne jamais l'exercer avant l'échéance. *Put* américain : parfois.
:::
