## L'horodatage

Un concurrent présente une recette d'affinage. La même que la nôtre, mot pour mot. « Nous l'avons depuis trois ans », dit-il. Anselme est furieux : c'est la sienne ! Il sort son cahier, daté de sa main.

Une date écrite de sa main ne prouve rien. Ce qu'il faut, c'est un **témoin** : quelqu'un qui n'a pas d'intérêt dans l'affaire, et qui dise « ce document existait, tel quel, à telle heure ». C'est le métier d'une **autorité d'horodatage**, en anglais *TSA*.

### Pourquoi cela concerne la PKI

Il y a une seconde raison, plus sournoise. Le certificat d'Inès vit un an. Dans trois ans, quelqu'un vérifie la lettre qu'elle a signée. Le certificat est expiré : refusé. Pire : un voleur qui aurait trouvé sa vieille clé pourrait signer une lettre aujourd'hui, en réglant son horloge deux ans en arrière.

Avec un témoin, tout s'éclaire : « cette signature existait **avant** l'expiration, et avant la révocation ». Elle reste bonne. C'est ce qui permet à un logiciel signé en 2020 de s'installer encore.

### Monter le guichet du temps

```console
root@srv-ac:~/emettrice# mkdir -m 700 /root/horodatage
root@srv-ac:~/emettrice# openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout /root/horodatage/tsa.key -out /root/horodatage/tsa.csr -subj '/C=FR/O=Fruitiere de Combelune/CN=Combelune Horodatage' 2> /dev/null
root@srv-ac:~/emettrice# openssl ca -config emettrice.cnf -batch -notext -passin file:private/phrase -extensions v3_horodatage -days 365 -in /root/horodatage/tsa.csr -out /root/horodatage/tsa.crt 2>&1 | grep updated
Database updated
root@srv-ac:~/emettrice# openssl x509 -in /root/horodatage/tsa.crt -noout -ext extendedKeyUsage
X509v3 Extended Key Usage: critical
    Time Stamping
root@srv-ac:~/emettrice# echo 01 > /root/horodatage/serial
root@srv-ac:~/emettrice# cat > /root/horodatage/tsa.cnf <<'FIN'
[ tsa ]
default_tsa       = combelune

[ combelune ]
serial            = /root/horodatage/serial
crypto_device     = builtin
signer_cert       = /root/horodatage/tsa.crt
certs             = /root/emettrice/emettrice.crt
signer_key        = /root/horodatage/tsa.key
signer_digest     = sha256
ess_cert_id_alg   = sha256
default_policy    = 1.3.6.1.4.1.99999.1.1
other_policies    = 1.3.6.1.4.1.99999.1.2
digests           = sha256, sha384, sha512
accuracy          = secs:1
ordering          = yes
tsa_name          = yes
FIN
```

Le métier `timeStamping` doit être seul et **critique** : la norme (RFC 3161) l'exige. Une clé qui date ne fait que dater.

### Une question sans rien révéler

Anselme ne veut montrer sa recette à personne, pas même au témoin. Il n'envoie que son **empreinte** :

```console
root@pc-admin:~/atelier# openssl ts -query -data recette.txt -sha256 -cert -out recette.tsq 2> /dev/null
root@pc-admin:~/atelier# openssl ts -query -in recette.tsq -text 2> /dev/null
Version: 1
Hash Algorithm: sha256
Message data:
    0000 - b8 81 fc 05 4f 27 b2 6b-99 cf 25 12 4f ec d6 bf   ....O'.k..%.O...
    0010 - 5e ef 75 95 14 c6 35 b2-39 e9 ca dc 52 f7 f6 ac   ^.u...5.9...R...
Policy OID: unspecified
Nonce: 0xB5EDF7E20A02A659
Certificate required: yes
Extensions:
root@pc-admin:~/atelier# openssl base64 -in recette.tsq
MEQCAQEwMTANBglghkgBZQMEAgEFAAQguIH8BU8nsmuZzyUST+zWv17vdZUUxjWy
OenK3FL39qwCCQC17ffiCgKmWQEB/w==
```

Une empreinte, un nombre au hasard pour ne pas recevoir une vieille réponse, et une demande : « joins ton certificat ». Le témoin ne saura jamais ce qu'il a daté.

