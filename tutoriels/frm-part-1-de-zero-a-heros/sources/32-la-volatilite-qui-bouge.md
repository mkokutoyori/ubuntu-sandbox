## La volatilité, cette girouette

La VaR de Malik supposait une volatilité de 0,52 %. Mais laquelle ? Celle de l'an dernier ? Celle d'hier ? En mars, les marchés dormaient. En octobre, ils hurlaient.

### Le problème de la fenêtre

La méthode simple : l'écart type des *m* derniers jours, tous de même poids (*equal weighting*, moyenne mobile). Son défaut est comique : un krach survenu il y a 250 jours pèse de tout son poids aujourd'hui, et **disparaît** demain. La volatilité chute d'un coup, sans que rien ne se soit passé. C'est l'effet **fantôme** (*ghosting*).

Il vaut mieux que le passé s'efface **doucement**.

### EWMA : le souvenir qui s'estompe

Chaque soir, Inès corrige un peu son estimation de la veille. Elle garde 94 % de ce qu'elle croyait hier, et accorde 6 % à ce qu'elle vient de voir. Demain, ces 6 % n'en pèseront plus que 94 %, et ainsi de suite : une vieille journée s'efface sans jamais disparaître d'un coup. C'est la **moyenne mobile à pondération exponentielle** (*exponentially weighted moving average*, **EWMA**). La part gardée se note λ :

$$ \sigma_n^2 = \lambda\,\sigma_{n-1}^2 + (1-\lambda)\,r_{n-1}^2 $$

La variance d'aujourd'hui est un mélange de la variance d'hier et du rendement d'hier au carré. Les poids des jours passés décroissent d'un facteur λ. RiskMetrics a rendu célèbre la valeur λ = **0,94** pour des données quotidiennes.

{{let v = 0.94*0.01**2+0.06*0.03**2}}
Volatilité estimée hier : 1 %. Rendement d'hier : −3 %. Nouvelle variance : 0,94 × 0,01² + 0,06 × 0,03² = {{= v*1e4 ; 2}} × 10^−4^. Volatilité : **{{= sqrt(v)*100 ; 2}} %**. Elle a sursauté.

- λ élevé : beaucoup de mémoire, peu de réactivité ;
- λ faible : nerveux.

::: warning
Le signe du rendement ne compte pas : il est au carré. +3 % aurait donné la même chose.
:::

### GARCH(1,1) : le retour à la normale

L'EWMA a un défaut. Après un krach, elle dit que la volatilité restera haute, pour toujours, sauf bonne nouvelle. Or les orages finissent. Pensez à un élastique : on peut tirer dessus, il ramène vers sa position de repos. Le modèle **GARCH(1,1)** ajoute cet élastique.

$$ \sigma_n^2 = \omega + \alpha\,r_{n-1}^2 + \beta\,\sigma_{n-1}^2 $$

On y lit trois morceaux :

- **β** × la variance d'hier : la **mémoire** ;
- **α** × le rendement d'hier au carré : la **réaction** à la dernière nouvelle ;
- **ω**, une petite constante ajoutée chaque jour : l'**élastique**.

La position de repos est la variance de long terme :

$$ V_L = \frac{\omega}{1-\alpha-\beta} $$

Il faut α + β < 1. Ce total s'appelle la **persistance** : plus il est proche de 1, plus un choc met de temps à s'effacer. L'EWMA est le cas particulier ω = 0, α = 1 − λ, β = λ : une persistance de 1, donc **aucun** retour à la moyenne.

{{let om = 0.000003}}
{{let VL = om/0.03}}
{{let g = om+0.07*0.02**2+0.9*0.015**2}}
Avec ω = 0,000003, α = 0,07, β = 0,90 : V~L~ = 0,000003 ÷ 0,03 = 0,0001, soit une volatilité de long terme de **{{= sqrt(VL)*100 ; 1}} %** par jour. Si la volatilité d'hier était de 1,5 % et le rendement d'hier de 2 % : σ² = 0,000003 + 0,07 × 0,0004 + 0,90 × 0,000225 = {{= g ; 7}}, soit **{{= sqrt(g)*100 ; 2}} %**.

La prévision à *t* jours glisse vers V~L~ :

$$ E(\sigma_{n+t}^2) = V_L + (\alpha+\beta)^t\,(\sigma_n^2 - V_L) $$

Dans dix jours : 0,0001 + 0,97¹⁰ × ({{= g ; 7}} − 0,0001) = {{= VL+0.97**10*(g-VL) ; 7}}, soit **{{= sqrt(VL+0.97**10*(g-VL))*100 ; 2}} %**. On redescend, sans se presser.

::: remember
Conséquence sur la règle de la racine : si la volatilité est **supérieure** à son niveau de long terme, √T **surestime** le risque sur une longue période. Si elle est inférieure, √T le sous-estime.
:::

### Mieux que l'histoire brute

On peut injecter ces idées dans la simulation historique :

- **Pondération par l'âge** (*age-weighted*). La perte d'hier compte plus que celle d'il y a deux ans. Chaque jour reçoit un poids, un peu plus petit que celui du lendemain.
- **Pondération par la volatilité** (*volatility-weighted*). Il y a un an, l'action a perdu 2 % pendant une période calme, où la volatilité était de 1 %. C'était un choc de deux écarts types. Aujourd'hui, la volatilité est de 2 % : le même choc coûterait 4 %. On rejoue donc −4 %, et non −2 %.

Et les **changements de régime** (*regime switching*) expliquent les queues épaisses : le marché passe d'un monde calme à un monde agité. Dans chacun, tout est presque normal. C'est le mélange de lois du chapitre 12.

