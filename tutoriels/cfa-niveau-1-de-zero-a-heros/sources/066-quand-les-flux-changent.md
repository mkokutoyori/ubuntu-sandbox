## Quand les flux bougent aussi

La duration modifiée suppose que les flux sont **gravés**. Mais une obligation *callable* peut disparaître du jour au lendemain, si les taux baissent. Ses flux dépendent des taux ! Il faut donc un autre instrument.

### La duration effective

On ne fait plus bouger le rendement **de l'obligation**, mais la **courbe de référence**, et l'on recalcule le prix avec un **modèle** qui tient compte des options :

$$ EffDur = \frac{PV_- - PV_+}{2 \times \Delta \text{courbe} \times PV_0} $$

$$ EffCon = \frac{PV_- + PV_+ - 2PV_0}{(\Delta \text{courbe})^2 \times PV_0} $$

La forme ne change pas. Ce qui change : le Δ porte sur la **courbe**, et PV~+~, PV~−~ viennent d'un modèle.

::: question
Pourquoi le rendement de l'obligation ne suffit-il plus ?
:::

Parce qu'elle n'en a pas **un** bien défini : selon la date de rachat, tout change. Pour une obligation à options, le YTM est une fiction.

### Deux animaux étranges

<figure><img src="figures/callable-putable.svg" alt="Prix d'obligations callable, putable et simple"/><figcaption>La callable plafonne quand les taux baissent ; la putable a un plancher quand ils montent</figcaption></figure>

**La *callable*.** Les taux baissent, une obligation simple s'envole. La *callable*, non : personne ne paie 115 un titre qui sera racheté 102. Son prix **plafonne**. Sa duration effective se **réduit**, et sa convexité devient **négative** : elle gagne peu à la baisse, perd beaucoup à la hausse. Le pire des deux mondes ; c'est pour cela qu'elle rapporte plus.

**La *putable*.** Les taux montent, le porteur la rend à 100. Son prix a un **plancher**. Sa duration se réduit aussi, et sa convexité reste **positive**.

::: remember
Une option **réduit** toujours la duration effective, par rapport à la même obligation sans option. *Callable* : quand les taux sont **bas**. *Putable* : quand ils sont **hauts**.
:::

Exemple. Une *callable* vaut 101,06. La courbe monte de 25 pb : 99,05. Elle baisse de 25 pb : 102,89.

{{let ed = (102.89-99.05)/(2*0.0025*101.06)}}
{{let ec = (102.89+99.05-2*101.06)/(0.0025**2*101.06)}}
- EffDur = (102,89 − 99,05) ÷ (2 × 0,0025 × 101,06) = **{{= ed ; 2}}**
- EffCon = (102,89 + 99,05 − 202,12) ÷ (0,0025² × 101,06) = **{{= ec ; 0}}**

Si la courbe monte de 1 % : −{{= ed ; 2}} + ½ × ({{= ec ; 0}}) × 0,01² × 100 = **{{= -ed+0.5*ec*0.0001*100 ; 2}} %**. Ici, la convexité **aggrave** la perte.

Et si elle baisse de 1 % ? +{{= ed ; 2}} + ½ × ({{= ec ; 0}}) × 0,01² × 100 = **+{{= ed+0.5*ec*0.0001*100 ; 2}} %**. Mettez les deux résultats côte à côte : pour un même mouvement, on perd {{= ed-0.5*ec*0.0001*100 ; 2}} et l'on gagne seulement {{= ed+0.5*ec*0.0001*100 ; 2}}. Une obligation simple ferait l'inverse. Voilà ce que veut dire « convexité négative », sans formule : les surprises vous coûtent plus qu'elles ne vous rapportent.

### Et si la courbe se tord ?

Une courbe peut monter d'un bloc (**parallèle**), se **redresser** (*steepen*), s'**aplatir** (*flatten*) ou se **bomber** (*butterfly*).

La **duration par taux clé** (*key rate duration*, *partial duration*) mesure la sensibilité à **un seul point** de la courbe, les autres restant fixes. Leur somme donne la duration effective. Un profil, au lieu d'une moyenne.

Si vous avez déjà calculé un gradient, vous êtes chez vous. La duration effective est la dérivée du prix quand **toutes** les variables avancent ensemble ; les durations par taux clé sont les dérivées **partielles**, une par échéance. Pour estimer l'effet d'une déformation, on multiplie chaque duration par la variation de **son** taux, on change le signe, et l'on additionne.

| Portefeuille | 2 ans | 5 ans | 10 ans | 30 ans | Total |
|--------------|:---:|:---:|:---:|:---:|:---:|
| **Concentré** (*bullet*) | 0 | 0,5 | 6,0 | 0 | 6,5 |
| **Haltères** (*barbell*) | 1,2 | 0 | 0 | 5,3 | 6,5 |

Même duration. Si le taux à 30 ans monte seul de 0,5 % : le premier ne perd rien ; le second perd 5,3 × 0,5 = **{{= 2.65 ; 2}} %**. La moyenne cachait tout.

Un cas plus réaliste : la courbe se **redresse**. Le taux à 2 ans baisse de 0,3 %, celui à 10 ans monte de 0,1 %, celui à 30 ans de 0,4 %.

- Concentré : −6,0 × 0,1 = **−0,60 %**.
- Haltères : −1,2 × (−0,3) − 5,3 × 0,4 = 0,36 − 2,12 = **{{= 0.36-2.12 ; 2}} %**.

Le petit gain sur le court terme ne compense pas la perte sur le long.

### Ce que disent les données

Tout ce qui précède est de la duration **analytique** (*analytical*) : une formule. La duration **empirique** (*empirical*) se mesure sur le passé, par régression du rendement de l'obligation sur la variation des taux d'État.

Pour une obligation d'État, les deux se valent. Pour du *high yield*, non. Quand l'économie panique, les taux d'État **baissent** (tout le monde s'y réfugie), et les marges de crédit **montent**. Les deux effets se combattent, et la duration empirique est bien plus **petite** que l'analytique.

La leçon dépasse la finance : un modèle dérivé d'une seule cause se trompe quand deux causes sont corrélées.

### À l'examen

{{drill:ch066}}

::: summary
- Options cachées → **duration effective**, avec un choc sur la **courbe de référence**.
- *Callable* : plafond, convexité **négative** à taux bas. *Putable* : plancher, convexité positive.
- L'option réduit la duration effective.
- **Taux clés** : sensibilité à chaque point ; leur somme = duration effective.
- **Empirique** < analytique pour une obligation risquée, car taux et marges bougent en sens contraires.
:::
