## L'autorité de Windows

Blanche a acheté un serveur Windows. Dans quelques mois, les postes du bureau seront rangés dans un **domaine**, et le prestataire a déjà glissé une phrase dans son devis : « installation d'une PKI Microsoft ». Il compte cocher une case, et créer une racine toute neuve.

Vous avez une racine. Une vraie, avec une cérémonie, un coffre et des témoins. Il n'en faut pas une deuxième.

Le rôle s'appelle **AD CS**, pour *Active Directory Certificate Services*. Bonne nouvelle : vous savez déjà tout ce qu'il fait. Seuls les noms changent.

| Chez nous, avec OpenSSL | Chez Microsoft |
|---|---|
| un profil dans `emettrice.cnf` | un **modèle** (*certificate template*) |
| `index.txt` | la base de l'autorité |
| `openssl req -new` | `certreq -new` |
| `openssl ca -in …` | `certreq -submit` |
| `/etc/ssl/certs` | le magasin `Cert:\LocalMachine\Root` |

### Deux caractères

Une autorité Microsoft s'installe sous l'une de ces deux formes :

- **autonome** (*standalone*) : elle n'a besoin de personne. Chaque demande attend qu'un humain l'approuve. C'est notre guichet ;
- **d'entreprise** (*enterprise*) : elle vit dans un domaine Active Directory. Elle connaît les machines et les personnes, et elle répond **toute seule**, selon les modèles.

La seconde est celle que l'on rencontre partout, parce qu'elle peut équiper mille postes sans une seule demande à la main. Il lui faut un domaine. Créons-le :

```powershell
PS C:\Users\Administrator> $restauration = ConvertTo-SecureString "Restaure-la-foret-1904" -AsPlainText -Force
PS C:\Users\Administrator> Install-WindowsFeature AD-Domain-Services -IncludeManagementTools | Out-Null
PS C:\Users\Administrator> Install-ADDSForest -DomainName ad.combelune.example -DomainNetbiosName COMBELUNE -SafeModeAdministratorPassword $restauration -Force | Out-Null
```

```powershell
PS C:\Users\Administrator> Get-ADDomain | Format-List DNSRoot, NetBIOSName
DNSRoot     : ad.combelune.example
NetBIOSName : COMBELUNE
```

Le serveur a redémarré, et il est devenu son propre serveur DNS. Du coup, il a oublié le reste de la maison : `srv-ac.combelune.example` ne lui dit plus rien. On lui indique à qui demander ce qu'il ne sait pas :

```powershell
PS C:\Users\Administrator> Add-DnsServerForwarder -IPAddress 192.168.60.1
PS C:\Users\Administrator> Resolve-DnsName srv-ac.combelune.example | Format-List Name, IPAddress
Name      : srv-ac.combelune.example
IPAddress : 192.168.60.10
```

::: info
Un domaine demande bien plus que deux lignes. Le livre sur la sécurité de Windows Server lui consacre une partie entière. Ici, il ne sert que de sol à notre autorité.
:::

### Sous notre racine

```powershell
PS C:\Users\Administrator> Install-WindowsFeature ADCS-Cert-Authority -IncludeManagementTools
Success Restart Needed Exit Code      Feature Result
------- -------------- ---------      --------------
True    No             Success        {Active Directory Certificate Services}
```

La case à ne pas cocher sans réfléchir est celle du type. `EnterpriseRootCa` fabriquerait une racine de plus. Nous voulons `EnterpriseSubordinateCa`, une autorité **subordonnée** :

```powershell
PS C:\Users\Administrator> Install-AdcsCertificationAuthority -CAType EnterpriseSubordinateCa -CACommonName "Combelune Windows W1" -CADistinguishedNameSuffix "O=Fruitiere de Combelune,C=FR" -KeyLength 3072 -OutputCertRequestFile C:\w1.req -Force | Out-Null
WARNING: The Active Directory Certificate Services installation is incomplete. To complete the installation, use the request file "C:\w1.req" to obtain a certificate from the parent CA. Then, use the Certification Authority snap-in to install the certificate. To complete this procedure, right-click the node with the name of the CA, and then click Install CA Certificate. The operation completed successfully. 0x0 (WIN32: 0)
```

Lisez cet avertissement jusqu'au bout. L'installation est *incomplète*, et c'est normal : Windows a créé la clé, l'a gardée, et vous tend une demande.

