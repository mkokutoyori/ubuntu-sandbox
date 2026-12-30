## Volatilité, corrélation, et mondes imaginaires

Trois sujets pratiques, qui serviront tous dans la partie 5.

### Mesurer une volatilité

On part des rendements logarithmiques quotidiens, on calcule leur écart type, et l'on annualise par √252 :

$$ \sigma_{an} = \sigma_{jour}\times\sqrt{252} $$

1,2 % par jour donne 1,2 × √252 = **19,0 %** par an.

Les rendements financiers ont trois habitudes que la loi normale ignore :

- des **queues épaisses** : les jours extrêmes sont bien plus fréquents que prévu ;
- une **asymétrie négative** : les krachs sont plus brutaux que les hausses ;
- des **grappes de volatilité** (*volatility clustering*) : les jours agités se suivent.

Un krach de 8 écarts types ne devrait pas arriver une fois depuis la naissance de l'univers. Il arrive.

Comment **tester** la normalité ? Une loi normale a une asymétrie de 0 et une kurtosis de 3. Le test de **Jarque-Bera** mesure à quel point les données s'écartent de ces deux nombres, et additionne les deux écarts :

$$ JB = \frac{n}{6}\left(S^2 + \frac{(K-3)^2}{4}\right) $$

Il suit un khi-deux à **2** degrés de liberté : au-dessus de **5,99**, on rejette la normalité au seuil de 5 %. Avec 500 jours, une asymétrie de −0,2 et une kurtosis de 3,8 : 500/6 × (0,04 + 0,16) = **16,7**. Rejetée, et de loin.

### Trois corrélations

| Mesure | Ce qu'elle regarde | Son atout |
|--------|--------------------|-----------|
| **Pearson** | la relation **linéaire** entre les valeurs | la plus utilisée |
| **Spearman** | la corrélation des **rangs** | résiste aux valeurs extrêmes ; voit toute relation croissante |
| **tau de Kendall** | les paires **concordantes** moins les **discordantes** | idem |

Pour Spearman, quand il n'y a pas d'ex æquo, il existe une formule rapide avec les écarts de rangs *d* :

$$ \rho_S = 1 - \frac{6\sum d_i^2}{n(n^2-1)} $$

Pour Kendall : (concordantes − discordantes) ÷ [n(n − 1)/2]. Deux dates forment une paire **concordante** si X et Y y varient dans le **même** sens.

Exemple avec cinq jours, dont les rangs sont 1, 2, 3, 4, 5 pour X et 2, 1, 3, 5, 4 pour Y. Les écarts : −1, 1, 0, −1, 1, donc Σd² = 4 et ρ~S~ = 1 − 24/120 = **0,80**. Sur 10 paires, 2 sont discordantes : τ = (8 − 2)/10 = **0,60**.

### Fabriquer le hasard : Monte-Carlo

Certains problèmes n'ont pas de formule. On peut alors **simuler** (*Monte Carlo simulation*) :

1. choisir un modèle pour les variables ;
2. tirer des nombres au hasard et fabriquer un scénario ;
3. calculer le résultat ;
4. recommencer 10 000 fois ;
5. regarder la moyenne, ou les pires cas.

Comment tirer selon une loi quelconque ? On tire un nombre **uniforme** entre 0 et 1, puis on lui applique la fonction **quantile** de la loi voulue. Pour la normale, 0,95 donne 1,645.

L'erreur de simulation est s ÷ √b, où *b* est le nombre de tirages. Dix fois plus précis ? **Cent** fois plus de tirages. Pour tricher honnêtement, on utilise des techniques de **réduction de variance** :

- **Tirer par paires opposées.** Le hasard vient de donner Z = +1,3, un scénario optimiste. On utilise aussitôt −1,3 pour un second scénario, pessimiste. La moyenne des deux est bien plus proche du centre. Ce sont les **variables antithétiques** (*antithetic variates*).
- **S'aider d'un problème dont on connaît la réponse.** Vous voulez le prix d'une option compliquée. Avec les mêmes tirages, vous évaluez aussi une option simple, dont la formule donne exactement 9,40. La simulation, elle, trouve 9,60 : ces tirages étaient trop optimistes de 0,20. On baisse donc aussi, à peu près d'autant, le prix de l'option compliquée. C'est une **variable de contrôle** (*control variate*).

