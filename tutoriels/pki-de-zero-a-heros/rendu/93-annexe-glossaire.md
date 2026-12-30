# Annexe D : le glossaire {.frontmatter}

| Mot | En une phrase | Ch. |
|---|---|---|
| **ACME** | le protocole par lequel un robot obtient un certificat après avoir relevé un défi | 36 |
| **AD CS** | l'autorité de certification de Windows Server | 34 |
| **Agrafage** (*stapling*) | le serveur joint lui-même la réponse OCSP à la poignée de main | 25 |
| **AIA** | `authorityInfoAccess`, l'extension qui donne l'adresse du certificat de l'émetteur et du répondeur OCSP | 8 |
| **Ancre** | un certificat auquel on fait confiance sans preuve, parce qu'il est dans le magasin | 16 |
| **Autorité de certification (AC, CA)** | celle qui affirme, en signant, à qui est une clé | 6 |
| **CAA** | l'enregistrement DNS qui nomme les autorités autorisées à signer pour un domaine | 39 |
| **CDP** | `crlDistributionPoints`, l'extension qui donne l'adresse de la liste de révocation | 8 |
| **Certificat** | une clé publique, un nom, des dates et des droits, le tout signé | 7 |
| **Certificat croisé** | un second certificat, pour la même clé, signé par une autre autorité | 29 |
| **Clé privée, clé publique** | celle qui signe et déchiffre, que l'on garde / celle qui vérifie et chiffre, que l'on distribue | 4 |
| **CMS, S/MIME** | le format des messages signés ou chiffrés / son usage dans le courrier | 30 |
| **CN** | le nom usuel du titulaire, pour les humains ; les navigateurs ne le lisent plus | 9 |
| **Contraintes de noms** | `nameConstraints`, les noms qu'une autorité a le droit de certifier | 28 |
| **CP / CPS** | ce que l'on exige / comment on le fait | 41 |
| **CRL** | la liste signée des numéros rayés | 23 |
| **CSR** | la demande de certificat, signée par la clé du demandeur | 14 |
| **CT** | les registres publics où figurent tous les certificats du Web | 39 |
| **DER, PEM** | le certificat en octets / les mêmes octets en texte | 10 |
| **DV** | un certificat obtenu en prouvant seulement que l'on contrôle le nom | 36 |
| **EKU** | `extendedKeyUsage`, le métier du certificat : serveur, personne, courrier, horodatage | 8 |
| **Émettrice** | l'autorité en ligne, signée par la racine, qui signe au quotidien | 13 |
| **Empreinte** | un résumé de taille fixe : un seul bit changé, et tout change | 3 |
| **ESC1** | le modèle Windows où n'importe qui se nomme administrateur | 34 |
| **HMAC** | une empreinte mélangée à un secret : qui peut la vérifier peut la fabriquer | 3 |
| **Homme du milieu** | celui qui se place sur le trajet et remplace les clés par les siennes | 6 |
| **HSM** | un boîtier qui signe sans jamais montrer sa clé | 38 |
| **HSTS** | l'ordre donné au navigateur de ne plus jamais venir en HTTP simple | 20 |
| **keyUsage** | les gestes permis à la clé : signer, échanger, signer des certificats | 8 |
| **Magasin de confiance** | la liste des racines qu'une machine croit d'avance | 16 |
| **mTLS** | TLS où le client montre aussi son certificat | 21 |
| **OCSP** | demander à l'autorité l'état d'un seul certificat | 24 |
| **OID** | un numéro officiel, à points, qui désigne un algorithme, une extension ou une politique | 41 |
| **PKCS#11** | la langue commune des coffres matériels | 38 |
| **PKCS#12** | un fichier protégé qui réunit clé et certificats (`.p12`, `.pfx`) | 10 |
| **Post-quantique** | se dit d'un algorithme qui résisterait à un ordinateur quantique | 42 |
| **Profil** | la liste des extensions que l'autorité impose à un métier | 12, 14 |
| **Racine** | l'autorité qui se signe elle-même, et que l'on garde au coffre | 12 |
| **Révoquer** | déclarer mort un certificat avant sa date de fin | 23 |
| **SAN** | l'extension qui porte les noms protégés, la seule que lisent les navigateurs | 9 |
| **SCEP, EST** | deux protocoles par lesquels un équipement demande son certificat | 33 |
| **SCT** | le reçu d'un registre CT | 39 |
| **SKI, AKI** | l'identifiant de ma clé / celui de la clé de mon émetteur | 27 |
| **SNI** | le nom que le client annonce au serveur avant de recevoir le certificat | 19 |
| **Soft-fail, hard-fail** | sans réponse sur la révocation, on laisse passer / on refuse | 24 |
| **TLS** | le protocole qui apporte identité, secret et intégrité à une connexion | 18 |
| **TPM** | la puce de l'ordinateur qui garde ses clés | 38 |
| **Trustpoint** | chez Cisco, une autorité, une clé, un nom et une règle de révocation réunis | 33 |
| **TSA** | le témoin qui date une empreinte et signe la date | 31 |
