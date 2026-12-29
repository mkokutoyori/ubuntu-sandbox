## Changer de racine sans rien casser

Notre racine vit vingt ans. Cela paraît loin. Et puis un jour, il faut la remplacer : la date approche, l'algorithme a vieilli, ou la cave a brûlé.

La difficulté n'est pas de fabriquer une nouvelle racine : dix minutes, vous savez faire. La difficulté, ce sont **les autres**. Le jour J, la moitié des machines auront R2 dans leur magasin, l'autre moitié non, et trois tablettes dans une armoire ne l'auront jamais.

### La nouvelle

Retour à la cave. Même cérémonie qu'au chapitre 12, en plus rapide, et une phrase secrète neuve :

```console
root@ac-racine:~/racine# mkdir -p /root/racine2/private /root/racine2/emis && cd /root/racine2
root@ac-racine:~/racine2# touch index.txt
root@ac-racine:~/racine2# openssl rand -hex 16 > serial
root@ac-racine:~/racine2# echo 01 > crlnumber
root@ac-racine:~/racine2# sed -e 's|/root/racine|/root/racine2|' -e 's|racine-r1|racine-r2|' -e 's|Racine R1|Racine R2|' ../racine/racine.cnf > racine.cnf
root@ac-racine:~/racine2# openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-384 -aes-256-cbc -out private/racine.key
Enter PEM pass phrase:
Verifying - Enter PEM pass phrase:
```

```console
root@ac-racine:~/racine2# openssl req -x509 -new -config racine.cnf -extensions v3_racine -key private/racine.key -sha384 -days 7300 -out racine.crt
Enter pass phrase for private/racine.key:
```

### Le tour de magie

Pour que les vieilles machines croient une nouvelle racine, il faut quelqu'un qu'elles croient déjà. Qui ? L'ancienne. Faisons signer R2 **par R1**. Il nous faut une demande :

```console
root@ac-racine:~/racine2# openssl req -new -config racine.cnf -key private/racine.key -sha384 -out racine.csr
Enter pass phrase for private/racine.key:
root@ac-racine:~/racine2# openssl req -in racine.csr -noout -verify -subject
subject=C = FR, O = Fruitiere de Combelune, CN = Combelune Racine R2
Certificate request self-signature verify OK
```

```console
root@ac-racine:~/racine2# cd /root/racine
root@ac-racine:~/racine# cat >> racine.cnf <<'FIN'

[ v3_croise ]
basicConstraints       = critical, CA:TRUE
keyUsage               = critical, keyCertSign, cRLSign
subjectKeyIdentifier   = hash
authorityKeyIdentifier = keyid:always
crlDistributionPoints  = URI:http://pki.combelune.example/racine-r1.crl
FIN
root@ac-racine:~/racine# openssl ca -config racine.cnf -extensions v3_croise -days 1825 -in ../racine2/racine.csr -out ../racine2/r2-par-r1.crt -notext -batch
Using configuration from racine.cnf
Enter pass phrase for /root/racine/private/racine.key:
Check that the request matches the signature
Signature ok
The Subject's Distinguished Name is as follows
countryName           :PRINTABLE:'FR'
organizationName      :ASN.1 12:'Fruitiere de Combelune'
commonName            :ASN.1 12:'Combelune Racine R2'
Certificate is to be certified until Jan  4 08:02:06 2032 GMT (1825 days)

Write out database with 1 new entries
Database updated
```

C'est un **certificat croisé**. Relisons-le lentement, car c'est l'idée la plus subtile du cours : R2 a maintenant **deux certificats**. Le même nom, **la même clé**, mais deux signataires. L'un dit « c'est moi qui le dis », l'autre « c'est R1 qui le dit ».

Et l'émettrice E1 ? Faisons la même chose dans l'autre sens : R2 signe la demande de E1, que nous avions gardée depuis le chapitre 13.

