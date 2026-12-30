# Partie 4 : Marchés et produits financiers {.part}

::: part-intro
Troisième livre, *Financial Markets and Products*, 30 %. Nous descendons enfin dans la salle des marchés, avec Malik. Qui sont les acteurs ? Que s'échangent-ils ? Comment fixe-t-on le prix d'un contrat qui ne sera livré que dans six mois ? Vingt chapitres du programme, et une seule idée derrière presque tous les prix : si l'on peut gagner sans risque, c'est que le prix est faux.
:::

## Banques, assureurs et fonds

Trois métiers, trois façons de porter le risque des autres.

### Les banques

Une boulangère dépose 5 000 euros, un voisin emprunte 5 000 euros pour une voiture. La banque qui se tient entre les deux est une **banque commerciale** (*commercial bank*) : elle reçoit des dépôts et prête.

Une entreprise veut vendre 200 millions d'actions au public. Elle ne va pas frapper aux portes : elle s'adresse à une **banque d'investissement** (*investment bank*). Celle-ci place les titres, conseille les fusions et négocie sur les marchés. Les deux métiers vivent souvent sous le même toit.

Vendre ces titres s'appelle une **émission**. Mettons que l'entreprise en espère 10 euros pièce, et que les acheteurs n'en veuillent que la moitié. Qui garde le reste ?

Cela dépend du contrat signé, et l'examen adore la nuance :

| | **Prise ferme** (*firm commitment*) | **Au mieux** (*best efforts*) |
|---|---|---|
| La banque… | achète tous les titres et les revend | essaie de les vendre |
| Le risque de l'invendu est pour… | **la banque** | **l'entreprise** |

Pour une première entrée en bourse (*initial public offering*, **IPO**), il existe aussi l'**enchère hollandaise** (*Dutch auction*) : chacun propose un prix et une quantité, et tous les gagnants paient le **même** prix, le plus bas qui permet de tout vendre. Il y a 100 actions à placer. Anne en demande 40 à 12 euros, Bruno 50 à 11, Chloé 30 à 10. On sert Anne, puis Bruno : 90 actions. Les 10 dernières vont à Chloé, qui en voulait 30. Le prix est donc de **10 euros**, pour les trois, même pour Anne.

On peut enfin éviter le grand public : dans un **placement privé** (*private placement*), les titres sont vendus à quelques investisseurs institutionnels. Moins de formalités, moins de frais, mais des titres plus difficiles à revendre.

Entre ces métiers, les **conflits d'intérêts** abondent : l'analyste qui recommande les actions que la maison vend, le banquier qui connaît un projet de fusion et le trader d'à côté. D'où les **murailles de Chine** (*Chinese walls*), qui interdisent à l'information de circuler.

**Le capital.** Nous avons vu au chapitre 3 qu'il absorbe les pertes. Combien en faut-il ? Deux personnes répondent. Le superviseur impose un minimum, calculé avec ses règles : le **capital réglementaire** (*regulatory capital*). La banque fait aussi son propre calcul, avec ses propres risques : le **capital économique** (*economic capital*).

Les règles de Bâle rangent d'abord les positions dans deux tiroirs. Un prêt immobilier, que l'on gardera vingt ans, va dans le **portefeuille bancaire** (*banking book*). Une action achetée le matin pour être revendue le soir va dans le **portefeuille de négociation** (*trading book*). Le capital exigé couvre trois risques, de crédit, de marché et opérationnel. S'y ajoute une limite au levier. Et comme une banque solide peut manquer d'argent un lundi matin, elle doit aussi garder assez d'actifs **très faciles à vendre** pour tenir **30 jours** de retraits massifs. C'est le **ratio de liquidité à court terme** (*liquidity coverage ratio*, **LCR**), et ces actifs sont des *high-quality liquid assets*.

**L'assurance des dépôts** évite les paniques. Son défaut est l'**aléa moral** : puisque le déposant ne risque rien, il ne surveille plus sa banque, qui peut être tentée de jouer.

### Les assureurs

Une compagnie d'assurance vit de la loi des grands nombres : elle ignore **qui** mourra cette année, mais sait assez bien **combien**.

| Vie (*life*) | Dommages (*property and casualty*) |
|---|---|
| contrats de plusieurs dizaines d'années | contrats d'un an, prix révisable |
| pertes prévisibles | catastrophes, procès |

**Calculer une prime.** Une assurance d'un an verse 100 000 euros en cas de décès, dont la probabilité est de 0,2 %. On suppose que le décès survient en milieu d'année, avec un taux de 4 % composé deux fois par an : la perte attendue vaut 100 000 × 0,002 ÷ 1,02 = **196,1 euros**. C'est la prime d'**équilibre**, avant frais et bénéfice.

