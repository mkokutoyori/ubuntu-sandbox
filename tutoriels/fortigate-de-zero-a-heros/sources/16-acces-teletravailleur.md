## L'accès du télétravailleur

Marie Durand, de la direction, travaille deux jours par semaine de chez elle. Elle a besoin des dossiers de l'agence, mais il est hors de question d'exposer les serveurs sur Internet. La réponse est la même que pour Valmont : un tunnel chiffré. Mais il y a une différence de taille.

Valmont est un site **fixe** : son adresse publique est connue, et on peut déclarer d'avance l'autre bout du tunnel. Marie, elle, se connecte depuis son domicile, une gare, un hôtel : on ne connaît **jamais d'avance** son adresse. On appelle cela un accès **dial-up** (ou *accès distant*) : le FortiGate attend que les clients viennent à lui.

### Ce qui change par rapport au site à site

| | Site à site | Accès distant |
|---|-------------|---------------|
| Adresse de l'autre bout | connue, déclarée (`remote-gw`) | inconnue (`type dynamic`) |
| Qui s'authentifie | les équipements | **la personne** (identifiant et mot de passe) |
| Adresse dans le réseau | celle du poste, inchangée | une adresse **attribuée** par le FortiGate |
| Sélecteurs de phase 2 | fixés | tout le trafic autorisé par les politiques |

Deux nouveautés : le FortiGate **donne** une adresse au client (le *mode config*), et **vérifie l'identité** de la personne (l'*XAuth*) en plus du secret partagé.

### Le portable de Marie

Dans le laboratoire, le poste de Marie est `PORTABLE` : un PC sous Linux, branché chez son fournisseur d'accès comme n'importe quelle box. Il a une adresse publique, une route par défaut vers l'opérateur, et il joint déjà l'adresse publique de l'agence, `203.0.113.2` — en clair, pour l'instant :

{{step:ch16-portable-base}}

Pour monter le tunnel, il lui faut un **client VPN IPsec**. En entreprise, ce serait souvent FortiClient ; ici nous utilisons **strongSwan**, le client IPsec libre que l'on installe sur n'importe quel Linux. Les deux parlent le même protocole : ce que nous configurons côté FortiGate est exactement ce qu'attendrait FortiClient.

### L'utilisateur et son groupe

Pour qu'une personne puisse s'authentifier, elle doit exister. Nous créons un compte local sur le FortiGate, puis un **groupe** qui rassemble les télétravailleurs :

{{step:ch16-utilisateur}}

Pourquoi un groupe ? Parce qu'on autorise rarement des personnes une à une. On écrit « le groupe des télétravailleurs peut accéder au LAN » : le jour où une collègue arrive, on l'ajoute au groupe, sans toucher aux politiques.

### La phase 1 « dial-up » et sa politique

Côté `FGT-01`, la phase 1 change : on ne donne pas d'adresse distante, on dit `type dynamic`, et on précise la plage d'adresses à distribuer :

{{step:ch16-phase1-dialup}}

Les paramètres nouveaux :

- `type dynamic` et `peertype any` : on attend des clients quelconques, dont on ne connaît ni l'adresse ni l'identifiant IKE ;
- `ike-version 1` et `mode aggressive` : c'est le mode d'échange des clients nomades en IKEv1 ; le client se présente dès le premier message, ce qui permet au FortiGate de choisir la bonne phase 1 sans connaître son adresse ;
- `xauthtype auto` et `authusrgrp "GRP-Teletravailleurs"` : après le secret partagé, le FortiGate demande **l'identifiant et le mot de passe** de la personne (l'*XAuth*), et n'admet que les membres du groupe ;
- `mode-cfg enable` : le FortiGate attribue une adresse au client ;
- `ipv4-start-ip` / `ipv4-end-ip` : la plage `192.168.200.10-50`, à part de tous nos autres réseaux ;
- `ipv4-split-include "LAN-Postes"` : on annonce au client **uniquement** les réseaux à joindre par le tunnel (voir plus bas) ;
- `ipv4-dns-server1` : le serveur DNS que le client utilisera tant que le tunnel est monté.

::: warning
Le FortiGate n'admet que ce qu'il déclare. Un client qui se présente en mode principal (`main`) au lieu du mode agressif, ou en IKEv2, ne reçoit **aucune réponse** : il réessaie, puis abandonne. Un client qui ne fait pas d'XAuth est refusé. Quand un télétravailleur « n'arrive pas à se connecter », c'est la première chose à comparer.
:::

