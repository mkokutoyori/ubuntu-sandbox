## Calculer avec les monnaies : cours croisé et cours à terme

Merisier vend un vélo à un client japonais. Le comptable connaît le prix de l'euro en dollars et le prix du dollar en yens, mais personne ne lui donne le prix de l'euro en yens. Par ailleurs, il voudrait connaître dès aujourd'hui le montant en euros d'une facture en dollars à payer dans six mois.

Ce sont deux petits problèmes de calcul. Ils ne demandent aucune notion nouvelle, seulement de la rigueur dans l'écriture des unités. Comme ils reviennent très souvent à l'examen, nous allons les faire lentement.

### Passer par une troisième monnaie

On sait que USD/EUR = 1,10, c'est-à-dire 1,10 dollar par euro, et que JPY/USD = 150, c'est-à-dire 150 yens par dollar. Combien de yens pour un euro ?

Faisons le trajet. Avec un euro, j'obtiens 1,10 dollar. Avec chaque dollar, j'obtiens 150 yens. J'ai donc 1,10 × 150 = **165 yens**.

Écrivons-le avec les unités, comme en physique :

$$ \frac{JPY}{EUR} = \frac{JPY}{USD} \times \frac{USD}{EUR} = 150 \times 1{,}10 $$

Le dollar apparaît une fois en haut et une fois en bas : il se simplifie, et il reste bien des yens par euro. Un cours obtenu ainsi s'appelle un **cours croisé** (*cross-rate*).

Parfois, les fractions ne se présentent pas dans le bon sens. On connaît USD/EUR = 1,10 et USD/GBP = 1,25. Combien de livres pour un euro ? Le dollar est en haut dans les deux cours, donc il ne se simplifie pas. On **retourne** le second : si une livre vaut 1,25 dollar, un dollar vaut 1 ÷ 1,25 = 0,80 livre. On peut alors multiplier : 0,80 livre par dollar × 1,10 dollar par euro = **0,88 livre par euro**.

::: remember
Écrivez les cours sous forme de fractions. Multipliez-les de façon que la monnaie intermédiaire se simplifie. Si elle ne se simplifie pas, retournez l'un des deux.
:::

### Si un cours ne colle pas avec les autres

Une banque affiche 0,90 livre par euro, alors que nous venons de calculer 0,88. Nous savons depuis le chapitre 7 ce que cela permet. Partons de 1 000 euros.

1. Chez cette banque, ils donnent 900 livres.
2. Les 900 livres donnent 900 × 1,25 = 1 125 dollars.
3. Les 1 125 dollars donnent 1 125 ÷ 1,10 = **1 022,73 euros**.

On a fait le tour et gagné plus de 22 euros sans risque. C'est un **arbitrage triangulaire**. Des programmes surveillent ces écarts en permanence, si bien qu'ils ne durent pas.

### Fixer aujourd'hui le cours d'un échange futur

Venons-en au second problème. Au chapitre 7, nous avons calculé un cours à terme en comparant deux chemins : garder ses euros et les placer, ou les changer en dollars et placer les dollars. Les deux doivent mener au même endroit. La formule était pour un an. Pour une autre durée, on adapte les taux :

$$ F_{A/B} = S_{A/B} \times \frac{1 + r_A\,\tau}{1 + r_B\,\tau} $$

S est le cours au comptant, F le cours à terme, r~A~ et r~B~ les taux annuels des deux monnaies, et τ (« tau ») la durée en fraction d'année : 0,5 pour six mois. Pour trouver les taux à appliquer, il suffit de respecter les places : la monnaie écrite en haut du cours a son taux en haut de la fraction. Cette relation s'appelle la **parité couverte des taux d'intérêt** (*covered interest rate parity*). « Couverte » signifie que l'on s'est protégé, puisque le cours de retour est fixé d'avance.

Appliquons. USD/EUR = 1,1000. Les taux à six mois sont de 5 % par an en dollars et de 3 % par an en euros. Sur six mois, cela fait 2,5 % et 1,5 %. Donc F = 1,10 × 1,025 ÷ 1,015 = **1,1108 dollar par euro**.

Vérifions en suivant réellement les deux chemins avec un million d'euros.

```python
spot, r_usd, r_eur, duree = 1.10, 0.05, 0.03, 0.5
terme = spot * (1 + r_usd * duree) / (1 + r_eur * duree)
chemin_euro = 1_000_000 * (1 + r_eur * duree)
chemin_dollar = 1_000_000 * spot * (1 + r_usd * duree) / terme
print("terme :", round(terme, 5), "|", round(chemin_euro, 2), "euros contre", round(chemin_dollar, 2))
```

```text
terme : 1.11084 | 1015000.0 euros contre 1015000.0
```

Les deux chemins donnent exactement la même somme. Il n'y a pas d'argent gratuit, donc le cours est le bon.

Observez que l'euro vaut un peu plus cher à terme (1,1108) qu'au comptant (1,1000). On dit qu'il a une **prime** (*forward premium*). Le dollar, à l'inverse, a une **décote** (*forward discount*).

