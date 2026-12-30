## Combien vais-je perdre ?

« Si les taux montent d'un point, on perd combien ? » Nadia pose la question tous les lundis. Il faut répondre en cinq secondes, sans recalculer cent prix. On prend une droite, puis on corrige avec une courbe.

### La duration modifiée

$$ ModDur = \frac{MacDur}{1 + r} \qquad\qquad \%\Delta P \approx -ModDur \times \Delta y $$

r est le taux **par période**. C'est la pente de la courbe prix-rendement, en pourcentage du prix.

Notre obligation : 4,465 ÷ 1,06 = **4,212**. Si le rendement monte de 1 %, le prix baisse d'environ **4,21 %**.

**Quand on n'a pas la formule**, on la mesure, comme une dérivée numérique :

$$ \text{ModDur approx.} = \frac{PV_- - PV_+}{2 \times \Delta y \times PV_0} $$

Avec 50 points de base : PV~−~ = 102,135, PV~+~ = 97,922. (102,135 − 97,922) ÷ (2 × 0,005 × 100) = **4,213**. Un point avant, un point après, on divise par l'écart : une différence finie centrée.

### En euros

- **Duration en monnaie** (*money duration*) = ModDur × prix plein de la **position**. Vous détenez 10 millions : 10 000 000 × 4,212 = 42 123 638. Un choc de 1 % coûte environ 421 236 euros.
- **Valeur d'un point de base** (*price value of a basis point*, PVBP) = (PV~−~ − PV~+~) ÷ 2, pour un choc de **0,01 %**. Ici 4 212 euros. « On perd quatre mille euros par point de base. » C'est ainsi que parlent les salles de marché.

### Qu'est-ce qui allonge la duration ?

| Quand… augmente | la duration… |
|-----------------|--------------|
| l'échéance | **augmente** (presque toujours) |
| le coupon | **diminue** |
| le rendement | **diminue** |
| le temps écoulé depuis le dernier coupon | **diminue**, puis remonte d'un cran au coupon |

Un gros coupon rend l'argent plus tôt. Un gros rendement écrase la valeur des flux lointains. L'exception de la première ligne : une obligation très longue, très sous le pair ; sa duration monte, puis redescend vers celle d'une perpétuelle.

### La courbe, enfin

La droite de la duration est toujours **sous** la vraie courbe. Elle exagère les pertes, et sous-estime les gains. L'erreur est petite pour 10 points de base, énorme pour 300. La **convexité** (*convexity*) la corrige :

$$ \%\Delta P \approx -ModDur\,\Delta y + \frac{1}{2}\,\text{Conv}\,(\Delta y)^2 $$

$$ \text{Conv approx.} = \frac{PV_- + PV_+ - 2\,PV_0}{(\Delta y)^2 \times PV_0} $$

Convexité de notre obligation : **22,92**. Choc de +2 % :

- duration : −4,212 × 0,02 = −8,425 % ;
- convexité : ½ × 22,92 × 0,02² = +0,458 % ;
- total : **−7,966 %** ; le vrai calcul donne −7,985 %.

Un développement de Taylor à l'ordre 2. Vous l'aviez reconnu.

::: warning
Le terme de convexité est **toujours positif** pour une obligation simple, que les taux montent ou baissent : Δy est au carré. Et n'oubliez ni le ½, ni d'écrire 2 % sous la forme 0,02.
:::

À duration égale, plus de convexité vaut mieux : on gagne plus, on perd moins. Comme rien n'est gratuit, une telle obligation se paie un peu plus cher. Qui en a beaucoup ? Celle dont les flux sont **longs**, à **petit coupon**, à **petit rendement**, et **dispersés** dans le temps.

### Tout un portefeuille

La duration d'un portefeuille est la **moyenne pondérée** par les valeurs de marché. La convexité, pareil.

| Obligation | Valeur | Duration | Convexité |
|------------|:---:|:---:|:---:|
| Courte | 40 | 2,0 | 5 |
| Moyenne | 35 | 5,0 | 32 |
| Longue | 25 | 12,0 | 190 |

Duration : 0,40 × 2 + 0,35 × 5 + 0,25 × 12 = **5,55**. Convexité : **60,7**.

Le piège : cette moyenne suppose que **tous** les rendements bougent **pareil** (*parallel shift*). En réalité, le court peut monter pendant que le long baisse. Deux portefeuilles de même duration peuvent alors vivre des journées opposées. Le chapitre suivant s'en occupe.

### À l'examen

::: exam-question
**Question 1.** Une obligation a une duration modifiée de 8,0 et une convexité de 90. Son rendement baisse de 1 %. Quelle est la variation approximative de son prix ?

**A.** 8,45 %\
**B.** 8,90 %\
**C.** 7,55 %
:::

::: exam-question
**Question 2.** Une obligation cote 98,00. Si son rendement monte de 25 points de base, elle vaut 96,60 ; s'il baisse d'autant, 99,44. Quelle est sa duration modifiée approximative ?

**A.** 5,80\
**B.** 11,59\
**C.** 5,68
:::

::: exam-question
**Question 3.** Un portefeuille de 25 millions a une duration modifiée de 6,4. Que vaut son PVBP ?

**A.** 1 600 000\
**B.** 16 000\
**C.** 160 000
:::

::: exam-question
**Question 4.** Laquelle de ces obligations a la plus longue duration ?

**A.** Échéance de 15 ans, coupon de 7 %, rendement de 8 %\
**B.** Échéance de 15 ans, coupon de 7 %, rendement de 4 %\
**C.** Échéance de 15 ans, coupon de 3 %, rendement de 4 %
:::

::: exam-answer
**Question 1, réponse A** *(O9)*. 8,0 × 0,01 + ½ × 90 × 0,01² = 0,08 + 0,0045.

**B** : On a oublié le facteur ½.\
**C** : Le terme de convexité s'ajoute toujours.
:::

::: exam-answer
**Question 2, réponse A** *(O9)*. (99,44 − 96,60) ÷ (2 × 0,0025 × 98).

**B** : On a oublié de diviser par 2.\
**C** : On a divisé par le nominal au lieu du prix.
:::

::: exam-answer
**Question 3, réponse B** *(O9)*. 25 000 000 × 6,4 × 0,0001.

**A** : C'est l'effet d'un choc de 1 %.\
**C** : On a pris un choc de dix points de base.
:::

::: exam-answer
**Question 4, réponse C** *(O9)*. Petit coupon et petit rendement donnent du poids aux flux lointains.

**A** : Le rendement élevé réduit encore le poids des flux lointains.\
**B** : Un coupon plus gros rend l'argent plus tôt.
:::

::: summary
- ModDur = MacDur ÷ (1 + r par période). %ΔP ≈ −ModDur × Δy + ½ × Conv × Δy².
- Approximations : (PV~−~ − PV~+~) ÷ (2ΔyPV~0~), et (PV~−~ + PV~+~ − 2PV~0~) ÷ (Δy²PV~0~).
- *Money duration* = ModDur × valeur. **PVBP** = effet de 0,01 %.
- Duration longue : longue échéance, petit coupon, petit rendement.
- Portefeuille : moyenne pondérée, valable pour un déplacement **parallèle**.
:::
