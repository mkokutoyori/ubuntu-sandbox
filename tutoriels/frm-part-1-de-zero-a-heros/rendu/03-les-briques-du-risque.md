# Partie 2 : Fondations de la gestion des risques {.part}

::: part-intro
Premier livre du programme, *Foundations of Risk Management*, 20 % de l'examen. Peu de calculs, beaucoup de vocabulaire et quelques histoires vraies à faire dresser les cheveux sur la tête. À quoi sert un gestionnaire de risques ? Qui décide du risque que l'on prend ? Combien de rendement faut-il exiger pour le prendre ? Et comment des gens très intelligents ont-ils pu perdre des milliards ? Commençons par les briques.
:::

## Les briques du risque

« Il n'y a aucun risque », disait Malik à propos de ses obligations d'État. Il pensait à **un** risque, celui de ne pas être remboursé. Il en oubliait au moins trois autres.

### Risque, incertitude, perte

Le **risque** n'est pas la perte. C'est la possibilité que le résultat **s'écarte** de ce qu'on attendait. Une perte certaine de 100 euros n'est pas un risque : c'est une dépense.

L'économiste Frank Knight a proposé une distinction que l'examen aime bien :

- le **risque** (*risk*) : on ne connaît pas le résultat, mais on peut en estimer les **probabilités**. Un dé, une assurance automobile ;
- l'**incertitude** (*uncertainty*) : on ne connaît même pas les probabilités. Le succès d'une technologie qui n'existe pas encore.

Un modèle sait traiter le premier. Il ne traite la seconde que si on lui ment un peu.

### La famille des risques

| Risque | Question | Exemple à la Banque Tamarin |
|--------|----------|-----------------------------|
| **de marché** (*market*) | et si les prix bougent ? | taux, actions, devises, matières premières |
| **de crédit** (*credit*) | et si on ne me paie pas ? | défaut, dégradation de la note, contrepartie |
| **de liquidité** (*liquidity*) | et si je ne peux ni payer, ni vendre ? | de **financement** (*funding*) ou de **marché** (*trading*) |
| **opérationnel** (*operational*) | et si quelque chose se passe mal chez nous ? | erreur, fraude, panne, cyberattaque, **juridique** |
| **commercial** (*business*) | et si les clients ne viennent plus ? | demande, coûts, concurrence |
| **stratégique** (*strategic*) | et si nous avions mal choisi ? | gros investissement, fusion ratée |
| **de réputation** (*reputation*) | et si on ne nous croit plus ? | un scandale, une rumeur |

Relisons Malik avec ce tableau. Son obligation d'État a un risque de crédit très faible. Elle a un risque de marché (les taux), un risque de liquidité (la revendre un jour de panique), et un risque opérationnel (la commande tapée avec un zéro de trop).

::: warning
Deux risques de liquidité, et l'examen vérifie que vous les distinguez. *Funding liquidity* : je n'ai plus d'argent pour payer ce que je dois. *Market (trading) liquidity* : je ne peux pas vendre sans casser le prix. En temps de crise, l'un provoque l'autre.
:::

Les risques ne restent pas chacun dans leur case. Un client fait défaut (crédit), on vend sa garantie dans un marché qui baisse (marché), personne n'en veut (liquidité), et l'on découvre que le contrat de garantie était mal signé (opérationnel). Bienvenue dans une crise.

### Pertes attendues, pertes inattendues

Voici l'idée la plus importante du chapitre. Une banque qui prête à mille familles **sait** que quelques-unes ne rembourseront pas. Ce n'est pas une surprise. C'est un coût, comme le pain rassis du boulanger.

$$ EL = PD \times LGD \times EAD $$

- **PD** (*probability of default*) : la probabilité de défaut ;
- **LGD** (*loss given default*) : la part perdue en cas de défaut. C'est 1 moins le **taux de recouvrement** (*recovery rate*) ;
- **EAD** (*exposure at default*) : le montant exposé.

Un prêt de 200 000 euros, 2 % de probabilité de défaut, 40 % de recouvrement : la **perte attendue** (*expected loss*) est de 200 000 × 2 % × 60 % = **2 400 euros**. Elle se paie par le **prix** du prêt, tout simplement : on l'ajoute au taux d'intérêt.

