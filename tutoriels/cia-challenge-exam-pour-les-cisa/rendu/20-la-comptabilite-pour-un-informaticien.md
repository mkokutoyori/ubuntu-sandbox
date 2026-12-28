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

Lucas ouvre un salon de thé. Il apporte 10 000 et emprunte 5 000 : le salon a 15 000 en banque. Actif 15 000 = dettes 5 000 + capitaux propres 10 000. Il achète un four à 3 000, payé comptant : la banque baisse de 3 000, le matériel monte de 3 000. Le total n'a pas bougé. L'égalité tient.

C'est la **partie double** : chaque opération s'écrit au moins deux fois, une fois au **débit**, une fois au **crédit**, pour le même montant.

| Compte | Augmente au… | Diminue au… |
|--------|--------------|-------------|
| Actif, charges | débit | crédit |
| Dettes, capitaux propres, produits | crédit | débit |

::: warning
« Débit = perte, crédit = gain » : oubliez votre relevé bancaire ! Sur ce relevé, c'est la **banque** qui écrit, de son point de vue. Votre argent est une dette pour elle, donc elle le note au crédit.
:::

### Court terme, long terme

On range l'actif et les dettes par **durée**. La frontière est à un an, en général.

| | Court terme (*current*) | Long terme (*non-current*) |
|---|---|---|
| **Actif** | trésorerie, créances clients, stocks, charges payées d'avance | immobilisations (*fixed assets*) : bâtiments, matériel ; brevets, logiciels ; placements durables |
| **Dettes** | fournisseurs, salaires et impôts à payer, part de l'emprunt due dans l'année | emprunts à plus d'un an, obligations émises |

Le **fonds de roulement** (*working capital*) est la différence entre l'actif à court terme et les dettes à court terme. Positif, l'entreprise peut payer ce qui arrive. Négatif, il faudra trouver de l'argent.

### Les trois états, et le film

- Le **bilan** (*balance sheet*) est une **photo**, à une date.
- Le **compte de résultat** (*income statement*) est un **film** : ce qu'on a gagné (*revenues*) et dépensé (*expenses*) pendant une période.
- Le **tableau des flux de trésorerie** (*cash flow statement*) suit l'**argent** : exploitation, investissement, financement.

::: question
Si le film est bénéficiaire, l'entreprise a forcément de l'argent ?
:::

Eh non, et c'est la surprise du chapitre. On enregistre une vente quand elle est **réalisée**, pas quand elle est payée. C'est la comptabilité d'**engagement** (*accrual basis*). Une entreprise peut afficher un magnifique bénéfice et ne plus pouvoir payer ses salaires, parce que ses clients ne règlent pas.

### L'usure des choses

Le four à 3 000 durera cinq ans. Il serait absurde de compter 3 000 de charges cette année et zéro les suivantes. On répartit : c'est l'**amortissement** (*depreciation*). En méthode linéaire, 3 000 ÷ 5 = **600 par an**. Après deux ans, le four vaut 1 800 dans les livres : c'est sa **valeur nette comptable** (*book value*).

Dépense ou investissement ? Voilà une question d'audit classique :

- une **charge** (*expense*) est consommée tout de suite : réparer le four ;
- un **investissement** (*capital expenditure*) sert plusieurs années : acheter le four.

Le dirigeant qui veut embellir son résultat est tenté d'inscrire des réparations comme des investissements. La charge disparaît, le bénéfice monte. Gardez cette idée pour le chapitre 22.

### Les stocks

On vend une baguette : laquelle a-t-on vendue, celle d'hier ou celle de ce matin ? Trois conventions :

| Méthode | Principe | Si les prix montent |
|---------|----------|---------------------|
| **PEPS** (*FIFO*) | premier entré, premier sorti | coût des ventes plus **bas**, bénéfice plus **haut** |
| **DEPS** (*LIFO*) | dernier entré, premier sorti | coût des ventes plus haut, bénéfice plus bas |
| **coût moyen** (*weighted average*) | on fait la moyenne | entre les deux |