::: warning
Le mode agressif a une faiblesse connue : avec une clé partagée par tout le groupe, l'identité circule en clair et un attaquant qui capture l'échange peut tenter de deviner la clé hors ligne. C'est pourquoi la clé de groupe doit être longue, et pourquoi l'XAuth (un mot de passe **par personne**) n'est pas optionnelle. En production, on préfère aujourd'hui IKEv2 avec une authentification EAP ou des certificats.
:::

Remarquez aussi la politique 30 : elle autorise `NET-VPN-Clients` vers `LAN-Postes`, **et** exige l'appartenance au groupe (`set groups`). Deux protections superposées : il faut avoir réussi à monter le tunnel **et** être la bonne personne.

### Le client se connecte

Sur le portable, on installe strongSwan. Le paquet n'est pas présent d'origine sur Ubuntu :

{{step:ch16-installer}}

La configuration tient en deux fichiers. `/etc/ipsec.conf` décrit la connexion, `/etc/ipsec.secrets` contient les secrets — c'est pour cela que ce second fichier n'est lisible que par `root`. On ajoute la connexion `siege`, puis on demande à strongSwan de **recharger** sa configuration : il ne relit pas le fichier tout seul.

{{step:ch16-ipsec-conf}}

Chaque ligne répond à un paramètre du FortiGate :

| `ipsec.conf` | Rôle | Côté FortiGate |
|--------------|------|----------------|
| `keyexchange=ikev1`, `aggressive=yes` | IKEv1 en mode agressif | `ike-version 1`, `mode aggressive` |
| `left=%defaultroute` | sortir par la route par défaut, quelle que soit l'adresse du jour | `type dynamic` |
| `leftauth=psk`, `rightauth=psk` | le secret partagé du groupe, dans `ipsec.secrets` | `psksecret` |
| `leftauth2=xauth`, `xauth_identity=marie.durand` | puis l'identifiant et le mot de passe de Marie | `xauthtype auto`, `authusrgrp` |
| `leftsourceip=%config` | demander une adresse au FortiGate | `mode-cfg enable` et la plage |
| `right=203.0.113.2` | l'adresse publique de l'agence | `interface "wan1"` |
| `rightsubnet=192.168.10.0/24` | ce qu'on veut joindre par le tunnel | `ipv4-split-include` |
| `ike=…`, `esp=…` | les mêmes algorithmes, le `!` interdisant tout autre choix | `proposal`, `dhgrp`, `pfs` |

`ipsec statusall` confirme que la connexion est chargée, avec ses deux tours d'authentification : le secret partagé, puis l'XAuth. Il ne reste qu'à monter le tunnel :

{{step:ch16-client}}

Chaque ligne raconte une étape : la phase 1 en mode agressif et la proposition retenue, l'authentification XAuth de Marie, l'adresse DNS et l'**adresse virtuelle** reçues du FortiGate, enfin la phase 2 (`CHILD_SA`) avec ses deux SPI et ses sélecteurs : `192.168.200.10/32 === 192.168.10.0/24`.

L'adresse reçue est posée sur l'interface du portable, en `/32`, à côté de son adresse publique. Elle est prise dans la plage que nous avons définie :

{{step:ch16-adresse-recue}}

Côté `FGT-01`, la liste des passerelles IKE nomme le client et son adresse :

{{step:ch16-clients-connectes}}

`VPN-Teletravail_0` est la première connexion ouverte par le tunnel `VPN-Teletravail` ; un second télétravailleur apparaîtrait sous le nom `VPN-Teletravail_1`. La ligne `addr:` donne les deux bouts, celui du pare-feu et celui du portable. Et `xauth-user: marie.durand` prouve que c'est bien **elle** qui est connectée, pas seulement un poste qui connaît le secret. Et maintenant la preuve par le ping : le portable joint un poste du LAN.

{{step:ch16-ping-lan}}

### Split tunneling : tout le trafic ou seulement le nôtre ?

Que se passe-t-il quand Marie ouvre un site web ? Deux choix possibles :

