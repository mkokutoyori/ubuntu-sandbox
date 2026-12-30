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
ByqGSM49AgEGBSuBBAAiA2IABFDClviXueFKeofHGzB12ujdpRnu6iTqPjYK9onY
Sgl5c7w4YSxdiXEPX7HLcMsaTXskPXuevXanl8DYhVXVlepkliyczorPlWsAE9j9
0C87keu1NdpEQg+fyntfEL7F3aAAMAoGCCqGSM49BAMDA2cAMGQCMC8iFORr7pnx
ZX1Hy0dbXz8mSMSxxFJkwUnkK5nLCn8CwRfZDyc7IteRffIqkEIH+AIwQ/Tp0rHu
AOTgacWnE3GQSkueF5wvhGMLn7/E8CtFPE/7J8uhUDKiGZds6iqGVZhO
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
ByqGSM49AgEGBSuBBAAiA2IABFDClviXueFKeofHGzB12ujdpRnu6iTqPjYK9onY
Sgl5c7w4YSxdiXEPX7HLcMsaTXskPXuevXanl8DYhVXVlepkliyczorPlWsAE9j9
0C87keu1NdpEQg+fyntfEL7F3aAAMAoGCCqGSM49BAMDA2cAMGQCMC8iFORr7pnx
ZX1Hy0dbXz8mSMSxxFJkwUnkK5nLCn8CwRfZDyc7IteRffIqkEIH+AIwQ/Tp0rHu
AOTgacWnE3GQSkueF5wvhGMLn7/E8CtFPE/7J8uhUDKiGZds6iqGVZhO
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
V	320104080003Z		03428C0EEAF478A19AB98717F345F046	unknown	/C=FR/O=Fruitiere de Combelune/CN=Combelune Emettrice E1
root@ac-racine:~/racine# ls emis
03428C0EEAF478A19AB98717F345F046.pem
```

Une ligne par certificat, avec des champs séparés par des tabulations : `V` pour *valide*, la date de fin au format année-mois-jour-heure, un champ vide (la date de révocation, si elle existait), le numéro de série, et le nom. Voilà le cahier d'affinage de la racine.

### Remonter à la surface

```console
root@ac-racine:~/racine# cat emettrice.crt racine.crt
-----BEGIN CERTIFICATE-----
MIICxDCCAkmgAwIBAgIQA0KMDur0eKGauYcX80XwRjAKBggqhkjOPQQDAzBMMQsw
CQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRlIENvbWJlbHVuZTEcMBoG
A1UEAwwTQ29tYmVsdW5lIFJhY2luZSBSMTAeFw0yNzAxMDUwODAwMDNaFw0zMjAx
MDQwODAwMDNaME8xCzAJBgNVBAYTAkZSMR8wHQYDVQQKDBZGcnVpdGllcmUgZGUg
Q29tYmVsdW5lMR8wHQYDVQQDDBZDb21iZWx1bmUgRW1ldHRyaWNlIEUxMHYwEAYH
KoZIzj0CAQYFK4EEACIDYgAEUMKW+Je54Up6h8cbMHXa6N2lGe7qJOo+Ngr2idhK
CXlzvDhhLF2JcQ9fsctwyxpNeyQ9e569dqeXwNiFVdWV6mSWLJzOis+VawAT2P3Q
LzuR67U12kRCD5/Ke18QvsXdo4HsMIHpMBIGA1UdEwEB/wQIMAYBAf8CAQAwDgYD
VR0PAQH/BAQDAgGGMB0GA1UdDgQWBBQE9hGbtxTT2mBm5riBLRa/Ns1HyTAfBgNV
HSMEGDAWgBSEf4t0fTuPB96gIOrl3LV0FkkUcDBGBggrBgEFBQcBAQQ6MDgwNgYI
KwYBBQUHMAKGKmh0dHA6Ly9wa2kuY29tYmVsdW5lLmV4YW1wbGUvcmFjaW5lLXIx
LmNydDA7BgNVHR8ENDAyMDCgLqAshipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFt
cGxlL3JhY2luZS1yMS5jcmwwCgYIKoZIzj0EAwMDaQAwZgIxAMseydrWxjiCG4Z2
+KZgVJbmomOTP3dwPBoLWIv4qnoCQFlAPu0G0Us/QYYdUuVv8gIxAOEh6PQ0NpST
euhrJWLtSPttIyXcNarFOrtg1/hUFTy6zfkzBGeJUIEbX8pTIlyiEg==
-----END CERTIFICATE-----
-----BEGIN CERTIFICATE-----
MIICGDCCAZ+gAwIBAgIUVkPcrEjgUfADG0u4E56CICx/tGAwCgYIKoZIzj0EAwMw
TDELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
HDAaBgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjEwHhcNMjcwMTA1MDgwMDAzWhcN
NDYxMjMxMDgwMDAzWjBMMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJl
IGRlIENvbWJlbHVuZTEcMBoGA1UEAwwTQ29tYmVsdW5lIFJhY2luZSBSMTB2MBAG
ByqGSM49AgEGBSuBBAAiA2IABMp7EFvRjChQ4p4Aau87me32ArqyZW3Y3xdBk7aY
BAiNbYEpmmYt+F09ulpiROYGwY3crVEtF7vtOz/P1W/FqaaRCDdtaoL3w19GggxH
luRQ/vF7wMp/9CVOsFzUZur+lKNCMEAwDwYDVR0TAQH/BAUwAwEB/zAOBgNVHQ8B
Af8EBAMCAQYwHQYDVR0OBBYEFIR/i3R9O48H3qAg6uXctXQWSRRwMAoGCCqGSM49
BAMDA2cAMGQCMB4JQI1eQQhwFZmgkmDpyD0mFdAQ4zc6/SatTHD2iN5VkjQpWdAb
In+epm0AHHbCxAIwWFbIC7lTLU64y/1iegGjt6YcHwZK8ZC5B4/0taI4jaB0Wgyg
7C+bw4RA4+qKjyNh
-----END CERTIFICATE-----
```

Deux certificats à remonter : celui de l'émettrice, et celui de la racine. Sur `SRV-AC` :

```console
root@srv-ac:~/emettrice# cat > emettrice.crt <<'FIN'
-----BEGIN CERTIFICATE-----
MIICxDCCAkmgAwIBAgIQA0KMDur0eKGauYcX80XwRjAKBggqhkjOPQQDAzBMMQsw
CQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRlIENvbWJlbHVuZTEcMBoG
A1UEAwwTQ29tYmVsdW5lIFJhY2luZSBSMTAeFw0yNzAxMDUwODAwMDNaFw0zMjAx
MDQwODAwMDNaME8xCzAJBgNVBAYTAkZSMR8wHQYDVQQKDBZGcnVpdGllcmUgZGUg
Q29tYmVsdW5lMR8wHQYDVQQDDBZDb21iZWx1bmUgRW1ldHRyaWNlIEUxMHYwEAYH
KoZIzj0CAQYFK4EEACIDYgAEUMKW+Je54Up6h8cbMHXa6N2lGe7qJOo+Ngr2idhK
CXlzvDhhLF2JcQ9fsctwyxpNeyQ9e569dqeXwNiFVdWV6mSWLJzOis+VawAT2P3Q
LzuR67U12kRCD5/Ke18QvsXdo4HsMIHpMBIGA1UdEwEB/wQIMAYBAf8CAQAwDgYD
VR0PAQH/BAQDAgGGMB0GA1UdDgQWBBQE9hGbtxTT2mBm5riBLRa/Ns1HyTAfBgNV
HSMEGDAWgBSEf4t0fTuPB96gIOrl3LV0FkkUcDBGBggrBgEFBQcBAQQ6MDgwNgYI
KwYBBQUHMAKGKmh0dHA6Ly9wa2kuY29tYmVsdW5lLmV4YW1wbGUvcmFjaW5lLXIx
LmNydDA7BgNVHR8ENDAyMDCgLqAshipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFt
cGxlL3JhY2luZS1yMS5jcmwwCgYIKoZIzj0EAwMDaQAwZgIxAMseydrWxjiCG4Z2
+KZgVJbmomOTP3dwPBoLWIv4qnoCQFlAPu0G0Us/QYYdUuVv8gIxAOEh6PQ0NpST
euhrJWLtSPttIyXcNarFOrtg1/hUFTy6zfkzBGeJUIEbX8pTIlyiEg==
-----END CERTIFICATE-----
FIN
root@srv-ac:~/emettrice# cat > racine.crt <<'FIN'
-----BEGIN CERTIFICATE-----
MIICGDCCAZ+gAwIBAgIUVkPcrEjgUfADG0u4E56CICx/tGAwCgYIKoZIzj0EAwMw
TDELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
HDAaBgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjEwHhcNMjcwMTA1MDgwMDAzWhcN
NDYxMjMxMDgwMDAzWjBMMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJl
IGRlIENvbWJlbHVuZTEcMBoGA1UEAwwTQ29tYmVsdW5lIFJhY2luZSBSMTB2MBAG
ByqGSM49AgEGBSuBBAAiA2IABMp7EFvRjChQ4p4Aau87me32ArqyZW3Y3xdBk7aY
BAiNbYEpmmYt+F09ulpiROYGwY3crVEtF7vtOz/P1W/FqaaRCDdtaoL3w19GggxH
luRQ/vF7wMp/9CVOsFzUZur+lKNCMEAwDwYDVR0TAQH/BAUwAwEB/zAOBgNVHQ8B
Af8EBAMCAQYwHQYDVR0OBBYEFIR/i3R9O48H3qAg6uXctXQWSRRwMAoGCCqGSM49
BAMDA2cAMGQCMB4JQI1eQQhwFZmgkmDpyD0mFdAQ4zc6/SatTHD2iN5VkjQpWdAb
In+epm0AHHbCxAIwWFbIC7lTLU64y/1iegGjt6YcHwZK8ZC5B4/0taI4jaB0Wgyg
7C+bw4RA4+qKjyNh
-----END CERTIFICATE-----
FIN
root@srv-ac:~/emettrice# openssl x509 -in racine.crt -noout -fingerprint -sha256
sha256 Fingerprint=BA:11:B0:5B:F9:E9:47:40:3D:53:7D:CF:F9:A8:B1:39:60:74:94:5A:EE:24:A9:2B:09:13:FC:F3:14:D7:3D:85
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