La **perte inattendue** (*unexpected loss*), c'est ce qui dépasse. L'année où une usine ferme et où trois cents familles cessent de payer en même temps. Aucun taux d'intérêt raisonnable ne la couvre. Il faut un coussin : le **capital**.

Qu'est-ce que ce coussin ? Imaginez une toute petite banque qui prête 100. Elle a reçu 92 de ses déposants, et 8 de ses propriétaires, les actionnaires. Ces 8 sont son **capital**.

- Les prêts perdent 5. La banque n'a plus que 95, elle doit toujours 92 aux déposants : ils seront remboursés. Les propriétaires ont absorbé la perte.
- Les prêts perdent 10. Il reste 90 pour rembourser 92. La banque est en faillite.

Retenez aussi le rapport 100 ÷ 8 = 12,5. C'est le **levier** (*leverage*) : 12,5 d'actifs pour 1 de capital. Plus il est grand, plus une petite perte suffit à tout effacer.

<figure><img src="figures/pertes-attendues-et-inattendues.svg" alt="Perte attendue et perte inattendue"/><figcaption>Le prix du crédit paie la perte attendue ; le capital absorbe la perte inattendue</figcaption></figure>

::: remember
**La perte attendue se met dans le prix. La perte inattendue se couvre par du capital.**
:::

Et pourquoi trois cents familles en même temps ? À cause de la **corrélation**. Mille prêts indépendants sont très prévisibles. Mille prêts dans la même ville minière le sont beaucoup moins.

### Le métier, étape par étape

Le processus de gestion des risques (*risk management process*) tient en cinq temps :

1. **identifier** les risques ;
2. les **analyser** et les **mesurer** ;
3. évaluer leur **effet** sur l'entreprise, et comment ils se combinent ;
4. **choisir** une réponse ;
5. **surveiller**, et recommencer.

Pour le temps 4, il existe quatre réponses, et quatre seulement :

| Réponse | Anglais | Exemple |
|---------|---------|---------|
| **éviter** | *avoid* | ne pas prêter dans ce pays |
| **conserver** | *retain, accept* | garder le risque, avec du capital |
| **réduire** | *mitigate* | exiger une garantie, diversifier |
| **transférer** | *transfer* | s'assurer, acheter une protection |

::: question
Un gestionnaire de risques sert donc à les supprimer ?
:::

Surtout pas ! Une banque sans risque est une banque sans revenu. Son travail est de s'assurer que l'on prend les risques **que l'on a choisis**, dans les limites prévues, et à un **prix** qui les paie. Dire non est facile. Dire « oui, jusqu'à tant, à tel prix » est un métier.

### Rémunérer le risque : le RAROC

Malik annonce fièrement 10 millions de gain. Sa collègue des crédits, 6. Qui a le mieux travaillé ? Impossible à dire, sans savoir combien chacun a **mis en danger**.

Chacun a obligé la banque à garder un coussin en réserve, au cas où tout irait mal. La banque calcule elle-même la taille de ce coussin, d'après les pires pertes qu'elle veut pouvoir encaisser : c'est le **capital économique** (*economic capital*). Disons 100 millions pour Malik, 40 pour sa collègue.

Le **RAROC** (*risk-adjusted return on capital*) divise le gain, dont on a retiré les pertes attendues, par ce capital économique :

$$ RAROC = \frac{\text{gain après impôt, corrigé du risque}}{\text{capital économique}} $$

Malik : 10 millions pour 100 millions de capital, soit **10 %**. Sa collègue : 6 pour 40, soit **15 %**. Si les actionnaires exigent 12 %, la seconde crée de la valeur, et Malik en détruit. En souriant.

Le seuil exigé s'appelle le **taux critique** (*hurdle rate*). On compare toujours le RAROC à lui.

### Se couvrir, ou pas ?

Verrières SA, un fabricant de bocaux, recevra 1 million de dollars dans trois mois. Aujourd'hui, un dollar vaut 0,90 euro. Et dans trois mois ? Elle signe avec la banque un **contrat à terme** (*forward*) : quoi qu'il arrive, elle vendra ses dollars à 0,90.

