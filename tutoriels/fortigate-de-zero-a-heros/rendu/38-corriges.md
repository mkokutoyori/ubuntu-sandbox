## Corrigés des exercices

Vous avez cherché ? Vraiment ? Un corrigé lu trop tôt ne vaut rien : c'est l'effort de chercher qui fixe les choses. Si c'est bon, comparez. Votre réponse peut être différente et juste : ce qui compte, c'est que vous sachiez la **défendre**.

Les configurations de ce chapitre ont été essayées dans le laboratoire de leur partie. Les corrigés des TP se trouvent dans les chapitres des TP eux-mêmes.

### Partie 1 — Les fondations

#### Chapitre 3 : la CLI

1. `abort` quitte la table **sans enregistrer** l'objet en cours. Mais si vous avez déjà tapé `next`, l'objet est validé : il faut y revenir (`edit "SERVEUR"`) et corriger chaque réglage, ou le supprimer avec `delete`.
2. `show` ne montre que ce qui **diffère** de la valeur par défaut ; `show full-configuration` montre **tout**. Pour un réglage jamais touché, seul le second le fait apparaître : c'est lui que veut l'auditeur.
3. Vider une table est une intervention technique : `diagnose sys session clear`. Envoyer un ping est une action : `execute ping`. La table de routage est un état : `get router info routing-table all`.

#### Chapitre 4 : adresser le réseau

1. Non. Une passerelle doit se trouver **dans le même réseau** que le poste, sinon il ne sait pas l'atteindre : `192.168.20.1` n'est pas dans `192.168.10.0/24`. Que les deux adresses soient sur le même boîtier n'y change rien.
2. Pour `192.168.20.10`, la route connectée `/24` est la plus précise : `port2`. Pour `192.168.25.10`, seule la route par défaut convient : le paquet part vers l'opérateur, par `wan1`… où il se perdra, car une adresse privée ne se route pas sur Internet.
3. Non : la page de connexion serait offerte au monde entier, et les robots la trouveraient en quelques minutes. À la place : un accès distant (chapitre 16), puis l'administration **depuis l'intérieur** du tunnel, avec un hôte de confiance.

### Partie 2 — Le cœur du pare-feu

#### Chapitre 6 : les objets

1. Une plage, un service à deux protocoles, un planning récurrent :

```
config firewall address
    edit "MAINTENANCE-CLIM"
        set type iprange
        set start-ip 198.51.100.20
        set end-ip 198.51.100.29
    next
end
config firewall service custom
    edit "CLIM-8443"
        set tcp-portrange 8443
        set udp-portrange 5000-5010
    next
end
config firewall schedule recurring
    edit "SAMEDI-MATIN"
        set day saturday
        set start 08:00
        set end 12:00
    next
end
```

