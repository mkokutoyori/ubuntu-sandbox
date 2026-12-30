## Les taux, et les obligations d'entreprise

Revenons aux obligations de Malik. Pour les comprendre, il faut d'abord démêler les **taux**. Il y en a beaucoup, et chacun a son métier.

### Le zoo des taux

| Taux | Définition |
|------|------------|
| **taux des emprunts d'État** (*Treasury*) | ce que paie un État dans sa monnaie |
| **taux de référence au jour le jour** : SOFR, €STR, SONIA | fondés sur des transactions **réelles** ; ils ont remplacé le LIBOR |
| **taux repo** | un prêt garanti par des titres |
| **taux sans risque** en pratique | dérivé des swaps au jour le jour (**OIS**) |

Le **LIBOR** était fondé sur des **déclarations** de banques. Certaines ont menti. Il a été remplacé, et le **SOFR** américain repose, lui, sur le marché du repo.

### Trois taux pour une même courbe

- Vous prêtez 100 aujourd'hui, et l'on vous rend tout dans deux ans, en une fois. Le taux de ce prêt est le **taux zéro** à deux ans (*zero rate, spot rate*). « Zéro », car il n'y a aucun coupon en route.
- Vous voulez fixer **aujourd'hui** le taux d'un prêt qui commencera dans un an, et durera un an. C'est un **taux à terme** (*forward rate*). Il est déjà caché dans les taux zéro.
- Un État veut émettre une obligation qui se vende exactement 100. Quel coupon doit-il promettre ? Ce coupon est le **taux au pair** (*par rate*). « Au pair » veut dire « à sa valeur nominale ».

Le taux à terme s'obtient par un raisonnement d'arbitrage. Placer deux ans, ou placer un an puis replacer un an, doit revenir au même. En continu :

$$ F = \frac{R_2T_2 - R_1T_1}{T_2 - T_1} $$

Taux zéro à 1 an : 3 %. À 2 ans : 4 %. Le taux à terme de la deuxième année : (4 × 2 − 3 × 1) ÷ 1 = **{{= 5 ; 0}} %**. Logique : pour que la moyenne soit 4, la seconde année doit rattraper la première.

Si les taux sont composés **une fois par an**, l'idée est la même, mais on multiplie au lieu d'additionner. Placer 100 pendant deux ans à 4 % donne 100 × 1,04² = 108,16. Placer 100 pendant un an à 3 % donne 103. Pour passer de 103 à 108,16, il faut gagner 1,04² ÷ 1,03 − 1 = **{{= (1.04**2/1.03-1)*100 ; 2}} %** la seconde année.

Et si l'énoncé donne des **facteurs d'actualisation**, la valeur aujourd'hui d'un euro futur ? On divise le premier par le second. Avec 0,98 à six mois et 0,96 à un an, le second semestre rapporte 0,98 ÷ 0,96 − 1 = {{= (0.98/0.96-1)*100 ; 2}} %. C'est un taux **par semestre** : on le double pour l'exprimer en taux annuel.

::: remember
Quand la courbe des taux **monte**, le taux à terme est **au-dessus** du taux zéro, lui-même au-dessus du taux au pair. Quand elle descend, tout s'inverse.
:::

Verrières empruntera 10 millions dans six mois, pour trois mois, et craint que les taux ne montent d'ici là. Elle signe un **contrat de taux à terme** (*forward rate agreement*, **FRA**) : elle paiera 4 %, quoi qu'il arrive. Si le marché est alors à 4,6 %, la banque lui verse la différence ; s'il est à 3,5 %, c'est elle qui verse. Celui qui **paie le fixe** gagne donc si les taux montent.

La valeur est : nominal × (R~F~ − R~K~) × durée, actualisée, où R~K~ est le taux signé et R~F~ celui du marché. Sur 10 millions, trois mois, R~K~ = 4 %, taux observé de 4,6 % : 10 000 000 × 0,006 × 0,25 = **{{= 10e6*0.006*0.25 ; 0}} euros**, à la fin de la période.

### Pourquoi la courbe a-t-elle cette forme ?

- **Anticipations** (*expectations theory*) : les taux longs reflètent les taux courts attendus.
- **Segmentation** (*market segmentation*) : chaque durée a ses propres acheteurs et vendeurs.
- **Préférence pour la liquidité** (*liquidity preference*) : les prêteurs aiment court, les emprunteurs long. Il faut donc payer plus pour attirer les prêteurs sur le long. C'est l'explication de la pente habituelle, **montante**.

### Une obligation d'entreprise, contrat à lire

Une entreprise qui émet une obligation signe un contrat, l'***indenture***. Un **fiduciaire** (*trustee*) veille à son respect, pour le compte des porteurs. Trois amis prêtent 1 000 euros à Verrières, et négocient chacun à leur façon.

- **Anne** exige une garantie : si Verrières ne paie pas, l'entrepôt sera vendu pour la rembourser. Elle accepte un taux de 4 %.
- **Bruno** n'a que la parole de l'entreprise. Son obligation est une *debenture* ; il demande 5 %.
- **Chloé** accepte d'être payée **après** les autres. Elle est *subordonnée* ; elle demande 7 %.

Puis viennent les options glissées dans le contrat. Si Verrières peut rembourser quand les taux baissent, c'est à **son** avantage (*callable*), et le prêteur demande un taux plus élevé. Si c'est le prêteur qui peut réclamer son argent quand les taux montent, l'avantage est pour **lui** (*putable*), et il accepte un taux plus bas.

Elle peut promettre beaucoup de choses :

