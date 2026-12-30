## Estimer, puis douter : les tests

Malik présente son dernier algorithme : « 0,08 % par jour en moyenne sur cent jours ! » Est-ce du talent, ou de la chance ? Voilà peut-être la question la plus utile de tout ce livre.

### L'échantillon n'est pas la population

La vraie moyenne μ existe quelque part. Nous ne la verrons jamais. Nous n'avons qu'un **échantillon** (*sample*), et des **estimateurs** :

$$ \bar{x} = \frac{1}{n}\sum x_i \qquad s^2 = \frac{1}{n-1}\sum (x_i-\bar{x})^2 $$

::: question
Pourquoi n − 1, et pas n ?
:::

Parce que l'on mesure les écarts par rapport à x̄, qui a été calculé **avec les mêmes données** : il est un peu trop proche d'elles. En divisant par *n*, on trouverait une variance trop petite, en moyenne. On dit que l'estimateur serait **biaisé** (*biased*). Avec *n* − 1, il est **sans biais** (*unbiased*).

Comment juger un estimateur ? Imaginez quatre balances sur lesquelles vous montez plusieurs fois. Vous pesez 70 kilos.

- La première affiche 69, 71, 70, 68, 72. Elle se trompe, mais **en moyenne** elle dit 70 : elle est **sans biais** (*unbiased*).
- La deuxième affiche toujours 73. Très régulière, et toujours fausse : elle est biaisée.
- La troisième devient de plus en plus juste à mesure que l'on répète les pesées et qu'on en fait la moyenne : elle est **convergente** (*consistent*).
- La quatrième est sans biais, comme la première, mais ses résultats restent entre 69,9 et 70,1. De toutes les balances sans biais, c'est la plus précise : elle est **efficace** (*efficient*).

L'estimateur **BLUE** (*best linear unbiased estimator*) est le plus précis de ceux qui sont sans biais **et** qui se calculent par une simple somme pondérée des données. Et la **loi des grands nombres** (*law of large numbers*) garantit que la moyenne d'un échantillon converge vers la vraie.

### Le miracle de la limite centrale

Lancez un dé. Les six faces ont la même chance : la courbe est toute plate, rien d'une cloche. Lancez-en maintenant trente, et notez leur **moyenne**. Une moyenne de 1 ? Il faudrait trente fois un as. Une moyenne proche de 3,5 ? Des milliards de combinaisons y mènent. Recommencez mille fois : les moyennes dessinent une **cloche** autour de 3,5.

C'est le **théorème central limite** (*central limit theorem*, **CLT**). Prenez des variables i.i.d. de variance finie, de **n'importe quelle** loi. Quand *n* est grand, leur moyenne suit à peu près une loi **normale** :

$$ \bar{x} \sim N\left(\mu,\ \frac{\sigma^2}{n}\right) $$

L'écart type de cette moyenne s'appelle l'**erreur type** (*standard error*) : s ÷ √n. Elle répond à : « de combien ma moyenne risque-t-elle de se tromper ? » Si les données ont un écart type de 10 et que vous en avez 100, l'erreur type est de 10 ÷ 10 = 1. Avec 400 données, elle tombe à 0,5. Pour être **deux** fois plus précis, il faut **quatre** fois plus de données. La précision coûte cher.

### Tester, en cinq temps

L'algorithme de Malik : moyenne 0,08 %, écart type 0,5 %, 100 jours.

1. **Les hypothèses.** L'hypothèse **nulle** H~0~ (*null hypothesis*) est celle de l'ennui : « la vraie moyenne est 0 ». L'**alternative** H~1~ : « elle n'est pas 0 ».
2. **Le seuil.** On accepte 5 % de risque de se tromper (*significance level*). Test **bilatéral** (*two-tailed*) : seuil critique 1,96.
3. **La statistique.** $t = \dfrac{\bar{x}-\mu_0}{s/\sqrt{n}}$ = 0,08 ÷ (0,5 ÷ 10) = **1,6**.
4. **La comparaison.** 1,6 < 1,96.
5. **La conclusion.** On **ne rejette pas** H~0~. Le résultat est compatible avec la chance pure.

::: warning
On ne dit **jamais** « on accepte H~0~ ». On n'a pas prouvé que Malik n'a aucun talent. On n'a simplement pas assez de preuves du contraire. Un tribunal ne déclare pas « innocent », mais « non coupable ».
:::

### Trois façons de dire la même chose

