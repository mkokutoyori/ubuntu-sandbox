## Un modèle complet pour Merisier

Nous avons trois morceaux qui n'ont encore jamais été réunis. Au chapitre 38, nous avons prévu les comptes à partir des ventes. Au chapitre 44, nous avons calculé ce que coûte l'argent de Merisier. Au chapitre 51, nous avons vu que l'on pouvait actualiser les flux disponibles pour obtenir la valeur d'une entreprise.

En les branchant l'un sur l'autre, on obtient un modèle complet : des hypothèses entrent, une valeur par action sort. C'est ce que font les analystes professionnels. Nous allons construire le nôtre, puis nous passerons plus de temps encore à nous en méfier.

### Pourquoi se donner cette peine ?

On pourrait se contenter de dire : « le bénéfice augmentera de 10 % par an ». Mais une prévision aussi courte cache des oublis. Pour vendre plus de vélos, il faut plus de stocks et de nouvelles machines. Il faut donc de l'argent, peut-être un emprunt, donc des intérêts. Un modèle complet oblige à être **cohérent**. Il permet aussi de comparer plusieurs scénarios.

Ce que l'on détaille dépend du métier. Pour un distributeur, on part du nombre de magasins et des ventes au mètre carré. Pour un abonnement, du nombre d'abonnés et des départs. Pour un producteur de cuivre, des volumes et du prix mondial, avec un bénéfice moyen sur un cycle. Pour une banque, des prêts, de la marge d'intérêt et des pertes ; on l'évalue plutôt par le bénéfice résiduel. Pour Merisier, ce sont les volumes, les prix et le coût des moteurs.

Inutile de tout modéliser. Un tableau de trois cents lignes n'est pas plus exact ; il est seulement plus difficile à vérifier.

### Les hypothèses et le calcul

Voici ce que nous supposons, et pourquoi.

- **Ventes** : +10 % pendant deux ans grâce au vélo cargo, puis +8, +6 et +5 %.
- **Marge opérationnelle** : 12,5 % comme aujourd'hui, puis 13 %.
- **Achats de machines** : 24 millions la première année avec l'usine, puis 21 ou 22.
- **Stocks et créances, moins fournisseurs** : 17 % des ventes, donc chaque euro de ventes en plus immobilise 17 centimes.
- **Après cinq ans** : croissance de 2,5 % par an, sans fin.
- **Taux** : le WACC de 8,25 % du chapitre 44.

Pour chaque année, le flux disponible (FCFF) se calcule ainsi : résultat opérationnel après impôt, plus l'amortissement, moins les achats de machines, moins l'argent absorbé par les stocks et les créances.

```python
wacc, finale = 0.0825, 0.025
croissance = [0.10, 0.10, 0.08, 0.06, 0.05]
marge = [0.125, 0.125, 0.130, 0.130, 0.130]
amort = [11, 12.5, 13.5, 14.5, 15]

def valoriser(capex, detail=False):
    ventes, valeur = 200.0, 0.0
    for t in range(1, 6):
        avant, ventes = ventes, ventes * (1 + croissance[t - 1])
        ebit = ventes * marge[t - 1]
        fcff = ebit * 0.75 + amort[t - 1] - capex[t - 1] - 0.17 * (ventes - avant)
        valeur += fcff / (1 + wacc) ** t
        if detail:
            print(f"{t}   {ventes:5.0f}  {ebit:5.1f}  {capex[t - 1]:5.1f}  {fcff:5.1f}")
    terminale = fcff * (1 + finale) / (wacc - finale) / (1 + wacc) ** 5
    return valeur, terminale

print("an  ventes  EBIT  capex   FCFF")
flux, terminale = valoriser([24, 21, 21, 21, 22], detail=True)
print(f"flux {flux:.0f} + terminale {terminale:.0f} = entreprise {flux + terminale:.0f}")
print(f"moins dette nette 70 : {(flux + terminale - 70) / 10:.1f} euros par action")
print(f"si le capex retombait à 16 : {(sum(valoriser([24, 18, 16, 16, 16])) - 70) / 10:.1f} euros")
```

```text
an  ventes  EBIT  capex   FCFF
1     220   27.5   24.0    4.2
2     242   30.3   21.0   10.4
3     261   34.0   21.0   14.7
4     277   36.0   21.0   17.8
5     291   37.8   22.0   19.0
flux 50 + terminale 228 = entreprise 278
moins dette nette 70 : 20.8 euros par action
si le capex retombait à 16 : 29.4 euros
```

Lisons les résultats. Les cinq premières années apportent peu, parce que Merisier investit beaucoup. Presque toute la valeur vient de la valeur terminale. L'entreprise entière vaut la somme des deux. On retire la dette nette de 70 millions et l'on divise par 10 millions d'actions : environ 21 euros.

Regardez maintenant la dernière ligne. Nous avons seulement supposé que les achats de machines retombent à 16 millions. L'action vaut soudain près de neuf euros de plus ! Mais cette hypothèse est-elle honnête ? Elle dit que les ventes vont augmenter autant avec beaucoup moins de machines. C'est l'erreur la plus répandue dans les modèles : une croissance qui ne coûte rien.

