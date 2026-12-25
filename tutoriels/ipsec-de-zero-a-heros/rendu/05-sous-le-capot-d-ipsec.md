## Sous le capot d'IPsec

Vous avez toutes les pièces sur l'établi : un chiffrement, un sceau, un échange de clés, une preuve d'identité. IPsec, c'est la machine que l'on obtient en les assemblant, et que l'on visse directement dans la couche IP.

Ce chapitre est celui des noms. IPsec en est rempli : AH, ESP, SA, SPI, SPD, SAD, IKE… On dirait le menu d'une cantine de ministère. Rassurez-vous, chacun désigne quelque chose de très concret, et nous allons les rencontrer un par un. Vous allez même fabriquer un paquet ESP **à la main**, octet par octet. Après cela, aucune sortie de `show` ou de `display` ne vous fera plus peur, et c'est bien le but : ces mots-là sont ceux que vos équipements écrivent quand quelque chose ne va pas.

### Une famille, pas un protocole

IPsec n'est pas *un* protocole, c'est une famille, décrite par une collection de normes. La **RFC 4301** en dessine l'architecture, et trois membres se partagent le travail :

| Le nom | Son rôle | Sa norme |
|---|---|---|
| **ESP** (*Encapsulating Security Payload*) | l'enveloppe opaque et scellée : chiffrement et intégrité | RFC 4303 |
| **AH** (*Authentication Header*) | un sceau sans enveloppe : intégrité seule | RFC 4302 |
| **IKE** (*Internet Key Exchange*) | le négociateur : identités, algorithmes, clés | RFC 7296 pour la version 2 |

ESP et AH transportent la marchandise. IKE, lui, ne transporte rien : il arrive avant, discute, distribue les clés, et se retire dans son bureau.

ESP et AH vivent au même étage que TCP et UDP. Un paquet IP porte dans son en-tête un numéro qui annonce ce qu'il contient, et ces numéros sont consignés dans un fichier de toute machine Linux :

```console
root@srv-labo:~/chimie# grep -E '^(icmp|tcp|udp|esp|ah)\s' /etc/protocols
icmp	1	ICMP		# internet control message protocol
tcp	6	TCP		# transmission control protocol
udp	17	UDP		# user datagram protocol
esp	50	IPSEC-ESP	# Encap Security Payload [RFC2406]
ah	51	IPSEC-AH	# Authentication Header [RFC2402]
```

`1` pour ICMP (nos `ping`), `6` pour TCP, `17` pour UDP. Et **50 pour ESP, 51 pour AH**.

::: warning
50 et 51 sont des numéros de **protocole**, pas des ports ! C'est l'erreur la plus répandue au moment d'ouvrir un pare-feu : on ouvre « le port 50 », et rien ne passe. ESP n'a **pas** de ports du tout. Ce détail, qui a l'air d'une coquetterie, est la cause de la moitié des misères d'IPsec, et nous y revenons plus bas.
:::

IKE, en revanche, est un programme ordinaire, qui parle sur UDP, et qui a donc des ports :

```console
root@srv-labo:~/chimie# grep -E '^(isakmp|ipsec-nat-t)' /etc/services
isakmp		500/udp				# IPSEC key management
ipsec-nat-t	4500/udp			# IPsec NAT-Traversal [RFC3947]
```

**500** en temps normal, **4500** quand il y a un NAT sur le trajet. `isakmp` est le nom de naissance d'IKE. Vous le rencontrerez partout chez Cisco, où l'on tape encore `crypto isakmp`. Les noms, en réseau, vivent plus longtemps que les gens.

### ESP ou AH ?

**ESP** chiffre le contenu et le scelle. Personne ne peut le lire, personne ne peut le modifier.

**AH** ne chiffre rien : tout reste lisible. Mais il scelle davantage de choses, y compris l'en-tête IP, avec les adresses de l'expéditeur et du destinataire.

<figure><img src="figures/modes-ah.svg" alt="AH scelle tout, y compris les adresses, et ne chiffre rien"/><figcaption>AH scelle tout, y compris les adresses, et ne chiffre rien</figcaption></figure>

::: question
Alors AH est meilleur pour l'intégrité ? On devrait utiliser les deux !
:::

