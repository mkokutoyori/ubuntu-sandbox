# Partie 6 : Chiffrer {.part}

::: part-intro
Jusqu'ici, nous avons construit des murs : des comptes propres, une porte SSH blindée, un pare-feu, un système réduit au nécessaire. Mais une information voyage. Elle passe par des câbles que nous ne contrôlons pas, elle dort sur un serveur de sauvegarde, elle s'affiche dans le navigateur d'un client. Hors de nos murs, il ne reste qu'une protection : la rendre **illisible** pour les autres, et **reconnaissable** pour nous. C'est le rôle de la cryptographie. Nous commencerons par ses outils, essayés un par un sur les dossiers de la clinique, puis nous offrirons à son site web le petit cadenas qui lui manque depuis le premier chapitre.
:::

## La cryptographie sans les maths

Depuis le début de ce livre, nous croisons des clés, des empreintes et des signatures. SSH s'en sert pour reconnaître un serveur, `apt` pour vérifier un paquet, `/etc/shadow` pour ranger les mots de passe. À chaque fois, je vous ai demandé de me croire sur parole. Il est temps d'ouvrir la boîte.

Rassurez-vous : il n'y aura aucune formule dans ce chapitre. Les mathématiques de la **cryptographie** (l'art de protéger une information par le calcul) sont difficiles, mais ses *outils* s'utilisent très bien sans elles, un peu comme on conduit une voiture sans savoir construire un moteur. En revanche, il faut savoir quelle pédale fait quoi. Il y en a quatre, et nous allons les essayer une à une :

| L'outil | La question à laquelle il répond |
|---------|----------------------------------|
| l'empreinte | ce fichier a-t-il changé ? |
| le chiffrement symétrique | comment cacher un gros fichier ? |
| le chiffrement asymétrique | comment envoyer un secret à quelqu'un sans rien partager d'abord ? |
| la signature | qui m'envoie ce fichier ? |

Notre fil rouge : la clinique veut déposer une copie de ses dossiers sur `SRV-SAUVEGARDE`, sans que personne puisse la lire en route, ni même sur le serveur de sauvegarde, et en étant sûre qu'elle n'a pas été modifiée. L'outil de travail sera la commande `openssl`, un véritable couteau suisse installé sur presque tous les serveurs Linux.

### L'empreinte : ce fichier a-t-il changé ?

Une **fonction de hachage** avale un fichier, de n'importe quelle taille, et recrache une suite de caractères de longueur fixe : son **empreinte**. Celle que tout le monde utilise aujourd'hui s'appelle `SHA-256`, et la commande qui la calcule, `sha256sum` :

```console
root@srv-tilleuls:~# cd /srv/dossiers
root@srv-tilleuls:/srv/dossiers# wc -c patients.csv
216 patients.csv
root@srv-tilleuls:/srv/dossiers# sha256sum patients.csv
a275fbf9cfe7bc71c24785cc96265175e9fcda18c08dc4a216c82f0c682d3070  patients.csv
root@srv-tilleuls:/srv/dossiers# echo -n "Moka" | sha256sum
b06cc938a868d17358313a04f9ca2b012b7a0dca3e20c7b2c4d82b050f3ac921  -
root@srv-tilleuls:/srv/dossiers# echo -n "moka" | sha256sum
1b2d3622f0e5b6ae8f4ab294d80a27a7cea3dcbb7b8dab6d9b5801e877b0e5ca  -
```

La première ligne donne la taille du fichier des patients (`wc -c` compte ses octets), la seconde son empreinte : 64 caractères, qui le résument. Si le fichier pesait dix gigaoctets, l'empreinte en ferait toujours 64.

Regardez maintenant les deux dernières lignes. `Moka` et `moka` ne diffèrent que par une majuscule, et pourtant les deux empreintes n'ont rien de commun. Une bonne fonction de hachage a trois qualités :

- le même contenu donne **toujours** la même empreinte ;
- le plus petit changement la bouleverse entièrement ;
- on ne peut pas revenir en arrière : l'empreinte ne contient pas le fichier, et personne ne sait fabriquer un autre fichier qui aurait la même.

