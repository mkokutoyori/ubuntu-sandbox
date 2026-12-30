## L'arbitrage : même contenu, même prix

Au marché, un étal vend les pommes 2 euros le kilo. L'étal d'en face les vend 3 euros. Vous achetez au premier, vous revendez à ceux qui allaient au second, et vous gagnez 1 euro par kilo sans prendre de risque. Mais vous ne serez pas seul longtemps. D'autres vous imitent : la demande fait monter le prix du premier étal, la concurrence fait baisser celui du second, et les deux prix finissent par se rejoindre.

Profiter ainsi de deux prix différents pour la même chose s'appelle faire un **arbitrage** : un gain sans mise et sans risque. Sur les marchés financiers, des milliers de programmes cherchent ces occasions en permanence. Elles disparaissent donc presque aussitôt.

En quoi cela nous aide-t-il ? Si l'arbitrage disparaît, c'est que deux choses équivalentes ont le même prix. On peut donc trouver le prix d'un produit compliqué en fabriquant une **copie** avec des produits simples dont on connaît déjà le prix. C'est une méthode très puissante, et nous allons l'utiliser trois fois.

### La règle de base

Vérifions d'abord que notre outil du chapitre 5, la valeur actuelle, respecte bien cette idée. Prenons deux placements, au taux de 8 %. Le placement A verse 100 euros dans un an et 200 dans deux ans. Le placement B verse 150 euros dans un an et 150 dans deux ans.

A vaut 100 ÷ 1,08 + 200 ÷ 1,08² = 264,06 euros. B vaut 150 ÷ 1,08 + 150 ÷ 1,08² = 267,49 euros. B vaut 3,43 euros de plus.

Regardons maintenant la différence entre les deux : par rapport à A, B donne 50 euros de plus la première année et 50 de moins la seconde. La valeur actuelle de cette différence est 50 ÷ 1,08 − 50 ÷ 1,08² = 3,43 euros. C'est le même nombre.

On a donc le droit de découper un placement en morceaux, de donner une valeur à chaque morceau, puis de tout additionner. On obtient toujours le même total. Cette propriété s'appelle l'**additivité des flux** (*cash flow additivity*). Un **flux** est simplement une somme d'argent qui entre ou qui sort à une date donnée.

::: remember
Deux ensembles de placements qui versent **exactement** les mêmes sommes aux mêmes dates doivent avoir le même prix aujourd'hui. Sinon, on achèterait le moins cher pour vendre le plus cher.
:::

### Première utilisation : deviner un taux futur

Vous voulez placer 100 euros pendant deux ans. Votre banque affiche deux taux : 3 % par an pour un placement d'un an, 4 % par an pour un placement de deux ans. Vous avez donc deux chemins.

- Chemin direct : vous bloquez votre argent deux ans à 4 %. Vous finirez avec 100 × 1,04² = 108,16 euros.
- Chemin en deux étapes : vous le placez un an à 3 %, vous récupérez 103 euros, puis vous les replacez pour un second an.

Le taux de la seconde année n'est pas encore connu. Mais supposons que la banque accepte de le fixer dès aujourd'hui, par contrat. À combien ce taux f doit-il être ? Les deux chemins partent du même endroit, arrivent à la même date et sont sans risque. Ils doivent donc donner la même somme :

$$ (1{,}04)^2 = (1{,}03)(1 + f) $$

On divise des deux côtés par 1,03 et on retire 1 : f = 1,04² ÷ 1,03 − 1 = **5,01 %**. Ce taux, qui s'appliquera plus tard mais que l'on déduit des taux d'aujourd'hui, s'appelle le **taux à terme implicite** (*implied forward rate*). « À terme » veut dire « à une date future convenue d'avance » ; « implicite » signifie que personne ne l'affiche, mais que les autres taux l'imposent.

::: question
Le placement sur deux ans rapporte 4 %. Pourquoi trouve-t-on 5 % et non 4 % ?
:::

Parce que 4 % est une moyenne sur les deux années. La première ne rapporte que 3 %, soit un point de moins que la moyenne. La seconde doit compenser, donc rapporter environ un point de plus.

Voyons ce qui se passerait si une banque affichait un autre taux, par exemple 5,5 % pour cette seconde année. Vous emprunteriez 100 euros pour deux ans à 4 %, et vous les placeriez un an à 3 %, puis un an à 5,5 %. À la fin, vous recevriez 103 × 1,055 = 108,66 euros et vous devriez rendre 108,16 euros. Il vous resterait 0,50 euro sans avoir sorti un centime. Avec un milliard au lieu de 100 euros, cela ferait des millions. Tout le monde s'y précipiterait, et la banque baisserait son taux.

### Deuxième utilisation : fixer aujourd'hui un taux de change futur

Le même raisonnement marche avec deux monnaies. Un euro s'échange aujourd'hui contre 1,10 dollar. On peut placer des euros à 2 % pendant un an, et des dollars à 5 %. Vous aurez besoin de dollars dans un an et vous voulez fixer dès maintenant le taux d'échange. Quel est le juste taux ?