- **Statistique** : |t| = 1,6 est inférieur à 1,96.
- **Intervalle de confiance** (*confidence interval*) : 0,08 ± 1,96 × 0,05 = [−0,018 % ; 0,178 %]. Il contient 0.
- ***P-value*** : la probabilité d'observer un résultat **au moins aussi extrême** si H~0~ est vraie. Ici 2 × N(−1,6) = **11,0 %**. C'est plus que 5 %.

Les trois donnent toujours la même conclusion. **P-value inférieure au seuil : on rejette.**

::: error
« Une *p-value* de 11 %, donc 11 % de chances que H~0~ soit vraie. » Non : elle se calcule **en supposant** H~0~ vraie. C'est exactement l'erreur de Lucas et de son alerte fraude.
:::

Si l'alternative ne regarde qu'un côté (« la moyenne est **supérieure** à 0 »), le test est **unilatéral** (*one-tailed*) : seuil 1,645. Avec 1,6, Malik y était presque.

### Deux façons de se tromper

| | H~0~ est vraie | H~0~ est fausse |
|---|---|---|
| **On rejette** | erreur de **type I** (probabilité α) | bravo : c'est la **puissance** (1 − β) |
| **On ne rejette pas** | bravo | erreur de **type II** (probabilité β) |

Imaginez cent algorithmes sans aucun talent, et cent qui en ont vraiment.

- Parmi les cent mauvais, le test au seuil de 5 % en déclare bons environ 5. Ce sont les erreurs de **type I**, les fausses alertes. Leur probabilité est le seuil que **vous** avez choisi.
- Parmi les cent bons, supposons qu'il en reconnaisse 70. Sa **puissance** (*power*) est de 70 % : la probabilité de détecter un effet réel.
- Il en a laissé passer 30. Ce sont les erreurs de **type II**, de probabilité 30 %.

Devenez plus sévère, avec un seuil de 1 % : vous n'admirez plus qu'un mauvais algorithme sur cent, mais vous ratez aussi davantage de bons. Baisser α sans rien changer d'autre **augmente** β. Le seul moyen d'améliorer les deux : plus de données.

### Quel test, pour quoi ?

| On teste | Statistique | Loi |
|----------|-------------|-----|
| une moyenne (variance estimée) | (x̄ − μ~0~) ÷ (s ÷ √n) | Student, n − 1 degrés ; ≈ normale si *n* est grand |
| deux moyennes | (x̄ − ȳ) ÷ √(s~x~²/n~x~ + s~y~²/n~y~) | ≈ normale |
| une variance | (n − 1)s² ÷ σ~0~² | khi-deux, n − 1 |
| deux variances | s~1~² ÷ s~2~² | F |

### Le piège des essais multiples

Malik teste vingt algorithmes au seuil de 5 %. Aucun ne vaut quoi que ce soit. Probabilité qu'au moins un paraisse génial ? 1 − 0,95²⁰ = **64 %** ! C'est la pêche aux données (*data mining*, *p-hacking*). Avant d'admirer un résultat, demandez toujours **combien** d'essais il a fallu.

### Combien de jours faut-il à Malik ?

Son algorithme rapporte peut-être vraiment 0,08 % par jour. Cent jours n'ont pas suffi à le montrer. Combien en faudrait-il ? On veut t = 1,96 :

$$ n = \left(\frac{1{,}96\times s}{\bar{x}}\right)^2 $$

soit (1,96 × 0,5 ÷ 0,08)² = **150 jours** environ, si la moyenne et l'écart type restent les mêmes. Un signal faible dans beaucoup de bruit réclame beaucoup de patience. Malik en manque.

### Deux gérants, un seul meilleur ?

Sur 100 mois, le fonds Aurore rapporte 0,9 % par mois en moyenne (écart type 3 %), le fonds Brume 0,4 % (écart type 4 %). Aurore est-il meilleur ? Pour deux échantillons indépendants :

- écart observé : 0,9 − 0,4 = 0,5 ;
- erreur type de l'écart : √(3²/100 + 4²/100) = **0,50** ;
- t = 0,5 ÷ 0,50 = **1,0**.

On ne peut rien conclure. Plus du double de rendement, huit ans de données, et c'est encore compatible avec le hasard. La prochaine fois que vous verrez un classement de fonds, vous sourirez.

### Tester une variance

Malik a promis une volatilité de 1 % par jour. Sur 61 jours, on mesure 1,3 %. A-t-il tenu parole ? On teste H~0~ : σ² = 1² contre H~1~ : σ² > 1².

$$ \chi^2 = \frac{(n-1)\,s^2}{\sigma_0^2} = \frac{60\times 1{,}69}{1} $$