Tous les contrats ne se ressemblent pas. Voici cinq clientes.

- **Jeanne** a un prêt de quinze ans et deux enfants. Elle veut une protection **pendant ces quinze ans**. Si elle est vivante à la fin, l'assureur ne verse rien.
- **Rose** veut laisser 50 000 euros à ses enfants, qu'elle meure à 60 ou à 95 ans. L'assureur paiera **à coup sûr** ; reste à savoir quand.
- **Fatou** veut la même chose, mais elle choisit elle-même comment l'épargne contenue dans son contrat est placée.
- **Claire** a des revenus irréguliers : elle veut verser beaucoup une année, et peu la suivante.
- **Lucie** veut toucher 30 000 euros dans vingt ans si elle est là, et que ses enfants les touchent si elle n'y est plus.

Dans le tableau, elles apparaissent dans le même ordre :

Quelques contrats à reconnaître :

| Contrat | En une ligne |
|---|---|
| **temporaire** (*term life*) | couvre un nombre d'années fixé ; rien si l'on survit |
| **vie entière** (*whole life*) | couvre jusqu'au décès, donc verse toujours ; la prime constante est trop chère au début, et l'excédent est placé |
| ***variable life*** | cet excédent est investi selon le choix de l'assuré |
| ***universal life*** | la prime elle-même est flexible |
| **mixte** (*endowment*) | verse au décès **ou** au terme, selon ce qui arrive d'abord |

Les assureurs vie portent deux risques opposés :

- le risque de **mortalité** (*mortality*) : les gens meurent **plus tôt** que prévu. Mauvais pour l'assurance décès ;
- le risque de **longévité** (*longevity*) : ils vivent **plus longtemps**. Mauvais pour les **rentes** (*annuities*).

Un assureur qui vend les deux se couvre en partie tout seul. Élégant, non ?

L'assurance dommages se juge avec une addition. Une compagnie encaisse 100 de primes. Elle paie 72 de sinistres et 30 de frais.

- 72 ÷ 100 = 72 % : le **ratio de sinistres** (*loss ratio*).
- 30 ÷ 100 = 30 % : le **ratio de frais** (*expense ratio*).
- 72 + 30 = 102 % : le **ratio combiné** (*combined ratio*). Au-dessus de 100 %, l'assurance elle-même perd de l'argent.

Est-elle ruinée ? Pas forcément. Les primes arrivent avant les sinistres : entre-temps, elle les a placées, et ces placements ont rapporté 5. Elle a aussi rendu 1 à ses assurés, sous forme de dividendes. Le **ratio opérationnel** (*operating ratio*) tient compte des deux : 102 + 1 − 5 = **98 %**. Les placements sauvent l'année.

Deux ennemis menacent toutes les assurances.

Depuis que Paul a assuré son vélo contre le vol, il ne l'attache plus. L'assurance a changé son **comportement**.

Une assureuse propose un contrat santé au même prix pour tous. Les gens bien portants le trouvent cher ; les malades accourent. L'assurance n'a changé personne : elle a **attiré** les plus risqués.

Deux ennemis que l'on confond souvent :

::: remember
**Aléa moral** (*moral hazard*) : l'assuré change de comportement **après** s'être assuré. Remède : franchise, plafond, partage.\
**Antisélection** (*adverse selection*) : les plus risqués s'assurent le plus volontiers, **avant** même le contrat. Remède : questionnaire, examen, tarif adapté.
:::

### Les fonds de pension

Une entreprise prépare la retraite de ses salariés. Elle peut dire à Inès : « Tu recevras 1 500 euros par mois, quoi qu'il arrive. » Si la bourse s'effondre, c'est à elle de compléter. Elle peut aussi dire : « Je verse 200 euros par mois sur ton compte. » Si la bourse s'effondre, la pension d'Inès sera plus petite.

| | **À prestations définies** (*defined benefit*) | **À cotisations définies** (*defined contribution*) |
|---|---|---|
| On promet… | une **pension** | un **versement** |
| Le risque de placement est pour… | l'**employeur** | le **salarié** |

### Les fonds d'investissement

- **Fonds ouvert** (*open-end mutual fund*) : on achète et l'on vend les parts **au fonds**, au prix calculé une fois par jour, la **valeur liquidative** (*net asset value*, **NAV**) = (actifs − dettes) ÷ nombre de parts.
- **Fonds fermé** (*closed-end*) : un nombre fixe de parts, qui s'échangent en bourse, souvent avec une **décote** par rapport à la NAV.
- **ETF** (*exchange-traded fund*) : il s'échange en bourse toute la journée, et son prix colle à la NAV, car de gros intermédiaires peuvent échanger des parts contre les titres qu'elles contiennent. Dès qu'un écart apparaît, ils en profitent, et l'effacent.
- **Fonds spéculatif** (*hedge fund*) : investisseurs fortunés, peu de contraintes, levier, ventes à découvert, et des frais… mémorables.

