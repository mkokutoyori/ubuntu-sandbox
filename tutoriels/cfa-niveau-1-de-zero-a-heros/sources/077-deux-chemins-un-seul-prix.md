## Deux chemins, un seul prix

Vous savez **dans quel sens** bouge une option. Reste à trouver **son prix**. Deux merveilles vous attendent : une égalité à quatre termes, et un arbre à deux branches. Puis nous programmerons.

### La parité put-call

Deux portefeuilles, avec le même X et la même échéance.

- **Put protecteur** (*protective put*) : l'action + un put.
- **Call fiduciaire** (*fiduciary call*) : un call + un placement qui vaudra X à l'échéance.

| À l'échéance | Si S~T~ < X | Si S~T~ > X |
|---|:---:|:---:|
| action + put | S~T~ + (X − S~T~) = **X** | **S~T~** |
| call + placement | 0 + X = **X** | (S~T~ − X) + X = **S~T~** |

Identiques dans **tous** les mondes possibles. Donc même prix aujourd'hui :

$$ S_0 + p_0 = c_0 + \frac{X}{(1+r)^T} $$

::: remember
« **A**ction + **P**ut = **C**all + **P**lacement ». Retenez-la une fois, et déplacez les termes à volonté, en changeant de signe : + veut dire acheter, − veut dire vendre.
:::

Exemple. S = 24, X = 25, un an, 3 %, call à 2,29. Le put :

p = 2,29 + 25 ÷ 1,03 − 24 = **{{= 2.29+25/1.03-24 ; 2}}**.

**Fabriquer** : un call = action + put − placement (donc emprunter). Un placement sans risque = action + put − call. On peut tout construire avec trois briques sur quatre, comme un NAND.

**Le call couvert** (*covered call*) : action − call = placement − put. Vendre un call sur une action que l'on possède revient à vendre un put. Les gens qui font le premier « par prudence » seraient surpris d'apprendre qu'ils font le second.

**Avec un forward** à la place de l'action (*put-call forward parity*) :

$$ \frac{F_0(T)}{(1+r)^T} + p_0 = c_0 + \frac{X}{(1+r)^T} $$

**Si l'égalité est fausse** : on achète le côté bon marché, on vend le côté cher.

Une application inattendue : la dette d'une entreprise. Ses actionnaires possèdent un **call** sur l'entreprise, dont le prix d'exercice est la dette. S'il ne reste pas assez, ils n'exercent pas, et laissent les clés. Les prêteurs, eux, détiennent un placement sans risque **moins un put**. Voilà, en une ligne, le conflit du chapitre 40.

### L'arbre à deux branches

L'action vaut 24. Dans un an, elle vaudra **30** ou **20**. Rien d'autre. Combien vaut un call à 25 ?

| | Hausse | Baisse |
|---|:---:|:---:|
| Action | 30 | 20 |
| Call | 5 | 0 |

Construisons un portefeuille **sans risque** : acheter h actions, vendre un call. On veut la même valeur dans les deux cas : 30h − 5 = 20h − 0.

$$ h = \frac{c^u - c^d}{S^u - S^d} = \frac{5 - 0}{30 - 20} = 0{,}5 $$

C'est le **ratio de couverture** (*hedge ratio*). Dans les deux cas, le portefeuille vaudra **10**. Il est donc sans risque, et doit rapporter 3 % :

0,5 × 24 − c = 10 ÷ 1,03, d'où c = 12 − {{= 10/1.03 ; 3}} = **{{= 12-10/1.03 ; 2}}**.

::: question
Vous avez oublié de me dire la probabilité que l'action monte !
:::

Non. Elle ne sert **à rien**. Relisez : elle n'apparaît nulle part. Optimiste ou pessimiste, vous devez trouver 2,29, sinon quelqu'un s'enrichit à vos dépens. C'est l'un des résultats les plus surprenants de la finance.

### La probabilité risque-neutre

On peut réécrire le même calcul sous une forme plus commode. Avec les facteurs de hausse R^u^ = 30 ÷ 24 = 1,25 et de baisse R^d^ = 20 ÷ 24 = {{= 20/24 ; 4}} :

$$ \pi = \frac{1 + r - R^d}{R^u - R^d} \qquad c_0 = \frac{\pi\,c^u + (1-\pi)\,c^d}{1+r} $$

{{let pin = (1.03-20/24)/(1.25-20/24)}}
π = **{{= pin ; 3}}**, puis c = {{= pin ; 3}} × 5 ÷ 1,03 = **{{= pin*5/1.03 ; 2}}**. Identique.

π s'appelle la probabilité **risque-neutre** (*risk-neutral*). Ce n'est **pas** la vraie probabilité. C'est celle d'un monde imaginaire où personne ne demande de prime de risque, et où tout rapporte le taux sans risque. On y calcule facilement, et le prix trouvé vaut dans le vrai monde, parce que l'arbitrage ne connaît pas les goûts des gens. Un changement de repère, comme en physique.

### Promesse tenue : à vous le clavier

Un seul pas, c'est grossier. Coupons l'année en n petits pas, et répétons.

Une différence avec l'exemple précédent : on ne choisit plus les cours futurs à la main. On part de la **volatilité**, ici 25 %, et le programme en déduit la taille des sauts. Avec un seul pas, l'action ira à 24 × e^0,25^ = {{= 24*exp(0.25) ; 2}} ou à {{= 24*exp(-0.25) ; 2}}, et non plus à 30 ou 20. L'écart est plus large, le call vaut donc davantage que 2,29 : ne cherchez pas d'erreur.

```python
from math import exp, sqrt

def option(s, x, r, sigma, annees, pas, put=False):
    dt = annees / pas
    u = exp(sigma * sqrt(dt))
    d = 1 / u
    pi = ((1 + r) ** dt - d) / (u - d)
    valeurs = [max(0.0, (x - s * u**k * d ** (pas - k)) * (1 if put else -1)) for k in range(pas + 1)]
    for n in range(pas, 0, -1):
        valeurs = [(pi * valeurs[k + 1] + (1 - pi) * valeurs[k]) / (1 + r) ** dt for k in range(n)]
    return valeurs[0]

for pas in (1, 5, 50, 500):
    print(f"{pas:>3} pas : call {option(24, 25, 0.03, 0.25, 1, pas):.3f}")
call, put = option(24, 25, 0.03, 0.25, 1, 500), option(24, 25, 0.03, 0.25, 1, 500, put=True)
print(f"put {put:.3f} | parité : action + put = {24 + put:.3f}, call + placement = {call + 25 / 1.03:.3f}")
```

{{output}}

Quatorze lignes. Le prix se stabilise, vers celui d'une formule célèbre, **Black-Scholes-Merton**, que vous verrez au niveau II. Et la parité tient, à la troisième décimale. De la programmation dynamique, en marche arrière. Vous venez d'écrire un vrai moteur de prix d'options.

### À l'examen

{{drill:ch077}}

::: summary
- **S + p = c + PV(X)**. Avec un forward : PV(F) + p = c + PV(X).
- + : acheter ; − : vendre. Côté bon marché acheté, côté cher vendu.
- Binomial : h = (c^u^ − c^d^) ÷ (S^u^ − S^d^) ; portefeuille sans risque ; au taux sans risque.
- **π = (1 + r − R^d^) ÷ (R^u^ − R^d^)** ; prix = moyenne avec π, actualisée.
- La vraie probabilité de hausse n'intervient **pas**.
:::
