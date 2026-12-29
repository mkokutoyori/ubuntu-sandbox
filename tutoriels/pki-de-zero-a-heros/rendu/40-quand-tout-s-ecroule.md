## Quand tout s'écroule

Pas une commande dans ce chapitre. Six histoires vraies. Lisez-les comme un pilote lit les rapports d'accidents : non pour frissonner, mais parce que chacune a écrit une ligne des règles que vous appliquez.

### DigiNotar, 2011 : l'autorité morte

DigiNotar est une autorité néerlandaise. Elle signe notamment pour l'État.

Au début de l'été 2011, un intrus entre dans son réseau. Le 10 juillet, il se fabrique un certificat pour `*.google.com`. Le 19 juillet, l'entreprise découvre l'intrusion, révoque ce qu'elle trouve, et **se tait**.

Fin août, un internaute iranien voit son navigateur Chrome refuser Gmail. Chrome connaissait par cœur les clés de Google, et celle-ci n'en était pas. On remonte le fil : environ trois cent mille personnes, en Iran surtout, avaient eu leur courrier intercepté.

L'enquête compte au moins 531 faux certificats. Et cette phrase terrible : comme les journaux ont été touchés, **personne ne peut garantir que la liste est complète**.

Les navigateurs retirent DigiNotar. L'État néerlandais prend le contrôle de l'entreprise le 3 septembre. Le 20, elle est en faillite. De l'intrusion à la disparition : un été.

::: remember
Ce que nous en faisons : une racine **hors ligne** (chapitre 12), un registre que l'on **compare** à ce qui circule (chapitre 35), et la règle absolue : on prévient. DigiNotar n'est pas morte de l'attaque. Elle est morte du silence.
:::

### Comodo, 2011 : le guichet

La même année, au mois de mars, l'autorité Comodo est attaquée sans que l'on touche à ses clés. Le voleur obtient le compte d'un **partenaire** chargé de vérifier les demandes. Muni de ce compte, il commande neuf certificats, pour sept domaines, dont Google, Yahoo et Skype.

L'autorité a bien signé. Les signatures sont parfaites. C'est le guichet qui a menti.

::: remember
Ce que nous en faisons : la **vérification** vaut la clé (chapitre 14). Le compte du robot, au chapitre 36, ne peut demander que deux noms, et la liste est chez nous.
:::

### Flame, 2012 : la vieille empreinte

Flame est un logiciel espion qui se faisait passer pour une mise à jour de Windows, signée par Microsoft. Ses auteurs n'ont volé aucune clé. Ils ont profité d'un vieux service de Microsoft qui signait encore avec **MD5**, une empreinte que l'on savait cassée depuis des années. Ils ont fabriqué deux certificats différents ayant la même empreinte, en ont fait signer un, et ont collé la signature sur l'autre.

Dès 2008, des chercheurs avaient montré publiquement qu'on pouvait ainsi se fabriquer une autorité. Pour SHA-1, la première collision a été publiée en février 2017.

::: remember
Ce que nous en faisons : SHA-256 ou mieux **partout**, y compris dans les recoins oubliés (chapitre 3). Et le hasard dans les numéros de série : si l'on ne peut pas prévoir ce que l'autorité va signer, l'attaque s'effondre.
:::

### Superfish, 2015 : la racine dans le carton

À partir de septembre 2014, des ordinateurs portables Lenovo sont vendus avec un logiciel publicitaire, Superfish. Pour glisser ses annonces dans les pages chiffrées, il installe **sa propre racine** dans le magasin de Windows, et intercepte tout.

Le pire est ailleurs : la clé privée de cette racine était la même sur tous les ordinateurs, et livrée avec. En février 2015, elle devient publique. N'importe qui, dans n'importe quel café, pouvait dès lors se faire passer pour n'importe quel site auprès de ces machines.

::: remember
Ce que nous en faisons : on **lit** son magasin d'ancres (chapitre 16). Et l'on ne met jamais la même clé privée dans deux machines.
:::

### Symantec, 2015 à 2018 : trop gros pour tomber ?

Symantec était l'une des plus grandes autorités du monde. En 2015, on découvre qu'elle a émis des certificats « de test » pour des domaines, dont Google, sans que leurs propriétaires le sachent. On en comptera 187. Google exige alors que tous ses nouveaux certificats passent par la transparence, à partir de juin 2016. La surveillance révèle d'autres négligences. Les navigateurs finissent par annoncer le retrait progressif de sa confiance, et Symantec vend cette activité.

::: remember
Ce que nous en faisons : jamais de certificat « pour essayer » avec un vrai nom sous une vraie autorité. Et la preuve que la transparence du chapitre 39 a des dents.
:::

### Let's Encrypt, 2020 : bien réagir

Le 29 février 2020, Let's Encrypt trouve un défaut dans son propre logiciel : dans certains cas, l'enregistrement CAA n'était pas relu à temps. Aucune attaque, aucun faux connu. Mais la règle est la règle : plus de **trois millions** de certificats doivent être révoqués.

L'autorité l'annonce le 3 mars pour le 4, explique tout, publie les listes, prévient les clients. En un jour, plus de la moitié des certificats sont remplacés. Pour les autres, elle prend une décision difficile et la dit tout haut : elle ne casse pas un million de sites, et les laissera expirer, puisque ses certificats ne vivent que quatre-vingt-dix jours.

::: remember
Ce que nous en faisons : la même faute, chez DigiNotar, aurait été cachée. Une autorité ne se juge pas à l'absence d'erreurs. Elle se juge à la vitesse et à la franchise de sa réponse.
:::

### Ce qu'elles ont en commun

| Histoire | Ce qui a cédé | Les mathématiques étaient-elles en cause ? |
|---|---|---|
| DigiNotar | le réseau, puis l'honnêteté | non |
| Comodo | un compte de partenaire | non |
| Flame | un algorithme laissé en service trop longtemps | **oui** |
| Superfish | un magasin d'ancres | non |
| Symantec | la discipline | non |
| Let's Encrypt | un logiciel | non |

Une fois sur six. Et même cette fois-là, tout le monde savait depuis longtemps.

::: question
À vous de jouer. Reprenez les six lignes, et demandez pour chacune : « et chez nous, à la Fruitière, qu'est-ce qui l'aurait empêché ? » Où la réponse vous gêne-t-elle ?
:::

Chez moi, c'est à la première ligne. La clé de E1 est sur un serveur allumé, avec sa phrase à côté. Si quelqu'un la prenait, le verrait-on ? Gardez la question en tête. Elle a rendez-vous avec vous au chapitre 43.

::: summary
- Presque jamais les mathématiques : un guichet, un magasin, un recoin oublié, un silence.
- Révoquer suppose de **savoir ce que l'on a signé**. Sans registre fiable, on ne révoque pas, on meurt.
- La vitesse et la franchise décident de la survie.
- Une seule autorité défaillante met en danger tout le monde : d'où les règles, les audits et la transparence.
:::
