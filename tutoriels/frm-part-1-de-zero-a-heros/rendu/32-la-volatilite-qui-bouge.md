## La volatilité, cette girouette

La VaR de Malik supposait une volatilité de 0,52 %. Mais laquelle ? Celle de l'an dernier ? Celle d'hier ? En mars, les marchés dormaient. En octobre, ils hurlaient.

### Le problème de la fenêtre

La méthode simple : l'écart type des *m* derniers jours, tous de même poids (*equal weighting*, moyenne mobile). Son défaut est comique : un krach survenu il y a 250 jours pèse de tout son poids aujourd'hui, et **disparaît** demain. La volatilité chute d'un coup, sans que rien ne se soit passé. C'est l'effet **fantôme** (*ghosting*).

Il vaut mieux que le passé s'efface **doucement**.

### EWMA : le souvenir qui s'estompe

La **moyenne mobile à pondération exponentielle** (*exponentially weighted moving average*, **EWMA**) :

$$ \sigma_n^2 = \lambda\,\sigma_{n-1}^2 + (1-\lambda)\,r_{n-1}^2 $$

La variance d'aujourd'hui est un mélange de la variance d'hier et du rendement d'hier au carré. Les poids des jours passés décroissent d'un facteur λ. RiskMetrics a rendu célèbre la valeur λ = **0,94** pour des données quotidiennes.

Volatilité estimée hier : 1 %. Rendement d'hier : −3 %. Nouvelle variance : 0,94 × 0,01² + 0,06 × 0,03² = 1,48 × 10^−4^. Volatilité : **1,22 %**. Elle a sursauté.

- λ élevé : beaucoup de mémoire, peu de réactivité ;
- λ faible : nerveux.

::: warning
Le signe du rendement ne compte pas : il est au carré. +3 % aurait donné la même chose.
:::

### GARCH(1,1) : le retour à la normale

$$ \sigma_n^2 = \omega + \alpha\,r_{n-1}^2 + \beta\,\sigma_{n-1}^2 $$

C'est EWMA, plus une **attraction** vers une variance de long terme :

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

- **pondération par l'âge** (*age-weighted*) : les jours récents comptent plus ;
- **pondération par la volatilité** (*volatility-weighted*) : un rendement de −2 % un jour calme (volatilité 1 %) devient −4 % si la volatilité est de 2 % aujourd'hui.

Et les **changements de régime** (*regime switching*) expliquent les queues épaisses : le marché passe d'un monde calme à un monde agité. Dans chacun, tout est presque normal. C'est le mélange de lois du chapitre 12.

### La volatilité implicite

Toutes ces méthodes regardent le passé. Il en existe une qui regarde devant : prendre le **prix** d'une option sur le marché, et chercher quelle volatilité l'explique. C'est la **volatilité implicite** (*implied volatility*). L'indice **VIX** la résume pour les options à un mois sur le S&P 500.

### Et la corrélation ?

Même recette. En EWMA :

$$ cov_n = \lambda\,cov_{n-1} + (1-\lambda)\,x_{n-1}\,y_{n-1} $$

puis on divise par les deux volatilités, calculées avec le **même** λ. Et n'oubliez pas la leçon de LTCM : en période de crise, les corrélations **montent**.

### À l'examen

::: exam-question
**Question 1.** Avec un modèle EWMA (λ = 0,96), la volatilité estimée hier était de 1,8 %, et le rendement d'hier de 0,5 %. Quelle est la nouvelle volatilité ?

**A.** 1,75 %\
**B.** 1,77 %\
**C.** 1,80 %\
**D.** 0,61 %
:::

::: exam-question
**Question 2.** Un modèle GARCH(1,1) a pour paramètres ω = 0,000004, α = 0,08 et β = 0,87. Quelle est la volatilité quotidienne de long terme ?

**A.** 0,89 %\
**B.** 0,008 %\
**C.** 0,21 %\
**D.** 0,55 %
:::

::: exam-answer
**Question 1, réponse B** *(V3)*. √(0,96 × 0,018² + 0,04 × 0,005²) : un jour calme la fait légèrement baisser.

**A** : La moyenne se fait sur les variances, pas sur les volatilités.\
**C** : La volatilité change dès qu'un rendement différent est observé.\
**D** : Les deux poids sont inversés.
:::

::: exam-answer
**Question 2, réponse A** *(V3)*. √(0,000004 ÷ 0,05).

**B** : C'est la variance : il manque la racine carrée.\
**C** : Le dénominateur est 1 − α − β, et non α + β.\
**D** : Le dénominateur est 1 − α − β, et non 1 − β.
:::

::: summary
- Fenêtre simple : effet **fantôme**.
- **EWMA** : σ² = λσ² + (1 − λ)r². Pas de retour à la moyenne. λ = 0,94 chez RiskMetrics.
- **GARCH** : ω + αr² + βσ². Long terme **ω ÷ (1 − α − β)**. Persistance **α + β**.
- La prévision glisse vers V~L~ : √T se trompe quand la volatilité est loin de sa moyenne.
- **Implicite** : tirée du prix des options, elle regarde l'avenir.
:::
