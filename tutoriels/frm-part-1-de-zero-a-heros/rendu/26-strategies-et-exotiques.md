## Assembler des options : stratégies et exotiques

Avec des *calls* et des *puts*, on fabrique à peu près toutes les formes de gain imaginables. C'est du Lego, mais facturé.

### Une option et une action

| Stratégie | Recette | Pourquoi ? |
|-----------|---------|------------|
| ***covered call*** | action + **vente** d'un *call* | encaisser une prime, en renonçant à la hausse |
| ***protective put*** | action + **achat** d'un *put* | une assurance contre la baisse |

La parité nous dit à quoi elles ressemblent : le *covered call* a le profil d'un *put* **vendu**, et le *protective put* celui d'un *call* **acheté**.

### Les écarts (*spreads*)

**Écart haussier** (*bull spread*) : acheter un *call* K~1~, vendre un *call* K~2~ plus élevé. On parie sur une hausse **modérée**, à prix réduit.

*Call* 100 à 7, *call* 110 à 3. Coût : 4. Gain maximal : (110 − 100) − 4 = **6**. Perte maximale : 4. Seuil de rentabilité : 100 + 4 = **104**.

**Écart baissier** (*bear spread*) : acheter un *put* K~2~, vendre un *put* K~1~ plus bas.

**Papillon** (*butterfly*) : acheter K~1~ et K~3~, vendre **deux** K~2~ au milieu. On parie que **rien** ne bougera.

**Écart calendaire** (*calendar spread*) : vendre une option courte, acheter la même, plus longue.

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

### À l'examen

::: exam-question
**Question 1.** Un investisseur achète un *call* de prix d'exercice 60 à 5,50 et vend un *call* de prix d'exercice 70 à 2,00, de même échéance. À l'échéance, l'action vaut 66. Quel est son résultat net ?

**A.** 2,50\
**B.** 6,00\
**C.** 6,50\
**D.** 0,50
:::

::: exam-question
**Question 2.** Toutes choses égales par ailleurs, quelle option européenne est la moins chère ?

**A.** Un *call lookback* sur le prix maximal.\
**B.** Un *call* américain.\
**C.** Un *call* ordinaire.\
**D.** Un *call* asiatique sur le prix moyen.
:::

::: exam-answer
**Question 1, réponse A** *(M14)*. Le premier *call* rapporte 6, le second n'est pas exercé, et la stratégie a coûté 3,50.

**B** : Ce calcul oublie le coût net des deux options.\
**C** : C'est le gain maximal, atteint à partir de 70.\
**D** : Ce calcul oublie la prime reçue sur le *call* vendu.
:::

::: exam-answer
**Question 2, réponse D** *(M15)*. Une moyenne est moins volatile que le prix final, donc l'option vaut moins.

**A** : Il paie au moins autant que le *call* ordinaire dans tous les cas.\
**B** : Il donne plus de droits que l'européen.\
**C** : La volatilité du prix final est plus forte que celle de la moyenne.
:::

::: summary
- *Covered call* ≈ *put* vendu. *Protective put* ≈ *call* acheté.
- **Bull spread** : gain et perte limités. **Papillon** : le calme. **Straddle**, **strangle** : la tempête.
- **Boîte** : vaut (K~2~ − K~1~)e^−rT^.
- Barrière et asiatique : **moins** chères. *Lookback* : **très** chère.
- *Knock-in* + *knock-out* = *vanilla*.
:::
