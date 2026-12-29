# Partie 2 : Le certificat sous la loupe {.part}

::: part-intro
Un certificat, tout le monde en a vu un : c'est ce qui s'affiche quand on clique sur le cadenas, et que l'on referme aussitôt. Cette fois, nous n'allons pas refermer. Ligne par ligne, puis extension par extension, nous allons apprendre à lire ces papiers d'identité comme un douanier de mauvaise humeur.
:::

## Ligne par ligne

Avant de bâtir une autorité, fabriquons un certificat tout seul, pour avoir quelque chose à regarder. Il sera signé par… lui-même.

```console
root@pc-admin:~/atelier# cd /root/atelier
root@pc-admin:~/atelier# openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout premier.key -out premier.crt -days 30 -subj '/C=FR/O=Fruitiere de Combelune/CN=Anselme'
-----
root@pc-admin:~/atelier# cat premier.crt
-----BEGIN CERTIFICATE-----
MIIB1DCCAXugAwIBAgIUA1IJoYswJd+lbfJTLKILScb5qo8wCgYIKoZIzj0EAwIw
QDELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
EDAOBgNVBAMMB0Fuc2VsbWUwHhcNMjcwMTA0MDgwMDAwWhcNMjcwMjAzMDgwMDAw
WjBAMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRlIENvbWJlbHVu
ZTEQMA4GA1UEAwwHQW5zZWxtZTBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABH6G
2kAQATKqX2qPMC/0e9VPwCuQ1Lw5QbpptbepkOu9fzWDhzRhcAsP5yCxenUCZM6l
KO2gVRoDlXfIvzG8mamjUzBRMB0GA1UdDgQWBBTap0NTWIFxWRQQ16kms7f+U8lP
lDAfBgNVHSMEGDAWgBTap0NTWIFxWRQQ16kms7f+U8lPlDAPBgNVHRMBAf8EBTAD
AQH/MAoGCCqGSM49BAMCA0cAMEQCIEDtNXAAQBKrdbjJkE0PjPhzH57lvWRmPWUo
eQmDfRYeAiAovk+uGkR7bQcqilH3Lhyx16IfMF8NWYf8LC1yOcnw9g==
-----END CERTIFICATE-----
```

Une seule commande a fabriqué la paire de clés et le certificat :

- `req -x509` : fabriquer directement un certificat ;
- `-newkey ec -pkeyopt ec_paramgen_curve:P-256` : avec une paire toute neuve, sur la courbe P-256 ;
- `-noenc` : ne pas protéger la clé privée par un mot de passe (acceptable pour un exercice) ;
- `-keyout`, `-out` : où ranger la clé, où ranger le certificat ;
- `-days 30` : valable trente jours ;
- `-subj` : le nom du titulaire.

Entre `BEGIN` et `END`, on dirait que le chat a marché sur le clavier. C'est en réalité un formulaire très bien rangé, écrit dans une langue que nous démonterons au chapitre 10. Demandons la traduction :

```console
root@pc-admin:~/atelier# openssl x509 -in premier.crt -noout -text
Certificate:
    Data:
        Version: 3 (0x2)
        Serial Number:
            03:52:09:a1:8b:30:25:df:a5:6d:f2:53:2c:a2:0b:49:c6:f9:aa:8f
        Signature Algorithm: ecdsa-with-SHA256
        Issuer: C = FR, O = Fruitiere de Combelune, CN = Anselme
        Validity
            Not Before: Jan  4 08:00:00 2027 GMT
            Not After : Feb  3 08:00:00 2027 GMT
        Subject: C = FR, O = Fruitiere de Combelune, CN = Anselme
        Subject Public Key Info:
            Public Key Algorithm: id-ecPublicKey
                Public-Key: (256 bit)
                pub:
                    04:7e:86:da:40:10:01:32:aa:5f:6a:8f:30:2f:f4:
                    7b:d5:4f:c0:2b:90:d4:bc:39:41:ba:69:b5:b7:a9:
                    90:eb:bd:7f:35:83:87:34:61:70:0b:0f:e7:20:b1:
                    7a:75:02:64:ce:a5:28:ed:a0:55:1a:03:95:77:c8:
                    bf:31:bc:99:a9
                ASN1 OID: prime256v1
                NIST CURVE: P-256
        X509v3 extensions:
            X509v3 Subject Key Identifier:
                DA:A7:43:53:58:81:71:59:14:10:D7:A9:26:B3:B7:FE:53:C9:4F:94
            X509v3 Authority Key Identifier:
                DA:A7:43:53:58:81:71:59:14:10:D7:A9:26:B3:B7:FE:53:C9:4F:94
            X509v3 Basic Constraints: critical
                CA:TRUE
    Signature Algorithm: ecdsa-with-SHA256
    Signature Value:
        30:44:02:20:40:ed:35:70:00:40:12:ab:75:b8:c9:90:4d:0f:
        8c:f8:73:1f:9e:e5:bd:64:66:3d:65:28:79:09:83:7d:16:1e:
        02:20:28:be:4f:ae:1a:44:7b:6d:07:2a:8a:51:f7:2e:1c:b1:
        d7:a2:1f:30:5f:0d:59:87:fc:2c:2d:72:39:c9:f0:f6
```

