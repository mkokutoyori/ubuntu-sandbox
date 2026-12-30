## Les séries temporelles : hier annonce-t-il demain ?

Une régression ordinaire se moque de l'ordre des données. Une **série temporelle** (*time series*), non : le chiffre de mars vient après celui de février, et lui ressemble peut-être.

### D'abord, la stationnarité

Une série est **stationnaire** (*covariance stationary*) quand ses propriétés ne changent pas au cours du temps :

1. une **moyenne** constante et finie ;
2. une **variance** constante et finie ;
3. une covariance entre deux dates qui ne dépend que de l'**écart** entre elles, pas de la date.

La température de votre ville est à peu près stationnaire d'un siècle à l'autre : on sait dire ce qu'est un mois de mars normal. Le **cours** d'une action ne l'est pas : il erre, et une valeur « normale » de 1990 n'a plus aucun sens aujourd'hui. Son **rendement** l'est à peu près. C'est pour cela que l'on étudie toujours les rendements.

La température d'aujourd'hui ressemble à celle d'hier. Et à celle d'avant-hier ? Aussi, un peu moins. La corrélation entre la série et elle-même, *h* périodes plus tôt, s'appelle l'**autocorrélation** d'ordre *h* (*autocorrelation function*, **ACF**).

Mais avant-hier compte-t-il vraiment **par lui-même** ? Peut-être ne ressemble-t-il à aujourd'hui que parce qu'il ressemble à hier. Si l'on retire ce qui passe par les jours intermédiaires, il reste l'effet direct : c'est l'autocorrélation **partielle** (*partial autocorrelation function*, **PACF**).

La série la plus ennuyeuse du monde est le **bruit blanc** (*white noise*) : moyenne nulle, variance constante, aucune autocorrélation. C'est aussi le but de tout modèle : si les **résidus** sont un bruit blanc, il n'y a plus rien à apprendre.

### AR : la mémoire du niveau

Un modèle **autorégressif** (*autoregressive*) d'ordre 1, AR(1) :

$$ Y_t = \delta + \phi\,Y_{t-1} + \varepsilon_t $$

Aujourd'hui dépend d'hier. Il est stationnaire si **|φ| < 1**. Sa moyenne de long terme et sa variance sont alors :

$$ \mu = \frac{\delta}{1-\phi} \qquad \text{Var}(Y) = \frac{\sigma_\varepsilon^2}{1-\phi^2} $$

Avec δ = 0,6 et φ = 0,7, la moyenne vaut 0,6 ÷ 0,3 = **2**. Si Y vaut 5 aujourd'hui, la prévision de demain est 0,6 + 0,7 × 5 = **4,1**, puis 3,47, puis 3,03… On glisse vers 2. C'est le **retour à la moyenne** (*mean reversion*), à la vitesse φ^h^.

### MA : la mémoire des surprises

Une grève surprise ferme une usine lundi. Mardi, on rattrape une partie du retard. Mercredi, tout est oublié. Ce n'est plus le **niveau** d'hier qui compte, mais sa **surprise**. C'est un modèle **à moyenne mobile** (*moving average*), ici d'ordre 1, noté MA(1) :

$$ Y_t = \mu + \varepsilon_t + \theta\,\varepsilon_{t-1} $$

Cette fois, on se souvient de la **surprise** d'hier, et on l'oublie tout à fait après-demain. Un MA est **toujours** stationnaire.

Pour reconnaître le modèle, on regarde les deux fonctions. Un MA(1) oublie tout après une période : son autocorrélation tombe donc à zéro d'un coup. Dans un AR(1), seul hier agit directement ; avant-hier n'agit qu'à travers hier. C'est donc la **partielle** qui tombe à zéro après un retard.

| Modèle | ACF | PACF |
|--------|-----|------|
| **AR(p)** | décroît peu à peu | **s'arrête** net après *p* |
| **MA(q)** | **s'arrête** net après *q* | décroît peu à peu |
| **ARMA(p, q)** | décroît | décroît |

::: remember
**AR : la partielle coupe. MA : l'autocorrélation coupe.**
:::

Un modèle peut avoir les deux mémoires à la fois : c'est un **ARMA**. Mais combien de termes faut-il ? Un de plus colle toujours un peu mieux aux données, même s'il est inutile. On fait donc payer une amende par terme ajouté. Deux barèmes existent, les **critères d'information** **AIC** et **BIC**. On garde le modèle au total le plus **petit**. L'amende du BIC est la plus lourde.

