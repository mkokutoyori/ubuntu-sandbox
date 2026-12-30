## Combien vaut un prix dans six mois ?

« Le blé à six mois est à 6,20, donc le marché pense qu'il montera », dit Lucas. Perdu. Dans bien des cas, un prix à terme n'est pas une **prévision**. C'est un **calcul**.

### L'idée : acheter et attendre

Vous devez livrer une action dans un an. Son prix aujourd'hui : 100. Elle ne verse aucun dividende. Taux : 5 % en continu. Quel prix demander ?

Vous n'avez **aucun** besoin de prévoir quoi que ce soit : empruntez 100, achetez l'action, rangez-la dans un tiroir. Dans un an, vous devez 100 e^0,05^ = **{{= 100*exp(0.05) ; 2}}**. C'est le prix à terme. Ni plus, ni moins.

- S'il est plus **haut** : tout le monde emprunte, achète l'action, vend à terme, et gagne sans risque (*cash and carry*).
- S'il est plus **bas** : on fait l'inverse (*reverse cash and carry*).

$$ F = S\,e^{rT} $$

### Et si l'actif rapporte, ou coûte ?

Ce que l'actif vous verse pendant l'attente **diminue** le prix à terme ; ce qu'il vous coûte l'**augmente**.

| L'actif… | Formule |
|----------|---------|
| ne verse rien | S e^rT^ |
| verse un revenu connu, de valeur présente *I* | (S − I) e^rT^ |
| verse un rendement continu *q* (indice) | S e^(r−q)T^ |
| est une devise, au taux étranger *r~f~* | S e^(r−r~f~)T^ |

{{let I = 1.5*exp(-0.04*0.25)+1.5*exp(-0.04*0.5)}}
{{let Fd = (60-I)*exp(0.04*0.75)}}
Exemple. Action à 60, taux de 4 %, dividendes de 1,50 dans 3 et 6 mois, échéance 9 mois. I = 1,5 e^−0,01^ + 1,5 e^−0,02^ = **{{= I ; 3}}**. F = (60 − {{= I ; 3}}) e^0,03^ = **{{= Fd ; 2}}**.

En composition annuelle, les mêmes idées s'écrivent F = S(1 + r)^T^. L'énoncé vous dira laquelle.

### La valeur d'un contrat déjà signé

Le **prix** à terme et la **valeur** du contrat sont deux choses. À la signature, la valeur est **zéro** : personne n'a rien donné. Ensuite, elle bouge :

$$ f = (F_0 - K)\,e^{-rT} \qquad \text{(position longue)} $$

*K* est le prix signé, *F~0~* le prix à terme d'aujourd'hui, *T* le temps restant. Vous avez signé à 100, le même contrat se signe maintenant à 107, il reste 6 mois à 5 % : 7 × e^−0,025^ = **{{= 7*exp(-0.025) ; 2}}**.

### *Forward* contre futures

Si les taux sont constants, les deux prix sont égaux. Sinon, un petit écart apparaît, et voici pourquoi. Avec un futures, le gain du jour tombe le soir même. Supposons que l'actif monte justement les jours où les taux montent. Vos gains arrivent quand l'argent se place bien, et vos pertes quand il s'emprunte à bon marché. C'est un avantage, et il se paie : le futures vaut un peu **plus** que le *forward*. Avec une corrélation négative, c'est l'inverse.

### Les changes

Première difficulté : lire la cotation. **EURUSD = 1,10** signifie qu'**un euro** vaut **1,10 dollar**. La première devise est celle de **base** (*base currency*), la seconde celle de **cotation** (*quote currency*). Un cours a toujours deux prix : l'**acheteur** (*bid*) et le **vendeur** (*ask*), du point de vue de la banque. Vous, vous achetez toujours au plus cher.

**La parité couverte des taux d'intérêt** (*covered interest rate parity*) est notre formule, appliquée à une devise. Avec EURUSD, le taux « domestique » est celui du **dollar**, la devise de cotation :

$$ F = S\,\frac{(1+r_{USD})^T}{(1+r_{EUR})^T} \qquad \text{ou} \qquad F = S\,e^{(r_{USD}-r_{EUR})T} $$

S = 1,10, dollar à 5 %, euro à 3 %, un an : 1,10 × 1,05 ÷ 1,03 = **{{= 1.1*1.05/1.03 ; 4}}**.

::: remember
La devise au taux **le plus élevé** est à terme **moins chère**. Sinon, il suffirait de s'y placer en se couvrant pour gagner sans risque.
:::

Les professionnels cotent souvent le terme en **points**, à ajouter au comptant : 1,1214 − 1,1000 = 214 points.

Deux autres « parités » circulent, et elles n'ont pas la même force.

**La parité non couverte** (*uncovered interest rate parity*) va plus loin : elle suppose que, dans un an, le cours **sera** en moyenne ce prix à terme. Ici, personne ne peut gagner sans risque si c'est faux. Ce n'est donc qu'une hypothèse, et elle se vérifie mal.

**La parité de pouvoir d'achat** (*purchasing power parity*) part d'un panier de courses. Il coûte 100 euros en France et 110 dollars aux États-Unis : un euro devrait valoir environ 1,10 dollar. L'an prochain, l'inflation américaine porte le panier à 121 dollars, et rien ne bouge en France : l'euro devrait valoir 1,21. À long terme, la monnaie du pays le plus inflationniste se déprécie.

### Combien ai-je d'euros, tout compris ?

Une banque américaine a prêté 80 millions d'euros et en a emprunté 65. Elle possède donc 15 millions d'euros de plus qu'elle n'en doit. Mais ce n'est pas tout : elle a aussi promis, à terme, d'en acheter 10 et d'en vendre 40. Son **exposition nette** (*net exposure*) compte les quatre :

