## Les crédits immobiliers mis en boîte

Une obligation d'État vous dit exactement ce qu'elle paiera, et quand. Un panier de prêts immobiliers, non : aux États-Unis, l'emprunteur peut **rembourser quand il veut**, le plus souvent sans pénalité. Et il le fait toujours au pire moment pour vous.

### Un prêt, d'abord

Un prêt à mensualités constantes de montant *P*, au taux mensuel *i*, sur *n* mois :

$$ M = P\,\frac{i}{1-(1+i)^{-n}} $$

{{let i = 0.06/12}}
{{let M = 300000*i/(1-(1+i)**-360)}}
{{let int1 = 300000*i}}
300 000 dollars à 6 % sur 30 ans : i = 0,5 %, n = 360. M = **{{= M ; 2}}**. Le premier mois, l'intérêt est de 300 000 × 0,5 % = {{= int1 ; 0}}, et le capital remboursé de {{= M-int1 ; 2}} seulement. À la fin, c'est l'inverse.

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

Un CPR de 6 % donne SMM = 1 − 0,94^1/12^ = **{{= (1-0.94**(1/12))*100 ; 3}} %**.

La référence du marché est la courbe **PSA** : le CPR commence à 0,2 % le premier mois, augmente de 0,2 % par mois, et se stabilise à **6 %** à partir du 30^e^ mois. « 150 PSA » veut dire une fois et demie plus vite. Au 20^e^ mois, à 150 PSA : 1,5 × 20 × 0,2 = **{{= 1.5*4 ; 0}} %**.

::: warning
Quand on calcule le remboursement anticipé d'un mois, on applique le SMM au solde **après** le paiement prévu du mois : SMM × (solde − capital prévu).
:::

### La convexité négative

Les taux **baissent** : une obligation ordinaire monte. Le MBS, lui, monte moins, car tout le monde refinance et vous rend votre argent, que vous devez replacer à un taux plus bas : c'est le risque de **contraction** (*contraction risk*).

Les taux **montent** : plus personne ne rembourse, et vous restez coincé longtemps avec un petit taux : c'est le risque d'**extension** (*extension risk*).

<figure><img src="figures/convexite-negative.svg" alt="Prix d'un MBS et d'une obligation ordinaire selon le taux"/><figcaption>L'investisseur a vendu une option à l'emprunteur : il perd des deux côtés</figcaption></figure>

C'est la **convexité négative** (*negative convexity*). En échange, le MBS offre un rendement supérieur. L'**écart ajusté de l'option** (*option-adjusted spread*, **OAS**) mesure ce qu'il reste de ce supplément **après** avoir retiré la valeur de cette option.

### Découper autrement

- **CMO** (*collateralized mortgage obligation*) : des tranches servies **l'une après l'autre**. La première reçoit tout le capital, puis la deuxième… La première craint la contraction, la dernière l'extension.
- **PAC** (*planned amortization class*) : une tranche au calendrier protégé. Une tranche **support** absorbe les surprises à sa place.
- **IO** et **PO** : l'une reçoit seulement les **intérêts** (*interest-only*), l'autre seulement le **capital** (*principal-only*).

::: question
Que devient l'IO quand les taux baissent ?
:::

Tout le monde rembourse, le capital fond, et il n'y a plus d'intérêts à recevoir : l'**IO baisse** quand les taux baissent. C'est l'un des rares titres qui montent avec les taux. Le **PO** fait le contraire : il est ravi d'être remboursé plus tôt.

Les *pass-throughs* se négocient surtout sur le marché **TBA** (*to be announced*) : on s'accorde sur les grandes caractéristiques et le prix, et l'on saura deux jours avant la livraison **quels** paniers on reçoit. Vendre un mois et racheter le suivant s'appelle un ***dollar roll*** : une façon de se financer.

### À l'examen

{{drill:ch28}}

::: summary
- Mensualité : P i ÷ (1 − (1 + i)^−n^). Au début, surtout des intérêts.
- **CPR = 1 − (1 − SMM)^12^**. PSA : +0,2 % par mois, jusqu'à 6 % au 30^e^ mois.
- Taux en baisse : **contraction**. Taux en hausse : **extension**. Convexité **négative**.
- **OAS** : le supplément de rendement, sans l'option.
- **IO** : monte avec les taux. **PO** : baisse avec eux. **PAC** protégée par la tranche support.
:::
