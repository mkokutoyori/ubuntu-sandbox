## Qui est le meilleur ?

Fin d'année. Octave a fait 12 %. Salomé, 7 %. Octave commande déjà le champagne. Nadia lève un doigt : « Avec quel risque ? »

| | Rendement | Écart type | Bêta |
|---|:---:|:---:|:---:|
| **Octave** | 12 % | 24 % | 1,5 |
| **Salomé** | 7 % | 9 % | 0,6 |
| **Marché** | 8 % | 14 % | 1,0 |
| Sans risque | 3 % | 0 | 0 |

### Quatre arbitres

**1. Sharpe** : rendement excédentaire par unité de risque **total**.

$$ S = \frac{R_p - R_f}{\sigma_p} $$

Octave 0,375. Salomé **0,444**. Marché 0,357.

Lisez-le comme un prix au kilo : pour chaque point de risque supporté, Salomé a obtenu 0,44 point de rendement, Octave 0,38 seulement. Il a gagné plus parce qu'il a **pris** beaucoup plus, pas parce qu'il a mieux acheté.

Limite : il ne veut rien dire en lui-même (0,44, c'est bien ?), et il devient absurde quand le rendement excédentaire est négatif : plus de risque l'« améliore ».

**2. M²** (Modigliani et Modigliani) : le même classement, mais en **pour cent**. Si l'on ramenait le portefeuille au **même risque** que le marché, combien rapporterait-il ?

$$ M^2 = S_p \times \sigma_m + R_f $$

Octave : 0,375 × 14 + 3 = **8,25 %**. Salomé : 0,444 × 14 + 3 = **9,22 %**. Contre 8 % pour le marché. L'écart (*M² alpha*) vaut 0,25 et 1,22 point.

L'opération n'a rien d'abstrait. Salomé a un risque de 9, le marché de 14. Elle multiplie donc son portefeuille par 14 ÷ 9 = 1,56, en empruntant à 3 % les 56 % qui manquent. Rendement : 1,556 × 7 − 0,556 × 3 = 9,22 %. Octave fait l'inverse : il ne garde que 14 ÷ 24 = 58 % de son portefeuille, et laisse le reste à 3 %. À risque égal, on peut enfin comparer les rendements.

**3. Treynor** : rendement excédentaire par unité de risque **systématique**.

$$ T = \frac{R_p - R_f}{\beta_p} $$

Octave 6,00. Salomé **6,67**. Marché 5,00.

**4. Alpha de Jensen** : combien au-dessus de ce que **méritait** son bêta ?

$$ \alpha_p = R_p - [R_f + \beta_p (R_m - R_f)] $$

Octave : 12 − (3 + 7,5) = **1,50 %**. Salomé : 7 − (3 + 3) = **1,00 %**.

### Et le gagnant est…

Sharpe, M², Treynor : **Salomé**. Jensen : **Octave**. L'arbitre dépend de la question.

::: remember
**Le portefeuille est toute la fortune du client ?** Le risque total compte : **Sharpe, M²**.
**Il n'est qu'un morceau d'un ensemble bien diversifié ?** Seul le systématique compte : **Treynor, alpha**.
:::

L'alpha de Jensen a une unité agréable, mais il ignore le levier : doublez le portefeuille à crédit, l'alpha double. Treynor, non. C'est le cas ici : l'alpha d'Octave est de 1,5 pour un bêta de 1,5, soit 1 par unité de bêta ; celui de Salomé est de 1 pour 0,6, soit 1,67. Par unité de risque systématique, elle fait mieux.

Octave est mauvais perdant : « Mon Treynor bat celui du marché, et mon Sharpe à peine ! » Exact, et la différence a un nom : le risque **spécifique**, celui qui n'est pas payé. Avec un bêta de 1,5, le marché n'explique que 1,5 × 14 = 21 de ses 24 points de risque. S'il gardait les mêmes idées, mais réparties sur cinquante titres au lieu de douze, il s'approcherait de ces 21 points, et son Sharpe monterait à 9 ÷ 21 = 0,43. Mieux, mais encore un peu derrière Salomé. Il soupire, et note l'idée.

### Sept lignes

```python
fonds = {"Octave": (12, 24, 1.5), "Salomé": (7, 9, 0.6), "Marché": (8, 14, 1.0)}
rf, rm, sm = 3, 8, 14
print("            Sharpe     M²   Treynor   alpha")
for nom, (r, s, b) in fonds.items():
    sharpe = (r - rf) / s
    print(f"{nom:<10} {sharpe:7.3f} {sharpe * sm + rf:6.2f} {(r - rf) / b:9.2f} {r - (rf + b * (rm - rf)):7.2f}")
```

```text
            Sharpe     M²   Treynor   alpha
Octave       0.375   8.25      6.00    1.50
Salomé       0.444   9.22      6.67    1.00
Marché       0.357   8.00      5.00    0.00
```

### Ce que les ratios ne voient pas

- Ils regardent le **passé**.
- Ils supposent que l'écart type dit tout. Un vendeur d'options gagne un peu chaque mois, puis perd tout : son Sharpe est magnifique jusqu'à la veille.
- Un an ne prouve rien. Pour qu'un alpha de 1 % se distingue du hasard, il faut souvent **des décennies** (chapitre 12).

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
**Question 1, réponse C** *(P3)*. (14 − 4) ÷ 20 × 16 + 4.

**A** : On a inversé les deux écarts types.\
**B** : On a oublié d'ajouter le taux sans risque.
:::

::: exam-answer
**Question 2, réponse A** *(P3)*. 9 − (2 + 0,8 × 8).

**B** : C'est le rendement excédentaire, sans retirer la part due au bêta.\
**C** : On a comparé au marché sans tenir compte du bêta.
:::

::: exam-answer
**Question 3, réponse B** *(P3)*. Il supporte tout le risque du fonds, spécifique compris.

**A** : C'est une mesure de risque, pas de performance.\
**C** : Il suppose que le risque spécifique est diversifié ailleurs.
:::

::: summary
- **Sharpe** = (R~p~ − R~f~) ÷ σ. **Treynor** = (R~p~ − R~f~) ÷ β.
- **M²** = Sharpe × σ~m~ + R~f~ : même classement que Sharpe, en %.
- **Alpha de Jensen** = R~p~ − CAPM.
- Portefeuille unique : Sharpe, M². Morceau d'un tout diversifié : Treynor, alpha.
- σ : risque total. β : risque systématique.
:::