Le tarif classique est « **2 et 20** » : 2 % des actifs, plus 20 % des gains. Calculons-le. Un fonds de 100 millions gagne 15 % avant frais, les 20 % s'appliquant après les frais de gestion : 2 + 20 % × (15 − 2) = **4,6 millions** de frais. L'investisseur gagne 10,4 %.

Trois clauses protègent l'investisseur.

- « Si vous me faites gagner 4 %, je pouvais les obtenir sans vous : pas de prime en dessous de 5 %. » C'est le **taux minimal** (*hurdle rate*).
- « Vous m'avez fait tomber de 100 à 90. Quand vous me ramenez à 100, vous n'avez rien gagné, vous avez réparé. » C'est la **ligne des hautes eaux** (*high-water mark*) : aucune prime tant que le plus haut niveau passé n'est pas dépassé.
- « Je vous ai payé une prime l'an dernier, et vous avez tout reperdu cette année : rendez-m'en une partie. » C'est la **reprise** (*clawback*).

::: question
Pourquoi se méfier des belles moyennes publiées sur les hedge funds ?
:::

Parce que les fonds déclarent leurs résultats **volontairement**, et que ceux qui ont coulé disparaissent des tableaux. C'est le **biais du survivant** (*survivorship bias*). Sans oublier le **biais de remplissage** (*backfill bias*) : un fonds n'entre dans la base qu'après de bonnes années, et y ajoute son glorieux passé.

Que font-ils de cet argent ? Prenons un exemple. L'entreprise A annonce qu'elle rachète B, à 50 euros l'action. Le lendemain, B ne cote que 47 : la fusion peut encore échouer. Un fonds achète B à 47. Si tout se passe bien, il gagne 3 ; sinon, il perd beaucoup. Comme l'acheteur paie souvent trop cher, il vend aussi A à découvert. C'est le *merger arbitrage*. Les autres stratégies se reconnaissent en une ligne :

| Stratégie | L'idée |
|-----------|--------|
| *long-short equity* | acheter les actions jugées bon marché, vendre les chères |
| *merger arbitrage* | acheter la cible d'une fusion annoncée, vendre l'acheteur |
| *dedicated short* | chercher les actions surévaluées, et seulement vendre |
| *emerging markets* | parier sur les actions et la dette des pays émergents |
| *distressed debt* | acheter la dette d'entreprises en difficulté |
| *convertible arbitrage* | acheter l'obligation convertible, vendre l'action |
| *fixed income arbitrage* | parier sur de petits écarts entre taux ; levier important |
| *global macro* | parier sur les pays, les devises, les taux |
| *managed futures* | suivre les tendances des marchés à terme |

### Une prime sur deux ans

La prime d'un an était facile. Voici la question en version longue. Une assurance décès de deux ans couvre 100 000 euros. Probabilité de mourir la première année : 0,20 % ; la deuxième, si l'on a survécu : 0,25 %. Taux de 4 %, composé deux fois par an. Les décès surviennent en milieu d'année, et la prime se paie au **début** de chaque année.

1. Ce que l'assureur versera : 100 000 × 0,002 ÷ 1,02 + 100 000 × 0,998 × 0,0025 ÷ 1,02³ = **431,19**.
2. Ce qu'il recevra, pour une prime *X* : *X* aujourd'hui, puis *X* dans un an **si l'assuré est vivant** : X × (1 + 0,998 ÷ 1,02²) = 1,9592 X.
3. À l'équilibre : X = 431,19 ÷ 1,9592 = **220,08 euros** par an.

Le piège est dans la deuxième ligne. Un mort ne paie plus sa prime : il faut la multiplier par la probabilité de survie.

### La ligne des hautes eaux, sur trois ans

Un fonds de 100 millions applique « 2 et 20 », avec une ligne des hautes eaux. Pour simplifier, les 2 % se calculent sur la valeur de début d'année, et la prime sur ce qui dépasse le plus haut niveau atteint, frais de gestion déduits.

| Année | Avant frais | Après gestion | Plus haut niveau | Prime | Fin d'année |
|:-----:|:-----------:|:-------------:|:----------------:|:-----:|:-----------:|
| 1 | +20 % | 118,0 | 100,0 | 3,6 | **114,4** |
| 2 | −10 % | 100,7 | 114,4 | 0 | **100,7** |
| 3 | +10 % | 108,7 | 114,4 | 0 | **108,7** |