```powershell
PS C:\Users\Administrator> Get-Content C:\w1.req
-----BEGIN NEW CERTIFICATE REQUEST-----
MIIDvjCCAiYCAQAwTTEdMBsGA1UEAwwUQ29tYmVsdW5lIFdpbmRvd3MgVzExHzAd
BgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxCzAJBgNVBAYTAkZSMIIBojAN
BgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAtZmCuEGOd8zYEb0CNmVry4hH/VHi
/qb841QACVFJ6kUw0mr/d4VlwlF3Zx3eueewvvfGLi4xe/d8YTNFVOUytYoNYnyw
el4Rz5CDlOKCvsyypVMqg/W3WKQ1OPCaDaycg5NwEbtwDo8DQoK7BLqKlM3r+CFU
669s8fsK/ems0//gmmZrDDfs8Avnr3DJGTi0b/TWq8TIpgJCw42jm1Ac5HDjlwJk
IWll44yOY9EdaUb3l4gkQq6ghEp3Wn+MwVrLvEKtX6MXSE92sLrAJTrHUmIcg5AO
R41MwolsH33GHE79p8hSuNGyToqelar+VgJEa5nDI52n+AM6GoLW4GRPQksZiM6e
CP52zpO6GA9O7AUILaPwr715GLSWm8Y9nLjJUhPPLnSJJf23rMBNciCg4Wi63GIm
s8w0JLJh40Fia8imtnPxKR6DSPcvga+cAr7TYPuq3Wkg5sXPrgWEgzutiHwXEIXr
cHvj11YUM1PbQp1EzxQbPhBTrVII96psONzrAgMBAAGgLDAqBgkqhkiG9w0BCQ4x
HTAbMAwGA1UdEwQFMAMBAf8wCwYDVR0PBAQDAgGGMA0GCSqGSIb3DQEBCwUAA4IB
gQAjc0DFxjK1DDSWSk8O8QW7nAcDtvK8Fk7E47Wfn8SlWdNUw3GcyzLTUUNbj9S4
53GMWgilOWudC4lvHEpFEWZ/9aZ7/6vf7LopNnKmMBKBbpHQq4AfIdfEbag3H/cZ
VlaHngxJVSJzs6Dc+U9dzy5kwPZOUMjuEPiva2ibzDr9hurDlFW7CUochBaH4Y3D
og8bAZCdkNre/DJ0Au/b4rat4CP2J6yoq8CGBueyTEin31A/DAfC06hy2KFFS5Nh
t/lHSy6hIeW++noJutUOFPyMQ1Xp3rPbe+wlY8JICjRCNma9GSZvTt0Kn83u7jCQ
9l/sEsHSuLQNBPlUOKxhyOPu4GRJsVjpph3pA2PUR4D9y0YZPvMPwBZjejtC+lrE
1jud9JDaXkGZW01DwcSw+0Km7J8kABHDQgOb5tWg1OiizunA4LRnoTkGgfF4Xz5N
COXbxeW8gs3c8/3QtqJqIXfyoHzD/mFUh33tUTpgRUN8j6PxqP7YQnuw33HX3qco
sNQ=
-----END NEW CERTIFICATE REQUEST-----
```

La suite, vous l'avez déjà faite trois fois. Clé USB, chalet, phrase de passe, profil d'une émettrice :

