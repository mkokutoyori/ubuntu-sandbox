## La comptabilité expliquée à un informaticien

Bastien Roux vous tend trois feuilles. « Le bilan, le compte de résultat, le tableau des flux. Vous verrez, c'est limpide. »

C'est limpide… pour lui. Respirez : l'examen ne vous demandera pas de tenir une comptabilité. Il vous demandera de **reconnaître** les notions qui comptent quand on planifie une mission. Et vous partez avec un avantage que vous ignorez : la comptabilité est une base de données, avec une contrainte d'intégrité vieille de cinq siècles.

### Une contrainte d'intégrité

Tout repose sur une égalité, toujours vraie :

```text
Actif = Passif exigible (dettes) + Capitaux propres
```

- l'**actif** (*assets*) : ce que l'entreprise **possède** ou contrôle, et qui lui rapportera quelque chose ;
- les **dettes** (*liabilities*) : ce qu'elle **doit** ;
- les **capitaux propres** (*equity*) : ce qui reste aux propriétaires.

Lucas ouvre un salon de thé. Suivons ses trois premières opérations.

| Opération | Actif | Dettes | Capitaux propres |
|---|---|---|---|
| il apporte 10 000 de sa poche | banque 10 000 | 0 | 10 000 |
| il emprunte 5 000 à la banque | banque 15 000 | 5 000 | 10 000 |
| il achète un four à 3 000, payé comptant | banque 12 000 + four 3 000 | 5 000 | 10 000 |

À chaque ligne, l'actif est égal à la somme des deux autres colonnes. L'emprunt a fait grossir l'actif **et** les dettes : Lucas a plus d'argent, mais il n'est pas plus riche. L'achat du four n'a changé aucun total : l'argent est devenu un four.

Chaque opération touche donc au moins deux comptes. C'est la **partie double**. On écrit le montant une fois au **débit** d'un compte, une fois au **crédit** d'un autre. Ces deux mots ne veulent dire ni « bien » ni « mal » : ce sont les noms de la colonne de gauche et de la colonne de droite. La règle est une convention :

| Compte | Augmente au… | Diminue au… |
|--------|--------------|-------------|
| Actif, charges | débit | crédit |
| Dettes, capitaux propres, produits | crédit | débit |

Appliquons-la au four. Le compte « matériel » est un actif qui augmente : 3 000 au débit. Le compte « banque » est un actif qui diminue : 3 000 au crédit. Et quand un client paie son thé 5 en espèces, la caisse augmente (5 au débit) et les ventes, qui sont un produit, augmentent aussi (5 au crédit). Dans les deux cas, le total des débits est égal au total des crédits. Si ce n'est pas le cas, il y a une erreur : voilà la contrainte d'intégrité.

::: warning
« Débit = perte, crédit = gain » : oubliez votre relevé bancaire ! Sur ce relevé, c'est la **banque** qui écrit, de son point de vue. Votre argent est une dette pour elle, donc elle le note au crédit.
:::

### Court terme, long terme

On range l'actif et les dettes par **durée**. La frontière est à un an, en général.

| | Court terme (*current*) | Long terme (*non-current*) |
|---|---|---|
| **Actif** | trésorerie, créances clients, stocks, charges payées d'avance | immobilisations (*fixed assets*) : bâtiments, matériel ; brevets, logiciels ; placements durables |
| **Dettes** | fournisseurs, salaires et impôts à payer, part de l'emprunt due dans l'année | emprunts à plus d'un an, obligations émises |

À quoi sert cette frontière ? À répondre à une question de survie : Lucas pourra-t-il payer ses factures des prochains mois ? On compare ce qui va devenir de l'argent bientôt avec ce qu'il faudra payer bientôt.

- Il a 12 000 en banque et 1 500 de farine en stock : son actif à court terme est de 13 500. Le four n'y est pas, car Lucas ne compte pas le vendre pour payer son loyer.
- Il doit 1 500 au meunier et 500 de loyer : ses dettes à court terme sont de 2 000. L'emprunt n'y est pas, car il se rembourse dans plusieurs années.
- Différence : 13 500 − 2 000 = **11 500**.

Cette différence s'appelle le **fonds de roulement** (*working capital*). Ici, il est positif : Lucas peut voir venir. S'il n'avait plus que 200 en banque, son actif à court terme serait de 1 700 pour 2 000 à payer. Le fonds de roulement serait de −300, et il lui faudrait trouver de l'argent.

### Les trois états, et le film

