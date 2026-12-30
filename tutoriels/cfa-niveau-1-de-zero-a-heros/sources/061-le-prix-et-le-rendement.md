## Le prix et le rendement

Voici le chapitre central de la partie. Il tient en une phrase : **le prix est la valeur actuelle des flux**, et le **rendement** est le taux qui fait tomber juste.

### Du rendement au prix

Obligation : nominal 100, coupon annuel de 6 %, 5 ans. (On cote en pourcentage du nominal.) Le marché exige 7 %.

`N` 5, `I/Y` 7, `PMT` 6, `FV` 100, `CPT` `PV` : **{{= bond({face:100,coupon:0.06,yield:0.07,years:5}) ; 3}}**.

Refaisons-le à la main, une fois, pour voir ce que la touche `CPT` cache :

| Année | Flux | Divisé par | Valeur aujourd'hui |
|:---:|:---:|:---:|:---:|
| 1 | 6 | 1,07 | {{= 6/1.07 ; 3}} |
| 2 | 6 | 1,07² | {{= 6/1.07**2 ; 3}} |
| 3 | 6 | 1,07³ | {{= 6/1.07**3 ; 3}} |
| 4 | 6 | 1,07⁴ | {{= 6/1.07**4 ; 3}} |
| 5 | 106 | 1,07⁵ | {{= 106/1.07**5 ; 3}} |
| | | **Total** | **{{= bond({face:100,coupon:0.06,yield:0.07,years:5}) ; 3}}** |

Près de 80 % de la valeur vient de la dernière ligne. Retenez-le : c'est elle qui rend les obligations longues si nerveuses.

| Le marché exige… | Prix | On dit |
|:---:|:---:|--------|
| 5 % | {{= bond({face:100,coupon:0.06,yield:0.05,years:5}) ; 3}} | au-dessus du pair (*premium*) |
| 6 % | {{= bond({face:100,coupon:0.06,yield:0.06,years:5}) ; 3}} | au pair (*par*) |
| 7 % | {{= bond({face:100,coupon:0.06,yield:0.07,years:5}) ; 3}} | sous le pair (*discount*) |

Logique : si votre obligation verse 6 % quand les nouvelles en versent 7, personne ne la paiera 100.

**Du prix au rendement.** Elle cote 98 : `PV` −98, `CPT` `I/Y`. C'est le **rendement à l'échéance** (*yield-to-maturity*, YTM) : le TRI de l'obligation.

::: warning
Le YTM n'est ce que vous gagnerez que si **trois** conditions sont réunies : vous gardez jusqu'à l'échéance, l'émetteur paie tout, et vous **replacez** chaque coupon au même taux. La troisième n'est presque jamais vraie.
:::

Mesurons cette troisième condition. Vous achetez l'obligation {{= bond({face:100,coupon:0.06,yield:0.07,years:5}) ; 2}}, pour un YTM de 7 %, mais vous ne replacez vos coupons qu'à 3 %. Au bout de cinq ans, les coupons et leurs intérêts valent 6 × (1,03⁵ − 1) ÷ 0,03 = {{= 6*(1.03**5-1)/0.03 ; 2}}. Avec le nominal, vous avez {{= 100+6*(1.03**5-1)/0.03 ; 2}}. Votre rendement réel est de **{{= (((100+6*(1.03**5-1)/0.03)/bond({face:100,coupon:0.06,yield:0.07,years:5}))**0.2-1)*100 ; 2}} %** par an, pas 7. Personne n'a fait défaut, et il manque pourtant près d'un demi-point.

### Quatre lois, à savoir par cœur

1. **Relation inverse** : le rendement monte, le prix baisse.
2. **Effet du coupon** : à échéance égale, un **petit** coupon rend l'obligation **plus** sensible.
3. **Effet de l'échéance** : à coupon égal, une échéance **longue** la rend plus sensible (presque toujours).
4. **Convexité** : pour un même choc, le prix monte **plus** quand le taux baisse qu'il ne baisse quand le taux monte.

Vérifions les trois dernières avec des nombres. Le rendement est partout de 6 %, puis il bouge d'un point :

