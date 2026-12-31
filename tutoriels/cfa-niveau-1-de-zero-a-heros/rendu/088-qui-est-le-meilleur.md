## Comparer deux gérants

Fin d'année. Le fonds A a gagné 12 %. Le fonds B a gagné 7 %. Le marché a fait 8 %. Le gérant du fonds A demande une prime. La mérite-t-il ?

Nadia pose la question que vous poseriez maintenant, vous aussi : avec quel risque ?

| | Rendement | Écart type | Bêta |
|---|:---:|:---:|:---:|
| **Fonds A** | 12 % | 24 % | 1,5 |
| **Fonds B** | 7 % | 9 % | 0,6 |
| **Marché** | 8 % | 14 % | 1,0 |
| Sans risque | 3 % | 0 % | 0 |

Le fonds A a pris beaucoup plus de risques. Il faut donc une mesure qui en tienne compte. Il en existe quatre, et elles ne désigneront pas toutes le même gagnant.

### Le ratio de Sharpe

Vous le connaissez. On prend ce que le fonds a gagné **de plus** que le placement sans risque, et l'on divise par son risque total.

$$ S = \frac{R_p - R_f}{\sigma_p} $$

- Fonds A : (12 − 3) ÷ 24 = 0,375.
- Fonds B : (7 − 3) ÷ 9 = **0,444**.
- Marché : (8 − 3) ÷ 14 = 0,357.

Pour chaque point de risque, B a rapporté 0,44 point et A seulement 0,38. A a gagné plus parce qu'il a **pris** plus de risque, pas parce qu'il l'a mieux employé.

Ce ratio a deux défauts. D'abord, 0,44 ne parle à personne. Est-ce beaucoup ? Ensuite, il devient trompeur quand le fonds a fait moins bien que le placement sans risque : dans ce cas, plus il est risqué, plus le ratio paraît bon.

### M² : le même classement, en pour cent

Pour comparer équitablement, imaginons que l'on ramène chaque fonds au **même risque** que le marché, 14 %.

*Le fonds B est trop calme* : 9 %. On emprunte à 3 % pour en acheter davantage, 14 ÷ 9 = 1,556 fois plus. Le rendement devient 1,556 × 7 − 0,556 × 3 = **9,22 %**.

*Le fonds A est trop agité* : 24 %. On n'en garde que 14 ÷ 24 = 58 %, et l'on place le reste à 3 %. Le rendement devient **8,25 %**.

À risque égal, B rapporte donc 9,22 %, A 8,25 %, et le marché 8 %. Cette fois, tout le monde comprend. La mesure s'appelle **M²** (« M-carré »), d'après ses auteurs, Franco et Leah Modigliani. On la calcule directement :

$$ M^2 = S_p \times \sigma_m + R_f $$

Le classement est toujours le même que celui de Sharpe.

### Treynor : ne compter que le risque récompensé

Supposons que le fonds A ne soit qu'une petite partie d'un grand portefeuille. Une bonne part de son risque disparaîtra alors par diversification. Il ne serait pas juste de la lui reprocher. On divise donc par le **bêta** au lieu de l'écart type. C'est le **ratio de Treynor** :

$$ T = \frac{R_p - R_f}{\beta_p} $$

- Fonds A : 9 ÷ 1,5 = 6,00.
- Fonds B : 4 ÷ 0,6 = **6,67**.
- Marché : 5 ÷ 1 = 5,00.

Les deux font mieux que le marché, et B reste devant.

### L'alpha de Jensen : combien au-dessus de la droite ?

La dernière mesure utilise la SML du chapitre précédent. Compte tenu de son bêta, quel rendement le fonds **devait-il** donner ? Et combien a-t-il donné en plus ? Cette différence est l'**alpha de Jensen** :

$$ \alpha_p = R_p - [R_f + \beta_p (R_m - R_f)] $$

- Fonds A : on attendait 3 + 1,5 × 5 = 10,5. Il a fait 12. Alpha : **1,5 %**.
- Fonds B : on attendait 3 + 0,6 × 5 = 6. Il a fait 7. Alpha : **1,0 %**.

Cette fois, c'est A qui gagne ! Pourquoi ? Parce que l'alpha dépend de la taille du pari. Si B empruntait pour doubler son portefeuille, son alpha doublerait, sans que son gérant soit devenu meilleur. Rapporté au bêta, B a produit 1 ÷ 0,6 = 1,67 par unité de risque et A 1,5 ÷ 1,5 = 1.

