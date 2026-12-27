## Par la porte du web : le SSL-VPN

Il est neuf heures du matin. Marie est à l'hôtel, en déplacement, elle a une présentation à finir, et le tunnel qui marchait si bien chez elle ne monte plus. Rien n'a changé sur son portable, rien n'a changé sur le pare-feu. Et pourtant…

Dans ce chapitre, nous allons trouver ce qui bloque, ouvrir à Marie un second chemin, le **SSL-VPN**, puis regarder en face ce que ce chemin coûte. Car c'est l'un des accès les plus pratiques du FortiGate, et l'un des plus attaqués.

::: info
Ce chapitre part du point de contrôle `04-vpn-ipsec.json`. C'est une **parenthèse** : à la fin, vous exporterez un laboratoire à part, et le chapitre 18 repartira, lui aussi, de `04-vpn-ipsec.json`.
:::

### Le Wi-Fi de l'hôtel

Beaucoup de réseaux publics ne laissent passer que le nécessaire pour naviguer : HTTP (TCP 80), HTTPS (TCP 443), et c'est tout. Reproduisons cela chez l'opérateur, avec une liste de contrôle d'accès (*ACL*) sur le routeur `R-ISP`, qui ne vise que le portable de Marie :

{{step:sslvpn-wifi-hotel}}

Les lignes se lisent dans l'ordre : le web passe, le ping passe, **tout le reste** de ce que Marie envoie est jeté, et les autres clients de l'opérateur ne sont pas concernés.

Marie essaie de se connecter :

{{step:sslvpn-ipsec-bloque}}

Le ping répond : l'agence est donc bien joignable. Mais strongSwan envoie son premier message, attend, le renvoie cinq fois, recommence tout deux fois, et abandonne.

::: error
`giving up after 5 retransmits`, puis `peer not responding` : le client n'a reçu **aucune** réponse. Ce n'est pas un mauvais mot de passe (il y aurait un refus), ni un désaccord sur les algorithmes. Soit le FortiGate se tait, soit quelqu'un, en chemin, jette les paquets.
:::

Ici, nous pouvons regarder le « quelqu'un » :

{{step:sslvpn-preuve-blocage}}

La ligne `deny` a compté les messages de Marie. IKE utilise **UDP 500** (et UDP 4500), et l'hôtel n'en veut pas. Personne n'est en panne : le chemin est simplement fermé.

### L'idée : se déguiser en site web

Le port TCP 443, lui, est ouvert partout, sans quoi personne ne pourrait lire ses courriels. D'où l'idée du **SSL-VPN** : faire voyager le trafic de l'entreprise à l'intérieur d'une banale connexion HTTPS.

| | VPN IPsec (chapitre 16) | SSL-VPN |
|---|---|---|
| Transport | UDP 500 et 4500 | **TCP 443** |
| Chiffrement | ESP | **TLS**, comme un site web |
| Passe dans un hôtel | pas toujours | presque toujours |
| Vu de l'extérieur | un VPN | une page web |
| Ce qu'on expose sur Internet | un service qui ne répond qu'aux clients IKE | **une page de connexion**, visible de tous |

Relisez la dernière ligne : tout l'avantage et tout l'inconvénient du SSL-VPN y sont.

::: question
**On dit « SSL » ou « TLS » ?** SSL est l'ancêtre, abandonné depuis longtemps ; c'est bien TLS qui travaille. Mais le nom est resté dans les menus, comme on « raccroche » un téléphone qui n'a plus de crochet.
:::

Il existe deux façons de s'en servir. Le mode **web** affiche un portail dans le navigateur, avec des liens vers quelques applications internes. Le mode **tunnel** installe une vraie carte réseau virtuelle sur le poste, comme IPsec. C'est celui-ci qu'il faut à Marie.

### Avant d'aller plus loin : une technologie en fin de vie

::: warning
Notre FortiGate est en **7.6.2**. À partir de FortiOS **7.6.3**, le mode tunnel du SSL-VPN **n'existe plus** : ni dans l'interface graphique, ni en ligne de commande, et la mise à jour **ne convertit pas** la configuration. Fortinet demande de passer à IPsec, que les versions récentes savent faire circuler sur TCP 443. Quiconque met son boîtier à jour sans avoir préparé la migration coupe tous ses télétravailleurs.
:::

