## Qui est le meilleur ?

Fin d'année. Octave a fait 12 %. Salomé, 7 %. Octave commande déjà le champagne. Nadia lève un doigt : « Avec quel risque ? »

| | Rendement | Écart type | Bêta |
|---|:---:|:---:|:---:|
| **Octave** | 12 % | 24 % | 1,5 |
| **Salomé** | 7 % | 8 % | 0,6 |
| **Marché** | 8 % | 14 % | 1,0 |
| Sans risque | 3 % | 0 | 0 |

### Quatre arbitres

**1. Sharpe** : rendement excédentaire par unité de risque **total**.

$$ S = \frac{R_p - R_f}{\sigma_p} $$

Octave {{= 9/24 ; 3}}. Salomé **{{= 4/8 ; 3}}**. Marché {{= 5/14 ; 3}}.

Limite : il ne veut rien dire en lui-même (0,5, c'est bien ?), et il devient absurde quand le rendement excédentaire est négatif : plus de risque l'« améliore ».

**2. M²** (Modigliani et Modigliani) : le même classement, mais en **pour cent**. Si l'on ramenait le portefeuille au **même risque** que le marché, combien rapporterait-il ?

$$ M^2 = S_p \times \sigma_m + R_f $$

Octave : 0,375 × 14 + 3 = **{{= 0.375*14+3 ; 2}} %**. Salomé : 0,5 × 14 + 3 = **{{= 10 ; 2}} %**. Contre 8 % pour le marché. L'écart (*M² alpha*) vaut {{= 0.25 ; 2}} et {{= 2 ; 2}} point.

**3. Treynor** : rendement excédentaire par unité de risque **systématique**.

$$ T = \frac{R_p - R_f}{\beta_p} $$

Octave {{= 6 ; 2}}. Salomé **{{= 4/0.6 ; 2}}**. Marché {{= 5 ; 2}}.

**4. Alpha de Jensen** : combien au-dessus de ce que **méritait** son bêta ?

$$ \alpha_p = R_p - [R_f + \beta_p (R_m - R_f)] $$

Octave : 12 − (3 + 7,5) = **{{= 1.5 ; 2}} %**. Salomé : 7 − (3 + 3) = **{{= 1 ; 2}} %**.

### Et le gagnant est…

Sharpe, M², Treynor : **Salomé**. Jensen : **Octave**. L'arbitre dépend de la question.

::: remember
**Le portefeuille est toute la fortune du client ?** Le risque total compte : **Sharpe, M²**.
**Il n'est qu'un morceau d'un ensemble bien diversifié ?** Seul le systématique compte : **Treynor, alpha**.
:::

L'alpha de Jensen a une unité agréable, mais il ignore le levier : doublez le portefeuille à crédit, l'alpha double. Treynor, non.

Octave est mauvais perdant : « On a presque le même Treynor ! » Exact. Presque tout son écart vient du risque **spécifique**, celui qui n'est pas payé. Avec les mêmes idées et cinquante titres au lieu de douze, il gagnerait partout. Il soupire, et note l'idée.

### Sept lignes

```python
fonds = {"Octave": (12, 24, 1.5), "Salomé": (7, 8, 0.6), "Marché": (8, 14, 1.0)}
rf, rm, sm = 3, 8, 14
print("            Sharpe     M²   Treynor   alpha")
for nom, (r, s, b) in fonds.items():
    sharpe = (r - rf) / s
    print(f"{nom:<10} {sharpe:7.3f} {sharpe * sm + rf:6.2f} {(r - rf) / b:9.2f} {r - (rf + b * (rm - rf)):7.2f}")
```

{{output}}

### Ce que les ratios ne voient pas

- Ils regardent le **passé**.
- Ils supposent que l'écart type dit tout. Un vendeur d'options gagne un peu chaque mois, puis perd tout : son Sharpe est magnifique jusqu'à la veille.
- Un an ne prouve rien. Pour qu'un alpha de 1 % se distingue du hasard, il faut souvent **des décennies** (chapitre 12).

### À l'examen

{{drill:ch088}}

::: summary
- **Sharpe** = (R~p~ − R~f~) ÷ σ. **Treynor** = (R~p~ − R~f~) ÷ β.
- **M²** = Sharpe × σ~m~ + R~f~ : même classement que Sharpe, en %.
- **Alpha de Jensen** = R~p~ − CAPM.
- Portefeuille unique : Sharpe, M². Morceau d'un tout diversifié : Treynor, alpha.
- σ : risque total. β : risque systématique.
:::
