## Deux clés

Dans le coffre de la cave, il y a la recette du Combelune. Blanche veut l'envoyer au chalet d'alpage. Elle a pensé à une enveloppe. Anselme a pensé à y aller à pied. Nous allons chiffrer.

### Une seule clé : le chiffrement symétrique

```console
root@pc-admin:~/atelier# echo 'La recette du Combelune : 480 litres de lait cru, 33 degres, 12 mois de cave.' > recette.txt
root@pc-admin:~/atelier# openssl enc -aes-256-cbc -pbkdf2 -k 'Trois-vaches-rousses' -in recette.txt -out recette.enc
root@pc-admin:~/atelier# head -c 48 recette.enc | xxd
00000000: 5361 6c74 6564 5f5f 1512 d42e a293 cfc4  Salted__........
00000010: adfd 5776 51eb a4ff 96fc 8996 3f04 19ab  ..WvQ.......?...
00000020: b75c 00ed 6f75 64b7 4bca 91ac 88bd 1462  .\..oud.K......b
```

La première ligne a écrit la recette, la deuxième l'a chiffrée, la troisième montre le résultat : après le mot `Salted__`, du bruit. Détaillons la commande, c'est notre premier vrai contact avec `openssl` :

- `enc` : chiffrer un fichier ;
- `-aes-256-cbc` : avec l'algorithme **AES**, le standard mondial, et une clé de 256 bits ;
- `-pbkdf2` : fabriquer cette clé à partir d'un mot de passe, en y passant du temps exprès pour décourager ceux qui en essaient des millions ;
- `-k` : le mot de passe.

Pour déchiffrer, on ajoute `-d`, et il faut **le même** mot de passe :

```console
root@pc-admin:~/atelier# openssl enc -d -aes-256-cbc -pbkdf2 -k 'Trois-vaches-rousses' -in recette.enc
La recette du Combelune : 480 litres de lait cru, 33 degres, 12 mois de cave.
root@pc-admin:~/atelier# openssl enc -d -aes-256-cbc -pbkdf2 -k 'Trois-vaches-noires' -in recette.enc -out rate.txt
bad decrypt
40F7DAB5E67F0000:error:1C800064:Provider routines:ossl_cipher_unpadblock:bad decrypt:../providers/implementations/ciphers/ciphercommon_block.c:124:
```

`bad decrypt` : avec des vaches noires, la porte reste fermée.

C'est rapide, c'est solide, et cela porte le nom de chiffrement **symétrique** : la même clé ferme et ouvre. Son défaut saute aux yeux. Comment le chalet connaît-il `Trois-vaches-rousses` ? Il a fallu le lui dire. Et si l'on dispose d'un moyen sûr de lui dire le mot de passe, autant lui dire la recette.

### Chiffrer ne protège pas des coups de tournevis

Le facteur ne peut pas lire la recette. Peut-il l'**abîmer** ? Remplaçons quatre octets au milieu du fichier chiffré, sans connaître le mot de passe, et déchiffrons :

```console
root@pc-admin:~/atelier# { head -c 40 recette.enc; printf XXXX; tail -c +45 recette.enc; } > abimee.enc
root@pc-admin:~/atelier# openssl enc -d -aes-256-cbc -pbkdf2 -k 'Trois-vaches-rousses' -in abimee.enc -out abimee.txt; echo "code $?"
code 0
root@pc-admin:~/atelier# tr -c '[:print:]\n' '?' < abimee.txt
La recette du Co?$??d???Z?"&?5DUtres de ???? cru, 33 degres, 12 mois de cave.
```

Regardez le code de retour : `0`. Pour `openssl`, tout va bien. Pourtant, un morceau de la recette est devenu du bruit, et quelques lettres un peu plus loin ont changé. Le bon mot de passe ouvre la porte, mais **personne ne dit que l'on a fouillé dans l'enveloppe**.

`cbc` est le nom de la manière dont AES enchaîne les blocs de 16 octets. Elle date d'une époque où l'on pensait surtout au secret. Les manières modernes, comme **GCM**, ajoutent une empreinte secrète, cousine du HMAC du chapitre 3 : un seul bit modifié, et le déchiffrement refuse. Vous les retrouverez dans TLS au chapitre 20. La commande `openssl enc`, elle, ne sait pas s'en servir : pour des fichiers importants, on ajoute une signature. C'est le chapitre suivant.

::: warning
Une seconde remarque sur nos commandes : un mot de passe écrit derrière `-k` est visible. Il reste dans l'historique du terminal, et les autres comptes de la machine peuvent le lire, pendant l'exécution, dans la liste des processus. Pour de vrai, on laisse `openssl` le demander, ou on le lit dans un fichier protégé, avec `-pass file:`.
:::

### Une boîte aux lettres

