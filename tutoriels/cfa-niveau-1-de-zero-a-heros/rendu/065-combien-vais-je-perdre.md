## Combien perd-on si les taux montent ?

« Nous avons 10 millions d'euros d'obligations. Si les taux montent d'un point, combien perdons-nous ? » Nadia pose cette question à son analyste tous les lundis. Il pourrait recalculer le prix de chaque obligation au nouveau taux. Avec deux cents obligations, la matinée y passerait.

Il existe un raccourci. Il est presque exact quand les taux bougent peu, et l'on sait le corriger quand ils bougent beaucoup.

### La duration modifiée

Au chapitre précédent, notre obligation de 5 ans au coupon de 6 % avait une duration de Macaulay de 4,465 ans. Divisons ce nombre par 1 plus le taux :

$$ ModDur = \frac{MacDur}{1 + r} $$

4,465 ÷ 1,06 = **4,212**. C'est la **duration modifiée** (*modified duration*). Ce nombre a une signification très pratique : **si le rendement monte de 1 point, le prix baisse d'environ 4,2 %**.

Vérifions avec le tableau du chapitre 61. Quand le rendement de cette obligation passait de 6 à 7 %, son prix perdait 4,10 %. Le raccourci annonce 4,21. C'est très proche.

En formule :

$$ \%\Delta P \approx -ModDur \times \Delta y $$

%ΔP est la variation du prix en pourcentage. Δy (« delta y ») est la variation du rendement. Le signe moins rappelle que les deux vont en sens contraires.

::: warning
r est le taux **par période**. Pour une obligation à coupons semestriels qui rapporte 6 % par an, on divise par 1,03.
:::

### Mesurer la duration sans la formule

Il arrive que l'on ne puisse pas appliquer la formule, mais que l'on sache calculer des prix. On fait alors un petit essai : on baisse un peu le rendement, on le monte un peu, et l'on regarde de combien le prix a bougé en tout.

Avec notre obligation à 100, essayons 0,5 point de chaque côté.

- Rendement de 5,5 % : prix de 102,135, noté PV~−~ (le taux a **baissé**).
- Rendement de 6,5 % : prix de 97,922, noté PV~+~ (le taux a **monté**).

$$ \text{ModDur approx.} = \frac{PV_- - PV_+}{2 \times \Delta y \times PV_0} $$

PV~0~ est le prix de départ. (102,135 − 97,922) ÷ (2 × 0,005 × 100) = **4,213**. On retrouve la duration modifiée. Le 2 vient de ce que l'écart entre les deux essais est de deux fois Δy.

### Traduire en euros

Nadia veut des euros, pas des pourcentages. On multiplie la duration modifiée par la valeur de la position (prix plein) : 10 000 000 × 4,212 = 42 123 638. C'est la **duration monétaire** (*money duration*). Pour un point de hausse, on en prend 1 % : la perte est d'environ **421 236 euros**.

Les professionnels parlent souvent d'une hausse plus petite, d'un point de base (0,01 %). La perte correspondante s'appelle la **valeur d'un point de base** (*price value of a basis point*, PVBP) : ici **4 212 euros**. Si les taux montent de 12 points de base dans la journée, il suffit de multiplier par 12.

### Qu'est-ce qui rend une obligation sensible ?

La duration est une date moyenne. Tout ce qui repousse l'argent vers l'avenir l'augmente. Tout ce qui le rapproche la diminue.

- Une **échéance** plus lointaine l'augmente. C'est vrai presque toujours ; il existe une exception pour certaines obligations très longues, vendues loin sous le pair.
- Un **coupon** plus gros la diminue : on récupère davantage d'argent en chemin.
- Un **rendement** plus élevé la diminue : les paiements lointains, divisés par un nombre plus grand, pèsent moins.
- Le **temps qui passe** la diminue, jour après jour. Elle remonte un peu au moment où un coupon est versé, car le paiement le plus proche vient de disparaître.

### Corriger pour les grands mouvements

Essayons une hausse de 2 points. La duration annonce une perte de 2 × 4,212 = 8,42 %. Le vrai calcul donne 7,99 %. Le raccourci a exagéré.

Pourquoi ? Nous avons vu que le prix suit une courbe. La duration la remplace par une droite. Tout près du point de départ, la droite et la courbe se confondent. Plus loin, la courbe s'écarte, toujours **au-dessus** de la droite. La duration exagère donc les pertes et sous-estime les gains.

On corrige avec un second terme, qui mesure à quel point la courbe est courbée : la **convexité** (*convexity*).