- Le **bilan** (*balance sheet*) est une **photo**, à une date.
- Le **compte de résultat** (*income statement*) est un **film** : ce qu'on a gagné (*revenues*) et dépensé (*expenses*) pendant une période.
- Le **tableau des flux de trésorerie** (*cash flow statement*) suit l'**argent** qui entre et qui sort, rangé en trois origines : l'**exploitation** (les thés vendus, la farine payée), l'**investissement** (l'achat du four) et le **financement** (l'emprunt, l'apport de Lucas).

::: question
Si le film est bénéficiaire, l'entreprise a forcément de l'argent ?
:::

Eh non, et c'est la surprise du chapitre. Regardez trois opérations de Lucas, au mois de décembre :

1. Il livre pour 1 000 de gâteaux à un hôtel, qui paiera en février. Le travail est fait : la vente compte **en décembre**, alors qu'aucun argent n'est entré. Lucas inscrit une **créance** : l'hôtel lui doit 1 000.
2. Une cliente lui verse 600 pour un anniversaire qu'il préparera en février. L'argent est là, mais il n'a encore rien fait. Ce n'est **pas une vente** : il doit à cette cliente un anniversaire. Il inscrit donc une **dette** de 600, qui deviendra une vente en février.
3. Il paie d'avance 2 400 de loyer pour l'année suivante. Ce n'est pas une charge de cette année : il possède le droit d'occuper le local l'an prochain. Il inscrit un **actif**, la **charge payée d'avance** (*prepaid expense*).

On enregistre donc une vente quand elle est **réalisée**, pas quand elle est payée, et une charge quand elle est **consommée**. C'est la comptabilité d'**engagement** (*accrual basis*).

La conséquence intéresse beaucoup l'auditeur. Une entreprise peut afficher un magnifique bénéfice et ne plus pouvoir payer ses salaires, parce que ses clients ne règlent pas. Et celui qui veut embellir son année peut inscrire tout de suite les 600 de l'anniversaire en ventes : le bénéfice est alors trop haut, et les dettes sont trop basses.

### L'usure des choses

Le four à 3 000 durera cinq ans. Il serait absurde de compter 3 000 de charges cette année et zéro les suivantes. On répartit : c'est l'**amortissement** (*depreciation*). Si l'on compte la même somme chaque année (méthode **linéaire**), 3 000 ÷ 5 = **600 par an**. Après deux ans, le four vaut 3 000 − 2 × 600 = 1 800 dans les livres : c'est sa **valeur nette comptable** (*book value*).

Deux questions pratiques complètent l'exemple :

- *Et si Lucas compte revendre le four 500 au bout de cinq ans ?* Il n'en consomme que 2 500. On répartit donc (3 000 − 500) ÷ 5 = **500 par an**. Les 500 de la fin s'appellent la **valeur résiduelle** (*salvage value*).
- *Et s'il le vend 2 000 au bout de deux ans, alors qu'il vaut 1 800 dans les livres ?* Il reçoit 2 000 d'argent et perd un bien de 1 800. Il n'a gagné que la différence : **200**. C'est ce gain, et non le prix de vente, qui augmente ses capitaux propres.

Dépense ou investissement ? Voilà une question d'audit classique :

- une **charge** (*expense*) est consommée tout de suite : réparer le four ;
- un **investissement** (*capital expenditure*) sert plusieurs années : acheter le four.

Le dirigeant qui veut embellir son résultat est tenté d'inscrire des réparations comme des investissements. Supposons 1 000 de réparations, et un bénéfice de 4 000 une fois cette charge comptée. En les inscrivant avec le matériel, il fait disparaître la charge : le bénéfice affiché passe à 5 000 (un peu moins, une fois l'amortissement retiré), et l'actif gagne 1 000 qui n'existent pas. Gardez cette idée pour le chapitre 22.

### Les stocks

On vend une baguette : laquelle a-t-on vendue, celle d'hier ou celle de ce matin ? Trois conventions :

| Méthode | Principe | Si les prix montent |
|---------|----------|---------------------|
| **PEPS** (*FIFO*) | premier entré, premier sorti | coût des ventes plus **bas**, bénéfice plus **haut** |
| **DEPS** (*LIFO*) | dernier entré, premier sorti | coût des ventes plus haut, bénéfice plus bas |
| **coût moyen** (*weighted average*) | on fait la moyenne | entre les deux |

Exemple : on achète 10 unités à 5, puis 10 unités à 7. On en vend 10. Avec PEPS, elles ont coûté 50 ; avec DEPS, 70 ; en moyenne, 60. Le **même** commerce, trois bénéfices. Les normes internationales (IFRS) interdisent DEPS ; les règles américaines l'acceptent.

Pourquoi l'auditeur s'intéresse-t-il autant au comptage de fin d'année ? Parce que le stock final sert à calculer le bénéfice. Lucas ne note pas la farine à chaque gâteau. En fin d'année, il fait ce calcul : ce que j'avais, plus ce que j'ai acheté, moins ce qui reste, c'est ce que j'ai utilisé.

