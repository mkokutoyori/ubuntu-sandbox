## La duration : la réponse à Malik

> « J'achète pour cinquante millions d'obligations d'État. Aucun risque. Tu signes ? »

Nous y sommes. Nous avons tous les outils. Posons **la** question : de combien change le prix quand les taux bougent ?

### Trois mesures d'une même pente

Quand les taux **montent**, les prix **baissent**. La pente de cette courbe se dit de trois façons.

**En euros.** Une position vaut 10 000 000 euros. Les taux montent d'un point de base, soit 0,01 %, et elle ne vaut plus que 9 995 000. Elle a perdu 5 000 euros : c'est sa **DV01** (*dollar value of a basis point*). Dans la formule, Δy s'écrit en décimal : 0,0001 pour un point de base.

$$ DV01 = -\frac{\Delta P}{10\,000\times\Delta y} $$

**En années.** Une obligation verse 5 dans un an, puis 105 dans deux ans, avec un rendement de 5 %. Combien de temps attend-on son argent ? Presque deux ans, mais un peu moins, à cause du premier coupon. En valeur d'aujourd'hui, le coupon représente 4,76 % du total, et le dernier paiement 95,24 %. L'attente moyenne est de 0,0476 × 1 + 0,9524 × 2 = **{{= 5/1.05/100+2*105/1.05**2/100 ; 2}} ans**. C'est la **duration de Macaulay**. Pour une zéro-coupon, qui ne paie qu'une fois, c'est tout simplement son échéance.

**En pourcentage.** Si les taux montent d'un point, de combien de pour cent le prix baisse-t-il ? C'est la **duration modifiée** (*modified duration*). Pour l'obligation précédente : {{= 5/1.05/100+2*105/1.05**2/100 ; 2}} ÷ 1,05 = {{= (5/1.05/100+2*105/1.05**2/100)/1.05 ; 2}}, soit une baisse d'environ {{= (5/1.05/100+2*105/1.05**2/100)/1.05 ; 2}} %.

$$ D_{mod} = \frac{D_{Mac}}{1+y/m} \qquad \frac{\Delta P}{P} \approx -D_{mod}\,\Delta y $$

*m* est le nombre de compositions par an. En continu, les deux durations sont égales.

Quand les flux **dépendent des taux** (obligation *callable*, MBS), on ne peut plus dériver une formule. On recalcule le prix avec les taux un peu plus haut et un peu plus bas : c'est la **duration effective** (*effective duration*).

$$ D_{eff} = \frac{P_- - P_+}{2\,P_0\,\Delta y} $$

### Le cas de Malik

{{let mb = (y) => bond({face:100,coupon:0.0375,yield:y,years:10})}}
{{let Dmac = macaulayDuration({face:100,coupon:0.0375,yield:0.0375,years:10})}}
{{let Dm = Dmac/1.0375}}
{{let Cx = convexity({face:100,coupon:0.0375,yield:0.0375,years:10})}}
Son obligation : dix ans, coupon annuel de 3,75 %, rendement de 3,75 %. Elle vaut donc 100. Le calcul donne une duration de Macaulay de {{= Dmac ; 2}} ans, et une duration modifiée de **{{= Dm ; 2}}**.

- **Un point de base** de hausse : 50 000 000 × {{= Dm ; 2}} × 0,0001 = **{{= 5000*Dm ; 0}} euros** de perte. C'est la DV01.
- **Un point** entier : 50 000 000 × {{= Dm ; 2}} % = **{{= 5e5*Dm ; 0}} euros**.

Quatre millions. Sans défaut, sans fraude, sans que personne ait triché. Voilà ce que valait « aucun risque ».

### La convexité, une correction bienvenue

Recalculons **exactement** le prix à 4,75 % : {{= mb(0.0475) ; 3}}. La perte est de {{= (100-mb(0.0475))/100*50e6 ; 0}} euros, un peu **moins** que prévu. Pourquoi ? Parce que la courbe n'est pas une droite.

<figure><img src="figures/duration-convexite.svg" alt="Le prix d'une obligation et son approximation par la duration"/><figcaption>La duration est la tangente ; la convexité mesure la courbure</figcaption></figure>

