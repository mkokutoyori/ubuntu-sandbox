## Estimer à partir d'un échantillon

Il existe 4 000 fonds d'actions sur le marché, et vous voulez connaître leur rendement moyen. Les examiner tous prendrait des mois. Vous en choisissez 36 et vous trouvez 7 %. Que pouvez-vous dire des 4 000 ? Certainement pas « leur moyenne est exactement 7 % » : avec 36 autres fonds, vous auriez trouvé 6,2 ou 8,1. Mais vous n'êtes pas non plus dans le noir complet.

La question de ce chapitre est donc : **de combien peut-on se tromper** quand on juge un ensemble d'après un morceau ? On appelle **population** l'ensemble complet (les 4 000 fonds) et **échantillon** le morceau étudié (les 36). Il faut d'abord choisir ce morceau correctement, puis mesurer l'erreur possible.

### Choisir l'échantillon

Une cuillère de soupe suffit pour savoir si toute la marmite est salée, à condition d'avoir remué. Tout l'art de l'échantillonnage consiste à remuer. Il y a trois bonnes façons de le faire.

La plus simple est le tirage **aléatoire simple** (*simple random*) : on met les 4 000 noms dans un chapeau et on en tire 36. Chaque fonds a la même chance d'être choisi.

Mais le hasard peut mal faire les choses : on pourrait tomber sur 30 petits fonds et 6 gros. Si l'on sait que la taille compte, on sépare d'abord les fonds en groupes (petits, moyens, gros), puis on tire dans **chaque** groupe, en respectant leur importance. C'est le tirage **stratifié** (*stratified random*). Il est plus précis pour le même nombre de fonds. Un gérant qui veut recopier un indice de 10 000 obligations en achetant seulement 500 d'entre elles procède ainsi.

Enfin, si les fonds sont dispersés dans cent villes et qu'il faut se déplacer, on tire au hasard cinq villes et l'on étudie les fonds qui s'y trouvent. C'est le tirage **en grappes** (*cluster*). Il coûte moins cher, mais il est moins précis, car les fonds d'une même ville peuvent se ressembler.

::: question
Quelle est la différence entre stratifié et en grappes ? Dans les deux cas, on fait des groupes.
:::

En stratifié, on prend **quelques membres de tous les groupes**. En grappes, on prend **quelques groupes** et l'on ignore complètement les autres.

Ces trois méthodes reposent sur le hasard, ce qui permettra de calculer l'erreur. Deux autres n'en dépendent pas : prendre ceux que l'on a sous la main (échantillon de **convenance**, *convenience*) ou laisser un expert choisir (échantillon de **jugement**, *judgmental*). Elles sont rapides, mais on ne peut pas savoir de combien elles se trompent.

### Quand la liste elle-même est fausse

On peut tirer parfaitement au hasard dans une mauvaise liste. Trois défauts reviennent sans cesse en finance.

Le premier : votre liste contient les fonds qui existent **aujourd'hui**. Mais les fonds qui ont fait de très mauvais résultats ont fermé, et ils n'y sont plus. Vous n'étudiez que les survivants, et leur moyenne est trop belle. C'est le **biais du survivant** (*survivorship bias*).

Le deuxième : pour tester une stratégie sur le passé, vous l'imaginez achetant une action le 1ᵉʳ janvier parce que le bénéfice de l'année précédente était excellent. Or ce bénéfice n'a été publié qu'en mars. En janvier, personne ne le connaissait. C'est le biais d'**anticipation** (*look-ahead bias*).

Le troisième : vous essayez 200 stratégies et vous présentez la meilleure. Avec autant d'essais, il est normal que quelques-unes aient eu de bons résultats par pur hasard. C'est la **fouille de données** (*data snooping*).

::: warning
Aucun calcul ne répare ces trois défauts. Avant d'admirer un résultat, demandez : qui manque dans cette liste ? savait-on cela à l'époque ? combien d'idées ont été essayées ?
:::

### Un résultat étonnant : le théorème central limite

L'échantillon est bien tiré. Combien sa moyenne peut-elle s'éloigner de la vraie ?

Faisons une expérience. Prenons un dé truqué dont cinq faces portent un 1 et la sixième un 10. Sa moyenne est (5 × 1 + 10) ÷ 6 = 2,5. Les résultats possibles, 1 ou 10, ne ressemblent pas du tout à une cloche. Lançons ce dé 36 fois et notons la **moyenne** des 36 lancers. Puis recommençons 5 000 fois, et regardons comment ces 5 000 moyennes se répartissent.

