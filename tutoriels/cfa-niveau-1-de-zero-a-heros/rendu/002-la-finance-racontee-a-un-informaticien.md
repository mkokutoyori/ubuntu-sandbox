## La finance racontée à un informaticien

Avant d'apprendre à lire un code, on regarde l'architecture. Qui parle à qui ? Qu'est-ce qui circule ? Ce chapitre ne contient presque aucun calcul. Il pose le décor, et les mots qui reviendront à chaque page.

### Le problème à résoudre

Camille a 10 000 euros d'économies, et n'en a pas besoin avant dix ans. Les Ateliers Merisier ont une idée de vélo cargo, mais pas les 10 millions qu'il faut pour l'usine.

L'un a de l'argent et pas d'idée. L'autre a une idée et pas d'argent. **La finance est le réseau qui les relie.**

Comme tout réseau, elle transporte, et elle ajoute des services :

- elle **rassemble** : mille Camille financent une usine ;
- elle **transforme les durées** : Camille peut récupérer son argent demain, l'usine le garde vingt ans ;
- elle **répartit le risque** : si le vélo cargo échoue, personne n'est ruiné à lui seul ;
- elle **donne des prix** : un prix qui monte est un signal, « il y a une bonne idée par ici ».

### Deux façons d'apporter de l'argent

Tout le reste du livre tient dans cette distinction. Prenez le temps de la savourer.

**Prêter.** Camille prête 1 000 euros à Merisier. L'entreprise promet de verser 40 euros par an, puis de rendre les 1 000 euros dans cinq ans. C'est une **dette**. Quand cette dette est découpée en morceaux identiques qui se revendent, chaque morceau s'appelle une **obligation** (*bond*).

**S'associer.** Camille achète un morceau de l'entreprise. On ne lui promet **rien**. Si l'entreprise gagne de l'argent, elle en aura sa part ; sinon, tant pis. Ce morceau s'appelle une **action** (*share*, *stock* ou *equity*).

| | Obligation | Action |
|---|---|---|
| Vous êtes | prêteur | copropriétaire |
| On vous promet | des intérêts, puis le remboursement | rien |
| Gain maximal | connu d'avance | illimité |
| Perte maximale | votre mise | votre mise |
| Si l'entreprise fait faillite | payé **avant** les actionnaires | servi en **dernier** |
| Vous votez ? | non | oui, en général |

::: remember
Le prêteur a une **promesse**. L'actionnaire a **ce qui reste** (*residual claim*). Moins de promesse, plus de risque, donc plus de rendement espéré : c'est la grande balance de la finance.
:::

Au bilan, on appelle la dette *debt* ou *liabilities*, et l'argent des propriétaires *equity*, les **capitaux propres**. Une même entreprise a presque toujours les deux.

### Et les autres briques ?

- L'**argent liquide** (*cash*) et les placements de quelques semaines, sur le **marché monétaire** (*money market*).
- Les **dérivés** (*derivatives*) : des contrats dont la valeur dépend d'autre chose. « Je vous achèterai cette action à 30 euros dans six mois, **si je le veux**. » Une fonction du prix de l'action, en somme.
- Les **alternatifs** (*alternative investments*) : l'immobilier, les entreprises non cotées, les forêts, les fonds spéculatifs, les cryptoactifs. Tout ce qui n'entre pas dans les cases précédentes.
- Les **fonds** (*funds*) : des paniers. Vous achetez une part du panier au lieu de choisir chaque œuf.

### Primaire, secondaire

Quand Merisier vend pour la première fois ses obligations ou ses actions, l'argent arrive **dans l'entreprise**. C'est le **marché primaire** (*primary market*).

Le lendemain, Camille revend son action à Karim. Merisier ne touche rien : ce n'est qu'un changement de propriétaire. C'est le **marché secondaire** (*secondary market*). Quand la radio parle de « la Bourse », elle parle du secondaire.

::: question
Si l'entreprise n'y gagne rien, à quoi sert le marché secondaire ?
:::

À rendre le premier possible. Qui achèterait une action impossible à revendre ? La facilité de revendre vite, sans casser le prix, s'appelle la **liquidité** (*liquidity*). Retenez ce mot : on le paie très cher quand il manque.

### Le carnet d'ordres, une structure de données

Une bourse est un programme. Chaque valeur y possède un **carnet d'ordres** (*order book*) : deux files de priorité.

| Acheteurs : quantité | Prix proposé (*bid*) | Prix demandé (*ask*) | Vendeurs : quantité |
|:---:|:---:|:---:|:---:|
| 200 | **23,98** | **24,02** | 150 |
| 500 | 23,95 | 24,05 | 300 |
| 800 | 23,90 | 24,10 | 1 000 |

Les acheteurs sont triés du plus généreux au moins généreux, les vendeurs du moins cher au plus cher ; à prix égal, le premier arrivé passe d'abord. L'écart entre 23,98 et 24,02 s'appelle la **fourchette** (*bid–ask spread*).

- Un **ordre au marché** (*market order*) dit : « exécute tout de suite, au meilleur prix disponible ».
- Un **ordre à cours limité** (*limit order*) dit : « pas au-dessus de tel prix », et attend dans la file.

Vous passez un ordre d'achat au marché de 400 actions. Que payez-vous ? Écrivons-le.

```python
vendeurs = [(24.02, 150), (24.05, 300), (24.10, 1000)]
reste, total = 400, 0
for prix, quantite in vendeurs:
    pris = min(reste, quantite)
    total += pris * prix
    reste -= pris
    if reste == 0:
        break
print("prix moyen :", round(total / 400, 4))
```

```text
prix moyen : 24.0388
```

