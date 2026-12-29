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
| **CP / CPS** | ce que l'on exige / comment on le fait | 41 |
| **CRL** | la liste signée des numéros rayés | 23 |
| **CSR** | la demande de certificat, signée par la clé du demandeur | 14 |
| **CT** | les registres publics où figurent tous les certificats du Web | 39 |
| **DER, PEM** | le certificat en octets / les mêmes octets en texte | 10 |
| **Émettrice** | l'autorité en ligne, signée par la racine, qui signe au quotidien | 13 |
| **Empreinte** | un résumé de taille fixe : un seul bit changé, et tout change | 3 |
| **ESC1** | le modèle Windows où n'importe qui se nomme administrateur | 34 |
| **HSM** | un boîtier qui signe sans jamais montrer sa clé | 38 |
| **mTLS** | TLS où le client montre aussi son certificat | 21 |
| **OCSP** | demander à l'autorité l'état d'un seul certificat | 24 |
| **PKCS#11** | la langue commune des coffres matériels | 38 |
| **PKCS#12** | un fichier protégé qui réunit clé et certificats (`.p12`, `.pfx`) | 10 |
| **Post-quantique** | se dit d'un algorithme qui résisterait à un ordinateur quantique | 42 |
| **Profil** | la liste des extensions que l'autorité impose à un métier | 13 |
| **Racine** | l'autorité qui se signe elle-même, et que l'on garde au coffre | 12 |
| **SAN** | l'extension qui porte les noms protégés, la seule que lisent les navigateurs | 9 |
| **SCT** | le reçu d'un registre CT | 39 |
| **SNI** | le nom que le client annonce au serveur avant de recevoir le certificat | 19 |
| **TPM** | la puce de l'ordinateur qui garde ses clés | 38 |
