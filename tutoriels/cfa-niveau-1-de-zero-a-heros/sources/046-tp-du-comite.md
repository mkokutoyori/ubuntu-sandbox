## TP : décider de l'usine

Le comité se réunit et le dossier de l'usine est sur la table. Avant les questions d'examen, faites l'exercice complet, avec votre calculatrice et une feuille.

**Le dossier.** Investissement de 10 millions d'euros aujourd'hui. Flux après impôt : 2,0 ; 3,0 ; 3,5 ; 3,5 ; 3,0. Taux exigé : 9 %.

1. Recalculez la NPV et l'IRR.
2. Le chantier prend du retard et tous les flux arrivent **un an plus tard**. Que devient la NPV ?
3. Les ventes déçoivent et chaque flux est inférieur de 10 % aux prévisions. Que devient-elle ?
4. L'entreprise a déjà payé 0,4 million d'études. Où faut-il les mettre ?
5. Si la demande dépasse les prévisions, on pourra ajouter une seconde ligne de production. Comment en tenir compte ?

Cherchez avant de lire la suite.

**Réponses.**

1. La NPV est de {{= npv(0.09,[-10,2,3,3.5,3.5,3]) ; 2}} million et l'IRR de {{= irr([-10,2,3,3.5,3.5,3])*100 ; 2}} %.
2. Elle tombe à {{= npv(0.09,[-10,0,2,3,3.5,3.5,3]) ; 2}} million. Un an de retard fait disparaître presque les deux tiers de la valeur, alors que l'on reçoit exactement les mêmes sommes.
3. Elle tombe à {{= npv(0.09,[-10,1.8,2.7,3.15,3.15,2.7]) ; 2}} million. Le projet est à peine rentable.
4. Nulle part. L'argent est dépensé quoi que l'on décide : c'est un coût irrécupérable.
5. C'est une option réelle de taille. Elle ajoute une valeur positive à la NPV.

Que faut-il décider ? Le projet crée de la valeur, mais il est fragile : 10 % d'erreur sur les prévisions, et il ne reste presque rien. Nadia, qui dirige le comité, propose une solution raisonnable : accepter, avec un point d'étape au bout de six mois et le droit d'arrêter. Elle vient d'ajouter au projet une option d'abandon.

### Douze questions, dix-huit minutes

{{questions:tp-entreprise}}

### Correction

{{answers:tp-entreprise}}

Vous avez vu comment une entreprise est dirigée, financée et développée. Il est temps de changer de place et de redevenir l'acheteur. À 24 euros, l'action Merisier est-elle une bonne affaire ? C'est la question de la partie suivante, et celle qui a ouvert ce livre.
