## Combien perd-on si les taux montent ?

« Nous avons 10 millions d'euros d'obligations. Si les taux montent d'un point, combien perdons-nous ? » Nadia pose cette question à son analyste tous les lundis. Il pourrait recalculer le prix de chaque obligation au nouveau taux. Avec deux cents obligations, la matinée y passerait.

Il existe un raccourci. Il est presque exact quand les taux bougent peu, et l'on sait le corriger quand ils bougent beaucoup.

### La duration modifiée

Au chapitre précédent, notre obligation de 5 ans au coupon de 6 % avait une duration de Macaulay de {{= macaulayDuration({face:100,coupon:0.06,yield:0.06,years:5}) ; 3}} ans. Divisons ce nombre par 1 plus le taux :

{{let mac = macaulayDuration({face:100,coupon:0.06,yield:0.06,years:5})}}
{{let mod = mac/1.06}}
$$ ModDur = \frac{MacDur}{1 + r} $$

{{= mac ; 3}} ÷ 1,06 = **{{= mod ; 3}}**. C'est la **duration modifiée** (*modified duration*). Ce nombre a une signification très pratique : **si le rendement monte de 1 point, le prix baisse d'environ {{= mod ; 1}} %**.

Vérifions avec le tableau du chapitre 61. Quand le rendement de cette obligation passait de 6 à 7 %, son prix perdait {{= 100-bond({face:100,coupon:0.06,yield:0.07,years:5}) ; 2}} %. Le raccourci annonce {{= mod ; 2}}. C'est très proche.

En formule :

$$ \%\Delta P \approx -ModDur \times \Delta y $$

%ΔP est la variation du prix en pourcentage. Δy (« delta y ») est la variation du rendement. Le signe moins rappelle que les deux vont en sens contraires.

::: warning
r est le taux **par période**. Pour une obligation à coupons semestriels qui rapporte 6 % par an, on divise par 1,03.
:::

### Mesurer la duration sans la formule

Il arrive que l'on ne puisse pas appliquer la formule, mais que l'on sache calculer des prix. On fait alors un petit essai : on baisse un peu le rendement, on le monte un peu, et l'on regarde de combien le prix a bougé en tout.

{{let pm = bond({face:100,coupon:0.06,yield:0.055,years:5})}}
{{let pp = bond({face:100,coupon:0.06,yield:0.065,years:5})}}
Avec notre obligation à 100, essayons 0,5 point de chaque côté.

- Rendement de 5,5 % : prix de {{= pm ; 3}}, noté PV~−~ (le taux a **baissé**).
- Rendement de 6,5 % : prix de {{= pp ; 3}}, noté PV~+~ (le taux a **monté**).

$$ \text{ModDur approx.} = \frac{PV_- - PV_+}{2 \times \Delta y \times PV_0} $$

PV~0~ est le prix de départ. ({{= pm ; 3}} − {{= pp ; 3}}) ÷ (2 × 0,005 × 100) = **{{= (pm-pp)/(2*0.005*100) ; 3}}**. On retrouve la duration modifiée. Le 2 vient de ce que l'écart entre les deux essais est de deux fois Δy.

### Traduire en euros

Nadia veut des euros, pas des pourcentages. On multiplie la duration modifiée par la valeur de la position (prix plein) : 10 000 000 × {{= mod ; 3}} = {{= 1e7*mod ; 0}}. C'est la **duration monétaire** (*money duration*). Pour un point de hausse, on en prend 1 % : la perte est d'environ **{{= 1e5*mod ; 0}} euros**.

Les professionnels parlent souvent d'une hausse plus petite, d'un point de base (0,01 %). La perte correspondante s'appelle la **valeur d'un point de base** (*price value of a basis point*, PVBP) : ici **{{= 1e7*mod/10000 ; 0}} euros**. Si les taux montent de 12 points de base dans la journée, il suffit de multiplier par 12.

### Qu'est-ce qui rend une obligation sensible ?

La duration est une date moyenne. Tout ce qui repousse l'argent vers l'avenir l'augmente. Tout ce qui le rapproche la diminue.

