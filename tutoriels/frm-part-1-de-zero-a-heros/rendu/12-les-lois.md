## Les lois de probabilité

Malik gagne en moyenne 10 000 euros par jour. Bravo. Mais gagne-t-il 10 000 **tous** les jours, ou perd-il 5 millions un jour sur cent ? La moyenne ne le dit pas. Il faut regarder **toute** la répartition des résultats.

### Variables aléatoires

Une **variable aléatoire** (*random variable*) est un nombre que le hasard choisit.

- **Discrète** : des valeurs séparées (le nombre de défauts). Sa **fonction de masse** (*PMF*) donne la probabilité de chaque valeur.
- **Continue** : toutes les valeurs d'un intervalle (un rendement). Sa **densité** (*PDF*) se lit par des **surfaces** : la probabilité d'un point précis est nulle.

Dans les deux cas, la **fonction de répartition** (*CDF*) donne P(X ≤ x). Et la **fonction quantile** fait l'inverse : quelle valeur n'est dépassée qu'une fois sur cent ? La valeur en risque, star de la partie 5, n'est rien d'autre qu'un quantile.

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

- Asymétrie **négative** : la longue queue est du côté des pertes. C'est le profil des vendeurs d'assurance : de petits gains, et parfois un désastre.
- *Kurtosis* **supérieure à 3** : loi **leptokurtique** (*leptokurtic*), aux **queues épaisses** (*fat tails*). L'**excès** de kurtosis (*excess kurtosis*) est la kurtosis moins 3. Les rendements financiers sont presque toujours dans ce cas.

::: warning
Lisez bien : *kurtosis of 5* et *excess kurtosis of 2* décrivent la **même** loi.
:::

### Les lois discrètes

**Bernoulli** : une seule expérience, succès (1) ou échec (0). Moyenne *p*, variance *p*(1 − *p*).

**Binomiale** (*binomial*) : le nombre de succès en *n* essais **indépendants**.

$$ P(X=k) = \binom{n}{k}\,p^k(1-p)^{n-k} \qquad E(X)=np \qquad \text{Var}(X)=np(1-p) $$

Dix prêts, chacun avec 5 % de risque de défaut. Probabilité d'**exactement** un défaut : 10 × 0,05 × 0,95⁹ = **31,5 %**. D'**au moins** un défaut : 1 − 0,95¹⁰ = **40,1 %**.

::: remember
**« Au moins un »** se calcule toujours par le contraire : 1 − P(aucun).
:::

**Poisson** : le nombre d'événements rares dans une période, quand on ne connaît que leur rythme moyen λ. Les pannes, les fraudes, les réclamations.

$$ P(X=k) = \frac{\lambda^k e^{-\lambda}}{k!} \qquad E(X)=\text{Var}(X)=\lambda $$

Une agence subit 3 incidents par an en moyenne. Probabilité de n'en avoir aucun : e^−3^ = **5,0 %**. D'en avoir exactement deux : **22,4 %**. Et sur un trimestre, λ vaut 3 ÷ 4 = 0,75 : le rythme se met à l'échelle du temps.

### La loi normale

La vedette. Une cloche symétrique, décrite par sa moyenne et son écart type seulement.

<figure><img src="figures/loi-normale.svg" alt="La loi normale et ses quantiles"/><figcaption>5 % de la surface se trouve à gauche de −1,645 écart type</figcaption></figure>

On ramène tout à la loi **centrée réduite** (*standard normal*), en comptant en écarts types :

$$ Z = \frac{X-\mu}{\sigma} $$

Quatre nombres à savoir **par cœur**, car il n'y a ni table ni formulaire garantis :

| Situation | Seuil |
|-----------|:-----:|
| 5 % dans **une** queue | 1,645 |
| 5 % dans **deux** queues (2,5 % de chaque côté) | 1,96 |
| 1 % dans **une** queue | 2,326 |
| 1 % dans **deux** queues | 2,576 |

Un rendement annuel suit une loi normale de moyenne 8 % et d'écart type 20 %. Probabilité de perdre de l'argent ? Z = (0 − 8) ÷ 20 = −0,4, et N(−0,4) = **34,5 %**. Une année sur trois, tout de même.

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

La loi de **Student** a un paramètre, les **degrés de liberté** (*degrees of freedom*). Plus ils sont nombreux, plus elle ressemble à la normale. Avec peu de données, il faut donc un seuil **plus grand** que 1,96.

L'**exponentielle** est **sans mémoire** (*memoryless*) : si une ampoule suit cette loi, avoir déjà brûlé mille heures ne la rapproche pas de la fin. P(T > t) = e^−λt^.

Enfin les **mélanges** (*mixture distributions*) : un jour sur vingt est agité, les autres sont calmes. Chaque type de journée est normal ; l'ensemble a des queues **épaisses**. Voilà une bonne explication de ce que l'on observe sur les marchés.

### À l'examen

::: exam-question
**Question 1.** Un centre de paiement subit en moyenne 6 incidents par an, selon une loi de Poisson. Quelle est la probabilité d'avoir au moins un incident dans un mois donné ?

**A.** 30,3 %\
**B.** 39,3 %\
**C.** 60,7 %\
**D.** 99,8 %
:::

::: exam-question
**Question 2.** X a une espérance de 4 et une variance de 9. Quels sont l'espérance et l'écart type de Y = 10 − 2X ?

**A.** 2 et 6\
**B.** 2 et 16\
**C.** 2 et 18\
**D.** 2 et −6
:::

::: exam-answer
**Question 1, réponse B** *(Q3)*. Le rythme mensuel est 0,5 ; la probabilité cherchée est 1 − e^−0,5^.

**A** : C'est la probabilité d'avoir exactement un incident.\
**C** : C'est la probabilité de n'avoir aucun incident.\
**D** : Ce calcul oublie de ramener le rythme annuel au mois.
:::

::: exam-answer
**Question 2, réponse A** *(Q2)*. 10 − 2 × 4 = 2 ; la variance vaut 4 × 9 = 36, donc l'écart type 6.

**B** : Ce calcul ajoute la constante à l'écart type, alors qu'elle ne change pas la dispersion.\
**C** : Ce calcul multiplie la variance par 2 et la prend pour l'écart type.\
**D** : Un écart type n'est jamais négatif : le coefficient est élevé au carré dans la variance.
:::

::: summary
- Espérance, variance, **asymétrie** (0) et **kurtosis** (3 pour la normale). Queues épaisses : kurtosis > 3.
- Var(a + bX) = **b²**Var(X). Les **variances** s'ajoutent si les variables sont indépendantes, pas les écarts types.
- **Binomiale** : np et np(1 − p). **Poisson** : moyenne = variance = λ. « Au moins un » = 1 − P(0).
- Par cœur : **1,645 ; 1,96 ; 2,326 ; 2,576**.
- Lognormale pour les prix, **Student** pour les petites données, **χ²** pour une variance, **F** pour deux.
:::
