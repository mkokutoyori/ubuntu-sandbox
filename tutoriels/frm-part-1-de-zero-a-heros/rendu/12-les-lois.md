## Les lois de probabilité

Malik gagne en moyenne 10 000 euros par jour. Bravo. Mais gagne-t-il 10 000 **tous** les jours, ou perd-il 5 millions un jour sur cent ? La moyenne ne le dit pas. Il faut regarder **toute** la répartition des résultats.

### Variables aléatoires

Une **variable aléatoire** (*random variable*) est un nombre que le hasard choisit. Il y en a deux sortes.

**On peut compter les valeurs.** Trois prêts, et l'on note combien feront défaut : 0, 1, 2 ou 3. La variable est **discrète**. Il suffit d'écrire la probabilité de chaque valeur : 86 % pour 0, 13 % pour 1, et presque rien au-delà. Cette liste est la **fonction de masse** (*probability mass function*, *PMF*).

**On ne peut pas les compter.** Quelle est la probabilité qu'un rendement soit **exactement** de 2,3741… % ? Zéro : il y a une infinité de valeurs voisines. La variable est **continue**. On demande plutôt la probabilité d'être **entre** 2 % et 3 %. Sur un dessin, c'est la surface comprise sous une courbe, la **densité** (*probability density function*, *PDF*).

Dans les deux cas, deux questions reviennent, et l'une est le contraire de l'autre :

- « Quelle est la probabilité de gagner **au plus** 2 % ? » C'est la **fonction de répartition** (*cumulative distribution function*, *CDF*), P(X ≤ x). On donne un résultat, elle rend une probabilité.
- « Quel résultat n'est pas atteint cinq fois sur cent ? » C'est la **fonction quantile** (*quantile function*). On donne une probabilité, elle rend un résultat.

La valeur en risque, star de la partie 5, n'est rien d'autre qu'un quantile.

### Quatre moments

On résume une loi avec quatre nombres, les **moments** :

| Moment | Anglais | Question | Loi normale |
|--------|---------|----------|:-----------:|
| **espérance** μ | *mean* | où est le centre ? | μ |
| **variance** σ² | *variance* | est-ce dispersé ? | σ² |
| **asymétrie** | *skewness* | une queue plus longue d'un côté ? | 0 |
| **aplatissement** | *kurtosis* | des valeurs extrêmes fréquentes ? | 3 |

Pour une combinaison linéaire, deux règles que vous utiliserez jusqu'au dernier jour :

$$ E(a + bX) = a + b\,E(X) \qquad \text{Var}(a + bX) = b^2\,\text{Var}(X) $$

Ajouter une constante déplace, sans disperser. Multiplier par 2 multiplie la variance par **4**.

Les deux derniers moments demandent un exemple.

**L'asymétrie.** Une assureuse gagne 1 chaque année, pendant dix-neuf ans. La vingtième, un ouragan lui coûte 15. Les bonnes années se ressemblent toutes ; la mauvaise est très loin. La courbe des résultats a une longue **queue** du côté des pertes : l'asymétrie est **négative**. Un joueur de loterie vit l'inverse : une petite perte chaque semaine, un gros lot un jour. La sienne est **positive**.

**L'aplatissement.** Deux actions ont la même volatilité. La première bouge d'environ 1 % presque chaque jour. La seconde ne bouge presque jamais… puis fait un saut de 8 %. Même dispersion moyenne, mais la seconde a des extrêmes bien plus fréquents : ses **queues sont épaisses** (*fat tails*), et sa kurtosis est plus élevée.

La loi normale sert d'étalon, avec une kurtosis de 3. Au-dessus, on dit la loi **leptokurtique** (*leptokurtic*). L'**excès** de kurtosis (*excess kurtosis*) est la kurtosis moins 3. Les rendements financiers en ont presque toujours un.

::: warning
Lisez bien : *kurtosis of 5* et *excess kurtosis of 2* décrivent la **même** loi.
:::

### Les lois discrètes

**Bernoulli** : une seule expérience, succès (1) ou échec (0). Moyenne *p*, variance *p*(1 − *p*).

**Binomiale** (*binomial*) : le nombre de succès en *n* essais **indépendants**.

$$ P(X=k) = \binom{n}{k}\,p^k(1-p)^{n-k} \qquad E(X)=np \qquad \text{Var}(X)=np(1-p) $$

