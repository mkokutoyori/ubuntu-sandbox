# Partie 2 : Les méthodes quantitatives {.part}

::: part-intro
« Méthodes quantitatives » est un grand mot pour une idée simple : apprendre à mesurer. On commence par mesurer ce qu'un placement a rapporté. On apprend ensuite à comparer des sommes reçues à des dates différentes. Enfin, puisque personne ne connaît l'avenir, on apprend à décrire ce qui est incertain : c'est le rôle des statistiques et des probabilités. Vous retrouverez ces outils dans toutes les parties suivantes. Cette matière représente 11 à 14 % de l'examen, presque le double d'avant 2027.
:::

## Mesurer un rendement

Un gérant annonce : « Mon fonds a gagné 25 % l'an dernier. » Voilà qui semble excellent. Vous demandez ce qu'il a fait l'année d'avant. « Moins 20 %. » A-t-il donc gagné 5 % en deux ans ? Nous avons vu au chapitre précédent que l'on ne peut pas additionner des pourcentages de ce genre. Faisons le calcul avec 100 euros : après −20 %, il reste 80 euros ; après +25 %, on a 80 × 1,25 = 100 euros. Le fonds n'a rien gagné du tout.

Un pourcentage peut donc être exact et donner une idée fausse. Dans ce chapitre, nous allons apprendre à mesurer correctement ce qu'un placement a rapporté, sur une période, puis sur plusieurs, puis une fois payés les frais, les impôts et la hausse des prix.

### Le rendement sur une période

Camille achète une action Merisier 20 euros. Un an plus tard, l'action vaut 24 euros. Entre-temps, l'entreprise a distribué une partie de son bénéfice à ses propriétaires : Camille a reçu 0,60 euro par action. Une somme versée ainsi aux actionnaires s'appelle un **dividende**.

Combien a-t-elle gagné ? D'un côté, l'action vaut 4 euros de plus. De l'autre, elle a reçu 0,60 euro. En tout, 4,60 euros. Rapportés aux 20 euros investis, cela fait 4,60 ÷ 20 = 0,23, soit **23 %**.

Ce calcul s'appelle le **rendement sur la période de détention** (*holding period return*, abrégé HPR). En formule :

$$ R = \frac{P_1 - P_0 + D}{P_0} $$

P~0~ est le prix au début, P~1~ le prix à la fin et D l'argent reçu en cours de route. La formule dit donc : « ce que j'ai gagné, divisé par ce que j'avais mis ».

Le gain a deux sources, et il est souvent utile de les séparer. La hausse du prix est la **plus-value** (*capital gain*) : 4 ÷ 20 = 20 %. L'argent versé est le **revenu** (*income yield*) : 0,60 ÷ 20 = 3 %. Une jeune entreprise donne surtout de la plus-value, un prêt donne surtout du revenu.

Une précaution : un rendement ne veut rien dire sans sa durée. Gagner 23 % en un an est remarquable. Gagner 23 % en dix ans est médiocre.

### Plusieurs années à la suite

Que faire quand il y a plusieurs périodes ? Nous venons de le voir avec les −20 % et +25 % : on multiplie. Perdre 20 %, c'est garder 80 % de la somme, donc multiplier par 0,80. Gagner 25 %, c'est multiplier par 1,25. En tout : 0,80 × 1,25 = 1,00, donc un rendement total de 0 %.

Un exemple un peu plus long servira pour la suite.
Un fonds rapporte 12 %, puis −8 %, puis 20 %, puis 4 %. Au bout de quatre ans, 100 euros sont devenus 100 × 1,12 × 0,92 × 1,20 × 1,04 = **128,59 euros**.

Mais dire « 28,6 % en quatre ans » n'est pas pratique pour comparer avec un autre fonds suivi pendant six ans. On voudrait un nombre **par an**. Il faut donc faire une moyenne, et c'est là que les difficultés commencent, car il existe plusieurs moyennes. Elles ne répondent pas à la même question.

### Trois moyennes pour trois questions

