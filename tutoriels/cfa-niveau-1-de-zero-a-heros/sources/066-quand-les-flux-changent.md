## Quand les flux dépendent des taux

Vous possédez une obligation rachetable à 102. Les taux baissent fortement. D'après le chapitre précédent, son prix devrait s'envoler. Vous appelez un négociant : il vous en propose 102,50, pas un centime de plus. Pourquoi ? Parce que tout le monde sait que l'émetteur va la rembourser à 102 d'un jour à l'autre.

La duration modifiée suppose que les paiements sont fixés pour toujours. Ici, ils dépendent des taux eux-mêmes. Il nous faut donc un outil un peu différent. Ce chapitre le présente, puis s'occupe du second problème laissé ouvert : que faire quand tous les taux ne bougent pas ensemble ?

### La duration effective

Comment mesurer la sensibilité d'une obligation rachetable ? Le rendement à l'échéance ne nous aide plus : selon que l'on suppose un rachat dans un an, dans trois ans ou jamais, il change.

On procède donc ainsi. On prend la **courbe des taux de référence**, par exemple celle de l'État. On la descend un peu, puis on la monte un peu. À chaque fois, un modèle informatique calcule le prix de l'obligation en tenant compte de la décision de l'émetteur. Enfin, on applique la même formule que précédemment :

$$ EffDur = \frac{PV_- - PV_+}{2 \times \Delta \text{courbe} \times PV_0} \qquad EffCon = \frac{PV_- + PV_+ - 2PV_0}{(\Delta \text{courbe})^2 \times PV_0} $$

Ce sont la **duration effective** et la **convexité effective** (*effective duration*, *effective convexity*). Deux choses ont changé : on déplace la courbe de référence et non le rendement de l'obligation, et les prix viennent d'un modèle.

### Comment se comporte une obligation à option

<figure><img src="figures/callable-putable.svg" alt="Prix d'obligations callable, putable et simple"/><figcaption>L'obligation rachetable plafonne quand les taux baissent ; l'obligation remboursable à la demande a un plancher quand ils montent</figcaption></figure>

**L'obligation rachetable** (*callable*), à gauche du dessin : quand les taux baissent, son prix bute sur un **plafond**, puisque l'émetteur va la rembourser. Elle ne réagit presque plus. Sa duration effective est donc devenue petite.

**L'obligation remboursable à la demande** (*putable*), à droite : quand les taux montent, son prix s'arrête sur un **plancher**, puisque le porteur peut la rendre et récupérer son argent. Là aussi, elle réagit peu.

::: remember
Une option réduit la duration effective, par rapport à la même obligation sans option. Pour une *callable*, l'effet se voit surtout quand les taux sont **bas**. Pour une *putable*, quand ils sont **hauts**.
:::

La *callable* a un second défaut. Prenons des chiffres. Elle vaut 101,06. Si la courbe monte de 0,25 point, elle vaut 99,05. Si la courbe baisse de 0,25 point, elle vaut 102,89.

{{let ed = (102.89-99.05)/(2*0.0025*101.06)}}
{{let ec = (102.89+99.05-2*101.06)/(0.0025**2*101.06)}}
- Duration effective : (102,89 − 99,05) ÷ (2 × 0,0025 × 101,06) = **{{= ed ; 2}}**.
- Convexité effective : (102,89 + 99,05 − 202,12) ÷ (0,0025² × 101,06) = **{{= ec ; 0}}**.

La convexité est **négative** ! Voyons ce que cela signifie pour un mouvement d'un point.

- Les taux **montent** de 1 point : −{{= ed ; 2}} + ½ × ({{= ec ; 0}}) × 0,01² × 100 = **{{= -ed+0.5*ec*0.0001*100 ; 2}} %**.
- Les taux **baissent** de 1 point : +{{= ed ; 2}} + ½ × ({{= ec ; 0}}) × 0,01² × 100 = **+{{= ed+0.5*ec*0.0001*100 ; 2}} %**.

On perd {{= ed-0.5*ec*0.0001*100 ; 2}} dans un sens et l'on ne gagne que {{= ed+0.5*ec*0.0001*100 ; 2}} dans l'autre. Une obligation simple fait le contraire. Voilà pourquoi l'investisseur exige un rendement plus élevé.

