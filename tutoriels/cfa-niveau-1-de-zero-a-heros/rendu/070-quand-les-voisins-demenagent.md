## Quand les voisins déménagent

Vous avez financé, avec mille autres investisseurs, les crédits immobiliers d'un quartier. Tout le monde paie. Puis les taux baissent. En six mois, la moitié du quartier **rembourse par anticipation** pour réemprunter moins cher. Vous récupérez votre argent… juste au moment où il ne rapporte plus rien. Bienvenue dans le risque le plus agaçant de la finance.

### Le crédit immobilier

- **Taux** : fixe, ou révisable.
- **LTV** (*loan-to-value*) = prêt ÷ valeur du bien. 240 000 pour 300 000 : **80 %**. Plus il est bas, plus le prêteur est tranquille.
- **DTI** (*debt-to-income*) = mensualités de dettes ÷ revenu mensuel brut.
- **Prime** : bon dossier. ***Subprime*** : mauvais dossier, LTV et DTI élevés.
- **Agency** : garanti par un organisme public ou parapublic. **Non-agency** : pas de garantie.
- **Recours** (*recourse*) : si la vente du bien ne suffit pas, le prêteur peut-il poursuivre l'emprunteur ? Sans recours, celui-ci peut être tenté de rendre les clés quand la maison vaut moins que le prêt.

### Un canal direct : le *pass-through*

Un **titre hypothécaire** (*mortgage-backed security*, MBS) de base, le ***pass-through***, transmet aux porteurs, au **prorata**, tout ce que paient les emprunteurs : intérêts, principal, **remboursements anticipés**, moins les frais de gestion.

- **WAC** : moyenne pondérée des taux des crédits. Le taux servi aux porteurs (*pass-through rate*) est inférieur, à cause des frais.
- **WAM** : moyenne pondérée des durées restantes.
- **SMM** (*single monthly mortality*) : la part du capital remboursée par anticipation **ce mois-ci**.
- **CPR** (*conditional prepayment rate*) : la même, sur un an.

$$ CPR = 1 - (1 - SMM)^{12} $$

SMM de 0,5 % : CPR de **5,8 %**. Une convention du métier, le **PSA**, décrit une montée progressive : 0,2 % de CPR le premier mois, +0,2 % chaque mois jusqu'à **6 %** au trentième, puis stable. C'est « 100 PSA ». « 200 PSA » : deux fois plus vite.

### Les deux visages du même risque

| Les taux… | Les gens… | Le titre… | Pour vous |
|-----------|-----------|-----------|-----------|
| **baissent** | remboursent plus tôt | **raccourcit** : risque de **contraction** | vous replacez à bas prix |
| **montent** | gardent leur crédit | **s'allonge** : risque d'**extension** | vous êtes coincé à un vieux taux |

Perdant des deux côtés. Un MBS se comporte comme une obligation *callable*, avec mille émetteurs : convexité **négative**. En échange : une marge plus élevée.

### Trancher le temps : les CMO

La titrisation du chapitre 69 découpait le **crédit**. Une **CMO** (*collateralized mortgage obligation*) découpe le **calendrier** : c'est le *time tranching*.

**Tranches séquentielles** (*sequential pay*). Tout le principal va d'abord à A. Quand A est remboursée, à B, puis à C. A est protégée de l'**extension**, C de la **contraction**. Le risque total ne disparaît pas : il est réparti entre ceux qui le supportent le mieux.

**Tranches PAC et support**. La tranche **PAC** (*planned amortization class*) a un calendrier garanti tant que les remboursements restent dans une fourchette (*collar*), par exemple entre 100 et 250 PSA. Les tranches **support** (*companion*) absorbent tout le reste :

- trop de remboursements : le support les prend, et raccourcit ;
- trop peu : le support attend, et s'allonge.

La PAC est calme parce que le support ne l'est pas. Le support exige donc un rendement bien supérieur. Vous diriez : l'un a la qualité de service garantie, l'autre le « au mieux ».

