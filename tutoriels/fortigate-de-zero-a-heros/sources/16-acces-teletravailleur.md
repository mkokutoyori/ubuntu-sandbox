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

(`xauth-user: marie.durand` : c'est bien **elle** qui est connectée, pas seulement un poste qui connaît le secret.) Et maintenant la preuve par le ping : le portable joint un poste du LAN.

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

::: summary
- Un **accès distant** (dial-up) se monte avec `type dynamic` : le FortiGate attend des clients dont il ne connaît pas l'adresse.
- Le **mode config** attribue une adresse au client ; l'**XAuth** authentifie la personne (identifiant, mot de passe, appartenance à un groupe).
- Les droits se donnent à un **groupe** d'utilisateurs, et la politique exige cette appartenance.
- Le **split tunneling** n'envoie dans le tunnel que les réseaux de l'entreprise ; c'est plus léger et moins sûr que le tunnel complet.
- `diagnose vpn ike gateway list` montre qui est connecté et quelle adresse il a reçue.
- Le client doit parler **exactement** ce que le FortiGate déclare : version d'IKE, mode d'échange, XAuth. Sinon il n'obtient pas de réponse, ou il est refusé.
:::
