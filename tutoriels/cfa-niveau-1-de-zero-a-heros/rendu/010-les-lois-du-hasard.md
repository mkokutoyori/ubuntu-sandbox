## Les lois du hasard

Au chapitre précédent, nous avons décrit l'avenir de Merisier par trois scénarios. C'est commode, mais grossier : le rendement d'une action peut être de 4 %, de 4,1 % ou de −17,3 %. Comment décrire toutes ces possibilités et leurs chances sans écrire un tableau sans fin ?

On observe que beaucoup de phénomènes se ressemblent. Compter le nombre de clients qui ne remboursent pas, ou compter le nombre de pile en dix lancers, c'est le même genre de problème. Les mathématiciens ont donc rangé les phénomènes aléatoires par familles et trouvé pour chacune une formule qui donne la probabilité de chaque résultat. Une telle description s'appelle une **loi de probabilité**. Ce chapitre présente celles dont la finance a besoin, chacune à partir d'une question.

### Compter des réussites et des échecs : la loi binomiale

Une gérante possède 10 obligations d'entreprises fragiles. Pour chacune, il y a 5 % de chances qu'elle ne soit pas remboursée cette année. Quelle est la probabilité d'en perdre exactement une ?

Commençons par un cas particulier : la première n'est pas remboursée, et les neuf autres le sont. La première a une probabilité de 0,05. Chacune des autres a une probabilité de 0,95 d'être remboursée. Pour que tout cela arrive en même temps, on multiplie : 0,05 × 0,95^9^ = 0,0315.

Mais ce pourrait être la deuxième qui échoue, ou la troisième. Il y a dix possibilités, toutes de même probabilité. En tout : 10 × 0,05 × 0,95^9^ = **31,5 %**.

Une expérience qui n'a que deux issues, réussite ou échec, suit une loi de **Bernoulli**. Quand on répète n fois une telle expérience et que l'on compte les réussites, le total suit la loi **binomiale**. La formule généralise notre calcul :

$$ P(X = x) = \frac{n!}{x!\,(n-x)!}\; p^x (1-p)^{n-x} $$

p est la probabilité d'une « réussite » (ici, un non-remboursement : le mot est malheureux, mais c'est l'usage), n le nombre d'essais et x le nombre de réussites cherché. À droite, p^x^(1 − p)^n−x^ est la probabilité d'un cas particulier. La fraction compte le nombre de cas possibles ; n! (« factorielle n ») est le produit de tous les entiers de 1 à n. Pour x = 1 et n = 10, elle vaut bien 10. La calculatrice la donne avec `2nd` `nCr`.

Deux résultats à retenir : en moyenne, on compte n × p réussites, et la variance est n × p × (1 − p). Sur 10 obligations à 5 %, elle en perdra 0,5 par an en moyenne.

Une astuce maintenant. Quelle est la probabilité d'en perdre **au moins une** ? On pourrait additionner les cas 1, 2, 3 et ainsi de suite jusqu'à 10. Il est plus rapide de calculer le contraire : n'en perdre aucune, 0,95^10^. La réponse est donc 1 − 0,95^10^ = **40,1 %**.

::: warning
La formule suppose que les obligations sont **indépendantes** : la chute de l'une ne change pas les chances des autres. Or les entreprises ont tendance à avoir des difficultés au même moment, quand l'économie va mal. En 2008, beaucoup de calculs de risque reposaient sur une hypothèse de ce genre, et la réalité a été bien pire que les calculs.
:::

Pour être complet, il existe une loi encore plus simple : celle du dé. Chaque résultat a la même probabilité, 1/6. On l'appelle la loi **uniforme discrète**. « Discrète » signifie que l'on peut énumérer les valeurs possibles.

### Quand toutes les valeurs sont possibles

Un rendement ne se compte pas, il se mesure. Il peut prendre n'importe quelle valeur, avec autant de décimales que l'on veut. On parle alors de loi **continue**. La probabilité de tomber exactement sur 4,000000 % est nulle ; on demande donc toujours la probabilité de tomber **dans un intervalle**, entre 3 et 5 % par exemple.

