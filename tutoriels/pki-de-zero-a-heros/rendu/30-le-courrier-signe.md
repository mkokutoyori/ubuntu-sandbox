# Partie 7 : Au-delà du Web {.part}

::: part-intro
Les certificats ne servent pas qu'aux sites. Ils signent des lettres, datent des documents, ouvrent des serveurs, relient des routeurs. Dans cette partie, la même autorité, les mêmes idées, et cinq métiers nouveaux. Vous verrez qu'on ne réapprend presque rien.
:::

## Le courrier signé

Vendredi, un fournisseur appelle : « J'ai bien reçu votre message, le Comté 18 mois passe à 12 euros ! » Personne n'a écrit cela. L'expéditeur était pourtant *ines@combelune.example*.

Le champ « De : » d'un message est comme l'adresse au dos d'une enveloppe : on y écrit ce que l'on veut. TLS n'y change rien. Il protège le **transport**, d'un serveur de courrier à l'autre. Une fois la lettre posée, elle ne prouve plus rien.

Il faut signer la lettre elle-même. Le format s'appelle **CMS** (*Cryptographic Message Syntax*), et son usage dans le courrier, **S/MIME**.

### Deux cartes pour écrire

Un nouveau métier, donc un nouveau profil. Nous en ajoutons deux au règlement de l'émettrice, le second servira au chapitre suivant :

```console
root@srv-ac:~/releve# cd /root/emettrice
root@srv-ac:~/emettrice# cat >> emettrice.cnf <<'FIN'

[ v3_courrier ]
basicConstraints       = critical, CA:FALSE
keyUsage               = critical, digitalSignature, keyAgreement
extendedKeyUsage       = emailProtection
subjectKeyIdentifier   = hash
authorityKeyIdentifier = keyid:always
crlDistributionPoints  = URI:http://pki.combelune.example/emettrice-e1.crl

[ v3_horodatage ]
basicConstraints       = critical, CA:FALSE
keyUsage               = critical, digitalSignature
extendedKeyUsage       = critical, timeStamping
subjectKeyIdentifier   = hash
authorityKeyIdentifier = keyid:always
crlDistributionPoints  = URI:http://pki.combelune.example/emettrice-e1.crl
FIN
root@srv-ac:~/emettrice# grep -c "" emettrice.cnf
64
```

Dans le premier, `emailProtection` est le métier du courrier. `digitalSignature` sert à signer, et `keyAgreement` à recevoir des messages chiffrés avec une clé à courbe elliptique.

Les demandes portent une **adresse de courrier** dans le SAN. C'est elle, et non le nom, que le logiciel compare avec l'expéditeur.

```console
root@pc-admin:~/atelier# cd /root/atelier
root@pc-admin:~/atelier# openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout ines-mail.key -out ines-mail.csr -subj '/C=FR/O=Fruitiere de Combelune/CN=Ines' -addext 'subjectAltName=email:ines@combelune.example' 2> /dev/null
root@pc-admin:~/atelier# openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout blanche-mail.key -out blanche-mail.csr -subj '/C=FR/O=Fruitiere de Combelune/CN=Blanche Perrodin' -addext 'subjectAltName=email:blanche@combelune.example' 2> /dev/null
root@pc-admin:~/atelier# cat ines-mail.csr blanche-mail.csr
-----BEGIN CERTIFICATE REQUEST-----
MIIBLDCB0wIBADA9MQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTENMAsGA1UEAwwESW5lczBZMBMGByqGSM49AgEGCCqGSM49AwEH
A0IABDeoYAKzlbYADpF01lGt772kitzjo34nIrJw6sJ8i5CdwfNDGGbXaU6uvozx
fMQ92N9P1pkiU03G1ZsQE/t8tfegNDAyBgkqhkiG9w0BCQ4xJTAjMCEGA1UdEQQa
MBiBFmluZXNAY29tYmVsdW5lLmV4YW1wbGUwCgYIKoZIzj0EAwIDSAAwRQIhANYc
lw6VOLHhDhfnqnPAOmlzkoOG4z1DmUjqw9bZIHtDAiA7pKS3Llr/wAoQvpksS4j9
j8buFTxwEimVIFkoNMI2uA==
-----END CERTIFICATE REQUEST-----
-----BEGIN CERTIFICATE REQUEST-----
MIIBOjCB4gIBADBJMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEZMBcGA1UEAwwQQmxhbmNoZSBQZXJyb2RpbjBZMBMGByqGSM49
AgEGCCqGSM49AwEHA0IABORs7GN4vk/jc/0EpgtTbTvsyIXVQkUpwoCcjwT5xswH
QXvdCHkcT2eRCQF8cnRVjDdQQ5MlZ/oy7K6D8THXjv+gNzA1BgkqhkiG9w0BCQ4x
KDAmMCQGA1UdEQQdMBuBGWJsYW5jaGVAY29tYmVsdW5lLmV4YW1wbGUwCgYIKoZI
zj0EAwIDRwAwRAIgXYyTwJ03uc5L5e1DIDltlfFZSji5Fdh8Mv19lVf//7sCIC9i
IEX5siPvCzx4aVXS18UaOn2hNMeoiV+GbX+sT9oT
-----END CERTIFICATE REQUEST-----
```

