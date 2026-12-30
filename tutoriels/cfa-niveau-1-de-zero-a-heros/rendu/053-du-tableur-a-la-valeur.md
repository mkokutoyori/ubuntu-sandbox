## Du tableur à la valeur

Au chapitre 38, vous avez projeté les comptes. Au chapitre 51, vous avez actualisé des flux donnés. Branchons la sortie du premier sur l'entrée du second. Vous connaissez ce geste : c'est un *pipeline*.

### Pourquoi passer par les comptes ?

On pourrait se contenter de dire « le bénéfice croîtra de 10 % ». Mais un modèle complet oblige à être **cohérent** : si les ventes montent, il faut des stocks, des machines, donc de l'argent, donc de la dette, donc des intérêts. Le modèle révèle ce que l'intuition oublie.

Il sert à trois choses : estimer une **valeur**, tester des **scénarios**, et comprendre ce que le **prix** suppose déjà.

### Adapter le modèle à l'entreprise

| Entreprise | Ce qui la fait vivre | Le bon modèle |
|------------|----------------------|---------------|
| Distributeur | magasins × ventes par m² | ventes comparables, ouvertures |
| Banque | encours × marge d'intérêt − pertes | bénéfice résiduel, P/B |
| Logiciel par abonnement | abonnés × prix − départs | cohortes, FCFF tardif, P/S |
| Matières premières | volumes × prix mondial | bénéfice normalisé sur un cycle |
| Service public | base d'actifs × rendement autorisé | dividendes |
| Merisier | volumes × prix × mix | FCFF, puis multiples pour contrôler |

Le degré de **détail** est un choix de conception. Un modèle à 300 lignes n'est pas plus juste ; il est plus long à déboguer. On détaille ce qui **compte** : ici, les volumes de vélos cargos et le coût des moteurs.

### Le modèle de Merisier, en entier

Hypothèses : ventes +10, +10, +8, +6, +5 % ; marge opérationnelle de 12,5 %, puis 13 % ; impôt de 25 % ; investissements de 24, puis 21 à 22 ; fonds de roulement à 17 % des ventes ; croissance finale de 2,5 % ; WACC de 8,25 %.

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

Regardez la dernière ligne. Il suffit de supposer que Merisier grandira en investissant beaucoup moins, et l'action paraît soudain très bon marché. C'est l'erreur la plus répandue des modèles : une croissance **gratuite**.

### Interroger le résultat

**1. La valeur terminale est-elle raisonnable ?** Elle représente l'essentiel. Vérifions-la autrement : divisée par l'EBITDA de l'année 5, quel multiple donne-t-elle ? S'il est de 20 alors que les voisins sont à 8, il y a un bogue. Ici, l'EBITDA de l'année 5 est d'environ 53, et la valeur terminale, avant actualisation, d'environ 339 : un multiple de 6,4. C'est un peu moins que les voisins, donc plutôt prudent.

**2. Que croit le marché ?** On garde le modèle, on cherche la croissance qui redonne 24 euros. C'est le **modèle inversé** (*reverse DCF*). Si le prix exige 10 % de croissance pendant quinze ans, la discussion devient concrète : « qui y croit ? ».

**3. À quoi le résultat est-il sensible ?** Un point de marge en moins, toutes les années, retire près de 8 % à l'EBIT. Et le WACC ? On fait bouger **une** hypothèse à la fois (analyse de **sensibilité**), puis plusieurs ensemble (analyse de **scénarios**).

::: remember
Une valorisation se présente avec une **fourchette** et ses hypothèses clés. « Entre 16 et 25 euros, selon la marge du vélo cargo » informe. « 20,83 euros » fait semblant.
:::

### Le contrôle qualité

Avant de croire un modèle, le vôtre ou celui d'un autre :

- le bilan projeté **s'équilibre**-t-il chaque année ?
- la croissance finale est-elle **inférieure** à celle de l'économie nominale ?
- le ROIC futur reste-t-il plausible, ou s'envole-t-il à 60 % ?
- le capex final permet-il **vraiment** la croissance finale ? Croître éternellement sans investir est une faute classique ;
- les marges dépassent-elles tout ce que le secteur a jamais connu ?

Ce sont des tests unitaires. Écrivez-les une fois, exécutez-les toujours.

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

::: summary
- Un modèle complet force la **cohérence** entre ventes, capital et financement.
- On choisit le modèle selon ce qui fait vivre l'entreprise.
- FCFF projetés + valeur terminale, au WACC, − dette nette, ÷ actions.
- *Reverse DCF* : quelle hypothèse le prix contient-il ?
- **Sensibilité** : une variable. **Scénario** : plusieurs. On donne une fourchette.
- Croissance finale sous celle de l'économie, capex final cohérent.
:::
