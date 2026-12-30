## Écouter avant d'investir

« Je veux gagner beaucoup, sans rien risquer, et pouvoir tout retirer demain. » Camille rit en s'entendant. Tout le monde veut cela. Le travail commence par **écrire** ce qui est possible.

### Le cahier des charges

La **politique d'investissement** (*investment policy statement*, IPS) est un document signé. Pourquoi l'écrire ?

- pour s'obliger à réfléchir ;
- pour que le client et le gérant parlent de la **même** chose ;
- pour ne pas tout changer un jour de panique ;
- pour avoir un étalon, au moment de juger.

Vous savez ce que valent les projets sans cahier des charges.

**Contenu** : introduction, but, devoirs de chacun, procédures, **objectifs**, **contraintes**, lignes directrices (levier, dérivés, exclusions), évaluation et **référence** (*benchmark*), annexes : allocation stratégique, règles de rééquilibrage. On la revoit **régulièrement**, et à chaque changement de vie.

### Les objectifs : risque et rendement

**Le risque** s'exprime en absolu (« pas plus de 5 % de chance de perdre plus de 12 % en un an ») ou en relatif (« écart de suivi inférieur à 2 % »).

Deux composantes à ne jamais confondre :

- la **capacité** (*ability*, *capacity*) : les faits. Horizon, richesse, revenu stable, dépenses ;
- la **volonté** (*willingness*) : le caractère. Un questionnaire, une conversation.

| | Volonté faible | Volonté forte |
|---|---|---|
| **Capacité faible** | faible | **faible** : la capacité décide, et l'on explique |
| **Capacité forte** | **faible** : on respecte le sommeil, mais on explique le coût | forte |

::: remember
Le plus **prudent** des deux l'emporte. On peut éduquer un client trop craintif, jamais prendre un risque que ses finances ne supportent pas.
:::

**Le rendement** aussi est absolu (« 5 % réels ») ou relatif. Il doit être **compatible** avec le risque.

{{let rq = solve((r) => 100000*(1+r)**20+5000*(((1+r)**20-1)/r)-400000, 0.001, 0.2)}}
Camille : 100 000 aujourd'hui, 5 000 par an, 400 000 dans vingt ans. `N` 20, `PV` −100 000, `PMT` −5 000, `FV` 400 000, `I/Y` : **{{= rq*100 ; 2}} %** par an. Plausible avec un portefeuille équilibré. S'il avait fallu 12 %, on aurait dû lui dire non : épargner plus, plus longtemps, ou espérer moins.

### Cinq contraintes

Un moyen mnémotechnique anglais : **RRTTLLU** (*return, risk, time, tax, liquidity, legal, unique*).

- **Liquidité** : un toit à refaire dans deux ans : 15 000 euros à l'abri ;
- **horizon** : vingt ans, puis une longue retraite ;
- **fiscalité** : compte imposé ou exonéré ? dividendes ou plus-values ?
- **légal et réglementaire** : contraintes d'un fonds de pension, d'un tuteur, d'un initié ;
- **situation particulière** : refus du tabac, religion, 40 % de sa fortune dans son employeur.

### Bâtir

**1. Les classes d'actifs.** Une bonne classe est **homogène** en elle-même, et peu corrélée aux autres. Trop fines, elles se ressemblent ; trop larges, elles cachent leurs différences.

**2. L'allocation stratégique** (*strategic asset allocation*, SAA). Le plan de long terme, tiré de l'IPS et des **prévisions** de rendement, de risque et de corrélation. Elle explique la plus grosse part des variations d'un portefeuille.

**3. Le budget de risque** (*risk budgeting*). Où dépense-t-on le risque autorisé : dans l'allocation, dans les paris tactiques, dans le choix des titres ?

**4. L'allocation tactique** (*tactical asset allocation*, TAA). S'écarter un moment du plan, exprès.

**5. Le choix des titres** (*security selection*).

**6. Le rééquilibrage** (*rebalancing*). Après une belle année d'actions, 60 % sont devenus 68 %. On **revend** ce qui a monté pour racheter ce qui a baissé. Contre-instinctif, discipliné, à faire au-delà d'un seuil (par exemple ±5 points).

Camille : 50 % d'actions mondiales, 38 % d'obligations, 7 % d'immobilier coté, 5 % de monétaire.

Une approche fréquente, **cœur-satellites** (*core-satellite*) : un gros cœur indiciel et bon marché, quelques satellites actifs. On évite ainsi que dix gérants actifs, se neutralisant l'un l'autre, vous fabriquent un indice très cher.

### Et l'ESG ?

- **Exclusion** (*negative screening*) : pas de charbon ;
- **sélection des meilleurs** (*best-in-class*, *positive screening*) : les mieux notés de chaque secteur ;
- **intégration** (*ESG integration*) : dans l'analyse financière elle-même ;
- **thématique** : l'eau, l'énergie propre ;
- **impact** : un effet mesurable, en plus du rendement ;
- **engagement actif** (*active ownership*) : voter, dialoguer.

Conséquences : univers réduit, écart par rapport à l'indice, référence à adapter, frais, données parfois douteuses. On l'écrit dans l'IPS, avant.

### À l'examen

{{drill:ch090}}

::: summary
- **IPS** : objectifs (rendement, risque), contraintes (liquidité, horizon, impôts, légal, unique). Écrite, revue.
- **Capacité** (faits) et **volonté** (caractère) : la plus basse l'emporte.
- Bonne classe d'actifs : homogène, peu corrélée aux autres.
- **SAA** : le plan. **TAA** : l'écart voulu. Rééquilibrer : vendre ce qui a monté.
- ESG : exclusion, meilleurs, intégration, thème, impact, engagement.
:::