```console
root@srv-ac:~/emettrice# cat > deux.csr <<'FIN'
-----BEGIN CERTIFICATE REQUEST-----
MIIBLDCB0wIBADA9MQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTENMAsGA1UEAwwESW5lczBZMBMGByqGSM49AgEGCCqGSM49AwEH
A0IABDeoYAKzlbYADpF01lGt772kitzjo34nIrJw6sJ8i5CdwfNDGGbXaU6uvozx
fMQ92N9P1pkiU03G1ZsQE/t8tfegNDAyBgkqhkiG9w0BCQ4xJTAjMCEGA1UdEQQa
MBiBFmluZXNAY29tYmVsdW5lLmV4YW1wbGUwCgYIKoZIzj0EAwIDSAAwRQIhANYc
lw6VOLHhDhfnqnPAOmlzkoOG4z1DmUjqw9bZIHtDAiA7pKS3Llr/wAoQvpksS4j9
j8buFTxwEimVIFkoNMI2uA==
-----END CERTIFICATE REQUEST-----
-----BEGIN CERTIFICATE REQUEST-----
MIIBOjCB4gIBADBJMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEZMBcGA1UEAwwQQmxhbmNoZSBQZXJyb2RpbjBZMBMGByqGSM49
AgEGCCqGSM49AwEHA0IABORs7GN4vk/jc/0EpgtTbTvsyIXVQkUpwoCcjwT5xswH
QXvdCHkcT2eRCQF8cnRVjDdQQ5MlZ/oy7K6D8THXjv+gNzA1BgkqhkiG9w0BCQ4x
KDAmMCQGA1UdEQQdMBuBGWJsYW5jaGVAY29tYmVsdW5lLmV4YW1wbGUwCgYIKoZI
zj0EAwIDRwAwRAIgXYyTwJ03uc5L5e1DIDltlfFZSji5Fdh8Mv19lVf//7sCIC9i
IEX5siPvCzx4aVXS18UaOn2hNMeoiV+GbX+sT9oT
-----END CERTIFICATE REQUEST-----
FIN
root@srv-ac:~/emettrice# awk '/BEGIN/ { n++ } { print > ("mail" n ".csr") }' deux.csr
root@srv-ac:~/emettrice# openssl ca -config emettrice.cnf -batch -notext -passin file:private/phrase -extensions v3_courrier -days 365 -in mail1.csr -out ines-mail.crt 2>&1 | grep -E "commonName|updated"
commonName            :ASN.1 12:'Ines'
Database updated
root@srv-ac:~/emettrice# openssl ca -config emettrice.cnf -batch -notext -passin file:private/phrase -extensions v3_courrier -days 365 -in mail2.csr -out blanche-mail.crt 2>&1 | grep -E "commonName|updated"
commonName            :ASN.1 12:'Blanche Perrodin'
Database updated
root@srv-ac:~/emettrice# rm deux.csr mail1.csr mail2.csr
root@srv-ac:~/emettrice# cat ines-mail.crt blanche-mail.crt
-----BEGIN CERTIFICATE-----
MIICiDCCAg6gAwIBAgIUdwXpOkTROr9CGAySQx07U14IvJUwCgYIKoZIzj0EAwIw
TzELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
HzAdBgNVBAMMFkNvbWJlbHVuZSBFbWV0dHJpY2UgRTEwHhcNMjcwMTA1MDgwMjA2
WhcNMjgwMTA1MDgwMjA2WjA9MQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRp
ZXJlIGRlIENvbWJlbHVuZTENMAsGA1UEAwwESW5lczBZMBMGByqGSM49AgEGCCqG
SM49AwEHA0IABDeoYAKzlbYADpF01lGt772kitzjo34nIrJw6sJ8i5CdwfNDGGbX
aU6uvozxfMQ92N9P1pkiU03G1ZsQE/t8tfejgdkwgdYwDAYDVR0TAQH/BAIwADAO
BgNVHQ8BAf8EBAMCA4gwEwYDVR0lBAwwCgYIKwYBBQUHAwQwHQYDVR0OBBYEFHqH
dcYcU1f+P+o8pONJYBKbbqFUMB8GA1UdIwQYMBaAFDECx7mXlT8KdutMiome29qb
tNuSMD4GA1UdHwQ3MDUwM6AxoC+GLWh0dHA6Ly9wa2kuY29tYmVsdW5lLmV4YW1w
bGUvZW1ldHRyaWNlLWUxLmNybDAhBgNVHREEGjAYgRZpbmVzQGNvbWJlbHVuZS5l
eGFtcGxlMAoGCCqGSM49BAMCA2gAMGUCMQDuHkimdO3otxNdd8W4PR2cuIhVNdTQ
dpRmZhv0a+yQTNl4gBLvViXzoeLL/eV4O20CMFviW2HsKn6VDKqZFwlm9SU6dQak
f9rvony9Ae+wwv7XfDH1Js7Od7YiotC155Dg+A==
-----END CERTIFICATE-----
-----BEGIN CERTIFICATE-----
MIICmDCCAh2gAwIBAgIUSyKwKPsK6VZEdmB5Mb9Z6vccqHcwCgYIKoZIzj0EAwIw
TzELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
HzAdBgNVBAMMFkNvbWJlbHVuZSBFbWV0dHJpY2UgRTEwHhcNMjcwMTA1MDgwMjA2
WhcNMjgwMTA1MDgwMjA2WjBJMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRp
ZXJlIGRlIENvbWJlbHVuZTEZMBcGA1UEAwwQQmxhbmNoZSBQZXJyb2RpbjBZMBMG
ByqGSM49AgEGCCqGSM49AwEHA0IABORs7GN4vk/jc/0EpgtTbTvsyIXVQkUpwoCc
jwT5xswHQXvdCHkcT2eRCQF8cnRVjDdQQ5MlZ/oy7K6D8THXjv+jgdwwgdkwDAYD
VR0TAQH/BAIwADAOBgNVHQ8BAf8EBAMCA4gwEwYDVR0lBAwwCgYIKwYBBQUHAwQw
HQYDVR0OBBYEFHANXNmRqjgHzofvgSMUOarqhfA3MB8GA1UdIwQYMBaAFDECx7mX
lT8KdutMiome29qbtNuSMD4GA1UdHwQ3MDUwM6AxoC+GLWh0dHA6Ly9wa2kuY29t
YmVsdW5lLmV4YW1wbGUvZW1ldHRyaWNlLWUxLmNybDAkBgNVHREEHTAbgRlibGFu
Y2hlQGNvbWJlbHVuZS5leGFtcGxlMAoGCCqGSM49BAMCA2kAMGYCMQDED6EWu55m
hDuyBZuMelWREHsniqBGxTTAvO0wCl6MJ11lzfD+h8zq4PxUIVp9374CMQDkGFKT
19uuaR2c9pZT0pSAlDhGP5MSwMJ5IlqJNlPstRxBKaYRzGoI3PSVKZ01vJE=
-----END CERTIFICATE-----
```

