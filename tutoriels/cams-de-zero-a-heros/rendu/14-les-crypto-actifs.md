## Les crypto-actifs

« Le bitcoin, c'est anonyme », affirme Lucas.

« Montre-moi un registre bancaire public, consultable par tout le monde, gratuit, et que personne ne peut effacer », répond Samir.

Lucas réfléchit. « … La blockchain ? »

### Pseudonyme, pas anonyme

Une **chaîne de blocs** (*blockchain*) est un registre partagé. Chaque transaction y figure pour toujours : telle **adresse** a envoyé tant à telle autre. L'adresse est un **pseudonyme**. Le jour où quelqu'un relie l'adresse à une personne, **tout** son passé s'éclaire d'un coup.

Où se fait ce lien ? Le plus souvent, à l'endroit où les crypto-actifs s'échangent contre des euros.

### Les acteurs

Sur la blockchain elle-même, il n'y a ni guichet ni directeur : un programme, des milliers d'ordinateurs, et c'est tout. À qui une loi pourrait-elle bien s'adresser ? Aux entreprises qui se tiennent **à l'entrée et à la sortie** : celles qui vendent des bitcoins contre des euros, celles qui les gardent pour vous. Il a donc fallu leur donner un nom.

Le GAFI parle d'**actifs virtuels** (*virtual assets*, VA) et de **prestataires de services sur actifs virtuels** (**PSAV**, *virtual asset service providers*, VASP). L'Union européenne dit CASP. Est un PSAV celui qui, **à titre professionnel et pour autrui** :

- échange des actifs virtuels contre de la monnaie officielle, ou entre eux ;
- les transfère ;
- les conserve ou en garde les clés ;
- participe à l'émission et à la vente d'un actif.

Une dernière notion. Posséder des crypto-actifs, c'est posséder un code secret, la **clé privée**, qui permet de les dépenser. On range ces clés dans un **portefeuille**. Toute la question est de savoir qui le garde :

| Portefeuille | Qui a les clés ? |
|---|---|
| **hébergé** (*hosted*, *custodial*) | la plateforme |
| **non hébergé** (*unhosted*, *self-hosted*) | l'utilisateur, seul |

Avec un portefeuille non hébergé, aucun intermédiaire n'est là pour poser des questions.

### La recommandation 15

Depuis 2019, elle demande aux pays d'évaluer les risques, d'obliger les PSAV à **s'enregistrer ou obtenir une licence**, de les surveiller, et de leur appliquer l'ensemble des mesures préventives. En particulier :

- la vigilance pour les opérations occasionnelles à partir de **1 000** dollars ou euros ;
- la **règle de voyage** : l'information sur l'émetteur et le bénéficiaire accompagne le transfert, entre PSAV.

::: info
La règle de voyage pose un problème amusant pour un informaticien : la blockchain n'a pas de champ « nom du client ». Les PSAV échangent donc l'information **à côté**, par un canal séparé et sécurisé. Et celui qui commence avant les autres n'a personne à qui parler : c'est le *sunrise issue*.
:::

En octobre 2026, le GAFI a lancé une nouvelle revue ciblée de l'application de ces règles. L'Union européenne applique le règlement 2023/1113 depuis fin 2024 : l'information doit accompagner **tout** transfert de crypto-actifs entre prestataires, sans montant minimum.

### Les techniques d'empilement

Le registre étant public, notre criminel a un souci inédit : on peut suivre chaque pièce à la trace, pour toujours. Il ne peut pas effacer la piste. Il peut seulement la rendre assez pénible pour décourager celui qui la suit, en mélangeant ses fonds à ceux des autres, ou en changeant de registre. Voici ses outils :

| Technique | Explication |
|---|---|
| **mélangeur** (*mixer*, *tumbler*) | met en commun les fonds de nombreux utilisateurs, et rend à chacun des pièces d'un autre |
| **saut de chaîne** (*chain hopping*) | passer du bitcoin à l'ether, puis à autre chose |
| **pont** (*bridge*) | passer d'une chaîne à une autre |
| **chaîne d'épluchage** (*peel chain*) | à chaque saut, on détache un petit morceau ; le reste continue |
| **cryptomonnaie confidentielle** (*privacy coin*) | masque les montants ou les adresses : Monero |
| **finance décentralisée** (**DeFi**) | des programmes échangent, prêtent et empruntent, sans guichet apparent |
| **distributeur de crypto** | des billets contre des bitcoins, au coin de la rue |