**Première question : à quoi ressemble une année typique ?** On additionne les quatre rendements et on divise par quatre : (12 − 8 + 20 + 4) ÷ 4 = **7,00 %**. C'est la moyenne habituelle, appelée **moyenne arithmétique** (*arithmetic mean*). Si l'on tirait au hasard l'une de ces quatre années, c'est ce que l'on pourrait espérer gagner.

**Deuxième question : à quelle vitesse mon argent a-t-il réellement grandi ?** Essayons la réponse précédente. Si l'on avait gagné 7 % chaque année pendant quatre ans, on aurait 100 × 1,07^4^ = 131,08 euros. Or on n'a que 128,59 euros. La moyenne arithmétique est donc trop optimiste. On cherche le taux constant qui mène exactement au bon montant. C'est la question de la racine, vue au chapitre 3 :

$$ R_G = \left[(1{,}12)(0{,}92)(1{,}20)(1{,}04)\right]^{1/4} - 1 $$

soit **6,49 % par an**. C'est la **moyenne géométrique** (*geometric mean*) : on multiplie les facteurs (1 + R), on prend la racine correspondant au nombre d'années, et l'on retire 1.

::: question
Pourquoi la moyenne arithmétique est-elle plus élevée ?
:::

À cause des hauts et des bas. Reprenons +10 % suivi de −10 % : la moyenne arithmétique est 0 %, alors que l'on a perdu 1 %. La perte porte sur une somme plus grande que le gain qui l'a précédée, donc elle fait plus de dégâts. Plus les rendements sautent d'une année à l'autre, plus l'écart entre les deux moyennes se creuse. S'ils sont tous identiques, les deux moyennes sont égales.

**Troisième question : quel prix ai-je payé en moyenne ?** Vous investissez 1 000 euros par mois dans la même action, dont le prix est successivement de 20, 25 et 16 euros. La moyenne simple des prix est 20,33 euros. Mais regardons combien d'actions vous avez achetées : 1 000 ÷ 20 = 50 le premier mois, 40 le deuxième, 62,5 le troisième. Cela fait 152,5 actions pour 3 000 euros, soit 19,67 euros par action.

```python
prix = [20, 25, 16]
actions = sum(1000 / p for p in prix)
print("prix moyen payé :", round(3000 / actions, 3))
print("moyenne simple  :", round(sum(prix) / 3, 3))
```

```text
prix moyen payé : 19.672
moyenne simple  : 20.333
```

Avec une somme fixe, on achète **plus** d'actions quand elles sont bon marché. Les prix bas comptent donc davantage dans ce que l'on a vraiment payé. Le calcul que nous venons de faire s'appelle la **moyenne harmonique** (*harmonic mean*). Pour n prix :

$$ \bar X_H = \frac{n}{\frac{1}{X_1} + \frac{1}{X_2} + \dots + \frac{1}{X_n}} $$

Chaque 1/X~i~ représente le nombre d'actions achetées avec un euro au prix X~i~. On additionne ces quantités, puis on divise le nombre d'euros dépensés, n, par ce total : c'est bien « argent dépensé divisé par actions obtenues ». On l'utilise pour les prix moyens et pour les rapports de type « prix divisé par quelque chose ».

::: remember
**Harmonique ≤ géométrique ≤ arithmétique**, toujours dans cet ordre. Pour un rendement attendu sur une seule période, on prend l'arithmétique. Pour décrire la croissance réelle de l'argent sur plusieurs périodes, la géométrique. Pour un coût moyen à somme fixe, l'harmonique.
:::

Il reste un cas où la moyenne arithmétique trompe. Un fonds a gagné 5 % par an pendant neuf ans et 300 % la dixième année, parce qu'une petite entreprise de son portefeuille a été rachetée à prix d'or. Sa moyenne est (9 × 5 + 300) ÷ 10 = 34,5 %. Aucune de ses années ne ressemble à ce nombre. Une seule valeur extrême a emporté le calcul.

On peut réagir de deux façons.