```python
import random
from statistics import mean, stdev
random.seed(1)
faces = [1, 1, 1, 1, 1, 10]
moyennes = [mean(random.choices(faces, k=36)) for _ in range(5000)]
m, s = mean(moyennes), stdev(moyennes)
part = sum(abs(x - m) < 1.96 * s for x in moyennes) / 5000
print("centre :", round(m, 2), "| écart type :", round(s, 2), "| à moins de 1,96 s :", part)
```

```text
centre : 2.51 | écart type : 0.57 | à moins de 1,96 s : 0.9562
```

Les moyennes se regroupent autour de 2,5, la vraie valeur. Et environ 95 % d'entre elles se trouvent à moins de 1,96 écart type : c'est la signature de la loi normale, vue au chapitre précédent. Le dé n'a rien d'une cloche, mais la moyenne de 36 lancers en suit une.

Ce n'est pas une coïncidence. C'est le **théorème central limite** (*central limit theorem*).

::: remember
Quelle que soit la forme de la population, pourvu que sa variance soit finie, la **moyenne** d'un échantillon assez grand suit à peu près une loi **normale**, centrée sur la vraie moyenne. En pratique, 30 observations suffisent en général.
:::

C'est une excellente nouvelle. Nous ne savons presque jamais comment une population est répartie. Grâce à ce théorème, nous pouvons quand même utiliser la loi normale pour raisonner sur sa moyenne.

### L'erreur standard

Il reste à connaître la largeur de cette cloche. Deux choses l'influencent. Si les fonds sont très différents les uns des autres, la moyenne de 36 d'entre eux variera beaucoup selon le tirage. Et plus on prend de fonds, plus les hasards se compensent. La formule combine les deux :

$$ s_{\bar X} = \frac{s}{\sqrt n} $$

s est l'écart type mesuré dans l'échantillon, n sa taille, et s~X̄~ l'écart type **de la moyenne**. On l'appelle l'**erreur standard** (*standard error*).

Vos 36 fonds ont un rendement moyen de 7 % et un écart type de 12 %. L'erreur standard est 12 ÷ √36 = 12 ÷ 6 = **2 %**. Si vous recommenciez avec 36 autres fonds, la moyenne changerait typiquement d'environ 2 points.

::: error
Confondre les 12 % et les 2 %. Les 12 % disent à quel point les fonds diffèrent **entre eux**. Les 2 % disent à quel point **la moyenne** est incertaine. Étudier plus de fonds réduit le second nombre. Le premier ne change pas : les fonds restent aussi différents qu'avant.
:::

La racine carrée a une conséquence pratique. Pour diviser l'erreur par 2, il ne suffit pas de doubler l'échantillon : il en faut **quatre fois** plus. La précision coûte de plus en plus cher.

### L'intervalle de confiance

Au lieu d'annoncer « 7 % », il est plus honnête de donner une fourchette. Nous savons que, dans 95 % des cas, la moyenne d'un échantillon tombe à moins de 1,96 erreur standard de la vraie valeur. Dans l'autre sens, la vraie valeur se trouve donc le plus souvent à moins de 1,96 erreur standard de notre moyenne : 7 ± 1,96 × 2, soit de **3,08 %** à **10,92 %**. C'est un **intervalle de confiance** (*confidence interval*) à 95 %.

$$ \bar X \pm (\text{facteur}) \times \frac{s}{\sqrt n} $$

Le facteur dépend de la confiance voulue : 1,65 pour 90 %, 1,96 pour 95 %, 2,58 pour 99 %. Plus on veut être sûr, plus la fourchette est large. On peut être certain à 100 % en annonçant « entre moins l'infini et plus l'infini », mais cela n'apprend rien à personne.

::: question
Ai-je le droit de dire : « il y a 95 % de chances que la vraie moyenne soit entre 3,08 et 10,92 » ?
:::

On l'entend souvent, mais ce n'est pas tout à fait exact. La vraie moyenne est un nombre fixe, que nous ignorons. C'est l'intervalle qui change d'un échantillon à l'autre. La formulation correcte est : « si je refaisais ce travail un grand nombre de fois, 95 % des intervalles obtenus contiendraient la vraie moyenne ».

### Quand on a peu de données : la loi de Student

Il y a un point que nous avons passé sous silence. La formule utilise s, l'écart type de l'échantillon, faute de connaître celui de la population. Quand l'échantillon est petit, s peut être assez faux lui-même. Il faut donc élargir la fourchette par prudence.

C'est le rôle de la loi **t de Student**, présentée au chapitre 10. On remplace 1,96 par un facteur un peu plus grand, lu dans la table avec n − 1 degrés de liberté.

Avec 16 fonds, on a 15 degrés de liberté et le facteur est **2,131**. L'erreur standard est maintenant 12 ÷ √16 = 3 %. L'intervalle devient 7 ± 2,131 × 3, soit de 0,61 % à 13,39 %. Il est si large que l'on ne peut presque rien conclure, et c'est une information en soi.