La plus simple est l'**uniforme continue** : toutes les valeurs entre deux bornes a et b ont les mêmes chances. Si un métro passe toutes les 10 minutes et que vous arrivez au hasard, votre attente est uniforme entre 0 et 10. La probabilité d'attendre entre 2 et 5 minutes est (5 − 2) ÷ 10 = 30 %.

Mais la loi la plus importante est une autre.

### La loi normale

Mesurez la taille de mille personnes. Beaucoup sont proches de la moyenne, peu sont très petites ou très grandes, et la répartition est à peu près la même des deux côtés. Tracée, elle a la forme d'une cloche. On retrouve cette forme chaque fois qu'un résultat est la somme de très nombreuses petites influences indépendantes. C'est la **loi normale** (*normal distribution*).

Deux nombres la décrivent entièrement : sa moyenne, notée μ (« mu »), qui dit où est le sommet, et son écart type, noté σ (« sigma »), qui dit si la cloche est étroite ou large.

Elle a une propriété très pratique. Quelles que soient la moyenne et la largeur, la proportion de valeurs situées à moins d'un certain nombre d'écarts types est toujours la même.

::: remember
Dans une loi normale, on trouve environ :

- **68 %** des valeurs à moins de 1 écart type de la moyenne ;
- **90 %** à moins de 1,65 écart type ;
- **95 %** à moins de 1,96 écart type ;
- **99 %** à moins de 2,58 écarts types.

Ces nombres sont à connaître par cœur.
:::

Appliquons-les. Un portefeuille rapporte 8 % par an en moyenne, avec un écart type de 12 %. Dans environ 95 % des années, son rendement sera compris entre 8 − 1,96 × 12 = −15,5 % et 8 + 1,96 × 12 = 31,5 %. C'est une fourchette large, et il vaut mieux que Camille l'apprenne avant d'investir.

### Combien d'écarts types ? La variable z

Deuxième question sur le même portefeuille : quelle est la probabilité de **perdre** de l'argent, c'est-à-dire de faire moins de 0 % ?

Zéro se trouve 8 points sous la moyenne. Un écart type vaut 12 points. On est donc à 8 ÷ 12 = 0,67 écart type en dessous. Ce nombre d'écarts types se note z :

$$ z = \frac{X - \mu}{\sigma} $$

Ici, z = (0 − 8) ÷ 12 = −0,67. Le signe moins indique que l'on est sous la moyenne. Faire ce calcul s'appelle **standardiser**. L'intérêt est qu'une seule table suffit alors pour toutes les lois normales. Elle donne N(z), la probabilité d'être en dessous de z. On lit N(−0,67) = **25,1 %**. Ce portefeuille perd donc de l'argent environ une année sur quatre.

L'annexe C contient cette table. À l'examen, les valeurs nécessaires sont en général données dans l'énoncé.

Une dernière propriété explique le succès de la loi normale : si plusieurs actifs suivent ensemble une loi normale, un portefeuille qui les mélange en suit une aussi. Il suffit alors de connaître sa moyenne et son écart type pour tout calculer. Nous apprendrons à les trouver au chapitre 13.

### Choisir en évitant l'échec

Une fondation verse des bourses à des étudiants. Pour tenir ses promesses, elle a besoin de gagner au moins 4 % par an. Elle hésite entre deux portefeuilles. A rapporte 9 % en moyenne avec un écart type de 10 %. B rapporte 13 % en moyenne avec un écart type de 20 %. B rapporte plus. Mais lequel risque le moins de passer sous les 4 % ?

Appliquons ce que nous venons d'apprendre : à combien d'écarts types de la moyenne se trouve le seuil ? Pour A, (9 − 4) ÷ 10 = 0,50. Pour B, (13 − 4) ÷ 20 = 0,45. La marge de A est plus grande, en nombre d'écarts types. La probabilité d'échec est N(−0,50) = **30,9 %** pour A et 32,6 % pour B. La fondation choisit A.

$$ \text{ratio de Roy} = \frac{E(R_P) - R_L}{\sigma_P} $$

