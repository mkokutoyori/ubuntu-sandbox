## Décrire des données : le centre, la dispersion, la forme

Camille hésite entre deux fonds. Tous les deux ont rapporté 6 % par an en moyenne sur dix ans. Le conseiller lui dit qu'ils se valent. Avant de le croire, regardons leurs résultats année par année.


| Année | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|:-----:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Fonds A (%) | 5 | 7 | 6 | 4 | 8 | 6 | 7 | 5 | 6 | 6 |
| Fonds B (%) | 22 | −15 | 18 | 9 | −20 | 31 | 12 | −8 | 16 | −5 |

Le fonds A avance tranquillement. Le fonds B a perdu 20 % une année et gagné 31 % la suivante. Si Camille a besoin de son argent à la fin de la cinquième année, ce n'est pas du tout la même histoire. La moyenne cache cette différence.

Ce chapitre donne les outils pour résumer une série de nombres sans en perdre l'essentiel. On cherchera successivement son centre, sa dispersion et sa forme. À la fin, on regardera si deux séries bougent ensemble.

### Le centre

La **moyenne** (*mean*) additionne toutes les valeurs et divise par leur nombre. Elle vaut 6 % pour les deux fonds. Son défaut est d'être sensible aux valeurs exceptionnelles. Dans un village de dix habitants, il suffit qu'un milliardaire emménage pour que le revenu moyen devienne énorme, sans que personne ne soit plus riche.

La **médiane** (*median*) résiste mieux. On range les valeurs dans l'ordre et l'on prend celle du milieu. Pour le fonds B, l'ordre est : −20, −15, −8, −5, 9, 12, 16, 18, 22, 31. Avec dix valeurs, il n'y en a pas une seule au milieu, mais deux, 9 et 12. On prend leur moyenne : **10,5 %**. Si l'année à 31 % avait rapporté 310 %, la médiane n'aurait pas changé.

Le **mode** (*mode*) est la valeur la plus fréquente. Pour le fonds A, c'est 6 %, qui apparaît quatre fois.

### Se situer dans la série

La médiane coupe la série en deux moitiés. On peut la couper en plus de morceaux. En quatre parts, on obtient des **quartiles** ; en cinq, des **quintiles** ; en dix, des **déciles** ; en cent, des **percentiles**. Le terme général est **quantile**. Dire qu'un fonds est « dans le premier décile » de sa catégorie veut dire qu'il fait partie des 10 % situés à cette extrémité du classement.

Pour trouver un percentile, on calcule d'abord sa place dans la liste rangée :

$$ L_y = (n+1)\,\frac{y}{100} $$

n est le nombre de valeurs, y le percentile cherché, et L~y~ la position. Cherchons le premier quartile du fonds B, c'est-à-dire le 25ᵉ percentile : L = 11 × 0,25 = 2,75. La position 2,75 n'existe pas ; elle se trouve entre la deuxième valeur (−15) et la troisième (−8), aux trois quarts du chemin. L'écart entre les deux est de 7, donc on trouve −15 + 0,75 × 7 = **−9,75 %**. Un quart des années a été pire que cela.

Le troisième quartile se calcule de même : L = 11 × 0,75 = 8,25, donc 18 + 0,25 × (22 − 18) = **19 %**. L'écart entre les deux quartiles, ici 28,75 points, s'appelle l'**écart interquartile** (*interquartile range*). Il contient la moitié centrale des résultats. Le dessin appelé **boîte à moustaches** (*box and whisker plot*) représente exactement cela : une boîte du premier au troisième quartile, un trait à la médiane, et des lignes jusqu'aux valeurs extrêmes.

### La dispersion

Venons-en à ce qui distingue nos deux fonds : l'un bouge peu, l'autre beaucoup. Comment le dire avec un nombre ?

L'idée la plus simple est l'**étendue** (*range*), le maximum moins le minimum. Le fonds A va de 4 à 8 : 4 points. Le fonds B va de −20 à 31 : 51 points. C'est rapide, mais seules deux années comptent, et l'on ignore les huit autres.

