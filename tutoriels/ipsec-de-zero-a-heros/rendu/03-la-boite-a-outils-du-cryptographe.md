## La boîte à outils du cryptographe

Au premier chapitre, nous avons dressé la liste des promesses qu'un tunnel doit tenir : confidentialité, intégrité, authenticité, protection contre le rejeu. Pour les tenir, IPsec n'invente rien. Il assemble des outils que les cryptographes ont mis au point avant lui : un chiffrement, une fonction de hachage, un sceau.

Dans ce chapitre, nous allons sortir ces outils un par un et les essayer à la main. Vous n'y trouverez pas une seule équation. Vous y trouverez en revanche une recette illisible, un espion qui falsifie un message *sans savoir le lire*, et la raison pour laquelle, dans la suite du livre, le mot « AES » ne viendra jamais seul.

### Le laboratoire de Brézac

Pour faire de la chimie, autant aller au laboratoire. Ouvrez `SRV-LABO`, à Brézac, préparez une paillasse propre, et posez-y la recette :

```console
root@srv-labo:~# mkdir chimie && cd chimie
root@srv-labo:~/chimie# cat > recette.txt <<'EOF'
Froment tendre de Kermaric : 70 %
Petit epeautre d'Ancelin : 22 %
Seigle de Brezac, torrefie 12 minutes : 8 %
EOF
root@srv-labo:~/chimie# openssl version
OpenSSL 3.0.2 15 Mar 2022 (Library: OpenSSL 3.0.2 15 Mar 2022)
```

L'outil que nous allons utiliser s'appelle **OpenSSL**. C'est la boîte à outils cryptographique la plus répandue du monde : votre téléphone, votre banque et à peu près tous les serveurs Web s'en servent, ou se servent d'une cousine. Elle s'utilise ici en ligne de commande : `openssl`, suivi du nom de l'outil voulu.

### Chiffrer : une boîte et une clé

Commençons par la confidentialité. Un **chiffrement symétrique**, c'est un coffret à serrure : on y met un message, on tourne la clé, et seul quelqu'un qui possède **la même clé** peut le rouvrir. C'est ce « la même » qui lui vaut son nom de *symétrique*.

<figure><img src="figures/chiffrement-symetrique.svg" alt="La même clé ferme et ouvre"/><figcaption>La même clé ferme et ouvre</figcaption></figure>

#### La clé

Une clé, ce n'est pas un mot de passe. C'est un **nombre**, tiré au hasard, et très grand. Fabriquons-en une de 32 octets, soit 256 bits, et avec elle un second nombre de 16 octets, dont je vous expliquerai le rôle dans un instant :

```console
root@srv-labo:~/chimie# openssl rand -hex 32 > cle.txt
root@srv-labo:~/chimie# openssl rand -hex 16 > iv.txt
root@srv-labo:~/chimie# cat cle.txt iv.txt
e0b54b026d7ece5ced3da967251d36d9e5fbe5c1b357e2470899c989a90efd4a
9e7081e856c6cb6de42168bddb9b04fa
```

`openssl rand` tire au hasard, `-hex` écrit le résultat en hexadécimal : deux caractères par octet, donc 64 caractères pour la clé et 32 pour le second nombre. Chez vous, ils sont forcément différents. S'ils étaient identiques aux miens, il faudrait jouer au loto, ou changer d'ordinateur.

::: question
256 bits, c'est beaucoup ?
:::

Il existe 2^256^ clés possibles, un nombre de 78 chiffres. Donnez à l'espion une machine capable d'essayer un milliard de milliards de clés par seconde. Donnez-lui-en un milliard. Il lui faudra encore bien plus de temps que l'âge de l'Univers, et de très loin. Personne ne « casse » une clé de 256 bits en les essayant toutes. On la vole, on la devine parce qu'elle était mal choisie, ou on convainc quelqu'un de la donner.

#### AES entre en scène

L'algorithme s'appelle **AES** (*Advanced Encryption Standard*). Il a gagné en 2000 un concours organisé par l'institut américain de normalisation, après trois ans d'attaques par les meilleurs spécialistes du monde. Il est public, étudié dans toutes les universités, et personne ne sait l'ouvrir sans la clé.

