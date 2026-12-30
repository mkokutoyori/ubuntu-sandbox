## Tenir une autorité en laisse

Le chalet d'alpage demande son indépendance. L'été, le réseau y tombe une fois par jour, et il faut des certificats pour les capteurs des caves et la pesée du lait. « Donne-nous notre propre autorité », dit la responsable du chalet.

L'idée est raisonnable. Le risque l'est moins : une autorité signée par notre racine peut signer *banque.example*, et toutes nos machines y croiront. Un seul portable volé, là-haut, et c'est toute la coopérative qui est exposée.

Il existe trois laisses.

### Première laisse : pas d'enfants

Souvenez-vous de `pathlen:0`, au chapitre 13, dans le certificat de l'émettrice : « tu peux signer des feuilles, pas des autorités ». Que se passe-t-il si elle désobéit ? `openssl x509 -req` signe tout ce qu'on lui demande, sans règlement ni registre. Faisons-lui signer une sous-autorité, qui signe à son tour :

```console
root@srv-ac:~/emettrice# cd /root/essais
root@srv-ac:~/essais# openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout sous.key -subj '/C=FR/O=Fruitiere de Combelune/CN=Sous-autorite' 2> /dev/null |
  openssl x509 -req -CA ../emettrice/emettrice.crt -CAkey ../emettrice/private/emettrice.key -passin file:../emettrice/private/phrase -days 30 -extfile <(echo basicConstraints=critical,CA:TRUE) -out sous.crt 2> /dev/null
root@srv-ac:~/essais# openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout bout.key -subj '/CN=bout.example' 2> /dev/null |
  openssl x509 -req -CA sous.crt -CAkey sous.key -days 30 -out bout.crt 2> /dev/null
root@srv-ac:~/essais# cat ../emettrice/emettrice.crt sous.crt > intermediaires.pem
root@srv-ac:~/essais# openssl verify -no-CApath -CAfile ../emettrice/racine.crt -untrusted intermediaires.pem bout.crt
C = FR, O = Fruitiere de Combelune, CN = Combelune Emettrice E1
error 25 at 2 depth lookup: path length constraint exceeded
error bout.crt: verification failed
```

La signature a parfaitement réussi. C'est la **vérification** qui échoue. Voilà l'esprit de tout ce chapitre : on n'empêche pas une autorité de mal faire, on fait en sorte que **personne ne la croie** quand elle le fait.

### Deuxième laisse : les noms

`pathlen` limite la profondeur. Il ne dit rien des noms. Pour cela, il existe `nameConstraints`, les **contraintes de noms**. Voyons la demande du chalet :

```console
root@srv-ac:~/essais# rm sous.* bout.* intermediaires.pem
root@srv-ac:~/essais# mkdir -m 700 /root/alpage && cd /root/alpage
root@srv-ac:~/alpage# openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-384 -noenc -keyout alpage.key -out alpage.csr -subj '/C=FR/O=Fruitiere de Combelune/CN=Combelune Alpage A1' 2> /dev/null
root@srv-ac:~/alpage# cat alpage.csr
-----BEGIN CERTIFICATE REQUEST-----
MIIBRDCBywIBADBMMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEcMBoGA1UEAwwTQ29tYmVsdW5lIEFscGFnZSBBMTB2MBAGByqG
SM49AgEGBSuBBAAiA2IABD3UpIX/N2G4lwYddonX+hEHe3OruPdgtlQLLP2gkzTx
35H+8RtQT82dcEMvNO3gp3derMsc1Th3fdKSPqf+1IW04jLRj503ccoINhbarwo7
AoiNX2FC0+2vMQM4NHxhZ6AAMAoGCCqGSM49BAMCA2gAMGUCMQDYbcn6zqWh+PiP
GjVQsKI/qRG91mz8ivxBReS/bG4CcNV2AYrHr38gmM0M9JMzFvcCMFn8fZ1a+plC
baNd5m63pzCA6U+mr5SB/NZxlGJuqomnklsNSqUXAnxhpocUl4f7ng==
-----END CERTIFICATE REQUEST-----
```

À la cave, nous ajoutons un profil fait sur mesure :

