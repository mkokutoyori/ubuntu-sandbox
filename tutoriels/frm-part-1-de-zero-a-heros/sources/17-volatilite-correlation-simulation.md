## Volatilité, corrélation, et mondes imaginaires

Trois sujets pratiques, qui serviront tous dans la partie 5.

### Mesurer une volatilité

On part des rendements logarithmiques quotidiens, on calcule leur écart type, et l'on annualise par √252 :

$$ \sigma_{an} = \sigma_{jour}\times\sqrt{252} $$

1,2 % par jour donne 1,2 × √252 = **{{= 1.2*sqrt(252) ; 1}} %** par an.

Les rendements financiers ont trois habitudes que la loi normale ignore :

- des **queues épaisses** : les jours extrêmes sont bien plus fréquents que prévu ;
- une **asymétrie négative** : les krachs sont plus brutaux que les hausses ;
- des **grappes de volatilité** (*volatility clustering*) : les jours agités se suivent.

Un krach de 7 écarts types ne devrait pas arriver une fois depuis la naissance de l'univers. Il arrive.

Pour **tester** la normalité, on utilise **Jarque-Bera**, qui combine l'asymétrie et l'excès de kurtosis :

$$ JB = \frac{n}{6}\left(S^2 + \frac{(K-3)^2}{4}\right) $$

Il suit un khi-deux à **2** degrés de liberté : au-dessus de **5,99**, on rejette la normalité au seuil de 5 %. Avec 500 jours, une asymétrie de −0,2 et une kurtosis de 3,8 : 500/6 × (0,04 + 0,16) = **{{= 500/6*(0.04+0.64/4) ; 1}}**. Rejetée, et de loin.

### Trois corrélations

| Mesure | Ce qu'elle regarde | Son atout |
|--------|--------------------|-----------|
| **Pearson** | la relation **linéaire** entre les valeurs | la plus utilisée |
| **Spearman** | la corrélation des **rangs** | résiste aux valeurs extrêmes ; voit toute relation croissante |
| **tau de Kendall** | les paires **concordantes** moins les **discordantes** | idem |

Pour Spearman, quand il n'y a pas d'ex æquo, il existe une formule rapide avec les écarts de rangs *d* :

$$ \rho_S = 1 - \frac{6\sum d_i^2}{n(n^2-1)} $$

Pour Kendall : (concordantes − discordantes) ÷ [n(n − 1)/2]. Deux dates forment une paire **concordante** si X et Y y varient dans le **même** sens.

Exemple avec cinq jours, dont les rangs sont 1, 2, 3, 4, 5 pour X et 2, 1, 3, 5, 4 pour Y. Les écarts : −1, 1, 0, −1, 1, donc Σd² = 4 et ρ~S~ = 1 − 24/120 = **{{= 1-24/120 ; 2}}**. Sur 10 paires, 2 sont discordantes : τ = (8 − 2)/10 = **{{= 0.6 ; 2}}**.

### Fabriquer le hasard : Monte-Carlo

Certains problèmes n'ont pas de formule. On peut alors **simuler** (*Monte Carlo simulation*) :

1. choisir un modèle pour les variables ;
2. tirer des nombres au hasard et fabriquer un scénario ;
3. calculer le résultat ;
4. recommencer 10 000 fois ;
5. regarder la moyenne, ou les pires cas.

Comment tirer selon une loi quelconque ? On tire un nombre **uniforme** entre 0 et 1, puis on lui applique la fonction **quantile** de la loi voulue. Pour la normale, 0,95 donne 1,645.

L'erreur de simulation est s ÷ √b, où *b* est le nombre de tirages. Dix fois plus précis ? **Cent** fois plus de tirages. Pour tricher honnêtement, on utilise des techniques de **réduction de variance** :

- **variables antithétiques** (*antithetic variates*) : pour chaque tirage Z, on utilise aussi −Z. Les erreurs se compensent en partie ;
- **variables de contrôle** (*control variates*) : on simule en même temps un problème **voisin** dont on connaît la réponse exacte, et l'on corrige de l'erreur constatée.

Dans les deux cas, on n'y gagne que si la corrélation est bien exploitée : **négative** entre les deux tirages antithétiques, **forte** entre le problème et son contrôle.

### Le bootstrap

Et si l'on ne sait pas quel modèle choisir ? On laisse les données se simuler elles-mêmes. Le **bootstrap** retire au hasard, **avec remise**, des observations dans l'historique.

- **i.i.d. bootstrap** : on tire des jours isolés. Simple, mais on détruit les grappes de volatilité ;
- **block bootstrap** (*circular block bootstrap*) : on tire des **blocs** de jours consécutifs, pour conserver la dépendance.

