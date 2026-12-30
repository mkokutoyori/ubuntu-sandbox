## SSH sans question

Inès doit déposer les photos des fromages sur le serveur Web. Elle ouvre une session SSH, et la machine lui pose LA question que tout le monde connaît :

> The authenticity of host 'srv-web' can't be established. Are you sure you want to continue connecting (yes/no)?

Vous avez déjà répondu « non » à cette question ? Moi non plus. Pourtant, elle demande exactement ce que demandait le chapitre 6 : « voici une clé publique, est-ce bien la bonne ? ». Et nous répondons « oui » à un imposteur possible, dix fois par an.

SSH a sa propre réponse, et elle va vous plaire : des certificats, une autorité. Mais **pas** des certificats X.509. Un format à lui, minuscule, sans chaîne ni extensions compliquées. Un bon exercice : retrouver nos idées sous d'autres habits.

### L'état des lieux

Un compte pour Inès, sur les deux machines :

{{step:ch32-comptes}}

{{step:ch32-comptes-admin}}

Demandons à SSH d'être strict, c'est-à-dire de refuser au lieu de poser la question :

{{step:ch32-avant}}

### Deux autorités

{{step:ch32-autorites}}

Une pour les **machines**, une pour les **personnes**. Une « autorité » SSH n'est rien d'autre qu'une paire de clés ordinaire. Pas de certificat racine, pas de registre fourni : la tenue des comptes est à votre charge.

### La carte d'identité du serveur

Le serveur a déjà sa clé. On la porte au guichet :

{{step:ch32-cle-machine}}

{{step:ch32-signer-machine}}

Décodons : `-s` la clé qui signe, `-I` un nom pour les journaux, `-h` c'est une machine (*host*), `-n` les noms couverts, `-V` la durée, `-z` le numéro de série. Tous nos vieux amis du chapitre 7 sont là.

Retour sur le serveur, avec deux consignes : « présente ce certificat », et « crois les cartes signées par l'autorité des personnes » :

{{step:ch32-serveur}}

::: warning
Avant de recharger `sshd`, on teste avec `sshd -t`, et l'on garde **une session ouverte**. Une faute dans ce fichier, et vous êtes enfermé dehors.
:::

### Une ligne pour toute l'entreprise

Sur le poste, on installe non pas la clé du serveur, mais celle de l'autorité :

{{step:ch32-connaitre}}

« Pour tout ce qui finit par `.combelune.example`, crois cette autorité. » Une seule ligne, distribuée une seule fois. Le jour où l'on ajoute dix serveurs, personne ne touche aux postes.

{{step:ch32-sans-question}}

Plus de question, même en mode strict ! Le serveur est reconnu. Reste `Permission denied` : c'est maintenant Inès qui est inconnue.

### La carte d'Inès

{{step:ch32-ma-cle}}

{{step:ch32-signer-personne}}

Huit heures. Une journée de travail. `Principals` est la liste des comptes où elle peut entrer : `ines`, et rien d'autre.

{{step:ch32-entrer}}

Elle entre comme `ines`, et pas comme `root`. Et nous n'avons **rien** déposé dans son compte : pas de `authorized_keys`. C'est l'intérêt principal. Dans une entreprise ordinaire, les fichiers `authorized_keys` sont pleins de clés de gens partis depuis des années, et personne n'ose les effacer.

{{step:ch32-journal}}

Le journal dit **qui** (`ID ines`), avec quel numéro, et sous quelle autorité.

### Demain matin

Neuf heures plus tard :

{{step:ch32-demain}}

Rien à révoquer, rien à nettoyer. La carte s'est éteinte toute seule. C'est l'idée du chapitre 25, *mourir jeune*, poussée jusqu'au bout. De grandes entreprises délivrent ainsi, chaque matin, un certificat SSH à chaque personne, après une connexion au portail avec un second facteur.

| Idée | X.509 | SSH |
| --- | --- | --- |
| Le nom | SAN | *principals* |
| Le métier | `extendedKeyUsage` | certificat de machine ou de personne |
| La durée | `notBefore`, `notAfter` | `-V` |
| La chaîne | racine, intermédiaires | un seul étage |
| L'ancre | magasin de confiance | `@cert-authority`, `TrustedUserCAKeys` |
| La révocation | CRL, OCSP | un fichier local, `RevokedKeys` |

::: warning
Notre autorité des personnes n'a pas de phrase secrète, et vit sur `SRV-AC`. Celui qui vole ce petit fichier entre partout, sous tous les noms. En vrai : une phrase secrète au moins, un matériel dédié au mieux.
:::

::: summary
- SSH a ses propres certificats, plus simples, sans chaîne.
- Un certificat de **machine** supprime la question « are you sure ? » ; une ligne `@cert-authority` suffit par poste.
- Un certificat de **personne** remplace les `authorized_keys`, avec un nom, des comptes et une durée.
- Quelques heures de validité valent mieux que la meilleure des révocations.
:::