$$ 80 - 65 + 10 - 40 = -15 $$

Actifs moins dettes, plus les achats à terme, moins les ventes à terme. Le résultat est négatif : cette banque **perd** si l'euro monte, alors que son bilan seul disait le contraire.

### Trois risques de change

- **De transaction** (*transaction*) : une facture en dollars à payer dans trois mois. On la couvre.
- **De conversion** (*translation*) : la filiale américaine, exprimée en euros dans les comptes.
- **Économique** (*economic*) : un concurrent japonais devient moins cher parce que le yen a baissé. Le plus difficile à voir, et à couvrir.

### L'arbitrage, geste par geste

Notre action vaut 100, le taux est de 5 %, le prix à terme devrait être {{= 100*exp(0.05) ; 2}}. Le marché affiche **107**. Trop cher : on vend ce qui est cher.

| | Aujourd'hui | Dans un an |
|---|---:|---:|
| emprunter 100 | +100 | −{{= 100*exp(0.05) ; 2}} |
| acheter l'action | −100 | la livrer |
| vendre à terme à 107 | 0 | +107 |
| **Total** | **0** | **+{{= 107-100*exp(0.05) ; 2}}** |

Pas un euro sorti de la poche, aucun risque, et {{= 107-100*exp(0.05) ; 2}} gagnés, que l'action ait doublé ou disparu. Si le marché affichait **103**, on retournerait le tableau : vendre l'action à découvert, placer 100, acheter à terme.

::: remember
Une question d'arbitrage se résout toujours avec ce tableau. **Vendez le cher, achetez le bon marché**, et vérifiez que la colonne d'aujourd'hui fait zéro.
:::

### Se couvrir sans contrat à terme

Une entreprise française devra payer 1 million de dollars dans un an. EURUSD à 1,10, dollar à 5 %, euro à 3 %. On peut fabriquer soi-même le *forward*, avec deux banques :

{{let xusd = 1e6/1.05}}
{{let xeur = xusd/1.1}}
1. placer assez de dollars pour en avoir 1 million dans un an : 1 000 000 ÷ 1,05 = {{= xusd ; 0}} dollars ;
2. les acheter aujourd'hui : {{= xusd ; 0}} ÷ 1,10 = {{= xeur ; 0}} euros ;
3. emprunter ces euros à 3 %, et rembourser {{= xeur*1.03 ; 0}} euros dans un an.

Le cours obtenu est de 1 000 000 ÷ {{= xeur*1.03 ; 0}} = **{{= 1e6/(xeur*1.03) ; 4}}**. Exactement le prix à terme calculé plus haut. C'est la **couverture par le marché monétaire** (*money market hedge*), et la preuve par l'exemple de la parité couverte.

### Quand l'inflation s'en mêle

La relation de **Fisher** relie les taux et l'inflation :

$$ 1 + r_{\text{nominal}} = (1 + r_{\text{réel}})(1 + \pi) $$

Un placement à 7 % avec 4 % d'inflation rapporte en réalité 1,07 ÷ 1,04 − 1 = **{{= (1.07/1.04-1)*100 ; 2}} %**, un peu moins que les 3 % de la soustraction. Un pays à forte inflation a donc des taux élevés, une monnaie qui baisse, et un prix à terme qui l'annonce. Les trois phrases disent la même chose.

### Vendre ce que l'on n'a pas

**Vendre à découvert** (*short selling*), c'est emprunter une action, la vendre, puis la racheter pour la rendre. Le vendeur doit aussi verser au prêteur les **dividendes** de la période.

Cent actions vendues à 50, un dividende de 1, un rachat à 46 : 100 × (50 − 46 − 1) = **{{= 100*(50-46-1) ; 0}} euros** de gain. Le dividende oublié est le piège favori.

### Quand l'indice et son futures se disputent

{{let xfi = 5000*exp((0.04-0.015)*0.25)}}
Un indice vaut 5 000, le taux est de 4 %, le rendement des dividendes de 1,5 %, l'échéance dans trois mois. Prix à terme : 5 000 e^0,025×0,25^ = **{{= xfi ; 2}}**. Le futures cote 5 050 ? On achète le panier d'actions, on vend le futures, et l'on garde {{= 5050-xfi ; 2}} points. C'est l'**arbitrage sur indice** (*index arbitrage*), confié à des ordinateurs : il faut acheter des centaines d'actions en une seconde.

### Le swap de change

Verrières a des dollars aujourd'hui et en aura besoin dans trois mois. Elle peut les vendre au comptant **et** les racheter à terme, en une seule opération : c'est un **swap de change** (*FX swap*). Une opération à terme **seule** s'appelle un *outright*. Le swap ne prend aucun pari sur le cours : c'est un prêt dans une monnaie contre un emprunt dans l'autre.

Et quand on encaisse en cinq devises ? Une **option sur panier** (*basket option*) coûte moins cher que cinq options : les devises ne bougent pas toutes ensemble, et l'on n'assure que le total.

### À l'examen

{{drill:ch23}}

::: summary
- F = S e^rT^, corrigé : **(S − I)e^rT^**, **S e^(r−q)T^**, **S e^(r−rf)T^**. Trop haut : *cash and carry*.
- Un prix à terme est un **calcul d'arbitrage**, pas une prévision.
- Valeur d'un contrat long : **(F~0~ − K)e^−rT^**, nulle à la signature.
- EURUSD : le taux « domestique » est celui de la **seconde** devise.
- La devise au taux le plus élevé est moins chère à terme.
- Risques de **transaction**, de **conversion**, **économique**.
:::
