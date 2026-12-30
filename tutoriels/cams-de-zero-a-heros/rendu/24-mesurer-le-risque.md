# Partie 4 : Construire un programme {.part}

::: part-intro
Domaine C, 30 % de l'examen. Vous connaissez les criminels et les règles. Il faut maintenant bâtir le système qui met les deux face à face, dans une vraie banque, avec de vrais guichets et un budget limité. C'est la partie la plus proche de votre futur quotidien.
:::

## Mesurer le risque

La Banque Tamarin a deux cent mille clients et une équipe conformité de quatorze personnes. Faites la division : si chaque client recevait la même attention, il aurait droit à quelques minutes par an. La retraitée qui touche sa pension et la société qui importe des colliers à 4 800 euros seraient regardées pareil, c'est-à-dire à peine.

Il faut donc choisir. Et pour choisir sans se tromper, ou du moins sans se tromper n'importe comment, il faut une méthode. C'est l'**approche fondée sur les risques** (*risk-based approach*, RBA) : on met plus d'effort là où le danger est plus grand, et moins là où il est plus faible. Vous vous souvenez de la recommandation 1 du GAFI ? C'est elle, et toutes les autres en découlent.

::: question
Mettre moins d'effort quelque part, n'est-ce pas accepter de laisser passer des criminels ?
:::

Un peu, oui, et il faut l'assumer. Un contrôle parfait partout n'existe pas ; ce qui existe, c'est un contrôle médiocre partout, ou un contrôle sérieux là où il compte. Les superviseurs n'attendent pas zéro incident. Ils attendent que vos choix soient **raisonnés, écrits et cohérents**.

### Trois mots pour un seul raisonnement

Prenons un exemple hors de la banque. Vous habitez près d'une rivière.

- Sans rien faire, votre cave a de bonnes chances d'être inondée. C'est le **risque inhérent** (*inherent risk*) : le danger tel qu'il est, avant toute protection.
- Vous installez une pompe et une porte étanche. Ce sont vos **contrôles** (*controls*).
- Il reste un danger : la pompe peut tomber en panne. C'est le **risque résiduel** (*residual risk*).

Dans une banque, on raisonne de la même façon, produit par produit et activité par activité :

**risque inhérent − efficacité des contrôles = risque résiduel**

Ce n'est pas une vraie soustraction, car on manipule des niveaux, pas des nombres. Mais l'idée est là. On compare ensuite le risque résiduel à ce que le Conseil est prêt à accepter, l'**appétit pour le risque** (*risk appetite*). S'il dépasse, trois sorties : renforcer les contrôles, réduire l'activité, ou l'arrêter.

<figure><img src="figures/risque.svg" alt="Du risque inhérent au risque résiduel"/><figcaption>Le même raisonnement pour une cave et pour une banque</figcaption></figure>

### D'où vient le risque ?

Regardez les affaires de la partie 2 et demandez-vous à chaque fois ce qui les rendait dangereuses. Vous retrouverez toujours les quatre mêmes sources, et ce sont elles que l'on note :

| Facteur | La question | Plus risqué | Moins risqué |
|---|---|---|---|
| **clients** | qui est-ce ? | société opaque, PPE, commerce en espèces | salarié, administration |
| **produits et services** | que peut-on en faire ? | banque privée, correspondance, prépayé anonyme | épargne plafonnée |
| **géographie** | où cela se passe-t-il ? | pays sous sanctions, listé, très corrompu | pays aux contrôles solides |
| **canaux de distribution** (*delivery channels*) | comment nous joint-on ? | à distance, par un intermédiaire inconnu | en agence, identité vérifiée |

### Deux évaluations, à ne pas confondre

La première porte sur la **banque entière** : l'*enterprise-wide risk assessment* (EWRA). Elle répond à : *où sommes-nous vulnérables ?* On la refait régulièrement, souvent chaque année, et surtout quand quelque chose change : un nouveau produit, une acquisition, un nouveau pays.

