## À quoi cela sert ?

Un marteau peut planter un clou ou casser une vitre. Le marteau n'y est pour rien.

### Les bons usages

**Se couvrir** (*hedge*). Merisier fixe le prix de l'aluminium, et ne s'occupe plus que de vélos.

**Investir autrement.** Octave veut être exposé aux actions mondiales dès ce matin ? Un *future* sur indice, en une minute. Il achètera les actions tranquillement ensuite. Avantages : peu d'argent immobilisé, faible coût, liquidité, facilité à prendre une position **courte**.

**S'informer.** Le prix des options révèle la **volatilité** que le marché attend. Les *futures* sur taux révèlent ce qu'il pense de la banque centrale.

### Les risques

- **levier** : une petite erreur devient une grosse perte ;
- **transparence** : certains produits sont incompréhensibles, parfois exprès ;
- **risque de base** (*basis risk*) : la couverture ne suit pas **exactement** ce que l'on couvre. Merisier utilise un alliage ; le contrat porte sur l'aluminium pur ;
- **liquidité** : les appels de marge exigent de l'argent **tout de suite**, même si l'on gagnera plus tard ;
- **contrepartie** ;
- **déstabilisation** : beaucoup de levier, chez beaucoup de monde, en même temps.

### Qui s'en sert ?

| Les **émetteurs** (entreprises) | Les **investisseurs** |
|---------------------------------|------------------------|
| couvrir un prix, un taux, une monnaie | modifier l'exposition d'un portefeuille |
| préfèrent l'**OTC**, sur mesure | préfèrent souvent la **bourse**, liquide |
| cherchent la **comptabilité de couverture** | cherchent rendement et risque |

La **comptabilité de couverture** (*hedge accounting*) fait apparaître au même moment le gain du dérivé et la perte de ce qu'il couvre. Sans elle, le résultat ferait des bonds artificiels.

- **Couverture de juste valeur** (*fair value hedge*) : la **valeur** d'un actif ou d'une dette. Exemple : transformer un emprunt fixe en variable.
- **Couverture de flux** (*cash flow hedge*) : des **flux** futurs incertains. Exemple : transformer un emprunt variable en fixe.
- **Couverture d'investissement net** (*net investment hedge*) : la valeur d'une filiale étrangère.

### Le prix sans arbitrage

Revenez au chapitre 7. Deux façons d'obtenir **la même chose** doivent coûter **pareil**. Appliquons.

Je veux une action Merisier dans un an. Elle coûte 24, ne verse rien (pour simplifier), et le taux sans risque est de 3 %.

- **Façon 1** : j'emprunte 24, j'achète l'action, je la garde. Dans un an, je dois 24 × 1,03 = {{= 24.72 ; 2}}.
- **Façon 2** : je signe un *forward*.

Même résultat, donc même coût :

$$ F_0(T) = S_0 (1 + r)^T $$

Le prix à terme est **{{= 24.72 ; 2}}**. Rien d'autre n'est possible.

::: question
Et si le forward se négocie à 26 ?
:::

J'emprunte 24, j'achète l'action, et je vends le forward. Dans un an, je livre l'action contre 26, je rembourse 24,72. Gain : **{{= 1.28 ; 2}}**, sans risque et sans mise. Tout le monde fait pareil, et le prix redescend. S'il est à 23, on fait l'inverse : vendre l'action, placer l'argent, acheter le forward.

Cette fabrication d'un actif à partir d'autres s'appelle la **réplication** (*replication*) :

- action + forward vendu = placement sans risque ;
- forward acheté + placement sans risque = action.

Notez ce qui est **absent** de la formule : l'avis de qui que ce soit sur le cours futur. Le prix à terme n'est **pas une prévision**. On actualise au taux **sans risque**, parce que la position complète est sans risque.

### Le coût de portage

Et si garder le sous-jacent rapporte quelque chose, ou coûte quelque chose ?

- **Avantages** : dividendes, coupons, et le **rendement de commodité** (*convenience yield*), le confort d'avoir du pétrole **dans la cuve** le jour d'une pénurie.
- **Coûts** : stockage, assurance.

$$ F_0(T) = \big[S_0 - PV(\text{avantages}) + PV(\text{coûts})\big](1 + r)^T $$

Merisier verse 0,60 dans six mois : PV = 0,60 ÷ 1,03^0,5^ = {{= 0.6/sqrt(1.03) ; 3}}. F~0~ = (24 − {{= 0.6/sqrt(1.03) ; 3}}) × 1,03 = **{{= (24-0.6/sqrt(1.03))*1.03 ; 2}}**. Logique : celui qui attend ne touche pas le dividende, donc il paie moins.

En temps continu (indices, monnaies) : $F_0 = S_0\,e^{(r + c - i)T}$, avec c les coûts et i les avantages.

- **Report** (*contango*) : prix à terme **au-dessus** du comptant ;
- **déport** (*backwardation*) : **en dessous**. Le signe d'une pénurie immédiate : le rendement de commodité est fort.

**Pour une monnaie**, l'« avantage » est l'intérêt étranger. C'est la parité couverte du chapitre 24. Tout se tient.

### À l'examen

{{drill:ch073}}

::: summary
- Usages : couvrir, s'exposer vite, s'informer. Risques : levier, base, liquidité, contrepartie.
- Couverture de **juste valeur** (fixe → variable) ; de **flux** (variable → fixe).
- **F~0~ = S~0~(1 + r)^T^**, moins les avantages, plus les coûts.
- Forward trop cher : acheter au comptant, vendre à terme. Trop bas : l'inverse.
- Le prix à terme n'est pas une prévision. *Contango* : F > S. *Backwardation* : F < S.
:::