Exemple : on achète 10 unités à 5, puis 10 unités à 7. On en vend 10. Avec PEPS, elles ont coûté 50 ; avec DEPS, 70 ; en moyenne, 60. Le **même** commerce, trois bénéfices. Les normes internationales (IFRS) interdisent DEPS ; les règles américaines l'acceptent.

Une erreur sur le stock final se propage au résultat : stock final **surévalué**, coût des ventes trop bas, bénéfice **trop élevé**. Et l'an prochain, l'effet s'inverse.

### Les créances

Tous les clients ne paieront pas. On enregistre une **provision pour créances douteuses** (*allowance for doubtful accounts*). L'outil de l'auditeur est la **balance âgée** (*aging schedule*) : les créances classées par retard. Plus c'est vieux, moins on y croit.

### Les placements et le capital

- Une **action** (*share*) donne une part de l'entreprise, un vote, et parfois un **dividende**, qui n'est jamais garanti.
- Une **obligation** (*bond*) est un prêt : intérêt convenu, remboursement à l'échéance.

L'entreprise qui émet des actions augmente ses capitaux propres ; celle qui émet des obligations augmente ses dettes. Quand les taux d'intérêt du marché **montent**, la valeur des anciennes obligations, moins généreuses, **baisse**.

Le **capital** a aussi un coût : les prêteurs veulent un intérêt, les actionnaires un rendement. Un projet n'a d'intérêt que s'il rapporte plus que ce coût. C'est l'idée de la **valeur actuelle nette** (*net present value*, NPV) : on ramène les recettes futures à leur valeur d'aujourd'hui, on retire l'investissement. Positive, le projet crée de la valeur. Négative, il en détruit.

### Un peu de coûts

Deux familles, et un calcul qui tombe :

- les coûts **fixes** ne bougent pas avec l'activité : le loyer ;
- les coûts **variables** la suivent : la farine.

Le **seuil de rentabilité** (*break-even point*) est le volume à partir duquel on ne perd plus d'argent :

```text
Seuil (en unités) = coûts fixes ÷ (prix de vente − coût variable unitaire)
```

Lucas paie 2 000 de charges fixes, vend son thé 5 et chaque tasse lui coûte 1 : 2 000 ÷ (5 − 1) = **500 tasses**. La différence, 4 par tasse, s'appelle la **marge sur coût variable** (*contribution margin*).

### Ce que l'auditeur en fait

Vous ne referez pas les comptes : c'est le métier de la comptabilité, puis de l'audit externe. Mais ces notions orientent votre planification :

| Vous auditez… | Vous pensez à… |
|---|---|
| les immobilisations | existence, charge ou investissement, durée d'amortissement |
| les stocks | comptage, évaluation, produits invendables |
| les créances | balance âgée, provisions, séparation des tâches |
| les fournisseurs | dettes oubliées en fin d'année, paiements en double |
| le chiffre d'affaires | ventes enregistrées trop tôt ou fictives |

Et ces questions-là ont un nom en anglais, les **assertions** : existence, exhaustivité (*completeness*), évaluation, droits, bonne période (*cutoff*), présentation. Pour les dettes, on craint surtout qu'il en **manque** ; pour les actifs, qu'il y en ait **trop**.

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
- **Bénéfice n'est pas trésorerie** : on enregistre à la réalisation, pas au paiement.
- **Fonds de roulement** = actif à court terme − dettes à court terme.
- Traiter une charge en investissement **gonfle** le bénéfice. Un stock final surévalué aussi.
- Prix qui montent : **PEPS** donne le bénéfice le plus élevé.
- Action = propriété ; obligation = prêt. **VAN positive** = le projet crée de la valeur. Seuil = fixes ÷ marge unitaire.
- Actifs : on craint l'excès. Dettes : on craint l'oubli.
:::