La seconde porte sur **un client** : la **notation du client** (*customer risk rating*). Elle répond à : *combien d'attention mérite celui-ci ?* Elle est attribuée à l'ouverture, et bouge avec sa vie.

La seconde s'appuie sur la première. Si l'évaluation générale dit que le commerce de bijoux est exposé, la note de *Nacre Import* doit en tenir compte.

### Noter un client, pas à pas

La Banque Tamarin note chaque facteur de 1 (faible) à 5 (élevé), puis fait une moyenne pondérée. Voici *Nacre Import* :

| Facteur | Note | Poids | Produit |
|---|:-:|:-:|:-:|
| client : actionnaire à l'étranger, propriétaire inconnu | 4 | 35 % | 1,40 |
| produit : virements internationaux | 3 | 25 % | 0,75 |
| géographie : fournisseur dans une juridiction opaque | 5 | 25 % | 1,25 |
| canal : ouvert en agence | 2 | 15 % | 0,30 |
| **Total** | | 100 % | **3,70** |

La banque a fixé son échelle : élevé à partir de 3,60. Avec 3,70, *Nacre Import* est donc à risque **élevé**, d'un cheveu. Mais notez bien ce qui se serait passé avec un canal noté 1 : 3,55, donc risque moyen, et moins de contrôles, à cause d'un simple rendez-vous en agence.

C'est la faiblesse des moyennes : un point fort peut masquer un danger majeur. On ajoute donc des règles qui l'emportent sur le calcul (*overrides*). Par exemple : « une PPE étrangère est à risque élevé, quel que soit le total ». Et un analyste peut corriger une note à la main, à condition d'écrire pourquoi.

::: warning
Si **personne** n'est à risque élevé dans votre banque, votre modèle est cassé. Si **tout le monde** l'est, il ne sert à rien non plus : l'attention est à nouveau répartie également.
:::

### Se tromper honnêtement

Un modèle de risque se **documente** (pourquoi ces poids ?), se **teste** (les clients qu'on a dû déclarer étaient-ils bien notés élevés ?) et se **révise**. Le jour de l'inspection, on vous demandera moins « quel est le score ? » que « pourquoi celui-là ? ».

### À l'examen

::: exam-question
**Question 1.** A bank finds that its new instant-payment product has high inherent risk. Its controls are tested and judged strong. What should it determine next?

**A.** Whether customers would prefer a product with fewer controls\
**B.** Whether the residual risk fits its risk appetite\
**C.** Whether the inherent risk can be recorded as low from now on\
**D.** Whether the product can be excluded from the risk assessment
:::

::: exam-question
**Question 2.** Which TWO events should prompt an update of an enterprise-wide risk assessment? (Choose two.)

**A.** The bank acquires a payment company in another region.\
**B.** The bank repaints the façade of its head office.\
**C.** A teller goes on annual leave for two weeks in August.\
**D.** The bank launches accounts opened entirely online.
:::

::: exam-answer
**Question 1, answer B** *(C1)*. C'est la comparaison finale : ce qui reste, face à ce que le Conseil accepte.

**A** : La préférence commerciale n'est pas la question.\
**C** : Les contrôles ne changent pas le risque inhérent, seulement ce qu'il en reste.\
**D** : Un produit à risque doit justement y figurer.
:::

::: exam-answer
**Question 2, answers A and D** *(C1)*.

**A** : Nouveaux clients, nouveaux produits, nouvelle géographie.\
**D** : Le canal de distribution change.

**B** : Sans effet sur le risque.\
**C** : Cela n'affecte pas l'exposition générale.
:::

::: summary
- Approche par les risques : l'effort suit le danger, et les choix sont écrits.
- **Inhérent** (avant contrôles), **contrôles**, **résiduel** (après), comparé à l'**appétit**.
- Quatre facteurs : **clients, produits, géographie, canaux**.
- Évaluation de l'**entreprise** (où sommes-nous vulnérables ?) et note du **client** (combien d'attention ?).
- Une moyenne peut cacher un danger : il faut des règles qui l'emportent.
:::
