## Les grecques : piloter une option

Vous avez vendu un *call*, et encaissé la prime. Bravo. Et maintenant ? L'action bouge, le temps passe, la volatilité frémit. Les **grecques** (*the Greeks*) mesurent l'effet de chacun de ces mouvements. Ce sont les cadrans du tableau de bord.

| Lettre | Mesure l'effet… | Option **achetée** |
|--------|-----------------|--------------------|
| **delta** Δ | du prix de l'action | *call* : 0 à 1 ; *put* : −1 à 0 |
| **gamma** Γ | du prix de l'action **sur le delta** | positif |
| **thêta** Θ | du **temps** qui passe | en général **négatif** |
| ***vega*** 𝒱 | de la **volatilité** | positif |
| **rhô** ρ | du taux d'intérêt | *call* + ; *put* − |

(*Vega* n'est pas une lettre grecque. Les traders ne le savaient pas, et c'est resté.)

### Le delta

$$ \Delta_{call} = N(d_1) \qquad \Delta_{put} = N(d_1) - 1 $$

<figure><img src="figures/delta.svg" alt="Le delta d'un call selon le prix de l'action"/><figcaption>De 0 (sans espoir) à 1 (certitude d'exercice)</figcaption></figure>

Vous avez **vendu** 100 contrats de 100 *calls*, de delta 0,60. Votre delta : −100 × 100 × 0,60 = **−6 000**. Pour ne plus dépendre de l'action (*delta neutral*), vous **achetez** 6 000 actions.

Le lendemain, l'action monte et le delta passe à 0,65. Il faut 500 actions de plus. Le voilà, le travail quotidien : la **couverture dynamique** (*dynamic hedging*). Le vendeur achète quand ça monte, et vend quand ça baisse. Acheter cher, vendre bas : c'est ainsi qu'il paie, petit à petit, la prime qu'il a encaissée.

::: info
Une stratégie naïve serait le *stop-loss* : acheter les actions quand le prix dépasse K, les vendre quand il repasse dessous. Cela paraît gratuit. Mais on achète toujours un peu au-dessus et on vend un peu en dessous, et le prix aime traverser K vingt fois de suite.
:::

### Le gamma, l'ennemi du dormeur

Le **gamma** est la vitesse de changement du delta. Il est maximal **à la monnaie**, et explose près de l'échéance.

$$ \Delta P \approx \Delta\cdot\Delta S + \tfrac{1}{2}\,\Gamma\,(\Delta S)^2 $$

Vous avez reconnu la formule de la duration et de la convexité ? C'est la même. **Delta = duration, gamma = convexité.**

Avec un gamma **négatif** (options vendues), tout grand mouvement fait mal, dans **les deux** sens. Seule une autre **option** corrige le gamma : l'action elle-même a un delta de 1 et un gamma de **zéro**.

### Le thêta, le loyer du gamma

Une option achetée perd un peu de valeur chaque jour. En échange, son gamma positif profite des mouvements. Ces deux-là sont liés, pour un portefeuille **delta neutre**, par l'équation de Black-Scholes-Merton :

$$ \Theta + \tfrac{1}{2}\,\sigma^2 S^2\,\Gamma = r\,\Pi $$

Gamma grand et positif ⇒ thêta grand et négatif. On ne peut pas avoir l'argent du temps **et** l'argent des mouvements.

### Le vega

Il est maximal **à la monnaie**, et plus grand pour les échéances **lointaines**. Curiosité : gamma et vega sont tous deux positifs pour l'acheteur, mais le gamma aime le **court** terme et le vega le **long** terme.

### Tout neutraliser

Dans l'**ordre** : d'abord gamma et vega avec des options, puis delta avec l'action.

Un portefeuille delta neutre a un gamma de **−4 000** et un vega de **−7 000**. Deux options sont disponibles :

| | Delta | Gamma | Vega |
|---|:---:|:---:|:---:|
| Option 1 | 0,6 | 0,5 | 2,0 |
| Option 2 | 0,5 | 0,6 | 0,8 |

On cherche *x* et *y* : 0,5*x* + 0,6*y* = 4 000 et 2*x* + 0,8*y* = 7 000. Solution : *x* = **1 250**, *y* = **5 625**. Ces options apportent un delta de 0,6 × 1 250 + 0,5 × 5 625 = 3 563. On **vend** donc 3 563 actions. Terminé.

::: warning
L'examen propose toujours une réponse où l'on a corrigé le gamma, mais oublié de **refaire** le delta. Ne tombez pas dedans.
:::

### Le rhô, et l'assurance de portefeuille

Le **rhô** mesure l'effet des taux. Il compte surtout pour les options longues.

Enfin, un gérant peut fabriquer lui-même un *put* sur son portefeuille, sans l'acheter : il **vend** des actions quand le marché baisse, et en rachète quand il monte. C'est l'**assurance de portefeuille** (*portfolio insurance*). Un lundi d'octobre 1987, beaucoup de gérants ont eu la même idée au même moment. Ils ont tous vendu parce que ça baissait, et ça baissait parce qu'ils vendaient. Un quart de la bourse américaine, ou presque, est parti en une journée.

Encore une histoire de tout le monde qui court vers la même porte. Vous commencez à les reconnaître.

### À l'examen

::: exam-question
**Question 1.** Un trader a vendu 200 contrats de *puts* (100 options chacun), de delta −0,35. Comment rendre sa position insensible aux petits mouvements de l'action ?

**A.** Vendre 13 000 actions.\
**B.** Vendre 7 000 actions.\
**C.** Acheter 70 actions.\
**D.** Acheter 7 000 actions.
:::

::: exam-question
**Question 2.** Un portefeuille d'options est delta neutre et a un gamma fortement négatif. Quel scénario lui est le plus défavorable ?

**A.** Un grand mouvement de l'action, à la hausse ou à la baisse.\
**B.** Une longue période où l'action ne bouge presque pas.\
**C.** Une baisse de la volatilité implicite du marché.\
**D.** Une forte hausse de l'action, mais pas une forte baisse.
:::

::: exam-answer
**Question 1, réponse B** *(V16)*. Son delta est de −20 000 × −0,35 = +7 000 : il faut −7 000 actions.

**A** : Ce calcul utilise le delta d'un *call* de mêmes caractéristiques.\
**C** : Ce calcul oublie que chaque contrat porte sur 100 options.\
**D** : Un vendeur de *puts* gagne déjà quand l'action monte : cela doublerait son exposition.
:::

::: exam-answer
**Question 2, réponse A** *(V16)*. La perte vaut environ ½ Γ (ΔS)², négative dans les deux sens.

**B** : Le thêta, positif dans ce cas, lui rapporte de l'argent.\
**C** : Les options vendues valent alors moins, ce qui l'arrange.\
**D** : Le carré de la variation rend les deux sens équivalents.
:::

::: summary
- **Δ~call~ = N(d~1~)**, Δ~put~ = N(d~1~) − 1. Vendeur de *calls* : **achète** Δ actions.
- **Γ** : maximal à la monnaie, près de l'échéance. L'action a un gamma **nul**.
- **Θ** paie Γ. **Vega** : à la monnaie, échéances longues.
- ΔP ≈ ΔΔS + ½Γ(ΔS)².
- Neutraliser : gamma et vega avec des **options**, puis delta avec l'**action**.
:::