::: warning
En vrai, chacun fabrique sa clé sur **son** poste. Ici, pour ne pas multiplier les machines, vous jouez Inès et Blanche sur `PC-ADMIN`. Et avant de signer, le guichet vérifie que la personne lit bien le courrier de cette adresse, en lui envoyant un code par exemple.
:::

### Signer

```console
root@pc-admin:~/atelier# cat > ines-mail.crt <<'FIN'
-----BEGIN CERTIFICATE-----
MIICiDCCAg6gAwIBAgIUdwXpOkTROr9CGAySQx07U14IvJUwCgYIKoZIzj0EAwIw
TzELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
HzAdBgNVBAMMFkNvbWJlbHVuZSBFbWV0dHJpY2UgRTEwHhcNMjcwMTA1MDgwMjA2
WhcNMjgwMTA1MDgwMjA2WjA9MQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRp
ZXJlIGRlIENvbWJlbHVuZTENMAsGA1UEAwwESW5lczBZMBMGByqGSM49AgEGCCqG
SM49AwEHA0IABDeoYAKzlbYADpF01lGt772kitzjo34nIrJw6sJ8i5CdwfNDGGbX
aU6uvozxfMQ92N9P1pkiU03G1ZsQE/t8tfejgdkwgdYwDAYDVR0TAQH/BAIwADAO
BgNVHQ8BAf8EBAMCA4gwEwYDVR0lBAwwCgYIKwYBBQUHAwQwHQYDVR0OBBYEFHqH
dcYcU1f+P+o8pONJYBKbbqFUMB8GA1UdIwQYMBaAFDECx7mXlT8KdutMiome29qb
tNuSMD4GA1UdHwQ3MDUwM6AxoC+GLWh0dHA6Ly9wa2kuY29tYmVsdW5lLmV4YW1w
bGUvZW1ldHRyaWNlLWUxLmNybDAhBgNVHREEGjAYgRZpbmVzQGNvbWJlbHVuZS5l
eGFtcGxlMAoGCCqGSM49BAMCA2gAMGUCMQDuHkimdO3otxNdd8W4PR2cuIhVNdTQ
dpRmZhv0a+yQTNl4gBLvViXzoeLL/eV4O20CMFviW2HsKn6VDKqZFwlm9SU6dQak
f9rvony9Ae+wwv7XfDH1Js7Od7YiotC155Dg+A==
-----END CERTIFICATE-----
FIN
root@pc-admin:~/atelier# cat > blanche-mail.crt <<'FIN'
-----BEGIN CERTIFICATE-----
MIICmDCCAh2gAwIBAgIUSyKwKPsK6VZEdmB5Mb9Z6vccqHcwCgYIKoZIzj0EAwIw
TzELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
HzAdBgNVBAMMFkNvbWJlbHVuZSBFbWV0dHJpY2UgRTEwHhcNMjcwMTA1MDgwMjA2
WhcNMjgwMTA1MDgwMjA2WjBJMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRp
ZXJlIGRlIENvbWJlbHVuZTEZMBcGA1UEAwwQQmxhbmNoZSBQZXJyb2RpbjBZMBMG
ByqGSM49AgEGCCqGSM49AwEHA0IABORs7GN4vk/jc/0EpgtTbTvsyIXVQkUpwoCc
jwT5xswHQXvdCHkcT2eRCQF8cnRVjDdQQ5MlZ/oy7K6D8THXjv+jgdwwgdkwDAYD
VR0TAQH/BAIwADAOBgNVHQ8BAf8EBAMCA4gwEwYDVR0lBAwwCgYIKwYBBQUHAwQw
HQYDVR0OBBYEFHANXNmRqjgHzofvgSMUOarqhfA3MB8GA1UdIwQYMBaAFDECx7mX
lT8KdutMiome29qbtNuSMD4GA1UdHwQ3MDUwM6AxoC+GLWh0dHA6Ly9wa2kuY29t
YmVsdW5lLmV4YW1wbGUvZW1ldHRyaWNlLWUxLmNybDAkBgNVHREEHTAbgRlibGFu
Y2hlQGNvbWJlbHVuZS5leGFtcGxlMAoGCCqGSM49BAMCA2kAMGYCMQDED6EWu55m
hDuyBZuMelWREHsniqBGxTTAvO0wCl6MJ11lzfD+h8zq4PxUIVp9374CMQDkGFKT
19uuaR2c9pZT0pSAlDhGP5MSwMJ5IlqJNlPstRxBKaYRzGoI3PSVKZ01vJE=
-----END CERTIFICATE-----
FIN
root@pc-admin:~/atelier# echo "Lundi, le Comte 18 mois passe a 24 euros le kilo." > lettre.txt
root@pc-admin:~/atelier# openssl cms -sign -text -in lettre.txt -signer ines-mail.crt -inkey ines-mail.key -certfile emettrice.crt -out signee.eml -from ines@combelune.example -to blanche@combelune.example -subject "Nouveau prix"
root@pc-admin:~/atelier# head -n 17 signee.eml
To: blanche@combelune.example
From: ines@combelune.example
Subject: Nouveau prix
MIME-Version: 1.0
Content-Type: multipart/signed; protocol="application/pkcs7-signature"; micalg="sha-256"; boundary="----90FF15E5BB501A4C324F66ABC7C97650"

This is an S/MIME signed message

------90FF15E5BB501A4C324F66ABC7C97650
Content-Type: text/plain

Lundi, le Comte 18 mois passe a 24 euros le kilo.

------90FF15E5BB501A4C324F66ABC7C97650
Content-Type: application/pkcs7-signature; name="smime.p7s"
Content-Transfer-Encoding: base64
Content-Disposition: attachment; filename="smime.p7s"
```

