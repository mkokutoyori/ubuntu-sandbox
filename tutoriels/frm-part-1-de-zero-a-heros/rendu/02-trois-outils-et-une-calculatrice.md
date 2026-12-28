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

Une dernière idée, un peu en avance, mais vous la reverrez sans cesse. Si un prix bouge chaque jour au hasard, sans mémoire, de combien s'écarte-t-il en quatre jours ? Pas quatre fois plus : **deux** fois plus. Certaines hausses compensent certaines baisses.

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

### À l'examen

::: exam-question
**Question.** Un taux de 6 %, composé deux fois par an, équivaut à quel taux composé en continu ?

**A.** 6,00 %\
**B.** 6,09 %\
**C.** 5,83 %\
**D.** 5,91 %
:::

::: exam-answer
**Question, réponse D** *(V9)*. 2 × ln(1 + 0,06/2). Le taux continu est toujours un peu plus petit que le taux composé équivalent.

**A** : Un même taux affiché ne vaut pas la même chose selon la fréquence de capitalisation.\
**B** : C'est le taux annuel effectif, (1,03)² − 1.\
**C** : Ce calcul suppose une capitalisation annuelle : ln(1,06).
:::

::: summary
- **Actualiser**, c'est diviser par (1 + *r*)^*n*^, ou multiplier par e^−*rn*^ en continu.
- La **fréquence** de capitalisation change le résultat : lisez-la toujours.
- *r~c~* = *m* ln(1 + *r~m~*/*m*).
- Les rendements **logarithmiques** s'additionnent dans le temps.
- La volatilité grandit avec la **racine** du temps, la moyenne avec le temps.
- Calculatrice : `P/Y` = 1, cinq décimales, et la même jusqu'au jour J.
:::
