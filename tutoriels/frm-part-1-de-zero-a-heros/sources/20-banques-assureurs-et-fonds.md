# Partie 4 : Marchés et produits financiers {.part}

::: part-intro
Troisième livre, *Financial Markets and Products*, 30 %. Nous descendons enfin dans la salle des marchés, avec Malik. Qui sont les acteurs ? Que s'échangent-ils ? Comment fixe-t-on le prix d'un contrat qui ne sera livré que dans six mois ? Vingt chapitres du programme, et une seule idée derrière presque tous les prix : si l'on peut gagner sans risque, c'est que le prix est faux.
:::

## Banques, assureurs et fonds

Trois métiers, trois façons de porter le risque des autres.

### Les banques

Il en existe deux sortes, souvent sous le même toit :

- la **banque commerciale** (*commercial bank*) reçoit des dépôts et prête ;
- la **banque d'investissement** (*investment bank*) aide les entreprises à émettre des titres, conseille les fusions, négocie sur les marchés.

Une émission de titres peut se faire de deux façons, et l'examen adore la nuance :

| | **Prise ferme** (*firm commitment*) | **Au mieux** (*best efforts*) |
|---|---|---|
| La banque… | achète tous les titres et les revend | essaie de les vendre |
| Le risque de l'invendu est pour… | **la banque** | **l'entreprise** |

Pour une première entrée en bourse (*initial public offering*, **IPO**), il existe aussi l'**enchère hollandaise** (*Dutch auction*) : chacun propose un prix et une quantité, et tous les gagnants paient le **même** prix, le plus bas qui permet de tout vendre.

Entre ces métiers, les **conflits d'intérêts** abondent : l'analyste qui recommande les actions que la maison vend, le banquier qui connaît un projet de fusion et le trader d'à côté. D'où les **murailles de Chine** (*Chinese walls*), qui interdisent à l'information de circuler.