```console
root@ac-racine:~/racine# cd /root/racine2
root@ac-racine:~/racine2# openssl ca -config racine.cnf -extensions v3_emettrice -days 1825 -in ../racine/emettrice.csr -out e1-par-r2.crt -notext -batch
Using configuration from racine.cnf
Enter pass phrase for /root/racine2/private/racine.key:
Check that the request matches the signature
Signature ok
The Subject's Distinguished Name is as follows
countryName           :PRINTABLE:'FR'
organizationName      :ASN.1 12:'Fruitiere de Combelune'
commonName            :ASN.1 12:'Combelune Emettrice E1'
Certificate is to be certified until Jan  4 08:02:06 2032 GMT (1825 days)

Write out database with 1 new entries
Database updated
```

Quatre certificats, posés côte à côte :

```console
root@ac-racine:~/racine2# for c in racine.crt r2-par-r1.crt ../racine/emettrice.crt e1-par-r2.crt; do
  echo "== $c"
  openssl x509 -in $c -noout -subject -issuer -ext subjectKeyIdentifier
done
== racine.crt
subject=C = FR, O = Fruitiere de Combelune, CN = Combelune Racine R2
issuer=C = FR, O = Fruitiere de Combelune, CN = Combelune Racine R2
X509v3 Subject Key Identifier:
    2A:04:0C:AE:70:87:AB:AD:D4:E6:E0:1E:38:BE:60:CC:DB:89:2E:13
== r2-par-r1.crt
subject=C = FR, O = Fruitiere de Combelune, CN = Combelune Racine R2
issuer=C = FR, O = Fruitiere de Combelune, CN = Combelune Racine R1
X509v3 Subject Key Identifier:
    2A:04:0C:AE:70:87:AB:AD:D4:E6:E0:1E:38:BE:60:CC:DB:89:2E:13
== ../racine/emettrice.crt
subject=C = FR, O = Fruitiere de Combelune, CN = Combelune Emettrice E1
issuer=C = FR, O = Fruitiere de Combelune, CN = Combelune Racine R1
X509v3 Subject Key Identifier:
    31:02:C7:B9:97:95:3F:0A:76:EB:4C:8A:89:9E:DB:DA:9B:B4:DB:92
== e1-par-r2.crt
subject=C = FR, O = Fruitiere de Combelune, CN = Combelune Emettrice E1
issuer=C = FR, O = Fruitiere de Combelune, CN = Combelune Racine R2
X509v3 Subject Key Identifier:
    31:02:C7:B9:97:95:3F:0A:76:EB:4C:8A:89:9E:DB:DA:9B:B4:DB:92
```

Comparez les empreintes de clés. Quatre certificats, mais **deux clés** seulement, celle de R2 et celle de E1, vues deux fois chacune.

::: remember
Une chaîne ne relie pas des certificats, elle relie des **clés**. La boutique est signée par la **clé** de E1. Tout certificat valable portant ce nom et cette clé peut servir de maillon suivant.
:::

### Trois chemins pour un seul fromage

<figure><img src="figures/croise.svg" alt="La boutique est signée par la clé de l'émettrice E1. Un certificat de E1 est signé par R1, un autre par R2. R2 est elle-même certifiée par R1."/><figcaption>Le certificat de la boutique n'a pas changé d'un octet. Seuls les chemins au-dessus de lui se sont multipliés.</figcaption></figure>

On remonte les fichiers au guichet :