Alors pourquoi l'apprendre ? Parce que des milliers de pare-feu en service l'utilisent encore, parce que vous devrez les administrer, les auditer… et les migrer. On migre mal ce qu'on ne comprend pas.

### Le portail et les adresses

Comme pour les clients IPsec, chaque client recevra une adresse. Nous lui réservons une plage à part, `192.168.202.10-50`. Le **portail**, lui, décrit ce qu'on offre au client une fois connecté :

{{step:sslvpn-objets}}

- `full-access` est un portail fourni d'origine ; nous l'adaptons (la version d'évaluation que nous utilisons n'en admet qu'un seul) ;
- `tunnel-mode enable`, `web-mode disable` : le tunnel, et rien d'autre. On n'ouvre pas un portail web dont personne n'a besoin ;
- `ip-pools` : la plage d'adresses à distribuer ;
- `split-tunneling` et `split-tunneling-routing-address "LAN-Postes"` : seul le trafic vers les postes de l'agence passe par le tunnel, avec les mêmes avantages et le même risque qu'au chapitre 16 ;
- `dns-server1`, `dns-suffix` : le DNS de l'agence, et le domaine à essayer quand Marie tape un nom court.

Dans ce que rend `show`, `web-mode` et `split-tunneling` ont disparu : ils ont repris leur valeur par défaut, et `show` n'affiche que les écarts.

### Le service lui-même

{{step:sslvpn-reglages}}

- `servercert "FGT-VPN"` : le certificat que notre autorité a signé au chapitre 16. Il va resservir tel quel ;
- `port 443` : tout l'intérêt de l'opération ;
- `source-interface "wan1"` : le service n'écoute que du côté d'Internet ;
- `source-address "all"` : il répond à la terre entière, pour l'instant ;
- `authentication-rule` : les membres de `GRP-Teletravailleurs` arrivent sur le portail `full-access`. C'est le groupe du chapitre 16 : Marie et Paul gardent leur mot de passe ;
- `default-portal` : le portail de ceux qu'aucune règle ne nomme mais qu'une politique autorise.

Et l'avertissement ? L'interface d'administration du FortiGate utilise **aussi** le port 443. Quand les deux services se trouvent sur la même interface, il faut un gagnant : c'est le SSL-VPN (option `port-precedence`, active par défaut), et l'administration n'y est plus joignable. Chez nous, `wan1` n'autorise pas l'administration depuis le chapitre 4, et c'est très bien ainsi : aucun conflit.

::: info
Notre VIP du chapitre 8 publie déjà le site web de l'agence sur la même adresse, `203.0.113.2`. Pas de conflit non plus : elle ne prend que le port **80**. Si elle prenait aussi le 443, elle l'emporterait, et le SSL-VPN ne verrait jamais personne.
:::

Il manque encore l'essentiel. Un tunnel monté n'autorise **rien** ; seule une politique le fait :

{{step:sslvpn-politique}}

Le trafic des clients entre dans le pare-feu par une interface virtuelle, `ssl.root` (`root` est le nom de notre VDOM). Pour le reste, c'est la jumelle des politiques 30 et 31, avec le groupe exigé.

### Le client : openfortivpn

En entreprise, Marie utiliserait **FortiClient**, le client de Fortinet. Sous Linux, il existe un équivalent libre, **openfortivpn**, qui parle le même langage :

{{step:sslvpn-installer}}

Remarquez le paquet `ppp`, installé au passage. À l'intérieur du TLS, le FortiGate et le client parlent **PPP**, le protocole des modems d'autrefois : il sait négocier une adresse et transporter des paquets IP d'un point à un autre. On fait du neuf avec du solide.

Premier essai :

{{step:sslvpn-inconnu}}

::: error
`Gateway certificate validation failed` : c'est la même situation que l'erreur 13801 de Windows. Le client a bien reçu un certificat, signé par `Brumevent Root CA`, mais il ne connaît pas cette autorité. Il raccroche **avant** d'envoyer le mot de passe.
:::

Le programme propose une solution toute prête : ajouter `trusted-cert` et l'empreinte affichée. C'est tentant… et c'est un piège. Dans un hôtel, rien ne prouve que cette empreinte soit celle de notre pare-feu. Si un pirate s'est glissé au milieu, c'est la **sienne** que vous recopiez. Et le jour où le certificat sera renouvelé, tout s'arrêtera.

La bonne solution est la même que pour Paul : faire confiance à l'**autorité**, dont le certificat est publié sur le site de l'agence.

{{step:sslvpn-autorite}}

::: warning
Ce fichier vient d'être téléchargé en HTTP, donc sans aucune protection. L'empreinte affichée doit être comparée avec celle que donne l'informatique **par un autre canal** : une carte plastifiée dans la sacoche, un appel. C'est cette comparaison qui fait la sécurité, pas le téléchargement.
:::

Et puisque `openfortivpn` déconseille, à juste titre, d'écrire un mot de passe sur la ligne de commande (il resterait dans l'historique et serait visible dans la liste des processus), rangeons tout dans un fichier que seul `root` peut lire :

