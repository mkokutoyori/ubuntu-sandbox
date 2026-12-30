## Assembler des options : stratégies et exotiques

Avec des *calls* et des *puts*, on fabrique à peu près toutes les formes de gain imaginables. C'est du Lego, mais facturé.

### Une option et une action

Une action vaut 100. Deux femmes en possèdent une.

**Anne a peur.** Elle paie 4 pour un *put* à 95. Si l'action tombe à 60, elle la vend quand même 95. Elle ne perdra jamais plus de 5 + 4 = 9, et garde toute la hausse.

**Claire s'ennuie.** Elle pense que l'action ne bougera pas. Elle **vend** un *call* à 110 et encaisse 3. Si l'action reste à 100, elle a gagné 3. Si elle monte à 140, elle doit la céder à 110 : elle gagne 13, et regarde passer le reste. Si elle tombe à 60, ses 3 euros la consolent mal.

L'opération d'Anne est un *protective put*, celle de Claire un *covered call* :

| Stratégie | Recette | Pourquoi ? |
|-----------|---------|------------|
| ***covered call*** | action + **vente** d'un *call* | encaisser une prime, en renonçant à la hausse |
| ***protective put*** | action + **achat** d'un *put* | une assurance contre la baisse |

La parité nous dit à quoi elles ressemblent : le *covered call* a le profil d'un *put* **vendu**, et le *protective put* celui d'un *call* **acheté**.

### Les écarts (*spreads*)

**Écart haussier** (*bull spread*) : acheter un *call* K~1~, vendre un *call* K~2~ plus élevé. On parie sur une hausse **modérée**, à prix réduit.

*Call* 100 à 7, *call* 110 à 3. Coût : 4. Gain maximal : (110 − 100) − 4 = **6**. Perte maximale : 4. Seuil de rentabilité : 100 + 4 = **104**.

**Écart baissier** (*bear spread*) : l'image inverse. On achète un *put* K~2~, on vend un *put* K~1~ plus bas. On parie sur une baisse modérée.

**Papillon** (*butterfly*) : acheter K~1~ et K~3~, vendre **deux** K~2~ au milieu. On parie que **rien** ne bougera. Un exemple complet vous attend plus loin.

**Écart calendaire** (*calendar spread*) : on vend une option à un mois, on achète la même à trois mois. Si le prix reste calme pendant un mois, la première expire sans valeur, et la seconde vaut encore quelque chose.

**Boîte** (*box spread*) : un écart haussier de *calls* et un écart baissier de *puts*, avec les mêmes prix d'exercice. Le gain est **toujours** K~2~ − K~1~, quoi qu'il arrive. Son prix doit donc être (K~2~ − K~1~)e^−rT^. C'est un prêt déguisé, et un test d'arbitrage.

### Les combinaisons : parier sur le mouvement

<figure><img src="figures/straddle-papillon.svg" alt="Straddle et papillon"/><figcaption>Le straddle aime la tempête, le papillon aime le calme</figcaption></figure>

- ***Straddle*** : un *call* **et** un *put*, au même prix d'exercice. On gagne si le prix bouge **beaucoup**, dans n'importe quel sens.
- ***Strangle*** : pareil, mais avec un *put* K~1~ et un *call* K~2~ plus haut. Moins cher, et il faut un mouvement plus grand.
- ***Strip*** : un *call* et **deux** *puts* (la baisse me paraît plus probable). ***Strap*** : **deux** *calls* et un *put* (la hausse).

Straddle à 50, *call* à 3,20 et *put* à 2,60 : on perd si le prix final reste entre 50 − 5,80 et 50 + 5,80, soit entre **44,2** et **55,8**.

::: warning
Avant une annonce importante, Lucas achète un straddle : « ça bougera forcément ». Tout le marché le sait aussi. La volatilité est déjà dans la **prime**, et il faut que ça bouge **plus que prévu**.
:::

### Les options exotiques

Les options simples s'appellent *vanilla*. Comme la glace. Les autres sont **exotiques** : un client voulait autre chose, une banque l'a fabriqué.

Trois demandes de clients, pour se faire une idée.

- Verrières achète du cuivre chaque semaine. Le prix d'un jour précis ne l'intéresse pas : c'est la **moyenne** de l'année qui compte. On lui vend une option **asiatique**. Comme une moyenne bouge moins qu'un prix, elle coûte moins cher.
- Un importateur veut un *call* moins cher. « D'accord, dit la banque, mais si le prix touche 80, même un instant, votre option disparaît. » C'est une option **à barrière**. Elle est moins chère, car elle peut mourir en route.
- Un investisseur est furieux : il vend toujours trop tôt. On lui vend le droit de recevoir le **meilleur** prix de l'année, choisi après coup. C'est un ***lookback***. La version la plus courante du *call* rapporte le prix final moins le prix le plus **bas** de la période : comme si l'on avait acheté au meilleur moment. Un tel cadeau coûte très cher.