Imaginez une boîte aux lettres. Tout le monde peut y glisser une enveloppe : la fente est publique, elle donne sur la rue. Une seule personne peut l'ouvrir : celle qui a la petite clé.

Le chiffrement **asymétrique** est cette boîte. On fabrique **deux clés d'un coup**, liées par les mathématiques :

- la clé **publique**, la fente, que l'on distribue à qui la veut ;
- la clé **privée**, qui ne sort jamais de chez soi.

```console
root@pc-admin:~/atelier# openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out boite.key
...............+++++++++++++++++++++++++++
......................................................
root@pc-admin:~/atelier# openssl pkey -in boite.key -pubout -out boite.pub
root@pc-admin:~/atelier# ls -l boite.*
-rw------- 1 root root 2484 Jan  4 08:00 boite.key
-rw-r--r-- 1 root root  625 Jan  4 08:00 boite.pub
root@pc-admin:~/atelier# cat boite.pub
-----BEGIN PUBLIC KEY-----
MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAuSi6ptOQrASZYyGmdROn
t0YQkvEh1tVv2+x1UukQT9fjkrSgQJpmIL7WY/GV7XzlntF//COjYJTqvM4MQFM1
9aUtFn2N1lM68L4H6PCxVKvu9xJtFcNt97DFrpgfju1VDAtSRX6V8KiAQiFo5190
piYADK1jUjV1hlItO5olXwK0Kvf+ZRXWZbsheTJUInZCBeJDVa6rDHimuP+l1bZe
yrp41RvdbsGmnrWz2n51UsdItR4HUR2PQekx9vVqe8fIw9EicZReJ0r0dDhlNg9p
hIk8vPFj/y61BUdlzS5chvAkPoBtN3aZapNGWQFMB1ubPgYteL32oQqtYV1p0Xrc
sRIWFtxieHWvL/XPFgU/XHO++O8bCiU+YXWSzN3ItiaJSBJeiI9s3f42Mmd1KJk1
ikmyhlskFktYi7MsRAhUXdtDJp3l0eH4laa2Q6UMjom0TrUFdEIFy1CKFs7lApkd
nM1A1EebdnBnDnL2R4v5hsFpbg6KusIT2YSpqI42/aSnAgMBAAE=
-----END PUBLIC KEY-----
```

La première commande fabrique une paire **RSA** de 3 072 bits. Les points et les signes `+` sont le bruit que fait `openssl` en cherchant de grands nombres premiers. La deuxième commande extrait la partie publique : de la privée, on déduit toujours la publique. L'inverse est réputé impossible, et tout ce livre s'écroulerait s'il ne l'était pas.

Regardez les droits des fichiers : `boite.key` n'est lisible que par `root`. `boite.pub` est lisible par tous, et c'est très bien ainsi.

Écrivons à cette boîte aux lettres :

```console
root@pc-admin:~/atelier# echo 'Code de la cave : 7731' > code.txt
root@pc-admin:~/atelier# openssl pkeyutl -encrypt -pubin -inkey boite.pub -in code.txt -out code.enc
root@pc-admin:~/atelier# ls -l code.txt code.enc | awk '{print $5, $9}'
384 code.enc
23 code.txt
root@pc-admin:~/atelier# openssl pkeyutl -decrypt -inkey boite.key -in code.enc
Code de la cave : 7731
```

On chiffre avec la publique, on déchiffre avec la privée. Personne n'a échangé de mot de passe. Le facteur peut lire le fichier chiffré, le photocopier, l'encadrer : sans la clé privée, il n'en tirera rien.

::: question
Alors pourquoi ne chiffre-t-on pas tout comme cela ?
:::

Essayons avec un fichier un peu plus long :

```console
root@pc-admin:~/atelier# openssl pkeyutl -encrypt -pubin -inkey boite.pub -in /etc/services -out services.enc
Public Key operation error
4047BE455A7F0000:error:0200006E:rsa routines:ossl_rsa_padding_add_PKCS1_type_2_ex:data too large for key size:../crypto/rsa/rsa_pk1.c:129:
```

`data too large for key size`. RSA travaille sur de petits morceaux, et lentement. On ne met pas un piano dans une boîte aux lettres.

