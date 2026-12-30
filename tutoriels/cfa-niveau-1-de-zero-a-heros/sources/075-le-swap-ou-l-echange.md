## Le swap, ou l'échange

Merisier a un emprunt de 40 millions à taux **variable**. Agathe ne dort plus : et si les taux montent ? Rembourser l'emprunt coûterait cher. Elle garde l'emprunt, et change les flux.

### La mécanique

**Swap de taux** (*interest rate swap*), notionnel de 40 millions, 3 ans. Merisier **paie** 3,95 % fixe, et **reçoit** le taux variable MRR.

| Flux annuel | |
|---|---|
| Emprunt : elle paie à la banque | MRR + 1,5 % |
| Swap : elle reçoit | MRR |
| Swap : elle paie | 3,95 % |
| **Total** | **5,45 % fixe** |

Les MRR s'annulent. Le notionnel ne s'échange **pas** : on ne paie que la **différence**. Si MRR = 3 %, elle verse 0,95 % × 40 M = {{= 0.38 ; 2}} M€ ; si MRR = 5 %, elle reçoit {{= 0.42 ; 2}} M€.

Suivons trois années, avec des taux qui montent :

| Année | MRR | Reçoit | Paie | Net du swap | Intérêts à la banque | **Coût total** |
|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| 1 | 2 % | 0,80 | 1,58 | −0,78 | 1,40 | **2,18** |
| 2 | 4 % | 1,60 | 1,58 | +0,02 | 2,20 | **2,18** |
| 3 | 6 % | 2,40 | 1,58 | +0,82 | 3,00 | **2,18** |

(En millions d'euros.) Les intérêts versés à la banque doublent, et le coût total ne bouge pas d'un centime : 5,45 % de 40 millions, tous les ans. Agathe peut dormir. Remarquez aussi le prix de ce sommeil : la première année, sans swap, elle n'aurait payé que 1,40.

Celui qui paie le fixe s'appelle le **payeur fixe** (*fixed-rate payer*). Il gagne quand les taux **montent**.

### Comment fixer 3,95 % ?

Un swap est une **suite de forwards** sur taux. Mais avec une différence : dans la suite, chaque forward aurait **son** prix (2,00 % ; 4,01 % ; 6,03 %, au chapitre 63). Un swap n'a qu'**un seul** taux fixe pour toutes les périodes. Une sorte de moyenne.

Au départ, la valeur totale est **nulle**. Donc :

$$ \text{taux du swap} = \frac{1 - DF_n}{\sum DF_i} $$

C'est exactement le **taux au pair** du chapitre 63 : **{{= (1-1/1.04**3)/(1/1.02+1/1.03**2+1/1.04**3)*100 ; 2}} %**.

::: question
Si le total vaut zéro, chaque morceau aussi ?
:::

Non ! Courbe montante : la première année, le payeur fixe verse 3,95 et reçoit 2,00. Il perd. La troisième, il reçoit 6,03. Il gagne. Les premiers morceaux ont une valeur négative, les derniers une valeur positive. Vérifions que tout s'annule. Actualisons ce que le payeur fixe reçoit en net, avec les facteurs du chapitre 63 :

{{let sw = (1-1/1.04**3)/(1/1.02+1/1.03**2+1/1.04**3)*100}}
{{let n1 = (2-sw)/1.02}}
{{let n2 = ((1.03**2/1.02-1)*100-sw)/1.03**2}}
{{let n3 = ((1.04**3/1.03**2-1)*100-sw)/1.04**3}}
- année 1 : (2,00 − 3,95) ÷ 1,02 = {{= n1 ; 2}} ;
- année 2 : (4,01 − 3,95) ÷ 1,03² = +{{= n2 ; 2}} ;
- année 3 : (6,03 − 3,95) ÷ 1,04³ = +{{= n3 ; 2}}.

Total : zéro, aux arrondis près. On parle de contrats « **hors marché** » (*off-market*). Conséquence : le risque de contrepartie n'est pas réparti également dans le temps.

### Sa valeur, ensuite

Un autre regard : payer fixe et recevoir variable, c'est **acheter une obligation à taux variable** et **vendre une obligation à taux fixe**.

$$ V_{\text{payeur fixe}} = \text{valeur du variable} - \text{valeur du fixe} $$

Un an plus tard, les taux ont monté. La courbe est plate à 5 %, il reste deux ans.

- Variable, juste après une révision : au pair, 100.
- Fixe à 3,95 % sur 2 ans, à 5 % : {{= bond({face:100,coupon:0.0395,yield:0.05,years:2}) ; 3}}.
- Valeur : **{{= 100-bond({face:100,coupon:0.0395,yield:0.05,years:2}) ; 3}}** pour 100 de notionnel, soit {{= 0.4*(100-bond({face:100,coupon:0.0395,yield:0.05,years:2})) ; 2}} million pour Merisier.

```python
def valeur_payeur(taux_fixe, courbe):
    df = [(1 + z) ** -(t + 1) for t, z in enumerate(courbe)]
    variable = 1 - df[-1]
    fixe = taux_fixe * sum(df)
    return (variable - fixe) * 100

for niveau in (0.03, 0.0395, 0.05):
    print(f"courbe à {niveau:.2%} : valeur pour le payeur fixe {valeur_payeur(0.0395, [niveau] * 2):+.2f}")
```

{{output}}

Prix et valeur, encore : le **prix** du swap (son taux fixe) ne bouge plus ; sa **valeur** monte et descend.

### Pourquoi un swap plutôt qu'une suite de forwards ?

Un seul contrat, une seule négociation, un seul taux, et de la liquidité. Un gérant obligataire s'en sert pour changer la **duration** de son portefeuille en un appel : **recevoir** le fixe l'**allonge** (comme acheter une obligation) ; **payer** le fixe la **raccourcit**.

### D'autres échanges

- **Swap de devises** (*currency swap*) : des intérêts dans deux monnaies ; cette fois, les notionnels s'échangent souvent.
- **Swap d'actions** (*equity swap*) : le rendement d'un indice contre un taux fixe. Attention : si l'indice **baisse**, celui qui devait recevoir… paie aussi la baisse.
- ***Total return swap*** : tout le rendement d'un actif contre un taux.

### À l'examen

{{drill:ch075}}

::: summary
- Payeur fixe : gagne si les taux **montent**. Le notionnel ne s'échange pas (swap de taux).
- Swap = suite de forwards avec un **même** taux fixe. Taux = (1 − DF~n~) ÷ ΣDF = taux au pair.
- Valeur totale nulle au départ, mais **pas** celle de chaque morceau.
- Payeur fixe = obligation variable achetée − obligation fixe vendue.
- Recevoir le fixe **allonge** la duration.
:::