Sur le papier, on peut. En pratique, AH a deux défauts rédhibitoires. Il ne cache rien, et surtout, il ne survit pas à un NAT : une box qui remplace l'adresse de l'expéditeur, comme celle de l'hôtel, **brise le sceau**, puisque l'adresse est scellée. Le paquet arrive, la vérification échoue, poubelle. Et ESP sait déjà sceller.

La RFC 4301 a d'ailleurs tranché : tout équipement IPsec **doit** connaître ESP, il **peut** connaître AH. Beaucoup s'en dispensent.

::: remember
Dans la vraie vie, on utilise **ESP**. Vous rencontrerez AH dans les examens, dans les vieux livres, et dans la configuration d'un prédécesseur qui voulait bien faire.
:::

### Transport ou tunnel ?

Reste à savoir **ce que** l'on met dans l'enveloppe. Il y a deux façons de faire, que l'on appelle des **modes**.

<figure><img src="figures/modes-esp.svg" alt="En mode transport, l'en-tête IP d'origine reste dehors ; en mode tunnel, il est dedans"/><figcaption>En mode transport, l'en-tête IP d'origine reste dehors ; en mode tunnel, il est dedans</figcaption></figure>

En **mode transport**, on garde le paquet tel quel, et l'on ne chiffre que son contenu. L'en-tête IP d'origine reste visible, avec ses adresses. Cela convient à deux machines qui se parlent **directement**, chacune faisant son propre IPsec.

En **mode tunnel**, on prend le paquet **tout entier**, en-tête compris, on le met dans l'enveloppe, et l'on écrit dessus un **nouvel** en-tête IP. L'enveloppe va de passerelle à passerelle ; les vraies adresses sont à l'intérieur, chiffrées.

Souvenez-vous de notre problème du chapitre 2 : un paquet pour `10.40.0.10`, que l'opérateur refusait de livrer. Avec le mode tunnel, il n'y a plus de problème. L'opérateur ne voit qu'une enveloppe allant de `203.0.113.14` à `203.0.113.18`, deux adresses qu'il connaît bien. Et `ECOUTE`, au passage, n'apprend même plus **quelle machine** parle à quelle machine.

| | Transport | Tunnel |
|---|---|---|
| Qui fait IPsec ? | les deux machines qui se parlent | deux passerelles, pour le compte des autres |
| Adresses d'origine | visibles | cachées |
| Adresses privées | non | oui |
| Surcoût | faible | un en-tête IP de plus, 20 octets |
| Usage | serveur à serveur, ou autour d'un autre tunnel (L2TP, GRE) | **de site à site**, et les nomades |

Pour relier des moulins, ce sera le mode tunnel, toujours.

### Un paquet ESP fait maison

Trêve de schémas. Retournez sur `SRV-LABO`, dans le dossier `chimie` : vos deux clés du chapitre 3 y sont encore. Avec elles, `openssl` et `xxd`, nous allons construire un paquet ESP conforme à la RFC 4303.

Voici le plan de montage :

<figure><img src="figures/paquet-esp.svg" alt="Les morceaux d'un paquet ESP, dans l'ordre où ils voyagent"/><figcaption>Les morceaux d'un paquet ESP, dans l'ordre où ils voyagent</figcaption></figure>

#### Le contenu et sa remorque

Dans un vrai tunnel, le contenu serait un paquet IP entier. Je triche un peu : le nôtre sera la commande de Yannick, seize octets de texte. Derrière elle, on accroche une **remorque** (*trailer*) :

```console
root@srv-labo:~/chimie# printf 'Froment : 40 t.\n' > interieur
root@srv-labo:~/chimie# printf '0102030405060708090a0b0c0d0e0e04' | xxd -r -p > remorque
root@srv-labo:~/chimie# cat interieur remorque > clair
root@srv-labo:~/chimie# xxd clair
00000000: 4672 6f6d 656e 7420 3a20 3430 2074 2e0a  Froment : 40 t..
00000010: 0102 0304 0506 0708 090a 0b0c 0d0e 0e04  ................
```

La remorque se lit de gauche à droite :

- `01 02 03 … 0e` : quatorze octets de **bourrage**. AES travaille par blocs de seize, il faut finir sur un compte rond. La RFC demande de compter 1, 2, 3… plutôt que de mettre n'importe quoi, ce qui permet au destinataire de vérifier ;
- `0e` : la **longueur du bourrage**, quatorze, pour que le destinataire sache combien en retirer ;
- `04` : le **type du contenu** (*next header*). `4` veut dire « un paquet IPv4 entier », autrement dit : mode tunnel. En mode transport, on y trouverait `6` pour du TCP ou `17` pour de l'UDP.