```console
root@ac-racine:~/racine2# cat racine.crt r2-par-r1.crt e1-par-r2.crt
-----BEGIN CERTIFICATE-----
MIICGjCCAZ+gAwIBAgIUFK+38sJg+0k0L/fvr3qN9iZkLAkwCgYIKoZIzj0EAwMw
TDELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
HDAaBgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjIwHhcNMjcwMTA1MDgwMjA2WhcN
NDYxMjMxMDgwMjA2WjBMMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJl
IGRlIENvbWJlbHVuZTEcMBoGA1UEAwwTQ29tYmVsdW5lIFJhY2luZSBSMjB2MBAG
ByqGSM49AgEGBSuBBAAiA2IABJBAtb1SZlfATE7r3cYCNTp8tGEpBE6qI6FVR9QZ
e3kbk4Ca9p6TWmpU9dsWigame5XkKXrRGMn9Ovihik15bCvG3lUR88Zzukz0r2eD
pCm9cWPi5iZjtUXSxv1++PyynKNCMEAwDwYDVR0TAQH/BAUwAwEB/zAOBgNVHQ8B
Af8EBAMCAQYwHQYDVR0OBBYEFCoEDK5wh6ut1ObgHji+YMzbiS4TMAoGCCqGSM49
BAMDA2kAMGYCMQCWE4FvvDzBaVuEgiwIPX3ZCLWB4o7dn3Q9604iYg//gky9v4WL
4hbycstmTW8r6mYCMQCG+72MhhoVIcyRDWIgFBi+mU6VvYoTXKktyxWsXT6VLpXF
OVnsmCDxzQj3vuGsJ0U=
-----END CERTIFICATE-----
-----BEGIN CERTIFICATE-----
MIICdjCCAfygAwIBAgIRAJyKCBw5IBf5GWgJ86ZUvMowCgYIKoZIzj0EAwMwTDEL
MAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHDAa
BgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjEwHhcNMjcwMTA1MDgwMjA2WhcNMzIw
MTA0MDgwMjA2WjBMMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEcMBoGA1UEAwwTQ29tYmVsdW5lIFJhY2luZSBSMjB2MBAGByqG
SM49AgEGBSuBBAAiA2IABJBAtb1SZlfATE7r3cYCNTp8tGEpBE6qI6FVR9QZe3kb
k4Ca9p6TWmpU9dsWigame5XkKXrRGMn9Ovihik15bCvG3lUR88Zzukz0r2eDpCm9
cWPi5iZjtUXSxv1++PyynKOBoTCBnjAPBgNVHRMBAf8EBTADAQH/MA4GA1UdDwEB
/wQEAwIBBjAdBgNVHQ4EFgQUKgQMrnCHq63U5uAeOL5gzNuJLhMwHwYDVR0jBBgw
FoAUXKQ8Twmy7IUrUnSrBonywKwzIScwOwYDVR0fBDQwMjAwoC6gLIYqaHR0cDov
L3BraS5jb21iZWx1bmUuZXhhbXBsZS9yYWNpbmUtcjEuY3JsMAoGCCqGSM49BAMD
A2gAMGUCMBs6qBbD3DfHVG4NpWEr0/XoZX1RHGwqE/HLuN7OYHetpvpsUFkAkeVY
9EHFSMu4wgIxAOyrES6PnSb52BhE3+PNCG1e/8h/LnZftM/QtB6BAEwjczvCE4lt
HIbxwzjgZtC1kA==
-----END CERTIFICATE-----
-----BEGIN CERTIFICATE-----
MIICwzCCAkmgAwIBAgIQYiM+87Ylza+jipNOb90jsDAKBggqhkjOPQQDAzBMMQsw
CQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRlIENvbWJlbHVuZTEcMBoG
A1UEAwwTQ29tYmVsdW5lIFJhY2luZSBSMjAeFw0yNzAxMDUwODAyMDZaFw0zMjAx
MDQwODAyMDZaME8xCzAJBgNVBAYTAkZSMR8wHQYDVQQKDBZGcnVpdGllcmUgZGUg
Q29tYmVsdW5lMR8wHQYDVQQDDBZDb21iZWx1bmUgRW1ldHRyaWNlIEUxMHYwEAYH
KoZIzj0CAQYFK4EEACIDYgAEaWp46UY53A3VQfRbjGxCBfE8A5aN7oms0rteJly1
I9Mm+btbatMCL+QyxDzyfHNxK5SiDfiIMbEZHKlyTkLvm2FWqUU0TGodjrt/Iefm
2f7Uo9LAm9QnQYGYSRBXlLmLo4HsMIHpMBIGA1UdEwEB/wQIMAYBAf8CAQAwDgYD
VR0PAQH/BAQDAgGGMB0GA1UdDgQWBBQxAse5l5U/CnbrTIqJntvam7TbkjAfBgNV
HSMEGDAWgBQqBAyucIerrdTm4B44vmDM24kuEzBGBggrBgEFBQcBAQQ6MDgwNgYI
KwYBBQUHMAKGKmh0dHA6Ly9wa2kuY29tYmVsdW5lLmV4YW1wbGUvcmFjaW5lLXIy
LmNydDA7BgNVHR8ENDAyMDCgLqAshipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFt
cGxlL3JhY2luZS1yMi5jcmwwCgYIKoZIzj0EAwMDaAAwZQIxAOxcLc3avMGo6aal
ZI5KDQLWXuGffA0pbiYc8j0sk3s3df6c/Lq1JYFXoubseuUIkQIwf/ZJjRw4mn/B
1cYmlSPuch5MxNigveGxm/6viTjeeCo8aF9OA+jCgh1PwMotcWX9
-----END CERTIFICATE-----
```

