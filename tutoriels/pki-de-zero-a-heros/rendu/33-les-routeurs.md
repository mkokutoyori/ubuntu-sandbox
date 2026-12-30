## Les routeurs du chalet

Le chalet d'alpage est relié à Internet par `R-ALPAGE`. La responsable veut que sa balance parle au siège, comme si elle était dans le bureau d'à côté. Il faut un **VPN** : un tunnel chiffré entre les deux routeurs.

La façon habituelle consiste à écrire le même mot de passe des deux côtés. Cela marche. Avec deux routeurs. Avec vingt, on se retrouve avec le même secret dans vingt armoires, et personne n'ose le changer. Avec des certificats, chaque routeur a **sa** clé, et l'on en exclut un sans toucher aux dix-neuf autres.

::: info
Les détails d'IPsec ont leur propre livre dans cette collection. Ici, nous regardons le côté certificats, et nous recopions le reste.
:::

### Un profil de plus

Pour nos routeurs, des Cisco, gardons les clés RSA que l'on rencontre partout. Pas de problème : l'émettrice a une clé à courbe elliptique, mais elle peut signer n'importe quelle clé publique. Un profil pour eux, et le certificat que nous allons leur confier :

```console
root@srv-ac:~/ssh# cd /root/emettrice
root@srv-ac:~/emettrice# cat >> emettrice.cnf <<'FIN'

[ v3_routeur ]
basicConstraints       = critical, CA:FALSE
keyUsage               = critical, digitalSignature
extendedKeyUsage       = serverAuth, clientAuth
subjectKeyIdentifier   = hash
authorityKeyIdentifier = keyid:always
crlDistributionPoints  = URI:http://pki.combelune.example/emettrice-e1.crl
FIN
root@srv-ac:~/emettrice# openssl x509 -in emettrice.crt -noout -fingerprint -sha1
sha1 Fingerprint=65:8B:51:22:90:16:F2:E1:B5:1E:33:C2:2E:FF:E9:D1:7A:3D:10:7E
root@srv-ac:~/emettrice# cat emettrice.crt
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
```

Notez l'empreinte SHA-1 sur un papier. Cisco l'affiche encore, à côté de MD5. Ce sont de vieilles empreintes, cassées pour qui veut fabriquer *deux* documents jumeaux, mais acceptables pour recopier et comparer celle-ci à la main.

### Le point de confiance

Chez Cisco, tout ce qui concerne une autorité se range dans un **trustpoint**, un point de confiance :

```ios
R-ALPAGE>enable
R-ALPAGE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ALPAGE(config)#crypto key generate rsa label VPN modulus 2048
The name for the keys will be: VPN
% The key modulus size is 2048 bits
% Generating 2048 bit RSA keys, keys will be non-exportable...
[OK] (elapsed time was 2 seconds)
R-ALPAGE(config)#crypto pki trustpoint COMBELUNE
R-ALPAGE(ca-trustpoint)# enrollment terminal
R-ALPAGE(ca-trustpoint)# subject-name CN=r-alpage.combelune.example,O=Fruitiere de Combelune,C=FR
R-ALPAGE(ca-trustpoint)# fqdn r-alpage.combelune.example
R-ALPAGE(ca-trustpoint)# rsakeypair VPN
R-ALPAGE(ca-trustpoint)# revocation-check crl
R-ALPAGE(ca-trustpoint)# exit
```

- `enrollment terminal` : on échangera par copier-coller ;
- `subject-name` et `fqdn` : le nom, et le SAN ;
- `rsakeypair` : la clé à utiliser ;
- `revocation-check crl` : vérifier la liste. C'est écrit, et nous allons voir si c'est vrai.

::: info
Un Cisco sait aussi fabriquer une clé à courbe elliptique : `crypto key generate ec keysize 256 label VPN-EC`, puis `eckeypair VPN-EC` à la place de `rsakeypair`. Le reste du chapitre ne change pas, sauf dans le profil du tunnel : `ecdsa-sig` remplace `rsa-sig`.
:::

### L'ancre d'abord

```ios
R-ALPAGE(config)#crypto pki authenticate COMBELUNE
Enter the base 64 encoded CA certificate.
End with a blank line or the word "quit" on a line by itself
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
quit
Certificate has the following attributes:
       Fingerprint MD5: 4A829F38 B82086FA F0A5303F 5A0206A6
      Fingerprint SHA1: 658B5122 9016F2E1 B51E33C2 2EFFE9D1 7A3D107E
% Do you accept this certificate? [yes/no]: yes
Trustpoint CA certificate accepted.
```

Voilà LA question. Le routeur a reçu un certificat par un chemin quelconque, et demande à un être humain : « est-ce bien votre autorité ? » Sortez le papier, comparez, **puis** répondez.

::: remember
Tapée sans regarder, cette réponse annule tout le reste. Celui qui aurait glissé sa propre autorité à cet endroit pourrait signer un faux siège. Sur un vrai réseau, on peut aussi écrire l'empreinte attendue d'avance dans la configuration, avec la commande `fingerprint` : le routeur compare tout seul.
:::

Remarquez l'ancre choisie : c'est l'**émettrice**, pas la racine. Pour Cisco, un certificat déjà accepté suffit, et l'on ne remonte pas plus haut. C'est l'autre habitude dont parlait le chapitre 27.

### La demande

