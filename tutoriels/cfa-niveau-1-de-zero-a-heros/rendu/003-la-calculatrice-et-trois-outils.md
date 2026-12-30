## La calculatrice et trois outils de calcul

Au chapitre précédent, Camille prêtait 1 000 euros et recevait 40 euros par an. Une question toute simple se pose alors : si elle replace chaque année ce qu'elle reçoit, combien aura-t-elle au bout de dix ans ? Et si, à la place, on lui proposait un versement unique de 1 500 euros à la fin, serait-ce mieux ?

Pour répondre, trois outils de mathématiques suffisent. Vous les avez rencontrés à l'école : la puissance, le logarithme et la moyenne pondérée. Nous allons les revoir un par un, chaque fois à partir d'une question d'argent. En même temps, vous apprendrez à vous servir de la BA II Plus, puisque ce sera votre seul outil le jour de l'examen.

### Régler la calculatrice

Commençons par trois réglages. On les fait une fois, et on les vérifie avant l'examen, car une calculatrice sort d'usine avec des choix peu pratiques.

Le premier concerne l'**affichage**. Par défaut, la machine ne montre que deux décimales. Un taux de 0,0475 s'afficherait 0,05, ce qui est trompeur. Pour voir plus de chiffres, tapez `2nd` `FORMAT` `9` `ENTER`.

Le deuxième concerne l'**ordre des opérations**. Tapez 1 + 2 × 3 sur une BA II Plus neuve : elle affiche 9, et non 7. Elle calcule dans l'ordre où vous tapez, d'abord 1 + 2, puis × 3. Ce mode s'appelle `Chn`. Le mode `AOS`, lui, respecte la priorité des multiplications, comme un langage de programmation. Pour l'activer : `2nd` `FORMAT`, puis la flèche vers le bas jusqu'à voir `Chn`, puis `2nd` `SET`. Refaites 1 + 2 × 3 pour vérifier que vous obtenez 7.

Le troisième concerne les **paiements par an**. Certaines machines supposent douze versements par an et divisent les taux sans le dire. Tapez `2nd` `P/Y` `1` `ENTER` pour n'en compter qu'un. Vous garderez ainsi le contrôle.

Une habitude enfin. Quand un résultat sert au calcul suivant, ne le recopiez pas : vous perdriez des décimales et vous risqueriez une faute de frappe. Tapez `STO` `1` pour le ranger dans la mémoire 1, puis `RCL` `1` pour le rappeler.

### Premier outil : la puissance, ou les intérêts qui produisent des intérêts

Camille place 100 euros sur un compte qui rapporte 5 % par an. Au bout d'un an, elle reçoit 5 euros d'intérêts et possède 105 euros. Multiplier par 1,05 donne le même résultat : garder les 100 % de départ et ajouter 5 %, c'est prendre 105 % de la somme.

La deuxième année, si elle laisse tout sur le compte, les 5 % sont calculés sur 105 euros et non plus sur 100. Elle reçoit donc 5,25 euros et possède 105 × 1,05 = 110,25 euros. Les 25 centimes supplémentaires sont des intérêts gagnés sur les intérêts de la première année.

La troisième année, on multiplie encore par 1,05. Au total :

$$ 100 \times 1{,}05 \times 1{,}05 \times 1{,}05 = 100 \times 1{,}05^3 $$

soit **115,76 euros**. Répéter une multiplication s'écrit avec une **puissance** : 1,05³ veut dire « 1,05 multiplié trois fois par lui-même ». Ce mécanisme, où les intérêts produisent à leur tour des intérêts, s'appelle la **capitalisation** (*compounding*), et l'on parle d'intérêts **composés**.

Sur trois ans, la différence avec 3 × 5 = 15 euros est minuscule. Sur quarante ans, elle devient énorme. Sans intérêts composés, Camille gagnerait 40 × 5 = 200 euros et posséderait 300 euros. Avec eux, elle possède 100 × 1,05^40^ = **704 euros**. Voilà pourquoi la durée compte autant que le taux.

Sur la calculatrice, la touche de la puissance est `y^x` : `1,05` `y^x` `40` `=`, puis `×` `100` `=`.

De façon générale, si r est le taux par an (0,05 pour 5 %) et n le nombre d'années, une somme est multipliée par (1 + r)^n^. Lisez-la ainsi : « un plus le taux, multiplié par lui-même autant de fois qu'il y a d'années ».

