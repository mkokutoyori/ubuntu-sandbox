## Se mettre d'accord en public

Nous avons un coffret inviolable et un sceau infalsifiable. Il ne nous manque qu'une chose, une toute petite chose : la clé. Yannick, à l'hôtel, et la passerelle de Brézac doivent posséder **la même**, et entre eux il n'y a qu'un fil, avec un espion dessus.

Envoyer la clé par ce fil ? L'espion la copie. La chiffrer avant de l'envoyer ? Avec quelle clé ? C'est le serpent qui se mord la queue.

Pendant deux mille ans, la réponse a été : un messager de confiance, à cheval. Et puis en 1976, deux chercheurs, Whitfield Diffie et Martin Hellman, ont publié une idée qui ressemble à une plaisanterie : deux personnes peuvent se fabriquer un secret commun **en se parlant à voix haute**, devant tout le monde, sans jamais s'être rencontrées.

Dans ce chapitre, nous allons le faire. Puis nous verrons par où l'espion revient. Et enfin, comment on lui ferme la porte pour de bon.

### Une histoire de peinture

Oublions les ordinateurs cinq minutes et prenons des pots de peinture. Une seule règle : mélanger deux couleurs est facile, les **séparer** est impossible.

<figure><img src="figures/diffie-hellman.svg" alt="Deux secrets, un échange public, et la même couleur à l'arrivée"/><figcaption>Deux secrets, un échange public, et la même couleur à l'arrivée</figcaption></figure>

1. Yannick et Brézac conviennent, en public, d'une couleur de départ : le **jaune**. L'espion le sait aussi.
2. Chacun choisit une couleur secrète qu'il ne dira **jamais** à personne : rouge pour Yannick, bleu pour Brézac.
3. Chacun mélange son secret au jaune. Yannick obtient de l'orange, Brézac du vert.
4. Ils s'échangent ces mélanges, en public. L'espion voit passer un pot orange et un pot vert.
5. Yannick ajoute son rouge au pot **vert**. Brézac ajoute son bleu au pot **orange**. Tous les deux ont maintenant jaune + rouge + bleu : **le même marron**.

L'espion a le jaune, l'orange et le vert. S'il mélange l'orange et le vert, il obtient deux fois trop de jaune : ce n'est pas la bonne teinte. Pour trouver le marron, il lui faudrait le rouge ou le bleu, et on ne sort pas une couleur d'un mélange.

Vous avez compris Diffie-Hellman. Le reste, ce sont des nombres à la place de la peinture.

### La même chose avec des nombres

Il nous faut une opération facile à faire et très difficile à défaire. Diffie et Hellman ont choisi la **puissance modulo un nombre premier** : on élève un nombre à une puissance, on divise, et on ne garde que le reste.

Prenons des valeurs minuscules, pour voir. En public, on convient de `5` et de `23`. Yannick choisit son secret, disons `6`, et calcule le reste de 5^6^ divisé par 23. Le terminal sait faire cela tout seul (`**` est la puissance, `%` le reste de la division) :

{{step:ch04-petit-yannick}}

À Brézac, sur `GW-BREZAC`, on choisit `15` :

{{step:ch04-petit-brezac}}

Yannick annonce `8`, Brézac annonce `19`. Tout le monde entend. Et maintenant, chacun reprend le nombre **de l'autre** et l'élève à **son propre** secret. Yannick :

{{step:ch04-petit-secret-yannick}}

Brézac :

{{step:ch04-petit-secret-brezac}}

`2`, et `2`. Le même nombre, qui n'a **jamais** circulé.

::: question
Je ne vois pas pourquoi ça tombe juste.
:::

Parce que l'ordre des puissances n'a pas d'importance. Yannick a calculé « 5 à la puissance 15, puis à la puissance 6 ». Brézac, « 5 à la puissance 6, puis à la puissance 15 ». Dans les deux cas, c'est 5 à la puissance 90, et le reste de la division est le même. Voilà toute la magie. Pas une ligne de plus.

#### Et l'espion, dans tout ça ?

`ECOUTE` a entendu 5, 23, 8 et 19. Il lui manque un secret. Il cherche : à quelle puissance faut-il élever 5 pour obtenir 8 ?

{{step:ch04-petit-espion}}

Trouvé. Il a suffi d'essayer les 22 possibilités.