::: info
Vous croiserez encore de vieilles fonctions, `MD5` (`md5sum`) et `SHA-1` (`sha1sum`). La troisième qualité leur manque : on sait fabriquer deux fichiers différents qui ont la même empreinte. Elles suffisent pour repérer une erreur de copie, jamais pour se protéger de quelqu'un.
:::

À quoi cela sert-il ? À savoir si un fichier a été modifié. On range l'empreinte quand on est sûr du contenu, et on la recalcule plus tard. L'option `-c` (*check*) fait la comparaison toute seule. Rangeons l'empreinte, vérifions, puis jouons les vandales en changeant un seul mot dans le dossier de Moka :

```console
root@srv-tilleuls:/srv/dossiers# cd /srv/dossiers
root@srv-tilleuls:/srv/dossiers# sha256sum patients.csv > /root/empreintes.txt
root@srv-tilleuls:/srv/dossiers# sha256sum -c /root/empreintes.txt
patients.csv: OK
root@srv-tilleuls:/srv/dossiers# sed -i "s/vaccin rage/vaccin typhus/" patients.csv
root@srv-tilleuls:/srv/dossiers# sha256sum -c /root/empreintes.txt
patients.csv: FAILED
sha256sum: WARNING: 1 computed checksum did NOT match
root@srv-tilleuls:/srv/dossiers# echo "code de retour : $?"
code de retour : 1
```

`OK` avant, `FAILED` après. Le code de retour passe à 1, ce qui permet à un script de donner l'alerte. Remettons le bon vaccin, et l'empreinte redevient la bonne :

```console
root@srv-tilleuls:/srv/dossiers# cd /srv/dossiers
root@srv-tilleuls:/srv/dossiers# sed -i "s/vaccin typhus/vaccin rage/" patients.csv
root@srv-tilleuls:/srv/dossiers# sha256sum -c /root/empreintes.txt
patients.csv: OK
```

C'est exactement ce que fait `apt` quand il télécharge un paquet : il compare son empreinte à celle qui figure dans la liste du dépôt.

::: question
Et si le vandale modifie le fichier, puis recalcule l'empreinte et remplace la mienne ?
:::

Alors vous ne verrez rien. Une empreinte ne protège que si elle est rangée **hors de portée** de celui qui pourrait modifier le fichier (sur une autre machine, par exemple). Elle dit que le fichier a changé, pas *qui* l'a écrit. Gardez cette limite en tête, la signature la lèvera à la fin du chapitre.

### Le chiffrement symétrique : une seule clé

L'empreinte détecte, elle ne cache rien. Pour cacher, il faut **chiffrer** : transformer un fichier lisible en une bouillie que seul le détenteur d'un secret pourra remettre en ordre. La façon la plus simple ressemble à un coffre-fort : la même clé ferme et ouvre. On parle de chiffrement **symétrique**, et l'algorithme de référence s'appelle `AES`. Enfermons le fichier des patients :

```console
root@srv-tilleuls:/srv/dossiers# cd /root
root@srv-tilleuls:~# openssl enc -aes-256-cbc -pbkdf2 -pass pass:Moka-dort-au-soleil -in /srv/dossiers/patients.csv -out patients.enc
root@srv-tilleuls:~# ls -l patients.enc
-rw-r--r-- 1 root root 240 Dec 23 16:00 patients.enc
root@srv-tilleuls:~# head -c 48 patients.enc | xxd
00000000: 5361 6c74 6564 5f5f c2e2 9075 95ac ef39  Salted__...u...9
00000010: bce2 d72c 17b9 ac83 cbf3 9130 9ace 8785  ...,.......0....
00000020: b92a 57ea ce9e 99b0 2220 3dee d49f b243  .*W....." =....C
```

La commande est longue, décortiquons-la :

- `enc` (*encrypt*) : le sous-programme d'`openssl` qui chiffre des fichiers ;
- `-aes-256-cbc` : l'algorithme, avec une clé de 256 bits ;
- `-pbkdf2` : la façon de fabriquer cette clé à partir d'un mot de passe ;
- `-pass pass:…` : le mot de passe ;
- `-in` et `-out` : le fichier à lire, et celui à écrire.