```console
root@ac-racine:~/racine2# cd /root/racine2
root@ac-racine:~/racine2# cat > w1.req <<'FIN'
-----BEGIN NEW CERTIFICATE REQUEST-----
MIIDvjCCAiYCAQAwTTEdMBsGA1UEAwwUQ29tYmVsdW5lIFdpbmRvd3MgVzExHzAd
BgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxCzAJBgNVBAYTAkZSMIIBojAN
BgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAtZmCuEGOd8zYEb0CNmVry4hH/VHi
/qb841QACVFJ6kUw0mr/d4VlwlF3Zx3eueewvvfGLi4xe/d8YTNFVOUytYoNYnyw
el4Rz5CDlOKCvsyypVMqg/W3WKQ1OPCaDaycg5NwEbtwDo8DQoK7BLqKlM3r+CFU
669s8fsK/ems0//gmmZrDDfs8Avnr3DJGTi0b/TWq8TIpgJCw42jm1Ac5HDjlwJk
IWll44yOY9EdaUb3l4gkQq6ghEp3Wn+MwVrLvEKtX6MXSE92sLrAJTrHUmIcg5AO
R41MwolsH33GHE79p8hSuNGyToqelar+VgJEa5nDI52n+AM6GoLW4GRPQksZiM6e
CP52zpO6GA9O7AUILaPwr715GLSWm8Y9nLjJUhPPLnSJJf23rMBNciCg4Wi63GIm
s8w0JLJh40Fia8imtnPxKR6DSPcvga+cAr7TYPuq3Wkg5sXPrgWEgzutiHwXEIXr
cHvj11YUM1PbQp1EzxQbPhBTrVII96psONzrAgMBAAGgLDAqBgkqhkiG9w0BCQ4x
HTAbMAwGA1UdEwQFMAMBAf8wCwYDVR0PBAQDAgGGMA0GCSqGSIb3DQEBCwUAA4IB
gQAjc0DFxjK1DDSWSk8O8QW7nAcDtvK8Fk7E47Wfn8SlWdNUw3GcyzLTUUNbj9S4
53GMWgilOWudC4lvHEpFEWZ/9aZ7/6vf7LopNnKmMBKBbpHQq4AfIdfEbag3H/cZ
VlaHngxJVSJzs6Dc+U9dzy5kwPZOUMjuEPiva2ibzDr9hurDlFW7CUochBaH4Y3D
og8bAZCdkNre/DJ0Au/b4rat4CP2J6yoq8CGBueyTEin31A/DAfC06hy2KFFS5Nh
t/lHSy6hIeW++noJutUOFPyMQ1Xp3rPbe+wlY8JICjRCNma9GSZvTt0Kn83u7jCQ
9l/sEsHSuLQNBPlUOKxhyOPu4GRJsVjpph3pA2PUR4D9y0YZPvMPwBZjejtC+lrE
1jud9JDaXkGZW01DwcSw+0Km7J8kABHDQgOb5tWg1OiizunA4LRnoTkGgfF4Xz5N
COXbxeW8gs3c8/3QtqJqIXfyoHzD/mFUh33tUTpgRUN8j6PxqP7YQnuw33HX3qco
sNQ=
-----END NEW CERTIFICATE REQUEST-----
FIN
root@ac-racine:~/racine2# openssl ca -config racine.cnf -extensions v3_emettrice -days 1825 -in w1.req -out w1.crt -notext -batch
Using configuration from racine.cnf
Enter pass phrase for /root/racine2/private/racine.key:
Check that the request matches the signature
Signature ok
The Subject's Distinguished Name is as follows
commonName            :ASN.1 12:'Combelune Windows W1'
organizationName      :ASN.1 12:'Fruitiere de Combelune'
countryName           :PRINTABLE:'FR'
Certificate is to be certified until Jan  4 17:03:14 2032 GMT (1825 days)

Write out database with 1 new entries
Database updated
```

```console
root@ac-racine:~/racine2# cat w1.crt
-----BEGIN CERTIFICATE-----
MIID8DCCA3WgAwIBAgIQYiM+87Ylza+jipNOb90jsTAKBggqhkjOPQQDAzBMMQsw
CQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRlIENvbWJlbHVuZTEcMBoG
A1UEAwwTQ29tYmVsdW5lIFJhY2luZSBSMjAeFw0yNzAxMDUxNzAzMTRaFw0zMjAx
MDQxNzAzMTRaME0xCzAJBgNVBAYTAkZSMR8wHQYDVQQKDBZGcnVpdGllcmUgZGUg
Q29tYmVsdW5lMR0wGwYDVQQDDBRDb21iZWx1bmUgV2luZG93cyBXMTCCAaIwDQYJ
KoZIhvcNAQEBBQADggGPADCCAYoCggGBALWZgrhBjnfM2BG9AjZla8uIR/1R4v6m
/ONUAAlRSepFMNJq/3eFZcJRd2cd3rnnsL73xi4uMXv3fGEzRVTlMrWKDWJ8sHpe
Ec+Qg5Tigr7MsqVTKoP1t1ikNTjwmg2snIOTcBG7cA6PA0KCuwS6ipTN6/ghVOuv
bPH7Cv3prNP/4Jpmaww37PAL569wyRk4tG/01qvEyKYCQsONo5tQHORw45cCZCFp
ZeOMjmPRHWlG95eIJEKuoIRKd1p/jMFay7xCrV+jF0hPdrC6wCU6x1JiHIOQDkeN
TMKJbB99xhxO/afIUrjRsk6KnpWq/lYCRGuZwyOdp/gDOhqC1uBkT0JLGYjOngj+
ds6TuhgPTuwFCC2j8K+9eRi0lpvGPZy4yVITzy50iSX9t6zATXIgoOFoutxiJrPM
NCSyYeNBYmvIprZz8Skeg0j3L4GvnAK+02D7qt1pIObFz64FhIM7rYh8FxCF63B7
49dWFDNT20KdRM8UGz4QU61SCPeqbDjc6wIDAQABo4HsMIHpMBIGA1UdEwEB/wQI
MAYBAf8CAQAwDgYDVR0PAQH/BAQDAgGGMB0GA1UdDgQWBBSn/8aSI+/maVkKCq24
rmb2xUY8FDAfBgNVHSMEGDAWgBQqBAyucIerrdTm4B44vmDM24kuEzBGBggrBgEF
BQcBAQQ6MDgwNgYIKwYBBQUHMAKGKmh0dHA6Ly9wa2kuY29tYmVsdW5lLmV4YW1w
bGUvcmFjaW5lLXIyLmNydDA7BgNVHR8ENDAyMDCgLqAshipodHRwOi8vcGtpLmNv
bWJlbHVuZS5leGFtcGxlL3JhY2luZS1yMi5jcmwwCgYIKoZIzj0EAwMDaQAwZgIx
AKZY0MvQ7Ci17ycgw94y0wxRMwccNFZHKcUvAhQcywUibgPK3ro9NKYjDjfl6q+8
sAIxAKYGs+emQtHVd58rkokgM5RHfckYwumVP9PdvKUuInb289wQfOykQpaQts+D
BJTpEg==
-----END CERTIFICATE-----
```

