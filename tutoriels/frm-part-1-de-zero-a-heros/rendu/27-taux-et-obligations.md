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

- **Taux zéro** (*zero rate, spot rate*) : le taux d'un placement unique, de maintenant jusqu'à la date T, sans rien entre les deux.
- **Taux à terme** (*forward rate*) : le taux entre deux dates **futures**, déjà contenu dans les taux zéro d'aujourd'hui.
- **Taux au pair** (*par rate*) : le coupon qui fait valoir l'obligation exactement son nominal.

Le taux à terme s'obtient par un raisonnement d'arbitrage. Placer deux ans, ou placer un an puis replacer un an, doit revenir au même. En continu :

$$ F = \frac{R_2T_2 - R_1T_1}{T_2 - T_1} $$

Taux zéro à 1 an : 3 %. À 2 ans : 4 %. Le taux à terme de la deuxième année : (4 × 2 − 3 × 1) ÷ 1 = **5 %**. Logique : pour que la moyenne soit 4, la seconde année doit rattraper la première.

::: remember
Quand la courbe des taux **monte**, le taux à terme est **au-dessus** du taux zéro, lui-même au-dessus du taux au pair. Quand elle descend, tout s'inverse.
:::

Un **contrat de taux à terme** (*forward rate agreement*, **FRA**) permet de fixer aujourd'hui un taux futur. Celui qui **paie le fixe** gagne si les taux montent. Valeur : nominal × (R~F~ − R~K~) × durée, actualisée. Sur 10 millions, trois mois, R~K~ = 4 %, taux observé de 4,6 % : 10 000 000 × 0,006 × 0,25 = **15 000 euros**, à la fin de la période.

### Pourquoi la courbe a-t-elle cette forme ?

- **Anticipations** (*expectations theory*) : les taux longs reflètent les taux courts attendus.
- **Segmentation** (*market segmentation*) : chaque durée a ses propres acheteurs et vendeurs.
- **Préférence pour la liquidité** (*liquidity preference*) : les prêteurs aiment court, les emprunteurs long. Il faut donc payer plus pour attirer les prêteurs sur le long. C'est l'explication de la pente habituelle, **montante**.

### Une obligation d'entreprise, contrat à lire

Une entreprise qui émet une obligation signe un contrat, l'***indenture***. Un **fiduciaire** (*trustee*) veille à son respect, pour le compte des porteurs. Elle peut promettre beaucoup de choses :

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

- Le risque de **défaut** : l'entreprise ne paie pas. Deux mesures : le taux de défaut par **émetteur** (*issuer default rate*, on compte des noms) et par **montant** (*dollar default rate*, on compte de l'argent).
- Le risque d'**écart de crédit** (*credit spread risk*) : elle paie, mais le marché exige un **supplément de taux** plus élevé. Le prix baisse sans aucun défaut.

Les obligations notées sous BBB−/Baa3 sont dites **à haut rendement** (*high yield*, ou *junk*). Certaines y sont nées ; d'autres y sont tombées : les **anges déchus** (*fallen angels*).

Enfin, le **risque d'événement** (*event risk*) : un rachat à crédit charge soudain l'entreprise de dettes, et les anciens porteurs découvrent qu'ils détiennent un tout autre risque.

### Les trois courbes, sur un même exemple

Taux zéro continus : 3,0 % à un an, 3,6 % à deux ans, 4,1 % à trois ans.

- **À terme**, deuxième année : 3,6 × 2 − 3,0 = **4,2 %**. Troisième année : 4,1 × 3 − 3,6 × 2 = **5,1 %**.
- **Au pair**, à trois ans : on cherche le coupon annuel *c* qui donne un prix de 100. Les facteurs d'actualisation valent 0,9704, 0,9305 et 0,8843. Donc :

$$ c = \frac{1-d_3}{d_1+d_2+d_3} $$

c = 0,1157 ÷ 2,7852 = **4,16 %** par an.

<figure><img src="figures/courbes-de-taux.svg" alt="Taux à terme, taux zéro et taux au pair"/><figcaption>Une courbe qui monte : le taux à terme tire la moyenne vers le haut</figcaption></figure>

::: info
Ce taux au pair est en composition **annuelle**, et les taux zéro en composition **continue**. Pour les comparer, on convertit : ln(1 + 4,16 %) = 4,07 %, un peu sous les 4,1 % du taux zéro. L'ordre est respecté.
:::

La même formule donne le **taux d'un swap**. Gardez-la, elle resservira au chapitre 29.

### Que paie vraiment un écart de crédit ?

Une obligation BBB rapporte 2,2 % de plus que l'État. Sa probabilité de défaut est de 0,4 % par an, et l'on récupère 40 %. La perte attendue n'est que de 0,4 × 0,6 = **0,24 %** par an. Où passent les 1,96 % restants ?

