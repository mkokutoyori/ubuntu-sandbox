## L'ordinateur qui n'existe pas encore

Toutes nos clés reposent sur un pari : certains calculs sont faciles dans un sens, et désespérants dans l'autre. Multiplier deux grands nombres premiers prend un instant. Retrouver ces deux nombres à partir du résultat prendrait plus que l'âge de l'univers.

En 1994, le mathématicien Peter Shor a démontré qu'un **ordinateur quantique** assez puissant gagnerait ce pari en quelques heures. RSA tomberait. Les courbes elliptiques aussi.

Cet ordinateur n'existe pas. Ceux d'aujourd'hui sont loin du compte. Personne ne sait s'il viendra dans dix ans, dans trente, ou jamais.

::: question
Alors pourquoi en parler dans un livre pratique ?
:::

Pour deux raisons, et la première ne peut pas attendre.

### Voler aujourd'hui, lire demain

Le Faussaire enregistre ce soir une conversation chiffrée. Il n'y comprend rien. Il la **range**. Dans quinze ans, l'ordinateur arrive : il ressort le disque et lit tout.

Si le secret vaut encore quelque chose dans quinze ans, il est donc **déjà** en danger. Un prix de fromage, non. Un dossier médical, un brevet, un secret d'État, oui.

Pour les signatures, c'est différent. Forger dans quinze ans une signature d'aujourd'hui n'ouvre pas une session d'aujourd'hui. Il y a moins d'urgence. Mais une **racine** vit vingt ans, et on ne la change pas en un après-midi : le chapitre 29 vous l'a appris.

::: remember
L'échange de clés d'abord, car on enregistre dès maintenant. Les signatures ensuite, en commençant par ce qui vit le plus longtemps.
:::

### Ce qui tient et ce qui tombe

| Outil | Face à un ordinateur quantique |
|---|---|
| RSA, ECDSA, ECDH, Ed25519 | **cassés** |
| AES-256 | tient |
| SHA-256, SHA-384 | tiennent |

Les empreintes et le chiffrement symétrique résistent. Il « suffit » donc de remplacer les paires de clés.

En août 2024, l'institut américain NIST a publié les premières normes :

- **ML-KEM** (FIPS 203), pour se mettre d'accord sur une clé ;
- **ML-DSA** (FIPS 204), pour signer ;
- **SLH-DSA** (FIPS 205), pour signer aussi, en ne s'appuyant **que** sur des empreintes.

### Signer avec des empreintes, vraiment ?

La troisième intrigue. Peut-on signer sans aucune mathématique savante ? Oui, et vous allez le faire en trois commandes. L'idée est de Leslie Lamport, en 1979.

Demain, Blanche doit répondre « oui » ou « non » à une offre. Elle veut que personne ne puisse répondre à sa place. Elle tire **deux** secrets au hasard, un par réponse, et publie leurs empreintes :

```console
root@pc-admin:~/atelier# for r in oui non; do
  openssl rand -hex 32 > secret-$r
  openssl dgst -sha256 -r secret-$r | cut -c 1-64 > public-$r
done
root@pc-admin:~/atelier# echo "oui : $(cat public-oui)"; echo "non : $(cat public-non)"
oui : 1a85fa345dd805338caea7c56931ae7f6f70c29f9f734ec1394158e73aed96a4
non : 32e1c31ac1a47fe821acd826c81a3d12fa38b8ad15f11c4c172d1a9eb52e6465
```

Ces deux lignes sont sa **clé publique**. Elles ne révèlent rien : une empreinte ne se remonte pas.

Le lendemain, elle répond « oui ». Pour signer, elle **dévoile** le secret du oui :

```console
root@pc-admin:~/atelier# cat secret-oui
ec8f1a4346ef51c9fbeae45c1108ed89a189fa7b0e5a97cc5bfe940b4f1ec8db
```

Sa cliente vérifie :

```console
root@pc-client:~/achats# echo ec8f1a4346ef51c9fbeae45c1108ed89a189fa7b0e5a97cc5bfe940b4f1ec8db | openssl dgst -sha256 -r | cut -c 1-64
1a85fa345dd805338caea7c56931ae7f6f70c29f9f734ec1394158e73aed96a4
root@pc-client:~/achats# echo 1a85fa345dd805338caea7c56931ae7f6f70c29f9f734ec1394158e73aed96a4
1a85fa345dd805338caea7c56931ae7f6f70c29f9f734ec1394158e73aed96a4
```

Les deux lignes sont identiques. Seule Blanche pouvait connaître ce secret, donc c'est elle qui a parlé. Et le Faussaire, qui voudrait transformer ce oui en non, devrait trouver l'autre secret. Il n'a que son empreinte.

::: question
Et si Blanche veut signer une seconde fois ?
:::