| | Comptage exact | Stock final surévalué de 500 |
|---|---|---|
| stock au 1ᵉʳ janvier | 1 000 | 1 000 |
| + achats de l'année | 5 000 | 5 000 |
| − stock au 31 décembre | 2 000 | **2 500** |
| = **coût des ventes** | 4 000 | **3 500** |
| ventes | 9 000 | 9 000 |
| ventes − coût des ventes | 5 000 | **5 500** |

En comptant 500 de farine qui n'existe pas, Lucas affiche 500 de bénéfice en trop. Stock final **surévalué**, coût des ventes trop bas, bénéfice **trop élevé** : les trois vont toujours ensemble. L'an prochain, l'effet s'inverse, car il commencera l'année avec un stock trop haut.

### Les créances

Des hôtels et des bureaux doivent 4 000 à Lucas. Peut-il compter sur ces 4 000 ? Pas tout à fait : certains ne paieront jamais. Pour estimer la perte, il classe ses créances par retard, et il applique à chaque tranche la part qu'il s'attend à perdre, d'après son expérience :

| Retard | Montant dû | Part jugée perdue | Perte attendue |
|---|---|---|---|
| pas encore à payer | 2 500 | 1 % | 25 |
| 1 à 30 jours | 1 000 | 5 % | 50 |
| 31 à 90 jours | 300 | 30 % | 90 |
| plus de 90 jours | 200 | 80 % | 160 |
| **total** | **4 000** | | **325** |

Ce tableau est une **balance âgée** (*aging schedule*). Plus une créance est vieille, moins on y croit. Les 325 sont la **provision pour créances douteuses** (*allowance for doubtful accounts*) : Lucas les compte en charge dès maintenant, et ses créances n'apparaissent plus que pour 3 675 dans son bilan.

Pour l'auditeur, une provision trop faible est un signal : elle rend l'actif et le bénéfice plus beaux qu'ils ne sont.

### Les placements et le capital

Lucas veut agrandir. Il lui manque 2 000, et deux personnes proposent chacune 1 000.

- **Sa cousine** veut devenir copropriétaire. Elle reçoit une part du salon et une voix dans les décisions. Si l'année est bonne, elle touchera peut-être une part du bénéfice, le **dividende** ; si l'année est mauvaise, rien. Elle a acheté une **action** (*share*). Le salon ne lui doit rien : ses 1 000 vont dans les **capitaux propres**.
- **Son voisin** préfère prêter. Il recevra 3 % par an, soit 30, puis ses 1 000 à la date convenue, que l'année soit bonne ou mauvaise. Il a acheté une **obligation** (*bond*). Le salon devra le rembourser : ses 1 000 vont dans les **dettes**.

Une obligation peut se revendre avant la fin. À quel prix ? Il reste un an au voisin : son papier rapportera 1 000 + 30 = 1 030. Entre-temps, les taux ont monté, et n'importe quelle obligation neuve rapporte maintenant 5 %. Qui paierait 1 000 pour toucher 30, quand on peut toucher 50 ailleurs ? Personne. L'acheteur ne donnera que 981 environ, parce que 981 placés à 5 % donnent 1 030 au bout d'un an. Retenez le sens : quand les taux du marché **montent**, la valeur des anciennes obligations **baisse**. Et l'inverse est vrai aussi.

Dernière question : l'agrandissement vaut-il la peine ? Une machine à glaces coûte 1 000 aujourd'hui. Elle rapportera 660 dans un an et 605 dans deux ans, soit 1 265 en tout. Le gain paraît évident. Mais l'argent de Lucas a un coût : ceux qui le lui fournissent attendent, disons, 10 % par an. Et 660 reçus dans un an valent moins que 660 reçus aujourd'hui. On ramène donc chaque recette à sa valeur d'aujourd'hui :

- 660 dans un an : 660 ÷ 1,10 = **600** ;
- 605 dans deux ans : 605 ÷ 1,10 ÷ 1,10 = **500** ;
- total 1 100, moins les 1 000 de la machine : **+100**.

Ce résultat est la **valeur actuelle nette**, ou VAN (*net present value*, NPV). Positive, elle dit que le projet rapporte plus que ce que coûte l'argent : il crée de la valeur. Si la machine ne rapportait que 440 la première année, on aurait 400 + 500 − 1 000 = **−100** : Lucas récupérerait sa mise, mais moins que ce que ses apporteurs d'argent attendent. Le projet détruirait de la valeur.

### Un peu de coûts

Deux familles, et un calcul qui tombe :

- les coûts **fixes** ne bougent pas avec l'activité : le loyer ;
- les coûts **variables** la suivent : la farine.

