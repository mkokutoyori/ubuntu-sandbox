## L'empreinte

— Une meule, ça se reconnaît, dit Anselme. Au son. Je tape dessus avec le marteau, et j'entends si quelqu'un l'a ouverte.

Nous allons fabriquer le marteau. En informatique, il s'appelle une **fonction de hachage**, et ce qu'elle rend s'appelle une **empreinte** (ou *hash*, ou *condensat*).

### Taper sur un fichier

Sur `PC-ADMIN`, préparons un atelier et une étiquette :

```console
root@pc-admin:~# mkdir -p /root/atelier && cd /root/atelier
root@pc-admin:~/atelier# echo 'Meule 1187, Combelune, 12 mois, affineur Anselme' > etiquette.txt
root@pc-admin:~/atelier# sha256sum etiquette.txt
c16d795670bc85afecc305270417b1eb8477caaa20b97ef1f8581ac72f763f43  etiquette.txt
```

`sha256sum` a lu le fichier, et a rendu 64 caractères hexadécimaux, soit 256 bits. Changeons maintenant un seul chiffre, 12 mois en 18 :

```console
root@pc-admin:~/atelier# sed 's/12 mois/18 mois/' etiquette.txt > falsifiee.txt
root@pc-admin:~/atelier# sha256sum falsifiee.txt
3db37aa95f7d5505be779123fe3690980441384e6ba9e6d1017622030ab230af  falsifiee.txt
```

Comparez les deux empreintes. Elles n'ont rien à voir. Pas « un peu différentes » : **sans aucun rapport**. Un chiffre modifié, et le son du marteau change complètement.

Une bonne fonction de hachage a quatre propriétés. Prenez le temps de les lire, tout le livre repose dessus :

1. **Elle est déterministe.** Le même fichier donne toujours la même empreinte, chez vous, chez moi, dans dix ans.
2. **Elle a une taille fixe.** 256 bits, que l'on hache un mot ou un film.
3. **Elle est à sens unique.** De l'empreinte, on ne remonte pas au fichier. C'est un hachoir : on n'a jamais vu personne refaire un bœuf à partir d'un steak haché.
4. **Elle résiste aux collisions.** Personne ne sait fabriquer deux fichiers différents qui ont la même empreinte.

Vérifions la deuxième sur un gros morceau, le programme `openssl` lui-même :

```console
root@pc-admin:~/atelier# ls -lh /usr/bin/openssl | awk '{print $5}'
978K
root@pc-admin:~/atelier# sha256sum /usr/bin/openssl
7fc6b80a16d6dc8800ac50935126704647260dfe2ed390d958764542868327d6  /usr/bin/openssl
```

Près d'un mégaoctet, et toujours 64 caractères.

::: question
Si les empreintes ont une taille fixe et que les fichiers sont en nombre infini, il y a forcément deux fichiers qui ont la même, non ?
:::

Bien vu ! Il en existe même une infinité. Mais « il en existe » et « on sait en trouver une » sont deux choses très différentes. Pour trouver par hasard une collision de SHA-256, il faudrait essayer de l'ordre de 2¹²⁸ fichiers. Pour donner une idée : toutes les machines qui fabriquent des bitcoins, les plus rapides du monde à ce petit jeu, y passeraient un temps comparable à **l'âge de l'univers**. Et il faudrait encore ranger quelque part toutes les empreintes déjà vues.

### Monter la garde

Une empreinte sert d'abord à surveiller. On la note, et plus tard on recompte :

```console
root@pc-admin:~/atelier# sha256sum etiquette.txt > empreintes.sha256
root@pc-admin:~/atelier# sha256sum -c empreintes.sha256
etiquette.txt: OK
root@pc-admin:~/atelier# cp falsifiee.txt etiquette.txt
root@pc-admin:~/atelier# sha256sum -c empreintes.sha256
etiquette.txt: FAILED
sha256sum: WARNING: 1 computed checksum did NOT match
```

La deuxième vérification, faite après avoir glissé la fausse étiquette à la place de la vraie, répond `FAILED`. Remettons les choses en ordre :

