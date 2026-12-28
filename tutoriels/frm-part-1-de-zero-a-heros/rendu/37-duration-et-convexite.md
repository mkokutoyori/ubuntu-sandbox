## La duration : la réponse à Malik

> « J'achète pour cinquante millions d'obligations d'État. Aucun risque. Tu signes ? »

Nous y sommes. Nous avons tous les outils. Posons **la** question : de combien change le prix quand les taux bougent ?

### Trois mesures d'une même pente

Quand les taux **montent**, les prix **baissent**. La pente de cette courbe se dit de trois façons.

**La DV01** (*dollar value of a basis point*) : combien d'euros perd-on quand les taux montent d'**un point de base** ?

$$ DV01 = -\frac{\Delta P}{10\,000\times\Delta y} $$

**La duration de Macaulay** : la durée **moyenne** d'attente des flux, pondérée par leur valeur présente. Elle se mesure en **années**. Pour une zéro-coupon, c'est tout simplement son échéance.

**La duration modifiée** (*modified duration*) : le **pourcentage** de baisse pour un point de hausse.

$$ D_{mod} = \frac{D_{Mac}}{1+y/m} \qquad \frac{\Delta P}{P} \approx -D_{mod}\,\Delta y $$

*m* est le nombre de compositions par an. En continu, les deux durations sont égales.

Quand les flux **dépendent des taux** (obligation *callable*, MBS), on ne peut plus dériver une formule. On recalcule le prix avec les taux un peu plus haut et un peu plus bas : c'est la **duration effective** (*effective duration*).

$$ D_{eff} = \frac{P_- - P_+}{2\,P_0\,\Delta y} $$

### Le cas de Malik

Son obligation : dix ans, coupon annuel de 3,75 %, rendement de 3,75 %. Elle vaut donc 100. Le calcul donne une duration de Macaulay de 8,52 ans, et une duration modifiée de **8,21**.

- **Un point de base** de hausse : 50 000 000 × 8,21 × 0,0001 = **41 064 euros** de perte. C'est la DV01.
- **Un point** entier : 50 000 000 × 8,21 % = **4 106 394 euros**.

Quatre millions. Sans défaut, sans fraude, sans que personne ait triché. Voilà ce que valait « aucun risque ».

### La convexité, une correction bienvenue

Recalculons **exactement** le prix à 4,75 % : 92,184. La perte est de 3 908 174 euros, un peu **moins** que prévu. Pourquoi ? Parce que la courbe n'est pas une droite.

<figure><img src="figures/duration-convexite.svg" alt="Le prix d'une obligation et son approximation par la duration"/><figcaption>La duration est la tangente ; la convexité mesure la courbure</figcaption></figure>

$$ \frac{\Delta P}{P} \approx -D\,\Delta y + \tfrac{1}{2}\,C\,(\Delta y)^2 $$

Avec une convexité de 82,3 : −8,21 % + ½ × 82,3 × 0,01² = −8,21 % + 0,41 % = **−7,80 %**. L'exact est de −7,82 %. Admirable.

::: remember
Une convexité **positive** est une amie : elle **réduit** la perte quand les taux montent, et **augmente** le gain quand ils baissent. Tout le monde le sait, donc elle se paie.
:::

### Ce qui fait la duration

| Si l'on augmente… | la duration… |
|---|---|
| l'échéance | augmente (en général) |
| le coupon | **diminue** : on est payé plus tôt |
| le rendement | **diminue** |

La duration d'un **portefeuille** est la moyenne des durations, pondérée par les **valeurs**. La DV01, elle, s'additionne simplement.

Un **bullet** concentre tout sur une échéance moyenne ; un **barbell** mélange du très court et du très long. À duration égale, le *barbell* a **plus** de convexité.

### Se couvrir

$$ N = \frac{DV01_{\text{position}}}{DV01_{\text{instrument}}} $$

La position de Malik a une DV01 de 41 064 euros. Un futures a une DV01 de 90 euros : il faut en **vendre** 456. Le même calcul qu'au chapitre 29, raconté autrement.