Le programme rassemble les résultats.

```python
fonds = {"Fonds A": (12, 24, 1.5), "Fonds B": (7, 9, 0.6), "Marché": (8, 14, 1.0)}
rf, rm, sm = 3, 8, 14
print("            Sharpe     M²   Treynor   alpha")
for nom, (r, s, b) in fonds.items():
    sharpe = (r - rf) / s
    print(f"{nom:<10} {sharpe:7.3f} {sharpe * sm + rf:6.2f} {(r - rf) / b:9.2f} {r - (rf + b * (rm - rf)):7.2f}")
```

```text
            Sharpe     M²   Treynor   alpha
Fonds A      0.375   8.25      6.00    1.50
Fonds B      0.444   9.22      6.67    1.00
Marché       0.357   8.00      5.00    0.00
```

### Quelle mesure choisir ?

Posez-vous une question : ce fonds représente-t-il **toute** la fortune du client ?

- **Oui.** Le client supporte tout le risque du fonds. On utilise le risque **total** : Sharpe ou M².
- **Non**, il n'est qu'une partie d'un ensemble bien diversifié. Seul le risque **systématique** compte : Treynor ou alpha.

### Ce que ces mesures ne disent pas

Elles regardent le **passé**. Rien n'assure que le gérant recommencera.

Elles supposent que l'écart type décrit bien le risque. Un fonds qui vend des options encaisse une petite prime chaque mois et perd énormément une fois tous les dix ans. Son ratio de Sharpe est magnifique, jusqu'à ce jour-là.

Enfin, une seule année ne prouve rien. Pour distinguer un alpha de 1 % de la simple chance, il faut souvent des dizaines d'années de données (chapitre 12).

Nadia n'accordera donc pas la prime cette année. Elle demandera d'abord dix ans de résultats.

### À l'examen

::: exam-question
**Question 1.** Un fonds a rapporté 14 %, avec un écart type de 20 %. Le taux sans risque est de 4 %, l'écart type du marché de 16 %. Quel est son M² ?

**A.** 16,5 %\
**B.** 8,0 %\
**C.** 12,0 %
:::

::: exam-question
**Question 2.** Un fonds a rapporté 9 % avec un bêta de 0,8. Le marché a fait 10 %, le taux sans risque est de 2 %. Quel est l'alpha de Jensen ?

**A.** 0,6 %\
**B.** 7,0 %\
**C.** −1,0 %
:::

::: exam-question
**Question 3.** Un investisseur confie toute son épargne à un seul fonds. Quelle mesure lui convient le mieux ?

**A.** Le bêta\
**B.** Le ratio de Sharpe\
**C.** Le ratio de Treynor
:::

::: exam-answer
**Question 1, réponse C** *(P3)*. On ramène le fonds au risque du marché : (14 − 4) ÷ 20 donne 0,5 par unité de risque, puis 0,5 × 16 + 4.

**A** : On a inversé les deux écarts types.\
**B** : On a oublié d'ajouter le taux sans risque.
:::

::: exam-answer
**Question 2, réponse A** *(P3)*. Le CAPM exigeait 2 + 0,8 × (10 − 2) = 8,4 %. L'alpha est la différence avec les 9 % obtenus.

**B** : C'est le rendement excédentaire, sans retirer la part due au bêta.\
**C** : On a comparé au marché sans tenir compte du bêta.
:::

::: exam-answer
**Question 3, réponse B** *(P3)*. Il supporte tout le risque du fonds, spécifique compris.

**A** : C'est une mesure de risque, pas de performance.\
**C** : Il suppose que le risque spécifique est diversifié ailleurs.
:::

Nous savons mesurer le travail d'un gérant. Mais en quoi consiste ce travail, et pour qui l'accomplit-il ?

::: summary
- **Sharpe** = (R~p~ − R~f~) ÷ σ~p~. **M²** = Sharpe × σ~m~ + R~f~ : même classement, en pour cent.
- **Treynor** = (R~p~ − R~f~) ÷ β~p~. **Alpha de Jensen** = R~p~ − [R~f~ + β~p~(R~m~ − R~f~)].
- Le fonds est toute la fortune : risque total, Sharpe et M². Une partie d'un ensemble diversifié : Treynor et alpha.
- L'alpha augmente avec le levier ; Treynor non.
- Ces mesures portent sur le passé, et un an ne prouve rien.
:::