Retour sur le serveur Windows :

```powershell
PS C:\Users\Administrator> Set-Content C:\w1.crt '-----BEGIN CERTIFICATE-----
>> MIID8DCCA3WgAwIBAgIQYiM+87Ylza+jipNOb90jsTAKBggqhkjOPQQDAzBMMQsw
>> CQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRlIENvbWJlbHVuZTEcMBoG
>> A1UEAwwTQ29tYmVsdW5lIFJhY2luZSBSMjAeFw0yNzAxMDUxNzAzMTRaFw0zMjAx
>> MDQxNzAzMTRaME0xCzAJBgNVBAYTAkZSMR8wHQYDVQQKDBZGcnVpdGllcmUgZGUg
>> Q29tYmVsdW5lMR0wGwYDVQQDDBRDb21iZWx1bmUgV2luZG93cyBXMTCCAaIwDQYJ
>> KoZIhvcNAQEBBQADggGPADCCAYoCggGBALWZgrhBjnfM2BG9AjZla8uIR/1R4v6m
>> /ONUAAlRSepFMNJq/3eFZcJRd2cd3rnnsL73xi4uMXv3fGEzRVTlMrWKDWJ8sHpe
>> Ec+Qg5Tigr7MsqVTKoP1t1ikNTjwmg2snIOTcBG7cA6PA0KCuwS6ipTN6/ghVOuv
>> bPH7Cv3prNP/4Jpmaww37PAL569wyRk4tG/01qvEyKYCQsONo5tQHORw45cCZCFp
>> ZeOMjmPRHWlG95eIJEKuoIRKd1p/jMFay7xCrV+jF0hPdrC6wCU6x1JiHIOQDkeN
>> TMKJbB99xhxO/afIUrjRsk6KnpWq/lYCRGuZwyOdp/gDOhqC1uBkT0JLGYjOngj+
>> ds6TuhgPTuwFCC2j8K+9eRi0lpvGPZy4yVITzy50iSX9t6zATXIgoOFoutxiJrPM
>> NCSyYeNBYmvIprZz8Skeg0j3L4GvnAK+02D7qt1pIObFz64FhIM7rYh8FxCF63B7
>> 49dWFDNT20KdRM8UGz4QU61SCPeqbDjc6wIDAQABo4HsMIHpMBIGA1UdEwEB/wQI
>> MAYBAf8CAQAwDgYDVR0PAQH/BAQDAgGGMB0GA1UdDgQWBBSn/8aSI+/maVkKCq24
>> rmb2xUY8FDAfBgNVHSMEGDAWgBQqBAyucIerrdTm4B44vmDM24kuEzBGBggrBgEF
>> BQcBAQQ6MDgwNgYIKwYBBQUHMAKGKmh0dHA6Ly9wa2kuY29tYmVsdW5lLmV4YW1w
>> bGUvcmFjaW5lLXIyLmNydDA7BgNVHR8ENDAyMDCgLqAshipodHRwOi8vcGtpLmNv
>> bWJlbHVuZS5leGFtcGxlL3JhY2luZS1yMi5jcmwwCgYIKoZIzj0EAwMDaQAwZgIx
>> AKZY0MvQ7Ci17ycgw94y0wxRMwccNFZHKcUvAhQcywUibgPK3ro9NKYjDjfl6q+8
>> sAIxAKYGs+emQtHVd58rkokgM5RHfckYwumVP9PdvKUuInb289wQfOykQpaQts+D
>> BJTpEg==
>> -----END CERTIFICATE-----'
PS C:\Users\Administrator> certutil -installcert C:\w1.crt
CertUtil: -installCert command FAILED: 0x800b0109 (-2146762487 CERT_E_UNTRUSTEDROOT)
CertUtil: A certificate chain processed, but terminated in a root certificate which is not trusted by the trust provider.
```

::: question
Refusé ? Nous venons pourtant de le signer !
:::

Et par qui ? Par la racine R2, que ce serveur n'a jamais vue. Il fait son métier : il remonte la chaîne, et tombe sur une inconnue. On lui apporte l'ancre d'abord, copiée depuis `SRV-AC` :

```console
root@srv-ac:~/emettrice# cat /root/releve/racine-r2.crt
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
```

