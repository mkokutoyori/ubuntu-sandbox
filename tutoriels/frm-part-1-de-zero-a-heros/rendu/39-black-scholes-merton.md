## Black, Scholes et Merton

Découpez l'année en deux étapes, puis en dix, puis en mille, puis en une infinité. L'arbre devient une courbe, et la remontée fastidieuse devient **une** formule. Publiée en 1973, elle a valu un prix Nobel et fait naître un marché immense.

### Les hypothèses

Elles se demandent directement :

1. le prix suit une loi **lognormale** ; les rendements continus sont donc normaux ;
2. la **volatilité** et le **taux** sont **constants** ;
3. on peut vendre à découvert, sans frais, et négocier en continu ;
4. pas de dividende (dans la version de base) ;
5. pas d'arbitrage ; options **européennes**.

Le prix futur ln S~T~ suit une loi normale, de moyenne ln S~0~ + (μ − σ²/2)T et d'écart type σ√T.

::: warning
Pourquoi ce « − σ²/2 » ? Parce qu'une moyenne **composée** est plus basse qu'une moyenne simple. +50 % puis −50 % : la moyenne est nulle, et pourtant vous avez perdu un quart. Le rendement **continu** attendu est donc μ − σ²/2.
:::

Action à 40, μ = 12 %, σ = 20 %, six mois. L'intervalle à 95 % : exp[ln 40 + 0,05 ± 1,96 × 0,1414], soit de **31,87** à **55,48**.

### La formule

$$ c = S\,N(d_1) - K e^{-rT} N(d_2) \qquad p = K e^{-rT} N(-d_2) - S\,N(-d_1) $$

$$ d_1 = \frac{\ln(S/K) + (r+\sigma^2/2)\,T}{\sigma\sqrt{T}} \qquad d_2 = d_1 - \sigma\sqrt{T} $$

Elle se raconte :

- **N(d~2~)** : la probabilité **risque-neutre** que l'option soit exercée ;
- **K e^−rT^ N(d~2~)** : ce que l'on paiera en moyenne ;
- **S N(d~1~)** : ce que l'on recevra en moyenne. N(d~1~) est aussi le **delta**, que nous verrons au prochain chapitre.

::: remember
Un nom manque : le rendement attendu **μ** de l'action. Il n'est pas dans la formule. Même raison qu'avec l'arbre : il est déjà dans S.
:::

### Un calcul complet, lentement

S = 60, K = 58, r = 4 %, σ = 25 %, T = 0,5.

1. σ√T = 0,25 × 0,7071 = 0,1768 ;
2. ln(60/58) = 0,0339 ; (0,04 + 0,03125) × 0,5 = 0,0356 ;
3. d~1~ = (0,0339 + 0,0356) ÷ 0,1768 = **0,3933** ;
4. d~2~ = 0,3933 − 0,1768 = **0,2165** ;
5. N(d~1~) = 0,6530 ; N(d~2~) = 0,5857 ;
6. c = 60 × 0,6530 − 58 × e^−0,02^ × 0,5857 = **5,88**.

Le *put* ? Inutile de recommencer : la parité donne 5,88 + 58 e^−0,02^ − 60 = **2,73**.

### Avec des dividendes

- Montants connus : remplacer S par **S − valeur présente des dividendes**.
- Rendement continu *q* : remplacer S par **S e^−qT^**, et r par r − q dans d~1~. Pour une devise, *q* est le taux étranger (c'est le modèle de **Garman-Kohlhagen**). Pour un futures, le modèle de **Black** remplace S par F e^−rT^.

Pour un *call* américain sur une action à dividende, l'approximation de **Black** compare deux européennes : celle qui va jusqu'au bout, et celle qui s'arrête juste avant le dernier dividende. On prend la plus chère.

### Les warrants

Un **warrant** émis par l'entreprise crée de nouvelles actions. Le gain est partagé. Avec N actions existantes et M warrants, la valeur d'un warrant est celle du *call* ordinaire multipliée par **N ÷ (N + M)**. Un million d'actions, 200 000 warrants : 0,833 fois le *call*.

### La volatilité, la vraie inconnue

Cinq données sur six se lisent à l'écran. La sixième, σ, se devine. On peut l'estimer sur l'historique, ou faire le chemin **à l'envers** : quel σ redonne le prix du marché ? C'est la **volatilité implicite**. Il n'y a pas de formule ; on cherche par essais successifs.

Si notre *call* cote 6,20 au lieu de 5,88, sa volatilité implicite est de **27,0 %**. Le marché s'attend à plus d'agitation que vous.

Et surprise : elle n'est pas la même pour tous les prix d'exercice. Elle dessine un **sourire** (*volatility smile*) ou un rictus (*skew*). Preuve que l'hypothèse 2 est fausse. Le modèle sert quand même, comme un langage commun : les traders se citent des volatilités plutôt que des prix.

### À l'examen

::: exam-question
**Question 1.** Une option européenne sur une action sans dividende a N(d~1~) = 0,62 et N(d~2~) = 0,54. S = 45, K = 44, le taux est de 4 % et l'échéance d'un an. Quel est le prix du *call* ?

**A.** 4,14\
**B.** 2,35\
**C.** 5,07\
**D.** −1,91
:::

::: exam-question
**Question 2.** Deux investisseurs sont d'accord sur tout, sauf sur le rendement attendu d'une action : 5 % pour l'un, 15 % pour l'autre. Que disent-ils du prix Black-Scholes-Merton d'un *call* ?

**A.** L'optimiste trouve un prix plus élevé.\
**B.** Ils trouvent le même prix.\
**C.** Aucun prix ne peut être calculé sans accord.\
**D.** L'optimiste trouve un prix plus faible.
:::

::: exam-answer
**Question 1, réponse C** *(V15)*. 45 × 0,62 − 44 e^−0,04^ × 0,54.

**A** : Ce calcul oublie d'actualiser le prix d'exercice.\
**B** : C'est le prix du *put*.\
**D** : N(d~1~) et N(d~2~) sont inversés ; un prix négatif doit alerter.
:::

::: exam-answer
**Question 2, réponse B** *(V15)*. Le rendement attendu n'entre pas dans la formule : il est déjà contenu dans le cours.

**A** : Cela violerait l'arbitrage qui fonde le modèle.\
**C** : Toutes les données nécessaires sont connues des deux.\
**D** : Le rendement attendu n'a aucun effet, dans un sens ou dans l'autre.
:::

::: summary
- Lognormale, volatilité et taux constants, option européenne.
- **c = S N(d~1~) − K e^−rT^ N(d~2~)** ; le *put* par la parité.
- **N(d~2~)** : probabilité risque-neutre d'exercice. **μ** n'apparaît pas.
- Dividendes : S − VP, ou S e^−qT^. Warrant : × **N ÷ (N + M)**.
- **Volatilité implicite** : celle qui redonne le prix du marché.
:::
