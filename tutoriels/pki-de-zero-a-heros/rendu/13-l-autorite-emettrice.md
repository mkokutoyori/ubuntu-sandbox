## L'autorité émettrice

La racine est née. Elle n'a qu'une chose à faire avant de retourner dormir : autoriser l'émettrice.

Et voici un moment important, parce que vous le vivrez ensuite des centaines de fois. L'émettrice ne va **pas** recevoir une clé. Elle va fabriquer la sienne, chez elle, et demander que l'on signe la partie publique. Cette demande porte un nom : une **CSR**, *Certificate Signing Request*.

<figure><img src="figures/demande.svg" alt="Le demandeur fabrique sa paire, garde la privée, envoie une demande signée ; l'autorité contrôle et renvoie un certificat"/><figcaption>La clé privée ne voyage jamais. Ce qui voyage, c'est une demande, puis un certificat.</figcaption></figure>

### La demande

Sur `SRV-AC` :

```console
root@srv-ac:~# umask 077
root@srv-ac:~# mkdir -p /root/emettrice/private /root/emettrice/emis
root@srv-ac:~# cd /root/emettrice
root@srv-ac:~/emettrice# touch index.txt
root@srv-ac:~/emettrice# echo 01 > crlnumber
root@srv-ac:~/emettrice# openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-384 -sha384 -keyout private/emettrice.key -out emettrice.csr -subj '/C=FR/O=Fruitiere de Combelune/CN=Combelune Emettrice E1'
Enter PEM pass phrase:
Verifying - Enter PEM pass phrase:
-----
```

On fabrique la clé et la demande d'un seul geste. La phrase secrète de l'émettrice est `Un sel gris pour chaque meule du lundi`. Elle est différente de celle de la racine, évidemment, et ce sont ceux qui travaillent au guichet qui la connaissent.

```console
root@srv-ac:~/emettrice# cat emettrice.csr
-----BEGIN CERTIFICATE REQUEST-----
MIIBRjCBzgIBADBPMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEfMB0GA1UEAwwWQ29tYmVsdW5lIEVtZXR0cmljZSBFMTB2MBAG
ByqGSM49AgEGBSuBBAAiA2IABIHCClnbUtF8UB4JL7BA4RSO4Yz/BsMEg18J9HL2
Z8uGm2IAOiJ46SjnsPwY8GOslBoqrbDIXA2cwwd16P0Arlfrx93QrAX9yTXqi8ae
H6RoHV9gpkHH0iFBYo5zL/KMbaAAMAoGCCqGSM49BAMDA2cAMGQCMDMkx0+7kT6X
s+7fX6e+BWxVqmx95jKxhYb0cqMkgi3/+L0oBIHPP1XkjG8VoTcGWgIwO9U1gAJm
ykYb62wegh8nHzQO276+5mHU2SJoilSJaN6orRWROBgfdyrtsVMdp2Dk
-----END CERTIFICATE REQUEST-----
```

La demande contient un nom, une clé publique, et une **signature faite avec la clé privée** correspondante. Cette signature ne prouve pas qui l'on est. Elle prouve que l'on possède bien la clé privée : on ne peut pas demander un certificat pour la clé publique du voisin.

### La clé USB descend à la cave

Copiez tout, de `-----BEGIN` à `-----END`, lignes comprises, et collez-le sur `AC-RACINE` :

```console
root@ac-racine:~/racine# cat > emettrice.csr <<'FIN'
-----BEGIN CERTIFICATE REQUEST-----
MIIBRjCBzgIBADBPMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEfMB0GA1UEAwwWQ29tYmVsdW5lIEVtZXR0cmljZSBFMTB2MBAG
ByqGSM49AgEGBSuBBAAiA2IABIHCClnbUtF8UB4JL7BA4RSO4Yz/BsMEg18J9HL2
Z8uGm2IAOiJ46SjnsPwY8GOslBoqrbDIXA2cwwd16P0Arlfrx93QrAX9yTXqi8ae
H6RoHV9gpkHH0iFBYo5zL/KMbaAAMAoGCCqGSM49BAMDA2cAMGQCMDMkx0+7kT6X
s+7fX6e+BWxVqmx95jKxhYb0cqMkgi3/+L0oBIHPP1XkjG8VoTcGWgIwO9U1gAJm
ykYb62wegh8nHzQO276+5mHU2SJoilSJaN6orRWROBgfdyrtsVMdp2Dk
-----END CERTIFICATE REQUEST-----
FIN
root@ac-racine:~/racine# openssl req -in emettrice.csr -noout -verify -subject
subject=C = FR, O = Fruitiere de Combelune, CN = Combelune Emettrice E1
Certificate request self-signature verify OK
root@ac-racine:~/racine# openssl req -in emettrice.csr -noout -pubkey | openssl pkey -pubin -noout -text | head -n 1
Public-Key: (384 bit)
```