```ios
R-ALPAGE(config)#crypto pki enroll COMBELUNE
% Start certificate enrollment ..

% The subject name in the certificate will include: CN=r-alpage.combelune.example,O=Fruitiere de Combelune,C=FR
% The subject name in the certificate will include: r-alpage.combelune.example
% Include the router serial number in the subject name? [yes/no]: no
% Include an IP address in the subject name? [no]: no
Display Certificate Request to terminal? [yes/no]: yes
Certificate Request follows:

-----BEGIN CERTIFICATE REQUEST-----
MIIC+zCCAeMCAQAwfjEjMCEGA1UEAwwaci1hbHBhZ2UuY29tYmVsdW5lLmV4YW1w
bGUxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxCzAJBgNVBAYTAkZS
MSkwJwYJKoZIhvcNAQkCDBpyLWFscGFnZS5jb21iZWx1bmUuZXhhbXBsZTCCASIw
DQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBAKzngbgYHPSTfhkDqjE4e4b7ztvR
3RQRzk7zC5xBeDucCehUXXBNUxAzVoY06p6QY3cc97zVX8ENCOynKA/wm12HQpJ4
GBIqgFWr1gvK5eMUArpMO34kVzi//OIoo4HS5cdtVaXuVjK/pOxO5OzOPNxGQB8o
ZOcra3u2XIS+9QU+OJIsF5iGK2PembV2p3/HCjXCbO62kY57+dljfrxKT2LOv1eW
67hIJvHftt8AM5FGp73XMQPlL4Z2a2kuj+gJdajbnmrZOaXGpGs11hcFrxcmmpAs
qRCBJfTfIdAmZEwfIub6Bg1KEoC258y5sSRtB68Haz7VA6qhEuTFqcPQhjcCAwEA
AaA4MDYGCSqGSIb3DQEJDjEpMCcwJQYDVR0RBB4wHIIaci1hbHBhZ2UuY29tYmVs
dW5lLmV4YW1wbGUwDQYJKoZIhvcNAQELBQADggEBAH+8ht2ZZaZJb6JFf733ARUe
wM5WHWebmz4IDT4vmG4rDMs6GIzPlZgtlRCZuIowWWPRnw5ZZ0h9NZsZK7RdvExr
JVTvDf0gVKWnPL1nwClCzoYdEVeR4XJJKJWrJQ3H4Pjqt59q0jV9PUgynVOH2b8i
L4vk5J4RJd2BgDytETqMY57Z2J6k/8sRD9G1Dqv/Fjndmuq4B+hZoqC6lNXvYf/D
DuDhHO+pcLb4+AvJTLSUznMWN8obs5kX4JUNhHACMsKkGPMsjih4+QXndoE+wsox
+Avhn7sJAYtq47FZGfaMX5aYfPmD9VknJyqPdWN/YFM4EOGKKcjkvE51mr8c4s0=
-----END CERTIFICATE REQUEST-----

---End - This line not part of the certificate request---

Redisplay enrollment request? [yes/no]: no
```

Quatre questions avant de vous donner la demande :

- le **numéro de série** du routeur et son **adresse IP** dans le nom ? Non, sauf si votre autorité l'exige : une adresse finit toujours par changer ;
- **afficher** la demande à l'écran ? Oui, c'est elle que l'on copie ;
- la **réafficher** ? Non, une fois suffit.

La clé privée, elle, reste dans le routeur : la demande ne la contient pas. On signe au guichet :