**Le capital.** Une banque a deux raisons de garder du capital : le régulateur l'exige (**capital réglementaire**), et elle-même estime en avoir besoin (**capital économique**). Les règles de Bâle distinguent le portefeuille **bancaire** (*banking book*, ce qu'on garde) et le portefeuille **de négociation** (*trading book*, ce qu'on revend), et couvrent le risque de crédit, de marché et opérationnel, avec des exigences de levier et de liquidité.

**L'assurance des dépôts** évite les paniques. Son défaut est l'**aléa moral** : puisque le déposant ne risque rien, il ne surveille plus sa banque, qui peut être tentée de jouer.

### Les assureurs

Une compagnie d'assurance vit de la loi des grands nombres : elle ignore **qui** mourra cette année, mais sait assez bien **combien**.

| Vie (*life*) | Dommages (*property and casualty*) |
|---|---|
| contrats de plusieurs dizaines d'années | contrats d'un an, prix révisable |
| pertes prévisibles | catastrophes, procès |

**Calculer une prime.** Une assurance d'un an verse 100 000 euros en cas de décès, dont la probabilité est de 0,2 %. On suppose que le décès survient en milieu d'année, avec un taux de 4 % composé deux fois par an : la perte attendue vaut 100 000 × 0,002 ÷ 1,02 = **{{= 200/1.02 ; 1}} euros**. C'est la prime d'**équilibre**, avant frais et bénéfice.

Les assureurs vie portent deux risques opposés :

- le risque de **mortalité** (*mortality*) : les gens meurent **plus tôt** que prévu. Mauvais pour l'assurance décès ;
- le risque de **longévité** (*longevity*) : ils vivent **plus longtemps**. Mauvais pour les **rentes** (*annuities*).

Un assureur qui vend les deux se couvre en partie tout seul. Élégant, non ?

Pour l'assurance dommages, trois ratios :

- **ratio de sinistres** (*loss ratio*) : sinistres ÷ primes ;
- **ratio de frais** (*expense ratio*) : frais ÷ primes ;
- **ratio combiné** (*combined ratio*) : la somme des deux. Au-dessus de 100 %, l'assurance elle-même perd de l'argent.

Le **ratio opérationnel** (*operating ratio*) ajoute les dividendes versés aux assurés, puis retire les revenus des placements. Sinistres 72 %, frais 30 %, dividendes 1 %, placements 5 % : ratio combiné de 102 %, et ratio opérationnel de **{{= 72+30+1-5 ; 0}} %**. Les placements sauvent l'année.

Deux ennemis que l'on confond souvent :

::: remember
**Aléa moral** (*moral hazard*) : l'assuré change de comportement **après** s'être assuré. Remède : franchise, plafond, partage.\
**Antisélection** (*adverse selection*) : les plus risqués s'assurent le plus volontiers, **avant** même le contrat. Remède : questionnaire, examen, tarif adapté.
:::

### Les fonds de pension

| | **À prestations définies** (*defined benefit*) | **À cotisations définies** (*defined contribution*) |
|---|---|---|
| On promet… | une **pension** | un **versement** |
| Le risque de placement est pour… | l'**employeur** | le **salarié** |

### Les fonds d'investissement

- **Fonds ouvert** (*open-end mutual fund*) : on achète et l'on vend les parts **au fonds**, au prix calculé une fois par jour, la **valeur liquidative** (*net asset value*, **NAV**) = (actifs − dettes) ÷ nombre de parts.
- **Fonds fermé** (*closed-end*) : un nombre fixe de parts, qui s'échangent en bourse, souvent avec une **décote** par rapport à la NAV.
- **ETF** (*exchange-traded fund*) : il s'échange en bourse toute la journée, et son prix colle à la NAV, car de gros intermédiaires peuvent échanger des parts contre les titres qu'elles contiennent. Dès qu'un écart apparaît, ils en profitent, et l'effacent.
- **Fonds spéculatif** (*hedge fund*) : investisseurs fortunés, peu de contraintes, levier, ventes à découvert, et des frais… mémorables.

Le tarif classique est « **2 et 20** » : 2 % des actifs, plus 20 % des gains. Calculons-le. Un fonds de 100 millions gagne 15 % avant frais, les 20 % s'appliquant après les frais de gestion : 2 + 20 % × (15 − 2) = **{{= 2+0.2*13 ; 1}} millions** de frais. L'investisseur gagne {{= 15-4.6 ; 1}} %.

Trois clauses protègent l'investisseur : le **taux minimal** (*hurdle rate*), sous lequel la prime n'est pas due ; la **ligne des hautes eaux** (*high-water mark*), qui oblige à effacer les pertes passées avant de toucher une nouvelle prime ; et la **reprise** (*clawback*).

::: question
Pourquoi se méfier des belles moyennes publiées sur les hedge funds ?
:::

Parce que les fonds déclarent leurs résultats **volontairement**, et que ceux qui ont coulé disparaissent des tableaux. C'est le **biais du survivant** (*survivorship bias*). Sans oublier le **biais de remplissage** (*backfill bias*) : un fonds n'entre dans la base qu'après de bonnes années, et y ajoute son glorieux passé.

Leurs stratégies, à reconnaître en une ligne :

| Stratégie | L'idée |
|-----------|--------|
| *long-short equity* | acheter les actions jugées bon marché, vendre les chères |
| *merger arbitrage* | acheter la cible d'une fusion annoncée, vendre l'acheteur |
| *distressed debt* | acheter la dette d'entreprises en difficulté |
| *convertible arbitrage* | acheter l'obligation convertible, vendre l'action |
| *fixed income arbitrage* | parier sur de petits écarts entre taux ; levier important |
| *global macro* | parier sur les pays, les devises, les taux |
| *managed futures* | suivre les tendances des marchés à terme |

### À l'examen

{{drill:ch20}}

::: summary
- **Prise ferme** : le risque de l'invendu est pour la banque. **Au mieux** : pour l'entreprise.
- Mortalité contre **longévité**. **Ratio combiné** = sinistres + frais.
- **Aléa moral** : après le contrat. **Antisélection** : avant.
- Pension à **prestations** définies : risque de l'employeur ; à **cotisations** définies : risque du salarié.
- ETF : collé à la NAV par l'arbitrage. Fonds fermé : décote fréquente.
- « 2 et 20 », taux minimal, **hautes eaux**, biais du survivant.
:::