| Type | Particularité |
|------|---------------|
| *mortgage bond* | garantie par un immeuble |
| *collateral trust bond* | garantie par des titres |
| ***debenture*** | **sans** garantie particulière |
| *subordinated* | remboursée **après** les autres |
| *guaranteed* | une autre société se porte garante |
| ***convertible*** | échangeable contre des actions |
| ***callable*** | l'**émetteur** peut rembourser plus tôt |
| ***putable*** | le **porteur** peut se faire rembourser plus tôt |
| *zero-coupon* | aucun intérêt, vendue en dessous du nominal |
| *payment-in-kind* | l'intérêt est payé… en nouvelles obligations |

L'émetteur peut rembourser par une clause de rachat (*call provision*), ou par un **fonds d'amortissement** (*sinking fund*) : il rachète une part chaque année.

### Deux risques, à ne pas confondre

- Le risque de **défaut** : l'entreprise ne paie pas. Il se mesure de deux façons. Cent entreprises ont emprunté, deux font défaut : 2 % des **émetteurs** (*issuer default rate*). Mais si ces deux-là devaient 10 milliards sur un total de 100, cela fait 10 % des **montants** (*dollar default rate*).
- Le risque d'**écart de crédit** (*credit spread risk*) : elle paie, mais le marché exige un **supplément de taux** plus élevé. Le prix baisse sans aucun défaut.

Les obligations notées sous BBB−/Baa3 sont dites **à haut rendement** (*high yield*, ou *junk*). Certaines y sont nées ; d'autres y sont tombées : les **anges déchus** (*fallen angels*).

Enfin, le **risque d'événement** (*event risk*) : un rachat à crédit charge soudain l'entreprise de dettes, et les anciens porteurs découvrent qu'ils détiennent un tout autre risque.

### Les trois courbes, sur un même exemple

{{let xz1 = 0.03}}
{{let xz2 = 0.036}}
{{let xz3 = 0.041}}
{{let xd = [exp(-xz1),exp(-2*xz2),exp(-3*xz3)]}}
{{let xpar = (1-xd[2])/(xd[0]+xd[1]+xd[2])}}
Taux zéro continus : 3,0 % à un an, 3,6 % à deux ans, 4,1 % à trois ans.

- **À terme**, deuxième année : 3,6 × 2 − 3,0 = **{{= 4.2 ; 1}} %**. Troisième année : 4,1 × 3 − 3,6 × 2 = **{{= 12.3-7.2 ; 1}} %**.
- **Au pair**, à trois ans : on cherche le coupon annuel *c* qui donne un prix de 100. Les facteurs d'actualisation valent {{= xd[0] ; 4}}, {{= xd[1] ; 4}} et {{= xd[2] ; 4}}. Donc :

$$ c = \frac{1-d_3}{d_1+d_2+d_3} $$

c = {{= 1-xd[2] ; 4}} ÷ {{= xd[0]+xd[1]+xd[2] ; 4}} = **{{= xpar*100 ; 2}} %** par an.

<figure><img src="figures/courbes-de-taux.svg" alt="Taux à terme, taux zéro et taux au pair"/><figcaption>Une courbe qui monte : le taux à terme tire la moyenne vers le haut</figcaption></figure>

::: info
Ce taux au pair est en composition **annuelle**, et les taux zéro en composition **continue**. Pour les comparer, on convertit : ln(1 + {{= xpar*100 ; 2}} %) = {{= ln(1+xpar)*100 ; 2}} %, un peu sous les 4,1 % du taux zéro. L'ordre est respecté.
:::

La même formule donne le **taux d'un swap**. Gardez-la, elle resservira au chapitre 29.

### Que paie vraiment un écart de crédit ?

Une obligation BBB rapporte 2,2 % de plus que l'État. Sa probabilité de défaut est de 0,4 % par an, et l'on récupère 40 %. La perte attendue n'est que de 0,4 × 0,6 = **{{= 0.24 ; 2}} %** par an. Où passent les {{= 1.96 ; 2}} % restants ?

- ces obligations sont moins **liquides** ;
- les défauts arrivent **ensemble**, en récession, quand on en a le moins besoin : ce risque-là ne se diversifie pas ;
- les pertes sont **asymétriques** : on gagne un peu, ou l'on perd beaucoup ;
- et parfois, les impôts diffèrent.

Retenez l'idée : l'écart de crédit est **bien supérieur** à la perte attendue des bonnes notes.

### Quand l'entreprise n'arrive plus à payer

Le défaut n'est pas toujours une porte qui claque. Elle peut proposer un **échange** (*distressed exchange*) : de nouveaux titres, moins généreux, contre les anciens. Les agences le comptent comme un défaut. Et le taux de **recouvrement** dépend surtout de deux choses : le **rang** de la créance (les garanties d'abord, les subordonnées ensuite) et la **conjoncture**. Quand les défauts sont nombreux, on récupère moins.

### À l'examen

{{drill:ch27}}

::: summary
- Le **SOFR** repose sur de vraies transactions garanties ; le LIBOR reposait sur des déclarations.
- **Taux à terme** : (R~2~T~2~ − R~1~T~1~) ÷ (T~2~ − T~1~). Courbe montante : à terme > zéro > pair.
- FRA : le payeur du fixe gagne si les taux montent.
- *Callable* : avantage pour l'**émetteur**. *Putable*, *convertible* : pour le **porteur**.
- Défaut et **écart de crédit** : deux risques différents. *Fallen angel* : dégradée en haut rendement.
- **Taux au pair** : (1 − d~n~) ÷ Σd. L'écart de crédit dépasse largement la perte attendue.
:::
