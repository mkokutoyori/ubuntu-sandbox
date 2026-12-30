## Les crédits immobiliers mis en boîte

Une obligation d'État vous dit exactement ce qu'elle paiera, et quand. Un panier de prêts immobiliers, non : aux États-Unis, l'emprunteur peut **rembourser quand il veut**, le plus souvent sans pénalité. Et il le fait toujours au pire moment pour vous.

### Un prêt, d'abord

Un prêt à mensualités constantes de montant *P*, au taux mensuel *i*, sur *n* mois :

$$ M = P\,\frac{i}{1-(1+i)^{-n}} $$

300 000 dollars à 6 % sur 30 ans : i = 0,5 %, n = 360. M = **1 798,65**. Le premier mois, l'intérêt est de 300 000 × 0,5 % = 1 500, et le capital remboursé de 298,65 seulement. À la fin, c'est l'inverse.

### Du prêt au MBS

On réunit des milliers de prêts, on vend des parts : c'est un **MBS** (*mortgage-backed security*). Dans la forme la plus simple, le ***pass-through***, chaque investisseur reçoit sa part de **tout** : intérêts, capital, remboursements anticipés, moins une petite commission.

- **Agency MBS** : garantis par Ginnie Mae, Fannie Mae ou Freddie Mac. Le risque de **défaut** est pris en charge. Reste le risque de **remboursement anticipé**.
- **Non-agency** : sans cette garantie. Relisez le chapitre 9.

Deux moyennes décrivent le panier : le **WAC** (*weighted average coupon*), taux moyen, et le **WAM** (*weighted average maturity*), durée restante moyenne, toutes deux pondérées par les montants.

### Le remboursement anticipé

Pourquoi un emprunteur rembourse-t-il ?

- il **refinance**, car les taux ont baissé. C'est la cause principale ;
- il déménage ou vend ;
- il fait défaut, et le garant rembourse ;
- il paie un peu plus chaque mois.

On mesure la vitesse de deux façons :

- **SMM** (*single monthly mortality*) : la part du solde remboursée par anticipation en **un mois** ;
- **CPR** (*conditional prepayment rate*) : la même chose, **annualisée**.

$$ CPR = 1 - (1-SMM)^{12} $$

Un CPR de 6 % donne SMM = 1 − 0,94^1/12^ = **0,514 %**.

La référence du marché est la courbe **PSA** : le CPR commence à 0,2 % le premier mois, augmente de 0,2 % par mois, et se stabilise à **6 %** à partir du 30^e^ mois. « 150 PSA » veut dire une fois et demie plus vite. Au 20^e^ mois, à 150 PSA : 1,5 × 20 × 0,2 = **6 %**.

::: warning
Quand on calcule le remboursement anticipé d'un mois, on applique le SMM au solde **après** le paiement prévu du mois : SMM × (solde − capital prévu).
:::

### La convexité négative

Les taux **baissent** : une obligation ordinaire monte. Le MBS, lui, monte moins, car tout le monde refinance et vous rend votre argent, que vous devez replacer à un taux plus bas : c'est le risque de **contraction** (*contraction risk*).

Les taux **montent** : plus personne ne rembourse, et vous restez coincé longtemps avec un petit taux : c'est le risque d'**extension** (*extension risk*).

<figure><img src="figures/convexite-negative.svg" alt="Prix d'un MBS et d'une obligation ordinaire selon le taux"/><figcaption>L'investisseur a vendu une option à l'emprunteur : il perd des deux côtés</figcaption></figure>

C'est la **convexité négative** (*negative convexity*).

En échange, le MBS offre un rendement supérieur. Un MBS rapporte 1,5 % de plus que l'État. Belle affaire ? Pas si vite : l'emprunteur a le droit de partir quand cela l'arrange, et ce droit, que vous lui avez vendu, vaut 1,1 % par an. Il ne vous reste vraiment que **0,4 %**. Ce reste est l'**écart ajusté de l'option** (*option-adjusted spread*, **OAS**).