- **Tunnel complet** : *tout* son trafic passe par l'agence, y compris la vidéo de ses enfants. L'entreprise voit et contrôle tout, mais la liaison est chargée.
- **Split tunneling** : seul le trafic **vers les réseaux de l'entreprise** passe par le tunnel ; le reste sort directement par la connexion de Marie.

Nous avons choisi le second (`ipv4-split-include`). Les tables de routage du portable le montrent :

{{step:ch16-routes-split}}

La route par défaut n'a pas bougé : elle sort toujours vers l'opérateur, `203.0.113.9`. strongSwan a ajouté une **règle** (`220: from all lookup 220`) qui fait consulter une table à part, la table 220, avant la table principale ; elle ne contient qu'une route, celle du LAN de l'agence, avec comme adresse source l'adresse virtuelle. Tout ce qui part vers `192.168.10.0/24` sort donc avec `192.168.200.10` et est chiffré ; le reste ne passe pas par le tunnel.

::: warning
Le split tunneling soulage la liaison, mais il a un coût de sécurité : le poste de Marie est à la fois sur le réseau de l'agence **et** directement sur Internet, hors de la protection du pare-feu. S'il est compromis, il devient un pont vers l'intérieur. Les politiques d'entreprise strictes exigent le tunnel complet. C'est un compromis, à documenter et à faire valider.
:::

### Fermer le tunnel

Quand Marie a fini sa journée, elle ferme le tunnel. L'adresse virtuelle, la route de la table 220 et le serveur DNS disparaissent avec lui :

{{step:ch16-deconnexion}}

### Et sous Windows ? Le client intégré

Marie n'est pas la seule à travailler de chez elle. Paul Martin, chargé de clientèle, a reçu un portable **Windows**, `PORTABLE-WIN`, branché chez le même fournisseur d'accès. Bonne nouvelle : Windows contient un client VPN IPsec, il n'y a **rien à installer**. Mauvaise nouvelle : il ne parle pas la même langue que strongSwan tel que nous l'avons configuré.

| | Marie (strongSwan) | Paul (client Windows) |
|---|---|---|
| Version d'IKE | IKEv1, mode agressif | **IKEv2** |
| Comment le FortiGate prouve son identité | le secret partagé du groupe | un **certificat** |
| Comment la personne prouve la sienne | XAuth (identifiant, mot de passe) | **EAP-MSCHAPv2** (identifiant, mot de passe) |

Le client de Windows ne sait pas faire d'IKEv1 agressif avec XAuth : nous allons donc créer une **seconde** phase 1 dial-up, en IKEv2, à côté de celle de Marie. Et surtout, il exige que le serveur présente un **certificat** en lequel il a confiance. C'est la vraie nouveauté de cette section.

Le poste de Paul a son adresse publique, et il joint déjà l'agence en clair :

{{step:ch16w-poste}}

(Les adaptateurs `Ethernet 1` à `3` sont les autres prises de la machine, sans câble.)

### Pourquoi un certificat ?

Avec un secret partagé, tout le monde dans le groupe connaît le secret. Si un portable est volé ou si un ancien salarié l'a noté, un attaquant peut monter un faux « FortiGate » sur un point d'accès Wi-Fi d'hôtel, recevoir la connexion de Paul, et lui demander poliment son mot de passe. Windows refuse ce risque : avant de donner quoi que ce soit, il veut une **preuve** que la machine en face est bien l'agence.

Cette preuve, c'est un **certificat** : un petit document qui dit « la clé publique que voici appartient à `203.0.113.2` », **signé** par une **autorité de certification** (une *CA*). C'est exactement le principe de la carte d'identité : la préfecture (l'autorité) atteste que la photo (la clé) correspond au nom. Pour vérifier une carte d'identité, il faut faire confiance à la préfecture ; pour vérifier un certificat, il faut faire confiance à l'autorité qui l'a signé.

| Élément | Où il vit | Rôle |
|---------|-----------|------|
| la clé **privée** du FortiGate | sur le FortiGate, et nulle part ailleurs | signer les échanges : seul le vrai FortiGate peut le faire |
| la **demande** de certificat (*CSR*) | voyage du FortiGate vers l'autorité | contient la clé publique et le nom à certifier |
| le **certificat** du FortiGate | sur le FortiGate | présenté à chaque client |
| le certificat de l'**autorité** | sur chaque poste client | permet de vérifier la signature du certificat |
| la clé privée de l'**autorité** | dans un coffre | signer les certificats : c'est le bien le plus précieux de tous |