::: info
Il existe un raccourci pour vérifier un calcul de tête. Pour savoir en combien d'années une somme double, divisez 72 par le taux. À 6 %, il faut environ 72 ÷ 6 = 12 ans. Le calcul exact donne 11,9 ans. On l'appelle la **règle de 72**.
:::

### La racine : retrouver le taux

Posons la question dans l'autre sens. Une somme est passée de 100 à 160 euros en huit ans. À quel taux annuel a-t-elle grandi ?

La réponse tentante est de diviser : 60 % en huit ans, cela ferait 7,5 % par an. Vérifions : 100 × 1,075^8^ = 178,35. C'est trop. L'erreur vient de ce que cette division oublie les intérêts sur les intérêts.

Il faut chercher le taux r tel que (1 + r)^8^ = 1,60. Quel nombre, multiplié huit fois par lui-même, donne 1,60 ? C'est la **racine huitième** de 1,60. Sur une calculatrice, prendre la racine huitième revient à élever à la puissance 1/8 :

$$ r = 1{,}60^{1/8} - 1 $$

soit **6,05 % par an**. Les touches sont : `1,6` `y^x` `(` `1` `÷` `8` `)` `−` `1` `=`. Le « moins 1 » final retire la somme de départ pour ne garder que l'augmentation.

Retenez la paire : pour avancer dans le temps, on élève à la puissance n ; pour retrouver le taux, on élève à la puissance 1/n. Ce taux s'appelle le taux de croissance annuel composé.

### Deuxième outil : l'exponentielle, quand les intérêts tombent sans arrêt

Jusqu'ici, les intérêts étaient versés une fois par an. Une autre banque propose un compte à 12 % par an, mais verse la moitié des intérêts tous les six mois. Est-ce mieux ?

Oui, un peu. Au bout de six mois, 100 euros deviennent 106 euros. Ces 6 euros produisent eux-mêmes des intérêts pendant les six mois suivants : 106 × 1,06 = 112,36 euros, au lieu de 112. Et si la banque versait les intérêts chaque mois ? Chaque jour ? Faisons calculer le programme. À chaque ligne, le taux de 12 % est divisé par le nombre de versements, puis la multiplication est répétée autant de fois.

```python
from math import exp
taux = 0.12
for n in (1, 2, 4, 12, 365):
    print(f"{n:>3} fois par an : {100 * (1 + taux / n) ** n:.4f}")
print(f"  en continu   : {100 * exp(taux):.4f}")
```

```text
  1 fois par an : 112.0000
  2 fois par an : 112.3600
  4 fois par an : 112.5509
 12 fois par an : 112.6825
365 fois par an : 112.7475
  en continu   : 112.7497
```

Le résultat augmente, mais de moins en moins, et il finit par buter sur une limite : 112,7497 euros. Cette limite correspond à des intérêts versés à chaque instant. On parle de **composition continue** (*continuous compounding*). Elle se calcule avec une fonction que toutes les calculatrices connaissent, l'**exponentielle**, notée e^x^ : ici, 100 × e^0,12^. Sur la BA II Plus : `0,12` `2nd` `e^x`.

::: question
Aucune banque ne verse des intérêts à chaque instant. Pourquoi s'en soucier ?
:::

Parce que les calculs deviennent plus simples, et nous allons voir en quoi. Il faut d'abord savoir revenir en arrière. L'opération inverse de l'exponentielle est le **logarithme naturel**, noté ln, touche `LN`. Si une somme passe de 100 à 112 euros en un an, le taux ordinaire est de 12 %, et le taux continu équivalent est ln(1,12) = **11,33 %**. Il est un peu plus petit, ce qui est logique : comme les intérêts travaillent sans arrêt, un taux plus faible suffit pour arriver au même endroit.

::: remember
Du taux ordinaire R vers le taux continu : r~c~ = ln(1 + R). Dans l'autre sens : R = e^r~c~^ − 1.
:::

Voici maintenant l'intérêt de la chose. Une action gagne 10 % une année, puis perd 10 % l'année suivante. On voudrait dire qu'elle est revenue à son point de départ. C'est faux : 100 × 1,10 = 110, puis 110 × 0,90 = 99. Elle a perdu 1 %. Avec des taux ordinaires, on n'a pas le droit d'additionner ; il faut multiplier.