Vous vouliez 24,02 ; vous avez payé 24,04 en moyenne. Votre ordre a **mangé** le carnet. Pour un gros investisseur, cet effet sur le prix (*market impact*) coûte plus cher que les commissions.

::: info
Celui qui achète espère une hausse : il est **long**. On peut aussi emprunter une action, la vendre, puis la racheter plus tard, moins cher si tout va bien : c'est la **vente à découvert** (*short selling*). On est alors **short**. La perte n'a pas de plafond, puisque le prix peut monter sans limite.
:::

### Qui fait quoi ?

- Les **investisseurs** ont l'argent : particuliers, caisses de retraite, assureurs, fondations. On les appelle *asset owners*.
- Les **gérants d'actifs** (*asset managers*), comme Cormoran, décident pour eux. C'est le côté acheteur, ou *buy side*.
- Les **banques d'investissement** et les courtiers (*brokers*) émettent les titres, les font circuler et publient des études. C'est le côté vendeur, ou *sell side*.
- Les **teneurs de marché** (*dealers*, *market makers*) affichent en permanence un prix d'achat et un prix de vente. Ils vivent de la fourchette.
- Les **agences de notation** (*rating agencies*) donnent une note au risque des emprunteurs.
- Les **régulateurs** écrivent les règles, et la **banque centrale** fixe le prix de l'argent.

<figure><img src="figures/le-reseau-de-la-finance.svg" alt="Des épargnants aux entreprises, en passant par les gérants et les marchés"/><figcaption>La finance vue comme un réseau</figcaption></figure>

### Le marché a-t-il toujours raison ?

Si dix mille personnes intelligentes analysent la même action, le prix contient déjà à peu près tout ce qu'elles savent. C'est l'idée d'**efficience des marchés** (*market efficiency*). Elle existe en trois forces :

- **faible** : le prix contient tous les **prix passés**. Lire des courbes ne sert à rien ;
- **semi-forte** : le prix contient toute l'information **publique**. Lire les comptes ne suffit plus à battre le marché ;
- **forte** : même l'information **privée** y est déjà.

La réalité est entre les deux : assez efficiente pour rendre la victoire difficile, pas assez pour la rendre impossible. S'il suffisait d'ouvrir un rapport annuel pour s'enrichir, Octave serait déjà sur son île.

### Le vocabulaire qui sauve

| Français | Anglais | En une phrase |
|----------|---------|---------------|
| rendement | *return* | ce que l'on gagne, en % de la mise |
| risque | *risk* | l'incertitude sur ce rendement |
| point de base | *basis point* (bp) | un centième de pour cent : 0,01 % |
| échéance | *maturity* | la date de fin d'une dette |
| valeur nominale | *par*, *face value* | la somme à rembourser à l'échéance |
| capitalisation | *market capitalization* | prix de l'action × nombre d'actions |
| émetteur | *issuer* | celui qui vend le titre au départ |

Le point de base mérite une seconde. « Les taux ont monté de 25 points de base » veut dire qu'ils sont passés, par exemple, de 3,00 % à 3,25 %. Cela évite l'ambiguïté de « monté de 0,25 % ».

### À l'examen

::: exam-question
**Question 1.** Une entreprise fait faillite, et la vente de ses biens ne suffit pas à tout rembourser. Que reçoivent les actionnaires ?

**A.** Une part proportionnelle, à égalité avec les obligataires.\
**B.** Rien.\
**C.** La valeur nominale de leurs actions.
:::

::: exam-question
**Question 2.** Un fonds achète sur le marché secondaire pour 5 millions d'actions Merisier. Combien l'entreprise reçoit-elle ?

**A.** 0\
**B.** 5 millions, moins les commissions du courtier\
**C.** 5 millions
:::

::: exam-question
**Question 3.** Vous voulez vendre une action peu échangée, et le prix obtenu compte plus que la rapidité. Quel ordre passez-vous ?

**A.** Une vente à découvert.\
**B.** Un ordre au marché.\
**C.** Un ordre à cours limité.
:::

::: exam-answer
**Question 1, réponse B** *(A1)*. L'actionnaire a droit à ce qui reste après les créanciers. Ici, il ne reste rien.

**A** : Les créanciers passent avant les propriétaires.\
**C** : Aucun remboursement n'est promis à un actionnaire.
:::

::: exam-answer
**Question 2, réponse A** *(A2)*. Sur le marché secondaire, l'argent va à l'investisseur qui vend.

**B** : Les commissions ne changent rien au destinataire : c'est le vendeur, pas l'entreprise.\
**C** : Ce serait vrai sur le marché primaire, lors d'une émission.
:::

::: exam-answer
**Question 3, réponse C** *(A2)*. Il fixe un plancher, au risque de ne pas être exécuté.

**A** : On vend à découvert un titre que l'on ne possède pas.\
**B** : Il s'exécute vite, mais au prix que le carnet voudra bien donner.
:::

::: summary
- La finance relie ceux qui ont de l'argent et ceux qui ont des projets ; elle rassemble, transforme les durées, répartit le risque et fabrique des prix.
- **Obligation** : une promesse. **Action** : ce qui reste. Plus de risque, plus de rendement espéré.
- Marché **primaire** : l'argent va à l'émetteur. Marché **secondaire** : entre investisseurs, il apporte la liquidité.
- Carnet d'ordres : *bid* < *ask*. Ordre au marché : exécution sûre, prix incertain. Ordre limité : l'inverse.
- *Buy side* : décide pour des clients. *Sell side* : émet, négocie, publie.
- Efficience **faible** (prix passés), **semi-forte** (public), **forte** (tout). 1 bp = 0,01 %.
:::
