## Passer le risque à un autre

La Banque Tamarin a prêté beaucoup d'argent à Verrières SA, un fabricant de bocaux. Un excellent client. Trop excellent : 80 millions d'euros, c'est lourd. Vendre le prêt ? Le client le prendrait mal. Garder tout le risque ? Hugo ne dort plus.

Il existe une troisième voie : garder le **prêt**, et céder le **risque**. C'est l'objet des mécanismes de **transfert du risque de crédit** (*credit risk transfer*).

### Les méthodes de grand-mère

Avant les inventions modernes, les banques avaient déjà de bons outils. Ils servent toujours :

| Outil | Anglais | L'idée |
|-------|---------|--------|
| garantie, assurance | *guarantee, insurance* | quelqu'un paie à la place du client |
| **sûreté** | *collateral* | un bien que l'on saisit |
| **compensation** | *netting* | on soustrait ce qu'on se doit mutuellement |
| appels de marge, évaluation quotidienne | *marking to market* | on règle les pertes au fur et à mesure |
| clause de sortie | *termination, put option* | on rompt le contrat si la note du client chute |
| partage du prêt | *syndication* | plusieurs banques prêtent ensemble |

La compensation mérite un exemple. Avec la banque Alcyon, Tamarin a trois contrats : +12, +5 et −14 millions. Alcyon fait faillite.

- **Sans** compensation : Tamarin réclame 12 + 5 = **17** (et espère), mais doit payer 14 ;
- **avec** compensation : 12 + 5 − 14 = **3**. Voilà la seule exposition.

### Le CDS : une assurance qui n'en porte pas le nom

Le **contrat d'échange sur risque de défaut** (*credit default swap*, **CDS**) est le plus célèbre des dérivés de crédit.

- L'**acheteur de protection** (*protection buyer*) verse une prime régulière, le **spread** du CDS ;
- le **vendeur de protection** (*protection seller*) paie si l'**entité de référence** (*reference entity*) subit un **événement de crédit** : faillite, défaut de paiement, restructuration.

Tamarin achète une protection sur 20 millions de Verrières SA, à 150 **points de base** par an.

::: info
Un **point de base** (*basis point*, bp) est un centième de pour cent : 0,01 %. Cent points de base font 1 %. Toute la finance compte ainsi, parce que « le taux a monté de 1 % » est ambigu, et « de 100 points de base » ne l'est pas.
:::

Prime annuelle : 20 000 000 × 1,5 % = **{{= 20e6*0.015 ; 0}} euros**. Si Verrières fait défaut et que ses obligations ne valent plus que 40 % de leur nominal, le vendeur verse 20 millions × (1 − 40 %) = **{{= 20*0.6 ; 0}} millions**.

::: question
C'est donc une assurance ?
:::

Presque, et la différence tombe à l'examen. Pour assurer une maison, il faut en être propriétaire. Pour acheter un CDS, **non** : on peut acheter une protection sur une entreprise à laquelle on n'a jamais prêté, juste pour parier sur sa chute. Et le vendeur n'est pas toujours un assureur, avec les réserves qui vont avec. Le géant américain AIG en a fait la démonstration en 2008.

::: remember
Un CDS **remplace** le risque de Verrières par le risque que **le vendeur** ne paie pas. Acheter une protection à quelqu'un qui tombera en même temps que Verrières ne protège de rien : c'est le **risque de corrélation défavorable** (*wrong-way risk*).
:::

### Les cousins du CDS

- Le **swap de rendement total** (*total return swap*, TRS). On échange **tout** le rendement d'un actif (intérêts **et** variation de prix) contre un taux variable augmenté d'une marge. Le risque de marché et le risque de crédit changent tous deux de mains, sans que l'actif bouge.
- Le **titre lié au crédit** (*credit-linked note*, CLN). Une obligation dont le remboursement diminue si une entreprise tierce fait défaut. L'investisseur **paie d'avance** : l'acheteur de protection n'a donc plus à craindre qu'il ne paie pas.
- Le **CDS sur panier** (*basket CDS*). Une protection sur plusieurs entreprises, par exemple sur la **première** qui tombe (*first-to-default*).

### La titrisation

Imaginez maintenant que l'on ne transfère plus un prêt, mais dix mille. C'est la **titrisation** (*securitization*).

<figure><img src="figures/titrisation.svg" alt="La titrisation, de l'emprunteur à l'investisseur"/><figcaption>Du prêt au titre</figcaption></figure>

1. La banque réunit des milliers de prêts dans un **panier** (*pool*) ;
2. elle les vend à une société créée exprès, le **véhicule ad hoc** (*special purpose vehicle*, **SPV**), juridiquement séparée d'elle ;
3. le SPV se finance en vendant des titres à des investisseurs ;
4. les remboursements des emprunteurs paient les investisseurs.

Les titres sont découpés en **tranches**, comme un gâteau que l'on servirait par ordre de politesse :

| Tranche | Paiement | Pertes | Rendement |
|---------|----------|--------|-----------|
| **senior** | servie la **première** | touchée en **dernier** | faible |
| **mezzanine** | ensuite | touchée ensuite | moyen |
| **equity** | servie avec ce qui reste | touchée la **première** | élevé, si tout va bien |