- ces obligations sont moins **liquides** ;
- les défauts arrivent **ensemble**, en récession, quand on en a le moins besoin : ce risque-là ne se diversifie pas ;
- les pertes sont **asymétriques** : on gagne un peu, ou l'on perd beaucoup ;
- et parfois, les impôts diffèrent.

Retenez l'idée : l'écart de crédit est **bien supérieur** à la perte attendue des bonnes notes.

### Quand l'entreprise n'arrive plus à payer

Le défaut n'est pas toujours une porte qui claque. Elle peut proposer un **échange** (*distressed exchange*) : de nouveaux titres, moins généreux, contre les anciens. Les agences le comptent comme un défaut. Et le taux de **recouvrement** dépend surtout de deux choses : le **rang** de la créance (les garanties d'abord, les subordonnées ensuite) et la **conjoncture**. Quand les défauts sont nombreux, on récupère moins.

### À l'examen

::: exam-question
**Question 1.** Les taux zéro continus à 2 et 5 ans sont de 3,0 % et 3,9 %. Quel est le taux à terme entre la deuxième et la cinquième année ?

**A.** 3,45 %\
**B.** 4,80 %\
**C.** 4,50 %\
**D.** 2,70 %
:::

::: exam-question
**Question 2.** Une entreprise en bonne santé annonce son rachat, financé par une dette énorme. Ses anciennes obligations perdent 12 % en un jour, sans défaut. Quel risque s'est matérialisé ?

**A.** Le risque de remboursement anticipé, car la dette est rachetée.\
**B.** Le risque de taux, car le taux sans risque a augmenté.\
**C.** Le risque de défaut, puisque le prix a fortement baissé.\
**D.** Le risque d'événement, par la hausse de l'écart de crédit.
:::

::: exam-question
**Question 3.** Les facteurs d'actualisation à 1 et 2 ans sont de 0,96 et 0,915. Quel est le taux au pair annuel à 2 ans ?

**A.** 4,53 %\
**B.** 4,92 %\
**C.** 4,25 %\
**D.** 4,54 %
:::

::: exam-question
**Question 4.** L'écart de rendement d'une obligation A est de 1,3 % par an, pour une perte attendue de 0,1 %. Quelle est la meilleure explication ?

**A.** La perte attendue est calculée sans tenir compte de la probabilité.\
**B.** Les investisseurs sont aussi payés pour la liquidité et un risque commun.\
**C.** L'obligation est forcément mal évaluée, et il faut l'acheter.\
**D.** L'émetteur verse volontairement un coupon plus élevé que le marché.
:::

::: exam-answer
**Question 1, réponse C** *(M16)*. (3,9 × 5 − 3,0 × 2) ÷ 3.

**A** : Une moyenne ne respecte pas l'arbitrage, et le taux à terme doit dépasser 3,9 %.\
**B** : Ce calcul ajoute l'écart des taux sans tenir compte des durées.\
**D** : On divise par la durée de la période, 3 ans.
:::

::: exam-answer
**Question 2, réponse D** *(M17)*. La structure financière change soudain, et le marché exige un rendement plus élevé.

**A** : Un remboursement au nominal ne provoquerait pas une telle chute.\
**B** : L'énoncé n'en parle pas ; la cause est propre à l'entreprise.\
**C** : Aucun paiement n'a été manqué.
:::

::: exam-answer
**Question 3, réponse A** *(M16)*. (1 − 0,915) ÷ (0,96 + 0,915).

**B** : C'est le taux à terme de la deuxième année.\
**C** : Il faut diviser par la somme des facteurs, pas par 2.\
**D** : C'est le taux zéro à 2 ans en composition annuelle.
:::

::: exam-answer
**Question 4, réponse B** *(M17)*. Les défauts se produisent ensemble : ce risque ne se diversifie pas.

**A** : Par définition, elle inclut la probabilité de défaut.\
**C** : Un écart plus grand que la perte attendue est la règle, pas une anomalie.\
**D** : C'est le marché qui fixe cet écart à travers le prix.
:::

::: summary
- Le **SOFR** repose sur de vraies transactions garanties ; le LIBOR reposait sur des déclarations.
- **Taux à terme** : (R~2~T~2~ − R~1~T~1~) ÷ (T~2~ − T~1~). Courbe montante : à terme > zéro > pair.
- FRA : le payeur du fixe gagne si les taux montent.
- *Callable* : avantage pour l'**émetteur**. *Putable*, *convertible* : pour le **porteur**.
- Défaut et **écart de crédit** : deux risques différents. *Fallen angel* : dégradée en haut rendement.
- **Taux au pair** : (1 − d~n~) ÷ Σd. L'écart de crédit dépasse largement la perte attendue.
:::