`xxd` affiche les octets du résultat. On reconnaît le mot `Salted__`, qui annonce un **sel** (souvenez-vous du chapitre 6), et ensuite, plus rien : pas une lettre du nom de Moka. `-pbkdf2` mérite aussi un mot : cette option refait le calcul de la clé dix mille fois, ce qui ne vous coûte rien, mais ralentit énormément quelqu'un qui essaierait des millions de mots de passe. Ne l'oubliez jamais.

Pour ouvrir le coffre, la même commande avec `-d` (*decrypt*). Essayons avec le bon mot de passe, puis avec une seule lettre fausse :

```console
root@srv-tilleuls:~# cd /root
root@srv-tilleuls:~# openssl enc -d -aes-256-cbc -pbkdf2 -pass pass:Moka-dort-au-soleil -in patients.enc | head -n 2
id;animal;espece;proprietaire;telephone;dernier_soin
1;Moka;chat;Louise Bernard;06 12 34 56 78;vaccin rage
root@srv-tilleuls:~# openssl enc -d -aes-256-cbc -pbkdf2 -pass pass:moka-dort-au-soleil -in patients.enc -out rate.csv
bad decrypt
40470A951D7F0000:error:1C800064:Provider routines:ossl_cipher_unpadblock:bad decrypt:../providers/implementations/ciphers/ciphercommon_block.c:124:
root@srv-tilleuls:~# echo "code de retour : $?"
code de retour : 1
```

Le premier essai rend le fichier intact. Le second échoue : `bad decrypt`. La longue ligne qui suit est la façon qu'a `openssl` d'expliquer ses erreurs ; seule la partie en anglais nous intéresse.

::: warning
Un mot de passe écrit dans une commande reste dans l'historique du shell, et il est visible dans la liste des processus pendant son exécution. C'est acceptable pour une démonstration, pas pour un vrai secret. Sans l'option `-pass`, `openssl` vous le demande au clavier, sans l'afficher ; dans un script, on préfère `-pass file:/chemin/du/fichier`, avec un fichier lisible par `root` seul.
:::

AES est rapide, solide, et il se moque de la taille du fichier. Il a un seul défaut, mais il est de taille : **il faut que le destinataire connaisse la clé**. Comment la lui donner ? Par courriel ? Si quelqu'un peut lire vos courriels, il aura le coffre *et* la clé. Ce problème a empêché les gens de dormir pendant des siècles. La solution date de 1976, et elle est élégante.

### Le chiffrement asymétrique : deux clés

Imaginez que, pour recevoir du courrier, vous distribuiez à qui en veut des **cadenas ouverts** dont vous êtes seul à posséder la clé. Vos amis mettent leur lettre dans une boîte, referment votre cadenas, et vous envoient la boîte. Personne ne peut l'ouvrir en chemin, pas même celui qui vient de la fermer. Et vous n'avez jamais eu besoin d'envoyer votre clé.

C'est le chiffrement **asymétrique** : deux clés, fabriquées ensemble.

- La clé **publique** est le cadenas. Vous la donnez à tout le monde, elle n'a rien de secret.
- La clé **privée** ouvre le cadenas. Elle ne quitte jamais votre machine.

La copie sera lue par `SRV-SAUVEGARDE` : c'est donc lui qui fabrique la paire, avec `genpkey` (*generate private key*). `RSA` est l'algorithme le plus répandu, et 3072 bits une taille confortable aujourd'hui :

