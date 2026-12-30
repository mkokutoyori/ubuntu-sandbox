## La calculatrice et trois outils

Quatre-vingt-dix secondes par question. Si vous en passez soixante à chercher une touche, c'est perdu. Sortez votre BA II Plus : nous allons la configurer, puis réviser trois outils de mathématiques. Vous les avez croisés un jour. Ils servent à toutes les pages.

### Installer l'environnement

Trois réglages, à faire **une fois** et à vérifier le jour de l'examen.

| Réglage | Touches | Pourquoi |
|---------|---------|----------|
| Plus de décimales | `2nd` `FORMAT` `9` `ENTER` | par défaut, elle n'affiche que deux chiffres |
| Un paiement par an | `2nd` `P/Y` `1` `ENTER` | évite un piège de conversion |
| Ordre des opérations | `2nd` `FORMAT`, flèche bas jusqu'à `Chn`, `2nd` `SET` | `AOS` respecte la priorité des multiplications |

::: warning
En mode `Chn`, 1 + 2 × 3 donne **9**. La calculatrice évalue de gauche à droite, sans priorité. En mode `AOS`, elle donne 7. Choisissez `AOS`, et testez avant chaque examen blanc.
:::

Deux réflexes encore : `2nd` `CLR TVM` avant chaque calcul de placement, sinon les valeurs du précédent restent en mémoire, comme des variables globales. Et `STO` `1`, puis `RCL` `1`, pour ne **jamais** recopier un résultat intermédiaire arrondi.

### Premier outil : la puissance, ou l'intérêt composé

Vous placez 100 euros à 5 % par an. Au bout d'un an : 105. La deuxième année, les 5 % portent sur 105, et non sur 100.

$$ 100 \times 1{,}05 \times 1{,}05 \times 1{,}05 = 100 \times 1{,}05^3 $$

La machine donne **115,76**. Les intérêts produisent des intérêts : c'est la **capitalisation** (*compounding*). Sur trois ans, l'effet est discret. Sur quarante, 100 euros deviennent 704 euros.

Sur la BA II Plus : `1,05` `y^x` `40` `=`.

::: info
La **règle de 72** : pour savoir en combien d'années un placement double, divisez 72 par le taux. À 6 %, douze ans. La valeur exacte est 11,9. Parfait pour vérifier un ordre de grandeur de tête.
:::

La **racine** fait le chemin inverse. Un placement passe de 100 à 160 en huit ans : quel taux annuel ? On cherche r tel que (1 + r)^8^ = 1,60. On élève donc à la puissance 1/8 :

$$ r = 1{,}60^{1/8} - 1 $$

soit **6,05 %**. Touches : `1,6` `y^x` `(` `1` `÷` `8` `)` `−` `1` `=`.

### Deuxième outil : l'exponentielle, ou la composition continue

Et si l'on versait les intérêts deux fois par an ? Douze fois ? À chaque milliseconde ?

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

Le résultat monte, puis plafonne. La limite est l'**exponentielle** : 100 × e^0,12^. On parle de **composition continue** (*continuous compounding*). Personne ne la pratique au guichet, mais elle simplifie les calculs, comme les nombres complexes simplifient l'électricité.

Le **logarithme naturel**, touche `LN`, défait l'exponentielle. Un placement passe de 100 à 112 ; son taux continu est ln(1,12) = **11,33 %**.

::: remember
Passer au continu : r~c~ = ln(1 + R). Revenir : R = e^r~c~^ − 1. Le taux continu est toujours un peu **plus petit** que le taux ordinaire correspondant.
:::

Pourquoi s'embêter ? Parce que les rendements continus **s'additionnent**. +10 % puis −10 % ne font pas zéro : 1,10 × 0,90 = 0,99, vous avez perdu 1 %. En logarithmes : 0,0953 + (−0,1054) = −0,0101. L'addition dit la vérité. Une multiplication devient une somme : vous avez déjà utilisé cette astuce pour éviter un dépassement de capacité.

### Troisième outil : la somme et la moyenne pondérée

Vous connaissez la boucle qui accumule. Les mathématiciens l'écrivent avec un grand sigma :

$$ \sum_{t=1}^{n} \frac{CF_t}{(1+r)^t} $$