Dix prêts, chacun avec 5 % de risque de défaut. Quelle est la probabilité d'**exactement** un défaut ?

- Commençons par une seule histoire : le prêt n° 1 fait défaut, les neuf autres tiennent. Sa probabilité est de 0,05 × 0,95⁹.
- Mais le défaut pouvait tomber sur le n° 2, le n° 3… Il y a **dix** histoires semblables.
- Total : 10 × 0,05 × 0,95⁹ = **31,5 %**.

La parenthèse de la formule, « k parmi n », compte ces histoires. Pour un défaut parmi dix, il y en a 10 ; pour deux défauts, 10 × 9 ÷ 2 = 45.

Et **au moins** un défaut ? Le contraire est « aucun », qui vaut 0,95¹⁰. Il reste 1 − 0,95¹⁰ = **40,1 %**. D'**au moins** un défaut : 1 − 0,95¹⁰ = **40,1 %**.

::: remember
**« Au moins un »** se calcule toujours par le contraire : 1 − P(aucun).
:::

**Poisson** : cette fois, on ne sait pas combien il y a d'essais. Une agence subit en moyenne 3 incidents par an, voilà tout ce que l'on connaît. Ce rythme moyen se note λ, « lambda ». La loi convient aux événements rares : les pannes, les fraudes, les réclamations.

$$ P(X=k) = \frac{\lambda^k e^{-\lambda}}{k!} \qquad E(X)=\text{Var}(X)=\lambda $$

Le point d'exclamation est une **factorielle** : 2! = 2 × 1 = 2, 3! = 3 × 2 × 1 = 6, et 0! vaut 1. Pour notre agence :

- aucun incident : 3⁰ × e^−3^ ÷ 1 = **5,0 %** ;
- exactement deux : 3² × e^−3^ ÷ 2 = **22,4 %**. Et sur un trimestre, λ vaut 3 ÷ 4 = 0,75 : le rythme se met à l'échelle du temps.

### La loi normale

La vedette. Une cloche symétrique, décrite par sa moyenne et son écart type seulement.

<figure><img src="figures/loi-normale.svg" alt="La loi normale et ses quantiles"/><figcaption>5 % de la surface se trouve à gauche de −1,645 écart type</figcaption></figure>

Une règle grossière aide à l'imaginer : environ deux résultats sur trois tombent à moins d'un écart type de la moyenne, et 95 sur 100 à moins de deux.

Chaque activité a sa moyenne et son écart type. Pour n'avoir qu'une table à consulter, on compte en **nombre d'écarts types** à partir de la moyenne. C'est la loi **centrée réduite** (*standard normal*), de moyenne 0 et d'écart type 1 :

$$ Z = \frac{X-\mu}{\sigma} $$

Quatre nombres à savoir **par cœur**, car il n'y a ni table ni formulaire garantis :

| Situation | Seuil |
|-----------|:-----:|
| 5 % dans **une** queue | 1,645 |
| 5 % dans **deux** queues (2,5 % de chaque côté) | 1,96 |
| 1 % dans **une** queue | 2,326 |
| 1 % dans **deux** queues | 2,576 |

Un rendement annuel suit une loi normale de moyenne 8 % et d'écart type 20 %. Probabilité de perdre de l'argent ? Zéro se trouve à (0 − 8) ÷ 20 = −0,4 : moins de la moitié d'un écart type sous la moyenne. La table du chapitre 49 donne la part des résultats situés en dessous, que l'on note N(−0,4) = **34,5 %**. Une année sur trois, tout de même.

Et la **somme** de deux variables normales indépendantes est encore normale. Les moyennes s'ajoutent, et les **variances** aussi. Jamais les écarts types !

### Ses cousines

| Loi | D'où vient-elle ? | À quoi sert-elle ? |
|-----|-------------------|--------------------|
| **lognormale** | exp(X), avec X normale | les **prix** : jamais négatifs, asymétrie à droite |
| **t de Student** | comme la normale, avec des **queues plus épaisses** | les tests, quand la variance est estimée ; les rendements |
| **khi-deux** χ² (*chi-squared*) | somme de *k* normales réduites **au carré** | tester **une** variance |
| **F** | rapport de deux khi-deux (chacun divisé par ses degrés de liberté) | comparer **deux** variances ; tester une régression |
| **exponentielle** | temps d'attente entre deux événements de Poisson | le temps avant un défaut |
| **uniforme** | tout est également probable | fabriquer les autres lois par simulation |
| **bêta** | valeurs entre 0 et 1 | les taux de recouvrement |