Les **jetons stables** (*stablecoins*), indexés sur une monnaie, évitent les variations de cours. Ils sont devenus l'outil favori de nombreux circuits illicites, mais avec une faiblesse pour le criminel : certains émetteurs peuvent **geler** des jetons à la demande des autorités.

Pour la **DeFi**, le GAFI regarde au-delà du mot : si quelqu'un exerce un **contrôle ou une influence suffisante** sur le dispositif, il peut être un PSAV. « C'est décentralisé » n'est pas un laissez-passer.

Les **jetons non fongibles** (NFT) se vendent parfois à soi-même, pour gonfler un prix ou justifier un gain : du *wash trading*.

::: warning
**Tornado Cash**, un mélangeur, a été sanctionné par les États-Unis en août 2022. Un tribunal a jugé ensuite que des programmes immuables n'étaient pas un « bien » que l'on puisse bloquer, et les sanctions ont été levées le **21 mars 2025**. Beaucoup de supports citent encore ce mélangeur comme « sous sanctions ». L'usage d'un mélangeur reste, lui, un signal d'alerte.
:::

### Signaux d'alerte

- fonds venant d'une adresse liée à un mélangeur, un marché clandestin en ligne (*darknet market*), un rançongiciel ;
- conversion immédiate, sans regarder le cours ni les frais ;
- plusieurs comptes, un seul appareil ;
- une personne âgée qui ouvre un compte sous la dictée de quelqu'un au téléphone ;
- transferts juste sous le seuil de la règle de voyage ;
- connexion depuis un pays sous sanctions, ou par un réseau anonymisant.

::: remember
La banque classique est concernée aussi. Un client qui envoie son salaire à une plateforme enregistrée, puis reçoit six fois plus d'une plateforme inconnue : même métier, mêmes questions. Et une **monnaie numérique de banque centrale** (CBDC) n'est pas un crypto-actif au sens du GAFI : c'est de la monnaie officielle.
:::

### À l'examen

::: exam-question
**Question 1.** Funds enter a wallet, and at each hop a small amount is sent to an exchange while the remainder moves on to a new address. What is this pattern called?

**A.** A peel chain\
**B.** A stablecoin redemption by the token issuer\
**C.** A mixer that pools funds\
**D.** A sunrise issue
:::

::: exam-question
**Question 2.** A platform claims it is not a VASP because it is "fully decentralized", yet its founders set the fees and can change the software. How would the FATF approach this?

**A.** Exclude the platform because it does not hold official currency.\
**B.** Look at who exercises control or sufficient influence.\
**C.** Accept the claim, since software cannot be an obliged entity.\
**D.** Treat every user of the platform as a separate VASP.
:::

::: exam-answer
**Question 1, answer A** *(A12)*. On épluche la somme, morceau par morceau.

**B** : L'émetteur rembourse un jeton contre de la monnaie, sans chaîne de sauts.\
**C** : Un mélangeur met en commun les fonds de nombreux utilisateurs.\
**D** : C'est le décalage entre pays dans l'application de la règle de voyage.
:::

::: exam-answer
**Question 2, answer B** *(A12)*. Le GAFI juge la réalité du contrôle, pas l'étiquette.

**A** : Les échanges entre actifs virtuels sont aussi couverts.\
**C** : Le logiciel, non ; ceux qui le contrôlent, peut-être.\
**D** : L'usager qui agit pour lui-même n'est pas un prestataire.
:::

::: summary
- **Pseudonyme**, pas anonyme : le registre est public et définitif.
- **Recommandation 15** : licence, surveillance, vigilance à partir de **1 000**, règle de voyage.
- Mélangeurs, *chain hopping*, ponts, *peel chains*, *privacy coins*.
- **DeFi** : on cherche qui contrôle. NFT : vente à soi-même.
- Portefeuille **non hébergé** : pas d'intermédiaire.
- Tornado Cash : sanctions levées en mars 2025.
:::
