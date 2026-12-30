## Forwards et futures, de près

Le contrat est signé, le prix à terme est de 24,72. Neuf mois passent. L'action a bondi. Combien vaut mon contrat ?

### Prix et valeur : deux choses

- Le **prix** F~0~ : écrit dans le contrat. Il ne change plus.
- La **valeur** V : ce que l'on gagnerait en s'en débarrassant maintenant. Elle change tout le temps.

| Moment | Valeur pour l'acheteur |
|--------|-------------------------|
| **Signature** | **0** : personne ne paie rien |
| **En cours** | V~t~ = S~t~ − F~0~ ÷ (1 + r)^T−t^ |
| **Échéance** | V~T~ = S~T~ − F~0~ |

En cours, on compare ce que vaut l'action et ce que vaut la promesse de payer F~0~. Il reste trois mois, et S = 27 :

V = 27 − 24,72 ÷ 1,03^0,25^ = **2,46**. Pour le vendeur : −2,46.

(Si le sous-jacent verse encore des dividendes d'ici là, on les retire de S~t~.)

### Forwards sur taux

Un **FRA** (*forward rate agreement*) fixe aujourd'hui le taux d'un emprunt futur. Son prix est le **taux à terme** du chapitre 63.

Zéro-coupon : 3 % à 1 an, 4 % à 2 ans. Taux d'un prêt d'un an, dans un an : 1,04² ÷ 1,03 − 1 = **5,01 %**.

- L'**acheteur** du FRA (il paie le fixe) gagne quand les taux **montent** : il protège un futur **emprunteur**.
- Le vendeur gagne quand ils baissent : il protège un futur **prêteur**.

Règlement : on paie la différence, sur le notionnel, **actualisée**, car elle tombe au **début** de la période et non à la fin. Taux fixé de 5,01 %, taux réel de 6 %, 10 millions, un an : (0,06 − 0,0501) × 10 000 000 ÷ 1,06 = **93 396 euros** pour l'acheteur.

### Le future, ou le forward qui se règle chaque soir

Vous achetez un *future* : 100 onces d'or à 1 800. **Marge initiale** (*initial margin*) : 5 000 dollars. **Marge de maintien** (*maintenance margin*) : 4 000. Ce n'est pas un acompte : c'est un **dépôt de garantie**.

| Jour | Prix | Gain du jour | Solde avant appel | Appel | Solde |
|:---:|:---:|:---:|:---:|:---:|:---:|
| 0 | 1 800 | | | | 5 000 |
| 1 | 1 793 | −700 | 4 300 | | 4 300 |
| 2 | 1 788 | −500 | 3 800 | **1 200** | 5 000 |
| 3 | 1 799 | +1 100 | 6 100 | | 6 100 |

Sous 4 000, on remonte jusqu'à **5 000** (la marge **initiale**, pas celle de maintien). Total : 6 100 − 5 000 − 1 200 = −100 dollars, soit 100 × (1 799 − 1 800). Le compte est bon.

Ce règlement quotidien (*mark-to-market*, *daily settlement*) remet la **valeur** du contrat à **zéro** chaque soir. C'est la grande différence avec le forward, dont le gain s'accumule jusqu'à la fin.

| | Forward | Future |
|---|---|---|
| Lieu | OTC | bourse |
| Conditions | sur mesure | standard |
| Règlement | à la fin | **chaque jour** |
| Risque de contrepartie | oui | presque nul |
| Valeur en cours | s'accumule | revient à zéro chaque soir |

Un *future* sur taux court se cote **100 − taux**. À 97,50, il promet 2,50 %. Si le taux monte, le prix **baisse**. Valeur du point de base d'un contrat de 1 million sur 3 mois : 1 000 000 × 0,0001 × 90/360 = **25** dollars.

### Leurs prix diffèrent-ils ?

Si les taux sont constants, ou sans lien avec le prix du *future*, **non**. Sinon, un peu :

- prix du *future* et taux **montent ensemble** : l'acheteur reçoit ses gains quand les taux sont hauts, et les replace bien. Le *future* vaut **plus** cher que le forward ;
- ils vont en sens **contraires** : il vaut **moins**.

Pour les taux d'intérêt s'ajoute le **biais de convexité** (*convexity bias*) : le *future* gagne 25 dollars par point de base, toujours ; le forward, actualisé, gagne un peu plus quand les taux baissent qu'il ne perd quand ils montent. L'écart grandit avec la durée.

En pratique, la **compensation centrale** des contrats OTC, avec ses marges quotidiennes, rapproche de plus en plus les deux mondes.

### À l'examen

::: exam-question
**Question 1.** Un forward à 105 sur une action sans dividende a encore 6 mois à courir. L'action vaut 110, le taux est de 4 %. Que vaut le contrat pour l'acheteur ?

**A.** 5,00\
**B.** −7,04\
**C.** 7,04
:::

::: exam-question
**Question 2.** Un contrat a une marge initiale de 3 000 et une marge de maintien de 2 200. Le solde tombe à 1 900. Combien faut-il verser ?

**A.** 300\
**B.** 1 100\
**C.** 0
:::

::: exam-question
**Question 3.** Le prix d'un sous-jacent est positivement corrélé aux taux d'intérêt. Que vaut son contrat *future*, comparé au forward de même échéance ?

**A.** Un peu plus\
**B.** Exactement autant\
**C.** Un peu moins
:::

::: exam-question
**Question 4.** Une entreprise empruntera dans six mois et craint une hausse des taux. Que doit-elle faire ?

**A.** Acheter un FRA\
**B.** Vendre un FRA\
**C.** Acheter un *future* coté 100 − taux
:::

::: exam-answer
**Question 1, réponse C** *(D3)*. 110 − 105 ÷ 1,04^0,5^.

**A** : On a oublié d'actualiser le prix à terme.\
**B** : C'est la valeur pour le vendeur.
:::

::: exam-answer
**Question 2, réponse B** *(D4)*. On remonte à la marge initiale : 3 000 − 1 900.

**A** : On remonterait seulement à la marge de maintien.\
**C** : Le solde est passé sous la marge de maintien.
:::

::: exam-answer
**Question 3, réponse A** *(D4)*. Les gains quotidiens se replacent à des taux élevés.

**B** : Il faudrait des taux constants ou sans corrélation.\
**C** : Ce serait le cas avec une corrélation négative.
:::

::: exam-answer
**Question 4, réponse A** *(D3)*. Elle paie le taux fixe et gagne si les taux montent.

**B** : Elle perdrait davantage en cas de hausse.\
**C** : Son prix baisse quand les taux montent.
:::

::: summary
- Forward : valeur 0 à la signature ; V~t~ = S~t~ − PV(F~0~) ; S~T~ − F~0~ à la fin.
- **FRA** : l'acheteur gagne si les taux montent. Prix = taux à terme.
- Future : réglé chaque jour. Sous la marge de maintien, on remonte à la marge **initiale**.
- Future > forward si prix et taux montent ensemble.
- Taux court : cote = 100 − taux ; BPV = notionnel × 0,0001 × période.
:::