Deuxième idée : pour chaque année, mesurer la distance à la moyenne, puis faire la moyenne de ces distances. Pour B, la première année est à 22 − 6 = 16 points de la moyenne, la deuxième à 21, et ainsi de suite. On obtient l'**écart absolu moyen** (*mean absolute deviation*, MAD). « Absolu » veut dire que l'on ignore le signe : sans cela, les écarts positifs et négatifs s'annuleraient et l'on trouverait toujours zéro.

Troisième idée, de loin la plus utilisée : au lieu d'ignorer le signe, on met les écarts **au carré**. Un carré est toujours positif. De plus, les grands écarts pèsent davantage, puisque le carré de 20 est cent fois celui de 2. La moyenne des carrés s'appelle la **variance** (*variance*). Comme elle est exprimée en « pour cent au carré », ce qui ne parle à personne, on en prend la racine pour revenir à des pour cent : c'est l'**écart type** (*standard deviation*).

$$ s^2 = \frac{\sum (X_i - \bar X)^2}{n-1} \qquad s = \sqrt{s^2} $$

X~i~ est chaque valeur, X̄ (« X barre ») la moyenne, n le nombre de valeurs, s² la variance et s l'écart type. La formule se lit : « pour chaque valeur, je calcule la distance à la moyenne, je la mets au carré, j'additionne, je divise par n − 1, et je prends la racine ».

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

Le fonds A a un écart type de 1,15 %, le fonds B de 17,01 %. On peut lire ces nombres comme une distance typique : une année ordinaire du fonds A tombe à environ un point de sa moyenne, une année ordinaire du fonds B à environ dix-sept points. La différence que nous sentions à l'œil a maintenant une mesure. En finance, l'écart type d'un rendement s'appelle la **volatilité**, et c'est la mesure de risque la plus courante.

::: question
Pourquoi diviser par n − 1 et non par n ?
:::

Parce que nous ne connaissons pas la vraie moyenne du fonds, celle que l'on obtiendrait en observant une infinité d'années. Nous l'avons calculée avec nos dix valeurs, et elle se trouve forcément au milieu d'**elles**. Les distances mesurées sont donc un peu trop petites. Diviser par un nombre légèrement plus petit corrige ce défaut. Quand on dispose de **toutes** les données possibles (la **population**), on divise par n. Quand on n'a qu'une partie (un **échantillon**), on divise par n − 1. En finance, on a presque toujours un échantillon.

Sur la BA II Plus : `2nd` `DATA` pour entrer les valeurs, puis `2nd` `STAT` pour lire les résultats. `Sx` est l'écart type d'un échantillon, `σx` celui d'une population.

### Ne compter que les mauvaises surprises

L'écart type traite de la même façon une année à +31 % et une année à −20 %. Or Camille ne se plaindra jamais d'avoir gagné 31 %. Si l'on veut mesurer ce qu'elle craint, il faut ne garder que les années inférieures à un seuil choisi, sa **cible**.

$$ s_{\text{cible}} = \sqrt{\frac{\sum_{X_i \le c}(X_i - c)^2}{n-1}} $$

c est la cible. Sous le signe somme, « X~i~ ≤ c » précise que l'on n'additionne que les années qui n'ont pas atteint la cible. Prenons une cible de 0 % pour le fonds B : elle ne veut pas perdre d'argent. Quatre années sont concernées, −15, −20, −8 et −5. Les carrés font 225 + 400 + 64 + 25 = 714. On divise par 9 et l'on prend la racine : **8,91 %**. Cette mesure s'appelle la **semi-déviation cible** (*target semideviation*, ou *downside deviation*).

::: warning
On n'additionne que quatre années, mais on divise bien par 9, c'est-à-dire par le nombre **total** d'années moins un. Les bonnes années comptent pour zéro : elles ne disparaissent pas. C'est le piège habituel des questions sur ce sujet.
:::

### Comparer des placements de niveaux différents

Un écart type de 5 % est-il élevé ? Pour un placement qui rapporte 20 % en moyenne, non. Pour un placement qui en rapporte 2, oui. Il est donc utile de rapporter la dispersion à la moyenne :

$$ CV = \frac{s}{\bar X} $$