se lit : « pour t de 1 à n, ajoute le flux t divisé par (1 + r) puissance t ». Exactement `sum(cf[t] / (1+r)**t for t in range(1, n+1))`. Si une formule vous intimide, traduisez-la en boucle : elle redevient banale.

La **moyenne pondérée** (*weighted average*) revient partout. Un portefeuille contient 70 % d'un actif qui rapporte 8 %, et 30 % d'un autre qui rapporte 3 %. Il rapporte 0,70 × 8 + 0,30 × 3 = **6,5 %**. Les poids font toujours **1** au total. Rendement d'un portefeuille, coût du capital, espérance : c'est chaque fois le même calcul.

### Les cinq touches magiques

La troisième rangée de votre calculatrice contient la moitié de la finance :

| Touche | Nom | Sens |
|:------:|-----|------|
| `N` | *number of periods* | nombre de périodes |
| `I/Y` | *interest per year* | taux **par période**, en % (tapez 5, pas 0,05) |
| `PV` | *present value* | valeur aujourd'hui |
| `PMT` | *payment* | versement identique à chaque période |
| `FV` | *future value* | valeur à la fin |

Donnez-en quatre, puis `CPT` et la cinquième. La calculatrice résout l'équation.

::: warning
**Les signes.** L'argent qui **sort** de votre poche est négatif, celui qui y **entre** est positif. Si vous entrez PV et FV du même signe, la machine affiche `Error 5`. Elle vous reproche un placement où l'on ne paie jamais.
:::

Exemple. Vous placez 5 000 euros à 4 % pendant 10 ans, et vous ajoutez 100 euros à la fin de chaque année.

`10` `N` · `4` `I/Y` · `5000` `+/−` `PV` · `100` `+/−` `PMT` · `CPT` `FV` → **8 601,83**.

Vérifions sans la touche magique : 5 000 × 1,04^10^ = 7 401,22 ; et les dix versements capitalisés font 1 200,61. Le compte est bon.

Autre exemple, à l'envers. Vous empruntez 200 000 euros sur 20 ans, soit 240 mois, à 0,3 % par mois. La mensualité : `240` `N` · `0,3` `I/Y` · `200000` `PV` · `0` `FV` · `CPT` `PMT` → **−1 170,22**. Le signe est négatif, car vous la payez.

### Une liste de flux quelconques

Quand les versements ne sont pas identiques, on utilise la feuille `CF`. Un projet coûte 100, puis rapporte 30, 50 et 60.

`CF` · `2nd` `CLR WORK` · `100` `+/−` `ENTER` · `↓` `30` `ENTER` · `↓↓` `50` `ENTER` · `↓↓` `60` `ENTER`

Puis `NPV`, `10` `ENTER`, `↓`, `CPT` : **13,67**. C'est la somme des flux ramenés à aujourd'hui, à 10 %. Et `IRR` `CPT` : **16,79 %**, le taux pour lequel cette somme est nulle. Nous expliquerons tout cela longuement. Pour l'instant, vos doigts apprennent.

### À l'examen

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
**Question 1, réponse A** *(Q1)*. (400 ÷ 250)^1/6^ − 1.

**B** : C'est le taux en composition continue, ln(1,6) ÷ 6.\
**C** : C'est la hausse totale divisée par six : les intérêts composés sont oubliés.
:::

::: exam-answer
**Question 2, réponse B** *(Q1)*. N = 15, I/Y = 5, PV = 0, PMT = −2 000, puis FV.

**A** : C'est la valeur **aujourd'hui** de ces versements, pas leur valeur finale.\
**C** : Les versements ne sont pas tous placés un an.
:::

::: exam-answer
**Question 3, réponse C** *(Q1)*. 1,20 × 0,80 = 0,96.

**A** : Cela correspond à deux hausses de 20 %.\
**B** : Les rendements ordinaires se multiplient, ils ne s'additionnent pas.
:::

::: summary
- Réglez : 9 décimales, `P/Y` = 1, mode `AOS`. Effacez avec `CLR TVM` avant chaque calcul.
- Composer : × (1 + r)^n^. Retrouver le taux : puissance 1/n.
- Continu : e^r^ et `LN`. Les rendements continus **s'additionnent**, les autres se **multiplient**.
- Moyenne pondérée : les poids font 1.
- `N`, `I/Y`, `PV`, `PMT`, `FV` : quatre connues, une calculée. Ce qui sort est **négatif**.
:::