$$ \frac{\Delta P}{P} \approx -D\,\Delta y + \tfrac{1}{2}\,C\,(\Delta y)^2 $$

Avec une convexité de {{= Cx ; 1}} : −{{= Dm ; 2}} % + ½ × {{= Cx ; 1}} × 0,01² = −{{= Dm ; 2}} % + {{= 0.5*Cx*0.01 ; 2}} % = **{{= -Dm+0.5*Cx*0.01 ; 2}} %**. L'exact est de {{= mb(0.0475)-100 ; 2}} %. Admirable.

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

Il y a deux façons de placer 100 avec une duration de 5. Anne achète une seule obligation, à 5 ans : c'est un **bullet**, une balle. Bruno en achète une à 2 ans et une à 10 ans, et rien au milieu : c'est un **barbell**, un haltère, avec un poids à chaque bout. À duration égale, le *barbell* a **plus** de convexité.

### Se couvrir

$$ N = \frac{DV01_{\text{position}}}{DV01_{\text{instrument}}} $$

La position de Malik a une DV01 de {{= 5000*Dm ; 0}} euros. Un futures a une DV01 de 90 euros : il faut en **vendre** {{= 5000*Dm/90 ; 0}}. Le même calcul qu'au chapitre 29, raconté autrement.

Quand l'instrument est une obligation, sa DV01 est souvent donnée **pour 100 de nominal**. Avec une DV01 de 0,08 pour 100, couvrir 8 000 euros demande 8 000 ÷ 0,08 = 100 000 paquets de 100, soit **10 millions** de nominal.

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

1. **Un centième de point ?** {{= 5000*Dm ; 0}} euros.
2. **Un point entier ?** Environ {{= (100-mb(0.0475))/100*50 ; 1}} millions, convexité comprise.
3. **La perte dépassée un jour sur cent ?** {{= z(0.99)*50e6*0.0052 ; 0}} euros, avec la volatilité du chapitre 31.
4. **Peut-on se couvrir ?** Oui : vendre environ {{= 5000*Dm/90 ; 0}} contrats à terme.
5. **Et si le marché se fige ?** La couverture demande des appels de marge. A-t-on prévu l'argent ?

Vous tendez la feuille à Malik. Il la lit. Deux fois.

— « Ah. Et… si j'en prenais plutôt pour vingt ? »

Vous n'avez pas dit non. Vous avez donné un **prix** à son risque. C'est exactement le métier.

### *Barbell* contre *bullet*, le duel

Trois zéro-coupons, à 2, 5 et 10 ans, toutes à 4 % en continu. Deux façons d'avoir une duration de **5** :

- le ***bullet*** : tout sur 5 ans ;
- le ***barbell*** : une part *w* à 2 ans, le reste à 10. Il faut 2w + 10(1 − w) = 5, soit w = **{{= 0.625*100 ; 1}} %**.

{{let xbu = (d) => (exp(-5*d)-1)*100}}
{{let xba = (d) => (0.625*exp(-2*d)+0.375*exp(-10*d)-1)*100}}
En continu, la convexité d'une zéro-coupon est le carré de son échéance : 25 pour le premier, 0,625 × 4 + 0,375 × 100 = **{{= 40 ; 0}}** pour le second.

| Les taux… | *Bullet* | *Barbell* |
|-----------|:--------:|:---------:|
| montent de 2 points | {{= xbu(0.02) ; 2}} % | **{{= xba(0.02) ; 2}} %** |
| ne bougent pas | 0 | 0 |
| baissent de 2 points | +{{= xbu(-0.02) ; 2}} % | **+{{= xba(-0.02) ; 2}} %** |

Le *barbell* gagne dans les deux sens. Alors, qui achète des *bullets* ? Ceux qui savent lire les petites lignes : le tableau suppose un mouvement **parallèle**. Si le deux ans et le dix ans ne bougent pas ensemble, tout change. Et le marché fait payer la convexité : en général, le *barbell* rapporte un peu **moins** quand rien ne bouge.

### Couvrir la duration et la convexité

Un portefeuille a une DV01 de 40 000 et une convexité, mesurée en euros, de 90. Deux instruments sont disponibles :