E(R~P~) est le rendement attendu du portefeuille, R~L~ le seuil à ne pas franchir et σ~P~ l'écart type. Ce **ratio de Roy** (*safety-first ratio*) mesure la marge de sécurité. On choisit le portefeuille pour lequel il est le plus **élevé**.

### Les prix ne descendent pas sous zéro : la loi lognormale

Peut-on utiliser la loi normale pour le **prix** d'une action ? Il y a un problème. Une cloche s'étend à l'infini des deux côtés, donc elle donne une petite probabilité à un prix de −5 euros. Or un prix négatif n'a pas de sens pour une action.

La solution vient des rendements continus du chapitre 3. Un rendement continu, lui, peut être aussi négatif que l'on veut. Si le rendement continu est r, le prix final est le prix de départ multiplié par e^r^, et une exponentielle est toujours positive. On suppose donc que le **rendement continu** suit une loi normale, et l'on en déduit la loi du prix. Elle s'appelle la loi **lognormale** (*lognormal distribution*), parce que le logarithme du prix est normal.

À quoi ressemble-t-elle ? Tirons 20 000 rendements normaux au hasard, et calculons les prix correspondants en partant de 24 euros.

```python
import random
from math import exp
random.seed(7)
prix = sorted(24 * exp(random.gauss(0.05, 0.40)) for _ in range(20000))
print("minimum :", round(prix[0], 2), "| médiane :", round(prix[10000], 2),
      "| moyenne :", round(sum(prix) / 20000, 2), "| maximum :", round(prix[-1], 2))
```

```text
minimum : 4.78 | médiane : 25.26 | moyenne : 27.37 | maximum : 111.91
```

Aucun prix n'est négatif, et le maximum est très loin. La courbe est bloquée à gauche par zéro et étirée vers la droite. C'est une asymétrie positive, comme le confirme la moyenne, plus élevée que la médiane.

### Le risque et la durée

La volatilité d'une action est de 1,2 % **par jour**. Quelle est-elle par an, sachant qu'il y a environ 250 jours de Bourse ? On est tenté de multiplier par 250, ce qui donnerait 300 %. C'est beaucoup trop.

La raison est que les bons et les mauvais jours se compensent en partie. Si les jours sont indépendants, ce sont les **variances** qui s'additionnent, pas les écarts types. En 250 jours, la variance est multipliée par 250. L'écart type, qui est sa racine, est donc multiplié par √250 :

$$ \sigma_T = \sigma \sqrt{T} $$

soit 1,2 × √250 = **19,0 % par an**. Retenez l'idée : quatre fois plus de temps, deux fois plus de volatilité.

### Trois lois pour trois nouvelles questions

La loi normale répond à une question précise : à quelle distance de la moyenne tombe un résultat, **quand on connaît déjà l'écart type** ? Dans les deux prochains chapitres, trois autres questions se poseront. Chacune a sa loi. Il suffit pour l'instant de savoir quelle question appelle quelle loi.

**« Je n'ai que six mois de données. »** On vous présente un fonds créé il y a six mois. Son écart type est inconnu : vous devez l'estimer à partir de six nombres, donc vous pouvez vous tromper de beaucoup. Il faut élargir la marge d'erreur. Avec la loi normale, 95 % des valeurs se trouvent à moins de 1,96 écart type de la moyenne. Avec six mois de données, on va jusqu'à 2,57 ; avec 31 mois, 2,04 suffit ; avec 121 mois, 1,98. Plus on a de données, plus on se rapproche de 1,96. La loi qui donne ces nombres s'appelle la loi **t de Student**. Elle ressemble à la loi normale, avec des queues plus épaisses. Sa forme dépend d'un nombre appelé **degrés de liberté** (*degrees of freedom*) : ici, le nombre de données moins un, soit 5, 30 et 120.

**« Ce gérant promet un risque de 3 %. Tient-il parole ? »** Cette fois, on ne s'interroge plus sur une moyenne, mais sur un écart type, donc sur une variance. Une variance se calcule en additionnant des carrés. La loi qui décrit une somme de carrés est celle du **khi-deux** (*chi-square*).

