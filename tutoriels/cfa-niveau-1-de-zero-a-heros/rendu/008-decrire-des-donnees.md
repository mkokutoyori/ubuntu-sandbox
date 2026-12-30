## Décrire des données

Octave propose deux fonds. Tous les deux ont rapporté 6 % par an en moyenne. « C'est pareil », dit Théo. Voyons leurs dix dernières années avant de signer.


| Année | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|:-----:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Fonds A (%) | 5 | 7 | 6 | 4 | 8 | 6 | 7 | 5 | 6 | 6 |
| Fonds B (%) | 22 | −15 | 18 | 9 | −20 | 31 | 12 | −8 | 16 | −5 |

La moyenne est la même. Le sommeil, non.

### Où est le centre ?

- La **moyenne** (*mean*) utilise toutes les valeurs, donc aussi les aberrantes.
- La **médiane** (*median*) est la valeur du milieu, une fois les données **triées**. Pour B : −20, −15, −8, −5, 9, 12, 16, 18, 22, 31. Avec dix valeurs, on prend la moyenne des 5ᵉ et 6ᵉ : **10,5 %**.
- Le **mode** (*mode*) est la valeur la plus fréquente. Pour A : 6.

La médiane se moque des extrêmes. Si l'année à 31 % avait fait 310 %, elle n'aurait pas bougé.

### Les quantiles

Un **quantile** découpe les données triées : **quartiles** (4 parts), **quintiles** (5), **déciles** (10), **percentiles** (100). Le programme utilise cette position :

$$ L_y = (n+1)\,\frac{y}{100} $$

Premier quartile de B : L~25~ = 11 × 0,25 = **2,75**. Entre la 2ᵉ valeur (−15) et la 3ᵉ (−8), aux trois quarts du chemin : −15 + 0,75 × 7 = **−9,75 %**.

Troisième quartile : L~75~ = 8,25, soit 18 + 0,25 × (22 − 18) = **19 %**. L'**écart interquartile** (*interquartile range*) vaut 19 − (−9,75) = 28,75. Un graphique en **boîte à moustaches** (*box and whisker plot*) dessine exactement ces nombres.

### Mesurer la dispersion

L'**étendue** (*range*) : maximum moins minimum. Pour B, 51 points. Deux valeurs seulement décident de tout.

L'**écart absolu moyen** (*mean absolute deviation*, MAD) : la distance moyenne au centre.

La **variance** et l'**écart type** (*variance*, *standard deviation*) : on élève les distances au carré, on fait la moyenne, puis on prend la racine.

$$ s^2 = \frac{\sum (X_i - \bar X)^2}{n-1} \qquad s = \sqrt{s^2} $$

```python
B = [22, -15, 18, 9, -20, 31, 12, -8, 16, -5]
n, m = len(B), sum(B) / len(B)
variance = sum((x - m) ** 2 for x in B) / (n - 1)
print("moyenne", m, "| MAD", round(sum(abs(x - m) for x in B) / n, 2),
      "| variance", round(variance, 1), "| écart type", round(variance ** 0.5, 2))
```

```text
moyenne 6.0 | MAD 14.4 | variance 289.3 | écart type 17.01
```

Pour A, l'écart type est de 1,15 %. Pour B, de 17,01 %. **Voilà** la différence entre les deux fonds. En finance, l'écart type d'un rendement s'appelle la **volatilité**.

::: question
Pourquoi diviser par n − 1 ?
:::

Parce que vous ne connaissez pas la vraie moyenne : vous l'avez estimée avec les mêmes données. Les points sont donc, par construction, un peu trop proches de **leur** moyenne. Diviser par n − 1 corrige ce biais. Si vous avez toute la **population**, divisez par n. Si vous avez un **échantillon**, par n − 1. À l'examen, c'est presque toujours l'échantillon.

Sur la BA II Plus : `2nd` `DATA`, entrez les valeurs, puis `2nd` `STAT`. `Sx` est l'écart type de l'échantillon, `σx` celui de la population.

### Ne compter que le mauvais côté

Une bonne surprise est-elle un risque ? Pas pour Camille. La **semi-déviation cible** (*target semideviation*, *downside deviation*) ne garde que les années **sous** un objectif.

$$ s_{cible} = \sqrt{\frac{\sum_{X_i \le c}(X_i - c)^2}{n-1}} $$

Pour B, avec un objectif de 0 % : les années −15, −20, −8 et −5 comptent. (225 + 400 + 64 + 25) ÷ 9 = 79,33, racine : **8,91 %**.

::: warning
Le numérateur ne garde que les mauvaises années, mais le dénominateur reste **n − 1** avec **toutes** les années. C'est le piège classique.
:::

### Comparer des choux et des carottes

Le **coefficient de variation** (*coefficient of variation*) rapporte la dispersion à la moyenne :

$$ CV = \frac{s}{\bar X} $$

A : 1,15 ÷ 6 = **0,19**. B : 17,01 ÷ 6 = **2,83**. Pour chaque point de rendement, B fait subir quinze fois plus de risque. Comme il n'a pas d'unité, on peut comparer des séries très différentes.

### La forme : asymétrie et queues épaisses

