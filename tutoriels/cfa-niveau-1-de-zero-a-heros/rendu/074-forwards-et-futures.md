## Forwards et futures

Vous avez signé, il y a neuf mois, pour acheter une action à 24,72 euros. Il reste trois mois. Entre-temps, l'action est montée à 27 euros. Vous êtes content. Combien ce contrat vaut-il exactement ? Si vous vouliez le céder aujourd'hui, quelle somme demanderiez-vous ?

Ce chapitre calcule cette valeur, applique la même idée aux taux d'intérêt, puis explique pourquoi les Bourses préfèrent régler les comptes tous les soirs.

### Le prix ne bouge plus, la valeur oui

Il y a deux mots à ne pas confondre. Le **prix** du contrat, 24,72, est écrit dessus. Il ne changera plus. La **valeur** du contrat est ce que l'on gagnerait en s'en séparant maintenant.

**Le jour de la signature**, la valeur est nulle. Le prix a été choisi pour cela : aucun des deux n'a d'avantage.

**À l'échéance**, elle est de S~T~ − F~0~, comme nous l'avons vu.

**Entre les deux**, on compare deux choses. D'un côté, ce que vous allez recevoir : une action, qui vaut 27 aujourd'hui. De l'autre, ce que vous allez payer : 24,72 euros, mais dans trois mois seulement. Il faut donc ramener cette somme à aujourd'hui.

$$ V_t = S_t - \frac{F_0}{(1 + r)^{T-t}} $$

T − t est le temps qui reste.

Avec un taux de 3 % et un quart d'année : 27 − 24,72 ÷ 1,03^0,25^ = 27 − 24,54 = **2,46 euros**. Celui qui vous a vendu le contrat a perdu la même somme. Si l'action doit encore verser un dividende d'ici là, on le retire de 27, puisque vous ne le toucherez pas.

### Fixer un taux d'intérêt à l'avance

Une entreprise sait qu'elle empruntera 10 millions dans un an, pour un an. Elle craint que les taux montent. Elle peut signer un contrat à terme dont le sous-jacent est un taux : un **accord de taux futur** (*forward rate agreement*, FRA).

Quel taux lui proposera-t-on ? Vous l'avez déjà calculé au chapitre 63 : c'est le **taux à terme**. Si les taux au comptant sont de 3 % à un an et 4 % à deux ans, le taux est de 1,04² ÷ 1,03 − 1 = **5,01 %**.

L'entreprise **achète** le FRA : elle s'engage à payer ce taux fixe et à recevoir le taux du marché. Un an plus tard, le taux du marché est de 6 %. Elle emprunte donc à 6 %, ce qui est cher. Mais son contrat lui verse la différence, et son coût total revient à 5,01 %.

Combien reçoit-elle ? L'écart de taux est de 6 − 5,01 = 0,99 %. Sur 10 millions, cela fait 99 000 euros. Ces intérêts seraient dus à la **fin** de l'année d'emprunt. Or le contrat les règle au **début**. On les actualise donc d'un an, au taux du marché : 99 000 ÷ 1,06 = **93 396 euros**.

::: remember
L'acheteur d'un FRA gagne si les taux **montent** : le contrat convient à un futur **emprunteur**. Le vendeur gagne s'ils **baissent** : il convient à un futur **prêteur**.
:::

### Régler les comptes chaque soir

Avec un *forward*, tout se paie à la fin. Si l'autre partie doit alors 2 millions, sera-t-elle encore là ? Pour réduire ce danger, les Bourses ont une solution : ne jamais laisser une dette s'accumuler. On règle les gains et les pertes **chaque soir**. C'est le principe du *future*. L'opération s'appelle le **règlement quotidien** (*daily settlement*, ou *mark-to-market*).

Voyons-la en action. Vous achetez un *future* sur 100 onces d'or à 1 800 dollars. Le courtier vous demande un dépôt de garantie de 5 000 dollars, la **marge initiale** (*initial margin*). Il exige que ce dépôt ne descende jamais sous 4 000, la **marge de maintien**.