Une entreprise achète parfois ses certificats à une autorité publique (celles que Windows connaît déjà). Pour un usage interne, on monte souvent **sa propre autorité**. C'est ce que nous allons faire, sur le poste d'administration.

### Un serveur TFTP pour échanger des fichiers avec le FortiGate

Le FortiGate doit envoyer sa demande de certificat à l'autorité, puis recevoir le certificat signé. Il sait le faire par **TFTP** (*Trivial File Transfer Protocol*), un protocole de transfert de fichiers minimaliste, sans authentification, sur UDP 69. Le poste d'administration fera le serveur : sous Ubuntu, le plus courant est `tftpd-hpa`.

{{step:ch16w-tftp}}

Le serveur sert le répertoire `/srv/tftp`, sous l'identité d'un utilisateur système `tftp`. L'option `--secure` l'enferme dans ce répertoire : un client ne peut pas demander `../../etc/shadow`. Nous avons ajouté `--create` : par défaut, `tftpd-hpa` **refuse de créer** un fichier qui n'existe pas encore. C'est une protection volontaire, puisque TFTP n'a aucune authentification ; nous la levons parce que le FortiGate doit déposer des fichiers nouveaux, et nous réservons ce serveur au réseau d'administration.

::: warning
TFTP ne chiffre rien et n'authentifie personne. On ne l'ouvre que sur un réseau de confiance, jamais depuis Internet. Nous ne lui confierons que des fichiers publics (une demande de certificat, un certificat) : la clé privée du FortiGate, elle, ne quittera jamais le boîtier.
:::

### L'autorité de certification de la Caisse

Créons l'autorité. Deux commandes `openssl` suffisent : la première fabrique la clé privée de l'autorité, la seconde fabrique son certificat, **auto-signé** (une autorité racine se certifie elle-même : c'est pour cela qu'il faut la déclarer explicitement « de confiance »).

{{step:ch16w-autorite}}

- `genrsa -out brumevent-ca.key 2048` : une clé RSA de 2048 bits ;
- `req -x509 -new` : un certificat (et non une simple demande), signé avec cette clé ;
- `-days 3650` : valable dix ans, la durée habituelle d'une autorité racine ;
- `-subj` : le nom de l'autorité, `Brumevent Root CA`. Le sujet (*subject*) et l'émetteur (*issuer*) sont identiques : c'est la signature d'une autorité racine.

::: warning
La clé `brumevent-ca.key` permet de fabriquer un certificat valable pour **n'importe quel** nom, auquel tous les postes de la Caisse feraient confiance. En production, elle vit hors ligne (dans un coffre, sur une machine débranchée du réseau, ou dans un boîtier spécialisé, un *HSM*). La laisser sur un poste connecté, comme ici, est un constat d'audit majeur.
:::

### Le FortiGate demande son certificat

C'est le FortiGate qui fabrique **sa propre** clé privée et la **demande** de certificat qui va avec. On le fait avec `execute vpn certificate local generate`, puis on exporte la demande vers le serveur TFTP :

{{step:ch16w-demande}}

Les arguments, dans l'ordre : le type de clé (`rsa`), le nom du certificat dans le FortiGate (`FGT-VPN`), la taille de la clé, puis le **sujet** : `203.0.113.2`. Ce n'est pas un hasard : Windows vérifie que le nom inscrit dans le certificat correspond à l'adresse qu'il appelle. Suivent le pays, la région, la ville, l'organisation et le service.

Sur le poste d'administration, l'autorité vérifie la demande, puis la **signe** :

{{step:ch16w-signature}}

`openssl x509 -req` transforme la demande en certificat signé par l'autorité (`-CA`, `-CAkey`), valable 825 jours. `openssl verify` contrôle la chaîne : le certificat du FortiGate a bien été émis par notre autorité. On dépose aussi le certificat de l'autorité dans `/srv/tftp`.

Le FortiGate récupère son certificat signé, puis celui de l'autorité :

{{step:ch16w-import}}

Le FortiGate rapproche le certificat signé de la demande qu'il avait gardée en attente : la clé privée correspondante ne l'a jamais quitté. Le certificat de l'autorité, lui, est rangé parmi les autorités connues sous le nom `CA_Cert_1`.

### La phase 1 IKEv2 et l'utilisateur de Paul

