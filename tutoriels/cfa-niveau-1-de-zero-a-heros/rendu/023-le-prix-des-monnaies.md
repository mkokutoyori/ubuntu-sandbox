## Le prix des monnaies

Merisier achète ses cadres en dollars et vend ses vélos en euros. Entre la commande et la facture, le dollar a pris 6 %. Le bénéfice du modèle « Randonneur » vient de disparaître, sans que l'usine ait commis la moindre erreur.

### Le plus grand marché du monde

Le **marché des changes** (*foreign exchange*, FX) fonctionne jour et nuit, sans lieu central. On y vient pour payer, pour voyager, pour investir, pour se **couvrir** (*hedge*), ou pour **spéculer**.

- Au **comptant** (*spot*) : échange immédiat, en pratique sous deux jours ouvrés.
- À **terme** (*forward*) : prix fixé aujourd'hui, échange plus tard.
- Le **swap de change** (*FX swap*) : on fait les deux à la fois, un aller au comptant et un retour à terme. C'est l'instrument le plus échangé.

D'un côté, les grandes banques (*sell side*). De l'autre, les entreprises, les fonds, les banques centrales, les touristes.

### Lire un cours sans se tromper

Le programme écrit **A/B = 1,10** et lit : « il faut 1,10 unité de **A** pour **une** unité de **B** ».

- B est la devise de **base** (*base currency*) : celle dont on a une unité ;
- A est la devise de **prix** (*price currency*).

USD/EUR = 1,10 : un euro coûte 1,10 dollar. Lisez comme en physique : des dollars **par** euro.

::: warning
Sur les écrans des professionnels, la même chose s'écrit « EUR/USD » ou « EURUSD ». À l'examen, fiez-vous à la convention de l'énoncé, et surtout à la phrase « tant de … par … ».
:::

### Monter de combien ?

USD/EUR passe de 1,10 à 1,21. L'euro s'est **apprécié** : (1,21 ÷ 1,10) − 1 = **+10 %**.

Et le dollar ? Il ne s'est **pas** déprécié de 10 %. Retournez les cours : 1 ÷ 1,10 = 0,9091 euro par dollar, puis 1 ÷ 1,21 = 0,8264. Variation : **−9,09 %**.

::: remember
Le cours mesure la devise de **base**. Pour connaître la variation de l'autre, on **inverse** d'abord. Comme +25 % et −20 % : ce sont les deux faces du même mouvement.
:::

### Le cours réel

Un cours **nominal** dit combien de dollars pour un euro. Le cours **réel** dit combien de **choses** on peut acheter.

$$ \text{réel}_{A/B} = \text{nominal}_{A/B} \times \frac{CPI_B}{CPI_A} $$

CPI est l'indice des prix à la consommation. Sur un an, l'euro prend 10 % face au dollar, les prix montent de 2 % en Europe et de 6 % aux États-Unis. Le cours réel varie de 1,10 × 1,02 ÷ 1,06 − 1 = **5,8 %**. Pour une Européenne en voyage à New York, la vie n'est devenue que 5,5 % moins chère, et non 9 % : l'inflation américaine a mangé une partie du gain.

La **parité des pouvoirs d'achat** (*purchasing power parity*, PPP) dit qu'à long terme, le cours réel devrait rester stable : la monnaie du pays à forte inflation se déprécie. À court terme, elle prévoit très mal.

### Les régimes de change

Du plus rigide au plus souple :

1. pas de monnaie propre : le pays **utilise** le dollar, ou partage une monnaie ;
2. la **caisse d'émission** (*currency board*) : chaque billet est garanti par des devises en réserve ;
3. la **parité fixe** (*fixed peg*) ;
4. la **bande** (*target zone*) : une parité avec une marge ;
5. la parité **glissante** (*crawling peg*) : ajustée par petits pas ;
6. le flottement **géré** (*managed float*) ;
7. le flottement **libre** (*independently floating*).

Un pays ne peut pas avoir en même temps un **change fixe**, une **libre circulation des capitaux** et une **politique monétaire indépendante**. Il faut en choisir deux. Cela vous rappelle-t-il quelque chose ? C'est le théorème CAP des économistes.

### Le change et la balance commerciale

La monnaie baisse. Nos vélos deviennent moins chers pour l'étranger, le déficit commercial devrait donc se réduire. Pas forcément !

