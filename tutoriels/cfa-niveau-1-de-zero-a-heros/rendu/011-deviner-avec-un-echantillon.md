## Deviner le tout avec un morceau

Vous voulez connaître le rendement moyen de 4 000 fonds. Les interroger tous prendrait des mois. Vous en tirez 36. Que peut-on dire des 4 000 à partir de 36 ? Beaucoup, à condition de dire aussi **de combien on peut se tromper**.

### Bien tirer son échantillon

- **Aléatoire simple** (*simple random*) : chaque fonds a la même chance.
- **Stratifié** (*stratified random*) : on fait des groupes homogènes (petits, moyens, gros), puis on tire dans chacun, en proportion. Plus précis à taille égale. Les fonds qui copient un indice obligataire de 10 000 titres font exactement cela.
- **En grappes** (*cluster*) : on tire des groupes entiers (cinq villes), puis on interroge tout le monde ou une partie dans ces groupes. Moins cher, moins précis.
- **De convenance** (*convenience*) : ceux que l'on a sous la main.
- **De jugement** (*judgmental*) : ceux que l'expert choisit.

Les trois premières méthodes sont **probabilistes** : on peut calculer l'erreur. Pas les deux dernières.

::: warning
Le tirage peut être parfait et la liste fausse. Trois biais à reconnaître :

- le **biais du survivant** (*survivorship bias*) : la liste ne contient que les fonds encore vivants. Les ratés ont disparu, la moyenne est trop belle ;
- l'**anticipation** (*look-ahead bias*) : on utilise une donnée qui n'était pas encore publiée à la date étudiée ;
- la **fouille de données** (*data snooping*) : on essaie 200 stratégies, on ne montre que la meilleure. Au seuil de 5 %, dix d'entre elles « marchent » par hasard.
:::

### Le théorème central limite

Voici le résultat le plus utile des statistiques.

::: remember
**Théorème central limite** (*central limit theorem*) : prenez une population de n'importe quelle forme, de moyenne μ et de variance σ² finie. La **moyenne** d'un échantillon de taille n assez grande (n ≥ 30 en pratique) suit à peu près une loi **normale**, de moyenne μ et de variance σ²/n.
:::

De n'importe quelle forme. C'est presque de la magie ; vérifions-la avec un dé truqué, très asymétrique.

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

Près de 95 % à moins de 1,96 écart type : la cloche est là, sortie d'un dé qui n'a rien d'une cloche.

### L'erreur standard

L'écart type de la moyenne d'échantillon s'appelle l'**erreur standard** (*standard error*) :

$$ \sigma_{\bar X} = \frac{\sigma}{\sqrt n} \qquad\text{ou, si } \sigma \text{ est inconnu,}\qquad s_{\bar X} = \frac{s}{\sqrt n} $$

Vos 36 fonds rapportent 7 % en moyenne, avec un écart type de 12 %. Erreur standard : 12 ÷ 6 = **2 %**.

- 12 % : la dispersion **des fonds** entre eux ;
- 2 % : l'incertitude sur **la moyenne**.

::: error
Confondre les deux. Ajouter des données ne réduit pas la dispersion des fonds. Cela réduit seulement votre ignorance de leur moyenne. Et la racine est cruelle : pour diviser l'erreur par 2, il faut **4 fois** plus de données.
:::

### L'intervalle de confiance

On ne donne pas un point, mais une fourchette (*confidence interval*) :

$$ \bar X \pm (\text{facteur}) \times \frac{s}{\sqrt n} $$

À 95 %, avec une loi normale : 7 ± 1,96 × 2, soit de **3,08 %** à **10,92 %**.

Plus on veut être sûr, plus l'intervalle s'élargit. « Je suis certain à 100 % que le rendement est entre −100 % et +∞ » est vrai, et inutile.

**Normale ou Student ?** Si l'on connaît le vrai σ, z. Si on l'estime avec s, ce qui est presque toujours le cas, **t** avec n − 1 degrés de liberté. Avec un grand échantillon, les deux se confondent.

Avec 16 fonds seulement, 15 degrés de liberté, le facteur passe de 1,96 à **2,131** : 7 ± 2,131 × 12 ÷ 4, soit de 0,61 % à 13,39 %. On ne peut même plus exclure une moyenne presque nulle.

| Population | σ | n petit | n ≥ 30 |
|------------|---|:---:|:---:|
| normale | connu | z | z |
| normale | inconnu | t | t (z acceptable) |
| non normale | connu | rien | z |
| non normale | inconnu | rien | t (z acceptable) |

::: question
« Il y a 95 % de chances que la vraie moyenne soit dans mon intervalle. » C'est correct ?
:::

Presque. La vraie moyenne ne bouge pas ; c'est l'intervalle qui change à chaque tirage. La phrase rigoureuse : « si je refaisais ce travail de nombreuses fois, 95 % de mes intervalles contiendraient la vraie moyenne ».

### Tirer dans l'échantillon lui-même

Et si l'on veut l'erreur standard d'une **médiane** ? Pas de formule simple. L'informaticien a une réponse : la force brute.

Le **bootstrap** : on tire **avec remise** n valeurs dans l'échantillon, on calcule la médiane, on recommence 5 000 fois. L'écart type de ces 5 000 médianes est l'erreur standard cherchée.

Son cousin, le **jackknife** : on retire une observation à la fois, on recalcule, n fois en tout. Pas de hasard, donc toujours le même résultat.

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
**Question 1, réponse B** *(Q5)*. L'erreur standard est de 16 ÷ 8 = 2 % ; 6 ± 1,96 × 2.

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

::: summary
- Stratifié : un peu de chaque groupe. En grappes : quelques groupes entiers.
- Biais : survivant, anticipation, fouille de données.
- **Central limite** : la moyenne d'un grand échantillon est presque normale, quelle que soit la population.
- **Erreur standard** = s ÷ √n. Quatre fois plus de données, deux fois moins d'erreur.
- Intervalle : moyenne ± facteur × erreur standard. σ inconnu → **t**, n − 1 degrés.
- Bootstrap : retirer avec remise. Jackknife : en enlever une à la fois.
:::