La loi de **Student** sert quand on a peu de données. Vous ne connaissez pas le vrai écart type, vous l'avez estimé sur dix observations, et vous vous trompez peut-être. Elle ajoute donc de la prudence : des queues plus épaisses, et un seuil **plus grand** que 1,96. Sa prudence dépend d'un nombre, les **degrés de liberté** (*degrees of freedom*).

::: question
Des degrés de liberté ?
:::

Trois nombres ont une moyenne de 10. J'en choisis deux librement, 8 et 9. Le troisième n'a plus le choix : c'est 13. Trois données, une moyenne imposée, **deux** libertés. Plus il en reste, plus la loi de Student ressemble à la normale.

L'**exponentielle** est **sans mémoire** (*memoryless*) : si une ampoule suit cette loi, avoir déjà brûlé mille heures ne la rapproche pas de la fin. P(T > t) = e^−λt^.

Enfin les **mélanges** (*mixture distributions*) : un jour sur vingt est agité, les autres sont calmes. Chaque type de journée est normal ; l'ensemble a des queues **épaisses**. Voilà une bonne explication de ce que l'on observe sur les marchés.

### Les quatre moments, à la main

Une petite activité a quatre résultats possibles, en millions :

| Gain | −5 | 0 | 2 | 6 |
|---|:---:|:---:|:---:|:---:|
| Probabilité | 0,1 | 0,3 | 0,4 | 0,2 |
| Écart à la moyenne | −6,5 | −1,5 | 0,5 | 4,5 |

1. **Moyenne** : −0,5 + 0 + 0,8 + 1,2 = **1,5**.
2. **Variance** : la moyenne des carrés des écarts, soit 0,1 × 42,25 + 0,3 × 2,25 + 0,4 × 0,25 + 0,2 × 20,25 = **9,05**. Écart type : 3,01.
3. **Asymétrie** : la moyenne des **cubes**, divisée par σ³ : −10,2 ÷ 27,2 = **−0,37**. Négative : la mauvaise surprise de −5 pèse lourd.
4. **Kurtosis** : la moyenne des puissances **quatrièmes**, divisée par σ⁴ : **3,20**. Un peu moins que 3.

Pourquoi des cubes ? Parce qu'un cube garde le **signe**. Et pourquoi des puissances quatre ? Parce qu'elles écrasent les petits écarts et font hurler les grands.

### Le quantile, sans machine

Un gain suit une loi normale de moyenne 3 et d'écart type 8. Quel est le résultat que l'on ne dépassera vers le bas qu'une fois sur cent ? On part de la réduite et on fait le chemin inverse :

$$ x = \mu + z\,\sigma = 3 - 2{,}326\times 8 $$

Résultat : **−15,61**. Vous venez de calculer une valeur en risque, avec dix-neuf chapitres d'avance.

### Deux précisions qui rapportent

- **La moyenne d'une lognormale** n'est pas e^μ^, mais e^μ+σ²/2^. Les grandes hausses tirent la moyenne vers le haut. Avec μ = 0,05 et σ = 0,30 : 1,0997, et non 1,0513. Celle-ci est la **médiane** (*median*).
- **La variance d'une loi de Student** à ν degrés de liberté vaut ν ÷ (ν − 2), donc plus que 1. Avec 5 degrés : 1,67. Sa kurtosis dépasse 3, et n'existe que si ν est supérieur à 4.

Quand *n* est grand, la **binomiale** ressemble à une normale de moyenne np et de variance np(1 − p). Et quand *n* est grand et *p* minuscule, elle ressemble à une **Poisson** de paramètre np. Mille prêts à 0,3 % ? Une Poisson de paramètre 3, et votre calculatrice vous remercie.

### Étirer une loi, et mesurer son milieu

Que deviennent les autres mesures quand on passe de X à a + bX ?

| Mesure | Effet |
|---|---|
| médiane | a + b × médiane, comme la moyenne |
| écart type | multiplié par la valeur absolue de *b* |
| **écart interquartile** (*interquartile range*) | multiplié par la valeur absolue de *b* |
| asymétrie | inchangée si *b* est positif ; elle **change de signe** s'il est négatif |
| kurtosis | **inchangée** |

