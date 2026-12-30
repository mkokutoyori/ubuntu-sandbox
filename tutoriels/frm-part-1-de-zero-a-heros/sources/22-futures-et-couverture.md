## Les futures, et l'art de se couvrir

### Une journée dans un compte de marge

Un contrat **futures** ne se paie pas : on dépose une **garantie**. Chaque soir, le gain ou la perte du jour est versé ou retiré. C'est le **règlement quotidien** (*daily settlement, marking to market*).

Malik achète 2 contrats sur le blé, de 5 000 boisseaux chacun, à 6,00 dollars. Marge initiale : 3 000 par contrat, soit 6 000. **Marge de maintien** (*maintenance margin*) : 2 250 par contrat, soit 4 500.

{{let q = 10000}}
| Jour | Prix | Gain du jour | Solde avant appel | Appel de marge |
|:----:|:----:|-------------:|------------------:|---------------:|
| 0 | 6,00 | | 6 000 | |
| 1 | 5,90 | {{= -0.1*q ; 0}} | {{= 6000-1000 ; 0}} | non |
| 2 | 5,82 | {{= -0.08*q ; 0}} | {{= 5000-800 ; 0}} | **{{= 6000-4200 ; 0}}** |
| 3 | 5,95 | {{= 0.13*q ; 0}} | {{= 6000+1300 ; 0}} | non |

Le deuxième soir, le solde passe **sous** la marge de maintien. Il faut remonter jusqu'à la marge **initiale**, pas seulement jusqu'au minimum.

::: warning
Le piège d'examen est là : l'appel est de 6 000 − 4 200 = **1 800**, et non de 4 500 − 4 200 = 300.
:::

À l'échéance, le prix du futures **converge** vers le prix comptant. S'il en était autrement, il suffirait d'acheter l'un et de vendre l'autre.

Deux nombres décrivent l'animation d'un marché. Lundi, Anne achète 10 contrats à Bruno : 10 contrats ont été échangés, et 10 sont désormais en vie. Mardi, Anne revend les siens à Chloé : 10 contrats de nouveau échangés, mais toujours 10 en vie, car Chloé a pris la place d'Anne. Ce que l'on échange dans la journée est le **volume**. Ce qui reste en vie, ce sont les **positions ouvertes** (*open interest*).

Et il existe trois façons de passer un ordre :

- « Achetez tout de suite, au prix qui se présente. » C'est un ordre **au marché** (*market order*).
- « Achetez, mais pas au-dessus de 5,90. » C'est un ordre **à cours limité** (*limit order*). Il ne sera peut-être jamais servi.
- « J'en possède. Si le prix tombe à 5,50, vendez tout de suite. » C'est un ordre **stop** (*stop order*). Il dort, puis devient un ordre au marché.

### Se couvrir : vendre ou acheter ?

- J'**ai** l'actif, ou je vais le vendre. Je crains la baisse : **couverture courte** (*short hedge*), je vends des futures.
- Je vais l'**acheter**. Je crains la hausse : **couverture longue** (*long hedge*), j'achète des futures.

### La base, ce petit grain de sable

$$ \text{base} = \text{prix comptant} - \text{prix futures} $$

Une compagnie aérienne craint la hausse du kérosène. Il n'existe pas de futures sur le kérosène là où elle se trouve : elle achète des futures sur le pétrole. Le kérosène monte de 10, le pétrole de 8 seulement. Son gain ne couvre pas tout : il lui manque 2.

Elle ne craint plus le prix entier, seulement ce petit écart entre les deux. La couverture a remplacé le risque de **prix** par le risque de **base** (*basis risk*). Il apparaît quand l'actif couvert n'est pas exactement celui du contrat, ou quand les dates ne coïncident pas.

{{let eff = 71.5-72.4+76}}
Verrières vend du cuivre dans trois mois et vend aujourd'hui un futures à 76. Trois mois plus tard, le comptant vaut 71,5 et le futures 72,4. Le prix obtenu : 71,5 + (76 − 72,4) = **{{= eff ; 1}}**. Autre façon de le voir : F~1~ + base finale = 76 − 0,9.

Quand la base **monte** (*strengthening*), le vendeur couvert est content. Quand elle baisse, c'est l'acheteur couvert.

### Combien de contrats ?

Quand le pétrole bouge de 1, le kérosène bouge en moyenne de 0,8. Pour couvrir 100 litres de kérosène, 80 litres de pétrole à terme suffisent donc. Ce **0,8** est le nombre à trouver. Il dépend de deux choses : lequel des deux bouge le plus fort (le rapport des écarts types), et à quel point ils bougent ensemble (la corrélation). Le **ratio de couverture à variance minimale** (*minimum variance hedge ratio*) est :

$$ h^* = \rho\,\frac{\sigma_S}{\sigma_F} \qquad N^* = h^*\,\frac{Q_A}{Q_F} $$

C'est encore la pente d'une régression : celle des variations du comptant sur celles du futures. L'**efficacité** de la couverture est ρ², la part de variance supprimée.