Trente-deux octets, deux blocs exactement.

#### On ferme

Un IV tout neuf, et AES-256. Le bourrage étant déjà fait, `-nopad` demande à OpenSSL de ne pas en ajouter :

```console
root@srv-labo:~/chimie# openssl rand -hex 16 > iv.txt
root@srv-labo:~/chimie# openssl enc -aes-256-cbc -K $(cat cle.txt) -iv $(cat iv.txt) -nopad -in clair -out chiffre
root@srv-labo:~/chimie# xxd -r -p iv.txt > iv
root@srv-labo:~/chimie# ls -l iv chiffre
-rw-r--r-- 1 root root 32 Dec 28 07:58 chiffre
-rw-r--r-- 1 root root 16 Dec 28 07:58 iv
```

(`xxd -r -p` fait l'inverse de `xxd -p` : il transforme l'hexadécimal en véritables octets.)

#### On étiquette et on scelle

Devant, l'**en-tête ESP** : huit octets, pas un de plus. Quatre pour le **SPI**, un numéro d'étiquette que j'ai choisi, `c0ffee01`. Quatre pour le **numéro de séquence** : ceci est le paquet numéro 1.

Puis on scelle le tout avec la clé d'intégrité, et l'on ne garde que les seize premiers octets du sceau, comme le veut la norme (RFC 4868) :

```console
root@srv-labo:~/chimie# echo 'c0ffee01 00000001' | xxd -r -p > entete
root@srv-labo:~/chimie# cat entete iv chiffre > corps
root@srv-labo:~/chimie# openssl dgst -sha256 -mac HMAC -macopt hexkey:$(cat cle-hmac.txt) -binary corps | head -c 16 > sceau
root@srv-labo:~/chimie# cat corps sceau > paquet.esp
root@srv-labo:~/chimie# xxd paquet.esp
00000000: c0ff ee01 0000 0001 84af 28c8 df16 4e5d  ..........(...N]
00000010: 4151 b57b 3cd3 269c 0086 db50 3901 7f31  AQ.{<.&....P9..1
00000020: c741 372d 1a45 1b90 a21a b82c 75fb 3580  .A7-.E.....,u.5.
00000030: 3979 bebe 46fd d333 310d 667a 1657 9548  9y..F..31.fz.W.H
00000040: 385c 84e8 db0b 620c                      8\....b.
```

Le voilà. Soixante-douze octets. Suivez du doigt sur la première ligne : `c0ff ee01`, le SPI ; `0000 0001`, le numéro de séquence ; et tout de suite après, l'IV. Puis viennent les deux blocs chiffrés, et enfin les seize octets du sceau, que l'on appelle l'**ICV** (*Integrity Check Value*).

Quand nous capturerons notre premier vrai tunnel, au chapitre suivant, `tcpdump` affichera `ESP(spi=0x…,seq=0x1)`. Vous saurez exactement quels octets il regarde : les huit premiers. Ce sont les seuls qu'il puisse comprendre.

#### À l'autre bout

Mettons-nous à la place de la passerelle qui le reçoit. Elle procède en trois temps, et **l'ordre compte**.

**Premier temps : l'étiquette.** De quel tunnel s'agit-il ? Est-ce un paquet déjà vu ?

```console
root@srv-labo:~/chimie# xxd -p -l 4 paquet.esp
c0ffee01
root@srv-labo:~/chimie# xxd -p -s 4 -l 4 paquet.esp
00000001
```

**Deuxième temps : le sceau.** On détache les seize derniers octets, on recalcule le sceau du reste, on compare :

```console
root@srv-labo:~/chimie# tail -c 16 paquet.esp | xxd -p
310d667a16579548385c84e8db0b620c
root@srv-labo:~/chimie# head -c -16 paquet.esp > corps-recu
root@srv-labo:~/chimie# openssl dgst -sha256 -mac HMAC -macopt hexkey:$(cat cle-hmac.txt) -binary corps-recu | head -c 16 | xxd -p
310d667a16579548385c84e8db0b620c
```

Deux lignes identiques : le paquet est intact, et il vient de quelqu'un qui a la clé.

**Troisième temps, et seulement maintenant : on ouvre.** L'IV se lit dans le paquet, à partir du neuvième octet. Le contenu chiffré commence au vingt-cinquième :

