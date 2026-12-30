## Le bénéfice par action

Merisier gagne 15 millions d'euros. Un concurrent en gagne 40. Vous pouvez acheter une action de l'un ou de l'autre. Laquelle vous donne droit au plus gros bénéfice ?

On ne peut pas le dire sans savoir en combien de parts chaque entreprise est divisée. Merisier a 10 millions d'actions, donc 1,50 euro de bénéfice pour chacune. Le concurrent en a 100 millions, donc 0,40 euro seulement. C'est ce nombre par action qui intéresse un investisseur, et c'est lui que les journaux publient.

La division est simple tant que le nombre d'actions ne change pas. Or il change souvent. Ce chapitre règle deux difficultés : que faire quand des actions sont créées ou supprimées en cours d'année, et que faire quand d'autres **pourraient** être créées demain.

### Le calcul de base

$$ EPS_{base} = \frac{\text{résultat net} - \text{dividendes des actions de préférence}}{\text{nombre moyen pondéré d'actions ordinaires}} $$

*Earnings per share*, ou EPS, signifie « bénéfice par action ». Au numérateur, on prend le résultat net, mais on retire les dividendes des actions **de préférence**. Ces actions, dont nous avons parlé au chapitre 2, sont servies avant les autres. L'argent qui leur est versé n'appartient donc pas aux actionnaires ordinaires. Merisier n'en a pas : 15 ÷ 10 = **1,50 euro**.

Au dénominateur, on lit « nombre moyen pondéré ». Pourquoi une moyenne ? Imaginons qu'une entreprise ait un million d'actions et en vende 400 000 nouvelles le 1ᵉʳ avril. L'argent reçu n'a pu travailler que neuf mois sur douze. Compter ces actions comme si elles avaient été là toute l'année serait injuste. On les compte donc pour 9/12.

Si, de plus, l'entreprise rachète 200 000 actions le 1ᵉʳ octobre, elles manquent pendant trois mois. Le calcul complet est :

1 000 000 + 400 000 × 9/12 − 200 000 × 3/12 = **1 250 000 actions**.

::: warning
Il existe un cas à part. Une entreprise dont l'action vaut 200 euros peut décider de remplacer chaque action par deux actions de 100 euros, pour les rendre plus accessibles. C'est une **division** (*stock split*). Aucun argent n'entre. On a coupé la même pizza en plus de parts. Dans ce cas, on fait comme si la division avait **toujours existé** : on multiplie par deux toutes les actions d'avant, sans tenir compte de la date. Même règle pour un dividende versé sous forme d'actions.
:::

### Et si de nouvelles actions apparaissaient ?

Au chapitre 7, nous avons découvert l'option d'achat, qui donne le droit d'acheter une action à un prix fixé d'avance. Beaucoup d'entreprises en donnent à leurs salariés. Si ceux-ci s'en servent, l'entreprise crée de nouvelles actions, et le même bénéfice se partage entre plus de monde. On dit que les anciens actionnaires sont **dilués**.

Deux autres titres ont le même effet. Une **obligation convertible** est un prêt à l'entreprise que le prêteur peut échanger contre des actions. Une **action de préférence convertible** peut elle aussi être échangée contre des actions ordinaires.

Un investisseur prudent veut savoir combien il resterait par action si tous ces gens passaient à l'acte. Ce nombre s'appelle le **bénéfice dilué par action** (*diluted EPS*). Les entreprises cotées doivent publier les deux.

Pour calculer, il faut modifier le numérateur **et** le dénominateur. Prenons une entreprise dont le résultat net est de 10 millions d'euros, avec 5 millions d'actions et un impôt de 25 %. Son EPS de base est de 10 ÷ 5 = 2,00 euros. Traitons séparément les trois cas.

**Des obligations convertibles.** Elles coûtent 0,4 million d'intérêts par an et peuvent devenir 400 000 actions. Si elles sont converties, il y a 400 000 actions de plus. Mais il n'y a plus de prêt, donc plus d'intérêts à payer : le résultat augmente. De combien ? Pas de 0,4 million, car ces intérêts réduisaient le bénéfice sur lequel on calcule l'impôt. Sans eux, on paie 25 % d'impôt en plus sur 0,4. Le gain réel est 0,4 × (1 − 0,25) = 0,3 million. Le bénéfice par action devient (10 + 0,3) ÷ (5 + 0,4) = **1,91 euro**.

**Des actions de préférence convertibles.** Supposons que l'entreprise ait, à la place, des actions de préférence qui touchent 1 million de dividendes et peuvent devenir 800 000 actions ordinaires. L'EPS de base est alors (10 − 1) ÷ 5 = 1,80 euro. Après conversion, plus de dividende de préférence à retirer : 10 ÷ (5 + 0,8) = **1,72 euro**.

Pour ces deux cas, on fait comme si la conversion avait déjà eu lieu ; la méthode s'appelle *if-converted method*.

::: question
Pourquoi remettre les intérêts en retirant l'impôt, et les dividendes en entier ?
:::

Parce que les intérêts sont retirés du bénéfice **avant** l'impôt : ils faisaient économiser de l'impôt, et l'on perd cette économie en les supprimant. Les dividendes sont payés **après** l'impôt. Les supprimer ne change rien à l'impôt.

**Des options.** L'entreprise a donné 300 000 options permettant d'acheter une action à 20 euros. Pendant l'année, l'action a valu en moyenne 30 euros. Les salariés ont donc intérêt à s'en servir. L'entreprise crée 300 000 actions, mais elle reçoit 300 000 × 20 = 6 millions d'euros. On suppose qu'elle utilise aussitôt cet argent pour racheter des actions sur le marché, à 30 euros : 6 000 000 ÷ 30 = 200 000 actions rachetées. Il n'y a donc que 300 000 − 200 000 = **100 000 actions de plus**. Le bénéfice par action devient 10 ÷ 5,1 = **1,96 euro**.

Cette façon de faire s'appelle la méthode du **rachat d'actions** (*treasury stock method*). On peut aller plus vite avec une formule :

$$ \text{actions ajoutées} = N \times \frac{\text{cours moyen} - \text{prix d'exercice}}{\text{cours moyen}} $$

N est le nombre d'options, et le **prix d'exercice** le prix auquel elles permettent d'acheter. Ici : 300 000 × (30 − 20) ÷ 30 = 100 000. Si le cours moyen est inférieur au prix d'exercice, personne n'utilise ses options, et l'on n'ajoute rien.

### Écarter les titres qui n'aggravent rien

Reprenons l'entreprise à 2,00 euros par action. Elle a d'autres obligations convertibles, qui coûtent 0,9 million d'intérêts après impôt et donneraient 300 000 actions. Après conversion, le bénéfice par action serait (10 + 0,9) ÷ 5,3 = 2,06 euros. Il **augmente** !

Un tel titre est dit **antidilutif** (*antidilutive*). Comme le bénéfice dilué doit montrer le cas défavorable, on l'écarte. Le bénéfice dilué n'est donc jamais supérieur au bénéfice de base.

Pour repérer ces titres rapidement, on divise ce que la conversion fait gagner par le nombre d'actions créées : 0,9 ÷ 0,3 = 3 euros par action nouvelle. C'est plus que 2 euros : antidilutif. Pour les premières obligations, 0,3 ÷ 0,4 = 0,75 euro : dilutif.

Quand il y a plusieurs titres, on les ajoute un par un en commençant par celui qui dilue le plus, et l'on s'arrête quand le résultat remonte.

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

Les options passent en premier, car elles ajoutent des actions sans rien ajouter au bénéfice.

### Attention à ce que raconte ce nombre

Une entreprise annonce que son bénéfice par action a augmenté de 5 %. Vous regardez les comptes : le résultat net n'a pas bougé. Que s'est-il passé ? Elle a racheté une partie de ses propres actions. Le même gâteau est partagé entre moins de monde. Ce n'est pas malhonnête, mais l'activité ne s'est pas améliorée.

::: error
« Le bénéfice par action augmente, donc l'entreprise va mieux. » Regardez toujours aussi le résultat net total et le nombre d'actions.
:::

De la même façon, il est utile de rapprocher les marges vues au chapitre 27. Une entreprise dont la marge brute est élevée et la marge nette très faible vend un produit apprécié, mais elle dépense trop pour le vendre, ou elle paie beaucoup d'intérêts.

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
**Question 1, réponse C** *(C2)*. Les nouvelles actions n'ont existé que huit mois. La division s'applique en revanche à toute l'année : (2 000 000 + 600 000 × 8/12) × 2.

**A** : On a pondéré la division sur trois mois, alors qu'elle est rétroactive.\
**B** : On a oublié la division.
:::

::: exam-answer
**Question 2, réponse A** *(C2)*. Après conversion, l'entreprise n'aurait plus à payer les intérêts, mais elle aurait plus d'actions : (6 + 0,3 × 0,70) ÷ 2,2.

**B** : On a oublié de remettre les intérêts supprimés par la conversion.\
**C** : On a oublié de retirer l'économie d'impôt sur les intérêts.
:::

::: exam-answer
**Question 3, réponse B** *(C2)*. Les options rapportent 2 500 000 euros, qui permettent de racheter 62 500 actions à 40 euros. Il en reste 100 000 − 62 500.

**A** : On a oublié le rachat financé par le prix d'exercice.\
**C** : C'est le nombre d'actions que l'entreprise rachèterait avec l'argent reçu.
:::

Le compte de résultat n'a plus beaucoup de secrets. Mais il parle d'une année seulement. Pour savoir si l'entreprise est solide, il faut voir ce qu'elle a accumulé et ce qu'elle doit : c'est le bilan.

::: summary
- EPS de base = (résultat net − dividendes de **préférence**) ÷ nombre **moyen pondéré** d'actions ordinaires.
- Émission et rachat : pondérés selon la durée. Division d'actions : appliquée à tout le passé, sans pondération.
- Dilué, obligation convertible : + intérêts × (1 − t) en haut, + actions créées en bas.
- Dilué, action de préférence convertible : on ne retire plus le dividende.
- Dilué, options : + N × (cours − exercice) ÷ cours en bas.
- Un titre **antidilutif** est écarté. Dilué ≤ base.
- Un rachat d'actions fait monter l'EPS sans améliorer l'activité.
:::