```powershell
PS C:\Users\Administrator> Set-Content C:\racine-r2.crt '-----BEGIN CERTIFICATE-----
>> MIICGjCCAZ+gAwIBAgIUFK+38sJg+0k0L/fvr3qN9iZkLAkwCgYIKoZIzj0EAwMw
>> TDELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
>> HDAaBgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjIwHhcNMjcwMTA1MDgwMjA2WhcN
>> NDYxMjMxMDgwMjA2WjBMMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJl
>> IGRlIENvbWJlbHVuZTEcMBoGA1UEAwwTQ29tYmVsdW5lIFJhY2luZSBSMjB2MBAG
>> ByqGSM49AgEGBSuBBAAiA2IABJBAtb1SZlfATE7r3cYCNTp8tGEpBE6qI6FVR9QZ
>> e3kbk4Ca9p6TWmpU9dsWigame5XkKXrRGMn9Ovihik15bCvG3lUR88Zzukz0r2eD
>> pCm9cWPi5iZjtUXSxv1++PyynKNCMEAwDwYDVR0TAQH/BAUwAwEB/zAOBgNVHQ8B
>> Af8EBAMCAQYwHQYDVR0OBBYEFCoEDK5wh6ut1ObgHji+YMzbiS4TMAoGCCqGSM49
>> BAMDA2kAMGYCMQCWE4FvvDzBaVuEgiwIPX3ZCLWB4o7dn3Q9604iYg//gky9v4WL
>> 4hbycstmTW8r6mYCMQCG+72MhhoVIcyRDWIgFBi+mU6VvYoTXKktyxWsXT6VLpXF
>> OVnsmCDxzQj3vuGsJ0U=
>> -----END CERTIFICATE-----'
PS C:\Users\Administrator> certutil -addstore Root C:\racine-r2.crt
Root "Trusted Root Certification Authorities"
Signature matches Public Key
Certificate "Combelune Racine R2" added to store.
CertUtil: -addstore command completed successfully.
PS C:\Users\Administrator> certutil -installcert C:\w1.crt
CertUtil: -installCert command completed successfully.
```

::: remember
Une autorité d'entreprise Microsoft n'a pas à être une racine. Placée sous la vôtre, elle hérite de la confiance déjà installée, et vous pourrez la révoquer.
:::

### Demander un certificat

```powershell
PS C:\Users\Administrator> Get-Service CertSvc
Status   Name               DisplayName
------   ----               -----------
Running  CertSvc            CertSvc
PS C:\Users\Administrator> Get-CATemplate | Format-Table Name
Name
----
WebServer
User
ComputerSigned
SmartcardLogonV2
```

Chaque nom de la liste est un modèle. `WebServer` convient pour un serveur. La demande se prépare dans un petit fichier de politique, l'équivalent de notre fichier `.cnf` :

```powershell
PS C:\Users\Administrator> @'
>> [Version]
>> Signature = "$Windows NT$"
>> [NewRequest]
>> Subject = "CN=srv-domaine.ad.combelune.example"
>> KeyAlgorithm = RSA
>> KeyLength = 2048
>> HashAlgorithm = SHA256
>> MachineKeySet = TRUE
>> Exportable = FALSE
>> RequestType = PKCS10
>> [Extensions]
>> 2.5.29.17 = "{text}"
>> _continue_ = "dns=srv-domaine.ad.combelune.example&"
>> '@ | Set-Content C:\demande.inf
PS C:\Users\Administrator> certreq -new C:\demande.inf C:\demande.req
CertReq: Request Created
```

`2.5.29.17` est le numéro officiel du SAN : Windows préfère ici le numéro au nom. Notez aussi `Exportable = FALSE` : nous y revenons dans une minute.

```powershell
PS C:\Users\Administrator> certreq -submit -config "SRV-DOMAINE\Combelune Windows W1" -attrib "CertificateTemplate:WebServer" C:\demande.req C:\demande.cer
RequestId: 1
RequestId: "1"
Certificate retrieved(Issued) Issued
PS C:\Users\Administrator> certreq -accept C:\demande.cer
Installed Certificate:
  Serial Number: 4300000001fdfbf6af2c881a59000000000001
  Subject: CN=srv-domaine.ad.combelune.example
  NotBefore: 1/5/2027 5:03 PM
  NotAfter: 1/4/2029 5:03 PM
  Thumbprint: 3389789156ebaa33e37ff09fef8438dbce9c4963
```

Aucun guichet, aucune question. La commande `-submit` a répondu dans la seconde, et `-accept` a réuni le certificat et sa clé dans le magasin :

```powershell
PS C:\Users\Administrator> Get-ChildItem Cert:\LocalMachine\My | Format-List Subject, Issuer, NotAfter, HasPrivateKey
Subject       : CN=srv-domaine.ad.combelune.example
Issuer        : CN=Combelune Windows W1, O=Fruitiere de Combelune, C=FR
NotAfter      : 1/4/2029 5:03:14 PM
HasPrivateKey : True
```