```console
root@srv-sauvegarde:~# cd /root
root@srv-sauvegarde:~# openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -quiet -out clinique.key
root@srv-sauvegarde:~# openssl pkey -in clinique.key -pubout -out clinique.pub
root@srv-sauvegarde:~# ls -l clinique.key clinique.pub
-rw------- 1 root root 2484 Dec 23 16:00 clinique.key
-rw-r--r-- 1 root root  625 Dec 23 16:00 clinique.pub
root@srv-sauvegarde:~# cat clinique.pub
-----BEGIN PUBLIC KEY-----
MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAvtePZq9CsQb7k9RCXmpf
8z9Xz2MVlttSPkcGjSjro3Edh+Tmm6Z5+KafUpwLyMOb4DCGxIL3r0WrM3VnQ+RY
o5JQ+vQDHL+gq5lY0AnPdhpLN8akW6LatnKnwp5KT0kV8L6nCZjt//LknWg4aTLt
RPkL6RcptwHJ2F5JHukNZ82KlFQsN0FL8OAjCxPGshYziQ0SbzUbWO3Mk4WorWjF
FABMpU9YQYWwwaPv0a0XyC2cn5qQYt2N95wsRJqmzLzMzO82Z43z9PnHtiEdraGH
0C4EW9JHa56TfTc0PT7lrRvcCXU1ju9vsgV6mH3aeexV+SWpHUvFdXPvkIHWALlK
JeYVCnYnqpPPHkpgVwRMlX3dVW+uDu+1kk8S7SkTXqYxueMn6GjvV1UCYq4GywKC
i4rtUI8WRagh0fN5EKVjTR0BinGabW5ww6L1RVIroIK8+Oy3x2C+11IV4MEGru5V
9LiiUjGN5p5mfnk/F7zC4flSDLjEZsU9XTjs/RtV8M2DAgMBAAE=
-----END PUBLIC KEY-----
```

`openssl` n'écrit d'abord que la clé privée, et la seconde commande en **extrait** la clé publique : l'inverse est impossible. Regardez les droits, ils disent tout. La clé privée est lisible par `root` seul (`rw-------`), et c'est `openssl` qui l'a voulu ainsi ; la clé publique est lisible par tous. Le bloc entre `BEGIN PUBLIC KEY` et `END PUBLIC KEY` est au format **PEM**, une façon d'écrire des octets avec des caractères ordinaires, faciles à copier dans un courriel. Vous le reverrez partout. Un coup d'œil à l'intérieur :

```console
root@srv-sauvegarde:~# cd /root
root@srv-sauvegarde:~# openssl pkey -in clinique.key -noout -check
Key is valid
root@srv-sauvegarde:~# openssl pkey -in clinique.key -noout -text_pub | head -n 4
Public-Key: (3072 bit)
Modulus:
    00:be:d7:8f:66:af:42:b1:06:fb:93:d4:42:5e:6a:
    5f:f3:3f:57:cf:63:15:96:db:52:3e:47:06:8d:28:
root@srv-sauvegarde:~# openssl pkey -in clinique.key -noout -text_pub | tail -n 1
Exponent: 65537 (0x10001)
```

