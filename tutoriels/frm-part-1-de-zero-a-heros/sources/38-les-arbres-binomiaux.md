## Les arbres : évaluer une option avec deux avenirs

Combien vaut une option ? Longtemps, personne ne l'a su. L'idée qui a tout débloqué est d'une simplicité presque vexante. Imaginons un monde où demain n'a que **deux** visages.

### Une seule étape

Une action vaut 100. Dans un an, elle vaudra 120 ou 90. Le taux est de 4 % en continu. Combien vaut un *call* de prix d'exercice 105 ? Il rapportera 15 dans le premier cas, 0 dans le second.

Construisons un portefeuille **sans risque** : acheter Δ actions, vendre un *call*. On veut la même valeur dans les deux cas :

$$ 120\Delta - 15 = 90\Delta - 0 \quad\Rightarrow\quad \Delta = \frac{15-0}{120-90} = 0{,}5 $$

Dans les deux cas, il reste 45. Sans risque, donc actualisé au taux sans risque : 45 e^−0,04^ = {{= 45*exp(-0.04) ; 2}}. Or ce portefeuille a coûté 0,5 × 100 − c. Donc c = 50 − {{= 45*exp(-0.04) ; 2}} = **{{= 50-45*exp(-0.04) ; 2}}**.

::: question
Attendez, on n'a jamais utilisé la **probabilité** que l'action monte !
:::

Et on n'en a pas besoin. Elle est déjà dans le prix de l'action. Que vous soyez optimiste ou désespéré, l'arbitrage donne le même prix. Relisez cette phrase : elle a changé la finance.

### La probabilité risque-neutre

La même réponse s'obtient plus vite. Définissons :

$$ p = \frac{e^{r\Delta t} - d}{u - d} \qquad f = e^{-r\Delta t}\,[\,p\,f_u + (1-p)\,f_d\,] $$

{{let p1 = (exp(0.04)-0.9)/0.3}}
Ici u = 1,2, d = 0,9, donc p = (e^0,04^ − 0,9) ÷ 0,3 = **{{= p1 ; 4}}**, et c = e^−0,04^ × {{= p1 ; 4}} × 15 = **{{= exp(-0.04)*p1*15 ; 2}}**. Même résultat.

*p* n'est **pas** la vraie probabilité de hausse. C'est celle d'un monde imaginaire où personne n'exige de prime de risque (*risk-neutral*). On y calcule facilement, et le prix obtenu est valable dans **notre** monde.

### D'où viennent u et d ?

De la volatilité, tout simplement :

$$ u = e^{\sigma\sqrt{\Delta t}} \qquad d = \frac{1}{u} $$

### Deux étapes, et une option américaine

{{let dt = 0.5}}
{{let u = exp(0.3*sqrt(dt))}}
{{let d = 1/u}}
{{let gr = exp(0.05*dt)}}
{{let p = (gr-d)/(u-d)}}
{{let pud = 52-50}}
{{let pdd = 52-50*d*d}}
{{let fu = (1-p)*pud/gr}}
{{let fdE = (p*pud+(1-p)*pdd)/gr}}
{{let fdA = max(fdE,52-50*d)}}
{{let putE = (p*fu+(1-p)*fdE)/gr}}
{{let putA = (p*fu+(1-p)*fdA)/gr}}
Action à 50, *put* de prix d'exercice 52, un an, volatilité de 30 %, taux de 5 %. Deux étapes de six mois.

- u = e^0,3×√0,5^ = {{= u ; 4}} ; d = {{= d ; 4}} ; p = (e^0,025^ − {{= d ; 4}}) ÷ ({{= u ; 4}} − {{= d ; 4}}) = **{{= p ; 4}}**.

<figure><img src="figures/arbre.svg" alt="Arbre binomial à deux étapes"/><figcaption>En haut de chaque case, l'action ; en dessous, le put européen</figcaption></figure>

On **remonte** l'arbre, de la fin vers le début :

1. à la fin : 0, puis 52 − 50 = 2, puis 52 − {{= 50*d*d ; 2}} = {{= pdd ; 2}} ;
2. nœud du haut : e^−0,025^ × (1 − p) × 2 = **{{= fu ; 2}}** ;
3. nœud du bas : e^−0,025^ × [p × 2 + (1 − p) × {{= pdd ; 2}}] = **{{= fdE ; 2}}** ;
4. au départ : **{{= putE ; 2}}** pour le *put* **européen**.

Et si le *put* est **américain** ? À chaque nœud, on se demande : vaut-il mieux **exercer tout de suite** ? Au nœud du bas, l'action vaut {{= 50*d ; 2}}, et l'exercice rapporte 52 − {{= 50*d ; 2}} = {{= 52-50*d ; 2}}, plus que {{= fdE ; 2}}. On exerce, et on remplace la valeur. Au départ : **{{= putA ; 2}}**.