C'est le **coefficient de variation** (*coefficient of variation*). Il répond à la question « combien de risque dois-je supporter pour chaque point de rendement ? ». Fonds A : 1,15 ÷ 6 = **0,19**. Fonds B : 17,01 ÷ 6 = **2,83**. Pour le même rendement moyen, B fait supporter quinze fois plus de risque. Le conseiller avait tort : les deux fonds ne se valent pas.

### La forme : de quel côté sont les surprises ?

Deux placements peuvent avoir la même moyenne et le même écart type, et rester très différents. Comparons deux activités.

La première est l'achat d'un billet de loterie chaque semaine. Presque toujours, on perd un peu. Très rarement, on gagne beaucoup. La seconde consiste à assurer des maisons contre l'incendie. Presque toujours, on encaisse un peu d'argent. Très rarement, on doit payer une fortune.

Si l'on trace le nombre de fois où chaque résultat se produit, on obtient dans les deux cas une bosse avec une longue traînée d'un côté, que l'on appelle une **queue**. Pour la loterie, la queue est à droite, du côté des gains : l'**asymétrie** (*skewness*) est **positive**. Pour l'assurance, elle est à gauche, du côté des pertes : l'asymétrie est **négative**.

L'asymétrie déplace la moyenne par rapport à la médiane, puisque la moyenne est attirée par les valeurs extrêmes. Asymétrie négative : la moyenne est tirée vers le bas, donc moyenne < médiane < mode. Asymétrie positive : mode < médiane < moyenne. Pour retrouver l'ordre, souvenez-vous que la moyenne est toujours du côté de la queue.

La seconde caractéristique est l'**aplatissement** (*kurtosis*). Il mesure l'épaisseur des queues, c'est-à-dire la fréquence des résultats extrêmes. Le point de comparaison est la courbe en cloche, ou loi normale, que nous étudierons au chapitre 10 ; son kurtosis vaut 3. On parle donc de l'**excès de kurtosis** (*excess kurtosis*), le kurtosis moins 3.

À quoi sert ce nombre ? Prenons deux fonds qui ont la même moyenne et le même écart type. Le premier suit la courbe en cloche : il ne perd plus de 10 % en un mois que très rarement, une fois en plusieurs siècles par exemple. Le second le fait tous les cinq ans. Le reste du temps, il est plus calme que le premier, si bien que l'écart type ne montre aucune différence. L'excès de kurtosis, lui, la montre. Le second a des queues épaisses : on le dit **leptokurtique** (*leptokurtic*). Un fonds dont les queues seraient plus minces que celles de la courbe en cloche serait **platykurtique** (*platykurtic*). Celui qui la suit exactement est **mésokurtique** (*mesokurtic*).

- Le second fonds a un excès **positif**. Ses queues sont **épaisses** (*fat-tailed*) : les résultats extrêmes sont plus fréquents qu'avec une cloche. Le mot savant est *leptokurtique*.
- Le premier a un excès **nul**, puisqu'il suit la cloche. On dit *mésokurtique*.
- Un troisième, dont les résultats extrêmes seraient encore plus rares qu'avec une cloche, aurait un excès **négatif** et des queues **fines** (*thin-tailed*). On dit *platykurtique*.

Avant de confier de l'argent au second fonds, il faut donc se demander si l'on supporterait l'un de ses très mauvais mois.

::: remember
Les rendements des actions ont en général une asymétrie **négative** et un excès de kurtosis **positif**. En clair : les effondrements sont plus fréquents que ne le prévoit une courbe en cloche. Un modèle qui l'oublie sous-estime le danger.
:::

### Deux séries bougent-elles ensemble ?

Jusqu'ici, nous avons regardé une série à la fois. Mais Camille possédera plusieurs placements, et une nouvelle question se pose : quand l'un baisse, l'autre baisse-t-il aussi ? Si oui, ils la mettront en difficulté le même jour.

Prenons cinq mois. L'ensemble du marché fait 4, −2, 7, 1 et 5 %. L'action Merisier fait 6, −5, 9, 2 et 3 %. Les deux moyennes valent 3 %. Pour chaque mois, regardons les deux écarts à la moyenne.