```console
root@srv-ac:~/alpage# mkdir -p /root/releve && cd /root/releve
root@srv-ac:~/releve# cat > trois.pem <<'FIN'
-----BEGIN CERTIFICATE-----
MIICGjCCAZ+gAwIBAgIUFK+38sJg+0k0L/fvr3qN9iZkLAkwCgYIKoZIzj0EAwMw
TDELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
HDAaBgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjIwHhcNMjcwMTA1MDgwMjA2WhcN
NDYxMjMxMDgwMjA2WjBMMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJl
IGRlIENvbWJlbHVuZTEcMBoGA1UEAwwTQ29tYmVsdW5lIFJhY2luZSBSMjB2MBAG
ByqGSM49AgEGBSuBBAAiA2IABJBAtb1SZlfATE7r3cYCNTp8tGEpBE6qI6FVR9QZ
e3kbk4Ca9p6TWmpU9dsWigame5XkKXrRGMn9Ovihik15bCvG3lUR88Zzukz0r2eD
pCm9cWPi5iZjtUXSxv1++PyynKNCMEAwDwYDVR0TAQH/BAUwAwEB/zAOBgNVHQ8B
Af8EBAMCAQYwHQYDVR0OBBYEFCoEDK5wh6ut1ObgHji+YMzbiS4TMAoGCCqGSM49
BAMDA2kAMGYCMQCWE4FvvDzBaVuEgiwIPX3ZCLWB4o7dn3Q9604iYg//gky9v4WL
4hbycstmTW8r6mYCMQCG+72MhhoVIcyRDWIgFBi+mU6VvYoTXKktyxWsXT6VLpXF
OVnsmCDxzQj3vuGsJ0U=
-----END CERTIFICATE-----
-----BEGIN CERTIFICATE-----
MIICdjCCAfygAwIBAgIRAJyKCBw5IBf5GWgJ86ZUvMowCgYIKoZIzj0EAwMwTDEL
MAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHDAa
BgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjEwHhcNMjcwMTA1MDgwMjA2WhcNMzIw
MTA0MDgwMjA2WjBMMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEcMBoGA1UEAwwTQ29tYmVsdW5lIFJhY2luZSBSMjB2MBAGByqG
SM49AgEGBSuBBAAiA2IABJBAtb1SZlfATE7r3cYCNTp8tGEpBE6qI6FVR9QZe3kb
k4Ca9p6TWmpU9dsWigame5XkKXrRGMn9Ovihik15bCvG3lUR88Zzukz0r2eDpCm9
cWPi5iZjtUXSxv1++PyynKOBoTCBnjAPBgNVHRMBAf8EBTADAQH/MA4GA1UdDwEB
/wQEAwIBBjAdBgNVHQ4EFgQUKgQMrnCHq63U5uAeOL5gzNuJLhMwHwYDVR0jBBgw
FoAUXKQ8Twmy7IUrUnSrBonywKwzIScwOwYDVR0fBDQwMjAwoC6gLIYqaHR0cDov
L3BraS5jb21iZWx1bmUuZXhhbXBsZS9yYWNpbmUtcjEuY3JsMAoGCCqGSM49BAMD
A2gAMGUCMBs6qBbD3DfHVG4NpWEr0/XoZX1RHGwqE/HLuN7OYHetpvpsUFkAkeVY
9EHFSMu4wgIxAOyrES6PnSb52BhE3+PNCG1e/8h/LnZftM/QtB6BAEwjczvCE4lt
HIbxwzjgZtC1kA==
-----END CERTIFICATE-----
-----BEGIN CERTIFICATE-----
MIICwzCCAkmgAwIBAgIQYiM+87Ylza+jipNOb90jsDAKBggqhkjOPQQDAzBMMQsw
CQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRlIENvbWJlbHVuZTEcMBoG
A1UEAwwTQ29tYmVsdW5lIFJhY2luZSBSMjAeFw0yNzAxMDUwODAyMDZaFw0zMjAx
MDQwODAyMDZaME8xCzAJBgNVBAYTAkZSMR8wHQYDVQQKDBZGcnVpdGllcmUgZGUg
Q29tYmVsdW5lMR8wHQYDVQQDDBZDb21iZWx1bmUgRW1ldHRyaWNlIEUxMHYwEAYH
KoZIzj0CAQYFK4EEACIDYgAEaWp46UY53A3VQfRbjGxCBfE8A5aN7oms0rteJly1
I9Mm+btbatMCL+QyxDzyfHNxK5SiDfiIMbEZHKlyTkLvm2FWqUU0TGodjrt/Iefm
2f7Uo9LAm9QnQYGYSRBXlLmLo4HsMIHpMBIGA1UdEwEB/wQIMAYBAf8CAQAwDgYD
VR0PAQH/BAQDAgGGMB0GA1UdDgQWBBQxAse5l5U/CnbrTIqJntvam7TbkjAfBgNV
HSMEGDAWgBQqBAyucIerrdTm4B44vmDM24kuEzBGBggrBgEFBQcBAQQ6MDgwNgYI
KwYBBQUHMAKGKmh0dHA6Ly9wa2kuY29tYmVsdW5lLmV4YW1wbGUvcmFjaW5lLXIy
LmNydDA7BgNVHR8ENDAyMDCgLqAshipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFt
cGxlL3JhY2luZS1yMi5jcmwwCgYIKoZIzj0EAwMDaAAwZQIxAOxcLc3avMGo6aal
ZI5KDQLWXuGffA0pbiYc8j0sk3s3df6c/Lq1JYFXoubseuUIkQIwf/ZJjRw4mn/B
1cYmlSPuch5MxNigveGxm/6viTjeeCo8aF9OA+jCgh1PwMotcWX9
-----END CERTIFICATE-----
FIN
root@srv-ac:~/releve# awk '/BEGIN/ { n++ } NF { print > ("c" n ".crt") }' trois.pem
root@srv-ac:~/releve# mv c1.crt racine-r2.crt; mv c2.crt r2-par-r1.crt; mv c3.crt e1-par-r2.crt; rm trois.pem
root@srv-ac:~/releve# for c in *.crt; do echo "$c : $(openssl x509 -in $c -noout -subject)"; done
e1-par-r2.crt : subject=C = FR, O = Fruitiere de Combelune, CN = Combelune Emettrice E1
r2-par-r1.crt : subject=C = FR, O = Fruitiere de Combelune, CN = Combelune Racine R2
racine-r2.crt : subject=C = FR, O = Fruitiere de Combelune, CN = Combelune Racine R2
```