L'**asymétrie** (*skewness*) dit de quel côté traîne la queue.

- **Positive** : beaucoup de petites pertes, quelques gains énormes. Un billet de loterie. Alors mode < médiane < moyenne.
- **Négative** : beaucoup de petits gains, et parfois une catastrophe. Une assurance que l'on vend. Alors moyenne < médiane < mode.

L'**aplatissement** (*kurtosis*) mesure l'épaisseur des queues. La loi normale a un kurtosis de **3**. On parle donc d'**excès** de kurtosis (*excess kurtosis*) :

| Excès | Nom | Queues |
|:-----:|-----|--------|
| > 0 | leptokurtique (*fat-tailed*) | épaisses : les extrêmes sont plus fréquents |
| = 0 | mésokurtique | celles de la loi normale |
| < 0 | platykurtique (*thin-tailed*) | fines |

::: remember
Les rendements des actions ont souvent une asymétrie **négative** et un excès de kurtosis **positif** : plus de catastrophes que la loi normale n'en prévoit. Un modèle qui l'oublie sous-estime le pire.
:::

### Deux séries à la fois

La **covariance** dit si deux séries bougent ensemble ; son unité est incompréhensible. La **corrélation** la ramène entre −1 et +1.

$$ \rho_{XY} = \frac{Cov(X,Y)}{s_X\, s_Y} $$

Le marché fait 4, −2, 7, 1 et 5 %. Merisier fait 6, −5, 9, 2 et 3 %. Covariance : 17,25. Écarts types : 3,54 et 5,24. Corrélation : 17,25 ÷ (3,54 × 5,24) = **0,93**. Très liés.

- **+1** : une droite montante parfaite. **−1** : une droite descendante parfaite. **0** : aucun lien **linéaire**.

Trois mises en garde :

- la corrélation ne voit que les **droites**. Si Y = X², elle peut être nulle alors que Y dépend totalement de X ;
- une seule valeur aberrante peut la fabriquer ou la détruire ;
- **corrélation n'est pas causalité**. Les ventes de glaces et les noyades montent ensemble : c'est l'été. On parle de corrélation **fallacieuse** (*spurious*).

### À l'examen

::: exam-question
**Question 1.** Un fonds a rapporté 8 %, −4 %, 10 %, −6 % et 12 % en cinq ans. Quelle est sa semi-déviation avec une cible de 0 % ?

**A.** 8,37 %\
**B.** 3,61 %\
**C.** 7,21 %
:::

::: exam-question
**Question 2.** Une distribution de rendements a une asymétrie négative. Quel ordre observe-t-on en général ?

**A.** Moyenne < médiane < mode\
**B.** Mode < médiane < moyenne\
**C.** Moyenne = médiane = mode
:::

::: exam-question
**Question 3.** Le fonds X rapporte 9 % avec un écart type de 12 %. Le fonds Y rapporte 5 % avec un écart type de 6 %. Lequel fait supporter le moins de risque par unité de rendement ?

**A.** X, avec un coefficient de 0,75\
**B.** X, car son rendement est le plus élevé\
**C.** Y, avec un coefficient de 1,20
:::

::: exam-question
**Question 4.** Deux variables ont une corrélation nulle. Que peut-on en conclure ?

**A.** Il n'y a pas de relation linéaire entre elles.\
**B.** L'une des deux est constante.\
**C.** Elles sont indépendantes.
:::

::: exam-answer
**Question 1, réponse B** *(Q3)*. (16 + 36) ÷ (5 − 1), puis la racine.

**A** : C'est l'écart type complet, qui compte aussi les bonnes années.\
**C** : On a divisé par le nombre de mauvaises années moins un, au lieu de 4.
:::

::: exam-answer
**Question 2, réponse A** *(Q3)*. Les pertes extrêmes tirent la moyenne vers le bas.

**B** : C'est l'ordre d'une asymétrie positive, comme celle d'une loterie.\
**C** : C'est le cas d'une distribution symétrique à un seul sommet.
:::

::: exam-answer
**Question 3, réponse C** *(Q3)*. 6 ÷ 5 = 1,20, contre 12 ÷ 9 = 1,33 pour X.

**A** : On a divisé le rendement par le risque : c'est l'inverse.\
**B** : La question porte sur le risque par unité de rendement, pas sur le rendement.
:::

::: exam-answer
**Question 4, réponse A** *(Q3)*. Une relation courbe reste possible.

**B** : La corrélation d'une constante n'est pas nulle : elle n'est pas définie.\
**C** : L'indépendance entraîne une corrélation nulle, mais pas l'inverse.
:::

::: summary
- La médiane résiste aux extrêmes, la moyenne non. Position d'un quantile : (n + 1) × y ÷ 100.
- Échantillon : on divise par **n − 1**. L'écart type d'un rendement est sa **volatilité**.
- **Semi-déviation cible** : seulement les écarts sous la cible, mais toujours n − 1 au total.
- **CV** = écart type ÷ moyenne : le risque par unité de rendement.
- Asymétrie négative et queues épaisses : le profil habituel des actions.
- Corrélation : entre −1 et +1, **linéaire** seulement, et jamais une preuve de causalité.
:::
