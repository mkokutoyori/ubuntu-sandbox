## Calculer le prix d'une option

Vous possédez une action à 24 euros et vous avez peur qu'elle baisse. Vous achetez donc le droit de la vendre à 25 dans un an. Quoi qu'il arrive, vous aurez au moins 25 euros.

Votre voisin est plus prudent. Il place de quoi avoir exactement 25 euros dans un an, sans risque. Et il achète un *call*, le droit d'acheter l'action à 25, au cas où elle monterait. Lui aussi aura au moins 25 euros, et plus si l'action grimpe.

Deux stratégies différentes, et pourtant le même résultat. Vous devinez la suite : elles doivent coûter le même prix. Cette remarque va nous donner une première formule. Une seconde méthode, déjà entrevue au chapitre 7, donnera le prix lui-même.

### Deux stratégies, un résultat

Vérifions. La première, action + *put*, s'appelle le ***put* protecteur** (*protective put*). La seconde, placement + *call*, s'appelle le ***call* fiduciaire** (*fiduciary call*).

*L'action termine à 20.* Vous la vendez 25 grâce au *put*. Votre voisin a ses 25 euros et n'utilise pas son *call*. Égalité.

*L'action termine à 30.* Vous avez une action qui vaut 30, et le *put* ne sert pas. Votre voisin utilise ses 25 euros pour acheter l'action, qui vaut 30. Égalité.

Dans tous les cas, le résultat est le même. Le coût aujourd'hui aussi, par conséquent :

$$ S_0 + p_0 = c_0 + \frac{X}{(1+r)^T} $$

S~0~ est le cours de l'action, p~0~ le prix du *put*, c~0~ celui du *call*, et le dernier terme le montant à placer pour avoir X à l'échéance. C'est la **parité *put-call*** (*put-call parity*). Elle vaut pour des options européennes de même prix d'exercice et de même échéance.

::: remember
Action + *put* = *call* + placement.
:::

Elle permet de trouver un prix quand on connaît les autres. Avec S = 24, X = 25, un an, 3 % et un *call* à 2,29 :

p = 2,29 + 25 ÷ 1,03 − 24 = **{{= 2.29+25/1.03-24 ; 2}} euros**.

Si le *put* se vend à un autre prix, il y a de l'argent à gagner : on achète le côté le moins cher de l'égalité et l'on vend l'autre.

### Fabriquer une chose avec les autres

L'égalité se manipule comme une équation. En déplaçant un terme, on change son signe. Un « + » signifie acheter, un « − » signifie vendre (ou emprunter, pour le placement).

- *Call* = action + *put* − placement. Pour fabriquer un *call*, j'achète l'action et un *put*, et j'emprunte.
- Placement = action + *put* − *call*.
- Action − *call* = placement − *put*.

Le dernier cas mérite une explication. Beaucoup d'épargnants possèdent une action et vendent un *call* dessus, pour encaisser une prime. C'est un ***call* couvert** (*covered call*), souvent présenté comme prudent. L'égalité montre que cela revient à placer de l'argent et à **vendre un *put***. En cas de forte baisse de l'action, on perd donc presque tout ce que l'on perdrait en la possédant.

On peut aussi remplacer l'action par un contrat à terme, puisqu'il permet de l'obtenir. C'est la **parité *put-call* à terme** (*put-call forward parity*) :

$$ \frac{F_0(T)}{(1+r)^T} + p_0 = c_0 + \frac{X}{(1+r)^T} $$

::: info
On retrouve ces options là où l'on ne les attend pas. Les actionnaires d'une entreprise endettée possèdent une sorte de *call* sur l'entreprise. Si elle vaut plus que ses dettes, ils les remboursent et gardent le reste. Sinon, ils abandonnent l'entreprise aux prêteurs. Et nous savons qu'un *call* vaut plus cher quand la volatilité augmente : voilà pourquoi des actionnaires peuvent aimer les projets risqués, comme nous l'avions vu au chapitre 40.
:::

### Trouver le prix du *call* avec un arbre

D'où sortaient les 2,29 euros ? Reprenons la méthode du chapitre 7, avec de nouveaux nombres.

L'action vaut 24. Supposons que, dans un an, elle ne puisse valoir que **30** ou **20**. Un *call* de prix d'exercice 25 vaudra donc 5 ou 0. Le taux sans risque est de 3 %.