### Découper autrement

Une assureuse veut récupérer son argent dans vingt ans, un trésorier dans deux. Un *pass-through* ne convient ni à l'une ni à l'autre. On redécoupe donc le même panier.

**L'un après l'autre.** Un panier de 100 est partagé en deux tranches, A (40) et B (60). Ce mois-ci, les emprunteurs remboursent 5 de capital. Tout va à A ; B ne reçoit que ses intérêts. Quand A est entièrement remboursée, B commence. Le trésorier achète A, l'assureuse B. C'est un **CMO** (*collateralized mortgage obligation*). La première tranche craint la contraction, la dernière l'extension.

**Le protégé et son garde du corps.** Une tranche **PAC** (*planned amortization class*) a un calendrier : 1 par mois. S'il arrive 3, la tranche **support** absorbe les 2 de trop. S'il n'arrive que 1, la PAC est servie, et le support attend.

**D'un côté les intérêts, de l'autre le capital.** L'**IO** (*interest-only*) reçoit seulement les intérêts de tous les prêts, le **PO** (*principal-only*) seulement le capital.

::: question
Que devient l'IO quand les taux baissent ?
:::

Tout le monde rembourse, le capital fond, et il n'y a plus d'intérêts à recevoir : l'**IO baisse** quand les taux baissent. C'est l'un des rares titres qui montent avec les taux. Le **PO** fait le contraire : il est ravi d'être remboursé plus tôt.

Les *pass-throughs* se négocient surtout sur le marché **TBA** (*to be announced*) : on s'accorde sur les grandes caractéristiques et le prix, et l'on saura deux jours avant la livraison **quels** paniers on reçoit. Vendre un mois et racheter le suivant s'appelle un ***dollar roll*** : une façon de se financer.

### Un mois dans la vie d'un panier

Un panier de 100 millions, taux des prêts de 6 %, encore 340 mois, frais de gestion de 0,5 %, CPR de 9 %. Que reçoivent les investisseurs ce mois-ci ?

1. **Mensualité** des emprunteurs : 612 339.
2. **Intérêts** : 100 000 000 × 0,5 % = 500 000. **Capital prévu** : 112 339.
3. **SMM** : 1 − 0,91^1/12^ = 0,783 %.
4. **Remboursements anticipés** : 0,783 % × (100 000 000 − 112 339) = 781 963.
5. **Intérêts versés aux investisseurs**, frais déduits : 100 000 000 × 5,5 % ÷ 12 = 458 333.

Total reçu : 458 333 + 112 339 + 781 963 = **1 352 635**. Et le solde du mois suivant : **99 105 698**.

Regardez les proportions. Le remboursement anticipé est environ 7 fois plus gros que le capital prévu. Celui qui se trompe sur les remboursements se trompe sur tout.

### Une courbe, trois vitesses

<figure><img src="figures/psa.svg" alt="CPR selon l'âge du prêt à 50, 100 et 200 PSA"/><figcaption>On déménage peu la première année ; la vitesse se stabilise au trentième mois</figcaption></figure>

Attention à l'**âge** : un panier de 340 mois restants sur 360 a déjà 20 mois. Son point de départ sur la courbe est 20, et non zéro.

### Pourquoi tout le monde ne refinance pas

Les taux baissent d'un point : tout le monde devrait courir chez son banquier. Beaucoup n'y vont pas. Ils ne lisent pas le journal, leur maison a perdu de la valeur, ou le dossier les fatigue. Il en découle un phénomène amusant, l'**épuisement** (*burnout*) : un panier qui a déjà traversé une période de taux bas remboursera **moins** la fois suivante. Tous les gens attentifs sont déjà partis.