Paul a besoin d'un compte, et il rejoint le groupe des télétravailleurs. Remarquez `append member` : `set member` **remplacerait** la liste et chasserait Marie du groupe.

{{step:ch16w-utilisateur}}

Puis la seconde phase 1 dial-up, sa phase 2 et sa politique :

{{step:ch16w-phase1}}

Par rapport à `VPN-Teletravail`, les différences sont :

- `ike-version 2` : le client de Windows ne parle qu'IKEv2 ; il n'y a plus de « mode agressif » ;
- `authmethod signature` et `certificate "FGT-VPN"` : le FortiGate prouve son identité avec son certificat, plus de secret partagé ;
- `eap enable` et `eap-identity send-request` : la personne s'authentifie par **EAP**. Le FortiGate lui demande son identifiant, puis vérifie son mot de passe par l'échange MSCHAPv2, sans que le mot de passe circule en clair ;
- `authusrgrp "GRP-Teletravailleurs"` : seuls les membres du groupe sont admis ;
- une plage d'adresses à part, `192.168.201.10-50`, pour reconnaître d'un coup d'œil les clients Windows dans les journaux.

La politique 31 est la jumelle de la politique 30 : `NET-VPN-Nomades` vers `LAN-Postes`, réservée au groupe.

::: info
Deux phases 1 dial-up sur la même interface `wan1`, est-ce un problème ? Non : à l'arrivée d'un client, le FortiGate choisit la phase 1 qui correspond à ce qu'il propose. Un client IKEv1 agressif tombe sur `VPN-Teletravail`, un client IKEv2 avec EAP sur `VPN-Nomades`, et chacun reçoit une adresse de **sa** plage.
:::

### Le profil VPN de Windows

Sur le portable de Paul, une connexion VPN se déclare avec `Add-VpnConnection`. Nous l'appelons `Siege`, comme celle de Marie :

{{step:ch16w-profil}}

- `-TunnelType Ikev2 -AuthenticationMethod Eap` : IKEv2, avec EAP pour la personne ;
- `-SplitTunneling` et `Add-VpnConnectionRoute` : seul le LAN de l'agence, `192.168.10.0/24`, passera par le tunnel, comme pour Marie ;
- `Set-VpnConnectionIPsecConfiguration` : les algorithmes. **Ne sautez pas cette ligne.** Sans elle, Windows propose par défaut 3DES, SHA-1 et le groupe Diffie-Hellman 2, des algorithmes dépassés que notre FortiGate refuse.

| Windows | Rôle | Côté FortiGate |
|---------|------|----------------|
| `-EncryptionMethod AES256`, `-IntegrityCheckMethod SHA256`, `-DHGroup Group14` | la phase 1 | `proposal aes256-sha256`, `dhgrp 14` |
| `-CipherTransformConstants AES256`, `-AuthenticationTransformConstants SHA256128` | la phase 2 | `proposal aes256-sha256` (phase 2) |
| `-PfsGroup PFS2048` | le PFS en phase 2 | `pfs enable`, `dhgrp 14` |

### Un premier essai… raté

Essayons tout de suite. `rasdial` est la commande qui compose une connexion :

{{step:ch16w-echec}}

::: error
`Remote Access error 13801 - IKE authentication credentials are unacceptable.` Windows a reçu le certificat du FortiGate et ne peut pas le vérifier : il ne connaît pas l'autorité qui l'a signé. Il refuse de continuer, et c'est exactement ce qu'on attend de lui. C'est l'erreur la plus fréquente avec le client intégré de Windows.
:::

Remarquez l'ordre : Paul a tapé son mot de passe, mais celui-ci n'a pas quitté le portable. Windows vérifie **d'abord** le serveur, et ne confie rien à une machine en qui il n'a pas confiance.

### Faire confiance à l'autorité

Il faut installer le certificat de l'autorité sur le portable. En entreprise, c'est le rôle d'une stratégie de groupe ou d'un outil de gestion des postes ; ici, nous allons le **publier** sur le serveur web de l'agence, déjà accessible depuis Internet par la VIP du chapitre 8, et Paul le téléchargera.

Le poste d'administration doit d'abord pouvoir déposer un fichier sur le serveur web. On ajoute SSH aux services autorisés de l'administration vers la DMZ (`append` ajoute une valeur à une liste sans effacer les autres), et on crée sur le serveur un compte de publication, propriétaire du répertoire du site :