::: info
Sur une autorité **autonome**, `-submit` aurait répondu `Certificate request is pending: Taken Under Submission (0)`. L'administrateur l'aurait approuvée avec `certutil -resubmit 1`, et vous l'auriez retirée avec `certreq -retrieve 1`.
:::

Et la clé ? Le Faussaire, s'il ouvre une session sur ce serveur, essaiera ceci :

```powershell
PS C:\Users\Administrator> $mdp = ConvertTo-SecureString 'Etable-et-genepi' -AsPlainText -Force
PS C:\Users\Administrator> Get-ChildItem Cert:\LocalMachine\My | Export-PfxCertificate -FilePath C:\copie.pfx -Password $mdp
Export-PfxCertificate: Cannot export non-exportable private key.
```

::: warning
C'est une serrure, pas un coffre. Un administrateur de la machine muni d'un outil adapté sait contourner ce drapeau, car la clé est tout de même sur le disque. Pour une clé qui ne peut **vraiment** pas sortir, il faut du matériel : c'est le sujet du chapitre 38.
:::

### Tout le monde se comprend

Dernière vérification, sur le serveur Linux, avec les outils du début du livre :

```powershell
PS C:\Users\Administrator> Get-Content C:\demande.cer
-----BEGIN CERTIFICATE-----
MIID4TCCAkmgAwIBAgITQwAAAAH9+/avLIgaWQAAAAAAATANBgkqhkiG9w0BAQsF
ADBNMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRlIENvbWJlbHVu
ZTEdMBsGA1UEAwwUQ29tYmVsdW5lIFdpbmRvd3MgVzEwHhcNMjcwMTA1MTcwMzE0
WhcNMjkwMTA0MTcwMzE0WjArMSkwJwYDVQQDDCBzcnYtZG9tYWluZS5hZC5jb21i
ZWx1bmUuZXhhbXBsZTCCASIwDQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBAL5N
NdWyEyuKwQmNpPALfzMw5D3NEmeyNjbVzLKhqLT5pScV+/EnT/KdOMuSG9DT7mLU
EaP+T4vEqFt373XrsTkl00f1KcRD2q+x80lel27KZju9WUi2A9IikOl318U5brot
GMa5FWz05mxLNWzYIU1FfH7LVnkwoJwp2Lffg/+mD+54i8A9xSvWy4Nn0jn6y9YL
K45m86bHt5LKJkxJYJpZJKGB9qFoZ75u/rjBq5wTUoUeVWCJ+OT//079+8ir1cwT
7wIg1Fax4x7XUzj659Wl59HIBo6yabdPLXkIZdu1/bCLIuNfSVtFzLJ2rEeW2pFI
1dDDX7mE/QWQt1rlZFkCAwEAAaNcMFowCQYDVR0TBAIwADALBgNVHQ8EBAMCBaAw
EwYDVR0lBAwwCgYIKwYBBQUHAwEwKwYDVR0RBCQwIoIgc3J2LWRvbWFpbmUuYWQu
Y29tYmVsdW5lLmV4YW1wbGUwDQYJKoZIhvcNAQELBQADggGBALAG5vg4EOu22CN9
ArTgHVmWrBUnUPFZz/+abGwYaXfeajLBDzjInRY//2dxyvEbdi5ZzoKs3/rIc68l
BFBIcJCwDQ1slH3CyKM7VYSC56uoFeDmbG8Yf/2X9dhJH3BQ1wRXFyFKz7XInl0P
b1SgnV/zZMe4dV6Sau6wx/gQ1LVmcRwrK3okOa1s+wOvvJ7rsdoR6u4a+KFWoABW
/66/8nS6r0sYJvIUgumuE8ad83at5kUtc9Kfm+qf607gWHA/cgWDmnipB8jUjo0c
GHR8wj3OBCp1Zj4euzT3J6aao0MZm6PD0YbS/VVxUlP3Dyff49W6d2coBCtwllub
z8usqiTxnIHAjPjGi4JzQezHt24/bsn4v0rJGUYkIihcffLqEZGd6lCSHyfjqv3H
qJJK1OBMlDOc8App+PaNcfukjlEf8TfIj4oWwurdxPUvjIfcl1QYfWp77L8vTmg9
sB6ZFbAfsno7wy3y7XQv7ah9tbF4jHwSgu9+jB9tYv5J7TtlLw==
-----END CERTIFICATE-----
```

