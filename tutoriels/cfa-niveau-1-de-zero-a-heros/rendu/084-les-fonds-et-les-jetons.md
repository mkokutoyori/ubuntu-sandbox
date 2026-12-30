## Les hedge funds et les actifs numériques

Vous pensez que Merisier va mieux se porter que son concurrent Lucane. Vous achetez donc des actions Merisier. Mais une récession arrive et tout baisse, y compris Merisier. Vous aviez pourtant raison : Lucane a baissé davantage.

Comment gagner de l'argent dans ce cas ? En achetant Merisier **et** en vendant Lucane à découvert (chapitre 2). Si Merisier perd 10 % et Lucane 25 %, vous gagnez 15. C'est, à l'origine, l'idée des *hedge funds* : *to hedge* veut dire « se couvrir ». La plupart ont bien évolué depuis.

### Ce qu'est un hedge fund

Un *hedge fund* se définit surtout par la **liberté** de son gérant. Il peut vendre à découvert, emprunter, utiliser des dérivés, concentrer son argent sur quelques positions. Un fonds ordinaire n'en a pas le droit. En contrepartie, il est réservé à des investisseurs avertis. Ses frais ressemblent au « 2 et 20 » du chapitre 79. Il cherche souvent un rendement **absolu**, c'est-à-dire positif quel que soit le marché, plutôt que de battre un indice.

On les range en familles, selon ce sur quoi ils parient.

**Les actions** (*equity hedge*). C'est notre exemple : acheter celles que l'on croit bonnes, vendre celles que l'on croit mauvaises (*long/short*). Certains équilibrent parfaitement les deux côtés pour ne plus dépendre du marché (*market neutral*). Prenons un fonds de 100 qui achète pour 120 d'actions et en vend à découvert pour 40. Son **exposition nette** (*net exposure*) est de 120 − 40 = 80 : si toutes les actions montent de 10 %, il gagne environ 8. Son **exposition brute** (*gross exposure*) est de 120 + 40 = 160 : c'est la taille totale de ses paris.

**Les événements** (*event-driven*). Une société A annonce qu'elle rachètera les actions de B à 50 euros. L'action B monte aussitôt, mais à 47 seulement. Pourquoi pas 50 ? Parce que l'opération pourrait échouer. Le fonds achète B à 47. Si tout se passe bien, il gagne 3. Si elle échoue, B retombe à 35. Quand le paiement se fait en actions de A, il vend aussi A à découvert. C'est l'**arbitrage de fusion** (*merger arbitrage*). D'autres rachètent des entreprises en détresse, ou deviennent des actionnaires activistes (chapitre 41).

**La valeur relative** (*relative value*). Deux obligations du même État, presque de même durée, rapportent l'une 3,00 % et l'autre 3,10 %. Rien n'explique l'écart. Le fonds achète la seconde, moins chère, vend la première à découvert et attend que les deux taux se rapprochent. Peu lui importe que les taux montent ou baissent. Le gain est minuscule, donc le fonds emprunte beaucoup pour le multiplier. Le danger est là : si l'écart s'agrandit avant de disparaître, il peut être obligé de tout vendre. On applique la même idée aux obligations convertibles et aux actions correspondantes.

**Les opportunistes** (*opportunistic*). Ils ne comparent pas deux titres, ils parient sur un grand mouvement. L'un pense que la banque centrale d'un pays va augmenter ses taux : il vend à découvert les obligations de ce pays. C'est la stratégie *global macro*. L'autre ne cherche pas à comprendre pourquoi les prix bougent : un programme achète ce qui monte et vend ce qui baisse, avec des contrats *future*. On parle de *managed futures*.

Certains fonds combinent plusieurs de ces approches (*multi-strategy*).

### Comment y accéder

Le plus simple est d'entrer dans le même fonds que tous les autres. Mais un investisseur américain et une caisse européenne ne sont pas imposés de la même manière. On crée donc un fonds d'entrée pour chaque groupe. Les deux versent leur argent dans un seul fonds principal, où le gérant travaille. C'est la structure **maître-nourricier** (*master-feeder*).

