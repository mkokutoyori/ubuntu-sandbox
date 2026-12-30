## Signer

Au chapitre précédent, tout le monde pouvait fermer la boîte, et une seule personne pouvait l'ouvrir. Retournons l'idée comme une crêpe : et si une seule personne pouvait **fabriquer** quelque chose, que tout le monde pourrait **vérifier** ?

C'est la définition d'une signature.

### Anselme signe l'étiquette

```console
root@pc-admin:~/atelier# openssl dgst -sha256 -sign anselme.key -out etiquette.sig etiquette.txt
root@pc-admin:~/atelier# ls -l etiquette.sig | awk '{print $5, $9}'
71 etiquette.sig
root@pc-admin:~/atelier# openssl dgst -sha256 -verify anselme.pub -signature etiquette.sig etiquette.txt
Verified OK
```

Que s'est-il passé ?

1. `openssl dgst -sha256` a calculé l'empreinte de l'étiquette. On ne signe jamais le fichier lui-même, on signe son empreinte : elle est petite, et elle résume tout.
2. `-sign anselme.key` a transformé cette empreinte avec la clé **privée** d'Anselme. Le résultat, `etiquette.sig`, fait environ 70 octets.
3. `-verify anselme.pub` a refait le chemin avec la clé **publique**. `Verified OK`.

<figure><img src="figures/signature.svg" alt="Anselme calcule l'empreinte et la signe avec sa clé privée ; le client recalcule l'empreinte et la vérifie avec la clé publique"/><figcaption>Signer avec la privée, vérifier avec la publique</figcaption></figure>

Présentons maintenant la même signature avec l'étiquette falsifiée :

```console
root@pc-admin:~/atelier# openssl dgst -sha256 -verify anselme.pub -signature etiquette.sig falsifiee.txt
Verification failure
```

Et la bonne étiquette, mais avec la clé publique d'Inès :

```console
root@pc-admin:~/atelier# openssl dgst -sha256 -verify ines.pub -signature etiquette.sig etiquette.txt
Verification failure
```

Deux échecs, pour deux raisons différentes. La signature lie ensemble **un contenu précis** et **une clé précise**. Changez l'un ou l'autre, elle tombe.

::: question
C'est mieux qu'un HMAC, alors ?
:::

C'est la différence qui change tout. Pour vérifier un HMAC, il faut le secret, et qui a le secret peut signer. Ici, le vérificateur n'a que la clé publique, avec laquelle il **ne peut rien fabriquer**. Quarante mille clients peuvent vérifier, un seul homme peut signer.

Une conséquence importante porte un nom d'avocat, la **non-répudiation** : si la signature est bonne, c'est que la clé privée d'Anselme a servi. Il ne peut pas prétendre que c'était vous.

— Sauf si on m'a volé ma clé, dit Anselme.

Exactement. Sauf si. Nous y consacrerons une partie entière.

### Signer deux fois la même chose

Une curiosité, qui surprend toujours. Demandons à Anselme de signer une seconde fois la même étiquette :

```console
root@pc-admin:~/atelier# openssl dgst -sha256 -sign anselme.key -out seconde.sig etiquette.txt
root@pc-admin:~/atelier# cmp -s etiquette.sig seconde.sig || echo differentes
differentes
root@pc-admin:~/atelier# openssl dgst -sha256 -verify anselme.pub -signature seconde.sig etiquette.txt
Verified OK
```

Deux signatures **différentes**, toutes deux valables. C'est normal : l'algorithme des courbes elliptiques, ECDSA, tire un nombre au hasard à chaque signature. N'essayez donc jamais de vérifier une signature en la comparant à une autre. On la vérifie avec la clé publique, un point c'est tout. Sa taille aussi varie d'un octet ou deux, selon le tirage.

Ce nombre a l'air d'un détail. Il doit pourtant rester secret, et ne servir **qu'une fois**. Sony employait toujours le même pour signer les logiciels de sa console PlayStation 3. En décembre 2010, un groupe de passionnés compara deux signatures, posa une petite équation, et en sortit la clé privée. Aucun mur percé, aucun mot de passe deviné : seulement un hasard qui n'en était pas un.

::: remember
La cryptographie tombe rarement par ses mathématiques. Elle tombe par ce qu'il y a autour : un hasard trop pauvre, une clé mal rangée, une vérification oubliée.
:::

### Ce qu'une signature ne fait pas

Une signature **ne cache rien**. L'étiquette circule en clair, à côté de sa signature. Signer et chiffrer sont deux gestes différents, que l'on combine quand on a besoin des deux :

| Geste | Avec quelle clé | Qui peut faire l'inverse | Ce que l'on obtient |
| --- | --- | --- | --- |
| chiffrer | la **publique** du destinataire | le destinataire seul | le secret |
| signer | la **privée** de l'auteur | n'importe qui vérifie | l'origine et l'intégrité |

Relisez ce tableau jusqu'à ce qu'il soit évident. C'est la confusion numéro un, y compris chez des gens qui en font leur métier.

::: warning
Une signature ne dit pas non plus **quand** elle a été faite. Rien n'empêche Anselme de signer aujourd'hui une étiquette datée de l'an dernier. Pour dater, il faut encore un tiers de confiance, et ce sera le chapitre 31.
:::

### Le vocabulaire des signatures

Dans les certificats, vous lirez des noms composés. Ils disent toujours deux choses, la fonction de hachage et l'algorithme de clé :

- `ecdsa-with-SHA256` : empreinte SHA-256, signée avec une clé à courbe elliptique. Celle que nous venons de faire.
- `sha256WithRSAEncryption` : la même chose avec RSA. Le mot *encryption* est un malentendu historique, on signe bel et bien.
- `sha1WithRSAEncryption` : une raison de s'inquiéter.

::: summary
- Signer, c'est transformer l'**empreinte** d'un fichier avec sa clé **privée**. Vérifier se fait avec la clé **publique**.
- Une signature lie un contenu à une clé. Un octet modifié ou une autre clé, et elle tombe.
- Elle ne cache rien et ne date rien.
- `openssl dgst -sha256 -sign cle.key` signe ; `-verify cle.pub -signature fichier.sig` vérifie.
:::
