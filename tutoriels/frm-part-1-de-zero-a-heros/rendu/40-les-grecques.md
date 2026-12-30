## Les grecques : piloter une option

Vous avez vendu un *call*, et encaissé la prime. Bravo. Et maintenant ? Son prix bouge tout le temps, et pour plusieurs raisons à la fois. Prenons un *call* qui vaut 5,00, et changeons une seule chose à la fois.

- L'action monte de 1 : le *call* passe à 5,60. Son **delta** est de 0,60.
- L'action monte encore de 1 : cette fois, le *call* gagne 0,65. Le delta a lui-même grandi de 0,05 : c'est le **gamma**.
- Rien ne bouge, mais une journée passe : le *call* perd 0,02. C'est le **thêta**, une petite usure quotidienne.
- La volatilité monte d'un point : le *call* gagne 0,15. C'est le ***vega***.
- Les taux montent d'un point : il gagne 0,10. C'est le **rhô**.

Ces nombres s'appellent les **grecques** (*the Greeks*). Ce sont les cadrans du tableau de bord.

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

Une option achetée perd un peu de valeur chaque jour, comme un loyer. En échange, son gamma positif profite des grands mouvements. Celui qui l'a vendue touche le loyer, et craint les grands mouvements. Ces deux-là sont liés, pour un portefeuille **delta neutre**, par l'équation de Black-Scholes-Merton :

$$ \Theta + \tfrac{1}{2}\,\sigma^2 S^2\,\Gamma = r\,\Pi $$

Qui gagne, alors, du vendeur ou de l'acheteur ? Le prix de l'option contient une volatilité, disons 25 %. Si l'action s'agite moins que cela, le vendeur couvert encaisse plus de loyer qu'il ne perd dans les mouvements : il gagne. Si elle s'agite davantage, il perd.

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

### Toutes les grecques d'une seule option

Reprenons le *call* du chapitre précédent : S = 60, K = 58, 4 %, 25 %, six mois. Nous avions d~1~ = 0,3933 et un prix de 5,88.

| Grecque | Formule | Valeur | En français |
|---------|---------|:------:|-------------|
| delta | N(d~1~) | 0,653 | +1 sur l'action : +0,65 |
| gamma | n(d~1~) ÷ (Sσ√T) | 0,0348 | et le delta gagne 0,035 |
| *vega* | S√T n(d~1~) | 15,67 | +1 point de volatilité : +0,16 |
| thêta | par an | −5,25 | un jour passe : −0,014 |
| rhô | KT e^−rT^ N(d~2~) | 16,65 | +1 point de taux : +0,17 |

n(d~1~) est la **hauteur** de la cloche au point d~1~, ici 0,3692. Attention à la casse : N majuscule est une surface, n minuscule une hauteur.

<figure><img src="figures/gamma.svg" alt="Le gamma selon le prix de l'action, à un mois et à un an"/><figcaption>Près de l'échéance, le gamma se concentre autour du prix d'exercice</figcaption></figure>

### Expliquer le gain de la journée

Le lendemain, l'action passe de 60 à 62, et la volatilité de 25 à 24 %. Chaque soir, le service des risques doit **expliquer** le résultat :

| Origine | Calcul | Gain |
|---------|--------|:----:|
| delta | 0,653 × 2 | 1,306 |
| gamma | ½ × 0,0348 × 2² | 0,070 |
| *vega* | −1 × 0,157 | −0,157 |
| thêta | un jour | −0,014 |
| **Total expliqué** | | **1,204** |
| **Vrai changement de prix** | | **1,212** |

Il manque 0,007. Presque rien, donc tout va bien. Le jour où l'écart devient gros, ne cherchez pas une erreur de calcul : cherchez un risque que personne n'avait mis dans le tableau. C'est le contrôle le plus simple, et l'un des plus utiles, d'une salle des marchés.

### Et le portefeuille entier ?

Les grecques s'**additionnent**. Un livre de mille options a un delta, un gamma, un *vega*. On fixe des limites sur chacun, on neutralise le delta tous les jours (il suffit d'acheter ou de vendre l'action), et l'on surveille gamma et *vega*, plus chers à corriger. Une banque qui a beaucoup de clients des deux côtés profite d'un avantage discret : leurs grecques se compensent toutes seules. C'est l'une des vraies économies d'échelle de la finance.

### Nue ou couverte ?

