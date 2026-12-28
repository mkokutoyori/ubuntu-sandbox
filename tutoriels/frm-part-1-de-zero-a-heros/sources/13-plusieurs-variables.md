## Plusieurs variables à la fois

Une variable, c'est un musicien. Un portefeuille, c'est un orchestre. Ce qui compte n'est plus seulement comment chacun joue, mais s'ils jouent **ensemble**.

### Tables conjointes

Voici les probabilités du rendement d'une action (X) et de l'état de l'économie (Y) :

| | X = −10 % | X = +5 % | X = +20 % | **Total** |
|---|:---:|:---:|:---:|:---:|
| **Récession** | 0,15 | 0,05 | 0 | **0,20** |
| **Croissance** | 0,05 | 0,45 | 0,30 | **0,80** |
| **Total** | **0,20** | **0,50** | **0,30** | **1** |

- L'intérieur est la loi **conjointe** (*joint*).
- Les totaux sont les lois **marginales** (*marginal*). Elles sont dans la marge, d'où leur nom.
- Une ligne divisée par son total est une loi **conditionnelle** (*conditional*). En récession : 0,75, 0,25 et 0.

L'**espérance conditionnelle** en récession vaut 0,75 × (−10) + 0,25 × 5 = **{{= -7.5+1.25 ; 2}} %**. En croissance : **{{= (0.05*-10+0.45*5+0.3*20)/0.8 ; 2}} %**. Et la moyenne de tout cela : **{{= -2+2.5+6 ; 1}} %**.

X et Y sont **indépendants** seulement si **chaque** case est le produit de ses totaux. Ici, 0,20 × 0,20 = 0,04, et non 0,15. Ils ne le sont pas.

### Covariance et corrélation

$$ \text{Cov}(X,Y) = E(XY) - E(X)E(Y) \qquad \rho = \frac{\text{Cov}(X,Y)}{\sigma_X\,\sigma_Y} $$

La **covariance** dit si les deux variables bougent dans le même sens. Son défaut : son unité est incompréhensible. La **corrélation** la ramène entre −1 et +1.

Pour une somme pondérée :

$$ \text{Var}(aX+bY) = a^2\sigma_X^2 + b^2\sigma_Y^2 + 2ab\,\text{Cov}(X,Y) $$

Vous reconnaissez la formule du portefeuille du chapitre 6. Pour une **différence** X − Y, le dernier terme devient **négatif** : une forte corrélation réduit le risque d'une couverture.

::: error
« La corrélation est nulle, donc les deux variables sont indépendantes. » Non ! Prenez X = −1, 0 ou 1, et Y = X². Y est **entièrement** déterminé par X, et pourtant leur corrélation est zéro. La corrélation ne voit que les relations **linéaires**.
:::

L'inverse est vrai : l'indépendance entraîne une corrélation nulle. Seule exception agréable : pour deux variables qui suivent **ensemble** une loi normale, corrélation nulle et indépendance se valent.

### Variables i.i.d.

Vous lirez souvent *i.i.d.* : **indépendantes et identiquement distribuées** (*independent and identically distributed*). Comme des lancers successifs du même dé. Dans ce cas, pour une somme de *n* variables :

$$ E(\text{somme}) = n\mu \qquad \text{Var}(\text{somme}) = n\sigma^2 \qquad \sigma(\text{somme}) = \sqrt{n}\,\sigma $$

Et voilà d'où venait la **règle de la racine du temps** du chapitre 2 : les rendements quotidiens sont supposés i.i.d. Si les jours se ressemblent trop (corrélation positive d'un jour à l'autre), la vraie volatilité est **plus grande** que ce que donne la règle.

### À l'examen

{{drill:ch13}}

::: summary
- **Conjointe** à l'intérieur, **marginales** dans la marge, **conditionnelle** = ligne ÷ total.
- Indépendance : **toutes** les cases sont des produits.
- ρ = Cov ÷ (σ~X~σ~Y~), entre −1 et +1. Corrélation nulle **n'implique pas** indépendance.
- Var(X − Y) : le terme de covariance est **soustrait**.
- i.i.d. : la variance grandit comme **n**, l'écart type comme **√n**.
:::