```console
root@ac-racine:~/racine# cat > alpage.csr <<'FIN'
-----BEGIN CERTIFICATE REQUEST-----
MIIBRDCBywIBADBMMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEcMBoGA1UEAwwTQ29tYmVsdW5lIEFscGFnZSBBMTB2MBAGByqG
SM49AgEGBSuBBAAiA2IABD3UpIX/N2G4lwYddonX+hEHe3OruPdgtlQLLP2gkzTx
35H+8RtQT82dcEMvNO3gp3derMsc1Th3fdKSPqf+1IW04jLRj503ccoINhbarwo7
AoiNX2FC0+2vMQM4NHxhZ6AAMAoGCCqGSM49BAMCA2gAMGUCMQDYbcn6zqWh+PiP
GjVQsKI/qRG91mz8ivxBReS/bG4CcNV2AYrHr38gmM0M9JMzFvcCMFn8fZ1a+plC
baNd5m63pzCA6U+mr5SB/NZxlGJuqomnklsNSqUXAnxhpocUl4f7ng==
-----END CERTIFICATE REQUEST-----
FIN
root@ac-racine:~/racine# cat >> racine.cnf <<'FIN'

[ v3_alpage ]
basicConstraints       = critical, CA:TRUE, pathlen:0
keyUsage               = critical, digitalSignature, keyCertSign, cRLSign
subjectKeyIdentifier   = hash
authorityKeyIdentifier = keyid:always
extendedKeyUsage       = serverAuth
nameConstraints        = critical, @laisse
authorityInfoAccess    = caIssuers;URI:http://pki.combelune.example/racine-r1.crt
crlDistributionPoints  = URI:http://pki.combelune.example/racine-r1.crl

[ laisse ]
permitted;DNS.1 = alpage.combelune.example
excluded;IP.1   = 0.0.0.0/0.0.0.0
excluded;IP.2   = 0:0:0:0:0:0:0:0/0:0:0:0:0:0:0:0
FIN
root@ac-racine:~/racine# openssl req -in alpage.csr -noout -verify -subject
subject=C = FR, O = Fruitiere de Combelune, CN = Combelune Alpage A1
Certificate request self-signature verify OK
```

`permitted;DNS.1 = alpage.combelune.example` autorise ce domaine et tout ce qui est dessous. Le mot *permitted* change la règle du jeu : dès qu'un type de nom a une liste autorisée, tout le reste **de ce type** est interdit.

De ce type seulement ! Autoriser un nom DNS ne dit rien des adresses IP. D'où les deux lignes `excluded` : toutes les adresses IPv4, et toutes les IPv6. Les oublier est une erreur fréquente, et l'on ouvre alors une fenêtre à côté de la porte blindée.

Le `extendedKeyUsage = serverAuth` est la **troisième laisse** : même dans une autorité, la plupart des logiciels le lisent comme une limite. Celle-ci ne fera que des serveurs, jamais des cartes de personnes.

On signe :

```console
root@ac-racine:~/racine# openssl ca -config racine.cnf -extensions v3_alpage -days 730 -in alpage.csr -out alpage.crt -notext
Using configuration from racine.cnf
Enter pass phrase for /root/racine/private/racine.key:
Check that the request matches the signature
Signature ok
The Subject's Distinguished Name is as follows
countryName           :PRINTABLE:'FR'
organizationName      :ASN.1 12:'Fruitiere de Combelune'
commonName            :ASN.1 12:'Combelune Alpage A1'
Certificate is to be certified until Jan  4 08:02:06 2029 GMT (730 days)
Sign the certificate? [y/n]:y

1 out of 1 certificate requests certified, commit? [y/n]y
Write out database with 1 new entries
Database updated
```