Regardez la structure : un message en deux morceaux. D'abord le texte, **lisible par tous**, même par un vieux logiciel qui ne connaît pas S/MIME. Ensuite, la signature, dans une pièce jointe nommée `smime.p7s`. Vous en avez sûrement déjà reçu une, sans savoir quoi en faire.

Le certificat d'Inès et celui de l'émettrice voyagent avec : le destinataire a tout ce qu'il faut pour vérifier, sauf la racine, qu'il doit déjà avoir.

```console
root@pc-admin:~/atelier# openssl cms -verify -text -in signee.eml -signer expediteur.crt
Lundi, le Comte 18 mois passe a 24 euros le kilo.
CMS Verification successful
root@pc-admin:~/atelier# openssl x509 -in expediteur.crt -noout -subject -ext subjectAltName
subject=C = FR, O = Fruitiere de Combelune, CN = Ines
X509v3 Subject Alternative Name:
    email:ines@combelune.example
```

`openssl` a extrait le certificat du signataire. C'est à **nous** de comparer son adresse avec celle de l'expéditeur. Un logiciel de courrier le fait tout seul, et affiche un petit sceau.

### Le prix du fournisseur

```console
root@pc-admin:~/atelier# sed 's/24 euros/12 euros/' signee.eml > falsifiee.eml
root@pc-admin:~/atelier# openssl cms -verify -text -in falsifiee.eml -out /dev/null
CMS Verification failure
4087C361A77F0000:error:1700009E:CMS routines:CMS_SignerInfo_verify_content:verification failure:../crypto/cms/cms_sd.c:980:
4087C361A77F0000:error:1700006D:CMS routines:CMS_verify:content verify error:../crypto/cms/cms_smime.c:456:
```