Le premier mois, le marché est 1 point au-dessus de sa moyenne et Merisier 3 points au-dessus de la sienne. Le produit est 1 × 3 = 3, positif. Le deuxième mois, ils sont tous les deux en dessous : (−5) × (−8) = 40, positif aussi, puisque moins par moins donne plus. Si l'un était au-dessus et l'autre en dessous, le produit serait négatif. En additionnant ces produits et en divisant par n − 1, on obtient la **covariance** (*covariance*) : positive si les deux séries vont en général dans le même sens, négative si elles s'opposent. Ici, elle vaut 17,25.

Est-ce beaucoup ? Impossible à dire, car cette valeur dépend de l'ampleur des mouvements. On la divise donc par les deux écarts types, ce qui donne la **corrélation** (*correlation*), toujours comprise entre −1 et +1.

$$ \rho_{XY} = \frac{Cov(X,Y)}{s_X\, s_Y} $$

Ici : 17,25 ÷ (3,54 × 5,24) = **0,93**. La lettre grecque ρ se lit « rô ». À +1, les deux séries sont parfaitement alignées : connaître l'une permet de calculer l'autre. À −1 aussi, mais en sens contraire. À 0, il n'y a pas de tendance commune. Avec 0,93, Merisier suit le marché de très près.

La corrélation est commode, mais il y a trois façons de mal l'interpréter.

Elle ne voit que les relations **en ligne droite**. Si Y est exactement le carré de X, Y dépend entièrement de X, et pourtant la corrélation peut être nulle. Une corrélation nulle ne prouve donc pas que deux variables sont **indépendantes**, c'est-à-dire sans aucun lien.

Elle est sensible aux valeurs exceptionnelles : un seul point très éloigné peut la créer ou l'effacer.

Enfin, elle ne dit rien des **causes**. Les ventes de glaces et le nombre de noyades augmentent ensemble. Les glaces ne noient personne : c'est l'été qui provoque les deux. On parle alors de corrélation **fallacieuse** (*spurious*).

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
**Question 1, réponse B** *(Q3)*. On ne garde que les années sous la cible, −4 % et −6 %, mais on divise par n − 1 : √[(16 + 36) ÷ 4].

**A** : C'est l'écart type complet, qui compte aussi les bonnes années.\
**C** : On a divisé par le nombre de mauvaises années moins un, au lieu de 4.
:::

::: exam-answer
**Question 2, réponse A** *(Q3)*. Les pertes extrêmes tirent la moyenne vers le bas.

**B** : C'est l'ordre d'une asymétrie positive, comme celle d'une loterie.\
**C** : C'est le cas d'une distribution symétrique à un seul sommet.
:::

::: exam-answer
**Question 3, réponse C** *(Q3)*. On divise l'écart type par le rendement : 6 ÷ 5 = 1,20 pour Y, contre 12 ÷ 9 = 1,33 pour X.

**A** : On a divisé le rendement par le risque : c'est l'inverse.\
**B** : La question porte sur le risque par unité de rendement, pas sur le rendement.
:::

::: exam-answer
**Question 4, réponse A** *(Q3)*. La corrélation ne mesure que les relations en ligne droite. Une relation courbe reste possible.

**B** : La corrélation d'une constante n'est pas nulle : elle n'est pas définie.\
**C** : L'indépendance entraîne une corrélation nulle, mais pas l'inverse.
:::

Nous savons décrire ce qui s'est déjà passé. Mais on investit pour l'avenir, et l'avenir n'a pas encore de données. Le chapitre suivant montre comment raisonner proprement sur ce qui n'est pas encore arrivé.

::: summary
- La médiane résiste aux valeurs extrêmes ; la moyenne, non. Position d'un percentile : (n + 1) × y ÷ 100.
- L'**écart type** mesure la distance typique à la moyenne. Échantillon : on divise par **n − 1**. Pour un rendement, on l'appelle **volatilité**.
- **Semi-déviation cible** : seuls les écarts sous la cible comptent, mais on divise par n − 1 au total.
- **Coefficient de variation** = écart type ÷ moyenne : le risque par point de rendement.
- Asymétrie négative : moyenne < médiane < mode. Excès de kurtosis positif : extrêmes plus fréquents. Les actions ont souvent les deux.
- La corrélation va de −1 à +1, ne voit que les relations **linéaires** et ne prouve jamais une cause.
:::
