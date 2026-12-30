## Les swaps

Merisier a emprunté 40 millions d'euros à taux **variable** : chaque année, elle paie le taux de référence du marché (MRR) plus 1,5 %. Si ce taux passe de 2 à 6 %, ses intérêts doublent. La directrice financière préférerait un taux fixe. Mais la banque refuse de modifier le prêt, et le rembourser entraînerait des pénalités.

Elle peut garder ce prêt et signer, avec un autre établissement, un second contrat qui en corrige l'effet. Ce contrat est un **swap de taux d'intérêt** (*interest rate swap*). *Swap* veut dire « échange ».

### Comment l'échange fonctionne

Le swap porte sur 40 millions et dure trois ans. Merisier s'engage à payer chaque année un taux fixe de 3,95 %. En face, l'établissement s'engage à lui payer le MRR.

Additionnons tout ce que Merisier paie et reçoit :

- à sa banque, elle paie MRR + 1,5 % ;
- du swap, elle reçoit MRR ;
- au swap, elle paie 3,95 %.

Le MRR payé et le MRR reçu s'annulent. Il reste 1,5 + 3,95 = **5,45 %**, fixe, quoi qu'il arrive.

Vérifions avec trois années où les taux montent (en millions d'euros).

| Année | MRR | Reçu du swap | Payé au swap | Intérêts à la banque | Coût total |
|:---:|:---:|:---:|:---:|:---:|:---:|
| 1 | 2 % | 0,80 | 1,58 | 1,40 | **2,18** |
| 2 | 4 % | 1,60 | 1,58 | 2,20 | **2,18** |
| 3 | 6 % | 2,40 | 1,58 | 3,00 | **2,18** |

Les intérêts versés à la banque font plus que doubler, et le total ne bouge pas. Remarquez toutefois la première année : sans le swap, elle n'aurait payé que 1,40. La tranquillité a un prix.

En pratique, les 40 millions ne changent jamais de main ; ils servent seulement à calculer. Et l'on ne verse que la **différence**. La première année, Merisier paie 1,58 − 0,80 = 0,78 million. La troisième, elle reçoit 2,40 − 1,58 = 0,82 million.

Celle qui paie le taux fixe s'appelle le **payeur fixe** (*fixed-rate payer*). Elle gagne quand les taux **montent**.

### D'où viennent ces 3,95 % ?

Le chapitre 74 a montré comment fixer un taux pour **une** période future. Un swap ressemble à une suite de contrats de ce type, un par année. Avec les taux du chapitre 63, ces contrats auraient trois prix différents : 2,00 % la première année, {{= (1.03**2/1.02-1)*100 ; 2}} % la deuxième, {{= (1.04**3/1.03**2-1)*100 ; 2}} % la troisième. Mais un swap n'a qu'**un seul** taux fixe pour toute la durée. Il doit être choisi pour que l'échange soit équitable **au total**.

Quel taux fixe vaut autant que tous les taux variables à venir ? C'est la question que nous nous étions posée pour le taux au pair, et la réponse est la même :

$$ \text{taux du swap} = \frac{1 - DF_n}{DF_1 + DF_2 + \dots + DF_n} $$

DF~i~ est le facteur d'actualisation de l'année i, c'est-à-dire la valeur aujourd'hui d'un euro reçu cette année-là. Avec les taux de 2, 3 et 4 % : **{{= (1-1/1.04**3)/(1/1.02+1/1.03**2+1/1.04**3)*100 ; 2}} %**.

::: question
L'échange est équitable au total. L'est-il aussi chaque année ?
:::

Non. La première année, Merisier paie 3,95 et l'on s'attend à ce qu'elle reçoive 2,00 : elle y perd. La troisième, elle s'attend à recevoir {{= (1.04**3/1.03**2-1)*100 ; 2}} : elle y gagne. Actualisons ces écarts.

{{let sw = (1-1/1.04**3)/(1/1.02+1/1.03**2+1/1.04**3)*100}}
{{let n1 = (2-sw)/1.02}}
{{let n2 = ((1.03**2/1.02-1)*100-sw)/1.03**2}}
{{let n3 = ((1.04**3/1.03**2-1)*100-sw)/1.04**3}}
- Année 1 : (2,00 − {{= sw ; 2}}) ÷ 1,02 = {{= n1 ; 2}}.
- Année 2 : ({{= (1.03**2/1.02-1)*100 ; 2}} − {{= sw ; 2}}) ÷ 1,03² = +{{= n2 ; 2}}.
- Année 3 : ({{= (1.04**3/1.03**2-1)*100 ; 2}} − {{= sw ; 2}}) ÷ 1,04³ = +{{= n3 ; 2}}.

La somme est nulle (aux arrondis près), mais chaque morceau ne l'est pas. Cela a une conséquence : quand la courbe monte, c'est surtout vers la fin que l'autre partie devra de l'argent à Merisier. C'est donc à la fin que sa faillite serait gênante.

### Que vaut le swap un an plus tard ?

Un an a passé. Les taux ont monté et sont maintenant de 5 % pour toutes les durées. Merisier paie toujours 3,95 %. C'est une bonne affaire. Combien vaut-elle ?

Une astuce rend le calcul facile. Payer un taux fixe et recevoir un taux variable, c'est comme si Merisier avait **émis** une obligation à taux fixe et **acheté** une obligation à taux variable.

$$ V_{\text{payeur fixe}} = \text{valeur de l'obligation variable} - \text{valeur de l'obligation fixe} $$

- L'obligation variable vient d'ajuster son coupon : elle vaut 100 (chapitre 62).
- L'obligation fixe verse 3,95 % pendant encore 2 ans, alors que le marché exige 5 %. Elle vaut {{= bond({face:100,coupon:0.0395,yield:0.05,years:2}) ; 2}}.

Le swap vaut donc 100 − {{= bond({face:100,coupon:0.0395,yield:0.05,years:2}) ; 2}} = **{{= 100-bond({face:100,coupon:0.0395,yield:0.05,years:2}) ; 2}}** pour 100 de notionnel, soit {{= 0.4*(100-bond({face:100,coupon:0.0395,yield:0.05,years:2})) ; 2}} million pour 40 millions. Le programme fait le même calcul pour trois niveaux de taux.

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

Comme pour le *forward*, le **prix** du swap (son taux fixe) ne change plus, mais sa **valeur** varie tous les jours.

### Un outil pour les gérants d'obligations

Un gérant pense que les taux vont baisser. Il veut donc un portefeuille plus sensible, avec une duration plus longue. Plutôt que d'acheter des obligations, il signe un swap où il **reçoit** le taux fixe. C'est comme s'il avait acheté une obligation à taux fixe : la duration de son portefeuille **augmente**. S'il paie le taux fixe, elle diminue.

Un seul contrat, une seule négociation : c'est ce qui a rendu les swaps si populaires, plus que des suites de contrats à terme.

### Échanger autre chose que des taux

**Deux monnaies.** Merisier a emprunté 20 millions d'euros, mais c'est sa filiale japonaise qui a besoin d'argent, en yens. Elle remet les euros à une banque, qui lui donne la somme équivalente en yens. Pendant cinq ans, Merisier paie des intérêts en yens et reçoit des intérêts en euros, qui lui servent à payer ses propres prêteurs. À la fin, chacun rend la somme de départ. C'est un **swap de devises** (*currency swap*). Contrairement au swap de taux, les montants de base sont ici souvent échangés.

**Un indice.** Un gérant voudrait gagner ce que gagne la Bourse, sans acheter mille actions. Il signe un **swap d'actions** (*equity swap*) : il recevra le rendement de l'indice et paiera 3 %. Si l'indice monte de 8 %, il reçoit 8 − 3 = 5 %. Si l'indice **baisse** de 6 %, il doit payer cette baisse **et** le taux : 6 + 3 = 9 %. Cette seconde situation surprend beaucoup de candidats.

**Tout ce que rapporte un titre.** Une obligation valait 100. En un an, elle verse un coupon de 5 et son prix tombe à 97. Elle a donc rapporté 5 − 3 = 2 en tout. Dans un *total return swap*, l'un reçoit ce 2 %, revenus et variation de prix compris, et paie un taux convenu. Il a le résultat du titre sans en être propriétaire.

### À l'examen

{{drill:ch075}}

Tous les contrats vus jusqu'ici obligent les deux parties. Il reste le plus délicat : celui où l'une d'elles garde le choix.

::: summary
- Payer le fixe et recevoir le variable transforme un emprunt variable en emprunt fixe. Le notionnel ne s'échange pas ; on verse la différence.
- Le payeur fixe gagne si les taux **montent**.
- Taux du swap = (1 − DF~n~) ÷ somme des DF = taux au pair.
- Valeur totale nulle au départ, mais pas celle de chaque période.
- Valeur pour le payeur fixe = obligation variable − obligation fixe.
- Recevoir le fixe **allonge** la duration, le payer la **raccourcit**.
:::
