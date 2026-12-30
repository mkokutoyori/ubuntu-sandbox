## Les titres adossés à des crédits immobiliers

Vous avez acheté un titre remboursé par les crédits immobiliers de mille familles, à 5 %. Tout le monde paie. Un an plus tard, les banques prêtent à 3 %. En quelques mois, la moitié des familles renégocie : elles empruntent à 3 % et remboursent leur ancien crédit d'un coup. Vous récupérez votre argent, en entier. Et vous êtes mécontent, car vous ne pouvez plus le placer qu'à 3 %.

Aucun défaut, aucune perte, et pourtant une mauvaise affaire. Ce risque est la particularité des titres immobiliers. Commençons par les crédits eux-mêmes.

### Lire un crédit immobilier

Une famille achète une maison de 300 000 euros en empruntant 240 000. Le prêteur calcule deux rapports.

Le premier compare le prêt à la valeur du bien : 240 ÷ 300 = **80 %**. C'est le ***loan-to-value*** (LTV). S'il faut vendre la maison, il restera donc une marge de 20 %. Plus la LTV est basse, plus le prêteur est tranquille.

Le second compare les mensualités de **toutes** les dettes au revenu mensuel de la famille. C'est le ***debt-to-income*** (DTI). Plus il est bas, plus la famille paiera facilement.

Un bon dossier donne un crédit dit *prime*. Un dossier fragile, avec des rapports élevés, donne un crédit *subprime*. Dans certains pays, des organismes publics garantissent une partie de ces crédits ; aux États-Unis, on les appelle *agency*. Les autres sont *non-agency*.

Enfin, que se passe-t-il si la vente de la maison ne suffit pas ? Si le prêt est **avec recours** (*recourse*), le prêteur peut réclamer le reste à la famille. S'il est sans recours, non. Dans ce cas, une famille dont la maison ne vaut plus que 180 000 euros pour une dette de 230 000 peut être tentée de rendre les clés.

### Le titre le plus simple

Un **titre hypothécaire** (*mortgage-backed security*, MBS) rassemble de nombreux crédits de ce genre. Dans sa forme la plus simple, le ***pass-through***, tout ce que paient les familles est transmis aux porteurs, chacun selon sa part : les intérêts, le capital, et les remboursements anticipés. On retire seulement des frais de gestion.

Pour savoir à quelle vitesse l'argent revient, on mesure la part du capital remboursée **par anticipation** en un mois. C'est le ***single monthly mortality*** (SMM). Exprimée sur un an, elle s'appelle le ***conditional prepayment rate*** (CPR).

Comment passer de l'une à l'autre ? Si 0,5 % disparaît chaque mois, il reste 99,5 % après un mois, 0,995² après deux, et 0,995¹² après un an. La part disparue est donc :

$$ CPR = 1 - (1 - SMM)^{12} $$

1 − 0,995¹² = **5,8 %**.

Une convention américaine décrit une évolution type. Une famille qui vient d'emménager ne déménage pas tout de suite. On suppose donc un CPR de 0,2 % le premier mois, 0,4 % le deuxième, et ainsi de suite jusqu'à **6 %** le trentième mois, puis stable. Ce rythme s'appelle **100 PSA**. Deux fois plus vite, c'est 200 PSA.

Un titre rassemble mille crédits différents. Comment le décrire en deux nombres ? On fait des moyennes, en donnant plus de poids aux gros crédits. Prenons seulement deux crédits : 200 000 euros à 4 %, sur 240 mois encore, et 100 000 euros à 7 %, sur 330 mois.

- Taux moyen : (200 × 4 + 100 × 7) ÷ 300 = **5 %**. C'est le **WAC** (*weighted average coupon*).
- Durée restante moyenne : (200 × 240 + 100 × 330) ÷ 300 = **270 mois**. C'est la **WAM** (*weighted average maturity*).

Le premier vous dit si les familles auront envie de renégocier : si le WAC est de 5 % et que les banques prêtent à 3 %, attendez-vous à des remboursements rapides.

### Perdre dans les deux sens

**Les taux baissent.** Les familles remboursent plus tôt. Votre titre se raccourcit, et vous devez replacer votre argent à un taux faible. C'est le risque de **contraction**.

**Les taux montent.** Les familles gardent précieusement leur ancien crédit. Votre titre s'allonge. Vous êtes coincé avec un vieux taux, alors que vous aimeriez profiter des nouveaux. C'est le risque d'**extension**.

Dans les deux cas, la situation tourne à votre désavantage. Vous reconnaissez l'obligation rachetable du chapitre 66 : les familles ont, comme l'émetteur, le droit de rembourser quand cela les arrange. La convexité est donc **négative** quand les taux sont bas. En échange, le rendement est plus élevé.

### Répartir le risque de calendrier

Peut-on en débarrasser au moins une partie des investisseurs ? Au chapitre précédent, on répartissait les **pertes** entre des tranches. On peut répartir le **calendrier** de la même façon. Le titre ainsi obtenu s'appelle une **CMO** (*collateralized mortgage obligation*).

**Les tranches séquentielles** (*sequential pay*). Tout le capital remboursé va d'abord à la tranche A. Quand A est entièrement payée, on passe à B, puis à C. Un investisseur qui craint d'attendre trop longtemps choisit A : elle est protégée de l'**extension**. Un investisseur qui craint d'être remboursé trop tôt choisit C : elle est protégée de la **contraction**.

**Les tranches à calendrier garanti.** Certains investisseurs veulent des dates presque sûres. On leur propose une tranche **PAC** (*planned amortization class*), qui suit un calendrier annoncé tant que les remboursements restent dans une certaine fourchette, par exemple entre 100 et 250 PSA. Mais les remboursements réels ne suivent aucun calendrier. Quelqu'un doit donc encaisser les écarts. C'est le rôle de la tranche **support** (*companion*). Si les familles remboursent beaucoup, elle reçoit le surplus. Si elles remboursent peu, elle attend. La première est calme parce que la seconde ne l'est pas, et la seconde demande un rendement bien plus élevé.