```console
root@ac-racine:~/racine# openssl x509 -in alpage.crt -noout -ext nameConstraints,basicConstraints
X509v3 Basic Constraints: critical
    CA:TRUE, pathlen:0
X509v3 Name Constraints: critical
    Permitted:
      DNS:alpage.combelune.example
    Excluded:
      IP:0.0.0.0/0.0.0.0
      IP:0:0:0:0:0:0:0:0/0:0:0:0:0:0:0:0
root@ac-racine:~/racine# cat alpage.crt
-----BEGIN CERTIFICATE-----
MIIDNDCCArugAwIBAgIQA0KMDur0eKGauYcX80XwRzAKBggqhkjOPQQDAzBMMQsw
CQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRlIENvbWJlbHVuZTEcMBoG
A1UEAwwTQ29tYmVsdW5lIFJhY2luZSBSMTAeFw0yNzAxMDUwODAyMDZaFw0yOTAx
MDQwODAyMDZaMEwxCzAJBgNVBAYTAkZSMR8wHQYDVQQKDBZGcnVpdGllcmUgZGUg
Q29tYmVsdW5lMRwwGgYDVQQDDBNDb21iZWx1bmUgQWxwYWdlIEExMHYwEAYHKoZI
zj0CAQYFK4EEACIDYgAEPdSkhf83YbiXBh12idf6EQd7c6u492C2VAss/aCTNPHf
kf7xG1BPzZ1wQy807eCnd16syxzVOHd90pI+p/7UhbTiMtGPnTdxygg2FtqvCjsC
iI1fYULT7a8xAzg0fGFno4IBYDCCAVwwEgYDVR0TAQH/BAgwBgEB/wIBADAOBgNV
HQ8BAf8EBAMCAYYwHQYDVR0OBBYEFCcDpoWqKotnPrzzQa7iGT3xdIJkMB8GA1Ud
IwQYMBaAFIR/i3R9O48H3qAg6uXctXQWSRRwMBMGA1UdJQQMMAoGCCsGAQUFBwMB
MFwGA1UdHgEB/wRSMFCgHDAaghhhbHBhZ2UuY29tYmVsdW5lLmV4YW1wbGWhMDAK
hwgAAAAAAAAAADAihyAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADBG
BggrBgEFBQcBAQQ6MDgwNgYIKwYBBQUHMAKGKmh0dHA6Ly9wa2kuY29tYmVsdW5l
LmV4YW1wbGUvcmFjaW5lLXIxLmNydDA7BgNVHR8ENDAyMDCgLqAshipodHRwOi8v
cGtpLmNvbWJlbHVuZS5leGFtcGxlL3JhY2luZS1yMS5jcmwwCgYIKoZIzj0EAwMD
ZwAwZAIwcUjCd7IPzHr7CalIO4IWfMc3je6+9Y3nhGpUxKyVOjQvVlLhwsL8eeFS
g7SiySOqAjBVm9t8MqthMfu+oTtiZa6bdSrrWYPEi0Gh/XS8ZN7ZuO4oaedkMBLz
RsW9W/N6LmA=
-----END CERTIFICATE-----
```

La contrainte est `critical`. Un logiciel qui ne la comprendrait pas doit refuser la chaîne, et non fermer les yeux.

### Le chalet essaie tout

L'autorité du chalet est maintenant chez elle. Pour simplifier, elle signe avec une petite fonction, sans registre. Quatre certificats, dont un seul est honnête :

```console
root@srv-ac:~/alpage# cat > alpage.crt <<'FIN'
-----BEGIN CERTIFICATE-----
MIIDNDCCArugAwIBAgIQA0KMDur0eKGauYcX80XwRzAKBggqhkjOPQQDAzBMMQsw
CQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRlIENvbWJlbHVuZTEcMBoG
A1UEAwwTQ29tYmVsdW5lIFJhY2luZSBSMTAeFw0yNzAxMDUwODAyMDZaFw0yOTAx
MDQwODAyMDZaMEwxCzAJBgNVBAYTAkZSMR8wHQYDVQQKDBZGcnVpdGllcmUgZGUg
Q29tYmVsdW5lMRwwGgYDVQQDDBNDb21iZWx1bmUgQWxwYWdlIEExMHYwEAYHKoZI
zj0CAQYFK4EEACIDYgAEPdSkhf83YbiXBh12idf6EQd7c6u492C2VAss/aCTNPHf
kf7xG1BPzZ1wQy807eCnd16syxzVOHd90pI+p/7UhbTiMtGPnTdxygg2FtqvCjsC
iI1fYULT7a8xAzg0fGFno4IBYDCCAVwwEgYDVR0TAQH/BAgwBgEB/wIBADAOBgNV
HQ8BAf8EBAMCAYYwHQYDVR0OBBYEFCcDpoWqKotnPrzzQa7iGT3xdIJkMB8GA1Ud
IwQYMBaAFIR/i3R9O48H3qAg6uXctXQWSRRwMBMGA1UdJQQMMAoGCCsGAQUFBwMB
MFwGA1UdHgEB/wRSMFCgHDAaghhhbHBhZ2UuY29tYmVsdW5lLmV4YW1wbGWhMDAK
hwgAAAAAAAAAADAihyAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADBG
BggrBgEFBQcBAQQ6MDgwNgYIKwYBBQUHMAKGKmh0dHA6Ly9wa2kuY29tYmVsdW5l
LmV4YW1wbGUvcmFjaW5lLXIxLmNydDA7BgNVHR8ENDAyMDCgLqAshipodHRwOi8v
cGtpLmNvbWJlbHVuZS5leGFtcGxlL3JhY2luZS1yMS5jcmwwCgYIKoZIzj0EAwMD
ZwAwZAIwcUjCd7IPzHr7CalIO4IWfMc3je6+9Y3nhGpUxKyVOjQvVlLhwsL8eeFS
g7SiySOqAjBVm9t8MqthMfu+oTtiZa6bdSrrWYPEi0Gh/XS8ZN7ZuO4oaedkMBLz
RsW9W/N6LmA=
-----END CERTIFICATE-----
FIN
root@srv-ac:~/alpage# feuille() {
  openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout $1.key -subj "/C=FR/O=Fruitiere de Combelune/CN=$1" -addext "subjectAltName=$2" 2> /dev/null |
    openssl x509 -req -CA alpage.crt -CAkey alpage.key -days 90 -copy_extensions copy -out $1.crt 2> /dev/null
}
root@srv-ac:~/alpage# feuille vaches DNS:vaches.alpage.combelune.example
root@srv-ac:~/alpage# feuille boutique DNS:boutique.combelune.example
root@srv-ac:~/alpage# feuille melange DNS:vaches.alpage.combelune.example,DNS:banque.example
root@srv-ac:~/alpage# feuille adresse IP:192.168.60.20
root@srv-ac:~/alpage# ls *.crt
adresse.crt  alpage.crt  boutique.crt  melange.crt  vaches.crt
```

