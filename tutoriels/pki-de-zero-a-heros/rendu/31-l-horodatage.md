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
Nonce: 0x6FB3EC892A2BD382
Certificate required: yes
Extensions:
root@pc-admin:~/atelier# openssl base64 -in recette.tsq
MEMCAQEwMTANBglghkgBZQMEAgEFAAQguIH8BU8nsmuZzyUST+zWv17vdZUUxjWy
OenK3FL39qwCCG+z7IkqK9OCAQH/
```

Une empreinte, un nombre au hasard pour ne pas recevoir une vieille réponse, et une demande : « joins ton certificat ». Le témoin ne saura jamais ce qu'il a daté.

### La réponse

```console
root@srv-ac:~/emettrice# cd /root/horodatage
root@srv-ac:~/horodatage# openssl base64 -d > recette.tsq <<'FIN'
MEMCAQEwMTANBglghkgBZQMEAgEFAAQguIH8BU8nsmuZzyUST+zWv17vdZUUxjWy
OenK3FL39qwCCG+z7IkqK9OCAQH/
FIN
root@srv-ac:~/horodatage# openssl ts -reply -config tsa.cnf -queryfile recette.tsq -out recette.tsr 2> /dev/null
root@srv-ac:~/horodatage# openssl base64 -in recette.tsr
MIIHzDADAgEAMIIHwwYJKoZIhvcNAQcCoIIHtDCCB7ACAQMxDzANBglghkgBZQME
AgEFADCB0QYLKoZIhvcNAQkQAQSggcEEgb4wgbsCAQEGCisGAQQBho0fAQEwMTAN
BglghkgBZQMEAgEFAAQguIH8BU8nsmuZzyUST+zWv17vdZUUxjWyOenK3FL39qwC
AQIYDzIwMjcwMTA1MDgwMjA2WjADAgEBAQH/Aghvs+yJKivTgqBRpE8wTTELMAkG
A1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHTAbBgNV
BAMMFENvbWJlbHVuZSBIb3JvZGF0YWdloIIFRDCCAncwggH+oAMCAQICFGznaGPn
y0Y4knyfHHSaVdpkmikDMAoGCCqGSM49BAMCME8xCzAJBgNVBAYTAkZSMR8wHQYD
VQQKDBZGcnVpdGllcmUgZGUgQ29tYmVsdW5lMR8wHQYDVQQDDBZDb21iZWx1bmUg
RW1ldHRyaWNlIEUxMB4XDTI3MDEwNTA4MDIwNloXDTI4MDEwNTA4MDIwNlowTTEL
MAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHTAb
BgNVBAMMFENvbWJlbHVuZSBIb3JvZGF0YWdlMFkwEwYHKoZIzj0CAQYIKoZIzj0D
AQcDQgAEz9pN6GsRijtzijgAuuaV+lLo2+q45gFY+BDcRZOWo5LpVCOt9brtTiug
uV6ri4PRxho9d1E9oTahCI8WbmsTqaOBuTCBtjAMBgNVHRMBAf8EAjAAMA4GA1Ud
DwEB/wQEAwIHgDAWBgNVHSUBAf8EDDAKBggrBgEFBQcDCDAdBgNVHQ4EFgQUTOGe
OYwh5HN5VjSqcAihDO4XpKAwHwYDVR0jBBgwFoAUz2qLKs3TwS1kNfwNx/duYpw0
tNIwPgYDVR0fBDcwNTAzoDGgL4YtaHR0cDovL3BraS5jb21iZWx1bmUuZXhhbXBs
ZS9lbWV0dHJpY2UtZTEuY3JsMAoGCCqGSM49BAMCA2cAMGQCMEa+AoOh6SmK4QOg
+3tniPONoWwNRmdLt+rGymFVE+WQtRjPtpdeJt/C0UVtwu23TQIwNre7udQTbL2X
DmQJfyjtd+AuMOHB2iTxZmTO0CYbW+r2Uzyc52yc0jv204EV1oopMIICxTCCAkqg
AwIBAgIRANPdux7VZKy0pUx/4vXcnScwCgYIKoZIzj0EAwMwTDELMAkGA1UEBhMC
RlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHDAaBgNVBAMME0Nv
bWJlbHVuZSBSYWNpbmUgUjEwHhcNMjcwMTA1MDgwMDAzWhcNMzIwMTA0MDgwMDAz
WjBPMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRlIENvbWJlbHVu
ZTEfMB0GA1UEAwwWQ29tYmVsdW5lIEVtZXR0cmljZSBFMTB2MBAGByqGSM49AgEG
BSuBBAAiA2IABDuA6NkbXDsK1UwEDSAx90IzumiXZ0ohH3AmzQafspalzsDIkfVB
fsXzWnulpMvQF+OtvthH4/sB0aKCilSewyV9IYLWaObz39PUTV1jgNMliZbV2Ju9
aVwyCgJICZ1nz6OB7DCB6TASBgNVHRMBAf8ECDAGAQH/AgEAMA4GA1UdDwEB/wQE
AwIBhjAdBgNVHQ4EFgQUz2qLKs3TwS1kNfwNx/duYpw0tNIwHwYDVR0jBBgwFoAU
vDNVdxZeOjPdsRERz9TlDHt7XbowRgYIKwYBBQUHAQEEOjA4MDYGCCsGAQUFBzAC
hipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxlL3JhY2luZS1yMS5jcnQwOwYD
VR0fBDQwMjAwoC6gLIYqaHR0cDovL3BraS5jb21iZWx1bmUuZXhhbXBsZS9yYWNp
bmUtcjEuY3JsMAoGCCqGSM49BAMDA2kAMGYCMQCCbNk8dnr4bPjf3HjQSe457kUk
YLiSb5S2d/45Ixh8cOF9jU0RTaLR/C6kh4gvk80CMQCQrRsht1FiQFXusR8Lqczk
m8qoBqf5/hYvr+fAK6wuDm8quS/8N6jfDgyaiQavpWQxggF8MIIBeAIBATBnME8x
CzAJBgNVBAYTAkZSMR8wHQYDVQQKDBZGcnVpdGllcmUgZGUgQ29tYmVsdW5lMR8w
HQYDVQQDDBZDb21iZWx1bmUgRW1ldHRyaWNlIEUxAhRs52hj58tGOJJ8nxx0mlXa
ZJopAzANBglghkgBZQMEAgEFAKCBpDAaBgkqhkiG9w0BCQMxDQYLKoZIhvcNAQkQ
AQQwHAYJKoZIhvcNAQkFMQ8XDTI3MDEwNTA4MDIwNlowLwYJKoZIhvcNAQkEMSIE
IC21FcUzgZpxlGxAi3a88hqd+gFvc5vXGnq8ydlGjJyKMDcGCyqGSIb3DQEJEAIv
MSgwJjAkMCIEIFIEILclEwIp7CaXJQOs9ekDpCgOQEkYdzkAtzdpGgGZMAoGCCqG
SM49BAMCBEgwRgIhAJ/XYoxNXx2ng//LXRE0/kRH1IhgIpKEqqATUmXc7SKvAiEA
9seh1lVZGMMOHi4ZVFRTL3Yu8GHgjfUydhnjl8hGYx0=
root@srv-ac:~/horodatage# cd /root/emettrice
```

En vrai, l'aller et le retour passent par HTTP, en une fraction de seconde. Nous les avons portés à la main pour les voir. Ouvrons l'enveloppe :

```console
root@pc-admin:~/atelier# openssl base64 -d > recette.tsr <<'FIN'
MIIHzDADAgEAMIIHwwYJKoZIhvcNAQcCoIIHtDCCB7ACAQMxDzANBglghkgBZQME
AgEFADCB0QYLKoZIhvcNAQkQAQSggcEEgb4wgbsCAQEGCisGAQQBho0fAQEwMTAN
BglghkgBZQMEAgEFAAQguIH8BU8nsmuZzyUST+zWv17vdZUUxjWyOenK3FL39qwC
AQIYDzIwMjcwMTA1MDgwMjA2WjADAgEBAQH/Aghvs+yJKivTgqBRpE8wTTELMAkG
A1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHTAbBgNV
BAMMFENvbWJlbHVuZSBIb3JvZGF0YWdloIIFRDCCAncwggH+oAMCAQICFGznaGPn
y0Y4knyfHHSaVdpkmikDMAoGCCqGSM49BAMCME8xCzAJBgNVBAYTAkZSMR8wHQYD
VQQKDBZGcnVpdGllcmUgZGUgQ29tYmVsdW5lMR8wHQYDVQQDDBZDb21iZWx1bmUg
RW1ldHRyaWNlIEUxMB4XDTI3MDEwNTA4MDIwNloXDTI4MDEwNTA4MDIwNlowTTEL
MAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHTAb
BgNVBAMMFENvbWJlbHVuZSBIb3JvZGF0YWdlMFkwEwYHKoZIzj0CAQYIKoZIzj0D
AQcDQgAEz9pN6GsRijtzijgAuuaV+lLo2+q45gFY+BDcRZOWo5LpVCOt9brtTiug
uV6ri4PRxho9d1E9oTahCI8WbmsTqaOBuTCBtjAMBgNVHRMBAf8EAjAAMA4GA1Ud
DwEB/wQEAwIHgDAWBgNVHSUBAf8EDDAKBggrBgEFBQcDCDAdBgNVHQ4EFgQUTOGe
OYwh5HN5VjSqcAihDO4XpKAwHwYDVR0jBBgwFoAUz2qLKs3TwS1kNfwNx/duYpw0
tNIwPgYDVR0fBDcwNTAzoDGgL4YtaHR0cDovL3BraS5jb21iZWx1bmUuZXhhbXBs
ZS9lbWV0dHJpY2UtZTEuY3JsMAoGCCqGSM49BAMCA2cAMGQCMEa+AoOh6SmK4QOg
+3tniPONoWwNRmdLt+rGymFVE+WQtRjPtpdeJt/C0UVtwu23TQIwNre7udQTbL2X
DmQJfyjtd+AuMOHB2iTxZmTO0CYbW+r2Uzyc52yc0jv204EV1oopMIICxTCCAkqg
AwIBAgIRANPdux7VZKy0pUx/4vXcnScwCgYIKoZIzj0EAwMwTDELMAkGA1UEBhMC
RlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHDAaBgNVBAMME0Nv
bWJlbHVuZSBSYWNpbmUgUjEwHhcNMjcwMTA1MDgwMDAzWhcNMzIwMTA0MDgwMDAz
WjBPMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRlIENvbWJlbHVu
ZTEfMB0GA1UEAwwWQ29tYmVsdW5lIEVtZXR0cmljZSBFMTB2MBAGByqGSM49AgEG
BSuBBAAiA2IABDuA6NkbXDsK1UwEDSAx90IzumiXZ0ohH3AmzQafspalzsDIkfVB
fsXzWnulpMvQF+OtvthH4/sB0aKCilSewyV9IYLWaObz39PUTV1jgNMliZbV2Ju9
aVwyCgJICZ1nz6OB7DCB6TASBgNVHRMBAf8ECDAGAQH/AgEAMA4GA1UdDwEB/wQE
AwIBhjAdBgNVHQ4EFgQUz2qLKs3TwS1kNfwNx/duYpw0tNIwHwYDVR0jBBgwFoAU
vDNVdxZeOjPdsRERz9TlDHt7XbowRgYIKwYBBQUHAQEEOjA4MDYGCCsGAQUFBzAC
hipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxlL3JhY2luZS1yMS5jcnQwOwYD
VR0fBDQwMjAwoC6gLIYqaHR0cDovL3BraS5jb21iZWx1bmUuZXhhbXBsZS9yYWNp
bmUtcjEuY3JsMAoGCCqGSM49BAMDA2kAMGYCMQCCbNk8dnr4bPjf3HjQSe457kUk
YLiSb5S2d/45Ixh8cOF9jU0RTaLR/C6kh4gvk80CMQCQrRsht1FiQFXusR8Lqczk
m8qoBqf5/hYvr+fAK6wuDm8quS/8N6jfDgyaiQavpWQxggF8MIIBeAIBATBnME8x
CzAJBgNVBAYTAkZSMR8wHQYDVQQKDBZGcnVpdGllcmUgZGUgQ29tYmVsdW5lMR8w
HQYDVQQDDBZDb21iZWx1bmUgRW1ldHRyaWNlIEUxAhRs52hj58tGOJJ8nxx0mlXa
ZJopAzANBglghkgBZQMEAgEFAKCBpDAaBgkqhkiG9w0BCQMxDQYLKoZIhvcNAQkQ
AQQwHAYJKoZIhvcNAQkFMQ8XDTI3MDEwNTA4MDIwNlowLwYJKoZIhvcNAQkEMSIE
IC21FcUzgZpxlGxAi3a88hqd+gFvc5vXGnq8ydlGjJyKMDcGCyqGSIb3DQEJEAIv
MSgwJjAkMCIEIFIEILclEwIp7CaXJQOs9ekDpCgOQEkYdzkAtzdpGgGZMAoGCCqG
SM49BAMCBEgwRgIhAJ/XYoxNXx2ng//LXRE0/kRH1IhgIpKEqqATUmXc7SKvAiEA
9seh1lVZGMMOHi4ZVFRTL3Yu8GHgjfUydhnjl8hGYx0=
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
Nonce: 0x6FB3EC892A2BD382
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
40E7F7ACA87F0000:error:17800067:time stamp routines:ts_check_imprints:message imprint mismatch:../crypto/ts/ts_rsp_verify.c:512:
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