D'autres découpages existent. Chacun répond au besoin d'un investisseur particulier.

**« Je n'ai besoin de rien avant dix ans. »** On lui propose une **Z-tranche**. Elle ne verse rien pendant longtemps ; ses intérêts s'ajoutent à son capital, et tout arrive à la fin.

**« Je crois que les familles vont rembourser très vite. »** On peut séparer ce que paient les familles en deux titres. L'un reçoit tout le capital (*principal-only*, PO), l'autre tous les intérêts (*interest-only*, IO). Prenons 100 euros de crédits. Le PO, acheté 70 euros, en rendra 100. Plus il les rend tôt, mieux c'est : son porteur aime les remboursements rapides. L'IO reçoit des intérêts tant que les crédits existent. Une famille qui rembourse ne lui verse plus rien : son porteur redoute les remboursements rapides.

L'IO a donc un comportement étonnant. Quand les taux montent, les familles gardent leur crédit et l'IO reçoit des intérêts plus longtemps. C'est l'un des rares titres à taux fixe dont le prix peut monter avec les taux.

**« Je veux un taux variable. »** Mais les familles paient un taux fixe, 5 % par exemple. On crée alors deux titres de même taille. Le premier verse le MRR + 1 %, le second 9 % − MRR. Si le MRR est de 3 %, ils versent 4 % et 6 % ; s'il est de 5 %, ils versent 6 % et 4 %. La moyenne est toujours de 5 %. Le premier est un *floater*, le second un *inverse floater* : il baisse quand les taux montent.

::: remember
Aucun de ces découpages ne fait disparaître le risque. Ils le donnent à celui qui accepte de le porter, contre un meilleur rendement.
:::

### Les bureaux et les centres commerciaux

Un **CMBS** (*commercial mortgage-backed security*) rassemble des prêts qui financent des immeubles d'entreprise. Il n'y a plus mille familles, mais une vingtaine de gros prêts. Le départ d'un seul locataire important peut donc tout déséquilibrer.

On ne regarde pas le salaire d'une personne, mais ce que rapporte **l'immeuble**. Prenons-en un qui encaisse 5,0 millions de loyers et paie 1,4 million de charges d'exploitation. Son revenu net est de 3,6 millions. Il doit 2,7 millions par an à la banque. Son ratio de couverture, le DSCR du chapitre 68, est de 3,6 ÷ 2,7 = **1,33**. On calcule aussi sa LTV.

Et si les taux baissent, le propriétaire de l'immeuble remboursera-t-il plus tôt, comme une famille ? Beaucoup plus rarement, car le contrat protège l'investisseur. Cette protection s'appelle *call protection*, et elle prend quatre formes :

- le contrat **interdit** de rembourser pendant quelques années (*lockout*) ;
- il l'autorise, contre une **pénalité** (*prepayment penalty*) ;
- cette pénalité est calculée pour compenser exactement les intérêts que l'investisseur perd (*yield maintenance*) ;
- l'emprunteur récupère son immeuble, mais il doit le **remplacer** par des titres d'État qui verseront les mêmes sommes aux mêmes dates (*defeasance*). L'investisseur continue donc à recevoir ce qui était prévu.

En revanche, un autre risque apparaît. Ces prêts ne remboursent qu'une petite partie du capital en chemin. Le reste, énorme, est dû à la fin. Pour le payer, l'emprunteur compte réemprunter. Si les banques refusent, il ne peut pas rembourser à la date prévue, et l'on prolonge le prêt. C'est le **risque de ballon** (*balloon risk*), une autre forme du risque d'extension.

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
**Question 1, réponse A** *(O13)*. Les emprunteurs gardent leur ancien prêt, moins cher que les nouveaux. L'argent revient plus tard : c'est le risque d'extension.

**B** : Cela arrive quand les taux baissent.\
**C** : Ils dépendent du comportement des emprunteurs.
:::

::: exam-answer
**Question 2, réponse A** *(O13)*. Elle reçoit tout le principal avant les autres.

**B** : Le découpage sert justement à répartir ce risque.\
**C** : Elle est la mieux protégée contre la contraction, et la plus exposée à l'extension.
:::

::: exam-answer
**Question 3, réponse C** *(O13)*. Le DSCR compare le revenu net à ce qu'il faut rembourser dans l'année, 9 ÷ 6. La LTV compare le prêt à la valeur du bien, 80 ÷ 125.

**A** : La LTV est inversée.\
**B** : Le DSCR est inversé.
:::

::: exam-answer
**Question 4, réponse B** *(O13)*. Son calendrier varie pour que celui de la PAC tienne.

**A** : Elle répartit le calendrier, pas le risque de crédit.\
**C** : C'est la tranche PAC qui a ce privilège.
:::

::: summary
- LTV = prêt ÷ valeur du bien. DTI = mensualités ÷ revenu. DSCR = revenu net ÷ service de la dette.
- *Pass-through* : chacun reçoit sa part de tout ce que paient les emprunteurs.
- Taux en baisse → remboursements anticipés → **contraction**. Taux en hausse → **extension**.
- CPR = 1 − (1 − SMM)^12^. 100 PSA : hausse régulière jusqu'à 6 % au trentième mois.
- **Séquentielles** : A protégée de l'extension, la dernière protégée de la contraction.
- **PAC** : calendrier stable grâce à la tranche **support**, qui absorbe les écarts.
- CMBS : peu de prêts, protection contre le remboursement anticipé, risque de ballon.
:::