::: warning
Le bootstrap n'invente rien. Si l'historique ne contient aucune crise, les 10 000 scénarios n'en contiendront aucune. Monte-Carlo, lui, peut imaginer le pire… si le modèle le permet. Chacun ses faiblesses : le **modèle** pour l'un, l'**historique** pour l'autre.
:::

### Une simulation avec un crayon

Évaluons un *call* par Monte-Carlo, avec quatre tirages seulement. Ridicule ? Oui. Mais l'ordinateur fait exactement cela, en plus grand.

{{let xu = [0.10,0.40,0.70,0.95]}}
{{let xST = (i) => 100*exp(0.03-0.02+0.2*z(xu[i]))}}
{{let xPay = (i) => max(xST(i)-100,0)}}
{{let xAvg = (xPay(0)+xPay(1)+xPay(2)+xPay(3))/4}}
Action à 100, prix d'exercice de 100, taux de 3 %, volatilité de 20 %, un an. Pour chaque nombre uniforme *u*, on cherche le quantile Z, puis S~T~ = 100 × e^0,01+0,2Z^ :

| u | Z | S~T~ | Gain du *call* |
|:---:|:---:|:---:|:---:|
| 0,10 | {{= z(0.10) ; 3}} | {{= xST(0) ; 2}} | {{= xPay(0) ; 2}} |
| 0,40 | {{= z(0.40) ; 3}} | {{= xST(1) ; 2}} | {{= xPay(1) ; 2}} |
| 0,70 | {{= z(0.70) ; 3}} | {{= xST(2) ; 2}} | {{= xPay(2) ; 2}} |
| 0,95 | {{= z(0.95) ; 3}} | {{= xST(3) ; 2}} | {{= xPay(3) ; 2}} |

Moyenne des gains : {{= xAvg ; 2}}. Actualisée : {{= xAvg ; 2}} × e^−0,03^ = **{{= xAvg*exp(-0.03) ; 2}}**. La valeur exacte, que nous saurons calculer au chapitre 39, est {{= BS({S:100,K:100,r:0.03,sigma:0.2,T:1}).call ; 2}}. Quatre tirages donnent un ordre de grandeur. Dix mille donnent un prix.

### Deux hasards qui se tiennent la main

Comment simuler deux actions **corrélées** ? On tire deux nombres normaux indépendants Z~1~ et Z~2~, puis :

$$ X_1 = Z_1 \qquad X_2 = \rho\,Z_1 + \sqrt{1-\rho^2}\;Z_2 $$

X~2~ est encore une normale réduite, et sa corrélation avec X~1~ est exactement ρ. Avec ρ = 0,6, Z~1~ = 1 et Z~2~ = −0,5 : X~2~ = 0,6 − 0,8 × 0,5 = **{{= 0.6-0.4 ; 1}}**. Retenez la forme de cette formule : le modèle de crédit du chapitre 34 la réutilise telle quelle.

### Ce que Monte-Carlo ne fera pas pour vous

- Il ne corrige **pas** un mauvais modèle : 10 000 tirages d'une loi fausse donnent une réponse fausse, avec beaucoup de décimales.
- Ses nombres ne sont pas vraiment du hasard. Ils sont **pseudo-aléatoires** (*pseudo-random*) : une suite calculée, qui se répète si l'on repart de la même **graine** (*seed*). C'est un avantage : on peut refaire exactement la même simulation, et vérifier.
- Il est **lent** quand il faut simuler dans la simulation, par exemple pour la VaR d'un portefeuille d'options.

### Une queue qui s'épuise lentement

Comment décrire les grands chocs mieux que la loi normale ? Avec une **loi de puissance** (*power law*) : pour les grandes valeurs de *x*,

$$ P(X > x) = K\,x^{-\alpha} $$

Si α = 4, doubler le seuil divise la probabilité par 2^4^ = **{{= 16 ; 0}}**. Dépasser 3 écarts types arrive 0,2 % du temps ? Dépasser 6 arriverait {{= 0.2/16 ; 4}} % du temps : une fois tous les {{= 100/(0.2/16)/252 ; 0}} ans environ, en jours de bourse. La loi normale, elle, répondrait « une fois en quelques millions d'années ». Plus α est **petit**, plus la queue est épaisse.

### À l'examen

{{drill:ch17}}

::: summary
- Volatilité annuelle = quotidienne × **√252**.
- Queues épaisses, asymétrie négative, grappes. **Jarque-Bera** : rejet au-dessus de 5,99.
- **Spearman** et **Kendall** : des rangs, résistants aux extrêmes.
- **Monte-Carlo** : erreur en 1/√b ; antithétiques et variables de contrôle réduisent la variance.
- **Bootstrap** : tirage avec remise ; par **blocs** s'il y a dépendance ; limité à l'historique.
:::