Et pour vérifier que les résidus sont bien un bruit blanc, un test sur plusieurs autocorrélations à la fois : **Box-Pierce** ou **Ljung-Box** (préféré quand l'échantillon est petit). Leur statistique suit un khi-deux.

### Quand la série n'est pas stationnaire

Trois causes, trois traitements :

**1. Une tendance** (*trend*). La série monte régulièrement. Linéaire : Y~t~ = δ~0~ + δ~1~t + ε~t~. Si elle grandit d'un **pourcentage** constant, on prend le logarithme (*log-linear trend*). On retire la tendance, et on étudie le reste.

**2. Une saison** (*seasonality*). La Banque Tamarin prête plus en septembre. On ajoute des **variables muettes** (*dummy variables*), égales à 1 le mois concerné et à 0 sinon.

::: warning
Pour douze mois, **onze** variables muettes et une constante. Avec douze, elles s'additionnent en une constante, et la régression s'effondre. C'est le **piège des variables muettes** (*dummy variable trap*), un grand classique.
:::

**3. Une racine unitaire** (*unit root*). C'est le cas φ = 1 : la **marche aléatoire** (*random walk*).

$$ Y_t = Y_{t-1} + \varepsilon_t $$

Un promeneur ivre fait à chaque seconde un pas à gauche ou à droite, au hasard. Où sera-t-il dans une minute ? La meilleure prévision est… là où il se trouve. S'il a été poussé de trois mètres, rien ne le ramène : les chocs ne s'effacent jamais. Et plus on attend, plus il peut être loin : la variance grandit avec le temps.

Sa **position** est imprévisible, mais ses **pas** se ressemblent tous. Le remède est donc d'étudier les pas, Y~t~ − Y~t−1~, qui sont stationnaires. Cela s'appelle **différencier**.

Comment savoir si une série se promène ainsi ? On cherche une force de rappel : après un niveau très haut, redescend-elle en général ? C'est l'idée du test **ADF** (*augmented Dickey-Fuller*). Son hypothèse nulle est : « **il y a** une racine unitaire », donc aucun rappel. Rejeter est la bonne nouvelle.

::: error
Régresser le cours d'une action sur le nombre de naissances de cigognes : R² de 0,9 ! Deux marches aléatoires sans aucun rapport semblent souvent liées. C'est la **régression fallacieuse** (*spurious regression*). On travaille donc sur les différences.
:::

### AIC contre BIC : le match

Les deux critères partent de la variance des résidus, et ajoutent une amende par coefficient :

$$ AIC = T\,\ln(\hat{\sigma}^2) + 2k \qquad BIC = T\,\ln(\hat{\sigma}^2) + k\,\ln(T) $$

Avec 100 observations :

| Coefficients | Variance des résidus | AIC | BIC |
|:------------:|:--------------------:|:---:|:---:|
| 1 | 1,10 | 11,53 | **14,14** |
| 2 | 1,06 | **9,83** | 15,04 |
| 4 | 1,02 | 9,98 | 20,40 |

L'AIC choisit deux coefficients, le BIC un seul. L'amende du BIC est de ln(100) = 4,6 par coefficient, au lieu de 2. Dès que l'on a plus de 7 observations, le BIC est le plus sévère. Il est aussi le seul des deux à retrouver le vrai modèle quand les données deviennent innombrables.

### Prévoir, et dire de combien on se trompe

Une prévision sans marge d'erreur est une opinion. Pour un AR(1), l'incertitude grandit avec l'horizon, puis se stabilise :

$$ \text{Var}_h = \sigma_\varepsilon^2\,\left(1 + \phi^2 + \phi^4 + \dots + \phi^{2(h-1)}\right) $$

Notre série (δ = 0,6, φ = 0,7) avec un choc d'écart type 0,5. Si Y vaut 5 aujourd'hui :

- demain : 4,1 ± 1,96 × 0,50, soit de 3,12 à 5,08 ;
- après-demain : 3,47 ± 1,96 × 0,61, soit de 2,27 à 4,67 ;
- très loin : 2 ± 1,96 × 0,70. On ne sait plus rien, sauf la moyenne.

Pour une **marche aléatoire**, φ = 1 : la somme ne s'arrête jamais, et la variance vaut h × σ². L'intervalle s'ouvre comme un entonnoir, pour toujours.

### Reconnaître un modèle à ses autocorrélations

- **AR(1)** : l'autocorrélation d'ordre *h* vaut φ^h^. Avec 0,7 : 0,70, 0,49, 0,34… Avec φ **négatif**, elle change de signe à chaque pas.
- **MA(1)** : l'autocorrélation d'ordre 1 vaut θ ÷ (1 + θ²), et toutes les autres **zéro**. Avec θ = 0,5 : 0,40, puis plus rien.

Une conséquence jolie : une MA(1) ne peut jamais avoir une première autocorrélation supérieure à 0,5. Si l'énoncé vous en donne 0,8, ce n'en est pas une.

### L'opérateur retard

Une notation courte vous attend dans les énoncés : l'**opérateur retard** (*lag operator*) L recule d'une période.

$$ L\,Y_t = Y_{t-1} \qquad L^2\,Y_t = Y_{t-2} $$

Appliqué à une constante, il ne fait rien. Un AR(1) s'écrit alors (1 − φL) Y~t~ = δ + ε~t~. L'intérêt : ces polynômes se manipulent comme en algèbre. En « divisant » par (1 − φL), on découvre qu'un AR(1) stationnaire est une somme de **toutes** les surprises passées, avec des poids 1, φ, φ², φ³… Avec φ = 0,7, une surprise d'il y a cinq périodes compte encore pour **0,168**.

La saison se note de la même façon : pour des données mensuelles, (1 − φL^12^) relie ce mois au même mois de l'an passé.

### À l'examen

::: exam-question
**Question 1.** Une série suit Y~t~ = 1,2 + 0,6 Y~t−1~ + ε~t~. Aujourd'hui, Y vaut 8. Quelle est la prévision à deux périodes ?

**A.** 2,88\
**B.** 4,80\
**C.** 6,00\
**D.** 3,00
:::

::: exam-question
**Question 2.** L'autocorrélation d'une série décroît lentement, et son autocorrélation partielle devient nulle après le deuxième retard. Quel modèle essayer en premier ?

**A.** Un ARMA(2, 2).\
**B.** Un MA(2).\
**C.** Un bruit blanc.\
**D.** Un AR(2).
:::

::: exam-question
**Question 3.** Un processus MA(1) a un coefficient θ de 0,4. Que valent ses deux premières autocorrélations ?

**A.** 0,345 puis 0\
**B.** 0,400 puis 0\
**C.** 0,345 puis 0,119\
**D.** 0,400 puis 0,160
:::

::: exam-question
**Question 4.** Une marche aléatoire sans dérive a des chocs quotidiens d'écart type 2. Elle vaut 100 aujourd'hui. Quelles sont la prévision à 9 jours et son écart type ?

**A.** 0 et 6\
**B.** 100 et 2\
**C.** 100 et 6\
**D.** 100 et 18
:::

::: exam-question
**Question 5.** Un AR(1) stationnaire s'écrit (1 − 0,5L)Y~t~ = 3 + ε~t~, où L est l'opérateur retard. Quelle est sa moyenne de long terme ?

**A.** 6,0\
**B.** 3,0\
**C.** 2,0\
**D.** 1,5
:::

::: exam-answer
**Question 1, réponse B** *(Q10)*. À une période : 1,2 + 0,6 × 8 = 6 ; à deux périodes : 1,2 + 0,6 × 6.

**A** : Ce calcul oublie la constante.\
**C** : C'est la prévision à une période.\
**D** : C'est la moyenne de long terme, atteinte bien plus tard.
:::

::: exam-answer
**Question 2, réponse D** *(Q10)*. L'autocorrélation partielle d'un AR s'arrête après son ordre.

**A** : Les deux fonctions décroîtraient peu à peu.\
**B** : C'est l'autocorrélation simple qui s'arrêterait après deux retards.\
**C** : Aucune autocorrélation ne serait significative.
:::

::: exam-answer
**Question 3, réponse A** *(Q10)*. θ ÷ (1 + θ²), puis plus rien.

**B** : Il faut diviser θ par 1 + θ².\
**C** : Une MA(1) oublie tout après une période.\
**D** : Ce sont celles d'un AR(1) de coefficient 0,4.
:::

::: exam-answer
**Question 4, réponse C** *(Q11)*. La meilleure prévision est la valeur du jour ; 2 × √9.

**A** : Une marche aléatoire ne revient pas vers zéro.\
**B** : L'incertitude d'une marche aléatoire grandit avec l'horizon.\
**D** : Les variances s'ajoutent, pas les écarts types.
:::

::: exam-answer
**Question 5, réponse A** *(Q10)*. 3 ÷ (1 − 0,5) : L laisse une constante inchangée.

**B** : C'est la constante δ, pas la moyenne.\
**C** : Le signe de φ a été inversé.\
**D** : On a multiplié par φ au lieu de diviser par 1 − φ.
:::

::: summary
- **Stationnaire** : moyenne, variance et autocovariances ne dépendent pas de la date.
- **AR(1)** : stationnaire si |φ| < 1, moyenne δ ÷ (1 − φ), retour à la moyenne. **MA** : toujours stationnaire.
- La **PACF** coupe pour un AR, l'**ACF** coupe pour un MA. AIC et BIC : le plus petit gagne.
- *k* saisons : **k − 1** variables muettes avec une constante.
- Racine unitaire : **différencier**. Test **ADF** : H~0~ = racine unitaire.
- AR(1) : autocorrélation **φ^h^**. MA(1) : **θ ÷ (1 + θ²)**, puis zéro. Le BIC punit de ln(T) par coefficient, l'AIC de 2.
:::