### La réponse

```console
root@srv-ac:~/emettrice# cd /root/horodatage
root@srv-ac:~/horodatage# openssl base64 -d > recette.tsq <<'FIN'
MEQCAQEwMTANBglghkgBZQMEAgEFAAQguIH8BU8nsmuZzyUST+zWv17vdZUUxjWy
OenK3FL39qwCCQC17ffiCgKmWQEB/w==
FIN
root@srv-ac:~/horodatage# openssl ts -reply -config tsa.cnf -queryfile recette.tsq -out recette.tsr 2> /dev/null
root@srv-ac:~/horodatage# openssl base64 -in recette.tsr
MIIHyzADAgEAMIIHwgYJKoZIhvcNAQcCoIIHszCCB68CAQMxDzANBglghkgBZQME
AgEFADCB0gYLKoZIhvcNAQkQAQSggcIEgb8wgbwCAQEGCisGAQQBho0fAQEwMTAN
BglghkgBZQMEAgEFAAQguIH8BU8nsmuZzyUST+zWv17vdZUUxjWyOenK3FL39qwC
AQIYDzIwMjcwMTA1MDgwMjA2WjADAgEBAQH/AgkAte334goCplmgUaRPME0xCzAJ
BgNVBAYTAkZSMR8wHQYDVQQKDBZGcnVpdGllcmUgZGUgQ29tYmVsdW5lMR0wGwYD
VQQDDBRDb21iZWx1bmUgSG9yb2RhdGFnZaCCBUMwggJ3MIIB/qADAgECAhQ/eb0E
ZGNS6ZU4uicZrx3l8lR0pzAKBggqhkjOPQQDAjBPMQswCQYDVQQGEwJGUjEfMB0G
A1UECgwWRnJ1aXRpZXJlIGRlIENvbWJlbHVuZTEfMB0GA1UEAwwWQ29tYmVsdW5l
IEVtZXR0cmljZSBFMTAeFw0yNzAxMDUwODAyMDZaFw0yODAxMDUwODAyMDZaME0x
CzAJBgNVBAYTAkZSMR8wHQYDVQQKDBZGcnVpdGllcmUgZGUgQ29tYmVsdW5lMR0w
GwYDVQQDDBRDb21iZWx1bmUgSG9yb2RhdGFnZTBZMBMGByqGSM49AgEGCCqGSM49
AwEHA0IABIBnDdZPEm1J4taAOkOEsK1xJnHNgdYaxiOS1hT7kh6wMjWQQtGVmzYU
hLnw/zU3LegP400YvsE37lNnQ7sYxtujgbkwgbYwDAYDVR0TAQH/BAIwADAOBgNV
HQ8BAf8EBAMCB4AwFgYDVR0lAQH/BAwwCgYIKwYBBQUHAwgwHQYDVR0OBBYEFEJk
7MC4covz+Y8Bq36itzJI8hHOMB8GA1UdIwQYMBaAFO5F0P9dun0HcDzDkGd1G17V
Vy50MD4GA1UdHwQ3MDUwM6AxoC+GLWh0dHA6Ly9wa2kuY29tYmVsdW5lLmV4YW1w
bGUvZW1ldHRyaWNlLWUxLmNybDAKBggqhkjOPQQDAgNnADBkAjBe6QnzM57mEFUg
HTo3llUZ1sLBH3VZJJjMZfM3mrba40lxsOhzETtslh29DYO7CokCMGGiUGtT105q
w34jKXBRXgQ3UmThj2y60pAB0sLRkbPdc5lfPhT1r3i7qWokTeETczCCAsQwggJK
oAMCAQICEQCkIN9PmMkAbwcg7YcM+F1kMAoGCCqGSM49BAMDMEwxCzAJBgNVBAYT
AkZSMR8wHQYDVQQKDBZGcnVpdGllcmUgZGUgQ29tYmVsdW5lMRwwGgYDVQQDDBND
b21iZWx1bmUgUmFjaW5lIFIxMB4XDTI3MDEwNTA4MDAwM1oXDTMyMDEwNDA4MDAw
M1owTzELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1
bmUxHzAdBgNVBAMMFkNvbWJlbHVuZSBFbWV0dHJpY2UgRTEwdjAQBgcqhkjOPQIB
BgUrgQQAIgNiAASBwgpZ21LRfFAeCS+wQOEUjuGM/wbDBINfCfRy9mfLhptiADoi
eOko57D8GPBjrJQaKq2wyFwNnMMHdej9AK5X68fd0KwF/ck16ovGnh+kaB1fYKZB
x9IhQWKOcy/yjG2jgewwgekwEgYDVR0TAQH/BAgwBgEB/wIBADAOBgNVHQ8BAf8E
BAMCAYYwHQYDVR0OBBYEFO5F0P9dun0HcDzDkGd1G17VVy50MB8GA1UdIwQYMBaA
FFLeFyXUeePxfcDX/KY7FOARi8LEMEYGCCsGAQUFBwEBBDowODA2BggrBgEFBQcw
AoYqaHR0cDovL3BraS5jb21iZWx1bmUuZXhhbXBsZS9yYWNpbmUtcjEuY3J0MDsG
A1UdHwQ0MDIwMKAuoCyGKmh0dHA6Ly9wa2kuY29tYmVsdW5lLmV4YW1wbGUvcmFj
aW5lLXIxLmNybDAKBggqhkjOPQQDAwNoADBlAjARUf1TbSBlEnC0Bk+3F3jwkhoU
u7WLNKO7tu9DG3QpKIKHzV7eA00AXlis8neL0SgCMQDWiaWyZm2vWN0glqytckWU
qCGTGM7oUQDc/mQ+lfT5/vmIsjgZudq+W8OtX7G6OMkxggF7MIIBdwIBATBnME8x
CzAJBgNVBAYTAkZSMR8wHQYDVQQKDBZGcnVpdGllcmUgZGUgQ29tYmVsdW5lMR8w
HQYDVQQDDBZDb21iZWx1bmUgRW1ldHRyaWNlIEUxAhQ/eb0EZGNS6ZU4uicZrx3l
8lR0pzANBglghkgBZQMEAgEFAKCBpDAaBgkqhkiG9w0BCQMxDQYLKoZIhvcNAQkQ
AQQwHAYJKoZIhvcNAQkFMQ8XDTI3MDEwNTA4MDIwNlowLwYJKoZIhvcNAQkEMSIE
IM1fsV4Q4SV6BUSsJ9NH0ccY1lOecBeB05jGyxTwjGhBMDcGCyqGSIb3DQEJEAIv
MSgwJjAkMCIEIAuENbnUUPffL32FeUVGlrgKLVzjQbHMS/4QRZ8kzwwmMAoGCCqG
SM49BAMCBEcwRQIgXXQRPpj0+cYOsgkX9vW5S/SW1P73CzisJqAe21WSubICIQD4
wMRX4SdAN4w0s7KAoq2HKYUkl6L8zYQ/l/eFGRPwSg==
root@srv-ac:~/horodatage# cd /root/emettrice
```