**L'approche par les élasticités.** Il faut que les quantités réagissent assez. C'est la condition de **Marshall-Lerner** :

$$ \omega_X \varepsilon_X + \omega_M(\varepsilon_M - 1) > 0 $$

ω~X~ et ω~M~ sont les parts des exportations et des importations dans le commerce total ; ε, les élasticités. Avec des échanges équilibrés, elle se réduit à ε~X~ + ε~M~ > 1. Les biens de luxe et ceux qui ont des substituts réagissent beaucoup ; le pétrole, très peu.

Et il faut du temps. Les contrats sont déjà signés : au début, on importe autant, mais plus cher. Le déficit **s'aggrave** d'abord, puis s'améliore. Sur un graphique, cela dessine un **J** : c'est la **courbe en J** (*J-curve*).

**L'approche par l'absorption.** Un déficit veut dire que le pays dépense plus qu'il ne produit. Pour qu'il se réduise, la dévaluation doit augmenter la production **par rapport** à la dépense. Si tout le monde travaille déjà, elle ne crée que de l'inflation.

L'identité à connaître :

$$ X - M = (S - I) + (T - G) $$

Un déficit commercial est toujours financé par une épargne insuffisante, privée ou publique, donc par des capitaux étrangers. Commerce et capitaux sont les deux colonnes d'une même écriture.

### Bloquer les capitaux

Un pays peut restreindre les entrées ou les sorties de capitaux (*capital restrictions*) pour :

- éviter une fuite pendant une crise ;
- garder des taux bas tout en tenant un change fixe ;
- protéger des secteurs jugés stratégiques ;
- calmer des entrées brutales qui gonflent les prix des actifs.

Cela marche un temps. Le prix à payer : des contournements, une administration lourde, et des investisseurs qui s'en souviennent.

### À l'examen

::: exam-question
**Question 1.** Le cours CHF/GBP passe de 1,10 à 1,20. De combien le franc suisse (CHF) a-t-il varié par rapport à la livre ?

**A.** −8,33 %\
**B.** −9,09 %\
**C.** 9,09 %
:::

::: exam-question
**Question 2.** Le cours nominal, en devise nationale par devise étrangère, monte de 5 %. L'inflation est de 8 % dans le pays, de 3 % à l'étranger. Que devient le cours réel ?

**A.** Il varie de 10,10 %.\
**B.** Il varie de 5,00 %.\
**C.** Il varie de 0,14 %.
:::

::: exam-question
**Question 3.** Un pays dévalue sa monnaie, et son déficit commercial s'aggrave pendant quelques mois avant de se réduire. Comment l'expliquer ?

**A.** Par une élasticité de la demande devenue infinie\
**B.** Par des contrats déjà signés, qui figent les quantités\
**C.** Par une hausse immédiate de l'épargne nationale
:::

::: exam-answer
**Question 1, réponse A** *(M7)*. On inverse : (1 ÷ 1,20) ÷ (1 ÷ 1,10) − 1.

**B** : On ne peut pas simplement changer le signe : la base du calcul change aussi.\
**C** : C'est la hausse de la livre, la devise de base.
:::

::: exam-answer
**Question 2, réponse C** *(M7)*. 1,05 × 1,03 ÷ 1,08 − 1 : l'inflation nationale a tout absorbé.

**A** : Les deux indices de prix sont inversés.\
**B** : C'est la variation nominale, sans tenir compte des prix.
:::

::: exam-answer
**Question 3, réponse B** *(M7)*. C'est la courbe en J : les prix s'ajustent avant les quantités.

**A** : Des quantités très sensibles amélioreraient le solde tout de suite.\
**C** : Une épargne plus forte réduirait le déficit, elle ne l'aggraverait pas.
:::

::: summary
- A/B : unités de **A** (prix) pour une unité de **B** (base). Le cours mesure la **base**.
- Pour la variation de l'autre devise, on **inverse** les cours.
- Réel = nominal × CPI~base~ ÷ CPI~prix~.
- On ne peut avoir à la fois change fixe, capitaux libres et politique monétaire indépendante.
- Dépréciation et déficit : condition de **Marshall-Lerner**, et **courbe en J**.
- X − M = (S − I) + (T − G).
:::