```console
root@srv-labo:~/chimie# openssl enc -d -aes-256-cbc -nopad -K $(cat cle.txt) -iv $(xxd -p -s 8 -l 16 paquet.esp) -in <(tail -c +25 corps-recu) | xxd
00000000: 4672 6f6d 656e 7420 3a20 3430 2074 2e0a  Froment : 40 t..
00000010: 0102 0304 0506 0708 090a 0b0c 0d0e 0e04  ................
```

Il ne reste qu'à lire le dernier octet (`04`, un paquet IPv4), l'avant-dernier (`0e`, quatorze octets à jeter), et à remettre le contenu à son destinataire. Quarante tonnes.

Vous venez d'écrire un IPsec. Il est un peu lent.

### Le numéro de séquence et la fenêtre

Il reste la quatrième promesse, celle que ni AES ni HMAC ne savent tenir : la **protection contre le rejeu**. C'est le numéro de séquence qui s'en charge. Il commence à 1, augmente à chaque paquet, et ne revient **jamais** en arrière.

Le destinataire retient les numéros qu'il a déjà vus. Un paquet numéro 1 qui se présente une deuxième fois est jeté, tout authentique qu'il soit. Le deuxième camion ne partira pas.

::: question
Et si deux paquets arrivent dans le désordre ? Sur Internet, ça arrive tout le temps !
:::

C'est prévu. Le destinataire garde une **fenêtre** : les 64 derniers numéros, le plus souvent. À l'intérieur, l'ordre n'a pas d'importance, pourvu que chaque numéro ne serve qu'une fois. En dessous, c'est trop vieux, donc suspect, donc jeté. C'est la **fenêtre anti-rejeu**.

Et quand le compteur arrive au bout ? Quatre octets, cela fait un peu plus de quatre milliards de paquets. Une passerelle rapide y arrive en quelques heures. Il faut alors des clés neuves, et un compteur remis à 1. Rassurez-vous, on ne laisse jamais les choses aller jusque-là : les clés sont renouvelées bien avant.

### L'association de sécurité

Pour ouvrir ce paquet, la passerelle avait besoin de tout un tas d'informations que le paquet ne contient **pas** : quel algorithme, quelle clé de chiffrement, quelle clé d'intégrité, où en est le compteur, jusqu'à quand tout cela est valable. Ce contrat entre deux passerelles porte un nom que vous allez lire des centaines de fois : une **association de sécurité**, ou **SA** (*Security Association*).

Chaque passerelle range ses SA dans un registre, la **SAD** (*Security Association Database*). Et comme elle peut en avoir des centaines ouvertes à la fois, il lui faut un moyen de savoir laquelle appliquer au paquet qui vient d'arriver. C'est le rôle du **SPI** (*Security Parameters Index*), notre `c0ffee01`. C'est un **numéro de vestiaire** : il ne dit rien du manteau, il dit sur quel cintre le trouver.

::: remember
Une SA est **à sens unique**. Une conversation demande donc **deux** SA : une pour l'aller, une pour le retour, avec deux SPI différents et des clés différentes.
:::

<figure><img src="figures/paire-de-sa.svg" alt="Un tunnel, ce sont deux SA, une par sens"/><figcaption>Un tunnel, ce sont deux SA, une par sens</figcaption></figure>

C'est pour cette raison que toutes les commandes d'état vous montreront des SA `inbound` et `outbound`, « entrante » et « sortante ». L'entrante de l'un est la sortante de l'autre : le même SPI doit apparaître des deux côtés, croisé. Et c'est le **destinataire** qui choisit le numéro, puisque c'est lui qui devra retrouver le cintre.

Voici à quoi ressemblerait notre SA artisanale dans le registre :

| Champ | Valeur |
|---|---|
| Destination et protocole | `203.0.113.18`, ESP |
| SPI | `0xc0ffee01` |
| Mode | tunnel |
| Chiffrement | AES-256-CBC, et sa clé |
| Intégrité | HMAC-SHA-256, tronqué à 128 bits, et sa clé |
| Dernier numéro vu | 1 |
| Durée de vie | une heure, ou une certaine quantité de données |

### Le règlement : qui a droit au tunnel ?