Vendre un *call* sans posséder l'action, c'est une position **nue** (*naked*) : si l'action s'envole, la perte n'a pas de plafond. Vendre un *call* en possédant l'action, c'est une position **couverte** (*covered*) : une hausse ne fait plus peur, mais une chute de l'action, si. Aucune des deux n'est une vraie protection. Le *stop-loss* passe sans arrêt de l'une à l'autre ; la couverture delta, elle, reste entre les deux.

### À l'examen

::: exam-question
**Question 1.** Un trader a vendu 200 contrats de *puts* (100 options chacun), de delta −0,35. Comment rendre sa position insensible aux petits mouvements de l'action ?

**A.** Acheter 7 000 actions.\
**B.** Acheter 70 actions.\
**C.** Vendre 13 000 actions.\
**D.** Vendre 7 000 actions.
:::

::: exam-question
**Question 2.** Un portefeuille d'options est delta neutre et a un gamma fortement négatif. Quel scénario lui est le plus défavorable ?

**A.** Une longue période où l'action ne bouge presque pas.\
**B.** Une forte hausse de l'action, mais pas une forte baisse.\
**C.** Un grand mouvement de l'action, à la hausse ou à la baisse.\
**D.** Une baisse de la volatilité implicite du marché.
:::

::: exam-question
**Question 3.** Un portefeuille a un delta de 1 500, un gamma de −60 et un thêta de 400 par jour. En un jour, l'action baisse de 3. Quel est le changement de valeur attendu ?

**A.** −4 370\
**B.** −4 770\
**C.** −3 830\
**D.** −4 640
:::

::: exam-question
**Question 4.** Un portefeuille delta neutre a un *vega* de −9 000. Une option cotée a un *vega* de 3 et un delta de 0,4. Quelles opérations annulent le *vega* puis le delta ?

**A.** Acheter 3 000 options, sans toucher aux actions.\
**B.** Acheter 3 000 options et vendre 1 200 actions.\
**C.** Vendre 3 000 options et acheter 1 200 actions.\
**D.** Acheter 3 000 options et acheter 1 200 actions.
:::

::: exam-answer
**Question 1, réponse D** *(V16)*. Son delta est de −20 000 × −0,35 = +7 000 : il faut −7 000 actions.

**A** : Un vendeur de *puts* gagne déjà quand l'action monte : cela doublerait son exposition.\
**B** : Ce calcul oublie que chaque contrat porte sur 100 options.\
**C** : Ce calcul utilise le delta d'un *call* de mêmes caractéristiques.
:::

::: exam-answer
**Question 2, réponse C** *(V16)*. La perte vaut environ ½ Γ (ΔS)², négative dans les deux sens.

**A** : Le thêta, positif dans ce cas, lui rapporte de l'argent.\
**B** : Le carré de la variation rend les deux sens équivalents.\
**D** : Les options vendues valent alors moins, ce qui l'arrange.
:::

::: exam-answer
**Question 3, réponse A** *(V16)*. Le delta fait perdre 1 500 × 3, le gamma négatif ½ × 60 × 9, et une journée de thêta rapporte 400.

**B** : Ce calcul oublie le thêta de la journée.\
**C** : Un gamma négatif fait perdre, même quand l'action baisse.\
**D** : Il manque le facteur ½ devant le gamma.
:::

::: exam-answer
**Question 4, réponse B** *(V16)*. 3 000 × 3 = 9 000, et ces options apportent un delta de 1 200.

**A** : Le portefeuille n'est plus delta neutre après l'achat.\
**C** : Cela doublerait le *vega* négatif.\
**D** : Le delta ajouté par les options est positif : il faut vendre l'action.
:::

::: summary
- **Δ~call~ = N(d~1~)**, Δ~put~ = N(d~1~) − 1. Vendeur de *calls* : **achète** Δ actions.
- **Γ** : maximal à la monnaie, près de l'échéance. L'action a un gamma **nul**.
- **Θ** paie Γ. **Vega** : à la monnaie, échéances longues.
- ΔP ≈ ΔΔS + ½Γ(ΔS)².
- Neutraliser : gamma et vega avec des **options**, puis delta avec l'**action**.
- **Γ = n(d~1~) ÷ (Sσ√T)**, *vega* = **S√T n(d~1~)**. Les grecques s'additionnent, et doivent **expliquer** le gain du jour.
:::