```console
root@srv-ac:~/emettrice# cat > r-alpage.csr <<'FIN'
-----BEGIN CERTIFICATE REQUEST-----
MIIC+zCCAeMCAQAwfjEjMCEGA1UEAwwaci1hbHBhZ2UuY29tYmVsdW5lLmV4YW1w
bGUxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxCzAJBgNVBAYTAkZS
MSkwJwYJKoZIhvcNAQkCDBpyLWFscGFnZS5jb21iZWx1bmUuZXhhbXBsZTCCASIw
DQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBAKzngbgYHPSTfhkDqjE4e4b7ztvR
3RQRzk7zC5xBeDucCehUXXBNUxAzVoY06p6QY3cc97zVX8ENCOynKA/wm12HQpJ4
GBIqgFWr1gvK5eMUArpMO34kVzi//OIoo4HS5cdtVaXuVjK/pOxO5OzOPNxGQB8o
ZOcra3u2XIS+9QU+OJIsF5iGK2PembV2p3/HCjXCbO62kY57+dljfrxKT2LOv1eW
67hIJvHftt8AM5FGp73XMQPlL4Z2a2kuj+gJdajbnmrZOaXGpGs11hcFrxcmmpAs
qRCBJfTfIdAmZEwfIub6Bg1KEoC258y5sSRtB68Haz7VA6qhEuTFqcPQhjcCAwEA
AaA4MDYGCSqGSIb3DQEJDjEpMCcwJQYDVR0RBB4wHIIaci1hbHBhZ2UuY29tYmVs
dW5lLmV4YW1wbGUwDQYJKoZIhvcNAQELBQADggEBAH+8ht2ZZaZJb6JFf733ARUe
wM5WHWebmz4IDT4vmG4rDMs6GIzPlZgtlRCZuIowWWPRnw5ZZ0h9NZsZK7RdvExr
JVTvDf0gVKWnPL1nwClCzoYdEVeR4XJJKJWrJQ3H4Pjqt59q0jV9PUgynVOH2b8i
L4vk5J4RJd2BgDytETqMY57Z2J6k/8sRD9G1Dqv/Fjndmuq4B+hZoqC6lNXvYf/D
DuDhHO+pcLb4+AvJTLSUznMWN8obs5kX4JUNhHACMsKkGPMsjih4+QXndoE+wsox
+Avhn7sJAYtq47FZGfaMX5aYfPmD9VknJyqPdWN/YFM4EOGKKcjkvE51mr8c4s0=
-----END CERTIFICATE REQUEST-----
FIN
root@srv-ac:~/emettrice# openssl ca -config emettrice.cnf -batch -notext -passin file:private/phrase -extensions v3_routeur -days 365 -in r-alpage.csr -out r-alpage.crt 2>&1 | grep -E "commonName|updated"
commonName            :ASN.1 12:'r-alpage.combelune.example'
Database updated
root@srv-ac:~/emettrice# cat r-alpage.crt
-----BEGIN CERTIFICATE-----
MIIDdjCCAv2gAwIBAgIUFfIw5MuR9cfFQiGXLsxWMmxj988wCgYIKoZIzj0EAwIw
TzELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
HzAdBgNVBAMMFkNvbWJlbHVuZSBFbWV0dHJpY2UgRTEwHhcNMjcwMTA1MTcwMjA4
WhcNMjgwMTA1MTcwMjA4WjBTMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRp
ZXJlIGRlIENvbWJlbHVuZTEjMCEGA1UEAwwaci1hbHBhZ2UuY29tYmVsdW5lLmV4
YW1wbGUwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQCs54G4GBz0k34Z
A6oxOHuG+87b0d0UEc5O8wucQXg7nAnoVF1wTVMQM1aGNOqekGN3HPe81V/BDQjs
pygP8Jtdh0KSeBgSKoBVq9YLyuXjFAK6TDt+JFc4v/ziKKOB0uXHbVWl7lYyv6Ts
TuTszjzcRkAfKGTnK2t7tlyEvvUFPjiSLBeYhitj3pm1dqd/xwo1wmzutpGOe/nZ
Y368Sk9izr9Xluu4SCbx37bfADORRqe91zED5S+GdmtpLo/oCXWo255q2TmlxqRr
NdYXBa8XJpqQLKkQgSX03yHQJmRMHyLm+gYNShKAtufMubEkbQevB2s+1QOqoRLk
xanD0IY3AgMBAAGjgecwgeQwDAYDVR0TAQH/BAIwADAOBgNVHQ8BAf8EBAMCB4Aw
HQYDVR0lBBYwFAYIKwYBBQUHAwEGCCsGAQUFBwMCMB0GA1UdDgQWBBREVmh9tr8C
9cPVoxqPBzE7JPgRgTAfBgNVHSMEGDAWgBQE9hGbtxTT2mBm5riBLRa/Ns1HyTA+
BgNVHR8ENzA1MDOgMaAvhi1odHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxlL2Vt
ZXR0cmljZS1lMS5jcmwwJQYDVR0RBB4wHIIaci1hbHBhZ2UuY29tYmVsdW5lLmV4
YW1wbGUwCgYIKoZIzj0EAwIDZwAwZAIwF+4bW7yGigO9rzVR/MLScOYqD+FG8bG3
j8/PT+oiE9RldEOq8DXTXZ8zTNL7yJcOAjByhhvT14YsWTS7MwRlF12+FGoFu2tA
cItev7dx+7v+Iygb9N+a3jioJn0DCgqDCX0=
-----END CERTIFICATE-----
```

```ios
R-ALPAGE(config)#crypto pki import COMBELUNE certificate
Enter the base 64 encoded certificate.
End with a blank line or the word "quit" on a line by itself
-----BEGIN CERTIFICATE-----
MIIDdjCCAv2gAwIBAgIUFfIw5MuR9cfFQiGXLsxWMmxj988wCgYIKoZIzj0EAwIw
TzELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
HzAdBgNVBAMMFkNvbWJlbHVuZSBFbWV0dHJpY2UgRTEwHhcNMjcwMTA1MTcwMjA4
WhcNMjgwMTA1MTcwMjA4WjBTMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRp
ZXJlIGRlIENvbWJlbHVuZTEjMCEGA1UEAwwaci1hbHBhZ2UuY29tYmVsdW5lLmV4
YW1wbGUwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQCs54G4GBz0k34Z
A6oxOHuG+87b0d0UEc5O8wucQXg7nAnoVF1wTVMQM1aGNOqekGN3HPe81V/BDQjs
pygP8Jtdh0KSeBgSKoBVq9YLyuXjFAK6TDt+JFc4v/ziKKOB0uXHbVWl7lYyv6Ts
TuTszjzcRkAfKGTnK2t7tlyEvvUFPjiSLBeYhitj3pm1dqd/xwo1wmzutpGOe/nZ
Y368Sk9izr9Xluu4SCbx37bfADORRqe91zED5S+GdmtpLo/oCXWo255q2TmlxqRr
NdYXBa8XJpqQLKkQgSX03yHQJmRMHyLm+gYNShKAtufMubEkbQevB2s+1QOqoRLk
xanD0IY3AgMBAAGjgecwgeQwDAYDVR0TAQH/BAIwADAOBgNVHQ8BAf8EBAMCB4Aw
HQYDVR0lBBYwFAYIKwYBBQUHAwEGCCsGAQUFBwMCMB0GA1UdDgQWBBREVmh9tr8C
9cPVoxqPBzE7JPgRgTAfBgNVHSMEGDAWgBQE9hGbtxTT2mBm5riBLRa/Ns1HyTA+
BgNVHR8ENzA1MDOgMaAvhi1odHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxlL2Vt
ZXR0cmljZS1lMS5jcmwwJQYDVR0RBB4wHIIaci1hbHBhZ2UuY29tYmVsdW5lLmV4
YW1wbGUwCgYIKoZIzj0EAwIDZwAwZAIwF+4bW7yGigO9rzVR/MLScOYqD+FG8bG3
j8/PT+oiE9RldEOq8DXTXZ8zTNL7yJcOAjByhhvT14YsWTS7MwRlF12+FGoFu2tA
cItev7dx+7v+Iygb9N+a3jioJn0DCgqDCX0=
-----END CERTIFICATE-----
quit
% Router Certificate successfully imported
```