**Une machine neuve**, qui ne connaît que R2 :

```console
root@srv-ac:~/releve# openssl verify -no-CApath -CAfile racine-r2.crt -untrusted e1-par-r2.crt -show_chain ../emettrice/boutique.crt
../emettrice/boutique.crt: OK
Chain:
depth=0: C = FR, O = Fruitiere de Combelune, CN = boutique.combelune.example (untrusted)
depth=1: C = FR, O = Fruitiere de Combelune, CN = Combelune Emettrice E1 (untrusted)
depth=2: C = FR, O = Fruitiere de Combelune, CN = Combelune Racine R2
```

**Une vieille machine**, qui ne connaît que R1, avec la chaîne d'aujourd'hui :

```console
root@srv-ac:~/releve# openssl verify -no-CApath -CAfile ../emettrice/racine.crt -untrusted ../emettrice/emettrice.crt -show_chain ../emettrice/boutique.crt
../emettrice/boutique.crt: OK
Chain:
depth=0: C = FR, O = Fruitiere de Combelune, CN = boutique.combelune.example (untrusted)
depth=1: C = FR, O = Fruitiere de Combelune, CN = Combelune Emettrice E1 (untrusted)
depth=2: C = FR, O = Fruitiere de Combelune, CN = Combelune Racine R1
```

