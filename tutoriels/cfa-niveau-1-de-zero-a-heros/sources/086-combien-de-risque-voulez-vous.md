# Partie 10 : Construire un portefeuille {.part}

::: part-intro
Jusqu'ici, nous avons examiné des pièces : une action, une obligation, une option, un immeuble. Il est temps de monter le meuble. La bonne question n'est plus « ce placement est-il bon ? », mais « est-il bon **avec les autres**, et **pour cette personne** ? ». Camille est assise en face de vous. Elle a 100 000 euros, vingt ans devant elle, et un sommeil fragile.
:::

## Combien de risque voulez-vous ?

Je vous propose un jeu. Pile, vous gagnez 100 euros. Face, rien. Ou bien je vous donne 50 euros tout de suite. Vous prenez ?

### Trois tempéraments

- **Averse au risque** (*risk averse*) : vous prenez les 50, et peut-être même si je n'en propose que 40.
- **Neutre** (*risk neutral*) : cela vous est égal.
- **Amateur de risque** (*risk seeking*) : vous jouez, pour l'émotion. Tous les acheteurs de loterie.

La finance suppose les investisseurs **averses au risque** : ils veulent être **payés** pour en prendre. Les données confirment : sur un siècle, les petites actions ont rapporté plus que les grandes, elles-mêmes plus que les obligations d'entreprise, puis d'État, puis les bons du Trésor. Et le risque suit exactement le même ordre.

Attention : ces moyennes cachent des queues épaisses et des asymétries (chapitre 8). Et le rendement **réel**, une fois l'inflation retirée, est beaucoup plus modeste.

### Une note de satisfaction

Pour choisir entre deux portefeuilles, on calcule une **utilité** (*utility*) :

$$ U = E(r) - \frac{1}{2}\,A\,\sigma^2 $$

A est l'**aversion au risque**. A = 0 : neutre. A > 0 : averse. A < 0 : amateur. Les nombres sont en **décimales** (0,18 et non 18).

| Portefeuille | E(r) | σ | U, A = 2 | U, A = 4 | U, A = 6 |
|--------------|:---:|:---:|:---:|:---:|:---:|
| Prudent | 4 % | 6 % | {{= 0.04-0.0036 ; 4}} | {{= 0.04-2*0.0036 ; 4}} | **{{= 0.04-3*0.0036 ; 4}}** |
| Équilibré | 7 % | 12 % | {{= 0.07-0.0144 ; 4}} | **{{= 0.07-2*0.0144 ; 4}}** | {{= 0.07-3*0.0144 ; 4}} |
| Offensif | 9 % | 18 % | **{{= 0.09-0.0324 ; 4}}** | {{= 0.09-2*0.0324 ; 4}} | {{= 0.09-3*0.0324 ; 4}} |

Le même menu, trois clients, trois plats. Avec A = 6, l'offensif a une utilité **négative** : ce client préfère son matelas. L'utilité sert à **classer**, pour une personne ; on ne compare pas celle de deux personnes.

La valeur U s'interprète aussi comme un **équivalent certain** : le client A = 4 échangerait l'équilibré contre {{= (0.07-2*0.0144)*100 ; 2}} % garantis.

### Des courbes sur une carte

Toutes les combinaisons risque-rendement de **même utilité** forment une **courbe d'indifférence** (*indifference curve*). Elle monte : plus de risque exige plus de rendement. Elle est d'autant plus **raide** que l'on est peureux. Deux courbes d'une même personne ne se coupent jamais. Et l'on veut la plus haute.

### Mélanger avec du sans-risque

Mélangeons un portefeuille risqué (rendement 6,5 %, écart type 10 %) et un placement sans risque à 3 %. Avec une part y dans le risqué :

- rendement : 3 + y × 3,5 ;
- risque : y × 10. L'autre ne tremble pas.

Donc une **droite**, la **droite d'allocation du capital** (*capital allocation line*, CAL) :

$$ E(r_p) = r_f + \frac{E(r_i) - r_f}{\sigma_i}\,\sigma_p $$

Sa pente est le **ratio de Sharpe** : ici 0,35. Au-delà de y = 100 %, on **emprunte** pour investir.

Où s'arrêter sur la droite ? Là où elle **touche** la courbe d'indifférence la plus haute. Ce point est le **portefeuille optimal** de l'investisseur. La formule :

$$ y^* = \frac{E(r_i) - r_f}{A\,\sigma_i^2} $$

{{let yc = 0.035/(4*0.01)}}
Camille a une aversion de 4 : 0,035 ÷ (4 × 0,01) = **{{= yc*100 ; 0}} %** dans le risqué, le reste à l'abri. Octave, avec A = 2, irait à {{= 0.035/0.02*100 ; 0}} % : il emprunterait.

::: remember
Deux décisions distinctes. **Quel** portefeuille risqué ? Une question de calcul, la même réponse pour tous. **Combien** en prendre ? Une question de personne. C'est le **théorème de séparation** (*two-fund separation*).
:::

### À l'examen

{{drill:ch086}}

::: summary
- Averse au risque : A > 0. **U = E(r) − ½Aσ²**, en décimales.
- Courbe d'indifférence : même utilité ; plus raide = plus peureux.
- **CAL** : droite entre le sans-risque et un portefeuille risqué ; pente = Sharpe.
- Portefeuille optimal : point de contact entre CAL et courbe d'indifférence.
- Séparation : le « quoi » est commun, le « combien » est personnel.
:::