### La volatilité implicite

Toutes ces méthodes regardent le passé. Il en existe une qui regarde devant : prendre le **prix** d'une option sur le marché, et chercher quelle volatilité l'explique. C'est la **volatilité implicite** (*implied volatility*). L'indice **VIX** la résume pour les options à un mois sur le S&P 500.

### Et la corrélation ?

Même recette. En EWMA :

$$ cov_n = \lambda\,cov_{n-1} + (1-\lambda)\,x_{n-1}\,y_{n-1} $$

puis on divise par les deux volatilités, calculées avec le **même** λ. Et n'oubliez pas la leçon de LTCM : en période de crise, les corrélations **montent**.

### Combien pèse un souvenir ?

Dans l'EWMA, le rendement d'hier compte pour 1 − λ, celui d'avant-hier pour (1 − λ)λ, celui d'il y a *i* jours pour (1 − λ)λ^i−1^. Avec λ = 0,94 :

| Il y a… | 1 jour | 10 jours | 30 jours | 75 jours |
|---|:---:|:---:|:---:|:---:|
| Poids | {{= 6 ; 2}} % | {{= 6*0.94**9 ; 2}} % | {{= 6*0.94**29 ; 2}} % | {{= 6*0.94**74 ; 2}} % |

Au bout de 75 jours, il ne reste presque rien. Et la somme de tous les poids fait 1.

<figure><img src="figures/fantome.svg" alt="Volatilité estimée par une fenêtre mobile et par l'EWMA après un choc"/><figcaption>Un seul mauvais jour : la fenêtre l'oublie d'un coup, l'EWMA doucement</figcaption></figure>

### Trois jours, pas à pas

{{let xr = [-0.018,0.004,0.025]}}
{{let xvs = xr.reduce((a,r)=>[...a,0.94*a[a.length-1]+0.06*r*r],[0.0001])}}
Volatilité de départ : 1 %. Rendements : −1,8 %, +0,4 %, +2,5 %. λ = 0,94.

| Jour | Rendement | Variance (× 10^−4^) | Volatilité |
|:----:|:---------:|:-------------------:|:----------:|
| 0 | | {{= xvs[0]*1e4 ; 3}} | {{= sqrt(xvs[0])*100 ; 2}} % |
| 1 | −1,8 % | {{= xvs[1]*1e4 ; 3}} | {{= sqrt(xvs[1])*100 ; 2}} % |
| 2 | +0,4 % | {{= xvs[2]*1e4 ; 3}} | {{= sqrt(xvs[2])*100 ; 2}} % |
| 3 | +2,5 % | {{= xvs[3]*1e4 ; 3}} | {{= sqrt(xvs[3])*100 ; 2}} % |

La volatilité monte sur les grands jours, dans un sens **comme dans l'autre**, et redescend quand il ne se passe rien.

::: error
Mélanger les volatilités au lieu des variances : 0,94 × 1 % + 0,06 × 1,8 %. Les formules EWMA et GARCH ne travaillent qu'avec des **carrés**. On prend la racine une seule fois, à la toute fin.
:::

### La demi-vie d'un choc

Avec un GARCH, l'écart à la variance de long terme est multiplié chaque jour par α + β. Combien de jours pour en effacer la **moitié** (*half-life*) ?

$$ (\alpha+\beta)^t = 0{,}5 \quad\Rightarrow\quad t = \frac{\ln 0{,}5}{\ln(\alpha+\beta)} $$

| Persistance α + β | Demi-vie |
|:-----------------:|:--------:|
| 0,90 | {{= ln(0.5)/ln(0.9) ; 0}} jours |
| 0,97 | {{= ln(0.5)/ln(0.97) ; 0}} jours |
| 0,99 | {{= ln(0.5)/ln(0.99) ; 0}} jours |

Entre 0,97 et 0,99, la différence paraît ridicule. Elle triple la durée de l'orage.

### Une corrélation qui bouge

{{let xcov = 0.95*0.6*0.01*0.015+0.05*-0.02*-0.03}}
{{let xvx = 0.95*0.01**2+0.05*0.02**2}}
{{let xvy = 0.95*0.015**2+0.05*0.03**2}}
Deux actions, de volatilités 1 % et 1,5 %, et de corrélation 0,6. Hier : −2 % et −3 %. Avec λ = 0,95 :

1. covariance d'hier : 0,6 × 0,01 × 0,015 = 0,00009 ; nouvelle : 0,95 × 0,00009 + 0,05 × 0,0006 = **{{= xcov ; 7}}** ;
2. nouvelles variances : {{= xvx ; 6}} et {{= xvy ; 7}} ;
3. corrélation : {{= xcov ; 7}} ÷ √({{= xvx ; 6}} × {{= xvy ; 7}}) = **{{= xcov/sqrt(xvx*xvy) ; 3}}**.

Un seul mauvais jour partagé, et la corrélation a déjà grimpé. Imaginez trente mauvais jours de suite.

### À l'examen

{{drill:ch32}}

::: summary
- Fenêtre simple : effet **fantôme**.
- **EWMA** : σ² = λσ² + (1 − λ)r². Pas de retour à la moyenne. λ = 0,94 chez RiskMetrics.
- **GARCH** : ω + αr² + βσ². Long terme **ω ÷ (1 − α − β)**. Persistance **α + β**.
- La prévision glisse vers V~L~ : √T se trompe quand la volatilité est loin de sa moyenne.
- **Implicite** : tirée du prix des options, elle regarde l'avenir.
- On travaille sur des **variances**, et l'on prend la racine à la fin. Demi-vie : **ln 0,5 ÷ ln(α + β)**.
:::