Avec des taux continus, on peut additionner. Le premier vaut ln(1,10) = 0,0953, le second ln(0,90) = −0,1054. Leur somme est −0,0101, et e^−0,0101^ donne bien 0,99. Le logarithme transforme une multiplication en addition, et les additions sont bien plus commodes, surtout quand il y a des centaines de jours à enchaîner. C'est la seule raison pour laquelle la finance aime tant les taux continus.

### Troisième outil : la moyenne pondérée, et la notation Σ

Camille répartit ses économies : 7 000 euros sur un placement qui rapporte 8 %, et 3 000 euros sur un autre qui rapporte 3 %. Combien gagne-t-elle en tout ?

Le premier rapporte 560 euros, le second 90 euros. Elle gagne donc 650 euros sur 10 000, soit 6,5 %. Remarquez que ce n'est pas la moyenne simple de 8 et 3, qui serait 5,5 %. Le premier placement compte davantage, parce qu'elle y a mis plus d'argent.

On obtient le même résultat en multipliant chaque rendement par la part d'argent qu'il concerne : 0,70 × 8 % + 0,30 × 3 % = **6,5 %**. C'est une **moyenne pondérée** (*weighted average*). Les parts, 0,70 et 0,30, s'appellent les **poids**. Ensemble, ils font toujours 1, c'est-à-dire 100 % de l'argent. Si ce n'est pas le cas, il y a une erreur. Ce calcul reviendra dans presque toutes les parties du livre.

Quand il y a deux placements, on écrit l'addition en entier. Quand il y en a cinquante, on l'abrège avec la lettre grecque **sigma** majuscule, qui veut dire « faire la somme » :

$$ \sum_{i=1}^{n} w_i R_i $$

La lettre i désigne le numéro du placement. Sous le sigma, on lit où commence le comptage (i = 1), et au-dessus où il s'arrête (n, le nombre de placements). w~i~ est le poids du placement numéro i, et R~i~ son rendement. L'ensemble se lit : « pour chaque placement, du premier au dernier, multiplie son poids par son rendement, puis additionne tout ». Vous l'écririez en une ligne : `sum(w[i] * R[i] for i in range(n))`. Chaque fois qu'un sigma vous intimidera, traduisez-le en boucle.

### Les cinq touches de la calculatrice financière

Vous pourriez tout calculer avec la puissance. Mais certains problèmes demandent des dizaines d'opérations, et la BA II Plus possède cinq touches qui les font à votre place. Voyons sur quel genre de problème.

Camille place 5 000 euros à 4 % par an pendant 10 ans. En plus, elle ajoute 100 euros à la fin de chaque année. Combien aura-t-elle à la fin ?

Ce problème contient cinq nombres : la durée, le taux, la somme de départ, le versement régulier et la somme d'arrivée. Nous en connaissons quatre et nous cherchons le cinquième. Chaque touche correspond à l'un d'eux.

| Touche | En anglais | Ce qu'elle contient |
|:------:|-----|------|
| `N` | *number of periods* | le nombre de périodes, ici 10 |
| `I/Y` | *interest per year* | le taux par période en pour cent, ici 4 (et non 0,04) |
| `PV` | *present value* | la somme au départ, ici 5 000 |
| `PMT` | *payment* | le versement répété à chaque période, ici 100 |
| `FV` | *future value* | la somme à la fin |

Il reste à savoir dans quel **sens** va l'argent, car la machine ne peut pas le deviner. La convention est la suivante : ce qui sort de votre poche est négatif, ce qui y entre est positif. Camille verse 5 000 euros puis 100 euros par an : ces sommes sont négatives. À la fin, elle récupère son argent : ce sera positif.

On commence par effacer les anciennes valeurs avec `2nd` `CLR TVM`, car elles restent en mémoire d'un problème à l'autre. Puis on tape :

`10` `N` · `4` `I/Y` · `5000` `+/−` `PV` · `100` `+/−` `PMT` · `CPT` `FV`

La touche `CPT` (*compute*) demande de calculer la valeur manquante. La machine répond **8 601,83**.

Vérifions que nous comprenons ce nombre. Les 5 000 euros de départ deviennent 5 000 × 1,04^10^ = 7 401,22 euros. Le reste, 1 200,61 euros, vient des dix versements de 100 euros et de leurs intérêts. C'est un peu plus que 1 000 euros, ce qui est cohérent.