L'écart interquartile est la distance entre le quantile à 25 % et celui à 75 % : la largeur de la moitié centrale. Pour une loi normale, il vaut 2 × 0,6745 = **1,349** écarts types. Une seule valeur folle ne le fait presque pas bouger, alors qu'elle gonfle l'écart type : on dit qu'il est **robuste**.

Pourquoi ces règles ? Vendre au lieu d'acheter, c'est prendre *b* = −1. Une belle asymétrie positive devient négative, mais les queues restent aussi épaisses.

### À l'examen

::: exam-question
**Question 1.** Un centre de paiement subit en moyenne 6 incidents par an, selon une loi de Poisson. Quelle est la probabilité d'avoir au moins un incident dans un mois donné ?

**A.** 99,8 %\
**B.** 39,3 %\
**C.** 30,3 %\
**D.** 60,7 %
:::

::: exam-question
**Question 2.** X a une espérance de 4 et une variance de 9. Quels sont l'espérance et l'écart type de Y = 10 − 2X ?

**A.** 2 et 18\
**B.** 2 et −6\
**C.** 2 et 16\
**D.** 2 et 6
:::

::: exam-question
**Question 3.** Un portefeuille contient 800 petits prêts indépendants, chacun avec 0,25 % de probabilité de défaut. Quelle est, à peu près, la probabilité de n'avoir aucun défaut ?

**A.** 27,1 %\
**B.** 0,3 %\
**C.** 13,5 %\
**D.** 86,5 %
:::

::: exam-question
**Question 4.** Deux stratégies ont la même moyenne et la même variance. La première a une asymétrie de −1,2, la seconde de +0,8. Quelle phrase est exacte ?

**A.** La première expose davantage à de très grosses pertes.\
**B.** Elles ont le même risque, puisque leur variance est égale.\
**C.** La première a forcément une kurtosis plus élevée.\
**D.** La seconde a des pertes plus fréquentes et plus graves.
:::

::: exam-answer
**Question 1, réponse B** *(Q3)*. Le rythme mensuel est 0,5 ; la probabilité cherchée est 1 − e^−0,5^.

**A** : Ce calcul oublie de ramener le rythme annuel au mois.\
**C** : C'est la probabilité d'avoir exactement un incident.\
**D** : C'est la probabilité de n'avoir aucun incident.
:::

::: exam-answer
**Question 2, réponse D** *(Q2)*. 10 − 2 × 4 = 2 ; la variance vaut 4 × 9 = 36, donc l'écart type 6.

**A** : Ce calcul multiplie la variance par 2 et la prend pour l'écart type.\
**B** : Un écart type n'est jamais négatif : le coefficient est élevé au carré dans la variance.\
**C** : Ce calcul ajoute la constante à l'écart type, alors qu'elle ne change pas la dispersion.
:::

::: exam-answer
**Question 3, réponse C** *(Q3)*. La binomiale ressemble à une Poisson de paramètre 800 × 0,0025 = 2, et e^−2^.

**A** : C'est la probabilité d'avoir exactement un défaut.\
**B** : C'est, à l'arrondi près, la probabilité de défaut d'un seul prêt.\
**D** : C'est la probabilité d'en avoir au moins un.
:::

::: exam-answer
**Question 4, réponse A** *(Q2)*. Une asymétrie négative étire la queue du côté des pertes.

**B** : La variance ne voit pas de quel côté se trouvent les extrêmes.\
**C** : Asymétrie et aplatissement sont deux mesures distinctes.\
**D** : Une asymétrie positive étire la queue du côté des gains.
:::

::: summary
- Espérance, variance, **asymétrie** (0) et **kurtosis** (3 pour la normale). Queues épaisses : kurtosis > 3.
- Var(a + bX) = **b²**Var(X). Les **variances** s'ajoutent si les variables sont indépendantes, pas les écarts types.
- **Binomiale** : np et np(1 − p). **Poisson** : moyenne = variance = λ. « Au moins un » = 1 − P(0).
- Par cœur : **1,645 ; 1,96 ; 2,326 ; 2,576**.
- Lognormale pour les prix, **Student** pour les petites données, **χ²** pour une variance, **F** pour deux.
:::