```ios
R-ALPAGE(config)#end
*Jan  5 17:02:08.242: %SYS-5-CONFIG_I: Configured from console by console
R-ALPAGE#show crypto pki certificates COMBELUNE verbose
Certificate
  Status: Available
  Version: 3
  Certificate Serial Number: 15f230e4cb91f5c7c54221972ecc56326c63f7cf
  Certificate Usage: General Purpose
  Issuer:
    c=FR
    o=Fruitiere de Combelune
    cn=Combelune Emettrice E1
  Subject:
    c=FR
    o=Fruitiere de Combelune
    cn=r-alpage.combelune.example
  CRL Distribution Points:
    http://pki.combelune.example/emettrice-e1.crl
  Validity Date:
    start date: 17:02:08 GMT Jan 5 2027
    end date: 17:02:08 GMT Jan 5 2028
  Subject Key Info:
    Public Key Algorithm: rsaEncryption
  Signature Algorithm: ecdsa-with-SHA256
  Fingerprint MD5: DFCA7016 413F43A7 BF0D0A13 AEE30F46
  Fingerprint SHA1: 8FBE1770 68B80623 BBA77E43 670C178A FB085361
  X509v3 extensions:
    X509v3 Key Usage:
      digitalSignature
    X509v3 Subject Key ID: 44:56:68:7D:B6:BF:02:F5:C3:D5:A3:1A:8F:07:31:3B:24:F8:11:81
  Associated Trustpoints: COMBELUNE
CA Certificate
  Status: Available
  Version: 3
  Certificate Serial Number: 03428c0eeaf478a19ab98717f345f046
  Certificate Usage: Not Set
  Issuer:
    c=FR
    o=Fruitiere de Combelune
    cn=Combelune Racine R1
  Subject:
    c=FR
    o=Fruitiere de Combelune
    cn=Combelune Emettrice E1
  CRL Distribution Points:
    http://pki.combelune.example/racine-r1.crl
  Validity Date:
    start date: 08:00:03 GMT Jan 5 2027
    end date: 08:00:03 GMT Jan 4 2032
  Subject Key Info:
    Public Key Algorithm: id-ecPublicKey
  Signature Algorithm: ecdsa-with-SHA384
  Fingerprint MD5: 4A829F38 B82086FA F0A5303F 5A0206A6
  Fingerprint SHA1: 658B5122 9016F2E1 B51E33C2 2EFFE9D1 7A3D107E
  X509v3 extensions:
    X509v3 Key Usage:
      digitalSignature
      keyCertSign
      cRLSign
    X509v3 Subject Key ID: 04:F6:11:9B:B7:14:D3:DA:60:66:E6:B8:81:2D:16:BF:36:CD:47:C9
  Associated Trustpoints: COMBELUNE
```

### Le même travail au siège

Mêmes commandes, un autre nom :

```ios
R-COMBELUNE>enable
R-COMBELUNE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-COMBELUNE(config)#crypto key generate rsa label VPN modulus 2048
The name for the keys will be: VPN
% The key modulus size is 2048 bits
% Generating 2048 bit RSA keys, keys will be non-exportable...
[OK] (elapsed time was 2 seconds)
R-COMBELUNE(config)#crypto pki trustpoint COMBELUNE
R-COMBELUNE(ca-trustpoint)# enrollment terminal
R-COMBELUNE(ca-trustpoint)# subject-name CN=r-combelune.combelune.example,O=Fruitiere de Combelune,C=FR
R-COMBELUNE(ca-trustpoint)# fqdn r-combelune.combelune.example
R-COMBELUNE(ca-trustpoint)# rsakeypair VPN
R-COMBELUNE(ca-trustpoint)# revocation-check crl
R-COMBELUNE(ca-trustpoint)# exit
```

```ios
R-COMBELUNE(config)#crypto pki authenticate COMBELUNE
Enter the base 64 encoded CA certificate.
End with a blank line or the word "quit" on a line by itself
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
quit
Certificate has the following attributes:
       Fingerprint MD5: 4A829F38 B82086FA F0A5303F 5A0206A6
      Fingerprint SHA1: 658B5122 9016F2E1 B51E33C2 2EFFE9D1 7A3D107E
% Do you accept this certificate? [yes/no]: yes
Trustpoint CA certificate accepted.
```

