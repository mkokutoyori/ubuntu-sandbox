# Partie 3 : Bâtir l'autorité {.part}

::: part-intro
Fini de regarder. Un ordinateur sans réseau, un serveur neuf, une phrase secrète coupée en deux : dans sept chapitres, la Fruitière aura sa propre autorité de certification, avec ses règles, son registre, sa vitrine, et des machines qui lui font confiance.
:::

## Dessiner avant de construire

— On commence quand ? demande Inès, déjà devant le clavier.

Demain. Aujourd'hui, on dessine. Une PKI est l'une des rares choses en informatique que l'on ne peut presque pas corriger après coup : ce que vous choisissez cet après-midi sera imprimé dans des centaines de certificats, et installé sur toutes les machines. Un certificat racine se garde vingt ans. Vous n'avez pas gardé un téléphone aussi longtemps.

### Pourquoi deux autorités, et pas une

Imaginez une seule autorité, sur un serveur. Pour signer tous les jours, il doit être allumé, connecté, et accessible à celles et ceux qui demandent. Il est donc attaquable. S'il tombe, **tout** tombe : il faut fabriquer une nouvelle racine et la réinstaller à la main sur chaque machine de chaque client.

La solution est celle de la Fruitière et de l'interprofession :

- une **autorité racine**, qui ne signe presque jamais, éteinte, dans un coffre ;
- une **autorité émettrice** (on dit aussi *intermédiaire*, ou *subordonnée*), qui travaille tous les jours, et que la racine a autorisée.

<figure><img src="figures/hierarchie.svg" alt="La racine R1, hors ligne, signe l'émettrice E1, en ligne, qui signe la boutique, l'espace des artisans et les personnes"/><figcaption>Deux étages : la racine au coffre, l'émettrice au travail</figcaption></figure>

Si l'émettrice est piratée, c'est une très mauvaise journée. Mais on rallume la racine, on révoque l'émettrice, on en signe une autre, et **aucun client n'a rien à changer** : ils font confiance à la racine, et elle n'a pas bougé.

::: question
Et pourquoi pas trois étages, ou quatre ?
:::

On en voit trois dans les très grandes organisations, avec un étage « politique » au milieu. Chaque étage ajoute un certificat à envoyer, une liste de révocation à publier, une date à surveiller. Pour une coopérative de dix-sept fermes, deux étages. Pour un groupe de cinquante mille personnes, deux étages aussi, avec **plusieurs émettrices côte à côte** : une pour les serveurs, une pour les personnes.

### Les six décisions

Blanche a ressorti le feutre. Voici ce qu'il faut décider avant de toucher au clavier, et ce que Combelune a choisi.

**1. Les noms.** `Combelune Racine R1` et `Combelune Emettrice E1`. Le numéro n'est pas décoratif : un jour il y aura une R2, et ce jour-là vous serez heureux de pouvoir les distinguer. Pas d'accents : ils sont permis, mais il se trouvera toujours un vieil équipement pour les afficher en chinois.

**2. Les algorithmes.** Clés à courbe elliptique : P-384 pour les autorités, qui vivent longtemps ; P-256 pour les serveurs et les personnes, qui vivent trois mois. Si vous devez faire confiance à de très vieux équipements, vous prendrez RSA, 4 096 bits pour les autorités. Combelune n'a pas ce malheur.

**3. Les durées.** Une règle simple : **un certificat ne doit jamais survivre à celui qui l'a signé**. On part donc du bas :

| | Durée | Renouvelé |
| --- | --- | --- |
| serveurs et personnes | 90 jours | tous les 60 jours |
| émettrice E1 | 5 ans | tous les 4 ans, au plus tard |
| racine R1 | 20 ans | vers 15 ans, avec une R2 en parallèle |

Quatre-vingt-dix jours, cela paraît court ? C'est exprès. Un certificat court oblige à **automatiser**, et limite les dégâts d'une clé volée. Les autorités publiques n'ont d'ailleurs plus le choix : depuis le 15 mars 2026, leurs certificats de serveurs ne peuvent pas dépasser 200 jours, ce sera 100 en mars 2027 et 47 en mars 2029.

**4. Les adresses imprimées dans les certificats.** `http://pki.combelune.example/` pour les certificats et les listes de révocation, `http://ocsp.combelune.example/` pour les questions en direct. Des noms, jamais des adresses IP, et jamais le nom d'un serveur précis : les serveurs changent, les certificats émis ne changent plus.

::: question
`http` sans `s` ? Dans un livre sur la sécurité ?
:::

Oui, et volontairement. Pour vérifier un certificat HTTPS, il faudrait télécharger la liste de révocation ; si elle était elle-même en HTTPS, il faudrait vérifier *son* certificat, donc télécharger sa liste… le serpent se mord la queue. Et ce n'est pas grave : tout ce qui est publié là est **déjà signé**. Le faussaire peut le lire, pas le modifier.

**5. Qui a le droit de quoi.** La racine est protégée par une phrase secrète coupée en deux. Blanche en connaît la première moitié, Anselme la seconde. Il faut les deux personnes dans la même pièce pour signer quoi que ce soit. On appelle cela le **contrôle à deux personnes**, et c'est aussi vieux que les coffres de banque.

— J'ai toujours dit qu'il fallait deux clés à la cave, dit Anselme, qui commence à trouver ces informaticiens fréquentables.

**6. Ce que l'on signe, et pour qui.** Seulement des noms en `combelune.example`, seulement pour l'organisation `Fruitiere de Combelune`, seulement deux profils : `serveur` et `personne`. Tout le reste est refusé. Une autorité qui dit oui à tout ne vaut rien.

### La feuille

Tout cela tient sur une page, que l'on imprime et que l'on range dans le coffre avec la machine. Ce n'est pas encore un document officiel (il aura un nom pompeux au chapitre 41), mais c'est déjà beaucoup mieux que ce que font la plupart des entreprises.

::: remember
Les trois erreurs de dessin que l'on paie pendant des années : une racine **en ligne**, des certificats **plus longs** que leur émetteur, et une adresse de publication qui porte le nom d'un **serveur**.
:::

::: summary
- Deux étages : une **racine** hors ligne qui signe les autorités, une **émettrice** en ligne qui signe le reste. Perdre l'émettrice est une mauvaise journée, perdre la racine est une mauvaise année.
- On choisit les durées en partant du bas, et aucun certificat ne survit à son émetteur.
- Les adresses imprimées dans les certificats sont des noms stables, en HTTP simple.
- Décidez avant : noms, algorithmes, durées, adresses, personnes, périmètre. Et écrivez-le.
:::
