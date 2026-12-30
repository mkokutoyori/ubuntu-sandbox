## Le bénéfice par action, et ses invités surprise

Merisier gagne 15 millions. Son concurrent en gagne 40. Quelle action est la plus intéressante ? Impossible à dire : l'un a 10 millions d'actions, l'autre 100. Il faut diviser.

### La version de base

$$ EPS_{base} = \frac{\text{résultat net} - \text{dividendes de préférence}}{\text{nombre moyen pondéré d'actions ordinaires}} $$

*Earnings per share*, EPS. Pour Merisier : 15 ÷ 10 = **1,50 euro**.

**Pourquoi un nombre moyen ?** Si l'entreprise émet des actions en octobre, leur argent n'a travaillé que trois mois. On pondère par la durée.

Exemple. 1ᵉʳ janvier : 1 000 000 d'actions. 1ᵉʳ avril : émission de 400 000. 1ᵉʳ octobre : rachat de 200 000.

1 000 000 + 400 000 × 9/12 − 200 000 × 3/12 = **1 250 000**.

::: warning
Une **division** d'actions (*stock split*) ou un dividende en actions n'apporte pas un centime : on découpe la même pizza en plus de parts. On fait donc comme si la division avait **toujours** existé. Si le 1ᵉʳ juillet chaque action devient deux, on multiplie par deux **tout** ce qui précède, sans pondérer.
:::

### Les invités surprise

Certains titres peuvent **devenir** des actions : obligations convertibles, actions de préférence convertibles, options des salariés. Le bénéfice sera alors partagé en plus de morceaux. Le **bénéfice dilué** (*diluted EPS*) suppose le pire : tous ceux qui y ont intérêt entrent.

Une entreprise a un résultat net de 10 M€, 5 millions d'actions, un impôt de 25 %. EPS de base : **2,00**.

**1. Actions de préférence convertibles** (*if-converted method*). Elles touchent 1 M€ de dividendes et donneraient 800 000 actions. Reprenons avec elles : base = (10 − 1) ÷ 5 = 1,80. Si elles se convertissent, leur dividende **disparaît** : 10 ÷ 5,8 = **1,72**.

**2. Obligations convertibles.** Elles coûtent 0,4 M€ d'intérêts par an et donneraient 400 000 actions. Après conversion, plus d'intérêts : le résultat remonte de 0,4 × (1 − 0,25) = 0,3 M€. Sans les actions de préférence : (10 + 0,3) ÷ 5,4 = **1,91**, contre 2,00 de base.

**3. Options : la méthode du rachat** (*treasury stock method*). 300 000 options, prix d'exercice de 20, cours moyen de 30. Les salariés paient 300 000 × 20 = 6 M€. On suppose que l'entreprise utilise cet argent pour racheter des actions au marché : 6 M ÷ 30 = 200 000. Actions **nouvelles** : 300 000 − 200 000 = **100 000**. EPS : 10 ÷ 5,1 = **1,96**.

Le raccourci : N × (cours − exercice) ÷ cours.

::: question
Pourquoi remettre les intérêts **nets** d'impôt, et les dividendes en entier ?
:::

Parce que les intérêts réduisaient l'impôt : en les supprimant, on perd aussi cet avantage. Les dividendes, eux, sont payés **après** impôt : aucun avantage à perdre.

### Refuser les faux amis

Un titre dont la conversion **augmenterait** l'EPS est **antidilutif** (*antidilutive*) : on l'**exclut**. L'EPS dilué ne dépasse jamais l'EPS de base.

Test rapide. L'apport par action nouvelle d'une obligation convertible : intérêts nets ÷ actions créées. Si ce nombre dépasse l'EPS de base, l'obligation est antidilutive. Pour des options, c'est encore plus simple : si le cours moyen est **inférieur** au prix d'exercice, personne n'exerce.

```python
resultat, actions = 10.0, 5.0
candidats = [("obligation A", 0.3, 0.4), ("obligation B", 0.9, 0.3), ("options", 0.0, 0.1)]
base = resultat / actions
for nom, gain, nouvelles in sorted(candidats, key=lambda c: c[1] / c[2]):
    essai = (resultat + gain) / (actions + nouvelles)
    if essai < resultat / actions:
        resultat, actions = resultat + gain, actions + nouvelles
        print(f"{nom:<13} incluse : {essai:.3f}")
    else:
        print(f"{nom:<13} exclue  : l'EPS monterait à {essai:.3f}")
print(f"de base {base:.2f}, dilué {resultat / actions:.2f}")
```

```text
options       incluse : 1.961
obligation A  incluse : 1.873
obligation B  exclue  : l'EPS monterait à 1.931
de base 2.00, dilué 1.87
```

On commence par le plus dilutif, et l'on s'arrête quand l'EPS remonte. Un algorithme glouton.

### Deux ratios pour finir

- **Marge nette** = résultat net ÷ ventes. Merisier : 7,5 %.
- **Marge brute** = marge brute ÷ ventes. Merisier : 41,0 %.

Une marge brute élevée et une marge nette faible racontent une entreprise bien aimée de ses clients, mais trop dépensière ou trop endettée.

::: error
« L'EPS a grandi, donc l'entreprise va mieux. » Pas forcément : en **rachetant** ses actions, elle réduit le dénominateur. Même gâteau, moins d'invités. Regardez aussi le résultat net.
:::

### À l'examen

::: exam-question
**Question 1.** Une entreprise a 2 millions d'actions au 1ᵉʳ janvier. Elle en émet 600 000 le 1ᵉʳ mai, puis divise chaque action en deux le 1ᵉʳ octobre. Quel est le nombre moyen pondéré ?

**A.** 3 050 000\
**B.** 2 400 000\
**C.** 4 800 000
:::

::: exam-question
**Question 2.** Une entreprise a un résultat net de 6 M€ et 2 millions d'actions. Des obligations convertibles, payant 300 000 euros d'intérêts, donneraient 200 000 actions. L'impôt est de 30 %. Quel est l'EPS dilué ?

**A.** 2,82\
**B.** 2,73\
**C.** 2,86
:::

::: exam-question
**Question 3.** Une entreprise a accordé 100 000 options au prix d'exercice de 25 euros. Le cours moyen est de 40 euros. Combien d'actions la méthode du rachat ajoute-t-elle ?

**A.** 100 000\
**B.** 37 500\
**C.** 62 500
:::

::: exam-answer
**Question 1, réponse C** *(C2)*. (2 000 000 + 600 000 × 8/12) × 2 : la division s'applique à toute l'année.

**A** : On a pondéré la division sur trois mois, alors qu'elle est rétroactive.\
**B** : On a oublié la division.
:::

::: exam-answer
**Question 2, réponse A** *(C2)*. (6 + 0,3 × 0,70) ÷ 2,2.

**B** : On a oublié de remettre les intérêts supprimés par la conversion.\
**C** : On a oublié de retirer l'économie d'impôt sur les intérêts.
:::

::: exam-answer
**Question 3, réponse B** *(C2)*. 100 000 × (40 − 25) ÷ 40.

**A** : On a oublié le rachat financé par le prix d'exercice.\
**C** : C'est le nombre d'actions que l'entreprise rachèterait avec l'argent reçu.
:::

::: summary
- EPS de base = (résultat net − dividendes de **préférence**) ÷ nombre **moyen pondéré** d'actions.
- Division d'actions : rétroactive, jamais pondérée. Émission et rachat : pondérés.
- Dilué : préférence convertible → on remet le dividende. Obligation → on remet les intérêts × (1 − t). Options → N × (cours − exercice) ÷ cours.
- **Antidilutif** : exclu. Dilué ≤ base, toujours.
:::
