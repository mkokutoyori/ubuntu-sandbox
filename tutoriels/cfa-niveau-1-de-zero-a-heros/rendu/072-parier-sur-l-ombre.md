# Partie 8 : Les dérivés {.part}

::: part-intro
Un dérivé est un contrat dont la valeur dépend d'autre chose : une action, un taux, une tonne de blé, la météo. On peut acheter l'ombre sans acheter l'arbre. Les journaux en font des monstres. Les agriculteurs s'en servent depuis des siècles pour dormir. Vous découvrirez qu'une seule idée, l'absence d'arbitrage, suffit pour leur donner un prix.
:::

## Parier sur l'ombre

Merisier achète de l'aluminium. Son prix fait des bonds. Le directeur des achats voudrait fixer **aujourd'hui** le prix de la livraison de juin. Un négociant accepte. Aucune tonne n'a bougé, aucun euro non plus. Pourtant, un contrat est né, et demain il vaudra peut-être une fortune.

### Le vocabulaire

- **Sous-jacent** (*underlying*) : l'aluminium, une action, un taux, un indice, une monnaie, un crédit ;
- **échéance** (*expiration*), **taille** du contrat ;
- **position longue** (*long*) : celui qui achète. **Courte** (*short*) : celui qui vend ;
- **notionnel** (*notional*) : le montant de référence, qui ne s'échange pas toujours ;
- **règlement** : par **livraison** (*physical delivery*) ou en **argent** (*cash settlement*) ;
- **levier** : un gros montant contrôlé avec peu d'argent.

### Deux familles

| | **Engagement ferme** (*forward commitment*) | **Droit conditionnel** (*contingent claim*) |
|---|---|---|
| Exemples | *forward*, *future*, *swap* | option, dérivé de crédit |
| On est… | **obligé** | libre, si l'on a **acheté** le droit |
| Au départ, on paie | rien (hors garantie) | une **prime** |
| Gain et perte | symétriques | asymétriques |

**Le *forward*** : un contrat privé, sur mesure. Acheter 100 tonnes en juin à 2 400 euros. Au terme :

$$ \text{gain de l'acheteur} = S_T - F_0 \qquad \text{gain du vendeur} = F_0 - S_T $$

Si l'aluminium vaut 2 550 : l'acheteur gagne 150 par tonne, soit 15 000 euros. Le vendeur perd autant. Un jeu à somme nulle.

**Le *future*** : la même idée, **standardisée**, en bourse, avec un règlement **chaque soir**.

**Le *swap*** : une série d'échanges. Le plus courant : je te paie un taux fixe, tu me paies un taux variable, chaque trimestre, pendant cinq ans.

**L'option** : le droit d'acheter ou de vendre.

**Le CDS** (*credit default swap*) : une assurance contre le défaut d'un emprunteur. L'acheteur paie une prime régulière. En cas de défaut, il reçoit la perte. Ici, « acheter la protection », c'est être **court** sur le crédit.

### Les options, une par une

Un ***call*** est le droit d'**acheter** au **prix d'exercice** (*strike*, X). Un ***put***, celui de **vendre**. **Européenne** : seulement à l'échéance. **Américaine** : à tout moment. (Rien à voir avec la géographie.)

À l'échéance, avec X = 25 et une prime de 1,50 pour le call, 2 pour le put :

| | Valeur à l'échéance | Action à 20 | à 25 | à 30 |
|---|---|:---:|:---:|:---:|
| **Achat de call** | max(0, S − X) − prime | −1,50 | −1,50 | **+3,50** |
| **Vente de call** | l'opposé | +1,50 | +1,50 | −3,50 |
| **Achat de put** | max(0, X − S) − prime | **+3,00** | −2,00 | −2,00 |
| **Vente de put** | l'opposé | −3,00 | +2,00 | +2,00 |

<figure><img src="figures/profits-options.svg" alt="Profit à l'échéance d'un acheteur de call et d'un acheteur de put"/><figcaption>L'acheteur ne perd jamais plus que sa prime. Le vendeur a le dessin renversé</figcaption></figure>

**Points morts** : call : X + prime = 26,50. Put : X − prime = 23.

::: warning
**Valeur** (*payoff*) et **profit** ne sont pas la même chose. La valeur ignore la prime ; le profit la retranche. L'examen aime mettre les deux dans les réponses. Et le vendeur d'un *call* **nu** peut perdre une somme **illimitée**.
:::

### Où s'échangent-ils ?

| | **Gré à gré** (*over-the-counter*, OTC) | **Bourse** (*exchange-traded*, ETD) |
|---|---|---|
| Contrats | sur mesure | standardisés |
| Risque de contrepartie | réel | porté par la **chambre de compensation** |
| Transparence | faible | forte |
| Marge | négociée | obligatoire |
| Liquidité | variable | bonne |

La **chambre de compensation** (*clearinghouse*) se place entre les deux : acheteur de tous les vendeurs, vendeur à tous les acheteurs. Personne ne craint plus son voisin.

Depuis 2008, beaucoup de *swaps* standardisés doivent aussi être **compensés** par une **contrepartie centrale** (*central clearing*, CCP). Le réseau de promesses croisées devient une étoile. Vous voyez l'avantage. Vous voyez aussi le défaut : un **nœud central** dont dépend tout le système.

### À l'examen

::: exam-question
**Question 1.** Un investisseur achète un put de prix d'exercice 60 pour une prime de 4. À l'échéance, l'action vaut 52. Quel est son profit ?

**A.** −4\
**B.** 4\
**C.** 8
:::

::: exam-question
**Question 2.** Quelle position expose à une perte théoriquement illimitée ?

**A.** La vente d'un call sans posséder l'action\
**B.** La vente d'un put\
**C.** L'achat d'un put
:::

::: exam-question
**Question 3.** Lequel est un droit conditionnel (*contingent claim*) ?

**A.** Un *swap* de taux d'intérêt\
**B.** Un contrat à terme sur le blé\
**C.** Un *credit default swap*
:::

::: exam-answer
**Question 1, réponse B** *(D1)*. max(0, 60 − 52) − 4.

**A** : Ce serait le résultat si l'action valait plus de 60.\
**C** : C'est la valeur de l'option, sans retirer la prime.
:::

::: exam-answer
**Question 2, réponse A** *(D1)*. Le cours peut monter sans limite.

**B** : La perte est grande mais bornée : l'action ne peut pas descendre sous zéro.\
**C** : La perte se limite à la prime.
:::

::: exam-answer
**Question 3, réponse C** *(D1)*. Le paiement n'a lieu que si un défaut survient.

**A** : C'est une série d'engagements fermes.\
**B** : Les deux parties sont engagées.
:::

::: summary
- Dérivé : sa valeur vient d'un sous-jacent.
- **Engagements** : forward, future, swap. Symétriques, sans prime. **Droits** : options, dérivés de crédit. Prime.
- Call : max(0, S − X). Put : max(0, X − S). Profit = valeur − prime.
- Points morts : X + prime (call), X − prime (put).
- OTC : sur mesure, risque de contrepartie. Bourse : standard, chambre de compensation.
:::
