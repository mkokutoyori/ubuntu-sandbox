# Annexe A : quelle commande pour quelle question ? {.frontmatter}

Remplacez les noms de fichiers par les vôtres. Le numéro renvoie au chapitre où la commande est expliquée.

### Lire

| Je veux… | Commande | Ch. |
|---|---|---|
| lire tout un certificat | `openssl x509 -in c.crt -noout -text` | 7 |
| seulement qui, par qui, quand | `openssl x509 -in c.crt -noout -subject -issuer -dates` | 7 |
| les noms protégés | `openssl x509 -in c.crt -noout -ext subjectAltName` | 9 |
| l'empreinte | `openssl x509 -in c.crt -noout -fingerprint -sha256` | 7 |
| lire une demande | `openssl req -in d.csr -noout -text -verify` | 14 |
| lire une liste | `openssl crl -in l.crl -noout -text` | 23 |
| ouvrir un `.p12` | `openssl pkcs12 -in f.p12 -info -nokeys` | 10 |
| expire-t-il dans 30 jours ? | `openssl x509 -in c.crt -noout -checkend 2592000` | 35 |

### Interroger un serveur

| Je veux… | Commande | Ch. |
|---|---|---|
| le certificat qu'il présente | `openssl s_client -connect h:443 -servername h < /dev/null` | 18 |
| toute la chaîne envoyée | la même, avec `-showcerts` | 22 |
| la réponse OCSP agrafée | la même, avec `-status` | 25 |
| tester une version de TLS | la même, avec `-tls1_2` ou `-tls1_3` | 20 |
| présenter ma carte | `curl --cert c.crt --key c.key https://h/` | 21 |

### Fabriquer

| Je veux… | Commande | Ch. |
|---|---|---|
| une clé P-256 | `openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out c.key` | 4 |
| une clé et sa demande | `openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -keyout c.key -out d.csr -subj '/CN=…'` | 14 |
| signer une demande | `openssl ca -config ac.cnf -extensions profil -in d.csr -out c.crt` | 14 |
| un `.p12` | `openssl pkcs12 -export -inkey c.key -in c.crt -certfile e.crt -out f.p12` | 10 |
| PEM vers DER | `openssl x509 -in c.crt -outform DER -out c.der` | 10 |

### Vérifier et révoquer

| Je veux… | Commande | Ch. |
|---|---|---|
| vérifier une chaîne | `openssl verify -CAfile racine.crt -untrusted e.crt c.crt` | 27 |
| avec le nom | ajouter `-verify_hostname boutique.combelune.example` | 17 |
| avec les listes | ajouter `-crl_check_all -CRLfile listes.pem` | 23 |
| la clé va-t-elle avec le certificat ? | comparer `openssl pkey -in c.key -pubout` et `openssl x509 -in c.crt -noout -pubkey` | 10 |
| révoquer | `openssl ca -config ac.cnf -revoke c.crt -crl_reason keyCompromise` | 23 |
| publier la liste | `openssl ca -config ac.cnf -gencrl -out l.crl` | 23 |
| la liste est-elle bien signée ? | `openssl crl -in l.crl -noout -CAfile e.crt`, et **lire** `verify OK` : le code de retour vaut 0 même en cas d'échec | 23 |
| demander à OCSP | `openssl ocsp -issuer e.crt -cert c.crt -url http://…` | 24 |

### Sous Windows

| Je veux… | Commande | Ch. |
|---|---|---|
| lister un magasin | `Get-ChildItem Cert:\LocalMachine\Root` | 16 |
| ajouter une racine | `Import-Certificate -FilePath racine.crt -CertStoreLocation Cert:\LocalMachine\Root` | 16 |
| la même chose, sans PowerShell | `certutil -addstore Root racine.crt` | 34 |
| bannir une autorité | `certutil -addstore Disallowed e.crt` | 43 |
| demander, soumettre, ranger | `certreq -new`, `-submit`, `-accept` | 34 |