Une passerelle voit passer toutes sortes de paquets. Lesquels faut-il protéger ? Elle ne le devine pas, elle consulte un **règlement** : la **SPD** (*Security Policy Database*). Chaque ligne décrit un trafic, et dit quoi en faire :

- **PROTECT** : protège-le, avec telle SA ;
- **BYPASS** : laisse-le passer tel quel ;
- **DISCARD** : jette-le.

<figure><img src="figures/spd-et-sad.svg" alt="La SPD décide, la SAD fournit les clés, IKE les fabrique si elles manquent"/><figcaption>La SPD décide, la SAD fournit les clés, IKE les fabrique si elles manquent</figcaption></figure>

La description du trafic s'appelle un **sélecteur** (*traffic selector*) : « ce qui vient de `10.30.0.0/24` et va vers `10.40.0.0/24` ». Vous l'écrirez de cinq façons différentes selon la marque. Une liste d'accès chez Cisco, une ACL numérotée chez Huawei, `src-subnet` et `dst-subnet` chez FortiGate, `leftsubnet` et `rightsubnet` sous Linux. Mais ce sera toujours **la même phrase**.

Retenez aussi ce que dit le schéma à droite. Si le règlement exige une protection et qu'aucune SA n'existe encore, la passerelle réveille le négociateur, IKE. Le paquet attend, ou se perd. C'est le fameux premier `ping` sacrifié.

::: warning
Les deux passerelles doivent avoir des sélecteurs **en miroir** : ce qui est « source » chez l'une est « destination » chez l'autre. « Moi vers toi » d'un côté, « toi vers moi » de l'autre. Un `/24` en face d'un `/16`, et la négociation tourne au vinaigre. C'est la première chose à vérifier quand la phase 1 monte et que la phase 2 refuse.
:::

::: info
Ne confondez pas la SPD et la SAD. La **SPD** est écrite par vous, elle ne change que si vous la changez : c'est le règlement affiché dans l'entrée. La **SAD** est remplie par IKE, elle change toutes les heures : c'est le tableau des clés du gardien. Une vieille plaisanterie de réseau dit que la SPD contient vos intentions, et la SAD la réalité.
:::

### IKE, le négociateur

On pourrait remplir la SAD à la main, avec des clés tirées au hasard et recopiées des deux côtés. C'est permis, cela s'appelle le *manual keying*, et c'est une très mauvaise idée : des clés qui ne changent jamais, pas de PFS, et un compteur qui finit par déborder.

IKE fait ce travail pour nous. C'est, vous l'avez compris, notre exercice du chapitre 4, automatisé. Et il le fait en **deux temps** :

<figure><img src="figures/phases-ike.svg" alt="La première phase construit le bureau, la seconde le tunnel"/><figcaption>La première phase construit le bureau, la seconde le tunnel</figcaption></figure>

**La phase 1** construit un canal privé entre les deux passerelles. On se met d'accord sur les algorithmes, on fait un Diffie-Hellman, on prouve qui l'on est. Le résultat est une première association, la **SA IKE**. Elle ne transporte aucune donnée. C'est le **bureau**, porte fermée, où les deux négociateurs pourront discuter tranquillement.

**La phase 2** se tient dans ce bureau. On y parle marchandise : quels réseaux protéger, avec quels algorithmes, pour combien de temps. Le résultat, c'est la **paire de SA ESP**, celle dans laquelle la farine voyagera.

::: question
Pourquoi deux phases ? On ne pourrait pas tout faire d'un coup ?
:::

Parce que la première est chère, et la seconde bon marché. Prouver son identité et faire un Diffie-Hellman demande du temps. Une fois le bureau construit, on y renégocie les clés du tunnel toutes les heures, en un éclair, sans refaire les présentations. Et si les mêmes passerelles ont besoin d'un deuxième tunnel pour un autre réseau, le bureau est déjà là.

#### Deux générations

Il existe deux versions d'IKE, qui font la même chose avec des mots différents. Ce petit lexique vous servira toute votre vie :

| | IKEv1 (1998) | IKEv2 (2005) |
|---|---|---|
| Première association | phase 1, SA ISAKMP | SA IKE |
| Secondes associations | phase 2, SA IPsec | **SA enfants** (*Child SA*) |
| Messages pour tout monter | 9 en mode principal, 6 en agressif | **4** |
| NAT, pair disparu | ajoutés après coup | dans la norme |
| Authentification | la même des deux côtés | chacun la sienne |

