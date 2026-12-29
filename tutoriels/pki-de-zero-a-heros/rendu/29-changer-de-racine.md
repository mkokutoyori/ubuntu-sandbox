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
    7A:80:B4:AC:66:CF:A0:CE:C9:F1:7C:A0:AC:47:FF:F1:F1:24:3B:58
== r2-par-r1.crt
subject=C = FR, O = Fruitiere de Combelune, CN = Combelune Racine R2
issuer=C = FR, O = Fruitiere de Combelune, CN = Combelune Racine R1
X509v3 Subject Key Identifier:
    7A:80:B4:AC:66:CF:A0:CE:C9:F1:7C:A0:AC:47:FF:F1:F1:24:3B:58
== ../racine/emettrice.crt
subject=C = FR, O = Fruitiere de Combelune, CN = Combelune Emettrice E1
issuer=C = FR, O = Fruitiere de Combelune, CN = Combelune Racine R1
X509v3 Subject Key Identifier:
    CF:6A:8B:2A:CD:D3:C1:2D:64:35:FC:0D:C7:F7:6E:62:9C:34:B4:D2
== e1-par-r2.crt
subject=C = FR, O = Fruitiere de Combelune, CN = Combelune Emettrice E1
issuer=C = FR, O = Fruitiere de Combelune, CN = Combelune Racine R2
X509v3 Subject Key Identifier:
    CF:6A:8B:2A:CD:D3:C1:2D:64:35:FC:0D:C7:F7:6E:62:9C:34:B4:D2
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
MIICGjCCAZ+gAwIBAgIUWC/esjURN5IcgysFuPjfLhdYA6wwCgYIKoZIzj0EAwMw
TDELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
HDAaBgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjIwHhcNMjcwMTA1MDgwMjA2WhcN
NDYxMjMxMDgwMjA2WjBMMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJl
IGRlIENvbWJlbHVuZTEcMBoGA1UEAwwTQ29tYmVsdW5lIFJhY2luZSBSMjB2MBAG
ByqGSM49AgEGBSuBBAAiA2IABPyfaPhdfqf+5eF3khfug8/byOFrcXARzfO78fel
ZGAaKWXMQiydo1ITEGBisLcN1bc6kHXSN9OciEs7f/Xc0v5Nz/lSOuwWUrbLbX9j
cGCu9Fkyc8mBFGGwkzzLoJ1F56NCMEAwDwYDVR0TAQH/BAUwAwEB/zAOBgNVHQ8B
Af8EBAMCAQYwHQYDVR0OBBYEFHqAtKxmz6DOyfF8oKxH//HxJDtYMAoGCCqGSM49
BAMDA2kAMGYCMQD1AXyMhfCKEjDrIUlnIgd+WzIII5SGnp7kcdfO6IYDoqKgBCGD
CoHEqsgvZexgdogCMQDwxKUcp3YdyhkDdUUGvkZoERTaoUf7qJUBWnFolqQIaoOe
50i/yBQsrtVOqyR3sr8=
-----END CERTIFICATE-----
-----BEGIN CERTIFICATE-----
MIICdjCCAfygAwIBAgIRANPdux7VZKy0pUx/4vXcnSkwCgYIKoZIzj0EAwMwTDEL
MAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHDAa
BgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjEwHhcNMjcwMTA1MDgwMjA2WhcNMzIw
MTA0MDgwMjA2WjBMMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEcMBoGA1UEAwwTQ29tYmVsdW5lIFJhY2luZSBSMjB2MBAGByqG
SM49AgEGBSuBBAAiA2IABPyfaPhdfqf+5eF3khfug8/byOFrcXARzfO78felZGAa
KWXMQiydo1ITEGBisLcN1bc6kHXSN9OciEs7f/Xc0v5Nz/lSOuwWUrbLbX9jcGCu
9Fkyc8mBFGGwkzzLoJ1F56OBoTCBnjAPBgNVHRMBAf8EBTADAQH/MA4GA1UdDwEB
/wQEAwIBBjAdBgNVHQ4EFgQUeoC0rGbPoM7J8XygrEf/8fEkO1gwHwYDVR0jBBgw
FoAUvDNVdxZeOjPdsRERz9TlDHt7XbowOwYDVR0fBDQwMjAwoC6gLIYqaHR0cDov
L3BraS5jb21iZWx1bmUuZXhhbXBsZS9yYWNpbmUtcjEuY3JsMAoGCCqGSM49BAMD
A2gAMGUCMQDjZIQQT4H6X2k6/KmJIFlMYRV4pN0QUoRHVMc8zZbMrgvIoflgNnAG
jWkTv5MBmMkCMBTf/sFL4N8A52YYqSu0XAmjUPLYjWofKMOxAs6lADit2UzNnn80
AfvK+mjML9dRUQ==
-----END CERTIFICATE-----
-----BEGIN CERTIFICATE-----
MIICxTCCAkqgAwIBAgIRAMDCpi62MC/7dj90muzXfl4wCgYIKoZIzj0EAwMwTDEL
MAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHDAa
BgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjIwHhcNMjcwMTA1MDgwMjA2WhcNMzIw
MTA0MDgwMjA2WjBPMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEfMB0GA1UEAwwWQ29tYmVsdW5lIEVtZXR0cmljZSBFMTB2MBAG
ByqGSM49AgEGBSuBBAAiA2IABDuA6NkbXDsK1UwEDSAx90IzumiXZ0ohH3AmzQaf
spalzsDIkfVBfsXzWnulpMvQF+OtvthH4/sB0aKCilSewyV9IYLWaObz39PUTV1j
gNMliZbV2Ju9aVwyCgJICZ1nz6OB7DCB6TASBgNVHRMBAf8ECDAGAQH/AgEAMA4G
A1UdDwEB/wQEAwIBhjAdBgNVHQ4EFgQUz2qLKs3TwS1kNfwNx/duYpw0tNIwHwYD
VR0jBBgwFoAUeoC0rGbPoM7J8XygrEf/8fEkO1gwRgYIKwYBBQUHAQEEOjA4MDYG
CCsGAQUFBzAChipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxlL3JhY2luZS1y
Mi5jcnQwOwYDVR0fBDQwMjAwoC6gLIYqaHR0cDovL3BraS5jb21iZWx1bmUuZXhh
bXBsZS9yYWNpbmUtcjIuY3JsMAoGCCqGSM49BAMDA2kAMGYCMQDleY42vmx9Qvrw
DQ53GKOy1LUT9GcQyEfuxu8dux3KhdBlAC+wJiMtN/yqTZxCHeACMQCQB/TJgqxr
cae9EJAE9I25IjPpO7wihS+kRt9GcGBo9xyTE2bUDbgDFHPowoqKL44=
-----END CERTIFICATE-----
```

```console
root@srv-ac:~/alpage# mkdir -p /root/releve && cd /root/releve
root@srv-ac:~/releve# cat > trois.pem <<'FIN'
-----BEGIN CERTIFICATE-----
MIICGjCCAZ+gAwIBAgIUWC/esjURN5IcgysFuPjfLhdYA6wwCgYIKoZIzj0EAwMw
TDELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
HDAaBgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjIwHhcNMjcwMTA1MDgwMjA2WhcN
NDYxMjMxMDgwMjA2WjBMMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJl
IGRlIENvbWJlbHVuZTEcMBoGA1UEAwwTQ29tYmVsdW5lIFJhY2luZSBSMjB2MBAG
ByqGSM49AgEGBSuBBAAiA2IABPyfaPhdfqf+5eF3khfug8/byOFrcXARzfO78fel
ZGAaKWXMQiydo1ITEGBisLcN1bc6kHXSN9OciEs7f/Xc0v5Nz/lSOuwWUrbLbX9j
cGCu9Fkyc8mBFGGwkzzLoJ1F56NCMEAwDwYDVR0TAQH/BAUwAwEB/zAOBgNVHQ8B
Af8EBAMCAQYwHQYDVR0OBBYEFHqAtKxmz6DOyfF8oKxH//HxJDtYMAoGCCqGSM49
BAMDA2kAMGYCMQD1AXyMhfCKEjDrIUlnIgd+WzIII5SGnp7kcdfO6IYDoqKgBCGD
CoHEqsgvZexgdogCMQDwxKUcp3YdyhkDdUUGvkZoERTaoUf7qJUBWnFolqQIaoOe
50i/yBQsrtVOqyR3sr8=
-----END CERTIFICATE-----
-----BEGIN CERTIFICATE-----
MIICdjCCAfygAwIBAgIRANPdux7VZKy0pUx/4vXcnSkwCgYIKoZIzj0EAwMwTDEL
MAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHDAa
BgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjEwHhcNMjcwMTA1MDgwMjA2WhcNMzIw
MTA0MDgwMjA2WjBMMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEcMBoGA1UEAwwTQ29tYmVsdW5lIFJhY2luZSBSMjB2MBAGByqG
SM49AgEGBSuBBAAiA2IABPyfaPhdfqf+5eF3khfug8/byOFrcXARzfO78felZGAa
KWXMQiydo1ITEGBisLcN1bc6kHXSN9OciEs7f/Xc0v5Nz/lSOuwWUrbLbX9jcGCu
9Fkyc8mBFGGwkzzLoJ1F56OBoTCBnjAPBgNVHRMBAf8EBTADAQH/MA4GA1UdDwEB
/wQEAwIBBjAdBgNVHQ4EFgQUeoC0rGbPoM7J8XygrEf/8fEkO1gwHwYDVR0jBBgw
FoAUvDNVdxZeOjPdsRERz9TlDHt7XbowOwYDVR0fBDQwMjAwoC6gLIYqaHR0cDov
L3BraS5jb21iZWx1bmUuZXhhbXBsZS9yYWNpbmUtcjEuY3JsMAoGCCqGSM49BAMD
A2gAMGUCMQDjZIQQT4H6X2k6/KmJIFlMYRV4pN0QUoRHVMc8zZbMrgvIoflgNnAG
jWkTv5MBmMkCMBTf/sFL4N8A52YYqSu0XAmjUPLYjWofKMOxAs6lADit2UzNnn80
AfvK+mjML9dRUQ==
-----END CERTIFICATE-----
-----BEGIN CERTIFICATE-----
MIICxTCCAkqgAwIBAgIRAMDCpi62MC/7dj90muzXfl4wCgYIKoZIzj0EAwMwTDEL
MAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHDAa
BgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjIwHhcNMjcwMTA1MDgwMjA2WhcNMzIw
MTA0MDgwMjA2WjBPMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEfMB0GA1UEAwwWQ29tYmVsdW5lIEVtZXR0cmljZSBFMTB2MBAG
ByqGSM49AgEGBSuBBAAiA2IABDuA6NkbXDsK1UwEDSAx90IzumiXZ0ohH3AmzQaf
spalzsDIkfVBfsXzWnulpMvQF+OtvthH4/sB0aKCilSewyV9IYLWaObz39PUTV1j
gNMliZbV2Ju9aVwyCgJICZ1nz6OB7DCB6TASBgNVHRMBAf8ECDAGAQH/AgEAMA4G
A1UdDwEB/wQEAwIBhjAdBgNVHQ4EFgQUz2qLKs3TwS1kNfwNx/duYpw0tNIwHwYD
VR0jBBgwFoAUeoC0rGbPoM7J8XygrEf/8fEkO1gwRgYIKwYBBQUHAQEEOjA4MDYG
CCsGAQUFBzAChipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxlL3JhY2luZS1y
Mi5jcnQwOwYDVR0fBDQwMjAwoC6gLIYqaHR0cDovL3BraS5jb21iZWx1bmUuZXhh
bXBsZS9yYWNpbmUtcjIuY3JsMAoGCCqGSM49BAMDA2kAMGYCMQDleY42vmx9Qvrw
DQ53GKOy1LUT9GcQyEfuxu8dux3KhdBlAC+wJiMtN/yqTZxCHeACMQCQB/TJgqxr
cae9EJAE9I25IjPpO7wihS+kRt9GcGBo9xyTE2bUDbgDFHPowoqKL44=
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