| Option | Particularité | Effet sur le prix |
|--------|---------------|-------------------|
| **bermudienne** (*Bermudan*) | exercice à **certaines** dates | entre l'européenne et l'américaine |
| **à départ différé** (*forward start*) | commence plus tard ; souvent pour les salariés | |
| **à barrière** (*barrier*) | naît (*knock-in*) ou meurt (*knock-out*) si un prix est atteint | **moins chère** qu'une *vanilla* |
| **binaire** (*binary, digital*) | paie un montant fixe, ou rien | |
| ***lookback*** | regarde le meilleur prix de la période | **très chère** |
| **asiatique** (*Asian*) | utilise le prix **moyen** | **moins chère** : la moyenne est moins volatile |
| **composée** (*compound*) | une option sur une option | |
| **au choix** (*chooser*) | on décide plus tard si c'est un *call* ou un *put* | |
| **d'échange** (*exchange*) | échanger un actif contre un autre | |
| **sur panier** (*basket*) | plusieurs actifs | dépend des corrélations |
| à prime nulle (*zero-cost*) | deux options qui se paient l'une l'autre | |

Pour les barrières, une égalité utile : *knock-in* + *knock-out* = *vanilla* (mêmes caractéristiques). L'une des deux est forcément vivante. Attention aussi à la **surveillance** : une barrière *knock-out* observée plus souvent vaut **moins** cher, car elle a plus d'occasions de mourir.

Une binaire qui paie 100 si S finit au-dessus de K vaut 100 e^−rT^ N(d~2~). Avec d~2~ = 0,20 et un taux de 3 % sur un an : **56,21**. Nous verrons d'où vient ce N(d~2~) au chapitre 39.

Les **swaps de volatilité et de variance** permettent de parier directement sur l'agitation du marché. On échange la volatilité **réalisée** contre une volatilité fixée d'avance.

::: question
Comment couvrir une option exotique ?
:::

Parfois plus facilement qu'une option simple : l'asiatique devient de plus en plus certaine à mesure que la moyenne se construit. Parfois très mal : près de sa barrière, une option peut perdre toute sa valeur en une seconde. On utilise alors une **réplication statique** (*static options replication*) : un panier d'options *vanilla*, choisi pour avoir la même valeur sur une certaine frontière, que l'on n'a pas besoin d'ajuster sans cesse.

### Le papillon, déplié

Achetez un *call* 90 à 12,50, vendez **deux** *calls* 100 à 6,00, achetez un *call* 110 à 2,20. Coût : 12,50 − 12,00 + 2,20 = **2,70**.

| Prix final | 85 | 90 | 95 | 100 | 105 | 110 | 115 |
|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| Gain brut | 0 | 0 | 5 | 10 | 5 | 0 | 0 |
| Gain net | −2,7 | −2,7 | 2,3 | **7,3** | 2,3 | −2,7 | −2,7 |

Le gain est maximal au centre : 110 − 100 − 2,70. Les seuils sont à 90 + 2,70 et 110 − 2,70. Et le gain brut n'est **jamais** négatif : un papillon doit donc toujours coûter quelque chose. S'il est gratuit, courez.

### Le tunnel

Bastien possède des actions, craint la baisse, mais trouve les *puts* chers. Il finance l'achat d'un *put* 90 en vendant un *call* 115. C'est le **tunnel** (*collar*). Son portefeuille vaudra toujours entre 90 et 115. S'il choisit les deux prix d'exercice pour que les primes se compensent, l'opération ne coûte rien (*zero-cost collar*). Rien, sauf la hausse au-delà de 115. On ne paie jamais avec rien.

### Le placement « garanti »

Une brochure promet : « capital garanti dans 3 ans, et une part de la hausse de l'indice ». C'est une **note à capital protégé** (*principal protected note*, PPN), et elle se fabrique en deux gestes, pour 1 000 euros et un taux de 4 % :

1. acheter une obligation zéro-coupon qui paiera 1 000 dans 3 ans : 1 000 e^−0,12^ = **886,92** ;
2. avec les 113,08 qui restent, acheter des *calls* sur l'indice.

Si un *call* complet sur 1 000 euros d'indice coûte 160, on ne peut s'en offrir que 71 % : ce sera votre **participation** à la hausse, avant la marge de la banque. Quand les taux sont proches de zéro, l'étape 1 mange tout, et la magie disparaît. Et si l'indice ne monte pas, vous retrouvez 1 000 euros dans trois ans. Ce n'est pas une perte, dit la brochure. Relisez le chapitre 2.

### L'option à deux prix, et la prime qui disparaît

Une option à **écart** (*gap option*) a deux prix : l'un **déclenche**, l'autre sert au **calcul**. Un *call* se déclenche au-dessus de 55 et paie S − 50 :