Prenons 1 euro et suivons deux chemins.

- Je place mon euro à 2 %. Dans un an, j'ai 1,02 euro.
- Je change mon euro contre 1,10 dollar, que je place à 5 %. Dans un an, j'ai 1,10 × 1,05 = 1,155 dollar.

Dans les deux cas, je suis parti du même euro et je n'ai pris aucun risque. Dans un an, 1,02 euro et 1,155 dollar doivent donc se valoir. Pour 1 euro, cela fait 1,155 ÷ 1,02 = **1,1324 dollar**. C'est le **taux de change à terme**.

$$ F = S \times \frac{1 + r_{\text{prix}}}{1 + r_{\text{base}}} $$

S est le taux de change d'aujourd'hui et F le taux à terme. La monnaie de **base** est celle dont on prend une unité : ici l'euro, puisqu'on demande combien vaut **un euro**. La monnaie de **prix** est celle dans laquelle on répond, ici le dollar.

Observez le résultat. Le dollar rapporte 5 %, l'euro 2 %. Au taux à terme, un euro vaut plus de dollars qu'aujourd'hui, donc le dollar a perdu de la valeur. C'est logique : si l'on pouvait emprunter des euros à 2 %, les placer en dollars à 5 % et les rechanger au même taux, on gagnerait 3 % pour rien. La baisse prévue par le contrat annule exactement cet avantage.

::: remember
La monnaie dont le taux d'intérêt est le plus **élevé** vaut **moins** à terme. Le chapitre 24 reviendra sur ce calcul.
:::

### Troisième utilisation : le prix d'un droit

Voici maintenant un cas où la réponse surprend presque tout le monde.

Quelqu'un vous propose le contrat suivant : dans un an, vous aurez le **droit** d'acheter une action au prix de 50 euros. Si cela vous arrange, vous l'exercez. Sinon, vous ne faites rien. Ce droit s'appelle une **option d'achat** (*call*), et le prix convenu, 50 euros, est le **prix d'exercice**. Un droit sans obligation a de la valeur, puisqu'il ne peut pas vous nuire. Mais combien ?

Simplifions le monde. L'action vaut 40 euros aujourd'hui. Dans un an, elle vaudra soit 56 euros, soit 32 euros, et rien d'autre. Le taux sans risque est de 5 %.

Que vaudra votre droit dans un an ? Si l'action est à 56, vous l'achetez 50 et la revendez 56 : le droit vaut 6 euros. Si elle est à 32, personne ne paierait 50 pour une action à 32 : le droit vaut 0.

On serait tenté de se demander quelle est la probabilité que l'action monte. Faisons autrement, avec la méthode de la copie. Essayons de fabriquer un placement **sans risque** qui contient cette option. Celui qui vous a vendu l'option perd 6 euros si l'action monte. S'il possède aussi un peu de l'action, il gagne quand elle monte. En choisissant bien la quantité, les deux effets doivent pouvoir s'annuler.

Appelons h le nombre d'actions qu'il possède. Si l'action monte, il a 56h − 6. Si elle baisse, il a 32h. On veut que ce soit égal :

$$ 56h - 6 = 32h \quad\Rightarrow\quad h = \frac{6-0}{56-32} = 0{,}25 $$

h est l'écart entre les deux valeurs de l'option, divisé par l'écart entre les deux valeurs de l'action. On l'appelle le **ratio de couverture** (*hedge ratio*), car **se couvrir** signifie se protéger contre un risque.

Vérifions. Avec un quart d'action, il possède 0,25 × 56 − 6 = 8 euros si l'action monte, et 0,25 × 32 = 8 euros si elle baisse. Le résultat est certain. Or une somme certaine dans un an s'actualise au taux sans risque : elle vaut aujourd'hui 8 ÷ 1,05 = 7,62 euros.

Il reste à trouver le prix de l'option, que nous appelons c. Avançons en trois temps.

1. **Ce qu'il débourse aujourd'hui.** Il achète un quart d'action : 0,25 × 40 = 10 euros. Mais il a vendu l'option et reçu c. Il sort donc de sa poche 10 − c.
2. **Ce que cela lui donne.** Dans un an, 8 euros, de façon certaine.
3. **Ce que cela devrait coûter.** Quelqu'un d'autre peut obtenir ces mêmes 8 euros certains d'une façon bien plus simple : placer 7,62 euros à 5 %.

Deux façons d'obtenir exactement la même chose doivent coûter le même prix. Donc 10 − c = 7,62, et c = **2,38 euros**. Voilà le prix du droit.

Pour vous en convaincre, imaginez que l'option se vende 3 euros. Le montage ne coûterait plus que 10 − 3 = 7 euros et rapporterait toujours 8 euros certains, soit plus de 14 % sans aucun risque. Tout le monde voudrait vendre des options à ce prix, et il baisserait. À 2 euros, ce serait l'inverse : tout le monde voudrait en acheter, et le prix monterait. Il ne se stabilise qu'à 2,38 euros.

