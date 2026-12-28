## Les séries temporelles : hier annonce-t-il demain ?

Une régression ordinaire se moque de l'ordre des données. Une **série temporelle** (*time series*), non : le chiffre de mars vient après celui de février, et lui ressemble peut-être.

### D'abord, la stationnarité

Une série est **stationnaire** (*covariance stationary*) quand ses propriétés ne changent pas au cours du temps :

1. une **moyenne** constante et finie ;
2. une **variance** constante et finie ;
3. une covariance entre deux dates qui ne dépend que de l'**écart** entre elles, pas de la date.

Le **cours** d'une action n'est pas stationnaire : il erre. Son **rendement** l'est à peu près. C'est pour cela que l'on étudie toujours les rendements.

L'**autocorrélation** (*autocorrelation function*, **ACF**) d'ordre *h* est la corrélation entre la série et elle-même, *h* périodes plus tôt. L'autocorrélation **partielle** (**PACF**) mesure la même chose, une fois retiré l'effet des dates intermédiaires.

La série la plus ennuyeuse du monde est le **bruit blanc** (*white noise*) : moyenne nulle, variance constante, aucune autocorrélation. C'est aussi le but de tout modèle : si les **résidus** sont un bruit blanc, il n'y a plus rien à apprendre.

### AR : la mémoire du niveau

Un modèle **autorégressif** (*autoregressive*) d'ordre 1, AR(1) :

$$ Y_t = \delta + \phi\,Y_{t-1} + \varepsilon_t $$

Aujourd'hui dépend d'hier. Il est stationnaire si **|φ| < 1**. Sa moyenne de long terme et sa variance sont alors :

$$ \mu = \frac{\delta}{1-\phi} \qquad \text{Var}(Y) = \frac{\sigma_\varepsilon^2}{1-\phi^2} $$

Avec δ = 0,6 et φ = 0,7, la moyenne vaut 0,6 ÷ 0,3 = **{{= 0.6/0.3 ; 0}}**. Si Y vaut 5 aujourd'hui, la prévision de demain est 0,6 + 0,7 × 5 = **{{= 0.6+3.5 ; 1}}**, puis {{= 0.6+0.7*4.1 ; 2}}, puis {{= 0.6+0.7*3.47 ; 2}}… On glisse vers 2. C'est le **retour à la moyenne** (*mean reversion*), à la vitesse φ^h^.

### MA : la mémoire des surprises

Un modèle **à moyenne mobile** (*moving average*), MA(1) :

$$ Y_t = \mu + \varepsilon_t + \theta\,\varepsilon_{t-1} $$

Cette fois, on se souvient de la **surprise** d'hier, et on l'oublie tout à fait après-demain. Un MA est **toujours** stationnaire.

Pour reconnaître le modèle, on regarde les deux fonctions :

| Modèle | ACF | PACF |
|--------|-----|------|
| **AR(p)** | décroît peu à peu | **s'arrête** net après *p* |
| **MA(q)** | **s'arrête** net après *q* | décroît peu à peu |
| **ARMA(p, q)** | décroît | décroît |

::: remember
**AR : la partielle coupe. MA : l'autocorrélation coupe.**
:::

On mélange les deux dans un **ARMA**. Pour choisir le nombre de termes, deux **critères d'information** : l'**AIC** et le **BIC**. On prend le modèle au critère le plus **petit**. Le BIC punit plus durement la complexité.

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

La meilleure prévision de demain est… aujourd'hui. Les chocs ne s'effacent jamais, et la variance grandit avec le temps. Le remède est de **différencier** : étudier Y~t~ − Y~t−1~, qui est stationnaire.

Pour détecter une racine unitaire, on utilise le test **ADF** (*augmented Dickey-Fuller*). Son hypothèse nulle est : « **il y a** une racine unitaire ». Rejeter est donc la bonne nouvelle.

::: error
Régresser le cours d'une action sur le nombre de naissances de cigognes : R² de 0,9 ! Deux marches aléatoires sans aucun rapport semblent souvent liées. C'est la **régression fallacieuse** (*spurious regression*). On travaille donc sur les différences.
:::

### À l'examen

{{drill:ch16}}

::: summary
- **Stationnaire** : moyenne, variance et autocovariances ne dépendent pas de la date.
- **AR(1)** : stationnaire si |φ| < 1, moyenne δ ÷ (1 − φ), retour à la moyenne. **MA** : toujours stationnaire.
- La **PACF** coupe pour un AR, l'**ACF** coupe pour un MA. AIC et BIC : le plus petit gagne.
- *k* saisons : **k − 1** variables muettes avec une constante.
- Racine unitaire : **différencier**. Test **ADF** : H~0~ = racine unitaire.
:::