```console
root@pc-admin:~/atelier# sed -i 's/18 mois/12 mois/' etiquette.txt
root@pc-admin:~/atelier# sha256sum -c empreintes.sha256
etiquette.txt: OK
```

`OK` de nouveau. L'empreinte ne garde aucune trace du passé : elle juge le contenu, et rien d'autre.

::: warning
Une empreinte prouve que le fichier n'a pas changé **depuis qu'on a noté l'empreinte**. Si le Faussaire peut remplacer le fichier *et* la note, il a gagné. Un site qui publie un logiciel et son empreinte sur la même page vous protège d'un téléchargement abîmé, pas d'un pirate installé sur le site.
:::

### Les anciennes gloires

`sha256sum` a des cousins. Certains sont plus costauds, d'autres sont à la retraite :

```console
root@pc-admin:~/atelier# md5sum etiquette.txt
75c2ccbf2695fc2183df4b58864042a0  etiquette.txt
root@pc-admin:~/atelier# sha1sum etiquette.txt
6d7f71cad3d69f931166dea575ec4693d3d4241f  etiquette.txt
root@pc-admin:~/atelier# sha384sum etiquette.txt
7cbaa931ed8f2eb7f663c077e2dd2585e4c77e10b6f04b4be632f50cc042610709c9b54da0b75c1b39ce8f1761eda6b6  etiquette.txt
```

| Fonction | Taille | État |
| --- | --- | --- |
| MD5 | 128 bits | cassée : on fabrique des collisions en quelques secondes |
| SHA-1 | 160 bits | cassée : première collision publiée en 2017 |
| SHA-256 | 256 bits | la référence d'aujourd'hui |
| SHA-384 | 384 bits | la même famille, avec plus de marge |

« Cassée » n'est pas une façon de parler. En 2008, des chercheurs ont utilisé des collisions MD5 pour obtenir d'une véritable autorité de certification une signature qui valait aussi pour **leur** fausse autorité. En 2012, le logiciel espion Flame se faisait passer pour une mise à jour de Microsoft par la même voie. Si vous rencontrez MD5 ou SHA-1 dans une signature de certificat, ne vous demandez pas si c'est grave. C'est grave.

### L'empreinte avec un secret dedans

Une empreinte ordinaire peut être recalculée par tout le monde, faussaire compris. Il existe une variante dans laquelle on mélange un secret au fichier, le **HMAC** :

```console
root@pc-admin:~/atelier# openssl dgst -sha256 -hmac 'cave-numero-3' etiquette.txt
HMAC-SHA2-256(etiquette.txt)= c38761c3d2d494acf5a91be6425b5d768a370f9bbb17dde387c599da50e2936e
root@pc-admin:~/atelier# openssl dgst -sha256 -hmac 'cave-numero-4' etiquette.txt
HMAC-SHA2-256(etiquette.txt)= 5e0190891f387e17fb4b14b231dc94ff8a314cecb273c73fc68f65bf58a533d0
```

Même fichier, deux secrets, deux résultats. Celui qui ne connaît pas `cave-numero-3` ne peut pas calculer le premier. Voilà qui protège contre le Faussaire… à condition que les deux côtés connaissent le secret.

::: question
Et donc le client doit avoir le secret pour vérifier ?
:::

Oui. Et s'il a de quoi vérifier, il a de quoi fabriquer. Un HMAC prouve « cela vient de quelqu'un qui connaît le secret », pas « cela vient d'Anselme ». Entre deux serveurs qui se connaissent, c'est parfait (TLS s'en sert à chaque connexion). Pour convaincre quarante mille clients, non.

Il nous faut un secret que l'on n'a pas besoin de partager. Tournez la page.

::: summary
- Une **fonction de hachage** transforme n'importe quel fichier en une **empreinte** de taille fixe. Un caractère modifié, et l'empreinte n'a plus aucun rapport.
- On ne remonte pas de l'empreinte au fichier, et on ne sait pas fabriquer deux fichiers de même empreinte. Quand on sait, la fonction est **cassée** : MD5 et SHA-1 le sont.
- `sha256sum fichier` calcule ; `sha256sum -c liste` vérifie.
- Un **HMAC** est une empreinte mélangée à un secret. Qui peut le vérifier peut aussi le fabriquer.
:::