### Quand la courbe se déforme

Passons au second problème. Supposons que l'État paie aujourd'hui 3 % à 2 ans, 4 % à 10 ans et 4,5 % à 30 ans. Demain, chacun de ces taux peut suivre son propre chemin.

- Le taux à 2 ans reste à 3 %, celui à 30 ans passe à 5 %. L'écart entre les deux grandit : la courbe se **redresse** (*steepen*).
- Le taux à 2 ans passe à 4 %, celui à 30 ans ne bouge pas. L'écart diminue : la courbe s'**aplatit** (*flatten*).
- Les taux à 2 et à 30 ans ne bougent pas, celui à 10 ans passe à 4,4 %. La courbe se **bombe** au milieu. Elle peut aussi se creuser. On parle de *butterfly*, « papillon », à cause de ses deux ailes et de son corps.

Une perte annoncée « pour un point de hausse » ne dit donc rien de ces trois cas.

Comparons deux portefeuilles qui ont la même duration, 6,5. Le premier est **concentré** (*bullet*) : presque tout est placé autour de 10 ans. Le second ressemble à une **haltère** (*barbell*) : un peu de très court, beaucoup de très long, rien au milieu.

Au lieu d'une seule duration, calculons-en une par échéance : de combien varie le portefeuille si **un seul** taux bouge d'un point, les autres restant fixes ? C'est la **duration par taux clé** (*key rate duration*, ou *partial duration*).

| Portefeuille | 2 ans | 5 ans | 10 ans | 30 ans | Somme |
|--------------|:---:|:---:|:---:|:---:|:---:|
| Concentré | 0 | 0,5 | 6,0 | 0 | 6,5 |
| Haltère | 1,2 | 0 | 0 | 5,3 | 6,5 |

La somme redonne la duration effective. Mais le détail est bien plus instructif.

Supposons que seul le taux à 30 ans monte, de 0,5 point. Le portefeuille concentré ne perd rien. L'haltère perd 5,3 × 0,5 = **{{= 2.65 ; 2}} %**.

Autre exemple : la courbe se redresse. Le taux à 2 ans **baisse** de 0,3 point, celui à 10 ans monte de 0,1, celui à 30 ans monte de 0,4. Pour chaque échéance, on multiplie la duration par la variation de son taux, on change le signe, et l'on additionne.

- Concentré : −6,0 × 0,1 = **−0,60 %**.
- Haltère : −1,2 × (−0,3) − 5,3 × 0,4 = 0,36 − 2,12 = **{{= 0.36-2.12 ; 2}} %**.

Même duration, même jour, résultats très différents. Si vous connaissez les dérivées partielles, c'est exactement cela : une dérivée par variable.

### La théorie face aux données

Tout ce que nous avons calculé vient de formules. On parle de duration **analytique** (*analytical duration*). On peut aussi regarder le passé : de combien le prix a-t-il réellement varié quand les taux d'État bougeaient ? On fait une régression (chapitre 15), et la pente donne la duration **empirique** (*empirical duration*).

Pour une obligation d'État, les deux se ressemblent. Pour une obligation très risquée, non. Pensez à un jour de panique. Tout le monde se réfugie vers les titres d'État, dont le taux **baisse** : cela devrait faire monter le prix de notre obligation. Mais on craint aussi des faillites, et la marge de crédit **augmente** : cela le fait baisser. Les deux effets se compensent en partie. Mesurée dans les données, l'obligation risquée paraît donc peu sensible aux taux d'État : sa duration empirique est **plus petite** que sa duration analytique.

### À l'examen

{{drill:ch066}}

Cette histoire de marge qui augmente nous amène à la question que nous repoussons depuis le début de la partie. Et si l'emprunteur ne payait pas ?

::: summary
- Obligation avec option → **duration effective** : on déplace la courbe de référence, un modèle recalcule les prix.
- *Callable* : prix plafonné et convexité **négative** quand les taux sont bas. *Putable* : prix plancher, convexité positive.
- Une option réduit la duration effective.
- Déformations de la courbe : redressement, aplatissement, papillon. On les mesure avec les **durations par taux clé** ; leur somme est la duration effective.
- Obligation risquée : duration **empirique** < duration analytique, car marges et taux d'État bougent souvent en sens contraires.
:::
