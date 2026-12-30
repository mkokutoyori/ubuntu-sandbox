# Partie 7 : Les obligations {.part}

::: part-intro
Salomé sourit : c'est son étage. Le marché des obligations est plus vaste que celui des actions, et presque personne n'en parle au dîner. Une obligation est pourtant l'objet le plus **calculable** de la finance : on connaît les flux, on connaît les dates. Vous allez adorer. Trois idées suffisent : le prix est une valeur actuelle, la durée mesure la sensibilité, et l'emprunteur peut ne pas payer.
:::

## Prêter son argent

Merisier a besoin de 50 millions pour cinq ans. Aucune banque ne veut prêter autant seule. L'entreprise découpe donc l'emprunt en 50 000 morceaux de 1 000 euros, et les vend. Chaque morceau est une **obligation** (*bond*).

### La fiche d'identité

| Élément | Anglais | Merisier 2031 |
|---------|---------|---------------|
| **Émetteur** | *issuer* | Ateliers Merisier |
| **Échéance** | *maturity* | 5 ans |
| **Nominal** | *par value*, *principal* | 1 000 € |
| **Coupon** | *coupon rate*, *frequency* | 6 %, une fois par an |
| **Rang** | *seniority* | prioritaire, non garantie |
| **Clauses** | *contingency provisions* | remboursable après 3 ans |

- La durée restante s'appelle le **ténor** (*tenor*). Moins d'un an : **marché monétaire** (*money market*). Plus : **marché obligataire** (*capital market*). Sans fin : obligation **perpétuelle**.
- Un coupon de 6 % semestriel, c'est **30 euros deux fois par an**. La convention américaine et britannique ; beaucoup d'obligations européennes paient une fois par an.
- Le coupon peut être **fixe**, **variable** (*floating*), ou nul (**zéro-coupon**).

Le **rendement** (*yield*) n'est pas le coupon. Le coupon est écrit dans le contrat et ne bouge plus. Le rendement se calcule à partir du **prix** du jour, et bouge sans cesse.

La courbe qui relie échéances et rendements d'un même emprunteur s'appelle la **courbe des taux** (*yield curve*). Normalement, elle monte.

### Le contrat

Le **contrat d'émission** (*bond indenture*) est la loi entre les parties. Un **fiduciaire** (*trustee*) veille à son application au nom des milliers de prêteurs. Il précise :

- l'**entité** qui doit payer : la société mère, ou une filiale ? Nuance capitale ;
- la **source** du remboursement : pour un État, l'impôt ; pour une entreprise, ses flux ; pour une titrisation, des crédits ;
- la **garantie** (*collateral*) : des actifs que l'on peut saisir. Une obligation **garantie** (*secured*) est plus sûre qu'une **non garantie** (*unsecured*) ;
- les **rehaussements** (*credit enhancements*) ;
- les **clauses** (*covenants*).

### Faire, ne pas faire

**Clauses affirmatives** (*affirmative covenants*) : ce que l'on **promet de faire**. Payer à l'heure, publier ses comptes, assurer l'usine, respecter la loi. Souvent administratives, peu coûteuses. Deux méritent un nom :

- ***cross-default*** : un défaut sur **une** dette met en défaut **toutes** les autres ;
- ***pari passu*** : cette dette sera traitée à égalité avec les autres du même rang.

**Clauses négatives** (*negative covenants*) : ce que l'on **s'interdit**. Trop de dettes nouvelles, trop de dividendes, vendre les actifs, donner des garanties à d'autres (*negative pledge*). Elles coûtent davantage à l'emprunteur, et protègent mieux le prêteur.

Elles prennent deux formes : de **maintien** (*maintenance* : dette ÷ EBITDA toujours inférieure à 4, testé chaque trimestre) ou d'**exercice** (*incurrence* : interdit seulement au moment d'une action, par exemple emprunter encore).

Voyons la première à l'œuvre. Merisier a 80 de dettes et un EBITDA de 35 : son ratio est de 2,3. La limite est de 4. Tant que l'EBITDA reste au-dessus de 80 ÷ 4 = **20**, tout va bien. Il peut donc chuter de 43 % avant l'alarme. S'il tombe à 18, le ratio passe à 4,4 : l'entreprise paie toujours ses coupons, à l'heure, et pourtant elle a rompu son contrat. Le prêteur peut alors exiger une renégociation : un taux plus haut, une garantie, une vente d'actifs. Voilà l'utilité de la clause. Elle fait sonner l'alerte **avant** l'incendie, quand il reste quelque chose à sauver.

Avec une clause d'exercice, le même EBITDA de 18 ne déclencherait rien. L'entreprise n'aurait simplement plus le droit d'emprunter davantage. La première surveille un état en continu, la seconde contrôle une opération au moment où on la lance.

::: question
Pourquoi le prêteur ne met-il pas cinquante interdictions ?
:::

Trop serrées, elles empêchent l'entreprise de travailler, et finissent par provoquer le défaut qu'elles voulaient éviter. Un bon contrat ressemble à une bonne politique de droits : le minimum nécessaire.

### À l'examen

::: exam-question
**Question 1.** Laquelle est une clause **négative** ?

**A.** Payer les intérêts à la date prévue\
**B.** Publier des comptes audités chaque année\
**C.** Ne pas verser de dividende si la dette dépasse un seuil
:::

::: exam-question
**Question 2.** Une obligation de 1 000 euros porte un coupon de 7 %, payé deux fois par an. Combien reçoit le porteur à chaque paiement ?

**A.** 70 euros\
**B.** 35 euros\
**C.** 140 euros
:::

::: exam-question
**Question 3.** Une entreprise manque un paiement sur un prêt bancaire. Ses obligations, payées à l'heure, sont pourtant déclarées en défaut. Quelle clause l'explique ?

**A.** La clause de défaut croisé (*cross-default*)\
**B.** La clause de *negative pledge*\
**C.** La clause *pari passu*
:::

::: exam-answer
**Question 1, réponse C** *(O1)*. C'est une interdiction faite à l'emprunteur.

**A** : C'est une promesse d'agir, donc une clause affirmative.\
**B** : C'est une obligation de faire.
:::

::: exam-answer
**Question 2, réponse B** *(O1)*. 1 000 × 7 % ÷ 2.

**A** : C'est le total d'une année.\
**C** : On a multiplié par deux au lieu de diviser.
:::

::: exam-answer
**Question 3, réponse A** *(O1)*. Un défaut sur une dette entraîne celui des autres.

**B** : Elle interdit de donner des garanties à d'autres prêteurs.\
**C** : Elle garantit seulement un traitement égal entre dettes de même rang.
:::

::: summary
- Émetteur, échéance, nominal, coupon, rang, clauses.
- Coupon : dans le contrat. **Rendement** : dans le marché.
- Moins d'un an : monétaire. Perpétuelle : sans échéance.
- **Affirmative** : faire. **Négative** : s'interdire ; elle protège mieux.
- *Cross-default*, *pari passu*, *negative pledge*.
:::
