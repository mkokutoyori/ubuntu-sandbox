## Futures de taux et swaps

Dernier chapitre avant le TP, et peut-être le plus utile de toute la partie : c'est avec ces outils que Malik aurait pu se couvrir.

### Compter les jours

Sujet ingrat, points faciles. L'**intérêt couru** (*accrued interest*) dépend d'une convention (*day count*) :

| Convention | Marché américain |
|------------|------------------|
| **réel/réel** (*actual/actual*) | obligations du Trésor |
| **30/360** | obligations d'entreprises et de collectivités |
| **réel/360** (*actual/360*) | marché monétaire |

Le prix affiché est le prix **pied de coupon** (*clean, quoted price*). Le prix payé est le prix **plein** (*dirty, cash price*) :

$$ \text{prix payé} = \text{prix affiché} + \text{intérêt couru} $$

### Le futures sur obligation

Malik a vendu un futures sur obligations du Trésor américain. À l'échéance, il doit en livrer une… mais laquelle ? Le contrat en accepte **plusieurs**. L'une verse un coupon de 3 %, l'autre de 7 % : la seconde vaut bien plus cher, et il serait injuste de la payer au même prix. On attribue donc à chacune un coefficient, le **facteur de conversion** (*conversion factor*, CF). Il est calculé comme si son rendement était de 6 % : au-dessus de 1 pour un coupon supérieur à 6 %, en dessous pour un coupon inférieur. Le vendeur reçoit :

$$ \text{prix futures} \times CF + \text{intérêt couru} $$

Il choisira évidemment la **moins chère à livrer** (*cheapest to deliver*, **CTD**), celle qui minimise :

