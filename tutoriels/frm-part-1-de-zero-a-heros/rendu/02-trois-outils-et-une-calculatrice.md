## Trois outils et une calculatrice

Hugo Delmas pose une calculatrice sur votre bureau, à côté d'un vieux paquet de biscuits. « Tout ce que tu feras ici tient là-dedans. Sauf les biscuits. »

Il exagère à peine. Trois idées reviennent dans presque tous les chapitres : **actualiser**, **composer**, et prendre une **exponentielle** ou un **logarithme**. Une heure passée ici vous en fera gagner vingt plus tard.

### Un euro demain vaut moins qu'un euro aujourd'hui

Vous placez 1 000 euros à 5 % par an. Dans un an, vous avez 1 050. Dans deux ans, 1 050 × 1,05 = 1 102,50. Les intérêts rapportent des intérêts : c'est la **capitalisation** (*compounding*).

Prenons le film à l'envers. On vous promet 1 050 euros dans un an. Combien cela vaut-il aujourd'hui ? 1 000. Cette opération s'appelle l'**actualisation** (*discounting*), et c'est la plus importante de tout le livre.

$$ FV = PV\,(1+r)^{n} \qquad PV = \frac{FV}{(1+r)^{n}} $$

*PV* est la valeur présente (*present value*), *FV* la valeur future (*future value*), *r* le taux par période, *n* le nombre de périodes.

::: remember
**La valeur d'un actif financier est la somme de ses flux futurs, actualisés.** Obligation, action, swap, prêt : c'est toujours cette phrase.
:::

Un exemple. Un prêt vous rapportera 300 dans un an, 300 dans deux ans et 300 dans trois ans. À 6 %, il vaut :

- 300 ÷ 1,06 = 283,02
- 300 ÷ 1,06² = 267,00
- 300 ÷ 1,06³ = 251,89

Total : **801,90**. Trois paiements de 300 ne font pas 900 : ils en valent une centaine de moins.

### Une, deux, douze fois par an

5 % par an, versés comment ? Une fois en décembre ? La moitié en juin ? Ce détail change le résultat. Si le taux annuel *r* est versé *m* fois par an :

$$ FV = PV\left(1+\frac{r}{m}\right)^{m\,n} $$

Regardez ce que deviennent 1 000 euros à 12 % en un an :

| Fréquence | Calcul | Résultat |
|-----------|--------|----------|
| annuelle | 1 000 × 1,12 | 1 120,00 |
| semestrielle | 1 000 × 1,06² | 1 123,60 |
| mensuelle | 1 000 × 1,01¹² | 1 126,83 |
| quotidienne | 1 000 × (1 + 0,12/365)³⁶⁵ | 1 127,47 |
| **continue** | 1 000 × e^0,12^ | 1 127,50 |

Plus on verse souvent, plus on gagne, mais de moins en moins. La limite existe : c'est la **capitalisation continue** (*continuous compounding*).

### Le nombre e

Cette limite fait apparaître un nombre célèbre, *e* ≈ 2,71828. N'en ayez pas peur : c'est seulement « ce que devient 1 euro placé un an à 100 %, si l'on verse les intérêts à chaque instant ».

$$ FV = PV\,e^{r\,n} \qquad PV = FV\,e^{-r\,n} $$

Pourquoi l'aimer ? Parce que les exponentielles **s'additionnent** : e^0,02^ × e^0,03^ = e^0,05^. Les calculs d'options deviennent simples. Presque tout le livre 4 du programme l'utilise.

Pour passer d'un taux composé *m* fois par an (*r~m~*) à un taux continu (*r~c~*), et inversement :

$$ r_c = m\,\ln\!\left(1+\frac{r_m}{m}\right) \qquad r_m = m\left(e^{r_c/m}-1\right) $$

Exemple : 8 % versés deux fois par an équivalent à 2 × ln(1,04) = **7,844 %** en continu.

::: warning
Une question du FRM précise **toujours** la composition du taux : *continuously compounded*, *semi-annual*, *annual*. Ces mots ne sont pas du décor. Deux des trois mauvaises réponses viennent souvent de quelqu'un qui ne les a pas lus.
:::

### Le logarithme, l'exponentielle à l'envers

Le **logarithme** *ln* répond à la question : « à quelle puissance faut-il élever *e* pour obtenir ce nombre ? » Comme e^0^ = 1, on a ln(1) = 0. Trois propriétés suffisent :

- ln(a × b) = ln(a) + ln(b) ;
- ln(a ÷ b) = ln(a) − ln(b) ;
- ln(1 + x) ≈ x, quand x est petit : ln(1,02) = 0,0198.

Il sert à mesurer un **rendement** (*return*). Une action passe de 100 à 103 :

