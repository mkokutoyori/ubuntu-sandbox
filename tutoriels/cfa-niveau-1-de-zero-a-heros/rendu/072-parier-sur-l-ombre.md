# Partie 8 : Les dérivés {.part}

::: part-intro
Jusqu'ici, nous avons acheté des choses : une part d'entreprise, la promesse d'un emprunteur. Cette partie étudie des contrats où l'on n'achète rien tout de suite. On se met d'accord aujourd'hui sur ce qui se passera plus tard, selon le prix d'une action, d'un métal ou d'un taux d'intérêt. Ces contrats ont mauvaise réputation, mais les agriculteurs s'en servent depuis des siècles pour vivre plus tranquillement. Une seule idée suffit pour leur donner un prix, et vous la connaissez depuis le chapitre 7 : l'absence d'arbitrage. Cette matière représente 5 à 8 % de l'examen.
:::

## Qu'est-ce qu'un dérivé ?

Merisier fabrique ses cadres en aluminium. En janvier, la tonne coûte 2 400 euros. L'entreprise en aura besoin de 100 en juin. D'ici là, le prix peut monter à 3 000 ou descendre à 1 900. Or le catalogue des vélos est déjà imprimé, avec ses prix. Une hausse mangerait toute la marge.

Le directeur des achats appelle un négociant et lui propose un accord : « en juin, je vous achèterai 100 tonnes à 2 400 euros, quel que soit le prix du jour ». Le négociant accepte. Personne n'a payé, rien n'a été livré. Et pourtant, un contrat existe désormais, et il aura de la valeur dès que le prix de l'aluminium bougera.

Ce contrat est un **dérivé** : sa valeur découle, « dérive », du prix d'autre chose. Cette autre chose, ici l'aluminium, s'appelle le **sous-jacent** (*underlying*). Ce peut être aussi une action, un indice, une monnaie, un taux d'intérêt ou le risque de défaut d'une entreprise.

### S'engager : le contrat à terme

L'accord de Merisier est un **contrat à terme de gré à gré** (*forward*). Les deux parties sont **obligées** de le respecter.

En juin, le jour de l'**échéance** (*expiration*), l'aluminium vaut 2 550 euros. Merisier l'achète 2 400, comme prévu. Elle gagne donc 150 euros par tonne par rapport au marché, soit 15 000 euros. Le négociant perd exactement la même somme. S'il avait valu 2 300, c'est elle qui aurait perdu 100 euros par tonne.

Écrivons-le. S~T~ est le prix du sous-jacent à l'échéance T, et F~0~ le prix fixé au départ.

