## Acheter, réparer, revendre

Le capital privé, c'est l'entreprise vue de l'intérieur. Pas d'écran, pas de cours. On achète, on retrousse ses manches, et l'on revend cinq ans plus tard.

### Trois métiers

**Le rachat avec levier** (*leveraged buyout*, LBO). On achète une entreprise mûre, aux flux réguliers, en empruntant l'essentiel. Les flux remboursent la dette.

{{let lbo = 30*7-90}}
Exemple. Achat à 7 fois un EBITDA de 25 : 175, dont 120 de dette et 55 de capital. Cinq ans plus tard, l'EBITDA est de 30, la dette de 90, et l'on revend au même multiple : 210 − 90 = **{{= lbo ; 0}}**. MOIC : {{= lbo/55 ; 2}}. IRR : **{{= ((lbo/55)**0.2-1)*100 ; 1}} %**.

D'où vient le gain ? De l'amélioration (EBITDA +5, donc +35) et du remboursement de dette (+30). L'entreprise n'a gagné que 20 % de valeur ; le capital, plus du double. Magie du levier, dans le bon sens.

**Le capital-risque** (*venture capital*). On finance des entreprises jeunes, par étapes :

| Étape | L'entreprise a… |
|-------|-----------------|
| **Pré-amorçage** (*pre-seed*, *angel*) | une idée |
| **Amorçage** (*seed*) | un produit en test |
| **Début** (*early stage*, série A) | des premières ventes |
| **Expansion** (*later stage*) | une croissance rapide |
| ***Mezzanine*** | la bourse en vue |

La plupart échouent ; une paie pour toutes. La loi de puissance que vous connaissez par les dépôts GitHub.

**Le capital de croissance** (*growth equity*, *minority equity*) : une part minoritaire d'une entreprise déjà rentable, pour l'aider à grandir.

### La sortie

- **vente à un industriel** (*trade sale*) : rapide, prix souvent élevé, car il y a des synergies ;
- **introduction en bourse** (IPO) : bon prix, mais cher, incertain et public ; ou fusion avec un **SPAC** ;
- **vente à un autre fonds** (*secondary sale*) ;
- **recapitalisation** (*recapitalization*) : l'entreprise s'endette pour verser un gros dividende. Pas une vraie sortie, un acompte ;
- **radiation** (*write-off*) : c'est fini.

### Prêter en privé

La **dette privée** (*private debt*) remplace la banque :

- **prêt direct** (*direct lending*) : le fonds prête à une entreprise moyenne, sans intermédiaire. Souvent à taux variable, garanti. Avec un peu de levier, on parle de *leveraged loan* ;
- **mezzanine** : subordonnée, souvent avec des bons de souscription. Un étage entre dette et capital ;
- ***venture debt*** : prêt à une jeune pousse sans bénéfice ;
- **dette en détresse** (*distressed debt*) : on achète à 40 ce qui vaudra 70 après restructuration. Il faut autant de juristes que d'analystes ;
- **unitranche** : senior et junior mélangées en un seul prêt.

Dans l'ordre du risque et du rendement : infrastructure et senior en bas, puis unitranche, mezzanine, et tout en haut les actions.

### Que promet-il à un portefeuille ?

**Un rendement supérieur ?** Historiquement souvent, avant ajustement. Une partie vient du **levier**, une autre de l'**illiquidité**. La dispersion entre gérants est énorme : le bon quart fait des merveilles, le mauvais ruine.

**De la diversification ?** Une corrélation annoncée de 0,6 à 0,8 avec les actions cotées : bonne, pas miraculeuse, et probablement sous-estimée à cause des prix lissés. Investir **chaque année** dans un nouveau millésime (*vintage diversification*) évite de tout miser sur une seule époque.

::: warning
Une entreprise rachetée avec beaucoup de dettes reste une **action**. Qu'elle ne soit pas cotée ne la protège pas de la récession. Cela évite seulement de la voir baisser tous les jours.
:::

### À l'examen

{{drill:ch081}}

::: summary
- **LBO** : entreprise mûre, flux stables, beaucoup de dette. **VC** : jeune, beaucoup d'échecs. **Croissance** : minoritaire.
- Gain d'un LBO : EBITDA + multiple + remboursement de dette.
- Sorties : industriel, IPO, SPAC, autre fonds, recapitalisation, radiation.
- Dette privée : directe, mezzanine, *venture*, en détresse, unitranche.
- Diversifier par **millésime**. Attention aux prix lissés.
:::
