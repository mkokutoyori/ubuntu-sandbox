## La volatilité, cette girouette

La VaR de Malik supposait une volatilité de 0,52 %. Mais laquelle ? Celle de l'an dernier ? Celle d'hier ? En mars, les marchés dormaient. En octobre, ils hurlaient.

### Le problème de la fenêtre

La méthode simple : l'écart type des *m* derniers jours, tous de même poids (*equal weighting*, moyenne mobile). Son défaut est comique : un krach survenu il y a 250 jours pèse de tout son poids aujourd'hui, et **disparaît** demain. La volatilité chute d'un coup, sans que rien ne se soit passé. C'est l'effet **fantôme** (*ghosting*).

Il vaut mieux que le passé s'efface **doucement**.

### EWMA : le souvenir qui s'estompe

Chaque soir, Inès corrige un peu son estimation de la veille. Elle garde 94 % de ce qu'elle croyait hier, et accorde 6 % à ce qu'elle vient de voir. Demain, ces 6 % n'en pèseront plus que 94 %, et ainsi de suite : une vieille journée s'efface sans jamais disparaître d'un coup. C'est la **moyenne mobile à pondération exponentielle** (*exponentially weighted moving average*, **EWMA**). La part gardée se note λ :

$$ \sigma_n^2 = \lambda\,\sigma_{n-1}^2 + (1-\lambda)\,r_{n-1}^2 $$

La variance d'aujourd'hui est un mélange de la variance d'hier et du rendement d'hier au carré. Les poids des jours passés décroissent d'un facteur λ. RiskMetrics a rendu célèbre la valeur λ = **0,94** pour des données quotidiennes.

Volatilité estimée hier : 1 %. Rendement d'hier : −3 %. Nouvelle variance : 0,94 × 0,01² + 0,06 × 0,03² = 1,48 × 10^−4^. Volatilité : **1,22 %**. Elle a sursauté.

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

Avec ω = 0,000003, α = 0,07, β = 0,90 : V~L~ = 0,000003 ÷ 0,03 = 0,0001, soit une volatilité de long terme de **1,0 %** par jour. Si la volatilité d'hier était de 1,5 % et le rendement d'hier de 2 % : σ² = 0,000003 + 0,07 × 0,0004 + 0,90 × 0,000225 = 0,0002335, soit **1,53 %**.

La prévision à *t* jours glisse vers V~L~ :

$$ E(\sigma_{n+t}^2) = V_L + (\alpha+\beta)^t\,(\sigma_n^2 - V_L) $$

Dans dix jours : 0,0001 + 0,97¹⁰ × (0,0002335 − 0,0001) = 0,0001984, soit **1,41 %**. On redescend, sans se presser.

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
| Poids | 6,00 % | 3,44 % | 1,00 % | 0,06 % |

Au bout de 75 jours, il ne reste presque rien. Et la somme de tous les poids fait 1.

<figure><img src="figures/fantome.svg" alt="Volatilité estimée par une fenêtre mobile et par l'EWMA après un choc"/><figcaption>Un seul mauvais jour : la fenêtre l'oublie d'un coup, l'EWMA doucement</figcaption></figure>

### Trois jours, pas à pas

Volatilité de départ : 1 %. Rendements : −1,8 %, +0,4 %, +2,5 %. λ = 0,94.

| Jour | Rendement | Variance (× 10^−4^) | Volatilité |
|:----:|:---------:|:-------------------:|:----------:|
| 0 | | 1,000 | 1,00 % |
| 1 | −1,8 % | 1,134 | 1,07 % |
| 2 | +0,4 % | 1,076 | 1,04 % |
| 3 | +2,5 % | 1,386 | 1,18 % |

La volatilité monte sur les grands jours, dans un sens **comme dans l'autre**, et redescend quand il ne se passe rien.

::: error
Mélanger les volatilités au lieu des variances : 0,94 × 1 % + 0,06 × 1,8 %. Les formules EWMA et GARCH ne travaillent qu'avec des **carrés**. On prend la racine une seule fois, à la toute fin.
:::

### La demi-vie d'un choc

Avec un GARCH, l'écart à la variance de long terme est multiplié chaque jour par α + β. Combien de jours pour en effacer la **moitié** (*half-life*) ?

$$ (\alpha+\beta)^t = 0{,}5 \quad\Rightarrow\quad t = \frac{\ln 0{,}5}{\ln(\alpha+\beta)} $$

