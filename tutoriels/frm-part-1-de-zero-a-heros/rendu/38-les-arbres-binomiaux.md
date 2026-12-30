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

### Voir la couverture fonctionner

Le prix d'un arbre n'est pas une opinion : c'est le coût d'une **recette**. Suivons-la jusqu'au bout. Même arbre qu'au-dessus (action à 50, u = 1,2363, 5 %, deux étapes de six mois), mais un *call* de prix d'exercice 52.

- Tout en haut, l'action vaut 76,42 et le *call* 24,42. Partout ailleurs, zéro.
- Au nœud du haut : e^−0,025^ × 0,5064 × 24,42 = 12,06. Aujourd'hui : e^−0,025^ × 0,5064 × 12,06 = **5,96**.

Vous avez vendu ce *call* pour 5,96. Avec cet argent :

1. **Aujourd'hui**, delta = 12,06 ÷ (61,82 − 40,44) = 0,564. Vous achetez 0,564 action et empruntez 22,26.
2. **Six mois plus tard**, l'action a monté à 61,82. Votre panier vaut 0,564 × 61,82 − 22,83 = **12,06**. C'est tout juste la valeur du *call*. Le nouveau delta est de 0,924 : vous rachetez des actions, à crédit.
3. **À la fin**, l'action monte encore, à 76,42. Panier : 0,924 × 76,42 − 46,22 = **24,42**. C'est exactement ce que vous devez à votre client.

Refaites le calcul en faisant baisser l'action : vous finirez à zéro, comme le *call*. Vous n'avez rien prévu, rien parié, et vous êtes toujours tombé juste. Voilà ce que veut dire « le prix d'une option est le coût de sa couverture ».

### Un arbre pour un indice, ou pour un futures

Pas de trois mois, volatilité de 24 % : u = e^0,24×0,5^ = 1,1275, d = 0,8869. Taux de 5 %.

- **Indice** qui verse 2 % : croissance e^(0,05−0,02)×0,25^ = 1,0075, et p = **0,5013**.
- **Futures** : croissance de 1, et p = (1 − 0,8869) ÷ (1,1275 − 0,8869) = **0,4700**.

::: warning
Le dividende ne change que *p*. On continue d'**actualiser au taux sans risque**, 5 %, dans les deux cas. Actualiser à *r* − *q* est l'une des erreurs préférées des mauvaises réponses.
:::

### À l'examen

::: exam-question
**Question 1.** Une action de 80 vaudra dans six mois 14 % de plus ou 12 % de moins. Le taux continu est de 3 %. Quel est le prix d'un *call* européen à six mois de prix d'exercice 82 ?

**A.** 4,53\
**B.** 4,35\
**C.** 4,71\
**D.** 4,78
:::

::: exam-question
**Question 2.** Un *put* européen vaut 6,10 dans un arbre binomial. À un nœud intermédiaire, exercer rapporterait plus que continuer. Que peut-on dire du *put* américain identique ?

**A.** Il vaut moins de 6,10.\
**B.** Il vaut plus de 6,10.\
**C.** Il vaut exactement 6,10.\
**D.** Il ne peut pas être évalué par cet arbre.
:::

::: exam-question
**Question 3.** Un arbre a un pas de trois mois, u = 1,10 et d = 1/1,10. Le taux est de 6 %, et l'indice sous-jacent verse 2 % par an, en continu. Quelle est la probabilité risque-neutre de hausse ?

**A.** 0,529\
**B.** 0,476\
**C.** 0,555\
**D.** 0,690
:::

::: exam-question
**Question 4.** Une action vaut 80. Dans six mois, elle vaudra 92 ou 72. Combien d'actions faut-il acheter pour couvrir la vente d'un *call* de prix d'exercice 84 ?

**A.** 1,00\
**B.** 0,60\
**C.** 0,10\
**D.** 0,40
:::

::: exam-answer
**Question 1, réponse C** *(V14)*. p = (e^0,015^ − 0,88) ÷ 0,26 = 0,5197 ; gain de 91,2 − 82 = 9,20 en cas de hausse.

**A** : La probabilité risque-neutre n'est pas de 50 %.\
**B** : Les probabilités de hausse et de baisse sont inversées.\
**D** : Ce calcul oublie d'actualiser.
:::

::: exam-answer
**Question 2, réponse B** *(V14)*. La possibilité d'exercer à ce nœud augmente sa valeur, et tous les nœuds précédents.

**A** : Un droit supplémentaire ne peut pas réduire le prix.\
**C** : L'égalité suppose qu'un exercice anticipé ne soit jamais intéressant.\
**D** : L'arbre binomial est justement bien adapté aux options américaines.
:::

::: exam-answer
**Question 3, réponse A** *(V14)*. L'indice croît au taux sans risque moins son dividende : on place e^(0,06−0,02)×0,25^ dans la formule de p.

**B** : Ce serait la probabilité pour un futures.\
**C** : Ce calcul oublie le dividende de l'indice.\
**D** : Ce calcul oublie que le pas ne dure qu'un quart d'année.
:::

::: exam-answer
**Question 4, réponse D** *(V14)*. Le delta compare l'écart entre les deux gains de l'option à l'écart entre les deux prix de l'action : (8 − 0) ÷ (92 − 72).

**A** : Une action entière dépasse ce qu'exige la couverture.\
**B** : C'est 1 moins le delta.\
**C** : Le gain se rapporte à l'écart entre les deux prix futurs de l'action.
:::

::: summary
- Portefeuille sans risque : **Δ = (f~u~ − f~d~) ÷ (S~u~ − S~d~)**.
- **p = (e^rΔt^ − d) ÷ (u − d)** : probabilité risque-neutre, pas la vraie.
- **u = e^σ√Δt^**, d = 1/u. On remonte l'arbre en actualisant.
- Américaine : à chaque nœud, le **maximum** entre exercer et continuer.
- Indice : r − q. Devise : r − r~f~. Futures : **0**.
:::