- rendement **simple** : 103 ÷ 100 − 1 = 3 % ;
- rendement **logarithmique** : ln(103 ÷ 100) = 2,956 %.

Le second a une qualité rare : il **s'additionne** dans le temps. Lundi +2 %, mardi −1 %, mercredi +3 % : sur trois jours, +4 %, sans autre calcul.

### Le temps et la racine

Une action gagne 1 % lundi, perd 1 % mardi, regagne 1 % mercredi. En moyenne, elle ne va nulle part. Pourtant elle **bouge**, d'environ 1 % par jour. Cette ampleur habituelle des mouvements s'appelle la **volatilité** (*volatility*), notée σ, « sigma ». Nous la calculerons au chapitre 6 ; l'idée suffit pour l'instant.

De combien cette action s'écarte-t-elle de son point de départ en **deux** jours ? Il y a quatre histoires possibles, aussi probables l'une que l'autre :

| Jour 1 | Jour 2 | Total |
|:------:|:------:|:-----:|
| +1 % | +1 % | +2 % |
| +1 % | −1 % | 0 |
| −1 % | +1 % | 0 |
| −1 % | −1 % | −2 % |

Une fois sur deux, les jours se compensent. L'écart habituel est donc plus grand que 1 %, mais plus petit que 2 % : il vaut √2, soit environ 1,4 %. En quatre jours, on trouve √4 : **deux** fois l'écart d'un jour, et non quatre. C'est vrai si chaque jour est tiré au hasard, sans se souvenir de la veille.

$$ \sigma_{T} = \sigma_{1}\,\sqrt{T} $$

Une volatilité de 1 % par jour donne, sur une année de 252 jours de bourse, 1 % × √252 = **15,9 %**. C'est la **règle de la racine du temps** (*square root of time rule*). Les moyennes, elles, se multiplient par *T* tout court.

### La calculatrice en cinq gestes

Sur la BA II Plus :

| Besoin | Touches |
|--------|---------|
| puissance 1,06³ | 1.06 `y^x` 3 `=` |
| exponentielle e^0,05^ | .05 `2ND` `e^x` |
| logarithme ln(1,04) | 1.04 `LN` |
| racine de 10 | 10 `√x` |
| garder un résultat | `STO` 1, puis `RCL` 1 |

Et pour les flux réguliers, les cinq touches de la ligne financière : `N` (nombre de périodes), `I/Y` (taux par période, en %), `PV`, `PMT` (paiement), `FV`. On en donne quatre, on demande la cinquième avec `CPT`.

Retrouvons notre prêt : 3 `N`, 6 `I/Y`, 300 `PMT`, 0 `FV`, `CPT` `PV`. La machine affiche −801,90.

::: question
Pourquoi un signe moins ?
:::

La calculatrice raisonne en trésorerie : pour **recevoir** 300 par an, il faut **payer** la valeur présente aujourd'hui. Ce qui entre est positif, ce qui sort est négatif.

::: error
« J'ai vérifié trois fois, je trouve toujours autre chose que le livre. » Regardez le réglage `P/Y`, le nombre de paiements par an. La BA II Plus sort parfois du carton réglée sur 12. Mettez-le à **1** (`2ND` `P/Y` 1 `ENTER`), une fois pour toutes, et divisez vous-même les taux.
:::

Réglez aussi l'affichage sur **au moins cinq décimales** (`2ND` `FORMAT` 5 `ENTER`). En finance, l'arrondi trop précoce est un tueur silencieux.

### Comparer deux offres

Deux banques vous courtisent. La première offre 5,85 %, versés **chaque mois**. La seconde, 6 %, versés **une fois par an**. Laquelle choisir ?

On ne compare des taux qu'après les avoir mis dans la même unité. La plus commode est le **taux annuel effectif** (*effective annual rate*, EAR) : ce que l'on gagne réellement en un an.

$$ EAR = \left(1+\frac{r}{m}\right)^{m} - 1 $$

Première banque : (1 + 0,0585/12)¹² − 1 = **6,009 %**. Seconde : 6 %. La seconde est annoncée plus haut, et elle est pourtant battue, de très peu.

### La moyenne qui ment

Un fonds gagne 50 % la première année, et perd 40 % la seconde. « Cinq pour cent par an en moyenne ! » annonce la brochure. Faites le calcul avec 100 euros : 100 × 1,5 × 0,6 = **90**.

- La **moyenne arithmétique** (*arithmetic mean*) : (50 − 40) ÷ 2 = 5 %. Elle répond à : « que peut-on attendre d'**une** année ? »
- La **moyenne géométrique** (*geometric mean*) : √(1,5 × 0,6) − 1 = **−5,13 %** par an. Elle répond à : « à quel rythme mon argent a-t-il **grandi** ? »