{{let h = 0.9*0.032/0.036}}
Une compagnie achètera 2 millions de litres de kérosène. σ~S~ = 0,032, σ~F~ = 0,036, ρ = 0,9, contrat de 42 000 litres. h* = 0,9 × 0,032 ÷ 0,036 = **{{= h ; 2}}**. N* = 0,8 × 2 000 000 ÷ 42 000 = **{{= h*2e6/42000 ; 1}}**, donc 38 contrats. La couverture supprime 81 % de la variance.

Quand on tient compte du règlement quotidien (*tailing the hedge*), on remplace les quantités par des **valeurs** : V~A~ ÷ V~F~.

### Couvrir un portefeuille d'actions

$$ N = (\beta^* - \beta)\,\frac{V_A}{V_F} $$

β est le bêta actuel, β* celui que l'on souhaite. Un résultat négatif signifie « vendre ».

Portefeuille de 12 millions, bêta de 1,3. Un futures sur indice vaut 4 000 × 50 = 200 000. Pour tout couvrir (β* = 0) : (0 − 1,3) × 12 000 000 ÷ 200 000 = **{{= -1.3*60 ; 0}}** : on vend 78 contrats. Pour ramener le bêta à 0,5 : (0,5 − 1,3) × 60 = **{{= -0.8*60 ; 0}}**.

::: question
Si l'on couvre tout, autant vendre les actions, non ?
:::

Pas toujours. On peut croire en ses actions sans croire au marché : la couverture laisse le talent (l'alpha) et retire la météo. Et vendre puis racheter coûte cher.

Quand la couverture doit durer plus longtemps que les contrats disponibles, on la **renouvelle** (*stack and roll*). Relisez Metallgesellschaft, au chapitre 8, avant d'essayer.

### Une couverture qui dure plus que les contrats

Verrières vendra du cuivre dans un an, mais seuls les contrats à quatre mois sont liquides. Elle **renouvelle** : vendre un contrat, le racheter peu avant l'échéance, vendre le suivant.

| Période | Vendu à | Racheté à | Gain |
|:-------:|:-------:|:---------:|:----:|
| 1 | 78,4 | 77,1 | {{= 1.3 ; 1}} |
| 2 | 76,8 | 74,9 | {{= 1.9 ; 1}} |
| 3 | 74,5 | 73,2 | {{= 1.3 ; 1}} |

Gain total : **{{= 4.5 ; 1}}**. Pendant ce temps, le comptant est passé de 79 à 73. Une baisse de 6, une compensation de 4,5 : le reste, 1,5, est le prix des renouvellements, car chaque nouveau contrat s'est vendu **moins** cher que l'ancien n'avait été racheté. Personne n'a calculé de travers. C'est le risque de base, qui se présente à chaque guichet.

### Ajuster pour les règlements quotidiens

{{let xh = 0.8}}
{{let xn = xh*(2e6*0.65)/(42000*0.70)}}
Reprenons le kérosène : 2 millions de litres, h* = 0,8, contrats de 42 000 litres. Le litre vaut 0,65 au comptant, 0,70 à terme. Avec des **valeurs** au lieu de quantités : 0,8 × (2 000 000 × 0,65) ÷ (42 000 × 0,70) = **{{= xn ; 1}}** contrats, au lieu de {{= 0.8*2e6/42000 ; 1}}. L'écart vient d'un détail : les gains et les pertes tombent tous les soirs, et non à la fin.

### Livrer, ou pas

Presque personne ne livre. Plus de neuf contrats sur dix sont **clôturés** avant l'échéance, par l'opération inverse. Quand la livraison a lieu, c'est le **vendeur** qui choisit le lieu et la date, dans les limites du contrat. Pour un indice d'actions, on ne livre rien : tout se règle en **espèces** (*cash settlement*). Imaginez le coursier avec cinq cents certificats sous le bras.

Trois raisons de **ne pas** se couvrir reviennent à l'examen : les actionnaires peuvent se diversifier eux-mêmes ; les concurrents ne se couvrent pas ; et une perte sur la couverture est très difficile à expliquer, même quand elle est la preuve que tout a bien marché.

### La couverture dans les comptes

Verrières couvre en octobre une vente de mars. Au 31 décembre, le futures affiche une perte, et la vente n'existe pas encore : le bénéfice de l'année a l'air catastrophique, alors que tout va bien. La **comptabilité de couverture** (*hedge accounting*) permet d'enregistrer le résultat du futures **en même temps** que celui de l'opération couverte. En échange, il faut documenter la couverture dès le départ et montrer qu'elle est efficace. Sans cela, le futures est évalué au marché, et ses gains et pertes entrent tout de suite dans le résultat.

### À l'examen

{{drill:ch22}}

::: summary
- Règlement **quotidien**. Sous la marge de maintien, on remonte à la marge **initiale**.
- Je possède : je **vends** des futures. Je vais acheter : j'en **achète**.
- **Base** = comptant − futures. Prix obtenu = F~1~ + base finale.
- **h* = ρ σ~S~/σ~F~**, efficacité **ρ²**.
- Actions : **N = (β* − β) V~A~/V~F~**.
- Couverture **ajustée** : V~A~ ÷ V~F~ au lieu de Q~A~ ÷ Q~F~. En pratique, on **clôture** avant de livrer.
:::