- Le dollar tombe à 0,85. Sans contrat, elle recevait 850 000 euros. Avec lui, elle en reçoit 900 000.
- Le dollar monte à 0,95. Elle reçoit toujours 900 000 euros, et regarde passer les 50 000 qu'elle aurait pu gagner.

Elle s'est **couverte** (*hedge*) : elle a pris une position qui gagne quand la sienne perd. Un contrat de ce genre, dont la valeur dépend d'un autre prix, ici celui du dollar, s'appelle un **dérivé** (*derivative*). Nous les étudierons un par un à partir du chapitre 21.

Est-ce toujours une bonne idée ? L'examen vous demandera les deux colonnes :

| Pour | Contre |
|------|--------|
| résultats plus stables, emprunts moins chers | cela **coûte**, et le gain possible disparaît |
| moins de risque de **détresse financière** (*financial distress*) | dans un marché parfait, l'actionnaire pourrait le faire lui-même |
| impôts parfois plus bas quand les bénéfices sont lissés | la comptabilité peut montrer des pertes trompeuses |
| on se concentre sur son métier | une erreur de couverture peut coûter plus que le risque |

La théorie dit que, dans un monde **sans** impôts, sans frais et sans faillite, se couvrir ne crée aucune valeur (c'est l'esprit de Modigliani et Miller). Le monde réel a des impôts, des frais et des faillites. C'est là que la couverture gagne sa vie.

Avant de se couvrir, l'entreprise doit surtout savoir **quel risque elle veut garder**. Une compagnie aérienne peut couvrir son carburant. Mais si tous ses concurrents ne le font pas et que le pétrole s'effondre, c'est elle qui aura les billets les plus chers.

### Un RAROC de bout en bout

Le calcul de Malik était trop facile. Voici celui qui vous attend. La Banque Tamarin envisage un prêt de 100 millions. Il rapporte une marge de 2,4 % une fois le financement payé, coûte 0,6 million de frais, a une PD de 1,2 % et une LGD de 40 %. Le capital économique est de 7,5 millions. Ce coussin ne dort pas dans un coffre : il est placé sans risque, à 3 %, et ce revenu compte aussi. L'impôt est de 25 %.

| Étape | Calcul | Millions |
|-------|--------|---------:|
| marge | 100 × 2,4 % | 2,400 |
| − frais | | −0,600 |
| − perte attendue | 100 × 1,2 % × 40 % | −0,480 |
| + revenu du capital | 7,5 × 3 % | 0,225 |
| = avant impôt | | 1,545 |
| = après impôt | × 0,75 | **1,159** |

RAROC = 1,159 ÷ 7,5 = **15,45 %**. Si le taux critique est de 12 %, on prête. Remarquez ce qui n'est **pas** dans le tableau : la perte inattendue. Elle n'est pas un coût de l'année. Elle est au dénominateur, sous le nom de capital.

::: warning
Deux oublis fréquents, et chacun a sa mauvaise réponse à l'examen : ne pas retirer la **perte attendue**, et ne pas ajouter le **revenu du capital**.
:::

### Se couvrir avec un contrat, ou avec une usine

Verrières SA vend un tiers de ses bocaux aux États-Unis. Elle a deux façons de se protéger contre une baisse du dollar :

- une couverture **financière** : vendre des dollars à terme. Rapide, réversible, à renouveler sans cesse ;
- une couverture **opérationnelle** (*operational, natural hedge*) : fabriquer aux États-Unis, ou emprunter en dollars. Ses coûts baisseront en même temps que ses ventes. Lente, chère, mais durable.

On distingue de même une couverture **statique** (*static hedge*), que l'on pose et que l'on oublie, et une couverture **dynamique** (*dynamic hedge*), que l'on ajuste sans arrêt. Le chapitre 40 vous guérira de l'idée que la seconde est toujours meilleure.

### Ce que l'on sait ne pas savoir

Une petite classification, popularisée par un ministre américain, rend de grands services :

| | Exemple |
|---|---|
| **connu** (*known known*) | nos prêts en retard, aujourd'hui |
| **inconnu identifié** (*known unknown*) | le cours du dollar dans un an |
| **inconnu insoupçonné** (*unknown unknown*) | ce à quoi personne n'a pensé dans cette salle |

