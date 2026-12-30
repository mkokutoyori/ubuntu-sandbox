# Partie 3 : L'économie {.part}

::: part-intro
Vous savez mesurer un rendement. Mais d'où vient-il ? Une entreprise vend des vélos, à des clients qui ont plus ou moins d'argent, dans un pays dont la banque centrale vient de monter ses taux, avec des pièces achetées en dollars. L'économie, c'est l'infrastructure sur laquelle tourne toute la finance. Quand elle ralentit, tout ralentit. Cette partie contient peu de calculs et beaucoup de chaînes de causes à effets : « si ceci, alors cela ». Dessinez-les, elles se retiennent mieux.
:::

## Combien produire, à quel prix ?

« Merisier n'a qu'à produire plus ! » propose Théo. L'usine tourne pourtant à moitié vide au mois de janvier, et personne ne s'affole. Pourquoi ? Pour répondre, il faut distinguer deux sortes de coûts.

### Fixes et variables

- Les **coûts fixes** (*fixed costs*) ne dépendent pas de la production : le loyer de l'usine, un serveur réservé à l'année.
- Les **coûts variables** (*variable costs*) grandissent avec elle : l'acier, la peinture, la facture d'un service payé à la requête.

La question n'est pas « combien coûte un vélo ? », mais « combien coûte **un vélo de plus** ? ». C'est le **coût marginal** (*marginal cost*, MC). En face, le **revenu marginal** (*marginal revenue*, MR) : ce que rapporte une vente de plus.

::: remember
Une entreprise maximise son profit en produisant jusqu'à ce que **MR = MC**. Tant que le vélo suivant rapporte plus qu'il ne coûte, on le fabrique. Cette règle vaut pour **toutes** les structures de marché.
:::

### Trois seuils

Un atelier vend chaque vélo 500 euros. Coûts fixes : 60 000 euros par mois. Coût variable : 350 euros par vélo.

Le **seuil de rentabilité** (*breakeven*) : 60 000 ÷ (500 − 350) = **400 vélos**. À ce niveau, le prix égale le coût total moyen (*average total cost*, ATC).

En janvier, il n'en vend que 200. Perte : 200 × 150 − 60 000 = −30 000 euros. Faut-il fermer ce mois-là ? S'il ferme, il paie quand même les 60 000. Il perd donc **moins** en restant ouvert : chaque vélo apporte 150 euros pour éponger le loyer.

| Situation | À court terme | À long terme |
|-----------|---------------|--------------|
| prix ≥ coût total moyen | on produit | on reste |
| prix entre coût variable moyen et coût total moyen | on produit, à perte | on **sort** |
| prix < coût variable moyen | on **arrête** (*shutdown*) | on sort |

À court terme, les coûts fixes sont déjà dépensés : ils ne comptent plus. À long terme, plus rien n'est fixe : le bail se résilie.

::: info
Pour un économiste, le coût comprend aussi le **coût d'opportunité** du capital des propriétaires. Un « profit économique nul » n'est donc pas une catastrophe : les propriétaires gagnent exactement ce qu'ils gagneraient ailleurs. C'est le **profit normal**.
:::

### Grandir : bénédiction puis malédiction

Quand l'usine double, le coût moyen baisse souvent : achats en gros, machines spécialisées, équipes expertes. Ce sont les **économies d'échelle** (*economies of scale*). Puis, un jour, il remonte : trop de chefs, trop de réunions, des usines qui se concurrencent. Ce sont les **déséconomies d'échelle**. Quiconque a vu une équipe de développement passer de 5 à 80 personnes a compris.

Le creux de cette courbe en U est la **taille efficace minimale** (*minimum efficient scale*). À long terme, sur un marché très concurrentiel, les entreprises y sont poussées par la force des choses.

### Quatre mondes

| | Concurrence parfaite | Concurrence monopolistique | Oligopole | Monopole |
|---|---|---|---|---|
| Vendeurs | très nombreux | nombreux | **quelques-uns** | **un seul** |
| Produit | identique | **différencié** | identique ou différencié | sans substitut proche |
| Entrée | libre | facile | difficile | bloquée |
| Pouvoir sur le prix | aucun | un peu | variable | fort |
| Exemple | le blé | les restaurants | les avions de ligne | un réseau d'eau |
| Profit économique à long terme | nul | nul | possible | possible |

**Concurrence parfaite** (*perfect competition*). L'agriculteur subit le prix : sa demande est horizontale. Pour lui, prix = revenu marginal. Il produit là où prix = MC.

**Monopole** (*monopoly*). Pour vendre un vélo de plus, il doit baisser le prix de **tous** les vélos. Le revenu marginal est donc sous le prix. Il produit là où MR = MC, puis fait payer le maximum que les clients acceptent. Prix plus haut, quantité plus basse. Ses barrières : un brevet, une licence, une ressource, un **effet de réseau**, ou des coûts fixes si énormes qu'un seul suffit (**monopole naturel**).

Exemple : la demande est P = 200 − 2Q, et le coût marginal est constant, à 40. Le revenu est 200Q − 2Q², donc MR = 200 − 4Q. En égalant à 40 : Q = **40**. Le prix : 200 − 2 × 40 = **120**. En concurrence parfaite, le prix serait de 40 et la quantité de 80.

::: warning
Le piège : s'arrêter à MR = MC et donner ce coût comme prix. MR = MC donne la **quantité**. Le prix se lit ensuite sur la courbe de **demande**.
:::

