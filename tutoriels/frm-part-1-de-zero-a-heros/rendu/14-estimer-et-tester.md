## Estimer, puis douter : les tests

Malik présente son dernier algorithme : « 0,08 % par jour en moyenne sur cent jours ! » Est-ce du talent, ou de la chance ? Voilà peut-être la question la plus utile de tout ce livre.

### L'échantillon n'est pas la population

La vraie moyenne μ existe quelque part. Nous ne la verrons jamais. Nous n'avons qu'un **échantillon** (*sample*), et des **estimateurs** :

$$ \bar{x} = \frac{1}{n}\sum x_i \qquad s^2 = \frac{1}{n-1}\sum (x_i-\bar{x})^2 $$

::: question
Pourquoi n − 1, et pas n ?
:::

Parce que l'on mesure les écarts par rapport à x̄, qui a été calculé **avec les mêmes données** : il est un peu trop proche d'elles. En divisant par *n*, on trouverait une variance trop petite, en moyenne. On dit que l'estimateur serait **biaisé** (*biased*). Avec *n* − 1, il est **sans biais** (*unbiased*).

Trois qualités, trois mots d'examen :

- **sans biais** (*unbiased*) : juste en moyenne ;
- **convergent** (*consistent*) : de plus en plus proche de la vérité quand l'échantillon grandit ;
- **efficace** (*efficient*) : la plus petite variance possible. L'estimateur **BLUE** (*best linear unbiased estimator*) est le meilleur des estimateurs linéaires sans biais.

La loi des grands nombres (*law of large numbers*) garantit la convergence de la moyenne.

### Le miracle de la limite centrale

Le **théorème central limite** (*central limit theorem*, CLT) dit ceci : prenez des variables i.i.d. de variance finie, de **n'importe quelle** loi. Leur moyenne, quand *n* est grand, suit à peu près une loi **normale** :

$$ \bar{x} \sim N\left(\mu,\ \frac{\sigma^2}{n}\right) $$

L'écart type de la moyenne s'appelle l'**erreur type** (*standard error*) : s ÷ √n. Pour être **deux** fois plus précis, il faut **quatre** fois plus de données. La précision coûte cher.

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

- **Type I** : fausse alerte. On licencie un innocent. Sa probabilité est le seuil que **vous** avez choisi.
- **Type II** : on laisse filer un coupable.
- **Puissance** (*power*) : la probabilité de détecter un effet réel. Elle grandit avec *n*.

Baisser α sans rien changer d'autre **augmente** β. Le seul moyen d'améliorer les deux : plus de données.

### Quel test, pour quoi ?

| On teste | Statistique | Loi |
|----------|-------------|-----|
| une moyenne (variance estimée) | (x̄ − μ~0~) ÷ (s ÷ √n) | Student, n − 1 degrés ; ≈ normale si *n* est grand |
| deux moyennes | (x̄ − ȳ) ÷ √(s~x~²/n~x~ + s~y~²/n~y~) | ≈ normale |
| une variance | (n − 1)s² ÷ σ~0~² | khi-deux, n − 1 |
| deux variances | s~1~² ÷ s~2~² | F |

### Le piège des essais multiples

Malik teste vingt algorithmes au seuil de 5 %. Aucun ne vaut quoi que ce soit. Probabilité qu'au moins un paraisse génial ? 1 − 0,95²⁰ = **64 %** ! C'est la pêche aux données (*data mining*, *p-hacking*). Avant d'admirer un résultat, demandez toujours **combien** d'essais il a fallu.

### À l'examen

::: exam-question
**Question 1.** Sur 144 mois, un fonds a rapporté en moyenne 0,9 % par mois, avec un écart type de 4,8 %. On teste, au seuil de 5 %, l'hypothèse nulle d'un rendement moyen nul contre l'alternative d'un rendement non nul. Que conclure ?

**A.** t = 2,25 : on rejette l'hypothèse nulle.\
**B.** t = 27,00 : on rejette l'hypothèse nulle.\
**C.** t = 0,19 : on ne rejette pas l'hypothèse nulle.\
**D.** t = 2,25 : on ne rejette pas l'hypothèse nulle.
:::

::: exam-question
**Question 2.** Un analyste passe d'un seuil de 5 % à un seuil de 1 %, avec les mêmes données. Quel est l'effet ?

**A.** Aucun effet, car l'échantillon ne change pas.\
**B.** Moins d'erreurs de type I, et une puissance plus faible.\
**C.** Moins d'erreurs de type I et de type II.\
**D.** Plus d'erreurs de type I, et une puissance plus forte.
:::

::: exam-answer
**Question 1, réponse A** *(Q6)*. 0,9 ÷ (4,8 ÷ √144) = 0,9 ÷ 0,4, supérieur à 1,96.

**B** : Ce calcul divise par le nombre de mois et non par sa racine.\
**C** : Ce calcul oublie de diviser l'écart type par la racine du nombre de mois.\
**D** : La statistique dépasse le seuil bilatéral de 1,96.
:::

::: exam-answer
**Question 2, réponse B** *(Q6)*. On rejette plus difficilement : moins de fausses alertes, plus d'effets réels manqués.

**A** : Le seuil modifie la règle de décision.\
**C** : Améliorer les deux à la fois demande plus de données.\
**D** : C'est l'effet d'un seuil relevé, pas abaissé.
:::

::: summary
- Variance avec **n − 1** : sans biais. Erreur type de la moyenne : **s ÷ √n**.
- **CLT** : la moyenne est à peu près normale, quelle que soit la loi de départ.
- On **rejette**, ou l'on **ne rejette pas**. On n'accepte jamais.
- Statistique, intervalle et *p-value* disent la même chose.
- **Type I** : rejeter à tort (α). **Type II** : ne pas rejeter à tort (β). **Puissance** = 1 − β.
- χ² pour une variance, F pour deux. Méfiance devant vingt essais.
:::