`self-signature verify OK` : la demande est arrivée intacte, et le demandeur possède la clé. Le titulaire est le bon. La clé fait 384 bits, comme convenu.

::: warning
**On lit toujours une demande avant de la signer.** Le logiciel vérifie la forme, pas l'intention. C'est votre signature qui part, pas la sienne.
:::

### La racine signe

```console
root@ac-racine:~/racine# openssl ca -config racine.cnf -extensions v3_emettrice -days 1825 -in emettrice.csr -out emettrice.crt -notext
Using configuration from racine.cnf
Enter pass phrase for /root/racine/private/racine.key:
Check that the request matches the signature
Signature ok
The Subject's Distinguished Name is as follows
countryName           :PRINTABLE:'FR'
organizationName      :ASN.1 12:'Fruitiere de Combelune'
commonName            :ASN.1 12:'Combelune Emettrice E1'
Certificate is to be certified until Jan  4 08:00:03 2032 GMT (1825 days)
Sign the certificate? [y/n]:y

1 out of 1 certificate requests certified, commit? [y/n]y
Write out database with 1 new entries
Database updated
```

Arrêtons-nous sur la commande, elle est au cœur du métier :

- `openssl ca` se comporte en **autorité** : elle suit le règlement, tient le registre, archive une copie ;
- `-extensions v3_emettrice` : c'est la racine qui choisit les droits, pas le demandeur ;
- `-days 1825` : cinq ans ;
- `-notext` : ne pas ajouter la traduction en clair dans le fichier.

Elle montre ce qu'elle va signer, et demande deux fois. `y`, une première fois : je signe. `y`, une seconde : j'inscris au registre.

::: info
Vous croiserez souvent `openssl x509 -req` pour signer une demande. C'est plus court, mais cette commande ne tient **aucun registre** : elle signe et elle oublie. Impossible ensuite de révoquer proprement, puisque l'on ne sait plus ce que l'on a signé. Pour une vraie autorité, c'est `openssl ca`.
:::

Regardons le registre :

```console
root@ac-racine:~/racine# cat index.txt
V	320104080003Z		A420DF4F98C9006F0720ED870CF85D64	unknown	/C=FR/O=Fruitiere de Combelune/CN=Combelune Emettrice E1
root@ac-racine:~/racine# ls emis
A420DF4F98C9006F0720ED870CF85D64.pem
```

Une ligne par certificat, avec des champs séparés par des tabulations : `V` pour *valide*, la date de fin au format année-mois-jour-heure, un champ vide (la date de révocation, si elle existait), le numéro de série, et le nom. Voilà le cahier d'affinage de la racine.

### Remonter à la surface