On utilise IKEv2 pour tout ce que l'on construit. On connaît IKEv1 parce que le monde en est plein : votre fournisseur, votre plus gros client, et cette boîte grise dans le local technique dont personne n'a le mot de passe. Nous les lirons toutes les deux, message par message, dans la partie 2.

### Le NAT, ou l'enveloppe mal aimée

Revenons à l'hôtel. La box fait du NAT : pour que cinquante clients partagent une seule adresse, elle les distingue par leurs numéros de **port**. Quand une réponse revient pour le port 40001, elle sait que c'est pour Solène ; 40002, pour Yannick.

Or ESP n'a pas de ports. La box voit passer un paquet du protocole 50, sans aucun numéro pour s'y retrouver, et le retour ne sait plus chez qui frapper.

La solution, normalisée en 2005 sous le nom de **NAT-T** (*NAT Traversal*), est d'une simplicité désarmante : on glisse le paquet ESP **dans un paquet UDP**, sur le port **4500**. UDP a des ports, la box est contente, elle ne se doute de rien. IKE détecte tout seul la présence d'un NAT pendant la négociation, et bascule de lui-même.

::: remember
Ce qu'il faut laisser passer entre deux passerelles IPsec, à demander à votre opérateur ou à ouvrir sur le pare-feu : **UDP 500** (IKE), **UDP 4500** (IKE et ESP à travers un NAT), et le **protocole 50** (ESP).
:::

### Et la concurrence ?

IPsec n'est pas le seul moyen de creuser un tunnel. Voici, honnêtement, de quoi choisir :

| | IPsec | OpenVPN et VPN « SSL » | WireGuard |
|---|---|---|---|
| Étage | couche IP, dans le système | une application, sur TLS | couche IP, dans le système |
| Transport | ESP, ou UDP 4500 | UDP ou TCP, souvent 443 | UDP |
| Algorithmes | négociés, un vaste choix | négociés (ceux de TLS) | **aucun choix** : un seul jeu, moderne |
| Entre marques | **oui, toutes** | rarement | de plus en plus, mais pas partout |
| Client déjà installé | Windows, macOS, iOS, Android | non | non, sauf sous Linux |
| Difficulté | élevée | moyenne | faible |

**WireGuard** tient en quelques milliers de lignes de code et se configure en cinq minutes. Entre deux machines Linux qui vous appartiennent, c'est un choix remarquable. Sa force, ne rien négocier, est aussi sa limite : le jour où son algorithme vieillira, il faudra mettre tout le monde à jour le même jour.

Les **VPN sur TLS** passent partout, même derrière le pare-feu d'un hôtel qui n'autorise que le Web. En contrepartie, chaque éditeur a le sien, et l'on installe son client.

**IPsec** est le plus compliqué des trois. Il est aussi le seul que comprennent à la fois un FortiGate, un Cisco, un Huawei, un Linux et un Windows, sans rien installer. Regardez le plan des Moulins. Avons-nous vraiment le choix ?

### Le voyage d'un paquet, en entier

Mettons tout bout à bout. Quand le tunnel sera en place, voici ce qui se passera lorsque `PC-ANCELIN` (`10.30.0.10`) appellera `SRV-LABO` (`10.40.0.10`) :

1. `PC-ANCELIN` envoie un paquet ordinaire à sa passerelle. Il ne sait rien de ce qui se prépare.
2. `R-ANCELIN` consulte sa **SPD** : de `10.30.0.0/24` vers `10.40.0.0/24`, **PROTECT**.
3. Il cherche une **SA** dans la **SAD**. S'il n'y en a pas, **IKE** en négocie une avec `203.0.113.18`.
4. Il ajoute la remorque, chiffre le paquet entier, pose devant le SPI et le numéro de séquence, et scelle.
5. Il écrit un nouvel en-tête : de `203.0.113.14` à `203.0.113.18`, protocole 50. L'enveloppe part.
6. L'opérateur livre. `ECOUTE` voit passer du bruit, entre deux adresses publiques.
7. `GW-BREZAC` lit le **SPI**, trouve la SA, vérifie le numéro, vérifie le **sceau**, puis seulement déchiffre.
8. Il vérifie que le paquet trouvé dedans correspond bien au sélecteur, et le remet à `SRV-LABO`.

Et pour la réponse, la même chose dans l'autre sens, avec l'**autre** SA.

