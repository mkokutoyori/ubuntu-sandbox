## Calculer avec les monnaies

Deux calculs seulement, mais ils tombent presque à chaque fois : le **cours croisé** et le **cours à terme**. Écrivez toujours les unités. Vous avez appris à le faire en physique, et vous savez ce que coûte un oubli de conversion.

### Le cours croisé

On connaît USD/EUR = 1,10 (dollars par euro) et JPY/USD = 150 (yens par dollar). Combien de yens pour un euro ?

$$ \frac{JPY}{EUR} = \frac{JPY}{USD} \times \frac{USD}{EUR} = 150 \times 1{,}10 $$

Les dollars se simplifient : **{{= 165 ; 0}} yens par euro**. C'est le **cours croisé** (*cross-rate*).

Autre cas. USD/EUR = 1,10 et USD/GBP = 1,25. Combien de livres pour un euro ? Il faut GBP/EUR. On **retourne** le second : GBP/USD = 1 ÷ 1,25 = 0,80. Puis 0,80 × 1,10 = **{{= 0.88 ; 2}} livre par euro**.

::: remember
Écrivez les fractions, et multipliez de façon que la devise intermédiaire **se simplifie**. Si elle ne se simplifie pas, retournez l'un des deux cours.
:::

Si une banque affiche un cours croisé différent, on fait le tour : euros → dollars → livres → euros. C'est l'**arbitrage triangulaire**. Avec GBP/EUR affiché à 0,90, partons de 1 000 euros : 900 livres, puis 900 × 1,25 = 1 125 dollars, puis 1 125 ÷ 1,10 = **{{= 1125/1.1 ; 2}} euros**. Un cycle dans un graphe dont le produit des poids dépasse 1 : vous pourriez l'écrire ce soir. Des machines l'ont fait avant vous.

### Le cours à terme

Rappel du chapitre 7 : l'absence d'arbitrage impose

$$ F_{A/B} = S_{A/B} \times \frac{1 + r_A\,\tau}{1 + r_B\,\tau} $$

où τ est la durée en années (souvent jours ÷ 360). C'est la **parité couverte des taux d'intérêt** (*covered interest rate parity*).

{{let fw = 1.1*(1+0.05*0.5)/(1+0.03*0.5)}}
USD/EUR = 1,1000. Taux à 6 mois : 5 % en dollars, 3 % en euros, par an. F = 1,10 × (1 + 0,025) ÷ (1 + 0,015) = **{{= fw ; 4}}**.

Vérifions par les deux chemins, avec 1 000 000 d'euros :

```python
spot, r_usd, r_eur, duree = 1.10, 0.05, 0.03, 0.5
terme = spot * (1 + r_usd * duree) / (1 + r_eur * duree)
chemin_euro = 1_000_000 * (1 + r_eur * duree)
chemin_dollar = 1_000_000 * spot * (1 + r_usd * duree) / terme
print("terme :", round(terme, 5), "|", round(chemin_euro, 2), "euros contre", round(chemin_dollar, 2))
```

{{output}}

Égaux. L'euro, dont le taux est plus bas, vaut **plus cher** à terme : il cote avec une **prime** (*forward premium*). Le dollar cote avec une **décote** (*forward discount*).

::: remember
La devise au taux **élevé** décote. La devise au taux **bas** a une prime. Moyen de vérifier : si F > S, le taux de la devise de **prix** (au numérateur) est le plus grand.
:::

### Les points de terme

Les professionnels ne citent pas F, mais l'écart F − S, en **points**. Un point vaut 0,0001 pour la plupart des devises, et **0,01** pour le yen.

Ici : {{= fw ; 4}} − 1,1000 = {{= fw-1.1 ; 4}}, soit **+{{= (fw-1.1)*10000 ; 0}} points**.

Dans l'autre sens : spot de 1,2500, points à trois mois de −32,5. Le terme est 1,2500 − 0,00325 = **{{= 1.24675 ; 5}}**. Pour le yen : spot de 150,20, points de −85 : 150,20 − 0,85 = **{{= 149.35 ; 2}}**.

**En pourcentage** : la prime est F ÷ S − 1 = **{{= (fw/1.1-1)*100 ; 2}} %** sur six mois. Remarquez : c'est à peu près l'écart de taux, (5 % − 3 %) ÷ 2 = 1 %. Une excellente façon de vérifier un ordre de grandeur en trois secondes.

### Le terme prédit-il l'avenir ?

Non. Le cours à terme est un **calcul**, tiré de quatre nombres connus aujourd'hui. Il ne contient aucune opinion. Dans la réalité, emprunter la devise au taux bas pour placer dans celle au taux élevé, **sans** se couvrir, gagne souvent un peu, et parfois perd beaucoup d'un seul coup. On appelle cela le *carry trade*. Asymétrie négative, vous vous souvenez ?

::: question
À quoi sert alors le cours à terme pour Merisier ?
:::

À dormir. L'entreprise doit payer 2 millions de dollars dans six mois. Elle les achète aujourd'hui à terme, à {{= fw ; 4}} dollar par euro : la facture sera de 2 000 000 ÷ {{= fw ; 4}} = **{{= 2000000/fw ; 0}} euros** (sans arrondir le cours), quoi qu'il arrive. Elle renonce à une bonne surprise pour en éviter une mauvaise.

### À l'examen

{{drill:ch024}}

::: summary
- Cours croisé : multiplier les fractions pour que la devise commune **se simplifie**, au besoin en retourner une.
- Terme : F~A/B~ = S × (1 + r~A~τ) ÷ (1 + r~B~τ). Le taux du numérateur va au numérateur.
- Taux élevé → **décote** à terme. Taux bas → **prime**.
- Points : ÷ 10 000, sauf le yen, ÷ 100.
- Prime en % ≈ écart de taux × durée. Le terme n'est **pas** une prévision.
:::