{{step:sslvpn-profil}}

### Marie se connecte

Le paquet fournit un service systemd par profil : `openfortivpn@agence` lit `/etc/openfortivpn/agence.conf`.

{{step:sslvpn-connexion}}

Le journal raconte toute l'histoire : la connexion TLS, l'authentification, l'attribution d'un VPN, puis la négociation PPP, l'adresse reçue, les routes et le DNS. Regardons le résultat sur le poste :

{{step:sslvpn-interface}}

Trois routes méritent un arrêt :

- `192.168.10.0/24 dev ppp0` : l'agence passe par le tunnel ;
- `203.0.113.2 via 203.0.113.9 dev eth0` : l'adresse publique du FortiGate, elle, passe par la vraie carte. Sans cette route, un tunnel complet essaierait de se faire passer… à l'intérieur de lui-même ;
- `default` n'a pas bougé : c'est le *split tunneling*.

L'instant de vérité :

{{step:sslvpn-ping}}

Marie travaille, et le Wi-Fi de l'hôtel n'y a vu que du web :

{{step:sslvpn-un-seul-port}}

Une seule connexion, vers le port 443. Tout est dedans.

### Vu du FortiGate

{{step:sslvpn-moniteur}}

Le premier tableau montre **qui** est authentifié et depuis quelle adresse publique ; le second, le tunnel, avec les octets échangés et l'adresse attribuée. Et le pare-feu a ajouté une route vers cette adresse par `ssl.root`, qui disparaîtra avec la session.

Le journal garde la trace des deux moments, l'authentification puis le tunnel :

{{step:sslvpn-journal}}

::: audit
La seconde ligne est celle que recherche un enquêteur. Elle relie quatre choses : une **personne** (`user`), une adresse **publique** (`remip`), une adresse **interne** (`tunnelip`) et une **heure**. Si un poste du LAN a été visité depuis `192.168.202.10` hier à neuf heures, c'est cette ligne, et elle seule, qui dit que c'était Marie. Vérifiez qu'elle est conservée assez longtemps, et ailleurs que sur le pare-feu.
:::

### La page que tout le monde voit

Notre page de connexion est désormais ouverte à Internet. Dans la vraie vie, les robots la trouvent en quelques heures et commencent à essayer des mots de passe. Jouons le robot, depuis le portable de Marie :

{{step:sslvpn-force-brute}}

Lisez bien la troisième tentative : elle utilise le fichier, donc le **bon** mot de passe. Et elle échoue. Après deux erreurs, le FortiGate bloque l'adresse d'où elles viennent pendant soixante secondes, sans le dire. C'est volontaire : prévenir le robot qu'il est bloqué lui apprendrait quelque chose.

::: question
**Marie s'est trompée deux fois, et maintenant même le bon mot de passe est refusé. Que lui dire ?** D'attendre une minute. C'est l'un des appels les plus fréquents au support, et la réponse se trouve dans le journal, pas dans son mot de passe.
:::

{{step:sslvpn-journal-echecs}}

Trois lignes de niveau `alert`, avec le nom essayé et l'adresse d'origine. Beaucoup de noms différents depuis une même adresse, ou un même nom depuis vingt pays : les deux méritent une alerte automatique, comme celles que nous construirons au chapitre 31.

### Réduire la surface

On ne peut pas cacher la page, mais on peut la rendre bien moins accueillante :

{{step:sslvpn-durcir}}

- `source-address` avec `source-address-negate enable` se lit à l'envers : « tout le monde, **sauf** ce réseau ». Ici, nous écartons un hébergeur d'où ne vient jamais aucun employé. En production, on y met souvent des listes d'adresses malveillantes ou des pays entiers ;
- `login-attempt-limit 3` et `login-block-time 600` : trois essais, puis dix minutes de silence. Le robot passe de milliers d'essais par heure à une poignée ;
- `idle-timeout 900` : un quart d'heure sans trafic, et la session se ferme ;
- `auth-timeout 28800` : au bout de huit heures, on se réidentifie, même si l'on travaille.