**Autres découpes** : ***Z-tranche*** (elle ne reçoit rien au début, ses intérêts s'ajoutent à son capital), **IO** (*interest-only*) et **PO** (*principal-only*). La PO adore les remboursements rapides ; l'IO les déteste, puisque des crédits remboursés ne versent plus d'intérêts. Une IO est l'un des rares titres dont le prix peut **monter** avec les taux.

**Taux variables** (*floater*, *inverse floater*) : ensemble, ils refont un taux fixe.

### Les bureaux et les centres commerciaux

Un **CMBS** (*commercial mortgage-backed security*) repose sur quelques gros crédits : bureaux, hôtels, entrepôts.

- on regarde le **bien**, pas la personne : le prêt est souvent sans recours ;
- **DSCR** = revenu net d'exploitation ÷ service de la dette. Un immeuble rapporte 5,0 M€ de loyers, moins 1,4 de charges (hors amortissement et intérêts) ; dette de 2,7 par an : 3,6 ÷ 2,7 = **1,33** ;
- **LTV**, encore ;
- **protection contre le remboursement anticipé** (*call protection*) : interdiction pendant une période (*lockout*), pénalités (*prepayment penalty*, *yield maintenance*), ou remplacement du gage par des titres d'État (*defeasance*) ;
- **risque de ballon** (*balloon risk*) : l'essentiel du capital est dû à la fin. Si l'emprunteur ne trouve pas à se refinancer, le prêt est prolongé. C'est, là aussi, un risque d'**extension** ;
- **concentration** : vingt prêts, pas dix mille. Un locataire qui part, et tout tremble.

### À l'examen

::: exam-question
**Question 1.** Les taux montent. Que se passe-t-il pour le porteur d'un titre hypothécaire *pass-through* ?

**A.** Les remboursements anticipés ralentissent, et le titre s'allonge.\
**B.** Les remboursements anticipés accélèrent, et le titre se raccourcit.\
**C.** Rien : ses flux sont fixés d'avance.
:::

::: exam-question
**Question 2.** Dans une CMO séquentielle à trois tranches, laquelle est la mieux protégée contre l'extension ?

**A.** La première\
**B.** Elles le sont toutes également\
**C.** La dernière
:::

::: exam-question
**Question 3.** Un immeuble dégage un revenu net d'exploitation de 9 M€. Le service annuel de la dette est de 6 M€, le prêt de 80 M€ et la valeur du bien de 125 M€. Que valent le DSCR et la LTV ?

**A.** 1,50 et 156 %\
**B.** 0,67 et 64 %\
**C.** 1,50 et 64 %
:::

::: exam-question
**Question 4.** Quel rôle joue la tranche support dans une structure PAC ?

**A.** Elle garantit le paiement des crédits en défaut.\
**B.** Elle absorbe les écarts de remboursement anticipé.\
**C.** Elle est remboursée en priorité selon un calendrier fixe.
:::

::: exam-answer
**Question 1, réponse A** *(O13)*. C'est le risque d'extension.

**B** : Cela arrive quand les taux baissent.\
**C** : Ils dépendent du comportement des emprunteurs.
:::

::: exam-answer
**Question 2, réponse A** *(O13)*. Elle reçoit tout le principal avant les autres.

**B** : Le découpage sert justement à répartir ce risque.\
**C** : Elle est la mieux protégée contre la contraction, et la plus exposée à l'extension.
:::

::: exam-answer
**Question 3, réponse C** *(O13)*. 9 ÷ 6, et 80 ÷ 125.

**A** : La LTV est inversée.\
**B** : Le DSCR est inversé.
:::

::: exam-answer
**Question 4, réponse B** *(O13)*. Son calendrier varie pour que celui de la PAC tienne.

**A** : Elle répartit le calendrier, pas le risque de crédit.\
**C** : C'est la tranche PAC qui a ce privilège.
:::

::: summary
- LTV = prêt ÷ valeur. DTI = dettes ÷ revenus. DSCR = revenu net ÷ service de la dette.
- Taux en baisse → **contraction**. Taux en hausse → **extension**. Convexité négative.
- CPR = 1 − (1 − SMM)^12^. 100 PSA : jusqu'à 6 % au 30ᵉ mois.
- **Séquentielle** : A protégée de l'extension, la dernière de la contraction.
- **PAC** calme, **support** agité. CMBS : ballon, *call protection*, concentration.
:::
