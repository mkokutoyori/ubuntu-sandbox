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

Dix prêts, chacun avec 5 % de risque de défaut. Probabilité d'**exactement** un défaut : 10 × 0,05 × 0,95⁹ = **{{= binomialMass(10,1,0.05)*100 ; 1}} %**. D'**au moins** un défaut : 1 − 0,95¹⁰ = **{{= (1-0.95**10)*100 ; 1}} %**.

::: remember
**« Au moins un »** se calcule toujours par le contraire : 1 − P(aucun).
:::

**Poisson** : le nombre d'événements rares dans une période, quand on ne connaît que leur rythme moyen λ. Les pannes, les fraudes, les réclamations.

$$ P(X=k) = \frac{\lambda^k e^{-\lambda}}{k!} \qquad E(X)=\text{Var}(X)=\lambda $$

Une agence subit 3 incidents par an en moyenne. Probabilité de n'en avoir aucun : e^−3^ = **{{= poissonMass(3,0)*100 ; 1}} %**. D'en avoir exactement deux : **{{= poissonMass(3,2)*100 ; 1}} %**. Et sur un trimestre, λ vaut 3 ÷ 4 = 0,75 : le rythme se met à l'échelle du temps.

### La loi normale

La vedette. Une cloche symétrique, décrite par sa moyenne et son écart type seulement.

<figure><img src="figures/loi-normale.svg" alt="La loi normale et ses quantiles"/><figcaption>5 % de la surface se trouve à gauche de −1,645 écart type</figcaption></figure>

On ramène tout à la loi **centrée réduite** (*standard normal*), en comptant en écarts types :

$$ Z = \frac{X-\mu}{\sigma} $$

Quatre nombres à savoir **par cœur**, car il n'y a ni table ni formulaire garantis :

| Situation | Seuil |
|-----------|:-----:|
| 5 % dans **une** queue | {{= z(0.95) ; 3}} |
| 5 % dans **deux** queues (2,5 % de chaque côté) | {{= z(0.975) ; 2}} |
| 1 % dans **une** queue | {{= z(0.99) ; 3}} |
| 1 % dans **deux** queues | {{= z(0.995) ; 3}} |

Un rendement annuel suit une loi normale de moyenne 8 % et d'écart type 20 %. Probabilité de perdre de l'argent ? Z = (0 − 8) ÷ 20 = −0,4, et N(−0,4) = **{{= N(-0.4)*100 ; 1}} %**. Une année sur trois, tout de même.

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

### Les quatre moments, à la main

Une petite activité a quatre résultats possibles, en millions :

{{let xv = [-5,0,2,6]}}
{{let xp = [0.1,0.3,0.4,0.2]}}
{{let xm = xv.reduce((s,v,i)=>s+v*xp[i],0)}}
{{let xmom = (k) => xv.reduce((s,v,i)=>s+(v-xm)**k*xp[i],0)}}
| Gain | −5 | 0 | 2 | 6 |
|---|:---:|:---:|:---:|:---:|
| Probabilité | 0,1 | 0,3 | 0,4 | 0,2 |
| Écart à la moyenne | {{= -5-xm ; 1}} | {{= -xm ; 1}} | {{= 2-xm ; 1}} | {{= 6-xm ; 1}} |

1. **Moyenne** : −0,5 + 0 + 0,8 + 1,2 = **{{= xm ; 1}}**.
2. **Variance** : la moyenne des carrés des écarts, soit 0,1 × 42,25 + 0,3 × 2,25 + 0,4 × 0,25 + 0,2 × 20,25 = **{{= xmom(2) ; 2}}**. Écart type : {{= sqrt(xmom(2)) ; 2}}.
3. **Asymétrie** : la moyenne des **cubes**, divisée par σ³ : {{= xmom(3) ; 1}} ÷ {{= xmom(2)**1.5 ; 1}} = **{{= xmom(3)/xmom(2)**1.5 ; 2}}**. Négative : la mauvaise surprise de −5 pèse lourd.
4. **Kurtosis** : la moyenne des puissances **quatrièmes**, divisée par σ⁴ : **{{= xmom(4)/xmom(2)**2 ; 2}}**. Un peu moins que 3.

Pourquoi des cubes ? Parce qu'un cube garde le **signe**. Et pourquoi des puissances quatre ? Parce qu'elles écrasent les petits écarts et font hurler les grands.

### Le quantile, sans machine

Un gain suit une loi normale de moyenne 3 et d'écart type 8. Quel est le résultat que l'on ne dépassera vers le bas qu'une fois sur cent ? On part de la réduite et on fait le chemin inverse :

$$ x = \mu + z\,\sigma = 3 - 2{,}326\times 8 $$

Résultat : **{{= 3-z(0.99)*8 ; 2}}**. Vous venez de calculer une valeur en risque, avec dix-neuf chapitres d'avance.

### Deux précisions qui rapportent

- **La moyenne d'une lognormale** n'est pas e^μ^, mais e^μ+σ²/2^. Les grandes hausses tirent la moyenne vers le haut. Avec μ = 0,05 et σ = 0,30 : {{= exp(0.05+0.045) ; 4}}, et non {{= exp(0.05) ; 4}}. Celle-ci est la **médiane** (*median*).
- **La variance d'une loi de Student** à ν degrés de liberté vaut ν ÷ (ν − 2), donc plus que 1. Avec 5 degrés : {{= 5/3 ; 2}}. Sa kurtosis dépasse 3, et n'existe que si ν est supérieur à 4.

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

L'écart interquartile est la distance entre le quantile à 25 % et celui à 75 % : la largeur de la moitié centrale. Pour une loi normale, il vaut 2 × {{= z(0.75) ; 4}} = **{{= 2*z(0.75) ; 3}}** écarts types. Une seule valeur folle ne le fait presque pas bouger, alors qu'elle gonfle l'écart type : on dit qu'il est **robuste**.

Pourquoi ces règles ? Vendre au lieu d'acheter, c'est prendre *b* = −1. Une belle asymétrie positive devient négative, mais les queues restent aussi épaisses.

### À l'examen

{{drill:ch12}}

::: summary
- Espérance, variance, **asymétrie** (0) et **kurtosis** (3 pour la normale). Queues épaisses : kurtosis > 3.
- Var(a + bX) = **b²**Var(X). Les **variances** s'ajoutent si les variables sont indépendantes, pas les écarts types.
- **Binomiale** : np et np(1 − p). **Poisson** : moyenne = variance = λ. « Au moins un » = 1 − P(0).
- Par cœur : **1,645 ; 1,96 ; 2,326 ; 2,576**.
- Lognormale pour les prix, **Student** pour les petites données, **χ²** pour une variance, **F** pour deux.
:::