Exemple : 100 millions de prêts, une tranche equity de 5, une mezzanine de 15, une senior de 80. Les prêts perdent 12 millions. L'equity est rasée (5), la mezzanine perd 7 sur 15, soit **{{= 7/15*100 ; 1}} %**. La senior ne perd rien.

::: warning
La tranche senior est protégée… tant que les défauts ne sont pas **corrélés**. Si tous les emprunteurs tombent ensemble, elle est atteinte. Une hausse de la corrélation **nuit à la senior** et **profite à l'equity**, qui n'a plus grand-chose à perdre et peut espérer que rien ne se passe.
:::

Quand le panier contient des obligations ou des prêts d'entreprises, on parle de **CDO** (*collateralized debt obligation*). Quand il contient des tranches d'autres CDO, de **CDO-au-carré**. Et là, plus personne ne sait ce qu'il y a dans le gâteau.

### Prêter pour garder, ou prêter pour vendre ?

Autrefois, la banque gardait ses prêts jusqu'au bout : *originate-to-hold*. Avec la titrisation, elle peut les vendre aussitôt : *originate-to-distribute*.

| Avantages | Dangers |
|-----------|---------|
| du capital et de la liquidité libérés | si je ne garde pas le risque, pourquoi vérifier l'emprunteur ? |
| un risque réparti entre de nombreux investisseurs | des produits opaques |
| du crédit moins cher pour tous | personne ne sait plus **qui** porte le risque |

Le mot anglais à retenir est *moral hazard*, l'**aléa moral** : on prend plus de risque quand c'est un autre qui en paiera les conséquences. Une des réponses des régulateurs a été d'obliger la banque à conserver une part du risque.

### La cascade, chiffre par chiffre

Reprenons notre panier de 100 millions : equity 5, mezzanine 15, senior 80. Faisons varier la perte.

{{let xE = (x) => min(x,5)}}
{{let xM = (x) => min(max(x-5,0),15)}}
{{let xS = (x) => max(x-20,0)}}
| Perte du panier | Equity | Mezzanine | Senior |
|:---------------:|:------:|:---------:|:------:|
| 3 | {{= xE(3)/5*100 ; 0}} % | {{= xM(3)/15*100 ; 0}} % | {{= xS(3)/80*100 ; 0}} % |
| 5 | {{= xE(5)/5*100 ; 0}} % | {{= xM(5)/15*100 ; 0}} % | {{= xS(5)/80*100 ; 0}} % |
| 12 | {{= xE(12)/5*100 ; 0}} % | {{= xM(12)/15*100 ; 1}} % | {{= xS(12)/80*100 ; 0}} % |
| 20 | {{= xE(20)/5*100 ; 0}} % | {{= xM(20)/15*100 ; 0}} % | {{= xS(20)/80*100 ; 0}} % |
| 30 | {{= xE(30)/5*100 ; 0}} % | {{= xM(30)/15*100 ; 0}} % | {{= xS(30)/80*100 ; 1}} % |

<figure><img src="figures/cascade-tranches.svg" alt="Part perdue par chaque tranche selon la perte du panier"/><figcaption>Une tranche ne perd rien, puis presque tout, sur un intervalle étroit</figcaption></figure>

Regardez la mezzanine : intacte à 5 %, anéantie à 20 %. Entre une bonne nouvelle et un désastre, il n'y a que quinze points de pertes. Voilà pourquoi une petite erreur dans l'estimation des pertes changeait un titre bien noté en papier peint.

### Renforcer le gâteau

Pour rassurer les investisseurs, on ajoute des protections, que l'on appelle le **rehaussement de crédit** (*credit enhancement*) :

- la **subordination** : les tranches inférieures protègent les supérieures. Nous venons de la voir ;
- le **surdimensionnement** (*overcollateralization*) : 105 de prêts pour 100 de titres ;
- la **marge excédentaire** (*excess spread*) : les prêts rapportent 6 %, les titres coûtent 4,5 % ; la différence éponge les premières pertes ;
- la **garantie** d'un tiers, qui vaut ce que vaut ce tiers.

### Sortir du bilan, ou pas

L'**obligation sécurisée** (*covered bond*) ressemble à une titrisation, et en diffère sur le point essentiel : les prêts **restent au bilan** de la banque. L'investisseur a deux protections : la banque, et, si elle tombe, les prêts mis de côté pour lui. La banque obtient du financement, mais **ne transfère pas** le risque. Une question qui demande « quel outil transfère le risque de crédit ? » l'aura sûrement glissée dans la liste.

### À l'examen

{{drill:ch05}}

::: summary
- Outils classiques : garantie, sûreté, **compensation**, appels de marge, clause de sortie, syndication.
- **CDS** : prime contre paiement de nominal × (1 − recouvrement). Il crée un risque sur le **vendeur** ; attention au *wrong-way risk*.
- **TRS** : tout le rendement. **CLN** : l'investisseur a payé d'avance.
- Titrisation : panier, **SPV**, **tranches**. L'equity absorbe les premières pertes, la senior les dernières.
- Corrélation en hausse : mauvais pour la **senior**, bon pour l'**equity**.
- *Originate-to-distribute* : capital libéré, mais **aléa moral**.
- *Overcollateralization*, *excess spread*, subordination : le **rehaussement**. *Covered bond* : du financement, **pas** de transfert.
:::
