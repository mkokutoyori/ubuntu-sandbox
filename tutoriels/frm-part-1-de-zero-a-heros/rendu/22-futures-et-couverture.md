## Les futures, et l'art de se couvrir

### Une journée dans un compte de marge

Un contrat **futures** ne se paie pas : on dépose une **garantie**. Chaque soir, le gain ou la perte du jour est versé ou retiré. C'est le **règlement quotidien** (*daily settlement, marking to market*).

Malik achète 2 contrats sur le blé, de 5 000 boisseaux chacun, à 6,00 dollars. Marge initiale : 3 000 par contrat, soit 6 000. **Marge de maintien** (*maintenance margin*) : 2 250 par contrat, soit 4 500.

| Jour | Prix | Gain du jour | Solde avant appel | Appel de marge |
|:----:|:----:|-------------:|------------------:|---------------:|
| 0 | 6,00 | | 6 000 | |
| 1 | 5,90 | −1 000 | 5 000 | non |
| 2 | 5,82 | −800 | 4 200 | **1 800** |
| 3 | 5,95 | 1 300 | 7 300 | non |

Le deuxième soir, le solde passe **sous** la marge de maintien. Il faut remonter jusqu'à la marge **initiale**, pas seulement jusqu'au minimum.

::: warning
Le piège d'examen est là : l'appel est de 6 000 − 4 200 = **1 800**, et non de 4 500 − 4 200 = 300.
:::

À l'échéance, le prix du futures **converge** vers le prix comptant. S'il en était autrement, il suffirait d'acheter l'un et de vendre l'autre.

Vocabulaire à reconnaître : **volume** (contrats échangés dans la journée), **positions ouvertes** (*open interest*, contrats encore en vie), ordre **au marché** (*market*, tout de suite), **à cours limité** (*limit*, à ce prix ou mieux), **stop** (devient un ordre au marché quand un prix est atteint).

### Se couvrir : vendre ou acheter ?

- J'**ai** l'actif, ou je vais le vendre. Je crains la baisse : **couverture courte** (*short hedge*), je vends des futures.
- Je vais l'**acheter**. Je crains la hausse : **couverture longue** (*long hedge*), j'achète des futures.

### La base, ce petit grain de sable

$$ \text{base} = \text{prix comptant} - \text{prix futures} $$

Une couverture remplace le risque de **prix** par le risque de **base** (*basis risk*). Il apparaît quand l'actif couvert n'est pas exactement celui du contrat (du kérosène couvert par du pétrole), ou quand les dates ne coïncident pas.

Verrières vend du cuivre dans trois mois et vend aujourd'hui un futures à 76. Trois mois plus tard, le comptant vaut 71,5 et le futures 72,4. Le prix obtenu : 71,5 + (76 − 72,4) = **75,1**. Autre façon de le voir : F~1~ + base finale = 76 − 0,9.

Quand la base **monte** (*strengthening*), le vendeur couvert est content. Quand elle baisse, c'est l'acheteur couvert.

### Combien de contrats ?

Si l'actif et le futures ne bougent pas exactement pareil, le nombre de contrats n'est pas évident. Le **ratio de couverture à variance minimale** (*minimum variance hedge ratio*) est :

$$ h^* = \rho\,\frac{\sigma_S}{\sigma_F} \qquad N^* = h^*\,\frac{Q_A}{Q_F} $$

C'est encore la pente d'une régression : celle des variations du comptant sur celles du futures. L'**efficacité** de la couverture est ρ², la part de variance supprimée.

Une compagnie achètera 2 millions de litres de kérosène. σ~S~ = 0,032, σ~F~ = 0,036, ρ = 0,9, contrat de 42 000 litres. h* = 0,9 × 0,032 ÷ 0,036 = **0,80**. N* = 0,8 × 2 000 000 ÷ 42 000 = **38,1**, donc 38 contrats. La couverture supprime 81 % de la variance.

Quand on tient compte du règlement quotidien (*tailing the hedge*), on remplace les quantités par des **valeurs** : V~A~ ÷ V~F~.

### Couvrir un portefeuille d'actions

$$ N = (\beta^* - \beta)\,\frac{V_A}{V_F} $$

β est le bêta actuel, β* celui que l'on souhaite. Un résultat négatif signifie « vendre ».

Portefeuille de 12 millions, bêta de 1,3. Un futures sur indice vaut 4 000 × 50 = 200 000. Pour tout couvrir (β* = 0) : (0 − 1,3) × 12 000 000 ÷ 200 000 = **−78** : on vend 78 contrats. Pour ramener le bêta à 0,5 : (0,5 − 1,3) × 60 = **−48**.

::: question
Si l'on couvre tout, autant vendre les actions, non ?
:::

Pas toujours. On peut croire en ses actions sans croire au marché : la couverture laisse le talent (l'alpha) et retire la météo. Et vendre puis racheter coûte cher.

Quand la couverture doit durer plus longtemps que les contrats disponibles, on la **renouvelle** (*stack and roll*). Relisez Metallgesellschaft, au chapitre 8, avant d'essayer.

### À l'examen

::: exam-question
**Question 1.** Un investisseur vend 3 contrats de 1 000 barils à 80 dollars. La marge initiale est de 5 000 dollars par contrat, la marge de maintien de 4 000. Le lendemain, le prix est de 81,50 dollars. Que doit-il verser ?

**A.** 0 dollar\
**B.** 3 000 dollars\
**C.** 1 500 dollars\
**D.** 4 500 dollars
:::

::: exam-question
**Question 2.** Un gérant a un portefeuille de 45 millions d'euros de bêta 0,8 et veut porter ce bêta à 1,2. Un contrat futures sur indice vaut 150 000 euros. Que doit-il faire ?

**A.** Acheter 120 contrats\
**B.** Vendre 120 contrats\
**C.** Vendre 240 contrats\
**D.** Acheter 360 contrats
:::

::: exam-answer
**Question 1, réponse D** *(M7)*. Perte de 1,5 × 3 000 = 4 500 : le solde passe de 15 000 à 10 500, sous 12 000 ; il faut revenir à 15 000.

**A** : Un vendeur perd quand le prix monte, et le solde est passé sous 12 000.\
**B** : C'est l'écart entre marge initiale et marge de maintien, sans rapport avec la perte.\
**C** : On remonte à la marge initiale, pas à la marge de maintien.
:::

::: exam-answer
**Question 2, réponse A** *(M8)*. (1,2 − 0,8) × 45 000 000 ÷ 150 000.

**B** : Il veut augmenter son exposition au marché, donc acheter.\
**C** : Cette opération ramènerait le bêta à zéro.\
**D** : Ce calcul oublie le bêta déjà présent.
:::

::: summary
- Règlement **quotidien**. Sous la marge de maintien, on remonte à la marge **initiale**.
- Je possède : je **vends** des futures. Je vais acheter : j'en **achète**.
- **Base** = comptant − futures. Prix obtenu = F~1~ + base finale.
- **h* = ρ σ~S~/σ~F~**, efficacité **ρ²**.
- Actions : **N = (β* − β) V~A~/V~F~**.
:::
