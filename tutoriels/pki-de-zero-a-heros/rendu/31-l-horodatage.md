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
Nonce: 0x70443F2F3726AC5F
Certificate required: yes
Extensions:
root@pc-admin:~/atelier# openssl base64 -in recette.tsq
MEMCAQEwMTANBglghkgBZQMEAgEFAAQguIH8BU8nsmuZzyUST+zWv17vdZUUxjWy
OenK3FL39qwCCHBEPy83JqxfAQH/
```

Une empreinte, un nombre au hasard pour ne pas recevoir une vieille réponse, et une demande : « joins ton certificat ». Le témoin ne saura jamais ce qu'il a daté.

### La réponse

```console
root@srv-ac:~/emettrice# cd /root/horodatage
root@srv-ac:~/horodatage# openssl base64 -d > recette.tsq <<'FIN'
MEMCAQEwMTANBglghkgBZQMEAgEFAAQguIH8BU8nsmuZzyUST+zWv17vdZUUxjWy
OenK3FL39qwCCHBEPy83JqxfAQH/
FIN
root@srv-ac:~/horodatage# openssl ts -reply -config tsa.cnf -queryfile recette.tsq -out recette.tsr 2> /dev/null
root@srv-ac:~/horodatage# openssl base64 -in recette.tsr
MIIHyzADAgEAMIIHwgYJKoZIhvcNAQcCoIIHszCCB68CAQMxDzANBglghkgBZQME
AgEFADCB0QYLKoZIhvcNAQkQAQSggcEEgb4wgbsCAQEGCisGAQQBho0fAQEwMTAN
BglghkgBZQMEAgEFAAQguIH8BU8nsmuZzyUST+zWv17vdZUUxjWyOenK3FL39qwC
AQIYDzIwMjcwMTA1MDgwMjA3WjADAgEBAQH/AghwRD8vNyasX6BRpE8wTTELMAkG
A1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHTAbBgNV
BAMMFENvbWJlbHVuZSBIb3JvZGF0YWdloIIFRDCCAngwggH+oAMCAQICFExH8TGi
74Pa27Mm97AFg9yidS6HMAoGCCqGSM49BAMCME8xCzAJBgNVBAYTAkZSMR8wHQYD
VQQKDBZGcnVpdGllcmUgZGUgQ29tYmVsdW5lMR8wHQYDVQQDDBZDb21iZWx1bmUg
RW1ldHRyaWNlIEUxMB4XDTI3MDEwNTA4MDIwN1oXDTI4MDEwNTA4MDIwN1owTTEL
MAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHTAb
BgNVBAMMFENvbWJlbHVuZSBIb3JvZGF0YWdlMFkwEwYHKoZIzj0CAQYIKoZIzj0D
AQcDQgAE8VILxKUya5zF7duvuNz8mUk1Fs5o2QfG/Bzqyx9BwFXR+vo/NjyRHD+Q
hZiLq50+z9q72jxty6K1PhP8e60UPaOBuTCBtjAMBgNVHRMBAf8EAjAAMA4GA1Ud
DwEB/wQEAwIHgDAWBgNVHSUBAf8EDDAKBggrBgEFBQcDCDAdBgNVHQ4EFgQUyV3U
4/k9al94C9mPVwSyFmeoO6cwHwYDVR0jBBgwFoAUBPYRm7cU09pgZua4gS0WvzbN
R8kwPgYDVR0fBDcwNTAzoDGgL4YtaHR0cDovL3BraS5jb21iZWx1bmUuZXhhbXBs
ZS9lbWV0dHJpY2UtZTEuY3JsMAoGCCqGSM49BAMCA2gAMGUCMQDsVkPdP6MnL6Uj
wPUuGJr6Onxio9vRqdu9WN4aAitSKkyP+LqkX4PzykoXyGMR5zUCMGim9dfLhBRM
4MlxDpbKjmI6TTNIdOL5D66q/OPR6sZklq12fml5FA10uepsqmgkEDCCAsQwggJJ
oAMCAQICEANCjA7q9HihmrmHF/NF8EYwCgYIKoZIzj0EAwMwTDELMAkGA1UEBhMC
RlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHDAaBgNVBAMME0Nv
bWJlbHVuZSBSYWNpbmUgUjEwHhcNMjcwMTA1MDgwMDAzWhcNMzIwMTA0MDgwMDAz
WjBPMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRlIENvbWJlbHVu
ZTEfMB0GA1UEAwwWQ29tYmVsdW5lIEVtZXR0cmljZSBFMTB2MBAGByqGSM49AgEG
BSuBBAAiA2IABFDClviXueFKeofHGzB12ujdpRnu6iTqPjYK9onYSgl5c7w4YSxd
iXEPX7HLcMsaTXskPXuevXanl8DYhVXVlepkliyczorPlWsAE9j90C87keu1NdpE
Qg+fyntfEL7F3aOB7DCB6TASBgNVHRMBAf8ECDAGAQH/AgEAMA4GA1UdDwEB/wQE
AwIBhjAdBgNVHQ4EFgQUBPYRm7cU09pgZua4gS0WvzbNR8kwHwYDVR0jBBgwFoAU
hH+LdH07jwfeoCDq5dy1dBZJFHAwRgYIKwYBBQUHAQEEOjA4MDYGCCsGAQUFBzAC
hipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxlL3JhY2luZS1yMS5jcnQwOwYD
VR0fBDQwMjAwoC6gLIYqaHR0cDovL3BraS5jb21iZWx1bmUuZXhhbXBsZS9yYWNp
bmUtcjEuY3JsMAoGCCqGSM49BAMDA2kAMGYCMQDLHsna1sY4ghuGdvimYFSW5qJj
kz93cDwaC1iL+Kp6AkBZQD7tBtFLP0GGHVLlb/ICMQDhIej0NDaUk3roayVi7Uj7
bSMl3DWqxTq7YNf4VBU8us35MwRniVCBG1/KUyJcohIxggF7MIIBdwIBATBnME8x
CzAJBgNVBAYTAkZSMR8wHQYDVQQKDBZGcnVpdGllcmUgZGUgQ29tYmVsdW5lMR8w
HQYDVQQDDBZDb21iZWx1bmUgRW1ldHRyaWNlIEUxAhRMR/Exou+D2tuzJvewBYPc
onUuhzANBglghkgBZQMEAgEFAKCBpDAaBgkqhkiG9w0BCQMxDQYLKoZIhvcNAQkQ
AQQwHAYJKoZIhvcNAQkFMQ8XDTI3MDEwNTA4MDIwN1owLwYJKoZIhvcNAQkEMSIE
IJMUEq01kRjvwj5ne26TSZBrAWXKFFi3+cQta+AszAomMDcGCyqGSIb3DQEJEAIv
MSgwJjAkMCIEIPrktGgexaO8LjQ9dDIWLidFOoICsYk2G7FtQplnBiKdMAoGCCqG
SM49BAMCBEcwRQIhAL71AHBcxuANJZ/6kRGgp6Am7l0Ks7Th90HCi8Ex4c9TAiAg
hkWvjzIZ6WpNQdifKoXt7a7sl1O/MvJBHvlxvSalqA==
root@srv-ac:~/horodatage# cd /root/emettrice
```

En vrai, l'aller et le retour passent par HTTP, en une fraction de seconde. Nous les avons portés à la main pour les voir. Ouvrons l'enveloppe :

```console
root@pc-admin:~/atelier# openssl base64 -d > recette.tsr <<'FIN'
MIIHyzADAgEAMIIHwgYJKoZIhvcNAQcCoIIHszCCB68CAQMxDzANBglghkgBZQME
AgEFADCB0QYLKoZIhvcNAQkQAQSggcEEgb4wgbsCAQEGCisGAQQBho0fAQEwMTAN
BglghkgBZQMEAgEFAAQguIH8BU8nsmuZzyUST+zWv17vdZUUxjWyOenK3FL39qwC
AQIYDzIwMjcwMTA1MDgwMjA3WjADAgEBAQH/AghwRD8vNyasX6BRpE8wTTELMAkG
A1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHTAbBgNV
BAMMFENvbWJlbHVuZSBIb3JvZGF0YWdloIIFRDCCAngwggH+oAMCAQICFExH8TGi
74Pa27Mm97AFg9yidS6HMAoGCCqGSM49BAMCME8xCzAJBgNVBAYTAkZSMR8wHQYD
VQQKDBZGcnVpdGllcmUgZGUgQ29tYmVsdW5lMR8wHQYDVQQDDBZDb21iZWx1bmUg
RW1ldHRyaWNlIEUxMB4XDTI3MDEwNTA4MDIwN1oXDTI4MDEwNTA4MDIwN1owTTEL
MAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHTAb
BgNVBAMMFENvbWJlbHVuZSBIb3JvZGF0YWdlMFkwEwYHKoZIzj0CAQYIKoZIzj0D
AQcDQgAE8VILxKUya5zF7duvuNz8mUk1Fs5o2QfG/Bzqyx9BwFXR+vo/NjyRHD+Q
hZiLq50+z9q72jxty6K1PhP8e60UPaOBuTCBtjAMBgNVHRMBAf8EAjAAMA4GA1Ud
DwEB/wQEAwIHgDAWBgNVHSUBAf8EDDAKBggrBgEFBQcDCDAdBgNVHQ4EFgQUyV3U
4/k9al94C9mPVwSyFmeoO6cwHwYDVR0jBBgwFoAUBPYRm7cU09pgZua4gS0WvzbN
R8kwPgYDVR0fBDcwNTAzoDGgL4YtaHR0cDovL3BraS5jb21iZWx1bmUuZXhhbXBs
ZS9lbWV0dHJpY2UtZTEuY3JsMAoGCCqGSM49BAMCA2gAMGUCMQDsVkPdP6MnL6Uj
wPUuGJr6Onxio9vRqdu9WN4aAitSKkyP+LqkX4PzykoXyGMR5zUCMGim9dfLhBRM
4MlxDpbKjmI6TTNIdOL5D66q/OPR6sZklq12fml5FA10uepsqmgkEDCCAsQwggJJ
oAMCAQICEANCjA7q9HihmrmHF/NF8EYwCgYIKoZIzj0EAwMwTDELMAkGA1UEBhMC
RlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHDAaBgNVBAMME0Nv
bWJlbHVuZSBSYWNpbmUgUjEwHhcNMjcwMTA1MDgwMDAzWhcNMzIwMTA0MDgwMDAz
WjBPMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRlIENvbWJlbHVu
ZTEfMB0GA1UEAwwWQ29tYmVsdW5lIEVtZXR0cmljZSBFMTB2MBAGByqGSM49AgEG
BSuBBAAiA2IABFDClviXueFKeofHGzB12ujdpRnu6iTqPjYK9onYSgl5c7w4YSxd
iXEPX7HLcMsaTXskPXuevXanl8DYhVXVlepkliyczorPlWsAE9j90C87keu1NdpE
Qg+fyntfEL7F3aOB7DCB6TASBgNVHRMBAf8ECDAGAQH/AgEAMA4GA1UdDwEB/wQE
AwIBhjAdBgNVHQ4EFgQUBPYRm7cU09pgZua4gS0WvzbNR8kwHwYDVR0jBBgwFoAU
hH+LdH07jwfeoCDq5dy1dBZJFHAwRgYIKwYBBQUHAQEEOjA4MDYGCCsGAQUFBzAC
hipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxlL3JhY2luZS1yMS5jcnQwOwYD
VR0fBDQwMjAwoC6gLIYqaHR0cDovL3BraS5jb21iZWx1bmUuZXhhbXBsZS9yYWNp
bmUtcjEuY3JsMAoGCCqGSM49BAMDA2kAMGYCMQDLHsna1sY4ghuGdvimYFSW5qJj
kz93cDwaC1iL+Kp6AkBZQD7tBtFLP0GGHVLlb/ICMQDhIej0NDaUk3roayVi7Uj7
bSMl3DWqxTq7YNf4VBU8us35MwRniVCBG1/KUyJcohIxggF7MIIBdwIBATBnME8x
CzAJBgNVBAYTAkZSMR8wHQYDVQQKDBZGcnVpdGllcmUgZGUgQ29tYmVsdW5lMR8w
HQYDVQQDDBZDb21iZWx1bmUgRW1ldHRyaWNlIEUxAhRMR/Exou+D2tuzJvewBYPc
onUuhzANBglghkgBZQMEAgEFAKCBpDAaBgkqhkiG9w0BCQMxDQYLKoZIhvcNAQkQ
AQQwHAYJKoZIhvcNAQkFMQ8XDTI3MDEwNTA4MDIwN1owLwYJKoZIhvcNAQkEMSIE
IJMUEq01kRjvwj5ne26TSZBrAWXKFFi3+cQta+AszAomMDcGCyqGSIb3DQEJEAIv
MSgwJjAkMCIEIPrktGgexaO8LjQ9dDIWLidFOoICsYk2G7FtQplnBiKdMAoGCCqG
SM49BAMCBEcwRQIhAL71AHBcxuANJZ/6kRGgp6Am7l0Ks7Th90HCi8Ex4c9TAiAg
hkWvjzIZ6WpNQdifKoXt7a7sl1O/MvJBHvlxvSalqA==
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
Time stamp: Jan  5 08:02:07 2027 GMT
Accuracy: 0x01 seconds, unspecified millis, unspecified micros
Ordering: yes
Nonce: 0x70443F2F3726AC5F
TSA: DirName:/C=FR/O=Fruitiere de Combelune/CN=Combelune Horodatage
Extensions:
```

L'empreinte de la question, une heure, un numéro, et la signature du témoin. `Accuracy` est honnête : « à une seconde près ». Tout repose sur l'horloge du serveur : une TSA qui se trompe d'heure ment avec une signature valable.

### Que signe-t-on, au juste ?

Lisez bien ce que dit le jeton, et ce qu'il ne dit pas :

| Le jeton affirme | Le jeton n'affirme pas |
| --- | --- |
| cette empreinte m'a été présentée | que j'ai vu le document |
| à cette heure, à la précision près | qu'il n'existait pas **avant** |
| avec ce numéro, que je n'ai donné qu'une fois | que son contenu est vrai |
| selon cette politique | qui en est l'auteur |

La deuxième ligne compte pour Anselme. Le jeton prouve que la recette existait **au plus tard** ce jour-là. Il ne prouve pas que le concurrent ne l'avait pas la veille. Pour gagner, il faut avoir daté tôt. C'est une habitude à prendre, pas un remède d'urgence.

### Devant le juge

```console
root@pc-admin:~/atelier# openssl ts -verify -data recette.txt -in recette.tsr -CApath /etc/ssl/certs -untrusted emettrice.crt 2> /dev/null
Verification: OK
root@pc-admin:~/atelier# cp recette.txt recette-bis.txt; echo "Ajouter du cumin." >> recette-bis.txt
root@pc-admin:~/atelier# openssl ts -verify -data recette-bis.txt -in recette.tsr -CApath /etc/ssl/certs -untrusted emettrice.crt 2>&1 | grep -v configuration
Verification: FAILED
40E729A2137F0000:error:17800067:time stamp routines:ts_check_imprints:message imprint mismatch:../crypto/ts/ts_rsp_verify.c:512:
```

La recette d'origine : `OK`. La même avec du cumin : l'empreinte ne correspond plus.

::: question
Mais ce témoin, c'est nous ! Le concurrent va rire.
:::

Il aura raison. Un témoin ne vaut que s'il est **indépendant**. Notre TSA convient pour nos propres archives. Pour convaincre un tribunal, il faut un tiers reconnu. En Europe, le règlement eIDAS définit un horodatage « qualifié », fourni par un prestataire contrôlé, et présumé exact : c'est à celui qui le conteste de prouver l'erreur.

### Dater une signature

Reprenons la lettre d'Inès, et mettons les deux idées ensemble. L'ordre des gestes est toujours le même :

1. Inès **signe** le document ;
2. on envoie au témoin l'empreinte **de la signature**, pas celle du document ;
3. on range le jeton avec la signature.

Trois ans plus tard, on vérifie à rebours. Le jeton est-il bon ? Alors la signature existait à cette date. Le certificat d'Inès était-il valide **ce jour-là**, et pas encore révoqué ? Alors la signature compte. On ne demande plus « est-il valide aujourd'hui ? », mais « l'était-il à ce moment ? ». Voilà pourquoi il faut aussi garder les listes de révocation de l'époque.

C'est ainsi que l'on signe les logiciels. Un éditeur qui oublie l'horodatage ne s'aperçoit de rien le jour même. Il s'en aperçoit le matin où son certificat expire, quand tous les programmes d'installation qu'il a livrés deviennent suspects d'un seul coup.

::: info
Le certificat du témoin finit par expirer, lui aussi. Les archives de longue durée se font donc **re-dater** tous les quelques années, avant la fin, avec des algorithmes récents : un jeton qui protège le document *et* le jeton précédent. Comme un vernis que l'on repasse.
:::

::: summary
- Un jeton d'horodatage dit : « cette **empreinte** existait à cette heure ». Il ne dit pas qui a écrit, ni si c'est vrai.
- Il permet à une signature de survivre à l'expiration de son certificat.
- Le métier `timeStamping`, seul et critique, une horloge juste, et un témoin indépendant.
- Le témoin ne voit jamais le document.
:::