En vrai, l'aller et le retour passent par HTTP, en une fraction de seconde. Nous les avons portés à la main pour les voir. Ouvrons l'enveloppe :

```console
root@pc-admin:~/atelier# openssl base64 -d > recette.tsr <<'FIN'
MIIHyzADAgEAMIIHwgYJKoZIhvcNAQcCoIIHszCCB68CAQMxDzANBglghkgBZQME
AgEFADCB0gYLKoZIhvcNAQkQAQSggcIEgb8wgbwCAQEGCisGAQQBho0fAQEwMTAN
BglghkgBZQMEAgEFAAQguIH8BU8nsmuZzyUST+zWv17vdZUUxjWyOenK3FL39qwC
AQIYDzIwMjcwMTA1MDgwMjA2WjADAgEBAQH/AgkAte334goCplmgUaRPME0xCzAJ
BgNVBAYTAkZSMR8wHQYDVQQKDBZGcnVpdGllcmUgZGUgQ29tYmVsdW5lMR0wGwYD
VQQDDBRDb21iZWx1bmUgSG9yb2RhdGFnZaCCBUMwggJ3MIIB/qADAgECAhQ/eb0E
ZGNS6ZU4uicZrx3l8lR0pzAKBggqhkjOPQQDAjBPMQswCQYDVQQGEwJGUjEfMB0G
A1UECgwWRnJ1aXRpZXJlIGRlIENvbWJlbHVuZTEfMB0GA1UEAwwWQ29tYmVsdW5l
IEVtZXR0cmljZSBFMTAeFw0yNzAxMDUwODAyMDZaFw0yODAxMDUwODAyMDZaME0x
CzAJBgNVBAYTAkZSMR8wHQYDVQQKDBZGcnVpdGllcmUgZGUgQ29tYmVsdW5lMR0w
GwYDVQQDDBRDb21iZWx1bmUgSG9yb2RhdGFnZTBZMBMGByqGSM49AgEGCCqGSM49
AwEHA0IABIBnDdZPEm1J4taAOkOEsK1xJnHNgdYaxiOS1hT7kh6wMjWQQtGVmzYU
hLnw/zU3LegP400YvsE37lNnQ7sYxtujgbkwgbYwDAYDVR0TAQH/BAIwADAOBgNV
HQ8BAf8EBAMCB4AwFgYDVR0lAQH/BAwwCgYIKwYBBQUHAwgwHQYDVR0OBBYEFEJk
7MC4covz+Y8Bq36itzJI8hHOMB8GA1UdIwQYMBaAFO5F0P9dun0HcDzDkGd1G17V
Vy50MD4GA1UdHwQ3MDUwM6AxoC+GLWh0dHA6Ly9wa2kuY29tYmVsdW5lLmV4YW1w
bGUvZW1ldHRyaWNlLWUxLmNybDAKBggqhkjOPQQDAgNnADBkAjBe6QnzM57mEFUg
HTo3llUZ1sLBH3VZJJjMZfM3mrba40lxsOhzETtslh29DYO7CokCMGGiUGtT105q
w34jKXBRXgQ3UmThj2y60pAB0sLRkbPdc5lfPhT1r3i7qWokTeETczCCAsQwggJK
oAMCAQICEQCkIN9PmMkAbwcg7YcM+F1kMAoGCCqGSM49BAMDMEwxCzAJBgNVBAYT
AkZSMR8wHQYDVQQKDBZGcnVpdGllcmUgZGUgQ29tYmVsdW5lMRwwGgYDVQQDDBND
b21iZWx1bmUgUmFjaW5lIFIxMB4XDTI3MDEwNTA4MDAwM1oXDTMyMDEwNDA4MDAw
M1owTzELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1
bmUxHzAdBgNVBAMMFkNvbWJlbHVuZSBFbWV0dHJpY2UgRTEwdjAQBgcqhkjOPQIB
BgUrgQQAIgNiAASBwgpZ21LRfFAeCS+wQOEUjuGM/wbDBINfCfRy9mfLhptiADoi
eOko57D8GPBjrJQaKq2wyFwNnMMHdej9AK5X68fd0KwF/ck16ovGnh+kaB1fYKZB
x9IhQWKOcy/yjG2jgewwgekwEgYDVR0TAQH/BAgwBgEB/wIBADAOBgNVHQ8BAf8E
BAMCAYYwHQYDVR0OBBYEFO5F0P9dun0HcDzDkGd1G17VVy50MB8GA1UdIwQYMBaA
FFLeFyXUeePxfcDX/KY7FOARi8LEMEYGCCsGAQUFBwEBBDowODA2BggrBgEFBQcw
AoYqaHR0cDovL3BraS5jb21iZWx1bmUuZXhhbXBsZS9yYWNpbmUtcjEuY3J0MDsG
A1UdHwQ0MDIwMKAuoCyGKmh0dHA6Ly9wa2kuY29tYmVsdW5lLmV4YW1wbGUvcmFj
aW5lLXIxLmNybDAKBggqhkjOPQQDAwNoADBlAjARUf1TbSBlEnC0Bk+3F3jwkhoU
u7WLNKO7tu9DG3QpKIKHzV7eA00AXlis8neL0SgCMQDWiaWyZm2vWN0glqytckWU
qCGTGM7oUQDc/mQ+lfT5/vmIsjgZudq+W8OtX7G6OMkxggF7MIIBdwIBATBnME8x
CzAJBgNVBAYTAkZSMR8wHQYDVQQKDBZGcnVpdGllcmUgZGUgQ29tYmVsdW5lMR8w
HQYDVQQDDBZDb21iZWx1bmUgRW1ldHRyaWNlIEUxAhQ/eb0EZGNS6ZU4uicZrx3l
8lR0pzANBglghkgBZQMEAgEFAKCBpDAaBgkqhkiG9w0BCQMxDQYLKoZIhvcNAQkQ
AQQwHAYJKoZIhvcNAQkFMQ8XDTI3MDEwNTA4MDIwNlowLwYJKoZIhvcNAQkEMSIE
IM1fsV4Q4SV6BUSsJ9NH0ccY1lOecBeB05jGyxTwjGhBMDcGCyqGSIb3DQEJEAIv
MSgwJjAkMCIEIAuENbnUUPffL32FeUVGlrgKLVzjQbHMS/4QRZ8kzwwmMAoGCCqG
SM49BAMCBEcwRQIgXXQRPpj0+cYOsgkX9vW5S/SW1P73CzisJqAe21WSubICIQD4
wMRX4SdAN4w0s7KAoq2HKYUkl6L8zYQ/l/eFGRPwSg==
FIN
root@pc-admin:~/atelier# openssl ts -reply -in recette.tsr -text 2> /dev/null
Status info:
Status: Granted.
Status description: unspecified
Failure info: unspecified

TST info:
Version: 1
Policy OID: 1.3.6.1.4.1.99999.1.1
Hash Algorithm: sha256
Message data:
    0000 - b8 81 fc 05 4f 27 b2 6b-99 cf 25 12 4f ec d6 bf   ....O'.k..%.O...
    0010 - 5e ef 75 95 14 c6 35 b2-39 e9 ca dc 52 f7 f6 ac   ^.u...5.9...R...
Serial number: 0x02
Time stamp: Jan  5 08:02:06 2027 GMT
Accuracy: 0x01 seconds, unspecified millis, unspecified micros
Ordering: yes
Nonce: 0xB5EDF7E20A02A659
TSA: DirName:/C=FR/O=Fruitiere de Combelune/CN=Combelune Horodatage
Extensions:
```