- **Écarter les extrêmes.** On retire la plus haute et la plus basse des dix valeurs, et l'on fait la moyenne des huit autres : 5 %. C'est la **moyenne tronquée** (*trimmed mean*).
- **Les ramener à une limite.** On garde les dix années, mais on remplace la valeur extrême par la plus grande que l'on juge normale, disons 15 %. La moyenne devient (9 × 5 + 15) ÷ 10 = 6 %. C'est la **moyenne winsorisée** (*winsorized mean*).

Ces deux moyennes décrivent mieux une année ordinaire. Elles ne disent pas ce que l'investisseur a réellement gagné : les 300 % étaient bien réels. Si un vendeur vous montre l'une d'elles, demandez toujours ce qui a été retiré.

### Comparer des durées différentes

Un placement a rapporté 2 % en trois mois, un autre 7 % en un an. Lequel est le meilleur ? Pour comparer, il faut ramener le premier à un an. Une année contient quatre trimestres. Si le placement continue au même rythme, l'argent est multiplié quatre fois par 1,02 :

$$ (1{,}02)^4 - 1 $$

soit **8,24 %**. C'est mieux que 7 %. Remarquez que ce n'est pas 4 × 2 = 8 %, à cause des intérêts sur les intérêts. Cette opération s'appelle **annualiser**.

La règle générale : on prend 1 plus le rendement, on élève à la puissance « nombre de périodes dans une année », et l'on retire 1. Pour 3 % gagnés en 100 jours, il y a 365 ÷ 100 = 3,65 périodes dans l'année : 1,03^3,65^ − 1 = **11,39 %**. L'opération marche aussi dans l'autre sens. Un taux de 12 % par an correspond, par mois, à 1,12^1/12^ − 1 = 0,95 %.

::: warning
Annualiser suppose que la période observée va se répéter toute l'année. C'est raisonnable pour un compte rémunéré, beaucoup moins pour une action. Une hausse de 1 % en une seule journée, annualisée, donnerait plusieurs milliers de pour cent. Le calcul est juste, mais il n'annonce rien.
:::

Au chapitre 3, nous avons vu que les taux continus s'additionnent. Cela vaut aussi pour les rendements. Si une action passe de 30 à 33 euros, son rendement continu est ln(33 ÷ 30) = **9,53 %**. Pour avoir celui de la semaine, on additionne ceux des cinq jours.

### Ce qui reste vraiment dans la poche

Jusqu'ici, nous avons fait comme si Camille gardait tout. En réalité, plusieurs personnes se servent avant elle. Suivons 100 euros investis pendant un an dans un fonds.

Les titres achetés par le fonds gagnent 9 %, une fois payées les commissions d'achat et de vente. C'est le **rendement brut** (*gross return*). Il mesure le talent du gérant.

La société de gestion prélève ensuite 1 % pour ses frais. Il reste 8 % : c'est le **rendement net** (*net return*). C'est ce qui arrive chez le client.

L'État prélève un impôt sur ce gain, disons 30 %. Il reste 8 × 0,70 = 5,6 % : c'est le **rendement après impôt**.

Un dernier prélèvement ne figure sur aucun relevé. Pendant l'année, les prix ont augmenté de 2 % : ce qui coûtait 100 euros en coûte maintenant 102. Cette hausse générale des prix s'appelle l'**inflation**. Camille possède 105,60 euros. Combien de choses peut-elle acheter avec ? Il faut comparer 105,60 à 102, et non à 100 : 105,60 ÷ 102 = 1,0353. Elle peut donc acheter 3,53 % de choses en plus. C'est le **rendement réel**, le seul qui mesure ce que l'on a gagné en pouvoir d'achat. Le rendement qui ne tient pas compte de l'inflation est dit **nominal**.

$$ 1 + r_{\text{réel}} = \frac{1 + r_{\text{nominal}}}{1 + \pi} $$

La lettre π (pi) désigne ici l'inflation ; rien à voir avec le cercle. On **divise** par l'inflation au lieu de la soustraire. La soustraction, 5,6 − 2 = 3,6 %, donne une approximation rapide mais légèrement trop élevée, et l'examen propose souvent les deux réponses.

::: remember
Du plus flatteur au plus honnête : rendement **brut**, **net** de frais, **après impôt**, puis **réel**, c'est-à-dire corrigé de l'inflation. Avant de comparer deux rendements, vérifiez qu'ils sont du même type.
:::