Dans les deux cas, on n'y gagne que si la corrélation est bien exploitée : **négative** entre les deux tirages antithétiques, **forte** entre le problème et son contrôle.

### Le bootstrap

Et si l'on ne sait pas quel modèle choisir ? On laisse les données se simuler elles-mêmes. Le **bootstrap** retire au hasard, **avec remise**, des observations dans l'historique.

Imaginez mille jours d'historique, écrits sur mille papiers dans un chapeau. On en tire un, on le note, on le **remet**, et l'on recommence deux cent cinquante fois : voilà une année imaginaire.

- Si l'on tire un jour à la fois, c'est le **bootstrap i.i.d.** (*i.i.d. bootstrap*). Mais une semaine de panique se retrouve éparpillée dans l'année : on a détruit les grappes de volatilité.
- On peut tirer dix jours **consécutifs** à la fois. La semaine de panique reste entière. C'est le **bootstrap par blocs** (*circular block bootstrap*).

::: warning
Le bootstrap n'invente rien. Si l'historique ne contient aucune crise, les 10 000 scénarios n'en contiendront aucune. Monte-Carlo, lui, peut imaginer le pire… si le modèle le permet. Chacun ses faiblesses : le **modèle** pour l'un, l'**historique** pour l'autre.
:::

### Une simulation avec un crayon

Un ***call*** donne le droit d'acheter une action à un prix fixé d'avance, ici 100. Si elle finit à 115, on gagne 15 ; si elle finit à 90, on n'exerce pas, et l'on gagne 0. La partie 4 y reviendra longuement. Combien vaut ce droit ? Évaluons-le par Monte-Carlo, avec quatre tirages seulement. Ridicule ? Oui. Mais l'ordinateur fait exactement cela, en plus grand.

Action à 100, prix d'exercice de 100, taux de 3 %, volatilité de 20 %, un an. Pour chaque nombre uniforme *u*, on cherche le quantile Z, puis S~T~ = 100 × e^0,01+0,2Z^ :

| u | Z | S~T~ | Gain du *call* |
|:---:|:---:|:---:|:---:|
| 0,10 | −1,282 | 78,17 | 0,00 |
| 0,40 | −0,253 | 96,01 | 0,00 |
| 0,70 | 0,524 | 112,17 | 12,17 |
| 0,95 | 1,645 | 140,35 | 40,35 |

Moyenne des gains : 13,13. Actualisée : 13,13 × e^−0,03^ = **12,74**. La valeur exacte, que nous saurons calculer au chapitre 39, est 9,41. Quatre tirages donnent un ordre de grandeur. Dix mille donnent un prix.

### Deux hasards qui se tiennent la main

Comment simuler deux actions **corrélées** ? On tire deux nombres normaux indépendants Z~1~ et Z~2~, puis :

$$ X_1 = Z_1 \qquad X_2 = \rho\,Z_1 + \sqrt{1-\rho^2}\;Z_2 $$

X~2~ est encore une normale réduite, et sa corrélation avec X~1~ est exactement ρ. Avec ρ = 0,6, Z~1~ = 1 et Z~2~ = −0,5 : X~2~ = 0,6 − 0,8 × 0,5 = **0,2**. Retenez la forme de cette formule : le modèle de crédit du chapitre 34 la réutilise telle quelle.

### Ce que Monte-Carlo ne fera pas pour vous

- Il ne corrige **pas** un mauvais modèle : 10 000 tirages d'une loi fausse donnent une réponse fausse, avec beaucoup de décimales.
- Ses nombres ne sont pas vraiment du hasard. Ils sont **pseudo-aléatoires** (*pseudo-random*) : une suite calculée, qui se répète si l'on repart de la même **graine** (*seed*). C'est un avantage : on peut refaire exactement la même simulation, et vérifier.
- Il est **lent** quand il faut simuler dans la simulation, par exemple pour la VaR d'un portefeuille d'options.

### Une queue qui s'épuise lentement

Comment décrire les grands chocs mieux que la loi normale ? Avec une **loi de puissance** (*power law*) : pour les grandes valeurs de *x*,