```ios
R-COMBELUNE(config)#crypto pki enroll COMBELUNE
% Start certificate enrollment ..

% The subject name in the certificate will include: CN=r-combelune.combelune.example,O=Fruitiere de Combelune,C=FR
% The subject name in the certificate will include: r-combelune.combelune.example
% Include the router serial number in the subject name? [yes/no]: no
% Include an IP address in the subject name? [no]: no
Display Certificate Request to terminal? [yes/no]: yes
Certificate Request follows:

-----BEGIN CERTIFICATE REQUEST-----
MIIDBTCCAe0CAQAwgYQxJjAkBgNVBAMMHXItY29tYmVsdW5lLmNvbWJlbHVuZS5l
eGFtcGxlMR8wHQYDVQQKDBZGcnVpdGllcmUgZGUgQ29tYmVsdW5lMQswCQYDVQQG
EwJGUjEsMCoGCSqGSIb3DQEJAgwdci1jb21iZWx1bmUuY29tYmVsdW5lLmV4YW1w
bGUwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQDYv8v9eCLRcBYV0m62
xYx1+9uV4tRFz0fMnxTG6YT7td8i+fE2cqFiL9y6/yfxFBxK8aZ2e/unAKqkpjuR
qHhn9qbE9umL6gwrFZuXENv1i4pjhPqD/PsFWcj4lw2haJpTRRnrryn+zBuOUS8H
Ltc+hPOjf9gZplun1LTVnNneDbHxTjE1eRC9cVlpbMJbq3fefsr3AiIMsyzyzwN6
KzWThgIgIBSU/xlnYhCQpGIhxyr03cmv6/+Vfqx75ygzoCZfCUG+OCQuQG6VniSj
FStY7t50fGoeV7M0bGBaY5ITtO2MI3+EvqngJ1XkmSXLZ5dmjxwKgMwEzG6raapC
7dD1AgMBAAGgOzA5BgkqhkiG9w0BCQ4xLDAqMCgGA1UdEQQhMB+CHXItY29tYmVs
dW5lLmNvbWJlbHVuZS5leGFtcGxlMA0GCSqGSIb3DQEBCwUAA4IBAQAKw0DDcRKa
fZGU7KhUUAUtXRrkhUhTD/NDISsqzhwCCDiR9WlYHq9p0t9qyGa2W0KgtI9nUFgF
6CsPsK+ygtd6nQqWiFdMC+ekLcTUtq57rbOAprIzAUoJeo/J+ffYWqHsiIQIx09e
lK1BU1lJTXFb7GR8nwzYgYkElQvjZbYPzDer+1MUTQAMDanegx82kGCrDqoUvIWO
WolGYJsDNK+gF7KcbfAjkjXfe1nGQJ64zm31wq0sNtRbjwHBiybO0v+lxz9Pgq7s
IYzQbu/PSszU3fMtkWx8ZtR/lfsrHOGyMGObP2azmkbFAjoEBvhiAHn45YqVuiFa
0VTmLFGUmMK/
-----END CERTIFICATE REQUEST-----

---End - This line not part of the certificate request---

Redisplay enrollment request? [yes/no]: no
```

```console
root@srv-ac:~/emettrice# cat > r-combelune.csr <<'FIN'
-----BEGIN CERTIFICATE REQUEST-----
MIIDBTCCAe0CAQAwgYQxJjAkBgNVBAMMHXItY29tYmVsdW5lLmNvbWJlbHVuZS5l
eGFtcGxlMR8wHQYDVQQKDBZGcnVpdGllcmUgZGUgQ29tYmVsdW5lMQswCQYDVQQG
EwJGUjEsMCoGCSqGSIb3DQEJAgwdci1jb21iZWx1bmUuY29tYmVsdW5lLmV4YW1w
bGUwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQDYv8v9eCLRcBYV0m62
xYx1+9uV4tRFz0fMnxTG6YT7td8i+fE2cqFiL9y6/yfxFBxK8aZ2e/unAKqkpjuR
qHhn9qbE9umL6gwrFZuXENv1i4pjhPqD/PsFWcj4lw2haJpTRRnrryn+zBuOUS8H
Ltc+hPOjf9gZplun1LTVnNneDbHxTjE1eRC9cVlpbMJbq3fefsr3AiIMsyzyzwN6
KzWThgIgIBSU/xlnYhCQpGIhxyr03cmv6/+Vfqx75ygzoCZfCUG+OCQuQG6VniSj
FStY7t50fGoeV7M0bGBaY5ITtO2MI3+EvqngJ1XkmSXLZ5dmjxwKgMwEzG6raapC
7dD1AgMBAAGgOzA5BgkqhkiG9w0BCQ4xLDAqMCgGA1UdEQQhMB+CHXItY29tYmVs
dW5lLmNvbWJlbHVuZS5leGFtcGxlMA0GCSqGSIb3DQEBCwUAA4IBAQAKw0DDcRKa
fZGU7KhUUAUtXRrkhUhTD/NDISsqzhwCCDiR9WlYHq9p0t9qyGa2W0KgtI9nUFgF
6CsPsK+ygtd6nQqWiFdMC+ekLcTUtq57rbOAprIzAUoJeo/J+ffYWqHsiIQIx09e
lK1BU1lJTXFb7GR8nwzYgYkElQvjZbYPzDer+1MUTQAMDanegx82kGCrDqoUvIWO
WolGYJsDNK+gF7KcbfAjkjXfe1nGQJ64zm31wq0sNtRbjwHBiybO0v+lxz9Pgq7s
IYzQbu/PSszU3fMtkWx8ZtR/lfsrHOGyMGObP2azmkbFAjoEBvhiAHn45YqVuiFa
0VTmLFGUmMK/
-----END CERTIFICATE REQUEST-----
FIN
root@srv-ac:~/emettrice# openssl ca -config emettrice.cnf -batch -notext -passin file:private/phrase -extensions v3_routeur -days 365 -in r-combelune.csr -out r-combelune.crt 2>&1 | grep -E "commonName|updated"
commonName            :ASN.1 12:'r-combelune.combelune.example'
Database updated
root@srv-ac:~/emettrice# cat r-combelune.crt
-----BEGIN CERTIFICATE-----
MIIDfTCCAwOgAwIBAgIURB8kGlhLjm9FzTkY/9BzgTAPXTowCgYIKoZIzj0EAwIw
TzELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
HzAdBgNVBAMMFkNvbWJlbHVuZSBFbWV0dHJpY2UgRTEwHhcNMjcwMTA1MTcwMjA4
WhcNMjgwMTA1MTcwMjA4WjBWMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRp
ZXJlIGRlIENvbWJlbHVuZTEmMCQGA1UEAwwdci1jb21iZWx1bmUuY29tYmVsdW5l
LmV4YW1wbGUwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQDYv8v9eCLR
cBYV0m62xYx1+9uV4tRFz0fMnxTG6YT7td8i+fE2cqFiL9y6/yfxFBxK8aZ2e/un
AKqkpjuRqHhn9qbE9umL6gwrFZuXENv1i4pjhPqD/PsFWcj4lw2haJpTRRnrryn+
zBuOUS8HLtc+hPOjf9gZplun1LTVnNneDbHxTjE1eRC9cVlpbMJbq3fefsr3AiIM
syzyzwN6KzWThgIgIBSU/xlnYhCQpGIhxyr03cmv6/+Vfqx75ygzoCZfCUG+OCQu
QG6VniSjFStY7t50fGoeV7M0bGBaY5ITtO2MI3+EvqngJ1XkmSXLZ5dmjxwKgMwE
zG6raapC7dD1AgMBAAGjgeowgecwDAYDVR0TAQH/BAIwADAOBgNVHQ8BAf8EBAMC
B4AwHQYDVR0lBBYwFAYIKwYBBQUHAwEGCCsGAQUFBwMCMB0GA1UdDgQWBBR8x7TK
LvBrIRiqnB9mSH3bbYozjTAfBgNVHSMEGDAWgBQE9hGbtxTT2mBm5riBLRa/Ns1H
yTA+BgNVHR8ENzA1MDOgMaAvhi1odHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxl
L2VtZXR0cmljZS1lMS5jcmwwKAYDVR0RBCEwH4Idci1jb21iZWx1bmUuY29tYmVs
dW5lLmV4YW1wbGUwCgYIKoZIzj0EAwIDaAAwZQIwVOBqoXxaIFgk5138Obg5H9//
huE15jQiQu/NwZiMpn6Lpg70dbtNzz+++L/8BJ2iAjEA/ZOYVGB0Wlgk2h90yuKI
3BgR22KObDj8xAYnTz9g6Job0sgRalGGR718UbrINYsU
-----END CERTIFICATE-----
```