- **Jour 1.** L'or passe à 1 793. Vous perdez 7 × 100 = 700. On les prélève : il reste 4 300. C'est au-dessus de 4 000, rien à faire.
- **Jour 2.** L'or passe à 1 788. Vous perdez encore 500 : il reste 3 800. C'est trop peu. Le courtier vous demande de remonter à **5 000**. Vous versez 1 200.
- **Jour 3.** L'or passe à 1 799. Vous gagnez 1 100 : le dépôt monte à 6 100.

| Jour | Prix | Gain du jour | Dépôt avant appel | Vous versez | Dépôt |
|:---:|:---:|:---:|:---:|:---:|:---:|
| 0 | 1 800 | | | | 5 000 |
| 1 | 1 793 | −700 | 4 300 | | 4 300 |
| 2 | 1 788 | −500 | 3 800 | 1 200 | 5 000 |
| 3 | 1 799 | +1 100 | 6 100 | | 6 100 |

Vérifions : vous avez versé 6 200 au total et votre dépôt est de 6 100. Vous avez perdu 100 dollars, soit 1 dollar par once. C'est exact.

::: error
Quand le dépôt passe sous la marge de maintien, il faut revenir à la marge **initiale**, pas seulement à la marge de maintien. C'est différent pour un achat d'actions à crédit (chapitre 48).
:::

Puisque tout est réglé chaque soir, la **valeur** d'un *future* revient chaque soir à **zéro**. Celle d'un *forward*, au contraire, s'accumule jusqu'à la fin.

### Le *future* sur taux d'intérêt

Il a une façon particulière d'afficher son prix : **100 moins le taux**. Un prix de 97,50 signifie un taux de 2,50 %. Si le taux monte, le prix baisse, comme pour une obligation.

Combien gagne-t-on par point de base ? Pour un contrat d'un million sur trois mois : 1 000 000 × 0,0001 × 90/360 = **25 dollars**.

### Un forward et un future ont-ils le même prix ?

À peu près. Une petite différence vient de l'argent reçu ou versé chaque soir, que l'on peut placer ou qu'il faut emprunter.

Supposons que le prix du sous-jacent et les taux d'intérêt montent souvent **ensemble**. L'acheteur du *future* reçoit de l'argent quand les taux sont élevés : il le place bien. Il en verse quand ils sont bas : cela lui coûte peu. C'est un avantage, donc le *future* se paie un peu **plus cher** que le *forward*. S'ils vont en sens contraires, il vaut un peu moins. S'il n'y a aucun lien, les prix sont les mêmes.

Pour les taux d'intérêt s'ajoute un détail. Le *future* rapporte toujours 25 dollars par point de base. Le gain du *forward* est actualisé, donc il est un peu plus grand quand les taux baissent et un peu plus petit quand ils montent. On retrouve la convexité du chapitre 65, d'où le nom de **biais de convexité** (*convexity bias*). Il augmente avec la durée.

Dans la pratique, les contrats de gré à gré passent de plus en plus par une compensation centrale, avec des versements quotidiens. Les deux mondes se rapprochent.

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
**Question 1, réponse C** *(D3)*. On compare la valeur actuelle de l'action à celle de la somme à payer dans six mois : 110 − 105 ÷ 1,04^0,5^.

**A** : On a oublié d'actualiser le prix à terme.\
**B** : C'est la valeur pour le vendeur.
:::

::: exam-answer
**Question 2, réponse B** *(D4)*. Après un appel de marge, on remonte à la marge initiale, et non à la marge de maintien : 3 000 − 1 900.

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

Un FRA fixe le taux d'**une** période. Mais Merisier paie des intérêts variables tous les ans jusqu'à la fin de son emprunt. Il lui faut quelque chose de plus long.

::: summary
- **Prix** : fixé à la signature. **Valeur** : 0 au départ ; S~t~ − F~0~ ÷ (1 + r)^T−t^ ensuite ; S~T~ − F~0~ à la fin.
- **FRA** : contrat à terme sur un taux. L'acheteur gagne si les taux montent. Le règlement est actualisé.
- *Future* : réglé chaque soir. Sous la marge de maintien, on remonte à la marge **initiale**.
- *Future* > *forward* si le sous-jacent et les taux évoluent dans le même sens.
- *Future* sur taux : prix = 100 − taux. Un point de base = notionnel × 0,0001 × durée.
:::