Prenons les lignes dans l'ordre.

### Version, numéro, algorithme

`Version: 3` : tous les certificats actuels sont en version 3. Le `(0x2)` à côté n'est pas une erreur, on compte à partir de zéro.

`Serial Number` : c'est le numéro de la plaque. Il est **unique** pour une autorité donnée, et c'est lui que l'on écrira dans la liste des certificats révoqués.

::: question
Pourquoi un numéro aussi affreux, et pas 1, 2, 3 ?
:::

Parce que les faussaires de 2008, ceux de MD5, avaient besoin de **deviner** à l'avance le numéro du prochain certificat pour fabriquer leur collision. Avec 1, 2, 3, c'était commode. Depuis, les autorités publiques doivent tirer au moins 64 bits au hasard dans chaque numéro. Un numéro laid est un bon numéro.

`Signature Algorithm: ecdsa-with-SHA256` : vous savez déjà lire cette ligne.

### Qui, par qui, jusqu'à quand

`Issuer` est l'**émetteur**, celui qui signe. `Subject` est le **titulaire**, celui que l'on décrit. Ici, ils sont identiques : le certificat est **auto-signé**. Anselme se porte garant d'Anselme.

Ces noms suivent une syntaxe héritée des annuaires des années 1980 :

| Code | Signifie | Exemple |
| --- | --- | --- |
| `C` | pays (deux lettres) | `FR` |
| `ST` | région | `Bourgogne-Franche-Comte` |
| `L` | ville | `Lons-le-Saunier` |
| `O` | organisation | `Fruitiere de Combelune` |
| `OU` | service | `Affinage` |
| `CN` | nom usuel, *common name* | `Anselme` |

`Validity` donne deux dates, **pas avant** et **pas après**, toujours en temps universel (`GMT`). Un certificat a une fin, comme un passeport. Il y a deux raisons à cela : plus une clé est ancienne, plus il est probable qu'elle ait fui ; et un certificat périmé peut disparaître de la liste des révoqués, qui sinon grossirait pour l'éternité.

::: warning
« Pas avant » est moins célèbre, mais il mord aussi. Une machine dont l'horloge est restée en 2001 trouvera tous les certificats du monde « pas encore valides ». Devant une erreur de certificat inexplicable, regardez **l'heure** d'abord. C'est humiliant, et c'est souvent ça.
:::

### La clé publique

`Subject Public Key Info` : voilà la charge utile, la raison d'être de tout le document. Une clé publique, avec son algorithme. Le `04` du début annonce un point de la courbe écrit en entier, avec ses deux coordonnées.

La clé **privée** n'est nulle part. Un certificat ne contient jamais de secret : vous pouvez l'afficher, le publier, le tatouer.

### Les extensions et la signature

Les `X509v3 extensions` sont les petites lignes du contrat. Elles méritent un chapitre à elles seules, le prochain. Notez seulement `CA:TRUE` : sans le demander, nous venons de fabriquer un certificat qui se déclare **autorité**. C'est ce que fait `openssl req -x509` par défaut.

Enfin, `Signature Value`. L'émetteur a calculé l'empreinte de tout ce qui précède, et l'a signée. Une virgule changée dans le nom, une date repoussée d'un jour, et la signature tombe.

<figure><img src="figures/certificat.svg" alt="Un certificat : le nom, la clé publique, les dates et les droits, et la signature de l'autorité qui recouvre le tout"/><figcaption>Un certificat en une image : des affirmations, et quelqu'un qui les signe</figcaption></figure>

Quand on n'a pas besoin de tout le roman, on demande les lignes une par une :

```console
root@pc-admin:~/atelier# openssl x509 -in premier.crt -noout -subject -issuer -serial -dates
subject=C = FR, O = Fruitiere de Combelune, CN = Anselme
issuer=C = FR, O = Fruitiere de Combelune, CN = Anselme
serial=035209A18B3025DFA56DF2532CA20B49C6F9AA8F
notBefore=Jan  4 08:00:00 2027 GMT
notAfter=Feb  3 08:00:00 2027 GMT
root@pc-admin:~/atelier# openssl x509 -in premier.crt -noout -fingerprint -sha256
sha256 Fingerprint=5F:03:02:3D:F9:49:D9:95:D4:3F:A5:88:15:31:9A:5C:FB:72:1A:5B:C8:DC:87:34:F9:04:DF:02:50:10:B3:41
```