Pour couvrir **aussi** la convexité, il faut un second instrument, et résoudre deux équations. Les traders d'options appellent cela le gamma ; nous y viendrons.

### Et si les taux ne bougent pas tous ensemble ?

Jusqu'ici, nous avons supposé un déplacement **parallèle** : tous les taux montent du même nombre de points. Hélas, il arrive que le deux ans monte pendant que le trente ans baisse. Une couverture en duration **seule** peut alors perdre beaucoup.

- **Analyse en composantes principales** (*PCA*) : sur des années de données, trois mouvements expliquent presque tout. Le **niveau** (*level*), de loin le premier, la **pente** (*slope*), et la **courbure** (*twist, curvature*).
- **Taux clés** (*key rate 01s*) : on choisit quelques échéances (2, 5, 10, 30 ans), et l'on fait bouger **un seul** taux à la fois. L'effet s'estompe jusqu'au taux clé voisin. La somme des sensibilités redonne à peu près la DV01.
- **Sensibilités par tranches** (*forward-bucket 01s*) : on déplace les taux **à terme** d'une période à la fois.

| Taux clé | 2 ans | 5 ans | 10 ans | 30 ans | Total |
|---|:---:|:---:|:---:|:---:|:---:|
| Sensibilité (euros par bp) | 900 | 3 100 | 36 200 | 800 | 41 000 |

Pour couvrir ce portefeuille, on prend un instrument **par** taux clé. Quatre risques, quatre couvertures.

### Alors, on signe ?

Reprenons les cinq questions de l'avant-propos.

1. **Un centième de point ?** 41 064 euros.
2. **Un point entier ?** Environ 3,9 millions, convexité comprise.
3. **La perte dépassée un jour sur cent ?** 604 850 euros, avec la volatilité du chapitre 31.
4. **Peut-on se couvrir ?** Oui : vendre environ 456 contrats à terme.
5. **Et si le marché se fige ?** La couverture demande des appels de marge. A-t-on prévu l'argent ?

Vous tendez la feuille à Malik. Il la lit. Deux fois.

— « Ah. Et… si j'en prenais plutôt pour vingt ? »

Vous n'avez pas dit non. Vous avez donné un **prix** à son risque. C'est exactement le métier.

### À l'examen

::: exam-question
**Question 1.** Une obligation vaut 104,00. Si les taux montent de 25 points de base, elle vaut 102,10 ; s'ils baissent d'autant, 105,95. Quelle est sa duration effective ?

**A.** 7,70\
**B.** 3,75\
**C.** 14,81\
**D.** 7,40
:::

::: exam-question
**Question 2.** Un portefeuille de 80 millions a une duration modifiée de 7,2 et une convexité de 68. Les taux montent de 75 points de base. Quelle est la variation approximative de sa valeur ?

**A.** −4,17 millions\
**B.** −4,01 millions\
**C.** −4,32 millions\
**D.** −4,47 millions
:::

::: exam-answer
**Question 1, réponse D** *(V12)*. (105,95 − 102,10) ÷ (2 × 104 × 0,0025).

**A** : On divise par le prix, 104, et non par 100.\
**B** : On utilise l'écart total entre les deux prix.\
**C** : Il faut diviser par 2 : les taux ont bougé dans les deux sens.
:::

::: exam-answer
**Question 2, réponse A** *(V12)*. 80 × (−7,2 × 0,0075 + ½ × 68 × 0,0075²).

**B** : Le terme de convexité est multiplié par un demi.\
**C** : Ce calcul oublie la convexité.\
**D** : La convexité positive réduit la perte.
:::

::: summary
- **DV01** : euros par point de base. **Duration modifiée** : % par point. D~mod~ = D~Mac~ ÷ (1 + y/m).
- Flux incertains : duration **effective**, (P~−~ − P~+~) ÷ (2 P~0~ Δy).
- **ΔP/P ≈ −D Δy + ½ C (Δy)²**. La convexité positive aide dans les deux sens.
- Coupon élevé, rendement élevé : duration plus **courte**. *Barbell* : plus convexe que le *bullet*.
- Courbe tordue : **PCA** (niveau, pente, courbure) et **taux clés**.
:::
