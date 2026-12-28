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

Un krach de 7 écarts types ne devrait pas arriver une fois depuis la naissance de l'univers. Il arrive.

Pour **tester** la normalité, on utilise **Jarque-Bera**, qui combine l'asymétrie et l'excès de kurtosis :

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

### À l'examen

::: exam-question
**Question 1.** Une simulation de 2 500 tirages donne un prix moyen avec une erreur type de 0,40. Combien de tirages faut-il environ pour la ramener à 0,10 ?

**A.** 5 000\
**B.** 640 000\
**C.** 40 000\
**D.** 10 000
:::

::: exam-question
**Question 2.** Un échantillon de 240 rendements a une asymétrie de −0,3 et une kurtosis de 3,6. Que dit le test de Jarque-Bera au seuil de 5 % ?

**A.** JB = 133,2 : on rejette la normalité.\
**B.** JB = 7,2 : on rejette la normalité.\
**C.** JB = 3,6 : on ne rejette pas la normalité.\
**D.** JB = −6,0 : on ne rejette pas la normalité.
:::

::: exam-answer
**Question 1, réponse C** *(Q13)*. L'erreur varie comme l'inverse de la racine : diviser par 4 demande 16 fois plus de tirages.

**A** : Doubler les tirages ne divise l'erreur que par 1,41.\
**B** : Le facteur 4 est élevé au carré, pas à la puissance quatre.\
**D** : L'erreur n'est pas inversement proportionnelle au nombre de tirages.
:::

::: exam-answer
**Question 2, réponse B** *(Q12)*. 240/6 × (0,09 + 0,36/4), supérieur à 5,99.

**A** : Ce calcul utilise la kurtosis au lieu de son excès par rapport à 3.\
**C** : Ce calcul oublie le terme de kurtosis.\
**D** : L'asymétrie et l'excès de kurtosis doivent être élevés au carré.
:::

::: summary
- Volatilité annuelle = quotidienne × **√252**.
- Queues épaisses, asymétrie négative, grappes. **Jarque-Bera** : rejet au-dessus de 5,99.
- **Spearman** et **Kendall** : des rangs, résistants aux extrêmes.
- **Monte-Carlo** : erreur en 1/√b ; antithétiques et variables de contrôle réduisent la variance.
- **Bootstrap** : tirage avec remise ; par **blocs** s'il y a dépendance ; limité à l'historique.
:::