C'est que nos nombres étaient ridicules. Dans la vraie vie, on ne prend pas 23, on prend un nombre premier de **617 chiffres**. Calculer la puissance reste une affaire de millisecondes ; la défaire, en l'état des connaissances, prendrait plus de temps que n'en a l'Univers. C'est cette dissymétrie qui nous protège : une rue à sens unique.

#### Les groupes

Les valeurs publiques, le `5` et le `23`, n'ont pas à être inventées à chaque fois. Des comités en ont choisi de bonnes et leur ont donné des numéros. On les appelle les **groupes Diffie-Hellman**, et vous les verrez dans **toutes** les configurations IPsec, sous le nom `group 14` ou `dhgrp 14` :

| Groupe | Ce que c'est | Mon avis |
|---|---|---|
| 1, 2, 5 | nombres premiers de 768, 1024 et 1536 bits | trop petits, à fuir |
| **14** | nombre premier de 2048 bits | le minimum aujourd'hui, compris partout |
| 15, 16 | 3072 et 4096 bits | solides, un peu lents |
| **19**, 20, 21 | courbes elliptiques de 256, 384 et 521 bits | excellents et rapides |
| **31** | Curve25519, une autre courbe | excellent, sur les équipements récents |

Les **courbes elliptiques** remplacent la puissance par une autre opération à sens unique, plus coriace. L'idée est exactement la même, avec des nombres bien plus courts : une courbe de 256 bits résiste mieux qu'un nombre premier de 2048 bits, et calcule plus vite.

### En vrai, avec OpenSSL

Assez joué. Fabriquons un vrai secret entre Yannick et Brézac, avec la courbe du groupe 19, que tout le monde appelle **P-256**. Et comme nous sommes sérieux, laissons `ECOUTE` enregistrer toute l'affaire :

{{step:ch04-ecoute}}

Pour s'échanger leurs moitiés, Yannick et Brézac vont utiliser le casier FTP. Oui, celui du premier chapitre. Celui dont le mot de passe est connu de l'espion. **C'est voulu** : le procédé est justement censé fonctionner en public.

Yannick commence. `genpkey` tire un secret au hasard (la peinture rouge), et `pkey -pubout` en déduit la partie que l'on peut montrer (le pot orange) :

{{step:ch04-cle-yannick}}

On appelle ces deux moitiés la **clé privée** (`yannick.key`, qui ne quittera jamais ce portable) et la **clé publique** (`yannick.pub`, qui peut être affichée sur la place du village). La ligne `CASIER=…` range simplement l'adresse du casier dans une variable, pour ne pas la retaper.

À Brézac, on fait de même : on fabrique une paire, on dépose sa clé publique, on ramasse celle de Yannick, et on mélange.

{{step:ch04-cle-brezac}}

La commande importante est `openssl pkeyutl -derive` : elle combine **ma** clé privée (`-inkey`) avec la clé publique **de l'autre** (`-peerkey`). C'est le « j'ajoute mon bleu à ton orange ». Le résultat est un secret de 32 octets, que `xxd -p` affiche d'un seul tenant.

Yannick fait la même chose de son côté :

{{step:ch04-secret-yannick}}

Comparez les deux longues lignes, caractère par caractère si vous êtes d'un naturel méfiant. **Elles sont identiques.** Deux machines, à deux bouts d'Internet, possèdent le même secret de 256 bits, et il n'a jamais traversé le réseau.

Il ne reste qu'à s'en servir comme clé AES. Yannick chiffre sa commande et la dépose, avec son IV :

{{step:ch04-envoi}}

Brézac la récupère et l'ouvre :

{{step:ch04-reception}}

Quarante tonnes. Et l'espion ? Il a tout enregistré :

{{step:ch04-espion-bredouille}}