On vend un *call* et l'on achète h actions, de façon à obtenir le même résultat dans les deux cas. Si l'action monte : 30h − 5. Si elle baisse : 20h − 0. On veut que ce soit égal, donc 10h = 5, et h = 0,5. C'est le **ratio de couverture** :

$$ h = \frac{c^u - c^d}{S^u - S^d} $$

Les petites lettres désignent la hausse (u, *up*) et la baisse (d, *down*).

Dans les deux cas, le montage vaut 0,5 × 20 = **10 euros**. Il n'a donc aucun risque, et doit rapporter 3 %. Aujourd'hui, il vaut 10 ÷ 1,03 = {{= 10/1.03 ; 2}}. Or il coûte une demi-action, 12 euros, moins le prix du *call* que l'on a reçu :

12 − c = {{= 10/1.03 ; 2}}, donc c = **{{= 12-10/1.03 ; 2}} euros**.

::: question
Et la probabilité que l'action monte ? Vous ne me l'avez jamais demandée.
:::

Elle ne sert à rien, comme au chapitre 7. Que l'on soit optimiste ou pessimiste, on doit arriver à {{= 12-10/1.03 ; 2}}. Sinon, quelqu'un achète l'option bon marché, fabrique sa copie, et empoche la différence.

### Un raccourci : la probabilité risque-neutre

Il existe une autre façon de faire ce calcul, plus rapide. On note R^u^ = 30 ÷ 24 = 1,25 et R^d^ = 20 ÷ 24 = {{= 20/24 ; 4}} : ce sont les nombres par lesquels le cours est multiplié. On calcule :

$$ \pi = \frac{1 + r - R^d}{R^u - R^d} \qquad\qquad c_0 = \frac{\pi\,c^u + (1-\pi)\,c^d}{1+r} $$

{{let pin = (1.03-20/24)/(1.25-20/24)}}
π = (1,03 − {{= 20/24 ; 4}}) ÷ (1,25 − {{= 20/24 ; 4}}) = **{{= pin ; 3}}**. Puis c = {{= pin ; 3}} × 5 ÷ 1,03 = **{{= pin*5/1.03 ; 2}}**. C'est le même résultat.

Que représente π ? Il se comporte comme une probabilité de hausse : on fait la moyenne des deux résultats, puis on actualise au taux sans risque. Mais ce n'est **pas** la vraie probabilité. C'est celle qu'il faudrait supposer si tous les placements rapportaient, en moyenne, le taux sans risque. On l'appelle la **probabilité risque-neutre** (*risk-neutral probability*). Le vrai monde n'est pas ainsi, mais le prix obtenu est le bon, puisqu'il est identique à celui de la copie.

### Un programme pour se rapprocher de la réalité

Deux cours possibles dans un an, c'est très grossier. On peut couper l'année en deux : à chaque étape, l'action monte ou baisse un peu. Cela fait trois résultats possibles. En la coupant en cinq cents, on en obtient cinq cent un. On calcule la valeur de l'option à la fin, puis on remonte étape par étape, avec la formule de π, jusqu'à aujourd'hui.

La taille des hausses et des baisses est déduite de la **volatilité**, ici 25 % par an. Avec une seule étape, l'action irait à 24 × e^0,25^ = {{= 24*exp(0.25) ; 2}} ou à {{= 24*exp(-0.25) ; 2}}. Ce n'est plus 30 ou 20, donc ne vous étonnez pas de trouver un prix différent de {{= 12-10/1.03 ; 2}}.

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

Le prix se stabilise quand on augmente le nombre d'étapes. Il se rapproche de celui que donne une formule célèbre, celle de **Black, Scholes et Merton**, qui est au programme du niveau II. Et la dernière ligne confirme la parité *put-call*.

### À l'examen

{{drill:ch077}}

::: summary
- **Parité** (options européennes) : S + p = c + X ÷ (1 + r)^T^. Avec un contrat à terme : on remplace S par F ÷ (1 + r)^T^.
- Déplacer un terme change son signe : + acheter, − vendre. Si l'égalité est fausse : acheter le côté bon marché, vendre l'autre.
- *Call* couvert = action − *call* = placement − *put*.
- Arbre : h = (c^u^ − c^d^) ÷ (S^u^ − S^d^) ; le montage est sans risque, on l'actualise au taux sans risque.
- π = (1 + r − R^d^) ÷ (R^u^ − R^d^) ; prix = moyenne pondérée par π, actualisée.
- La vraie probabilité de hausse n'intervient **pas**.
:::