Un modèle de remboursement tient donc compte de quatre choses : l'**incitation** à refinancer, l'**âge** du prêt, la **saison** (on déménage l'été) et l'**épuisement**. Comme le flux d'un mois dépend de **tout** le chemin des taux depuis l'origine, un arbre ne suffit pas : on évalue les MBS par **Monte-Carlo**.

### Choisir son panier

Sur le marché **TBA**, le vendeur livre le panier qu'il veut parmi ceux qui conviennent. Il livrera bien sûr le **moins** intéressant. Un propriétaire de prêts qui se remboursent lentement (petits montants, emprunteurs qui refinancent peu) les vend donc à part, comme **panier spécifique** (*specified pool*) : l'acheteur sait exactement ce qu'il reçoit, et paie un supplément.

### À l'examen

::: exam-question
**Question 1.** Un panier de prêts a un taux de remboursement anticipé (CPR) de 9 %. Quel est le SMM correspondant ?

**A.** 67,752 %\
**B.** 0,721 %\
**C.** 0,750 %\
**D.** 0,783 %
:::

::: exam-question
**Question 2.** Les taux des prêts immobiliers baissent fortement. Lequel de ces titres perd le plus probablement de la valeur ?

**A.** Une tranche de capital seul (PO).\
**B.** Une obligation d'État à taux fixe.\
**C.** Une tranche d'intérêts seuls (IO).\
**D.** Une obligation zéro-coupon longue.
:::

::: exam-question
**Question 3.** Un panier a un solde de 80 millions. Le capital prévu ce mois-ci est de 120 000, et le SMM de 0,6 %. Quel est le solde à la fin du mois, à l'euro près ?

**A.** 79 520 000\
**B.** 79 400 720\
**C.** 79 400 000\
**D.** 75 080 000
:::

::: exam-question
**Question 4.** Deux paniers de prêts ont le même taux et la même durée. Le premier a traversé l'an dernier une forte baisse des taux, pas le second. Les taux baissent à nouveau. Que prévoir ?

**A.** Le premier remboursera moins vite que le second.\
**B.** Les deux rembourseront à la même vitesse.\
**C.** Le premier remboursera plus vite que le second.\
**D.** Aucun ne remboursera plus vite que d'habitude.
:::

::: exam-answer
**Question 1, réponse D** *(M18)*. En un an, il reste 91 % du solde. Chaque mois, il en reste donc 0,91^1/12^, et le SMM est ce qui disparaît : 1 − 0,91^1/12^.

**A** : L'exposant est inversé : on passe ici de l'année au mois.\
**B** : On raisonne sur la part qui reste, 1 − 0,09, et non sur 1,09.\
**C** : Une division simple oublie la composition des mois.
:::

::: exam-answer
**Question 2, réponse C** *(M18)*. Les refinancements font disparaître le capital sur lequel les intérêts sont calculés.

**A** : Elle est remboursée plus vite que prévu, au nominal : elle gagne.\
**B** : Son prix monte quand les taux baissent.\
**D** : C'est l'une des plus sensibles à la baisse des taux, dans le bon sens.
:::

::: exam-answer
**Question 3, réponse B** *(M18)*. On retire le capital prévu, puis 0,6 % de ce qui reste.

**A** : Ce calcul oublie le capital prévu.\
**C** : Le SMM s'applique au solde après le paiement prévu.\
**D** : Le SMM est de 0,6 %, pas de 6 %.
:::

::: exam-answer
**Question 4, réponse A** *(M18)*. C'est le *burnout* : les emprunteurs attentifs sont déjà partis.

**B** : Le passé des taux a changé la population du premier panier.\
**C** : Ceux qui restent ont déjà laissé passer une occasion.\
**D** : Une baisse des taux pousse toujours une partie des gens à refinancer.
:::

::: summary
- Mensualité : P i ÷ (1 − (1 + i)^−n^). Au début, surtout des intérêts.
- **CPR = 1 − (1 − SMM)^12^**. PSA : +0,2 % par mois, jusqu'à 6 % au 30^e^ mois.
- Taux en baisse : **contraction**. Taux en hausse : **extension**. Convexité **négative**.
- **OAS** : le supplément de rendement, sans l'option.
- **IO** : monte avec les taux. **PO** : baisse avec eux. **PAC** protégée par la tranche support.
:::