::: info
Combien, au juste ? La clé fait 384 octets, et il faut en réserver onze au minimum pour le **remplissage** (*padding*), du hasard glissé autour du message. Sans lui, chiffrer deux fois « oui » donnerait deux fois le même résultat, et le facteur devinerait vite. L'ancien remplissage, celui qu'`openssl` emploie ici par défaut (PKCS#1 v1.5), a causé vingt ans d'ennuis. Le moderne s'appelle **OAEP**, et se demande avec `-pkeyopt rsa_padding_mode:oaep`. Si on vous laisse le choix, prenez-le.
:::

### Le meilleur des deux mondes

L'astuce est d'utiliser la boîte aux lettres pour y glisser… une clé :

```console
root@pc-admin:~/atelier# openssl rand -out session.key 32
root@pc-admin:~/atelier# openssl enc -aes-256-cbc -pbkdf2 -pass file:session.key -in /etc/services -out services.enc
root@pc-admin:~/atelier# openssl pkeyutl -encrypt -pubin -inkey boite.pub -in session.key -out session.key.enc
root@pc-admin:~/atelier# ls -l /etc/services services.enc session.key.enc | awk '{print $5, $9}'
12813 /etc/services
12832 services.enc
384 session.key.enc
```

1. on tire au hasard une clé de 32 octets, la **clé de session** ;
2. on chiffre le gros fichier avec elle, en symétrique, à toute vitesse ;
3. on chiffre la clé de session avec la clé publique du destinataire ;
4. on envoie les deux.

Le destinataire ouvre la petite enveloppe avec sa clé privée, y trouve la clé de session, et ouvre la grande. Cela s'appelle le chiffrement **hybride**, et presque tout ce qui chiffre sur Internet fonctionne sur ce principe. Nous l'utiliserons tel quel pour le courrier, au chapitre 30.

### Des clés plus petites : les courbes elliptiques

RSA date de 1977. Depuis, on a trouvé d'autres mathématiques à sens unique, les **courbes elliptiques**, qui offrent la même solidité avec des clés bien plus courtes. Fabriquons une paire pour Inès et une pour Anselme :

```console
root@pc-admin:~/atelier# openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out ines.key
root@pc-admin:~/atelier# openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out anselme.key
root@pc-admin:~/atelier# openssl pkey -in ines.key -pubout -out ines.pub
root@pc-admin:~/atelier# openssl pkey -in anselme.key -pubout -out anselme.pub
root@pc-admin:~/atelier# wc -c boite.key ines.key boite.pub ines.pub
2484 boite.key
 241 ines.key
 625 boite.pub
 178 ines.pub
3528 total
```

`P-256` est le nom de la courbe. Comparez les tailles : 2 484 octets pour la clé RSA, 241 pour celle d'Inès. Et la plus petite est au moins aussi solide que la grosse :

| Solidité | RSA | Courbe elliptique |
| --- | --- | --- |
| 112 bits | 2 048 bits | P-224 |
| 128 bits | 3 072 bits | **P-256** |
| 192 bits | 7 680 bits | **P-384** |

C'est pourquoi tout ce livre utilisera P-256 pour les serveurs et P-384 pour les autorités. Vous rencontrerez encore beaucoup de RSA dans la nature, et tout ce que nous ferons s'y applique : seule la ligne qui fabrique la clé change.

### Fabriquer un secret en public

Les courbes elliptiques savent faire un tour de magie. Inès prend **sa** clé privée et la clé **publique** d'Anselme. Anselme fait l'inverse. Et chacun calcule dans son coin :

```console
root@pc-admin:~/atelier# openssl pkeyutl -derive -inkey ines.key -peerkey anselme.pub | xxd -p -c 32
303ff9632f807738e24924b2666f6cbbeec69ab1d0833cee529c61e1807b0d6a
root@pc-admin:~/atelier# openssl pkeyutl -derive -inkey anselme.key -peerkey ines.pub | xxd -p -c 32
303ff9632f807738e24924b2666f6cbbeec69ab1d0833cee529c61e1807b0d6a
```

**Le même nombre.** Personne ne l'a envoyé à personne. Un espion qui aurait vu passer les deux clés publiques ne peut pas le calculer. Cela s'appelle un échange **Diffie-Hellman**, et c'est ainsi que votre navigateur et votre banque se fabriquent une clé de session au début de chaque connexion. Nous le verrons à l'œuvre au chapitre 19.

::: warning
Tapez encore une fois `ls -l` dans votre atelier, et repérez les fichiers `.key`. Voilà ce qu'il faut protéger. Une clé privée ne s'envoie pas par courriel, ne se dépose pas dans un dossier partagé, ne se met pas dans un dépôt Git « le temps de tester ». Si un jour une clé privée est sortie de chez vous, même cinq minutes, elle est **compromise**. On ne la nettoie pas, on la remplace.
:::

::: summary
- **Symétrique** : une seule clé, rapide, mais il faut la partager. AES.
- **Asymétrique** : deux clés. Ce que ferme la publique, seule la privée l'ouvre. RSA, courbes elliptiques.
- **Hybride** : l'asymétrique transporte une petite clé symétrique, qui chiffre le reste.
- **Diffie-Hellman** : deux personnes fabriquent le même secret sans jamais l'envoyer.
- `openssl genpkey` fabrique une paire, `openssl pkey -pubout` en extrait la partie publique.
:::
