## Prendre une décision statistique

« Ma stratégie rapporte 0,4 % de plus que l'indice chaque mois. » Octave a une **preuve**. Vraiment ? Peut-être que la vraie valeur est zéro, et qu'il a eu de la chance. Un **test d'hypothèse** (*hypothesis test*) sert à trancher sans colère.

### Un procès en six étapes

L'accusé est présumé innocent. La statistique fait pareil : elle suppose qu'il **ne se passe rien**, et regarde si les données rendent cette idée intenable.

1. **Poser les hypothèses.** H~0~, l'hypothèse nulle (*null*) : « le vrai gain est nul ». H~a~, l'alternative : « il ne l'est pas ». Le signe « égal » est toujours dans H~0~.
2. **Choisir la statistique de test.**
3. **Choisir le seuil** (*level of significance*) α, souvent 5 %.
4. **Écrire la règle de décision** : la valeur critique.
5. **Calculer.**
6. **Décider.**

Octave a 36 mois de données : moyenne de 0,4 %, écart type de 1,8 %.

$$ t = \frac{\bar X - \mu_0}{s/\sqrt n} = \frac{0{,}4 - 0}{1{,}8/6} $$

t = **1,33**. La valeur critique à 5 %, des deux côtés, avec 35 degrés de liberté, est de ±**2,03**. Or 1,33 est entre les deux : on **ne rejette pas** H~0~. Les données sont compatibles avec la chance.

::: warning
On ne dit **jamais** « on accepte H~0~ ». On dit « on ne la rejette pas ». Un accusé relâché faute de preuves n'est pas forcément innocent.
:::

### Un côté ou deux ?

- **Bilatéral** (*two-tailed*) : H~a~ : μ ≠ 0. On rejette aux deux bouts, 2,5 % de chaque côté.
- **Unilatéral** (*one-tailed*) : H~a~ : μ > 0. On rejette d'un seul côté, 5 % d'un coup.

La valeur critique unilatérale est plus petite : 1,69 au lieu de 2,03. Il est donc plus facile de rejeter. On choisit **avant** de voir les données, sinon c'est de la triche.

### Deux façons de se tromper

| | H~0~ est vraie | H~0~ est fausse |
|---|---|---|
| On rejette | **erreur de type I**, probabilité α | bonne décision, **puissance** = 1 − β |
| On ne rejette pas | bonne décision | **erreur de type II**, probabilité β |

Type I : la **fausse alerte**. On applaudit une stratégie sans valeur. Type II : l'**alerte manquée**. On passe à côté d'une vraie.

Baisser α rend le test prudent, donc plus aveugle : β monte. Une seule façon d'améliorer les deux à la fois : **plus de données**. Le même réglage que la sensibilité d'un système de détection d'intrusion.

### La valeur p

La **valeur p** (*p-value*) est le plus petit seuil auquel on rejetterait H~0~. Autrement dit : si rien ne se passait vraiment, quelle serait la probabilité d'observer un résultat au moins aussi extrême ?

Pour Octave : **19 %**. On rejette si p < α. Ici, non.

::: error
« p = 19 %, il y a donc 19 % de chances que H~0~ soit vraie. » Non. La valeur p **suppose** H~0~ vraie. C'est P(données | H~0~), et non P(H~0~ | données). Vous reconnaissez l'erreur du chapitre 9.
:::

**Significatif n'est pas important.** Avec un million d'observations, un gain de 0,001 % peut être statistiquement significatif, et entièrement mangé par les frais. Demandez toujours : « et en euros ? »

### Quel test pour quelle question ?

| Question | Statistique | Degrés de liberté |
|----------|:---:|:---:|
| Une moyenne vaut-elle μ~0~ ? | t | n − 1 |
| Deux moyennes, groupes indépendants, variances égales ? | t | n~1~ + n~2~ − 2 |
| Deux moyennes, observations **liées** (avant / après) ? | t sur les différences | n − 1 |
| Une variance vaut-elle σ~0~² ? | khi-deux | n − 1 |
| Deux variances sont-elles égales ? | F | n~1~ − 1 et n~2~ − 1 |
| Une corrélation est-elle nulle ? | t | n − 2 |
| Deux classements par catégories sont-ils indépendants ? | khi-deux | (lignes − 1)(colonnes − 1) |

Pour une variance, χ² = (n − 1)s² ÷ σ~0~². Pour deux variances, F = s~1~² ÷ s~2~², la plus grande au numérateur.

Pour une corrélation :

$$ t = \frac{r\sqrt{n-2}}{\sqrt{1-r^2}} $$

Une corrélation de 0,35 sur 30 mois : t = **1,98**, sous la valeur critique 2,05. Pas significatif. Avec 60 mois, la même corrélation le devient : t = 2,85.

**Observations liées.** Deux fonds, sur les **mêmes** mois : leurs rendements partagent la météo du marché. On teste alors la différence mois par mois (*paired comparison*). C'est plus puissant, car la météo s'annule.