La seconde est toujours inférieure ou égale à la première, et l'écart grandit avec la volatilité : environ σ²/2. Gardez ce σ²/2 dans un coin de votre tête. Il ressortira, sans prévenir, au chapitre 39.

### Cinq minutes d'échauffement

Calculatrice en main, sans regarder les réponses :

1. la valeur aujourd'hui de 10 000 euros reçus dans 7 ans, à 4 % annuel ;
2. la même, à 4 % **continu** ;
3. le taux annuel qui double une somme en 10 ans ;
4. le taux continu équivalent à 5 % versés chaque trimestre ;
5. la volatilité sur 10 jours, si elle est de 1,4 % par jour.

::: info
**Réponses.** 1 : 10 000 ÷ 1,04⁷ = 7 599,18. 2 : 10 000 e^−0,28^ = 7 557,84. 3 : 2^1/10^ − 1 = 7,18 %. 4 : 4 × ln(1,0125) = 4,969 %. 5 : 1,4 × √10 = 4,43 %.
:::

Cinq sur cinq ? Vous possédez déjà la moitié des gestes de l'examen. Une erreur ? Refaites-la maintenant : elle est gratuite aujourd'hui.

### À l'examen

::: exam-question
**Question 1.** Un taux de 6 %, composé deux fois par an, équivaut à quel taux composé en continu ?

**A.** 6,00 %\
**B.** 5,83 %\
**C.** 6,09 %\
**D.** 5,91 %
:::

::: exam-question
**Question 2.** Un placement rapporte +20 %, puis −10 %, puis +5 %. Quel est son rendement annuel moyen géométrique ?

**A.** 13,40 %\
**B.** 5,00 %\
**C.** 4,28 %\
**D.** 4,47 %
:::

::: exam-question
**Question 3.** Une banque affiche un taux de 8 %, composé chaque trimestre. Quel est le taux annuel effectif ?

**A.** 8,33 %\
**B.** 8,24 %\
**C.** 8,16 %\
**D.** 8,00 %
:::

::: exam-question
**Question 4.** Un contrat verse 2 000 euros à la fin de chacune des quatre prochaines années. Le taux est de 5 %, en composition annuelle. Que vaut-il aujourd'hui ?

**A.** 7 092 euros\
**B.** 8 000 euros\
**C.** 6 582 euros\
**D.** 8 620 euros
:::

::: exam-answer
**Question 1, réponse D** *(V9)*. 2 × ln(1 + 0,06/2). Le taux continu est toujours un peu plus petit que le taux composé équivalent.

**A** : Un même taux affiché ne vaut pas la même chose selon la fréquence de capitalisation.\
**B** : Ce calcul suppose une capitalisation annuelle : ln(1,06).\
**C** : C'est le taux annuel effectif, (1,03)² − 1.
:::

::: exam-answer
**Question 2, réponse C** *(V10)*. On multiplie les trois facteurs, 1,20 × 0,90 × 1,05, puis on prend la racine cubique, puisqu'il y a trois ans, et l'on retire 1.

**A** : C'est le gain total sur trois ans.\
**B** : C'est la moyenne arithmétique, qui surestime la croissance réelle.\
**D** : Diviser le gain total par trois oublie la capitalisation.
:::

::: exam-answer
**Question 3, réponse B** *(V10)*. Quatre trimestres à 2 %, chacun calculé sur le précédent : 1,02⁴ − 1.

**A** : C'est le résultat d'une composition continue.\
**C** : C'est le résultat d'une composition semestrielle.\
**D** : C'est le taux affiché, avant l'effet des intérêts sur les intérêts.
:::

::: exam-answer
**Question 4, réponse A** *(V9)*. On actualise quatre paiements, ou l'on utilise les touches `N`, `I/Y`, `PMT`.

**B** : C'est la somme des paiements, sans actualisation.\
**C** : Ce calcul place tous les paiements dans quatre ans.\
**D** : C'est la valeur future, au bout des quatre ans.
:::

::: summary
- **Actualiser**, c'est diviser par (1 + *r*)^*n*^, ou multiplier par e^−*rn*^ en continu.
- La **fréquence** de capitalisation change le résultat : lisez-la toujours.
- *r~c~* = *m* ln(1 + *r~m~*/*m*).
- Les rendements **logarithmiques** s'additionnent dans le temps.
- La volatilité grandit avec la **racine** du temps, la moyenne avec le temps.
- Calculatrice : `P/Y` = 1, cinq décimales, et la même jusqu'au jour J.
- Pour comparer deux taux : le **taux annuel effectif**. Pour mesurer une croissance : la moyenne **géométrique**.
:::