{{step:ch16w-ssh-dmz}}

{{step:ch16w-compte-web}}

Puis on publie le certificat de l'autorité avec `scp` (la copie de fichiers par SSH) :

{{step:ch16w-publication}}

À la première connexion, `scp` montre l'empreinte de la clé du serveur et demande confirmation (répondez `yes`), puis il demande le mot de passe de `webmaster` (rien ne s'affiche quand on le tape). Le fichier est maintenant servi par le site :

{{step:ch16w-publiee}}

::: info
On ne publie que le **certificat** de l'autorité : il est public par nature, il ne permet que de **vérifier**. La clé privée de l'autorité ne quitte jamais `/root/pki`.
:::

Sur le portable de Paul, on télécharge le certificat avec `Invoke-WebRequest`, puis on l'installe dans le magasin des **autorités racines de confiance** de la machine :

{{step:ch16w-confiance}}

`Import-Certificate` affiche l'empreinte (*thumbprint*) et le début du sujet du certificat installé. Avant d'installer un certificat racine, on compare toujours son empreinte avec celle que donne l'administrateur par un autre canal (téléphone, courrier) : installer une fausse autorité, c'est accepter tous les faux serveurs qu'elle signera.

### Paul se connecte

Deuxième essai :

{{step:ch16w-connexion}}

Les trois étapes s'enchaînent : la connexion IKEv2, la vérification de l'identifiant et du mot de passe (EAP), puis l'enregistrement sur le réseau, c'est-à-dire la réception d'une adresse. Windows crée une carte réseau virtuelle, `PPP adapter Siege`, qui porte l'adresse reçue :

{{step:ch16w-adresse}}

Côté FortiGate, `VPN-Nomades` nomme l'utilisateur et l'adresse qu'il a reçue, prise dans **sa** plage :

{{step:ch16w-passerelle}}

Et la preuve par le ping, avec la table de routage de Windows :

{{step:ch16w-ping}}

La route `192.168.10.0/24` passe par l'adresse du tunnel, `192.168.201.10` ; la route par défaut sort toujours vers l'opérateur, `203.0.113.13` : c'est le split tunneling. Une route vers l'adresse de l'agence elle-même, `203.0.113.2`, garantit que les paquets chiffrés, eux, sortent bien par la carte physique.

### Raccrocher

`rasdial /disconnect` ferme le tunnel :

{{step:ch16w-deconnexion}}

Côté FortiGate, l'adresse de Paul est rendue à la plage, et la liste des connexions de ce tunnel est vide :

{{step:ch16w-liberee}}

À ce stade, le laboratoire est dans l'état du point de contrôle `04-vpn-ipsec.json`. Gardez-le : les chapitres 17 et 18 en repartent tous les deux.

### Exercices

1. Marie quitte l'entreprise ce soir. Que faites-vous sur le FortiGate ? Et si son accès reposait uniquement sur la clé partagée du groupe ?
2. La direction hésite entre le tunnel complet et le *split tunneling*. Donnez un argument pour chacun.
3. Windows affiche l'erreur 13801. Sur quelle machine corrigez-vous, et quoi ?

::: summary
- Un **accès distant** (dial-up) se monte avec `type dynamic` : le FortiGate attend des clients dont il ne connaît pas l'adresse.
- Le **mode config** attribue une adresse au client ; l'**XAuth** authentifie la personne (identifiant, mot de passe, appartenance à un groupe).
- Les droits se donnent à un **groupe** d'utilisateurs, et la politique exige cette appartenance.
- Le **split tunneling** n'envoie dans le tunnel que les réseaux de l'entreprise ; c'est plus léger et moins sûr que le tunnel complet.
- `diagnose vpn ike gateway list` montre qui est connecté et quelle adresse il a reçue.
- Le client doit parler **exactement** ce que le FortiGate déclare : version d'IKE, mode d'échange, XAuth. Sinon il n'obtient pas de réponse, ou il est refusé.
- Le client intégré de **Windows** parle **IKEv2** : le FortiGate y prouve son identité par un **certificat**, la personne la sienne par **EAP**.
- Un certificat ne vaut que par l'**autorité** qui l'a signé : sans elle dans le magasin racine du poste, Windows refuse (erreur 13801).
:::