L'empreinte de la question, une heure, un numéro, et la signature du témoin. `Accuracy` est honnête : « à une seconde près ». Tout repose sur l'horloge du serveur : une TSA qui se trompe d'heure ment avec une signature valable.

### Devant le juge

```console
root@pc-admin:~/atelier# openssl ts -verify -data recette.txt -in recette.tsr -CApath /etc/ssl/certs -untrusted emettrice.crt 2> /dev/null
Verification: OK
root@pc-admin:~/atelier# cp recette.txt recette-bis.txt; echo "Ajouter du cumin." >> recette-bis.txt
root@pc-admin:~/atelier# openssl ts -verify -data recette-bis.txt -in recette.tsr -CApath /etc/ssl/certs -untrusted emettrice.crt 2>&1 | grep -v configuration
Verification: FAILED
40B7FF9F267F0000:error:17800067:time stamp routines:ts_check_imprints:message imprint mismatch:../crypto/ts/ts_rsp_verify.c:512:
```

La recette d'origine : `OK`. La même avec du cumin : l'empreinte ne correspond plus.

::: question
Mais ce témoin, c'est nous ! Le concurrent va rire.
:::

Il aura raison. Un témoin ne vaut que s'il est **indépendant**. Notre TSA convient pour nos propres archives. Pour convaincre un tribunal, il faut un tiers reconnu. En Europe, le règlement eIDAS définit un horodatage « qualifié », fourni par un prestataire contrôlé, et présumé exact : c'est à celui qui le conteste de prouver l'erreur.

::: info
Le certificat du témoin finit par expirer, lui aussi. Les archives de longue durée se font donc **re-dater** tous les quelques années, avant la fin, avec des algorithmes récents : un jeton qui protège le document *et* le jeton précédent. Comme un vernis que l'on repasse.
:::

::: summary
- Un jeton d'horodatage dit : « cette **empreinte** existait à cette heure ». Il ne dit pas qui a écrit, ni si c'est vrai.
- Il permet à une signature de survivre à l'expiration de son certificat.
- Le métier `timeStamping`, seul et critique, une horloge juste, et un témoin indépendant.
- Le témoin ne voit jamais le document.
:::