(Si un petit débris est collé devant `-----BEGIN`, n'y prêtez pas attention : c'est la fin d'un en-tête réseau, que `strings` a prise pour du texte.)

Il a les deux clés publiques. Il a le message chiffré, l'IV, l'heure et l'adresse. Il a tout ce qui a circulé. Et il ne peut **rien** en faire : pour calculer le secret, il faut une clé privée, et aucune n'est passée sur le fil. Le nombre de fois où le mot « tonnes » apparaît dans sa capture est `0`.

::: remember
Diffie-Hellman ne transporte pas un secret, il le **fabrique** aux deux bouts en même temps. On ne peut pas voler en route ce qui n'a jamais pris la route.
:::

#### Une clé neuve à chaque fois

Une fois la conversation terminée, Yannick et Brézac peuvent **détruire** leurs clés privées, et le secret avec. Demain, ils recommenceront avec des clés neuves. On appelle cela la **confidentialité persistante** (*Perfect Forward Secrecy*, ou PFS), et l'intérêt est immense. Imaginez un espion patient, qui enregistre tout pendant cinq ans en attendant son heure. Le jour où il vole l'ordinateur, il n'y trouve plus aucune clé du passé. Ses cinq ans d'enregistrements restent du bruit.

Vous retrouverez ces trois lettres, `pfs`, dans la configuration de chaque tunnel.

### L'espion se lève

Tout cela suppose que l'espion se contente d'écouter. Mais nous l'avons vu au premier chapitre : quand on lui laisse un mot de passe, il écrit aussi.

Mardi. Yannick prépare une clé neuve, comme un bon élève, et la dépose :

{{step:ch04-mitm-yannick}}

Sur `ECOUTE`, l'espion n'a pas chômé. Il fabrique **sa propre** paire, met de côté la vraie clé publique de Yannick, et dépose la sienne à la place, sous le même nom :

{{step:ch04-mitm-espion-1}}

Brézac arrive, dépose sa clé, ramasse « celle de Yannick », et calcule son secret. Tout se passe à merveille :

{{step:ch04-mitm-brezac}}

L'espion recommence dans l'autre sens. Puis il calcule tranquillement **deux** secrets, un pour chaque victime :

{{step:ch04-mitm-espion-2}}

Yannick, enfin, ramasse « la clé de Brézac », calcule, chiffre et envoie :

{{step:ch04-mitm-envoi}}

Regardez les secrets. Celui de Yannick est le **premier** de la liste de l'espion. Celui de Brézac est le **second**. Yannick et Brézac ne partagent rien du tout : chacun partage un secret avec l'espion, assis au milieu.

La suite est écrite d'avance. L'espion ouvre le message avec le premier secret, le lit, l'arrange un peu, le referme avec le second :

{{step:ch04-mitm-lecture}}

Et à Brézac :

{{step:ch04-mitm-reception}}

Quatre cents tonnes. Malgré AES-256, malgré Diffie-Hellman, malgré des clés neuves de la meilleure qualité.

<figure><img src="figures/homme-du-milieu.svg" alt="Deux conversations parfaitement chiffrées, avec la mauvaise personne"/><figcaption>Deux conversations parfaitement chiffrées, avec la mauvaise personne</figcaption></figure>

C'est l'**attaque de l'homme du milieu** (*man in the middle*). Elle n'a rien cassé. Elle a profité d'une question que personne n'a posée : « Cette clé publique, elle est à **qui** ? »

::: remember
Diffie-Hellman garantit que vous partagez un secret avec **quelqu'un**. Il ne dit pas avec **qui**. Un tunnel sans authentification, c'est un couloir blindé qui mène chez un inconnu.
:::

### Prouver qui l'on est

Il y a deux grandes façons de répondre. Vous retrouverez les deux dans IPsec.

#### Première façon : la clé pré-partagée

Un jour, avant de partir en tournée, Yannick est passé à Brézac. Autour d'un café, ils ont convenu d'une phrase, sans l'écrire nulle part : `Epeautre-Bise-Meule-1902`. C'est une **clé pré-partagée** (*pre-shared key*, ou **PSK**).

::: question
Mais alors, on a déjà une clé commune ! À quoi bon tout ce cirque avec Diffie-Hellman ?
:::

Bonne question. On pourrait chiffrer directement avec cette phrase… et le jour où quelqu'un la découvre, il déchiffre **tout** ce qui a été échangé depuis des années. Elle ne sert donc pas à chiffrer. Elle sert à une seule chose : **sceller** l'échange Diffie-Hellman. Les clés de chiffrement restent neuves à chaque conversation. La phrase, elle, se contente de prouver qui parle.

Et pour sceller, nous avons l'outil : HMAC. Yannick scelle la clé publique qu'il a **envoyée** :

{{step:ch04-psk-yannick}}

Brézac scelle la clé publique qu'il a **reçue** :

{{step:ch04-psk-brezac}}

Les deux sceaux devraient être identiques. Ils ne le sont pas : la clé reçue n'est pas la clé envoyée. Démasqué ! L'espion peut échanger autant de clés qu'il veut, il ne sait pas fabriquer le sceau qui va avec, puisqu'il ignore la phrase.

#### Le talon d'Achille de la phrase

La méthode ne vaut que ce que vaut la phrase. Supposons que Yannick, pressé, ait choisi plutôt « quelque chose de facile à retenir », et qu'il dépose son sceau dans le casier :

{{step:ch04-psk-faible}}

L'espion a la clé publique (publique, donc) et le sceau. Il n'a pas besoin de parler à qui que ce soit. Il prend une liste de mots plausibles, calcule le sceau de chacun, et compare :

{{step:ch04-psk-dictionnaire}}

::: error
`la cle est : treval`. Le nom de l'entreprise. Neuf essais, une fraction de seconde. Une vraie liste compte des milliards de mots, et une carte graphique les avale en quelques secondes. C'est une **attaque par dictionnaire hors ligne** : elle se fait dans le salon de l'espion, sans un seul paquet vers vous, et vous n'en saurez jamais rien.
:::

Cette petite scène n'a rien de théorique. Une ancienne variante d'IKEv1, le mode **agressif**, envoie précisément un tel sceau à n'importe qui le demande. Nous la croiserons dans la partie 2, avec des pincettes.

::: warning
Une clé pré-partagée se tire au hasard, comme une clé : `openssl rand -base64 24` en fabrique une excellente. Personne n'aura à la retenir, elle se copie une fois dans chaque équipement. Une par couple de sites, jamais la même partout : si Kermaric la perd, Brézac n'a pas à en souffrir. Et elle ne se transmet **pas** par le casier FTP.
:::

Dans ce livre, j'utiliserai des phrases lisibles, pour que vous puissiez suivre. C'est un privilège de laboratoire.

#### Seconde façon : la signature

La phrase partagée a un autre défaut : il en faut une par couple. Quatre moulins, six couples, six phrases. Vingt sites, cent quatre-vingt-dix. Et si dix commerciaux partagent la même, l'un peut se faire passer pour l'autre.

Il existe une solution plus élégante. Une paire de clés peut servir à autre chose qu'à fabriquer un secret : elle peut servir à **signer**. La clé privée signe, la clé publique vérifie. C'est comme une signature manuscrite que tout le monde saurait reconnaître et que personne ne saurait imiter.

Donnons à la passerelle de Brézac une paire **d'identité**. Celle-ci n'est pas jetable : c'est sa carte d'identité, elle la gardera des années.

{{step:ch04-identite}}

La clé publique d'identité n'est pas secrète, mais il faut être sûr de la recevoir de la bonne personne. Brézac la dicte donc à Yannick par téléphone, et Yannick, qui reconnaît la voix, la recopie (copiez la vôtre, pas la mienne !) :

{{step:ch04-identite-remise}}

Maintenant, Brézac **signe** la clé Diffie-Hellman du jour avec son identité, et dépose la signature à côté :

{{step:ch04-signer}}

`openssl dgst -sha256 -sign` calcule l'empreinte du fichier et la signe avec la clé privée. Yannick possède toujours la clé que l'espion a glissée dans le casier. Il la confronte à la signature :

{{step:ch04-verifier}}

`Verification failure` : ce fichier n'est pas celui que Brézac a signé. Et sur `GW-BREZAC`, avec la vraie clé ?

{{step:ch04-verifier-vraie}}

L'espion peut échanger les clés, il peut même échanger les signatures. Il ne peut pas en produire une qui porte l'identité de Brézac.

::: info
Remarquez la répartition des rôles, elle est la même dans tous les protocoles modernes. Les clés Diffie-Hellman sont **éphémères** : elles fabriquent le secret, puis disparaissent. Les clés d'identité sont **durables** : elles ne chiffrent rien, elles signent. Si l'on vole un jour l'identité de Brézac, le voleur pourra se faire passer pour Brézac *à partir de ce jour*. Il ne pourra pas ouvrir les conversations d'hier.
:::

#### Et les certificats ?

Il reste une ombre. Yannick a reçu l'identité de Brézac par téléphone. Avec vingt sites et cinquante portables, on ne va pas dicter des clés toute la journée. Il faudrait que quelqu'un en qui tout le monde a confiance dise : « Cette clé appartient bien à Brézac, je m'en porte garant », et le dise… par écrit, signé.

C'est exactement ce qu'est un **certificat** : une clé publique, un nom, une date de validité, et la **signature d'une autorité**. Une carte d'identité, avec la préfecture dans le rôle de l'autorité. Chacun n'a plus besoin de connaître qu'une seule clé : celle de l'autorité.

| Méthode | Avantage | Inconvénient | Pour qui ? |
|---|---|---|---|
| Clé pré-partagée | simple, comprise partout | une par couple, à garder secrète, à changer | deux ou trois sites |
| Clés d'identité | rien de secret à échanger | il faut connaître la clé de chacun | quelques machines sous Linux |
| Certificats | on n'échange que la clé de l'autorité | il faut tenir une autorité | beaucoup de sites, les nomades |

Nous monterons l'autorité de certification des Moulins dans la partie 3, quand Solène et Yannick auront besoin de se connecter depuis l'hôtel. D'ici là, nous vivrons avec des clés pré-partagées.

::: question
Et les ordinateurs quantiques, dont tout le monde parle ?
:::

Un ordinateur quantique assez puissant saurait remonter la rue à sens unique : Diffie-Hellman et les courbes elliptiques tomberaient. Il n'existe pas aujourd'hui, et AES-256, lui, résisterait. Mais l'espion patient enregistre peut-être déjà, en se disant qu'il ouvrira plus tard. Les normes y répondent : la RFC 8784 permet d'ajouter un secret pré-partagé au mélange, et la RFC 9370 de combiner plusieurs échanges de clés, dont des nouveaux, conçus pour résister. Retenez les mots « échange hybride » : vous les verrez arriver dans vos équipements.

### Exercice

À vous de jouer les deux rôles. Mercredi, Yannick et Brézac veulent se fabriquer un secret neuf, mais cette fois **sans se faire avoir** :

- Brézac prouvera son identité par une **signature** (Yannick a déjà `identite-brezac.pub`) ;
- Yannick prouvera la sienne par la **clé pré-partagée** `Epeautre-Bise-Meule-1902`.

Écrivez les commandes, dans l'ordre, sur les deux machines. Une contrainte : personne ne doit utiliser une clé reçue avant de l'avoir **vérifiée**.

Un indice pour la fin : `cmp` compare deux fichiers, `-` désigne ce qui arrive par le tube, et `&&` n'exécute la suite que si tout va bien.

#### Correction

Brézac ouvre le bal : une paire neuve, une signature, et les deux fichiers dans le casier.

{{step:ch04-ex-brezac}}

Yannick ramasse, **vérifie**, et seulement ensuite calcule. Puis il envoie sa propre clé, avec son sceau :

{{step:ch04-ex-yannick}}

`Verified OK` : c'est bien la clé de Brézac. À Brézac, on refait le sceau de la clé reçue, et on le compare à celui de Yannick :

{{step:ch04-ex-brezac-verif}}

`c'est bien Yannick`, et le même secret des deux côtés. L'espion a pourtant toujours le mot de passe du casier. Il peut tout lire, tout remplacer : au premier changement, une vérification échoue, et l'on s'arrête.

Prenez un instant pour regarder ce que vous venez d'écrire. Deux machines échangent des clés Diffie-Hellman, prouvent qui elles sont, l'une par signature, l'autre par clé pré-partagée, et repartent avec un secret commun. Ce n'est pas une *image* de ce que fait IPsec. **C'est ce que fait IPsec.** Le protocole qui s'en charge s'appelle IKE. Il a simplement l'élégance de le faire tout seul, en quatre messages.

::: summary
- **Diffie-Hellman** permet à deux machines de fabriquer le même secret **en public**. Le secret ne circule jamais.
- Les **groupes** portent des numéros : **14** au minimum, **19**, 20 ou **31** de préférence, et jamais 1, 2 ou 5.
- Des clés Diffie-Hellman **neuves à chaque fois** donnent la **confidentialité persistante** (PFS) : voler une clé aujourd'hui n'ouvre pas les messages d'hier.
- Seul, Diffie-Hellman ne dit pas **avec qui** l'on parle : c'est la porte de l'**homme du milieu**.
- Une **clé pré-partagée** (PSK) scelle l'échange. Faible, elle se trouve par **dictionnaire**, hors ligne et en silence : on la tire au hasard, une par couple de sites.
- Une **signature** se fait avec la clé privée et se vérifie avec la clé publique ; un **certificat** est une clé publique dont une autorité garantit le propriétaire.
- Clés éphémères pour le **secret**, clés durables pour l'**identité**.
:::
