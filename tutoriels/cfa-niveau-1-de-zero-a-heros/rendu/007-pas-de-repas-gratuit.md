## Pas de repas gratuit

Sur un étal, le kilo de pommes coûte 2 euros. Sur l'étal d'en face, 3 euros. Que faites-vous ? Vous achetez ici, vous vendez en face, jusqu'à ce que les prix se rejoignent. Ce geste s'appelle l'**arbitrage** : un gain **sans mise et sans risque**. Dans un marché surveillé par des milliers de programmes, il disparaît en quelques millisecondes.

De cette banalité, la finance tire l'un de ses outils les plus puissants.

### Le principe d'additivité

::: remember
**Additivité des flux** (*cash flow additivity*) : la valeur d'une somme de flux est la somme de leurs valeurs. Deux portefeuilles qui paient **exactement** la même chose, aux mêmes dates, doivent avoir le **même prix** aujourd'hui.
:::

En code : `pv(a + b) == pv(a) + pv(b)`. La valeur présente est **linéaire**. Et si deux objets ont le même comportement observable, ils doivent avoir le même prix.

Vérifions. Deux placements, au taux de 8 % :

| | Année 1 | Année 2 | Valeur aujourd'hui |
|---|:---:|:---:|:---:|
| A | 100 | 200 | 264,06 |
| B | 150 | 150 | 267,49 |
| B − A | +50 | −50 | 3,43 |

267,49 − 264,06 = 3,43. La différence des valeurs est la valeur de la différence. Trois applications en découlent, et toutes les trois tombent à l'examen.

### Première application : le taux à terme

Vous avez de l'argent pour deux ans. Deux chemins :

- **chemin 1** : placer directement deux ans, à 4 % par an ;
- **chemin 2** : placer un an à 3 %, puis replacer un an, à un taux fixé **dès aujourd'hui**, que l'on cherche.

Même point de départ, même point d'arrivée, aucun risque : même résultat, forcément.

$$ (1{,}04)^2 = (1{,}03)(1 + f) $$

d'où f = 1,04² ÷ 1,03 − 1 = **5,01 %**. C'est le **taux à terme implicite** (*implied forward rate*), noté souvent *1y1y* : « un an, dans un an ».

::: question
Pourquoi 5 % et non 4 % ?
:::

Parce que la première année ne rapporte que 3. Pour que la moyenne arrive à 4, la seconde doit se rattraper et rapporter **plus** que 4. Comme une note de 12 qui doit être compensée par un 16 pour avoir 14 de moyenne.

Et si une banque proposait 5,5 % pour ce second an ? Empruntez deux ans à 4 %, placez un an à 3 %, puis un an à 5,5 %. Pour 100 euros, vous recevez 108,66 et rendez 108,16. Gain de 0,50 euro, sans mise. Tout le monde s'y jette ; le taux redescend à 5,01 %.

### Deuxième application : le change à terme

Un euro s'échange contre 1,10 dollar. Le taux à un an est de 2 % en euros, de 5 % en dollars. À quel cours peut-on fixer aujourd'hui un échange dans un an ?

Deux chemins pour 1 euro :

- **chemin 1** : le placer en euros. On a 1,02 euro ;
- **chemin 2** : le changer en 1,10 dollar, placer à 5 %. On a 1,155 dollar.

Les deux doivent se valoir : 1,02 euro contre 1,155 dollar, soit **1,1324 dollar par euro**.

$$ F = S \times \frac{1 + r_{\text{prix}}}{1 + r_{\text{base}}} $$

La devise de **base** est celle dont on a une unité (ici l'euro) ; la devise de **prix** est celle qui sert à compter (ici le dollar).

::: remember
La devise au taux le plus **élevé** se déprécie **à terme**. Sinon, il suffirait d'emprunter à 2 et de placer à 5. Nous y reviendrons au chapitre 24.
:::

### Troisième application : le prix d'une option

Une **option d'achat** (*call*) donne le **droit**, et non l'obligation, d'acheter une action à un prix fixé. Une action vaut 40 euros. Dans un an, elle vaudra soit **56**, soit **32**. Combien vaut le droit de l'acheter 50 ? Le taux sans risque est de 5 %.

À l'arrivée, l'option vaut 6 si l'action est à 56 (vous achetez 50 ce qui vaut 56), et 0 si elle est à 32.

L'astuce : fabriquer un portefeuille **sans risque**. J'achète h actions, et je vends un call. Je veux la même valeur dans les deux cas :

$$ 56h - 6 = 32h \quad\Rightarrow\quad h = \frac{6-0}{56-32} = 0{,}25 $$

h est le **ratio de couverture** (*hedge ratio*). Avec 0,25 action, le portefeuille vaut 32 × 0,25 = **8,00** euros dans les deux cas. C'est certain ; il se compare donc à un placement sans risque, et vaut aujourd'hui 8,00 ÷ 1,05 = 7,62.

Or ce portefeuille a coûté 0,25 × 40 − c. Donc c = 10,00 − 7,62 = **2,38 euros**.

Relisez : à aucun moment nous n'avons parlé de la **probabilité** que l'action monte. Octave y voit 80 % de chances, Nadia 30 %. L'option vaut le même prix pour les deux. C'est l'un des résultats les plus surprenants de la finance, et nous le reprendrons au chapitre 76.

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

### Pourquoi tout le monde y tient

L'**absence d'arbitrage** (*no-arbitrage condition*) évite de prédire l'avenir. On ne demande pas « où sera l'action ? », mais « combien coûte une **copie** ? ». Remplacer une prévision par une copie : c'est le secret des chapitres sur les dérivés.

En pratique, des frais et des délais laissent de petits écarts. L'arbitrage n'est pas toujours possible, mais il **borne** les prix.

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
**Question 1, réponse C** *(Q2)*. 1,03² ÷ 1,02 − 1.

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

::: summary
- **Additivité** : mêmes flux, même prix. Sinon, arbitrage.
- Taux à terme : (1 + z~2~)² = (1 + z~1~)(1 + f). Courbe croissante : f > z~2~.
- Change à terme : F = S × (1 + r~prix~) ÷ (1 + r~base~).
- Option à deux états : h = écart des gains ÷ écart des prix, on construit un portefeuille certain, on actualise au taux **sans risque**.
- La probabilité de hausse n'intervient **pas**.
:::