```ios
R-COMBELUNE(config)#crypto pki import COMBELUNE certificate
Enter the base 64 encoded certificate.
End with a blank line or the word "quit" on a line by itself
-----BEGIN CERTIFICATE-----
MIIDfTCCAwOgAwIBAgIURB8kGlhLjm9FzTkY/9BzgTAPXTowCgYIKoZIzj0EAwIw
TzELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
HzAdBgNVBAMMFkNvbWJlbHVuZSBFbWV0dHJpY2UgRTEwHhcNMjcwMTA1MTcwMjA4
WhcNMjgwMTA1MTcwMjA4WjBWMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRp
ZXJlIGRlIENvbWJlbHVuZTEmMCQGA1UEAwwdci1jb21iZWx1bmUuY29tYmVsdW5l
LmV4YW1wbGUwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQDYv8v9eCLR
cBYV0m62xYx1+9uV4tRFz0fMnxTG6YT7td8i+fE2cqFiL9y6/yfxFBxK8aZ2e/un
AKqkpjuRqHhn9qbE9umL6gwrFZuXENv1i4pjhPqD/PsFWcj4lw2haJpTRRnrryn+
zBuOUS8HLtc+hPOjf9gZplun1LTVnNneDbHxTjE1eRC9cVlpbMJbq3fefsr3AiIM
syzyzwN6KzWThgIgIBSU/xlnYhCQpGIhxyr03cmv6/+Vfqx75ygzoCZfCUG+OCQu
QG6VniSjFStY7t50fGoeV7M0bGBaY5ITtO2MI3+EvqngJ1XkmSXLZ5dmjxwKgMwE
zG6raapC7dD1AgMBAAGjgeowgecwDAYDVR0TAQH/BAIwADAOBgNVHQ8BAf8EBAMC
B4AwHQYDVR0lBBYwFAYIKwYBBQUHAwEGCCsGAQUFBwMCMB0GA1UdDgQWBBR8x7TK
LvBrIRiqnB9mSH3bbYozjTAfBgNVHSMEGDAWgBQE9hGbtxTT2mBm5riBLRa/Ns1H
yTA+BgNVHR8ENzA1MDOgMaAvhi1odHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxl
L2VtZXR0cmljZS1lMS5jcmwwKAYDVR0RBCEwH4Idci1jb21iZWx1bmUuY29tYmVs
dW5lLmV4YW1wbGUwCgYIKoZIzj0EAwIDaAAwZQIwVOBqoXxaIFgk5138Obg5H9//
huE15jQiQu/NwZiMpn6Lpg70dbtNzz+++L/8BJ2iAjEA/ZOYVGB0Wlgk2h90yuKI
3BgR22KObDj8xAYnTz9g6Job0sgRalGGR718UbrINYsU
-----END CERTIFICATE-----
quit
% Router Certificate successfully imported
```

Pour deux routeurs, le copier-coller passe. Pour deux cents, il existe **SCEP**, un protocole où le routeur envoie sa demande lui-même par HTTP, et revient chercher la réponse : on remplace `enrollment terminal` par `enrollment url`. Pratique, mais l'autorité doit alors décider si elle accepte les yeux fermés. On s'en sort avec un mot de passe à usage unique dans la demande. Son successeur plus sûr s'appelle **EST**.

### Le tunnel