```console
root@ac-racine:~/racine# cat emettrice.crt racine.crt
-----BEGIN CERTIFICATE-----
MIICxDCCAkqgAwIBAgIRAKQg30+YyQBvByDthwz4XWQwCgYIKoZIzj0EAwMwTDEL
MAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHDAa
BgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjEwHhcNMjcwMTA1MDgwMDAzWhcNMzIw
MTA0MDgwMDAzWjBPMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEfMB0GA1UEAwwWQ29tYmVsdW5lIEVtZXR0cmljZSBFMTB2MBAG
ByqGSM49AgEGBSuBBAAiA2IABIHCClnbUtF8UB4JL7BA4RSO4Yz/BsMEg18J9HL2
Z8uGm2IAOiJ46SjnsPwY8GOslBoqrbDIXA2cwwd16P0Arlfrx93QrAX9yTXqi8ae
H6RoHV9gpkHH0iFBYo5zL/KMbaOB7DCB6TASBgNVHRMBAf8ECDAGAQH/AgEAMA4G
A1UdDwEB/wQEAwIBhjAdBgNVHQ4EFgQU7kXQ/126fQdwPMOQZ3UbXtVXLnQwHwYD
VR0jBBgwFoAUUt4XJdR54/F9wNf8pjsU4BGLwsQwRgYIKwYBBQUHAQEEOjA4MDYG
CCsGAQUFBzAChipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxlL3JhY2luZS1y
MS5jcnQwOwYDVR0fBDQwMjAwoC6gLIYqaHR0cDovL3BraS5jb21iZWx1bmUuZXhh
bXBsZS9yYWNpbmUtcjEuY3JsMAoGCCqGSM49BAMDA2gAMGUCMBFR/VNtIGUScLQG
T7cXePCSGhS7tYs0o7u270MbdCkogofNXt4DTQBeWKzyd4vRKAIxANaJpbJmba9Y
3SCWrK1yRZSoIZMYzuhRANz+ZD6V9Pn++YiyOBm52r5bw61fsbo4yQ==
-----END CERTIFICATE-----
-----BEGIN CERTIFICATE-----
MIICGTCCAZ+gAwIBAgIURq2arHIeJCXEzzyVqgaKsh4JeaowCgYIKoZIzj0EAwMw
TDELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
HDAaBgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjEwHhcNMjcwMTA1MDgwMDAzWhcN
NDYxMjMxMDgwMDAzWjBMMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJl
IGRlIENvbWJlbHVuZTEcMBoGA1UEAwwTQ29tYmVsdW5lIFJhY2luZSBSMTB2MBAG
ByqGSM49AgEGBSuBBAAiA2IABC3V7wVrYx20DJqwaDOTVJCfP59M1xLDY1Ps1xcZ
aRN+xULnllcTb9fvhJuIIrtEMfVEjfdiz4q+32JgcEqgPBG7OrdfU8n46wHV2koL
pBBYB3N7r5AfLAzsKRpwWpWGhKNCMEAwDwYDVR0TAQH/BAUwAwEB/zAOBgNVHQ8B
Af8EBAMCAQYwHQYDVR0OBBYEFFLeFyXUeePxfcDX/KY7FOARi8LEMAoGCCqGSM49
BAMDA2gAMGUCMQCzS4ipbcOVWklHiwae2SkFJCziR8A0X6ivMcsGwNwX2WYPxmzD
/DKksVHnsAUqstgCMEo1ssJdfcBP+I3BMNqo+gBVr6xnh0u6cUuRmQDaFxHL7GW8
APct/VQNypCDVLon6A==
-----END CERTIFICATE-----
```

Deux certificats à remonter : celui de l'émettrice, et celui de la racine. Sur `SRV-AC` :