Il lui faut d'autres secrets : ceux-ci ont servi. C'est la faiblesse du procédé, **une clé, une signature**. SLH-DSA réunit un nombre immense de ces petites clés sous un arbre de Merkle, celui du chapitre 39, et une seule empreinte, en haut, sert de clé publique. Vous connaissiez déjà toutes les pièces.

### Le prix à payer

Pourquoi ne pas avoir tout changé hier ? À cause de la taille. Mesurons ce que nous avons :

```console
root@srv-ac:~/emettrice# echo essai > /tmp/essai
root@srv-ac:~/emettrice# echo "cle publique : $(openssl pkey -in private/ocsp.key -pubout -outform DER | tail -c 65 | wc -c) octets"
cle publique : 65 octets
root@srv-ac:~/emettrice# echo "signature    : $(openssl dgst -sha256 -sign private/ocsp.key /tmp/essai | wc -c) octets"
signature    : 71 octets
root@srv-ac:~/emettrice# echo "certificat   : $(openssl x509 -in boutique.crt -outform DER | wc -c) octets"
certificat   : 826 octets
root@srv-ac:~/emettrice# rm /tmp/essai
```

Et comparons :

| | Clé publique | Signature |
|---|---|---|
| ECDSA P-256 (la nôtre) | 65 octets | environ 70 octets |
| ML-DSA-44 | 1 312 octets | 2 420 octets |
| ML-DSA-65 | 1 952 octets | 3 309 octets |

Dans une poignée de main, on envoie plusieurs certificats, donc plusieurs clés **et** plusieurs signatures. On passe de deux kilo-octets à une bonne quinzaine. Sur une fibre, cela ne se sent pas. Sur un capteur au fond d'un alpage, si.

### Où en est-on ?

L'échange de clés a déjà basculé, sans bruit. Les navigateurs récents et OpenSSL, depuis sa version 3.5, proposent un échange **hybride** : l'ancien X25519 et le nouveau ML-KEM, ensemble. Il faut casser les **deux** pour lire. Si le nouveau, encore jeune, révélait une faiblesse, l'ancien protégerait toujours.

Pour les certificats, on avance plus lentement : il faut que les autorités, les magasins d'ancres, les coffres matériels et les vieux clients suivent tous.

Notre laboratoire, avec OpenSSL 3.0, ne connaît pas ces algorithmes. Votre prochain serveur, si.

### Y a-t-il une date ?

Oui, et elle est récente. Fin octobre 2026, le NIST américain a publié la version définitive de son calendrier (*NIST IR 8547*) :

| Échéance | RSA, Diffie-Hellman et courbes elliptiques, **quelle que soit la taille** |
|---|---|
| après 2030 | déconseillés : ce qui les emploie encore doit savoir pourquoi |
| après 2035 | interdits |

Ce calendrier s'impose aux administrations américaines. Personne n'ira contrôler une fruitière du Jura. Mais il décide de ce que les fabricants vendront, de ce que les navigateurs accepteront, et donc, un jour, de ce que vous pourrez utiliser.

Faites le calcul avec nos dates. Notre racine R1 vit jusqu'en décembre 2046, sur une courbe P-384 : **elle ne finira pas sa vie**. Ce n'est pas une erreur, personne ne pouvait la faire autrement avec les outils de ce laboratoire. Mais sa remplaçante est désormais une ligne du calendrier, et vous savez déjà comment on s'y prend : c'est le chapitre 29.

### Que fait la Fruitière ?

Pas grand-chose, mais **aujourd'hui** :

1. **Savoir où sont ses clés.** L'inventaire du chapitre 35, avec une colonne de plus : l'algorithme.
2. **Pouvoir en changer.** Une maison où l'on renouvelle tout seul, tous les mois, change d'algorithme en modifiant une ligne. On appelle cela l'**agilité cryptographique**, et vous l'avez depuis le chapitre 37.
3. **Mettre à jour** ses serveurs, pour profiter de l'échange hybride.
4. **Ne pas acheter de miracle.** Un vendeur vous propose « du chiffrement quantique » ? Demandez-lui le numéro de la norme.

::: audit
- L'inventaire donne-t-il l'algorithme et la taille de chaque clé ?
- Quels secrets doivent encore en être dans quinze ans ? Voyagent-ils sur un réseau que d'autres peuvent enregistrer ?
- Combien de temps faudrait-il pour changer d'algorithme **partout** ? Qui l'a essayé ?
- Le prochain matériel acheté pour dix ans saura-t-il apprendre de nouveaux algorithmes ?
:::

::: summary
- Un grand ordinateur quantique casserait RSA et les courbes. Il n'existe pas encore.
- L'urgence est l'**échange de clés**, parce que l'on enregistre aujourd'hui pour lire demain.
- ML-KEM, ML-DSA et SLH-DSA sont normalisés depuis août 2024.
- On peut signer avec de simples empreintes.
- La meilleure préparation est de savoir changer de clé **vite et sans bruit**.
:::