```ios
R-ALPAGE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ALPAGE(config)#interface Loopback0
R-ALPAGE(config-if)# description Reseau du chalet
R-ALPAGE(config-if)# ip address 192.168.70.1 255.255.255.0
R-ALPAGE(config-if)# exit
R-ALPAGE(config)#ip route 192.168.50.0 255.255.255.0 203.0.113.1
R-ALPAGE(config)#ip access-list extended TUNNEL
R-ALPAGE(config-ext-nacl)# permit ip 192.168.70.0 0.0.0.255 192.168.50.0 0.0.0.255
R-ALPAGE(config-ext-nacl)# exit
R-ALPAGE(config)#crypto ikev2 proposal FORT
R-ALPAGE(config-ikev2-proposal)# encryption aes-cbc-256
R-ALPAGE(config-ikev2-proposal)# integrity sha256
R-ALPAGE(config-ikev2-proposal)# group 19
R-ALPAGE(config-ikev2-proposal)# exit
R-ALPAGE(config)#crypto ikev2 policy FORT
R-ALPAGE(config-ikev2-policy)# proposal FORT
R-ALPAGE(config-ikev2-policy)# exit
R-ALPAGE(config)#crypto pki certificate map EN-FACE 10
R-ALPAGE(ca-certificate-map)# subject-name co cn=r-combelune.combelune.example
R-ALPAGE(ca-certificate-map)# exit
R-ALPAGE(config)#crypto ikev2 profile CERTIFICATS
R-ALPAGE(config-ikev2-profile)# match certificate EN-FACE
R-ALPAGE(config-ikev2-profile)# authentication remote rsa-sig
R-ALPAGE(config-ikev2-profile)# authentication local rsa-sig
R-ALPAGE(config-ikev2-profile)# pki trustpoint COMBELUNE
R-ALPAGE(config-ikev2-profile)# exit
R-ALPAGE(config)#crypto ipsec transform-set FORT esp-gcm 256
R-ALPAGE(cfg-crypto-trans)# mode tunnel
R-ALPAGE(cfg-crypto-trans)# exit
R-ALPAGE(config)#crypto map VPN 10 ipsec-isakmp
R-ALPAGE(config-crypto-map)# set peer 203.0.113.1
R-ALPAGE(config-crypto-map)# set transform-set FORT
R-ALPAGE(config-crypto-map)# set ikev2-profile CERTIFICATS
R-ALPAGE(config-crypto-map)# match address TUNNEL
R-ALPAGE(config-crypto-map)# exit
R-ALPAGE(config)#interface GigabitEthernet0/0
R-ALPAGE(config-if)# crypto map VPN
R-ALPAGE(config-if)#end
*Jan  5 17:02:08.242: %SYS-5-CONFIG_I: Configured from console by console
R-ALPAGE#write memory
Building configuration...
[OK]
```

```ios
R-COMBELUNE(config)#ip route 192.168.70.0 255.255.255.0 203.0.113.20
R-COMBELUNE(config)#ip access-list extended TUNNEL
R-COMBELUNE(config-ext-nacl)# permit ip 192.168.50.0 0.0.0.255 192.168.70.0 0.0.0.255
R-COMBELUNE(config-ext-nacl)# exit
R-COMBELUNE(config)#crypto ikev2 proposal FORT
R-COMBELUNE(config-ikev2-proposal)# encryption aes-cbc-256
R-COMBELUNE(config-ikev2-proposal)# integrity sha256
R-COMBELUNE(config-ikev2-proposal)# group 19
R-COMBELUNE(config-ikev2-proposal)# exit
R-COMBELUNE(config)#crypto ikev2 policy FORT
R-COMBELUNE(config-ikev2-policy)# proposal FORT
R-COMBELUNE(config-ikev2-policy)# exit
R-COMBELUNE(config)#crypto pki certificate map EN-FACE 10
R-COMBELUNE(ca-certificate-map)# subject-name co cn=r-alpage.combelune.example
R-COMBELUNE(ca-certificate-map)# exit
R-COMBELUNE(config)#crypto ikev2 profile CERTIFICATS
R-COMBELUNE(config-ikev2-profile)# match certificate EN-FACE
R-COMBELUNE(config-ikev2-profile)# authentication remote rsa-sig
R-COMBELUNE(config-ikev2-profile)# authentication local rsa-sig
R-COMBELUNE(config-ikev2-profile)# pki trustpoint COMBELUNE
R-COMBELUNE(config-ikev2-profile)# exit
R-COMBELUNE(config)#crypto ipsec transform-set FORT esp-gcm 256
R-COMBELUNE(cfg-crypto-trans)# mode tunnel
R-COMBELUNE(cfg-crypto-trans)# exit
R-COMBELUNE(config)#crypto map VPN 10 ipsec-isakmp
R-COMBELUNE(config-crypto-map)# set peer 203.0.113.20
R-COMBELUNE(config-crypto-map)# set transform-set FORT
R-COMBELUNE(config-crypto-map)# set ikev2-profile CERTIFICATS
R-COMBELUNE(config-crypto-map)# match address TUNNEL
R-COMBELUNE(config-crypto-map)# exit
R-COMBELUNE(config)#interface GigabitEthernet0/2
R-COMBELUNE(config-if)# crypto map VPN
R-COMBELUNE(config-if)#end
*Jan  5 17:02:08.242: %SYS-5-CONFIG_I: Configured from console by console
R-COMBELUNE#write memory
Building configuration...
[OK]
```

Trois lignes nous intéressent d'abord : `authentication remote rsa-sig`, `authentication local rsa-sig` et `pki trustpoint COMBELUNE`. « Je me présente avec mon certificat, et j'exige le tien. » C'est du mTLS, sans TLS.

Une quatrième mérite un arrêt : `match certificate EN-FACE`. Elle renvoie au petit filtre écrit juste au-dessus, une **certificate map** : « le nom du certificat doit contenir `cn=r-combelune.combelune.example` ». Sans elle, *tout* certificat signé par notre émettrice ouvrirait le tunnel, y compris celui du courrier d'Inès. L'autorité dit **qui** se présente ; c'est à vous de dire **qui** peut entrer.