**« Ce fonds est-il plus risqué que cet autre ? »** On divise la variance du premier par celle du second. Un rapport de 1 signifie qu'ils sont aussi risqués l'un que l'autre. Mais un rapport de 1,3 peut-il venir du hasard ? La loi qui décrit un rapport de deux variances est la loi **F**.

Des carrés ne sont jamais négatifs. Le khi-deux et F ne prennent donc que des valeurs positives, contrairement à la loi normale et à celle de Student. Nous ferons les calculs des deux derniers exemples au chapitre 12.

### À l'examen

::: exam-question
**Question 1.** Un gérant bat son indice une année sur deux, par pur hasard. Quelle est la probabilité qu'il le batte au moins 4 années sur 5 ?

**A.** 3,1 %\
**B.** 15,6 %\
**C.** 18,8 %
:::

::: exam-question
**Question 2.** Le rendement d'un fonds suit une loi normale de moyenne 10 % et d'écart type 15 %. Dans quel intervalle tombe-t-il environ 95 % du temps ?

**A.** −19,4 % à 39,4 %\
**B.** −5,0 % à 25,0 %\
**C.** −28,7 % à 48,7 %
:::

::: exam-question
**Question 3.** Un investisseur veut au moins 3 % par an. Quel portefeuille choisir selon le critère de Roy ?

**A.** Rendement 8 %, écart type 8 %\
**B.** Rendement 5 %, écart type 4 %\
**C.** Rendement 12 %, écart type 16 %
:::

::: exam-question
**Question 4.** Pourquoi modélise-t-on souvent le prix d'une action par une loi lognormale ?

**A.** Elle suppose des rendements continus lognormaux.\
**B.** Elle n'admet aucune valeur négative.\
**C.** Elle est symétrique autour de sa moyenne.
:::

::: exam-answer
**Question 1, réponse C** *(Q4)*. Il y a 32 suites possibles de cinq années. Cinq d'entre elles contiennent quatre réussites et une en contient cinq : (5 + 1) ÷ 32.

**A** : C'est la probabilité de réussir les cinq années, et elle seule.\
**B** : On a oublié le cas des cinq années sur cinq.
:::

::: exam-answer
**Question 2, réponse A** *(Q4)*. Environ 95 % des valeurs se trouvent à moins de 1,96 écart type de la moyenne : 10 % ± 1,96 × 15 %.

**B** : Un seul écart type ne couvre que 68 % des cas environ.\
**C** : Avec 2,58 écarts types, on couvre environ 99 % des cas.
:::

::: exam-answer
**Question 3, réponse A** *(Q4)*. On divise la distance au seuil par l'écart type : (8 − 3) ÷ 8 = 0,625, le ratio le plus élevé des trois.

**B** : Ratio de 2 ÷ 4 = 0,50.\
**C** : Ratio de 9 ÷ 16 = 0,5625.
:::

::: exam-answer
**Question 4, réponse B** *(Q4)*. Un prix ne descend pas sous zéro, alors que la loi normale l'autoriserait.

**A** : Ce sont les prix qui sont lognormaux ; les rendements continus sont normaux.\
**C** : Elle est au contraire étirée vers la droite.
:::

Nous avons fait comme si la moyenne et l'écart type étaient connus. En réalité, on les estime à partir de quelques données. Peut-on se fier à une moyenne calculée sur trente-six observations ? C'est la question suivante.

::: summary
- **Binomiale** : nombre de réussites en n essais indépendants. Moyenne np, variance np(1 − p).
- « Au moins un » se calcule par le contraire : 1 − probabilité d'aucun.
- **Normale** : 68 % à ±1 écart type, 90 % à ±1,65, 95 % à ±1,96, 99 % à ±2,58.
- z = (valeur − moyenne) ÷ écart type : le nombre d'écarts types qui séparent de la moyenne.
- **Ratio de Roy** = (rendement attendu − seuil) ÷ écart type. On prend le plus élevé.
- Rendements continus normaux → prix **lognormaux** : jamais négatifs, étirés vers la droite.
- La variance est proportionnelle au temps ; l'écart type à sa **racine**.
- Student : queues épaisses, peu de données. Khi-deux : une variance. F : deux variances.
:::
