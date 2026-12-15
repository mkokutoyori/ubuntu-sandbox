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

### Un « portable » dans le laboratoire

Le simulateur n'a pas de logiciel client VPN comme FortiClient. Pour jouer le rôle du poste de Marie, nous utilisons le troisième FortiGate du laboratoire, `PORTABLE`, avec exactement les paramètres qu'on saisirait dans un client VPN. D'abord, une connectivité minimale :

{{step:ch16-portable-base}}

### L'utilisateur et son groupe

Pour qu'une personne puisse s'authentifier, elle doit exister. Nous créons un compte local sur le FortiGate, puis un **groupe** qui rassemble les télétravailleurs :

{{step:ch16-utilisateur}}

Pourquoi un groupe ? Parce qu'on autorise rarement des personnes une à une. On écrit « le groupe des télétravailleurs peut accéder au LAN » : le jour où une collègue arrive, on l'ajoute au groupe, sans toucher aux politiques.

### La phase 1 « dial-up » et sa politique

Côté `FGT-01`, la phase 1 change : on ne donne pas d'adresse distante, on dit `type dynamic`, et on précise la plage d'adresses à distribuer :

{{step:ch16-phase1-dialup}}

Les paramètres nouveaux :

- `type dynamic` et `peertype dialup` : on attend des clients quelconques ;
- `mode-cfg enable` : le FortiGate attribue une adresse au client ;
- `authusrgrp "GRP-Teletravailleurs"` : seuls les membres de ce groupe sont admis ;
- `ipv4-start-ip` / `ipv4-end-ip` : la plage `192.168.200.10-50`, à part de tous nos autres réseaux ;
- `ipv4-split-include "LAN-Postes"` : on annonce au client **uniquement** les réseaux à joindre par le tunnel (voir plus bas).

Remarquez aussi la politique 30 : elle autorise `NET-VPN-Clients` vers `LAN-Postes`, **et** exige l'appartenance au groupe (`set groups`). Deux protections superposées : il faut avoir réussi à monter le tunnel **et** être la bonne personne.

### Le client se connecte

Le portable déclare un tunnel vers `FGT-01`, avec l'identifiant et le mot de passe de Marie, puis le monte :

{{step:ch16-client}}

Le client a obtenu son adresse. Elle est prise dans la plage que nous avons définie :

{{step:ch16-adresse-recue}}

À droite, l'interface `VERS-SIEGE`, de type `tunnel`, porte `192.168.200.10`. Côté `FGT-01`, la liste des passerelles IKE nomme le client et son adresse :

{{step:ch16-clients-connectes}}

(`xauth-user: marie.durand` : c'est bien **elle** qui est connectée, pas seulement un poste qui connaît le secret.) Et maintenant la preuve par le ping : le portable joint un poste du LAN.

{{step:ch16-ping-lan}}

### Split tunneling : tout le trafic ou seulement le nôtre ?

Que se passe-t-il quand Marie ouvre un site web ? Deux choix possibles :

- **Tunnel complet** : *tout* son trafic passe par l'agence, y compris la vidéo de ses enfants. L'entreprise voit et contrôle tout, mais la liaison est chargée.
- **Split tunneling** : seul le trafic **vers les réseaux de l'entreprise** passe par le tunnel ; le reste sort directement par la connexion de Marie.

Nous avons choisi le second (`ipv4-split-include`). La table de routage du portable le montre :

{{step:ch16-routes-split}}

La route par défaut (`S*`) n'a pas bougé : elle sort toujours par `wan1`. Seul `192.168.10.0/24` passe par `VERS-SIEGE`.

::: warning
Le split tunneling soulage la liaison, mais il a un coût de sécurité : le poste de Marie est à la fois sur le réseau de l'agence **et** directement sur Internet, hors de la protection du pare-feu. S'il est compromis, il devient un pont vers l'intérieur. Les politiques d'entreprise strictes exigent le tunnel complet. C'est un compromis, à documenter et à faire valider.
:::

::: summary
- Un **accès distant** (dial-up) se monte avec `type dynamic` : le FortiGate attend des clients dont il ne connaît pas l'adresse.
- Le **mode config** attribue une adresse au client ; l'**XAuth** authentifie la personne (identifiant, mot de passe, appartenance à un groupe).
- Les droits se donnent à un **groupe** d'utilisateurs, et la politique exige cette appartenance.
- Le **split tunneling** n'envoie dans le tunnel que les réseaux de l'entreprise ; c'est plus léger et moins sûr que le tunnel complet.
- `diagnose vpn ike gateway list` montre qui est connecté et quelle adresse il a reçue.
:::
