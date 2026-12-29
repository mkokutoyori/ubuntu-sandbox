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
Nonce: 0x4868B2BFA2824C7E
Certificate required: yes
Extensions:
root@pc-admin:~/atelier# openssl base64 -in recette.tsq
MEMCAQEwMTANBglghkgBZQMEAgEFAAQguIH8BU8nsmuZzyUST+zWv17vdZUUxjWy
OenK3FL39qwCCEhosr+igkx+AQH/
```

Une empreinte, un nombre au hasard pour ne pas recevoir une vieille réponse, et une demande : « joins ton certificat ». Le témoin ne saura jamais ce qu'il a daté.

### La réponse

```console
root@srv-ac:~/emettrice# cd /root/horodatage
root@srv-ac:~/horodatage# openssl base64 -d > recette.tsq <<'FIN'
MEMCAQEwMTANBglghkgBZQMEAgEFAAQguIH8BU8nsmuZzyUST+zWv17vdZUUxjWy
OenK3FL39qwCCEhosr+igkx+AQH/
FIN
root@srv-ac:~/horodatage# openssl ts -reply -config tsa.cnf -queryfile recette.tsq -out recette.tsr 2> /dev/null
root@srv-ac:~/horodatage# openssl base64 -in recette.tsr
MIIHzDADAgEAMIIHwwYJKoZIhvcNAQcCoIIHtDCCB7ACAQMxDzANBglghkgBZQME
AgEFADCB0QYLKoZIhvcNAQkQAQSggcEEgb4wgbsCAQEGCisGAQQBho0fAQEwMTAN
BglghkgBZQMEAgEFAAQguIH8BU8nsmuZzyUST+zWv17vdZUUxjWyOenK3FL39qwC
AQIYDzIwMjcwMTA1MDgwMjA2WjADAgEBAQH/AghIaLK/ooJMfqBRpE8wTTELMAkG
A1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHTAbBgNV
BAMMFENvbWJlbHVuZSBIb3JvZGF0YWdloIIFRDCCAncwggH+oAMCAQICFCdLbs2/
rWGRH6EGCO2Zqo5vcxP/MAoGCCqGSM49BAMCME8xCzAJBgNVBAYTAkZSMR8wHQYD
VQQKDBZGcnVpdGllcmUgZGUgQ29tYmVsdW5lMR8wHQYDVQQDDBZDb21iZWx1bmUg
RW1ldHRyaWNlIEUxMB4XDTI3MDEwNTA4MDIwNloXDTI4MDEwNTA4MDIwNlowTTEL
MAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHTAb
BgNVBAMMFENvbWJlbHVuZSBIb3JvZGF0YWdlMFkwEwYHKoZIzj0CAQYIKoZIzj0D
AQcDQgAEBijWrwmc5HXO+TKhC6IP3o6/NQGmKiFNyX6gL9nyvnDq077VHpw1SK7B
I8zx4tVpjED9Tr5ky+RFpt/vK944LqOBuTCBtjAMBgNVHRMBAf8EAjAAMA4GA1Ud
DwEB/wQEAwIHgDAWBgNVHSUBAf8EDDAKBggrBgEFBQcDCDAdBgNVHQ4EFgQU2bBa
waxZA8j0Fl10MreUyLmkW68wHwYDVR0jBBgwFoAUMQLHuZeVPwp260yKiZ7b2pu0
25IwPgYDVR0fBDcwNTAzoDGgL4YtaHR0cDovL3BraS5jb21iZWx1bmUuZXhhbXBs
ZS9lbWV0dHJpY2UtZTEuY3JsMAoGCCqGSM49BAMCA2cAMGQCMGgIa3i1IqcUQutY
d9CgwpMwMcKm6wgOJwQaHhYcXNdEz4eQxA3RoIbGRbn2sHMZ0QIwByL2DSqFdFjp
BLtgcWAlpYBEHKP+wWjnhPsAr7gsOaiv6YdqsbIlpZ3pmDolnugWMIICxTCCAkqg
AwIBAgIRAJyKCBw5IBf5GWgJ86ZUvMgwCgYIKoZIzj0EAwMwTDELMAkGA1UEBhMC
RlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHDAaBgNVBAMME0Nv
bWJlbHVuZSBSYWNpbmUgUjEwHhcNMjcwMTA1MDgwMDAzWhcNMzIwMTA0MDgwMDAz
WjBPMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRlIENvbWJlbHVu
ZTEfMB0GA1UEAwwWQ29tYmVsdW5lIEVtZXR0cmljZSBFMTB2MBAGByqGSM49AgEG
BSuBBAAiA2IABGlqeOlGOdwN1UH0W4xsQgXxPAOWje6JrNK7XiZctSPTJvm7W2rT
Ai/kMsQ88nxzcSuUog34iDGxGRypck5C75thVqlFNExqHY67fyHn5tn+1KPSwJvU
J0GBmEkQV5S5i6OB7DCB6TASBgNVHRMBAf8ECDAGAQH/AgEAMA4GA1UdDwEB/wQE
AwIBhjAdBgNVHQ4EFgQUMQLHuZeVPwp260yKiZ7b2pu025IwHwYDVR0jBBgwFoAU
XKQ8Twmy7IUrUnSrBonywKwzIScwRgYIKwYBBQUHAQEEOjA4MDYGCCsGAQUFBzAC
hipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxlL3JhY2luZS1yMS5jcnQwOwYD
VR0fBDQwMjAwoC6gLIYqaHR0cDovL3BraS5jb21iZWx1bmUuZXhhbXBsZS9yYWNp
bmUtcjEuY3JsMAoGCCqGSM49BAMDA2kAMGYCMQCOuawnZZ90SncTl4UrbgKEbQ2W
BJcRXDKee92rJCVjnYwLHRku//LqNYNJ9GkDM7oCMQCGrLowZs4Z4+rdUXljNi7h
6U4NxHjWAGyNrLi7s+OnAQne2xGZ75S4iof555Gg73wxggF8MIIBeAIBATBnME8x
CzAJBgNVBAYTAkZSMR8wHQYDVQQKDBZGcnVpdGllcmUgZGUgQ29tYmVsdW5lMR8w
HQYDVQQDDBZDb21iZWx1bmUgRW1ldHRyaWNlIEUxAhQnS27Nv61hkR+hBgjtmaqO
b3MT/zANBglghkgBZQMEAgEFAKCBpDAaBgkqhkiG9w0BCQMxDQYLKoZIhvcNAQkQ
AQQwHAYJKoZIhvcNAQkFMQ8XDTI3MDEwNTA4MDIwNlowLwYJKoZIhvcNAQkEMSIE
IPWWMySdq4NYcJEH87HXF3Jc+YqJ3LxLC1ReWbDNG2HjMDcGCyqGSIb3DQEJEAIv
MSgwJjAkMCIEIGd3MOD2rXzY4PzV9QtbbcSlqsP62qaRkxRHwLjrOE6jMAoGCCqG
SM49BAMCBEgwRgIhAPHh63Hexqpv54Hl+KzvwWy+GqLHcsfJOxQ6/UQMTUDSAiEA
353RDKa9vS4+sV8H7F6VRUpkjsyiZuWQ15/o5Hy6oEw=
root@srv-ac:~/horodatage# cd /root/emettrice
```

En vrai, l'aller et le retour passent par HTTP, en une fraction de seconde. Nous les avons portés à la main pour les voir. Ouvrons l'enveloppe :

```console
root@pc-admin:~/atelier# openssl base64 -d > recette.tsr <<'FIN'
MIIHzDADAgEAMIIHwwYJKoZIhvcNAQcCoIIHtDCCB7ACAQMxDzANBglghkgBZQME
AgEFADCB0QYLKoZIhvcNAQkQAQSggcEEgb4wgbsCAQEGCisGAQQBho0fAQEwMTAN
BglghkgBZQMEAgEFAAQguIH8BU8nsmuZzyUST+zWv17vdZUUxjWyOenK3FL39qwC
AQIYDzIwMjcwMTA1MDgwMjA2WjADAgEBAQH/AghIaLK/ooJMfqBRpE8wTTELMAkG
A1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHTAbBgNV
BAMMFENvbWJlbHVuZSBIb3JvZGF0YWdloIIFRDCCAncwggH+oAMCAQICFCdLbs2/
rWGRH6EGCO2Zqo5vcxP/MAoGCCqGSM49BAMCME8xCzAJBgNVBAYTAkZSMR8wHQYD
VQQKDBZGcnVpdGllcmUgZGUgQ29tYmVsdW5lMR8wHQYDVQQDDBZDb21iZWx1bmUg
RW1ldHRyaWNlIEUxMB4XDTI3MDEwNTA4MDIwNloXDTI4MDEwNTA4MDIwNlowTTEL
MAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHTAb
BgNVBAMMFENvbWJlbHVuZSBIb3JvZGF0YWdlMFkwEwYHKoZIzj0CAQYIKoZIzj0D
AQcDQgAEBijWrwmc5HXO+TKhC6IP3o6/NQGmKiFNyX6gL9nyvnDq077VHpw1SK7B
I8zx4tVpjED9Tr5ky+RFpt/vK944LqOBuTCBtjAMBgNVHRMBAf8EAjAAMA4GA1Ud
DwEB/wQEAwIHgDAWBgNVHSUBAf8EDDAKBggrBgEFBQcDCDAdBgNVHQ4EFgQU2bBa
waxZA8j0Fl10MreUyLmkW68wHwYDVR0jBBgwFoAUMQLHuZeVPwp260yKiZ7b2pu0
25IwPgYDVR0fBDcwNTAzoDGgL4YtaHR0cDovL3BraS5jb21iZWx1bmUuZXhhbXBs
ZS9lbWV0dHJpY2UtZTEuY3JsMAoGCCqGSM49BAMCA2cAMGQCMGgIa3i1IqcUQutY
d9CgwpMwMcKm6wgOJwQaHhYcXNdEz4eQxA3RoIbGRbn2sHMZ0QIwByL2DSqFdFjp
BLtgcWAlpYBEHKP+wWjnhPsAr7gsOaiv6YdqsbIlpZ3pmDolnugWMIICxTCCAkqg
AwIBAgIRAJyKCBw5IBf5GWgJ86ZUvMgwCgYIKoZIzj0EAwMwTDELMAkGA1UEBhMC
RlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHDAaBgNVBAMME0Nv
bWJlbHVuZSBSYWNpbmUgUjEwHhcNMjcwMTA1MDgwMDAzWhcNMzIwMTA0MDgwMDAz
WjBPMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRlIENvbWJlbHVu
ZTEfMB0GA1UEAwwWQ29tYmVsdW5lIEVtZXR0cmljZSBFMTB2MBAGByqGSM49AgEG
BSuBBAAiA2IABGlqeOlGOdwN1UH0W4xsQgXxPAOWje6JrNK7XiZctSPTJvm7W2rT
Ai/kMsQ88nxzcSuUog34iDGxGRypck5C75thVqlFNExqHY67fyHn5tn+1KPSwJvU
J0GBmEkQV5S5i6OB7DCB6TASBgNVHRMBAf8ECDAGAQH/AgEAMA4GA1UdDwEB/wQE
AwIBhjAdBgNVHQ4EFgQUMQLHuZeVPwp260yKiZ7b2pu025IwHwYDVR0jBBgwFoAU
XKQ8Twmy7IUrUnSrBonywKwzIScwRgYIKwYBBQUHAQEEOjA4MDYGCCsGAQUFBzAC
hipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxlL3JhY2luZS1yMS5jcnQwOwYD
VR0fBDQwMjAwoC6gLIYqaHR0cDovL3BraS5jb21iZWx1bmUuZXhhbXBsZS9yYWNp
bmUtcjEuY3JsMAoGCCqGSM49BAMDA2kAMGYCMQCOuawnZZ90SncTl4UrbgKEbQ2W
BJcRXDKee92rJCVjnYwLHRku//LqNYNJ9GkDM7oCMQCGrLowZs4Z4+rdUXljNi7h
6U4NxHjWAGyNrLi7s+OnAQne2xGZ75S4iof555Gg73wxggF8MIIBeAIBATBnME8x
CzAJBgNVBAYTAkZSMR8wHQYDVQQKDBZGcnVpdGllcmUgZGUgQ29tYmVsdW5lMR8w
HQYDVQQDDBZDb21iZWx1bmUgRW1ldHRyaWNlIEUxAhQnS27Nv61hkR+hBgjtmaqO
b3MT/zANBglghkgBZQMEAgEFAKCBpDAaBgkqhkiG9w0BCQMxDQYLKoZIhvcNAQkQ
AQQwHAYJKoZIhvcNAQkFMQ8XDTI3MDEwNTA4MDIwNlowLwYJKoZIhvcNAQkEMSIE
IPWWMySdq4NYcJEH87HXF3Jc+YqJ3LxLC1ReWbDNG2HjMDcGCyqGSIb3DQEJEAIv
MSgwJjAkMCIEIGd3MOD2rXzY4PzV9QtbbcSlqsP62qaRkxRHwLjrOE6jMAoGCCqG
SM49BAMCBEgwRgIhAPHh63Hexqpv54Hl+KzvwWy+GqLHcsfJOxQ6/UQMTUDSAiEA
353RDKa9vS4+sV8H7F6VRUpkjsyiZuWQ15/o5Hy6oEw=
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
Nonce: 0x4868B2BFA2824C7E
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
408732A3557F0000:error:17800067:time stamp routines:ts_check_imprints:message imprint mismatch:../crypto/ts/ts_rsp_verify.c:512:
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