### Investir avec de l'argent emprunté

Certains investisseurs n'investissent pas seulement leur argent. Supposons que vous disposiez de 100 euros et que vous en empruntiez 50 à 4 %. Vous achetez pour 150 euros d'un placement, qui rapporte 10 %.

Vous gagnez 15 euros. Vous devez payer 50 × 4 % = 2 euros d'intérêts. Il vous reste 13 euros. Or vous n'aviez mis que 100 euros à vous : votre rendement est donc de **13 %**, au lieu de 10 %. Investir avec de l'argent emprunté s'appelle utiliser un **effet de levier** (*leverage*), par comparaison avec le levier qui permet de soulever plus lourd.

$$ R_L = R_P + \frac{V_B}{V_E}(R_P - r_D) $$

R~L~ est votre rendement avec levier. R~P~ est celui du placement, V~B~ la somme empruntée, V~E~ votre propre mise et r~D~ le coût de l'emprunt. La formule dit : « je gagne le rendement du placement sur mon argent ; en plus, sur chaque euro emprunté, je garde la différence entre ce qu'il rapporte et ce qu'il coûte ». Avec nos nombres : 10 % + (50 ÷ 100) × (10 % − 4 %) = 13 %.

Et si le placement **perd** 10 % ? Vous perdez 15 euros et devez quand même 2 euros d'intérêts : −17 euros, soit **−17 %**. La formule le confirme : −10 % + 0,5 × (−10 % − 4 %). Le levier amplifie donc les gains comme les pertes. Il n'améliore pas un placement ; il rend ses résultats plus extrêmes.

### Combien devrait-on exiger ?

Tout ce qui précède regarde vers le passé. Mais quand on hésite à investir, la question est : « combien ce placement **devrait**-il me rapporter pour que j'accepte ? » La réponse s'appelle le **rendement exigé** (*required rate of return*). Construisons-le en imaginant que vous prêtez 100 euros à quelqu'un.

Vous renoncez à dépenser cet argent pendant un an. Même si vous êtes certain d'être remboursé et si les prix ne bougent pas, vous voulez une petite récompense pour cette attente, disons 1 %. C'est le **taux réel sans risque**.

Mais les prix vont augmenter, de 2 % probablement. Si l'on vous rend 101 euros, vous y perdrez. Vous ajoutez donc 2 % pour l'**inflation attendue**. Ces deux morceaux réunis forment le **taux nominal sans risque**. En pratique, on l'observe : c'est à peu près le taux auquel un État très solide emprunte pour une courte durée.

Votre emprunteur n'est pas l'État. Il pourrait ne pas rembourser. Vous demandez un supplément, la **prime de défaut**. Un **défaut**, c'est le fait de ne pas payer ce que l'on doit.

Si vous avez besoin d'argent avant la fin, vous aurez peut-être du mal à revendre ce prêt à quelqu'un. Vous ajoutez une **prime de liquidité**.

Enfin, si le prêt dure dix ans au lieu d'un, beaucoup de choses peuvent changer entre-temps. Vous demandez une **prime d'échéance**.

En additionnant tout, vous obtenez votre taux. On peut aussi lire ces primes dans les prix du marché. Un titre d'État à un an rapporte 3 %. Le titre d'une petite entreprise, de même durée, en rapporte 5,5 %. Un titre de la même entreprise, mais facile à revendre, en rapporterait 5,0 %. Le demi-point de différence entre les deux derniers est la prime de liquidité, et les 2 points qui restent sont la prime de défaut.

::: question
J'ai aussi lu les expressions « taux d'actualisation » et « coût d'opportunité ». Est-ce la même chose ?
:::

C'est le même nombre, regardé de trois endroits. Pour l'investisseur, c'est ce qu'il **exige**. Pour celui qui calcule ce que vaut aujourd'hui une somme future, c'est le taux d'actualisation ; nous allons voir ce calcul au prochain chapitre. Pour celui qui renonce à un placement au profit d'un autre, c'est ce qu'il abandonne, son **coût d'opportunité** (*opportunity cost*). Si votre banque vous offre 3 % sans risque et que vous achetez une moto à la place, la moto vous coûte son prix **plus** ces 3 % par an.

