# Annexe B : les messages d'erreur, traduits {.frontmatter}

Le message exact est à gauche. Commencez toujours par la colonne du milieu : la vérification la moins chère d'abord.

| Le message | Regardez d'abord | Ce qu'il veut dire | Ch. |
|---|---|---|---|
| `unable to get local issuer certificate` | le serveur envoie-t-il l'émettrice ? | il manque un maillon entre le certificat et une ancre | 18, 22 |
| `self-signed certificate` | qui a répondu ? est-ce le bon serveur ? | certificat signé par lui-même, sans autorité | 18 |
| `self-signed certificate in certificate chain` | la racine est-elle dans votre magasin ? | chaîne complète, mais racine inconnue de vous | 22 |
| `certificate has expired` | l'horloge **du client**, puis la date de fin | hors dates | 22, 35 |
| `certificate is not yet valid` | l'horloge du client | la date de début est dans le futur | 22 |
| `no alternative certificate subject name matches` | l'extension `subjectAltName` | le certificat est bon, mais pour un autre nom | 9, 22 |
| `certificate revoked` | la date et la raison dans la liste | rayé par l'autorité | 23 |
| `unable to get certificate CRL` | avez-vous une liste pour **chaque** autorité ? | on a exigé les listes et il en manque une | 23 |
| `CRL has expired` | la publication automatique | la liste est trop vieille | 23 |
| `certificate rejected` | le magasin des interdits | ancre ou certificat banni | 43 |
| `unsupported certificate purpose` | `extendedKeyUsage` | carte de serveur utilisée comme carte de personne, ou l'inverse | 8, 17 |
| `invalid CA certificate` | `basicConstraints` | un certificat ordinaire a essayé de signer | 27 |
| `path length constraint exceeded` | `pathlen` | trop d'autorités dans la chaîne | 28 |
| `permitted subtree violation` | `nameConstraints` | l'autorité a signé hors de son domaine | 28 |
| `excluded subtree violation` | `nameConstraints` | le nom ou l'adresse est dans la liste interdite | 28 |
| `unhandled critical extension` | la liste des extensions, le mot `critical` | une règle obligatoire que ce logiciel ne connaît pas : il refuse, et il a raison | 8 |
| `certificate signature failure` | a-t-on le bon émetteur ? le fichier est-il intact ? | même nom d'émetteur, mais pas la même clé, ou certificat modifié | 27 |
| `authority and subject key identifier mismatch` | les deux identifiants de clé | l'émetteur proposé a le bon nom et une autre clé | 27 |
| `verify failure` | la clé de l'autorité qui a signé la liste | liste ou demande mal signée. Attention, `openssl crl` rend quand même le code 0 | 23 |
| `bad decrypt` | le mot de passe | mauvaise phrase, ou fichier abîmé | 4 |
| `data too large for key size` | la taille du fichier | RSA ne chiffre que de petits morceaux : passez par une clé de session | 4 |
| `key values mismatch` | clé et certificat du même couple ? | mauvais fichier après un renouvellement | 22 |
| `No required SSL certificate was sent` | l'option `--cert` | le serveur attendait une carte | 21 |
| `The SSL certificate error` | la chaîne et la liste côté serveur | carte présentée, mais refusée | 21, 26 |
| `Host key verification failed` | le serveur a-t-il été réinstallé ? | la clé SSH de l'hôte n'est pas celle attendue | 32 |

::: remember
Les trois quarts des pannes tiennent en quatre questions : le bon **nom** ? la bonne **date** ? la **chaîne** complète ? la bonne **clé** ?
:::