Si vous savez raconter ces huit étapes à voix haute, vous savez dépanner IPsec. Une panne, c'est toujours l'une d'elles qui n'a pas eu lieu.

### Exercice

L'espion a gardé votre paquet fait maison, et il est têtu. Il veut le rejouer. Comme il sait que le numéro 1 a déjà été vu, il le **maquille** en numéro 2. Sur `SRV-LABO` :

```console
root@srv-labo:~/chimie# (head -c 7 paquet.esp; printf '\x02'; tail -c +9 paquet.esp) > suspect.esp
root@srv-labo:~/chimie# xxd -l 16 suspect.esp
00000000: c0ff ee01 0000 0002 84af 28c8 df16 4e5d  ..........(...N]
```

1. Le numéro de séquence voyage en clair, l'espion l'a changé sans difficulté. La passerelle va-t-elle tomber dans le panneau ? Prouvez votre réponse avec les commandes que vous connaissez.
2. Combien d'octets le paquet entier occupera-t-il sur Internet, une fois ajouté le nouvel en-tête IP ? Pour combien d'octets utiles ?
3. Deux passerelles ont chacune trois réseaux, et l'on veut que tous communiquent avec tous, avec un sélecteur par couple de réseaux. Combien de SA ESP chaque passerelle verra-t-elle ?

#### Correction

**1.** Le numéro de séquence n'est pas chiffré, mais il est **scellé** : le sceau couvre tout, depuis le SPI. On détache le sceau, on le recalcule, on compare.

```console
root@srv-labo:~/chimie# tail -c 16 suspect.esp | xxd -p
310d667a16579548385c84e8db0b620c
root@srv-labo:~/chimie# head -c -16 suspect.esp > corps-suspect
root@srv-labo:~/chimie# openssl dgst -sha256 -mac HMAC -macopt hexkey:$(cat cle-hmac.txt) -binary corps-suspect | head -c 16 | xxd -p
d3c8de118c37ef78bad3001654462b95
```

Rien à voir. Le paquet est jeté, sans même être ouvert. L'espion a le choix entre rejouer le paquet intact, et se faire arrêter par le numéro, ou changer le numéro, et se faire arrêter par le sceau. Les deux défenses se tiennent par la main.

**2.** 72 octets, plus 20 d'en-tête IP : **92 octets** pour en transporter **16**. Notre message était minuscule, et le bourrage fait le reste. Pour un paquet de taille normale, autour de 1 400 octets, le surcoût tombe à quelques pour cent. Mais il existe, et un paquet qui remplissait déjà tout juste le câble n'y rentre plus. Nous verrons les dégâts, et le remède, dans la partie 2.

**3.** Trois réseaux face à trois réseaux : neuf couples. Deux SA par couple : **dix-huit** SA ESP, et **une seule** SA IKE pour les négocier toutes. Vous comprenez mieux l'intérêt du bureau.

Les pièces sont assemblées, les mots sont en place, et les passerelles se voient. Il n'y a plus aucune raison d'attendre : au chapitre suivant, on creuse.

::: summary
- IPsec est une famille : **ESP** (protocole 50) chiffre et scelle, **AH** (51) scelle seulement et ne survit pas au NAT, **IKE** (UDP 500 et 4500) négocie.
- En **mode transport**, l'en-tête d'origine reste visible ; en **mode tunnel**, le paquet entier est enfermé. De site à site, c'est le mode tunnel.
- Un paquet ESP : **SPI**, **numéro de séquence**, IV, contenu chiffré avec sa remorque, **sceau** (ICV). Seuls les deux premiers se lisent dans une capture.
- À la réception : le SPI, le numéro, le **sceau**, et **ensuite** on déchiffre.
- Une **SA** est un contrat **à sens unique** : algorithmes, clés, compteur, durée de vie. Un tunnel en demande **deux**. Le registre s'appelle la **SAD**.
- La **SPD** est le règlement : PROTECT, BYPASS ou DISCARD, selon des **sélecteurs**, qui doivent être **en miroir** entre les deux côtés.
- **Phase 1** : le bureau (SA IKE). **Phase 2** : le tunnel (SA ESP, ou *Child SA* en IKEv2).
- À travers un NAT, ESP voyage dans **UDP 4500** : c'est le **NAT-T**.
- À ouvrir sur un pare-feu : UDP 500, UDP 4500 et le protocole 50, qui n'est **pas** un port.
:::
