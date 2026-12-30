## TP : le comité d'investissement

Le dossier de l'usine revient devant vous. Avant les questions, faites l'exercice complet, sur une feuille.

**Le dossier.** Investissement de 10 M€. Flux après impôt : 2,0 ; 3,0 ; 3,5 ; 3,5 ; 3,0. Taux de 9 %.

1. Recalculez la NPV et l'IRR, à la calculatrice.
2. Que devient la NPV si les flux arrivent tous **un an plus tard** ?
3. Que devient-elle si chaque flux est inférieur de 10 % ?
4. L'entreprise a déjà payé 0,4 M€ d'études. Que faut-il en faire ?
5. Si la demande explose, une deuxième ligne pourra être ajoutée. Comment en tenir compte ?

::: info
**Réponses.** (1) {{= npv(0.09,[-10,2,3,3.5,3.5,3]) ; 2}} M€ et {{= irr([-10,2,3,3.5,3.5,3])*100 ; 2}} %. (2) {{= npv(0.09,[-10,0,2,3,3.5,3.5,3]) ; 2}} M€ : un an de retard emporte presque les deux tiers de la valeur. (3) {{= npv(0.09,[-10,1.8,2.7,3.15,3.15,2.7]) ; 2}} M€. (4) Rien : c'est un coût irrécupérable. (5) C'est une option de taille : elle ajoute une valeur positive.
:::

Regardez les réponses 2 et 3. Dix pour cent d'erreur sur les flux, et il ne reste presque rien. Un an de retard, et la valeur fond des deux tiers. Nadia signerait-elle ? Oui, dit-elle, « mais je veux un point d'étape à six mois, avec le droit d'arrêter ». Elle vient d'acheter une option d'abandon.

### Douze questions, dix-huit minutes

{{questions:tp-entreprise}}

### Correction

{{answers:tp-entreprise}}