On **mesure** les deux premiers. Contre le troisième, un modèle ne peut rien. Il reste du capital, de la liquidité, des tests de résistance, et une question à poser en réunion : « qu'est-ce qui nous surprendrait ? »

### À l'examen

::: exam-question
**Question 1.** Une banque a prêté 5 millions d'euros à une entreprise dont la probabilité de défaut à un an est de 1,5 %, avec un taux de recouvrement de 35 %. Quelle est la perte attendue à un an ?

**A.** 75 000 euros\
**B.** 48 750 euros\
**C.** 3 250 000 euros\
**D.** 26 250 euros
:::

::: exam-question
**Question 2.** Un prêt de 50 millions rapporte une marge nette de financement de 1,2 million. Les frais sont de 0,3 million, la perte attendue de 0,25 million, le capital économique de 4 millions. Il n'y a ni impôt ni revenu du capital. Quel est le RAROC ?

**A.** 30,00 %\
**B.** 22,50 %\
**C.** 16,25 %\
**D.** 1,30 %
:::

::: exam-question
**Question 3.** Un constructeur européen, qui vend beaucoup au Brésil, y ouvre une usine et emprunte en reals. Comment appelle-t-on cette protection ?

**A.** Une couverture opérationnelle.\
**B.** Un refus du risque de change.\
**C.** Un transfert du risque de crédit.\
**D.** Une couverture financière par dérivés.
:::

::: exam-question
**Question 4.** Mille prêts identiques et indépendants sont remplacés par mille prêts identiques accordés dans une seule vallée industrielle. La probabilité de défaut de chacun ne change pas. Qu'est-ce qui change ?

**A.** Les deux augmentent dans la même proportion.\
**B.** Rien, puisque les probabilités de défaut sont les mêmes.\
**C.** La perte attendue augmente, pas la perte inattendue.\
**D.** La perte inattendue augmente, pas la perte attendue.
:::

::: exam-answer
**Question 1, réponse B** *(F1)*. Exposition × probabilité de défaut × part perdue : 5 000 000 × 1,5 % × (1 − 35 %).

**A** : Ce calcul oublie que l'on récupère une partie de la somme.\
**C** : C'est la perte si le défaut se produit, sans sa probabilité.\
**D** : Ce calcul utilise le taux de recouvrement à la place de la perte en cas de défaut.
:::

::: exam-answer
**Question 2, réponse C** *(F2)*. On retire du revenu les coûts et la perte attendue, puis on divise par le capital : (1,2 − 0,3 − 0,25) ÷ 4.

**A** : Ce calcul oublie à la fois les frais et la perte attendue.\
**B** : Ce calcul oublie la perte attendue.\
**D** : On divise par le capital économique, pas par le montant du prêt.
:::

::: exam-answer
**Question 3, réponse A** *(F1)*. Ses coûts et sa dette baissent en même temps que ses ventes.

**B** : L'éviter serait de ne plus vendre au Brésil.\
**C** : Le risque visé est celui du change.\
**D** : Aucun contrat à terme ni option n'a été signé.
:::

::: exam-answer
**Question 4, réponse D** *(F1)*. La corrélation agit sur la dispersion, pas sur la moyenne.

**A** : La moyenne ne dépend pas de la corrélation.\
**B** : Les défauts groupés rendent les mauvaises années bien pires.\
**C** : EL = PD × LGD × EAD : aucun de ces termes n'a bougé.
:::

::: summary
- **Risque** : probabilités estimables. **Incertitude** : non.
- Marché, crédit, liquidité (financement ou marché), opérationnel, commercial, stratégique, réputation. Ils **se combinent** en temps de crise.
- **EL = PD × LGD × EAD**, à mettre dans le prix. La perte **inattendue** se couvre par du capital, et la **corrélation** la fait grandir.
- Éviter, conserver, réduire, transférer.
- **RAROC** = gain corrigé du risque ÷ capital économique, comparé au taux critique.
- Se couvrir stabilise, mais coûte, et ne crée de la valeur que parce que le monde n'est pas parfait.
:::