Un chiffre changé, et la signature tombe.

::: question
Et si le Faussaire enlève simplement la signature ?
:::

Alors le message arrive nu, comme tous les autres. Rien ne crie. Une signature ne protège que des gens habitués à la **voir**, et surpris de ne plus la voir. C'est la vraie difficulté de S/MIME, et elle n'est pas technique.

### Chiffrer

Pour qu'une lettre ne soit lue que de Blanche, il faut **le certificat de Blanche**. On n'écrit pas avec sa propre clé, on ferme avec le cadenas de l'autre. Nous chiffrons ici le message déjà signé :

```console
root@pc-admin:~/atelier# openssl cms -encrypt -aes-256-cbc -in signee.eml -out secrete.eml -subject "Nouveau prix" blanche-mail.crt
root@pc-admin:~/atelier# head -n 9 secrete.eml
Subject: Nouveau prix
MIME-Version: 1.0
Content-Disposition: attachment; filename="smime.p7m"
Content-Type: application/pkcs7-mime; smime-type=enveloped-data; name="smime.p7m"
Content-Transfer-Encoding: base64

MIIN6QYJKoZIhvcNAQcDoIIN2jCCDdYCAQIxggENoYIBCQIBA6BRoU8wCQYHKoZI
zj0CAQNCAAQVN7bZvR0KRmFEW1l0f7mCUqDt29olLukN7I9zBfZSzinr2XHqA2kK
4D/Joyw8fc8BVAP9D6FAp2htXeAB6SpUMBgGCSuBBRCGSD8AAjALBglghkgBZQME
```

