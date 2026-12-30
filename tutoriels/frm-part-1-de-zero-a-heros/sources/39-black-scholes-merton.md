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

{{let lo = 40*exp((0.12-0.02)*0.5-1.96*0.2*sqrt(0.5))}}
{{let hi = 40*exp((0.12-0.02)*0.5+1.96*0.2*sqrt(0.5))}}
Action à 40, μ = 12 %, σ = 20 %, six mois. L'intervalle à 95 % : exp[ln 40 + 0,05 ± 1,96 × 0,1414], soit de **{{= lo ; 2}}** à **{{= hi ; 2}}**.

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

{{let b = BS({S:60,K:58,r:0.04,sigma:0.25,T:0.5})}}
S = 60, K = 58, r = 4 %, σ = 25 %, T = 0,5.

1. σ√T = 0,25 × 0,7071 = {{= 0.25*sqrt(0.5) ; 4}} ;
2. ln(60/58) = {{= ln(60/58) ; 4}} ; (0,04 + 0,03125) × 0,5 = {{= 0.07125*0.5 ; 4}} ;
3. d~1~ = ({{= ln(60/58) ; 4}} + {{= 0.07125*0.5 ; 4}}) ÷ {{= 0.25*sqrt(0.5) ; 4}} = **{{= b.d1 ; 4}}** ;
4. d~2~ = {{= b.d1 ; 4}} − {{= 0.25*sqrt(0.5) ; 4}} = **{{= b.d2 ; 4}}** ;
5. N(d~1~) = {{= N(b.d1) ; 4}} ; N(d~2~) = {{= N(b.d2) ; 4}} ;
6. c = 60 × {{= N(b.d1) ; 4}} − 58 × e^−0,02^ × {{= N(b.d2) ; 4}} = **{{= b.call ; 2}}**.

Le *put* ? Inutile de recommencer : la parité donne {{= b.call ; 2}} + 58 e^−0,02^ − 60 = **{{= b.put ; 2}}**.

### Avec des dividendes

