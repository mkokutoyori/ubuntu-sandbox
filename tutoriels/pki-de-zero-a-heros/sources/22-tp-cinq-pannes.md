## TP : cinq pannes

Inès a un petit sourire. « J'ai monté cinq copies de la boutique, sur cinq ports. Elles sont toutes cassées. À toi. »

### Préparer le désordre

D'abord, il faut fabriquer les cinq pannes. Sur `SRV-AC`, on demande la phrase secrète une seule fois, sans l'afficher :

{{step:ch22-phrase}}

{{step:ch22-coulisses}}

::: info
Ne lisez pas trop ce script, il contient les réponses. Retenez seulement la technique : `read -rsp` lit une phrase sans l'afficher, `-passin env:PHRASE` la donne à `openssl` sans qu'elle apparaisse dans la liste des processus, et `unset` l'efface. C'est la moins mauvaise façon de signer dix certificats sans taper la phrase dix fois.
:::

Puis on livre et on installe, depuis `PC-ADMIN` et sur `SRV-WEB` :

{{step:ch22-coulisses-web}}

{{step:ch22-coulisses-sites}}

### L'énoncé

Depuis `PC-CLIENT`, les ports 8441 à 8445 refusent tous de répondre. Pour chacun :

1. quel est le **message** exact ?
2. quelle **commande** montre la cause ?
3. que faut-il **réparer**, et chez qui : au serveur, au guichet, ou chez le client ?

Interdiction d'utiliser `-k`. Cherchez, puis revenez.

### Les symptômes

{{step:ch22-symptomes}}

Cinq messages différents. C'est une excellente nouvelle : en matière de certificats, **le message dit presque toujours la vérité**. Encore faut-il le lire en entier au lieu de cliquer.

### Le diagnostic

{{step:ch22-voir}}

`voir` est une petite fonction qui montre ce que le serveur présente ; on verse le résultat dans `openssl x509` pour poser une question précise.

**8441, `certificate has expired`.** Les dates parlent toutes seules : terminé depuis le 30 novembre. *Réparation : au guichet, un nouveau certificat.* Et une question plus gênante : pourquoi personne ne l'a vu venir ? (Chapitre 35.)

**8442, `no alternative certificate subject name matches target host name`.** Le certificat est pour `boutik`, avec un k. Quelqu'un a tapé trop vite, et quelqu'un d'autre a signé sans lire. *Réparation : une nouvelle demande, avec le bon nom.* On ne corrige pas un certificat, on en refait un.

**8443, `unable to get local issuer certificate`.** Un seul `BEGIN` : le serveur a oublié l'intermédiaire. *Réparation : sur le serveur, le fichier avec la chaîne.* Le certificat, lui, est bon.

**8444, `unsupported certificate purpose`.** Le métier est `TLS Web Client Authentication` : c'est une carte de personne, signée avec le mauvais profil. *Réparation : au guichet, avec `-extensions serveur`.*

**8445, `self-signed certificate in certificate chain`.** La chaîne est complète, mais elle mène à une certaine `AC de test`, que personne ne connaît. Un certificat d'essai est arrivé en production. *Réparation : sur le serveur, le vrai certificat.* Et surtout **pas** chez le client, en installant l'AC de test dans son magasin.

| Le message dit | Traduction | On répare |
| --- | --- | --- |
| `certificate has expired` | trop vieux | au guichet |
| `certificate is not yet valid` | trop jeune, ou horloge fausse | l'horloge |
| `no alternative … name matches` | ce n'est pas ce nom-là | au guichet |
| `unable to get local issuer certificate` | il manque un maillon | sur le serveur, en général |
| `unsupported certificate purpose` | mauvais métier | au guichet |
| `self-signed certificate` | signé par lui-même | sur le serveur |
| `self-signed certificate in certificate chain` | racine inconnue | cela dépend : mauvaise chaîne, ou racine à distribuer |

::: question
Le dernier et le quatrième se ressemblent. Comment les distinguer ?
:::

`unable to get local issuer` : je remonte, et il me **manque** quelqu'un. `self-signed in chain` : je remonte jusqu'en haut, je trouve bien une racine, mais **je ne la connais pas**. Dans le premier cas, le serveur n'en a pas assez montré. Dans le second, il a tout montré, et cela ne m'a pas convaincu.

### Une sixième panne, pour la route

En réparant 8441, Inès remplace le certificat, et oublie la clé :

{{step:ch22-mauvaise-cle}}

`key values mismatch` : le certificat et la clé ne forment pas une paire. Celle-ci ne parvient jamais au client, puisque Nginx refuse la configuration. Voilà pourquoi on tape **toujours** `nginx -t` avant de recharger. Vous connaissez déjà le test qui dit quelle clé va avec quel certificat : c'est la dernière commande du chapitre 10.

### Réparer

Les cinq sites sont des copies de la boutique, et nous avons déjà un bon certificat pour ce nom :

{{step:ch22-reparer}}

{{step:ch22-bilan}}

Cinq fois 200. On range :

{{step:ch22-nettoyer}}

::: warning
Notre registre, lui, garde la trace de quatre certificats de plus, faits pour cet exercice, dont les clés ont traîné sur trois machines. L'un est déjà périmé. Les trois autres sont valides, signés par notre autorité, et deux d'entre eux portent le nom de la boutique. Que fait-on d'un certificat dont on ne veut plus ? C'est exactement le sujet de la partie suivante.
:::

::: summary
- La méthode : lire le **message** en entier, regarder ce que le serveur **présente** (`s_client -showcerts`), poser **une** question à la fois (`x509 -noout -dates`, `-ext …`).
- Un certificat ne se corrige pas : on en émet un autre.
- `nginx -t` avant chaque `reload`.
- On ne répare jamais une chaîne inconnue en faisant confiance à n'importe qui.
:::