```console
root@srv-ac:~/emettrice# cat > emettrice.crt <<'FIN'
-----BEGIN CERTIFICATE-----
MIICxDCCAkqgAwIBAgIRAKQg30+YyQBvByDthwz4XWQwCgYIKoZIzj0EAwMwTDEL
MAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHDAa
BgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjEwHhcNMjcwMTA1MDgwMDAzWhcNMzIw
MTA0MDgwMDAzWjBPMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEfMB0GA1UEAwwWQ29tYmVsdW5lIEVtZXR0cmljZSBFMTB2MBAG
ByqGSM49AgEGBSuBBAAiA2IABIHCClnbUtF8UB4JL7BA4RSO4Yz/BsMEg18J9HL2
Z8uGm2IAOiJ46SjnsPwY8GOslBoqrbDIXA2cwwd16P0Arlfrx93QrAX9yTXqi8ae
H6RoHV9gpkHH0iFBYo5zL/KMbaOB7DCB6TASBgNVHRMBAf8ECDAGAQH/AgEAMA4G
A1UdDwEB/wQEAwIBhjAdBgNVHQ4EFgQU7kXQ/126fQdwPMOQZ3UbXtVXLnQwHwYD
VR0jBBgwFoAUUt4XJdR54/F9wNf8pjsU4BGLwsQwRgYIKwYBBQUHAQEEOjA4MDYG
CCsGAQUFBzAChipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxlL3JhY2luZS1y
MS5jcnQwOwYDVR0fBDQwMjAwoC6gLIYqaHR0cDovL3BraS5jb21iZWx1bmUuZXhh
bXBsZS9yYWNpbmUtcjEuY3JsMAoGCCqGSM49BAMDA2gAMGUCMBFR/VNtIGUScLQG
T7cXePCSGhS7tYs0o7u270MbdCkogofNXt4DTQBeWKzyd4vRKAIxANaJpbJmba9Y
3SCWrK1yRZSoIZMYzuhRANz+ZD6V9Pn++YiyOBm52r5bw61fsbo4yQ==
-----END CERTIFICATE-----
FIN
root@srv-ac:~/emettrice# cat > racine.crt <<'FIN'
-----BEGIN CERTIFICATE-----
MIICGTCCAZ+gAwIBAgIURq2arHIeJCXEzzyVqgaKsh4JeaowCgYIKoZIzj0EAwMw
TDELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
HDAaBgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjEwHhcNMjcwMTA1MDgwMDAzWhcN
NDYxMjMxMDgwMDAzWjBMMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJl
IGRlIENvbWJlbHVuZTEcMBoGA1UEAwwTQ29tYmVsdW5lIFJhY2luZSBSMTB2MBAG
ByqGSM49AgEGBSuBBAAiA2IABC3V7wVrYx20DJqwaDOTVJCfP59M1xLDY1Ps1xcZ
aRN+xULnllcTb9fvhJuIIrtEMfVEjfdiz4q+32JgcEqgPBG7OrdfU8n46wHV2koL
pBBYB3N7r5AfLAzsKRpwWpWGhKNCMEAwDwYDVR0TAQH/BAUwAwEB/zAOBgNVHQ8B
Af8EBAMCAQYwHQYDVR0OBBYEFFLeFyXUeePxfcDX/KY7FOARi8LEMAoGCCqGSM49
BAMDA2gAMGUCMQCzS4ipbcOVWklHiwae2SkFJCziR8A0X6ivMcsGwNwX2WYPxmzD
/DKksVHnsAUqstgCMEo1ssJdfcBP+I3BMNqo+gBVr6xnh0u6cUuRmQDaFxHL7GW8
APct/VQNypCDVLon6A==
-----END CERTIFICATE-----
FIN
root@srv-ac:~/emettrice# openssl x509 -in racine.crt -noout -fingerprint -sha256
sha256 Fingerprint=FA:9B:47:79:17:E7:B9:48:11:AA:53:C4:33:72:F5:64:AB:26:22:C5:D3:C6:F6:06:55:56:73:76:6E:BA:7E:5F
```

Et la dernière commande n'est pas là pour faire joli : comparez l'empreinte avec celle du **procès-verbal**. Elles sont égales, la racine est arrivée entière.

```console
root@srv-ac:~/emettrice# openssl verify -CAfile racine.crt emettrice.crt
emettrice.crt: OK
root@srv-ac:~/emettrice# openssl x509 -in emettrice.crt -noout -subject -issuer -enddate -ext basicConstraints
subject=C = FR, O = Fruitiere de Combelune, CN = Combelune Emettrice E1
issuer=C = FR, O = Fruitiere de Combelune, CN = Combelune Racine R1
notAfter=Jan  4 08:00:03 2032 GMT
X509v3 Basic Constraints: critical
    CA:TRUE, pathlen:0
root@srv-ac:~/emettrice# cat emettrice.crt racine.crt > chaine.pem
```

`emettrice.crt: OK`. L'émettrice a un certificat signé par la racine, elle est autorité, et `pathlen:0` l'empêche d'en nommer d'autres. La troisième commande colle les deux certificats dans `chaine.pem`, qui resservira.

Sur `AC-RACINE`, il ne reste qu'à éteindre, ranger la machine dans le coffre, et remonter boire quelque chose de chaud. (Dans le laboratoire, laissez-la allumée : nous aurons encore besoin d'elle dans deux chapitres.)

### La même chose, sans le presse-papiers ?

::: question
Tout de même, ne serait-ce pas plus simple de fabriquer la clé de l'émettrice sur la racine, et d'emporter les deux fichiers ?
:::

Plus simple, oui. Et la clé privée de l'émettrice aurait alors existé à deux endroits, plus une clé USB dans une poche. Le principe de la demande est celui-ci : **une clé privée naît là où elle servira, et n'en bouge pas**. Il y a une exception, le certificat d'une personne livré dans un `.p12`, et ce sera l'occasion de prendre des précautions.

::: summary
- Une **CSR** contient un nom, une clé publique, et une preuve que l'on possède la clé privée.
- La clé privée ne voyage pas. La demande fait l'aller, le certificat fait le retour.
- L'autorité **lit** la demande, puis choisit elle-même les droits avec `-extensions`.
- `openssl ca` tient un registre (`index.txt`), `openssl x509 -req` non.
- `pathlen:0` : une émettrice qui ne peut pas créer d'autres autorités.
:::