::: remember
**Américaine : à chaque nœud, max(continuer, exercer).** La différence de prix, {{= putA-putE ; 2}}, est la valeur de cette liberté.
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

Le prix d'un arbre n'est pas une opinion : c'est le coût d'une **recette**. Suivons-la jusqu'au bout. Même arbre qu'au-dessus (action à 50, u = {{= u ; 4}}, 5 %, deux étapes de six mois), mais un *call* de prix d'exercice 52.

{{let xSuu = 50*u*u}}
{{let xfuu = xSuu-52}}
{{let xfu = p*xfuu/gr}}
{{let xf0 = p*xfu/gr}}
{{let xD0 = xfu/(50*u-50*d)}}
{{let xD1 = xfuu/(xSuu-50)}}
{{let xB0 = xf0-xD0*50}}
{{let xVu = xD0*50*u+xB0*gr}}
{{let xB1 = xVu-xD1*50*u}}
- Tout en haut, l'action vaut {{= xSuu ; 2}} et le *call* {{= xfuu ; 2}}. Partout ailleurs, zéro.
- Au nœud du haut : e^−0,025^ × {{= p ; 4}} × {{= xfuu ; 2}} = {{= xfu ; 2}}. Aujourd'hui : e^−0,025^ × {{= p ; 4}} × {{= xfu ; 2}} = **{{= xf0 ; 2}}**.

Vous avez vendu ce *call* pour {{= xf0 ; 2}}. Avec cet argent :

1. **Aujourd'hui**, delta = {{= xfu ; 2}} ÷ ({{= 50*u ; 2}} − {{= 50*d ; 2}}) = {{= xD0 ; 3}}. Vous achetez {{= xD0 ; 3}} action et empruntez {{= -xB0 ; 2}}.
2. **Six mois plus tard**, l'action a monté à {{= 50*u ; 2}}. Votre panier vaut {{= xD0 ; 3}} × {{= 50*u ; 2}} − {{= -xB0*gr ; 2}} = **{{= xVu ; 2}}**. C'est tout juste la valeur du *call*. Le nouveau delta est de {{= xD1 ; 3}} : vous rachetez des actions, à crédit.
3. **À la fin**, l'action monte encore, à {{= xSuu ; 2}}. Panier : {{= xD1 ; 3}} × {{= xSuu ; 2}} − {{= -xB1*gr ; 2}} = **{{= xD1*xSuu+xB1*gr ; 2}}**. C'est exactement ce que vous devez à votre client.

Refaites le calcul en faisant baisser l'action : vous finirez à zéro, comme le *call*. Vous n'avez rien prévu, rien parié, et vous êtes toujours tombé juste. Voilà ce que veut dire « le prix d'une option est le coût de sa couverture ».

### Un arbre pour un indice, ou pour un futures

{{let xg1 = exp((0.05-0.02)*0.25)}}
{{let xu1 = exp(0.24*0.5)}}
{{let xp1 = (xg1-1/xu1)/(xu1-1/xu1)}}
{{let xp2 = (1-1/xu1)/(xu1-1/xu1)}}
Pas de trois mois, volatilité de 24 % : u = e^0,24×0,5^ = {{= xu1 ; 4}}, d = {{= 1/xu1 ; 4}}. Taux de 5 %.

- **Indice** qui verse 2 % : croissance e^(0,05−0,02)×0,25^ = {{= xg1 ; 4}}, et p = **{{= xp1 ; 4}}**.
- **Futures** : croissance de 1, et p = (1 − {{= 1/xu1 ; 4}}) ÷ ({{= xu1 ; 4}} − {{= 1/xu1 ; 4}}) = **{{= xp2 ; 4}}**.

::: warning
Le dividende ne change que *p*. On continue d'**actualiser au taux sans risque**, 5 %, dans les deux cas. Actualiser à *r* − *q* est l'une des erreurs préférées des mauvaises réponses.
:::

### À l'examen

{{drill:ch38}}

::: summary
- Portefeuille sans risque : **Δ = (f~u~ − f~d~) ÷ (S~u~ − S~d~)**.
- **p = (e^rΔt^ − d) ÷ (u − d)** : probabilité risque-neutre, pas la vraie.
- **u = e^σ√Δt^**, d = 1/u. On remonte l'arbre en actualisant.
- Américaine : à chaque nœud, le **maximum** entre exercer et continuer.
- Indice : r − q. Devise : r − r~f~. Futures : **0**.
:::