**Concurrence monopolistique** (*monopolistic competition*). Merisier vend un vélo **un peu** différent : son style, sa marque. Il a un petit monopole sur ses fans. À court terme, il peut gagner beaucoup. Mais des imitateurs arrivent, et le profit économique tend vers zéro. D'où des dépenses sans fin de publicité et d'innovation, pour rester différent.

**Oligopole** (*oligopoly*). Peu d'acteurs : chacun surveille les autres. C'est un **jeu**.

### Se surveiller : la théorie des jeux

Deux fabricants dominent un marché. Chacun choisit un prix haut ou bas.

| Profits (A ; B) | B : prix haut | B : prix bas |
|---|:---:|:---:|
| **A : prix haut** | 50 ; 50 | 10 ; 70 |
| **A : prix bas** | 70 ; 10 | 25 ; 25 |

Mettez-vous à la place de A. Si B est haut, le bas rapporte 70 contre 50. Si B est bas, le bas rapporte 25 contre 10. **Dans tous les cas**, A baisse. B raisonne pareil. Ils finissent à 25 ; 25, alors que 50 ; 50 était possible. Cette situation, où personne ne gagne à changer **seul**, est un **équilibre de Nash**.

S'entendre (*collusion*) serait plus rentable. C'est aussi illégal presque partout, et fragile : la tentation de tricher est permanente. L'entente tient mieux quand les acteurs sont peu nombreux, leurs produits semblables, leurs commandes petites et fréquentes, et leur riposte rapide.

Deux autres modèles à reconnaître :

- la **demande coudée** (*kinked demand*) : si je baisse, on me suit ; si je monte, on ne me suit pas. Les prix restent donc collés ;
- **Stackelberg** : un **meneur** choisit le premier, les autres s'adaptent. Le premier arrivé a l'avantage. **Cournot** : tous choisissent leur quantité en même temps.

### Mesurer la concentration

- Le **ratio de concentration** : la somme des parts de marché des N plus gros.
- L'**indice de Herfindahl-Hirschman** (HHI) : la somme des **carrés** des parts.

Quatre entreprises : 40 %, 30 %, 20 %, 10 %. Ratio des trois premières : 90 %. HHI : 0,16 + 0,09 + 0,04 + 0,01 = **0,30** (ou 3 000, en élevant les pourcentages au carré). Si les deux premières fusionnent : 0,49 + 0,04 + 0,01 = **0,54**. Le ratio des trois premières ne monte qu'à 100 % ; le HHI, lui, crie.

::: error
« HHI élevé, donc profits élevés. » Les deux mesures ignorent les **barrières à l'entrée**. Si n'importe qui peut entrer demain, même un quasi-monopole doit rester sage.
:::

### À l'examen

::: exam-question
**Question 1.** Une entreprise en concurrence parfaite vend à 18 euros. Son coût total moyen est de 22 euros, son coût variable moyen de 15 euros. Que doit-elle faire ?

**A.** Continuer à produire à court et à long terme.\
**B.** Produire à court terme, sortir à long terme.\
**C.** Arrêter tout de suite.
:::

::: exam-question
**Question 2.** Un monopole fait face à la demande P = 100 − Q, avec un coût marginal constant de 20. Quel prix choisit-il ?

**A.** 60\
**B.** 40\
**C.** 20
:::

::: exam-question
**Question 3.** Cinq entreprises ont chacune 20 % d'un marché. Quel est l'indice de Herfindahl-Hirschman ?

**A.** 0,20\
**B.** 1,00\
**C.** 0,04
:::

::: exam-question
**Question 4.** Sur un marché de concurrence monopolistique, que devient le profit économique à long terme ?

**A.** Il reste positif, grâce à la différenciation.\
**B.** Il devient négatif pour toutes les entreprises.\
**C.** Il tend vers zéro.
:::

::: exam-answer
**Question 1, réponse B** *(M1)*. Le prix couvre les coûts variables, mais pas l'ensemble des coûts.

**A** : À long terme, une perte permanente pousse à partir.\
**C** : Elle perdrait alors la totalité de ses coûts fixes, ce qui est pire.
:::

::: exam-answer
**Question 2, réponse A** *(M1)*. MR = 100 − 2Q = 20 donne Q = 40, puis P = 100 − 40.

**B** : C'est la quantité, pas le prix.\
**C** : C'est le coût marginal, donc le prix d'une concurrence parfaite.
:::

::: exam-answer
**Question 3, réponse A** *(M1)*. 5 × 0,20².

**B** : C'est la somme des parts, sans les mettre au carré ; un monopole aurait cette valeur.\
**C** : C'est la contribution d'une seule entreprise.
:::

::: exam-answer
**Question 4, réponse C** *(M1)*. L'entrée est facile : les imitateurs grignotent la demande de chacun.

**A** : La différenciation protège un temps ; seule une barrière à l'entrée protégerait durablement.\
**B** : Celles qui perdent sortent, jusqu'au retour à un profit normal.
:::

::: summary
- Profit maximal : **MR = MC**, partout. En concurrence parfaite, prix = MR.
- Court terme : on produit tant que prix ≥ **coût variable moyen**. Long terme : tant que prix ≥ **coût total moyen**.
- Économies d'échelle : le coût moyen baisse avec la taille. Déséconomies : il remonte.
- Monopole : quantité avec MR = MC, prix sur la **demande**.
- Concurrence monopolistique : différencié, profit économique nul à long terme. Oligopole : interdépendance, équilibre de Nash.
- HHI = somme des carrés. Aucune mesure ne voit les barrières à l'entrée.
:::