::: info
Que l'algorithme soit public n'est pas une faiblesse, c'est une qualité. C'est le principe énoncé par Auguste Kerckhoffs en 1883 : la sécurité doit reposer **sur la clé seule**, jamais sur le secret du mécanisme. Un fabricant qui vous vante « notre algorithme exclusif et confidentiel » vous annonce en réalité que personne ne l'a vérifié. Fuyez.
:::

Chiffrons la recette, et regardons le résultat :

```console
root@srv-labo:~/chimie# openssl enc -aes-256-cbc -K $(cat cle.txt) -iv $(cat iv.txt) -in recette.txt -out recette.enc
root@srv-labo:~/chimie# xxd recette.enc
00000000: a912 cbe9 6b66 0616 ffa1 852c 1a7b b586  ....kf.....,.{..
00000010: c83f cd6f 6bb9 210a 563a 729d 91ec c532  .?.ok.!.V:r....2
00000020: f94b 85c6 7607 2a7b 5bce f68e 9ad9 f42f  .K..v.*{[....../
00000030: c659 7a50 afae 8706 0592 8b5a c21e 29ce  .YzP.......Z..).
00000040: 8705 8502 003a 3184 cd46 e83f cd45 68cb  .....:1..F.?.Eh.
00000050: eb24 0960 77fd edd2 1925 e779 46ba 78dd  .$.`w....%.yF.x.
00000060: 25b6 4176 c127 aa09 d03b 55e8 e8da 384e  %.Av.'...;U...8N
```

Décortiquons la commande :

- `openssl enc` : l'outil de chiffrement (*encryption*) ;
- `-aes-256-cbc` : l'algorithme AES, avec une clé de 256 bits, en mode **CBC** (nous y venons) ;
- `-K` et `-iv` : la clé et le second nombre, en hexadécimal. `$(cat cle.txt)` est remplacé par le contenu du fichier ;
- `-in` et `-out` : le fichier à lire et celui à écrire.

`xxd` affiche un fichier octet par octet : à gauche la position, au milieu les octets en hexadécimal, à droite leur traduction en caractères, quand il y en a une. Et à droite, justement, il n'y a plus rien à lire. Plus un « froment », plus un pour cent. La recette a disparu.

L'opération inverse porte la même clé, avec `-d` (*decrypt*) :

```console
root@srv-labo:~/chimie# openssl enc -aes-256-cbc -K $(cat cle.txt) -iv $(cat iv.txt) -d -in recette.enc
Froment tendre de Kermaric : 70 %
Petit epeautre d'Ancelin : 22 %
Seigle de Brezac, torrefie 12 minutes : 8 %
```

Et si l'on se trompe de clé ?

```console
root@srv-labo:~/chimie# openssl enc -aes-256-cbc -K $(openssl rand -hex 32) -iv $(cat iv.txt) -d -in recette.enc -out /dev/null
bad decrypt
40F73F2E0F7F0000:error:1C800064:Provider routines:ossl_cipher_unpadblock:bad decrypt:../providers/implementations/ciphers/ciphercommon_block.c:124:
```

::: error
`bad decrypt` : OpenSSL a déchiffré, obtenu du charabia, et s'en est aperçu parce que la fin du message n'avait pas la forme attendue. Retenez ce message : c'est mot pour mot ce que ressent une passerelle dont la clé n'est pas la bonne. Elle ne sait pas dire « mauvaise clé », elle sait seulement dire « ceci n'a aucun sens ».
:::

#### Des blocs de seize octets

Comparons les tailles :

```console
root@srv-labo:~/chimie# ls -l recette.txt recette.enc
-rw-r--r-- 1 root root 112 Dec 28 07:42 recette.enc
-rw-r--r-- 1 root root 110 Dec 28 07:41 recette.txt
```

La recette fait 110 octets, sa version chiffrée 112. D'où viennent ces deux octets ? AES ne travaille pas au kilo, il travaille **par blocs de 16 octets**, exactement comme un meunier remplit des sacs de taille fixe. 110 octets, c'est six sacs pleins et un septième à moitié vide. On complète donc le dernier avec du **bourrage** (*padding*) : sept fois seize, 112.

Ce détail semble anodin. Il explique pourtant pourquoi un paquet chiffré est toujours un peu plus gros que l'original, et ce « un peu plus gros » nous coûtera un chapitre entier dans la partie 2.

### Pourquoi il faut un peu de hasard

Et ce second nombre, celui que nous avons rangé dans `iv.txt` ? Pour comprendre à quoi il sert, faisons sans lui. Voici les commandes de la semaine d'une boulangerie très régulière, chiffrées avec AES dans son mode le plus simple, **ECB** : chaque bloc est chiffré tout seul dans son coin.

```console
root@srv-labo:~/chimie# printf 'Froment : 40 t.\n%.0s' 1 2 3 > semaine.txt
root@srv-labo:~/chimie# cat semaine.txt
Froment : 40 t.
Froment : 40 t.
Froment : 40 t.
root@srv-labo:~/chimie# openssl enc -aes-256-ecb -K $(cat cle.txt) -in semaine.txt | xxd
00000000: 66cd 4584 152d ae1e 827f d5ac be7f 3769  f.E..-........7i
00000010: 66cd 4584 152d ae1e 827f d5ac be7f 3769  f.E..-........7i
00000020: 66cd 4584 152d ae1e 827f d5ac be7f 3769  f.E..-........7i
00000030: f3b0 84c4 2e80 b0b1 7c72 d59b 0748 59dd  ........|r...HY.
```

Regardez les trois premières lignes du résultat. Elles sont **identiques**.

L'espion ne sait toujours pas lire. Mais il voit que le message répète trois fois la même chose. Le jour où une ligne changera, il le verra aussi. Il sait que la commande de mardi est la même que celle de lundi. Petit à petit, sans jamais ouvrir le coffret, il apprend.

Un bon chiffrement ne doit rien laisser deviner, pas même les répétitions. D'où l'idée du mode **CBC** (*Cipher Block Chaining*) : avant de chiffrer un bloc, on le mélange avec le bloc chiffré **précédent**. Chaque bloc dépend ainsi de tous ceux d'avant. Et le tout premier, qui n'a pas de précédent ? On lui en invente un, au hasard : c'est l'**IV**, le **vecteur d'initialisation**. Même message, même clé, mais avec un IV :

```console
root@srv-labo:~/chimie# openssl enc -aes-256-cbc -K $(cat cle.txt) -iv $(cat iv.txt) -in semaine.txt | xxd
00000000: 1c6e 3fea 4ad8 f832 8c66 3972 781d 5be2  .n?.J..2.f9rx.[.
00000010: b0e1 fb10 fe1d d160 e635 8e1b 6d37 d9df  .......`.5..m7..
00000020: 9d2a efd9 f573 0aad 867f 389d 9a1d 80b2  .*...s....8.....
00000030: 529b fa7e 6a67 7689 4649 dbed 9cd2 6b3c  R..~jgv.FI....k<
```

Trois lignes identiques au départ, trois lignes sans aucun rapport à l'arrivée. L'espion n'apprend plus rien.

::: question
Et l'IV, il faut le garder secret ?
:::

Non, et c'est surprenant la première fois. L'IV voyage en clair, à côté du message. Il doit seulement être **imprévisible** et **différent à chaque message**. Son rôle n'est pas de cacher, mais de faire en sorte que deux messages identiques ne se ressemblent pas. Nous le retrouverons bien visible dans chaque paquet ESP, au chapitre 5.

::: warning
Le même IV avec la même clé pour deux messages différents, et le charme est rompu. Pour certains modes modernes, comme **GCM**, ce n'est pas une petite maladresse, c'est une catastrophe : l'espion peut alors fabriquer de faux messages. Les bons équipements s'en occupent tout seuls. Mais si vous écrivez un jour un script qui chiffre, tirez un IV neuf **à chaque fois**. (Et vous avez l'œil : dans ce chapitre, je réutilise effrontément le même. Sur une paillasse, passe encore. Pas en production.)
:::

### Chiffrer ne suffit pas

Voici le moment du chapitre que je préfère. Nous allons falsifier un message chiffré sans avoir la clé, et sans pouvoir le lire.

Yannick commande quarante tonnes. Cette fois, le message est chiffré avec AES-256, dans un mode très répandu, **CTR** (*counter*, « compteur ») :

```console
root@srv-labo:~/chimie# printf 'Froment : 40 t.\n' > commande.txt
root@srv-labo:~/chimie# openssl enc -aes-256-ctr -K $(cat cle.txt) -iv $(cat iv.txt) -in commande.txt -out commande.enc
root@srv-labo:~/chimie# xxd commande.enc
00000000: 9e4b 5091 a39c a170 e132 bc88 30c9 c573  .KP....p.2..0..s
```

Seize octets, parfaitement illisibles. Passons du côté de l'espion. Il ignore la clé. Mais il connaît les Moulins : il sait que Yannick écrit toujours ses commandes de la même façon, `Froment : 40 t.`, et que le chiffre des dizaines se trouve donc au onzième octet, à la position 10.

En mode CTR, AES fabrique une suite d'octets au hasard apparent, et le message est simplement **combiné** avec elle, octet par octet, par l'opération « ou exclusif » (*XOR*, notée `^`). Or cette opération a une propriété amusante : si l'on modifie un octet chiffré, on modifie **le même octet**, de la même façon, dans le message déchiffré. Rien d'autre ne bouge.

En code ASCII, le caractère `4` vaut `0x34` et le caractère `9` vaut `0x39`. L'espion n'a plus qu'à poser une petite opération :

```console
root@srv-labo:~/chimie# octet=$(xxd -p -s 10 -l 1 commande.enc)
root@srv-labo:~/chimie# faux=$(printf '%02x' $(( 0x$octet ^ 0x34 ^ 0x39 )))
root@srv-labo:~/chimie# echo "$octet devient $faux"
bc devient b1
```

Chez moi, l'octet `bc` devient `b1`. Il recolle les morceaux, les dix premiers octets, l'octet falsifié, et la fin :

```console
root@srv-labo:~/chimie# (head -c 10 commande.enc; echo $faux | xxd -r -p; tail -c +12 commande.enc) > falsifiee.enc
root@srv-labo:~/chimie# xxd falsifiee.enc
00000000: 9e4b 5091 a39c a170 e132 b188 30c9 c573  .KP....p.2..0..s
```

À aucun moment il n'a utilisé `cle.txt`. À aucun moment il n'a su ce que disait le message. Et pourtant, voici ce que Brézac lit en le déchiffrant, avec la bonne clé :

```console
root@srv-labo:~/chimie# openssl enc -aes-256-ctr -K $(cat cle.txt) -iv $(cat iv.txt) -d -in falsifiee.enc
Froment : 90 t.
```

**Quatre-vingt-dix tonnes.** Aucune erreur, aucun avertissement. Le chiffrement était excellent, la clé inviolée, et le message est faux.

::: remember
Un message chiffré n'est pas un message intact. **Chiffrer sans contrôler l'intégrité, c'est envoyer un coffre-fort en carton** : personne ne voit dedans, mais tout le monde peut écrire dessus.
:::

Ce n'est pas un défaut du seul mode CTR. En CBC, la manœuvre est un peu plus salissante (un bloc entier devient du charabia, et c'est le suivant que l'on modifie proprement), mais elle marche aussi. Il nous faut un second outil.

### L'empreinte : reconnaître un fichier à coup sûr

Une **fonction de hachage** prend un fichier, de n'importe quelle taille, et en tire un résumé de taille fixe : son **empreinte** (*hash*). La plus courante aujourd'hui s'appelle **SHA-256**, et ses empreintes font 256 bits, 64 caractères hexadécimaux.

Calculons celle de la recette. Puis celle de la recette où le seigle serait torréfié treize minutes au lieu de douze :

```console
root@srv-labo:~/chimie# sha256sum recette.txt
bc403ce0878c3b5f5c03b4b0f78ac30529e8c237b2a73e3172ae27f14591f347  recette.txt
root@srv-labo:~/chimie# sed 's/12 minutes/13 minutes/' recette.txt | sha256sum
5869935152eabc1bb454322482150c9feb89df30b6abef426965cf923c6bdc23  -
```

Un seul chiffre a changé dans le texte, et l'empreinte n'a plus rien à voir. C'est l'**effet avalanche** : la moindre modification bouleverse tout. Une bonne fonction de hachage a trois qualités :

- elle est **rapide** à calculer ;
- elle ne se **remonte pas** : à partir de l'empreinte, impossible de retrouver le fichier. C'est un hachoir à viande : on ne refait pas la vache ;
- il est impossible, en pratique, de trouver **deux fichiers** qui aient la même empreinte.

::: info
Cette troisième qualité s'use avec le temps. On sait fabriquer deux fichiers de même empreinte **MD5** depuis 2004, et de même empreinte **SHA-1** depuis 2017. Vous croiserez encore ces deux noms dans les menus de vieux équipements. Laissez-les dans les menus.
:::

L'intégrité est-elle réglée ? On envoie le message et son empreinte, le destinataire recalcule, et si elle ne correspond pas…

```console
root@srv-labo:~/chimie# sha256sum commande.enc falsifiee.enc
864dcc0f1f205048629a35cc155348dd21a6eacaf9c54ffa30a32d663dd10337  commande.enc
3a2481c8cba36763bd2908ab56a572cf1478428400a16f29abfa0222a57a40ba  falsifiee.enc
```

::: question
Les deux empreintes sont différentes. La falsification se voit, non ?
:::

Elle se verrait si l'espion était étourdi. Mais il ne l'est pas : il a modifié le message, il **recalcule l'empreinte**, et il envoie les deux. `sha256sum` est à la disposition de tout le monde, y compris de la mauvaise personne. Une empreinte protège du hasard, d'un disque fatigué ou d'un téléchargement interrompu. Elle ne protège pas d'un adversaire.

### Le sceau : HMAC

Au Moyen Âge, on fermait les lettres à la cire et on y pressait son anneau. N'importe qui pouvait voir le sceau, n'importe qui pouvait vérifier qu'il était intact. Mais pour en **refaire** un, il fallait l'anneau.

C'est ce qu'il nous manque : une empreinte que l'on ne peut calculer qu'avec une clé. Elle porte un nom barbare, **HMAC** (*Hash-based Message Authentication Code*), et elle est toute simple dans l'idée : on fait passer la clé dans le hachoir avec le message.

<figure><img src="figures/hmac.svg" alt="Le destinataire refait le calcul et compare les deux sceaux"/><figcaption>Le destinataire refait le calcul, et compare les deux sceaux</figcaption></figure>

Fabriquons une seconde clé, réservée à cet usage, et scellons le message authentique et le message falsifié :

```console
root@srv-labo:~/chimie# openssl rand -hex 32 > cle-hmac.txt
root@srv-labo:~/chimie# openssl dgst -sha256 -mac HMAC -macopt hexkey:$(cat cle-hmac.txt) commande.enc falsifiee.enc
HMAC-SHA2-256(commande.enc)= 9afdea6a1ba45a14b2f4cf61d705b82637b48511974bbdd708f20f0c53f92923
HMAC-SHA2-256(falsifiee.enc)= 6db067ab19a887cb0429dccc06dc5b81fec28860e135fe634132c42d88364512
```

- `openssl dgst` (*digest*, « condensé ») calcule des empreintes ;
- `-sha256` choisit la fonction de hachage ;
- `-mac HMAC` demande un sceau, et `-macopt hexkey:…` lui donne la clé.

Les deux sceaux diffèrent, et cette fois l'espion est coincé. Pour que son faux passe, il lui faudrait le sceau du message falsifié, et pour le calculer, il lui faudrait la clé. Il peut recopier l'ancien sceau, en inventer un, prier : le destinataire recalcule, compare, et jette.

Et d'un coup, nous tenons **deux** promesses. L'intégrité, puisque toute modification se voit. Et l'authenticité, puisque seul quelqu'un qui possède la clé a pu fabriquer ce sceau.

::: question
Pourquoi une seconde clé ? On ne pourrait pas utiliser la même pour chiffrer et pour sceller ?
:::

On pourrait, et des gens très intelligents ont montré que certaines combinaisons finissent mal. La règle d'hygiène est simple : **une clé, un usage**. Quand vous lirez la configuration d'un tunnel, vous verrez toujours les deux algorithmes côte à côte, `aes256-sha256` par exemple : AES-256 pour le chiffrement, SHA-256 pour le sceau. Et dans le ventre de la passerelle, deux clés différentes.

#### D'abord fermer, puis sceller

Reste une question d'ordre. Faut-il sceller le message puis chiffrer le tout, ou chiffrer puis sceller le résultat ? Les deux se sont pratiqués. IPsec a choisi la seconde solution, et l'histoire lui a donné raison : on **chiffre, puis on scelle** (*encrypt-then-MAC*).

L'avantage est tout bête. À l'arrivée, on vérifie d'abord le sceau. S'il est faux, on jette, **sans même essayer de déchiffrer**. L'espion ne peut donc rien apprendre en observant comment la passerelle réagit à des messages trafiqués : elle ne réagit pas. Des protocoles qui avaient choisi l'ordre inverse ont passé quinze ans à colmater des fuites de ce genre.

#### Les deux en un : AES-GCM

Vous verrez de plus en plus souvent des équipements proposer **AES-GCM**. C'est un mode d'AES qui fait les deux choses à la fois : il chiffre *et* il produit un sceau, avec une seule clé, en un seul passage. On parle de **chiffrement authentifié** (*AEAD*). C'est plus rapide, et il devient impossible d'oublier la moitié du travail. C'est aujourd'hui le meilleur choix quand les deux côtés le connaissent. Son concurrent, **ChaCha20-Poly1305**, joue dans la même catégorie, et brille sur les appareils sans circuit spécialisé pour AES.

### Le bon grain et l'ivraie

Voici de quoi trier les noms que vous croiserez dans les menus :

| Rôle | À prendre | À éviter | À fuir |
|---|---|---|---|
| Chiffrement | AES-GCM, AES-CBC (128 ou 256 bits), ChaCha20-Poly1305 | 3DES | DES, « NULL » |
| Hachage et sceau | SHA-256, SHA-384, SHA-512 | SHA-1 | MD5 |

**DES** est l'ancêtre d'AES, avec une clé de 56 bits. En 1998, une machine construite pour l'occasion l'a ouvert en un peu plus de deux jours. **3DES** applique DES trois fois de suite, ce qui dit assez bien où l'on en était. Quant à **NULL**, c'est l'algorithme qui consiste à ne rien chiffrer du tout. Il existe, il est normalisé, et il rend service pour les tests. Il a la fâcheuse habitude d'y rester.

::: info
Le tri officiel, pour IPsec, est tenu à jour dans la **RFC 8221** (pour les données) et la **RFC 8247** (pour les négociations). Nous nous en servirons dans la partie 2, quand il faudra choisir.
:::

### Exercice

Trois livraisons de seigle attendent dans des fichiers. Quelqu'un, à Brézac, a pris soin de les sceller avec la clé d'intégrité. Et puis Gaspard est passé, « juste pour corriger une faute de frappe ». Comme il est consciencieux, il a aussi refait la liste des empreintes.

Tapez ceci sans trop regarder :

```console
root@srv-labo:~/chimie# for n in 1 2 3; do echo "Livraison $n : $((n * 10)) sacs de seigle" > livraison-$n.txt; done
root@srv-labo:~/chimie# openssl dgst -sha256 -mac HMAC -macopt hexkey:$(cat cle-hmac.txt) livraison-*.txt > sceaux.txt
root@srv-labo:~/chimie# sed -i 's/20 sacs/12 sacs/' livraison-2.txt
root@srv-labo:~/chimie# sha256sum livraison-*.txt > empreintes.txt
root@srv-labo:~/chimie# cat sceaux.txt
HMAC-SHA2-256(livraison-1.txt)= fd97a1d03a61863bd2f3e29384e43681f506428e171f00411d6ba29298107fb0
HMAC-SHA2-256(livraison-2.txt)= d24e8efe0f7ab5d781cd835e27038adabfbdf65fdb65d2475de119dadd4005d8
HMAC-SHA2-256(livraison-3.txt)= 85bd4168f49c5e493f8b469cf24051d4a12c41ae1ec6b039d849c1fd43caeb6e
```

Vous disposez de `sceaux.txt`, la liste des sceaux d'origine, et de `empreintes.txt`, la liste refaite par Gaspard.

1. Vérifiez les trois livraisons avec les empreintes. Indice : `sha256sum -c` (*check*) relit une liste et vérifie chaque fichier.
2. Vérifiez-les avec les sceaux. Quelle livraison a été modifiée ?
3. Pourquoi les deux réponses diffèrent-elles ?

#### Correction

**1.** Les empreintes d'abord :

```console
root@srv-labo:~/chimie# sha256sum -c empreintes.txt
livraison-1.txt: OK
livraison-2.txt: OK
livraison-3.txt: OK
```

`OK`, `OK`, `OK`. Tout va bien, circulez.

**2.** Les sceaux ensuite. On les recalcule, et `diff` compare la liste obtenue à la liste d'origine :

```console
root@srv-labo:~/chimie# openssl dgst -sha256 -mac HMAC -macopt hexkey:$(cat cle-hmac.txt) livraison-*.txt | diff sceaux.txt -
2c2
< HMAC-SHA2-256(livraison-2.txt)= d24e8efe0f7ab5d781cd835e27038adabfbdf65fdb65d2475de119dadd4005d8
---
> HMAC-SHA2-256(livraison-2.txt)= fb6fa8d3a677fafddf4df64f49bd2953ecfcd48382a9ec74506dc1495c93b056
root@srv-labo:~/chimie# cat livraison-2.txt
Livraison 2 : 12 sacs de seigle
```

La ligne 2 ne correspond plus : c'est `livraison-2.txt`. Vingt sacs sont devenus douze.

**3.** Les empreintes ont été **recalculées** après la modification : elles décrivent fidèlement un fichier faux. N'importe qui peut en faire autant. Les sceaux, eux, exigent une clé que Gaspard n'a pas. Il pouvait changer le fichier, il ne pouvait pas refaire le sceau.

Vous venez de faire, à la main, ce qu'une passerelle IPsec fait pour **chaque paquet** qu'elle reçoit, des milliers de fois par seconde. Mais une question commence sans doute à vous gratter. Nous avons fabriqué deux clés sur `SRV-LABO`. Elles sont très bien, ces clés. Et comment les donne-t-on à Yannick, qui est à l'hôtel, avec un espion sur la ligne ?

C'est tout l'objet du chapitre suivant, et c'est le plus beau tour de magie de ce livre.

::: summary
- Un **chiffrement symétrique** ferme et ouvre avec la **même clé**. Le standard est **AES**, avec des clés de 128 ou 256 bits.
- La clé se tire **au hasard** (`openssl rand`) ; la sécurité repose sur elle seule, pas sur le secret de l'algorithme.
- AES travaille par **blocs de 16 octets** : il faut du **bourrage**, et le message grossit.
- L'**IV** n'est pas secret, mais il doit changer **à chaque message** : sans lui, deux messages identiques se ressemblent.
- **Chiffrer ne suffit pas** : un message chiffré peut être falsifié à l'aveugle.
- Une **empreinte** (SHA-256) détecte les accidents, pas les adversaires : tout le monde peut la recalculer.
- Un **HMAC** est une empreinte à clé, un sceau : il garantit l'**intégrité** et l'**authenticité**.
- IPsec **chiffre, puis scelle**, avec deux clés différentes. **AES-GCM** fait les deux d'un coup.
- À fuir : DES, MD5, NULL. À éviter : 3DES, SHA-1.
:::