Et la même vieille machine, le jour où nos serveurs enverront la **nouvelle** chaîne, avec le certificat croisé en plus :

```console
root@srv-ac:~/releve# cat e1-par-r2.crt r2-par-r1.crt > detour.pem
root@srv-ac:~/releve# openssl verify -no-CApath -CAfile ../emettrice/racine.crt -untrusted detour.pem -show_chain ../emettrice/boutique.crt
../emettrice/boutique.crt: OK
Chain:
depth=0: C = FR, O = Fruitiere de Combelune, CN = boutique.combelune.example (untrusted)
depth=1: C = FR, O = Fruitiere de Combelune, CN = Combelune Emettrice E1 (untrusted)
depth=2: C = FR, O = Fruitiere de Combelune, CN = Combelune Racine R2 (untrusted)
depth=3: C = FR, O = Fruitiere de Combelune, CN = Combelune Racine R1
```

Quatre maillons, et l'on retombe sur R1. Un seul fichier envoyé par le serveur, `e1-par-r2` suivi de `r2-par-r1`, convient à tout le monde. Les machines neuves s'arrêtent en route, les anciennes vont jusqu'au bout.

### Le calendrier

Dans l'ordre, et sans se presser :

1. **Fabriquer** R2, et la faire signer par R1.
2. **Distribuer** R2 partout, à côté de R1. C'est l'étape qui dure : des mois. Personne ne remarque rien.
3. **Basculer** les serveurs vers la chaîne de R2, avec le certificat croisé en renfort.
4. **Retirer** R1 des magasins, quand plus rien ne s'en sert.

::: warning
Ne commencez jamais par la fin. Et regardez les dates : le certificat croisé vit cinq ans ici. Le jour où il expire, les machines restées à R1 tombent toutes ensemble.
:::

Ce n'est pas une menace en l'air. Le 30 septembre 2021, la racine *DST Root CA X3* arriva au bout de sa vie. Elle avait signé la racine de Let's Encrypt par croisement, pour les vieux appareils. La nouvelle racine était partout, le chemin moderne existait. Mais des logiciels anciens, dont les clients utilisant OpenSSL 1.0.2, suivaient le premier chemin venu jusqu'à la racine périmée, et s'arrêtaient là, sans essayer l'autre. Des sites parfaitement en règle leur devinrent inaccessibles.

La leçon : deux chemins ne valent mieux qu'un que si le client sait en essayer **plusieurs**.

### Publier

```console
root@srv-ac:~/releve# for c in racine-r2 r2-par-r1 e1-par-r2; do openssl x509 -in $c.crt -outform DER -out /var/www/pki/$c.crt; done
root@srv-ac:~/releve# chmod 644 /var/www/pki/*
root@srv-ac:~/releve# ls /var/www/pki
e1-par-r2.crt	  emettrice-e1.crt  racine-r1.crl  racine-r2.crt
emettrice-e1.crl  r2-par-r1.crt     racine-r1.crt
```

Dans la suite, nos serveurs gardent la chaîne de R1. R2 attend au coffre, déjà distribuable. C'est la bonne position : en cas de malheur, la moitié du chemin est faite.

::: summary
- Une chaîne relie des **clés** : une même clé peut avoir plusieurs certificats, donc plusieurs chemins.
- Un **certificat croisé** fait garantir la nouvelle racine par l'ancienne, le temps de la distribution.
- L'ordre : fabriquer, distribuer, basculer, retirer. Des mois, pas un week-end.
- Notez la date du certificat croisé. Tous les clients ne savent pas essayer un second chemin.
:::