- Montants connus : remplacer S par **S − valeur présente des dividendes**.
- Rendement continu *q* : remplacer S par **S e^−qT^**, et r par r − q dans d~1~. Pour une devise, *q* est le taux étranger (c'est le modèle de **Garman-Kohlhagen**). Pour un futures, le modèle de **Black** remplace S par F e^−rT^.

Pour un *call* américain sur une action à dividende, le bon moment pour exercer est juste avant le détachement, ou jamais avant la fin (chapitre 25). L'approximation de **Black** calcule donc deux options européennes : celle qui va jusqu'au bout, à 4,10 par exemple, et celle qui s'arrête juste avant le dernier dividende, à 4,35. L'investisseur choisira la meilleure : l'option vaut environ **4,35**.

### Les warrants

Un **warrant** émis par l'entreprise crée de nouvelles actions. Le gain est partagé. Avec N actions existantes et M warrants, la valeur d'un warrant est celle du *call* ordinaire multipliée par **N ÷ (N + M)**. Un million d'actions, 200 000 warrants : {{= 1/1.2 ; 3}} fois le *call*.

### La volatilité, la vraie inconnue

Cinq données sur six se lisent à l'écran. La sixième, σ, se devine. On peut l'estimer sur l'historique, ou faire le chemin **à l'envers** : quel σ redonne le prix du marché ? C'est la **volatilité implicite**. Il n'y a pas de formule ; on cherche par essais successifs.

{{let iv = solve((s) => BS({S:60,K:58,r:0.04,sigma:s,T:0.5}).call - 6.2, 0.01, 2)}}
Si notre *call* cote 6,20 au lieu de {{= b.call ; 2}}, sa volatilité implicite est de **{{= iv*100 ; 1}} %**. Le marché s'attend à plus d'agitation que vous.

Et surprise : elle n'est pas la même pour tous les prix d'exercice. Elle dessine un **sourire** (*volatility smile*) ou un rictus (*skew*). Preuve que l'hypothèse 2 est fausse. Le modèle sert quand même, comme un langage commun : les traders se citent des volatilités plutôt que des prix.

### Un raccourci pour vérifier

Pour une option **à la monnaie**, avec un taux proche de zéro, la formule se résume à presque rien :

$$ c \approx p \approx 0{,}4\,S\,\sigma\sqrt{T} $$

Action à 100, volatilité de 20 %, un an : 0,4 × 100 × 0,20 = **8**. La vraie formule donne {{= BS({S:100,K:100,r:0,sigma:0.2,T:1}).call ; 2}}. Le 0,4 n'est autre que la hauteur de la cloche en son centre. Dans une question à quatre propositions, ce calcul de tête élimine souvent les deux plus absurdes.

### Un indice, puis une devise

{{let xix = BS({S:4000,K:4100,r:0.04,sigma:0.18,T:0.5,q:0.015})}}
**Indice** à 4 000, K = 4 100, 4 %, dividendes de 1,5 %, volatilité de 18 %, six mois.

1. d~1~ = [ln(4 000/4 100) + (0,04 − 0,015 + 0,0162) × 0,5] ÷ (0,18 × 0,7071) = **{{= xix.d1 ; 4}}** ; d~2~ = **{{= xix.d2 ; 4}}** ;
2. N(d~1~) = {{= N(xix.d1) ; 4}} ; N(d~2~) = {{= N(xix.d2) ; 4}} ;
3. c = 4 000 e^−0,0075^ × {{= N(xix.d1) ; 4}} − 4 100 e^−0,02^ × {{= N(xix.d2) ; 4}} = **{{= xix.call ; 1}}**.

{{let xfx = BS({S:1.1,K:1.1,r:0.05,sigma:0.09,T:1,q:0.03})}}
**Devise** : EURUSD à 1,10, K = 1,10, dollar à 5 %, euro à 3 %, volatilité de 9 %, un an. L'euro joue le rôle de l'indice, et son taux celui du dividende : c = **{{= xfx.call ; 4}} dollar** par euro. Aucune formule nouvelle : seulement un *q* qui a changé de nom.

### Le sourire

Sur le marché, cherchons la volatilité implicite de plusieurs options de même échéance. Si le modèle était exact, on lirait partout le même nombre.

<figure><img src="figures/sourire.svg" alt="Volatilité implicite selon le prix d'exercice, pour les devises et les actions"/><figcaption>Devises : un sourire. Actions : un rictus, plus cher du côté des krachs</figcaption></figure>

- **Devises** : les deux extrêmes sont plus probables que ne le dit la lognormale. Les options très en dehors, des deux côtés, sont donc plus chères : un **sourire**.
- **Actions** : les *puts* de prix d'exercice bas sont les plus chers. On a peur du krach, et une entreprise dont l'action baisse devient plus endettée, donc plus volatile. Fait remarquable, ce **rictus** n'existait presque pas avant octobre 1987. Les marchés ont de la mémoire.

### Historique ou implicite ?

| | Historique | Implicite |
|---|---|---|
| Vient… | des rendements passés | du prix d'une option |
| Regarde… | derrière | devant |
| Existe… | pour tout actif coté | s'il y a une option liquide |

Pour l'historique, on utilise les rendements logarithmiques, on **retire** le jour du détachement d'un dividende, et l'on compte des jours de **bourse** : l'essentiel des mouvements se produit quand les marchés sont ouverts.

### À l'examen

{{drill:ch39}}

::: summary
- Lognormale, volatilité et taux constants, option européenne.
- **c = S N(d~1~) − K e^−rT^ N(d~2~)** ; le *put* par la parité.
- **N(d~2~)** : probabilité risque-neutre d'exercice. **μ** n'apparaît pas.
- Dividendes : S − VP, ou S e^−qT^. Warrant : × **N ÷ (N + M)**.
- **Volatilité implicite** : celle qui redonne le prix du marché.
- À la monnaie, taux proche de zéro : c ≈ **0,4 S σ√T**. Devises : *smile*. Actions : *skew*.
:::