Le **seuil de rentabilité** (*break-even point*) est le volume à partir duquel on ne perd plus d'argent :

```text
Seuil (en unités) = coûts fixes ÷ (prix de vente − coût variable unitaire)
```

Lucas paie 2 000 de charges fixes, vend son thé 5 et chaque tasse lui coûte 1. Chaque tasse vendue lui laisse donc 4 pour payer le loyer : c'est la **marge sur coût variable** (*contribution margin*). Combien de fois faut-il 4 pour couvrir 2 000 ? 2 000 ÷ (5 − 1) = **500 tasses**. À la 501ᵉ, il commence à gagner de l'argent.

Et s'il veut gagner 1 000 ? Les tasses doivent alors couvrir le loyer **et** ce bénéfice : (2 000 + 1 000) ÷ 4 = **750 tasses**.

### Ce que l'auditeur en fait

Vous ne referez pas les comptes : c'est le métier de la comptabilité, puis de l'audit externe. Mais ces notions orientent votre planification :

| Vous auditez… | Vous pensez à… |
|---|---|
| les immobilisations | existence, charge ou investissement, durée d'amortissement |
| les stocks | comptage, évaluation, produits invendables |
| les créances | balance âgée, provisions, séparation des tâches |
| les fournisseurs | dettes oubliées en fin d'année, paiements en double |
| le chiffre d'affaires | ventes enregistrées trop tôt ou fictives |

Quand Lucas écrit « matériel : 3 000 » dans son bilan, il affirme en fait plusieurs choses à la fois. L'auditeur les vérifie une par une. On les appelle les **assertions** (*assertions*) :

| Assertion | La question posée | Pour le four de Lucas |
|---|---|---|
| **existence** | la chose est-elle réelle ? | je vais voir le four dans la cuisine |
| **droits** (*rights*) | est-elle bien à l'entreprise ? | je lis la facture à son nom ; il pourrait être loué |
| **exhaustivité** (*completeness*) | n'a-t-on rien oublié ? | un second four, livré hier, est-il inscrit ? |
| **évaluation** (*valuation*) | le montant est-il juste ? | l'amortissement a-t-il été retiré ? |
| **bonne période** (*cutoff*) | est-ce la bonne année ? | un four livré en janvier ne compte pas en décembre |
| **présentation** | est-ce rangé au bon endroit ? | dans le matériel, pas dans les stocks |

Remarquez qu'une seule preuve ne répond pas à toutes les questions. Voir le four prouve qu'il existe ; cela ne prouve pas qu'il appartient à Lucas.

Pour les dettes, on craint surtout qu'il en **manque**, car une dette oubliée embellit les comptes ; pour les actifs, qu'il y en ait **trop**, pour la même raison.

### À l'examen

::: exam-question
**Question.** Une entreprise a inscrit en immobilisations 200 000 de réparations courantes. Quel est l'effet sur les états financiers de l'année ?

**A.** Le bénéfice et l'actif sont tous deux surévalués.\
**B.** Les dettes sont surévaluées, le bénéfice reste inchangé.\
**C.** Le bénéfice est sous-évalué et l'actif est surévalué.\
**D.** Le bénéfice est surévalué, l'actif reste inchangé.
:::

::: exam-answer
**Question, réponse A** *(C3)*. La charge manque au compte de résultat, donc le bénéfice est trop élevé, et l'actif contient une valeur qui n'existe pas.

**B** : L'erreur de classement ne touche pas les dettes.\
**C** : Une charge oubliée augmente le bénéfice ; elle ne le diminue pas.\
**D** : La somme a bien été portée à l'actif.
:::

::: summary
- **Actif = dettes + capitaux propres.** Le bilan est une photo, le compte de résultat un film, les flux suivent l'argent.
- **Bénéfice n'est pas trésorerie** : on enregistre à la réalisation, pas au paiement. Argent reçu d'avance = **dette** ; charge payée d'avance = **actif**.
- **Amortissement linéaire** = (coût − valeur résiduelle) ÷ durée.
- **Fonds de roulement** = actif à court terme − dettes à court terme.
- Traiter une charge en investissement **gonfle** le bénéfice. Un stock final surévalué aussi.
- Prix qui montent : **PEPS** donne le bénéfice le plus élevé.
- Action = propriété ; obligation = prêt, dont la valeur baisse quand les taux montent. **VAN positive** = le projet crée de la valeur. Seuil = fixes ÷ marge unitaire ; pour viser un bénéfice, on l'ajoute aux coûts fixes.
- **Assertions** : existence, droits, exhaustivité, évaluation, bonne période, présentation.
- Actifs : on craint l'excès. Dettes : on craint l'oubli.
:::