$$ \text{prix affiché de l'obligation} - \text{prix futures} \times CF $$

{{let F = 96.5}}
Futures à 96,50 :

| Obligation | Prix | CF | Coût |
|:----------:|:----:|:--:|-----:|
| 1 | 99,00 | 1,0100 | {{= 99-F*1.01 ; 3}} |
| 2 | 108,40 | 1,1150 | **{{= 108.4-F*1.115 ; 3}}** |
| 3 | 92,30 | 0,9450 | {{= 92.3-F*0.945 ; 3}} |

L'obligation **2** est la moins chère à livrer.

### Le futures sur taux court

Le **futures SOFR à trois mois** cote **100 moins le taux**. Une cotation de 95,20 correspond à un taux de 4,80 %. Quand les taux **montent**, le prix **baisse**. Un point de base vaut **25 dollars** par contrat (1 million × 0,01 % × ¼).

{{let dn = 500*25}}
Vous avez vendu 500 contrats et les taux montent de 12 points de base : 500 × 25 × 12 = **{{= 500*25*12 ; 0}} dollars** de gain.

Le taux d'un futures est légèrement **supérieur** au taux *forward* équivalent. La raison est celle du chapitre 23 : les gains et les pertes tombent chaque soir. Le vendeur gagne quand les taux montent, donc quand ses gains se placent bien, et perd quand emprunter est bon marché. L'acheteur le sait, et exige un prix un peu plus bas, donc un taux un peu plus haut. La correction s'appelle l'**ajustement de convexité** (*convexity adjustment*) ; elle est d'autant plus grande que l'échéance est lointaine.

### Couvrir un portefeuille d'obligations

$$ N = \frac{P\,D_P}{V_F\,D_F} $$

P : valeur du portefeuille ; D~P~ : sa duration ; V~F~ et D~F~ : valeur et duration du futures (celles de l'obligation la moins chère à livrer).

{{let Nc = 50e6*8.2/(120000*7.5)}}
**Voilà la couverture de Malik.** Ses 50 millions d'obligations ont une duration de 8,2. Un contrat vaut 120 000 euros, avec une duration de 7,5. N = 50 000 000 × 8,2 ÷ (120 000 × 7,5) = **{{= Nc ; 1}}** : il faut vendre environ 456 contrats. Nous verrons au chapitre 37 ce que « duration » veut dire exactement, et ce que cette formule oublie.

### Le swap de taux

Verrières a un emprunt de 10 millions à taux variable, et n'en dort plus. Une autre société a emprunté 10 millions à 4 % fixe, et préférerait du variable. Elles s'arrangent : chaque année, Verrières verse 4 % à l'autre, et l'autre lui verse le taux variable.

Cette année, le variable est à 5 %. Verrières reçoit 500 000, verse 400 000 : seule la différence, 100 000, change de main. Avec les 5 % reçus, elle paie sa banque. Il lui reste à sa charge exactement 4 %, tous les ans. Les 10 millions, eux, n'ont jamais bougé. C'est le **swap de taux** (*interest rate swap*).

- Celui qui **paie le fixe** gagne quand les taux **montent**.
- Il sert à transformer un prêt fixe en prêt variable, ou l'inverse, sans déranger le banquier.

Un swap vaut zéro à la signature. Ensuite, on l'évalue comme **deux obligations** :

$$ V_{\text{reçoit le fixe}} = B_{\text{fixe}} - B_{\text{variable}} $$

Un raccourci précieux : juste après un paiement, l'obligation à taux variable vaut exactement son **nominal**.

{{let Bf = 4*exp(-0.03)+4*exp(-0.034*2)+104*exp(-0.036*3)}}
Swap de 100 millions, encore 3 ans, fixe **reçu** de 4 % par an, un paiement vient d'avoir lieu. Taux zéro : 3,0, 3,4 et 3,6 %. B~fixe~ = 4 e^−0,03^ + 4 e^−0,068^ + 104 e^−0,108^ = **{{= Bf ; 3}}**. Valeur : {{= Bf ; 3}} − 100 = **{{= Bf-100 ; 3}} million**.

Autre méthode, même résultat : supposer que les taux à terme se réaliseront, calculer chaque échange, actualiser.

### L'avantage comparatif

{{let ga = (6-4.8)-(0.9-0.3)}}
Deux entreprises peuvent emprunter ainsi :

| | Fixe | Variable |
|---|:---:|:---:|
| Alpha | 4,8 % | SOFR + 0,3 % |
| Bêta | 6,0 % | SOFR + 0,9 % |

Alpha est meilleure partout. Mais son avance est de 1,2 en fixe, et de 0,6 en variable. La différence, 1,2 − 0,6 = **{{= ga ; 1}} %**, est le gain total à se partager : Alpha emprunte à taux fixe, Bêta à taux variable, et elles échangent. Si le partage est égal et sans banque, chacune gagne 0,3 %.

::: info
Est-ce vraiment un repas gratuit ? Pas tout à fait. Le taux variable de Bêta peut être **revu** si sa santé se dégrade, alors que le fixe d'Alpha est garanti. Une partie du « gain » est la rémunération de ce risque.
:::

### Le swap de devises

Dans un **swap de devises** (*currency swap*), on échange aussi le **capital**, au début et à la fin, dans deux monnaies différentes. Son risque de crédit est donc bien plus grand que celui d'un swap de taux. Il s'évalue comme deux obligations, l'une convertie au cours comptant.

Et les cousins : swap de matières premières, d'actions, de volatilité… Toujours la même idée : échanger deux séries de flux.

### Le couru, calculé

Une obligation du Trésor américain verse 6 % en deux fois, le 1^er^ mars et le 1^er^ septembre. On l'achète le 3 juillet, au prix affiché de 101,20. Entre le 1^er^ mars et le 3 juillet, il y a **124** jours réels ; entre les deux coupons, **184**.

{{let xac = 3*124/184}}
- Couru, en **réel/réel** : 3 × 124 ÷ 184 = **{{= xac ; 3}}**. Prix payé : **{{= 101.2+xac ; 3}}**.
- Et si c'était une obligation d'**entreprise**, en **30/360** ? Quatre mois de 30 jours et 2 jours, soit 122 jours sur 180 : 3 × 122 ÷ 180 = **{{= 3*122/180 ; 3}}**.

Même dates, même coupon, deux réponses. La convention est toujours donnée par le **type** d'obligation. Lisez-le.

### Le taux d'un swap

Quel taux fixe rend un swap neutre à la signature ? Celui qui donne à la jambe fixe une valeur de 100, comme la jambe variable. C'est donc le **taux au pair** du chapitre 27 :

$$ \text{taux du swap} = \frac{1-d_n}{d_1+d_2+\dots+d_n} $$

{{let xsd = [0.965,0.928,0.890]}}
{{let xsr = (1-xsd[2])/(xsd[0]+xsd[1]+xsd[2])}}
Facteurs d'actualisation de 0,965, 0,928 et 0,890 : (1 − 0,890) ÷ {{= xsd[0]+xsd[1]+xsd[2] ; 3}} = **{{= xsr*100 ; 2}} %** par an.

Un an plus tard, les nouveaux facteurs à un et deux ans sont 0,950 et 0,895. Vous **payez** ce taux fixe sur 100 millions. Que vaut votre swap ?

{{let xfix = 100*xsr*(0.95+0.895)+100*0.895}}
Jambe fixe : {{= 100*xsr ; 3}} × (0,950 + 0,895) + 100 × 0,895 = {{= xfix ; 2}}. Jambe variable, juste après un paiement : 100. Vous payez la fixe, vous recevez la variable : 100 − {{= xfix ; 2}} = **{{= 100-xfix ; 2}} millions**. Les taux ont monté, le payeur du fixe est content. La phrase et le calcul sont d'accord : c'est bon signe.

### Le swap de devises, évalué

{{let xBd = 0.55*exp(-0.045)+11.55*exp(-0.09)}}
{{let xBe = 0.3*exp(-0.025)+10.3*exp(-0.05)}}
Tamarin **reçoit** 5 % sur 11 millions de dollars et **verse** 3 % sur 10 millions d'euros, une fois par an, encore deux ans. Taux continus : 4,5 % en dollars, 2,5 % en euros. EURUSD à 1,12.

- obligation en dollars : 0,55 e^−0,045^ + 11,55 e^−0,09^ = **{{= xBd ; 3}} millions de dollars** ;
- obligation en euros : 0,30 e^−0,025^ + 10,30 e^−0,05^ = **{{= xBe ; 3}} millions d'euros** ;
- valeur pour Tamarin, en dollars : {{= xBd ; 3}} − {{= xBe ; 3}} × 1,12 = **{{= xBd-1.12*xBe ; 3}} million**.

Négative : Tamarin a promis des euros, et l'euro s'est apprécié depuis la signature. Ce n'est pas une catastrophe si le swap couvre un actif en euros. C'en est une si Malik l'avait signé « pour voir ».

### Trois détails de contrat

- **La confirmation** (*confirmation*) est l'accord écrit d'un swap : dates, taux, conventions de calcul. Elle renvoie au contrat-cadre ISDA. Souvenez-vous d'Allied Irish : une opération non confirmée est une opération qui n'existe peut-être pas.
- **L'intermédiaire** : Alpha et Bêta ne se connaissent pas. Une banque signe un swap avec chacune, et garde une petite marge, quelques points de base. Si l'une fait défaut, la banque doit toujours honorer l'autre.
- **L'Eurodollar** : avant le SOFR, le contrat vedette portait sur le LIBOR à trois mois. Même cotation, 100 − taux, et mêmes 25 dollars par point de base. Des documents plus anciens le citent encore ; vous savez déjà le calculer.

Un swap de devises, lui aussi, **transforme** une dette. Verrières emprunte en euros à 4 %, puis reçoit 4 % en euros et paie 5,5 % en dollars. Les euros se compensent : il lui reste une dette en dollars à 5,5 %, face à ses ventes en dollars.

### À l'examen

{{drill:ch29}}

::: summary
- Prix payé = prix affiché + **couru**. Réel/réel, 30/360, réel/360.
- Vendeur du futures : reçoit F × CF + couru, et livre la **CTD**, minimum de prix − F × CF.
- SOFR à 3 mois : 100 − taux, **25 dollars** par point de base.
- Couverture : **N = P D~P~ ÷ (V~F~ D~F~)**.
- Swap = obligation fixe − obligation variable ; la variable vaut le **nominal** après un paiement. Payeur du fixe : gagne si les taux montent.
- Swap de devises : on échange le **capital**.
- Taux d'un swap = **(1 − d~n~) ÷ Σd**, le taux au pair.
:::