$$ P(X > x) = K\,x^{-\alpha} $$

Si α = 4, doubler le seuil divise la probabilité par 2^4^ = **16**. Dépasser 3 écarts types arrive 0,2 % du temps ? Dépasser 6 arriverait 0,0125 % du temps : une fois tous les 32 ans environ, en jours de bourse. La loi normale, elle, répondrait « une fois en quelques millions d'années ». Plus α est **petit**, plus la queue est épaisse.

### À l'examen

::: exam-question
**Question 1.** Une simulation de 2 500 tirages donne un prix moyen avec une erreur type de 0,40. Combien de tirages faut-il environ pour la ramener à 0,10 ?

**A.** 10 000\
**B.** 5 000\
**C.** 640 000\
**D.** 40 000
:::

::: exam-question
**Question 2.** Un échantillon de 240 rendements a une asymétrie de −0,3 et une kurtosis de 3,6. Que dit le test de Jarque-Bera au seuil de 5 % ?

**A.** JB = 133,2 : on rejette la normalité.\
**B.** JB = 3,6 : on ne rejette pas la normalité.\
**C.** JB = 7,2 : on rejette la normalité.\
**D.** JB = −6,0 : on ne rejette pas la normalité.
:::

::: exam-question
**Question 3.** On simule deux actifs avec une corrélation de 0,8. Les tirages indépendants sont Z~1~ = 0,5 et Z~2~ = −1. Que vaut la seconde variable corrélée ?

**A.** −0,20\
**B.** 0,04\
**C.** −0,50\
**D.** 0,20
:::

::: exam-question
**Question 4.** Deux séries sont liées par une relation croissante mais très courbée, sans aucune exception. Que valent leurs corrélations de Pearson et de Spearman ?

**A.** Les deux sont égales à 1.\
**B.** Pearson sous 1, Spearman égal à 1.\
**C.** Pearson égal à 1, Spearman sous 1.\
**D.** Les deux sont proches de 0.
:::

::: exam-answer
**Question 1, réponse D** *(Q13)*. L'erreur varie comme l'inverse de la racine : diviser par 4 demande 16 fois plus de tirages.

**A** : L'erreur n'est pas inversement proportionnelle au nombre de tirages.\
**B** : Doubler les tirages ne divise l'erreur que par 1,41.\
**C** : Le facteur 4 est élevé au carré, pas à la puissance quatre.
:::

::: exam-answer
**Question 2, réponse C** *(Q12)*. 240 ÷ 6 × (0,3² + 0,6² ÷ 4) : l'asymétrie et l'excès de kurtosis s'ajoutent. Le résultat dépasse largement le seuil de 5,99.

**A** : Ce calcul utilise la kurtosis au lieu de son excès par rapport à 3.\
**B** : Ce calcul oublie le terme de kurtosis.\
**D** : L'asymétrie et l'excès de kurtosis doivent être élevés au carré.
:::

::: exam-answer
**Question 3, réponse A** *(Q13)*. On mélange le premier tirage et un tirage neuf : 0,8 × 0,5 + √(1 − 0,8²) × (−1).

**B** : 1 − 0,8² = 0,36 est une part de variance : il faut en prendre la racine, 0,6.\
**C** : On ne fait pas la simple somme des deux tirages.\
**D** : Le second poids est √(1 − ρ²) = 0,6, et non 1 − ρ.
:::

::: exam-answer
**Question 4, réponse B** *(Q12)*. Les rangs sont identiques ; les valeurs ne sont pas alignées.

**A** : Pearson ne vaut 1 que pour une relation exactement linéaire.\
**C** : C'est Pearson qui exige une droite.\
**D** : La relation est très forte, et croissante.
:::

::: summary
- Volatilité annuelle = quotidienne × **√252**.
- Queues épaisses, asymétrie négative, grappes. **Jarque-Bera** : rejet au-dessus de 5,99.
- **Spearman** et **Kendall** : des rangs, résistants aux extrêmes.
- **Monte-Carlo** : erreur en 1/√b ; antithétiques et variables de contrôle réduisent la variance.
- **Bootstrap** : tirage avec remise ; par **blocs** s'il y a dépendance ; limité à l'historique.
:::
