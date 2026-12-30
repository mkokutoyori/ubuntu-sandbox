## Les formats : le bal des extensions de fichiers

`.pem`, `.crt`, `.cer`, `.der`, `.key`, `.p12`, `.pfx`, `.p7b`, `.csr`. C'est ici que la plupart des gens abandonnent la PKI, en général un vendredi, devant une interface d'administration qui répond « format invalide ».

Il n'y a pourtant que **deux écritures** et **trois sortes de boîtes**.

### Deux écritures : DER et PEM

```console
root@pc-admin:~/atelier# openssl x509 -in etal.crt -outform DER -out etal.der
root@pc-admin:~/atelier# ls -l etal.crt etal.der | awk '{print $5, $9}'
814 etal.crt
559 etal.der
root@pc-admin:~/atelier# head -c 16 etal.der | xxd
00000000: 3082 022b 3082 01d2 a003 0201 0202 1406  0..+0...........
root@pc-admin:~/atelier# openssl x509 -in etal.der -noout -subject
subject=C = FR, O = Fruitiere de Combelune, CN = Etal du marche
```

Le même certificat, écrit de deux façons :

- **DER**, l'écriture binaire. Compacte, un peu plus de cinq cents octets. Illisible dans un terminal.
- **PEM**, l'écriture en texte. Le même contenu, traduit en lettres (*base64*) et encadré par `-----BEGIN…-----` et `-----END…-----`. On peut le coller dans un courriel, ou dans un terminal, comme nous le ferons sans cesse.

Prouvons que c'est bien la même chose. Enlevons les deux lignes de décor et décodons :

```console
root@pc-admin:~/atelier# grep -v CERTIFICATE etal.crt | base64 -d | cmp - etal.der && echo identiques
identiques
```

`identiques`, octet pour octet.

::: info
Le DER est une suite de « type, longueur, valeur ». Relisez le début du vidage : `30` annonce une séquence, `82` annonce que sa longueur tient sur les deux octets suivants, et ces deux octets la donnent en hexadécimal. Faites le calcul avec `echo $((0x…))` : ajoutez les 4 octets d'en-tête, et vous retrouvez la taille exacte du fichier affichée plus haut. (La vôtre diffère peut-être d'un octet ou deux : la signature, souvenez-vous, n'a pas toujours la même longueur.) Le langage qui décrit ces structures s'appelle **ASN.1** ; `openssl asn1parse` les déplie, si un jour vous avez de l'insomnie.
:::

::: warning
**L'extension du fichier ne dit rien.** Un `.crt` peut être en PEM ou en DER, un `.cer` aussi. Le test infaillible : ouvrez-le avec `head -c 30`. Si vous lisez `-----BEGIN`, c'est du PEM. Si le terminal fait un bruit de fax, c'est du DER.
:::

### Les clés

```console
root@pc-admin:~/atelier# head -n 1 etal.key
-----BEGIN PRIVATE KEY-----
root@pc-admin:~/atelier# openssl ec -in etal.key -out etal-sec1.key
read EC key
writing EC key
root@pc-admin:~/atelier# head -n 1 etal-sec1.key
-----BEGIN EC PRIVATE KEY-----
root@pc-admin:~/atelier# openssl pkcs8 -topk8 -in etal.key -passout pass:Reblochon-non-merci -out etal-chiffree.key
root@pc-admin:~/atelier# head -n 1 etal-chiffree.key
-----BEGIN ENCRYPTED PRIVATE KEY-----
```

La première ligne du fichier dit tout :