| Obligation | Taux à 5 % | Taux à 7 % |
|------------|:---:|:---:|
| 5 ans, coupon 6 % | +{{= bond({face:100,coupon:0.06,yield:0.05,years:5})-100 ; 2}} % | {{= bond({face:100,coupon:0.06,yield:0.07,years:5})-100 ; 2}} % |
| 5 ans, coupon 2 % | +{{= (bond({face:100,coupon:0.02,yield:0.05,years:5})/bond({face:100,coupon:0.02,yield:0.06,years:5})-1)*100 ; 2}} % | {{= (bond({face:100,coupon:0.02,yield:0.07,years:5})/bond({face:100,coupon:0.02,yield:0.06,years:5})-1)*100 ; 2}} % |
| 20 ans, coupon 6 % | +{{= bond({face:100,coupon:0.06,yield:0.05,years:20})-100 ; 2}} % | {{= bond({face:100,coupon:0.06,yield:0.07,years:20})-100 ; 2}} % |

La deuxième ligne bouge plus que la première (effet du coupon). La troisième, bien davantage (effet de l'échéance). Et sur chaque ligne, le gain dépasse la perte (convexité).

<figure><img src="figures/prix-rendement.svg" alt="Le prix d'une obligation selon son rendement"/><figcaption>La courbe descend, et elle est bombée : toute la suite de la partie se lit sur ce dessin</figcaption></figure>

Et le temps ? Si le rendement ne bouge pas, le prix glisse doucement vers 100. Une obligation achetée 95,9 vaudra 100 à la fin : on l'appelle la **trajectoire à rendement constant** (*constant-yield price trajectory*). Ce rapprochement est l'**attraction du pair** (*pull to par*).

### Entre deux coupons

Vous achetez l'obligation 120 jours après le dernier coupon. Le vendeur a droit à 120 jours d'intérêts. Vous les lui payez : ce sont les **intérêts courus** (*accrued interest*).

$$ \text{prix plein} = PV_{\text{dernier coupon}} \times (1 + r)^{t/T} $$

- **Prix plein** (*full price*, *dirty*) : ce que l'on paie vraiment.
- **Prix pied de coupon** (*flat*, *clean*, *quoted price*) : prix plein − intérêts courus. C'est lui qui s'affiche, pour éviter des sauts à chaque coupon.

{{let pvc = bond({face:100,coupon:0.06,yield:0.07,years:5})}}
{{let full = pvc*1.07**(120/360)}}
Avec 120 jours sur 360 :

- valeur au dernier coupon, à 7 % : {{= pvc ; 3}} ;
- prix plein : {{= pvc ; 3}} × 1,07^120/360^ = **{{= full ; 3}}** ;
- intérêts courus : 6 × 120/360 = **{{= 2 ; 3}}** ;
- prix affiché : **{{= full-2 ; 3}}**.

::: remember
On compose la valeur au taux de **marché**. On compte les courus sur le **coupon**. Deux taux différents, dans deux lignes différentes.
:::

**Compter les jours** est une convention (*day count*) : *actual/actual* pour beaucoup de titres d'État, **30/360** pour beaucoup d'entreprises, où chaque mois compte 30 jours. Vous qui avez déjà débogué un fuseau horaire, vous compatissez.

### Pas de prix ? On interpole

Une obligation de 4 ans, notée BBB, n'a pas été échangée depuis deux mois. Idriss utilise le ***matrix pricing*** : il prend des obligations semblables qui, elles, s'échangent.

- BBB à 3 ans, coupon de 5 % : rendement de 5,40 % ;
- BBB à 5 ans, coupon de 5,5 % : rendement de 6,00 %.

À 4 ans, à mi-chemin : **{{= 5.7 ; 2}} %**. Prix de notre obligation, au coupon de 5 % : **{{= bond({face:100,coupon:0.05,yield:0.057,years:4}) ; 3}}**. Une interpolation linéaire, rien d'autre. On l'utilise aussi pour fixer la marge d'une obligation **nouvelle**.

### À l'examen

{{drill:ch061}}

::: summary
- Prix = `N`, `I/Y`, `PMT`, `FV` → `PV`. Rendement = `PV` négatif → `I/Y`.
- Coupon < rendement : sous le pair. Coupon > rendement : au-dessus.
- Plus sensible : **long** et **petit coupon**. Courbe **convexe**.
- Prix plein = PV × (1 + r)^t/T^ ; affiché = plein − courus.
- *Matrix pricing* : interpoler les rendements de titres comparables.
:::