- Une **échéance** plus lointaine l'augmente. C'est vrai presque toujours ; il existe une exception pour certaines obligations très longues, vendues loin sous le pair.
- Un **coupon** plus gros la diminue : on récupère davantage d'argent en chemin.
- Un **rendement** plus élevé la diminue : les paiements lointains, divisés par un nombre plus grand, pèsent moins.
- Le **temps qui passe** la diminue, jour après jour. Elle remonte un peu au moment où un coupon est versé, car le paiement le plus proche vient de disparaître.

### Corriger pour les grands mouvements

Essayons une hausse de 2 points. La duration annonce une perte de 2 × {{= mod ; 3}} = {{= 2*mod ; 2}} %. Le vrai calcul donne {{= 100-bond({face:100,coupon:0.06,yield:0.08,years:5}) ; 2}} %. Le raccourci a exagéré.

Pourquoi ? Nous avons vu que le prix suit une courbe. La duration la remplace par une droite. Tout près du point de départ, la droite et la courbe se confondent. Plus loin, la courbe s'écarte, toujours **au-dessus** de la droite. La duration exagère donc les pertes et sous-estime les gains.

On corrige avec un second terme, qui mesure à quel point la courbe est courbée : la **convexité** (*convexity*).

$$ \%\Delta P \approx -ModDur \times \Delta y + \frac{1}{2} \times \text{Conv} \times (\Delta y)^2 $$

{{let cv = convexity({face:100,coupon:0.06,yield:0.06,years:5})}}
{{let true2 = bond({face:100,coupon:0.06,yield:0.08,years:5})-100}}
La convexité de notre obligation est de {{= cv ; 2}}. Calculons, avec Δy = 0,02.

1. Effet de la duration : −{{= mod ; 3}} × 0,02 = {{= -mod*2 ; 3}} %.
2. Effet de la convexité : ½ × {{= cv ; 2}} × 0,02² = 0,00{{= 0.5*cv*0.0004*1e5 ; 0}}, soit +{{= 0.5*cv*0.0004*100 ; 3}} %.
3. Total : **{{= -mod*2+0.5*cv*0.0004*100 ; 3}} %**.

Le vrai calcul donnait {{= true2 ; 3}} %. L'erreur a presque disparu. Si vous avez étudié les développements limités, vous venez d'en faire un d'ordre 2.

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

{{let pd = 0.4*2+0.35*5+0.25*12}}
{{let pcx = 0.4*5+0.35*32+0.25*190}}
Duration du portefeuille : 0,40 × 2 + 0,35 × 5 + 0,25 × 12 = **{{= pd ; 2}}**. Convexité : 0,40 × 5 + 0,35 × 32 + 0,25 × 190 = **{{= pcx ; 1}}**.

L'analyste peut donc répondre à Nadia en quelques secondes. Mais il doit ajouter une précision. Ce calcul suppose que **tous** les taux montent d'un point en même temps, le court comme le long. On appelle cela un **déplacement parallèle** de la courbe. Dans la réalité, les taux courts peuvent monter pendant que les longs baissent.

### À l'examen

{{drill:ch065}}

Nous avons aussi supposé, sans le dire, que les paiements de l'obligation ne changent jamais. Or, pour une obligation rachetable, c'est faux. Voilà deux hypothèses à lever.

::: summary
- Duration modifiée = Macaulay ÷ (1 + taux par période). Pour 1 point de taux, le prix varie d'environ ModDur %.
- %ΔP ≈ −ModDur × Δy + ½ × Conv × (Δy)².
- Par essai : (PV~−~ − PV~+~) ÷ (2 × Δy × PV~0~) et (PV~−~ + PV~+~ − 2PV~0~) ÷ ((Δy)² × PV~0~).
- Duration monétaire = ModDur × valeur. **PVBP** : effet d'un point de base.
- Duration plus longue : échéance longue, petit coupon, petit rendement.
- Portefeuille : moyenne pondérée, valable si tous les taux bougent ensemble.
:::