```console
root@srv-ac:~/emettrice# cd /root/releve
root@srv-ac:~/releve# cat > w1.crt <<'FIN'
-----BEGIN CERTIFICATE-----
MIID8DCCA3WgAwIBAgIQYiM+87Ylza+jipNOb90jsTAKBggqhkjOPQQDAzBMMQsw
CQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRlIENvbWJlbHVuZTEcMBoG
A1UEAwwTQ29tYmVsdW5lIFJhY2luZSBSMjAeFw0yNzAxMDUxNzAzMTRaFw0zMjAx
MDQxNzAzMTRaME0xCzAJBgNVBAYTAkZSMR8wHQYDVQQKDBZGcnVpdGllcmUgZGUg
Q29tYmVsdW5lMR0wGwYDVQQDDBRDb21iZWx1bmUgV2luZG93cyBXMTCCAaIwDQYJ
KoZIhvcNAQEBBQADggGPADCCAYoCggGBALWZgrhBjnfM2BG9AjZla8uIR/1R4v6m
/ONUAAlRSepFMNJq/3eFZcJRd2cd3rnnsL73xi4uMXv3fGEzRVTlMrWKDWJ8sHpe
Ec+Qg5Tigr7MsqVTKoP1t1ikNTjwmg2snIOTcBG7cA6PA0KCuwS6ipTN6/ghVOuv
bPH7Cv3prNP/4Jpmaww37PAL569wyRk4tG/01qvEyKYCQsONo5tQHORw45cCZCFp
ZeOMjmPRHWlG95eIJEKuoIRKd1p/jMFay7xCrV+jF0hPdrC6wCU6x1JiHIOQDkeN
TMKJbB99xhxO/afIUrjRsk6KnpWq/lYCRGuZwyOdp/gDOhqC1uBkT0JLGYjOngj+
ds6TuhgPTuwFCC2j8K+9eRi0lpvGPZy4yVITzy50iSX9t6zATXIgoOFoutxiJrPM
NCSyYeNBYmvIprZz8Skeg0j3L4GvnAK+02D7qt1pIObFz64FhIM7rYh8FxCF63B7
49dWFDNT20KdRM8UGz4QU61SCPeqbDjc6wIDAQABo4HsMIHpMBIGA1UdEwEB/wQI
MAYBAf8CAQAwDgYDVR0PAQH/BAQDAgGGMB0GA1UdDgQWBBSn/8aSI+/maVkKCq24
rmb2xUY8FDAfBgNVHSMEGDAWgBQqBAyucIerrdTm4B44vmDM24kuEzBGBggrBgEF
BQcBAQQ6MDgwNgYIKwYBBQUHMAKGKmh0dHA6Ly9wa2kuY29tYmVsdW5lLmV4YW1w
bGUvcmFjaW5lLXIyLmNydDA7BgNVHR8ENDAyMDCgLqAshipodHRwOi8vcGtpLmNv
bWJlbHVuZS5leGFtcGxlL3JhY2luZS1yMi5jcmwwCgYIKoZIzj0EAwMDaQAwZgIx
AKZY0MvQ7Ci17ycgw94y0wxRMwccNFZHKcUvAhQcywUibgPK3ro9NKYjDjfl6q+8
sAIxAKYGs+emQtHVd58rkokgM5RHfckYwumVP9PdvKUuInb289wQfOykQpaQts+D
BJTpEg==
-----END CERTIFICATE-----
FIN
root@srv-ac:~/releve# cat > domaine.crt <<'FIN'
-----BEGIN CERTIFICATE-----
MIID4TCCAkmgAwIBAgITQwAAAAH9+/avLIgaWQAAAAAAATANBgkqhkiG9w0BAQsF
ADBNMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRlIENvbWJlbHVu
ZTEdMBsGA1UEAwwUQ29tYmVsdW5lIFdpbmRvd3MgVzEwHhcNMjcwMTA1MTcwMzE0
WhcNMjkwMTA0MTcwMzE0WjArMSkwJwYDVQQDDCBzcnYtZG9tYWluZS5hZC5jb21i
ZWx1bmUuZXhhbXBsZTCCASIwDQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBAL5N
NdWyEyuKwQmNpPALfzMw5D3NEmeyNjbVzLKhqLT5pScV+/EnT/KdOMuSG9DT7mLU
EaP+T4vEqFt373XrsTkl00f1KcRD2q+x80lel27KZju9WUi2A9IikOl318U5brot
GMa5FWz05mxLNWzYIU1FfH7LVnkwoJwp2Lffg/+mD+54i8A9xSvWy4Nn0jn6y9YL
K45m86bHt5LKJkxJYJpZJKGB9qFoZ75u/rjBq5wTUoUeVWCJ+OT//079+8ir1cwT
7wIg1Fax4x7XUzj659Wl59HIBo6yabdPLXkIZdu1/bCLIuNfSVtFzLJ2rEeW2pFI
1dDDX7mE/QWQt1rlZFkCAwEAAaNcMFowCQYDVR0TBAIwADALBgNVHQ8EBAMCBaAw
EwYDVR0lBAwwCgYIKwYBBQUHAwEwKwYDVR0RBCQwIoIgc3J2LWRvbWFpbmUuYWQu
Y29tYmVsdW5lLmV4YW1wbGUwDQYJKoZIhvcNAQELBQADggGBALAG5vg4EOu22CN9
ArTgHVmWrBUnUPFZz/+abGwYaXfeajLBDzjInRY//2dxyvEbdi5ZzoKs3/rIc68l
BFBIcJCwDQ1slH3CyKM7VYSC56uoFeDmbG8Yf/2X9dhJH3BQ1wRXFyFKz7XInl0P
b1SgnV/zZMe4dV6Sau6wx/gQ1LVmcRwrK3okOa1s+wOvvJ7rsdoR6u4a+KFWoABW
/66/8nS6r0sYJvIUgumuE8ad83at5kUtc9Kfm+qf607gWHA/cgWDmnipB8jUjo0c
GHR8wj3OBCp1Zj4euzT3J6aao0MZm6PD0YbS/VVxUlP3Dyff49W6d2coBCtwllub
z8usqiTxnIHAjPjGi4JzQezHt24/bsn4v0rJGUYkIihcffLqEZGd6lCSHyfjqv3H
qJJK1OBMlDOc8App+PaNcfukjlEf8TfIj4oWwurdxPUvjIfcl1QYfWp77L8vTmg9
sB6ZFbAfsno7wy3y7XQv7ah9tbF4jHwSgu9+jB9tYv5J7TtlLw==
-----END CERTIFICATE-----
FIN
root@srv-ac:~/releve# openssl verify -no-CApath -CAfile racine-r2.crt -untrusted w1.crt -show_chain domaine.crt
domaine.crt: OK
Chain:
depth=0: CN = srv-domaine.ad.combelune.example (untrusted)
depth=1: C = FR, O = Fruitiere de Combelune, CN = Combelune Windows W1 (untrusted)
depth=2: C = FR, O = Fruitiere de Combelune, CN = Combelune Racine R2
```