$$ \text{gain de l'acheteur} = S_T - F_0 \qquad\qquad \text{gain du vendeur} = F_0 - S_T $$

L'acheteur est dit en **position longue** (*long*) : il gagne si le prix monte. Le vendeur est en **position courte** (*short*) : il gagne si le prix baisse.

À la fin, on peut livrer réellement le métal (*physical delivery*), ou simplement verser la différence en argent (*cash settlement*). Pour un contrat sur un indice boursier, on n'a guère le choix.

Trois contrats obligent ainsi les deux parties. On les appelle des **engagements fermes** (*forward commitments*).

- Le *forward* : un contrat privé, rédigé sur mesure.
- Le *future* : la même idée, mais avec des contrats tous identiques, échangés en Bourse, et dont les gains et les pertes sont réglés chaque soir. Le chapitre 74 les compare.
- Le *swap* : une série d'échanges à dates régulières. Par exemple, l'un paie un taux d'intérêt fixe et l'autre un taux variable, sur un même montant, tous les trimestres pendant cinq ans. Ce montant qui sert de base au calcul s'appelle le **notionnel** (*notional*) ; il n'est pas forcément versé. C'est le sujet du chapitre 75.

Au moment de la signature, personne ne paie rien : chacun accepte un risque équivalent.

### Choisir : l'option

Le directeur financier pose une question gênante : « et si l'aluminium s'effondre ? Nous serons obligés de le payer 2 400 alors que nos concurrents le paieront 1 900 ». Il aimerait le droit d'acheter à 2 400, sans l'obligation.

C'est possible, mais il faut payer. Nous avons rencontré ce contrat au chapitre 7 : c'est une **option**. Le prix payé pour l'obtenir s'appelle la **prime** (*premium*). Le prix auquel on pourra acheter s'appelle le **prix d'exercice** (*exercise price*, ou *strike*), noté X.

Il y a deux sortes d'options.

- Le droit d'**acheter** est un ***call***.
- Le droit de **vendre** est un ***put***.

Si l'on ne peut s'en servir que le dernier jour, l'option est dite **européenne**. Si l'on peut s'en servir à tout moment, elle est dite **américaine**. Cela n'a rien à voir avec l'endroit où elle s'échange.

Le vendeur de l'option, lui, n'a aucun choix : il a reçu la prime, et il doit s'exécuter si l'acheteur le demande.

Une option est un **droit conditionnel** (*contingent claim*) : elle ne sert que si une condition est remplie. Un autre contrat appartient à cette famille. Une banque a prêté 10 millions à un fabricant de freins et craint qu'il ne rembourse pas. Elle signe avec un assureur : elle lui verse 1,5 % par an, soit 150 000 euros. Si le fabricant fait défaut et que l'on ne récupère que 40 %, l'assureur lui verse les 6 millions perdus. Ce contrat est un ***credit default swap*** (CDS). Malgré son nom, il fonctionne comme une assurance.

### Ce que rapporte une option

Prenons une action, et des options de prix d'exercice X = 25. Le *call* coûte 1,50 euro, le *put* 2 euros. Que se passe-t-il à l'échéance ?

**L'action vaut 30.** Le *call* permet d'acheter 25 ce qui vaut 30 : il vaut 5. On retire la prime : profit de 5 − 1,50 = **3,50**. Le *put* permettrait de vendre 25 ce qui vaut 30 : on ne s'en sert pas. On a perdu la prime, 2.

**L'action vaut 20.** Le *call* ne sert à rien : perte de 1,50. Le *put* permet de vendre 25 ce qui vaut 20 : il vaut 5, et le profit est de 5 − 2 = **3**.

En formule, une option vaut à l'échéance :

$$ \text{call} : \max(0,\; S_T - X) \qquad\qquad \text{put} : \max(0,\; X - S_T) $$

« max(0, …) » signifie : on prend le résultat s'il est positif, zéro sinon. C'est la traduction mathématique de « je ne m'en sers que si cela m'arrange ».

| Profit à l'échéance | Action à 20 | à 25 | à 30 |
|---|:---:|:---:|:---:|
| Acheteur du *call* (prime de 1,50) | −1,50 | −1,50 | +3,50 |
| Vendeur du *call* | +1,50 | +1,50 | −3,50 |
| Acheteur du *put* (prime de 2) | +3,00 | −2,00 | −2,00 |
| Vendeur du *put* | −3,00 | +2,00 | +2,00 |

<figure><img src="figures/profits-options.svg" alt="Profit à l'échéance d'un acheteur de call et d'un acheteur de put"/><figcaption>L'acheteur ne perd jamais plus que sa prime ; le vendeur a le dessin inverse</figcaption></figure>

À partir de quel cours l'acheteur du *call* gagne-t-il de l'argent ? Il doit récupérer sa prime : 25 + 1,50 = 26,50. C'est son **point mort**. Pour le *put* : 25 − 2 = 23.

::: warning
Ne confondez pas la **valeur** à l'échéance (*payoff*), qui ignore la prime, et le **profit**, qui la retire. L'examen propose souvent les deux parmi les réponses.
:::

Regardez le vendeur du *call*. Si l'action monte à 100, il perd 73,50 euros. À 500, bien plus. S'il ne possède pas l'action, sa perte n'a **aucune limite**. L'acheteur, lui, ne risque que sa prime.

### Où signer ces contrats ?

On peut les négocier directement, **de gré à gré** (*over-the-counter*, OTC). L'avantage est la souplesse : Merisier obtient exactement 100 tonnes, exactement en juin. L'inconvénient : que se passe-t-il si le négociant fait faillite en mai ? C'est le **risque de contrepartie**.

On peut aussi passer par une **Bourse** (*exchange-traded*). Les contrats sont tous semblables, donc faciles à revendre. Et une **chambre de compensation** (*clearinghouse*, ou *central counterparty*, « contrepartie centrale ») se place entre l'acheteur et le vendeur. Chacun traite avec elle, et non avec l'autre. Pour se protéger, elle exige un dépôt de garantie.

Depuis la crise de 2008, beaucoup de *swaps* négociés de gré à gré doivent eux aussi passer par une telle institution : c'est la **compensation centrale** (*central clearing*). Le risque de voir son voisin disparaître diminue beaucoup. Mais tout repose désormais sur un seul acteur. Un informaticien parlerait de point unique de défaillance.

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
**Question 1, réponse B** *(D1)*. Il peut vendre 60 ce qui vaut 52, soit un gain de 8, dont il retire la prime de 4.

**A** : Ce serait le résultat si l'action valait plus de 60.\
**C** : C'est la valeur de l'option, sans retirer la prime.
:::

::: exam-answer
**Question 2, réponse A** *(D1)*. Il devra livrer une action qu'il n'a pas, au prix du marché. Or le cours peut monter sans limite.

**B** : La perte est grande mais bornée : l'action ne peut pas descendre sous zéro.\
**C** : La perte se limite à la prime.
:::

::: exam-answer
**Question 3, réponse C** *(D1)*. Le paiement n'a lieu que si un défaut survient.

**A** : C'est une série d'engagements fermes.\
**B** : Les deux parties sont engagées.
:::

Merisier s'est servie d'un dérivé pour dormir tranquille. D'autres s'en servent pour prendre des risques. Voyons ces usages, puis comment on fixe le prix d'un contrat à terme.

::: summary
- Dérivé : contrat dont la valeur dépend d'un **sous-jacent**.
- **Engagement ferme** (*forward*, *future*, *swap*) : les deux parties sont obligées, rien à payer au départ.
- **Droit conditionnel** (option, CDS) : l'acheteur choisit et paie une prime.
- *Call* : droit d'acheter, max(0, S~T~ − X). *Put* : droit de vendre, max(0, X − S~T~). Profit = valeur − prime.
- Points morts : X + prime (*call*), X − prime (*put*).
- Gré à gré : sur mesure, risque de contrepartie. Bourse : standard, chambre de compensation, garantie.
:::