::: remember
La monnaie dont le taux d'intérêt est le plus **élevé** a une décote à terme ; celle dont le taux est le plus **bas** a une prime. Servez-vous-en pour vérifier que vous n'avez pas inversé la fraction.
:::

### Les points de terme

La différence entre 1,1108 et 1,1000 est petite. Les professionnels l'expriment donc dans une unité à elle, le **point** : un point vaut 0,0001 pour la plupart des monnaies. Ici : 0,0108 ÷ 0,0001 = **+108 points**. Le yen fait exception, car un dollar vaut plus de cent yens : son point vaut 0,01.

À l'examen, on donne souvent le cours au comptant et les points. Il suffit d'ajouter ou de retirer.

- Comptant 1,2500, points −32,5 : 1,2500 − 0,00325 = **1,24675**.
- Comptant 150,20 yens par dollar, points −85 : 150,20 − 0,85 = **149,35**.

On peut aussi exprimer l'écart en pourcentage : 1,1108 ÷ 1,1000 − 1 = **0,99 %** pour six mois. C'est à peu près la moitié de l'écart entre les deux taux, (5 % − 3 %) × 0,5 = 1 %. Voilà un moyen de contrôler un résultat en quelques secondes.

### Le cours à terme prédit-il l'avenir ?

On pourrait croire que le marché s'attend à voir l'euro monter à 1,1108. Ce n'est pas ce que dit le calcul. Regardez les ingrédients : le cours d'aujourd'hui et deux taux d'aujourd'hui. Personne n'a donné son avis sur l'avenir. Le cours à terme est le seul prix qui ne permet pas d'arbitrage, rien de plus.

::: question
Que se passe-t-il si j'emprunte dans la monnaie au taux bas pour placer dans celle au taux élevé, sans me couvrir ?
:::

Vous gagnez la différence de taux tant que le cours ne bouge pas trop. Cette stratégie s'appelle le *carry trade*. Elle rapporte souvent un peu et, de temps en temps, perd beaucoup d'un coup, quand la monnaie au taux élevé s'effondre. C'est le profil d'asymétrie négative du chapitre 8, celui de l'assureur.

Pour Merisier, le cours à terme a une utilité bien plus simple. L'entreprise devra payer 2 millions de dollars dans six mois. En les achetant à terme aujourd'hui, elle sait que la facture sera de 2 000 000 ÷ 1,1108, soit environ **1 800 443 euros**, quoi qu'il arrive. Si le dollar baisse, elle regrettera de ne pas avoir attendu. S'il monte, elle sera protégée. Elle abandonne la possibilité d'une bonne surprise pour éviter une mauvaise.

### À l'examen

::: exam-question
**Question 1.** USD/EUR vaut 1,08 et CHF/USD vaut 0,90. Combien vaut CHF/EUR ?

**A.** 0,8333\
**B.** 1,2000\
**C.** 0,9720
:::

::: exam-question
**Question 2.** Le cours CAD/USD est de 1,3500. Les points de terme à six mois sont de −45. Quel est le cours à terme ?

**A.** 1,3455\
**B.** 1,3545\
**C.** 0,9000
:::

::: exam-question
**Question 3.** Le taux à un an est de 6 % en pesos et de 2 % en dollars. Le cours comptant est de 20 pesos par dollar. Quel est le cours à terme à un an, en pesos par dollar ?

**A.** 19,25\
**B.** 20,78\
**C.** 21,20
:::

::: exam-answer
**Question 1, réponse C** *(M8)*. Un euro vaut 1,08 dollar et un dollar vaut 0,90 franc. On multiplie, et les dollars se simplifient : 1,08 × 0,90.

**A** : Il faudrait diviser par des dollars par euro inversés : les unités ne correspondent pas.\
**B** : La division ne simplifie pas les dollars.
:::

::: exam-answer
**Question 2, réponse A** *(M8)*. Un point de terme vaut un dix-millième. On l'ajoute avec son signe : 1,3500 − 45 ÷ 10 000.

**B** : Les points sont négatifs : ils se retranchent.\
**C** : On a divisé les points par 100, comme pour le yen.
:::

::: exam-answer
**Question 3, réponse B** *(M8)*. 20 × 1,06 ÷ 1,02 : il faut plus de pesos par dollar, le peso décote.

**A** : Les taux sont inversés : le peso, au taux élevé, ne peut pas avoir une prime.\
**C** : On a oublié le taux d'intérêt en dollars.
:::

::: summary
- **Cours croisé** : on multiplie des fractions pour que la monnaie commune se simplifie ; au besoin, on en retourne une.
- **Cours à terme** : F~A/B~ = S × (1 + r~A~τ) ÷ (1 + r~B~τ). Le taux de la monnaie du haut va en haut.
- Taux élevé : **décote** à terme. Taux bas : **prime**.
- Un point vaut 0,0001, sauf pour le yen (0,01).
- L'écart en pourcentage est proche de l'écart de taux × la durée.
- Le cours à terme est un calcul d'arbitrage, pas une prévision.
:::