L'objet, lui, reste en clair ! C'est un défaut connu du format : ne mettez rien de secret dans l'objet.

```console
root@pc-admin:~/atelier# openssl cms -decrypt -in secrete.eml -recip blanche-mail.crt -inkey blanche-mail.key -out ouverte.eml
root@pc-admin:~/atelier# openssl cms -verify -text -in ouverte.eml
Lundi, le Comte 18 mois passe a 24 euros le kilo.
CMS Verification successful
root@pc-admin:~/atelier# openssl cms -decrypt -in secrete.eml -recip ines-mail.crt -inkey ines-mail.key -out /dev/null
Error decrypting CMS using private key
40A7A782127F0000:error:17000084:CMS routines:CMS_decrypt_set1_pkey_and_peer:no matching recipient:../crypto/cms/cms_smime.c:774:
```

Blanche ouvre, puis vérifie la signature à l'intérieur. Inès, elle, ne peut plus relire son propre message. Les logiciels de courrier chiffrent donc aussi pour l'expéditeur.

::: warning
Une clé de **signature** perdue n'est pas un drame : on en refait une. Une clé de **chiffrement** perdue emporte tous les anciens messages avec elle. Dans une entreprise, on sépare les deux, et l'on garde une copie protégée de la seconde. Jamais de la première : une copie de votre clé de signature, c'est quelqu'un d'autre qui peut signer à votre place.
:::

### Signer autre chose que du courrier

CMS signe n'importe quel fichier. La signature peut vivre à côté, on dit qu'elle est **détachée** :

```console
root@pc-admin:~/atelier# openssl cms -sign -binary -in recette.txt -signer ines-mail.crt -inkey ines-mail.key -certfile emettrice.crt -outform PEM -out recette.p7s
root@pc-admin:~/atelier# openssl cms -verify -binary -inform PEM -in recette.p7s -content recette.txt -out /dev/null
CMS Verification successful
root@pc-admin:~/atelier# openssl cms -cmsout -print -inform PEM -in recette.p7s | grep -A 2 signingTime
            object: signingTime (1.2.840.113549.1.9.5)
            set:
              UTCTIME:Jan  5 08:02:06 2027 GMT
```

La recette est intacte, sa signature est dans un second fichier. Les signatures des documents PDF et celles de beaucoup de logiciels reposent sur ce même format.

Et tiens, il y a une heure dans la signature, `signingTime`. Pratique. Mais qui l'a écrite ? L'ordinateur d'Inès. Elle peut y mettre l'heure qu'elle veut…

::: summary
- TLS protège le transport, **S/MIME** la lettre elle-même.
- Signer : avec **ma** clé. Chiffrer : avec le certificat **du destinataire**.
- Le nom vérifié est l'adresse de courrier, dans le SAN.
- L'objet d'un message chiffré reste lisible.
- On sauvegarde une clé de chiffrement, jamais une clé de signature.
:::