Vérifions depuis le réseau écarté :

{{step:sslvpn-origine-refusee}}

Code 28 : délai dépassé. Pas de refus, pas de page, pas même la preuve qu'un service existe. Marie, elle, peut revenir une fois son blocage terminé :

{{step:sslvpn-reconnexion}}

Et si l'on apprend, en fin de journée, que le portable vient d'être volé ? On n'attend pas :

{{step:sslvpn-raccrocher}}

Le numéro à donner est celui de la colonne `Index`. Sur le portable, tout s'éteint aussitôt, interface, routes et DNS compris :

{{step:sslvpn-raccroche}}

::: warning
Raccrocher ne suffit pas : le mot de passe est dans le fichier du portable, et le voleur peut se reconnecter dans la minute. Il faut aussi désactiver le compte (`set status disable` dans `config user local`), et **dans cet ordre** : le compte d'abord, le tunnel ensuite.
:::

### Ce que l'auditeur doit savoir

Le SSL-VPN de FortiOS a connu plusieurs failles critiques, exploitables **sans mot de passe** et réellement exploitées par des attaquants : CVE-2018-13379, CVE-2022-42475, CVE-2023-27997, CVE-2024-21762. Aucun des réglages ci-dessus ne protège contre une faille du service lui-même. Seules deux mesures comptent alors : **mettre à jour**, vite, et **ne pas exposer** ce dont on ne se sert pas.

::: audit
Six questions à poser devant un SSL-VPN, avec leur preuve :

1. Sert-il encore ? `get vpn ssl monitor` et le journal des trente derniers jours. Sinon : `set status disable`.
2. Quelle version, et quelle date de mise à jour ? `get system status`.
3. La **migration** est-elle prévue avant le passage en 7.6.3 ? On demande un plan daté, pas une intention.
4. Y a-t-il une **double authentification** ? `show user local` (`two-factor`). Un mot de passe seul, sur une page publique, est un constat **majeur**.
5. Le certificat est-il celui de l'entreprise ? Un `Fortinet_Factory` habitue les utilisateurs à accepter n'importe quoi.
6. Quelles politiques partent de `ssl.root`, et vers quoi ? Un `dstaddr "all"` avec `service "ALL"` offre tout le réseau à qui vole un seul mot de passe.
:::

Appliquez la grille à ce que nous venons de construire. Le certificat est bon, le groupe est exigé, la destination est limitée au LAN. Mais il n'y a pas de double authentification, et notre politique 32 ouvre **tous** les services. En production, nous ne serions pas acceptés tels quels.

À ce stade, le laboratoire est dans l'état du point de contrôle `27-ssl-vpn.json`.

### Exercices

1. Un collègue propose de déplacer le SSL-VPN sur le port 10443 « pour que les robots ne le trouvent pas ». Qu'y gagne-t-on, et qu'y perd Marie ?
2. Marie voit `Tunnel is up and running.`, mais aucun ping ne passe vers l'agence. Citez deux causes possibles sur le FortiGate, et la commande qui permet de vérifier chacune.
3. Le directeur vous demande de mettre le pare-feu en 7.6.4 ce soir, pour corriger une faille. Que lui répondez-vous ?

::: summary
- Certains réseaux ne laissent passer que le web : IPsec (UDP 500 et 4500) y reste sans réponse, le **SSL-VPN** (TCP 443) passe.
- Côté FortiGate, il faut quatre choses : une **plage d'adresses**, un **portail** en mode tunnel, les **réglages** (`config vpn ssl settings`), et une **politique** depuis `ssl.root`.
- Le client vérifie le **certificat** : on installe l'autorité, on ne recopie pas une empreinte lue sur le réseau.
- `get vpn ssl monitor` montre qui est connecté ; `execute vpn sslvpn del-tunnel` raccroche ; le journal relie la personne, l'adresse publique et l'adresse interne.
- Une page de connexion publique sera attaquée : on limite les origines et les essais, on ajoute un second facteur, et on met à jour sans attendre.
- Le mode tunnel **disparaît en FortiOS 7.6.3** : la migration vers IPsec se prépare avant la mise à jour.
:::