```python
hausse, baisse, prix, exercice, taux = 56, 32, 40, 50, 0.05
gain_h, gain_b = max(hausse - exercice, 0), max(baisse - exercice, 0)
h = (gain_h - gain_b) / (hausse - baisse)
certain = h * baisse - gain_b
print("h =", h, " prix du call =", round(h * prix - certain / (1 + taux), 4))
```

```text
h = 0.25  prix du call = 2.381
```

Relisez le calcul : à aucun moment nous n'avons utilisé la **probabilité** que l'action monte. Un optimiste convaincu qu'elle montera et un pessimiste convaincu du contraire doivent payer l'option au même prix. Pourquoi ? Parce que leurs opinions sont déjà contenues dans les 40 euros de l'action. L'option, elle, se fabrique à partir de cette action et d'un prêt. Son prix est le prix de ses ingrédients.

::: question
Dans la réalité, une action peut prendre bien plus de deux valeurs. Ce calcul sert-il à quelque chose ?
:::

Oui. On découpe l'année en petites étapes, et à chaque étape l'action monte ou baisse un peu. Avec assez d'étapes, on obtient toutes les valeurs possibles. Le principe reste le même : fabriquer une copie. Nous le ferons au chapitre 77.

### Ce qu'il faut retenir de la méthode

L'hypothèse qu'il ne reste pas de gain gratuit s'appelle l'**absence d'arbitrage** (*no-arbitrage condition*). Elle est précieuse, car elle évite d'avoir à prédire l'avenir. On ne demande pas « combien vaudra l'action ? », question à laquelle personne ne sait répondre, mais « combien coûte une copie ? », question à laquelle on répond par un calcul.

En pratique, acheter et vendre coûte un peu d'argent, et emprunter aussi. De petits écarts de prix peuvent donc subsister, trop petits pour payer les frais. L'absence d'arbitrage ne fixe pas toujours un prix au centime près, mais elle l'empêche de s'éloigner beaucoup.

### À l'examen

::: exam-question
**Question 1.** Le taux à un an est de 2,0 %, le taux à deux ans de 3,0 % par an. Quel est le taux à un an, dans un an ?

**A.** 2,50 %\
**B.** 0,98 %\
**C.** 4,01 %
:::

::: exam-question
**Question 2.** Une livre vaut 1,25 dollar. Les taux à un an sont de 4 % en livres et de 6 % en dollars. Quel est le cours à terme à un an, en dollars par livre ?

**A.** 1,2740\
**B.** 1,2264\
**C.** 1,2750
:::

::: exam-question
**Question 3.** Une action à 60 euros vaudra 75 ou 50 dans un an. Le taux sans risque est de 4 %. Que vaut un call de prix d'exercice 65 ?

**A.** 4,81\
**B.** 4,77\
**C.** 4,00
:::

::: exam-answer
**Question 1, réponse C** *(Q2)*. Deux ans à 3,0 % doivent rapporter autant qu'un an à 2,0 % suivi d'un an au taux cherché : 1,03² ÷ 1,02 − 1.

**A** : C'est la moyenne des deux taux, qui ne répond pas à la question.\
**B** : Il faut le carré : le placement direct dure deux ans.
:::

::: exam-answer
**Question 2, réponse A** *(Q2)*. 1,25 × 1,06 ÷ 1,04 : le taux de la devise de prix va au numérateur.

**B** : Les deux taux sont inversés.\
**C** : On ajoute l'écart de taux de 2 points, ce qui n'est qu'une approximation.
:::

::: exam-answer
**Question 3, réponse B** *(Q2)*. h = 10 ÷ 25 = 0,4 ; le portefeuille vaut 20 dans tous les cas ; 24 − 20 ÷ 1,04.

**A** : On a supposé une chance sur deux de hausse, que l'énoncé ne donne pas et dont on n'a pas besoin.\
**C** : On a oublié d'actualiser la valeur certaine.
:::

Dans ce chapitre, tout était certain ou le devenait après un montage. La plupart du temps, ce n'est pas possible : le risque reste. Pour en parler sérieusement, il faut d'abord savoir le mesurer. Commençons par le plus simple, en regardant le passé.

::: summary
- Un **arbitrage** est un gain sans mise et sans risque. Il disparaît vite, donc deux placements identiques ont le même prix.
- **Additivité** : la valeur d'un ensemble de flux est la somme des valeurs de chacun.
- Taux à terme : (1 + z~2~)² = (1 + z~1~)(1 + f). Si le taux à deux ans dépasse le taux à un an, f dépasse les deux.
- Change à terme : F = S × (1 + r~prix~) ÷ (1 + r~base~).
- Option à deux issues : h = écart des valeurs de l'option ÷ écart des prix de l'action. Le montage est certain, donc on actualise au taux **sans risque**.
- La probabilité de hausse n'intervient **pas** dans le prix de l'option.
:::