Résultat : **101,4**. Le seuil d'un khi-deux à 60 degrés de liberté est de 79,1 pour 5 % à droite. On est bien au-delà : on rejette. Promesse non tenue.

::: info
À l'examen, les seuils du khi-deux et du F vous sont **donnés**. Ceux de la loi normale, non.
:::

### Quand la moyenne n'est pas le bon outil

Une valeur aberrante suffit à déplacer une moyenne. La **médiane** (*median*), elle, ne bronche pas : c'est la valeur du milieu. L'**écart interquartile** (*interquartile range*), entre le premier et le troisième quart, joue le même rôle pour la dispersion. Avec 2, 3, 4, 5 et 96, la moyenne est de 22, la médiane de 4. Laquelle décrit le mieux ces cinq nombres ?

### À l'examen

::: exam-question
**Question 1.** Sur 144 mois, un fonds a rapporté en moyenne 0,9 % par mois, avec un écart type de 4,8 %. On teste, au seuil de 5 %, l'hypothèse nulle d'un rendement moyen nul contre l'alternative d'un rendement non nul. Que conclure ?

**A.** t = 27,00 : on rejette l'hypothèse nulle.\
**B.** t = 2,25 : on ne rejette pas l'hypothèse nulle.\
**C.** t = 2,25 : on rejette l'hypothèse nulle.\
**D.** t = 0,19 : on ne rejette pas l'hypothèse nulle.
:::

::: exam-question
**Question 2.** Un analyste passe d'un seuil de 5 % à un seuil de 1 %, avec les mêmes données. Quel est l'effet ?

**A.** Plus d'erreurs de type I, et une puissance plus forte.\
**B.** Moins d'erreurs de type I, et une puissance plus faible.\
**C.** Aucun effet, car l'échantillon ne change pas.\
**D.** Moins d'erreurs de type I et de type II.
:::

::: exam-question
**Question 3.** Une volatilité cible est de 2 %. Sur 25 observations, l'écart type mesuré est de 2,6 %. Quelle est la statistique du test de variance ?

**A.** 40,56\
**B.** 31,20\
**C.** 42,25\
**D.** 1,15
:::

::: exam-question
**Question 4.** Un chercheur essaie 40 règles de placement sans aucune valeur, au seuil de 5 %. Combien paraîtront significatives, en moyenne ?

**A.** 0\
**B.** 38\
**C.** 5\
**D.** 2
:::

::: exam-answer
**Question 1, réponse C** *(Q6)*. L'erreur type vaut 4,8 ÷ √144 = 0,4. La moyenne est à 0,9 ÷ 0,4 = 2,25 erreurs types de zéro, au-delà du seuil de 1,96.

**A** : Ce calcul divise par le nombre de mois et non par sa racine.\
**B** : La statistique dépasse le seuil bilatéral de 1,96.\
**D** : Ce calcul oublie de diviser l'écart type par la racine du nombre de mois.
:::

::: exam-answer
**Question 2, réponse B** *(Q6)*. On rejette plus difficilement : moins de fausses alertes, plus d'effets réels manqués.

**A** : C'est l'effet d'un seuil relevé, pas abaissé.\
**C** : Le seuil modifie la règle de décision.\
**D** : Améliorer les deux à la fois demande plus de données.
:::

::: exam-answer
**Question 3, réponse A** *(Q6)*. La statistique du khi-deux compare les deux variances : (25 − 1) × 2,6² ÷ 2².

**B** : Le test compare des variances : il faut les carrés.\
**C** : On utilise n − 1, soit 24.\
**D** : C'est la forme d'un test sur une moyenne.
:::

::: exam-answer
**Question 4, réponse D** *(Q6)*. 40 × 5 % : chaque test rejette à tort une fois sur vingt.

**A** : Aucune ne vaut rien, mais le hasard en fera briller quelques-unes.\
**B** : C'est le nombre moyen de règles qui ne sont pas rejetées.\
**C** : Le seuil est une proportion, pas un nombre de règles.
:::

::: summary
- Variance avec **n − 1** : sans biais. Erreur type de la moyenne : **s ÷ √n**.
- **CLT** : la moyenne est à peu près normale, quelle que soit la loi de départ.
- On **rejette**, ou l'on **ne rejette pas**. On n'accepte jamais.
- Statistique, intervalle et *p-value* disent la même chose.
- **Type I** : rejeter à tort (α). **Type II** : ne pas rejeter à tort (β). **Puissance** = 1 − β.
- χ² pour une variance, F pour deux. Méfiance devant vingt essais.
:::