| | DV01 par contrat | Convexité par contrat |
|---|:---:|:---:|
| Futures à 5 ans | 50 | 0,06 |
| Futures à 30 ans | 200 | 0,60 |

{{let xdet = 50*0.6-200*0.06}}
{{let xx = (40000*0.6-200*90)/xdet}}
{{let xy = (50*90-40000*0.06)/xdet}}
On cherche *x* et *y* tels que 50x + 200y = 40 000 et 0,06x + 0,60y = 90. Solution : **vendre {{= xx ; 0}} contrats à 5 ans et {{= xy ; 0}} à 30 ans**. Vérifiez : 50 × {{= xx ; 0}} + 200 × {{= xy ; 0}} = {{= 50*xx+200*xy ; 0}}. À l'arrondi près, tout y est.

Une règle générale se dessine, et elle vaut pour tout ce livre : **un risque à neutraliser, un instrument**. Deux risques, deux instruments. La direction des risques s'appelle ainsi parce que la direction du risque unique n'aurait rien eu à faire.

### Une couverture par taux clés

Reprenons les sensibilités de Malik : 900, 3 100, 36 200 et 800. Il couvre tout avec le seul futures à dix ans, de DV01 90 : 41 000 ÷ 90 = {{= 41000/90 ; 0}} contrats vendus. Les taux montent de 10 points de base **partout** : perte de 410 000 sur le portefeuille, gain de 410 000 sur la couverture. Parfait.

Mais si le dix ans monte de 5 points et le cinq ans de 25 ?

- portefeuille : −(36 200 × 5 + 3 100 × 25) = {{= -(36200*5+3100*25) ; 0}} ;
- couverture : +41 000 × 5 = {{= 205000 ; 0}} ;
- résultat : **{{= -(36200*5+3100*25)+205000 ; 0}} euros**.

La DV01 totale était nulle, et l'on perd quand même. Une somme nulle peut cacher deux nombres qui ne le sont pas.

### Parier sur la forme de la courbe

La courbe **s'aplatit** (*flattening*) quand l'écart entre taux longs et taux courts diminue ; elle **se pentifie** (*steepening*) quand il augmente. On peut parier dessus sans parier sur le niveau.

{{let xq = 10*0.082/0.019}}
Vous attendez un **aplatissement** : achetez du long, vendez du court, à DV01 égales. Pour 100 de nominal, le 10 ans a une DV01 de 0,082 et le 2 ans de 0,019. Face à 10 millions de 10 ans, il faut vendre 10 × 0,082 ÷ 0,019 = **{{= xq ; 1}} millions** de 2 ans. Si tous les taux montent ensemble, rien ne se passe. Si l'écart se resserre, vous gagnez. Pour un pari de pentification, on inverse tout.

### D'un KR01 à une duration

Les sensibilités par taux clé s'appellent des ***KR01***, celles par tranche des ***forward-bucket 01s***. Chacune se convertit en duration, comme la DV01 :

$$ D_k = \frac{10\,000 \times KR01_k}{P} $$

Reprenons le portefeuille de Malik, 50 millions, et son KR01 à 10 ans de 36 200 : 10 000 × 36 200 ÷ 50 000 000 = **{{= 36200*10000/50e6 ; 2}}**. Avec les quatre taux clés : 10 000 × 41 000 ÷ 50 000 000 = **{{= 41000*10000/50e6 ; 1}}**. On retrouve sa duration, et l'on voit enfin **où** elle se cache.

### À l'examen

{{drill:ch37}}

::: summary
- **DV01** : euros par point de base. **Duration modifiée** : % par point. D~mod~ = D~Mac~ ÷ (1 + y/m).
- Flux incertains : duration **effective**, (P~−~ − P~+~) ÷ (2 P~0~ Δy).
- **ΔP/P ≈ −D Δy + ½ C (Δy)²**. La convexité positive aide dans les deux sens.
- Coupon élevé, rendement élevé : duration plus **courte**. *Barbell* : plus convexe que le *bullet*.
- Courbe tordue : **PCA** (niveau, pente, courbure) et **taux clés**.
- Même duration : le *barbell* gagne sur un mouvement **parallèle**, pas forcément sur une torsion. **Un risque, un instrument.**
:::
