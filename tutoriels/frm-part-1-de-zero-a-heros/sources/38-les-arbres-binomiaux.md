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

### À l'examen

{{drill:ch38}}

::: summary
- Portefeuille sans risque : **Δ = (f~u~ − f~d~) ÷ (S~u~ − S~d~)**.
- **p = (e^rΔt^ − d) ÷ (u − d)** : probabilité risque-neutre, pas la vraie.
- **u = e^σ√Δt^**, d = 1/u. On remonte l'arbre en actualisant.
- Américaine : à chaque nœud, le **maximum** entre exercer et continuer.
- Indice : r − q. Devise : r − r~f~. Futures : **0**.
:::