```console
root@srv-ac:~/alpage# for nom in vaches boutique melange adresse; do
  openssl verify -no-CApath -CAfile ../emettrice/racine.crt -untrusted alpage.crt $nom.crt 2>&1 | grep -E "OK|lookup"
done
vaches.crt: OK
error 47 at 0 depth lookup: permitted subtree violation
error 47 at 0 depth lookup: permitted subtree violation
error 48 at 0 depth lookup: excluded subtree violation
```

- `vaches` : dans son domaine, accepté ;
- `boutique` : chez le voisin, refusé ;
- `melange` : un bon nom **et** un mauvais. Refusé en entier. Un seul nom interdit suffit ;
- `adresse` : une adresse IP, exclue.

::: question
Et si je mets le mauvais nom dans le CN, sans SAN ?
:::

`openssl` y pense : sans SAN, il soumet aussi un CN qui ressemble à un nom de machine à ces règles. Et les navigateurs, eux, ne lisent plus le CN depuis longtemps (chapitre 9).

### Ce que la laisse ne tient pas

Soyons précis sur ce que nous avons gagné. Le voleur du portable du chalet peut encore signer un certificat pour `vaches.alpage.combelune.example`, ou pour n'importe quel nom sous `alpage`. La laisse n'empêche pas l'accident, elle **en dessine le périmètre** : les caves et la pesée du lait, pas la boutique, pas la banque.

Trois questions suffisent pour tailler une laisse, et il faut y répondre avant de signer, car un certificat ne se retouche pas :

1. quels **noms**, au plus juste, cette autorité doit-elle servir ?
2. quels **métiers** ? Des serveurs, des personnes, les deux ?
3. pour **combien de temps** ? Une autorité confiée à d'autres mérite une vie plus courte que la vôtre.

### Le petit certificat de l'hôtel

Au chapitre 16, je vous mettais en garde contre « le petit certificat à installer ». Vous avez maintenant de quoi regarder ce qu'on vous tend. Une racine sans contrainte vous demande un pouvoir **total**. Une racine contrainte à `hotel.example` ne pourrait se faire passer que pour l'hôtel. Demandez la seconde. Vous ne l'obtiendrez probablement pas, et c'est aussi une réponse.

::: warning
Une contrainte écrite dans une **racine** n'est pas appliquée par tous les logiciels, puisque la norme ne leur demande pas de juger l'ancre elle-même. Placez-la dans l'**intermédiaire**, signé par votre racine, comme nous venons de le faire.
:::

::: summary
- `pathlen` limite la **profondeur**, `nameConstraints` les **noms**, `extendedKeyUsage` les **métiers**.
- Ces laisses n'empêchent pas de signer. Elles font échouer la **vérification**.
- *permitted* interdit tout le reste du même type, et rien des autres types : pensez aux adresses IP.
- Une contrainte se marque `critical` et se place dans l'intermédiaire.
:::