Cette commande-là, vous finirez par la taper les yeux fermés. La dernière ligne, `Fingerprint`, n'est **pas** dans le certificat : c'est l'empreinte du fichier entier, calculée par vous. Elle servira à comparer deux certificats au téléphone.

### Vérifier la signature à la main

On vous a dit que l'émetteur signe « tout ce qui précède ». Et si l'on ne se contentait pas de le croire ? Un certificat est construit comme des poupées russes : une boîte, qui contient des boîtes, qui contiennent des valeurs. `asn1parse` les ouvre :

```console
root@pc-admin:~/atelier# openssl asn1parse -in premier.crt | head -n 14
    0:d=0  hl=4 l= 468 cons: SEQUENCE
    4:d=1  hl=4 l= 379 cons: SEQUENCE
    8:d=2  hl=2 l=   3 cons: cont [ 0 ]
   10:d=3  hl=2 l=   1 prim: INTEGER           :02
   13:d=2  hl=2 l=  20 prim: INTEGER           :035209A18B3025DFA56DF2532CA20B49C6F9AA8F
   35:d=2  hl=2 l=  10 cons: SEQUENCE
   37:d=3  hl=2 l=   8 prim: OBJECT            :ecdsa-with-SHA256
   47:d=2  hl=2 l=  64 cons: SEQUENCE
   49:d=3  hl=2 l=  11 cons: SET
   51:d=4  hl=2 l=   9 cons: SEQUENCE
   53:d=5  hl=2 l=   3 prim: OBJECT            :countryName
   58:d=5  hl=2 l=   2 prim: PRINTABLESTRING   :FR
   62:d=3  hl=2 l=  31 cons: SET
   64:d=4  hl=2 l=  29 cons: SEQUENCE
```

La première colonne est la position dans le fichier, `d=` est la profondeur, `l=` la longueur. On reconnaît la version, le numéro de série, l'algorithme, le pays. Ne gardons que les poupées les plus grandes :

```console
root@pc-admin:~/atelier# openssl asn1parse -in premier.crt | grep -E "d=[01] "
    0:d=0  hl=4 l= 468 cons: SEQUENCE
    4:d=1  hl=4 l= 379 cons: SEQUENCE
  387:d=1  hl=2 l=  10 cons: SEQUENCE
  399:d=1  hl=2 l=  71 prim: BIT STRING
```

Tout le certificat (profondeur 0) tient en **trois morceaux** (profondeur 1) :

1. à la position 4, le contenu : tout ce que nous avons lu ci-dessus ;
2. le nom de l'algorithme de signature ;
3. à la position 399, la signature.

Découpons le premier et le troisième, et vérifions la signature nous-mêmes, exactement comme au chapitre 5 :

```console
root@pc-admin:~/atelier# openssl asn1parse -in premier.crt -strparse 4 -out contenu.der -noout
root@pc-admin:~/atelier# openssl asn1parse -in premier.crt -strparse 399 -out signature.der -noout
root@pc-admin:~/atelier# openssl x509 -in premier.crt -noout -pubkey > premier.pub
root@pc-admin:~/atelier# openssl dgst -sha256 -verify premier.pub -signature signature.der contenu.der
Verified OK
```

`Verified OK`. Il n'y a **rien d'autre** dans un certificat. Un contenu, une signature, et la même vérification que pour l'étiquette du fromage. Le reste est de l'organisation.

::: info
Dans un certificat signé par une autorité, on ferait la même chose avec la clé publique **de l'autorité**. Ici, le certificat se signe lui-même, donc sa propre clé suffit.
:::

### Et ça prouve quoi, un certificat auto-signé ?

Rien du tout. Il est aussi convaincant qu'une carte d'identité écrite au feutre par son titulaire. Mathématiquement, elle est impeccable. Socialement, elle vous fera passer la nuit au poste.

Pourtant, vous verrez que **toutes** les autorités racines du monde sont auto-signées. Il faut bien que la chaîne s'arrête quelque part ; la différence, c'est le chemin par lequel on les a reçues.

::: summary
- `openssl x509 -in fichier -noout -text` traduit un certificat.
- Un certificat affirme : ce **titulaire** (*Subject*) possède cette **clé publique**, entre ces **deux dates**, avec ces **droits**. L'**émetteur** (*Issuer*) signe le tout.
- Le **numéro de série** est unique chez son émetteur, et tiré au hasard.
- À l'intérieur : un contenu, un algorithme, une signature. On peut la vérifier à la main.
- Un certificat ne contient aucun secret. La clé privée est rangée ailleurs, et bien.
- **Auto-signé** veut dire titulaire = émetteur. Cela ne prouve rien, sauf si on l'a reçu par un chemin sûr.
:::
