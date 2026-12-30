## Les fonds secrets et les jetons

Deux mondes qui font rêver et peur. Le premier, les **hedge funds**, est né pour réduire le risque. Le second, les **actifs numériques**, est né d'un problème d'informatique. Pour une fois, vous partez avec de l'avance.

### Un hedge fund, c'est quoi ?

Moins une classe d'actifs qu'une **liberté** : vendre à découvert, emprunter, utiliser des dérivés, tout concentrer. Réservé à des investisseurs avertis. Frais « 2 et 20 », ou un peu moins. Il vise souvent un rendement **absolu** : gagner quel que soit le marché.

| Famille | Exemples | Le pari |
|---------|----------|---------|
| **Actions** (*equity hedge*) | *long/short*, *market neutral*, *short bias* | acheter les bonnes, vendre les mauvaises |
| **Événements** (*event-driven*) | arbitrage de fusion, entreprises en détresse, activisme | l'opération se fera-t-elle ? |
| **Valeur relative** (*relative value*) | arbitrage de convertibles, de taux | deux prix trop éloignés se rejoindront |
| **Opportunistes** | *global macro*, *managed futures* (CTA) | taux, monnaies, tendances |
| **Multi-stratégies** | un peu de tout, vite réalloué | |

**Arbitrage de fusion** : A achète B à 50 ; B cote 47. On achète B, on vend A si l'on est payé en actions. On gagne 3 si l'affaire se conclut, on perd beaucoup sinon. Vendre une assurance contre l'échec des fusions, en somme.

**Structures** : un fonds commun ; un fonds **maître-nourriciers** (*master-feeder*), qui regroupe des investisseurs de différents pays ; un **compte séparé** (*separately managed account*) : sur mesure, transparent, moins de frais, mais plus cher à opérer, et le gérant y met rarement son propre argent ; un **fonds de fonds** : diversifié… avec une **deuxième** couche de frais.

**Leur rendement** se décompose : **bêta de marché** (que l'on aurait pour presque rien), **bêta de stratégie** (petites entreprises, tendances…), et **alpha**, le talent. Payer 2 et 20 pour du bêta est une mauvaise affaire. Et quand tout tombe ensemble, leurs corrélations **montent**, justement ce jour-là.

### Le registre distribué

Un **registre distribué** (*distributed ledger technology*, DLT) : une base de données partagée entre des nœuds, avec un **consensus** pour savoir quelle version est la bonne. Vous connaissez déjà. La *blockchain* en est une forme : des blocs chaînés par leur empreinte cryptographique, donc **impossibles à modifier** sans tout refaire.

Vocabulaire vu par un financier :

- **preuve de travail** (*proof of work*, PoW) : on prouve que l'on a brûlé du calcul. Énergivore ; attaque possible avec 51 % de la puissance ;
- **preuve d'enjeu** (*proof of stake*, PoS) : on met en jeu ses jetons. Bien moins gourmand ;
- **sans permission** (*permissionless*) : tout le monde peut valider. **Avec permission** (*permissioned*) : des membres connus ;
- **contrat intelligent** (*smart contract*) : un programme exécuté par le registre ;
- **tokenisation** : représenter un immeuble ou une œuvre par des jetons.

Usages financiers : règlement plus rapide, suivi de propriété, conformité, paiements entre pays.

::: info
Le « problème d'informatique » du début : empêcher qu'un même fichier-argent soit dépensé deux fois, **sans** arbitre central. C'est le problème de la double dépense, et Bitcoin en est, depuis janvier 2009, la première solution à grande échelle.
:::

### Les actifs

| | Exemple | D'où viendrait la valeur ? |
|---|---------|----------------------------|
| **Cryptomonnaie** | Bitcoin | rareté programmée (21 millions d'unités au plus), réseau d'utilisateurs |
| ***Altcoin***, plateforme | Ether | usage des *smart contracts* |
| **Jeton stable** (*stablecoin*) | adossé au dollar | la **réserve**, si elle existe |
| **Monnaie numérique de banque centrale** (CBDC) | projets publics | la banque centrale |
| **Jeton unique** (NFT) | une image, un billet | ce qu'un autre paiera |
| **Jeton de titre** (*security token*) | une part d'immeuble | l'actif représenté |
| **Jeton de service, de gouvernance** | accès, vote | l'usage |

**Ce qui les distingue des actifs classiques** :

- **pas de flux** pour la plupart : ni bénéfice, ni coupon. Aucune formule de ce livre ne donne leur valeur. On ne **valorise** pas, on **estime** une demande ;
- enregistrement dans un registre distribué, pas chez un dépositaire ;
- réglementation différente d'un pays à l'autre, et changeante ;
- volatilité très supérieure à celle des actions.

**Comment s'y exposer ?** En direct (avec un portefeuille : *hot*, connecté, ou *cold*, hors ligne), par des fonds et produits cotés, des *futures*, des actions d'entreprises du secteur, des hedge funds spécialisés. Les plateformes **centralisées** ressemblent à des courtiers ; les **décentralisées** (DEX) fonctionnent par *smart contracts*. La **finance décentralisée** (*DeFi*) veut faire prêts et échanges sans banque.

**Risques** : prix, perte de clé (personne ne la réinitialisera !), piratage, faillite de la plateforme, manipulation, fraude, loi. Et un *smart contract* contient… des bogues, publics, avec une prime pour qui les trouve.

**Corrélation** : faible avec les actions au début, elle a fortement augmenté lors des chutes récentes. La promesse de diversification a tenu tant que l'on n'en avait pas besoin.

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
**Question 1, réponse A** *(L6)*. Il gagne si l'opération se conclut.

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
- Hedge fund : levier, vente à découvert, dérivés. Actions, événements, valeur relative, opportunistes.
- Arbitrage de fusion : acheter la cible, vendre l'acheteur.
- Fonds de fonds : deux couches de frais. Compte séparé : sur mesure, transparent.
- DLT : registre partagé + consensus. **PoW** : calcul. **PoS** : mise.
- Actifs numériques : pas de flux, donc pas de valeur intrinsèque calculable ; volatilité énorme.
:::