$$ \%\Delta P \approx -ModDur \times \Delta y + \frac{1}{2} \times \text{Conv} \times (\Delta y)^2 $$

La convexité de notre obligation est de 22,92. Calculons, avec Δy = 0,02.

1. Effet de la duration : −4,212 × 0,02 = −8,425 %.
2. Effet de la convexité : ½ × 22,92 × 0,02² = 0,00458, soit +0,458 %.
3. Total : **−7,966 %**.

Le vrai calcul donnait −7,985 %. L'erreur a presque disparu. Si vous avez étudié les développements limités, vous venez d'en faire un d'ordre 2.

La convexité se mesure, elle aussi, par un essai :

$$ \text{Conv approx.} = \frac{PV_- + PV_+ - 2\,PV_0}{(\Delta y)^2 \times PV_0} $$

::: error
Deux oublis reviennent sans cesse : le ½, et l'écriture du choc. 2 % s'écrit 0,02, pas 2. Notez aussi que Δy est au carré : l'effet de la convexité est donc **positif** pour une obligation simple, que les taux montent ou qu'ils baissent.
:::

Entre deux obligations de même duration et de même rendement, on préfère la plus convexe : elle perd un peu moins dans les mauvais jours et gagne un peu plus dans les bons. Comme tout le monde le sait, elle coûte en général un peu plus cher. On trouve beaucoup de convexité dans les obligations longues, à petit coupon, à petit rendement, et dont les paiements sont très étalés dans le temps.

### Un portefeuille entier

Pour plusieurs obligations, on fait la moyenne des durations, pondérée par la valeur de chacune. Pour la convexité, pareil.

| Obligation | Part du portefeuille | Duration modifiée | Convexité |
|------------|:---:|:---:|:---:|
| Courte | 40 % | 2,0 | 5 |
| Moyenne | 35 % | 5,0 | 32 |
| Longue | 25 % | 12,0 | 190 |

Duration du portefeuille : 0,40 × 2 + 0,35 × 5 + 0,25 × 12 = **5,55**. Convexité : 0,40 × 5 + 0,35 × 32 + 0,25 × 190 = **60,7**.

L'analyste peut donc répondre à Nadia en quelques secondes. Mais il doit ajouter une précision. Ce calcul suppose que **tous** les taux montent d'un point en même temps, le court comme le long. On appelle cela un **déplacement parallèle** de la courbe. Dans la réalité, les taux courts peuvent monter pendant que les longs baissent.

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
**Question 1, réponse A** *(O9)*. La duration donne l'essentiel de la hausse et la convexité ajoute une correction : 8,0 × 0,01 + ½ × 90 × 0,01² = 0,08 + 0,0045.

**B** : On a oublié le facteur ½.\
**C** : Le terme de convexité s'ajoute toujours.
:::

::: exam-answer
**Question 2, réponse A** *(O9)*. On compare les deux prix, puis on divise par deux fois la variation du taux et par le prix de départ : (99,44 − 96,60) ÷ (2 × 0,0025 × 98).

**B** : On a oublié de diviser par 2.\
**C** : On a divisé par le nominal au lieu du prix.
:::

::: exam-answer
**Question 3, réponse B** *(O9)*. C'est la variation de valeur pour un point de base, soit 0,0001 : 25 000 000 × 6,4 × 0,0001.

**A** : C'est l'effet d'un choc de 1 %.\
**C** : On a pris un choc de dix points de base.
:::

::: exam-answer
**Question 4, réponse C** *(O9)*. Petit coupon et petit rendement donnent du poids aux flux lointains.

**A** : Le rendement élevé réduit encore le poids des flux lointains.\
**B** : Un coupon plus gros rend l'argent plus tôt.
:::

Nous avons aussi supposé, sans le dire, que les paiements de l'obligation ne changent jamais. Or, pour une obligation rachetable, c'est faux. Voilà deux hypothèses à lever.

::: summary
- Duration modifiée = Macaulay ÷ (1 + taux par période). Pour 1 point de taux, le prix varie d'environ ModDur %.
- %ΔP ≈ −ModDur × Δy + ½ × Conv × (Δy)².
- Par essai : (PV~−~ − PV~+~) ÷ (2 × Δy × PV~0~) et (PV~−~ + PV~+~ − 2PV~0~) ÷ ((Δy)² × PV~0~).
- Duration monétaire = ModDur × valeur. **PVBP** : effet d'un point de base.
- Duration plus longue : échéance longue, petit coupon, petit rendement.
- Portefeuille : moyenne pondérée, valable si tous les taux bougent ensemble.
:::