| En-tête | Contenu |
| --- | --- |
| `BEGIN PRIVATE KEY` | clé privée, format moderne (PKCS#8), en clair |
| `BEGIN ENCRYPTED PRIVATE KEY` | la même, protégée par un mot de passe |
| `BEGIN EC PRIVATE KEY` | clé à courbe elliptique, ancien format |
| `BEGIN RSA PRIVATE KEY` | clé RSA, ancien format |
| `BEGIN PUBLIC KEY` | clé publique |
| `BEGIN CERTIFICATE` | certificat |
| `BEGIN CERTIFICATE REQUEST` | demande de certificat |
| `BEGIN X509 CRL` | liste de révocation |

Si un logiciel refuse votre clé, c'est neuf fois sur dix qu'il attend l'ancien format, ou l'inverse. Les commandes ci-dessus passent de l'un à l'autre.

### Trois boîtes : un, plusieurs, tout

**Une boîte simple** : un fichier, un objet. C'est le PEM ou le DER.

**La boîte à plusieurs certificats, sans clé** : `.p7b`, ou PKCS#7. Windows et Java l'aiment beaucoup :

```console
root@pc-admin:~/atelier# openssl crl2pkcs7 -nocrl -certfile etal.crt -certfile premier.crt -out plateau.p7b
root@pc-admin:~/atelier# head -n 1 plateau.p7b
-----BEGIN PKCS7-----
root@pc-admin:~/atelier# openssl pkcs7 -in plateau.p7b -print_certs -noout
subject=C = FR, O = Fruitiere de Combelune, CN = Etal du marche
issuer=C = FR, O = Fruitiere de Combelune, CN = Etal du marche

subject=C = FR, O = Fruitiere de Combelune, CN = Anselme
issuer=C = FR, O = Fruitiere de Combelune, CN = Anselme
```

**Le coffre-fort de voyage** : `.p12`, alias `.pfx` sous Windows, de son vrai nom PKCS#12. Il contient le certificat, la chaîne, **et la clé privée**, le tout protégé par un mot de passe. C'est lui que l'on donne à une personne pour qu'elle l'installe sur son poste :

```console
root@pc-admin:~/atelier# openssl pkcs12 -export -inkey etal.key -in etal.crt -name "Etal du marche" -passout pass:Reblochon-non-merci -out etal.p12
root@pc-admin:~/atelier# openssl pkcs12 -in etal.p12 -passin pass:Reblochon-non-merci -info -nokeys
MAC: sha256, Iteration 2048
MAC length: 32, salt length: 8
PKCS7 Encrypted data: PBES2, PBKDF2, AES-256-CBC, Iteration 2048, PRF hmacWithSHA256
Certificate bag
Bag Attributes
    localKeyID: 42 59 51 3E 06 ED A0 13 55 F3 DC AA B3 5B EE 75 BC 7A 12 A0
    friendlyName: Etal du marche
subject=C = FR, O = Fruitiere de Combelune, CN = Etal du marche
issuer=C = FR, O = Fruitiere de Combelune, CN = Etal du marche
-----BEGIN CERTIFICATE-----
MIICKzCCAdKgAwIBAgIUBhppIRKkEuuhc7bcDVcLmPV8JpkwCgYIKoZIzj0EAwIw
RzELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
FzAVBgNVBAMMDkV0YWwgZHUgbWFyY2hlMB4XDTI3MDEwNDA4MDAwMFoXDTI3MDQw
NDA4MDAwMFowRzELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBD
b21iZWx1bmUxFzAVBgNVBAMMDkV0YWwgZHUgbWFyY2hlMFkwEwYHKoZIzj0CAQYI
KoZIzj0DAQcDQgAEwTYryqjzte0Mm084LtaRSBltLZ8+EJX3U75U1XJnQix6sDW7
gIXmobTDhY3zfMrcyaHObTfQQgFNkTBPeu0GOaOBmzCBmDAMBgNVHRMBAf8EAjAA
MA4GA1UdDwEB/wQEAwIHgDATBgNVHSUEDDAKBggrBgEFBQcDATBEBgNVHREEPTA7
ghZldGFsLmNvbWJlbHVuZS5leGFtcGxlghsqLm1hcmNoZXMuY29tYmVsdW5lLmV4
YW1wbGWHBMCoMgowHQYDVR0OBBYEFFD2C4ZQdq8jVSTpgQuWkquuOtbUMAoGCCqG
SM49BAMCA0cAMEQCIAdJ5gvdRcE6rJWFylh6MyELd6jnSd3W8Va3hyi6OaFxAiA5
ZHpeilz0dEi1mYx6aLZaZ+OceUtS4oRDEqtVaraBBA==
-----END CERTIFICATE-----
PKCS7 Data
Shrouded Keybag: PBES2, PBKDF2, AES-256-CBC, Iteration 2048, PRF hmacWithSHA256
```

`Certificate bag` : le certificat est dedans. `Shrouded Keybag` : la clé aussi, voilée. `MAC` : un contrôle d'intégrité, qui sert au passage à dire que le mot de passe est faux.

::: warning
Un `.p12` contient une clé privée. Le mot de passe et le fichier ne voyagent **jamais** par le même chemin. Le fichier par courriel et le mot de passe dans le même courriel, cela s'appelle une clé privée en clair.
:::

Et le plus simple des paquets : plusieurs certificats en PEM, **collés à la suite** dans un même fichier texte. Nginx, Apache et la plupart des serveurs Linux attendent cela. `cat a.crt b.crt > les-deux.pem`, et c'est fait. L'ordre compte ; nous y reviendrons au chapitre 17.

### La question qui sauve des soirées : cette clé va-t-elle avec ce certificat ?

On retrouve toujours, un jour, un dossier avec `serveur.key`, `serveur-new.key`, `serveur2.key` et un seul certificat. Laquelle est la bonne ? Comparons les clés **publiques** :

```console
root@pc-admin:~/atelier# openssl x509 -in etal.crt -noout -pubkey | sha256sum
3d31d84f2b7fc9663d5a1ab09da9630d42277b7ad1fd7c027301862bfa0a0ead  -
root@pc-admin:~/atelier# openssl pkey -in etal.key -pubout | sha256sum
3d31d84f2b7fc9663d5a1ab09da9630d42277b7ad1fd7c027301862bfa0a0ead  -
root@pc-admin:~/atelier# openssl pkey -in premier.key -pubout | sha256sum
616f93420199912b9218b641854589bb1d6dd109f8b01109673fa311f646b087  -
```

La première empreinte vient du certificat, les deux autres des clés privées. Les deux premières sont égales : `etal.key` est la bonne. La troisième est une étrangère.

Notez cette astuce sur un papier. Vous vous en servirez dans l'année, et ce jour-là vous passerez pour un magicien.

### À vous de jouer

Un prestataire est parti en laissant un dossier. Cinq fichiers, aucun nom parlant :

```console
root@pc-admin:~/atelier# mkdir mystere
root@pc-admin:~/atelier# cp etal.der mystere/un; cp etal.p12 mystere/deux; cp premier.pub mystere/trois; cp plateau.p7b mystere/quatre; cp etal-chiffree.key mystere/cinq
```

Dites ce que contient chacun, lequel il faut mettre sous clé tout de suite, et s'il y a dans le tas une clé qui va avec un certificat. Le mot de passe du prestataire était `Reblochon-non-merci`.

Premier regard, sans rien ouvrir :

```console
root@pc-admin:~/atelier# for f in un deux trois quatre cinq; do
  echo "$f : $(grep -a -m 1 BEGIN mystere/$f || head -c 8 mystere/$f | xxd -p)"
done
un : 3082022b308201d2
deux : 3082051902010330
trois : -----BEGIN PUBLIC KEY-----
quatre : -----BEGIN PKCS7-----
cinq : -----BEGIN ENCRYPTED PRIVATE KEY-----
```

Trois fichiers se présentent d'eux-mêmes. Les deux autres commencent par `3082`, donc par une séquence DER. La suite les sépare : dans `un`, une seconde séquence s'ouvre aussitôt, comme dans tout certificat. Dans `deux`, on trouve `0201`, un petit nombre entier : c'est le numéro de version par lequel commence un `.p12`. Vérifions :

```console
root@pc-admin:~/atelier# openssl x509 -inform DER -in mystere/un -noout -subject
subject=C = FR, O = Fruitiere de Combelune, CN = Etal du marche
root@pc-admin:~/atelier# openssl pkcs12 -in mystere/deux -passin pass:Reblochon-non-merci -nokeys | grep friendlyName
    friendlyName: Etal du marche
root@pc-admin:~/atelier# openssl x509 -inform DER -in mystere/un -noout -pubkey | sha256sum
3d31d84f2b7fc9663d5a1ab09da9630d42277b7ad1fd7c027301862bfa0a0ead  -
root@pc-admin:~/atelier# openssl pkey -in mystere/cinq -passin pass:Reblochon-non-merci -pubout | sha256sum
3d31d84f2b7fc9663d5a1ab09da9630d42277b7ad1fd7c027301862bfa0a0ead  -
root@pc-admin:~/atelier# rm -r mystere
```

`un` est le certificat de l'étal, `cinq` est sa clé, puisque les deux empreintes sont égales. `deux` est le coffre de voyage, clé comprise. `trois` et `quatre` n'ont rien de secret. Il faut donc protéger `deux` et `cinq`, et changer leur mot de passe : le prestataire le connaît.

::: summary
- Deux écritures : **DER** (binaire) et **PEM** (texte encadré). Même contenu.
- L'extension du fichier ne prouve rien : regardez la première ligne.
- `.p7b` : plusieurs certificats, sans clé. `.p12`/`.pfx` : certificat, chaîne **et clé privée**, sous mot de passe.
- Un certificat et une clé vont ensemble s'ils ont la **même clé publique** : `openssl x509 -pubkey` d'un côté, `openssl pkey -pubout` de l'autre.
:::