La clé est valide, et sa partie publique tient en deux nombres : un énorme *modulus* (`head` n'en montre que les premières lignes) et un petit *exponent*. Promis, on s'arrête là pour les nombres.

Il reste à distribuer notre cadenas. Créons sur le serveur de sauvegarde un compte `depot`, qui recevra les copies, et posons la clé publique dans son dossier personnel :

```console
root@srv-sauvegarde:~# useradd -m -s /bin/bash -c "Depot des sauvegardes" depot
root@srv-sauvegarde:~# echo "depot:Sept-souris-grises-42" | chpasswd
root@srv-sauvegarde:~# cp /root/clinique.pub /home/depot/
root@srv-sauvegarde:~# ls -l /home/depot
total 4
-rw-r--r-- 1 root root 625 Dec 23 16:00 clinique.pub
```

Puis, depuis `SRV-TILLEULS`, allons la chercher avec `scp`, la copie de fichiers à travers SSH (répondez `yes` si SSH vous demande de confirmer l'empreinte du serveur, puis donnez le mot de passe de `depot`) :

```console
root@srv-tilleuls:~# cd /root
root@srv-tilleuls:~# scp depot@192.168.20.20:clinique.pub .
Warning: Permanently added '192.168.20.20' (ED25519) to the list of known hosts.
clinique.pub                                 100%  625     0.6KB/s   00:00
root@srv-tilleuls:~# ls -l clinique.pub
-rw-r--r-- 1 root root 625 Dec 23 16:00 clinique.pub
```

`SRV-TILLEULS` possède maintenant le cadenas de `SRV-SAUVEGARDE`. Fermons-le sur un petit message, avec `pkeyutl` (*public key utility*) :

```console
root@srv-tilleuls:~# cd /root
root@srv-tilleuls:~# echo "Le code du coffre est 4807" > message.txt
root@srv-tilleuls:~# openssl pkeyutl -encrypt -pubin -inkey clinique.pub -in message.txt -out message.enc
root@srv-tilleuls:~# ls -l message.txt message.enc
-rw-r--r-- 1 root root 384 Dec 23 16:00 message.enc
-rw-r--r-- 1 root root  27 Dec 23 16:00 message.txt
root@srv-tilleuls:~# openssl pkeyutl -decrypt -pubin -inkey clinique.pub -in message.enc
A private key is needed for this operation
pkeyutl: Error initializing context
```

Le message de 27 octets est devenu un bloc de 384 octets, la taille de la clé. Et la dernière commande est la plus instructive : `SRV-TILLEULS`, qui vient pourtant de chiffrer le message, **ne sait plus le lire**. La clé publique ferme, seule la clé privée ouvre.

### Le meilleur des deux mondes

Chiffrons donc toute la sauvegarde de cette façon ! Préparons une archive avec `tar`, et essayons :

```console
root@srv-tilleuls:~# cd /root
root@srv-tilleuls:~# tar czf dossiers.tgz -C /srv dossiers
root@srv-tilleuls:~# ls -l dossiers.tgz
-rw-r--r-- 1 root root 484 Dec 23 16:00 dossiers.tgz
root@srv-tilleuls:~# openssl pkeyutl -encrypt -pubin -inkey clinique.pub -in dossiers.tgz -out dossiers.enc
Public Key operation error
4047ACF2397F0000:error:0200006E:rsa routines:ossl_rsa_padding_add_PKCS1_type_2_ex:data too large for key size:../crypto/rsa/rsa_pk1.c:129:
```

*Data too large for key size* : les données sont trop grosses pour la clé. Le chiffrement asymétrique ne traite que de petits messages, quelques centaines d'octets, et il est des centaines de fois plus lent qu'AES. Il a résolu notre problème de transmission, mais il ne sait pas porter de poids.

Résumons : AES porte des fichiers énormes, mais on ne sait pas transmettre sa clé ; RSA transmet n'importe quel petit secret, mais ne porte rien. Or, une clé AES est justement un petit secret... Vous voyez venir l'idée ?

1. On tire au hasard une clé AES, qui ne servira qu'une fois : la **clé de session**.
2. On chiffre le gros fichier avec elle.
3. On chiffre la clé de session avec la clé publique du destinataire.
4. On envoie les deux, et on détruit l'original de la clé de session.

<figure><img src="figures/enveloppe-hybride.svg" alt="Le chiffrement hybride : AES porte le fichier, RSA porte la clé"/><figcaption>Le chiffrement hybride : AES porte le fichier, RSA porte la clé</figcaption></figure>

```console
root@srv-tilleuls:~# cd /root
root@srv-tilleuls:~# openssl rand -hex 32 > session.key
root@srv-tilleuls:~# cat session.key
4182c8be3ed4d9174ae22495eca425a77b949d92180c45896c6f1b05cb59e307
root@srv-tilleuls:~# openssl enc -aes-256-cbc -pbkdf2 -pass file:session.key -in dossiers.tgz -out dossiers.tgz.enc
root@srv-tilleuls:~# openssl pkeyutl -encrypt -pubin -inkey clinique.pub -in session.key -out session.key.enc
root@srv-tilleuls:~# shred -u session.key
root@srv-tilleuls:~# ls -l dossiers.tgz.enc session.key*
-rw-r--r-- 1 root root 512 Dec 23 16:00 dossiers.tgz.enc
-rw-r--r-- 1 root root 384 Dec 23 16:00 session.key.enc
```

`openssl rand` tire 32 octets au hasard et les affiche en hexadécimal. `shred -u` écrase le fichier avant de l'effacer, pour que la clé ne traîne pas sur le disque. Il ne reste que deux fichiers, illisibles l'un comme l'autre pour `SRV-TILLEULS` lui-même. Si un pirate s'empare un jour de ce serveur, il n'y trouvera rien pour lire les sauvegardes passées.

Ce montage s'appelle le chiffrement **hybride**, et vous l'utilisez tous les jours sans le savoir : SSH, HTTPS, la messagerie de votre téléphone, tous fonctionnent ainsi. L'asymétrique sert à se mettre d'accord sur une clé, le symétrique fait le travail.

### La signature : qui m'envoie ce fichier ?

Le cadenas a un défaut, conséquence directe de sa qualité : *tout le monde* peut le fermer. `SRV-SAUVEGARDE` peut donc recevoir une fausse sauvegarde, parfaitement chiffrée, envoyée par le pirate. Il faut une preuve d'origine.

La réponse est un joli retournement : si la clé publique ferme et la privée ouvre, on peut aussi faire **le contraire**. Ce que l'on fabrique avec la clé privée, tout le monde peut le vérifier avec la clé publique, et personne d'autre n'a pu le fabriquer. C'est une **signature**. En pratique, on ne signe pas le fichier mais son empreinte, ce qui règle au passage la question de la taille.

Cette fois, c'est l'expéditeur qui a besoin d'une paire : `SRV-TILLEULS`. Pour changer, prenons un algorithme plus moderne, à base de **courbes elliptiques** (`EC`), dont les clés sont bien plus courtes que celles de RSA à solidité égale :

```console
root@srv-tilleuls:~# cd /root
root@srv-tilleuls:~# openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out tilleuls.key
root@srv-tilleuls:~# openssl pkey -in tilleuls.key -pubout -out tilleuls.pub
root@srv-tilleuls:~# openssl dgst -sha256 -sign tilleuls.key -out dossiers.sig dossiers.tgz.enc
root@srv-tilleuls:~# ls -l tilleuls.key dossiers.sig
-rw-r--r-- 1 root root  71 Dec 23 16:00 dossiers.sig
-rw------- 1 root root 258 Dec 23 16:00 tilleuls.key
root@srv-tilleuls:~# cat tilleuls.pub
-----BEGIN PUBLIC KEY-----
MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEx35/fuAixwN9+0ZMVSjjqidaG0v/
V9nyDwnAgGEoFYqlO69XGZnjeAPIca1iuSgNZNgu4aDPgSrHlb7ePM+Aag==
-----END PUBLIC KEY-----
```

Comparez la clé publique à celle de tout à l'heure : deux lignes au lieu de neuf. La signature, elle, ne pèse qu'environ 70 octets. `dgst` (*digest*, un autre nom de l'empreinte) a calculé le `SHA-256` du fichier et l'a signé d'un seul geste. Envoyons le tout au dépôt :

```console
root@srv-tilleuls:~# cd /root
root@srv-tilleuls:~# scp dossiers.tgz.enc session.key.enc dossiers.sig tilleuls.pub depot@192.168.20.20:
dossiers.tgz.enc                             100%  512     0.5KB/s   00:00
session.key.enc                              100%  384     0.4KB/s   00:00
dossiers.sig                                 100%   71     0.1KB/s   00:00
tilleuls.pub                                 100%  178     0.2KB/s   00:00
```

### L'arrivée

Passons sur `SRV-SAUVEGARDE`. Avant d'ouvrir quoi que ce soit, vérifions la signature. Et pour nous convaincre qu'elle sert à quelque chose, vérifions aussi une copie à laquelle nous ajoutons un seul caractère :

```console
root@srv-sauvegarde:~# cd /home/depot
root@srv-sauvegarde:/home/depot# openssl dgst -sha256 -verify tilleuls.pub -signature dossiers.sig dossiers.tgz.enc
Verified OK
root@srv-sauvegarde:/home/depot# cp dossiers.tgz.enc copie.enc
root@srv-sauvegarde:/home/depot# echo x >> copie.enc
root@srv-sauvegarde:/home/depot# openssl dgst -sha256 -verify tilleuls.pub -signature dossiers.sig copie.enc
Verification failure
root@srv-sauvegarde:/home/depot# echo "code de retour : $?"
code de retour : 1
root@srv-sauvegarde:/home/depot# rm copie.enc
```

`Verified OK` : le fichier vient bien du détenteur de `tilleuls.key`, et pas un octet n'a bougé. La copie trafiquée est démasquée. Contrairement à l'empreinte seule, le pirate ne peut pas tricher en recalculant la signature : il lui faudrait la clé privée, qui n'a jamais quitté `SRV-TILLEULS`.

Il ne reste plus qu'à dérouler le paquet dans l'ordre inverse : la clé privée ouvre la clé de session, la clé de session ouvre l'archive.

```console
root@srv-sauvegarde:/home/depot# cd /home/depot
root@srv-sauvegarde:/home/depot# openssl pkeyutl -decrypt -inkey /root/clinique.key -in session.key.enc -out /root/session.key
root@srv-sauvegarde:/home/depot# openssl enc -d -aes-256-cbc -pbkdf2 -pass file:/root/session.key -in dossiers.tgz.enc -out /root/dossiers.tgz
root@srv-sauvegarde:/home/depot# tar tzf /root/dossiers.tgz
dossiers/
dossiers/patients.csv
dossiers/consultation-moka.txt
dossiers/acces.log
root@srv-sauvegarde:/home/depot# shred -u /root/session.key
```

Les dossiers de la clinique sont là. Rangeons l'atelier sur `SRV-TILLEULS`, sans oublier de détruire l'archive en clair :

```console
root@srv-tilleuls:~# cd /root
root@srv-tilleuls:~# shred -u message.txt dossiers.tgz
root@srv-tilleuls:~# rm -f patients.enc rate.csv message.enc dossiers.enc
root@srv-tilleuls:~# ls
a-faire.txt   dossiers.sig	empreintes.txt	session.key.enc  tilleuls.pub
clinique.pub  dossiers.tgz.enc	notes.txt	tilleuls.key
```

::: info
Nous automatiserons tout cela au chapitre 28. Dans la vraie vie, on utilise des outils qui font ces étapes d'un coup, comme `gpg`, `age` ou les logiciels de sauvegarde chiffrée. Mais vous savez maintenant ce qu'ils font sous le capot, et surtout quelle clé il ne faut jamais perdre : sans `clinique.key`, plus personne ne pourra ouvrir les sauvegardes, vous compris.
:::

### Et la clé publique, qui me dit que c'est la bonne ?

Une dernière question avant de refermer la boîte. Quand `SRV-TILLEULS` est allé chercher `clinique.pub`, qu'est-ce qui lui prouvait que c'était bien la clé de `SRV-SAUVEGARDE`, et pas celle d'un pirate installé au milieu, qui aurait donné la sienne ? Dans notre cas, SSH avait vérifié l'identité du serveur. Mais un visiteur qui découvre le site de la clinique n'a jamais rencontré notre serveur.

Il faudrait que quelqu'un, en qui tout le monde a confiance, se porte garant : « cette clé publique appartient bien à la clinique des Tilleuls ». Ce papier d'identité existe, il s'appelle un **certificat**. C'est lui qui allume le petit cadenas de votre navigateur, et c'est l'objet du prochain chapitre.

::: summary
- Une **empreinte** (`sha256sum`) résume un fichier ; elle change au moindre octet modifié et ne se remonte pas. `sha256sum -c` compare un fichier à son empreinte rangée, qu'il faut garder hors de portée de l'attaquant.
- `MD5` et `SHA-1` sont périmés : on sait leur fabriquer des jumeaux.
- Le chiffrement **symétrique** (`openssl enc -aes-256-cbc -pbkdf2`) utilise une seule clé pour fermer et ouvrir ; il est rapide, mais il faut transmettre la clé.
- Le chiffrement **asymétrique** utilise une paire : la clé **publique** ferme et se distribue, la clé **privée** ouvre et ne quitte jamais sa machine. `openssl genpkey` crée la privée, `openssl pkey -pubout` en extrait la publique.
- L'asymétrique ne chiffre que de petits messages : on chiffre donc le fichier avec une **clé de session** aléatoire, et la clé de session avec la clé publique. C'est le chiffrement **hybride**, celui de SSH et de HTTPS.
- Une **signature** (`openssl dgst -sign`, `-verify`) se fabrique avec la clé privée et se vérifie avec la publique : elle prouve l'origine et l'intégrité.
- Perdre la clé privée, c'est perdre les données ; se la faire voler, c'est perdre le secret.
- Reste à savoir à qui appartient une clé publique : c'est le rôle du **certificat**.
:::