Quel facteur choisir ? Le raisonnement est le suivant. Si le véritable écart type σ est connu, on prend le facteur de la loi normale, z. S'il est estimé, ce qui est presque toujours le cas, on prend t. Avec un grand échantillon, les deux sont si proches que z est accepté. Enfin, si l'échantillon est petit **et** que la population n'est pas normale, aucune des deux méthodes n'est valable, puisque le théorème central limite ne joue pas encore.

| Population | Écart type σ | Petit échantillon | n ≥ 30 |
|------------|---|:---:|:---:|
| normale | connu | z | z |
| normale | inconnu | t | t (z acceptable) |
| non normale | connu | aucune méthode | z |
| non normale | inconnu | aucune méthode | t (z acceptable) |

### Quand il n'y a pas de formule : retirer dans l'échantillon

L'erreur standard d'une moyenne a une formule. Mais celle d'une **médiane** ? Il n'y en a pas de simple. On peut alors laisser l'ordinateur faire l'expérience.

L'idée est de traiter l'échantillon comme s'il était la population. On y pioche 36 fonds au hasard, en remettant chaque fonds dans le chapeau après l'avoir tiré, de sorte que certains sortent deux fois et d'autres pas du tout. On calcule la médiane. On recommence 5 000 fois. L'écart type de ces 5 000 médianes donne une bonne idée de l'erreur standard. Cette méthode s'appelle le **bootstrap**, d'une expression anglaise qui évoque le fait de se soulever en tirant sur ses propres bottes.

Une méthode voisine, le **jackknife**, retire une observation à la fois : on calcule la médiane sans le premier fonds, puis sans le deuxième, et ainsi de suite. Il n'y a aucun tirage au hasard, donc on obtient toujours le même résultat.

### À l'examen

::: exam-question
**Question 1.** Un échantillon de 64 fonds a un rendement moyen de 6 % et un écart type de 16 %. Quel est l'intervalle de confiance à 95 % de la moyenne, avec la loi normale ?

**A.** 2,70 % à 9,30 %\
**B.** 2,08 % à 9,92 %\
**C.** −25,36 % à 37,36 %
:::

::: exam-question
**Question 2.** On veut diviser par trois l'erreur standard d'une moyenne. Par combien faut-il multiplier la taille de l'échantillon ?

**A.** 6\
**B.** 3\
**C.** 9
:::

::: exam-question
**Question 3.** Une étude mesure la performance de tous les fonds spéculatifs existant aujourd'hui, sur les dix dernières années. Quel biais est le plus certain ?

**A.** Le biais du survivant\
**B.** Le biais de convenance\
**C.** L'anticipation
:::

::: exam-answer
**Question 1, réponse B** *(Q5)*. L'erreur standard est de 16 ÷ √64 = 2 %. L'intervalle s'étend de 1,96 erreur standard de chaque côté : 6 ± 1,96 × 2.

**A** : Le facteur 1,65 donne un intervalle à 90 %.\
**C** : On a utilisé l'écart type des fonds, sans le diviser par √64.
:::

::: exam-answer
**Question 2, réponse C** *(Q5)*. L'erreur standard varie comme l'inverse de la racine de n.

**A** : La relation n'est pas proportionnelle : c'est une racine carrée.\
**B** : Cela ne diviserait l'erreur que par √3, soit 1,73.
:::

::: exam-answer
**Question 3, réponse A** *(Q5)*. Les fonds fermés entre-temps, souvent les plus mauvais, manquent à l'appel.

**B** : On étudie tous les fonds de la liste, pas ceux que l'on a sous la main.\
**C** : Rien n'indique que l'on utilise des données indisponibles à l'époque.
:::

Nous savons dire « 7 %, à 4 points près ». Il reste à en tirer une décision. Si un gérant affirme battre le marché, comment savoir si les données lui donnent raison ou s'il a simplement eu de la chance ?

::: summary
- Stratifié : quelques membres de **tous** les groupes. En grappes : **quelques** groupes seulement.
- Biais à reconnaître : survivant, anticipation, fouille de données.
- **Théorème central limite** : la moyenne d'un grand échantillon est à peu près normale, quelle que soit la population.
- **Erreur standard** = s ÷ √n. Quatre fois plus de données pour deux fois moins d'erreur.
- Intervalle de confiance : moyenne ± facteur × erreur standard.
- Écart type estimé : loi **t**, avec n − 1 degrés de liberté.
- **Bootstrap** : tirages avec remise dans l'échantillon. **Jackknife** : on retire une observation à la fois.
:::
