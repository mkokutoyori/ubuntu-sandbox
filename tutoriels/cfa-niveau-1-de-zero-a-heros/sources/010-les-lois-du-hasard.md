## Les lois du hasard

Vous savez générer un nombre au hasard. Mais **selon quelle loi** ? `random()` donne une loi uniforme. Les rendements, les défauts, les prix en suivent d'autres. Une loi de probabilité est un **type** : elle dit quelles valeurs sont possibles, et à quelle fréquence.

### Quatre nombres pour décrire une loi

On résume une loi par ses **moments** :

1. la **moyenne** : où est le centre ;
2. la **variance** : quelle largeur ;
3. l'**asymétrie** (*skewness*) : de quel côté penche-t-elle ;
4. l'**aplatissement** (*kurtosis*) : quelle épaisseur ont ses queues.

### Lois discrètes : on compte

**Uniforme discrète.** Un dé : six résultats, chacun à 1/6.

**Bernoulli**, puis **binomiale**. Un essai réussit avec une probabilité p. Combien de réussites en n essais indépendants ?

$$ P(X = x) = \frac{n!}{x!\,(n-x)!}\; p^x (1-p)^{n-x} $$

Moyenne : np. Variance : np(1 − p).

Salomé détient 10 obligations d'entreprises fragiles. Chacune a 5 % de chances de faire défaut. Probabilité d'en perdre exactement une : 10 × 0,05 × 0,95^9^ = **{{= binomialMass(10,1,0.05)*100 ; 1}} %**. D'en perdre au moins une : 1 − 0,95^10^ = **{{= (1-0.95**10)*100 ; 1}} %**.

::: warning
Ces calculs supposent les défauts **indépendants**. Or les entreprises coulent ensemble, quand l'économie va mal. Cette hypothèse oubliée a coûté des centaines de milliards en 2008.
:::

La binomiale sert aussi à modéliser un prix qui monte ou descend à chaque pas : c'est l'**arbre binomial** du chapitre 7, prolongé.

### Lois continues : on mesure

**Uniforme continue** : toutes les valeurs entre a et b sont aussi probables. La probabilité de tomber entre c et d est (d − c) ÷ (b − a).

**Normale** (*normal distribution*). La cloche. Deux paramètres suffisent : la moyenne μ et l'écart type σ. Asymétrie nulle, kurtosis de 3.

::: remember
- environ **68 %** des valeurs à moins de 1 écart type de la moyenne ;
- environ **90 %** à moins de 1,65 ;
- environ **95 %** à moins de 1,96 ;
- environ **99 %** à moins de 2,58.
:::

Ces nombres sont à connaître par cœur, comme des numéros de port.

Pour n'avoir qu'une seule table, on **standardise** : combien d'écarts types me séparent de la moyenne ?

$$ z = \frac{X - \mu}{\sigma} $$

Un portefeuille rapporte 8 % en moyenne, avec un écart type de 12 %. Probabilité de perdre de l'argent : z = (0 − 8) ÷ 12 = −0,67. La table donne N(−0,67) = **{{= N(-0.67)*100 ; 1}} %**. Une année sur quatre. Mieux vaut prévenir Camille **avant**.

Une combinaison de variables normales (conjointement normales) est encore normale. C'est ce qui rend la loi si commode pour les portefeuilles : il suffit de connaître les moyennes, les variances et les **corrélations** de chaque paire.

### Le risque de rater sa cible

{{let sa = (9-4)/10}}
{{let sb = (13-4)/20}}
Une fondation doit gagner au moins **4 %** par an. Deux portefeuilles :

| | Rendement attendu | Écart type | (R − 4) ÷ σ |
|---|:---:|:---:|:---:|
| A | 9 % | 10 % | {{= sa ; 2}} |
| B | 13 % | 20 % | {{= sb ; 2}} |

La dernière colonne est le **ratio de Roy** (*safety-first ratio*) : combien d'écarts types de marge avant la cible. Le plus grand gagne : **A**. Sa probabilité d'échouer est N(−{{= sa ; 2}}) = **{{= N(-sa)*100 ; 1}} %**, contre {{= N(-sb)*100 ; 1}} % pour B. B rapporte plus en moyenne, et déçoit plus souvent.

### La loi lognormale : les prix ne descendent pas sous zéro

Un rendement continu peut suivre une loi normale. Un **prix**, non : il ne peut pas être négatif. Mais si le rendement continu est normal, le prix est l'exponentielle d'une normale. C'est la loi **lognormale** (*lognormal distribution*) : bornée à zéro, et étirée vers la droite.

```python
import random
from math import exp
random.seed(7)
prix = sorted(24 * exp(random.gauss(0.05, 0.40)) for _ in range(20000))
print("minimum :", round(prix[0], 2), "| médiane :", round(prix[10000], 2),
      "| moyenne :", round(sum(prix) / 20000, 2), "| maximum :", round(prix[-1], 2))
```

{{output}}

La moyenne dépasse la médiane : asymétrie positive. Aucun prix négatif.

La volatilité grandit avec la **racine du temps** : σ~T~ = σ × √T. Une volatilité quotidienne de 1,2 % donne, sur 250 jours de bourse, 1,2 × √250 = **{{= 1.2*sqrt(250) ; 1}} %** par an. Cela suppose des jours indépendants et de même loi.

::: question
Pourquoi une racine ?
:::

Parce que ce sont les **variances** qui s'additionnent. 250 jours font 250 fois la variance, donc √250 fois l'écart type. Les hausses et les baisses se compensent en partie.

### Student, khi-deux, F : les lois des tests

Trois cousines serviront dans deux chapitres :

- **t de Student** : une cloche aux queues plus épaisses. Un seul paramètre, les **degrés de liberté** (*degrees of freedom*). Plus ils sont nombreux, plus elle ressemble à la normale. On l'utilise quand on **estime** l'écart type ;
- **khi-deux** (*chi-square*) : la loi d'une somme de carrés. Jamais négative. Pour tester **une variance** ;
- **F** : un rapport de deux khi-deux. Jamais négative. Pour comparer **deux variances**, et juger une régression.

### À l'examen

{{drill:ch010}}

::: summary
- Binomiale : moyenne np, variance np(1 − p), essais **indépendants**.
- Normale : 68 % à ±1σ, 90 % à ±1,65σ, 95 % à ±1,96σ, 99 % à ±2,58σ. On standardise avec z.
- **Ratio de Roy** = (R − seuil) ÷ σ : le plus grand gagne.
- Rendements continus **normaux** → prix **lognormaux**, jamais négatifs, étirés à droite.
- Volatilité : × √T. Variance : × T.
- Student : queues épaisses, tend vers la normale. Khi-deux et F : jamais négatives.
:::