- S finit à 54 : **rien** ;
- S finit à 56 : 56 − 50 = **6**.

Entre les deux, le gain saute d'un coup. Si le déclencheur est **sous** le prix de calcul, le gain peut même être **négatif** : le porteur doit payer.

Les commerciaux aiment aussi vendre un produit « gratuit ». N'importe quel dérivé peut devenir **à prime nulle** (*zero-cost*) : il suffit de payer la prime à la fin, avec les intérêts. Une prime de 5 aujourd'hui, à 4 % sur un an, devient 5 e^0,04^ = **5,20** à l'échéance. Le coût n'a pas disparu : il a changé de date.

### À l'examen

::: exam-question
**Question 1.** Un investisseur achète un *call* de prix d'exercice 60 à 5,50 et vend un *call* de prix d'exercice 70 à 2,00, de même échéance. À l'échéance, l'action vaut 66. Quel est son résultat net ?

**A.** 0,50\
**B.** 6,50\
**C.** 6,00\
**D.** 2,50
:::

::: exam-question
**Question 2.** Toutes choses égales par ailleurs, quelle option européenne est la moins chère ?

**A.** Un *call* asiatique sur le prix moyen.\
**B.** Un *call lookback* sur le prix maximal.\
**C.** Un *call* américain.\
**D.** Un *call* ordinaire.
:::

::: exam-question
**Question 3.** Une banque veut vendre une note à capital protégé de 5 ans. Quelle situation rend le produit le plus facile à construire ?

**A.** Des taux faibles et une volatilité forte.\
**B.** Des taux faibles et une volatilité faible.\
**C.** Des taux élevés et une volatilité faible.\
**D.** Des taux élevés et une volatilité forte.
:::

::: exam-question
**Question 4.** Un investisseur achète un *put* 45 à 2,80 et un *call* 55 à 2,20, de même échéance. Entre quels prix perd-il de l'argent ?

**A.** Entre 45 et 55\
**B.** Entre 40 et 60\
**C.** Entre 50 et 60\
**D.** Entre 42 et 57
:::

::: exam-question
**Question 5.** Un *call* à écart se déclenche quand S dépasse 105, et paie alors S − 100. À l'échéance, S vaut 104. Que reçoit son porteur ?

**A.** 0\
**B.** −1\
**C.** 4\
**D.** 5
:::

::: exam-answer
**Question 1, réponse D** *(M14)*. Le premier *call* rapporte 6, le second n'est pas exercé, et la stratégie a coûté 3,50.

**A** : Ce calcul oublie la prime reçue sur le *call* vendu.\
**B** : C'est le gain maximal, atteint à partir de 70.\
**C** : Ce calcul oublie le coût net des deux options.
:::

::: exam-answer
**Question 2, réponse A** *(M15)*. Une moyenne est moins volatile que le prix final, donc l'option vaut moins.

**B** : Il paie au moins autant que le *call* ordinaire dans tous les cas.\
**C** : Il donne plus de droits que l'européen.\
**D** : La volatilité du prix final est plus forte que celle de la moyenne.
:::

::: exam-answer
**Question 3, réponse C** *(M14)*. Le zéro-coupon coûte peu, et les options aussi.

**A** : C'est la pire combinaison : peu d'argent pour des options chères.\
**B** : Le zéro-coupon absorberait presque toute la mise.\
**D** : Les options achetées avec le reste seraient chères.
:::

::: exam-answer
**Question 4, réponse B** *(M14)*. Les deux options (un *strangle*) coûtent 5 en tout. Il faut donc finir sous 45 − 5 ou au-dessus de 55 + 5 pour rentrer dans ses frais.

**A** : Dans cet intervalle, il perd tout ; il perd encore un peu au-delà.\
**C** : La baisse aussi lui rapporte, grâce au *put*.\
**D** : Il faut récupérer les deux primes, quel que soit le côté.
:::

::: exam-answer
**Question 5, réponse A** *(M15)*. Le déclencheur de 105 n'est pas atteint.

**B** : On a soustrait le déclencheur, sans condition.\
**C** : C'est le gain d'une option simple de prix d'exercice 100.\
**D** : C'est la distance entre les deux prix, pas un paiement.
:::

::: summary
- *Covered call* ≈ *put* vendu. *Protective put* ≈ *call* acheté.
- **Bull spread** : gain et perte limités. **Papillon** : le calme. **Straddle**, **strangle** : la tempête.
- **Boîte** : vaut (K~2~ − K~1~)e^−rT^.
- Barrière et asiatique : **moins** chères. *Lookback* : **très** chère.
- *Knock-in* + *knock-out* = *vanilla*.
- ***Collar*** : *put* acheté, *call* vendu. **PPN** : zéro-coupon + *calls* ; impossible quand les taux sont trop bas.
:::