Il ne faut pas confondre ce que l'on exige et ce que l'on pense obtenir, le rendement **espéré** (*expected return*). Si vous exigez 8 % pour accepter le risque d'une action et que vous pensez en obtenir 10 %, elle est intéressante. Si vous pensez en obtenir 6 %, passez votre chemin. Presque toutes les décisions d'investissement de ce livre reviendront à cette comparaison.

### À l'examen

::: exam-question
**Question 1.** Un fonds a rapporté 15 %, −10 % et 8 % en trois ans. Quel est son rendement géométrique annuel moyen ?

**A.** 4,33 %\
**B.** 3,78 %\
**C.** 11,78 %
:::

::: exam-question
**Question 2.** Un investisseur achète chaque trimestre pour 5 000 euros d'un fonds, à 40, 50 puis 80 euros la part. Quel est son coût moyen par part ?

**A.** 52,17\
**B.** 56,67\
**C.** 54,29
:::

::: exam-question
**Question 3.** Un portefeuille de 10 millions est financé pour 4 millions par un emprunt à 3 %. Les actifs rapportent 7 %. Quel est le rendement sur les fonds propres ?

**A.** 11,67 %\
**B.** 8,60 %\
**C.** 9,67 %
:::

::: exam-question
**Question 4.** Le rendement nominal est de 9 % et l'inflation de 4 %. Quel est le rendement réel exact ?

**A.** 4,81 %\
**B.** 5,00 %\
**C.** 13,36 %
:::

::: exam-answer
**Question 1, réponse B** *(Q1)*. On multiplie les facteurs de croissance, puis on prend la racine cubique : (1,15 × 0,90 × 1,08)^1/3^ − 1.

**A** : C'est la moyenne arithmétique, toujours un peu plus élevée.\
**C** : C'est le rendement total sur trois ans, sans la racine cubique.
:::

::: exam-answer
**Question 2, réponse A** *(Q1)*. 15 000 euros divisés par 287,5 parts : la moyenne harmonique.

**B** : C'est la moyenne simple des prix, qui oublie qu'il achète plus de parts quand le prix est bas.\
**C** : C'est la moyenne géométrique des prix, utile pour des taux de croissance.
:::

::: exam-answer
**Question 3, réponse C** *(Q1)*. Le fonds a 4 de dette pour 6 de fonds propres. Chaque euro emprunté rapporte 7 % − 3 % : 7 % + (4 ÷ 6) × (7 % − 3 %).

**A** : Ce calcul oublie de payer les intérêts de l'emprunt.\
**B** : La dette se rapporte aux fonds propres, 6 millions, et non au total.
:::

::: exam-answer
**Question 4, réponse A** *(Q1)*. On divise le facteur du placement par celui des prix : 1,09 ÷ 1,04 − 1.

**B** : La soustraction n'est qu'une approximation, un peu trop optimiste.\
**C** : On ajoute l'inflation au lieu de la retirer.
:::

Nous savons mesurer un gain et fixer un taux exigé. Nous pouvons maintenant nous attaquer à la question qui commande toute la suite : combien vaut, aujourd'hui, de l'argent que l'on recevra plus tard ?

::: summary
- Rendement sur une période = (prix final − prix initial + revenus reçus) ÷ prix initial.
- Sur plusieurs périodes, on **multiplie** les facteurs (1 + R).
- Moyenne **arithmétique** : une année typique. **Géométrique** : la croissance réelle de l'argent. **Harmonique** : un prix moyen à somme fixe. H ≤ G ≤ A.
- Annualiser : (1 + R)^nombre de périodes par an^ − 1.
- Brut, net de frais, après impôt, réel. Pour l'inflation, on **divise**.
- Levier : R~P~ + (dette ÷ mise) × (R~P~ − coût de la dette). Il amplifie aussi les pertes.
- Rendement exigé = taux réel + inflation attendue + primes de défaut, de liquidité et d'échéance.
:::
