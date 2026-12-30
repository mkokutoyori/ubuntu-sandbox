## Combien vais-je perdre ?

« Si les taux montent d'un point, on perd combien ? » Nadia pose la question tous les lundis. Il faut répondre en cinq secondes, sans recalculer cent prix. On prend une droite, puis on corrige avec une courbe.

### La duration modifiée

$$ ModDur = \frac{MacDur}{1 + r} \qquad\qquad \%\Delta P \approx -ModDur \times \Delta y $$

r est le taux **par période**. C'est la pente de la courbe prix-rendement, en pourcentage du prix.

{{let mac = macaulayDuration({face:100,coupon:0.06,yield:0.06,years:5})}}
{{let mod = mac/1.06}}
Notre obligation : {{= mac ; 3}} ÷ 1,06 = **{{= mod ; 3}}**. Si le rendement monte de 1 %, le prix baisse d'environ **{{= mod ; 2}} %**.

**Quand on n'a pas la formule**, on la mesure, comme une dérivée numérique :

$$ \text{ModDur approx.} = \frac{PV_- - PV_+}{2 \times \Delta y \times PV_0} $$

{{let pm = bond({face:100,coupon:0.06,yield:0.055,years:5})}}
{{let pp = bond({face:100,coupon:0.06,yield:0.065,years:5})}}
Avec 50 points de base : PV~−~ = {{= pm ; 3}}, PV~+~ = {{= pp ; 3}}. ({{= pm ; 3}} − {{= pp ; 3}}) ÷ (2 × 0,005 × 100) = **{{= (pm-pp)/(2*0.005*100) ; 3}}**. Un point avant, un point après, on divise par l'écart : une différence finie centrée.

### En euros

- **Duration en monnaie** (*money duration*) = ModDur × prix plein de la **position**. Vous détenez 10 millions : 10 000 000 × {{= mod ; 3}} = {{= 1e7*mod ; 0}}. Un choc de 1 % coûte environ {{= 1e5*mod ; 0}} euros.
- **Valeur d'un point de base** (*price value of a basis point*, PVBP) = (PV~−~ − PV~+~) ÷ 2, pour un choc de **0,01 %**. Ici {{= 1e7*mod/10000 ; 0}} euros. « On perd quatre mille euros par point de base. » C'est ainsi que parlent les salles de marché.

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

{{let cv = convexity({face:100,coupon:0.06,yield:0.06,years:5})}}
{{let true2 = bond({face:100,coupon:0.06,yield:0.08,years:5})-100}}
Convexité de notre obligation : **{{= cv ; 2}}**. Choc de +2 % :

- duration : −{{= mod ; 3}} × 0,02 = {{= -mod*2 ; 3}} % ;
- convexité : ½ × {{= cv ; 2}} × 0,02² = +{{= 0.5*cv*0.0004*100 ; 3}} % ;
- total : **{{= -mod*2+0.5*cv*0.0004*100 ; 3}} %** ; le vrai calcul donne {{= true2 ; 3}} %.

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

{{let pd = 0.4*2+0.35*5+0.25*12}}
{{let pcx = 0.4*5+0.35*32+0.25*190}}
Duration : 0,40 × 2 + 0,35 × 5 + 0,25 × 12 = **{{= pd ; 2}}**. Convexité : **{{= pcx ; 1}}**.

Le piège : cette moyenne suppose que **tous** les rendements bougent **pareil** (*parallel shift*). En réalité, le court peut monter pendant que le long baisse. Deux portefeuilles de même duration peuvent alors vivre des journées opposées. Le chapitre suivant s'en occupe.

### À l'examen

{{drill:ch065}}

::: summary
- ModDur = MacDur ÷ (1 + r par période). %ΔP ≈ −ModDur × Δy + ½ × Conv × Δy².
- Approximations : (PV~−~ − PV~+~) ÷ (2ΔyPV~0~), et (PV~−~ + PV~+~ − 2PV~0~) ÷ (Δy²PV~0~).
- *Money duration* = ModDur × valeur. **PVBP** = effet de 0,01 %.
- Duration longue : longue échéance, petit coupon, petit rendement.
- Portefeuille : moyenne pondérée, valable pour un déplacement **parallèle**.
:::