::: warning
Si vous donnez à PV et FV le même signe, la machine affiche `Error 5`. Elle cherche un placement où l'on reçoit de l'argent au début **et** à la fin sans jamais rien verser, et n'en trouve pas. Quand cette erreur apparaît, vérifiez les signes.
:::

Les mêmes touches servent pour un emprunt. Vous empruntez 200 000 euros, remboursés en 240 mensualités égales, à 0,3 % par mois. Combien payez-vous chaque mois ? Cette fois, l'argent **entre** au début : PV est positif. À la fin, la dette est éteinte : FV vaut 0.

`240` `N` · `0,3` `I/Y` · `200000` `PV` · `0` `FV` · `CPT` `PMT` → **−1 170,22**

Le résultat est négatif, car c'est vous qui payez. Notez aussi que la période est ici le mois : N compte des mois, et I/Y est un taux par mois. Les deux doivent toujours parler de la même période, sinon le résultat n'a aucun sens.

::: question
Je n'aurais pas su trouver cette mensualité à la main. Est-ce grave ?
:::

Non. Pour l'instant, considérez ces touches comme un outil qui fait un long calcul à votre place. Le chapitre 5 expliquera ce qu'il y a derrière, et vous verrez qu'il s'agit seulement de puissances et d'additions.

### À vous de jouer

::: exam-question
**Question 1.** Un placement passe de 250 à 400 en six ans. Quel est son taux de croissance annuel composé ?

**A.** 8,15 %\
**B.** 7,83 %\
**C.** 10,00 %
:::

::: exam-question
**Question 2.** Vous versez 2 000 euros à la fin de chaque année pendant 15 ans, à 5 %. Combien avez-vous à la fin ?

**A.** 20 759\
**B.** 43 157\
**C.** 31 500
:::

::: exam-question
**Question 3.** Une action gagne 20 % la première année et perd 20 % la seconde. Quel est le rendement total sur deux ans ?

**A.** 44 %\
**B.** 0 %\
**C.** −4 %
:::

::: exam-answer
**Question 1, réponse A** *(Q1)*. On cherche le taux qui, appliqué six fois, multiplie 250 par 1,6 : (400 ÷ 250)^1/6^ − 1.

**B** : C'est le taux en composition continue, ln(1,6) ÷ 6.\
**C** : C'est la hausse totale divisée par six : les intérêts composés sont oubliés.
:::

::: exam-answer
**Question 2, réponse B** *(Q1)*. On cherche la valeur future de versements réguliers : N = 15, I/Y = 5, PV = 0, PMT = −2 000, puis FV.

**A** : C'est la valeur **aujourd'hui** de ces versements, pas leur valeur finale.\
**C** : Les versements ne sont pas tous placés un an.
:::

::: exam-answer
**Question 3, réponse C** *(Q1)*. On multiplie les facteurs : 1,20 × 0,80 = 0,96. La baisse de 20 % porte sur une somme plus grande que la hausse.

**A** : Cela correspond à deux hausses de 20 %.\
**B** : Les rendements ordinaires se multiplient, ils ne s'additionnent pas.
:::

Vous avez tout le matériel nécessaire. La deuxième partie s'ouvre sur une question que nous avons déjà effleurée avec le +10 % suivi d'un −10 % : quand on a placé de l'argent, comment mesure-t-on honnêtement ce qu'il a rapporté ?

::: summary
- Réglez la calculatrice : 9 décimales, mode `AOS`, un paiement par an. Effacez avec `CLR TVM` avant chaque problème.
- Les intérêts produisent des intérêts : une somme placée n années au taux r est multipliée par (1 + r)^n^.
- Pour retrouver un taux annuel, on élève le rapport des sommes à la puissance 1/n, puis on retire 1.
- Des intérêts versés à chaque instant donnent l'exponentielle. Taux continu = ln(1 + R).
- Les taux ordinaires se **multiplient** (par 1 + R) ; les taux continus **s'additionnent**.
- Moyenne pondérée : chaque valeur multipliée par son poids ; les poids font 1.
- `N`, `I/Y`, `PV`, `PMT`, `FV` : on en donne quatre, la machine trouve la cinquième. Ce que l'on verse est **négatif**.
:::