### Paramétrique ou non ?

Tous ces tests supposent une loi (souvent la normale) et portent sur un paramètre : ils sont **paramétriques**. Un test **non paramétrique** (*nonparametric*) s'en passe. On s'en sert :

- quand les hypothèses de loi ne tiennent pas, surtout avec un **petit** échantillon ;
- quand des valeurs aberrantes gâchent tout ;
- quand les données sont des **rangs** ;
- quand la question ne porte pas sur un paramètre : « cette suite est-elle aléatoire ? ».

L'exemple officiel est la **corrélation de rang de Spearman** : on remplace les valeurs par leur classement, puis on calcule

$$ r_S = 1 - \frac{6\sum d_i^2}{n(n^2-1)} $$

Cinq fonds sont classés selon leurs frais (1, 2, 3, 4, 5) et selon leur performance (5, 3, 4, 2, 1). Différences au carré : 16, 1, 1, 4, 16, soit 38. r~S~ = 1 − 6 × 38 ÷ 120 = **−0,90**. Plus c'est cher, moins c'est bon. Ce n'est qu'un exemple, mais gardez-le en tête.

Le prix à payer : un test non paramétrique jette de l'information. Si les hypothèses tiennent, le test paramétrique est plus **puissant**.

### Tester beaucoup de choses

Vingt stratégies sans valeur, testées à 5 % : la probabilité qu'au moins une « marche » est de 1 − 0,95^20^ = **64 %**. C'est le problème des **tests multiples**. Un remède : classer les valeurs p et exiger davantage des premières, pour limiter la part de fausses découvertes. Le meilleur remède reste de demander : « combien d'idées as-tu essayées avant celle-ci ? »

### À l'examen

::: exam-question
**Question 1.** Un échantillon de 25 mois donne un rendement moyen de 1,2 % et un écart type de 2,5 %. On teste une moyenne nulle, en bilatéral à 5 % (valeur critique : 2,064). Que conclut-on ?

**A.** On rejette H~0~, car t vaut 2,40.\
**B.** On accepte H~0~, car t vaut 2,40.\
**C.** On ne rejette pas H~0~, car t vaut 0,48.
:::

::: exam-question
**Question 2.** Un analyste passe son seuil de 5 % à 1 %, sans changer l'échantillon. Quel est l'effet ?

**A.** L'erreur de type I devient plus probable.\
**B.** La puissance du test augmente.\
**C.** L'erreur de type II devient plus probable.
:::

::: exam-question
**Question 3.** La valeur p d'un test est de 0,03. Quelle décision est correcte ?

**A.** Conclure que H~0~ a 3 % de chances d'être vraie.\
**B.** Rejeter H~0~ au seuil de 5 %, pas à celui de 1 %.\
**C.** Rejeter H~0~ au seuil de 1 %, pas à celui de 5 %.
:::

::: exam-question
**Question 4.** Quelle statistique teste l'égalité des variances de deux populations normales ?

**A.** F\
**B.** Khi-deux\
**C.** t de Student
:::

::: exam-answer
**Question 1, réponse A** *(Q5)*. L'erreur standard est de 2,5 ÷ 5 = 0,5 ; 1,2 ÷ 0,5 dépasse 2,064.

**B** : La valeur dépasse le seuil, et l'on n'« accepte » jamais une hypothèse nulle.\
**C** : On a divisé par l'écart type, sans la racine de n.
:::

::: exam-answer
**Question 2, réponse C** *(Q5)*. Le test est plus prudent, donc il laisse passer davantage de vrais effets.

**A** : Sa probabilité est le seuil lui-même : elle baisse de 5 % à 1 %.\
**B** : Elle diminue, puisque la puissance vaut 1 − β et que β augmente.
:::

::: exam-answer
**Question 3, réponse B** *(Q5)*. On rejette quand p est inférieure au seuil : 0,03 < 0,05, mais 0,03 > 0,01.

**A** : La valeur p est calculée en supposant H~0~ vraie ; elle ne mesure pas sa probabilité.\
**C** : C'est l'inverse : un seuil plus bas exige une preuve plus forte.
:::

::: exam-answer
**Question 4, réponse A** *(Q5)*. C'est le rapport des deux variances d'échantillon.

**B** : Il teste une seule variance contre une valeur donnée.\
**C** : Il porte sur des moyennes ou sur une corrélation.
:::

::: summary
- H~0~ contient le signe « = ». On rejette, ou l'on ne rejette pas ; on n'accepte jamais.
- t = (estimation − valeur supposée) ÷ erreur standard.
- **Type I** : fausse alerte (α). **Type II** : alerte manquée (β). **Puissance** = 1 − β.
- On rejette si **p < α**.
- Une moyenne : t. Une variance : khi-deux. Deux variances : F. Corrélation : t avec n − 2.
- Non paramétrique : rangs, petits échantillons non normaux, valeurs aberrantes.
- Statistiquement significatif ≠ rentable.
:::