La troisième année est bonne, et le gérant ne touche pourtant aucune prime : il n'a pas encore rendu ce qu'il avait perdu. C'est juste. C'est aussi une tentation : fermer le fonds, et en ouvrir un autre, dont le compteur repart de zéro.

### Quatre façons de tricher avec un fonds ouvert

Parce qu'un fonds ouvert n'a qu'**un** prix par jour, calculé après la clôture, certains ont été créatifs :

- **négoce tardif** (*late trading*) : passer un ordre après 16 heures, au prix de 16 heures, en connaissant déjà les nouvelles du soir. **Illégal** ;
- **synchronisation** (*market timing*) : profiter de cours périmés, par exemple ceux de Tokyo, fermée depuis des heures. Pas forcément illégal, mais payé par les autres porteurs ;
- **devancement** (*front running*) : acheter pour soi juste avant un gros ordre du fonds. **Illégal** ;
- **courtage dirigé** (*directed brokerage*) : confier ses ordres au courtier qui recommande le fonds à ses clients.

### À l'examen

::: exam-question
**Question 1.** Un assureur dommages affiche 68 % de sinistres, 34 % de frais, 1 % de dividendes aux assurés et 4 % de revenus de placement, rapportés aux primes. Que valent son ratio combiné et son ratio opérationnel ?

**A.** 102 % et 107 %\
**B.** 68 % et 102 %\
**C.** 98 % et 99 %\
**D.** 102 % et 99 %
:::

::: exam-question
**Question 2.** Un hedge fund prélève 2 % des actifs et 20 % des gains, avec une ligne des hautes eaux. Il perd 10 % la première année et gagne 8 % la deuxième, avant frais. Que touche-t-il la deuxième année ?

**A.** Les 2 % et 20 % des gains de l'année.\
**B.** Rien du tout.\
**C.** Les 2 % seulement.\
**D.** 20 % des gains de l'année seulement.
:::

::: exam-question
**Question 3.** Un assureur verse 50 000 euros si l'assuré meurt pendant la deuxième année d'un contrat. La probabilité de décès est de 1 % la première année, et de 1,2 % la deuxième, sachant la survie. Quelle est la perte attendue de cette deuxième année, sans actualisation ?

**A.** 594 euros\
**B.** 600 euros\
**C.** 6 euros\
**D.** 1 100 euros
:::

::: exam-question
**Question 4.** Un client d'un fonds ouvert passe un ordre à 17 h, au prix de 16 h, après l'annonce d'excellents résultats. De quelle pratique s'agit-il ?

**A.** *Front running*\
**B.** *Late trading*\
**C.** *Short selling*\
**D.** *Market timing*
:::

::: exam-answer
**Question 1, réponse D** *(M2)*. 68 + 34 ; puis on ajoute les dividendes et on retire les revenus de placement.

**A** : Les revenus de placement améliorent le résultat : ils se retranchent.\
**B** : 68 % est le seul ratio de sinistres.\
**C** : Le ratio combiné ne tient pas compte des placements.
:::

::: exam-answer
**Question 2, réponse C** *(M3)*. La perte passée n'est pas effacée : la valeur reste sous son sommet.

**A** : La ligne des hautes eaux interdit cette prime tant que les pertes ne sont pas rattrapées.\
**B** : Les frais de gestion ne dépendent pas du résultat.\
**D** : C'est l'inverse : la prime est suspendue, pas les frais de gestion.
:::

::: exam-answer
**Question 3, réponse A** *(M2)*. Il faut d'abord survivre à la première année : 0,99 × 1,2 %.

**B** : Ce calcul oublie la probabilité d'être encore en vie.\
**C** : On multiplie par la survie, 99 %, et non par le décès.\
**D** : On n'additionne pas les probabilités des deux années.
:::

::: exam-answer
**Question 4, réponse B** *(M3)*. L'ordre est tardif et profite d'un prix déjà dépassé : c'est illégal.

**A** : Il s'agirait de devancer l'ordre d'un autre.\
**C** : Personne ne vend ici un titre emprunté.\
**D** : L'ordre serait passé avant la clôture, sur des cours périmés.
:::

::: summary
- **Prise ferme** : le risque de l'invendu est pour la banque. **Au mieux** : pour l'entreprise.
- Mortalité contre **longévité**. **Ratio combiné** = sinistres + frais.
- **Aléa moral** : après le contrat. **Antisélection** : avant.
- Pension à **prestations** définies : risque de l'employeur ; à **cotisations** définies : risque du salarié.
- ETF : collé à la NAV par l'arbitrage. Fonds fermé : décote fréquente.
- « 2 et 20 », taux minimal, **hautes eaux**, biais du survivant.
- *Late trading* et *front running* : **illégaux**. Une prime d'assurance pluriannuelle se pondère par la **survie**.
:::