| Persistance α + β | Demi-vie |
|:-----------------:|:--------:|
| 0,90 | 7 jours |
| 0,97 | 23 jours |
| 0,99 | 69 jours |

Entre 0,97 et 0,99, la différence paraît ridicule. Elle triple la durée de l'orage.

### Une corrélation qui bouge

Deux actions, de volatilités 1 % et 1,5 %, et de corrélation 0,6. Hier : −2 % et −3 %. Avec λ = 0,95 :

1. covariance d'hier : 0,6 × 0,01 × 0,015 = 0,00009 ; nouvelle : 0,95 × 0,00009 + 0,05 × 0,0006 = **0,0001155** ;
2. nouvelles variances : 0,000115 et 0,0002587 ;
3. corrélation : 0,0001155 ÷ √(0,000115 × 0,0002587) = **0,670**.

Un seul mauvais jour partagé, et la corrélation a déjà grimpé. Imaginez trente mauvais jours de suite.

### À l'examen

::: exam-question
**Question 1.** Avec un modèle EWMA (λ = 0,96), la volatilité estimée hier était de 1,8 %, et le rendement d'hier de 0,5 %. Quelle est la nouvelle volatilité ?

**A.** 0,61 %\
**B.** 1,77 %\
**C.** 1,80 %\
**D.** 1,75 %
:::

::: exam-question
**Question 2.** Un modèle GARCH(1,1) a pour paramètres ω = 0,000004, α = 0,08 et β = 0,87. Quelle est la volatilité quotidienne de long terme ?

**A.** 0,21 %\
**B.** 0,008 %\
**C.** 0,89 %\
**D.** 0,55 %
:::

::: exam-question
**Question 3.** Dans un modèle EWMA de paramètre λ = 0,9, quel est le poids du rendement au carré observé il y a trois jours ?

**A.** 10,00 %\
**B.** 81,00 %\
**C.** 7,29 %\
**D.** 8,10 %
:::

::: exam-question
**Question 4.** Un GARCH(1,1) a α = 0,06 et β = 0,90. En combien de jours environ un choc de variance perd-il la moitié de son effet ?

**A.** 17\
**B.** 2\
**C.** 7\
**D.** 25
:::

::: exam-answer
**Question 1, réponse B** *(V3)*. √(0,96 × 0,018² + 0,04 × 0,005²) : un jour calme la fait légèrement baisser.

**A** : Les deux poids sont inversés.\
**C** : La volatilité change dès qu'un rendement différent est observé.\
**D** : La moyenne se fait sur les variances, pas sur les volatilités.
:::

::: exam-answer
**Question 2, réponse C** *(V3)*. La variance de long terme est ω ÷ (1 − α − β) = 0,000004 ÷ 0,05. On en prend la racine pour obtenir une volatilité.

**A** : Le dénominateur est 1 − α − β, et non α + β.\
**B** : C'est la variance : il manque la racine carrée.\
**D** : Le dénominateur est 1 − α − β, et non 1 − β.
:::

::: exam-answer
**Question 3, réponse D** *(V3)*. Le poids part de 1 − λ = 0,1 pour hier, puis perd 10 % par jour : 0,1 × 0,9².

**A** : C'est le poids du dernier rendement.\
**B** : 0,9² est la partie qui décroît ; il manque le poids de départ, 1 − λ.\
**C** : L'exposant est i − 1 = 2, et non 3.
:::

::: exam-answer
**Question 4, réponse A** *(V3)*. Chaque jour, il reste 0,06 + 0,90 = 96 % du choc. On cherche t tel que 0,96^t^ = 0,5, soit ln 0,5 ÷ ln 0,96.

**B** : Avec une persistance de 0,96, l'oubli est bien plus lent.\
**C** : La persistance est α + β, pas β seul.\
**D** : C'est la durée de vie moyenne, 1 ÷ (1 − 0,96), et non la demi-vie.
:::

::: summary
- Fenêtre simple : effet **fantôme**.
- **EWMA** : σ² = λσ² + (1 − λ)r². Pas de retour à la moyenne. λ = 0,94 chez RiskMetrics.
- **GARCH** : ω + αr² + βσ². Long terme **ω ÷ (1 − α − β)**. Persistance **α + β**.
- La prévision glisse vers V~L~ : √T se trompe quand la volatilité est loin de sa moyenne.
- **Implicite** : tirée du prix des options, elle regarde l'avenir.
- On travaille sur des **variances**, et l'on prend la racine à la fin. Demi-vie : **ln 0,5 ÷ ln(α + β)**.
:::