Une demande préparée par Windows, signée par Windows, sous une racine OpenSSL, vérifiée par Linux. Les normes servent à cela.

### Le modèle dangereux

Une autorité qui répond toute seule fait gagner un temps fou. À vous, et au Faussaire.

Imaginez un modèle qui réunit quatre réglages :

1. n'importe quel employé du domaine a le droit de le demander ;
2. aucune approbation n'est exigée ;
3. le certificat sert à **ouvrir une session** (`clientAuth`) ;
4. le demandeur **écrit lui-même le nom** dans sa demande.

Chacun, pris seul, a une bonne raison d'exister. Ensemble, ils permettent à un stagiaire de demander un certificat au nom de l'administrateur du domaine, et de l'obtenir. Aucun mot de passe volé, aucun virus. Les spécialistes ont baptisé ce cas **ESC1**, le premier d'une longue liste publiée en 2021 par des chercheurs de SpecterOps.

::: remember
La question à poser devant chaque modèle : **qui choisit le nom écrit dans le certificat ?** Si c'est le demandeur, quelqu'un doit relire.
:::

Souvenez-vous du petit chef, au chapitre 14 : il demandait une couronne, et notre profil lui a rendu un badge. Un modèle est un guichet sans guichetier.

::: audit
- Quelle est la liste des modèles **publiés**, et à quoi sert chacun ? On retire ceux dont personne ne se souvient.
- Pour chacun : qui peut le demander, qui choisit le nom, qui approuve ?
- Le serveur AD CS est-il protégé comme un contrôleur de domaine ? Qui le tient peut devenir n'importe qui.
- La liste de révocation est-elle publiée à une adresse que les machines **hors du domaine** savent lire ? Par défaut, une partie des adresses est en LDAP.
:::

::: question
À vous de jouer. Le prestataire insiste : « Une racine Microsoft, c'est plus simple, tout le domaine lui fait confiance automatiquement. » Que répondez-vous ?
:::

Que notre racine peut l'être aussi : un administrateur la publie une fois dans le domaine, et chaque poste la reçoit. Et que le jour où le serveur Windows sera compromis, nous révoquerons une émettrice, au lieu de changer toutes les ancres de la maison.

::: summary
- **AD CS** est la PKI de Microsoft. Un **modèle** y joue le rôle d'un profil.
- Installez-la **sous** votre racine hors ligne : type `EnterpriseSubordinateCa`, demande signée, puis `certutil -installcert`.
- `certreq -new`, `-submit`, `-accept` : préparer, soumettre, ranger.
- Une clé non exportable gêne le voleur, sans l'arrêter.
- Un modèle ouvert à tous, sans relecture, où l'on choisit son nom et qui ouvre une session, livre le domaine entier.
:::