Un très gros investisseur peut demander un **compte séparé** (*separately managed account*). Il y voit chaque position et négocie les frais. Mais il doit s'occuper de l'administration, et le gérant y place rarement son propre argent.

Un **fonds de fonds** répartit l'argent entre plusieurs *hedge funds*. On obtient de la diversification et l'accès à des gérants fermés au public. Mais on paie **deux fois** des frais.

### Pour quoi paie-t-on ?

Le rendement d'un *hedge fund* se décompose en trois parties. La première vient simplement de la hausse du marché. On peut l'obtenir presque gratuitement avec un fonds indiciel. La deuxième vient de facteurs connus, comme les petites entreprises (chapitre 56) ; elle s'obtient aussi à bas prix. Seule la troisième, l'**alpha**, est due au talent. Payer « 2 et 20 » pour les deux premières est une mauvaise affaire.

Autre déception : ces fonds promettent souvent de ne pas suivre le marché. Pendant les grandes crises, beaucoup vendent les mêmes choses en même temps, et leurs corrélations augmentent au moment précis où l'on comptait sur eux.

### Un problème d'informatique

Changeons de monde. Vous êtes informaticien, donc vous connaissez ce problème : un fichier se copie. Si l'argent est un fichier, qu'est-ce qui m'empêche de dépenser deux fois le même euro ? Aujourd'hui, c'est ma banque : elle tient le registre et refuse la seconde dépense.

Peut-on s'en passer ? Il faudrait que des milliers d'ordinateurs tiennent ensemble le même registre, sans chef, et se mettent d'accord même si certains trichent. C'est ce que permet un **registre distribué** (*distributed ledger technology*, DLT). La plus connue de ses formes est la **chaîne de blocs** (*blockchain*) : les opérations sont groupées en blocs, et chaque bloc contient l'empreinte du précédent. Modifier une vieille opération obligerait à refaire tous les blocs suivants. Bitcoin, lancé en janvier 2009, fut la première application à grande échelle.

La façon de se mettre d'accord s'appelle le **mécanisme de consensus**. Il y en a deux principaux.

- La **preuve de travail** (*proof of work*, PoW) : pour ajouter un bloc, il faut résoudre un calcul très coûteux. Tricher demanderait plus de la moitié de la puissance de calcul du réseau. C'est solide, mais très gourmand en électricité.
- La **preuve d'enjeu** (*proof of stake*, PoS) : pour valider un bloc, il faut mettre ses propres jetons en garantie. Le tricheur les perd. Cela consomme bien moins d'énergie.

Certains réseaux sont ouverts à tous (*permissionless*), d'autres réservés à des membres connus (*permissioned*), par exemple des banques.

On peut y enregistrer autre chose que de l'argent. Un **contrat intelligent** (*smart contract*) est un programme exécuté par le réseau : « si telle condition est remplie, transfère ceci ». Et la **tokenisation** consiste à représenter un bien réel, comme un immeuble, par des **jetons** qui s'échangent sur le registre. Pour la finance, l'espoir est de transférer des titres plus vite, avec moins d'intermédiaires.

### Les différentes sortes de jetons

Tous ne se ressemblent pas. Pour chacun, demandez-vous d'où pourrait venir sa valeur.

- Une **cryptomonnaie** comme le bitcoin : du nombre limité d'unités (21 millions au plus) et de la confiance de ses utilisateurs.
- Une plateforme comme Ethereum, avec son jeton l'ether : de l'usage que l'on en fait pour exécuter des programmes.
- Un **jeton stable** (*stablecoin*) : des réserves, par exemple en dollars, que son émetteur dit posséder. Il faut pouvoir le vérifier.
- Une **monnaie numérique de banque centrale** : de la banque centrale elle-même.
- Un **jeton de titre** (*security token*) : du bien qu'il représente.
- Un **jeton non fongible** (NFT), qui désigne un objet unique, comme une image : de ce que quelqu'un d'autre voudra bien payer.

### Peut-on leur donner une valeur ?