2. On ne le supprime pas (FortiOS refuserait, quatre politiques s'en servent) et on ne le laisse pas. On cherche à quoi il sert, on le **renomme** clairement (`rename "test2" to "SRV-WEB-prive"`), et les politiques suivent toutes seules. Si un objet identique existe déjà, on fait pointer les politiques vers lui, puis on supprime le doublon.
3. Parce que sa valeur est décidée par **quelqu'un d'autre** : celui qui tient la zone DNS. Si le nom change d'adresse, votre politique change sans vous, et le poste et le pare-feu peuvent même résoudre deux adresses différentes. On le réserve aux destinations dont on ne maîtrise pas l'adresse.

#### Chapitre 7 : les politiques

1. La politique 2 refuse tout à la comptabilité. L'exception, plus précise, doit être lue **avant** :

```
config firewall address
    edit "SITE-IMPOTS"
        set subnet 198.51.100.10 255.255.255.255
    next
end
config firewall policy
    edit 6
        set name "Compta-vers-Impots"
        set srcintf "port1"
        set dstintf "wan1"
        set srcaddr "PC-COMPTA"
        set dstaddr "SITE-IMPOTS"
        set service "HTTP"
        set schedule "always"
        set action accept
        set nat enable
        set logtraffic all
    next
    move 6 before 2
end
```

2. Soit une politique placée plus haut prend tout son trafic (elle est **masquée**) : on corrige l'ordre. Soit plus personne n'en a besoin : on la désactive (`set status disable`), on attend un mois, et si rien ne se plaint, on la supprime.
3. Non. La décision a été prise à l'ouverture de la **session**, qui vit encore. Pour couper immédiatement, on vide la session concernée, avec un filtre précis (`diagnose sys session filter src …`, puis `diagnose sys session clear`).

#### Chapitre 8 : le NAT

1. Une seconde VIP, sur un autre port de la même adresse, et la politique qui l'autorise. Oublier l'une des deux est l'erreur classique :

```
config firewall vip
    edit "VIP-WEB-TLS"
        set extip 203.0.113.2
        set mappedip "192.168.20.10"
        set extintf "wan1"
        set portforward enable
        set protocol tcp
        set extport 443
        set mappedport 443
    next
end
config firewall policy
    edit 3
        append dstaddr "VIP-WEB-TLS"
        append service "HTTPS"
    next
end
```

2. Par le **port source**, qu'il a traduit lui aussi : chaque conversation sort avec un port différent. La réponse arrive sur ce port, et la table des sessions dit à quel poste la rendre.
3. Le site n'est plus joignable. Pour une politique qui publie un serveur, FortiOS attend l'**objet VIP** en destination : c'est la preuve que la traduction est voulue. Une adresse ordinaire ne correspond pas à du trafic traduit par une VIP.

#### Chapitre 9 : observer

1. On filtre, on déclenche, on lit :

```
diagnose debug reset
diagnose debug flow filter saddr 192.168.10.11
diagnose debug flow filter dport 443
diagnose debug flow show function-name enable
diagnose debug flow trace start 10
diagnose debug enable
```

   Et on termine **toujours** par `diagnose debug reset` : une trace oubliée consomme le processeur du pare-feu.
2. Au-delà du pare-feu. Il a fait son travail, la question est partie ; c'est la **réponse** qui n'arrive pas : panne chez l'opérateur, serveur éteint, ou serveur qui répond par un autre chemin.
3. Les **journaux** : eux seuls se souviennent. `debug flow` et le sniffer ne montrent que ce qui se passe **pendant** qu'on les regarde.

### Partie 3 — Au-delà du filtrage

#### Chapitre 11 : DHCP, DNS, NTP

1. Hors de la plage, c'est même préférable : aucun autre poste ne risque de recevoir cette adresse.

```
config system dhcp server
    edit 1
        config reserved-address
            edit 2
                set ip 192.168.30.60
                set mac 02:00:00:aa:bb:cc
                set description "Imprimante de la salle de reunion"
            next
        end
    next
end
```

2. Le **DNS** : le réseau marche, ce sont les noms qui ne se traduisent pas. On interroge le serveur directement, `dig @192.168.30.1 srv-web.brumevent.local`, puis on vérifie l'adresse du serveur DNS que le DHCP a distribuée au poste.
3. Sur le pare-feu, l'attaquant sort à 17 h 04 ; sur le serveur, il se connecte à 17 h 06 : on croira qu'il est sorti avant d'entrer. Sans heure commune, on ne peut plus établir l'**ordre** des faits, donc plus rien prouver.

#### Chapitre 12 : le contenu

1. `simple` compare l'adresse exacte ; il ne voit pas `poker.jeux.example`. Il faut un joker :

```
config webfilter urlfilter
    edit 1
        config entries
            edit 3
                set url "*.jeux.example"
                set type wildcard
                set action block
            next
        end
    next
end
```

2. Changer l'extension ne le trompe pas, il lit la **signature** du fichier. Mais dans une archive **chiffrée**, il ne voit qu'une archive : le contenu lui est illisible. C'est pourquoi beaucoup d'établissements bloquent les archives chiffrées, ou les mettent en attente.
3. La conversation était ouverte **avant** le profil (videz la session et recommencez) ; ou bien le trafic passe par **une autre politique**, ou en **HTTPS**, où le profil est aveugle sans inspection SSL (chapitre 25). Le journal donne le numéro de la politique : regardez-le d'abord.

### Partie 4 — Relier les sites et les personnes

#### Chapitre 14 : le tunnel

1. Non : un poste qui cherche `192.168.10.20` croit que son voisin de bureau lui répondra et n'interroge jamais sa passerelle. La vraie solution est de **renuméroter** une agence. En attendant, on présente chaque réseau à l'autre sous une adresse d'emprunt, par du NAT à l'entrée du tunnel.
2. Dans la **phase 2** : la phase 1 a réussi, donc le secret et le dialogue sont bons. On compare les propositions et surtout les **sélecteurs**, qui doivent être inversés d'un côté à l'autre.
3. La **route** vers le réseau distant par l'interface du tunnel, et les **politiques**, une par sens. Vérifiez-les des **deux** côtés.

#### Chapitre 16 : le télétravail

1. On désactive son compte (`set status disable` dans `config user local`), on ferme son tunnel s'il est ouvert, et l'on garde le compte quelque temps pour que les journaux restent lisibles. Avec la seule clé du groupe, il faudrait changer la clé de **tout le monde** le soir même : voilà pourquoi on exige une authentification individuelle.
2. Pour le tunnel complet : le poste reste protégé et tracé par le pare-feu de l'entreprise, où qu'il soit. Pour le *split tunneling* : la liaison de l'agence n'est pas encombrée par les vidéos regardées à domicile. Dans une banque, le premier argument l'emporte presque toujours.
3. Sur le **poste** : il ne connaît pas l'autorité qui a signé le certificat du FortiGate. On installe le certificat de l'autorité (jamais sa clé !) dans le magasin racine de l'ordinateur.

#### Chapitre 17 : le SSL-VPN

1. On y gagne un peu de calme dans les journaux, pas de sécurité : un robot qui balaie tous les ports le trouvera quand même. Et l'on y perd la raison d'être du service, car l'hôtel de Marie ne laisse passer que 80 et 443. Changer de port n'est pas un contrôle de sécurité ; le second facteur, lui, en est un.
2. La **politique** depuis `ssl.root` manque, ou exige un groupe dont Marie ne fait pas partie (`show firewall policy`, puis `diagnose debug flow` pour voir le refus) ; ou bien le *split tunneling* n'annonce pas le bon réseau (`show vpn ssl web portal`, et `ip route` sur le poste). Le tunnel et l'autorisation sont deux étapes distinctes.
3. Que la faille doit être corrigée vite, mais que cette version **supprime** le mode tunnel du SSL-VPN : les télétravailleurs seraient coupés demain matin. On vérifie d'abord si un correctif existe dans une version qui le conserve ; en attendant, on réduit l'exposition ou l'on coupe le service ; et l'on avance la migration vers IPsec. C'est au directeur de décider, à condition qu'il connaisse le prix de chaque option.

### Partie 5 — Continuité et routage avancé

#### Chapitre 18 : OSPF

1. Au choix : l'interface n'est pas couverte par `config network`, elle est en `passive-interface`, les **aires** diffèrent, les **temporisations** (Hello et Dead) diffèrent, les masques diffèrent, ou l'authentification ne correspond pas. Le ping ne prouve que l'adressage.
2. La statique, dont la distance administrative est de 10, contre 110 pour OSPF. Pour une route de **secours**, on lui donne une distance supérieure à 110 (par exemple 200) : elle dort tant qu'OSPF fournit la route, et la remplace quand elle disparaît.
3. Le réseau des postes doit être **annoncé**, mais aucun routeur ne s'y trouve. Sans `passive-interface`, le FortiGate y cherche des voisins, et n'importe quel poste pourrait se faire passer pour un routeur et détourner le trafic.

#### Chapitre 19 : le SD-WAN

1. La route statique, non : pour elle, un lien qui répond est un bon lien. Notre règle, oui : la latence dépasse le seuil du **SLA**, le membre A ne tient plus son contrat, et le trafic passe par B.
2. Elle prouve seulement que le câble est branché. Si l'opérateur a une panne **derrière** ce routeur, la sonde reste au vert et Internet est mort. On interroge une adresse **au-delà** de l'opérateur, et plutôt deux qu'une.
3. L'adresse publique change avec l'opérateur. Le serveur d'en face voit arriver, d'une adresse inconnue, la suite d'une conversation qu'il n'a jamais commencée : il la rejette. Une page suivante ouvre une conversation neuve, et passe.

#### Chapitre 20 : la haute disponibilité

1. Chacun croit l'autre mort, et chacun devient **primaire** : deux pare-feu prétendent posséder les mêmes adresses. C'est le ***split-brain***. On s'en protège avec **deux** liens de battement de cœur, sur des câbles et des équipements distincts.
2. Non : la configuration vient du primaire. Une modification faite sur le secondaire désynchronise le cluster, et elle sera écrasée. On administre **le primaire**, toujours.
3. Tout ce qui touche les deux boîtiers à la fois : l'incendie ou l'inondation du local, une coupure électrique sans onduleur, et… une **erreur de configuration**, fidèlement synchronisée en une seconde.
4. Le ping perd deux ou trois paquets, repart pendant une petite dizaine de secondes, puis s'arrête de nouveau, bien plus longtemps. Le premier trou est la bascule elle-même. Ensuite les deux côtés vivent sur leurs acquis : `FGT-B` sur les routes prêtées, `R-REGION` sur sa vieille route. Mais dès que le routeur comprend que son voisin est reparti de zéro, il **retire** la route vers `192.168.10.0`, et ce sont les **réponses** qui se perdent, le temps de refaire le voisinage. `route-ttl` ne protège que l'aller ; pour le retour, il faut demander au voisin.

### Partie 6 — Au plus près des usages

#### Chapitre 22 : VLAN et zones

1. `show interfaces trunk`, sur le commutateur. On cherche le VLAN 20 dans la liste des VLAN **autorisés** sur le trunk : le « ménage » l'en a très probablement retiré.
2. Surtout pas : `intrazone allow` ouvrirait **tout**, dans les deux sens et sans journal. Une politique de la zone vers elle-même suffit :

```
config firewall address
    edit "NET-CONSEIL"
        set subnet 10.60.40.0 255.255.255.0
    next
    edit "IMPRIMANTE-GUICHET"
        set subnet 10.60.10.50 255.255.255.255
    next
end
config firewall service custom
    edit "IMPRESSION-9100"
        set tcp-portrange 9100
    next
end
config firewall policy
    edit 30
        set name "Conseil-vers-Imprimante"
        set srcintf "AGENTS"
        set dstintf "AGENTS"
        set srcaddr "NET-CONSEIL"
        set dstaddr "IMPRIMANTE-GUICHET"
        set service "IMPRESSION-9100"
        set schedule "always"
        set action accept
        set logtraffic all
    next
end
```

3. Une zone réunit des interfaces qui ont **les mêmes droits**. Un serveur n'a ni les besoins, ni les risques d'un poste : le mettre avec les agents lui donnerait leurs accès, et leur donnerait un chemin vers lui.

#### Chapitre 23 : les personnes

1. **Rien !** On change son groupe dans l'**annuaire**, et ses droits suivent à la prochaine authentification. C'est tout l'intérêt de la méthode.
2. Le mot de passe est donc bon ; c'est l'**appartenance** qui manque. On compare le groupe renvoyé par la commande avec le `config match` du groupe du FortiGate, à la lettre près, puis on vérifie que ce groupe figure bien dans la politique.
3. Sous le nom de **Rosalie** : le pare-feu connaît la session ouverte à cette adresse, pas le visage devant l'écran. Côté pare-feu, on raccourcit la durée d'authentification (`auth-timeout`) ; côté poste, on verrouille la session automatiquement, et on apprend à chacun à le faire soi-même.

#### Chapitre 24 : le NAT avancé

1. `10.60.40.10` se termine par un nombre pair : converti en entier, il est pair lui aussi, et le reste de la division par 2 est 0. Il sort donc par la **première** adresse, `192.0.2.10`, comme `PC-GUICHET`. Vérifiez dans la table des sessions : c'est toujours le pare-feu qui a le dernier mot.
2. Avec une adresse publique distincte, aucun port n'est à changer :

```
config firewall vip
    edit "VIP-DOC-TLS"
        set extip 192.0.2.12
        set mappedip "172.16.60.20"
        set extintf "wan1"
        set portforward enable
        set protocol tcp
        set extport 443
        set mappedport 443
    next
end
```

   Il reste à écrire la politique… et à s'assurer que l'opérateur achemine bien `192.0.2.12` jusqu'à vous.
3. Ce n'est pas une panne : aucune politique ne mène du VLAN des visiteurs à la DMZ. On peut assumer ce choix, ou écrire une politique étroite de `VLAN-VISITEURS` vers `VIP-RDV`, en HTTP seulement, sur le modèle de celle des agents.

#### Chapitre 25 : l'inspection SSL

1. Le certificat de l'autorité du FortiGate a disparu de son poste (réinstallation, nouveau navigateur) ou a changé sur le pare-feu. L'indice est dans la question : le site de sa banque est **exempté** d'inspection, il montre donc son vrai certificat.
2. Parce que celui qui la possède peut fabriquer un certificat valable pour **n'importe quel site**, aux yeux de tous nos postes. Les postes n'ont besoin que du **certificat**, qui est public.
3. La politique des visiteurs utilise `certificate-inspection` : le pare-feu lit le nom du site, pas le contenu. Et l'on n'y remédie **pas** de la même façon : on n'installe pas notre autorité sur le téléphone d'un client. On filtre les sites par leur nom, et l'on isole ce réseau du reste.

#### Chapitre 26 : intrusions et applications

1. Sur le modèle de notre première signature :

```
config ips custom
    edit "Clairval.Robot.WordPress"
        set signature "F-SBID( --name \"Clairval.Robot.WordPress\"; --protocol tcp; --service HTTP; --flow from_client; --pattern \"/wp-admin\"; --context uri; --no_case; --severity high; )"
        set action block
    next
end
```

   Notre capteur retient déjà les signatures de gravité `high` : il n'y a rien d'autre à faire.
2. Non : chiffrée, la requête est illisible. Il faudrait confier au FortiGate le **certificat du serveur et sa clé** pour qu'il déchiffre à l'entrée (l'inspection dite « de protection du serveur »).
3. On laisse passer, et on **journalise** :

```
config application list
    edit "APPLIS-Agents"
        config entries
            edit 2
                set application 15896
                set action pass
                set log enable
            next
        end
    next
end
```

### Partie 7 — Le siège de Port-Aurel

#### Chapitre 28 : IPv6

1. `2001:db8:0:0:a0::1` ou `2001:db8::a0:0:0:1`. Les deux suites de zéros sont remplaçables, mais **une seule** à la fois ; ici elles ont la même longueur, et la règle est alors d'abréger la première : `2001:db8::a0:0:0:1`. Avec deux `::`, on ne saurait plus combien de zéros vont de chaque côté.
2. Dans `config ipv6`, la ligne `ip6-allowaccess`. IPv4 et IPv6 ont chacun **leur** liste ; celle que l'on vous montre n'est que la première.
3. Que cacher n'est pas protéger : c'est la **politique** qui refuse les connexions entrantes. Le NAT ajouterait des pannes et compliquerait les enquêtes. Pour qu'on ne suive pas un poste à la trace, IPv6 a sa propre réponse : les adresses **temporaires**, que le poste renouvelle seul.

#### Chapitre 29 : BGP

1. Dans l'ordre : le voisin ne répond pas (câble, adresse, routage : un ping le dit) ; les **numéros d'AS** ne correspondent pas à ce que chacun attend ; quelque chose bloque le port **TCP 179**, ou le mot de passe de session diffère.
2. Parce que la route **la plus précise** l'emporte : le réseau du `port2`, connecté, couvre `203.0.113.10` et il est plus précis que le trou noir. Ce dernier n'avale que les adresses que personne n'utilise.
3. On échange les rôles : deux lignes par voisin, une qui apparaît, une qui disparaît.

```
config router bgp
    config neighbor
        edit "198.18.20.1"
            unset route-map-in
            set route-map-out "ALLONGE"
        next
        edit "198.18.10.1"
            set route-map-in "PREFERE"
            unset route-map-out
        next
    end
end
```

#### Chapitre 30 : les VDOM

1. Vous n'êtes dans **aucun** VDOM : les politiques appartiennent à un domaine. `config vdom`, `edit root`, puis la commande, ou d'un trait `sudo root show firewall policy`.
2. **Une seule**, dans `root`. Du côté de la filiale, la politique 1 autorise déjà HTTPS vers toutes les destinations par le lien virtuel. Du côté de la banque, il faut ouvrir la porte, et juste cette porte :

```
config vdom
    edit root
        config firewall address
            edit "SRV-INTRANET"
                set subnet 10.70.10.30 255.255.255.255
            next
        end
        config firewall policy
            edit 21
                set name "Filiale-vers-Intranet"
                set srcintf "VL-FIL0"
                set dstintf "port1"
                set srcaddr "NET-FILIALE"
                set dstaddr "SRV-INTRANET"
                set service "HTTPS"
                set schedule "always"
                set action accept
                set logtraffic all
            next
        end
end
```

3. Rarement. Un VDOM sépare des **responsabilités** (un autre administrateur, une autre entreprise), au prix de routes et de politiques en double. Pour séparer des **populations** sous une même autorité, un VLAN, une zone et de bonnes politiques suffisent.

#### Chapitre 31 : superviser

1. L'interface autorise-t-elle `snmp` dans `allowaccess` ? L'agent est-il activé (`config system snmp sysinfo`) ? L'utilisateur, ses deux secrets et ses algorithmes sont-ils identiques des deux côtés ? En version 3, un mauvais secret se lit sur l'outil : `Authentication failure`.
2. FortiOS attend le numéro de l'événement, c'est-à-dire la fin du `logid` sans ses zéros de tête :

```
config system automation-trigger
    edit "BGP-VOISIN"
        set event-type event-log
        set logid 20300
    next
end
```

3. Le collecteur conserve **tout**, pour comprendre après coup ; mais personne ne le lit en continu. Le courriel réveille quelqu'un **maintenant**, pour un petit nombre d'événements choisis. L'un est la mémoire, l'autre la sonnette.

### Partie 8 — Exploiter, durcir, auditer

#### Chapitre 33 : les journaux

1. On interroge le journal d'**événements** :

```
execute log filter reset
execute log filter category event
execute log display
```

   Chaque ligne de configuration donne la personne (`user`), le canal (`ui`), l'action, le chemin et l'attribut modifiés.
2. Ils sont effacés pour faire de la place aux nouveaux : la rétention **réglée** (365 jours) n'est qu'un maximum, le disque impose la sienne. On envoie les journaux à un collecteur dimensionné pour un an, et on surveille la **date du plus ancien** journal conservé.
3. Un refus est une **tentative**. Dix mille refus depuis un poste interne racontent un virus qui cherche des voisins, bien avant qu'il n'en trouve un.

#### Chapitre 35 : durcir

1. Un compte nominatif, limité à un poste :

```
config system admin
    edit "r.menard"
        set accprofile "super_admin"
        set trusthost1 192.168.10.10 255.255.255.255
        set password Brumevent-Admin-2026!
    next
end
```

   Avec le mot de passe de `admin`, le journal dirait toujours `user="admin"` : impossible de savoir qui a fait quoi. (Et le mot de passe imprimé dans ce livre est à changer, évidemment !)
2. Elles sont au même endroit que l'administrateur : son poste volé, brûlé ou chiffré par un rançongiciel, tout disparaît. Et rien ne dit qu'elles **fonctionnent** : a-t-on déjà essayé d'en restaurer une ?
3. Le **verrouillage** après trois échecs, qui ramène mille essais à quelques dizaines par heure ; les **hôtes de confiance**, qui l'empêchent même d'essayer ; la **longueur** du mot de passe, qui rend sa liste inutile ; et un compte qui ne s'appelle pas `admin`.

::: summary
- Chercher d'abord, lire ensuite.
- Plusieurs réponses peuvent être justes : une bonne réponse est une réponse que l'on sait **défendre**.
- Quand un corrigé et votre laboratoire ne sont pas d'accord, croyez le laboratoire, et cherchez pourquoi.
:::
