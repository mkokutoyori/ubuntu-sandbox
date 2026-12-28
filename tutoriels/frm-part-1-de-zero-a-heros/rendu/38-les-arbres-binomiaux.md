## Les arbres : évaluer une option avec deux avenirs

Combien vaut une option ? Longtemps, personne ne l'a su. L'idée qui a tout débloqué est d'une simplicité presque vexante. Imaginons un monde où demain n'a que **deux** visages.

### Une seule étape

Une action vaut 100. Dans un an, elle vaudra 120 ou 90. Le taux est de 4 % en continu. Combien vaut un *call* de prix d'exercice 105 ? Il rapportera 15 dans le premier cas, 0 dans le second.

Construisons un portefeuille **sans risque** : acheter Δ actions, vendre un *call*. On veut la même valeur dans les deux cas :

$$ 120\Delta - 15 = 90\Delta - 0 \quad\Rightarrow\quad \Delta = \frac{15-0}{120-90} = 0{,}5 $$

Dans les deux cas, il reste 45. Sans risque, donc actualisé au taux sans risque : 45 e^−0,04^ = 43,24. Or ce portefeuille a coûté 0,5 × 100 − c. Donc c = 50 − 43,24 = **6,76**.

::: question
Attendez, on n'a jamais utilisé la **probabilité** que l'action monte !
:::

Et on n'en a pas besoin. Elle est déjà dans le prix de l'action. Que vous soyez optimiste ou désespéré, l'arbitrage donne le même prix. Relisez cette phrase : elle a changé la finance.

### La probabilité risque-neutre

La même réponse s'obtient plus vite. Définissons :

$$ p = \frac{e^{r\Delta t} - d}{u - d} \qquad f = e^{-r\Delta t}\,[\,p\,f_u + (1-p)\,f_d\,] $$

Ici u = 1,2, d = 0,9, donc p = (e^0,04^ − 0,9) ÷ 0,3 = **0,4694**, et c = e^−0,04^ × 0,4694 × 15 = **6,76**. Même résultat.

*p* n'est **pas** la vraie probabilité de hausse. C'est celle d'un monde imaginaire où personne n'exige de prime de risque (*risk-neutral*). On y calcule facilement, et le prix obtenu est valable dans **notre** monde.

### D'où viennent u et d ?

De la volatilité, tout simplement :

$$ u = e^{\sigma\sqrt{\Delta t}} \qquad d = \frac{1}{u} $$

### Deux étapes, et une option américaine

Action à 50, *put* de prix d'exercice 52, un an, volatilité de 30 %, taux de 5 %. Deux étapes de six mois.

- u = e^0,3×√0,5^ = 1,2363 ; d = 0,8089 ; p = (e^0,025^ − 0,8089) ÷ (1,2363 − 0,8089) = **0,5064**.

<figure><img src="figures/arbre.svg" alt="Arbre binomial à deux étapes"/><figcaption>En haut de chaque case, l'action ; en dessous, le put européen</figcaption></figure>

On **remonte** l'arbre, de la fin vers le début :

1. à la fin : 0, puis 52 − 50 = 2, puis 52 − 32,71 = 19,29 ;
2. nœud du haut : e^−0,025^ × (1 − p) × 2 = **0,96** ;
3. nœud du bas : e^−0,025^ × [p × 2 + (1 − p) × 19,29] = **10,27** ;
4. au départ : **5,42** pour le *put* **européen**.

Et si le *put* est **américain** ? À chaque nœud, on se demande : vaut-il mieux **exercer tout de suite** ? Au nœud du bas, l'action vaut 40,44, et l'exercice rapporte 52 − 40,44 = 11,56, plus que 10,27. On exerce, et on remplace la valeur. Au départ : **6,04**.

::: remember
**Américaine : à chaque nœud, max(continuer, exercer).** La différence de prix, 0,62, est la valeur de cette liberté.
:::

### Les autres sous-jacents

Une seule chose change : la croissance dans *p*.

| Sous-jacent | Remplacer e^rΔt^ par |
|-------------|----------------------|
| indice, rendement *q* | e^(r−q)Δt^ |
| devise, taux étranger *r~f~* | e^(r−r~f~)Δt^ |
| **futures** | **1** |

Un futures ne coûte rien : dans le monde risque-neutre, il n'a aucune raison de monter.

Le **delta** change d'un nœud à l'autre : il faut donc **rajuster** la couverture à chaque étape. Avec de plus en plus d'étapes, l'arbre converge vers le modèle de Black-Scholes-Merton. Coïncidence ? C'est le chapitre suivant.

### À l'examen

::: exam-question
**Question 1.** Une action de 80 vaudra dans six mois 14 % de plus ou 12 % de moins. Le taux continu est de 3 %. Quel est le prix d'un *call* européen à six mois de prix d'exercice 82 ?

**A.** 4,35\
**B.** 4,53\
**C.** 4,78\
**D.** 4,71
:::

::: exam-question
**Question 2.** Un *put* européen vaut 6,10 dans un arbre binomial. À un nœud intermédiaire, exercer rapporterait plus que continuer. Que peut-on dire du *put* américain identique ?

**A.** Il vaut plus de 6,10.\
**B.** Il vaut moins de 6,10.\
**C.** Il ne peut pas être évalué par cet arbre.\
**D.** Il vaut exactement 6,10.
:::

::: exam-answer
**Question 1, réponse D** *(V14)*. p = (e^0,015^ − 0,88) ÷ 0,26 = 0,5197 ; gain de 91,2 − 82 = 9,20 en cas de hausse.

**A** : Les probabilités de hausse et de baisse sont inversées.\
**B** : La probabilité risque-neutre n'est pas de 50 %.\
**C** : Ce calcul oublie d'actualiser.
:::

::: exam-answer
**Question 2, réponse A** *(V14)*. La possibilité d'exercer à ce nœud augmente sa valeur, et tous les nœuds précédents.

**B** : Un droit supplémentaire ne peut pas réduire le prix.\
**C** : L'arbre binomial est justement bien adapté aux options américaines.\
**D** : L'égalité suppose qu'un exercice anticipé ne soit jamais intéressant.
:::

::: summary
- Portefeuille sans risque : **Δ = (f~u~ − f~d~) ÷ (S~u~ − S~d~)**.
- **p = (e^rΔt^ − d) ÷ (u − d)** : probabilité risque-neutre, pas la vraie.
- **u = e^σ√Δt^**, d = 1/u. On remonte l'arbre en actualisant.
- Américaine : à chaque nœud, le **maximum** entre exercer et continuer.
- Indice : r − q. Devise : r − r~f~. Futures : **0**.
:::