Essayons nos méthodes. Quels flux de trésorerie verse un bitcoin ? Aucun. Pas de bénéfice, pas de coupon, pas de loyer. La méthode des flux actualisés ne s'applique donc pas. Son prix dépend seulement de l'offre et de la demande. Cela ne prouve pas qu'il ne vaut rien ; cela signifie que personne ne peut **calculer** ce qu'il vaut.

Les autres différences avec un placement classique sont pratiques. Les règles changent d'un pays à l'autre. La volatilité est bien plus forte que celle des actions. Et l'on en devient propriétaire grâce à une clé secrète : si vous la perdez, aucun service client ne vous la rendra. On la garde dans un portefeuille connecté à Internet (*hot wallet*) ou hors ligne (*cold wallet*).

On peut aussi s'y exposer indirectement, par des fonds cotés, des contrats *future* ou des actions d'entreprises du secteur. Les échanges ont lieu sur des plateformes **centralisées**, qui ressemblent à des courtiers et peuvent faire faillite, ou **décentralisées**, qui fonctionnent avec des contrats intelligents. L'ensemble des services financiers bâtis ainsi, sans banque, s'appelle la **finance décentralisée** (*DeFi*). Un contrat intelligent étant un programme, il peut contenir des bogues, et des voleurs les cherchent activement.

Diversifient-ils un portefeuille ? Leur lien avec les actions était très faible au début. Il a nettement augmenté pendant les fortes baisses récentes. Il vaut donc mieux ne pas trop y compter.

### À l'examen

::: exam-question
**Question 1.** Un hedge fund achète les actions d'une société visée par une offre et vend celles de l'acheteur. Quelle est sa stratégie ?

**A.** L'arbitrage de fusion\
**B.** Le *global macro*\
**C.** L'arbitrage de convertibles
:::

::: exam-question
**Question 2.** Quel est le principal inconvénient d'un fonds de fonds ?

**A.** Un manque de diversification\
**B.** Deux niveaux de frais\
**C.** L'absence de contrôle préalable des gérants
:::

::: exam-question
**Question 3.** Quel mécanisme de consensus demande aux validateurs d'engager leurs propres jetons ?

**A.** La preuve de travail\
**B.** Le registre avec permission\
**C.** La preuve d'enjeu
:::

::: exam-question
**Question 4.** Pourquoi les modèles de flux actualisés s'appliquent-ils mal à une cryptomonnaie ?

**A.** Elle ne produit aucun flux de trésorerie.\
**B.** Son prix est fixé par une banque centrale.\
**C.** Son offre est toujours illimitée.
:::

::: exam-answer
**Question 1, réponse A** *(L6)*. Il gagne la petite différence entre le cours et le prix de l'offre, si l'opération se conclut.

**B** : Il parie sur les taux, les monnaies et les économies.\
**C** : Il joue une obligation convertible contre l'action du même émetteur.
:::

::: exam-answer
**Question 2, réponse B** *(L6)*. On paie les gérants choisis et celui qui les choisit.

**A** : C'est au contraire son point fort.\
**C** : La sélection des gérants est le service qu'il vend.
:::

::: exam-answer
**Question 3, réponse C** *(L7)*. Un validateur malhonnête perd sa mise.

**A** : Elle demande une dépense de calcul.\
**B** : C'est un mode d'accès, pas un mécanisme de consensus.
:::

::: exam-answer
**Question 4, réponse A** *(L7)*. Son prix repose sur l'offre et la demande.

**B** : C'est la situation d'une monnaie numérique publique.\
**C** : Celle de Bitcoin est au contraire plafonnée.
:::

::: summary
- *Hedge fund* : vente à découvert, levier, dérivés ; rendement absolu. Familles : actions, événements, valeur relative, opportunistes.
- Arbitrage de fusion : acheter la cible, vendre l'acheteur si le paiement est en actions.
- Compte séparé : transparent et sur mesure. Fonds de fonds : deux niveaux de frais.
- Rendement = marché + facteurs + alpha. Seul l'alpha justifie des frais élevés.
- Registre distribué + consensus. **Preuve de travail** : calcul. **Preuve d'enjeu** : jetons en garantie.
- Actifs numériques : pas de flux, donc pas de valeur calculable par actualisation ; forte volatilité.
:::
