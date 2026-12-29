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
sha1 Fingerprint=A5:A4:F1:CD:23:87:D9:33:E7:59:76:2B:83:88:C6:48:47:66:90:36
root@srv-ac:~/emettrice# cat emettrice.crt
-----BEGIN CERTIFICATE-----
MIICxTCCAkqgAwIBAgIRANPdux7VZKy0pUx/4vXcnScwCgYIKoZIzj0EAwMwTDEL
MAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHDAa
BgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjEwHhcNMjcwMTA1MDgwMDAzWhcNMzIw
MTA0MDgwMDAzWjBPMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEfMB0GA1UEAwwWQ29tYmVsdW5lIEVtZXR0cmljZSBFMTB2MBAG
ByqGSM49AgEGBSuBBAAiA2IABDuA6NkbXDsK1UwEDSAx90IzumiXZ0ohH3AmzQaf
spalzsDIkfVBfsXzWnulpMvQF+OtvthH4/sB0aKCilSewyV9IYLWaObz39PUTV1j
gNMliZbV2Ju9aVwyCgJICZ1nz6OB7DCB6TASBgNVHRMBAf8ECDAGAQH/AgEAMA4G
A1UdDwEB/wQEAwIBhjAdBgNVHQ4EFgQUz2qLKs3TwS1kNfwNx/duYpw0tNIwHwYD
VR0jBBgwFoAUvDNVdxZeOjPdsRERz9TlDHt7XbowRgYIKwYBBQUHAQEEOjA4MDYG
CCsGAQUFBzAChipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxlL3JhY2luZS1y
MS5jcnQwOwYDVR0fBDQwMjAwoC6gLIYqaHR0cDovL3BraS5jb21iZWx1bmUuZXhh
bXBsZS9yYWNpbmUtcjEuY3JsMAoGCCqGSM49BAMDA2kAMGYCMQCCbNk8dnr4bPjf
3HjQSe457kUkYLiSb5S2d/45Ixh8cOF9jU0RTaLR/C6kh4gvk80CMQCQrRsht1Fi
QFXusR8Lqczkm8qoBqf5/hYvr+fAK6wuDm8quS/8N6jfDgyaiQavpWQ=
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
MIICxTCCAkqgAwIBAgIRANPdux7VZKy0pUx/4vXcnScwCgYIKoZIzj0EAwMwTDEL
MAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHDAa
BgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjEwHhcNMjcwMTA1MDgwMDAzWhcNMzIw
MTA0MDgwMDAzWjBPMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEfMB0GA1UEAwwWQ29tYmVsdW5lIEVtZXR0cmljZSBFMTB2MBAG
ByqGSM49AgEGBSuBBAAiA2IABDuA6NkbXDsK1UwEDSAx90IzumiXZ0ohH3AmzQaf
spalzsDIkfVBfsXzWnulpMvQF+OtvthH4/sB0aKCilSewyV9IYLWaObz39PUTV1j
gNMliZbV2Ju9aVwyCgJICZ1nz6OB7DCB6TASBgNVHRMBAf8ECDAGAQH/AgEAMA4G
A1UdDwEB/wQEAwIBhjAdBgNVHQ4EFgQUz2qLKs3TwS1kNfwNx/duYpw0tNIwHwYD
VR0jBBgwFoAUvDNVdxZeOjPdsRERz9TlDHt7XbowRgYIKwYBBQUHAQEEOjA4MDYG
CCsGAQUFBzAChipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxlL3JhY2luZS1y
MS5jcnQwOwYDVR0fBDQwMjAwoC6gLIYqaHR0cDovL3BraS5jb21iZWx1bmUuZXhh
bXBsZS9yYWNpbmUtcjEuY3JsMAoGCCqGSM49BAMDA2kAMGYCMQCCbNk8dnr4bPjf
3HjQSe457kUkYLiSb5S2d/45Ixh8cOF9jU0RTaLR/C6kh4gvk80CMQCQrRsht1Fi
QFXusR8Lqczkm8qoBqf5/hYvr+fAK6wuDm8quS/8N6jfDgyaiQavpWQ=
-----END CERTIFICATE-----
quit
Certificate has the following attributes:
       Fingerprint MD5: C75EA8B8 7A1B7DBE 7568955B 80FB0306
      Fingerprint SHA1: A5A4F1CD 2387D933 E759762B 8388C648 47669036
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
DQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBALEgnrLDHmbSEKhammSpZ416tN68
uuc/ECfot0hnO92AXcgo28V3f0cXhNRPnG9aE4vZsmDSEFmk0zX/73O2AUhyYVeQ
wGZVxqsxgX0oWgEOe9Q6q1jIjEPx5hAFtVUNz9G2533jNvN2MJLz6KDqKfXdyMbl
9VrN1C5Gv2I37BpCWl8Up9nRBuoXLL7vYqKsl/2Hx+9wjw6VJ7oj43mEBwSR2VNJ
XTnFqTxnOPeVGLRfK5OAwSJh461vDF44rZ8fcFPXivyTWiEAQVZM810+QVyXzjBD
P7TKClsCC6dYvVQsvp3IIYsfDv4oUIeVy0gPR2C0FYQlVETiIE9XZff43dUCAwEA
AaA4MDYGCSqGSIb3DQEJDjEpMCcwJQYDVR0RBB4wHIIaci1hbHBhZ2UuY29tYmVs
dW5lLmV4YW1wbGUwDQYJKoZIhvcNAQELBQADggEBAEVkvbxh4kCMPhTZ/uudMGbF
uqt0Spg/iZ2+H7LtK+MP9ajwmRV3bGKX6FPTYKgy6A3Ohs7R9Ew0N28rhfuEPZNt
RX/Te/27i12LXnWGvJewEruyV3FfB2jho3B52y2DV1iA1F5S6sC2O6rNrT55fMI4
cQmeV4SNUVwhvrPbnMN1tznhBV0uUkZV1mPWHuE/0whOTZ2va4J5Y+c6bCkkxkz2
OFHVfa7S1+sAY5Zxh8CdhlJyL9xr3q7+J+lm0wHJMd+M28lWoxGKWTR8CUtdAECu
IW/At1hNuavWgTAls+5ygW1HVgZWxYxiyc/NvtCfn34SDM4lD4XFnLqW8zt0PMA=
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
DQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBALEgnrLDHmbSEKhammSpZ416tN68
uuc/ECfot0hnO92AXcgo28V3f0cXhNRPnG9aE4vZsmDSEFmk0zX/73O2AUhyYVeQ
wGZVxqsxgX0oWgEOe9Q6q1jIjEPx5hAFtVUNz9G2533jNvN2MJLz6KDqKfXdyMbl
9VrN1C5Gv2I37BpCWl8Up9nRBuoXLL7vYqKsl/2Hx+9wjw6VJ7oj43mEBwSR2VNJ
XTnFqTxnOPeVGLRfK5OAwSJh461vDF44rZ8fcFPXivyTWiEAQVZM810+QVyXzjBD
P7TKClsCC6dYvVQsvp3IIYsfDv4oUIeVy0gPR2C0FYQlVETiIE9XZff43dUCAwEA
AaA4MDYGCSqGSIb3DQEJDjEpMCcwJQYDVR0RBB4wHIIaci1hbHBhZ2UuY29tYmVs
dW5lLmV4YW1wbGUwDQYJKoZIhvcNAQELBQADggEBAEVkvbxh4kCMPhTZ/uudMGbF
uqt0Spg/iZ2+H7LtK+MP9ajwmRV3bGKX6FPTYKgy6A3Ohs7R9Ew0N28rhfuEPZNt
RX/Te/27i12LXnWGvJewEruyV3FfB2jho3B52y2DV1iA1F5S6sC2O6rNrT55fMI4
cQmeV4SNUVwhvrPbnMN1tznhBV0uUkZV1mPWHuE/0whOTZ2va4J5Y+c6bCkkxkz2
OFHVfa7S1+sAY5Zxh8CdhlJyL9xr3q7+J+lm0wHJMd+M28lWoxGKWTR8CUtdAECu
IW/At1hNuavWgTAls+5ygW1HVgZWxYxiyc/NvtCfn34SDM4lD4XFnLqW8zt0PMA=
-----END CERTIFICATE REQUEST-----
FIN
root@srv-ac:~/emettrice# openssl ca -config emettrice.cnf -batch -notext -passin file:private/phrase -extensions v3_routeur -days 365 -in r-alpage.csr -out r-alpage.crt 2>&1 | grep -E "commonName|updated"
commonName            :ASN.1 12:'r-alpage.combelune.example'
Database updated
root@srv-ac:~/emettrice# cat r-alpage.crt
-----BEGIN CERTIFICATE-----
MIIDdzCCAv2gAwIBAgIURbABnZPV9VqRvu9TB2hakNe0MVQwCgYIKoZIzj0EAwIw
TzELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
HzAdBgNVBAMMFkNvbWJlbHVuZSBFbWV0dHJpY2UgRTEwHhcNMjcwMTA1MTcwMjA3
WhcNMjgwMTA1MTcwMjA3WjBTMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRp
ZXJlIGRlIENvbWJlbHVuZTEjMCEGA1UEAwwaci1hbHBhZ2UuY29tYmVsdW5lLmV4
YW1wbGUwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQCxIJ6ywx5m0hCo
WppkqWeNerTevLrnPxAn6LdIZzvdgF3IKNvFd39HF4TUT5xvWhOL2bJg0hBZpNM1
/+9ztgFIcmFXkMBmVcarMYF9KFoBDnvUOqtYyIxD8eYQBbVVDc/Rtud94zbzdjCS
8+ig6in13cjG5fVazdQuRr9iN+waQlpfFKfZ0QbqFyy+72KirJf9h8fvcI8OlSe6
I+N5hAcEkdlTSV05xak8Zzj3lRi0XyuTgMEiYeOtbwxeOK2fH3BT14r8k1ohAEFW
TPNdPkFcl84wQz+0ygpbAgunWL1ULL6dyCGLHw7+KFCHlctID0dgtBWEJVRE4iBP
V2X3+N3VAgMBAAGjgecwgeQwDAYDVR0TAQH/BAIwADAOBgNVHQ8BAf8EBAMCB4Aw
HQYDVR0lBBYwFAYIKwYBBQUHAwEGCCsGAQUFBwMCMB0GA1UdDgQWBBRBOYtYxeUL
Mh59iJ+32YOJx6USODAfBgNVHSMEGDAWgBTPaosqzdPBLWQ1/A3H925inDS00jA+
BgNVHR8ENzA1MDOgMaAvhi1odHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxlL2Vt
ZXR0cmljZS1lMS5jcmwwJQYDVR0RBB4wHIIaci1hbHBhZ2UuY29tYmVsdW5lLmV4
YW1wbGUwCgYIKoZIzj0EAwIDaAAwZQIxAO7xebprvaY5bJ9YGY0Jfg07jjZ5uwxW
geoOwY9ScZR0qhEWsM3akA7CacNfWeAM7AIwCfsmn/yCIh7OqDFZxxbhJb/hwlDx
l9vi7HVTzHVTXubm+q3z7MkyTsWejNssY6Yp
-----END CERTIFICATE-----
```

```ios
R-ALPAGE(config)#crypto pki import COMBELUNE certificate
Enter the base 64 encoded certificate.
End with a blank line or the word "quit" on a line by itself
-----BEGIN CERTIFICATE-----
MIIDdzCCAv2gAwIBAgIURbABnZPV9VqRvu9TB2hakNe0MVQwCgYIKoZIzj0EAwIw
TzELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
HzAdBgNVBAMMFkNvbWJlbHVuZSBFbWV0dHJpY2UgRTEwHhcNMjcwMTA1MTcwMjA3
WhcNMjgwMTA1MTcwMjA3WjBTMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRp
ZXJlIGRlIENvbWJlbHVuZTEjMCEGA1UEAwwaci1hbHBhZ2UuY29tYmVsdW5lLmV4
YW1wbGUwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQCxIJ6ywx5m0hCo
WppkqWeNerTevLrnPxAn6LdIZzvdgF3IKNvFd39HF4TUT5xvWhOL2bJg0hBZpNM1
/+9ztgFIcmFXkMBmVcarMYF9KFoBDnvUOqtYyIxD8eYQBbVVDc/Rtud94zbzdjCS
8+ig6in13cjG5fVazdQuRr9iN+waQlpfFKfZ0QbqFyy+72KirJf9h8fvcI8OlSe6
I+N5hAcEkdlTSV05xak8Zzj3lRi0XyuTgMEiYeOtbwxeOK2fH3BT14r8k1ohAEFW
TPNdPkFcl84wQz+0ygpbAgunWL1ULL6dyCGLHw7+KFCHlctID0dgtBWEJVRE4iBP
V2X3+N3VAgMBAAGjgecwgeQwDAYDVR0TAQH/BAIwADAOBgNVHQ8BAf8EBAMCB4Aw
HQYDVR0lBBYwFAYIKwYBBQUHAwEGCCsGAQUFBwMCMB0GA1UdDgQWBBRBOYtYxeUL
Mh59iJ+32YOJx6USODAfBgNVHSMEGDAWgBTPaosqzdPBLWQ1/A3H925inDS00jA+
BgNVHR8ENzA1MDOgMaAvhi1odHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxlL2Vt
ZXR0cmljZS1lMS5jcmwwJQYDVR0RBB4wHIIaci1hbHBhZ2UuY29tYmVsdW5lLmV4
YW1wbGUwCgYIKoZIzj0EAwIDaAAwZQIxAO7xebprvaY5bJ9YGY0Jfg07jjZ5uwxW
geoOwY9ScZR0qhEWsM3akA7CacNfWeAM7AIwCfsmn/yCIh7OqDFZxxbhJb/hwlDx
l9vi7HVTzHVTXubm+q3z7MkyTsWejNssY6Yp
-----END CERTIFICATE-----
quit
% Router Certificate successfully imported
```

```ios
R-ALPAGE(config)#end
*Jan  5 17:02:07.742: %SYS-5-CONFIG_I: Configured from console by console
R-ALPAGE#show crypto pki certificates COMBELUNE verbose
Certificate
  Status: Available
  Version: 3
  Certificate Serial Number: 45b0019d93d5f55a91beef5307685a90d7b43154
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
    start date: 17:02:07 GMT Jan 5 2027
    end date: 17:02:07 GMT Jan 5 2028
  Subject Key Info:
    Public Key Algorithm: rsaEncryption
  Signature Algorithm: ecdsa-with-SHA256
  Fingerprint MD5: E051D16D C1E6FC05 2CF9F833 59CB8BFD
  Fingerprint SHA1: 8E9E9705 C3F5A89D 37862E0C 666C10D3 BA9A53EC
  X509v3 extensions:
    X509v3 Key Usage:
      digitalSignature
    X509v3 Subject Key ID: 41:39:8B:58:C5:E5:0B:32:1E:7D:88:9F:B7:D9:83:89:C7:A5:12:38
  Associated Trustpoints: COMBELUNE