### Interroger son propre modèle

Un programme qui s'exécute sans erreur n'est pas forcément juste. Il faut le tester. Trois questions suffisent souvent à repérer un problème.

**La valeur terminale est-elle plausible ?** Vérifions-la avec les multiples du chapitre 52. À la fin de la cinquième année, avant actualisation, elle est d'environ 339 millions. L'EBITDA de cette année-là est d'environ 53 millions. Le rapport est de 339 ÷ 53 = 6,4. Les voisines de Merisier se vendent aujourd'hui 8 fois leur EBITDA. Notre valeur terminale est donc plutôt prudente. Si nous avions trouvé 20, il aurait fallu chercher l'erreur.

**Que croit le marché ?** On peut faire fonctionner le modèle à l'envers : quelle croissance faut-il supposer pour retomber sur 24 euros ? C'est le **modèle inversé** (*reverse DCF*, pour *discounted cash flow*). Si la réponse est « 10 % par an pendant quinze ans », la discussion devient concrète : y croyez-vous ?

**Quelle hypothèse compte le plus ?** On en modifie **une seule**, en laissant les autres fixes, et l'on regarde l'effet : c'est l'**analyse de sensibilité**. Par exemple, un point de marge en moins retire environ 8 % au résultat opérationnel de chaque année. On peut aussi en modifier plusieurs à la fois de façon cohérente, comme « récession : moins de ventes, marges plus faibles » : c'est l'**analyse de scénarios**.

::: remember
Une valorisation se présente avec une **fourchette** et ses hypothèses principales. « Entre 16 et 25 euros, selon la marge du vélo cargo » aide à décider. « 20,83 euros » donne une fausse impression de précision.
:::

### Une liste de contrôle

Avant de croire un modèle, le vôtre ou celui d'un autre, vérifiez cinq points.

1. Le bilan prévu s'équilibre-t-il chaque année ?
2. La croissance finale est-elle inférieure à celle de l'économie du pays, inflation comprise ?
3. Les achats de machines de la dernière année suffisent-ils à permettre cette croissance ?
4. Les marges prévues ont-elles déjà existé dans ce métier ?
5. Le rendement du capital investi reste-t-il raisonnable, ou s'envole-t-il à 60 % ?

### À l'examen

::: exam-question
**Question 1.** Un modèle donne une valeur actuelle des FCFF de 80 sur cinq ans et une valeur terminale de 500 à la fin de l'année 5. Le WACC est de 10 %, la dette nette de 90, le nombre d'actions de 20. Que vaut une action ?

**A.** 19,52\
**B.** 15,02\
**C.** 24,50
:::

::: exam-question
**Question 2.** Un analyste suppose une croissance perpétuelle de 8 % dans une économie qui croît de 4 % en nominal. Quel est le problème ?

**A.** L'entreprise finirait par dépasser l'économie entière.\
**B.** Le modèle ne pourrait plus calculer de valeur terminale.\
**C.** La valeur obtenue serait trop faible.
:::

::: exam-question
**Question 3.** Qu'est-ce qu'une analyse de sensibilité ?

**A.** La recherche de l'hypothèse contenue dans le prix\
**B.** L'effet de plusieurs hypothèses modifiées ensemble\
**C.** L'effet d'une seule hypothèse, les autres restant fixes
:::

::: exam-answer
**Question 1, réponse B** *(A8)*. On actualise la valeur terminale sur cinq ans avant de l'ajouter.

**A** : On a oublié de retirer la dette nette.\
**C** : On a oublié d'actualiser la valeur terminale.
:::

::: exam-answer
**Question 2, réponse A** *(A8)*. La croissance finale doit rester inférieure à celle de l'économie.

**B** : Il le pourrait tant que le taux dépasse 8 %, et c'est bien le danger.\
**C** : Une croissance trop forte donne une valeur trop élevée.
:::

::: exam-answer
**Question 3, réponse C** *(A8)*. On identifie ainsi celle qui mérite le plus de travail.

**A** : C'est un modèle inversé (*reverse DCF*).\
**B** : C'est une analyse de scénarios.
:::

Notre modèle repose sur une série d'hypothèses : ventes, marges, investissements. Nous les avons posées un peu vite. D'où viennent-elles ? De l'étude du secteur et de l'entreprise, à laquelle les deux prochains chapitres sont consacrés.

::: summary
- Un modèle complet relie ventes, machines, stocks et financement, et oblige à la **cohérence**.
- Valeur par action = (FCFF actualisés au WACC + valeur terminale actualisée − dette nette) ÷ nombre d'actions.
- La valeur terminale pèse l'essentiel : on la contrôle avec un multiple.
- **Modèle inversé** : trouver l'hypothèse contenue dans le prix.
- **Sensibilité** : une hypothèse à la fois. **Scénario** : plusieurs ensemble.
- Croissance finale inférieure à celle de l'économie, avec des investissements suffisants.
:::