```console
root@pc-admin:~/atelier# ping -c 3 192.168.70.1
PING 192.168.70.1 (192.168.70.1) 56(84) bytes of data.
64 bytes from 192.168.70.1: icmp_seq=1 ttl=254 time=0.594 ms
64 bytes from 192.168.70.1: icmp_seq=2 ttl=254 time=0.088 ms
64 bytes from 192.168.70.1: icmp_seq=3 ttl=254 time=0.088 ms

--- 192.168.70.1 ping statistics ---
3 packets transmitted, 3 received, 0% packet loss, time 2000ms
rtt min/avg/max/mdev = 0.088/0.256/0.594/0.238 ms
```

```ios
R-COMBELUNE#show crypto ikev2 sa
 IPv4 Crypto IKEv2  SA

Tunnel-id Local                 Remote                fvrf/ivrf            Status
1         203.0.113.1/500       203.0.113.20/500      none/none            READY
      Encr: AES-CBC, keysize: 256, PRF: SHA256, Hash: SHA256, DH Grp:19, Auth sign: RSA, Auth verify: RSA
      Life/Active Time: 86400/2 sec

 IPv6 Crypto IKEv2  SA
R-COMBELUNE#show crypto ipsec sa | include encaps|decaps
    #pkts encaps: 3, #pkts encrypt: 3, #pkts digest: 3
    #pkts decaps: 3, #pkts decrypt: 3, #pkts verify: 3
```

`Auth sign: RSA, Auth verify: RSA` : chacun a prouvé qu'il a sa clé. Et les compteurs montrent que les paquets sont bien passés dans le tunnel, chiffrés.

Le routeur vérifie-t-il la liste, comme promis ?

```ios
R-COMBELUNE#show crypto pki crls
CRL Issuer Name:
    C=FR,O=Fruitiere de Combelune,CN=Combelune Emettrice E1
LastUpdate: 08:02:06 GMT Jan 5 2027
NextUpdate: 08:02:06 GMT Jan 12 2027
Retrieved from CRL Distribution Point:
    http://pki.combelune.example/emettrice-e1.crl
```

Il l'a téléchargée tout seul, à l'adresse écrite dans le certificat. Bien.

### Le chalet est cambriolé

Fin de saison. Le routeur du chalet a disparu de son armoire. Vous connaissez la chanson :

```console
root@srv-ac:~/emettrice# openssl ca -config emettrice.cnf -revoke r-alpage.crt -crl_reason keyCompromise -passin file:private/phrase 2>&1 | tail -n 2
Revoking Certificate 15F230E4CB91F5C7C54221972ECC56326C63F7CF.
Database updated
root@srv-ac:~/emettrice# publier-crl
crlNumber=0x06
nextUpdate=Jan 12 17:02:10 2027 GMT
```

Cette fois, le routeur vérifie les révocations depuis le premier jour. On coupe la session en cours, et l'on essaie :

```ios
R-COMBELUNE#clear crypto ikev2 sa
```

```console
root@pc-admin:~/atelier# ping -c 3 192.168.70.1 | tail -n 2
3 packets transmitted, 3 received, 0% packet loss, time 2000ms
rtt min/avg/max/mdev = 0.088/0.256/0.594/0.238 ms
```

::: question
Encore ! Mais qu'est-ce qui ne va pas, maintenant ?
:::

Relisez la liste affichée plus haut : `NextUpdate`, dans sept jours. Le routeur a une liste valable en mémoire, il ne va pas en chercher une autre. Il a raison : c'est exactement ce que nous lui avons écrit. **La date de péremption de votre CRL est aussi le délai pendant lequel vos clients ont le droit de ne rien savoir.**

On peut lui demander de se dépêcher :

```ios
R-COMBELUNE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-COMBELUNE(config)#crypto pki crl request COMBELUNE
R-COMBELUNE(config)#end
*Jan  5 17:02:12.294: %SYS-5-CONFIG_I: Configured from console by console
R-COMBELUNE#clear crypto ikev2 sa
```

```console
root@pc-admin:~/atelier# ping -c 3 192.168.70.1 | tail -n 2
3 packets transmitted, 0 received, 100% packet loss, time 2000ms
```

```ios
R-COMBELUNE#show logging | include REVOKED
*Jan  5 17:02:12.295: %PKI-3-CERTIFICATE_REVOKED: Certificate chain validation has failed. The certificate (SN: 15f230e4cb91f5c7c54221972ecc56326c63f7cf) is revoked
*Jan  5 17:02:13.296: %PKI-3-CERTIFICATE_REVOKED: Certificate chain validation has failed. The certificate (SN: 15f230e4cb91f5c7c54221972ecc56326c63f7cf) is revoked
*Jan  5 17:02:14.296: %PKI-3-CERTIFICATE_REVOKED: Certificate chain validation has failed. The certificate (SN: 15f230e4cb91f5c7c54221972ecc56326c63f7cf) is revoked
```

Dehors, et le journal dit pourquoi.

Deux réglages découlent de cette histoire. D'abord, une liste plus courte pour ce qui compte : un ou deux jours au lieu de sept. Ensuite, une ligne dans la fiche « incident » : *penser aux caches*.

::: question
À vous de jouer. Le chalet reçoit un routeur neuf. Quelles étapes de ce chapitre faut-il refaire, et lesquelles non ?
:::

Toutes celles de `R-ALPAGE`, avec une **nouvelle** clé. Aucune au siège. C'est toute la différence avec un mot de passe partagé.

::: summary
- Un **trustpoint** réunit une autorité, une clé, un nom et une règle de révocation.
- `authenticate` pose la question qui fonde tout : comparez l'empreinte avant de répondre.
- `enroll` produit la demande, `import` range la réponse. SCEP et EST automatisent l'échange.
- « Signé par mon autorité » ne suffit pas pour entrer : une **certificate map** exige aussi le bon nom.
- Un client garde une CRL jusqu'à `NextUpdate`. C'est votre vrai délai de révocation.
:::