CA Certificate
  Status: Available
  Version: 3
  Certificate Serial Number: d3ddbb1ed564acb4a54c7fe2f5dc9d27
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
  Fingerprint MD5: C75EA8B8 7A1B7DBE 7568955B 80FB0306
  Fingerprint SHA1: A5A4F1CD 2387D933 E759762B 8388C648 47669036
  X509v3 extensions:
    X509v3 Key Usage:
      digitalSignature
      keyCertSign
      cRLSign
    X509v3 Subject Key ID: CF:6A:8B:2A:CD:D3:C1:2D:64:35:FC:0D:C7:F7:6E:62:9C:34:B4:D2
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
MIICxTCCAkqgAwIBAgIRANPdux7VZKy0pUx/4vXcnScwCgYIKoZIzj0EAwMwTDEL
MAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHDAa
BgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjEwHhcNMjcwMTA1MDgwMDAzWhcNMzIw
MTA0MDgwMDAzWjBPMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEfMB0GA1UEAwwWQ29tYmVsdW5lIEVtZXR0cmljZSBFMTB2MBAG
ByqGSM49AgEGBSuBBAAiA2IABDuA6NkbXDsK1UwEDSAx90IzumiXZ0ohH3AmzQaf
spalzsDIkfVBfsXzWnulpMvQF+OtvthH4/sB0aKCilSewyV9IYLWaObz39PUTV1j
gNMliZbV2Ju9aVwyCgJICZ1nz6OB7DCB6TASBgNVHRMBAf8ECDAGAQH/AgEAMA4G
A1UdDwEB/wQEAwIBhjAdBgNVHQ4EFgQUz2qLKs3TwS1kNfwNx/duYpw0tNIwHwYD
VR0jBBgwFoAUvDNVdxZeOjPdsRERz9TlDHt7XbowRgYIKwYBBQUHAQEEOjA4MDYG
CCsGAQUFBzAChipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxlL3JhY2luZS1y
MS5jcnQwOwYDVR0fBDQwMjAwoC6gLIYqaHR0cDovL3BraS5jb21iZWx1bmUuZXhh
bXBsZS9yYWNpbmUtcjEuY3JsMAoGCCqGSM49BAMDA2kAMGYCMQCCbNk8dnr4bPjf
3HjQSe457kUkYLiSb5S2d/45Ixh8cOF9jU0RTaLR/C6kh4gvk80CMQCQrRsht1Fi
QFXusR8Lqczkm8qoBqf5/hYvr+fAK6wuDm8quS/8N6jfDgyaiQavpWQ=
-----END CERTIFICATE-----
quit
Certificate has the following attributes:
       Fingerprint MD5: C75EA8B8 7A1B7DBE 7568955B 80FB0306
      Fingerprint SHA1: A5A4F1CD 2387D933 E759762B 8388C648 47669036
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
bGUwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQCsnkSseru4HaULd8Hx
7d/HbXzHs+oVQor5MOl9Zynk/y+3Nk0luNZEdndApWG96dGFcp7JGI9BCmcy5p5J
daPxxjDYlsFBVl4DRsqm7QnkF3yI2g54Pt+lae4jNYGshX1NRurWFfm8cySq27r6
SgV3skX0Dn7RqEcwPezz/CZjEsWRm3/Xnf7TfRlppmNG+LyvsLoElfvPHQlShtHl
fKnWsLy+BGwr7oN7sqPU+HivOznzT0sWhl6Koz4Oxn/Ujrs7lnmdxwUp5trb7KwE
1kLWPbrTs7gPa1AyhKFz5QVZWhXwKeO4exRW2iYe4GHjIy6b4fTw1QhAP2/AFl3c
TZU/AgMBAAGgOzA5BgkqhkiG9w0BCQ4xLDAqMCgGA1UdEQQhMB+CHXItY29tYmVs
dW5lLmNvbWJlbHVuZS5leGFtcGxlMA0GCSqGSIb3DQEBCwUAA4IBAQAcFvd0flMu
iElD0xKN/EYj7/Cba4AAO4fmKIjAdbm9kkbDo8day1xnj9p8CsghmLcu3tfqEH+l
X8WlRi35Ke0fL0iAJ8gqpLRP2+EvdF2zqD9VPR7kA4uTN8EWLKnq2vllpkYz8MDk
857ZTd3oOYBNO0YD24555Y/kdymDsQpRrcY9Xm+hoscV51z+4NeZ+ZZUt6F6++dW
+lORkaEtvFPhNVXB5NsIjLSDB3ji/HMGalz6qkew1UZarCD4HRJNbeLQuX5tPgf8
+JEQb8LcbqFjf/R9ciU3S8S6q57h8PpEDsR0UNnWnQ+UrDirYrS2v/WCisfIb8oQ
WBNVIeDRQs2A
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
bGUwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQCsnkSseru4HaULd8Hx
7d/HbXzHs+oVQor5MOl9Zynk/y+3Nk0luNZEdndApWG96dGFcp7JGI9BCmcy5p5J
daPxxjDYlsFBVl4DRsqm7QnkF3yI2g54Pt+lae4jNYGshX1NRurWFfm8cySq27r6
SgV3skX0Dn7RqEcwPezz/CZjEsWRm3/Xnf7TfRlppmNG+LyvsLoElfvPHQlShtHl
fKnWsLy+BGwr7oN7sqPU+HivOznzT0sWhl6Koz4Oxn/Ujrs7lnmdxwUp5trb7KwE
1kLWPbrTs7gPa1AyhKFz5QVZWhXwKeO4exRW2iYe4GHjIy6b4fTw1QhAP2/AFl3c
TZU/AgMBAAGgOzA5BgkqhkiG9w0BCQ4xLDAqMCgGA1UdEQQhMB+CHXItY29tYmVs
dW5lLmNvbWJlbHVuZS5leGFtcGxlMA0GCSqGSIb3DQEBCwUAA4IBAQAcFvd0flMu
iElD0xKN/EYj7/Cba4AAO4fmKIjAdbm9kkbDo8day1xnj9p8CsghmLcu3tfqEH+l
X8WlRi35Ke0fL0iAJ8gqpLRP2+EvdF2zqD9VPR7kA4uTN8EWLKnq2vllpkYz8MDk
857ZTd3oOYBNO0YD24555Y/kdymDsQpRrcY9Xm+hoscV51z+4NeZ+ZZUt6F6++dW
+lORkaEtvFPhNVXB5NsIjLSDB3ji/HMGalz6qkew1UZarCD4HRJNbeLQuX5tPgf8
+JEQb8LcbqFjf/R9ciU3S8S6q57h8PpEDsR0UNnWnQ+UrDirYrS2v/WCisfIb8oQ
WBNVIeDRQs2A
-----END CERTIFICATE REQUEST-----
FIN
root@srv-ac:~/emettrice# openssl ca -config emettrice.cnf -batch -notext -passin file:private/phrase -extensions v3_routeur -days 365 -in r-combelune.csr -out r-combelune.crt 2>&1 | grep -E "commonName|updated"
commonName            :ASN.1 12:'r-combelune.combelune.example'
Database updated
root@srv-ac:~/emettrice# cat r-combelune.crt
-----BEGIN CERTIFICATE-----
MIIDfTCCAwOgAwIBAgIUdNGsx7dGbixvZZeOx3g2RbvgJtIwCgYIKoZIzj0EAwIw
TzELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
HzAdBgNVBAMMFkNvbWJlbHVuZSBFbWV0dHJpY2UgRTEwHhcNMjcwMTA1MTcwMjA3
WhcNMjgwMTA1MTcwMjA3WjBWMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRp
ZXJlIGRlIENvbWJlbHVuZTEmMCQGA1UEAwwdci1jb21iZWx1bmUuY29tYmVsdW5l
LmV4YW1wbGUwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQCsnkSseru4
HaULd8Hx7d/HbXzHs+oVQor5MOl9Zynk/y+3Nk0luNZEdndApWG96dGFcp7JGI9B
Cmcy5p5JdaPxxjDYlsFBVl4DRsqm7QnkF3yI2g54Pt+lae4jNYGshX1NRurWFfm8
cySq27r6SgV3skX0Dn7RqEcwPezz/CZjEsWRm3/Xnf7TfRlppmNG+LyvsLoElfvP
HQlShtHlfKnWsLy+BGwr7oN7sqPU+HivOznzT0sWhl6Koz4Oxn/Ujrs7lnmdxwUp
5trb7KwE1kLWPbrTs7gPa1AyhKFz5QVZWhXwKeO4exRW2iYe4GHjIy6b4fTw1QhA
P2/AFl3cTZU/AgMBAAGjgeowgecwDAYDVR0TAQH/BAIwADAOBgNVHQ8BAf8EBAMC
B4AwHQYDVR0lBBYwFAYIKwYBBQUHAwEGCCsGAQUFBwMCMB0GA1UdDgQWBBRO6jNA
KRvogNmLjXy56+Y/fHTQ5TAfBgNVHSMEGDAWgBTPaosqzdPBLWQ1/A3H925inDS0
0jA+BgNVHR8ENzA1MDOgMaAvhi1odHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxl
L2VtZXR0cmljZS1lMS5jcmwwKAYDVR0RBCEwH4Idci1jb21iZWx1bmUuY29tYmVs
dW5lLmV4YW1wbGUwCgYIKoZIzj0EAwIDaAAwZQIxALGJ6ydcoRR5JcncqIheltjP
+souxv3pl+3j6fqKK1EGtgBa16f7SZc1JEfi9qJpIwIwUGMg0VfJ7iObaXed0uDi
3wvvKU/3wXW5op547wLriQT9k5v65jnSkK2Z6pAX71Dt
-----END CERTIFICATE-----
```

```ios
R-COMBELUNE(config)#crypto pki import COMBELUNE certificate
Enter the base 64 encoded certificate.
End with a blank line or the word "quit" on a line by itself
-----BEGIN CERTIFICATE-----
MIIDfTCCAwOgAwIBAgIUdNGsx7dGbixvZZeOx3g2RbvgJtIwCgYIKoZIzj0EAwIw
TzELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
HzAdBgNVBAMMFkNvbWJlbHVuZSBFbWV0dHJpY2UgRTEwHhcNMjcwMTA1MTcwMjA3
WhcNMjgwMTA1MTcwMjA3WjBWMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRp
ZXJlIGRlIENvbWJlbHVuZTEmMCQGA1UEAwwdci1jb21iZWx1bmUuY29tYmVsdW5l
LmV4YW1wbGUwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQCsnkSseru4
HaULd8Hx7d/HbXzHs+oVQor5MOl9Zynk/y+3Nk0luNZEdndApWG96dGFcp7JGI9B
Cmcy5p5JdaPxxjDYlsFBVl4DRsqm7QnkF3yI2g54Pt+lae4jNYGshX1NRurWFfm8
cySq27r6SgV3skX0Dn7RqEcwPezz/CZjEsWRm3/Xnf7TfRlppmNG+LyvsLoElfvP
HQlShtHlfKnWsLy+BGwr7oN7sqPU+HivOznzT0sWhl6Koz4Oxn/Ujrs7lnmdxwUp
5trb7KwE1kLWPbrTs7gPa1AyhKFz5QVZWhXwKeO4exRW2iYe4GHjIy6b4fTw1QhA
P2/AFl3cTZU/AgMBAAGjgeowgecwDAYDVR0TAQH/BAIwADAOBgNVHQ8BAf8EBAMC
B4AwHQYDVR0lBBYwFAYIKwYBBQUHAwEGCCsGAQUFBwMCMB0GA1UdDgQWBBRO6jNA
KRvogNmLjXy56+Y/fHTQ5TAfBgNVHSMEGDAWgBTPaosqzdPBLWQ1/A3H925inDS0
0jA+BgNVHR8ENzA1MDOgMaAvhi1odHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxl
L2VtZXR0cmljZS1lMS5jcmwwKAYDVR0RBCEwH4Idci1jb21iZWx1bmUuY29tYmVs
dW5lLmV4YW1wbGUwCgYIKoZIzj0EAwIDaAAwZQIxALGJ6ydcoRR5JcncqIheltjP
+souxv3pl+3j6fqKK1EGtgBa16f7SZc1JEfi9qJpIwIwUGMg0VfJ7iObaXed0uDi
3wvvKU/3wXW5op547wLriQT9k5v65jnSkK2Z6pAX71Dt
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
*Jan  5 17:02:07.742: %SYS-5-CONFIG_I: Configured from console by console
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
*Jan  5 17:02:07.742: %SYS-5-CONFIG_I: Configured from console by console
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
Revoking Certificate 45B0019D93D5F55A91BEEF5307685A90D7B43154.
Database updated
root@srv-ac:~/emettrice# publier-crl
crlNumber=0x06
nextUpdate=Jan 12 17:02:09 2027 GMT
```

Cette fois, le serveur vérifie les révocations depuis le premier jour. On coupe la session en cours, et l'on essaie :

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
*Jan  5 17:02:11.744: %SYS-5-CONFIG_I: Configured from console by console
R-COMBELUNE#clear crypto ikev2 sa
```

```console
root@pc-admin:~/atelier# ping -c 3 192.168.70.1 | tail -n 2
3 packets transmitted, 0 received, 100% packet loss, time 2000ms
```

```ios
R-COMBELUNE#show logging | include REVOKED
*Jan  5 17:02:11.745: %PKI-3-CERTIFICATE_REVOKED: Certificate chain validation has failed. The certificate (SN: 45b0019d93d5f55a91beef5307685a90d7b43154) is revoked
*Jan  5 17:02:12.746: %PKI-3-CERTIFICATE_REVOKED: Certificate chain validation has failed. The certificate (SN: 45b0019d93d5f55a91beef5307685a90d7b43154) is revoked
*Jan  5 17:02:13.746: %PKI-3-CERTIFICATE_REVOKED: Certificate chain validation has failed. The certificate (SN: 45b0019d93d5f55a91beef5307685a90d7b43154) is revoked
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
