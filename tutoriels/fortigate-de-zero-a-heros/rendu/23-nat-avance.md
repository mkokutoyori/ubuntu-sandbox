## Le NAT avancé : plusieurs adresses, plusieurs services

Au chapitre 8, nous avons découvert le NAT avec une seule adresse publique et un seul serveur. L'agence de Clairval est mieux dotée : l'opérateur lui a attribué un petit **bloc** d'adresses, `192.0.2.8/29`, soit six adresses utilisables, de `192.0.2.9` à `192.0.2.14`, qu'il achemine vers notre FortiGate.

Et elle a trois envies : faire sortir ses agents avec une adresse reconnaissable, publier **deux** serveurs web, et permettre aux agents d'utiliser le site public de l'agence depuis leur bureau. Cette dernière demande a l'air anodine. Vous verrez, c'est la plus piégeuse.

### Sortir avec une adresse choisie

Pour l'instant, tous nos agents sortent avec l'adresse de `wan1`. Allons le vérifier là où cela compte, dans le journal du serveur visité :

```console
root@sites:~# tail -n 1 /var/log/nginx/access.log
203.0.113.18 - - [23/Dec/2026:00:34:08 +0000] "GET / HTTP/1.1" 200 54 "-" "curl/8.5.0"
```

Imaginons maintenant un partenaire, une chambre de compensation par exemple, qui n'accepte que les connexions venant d'adresses déclarées à l'avance. Si nous lui donnons `203.0.113.18`, nous lui donnons aussi les visiteurs de la borne, qui sortent par la même adresse !

La solution est une **réserve d'adresses** (*IP pool*) :

```fortios
FGT-CLV # config firewall ippool
FGT-CLV (ippool) # edit "SORTIE-AGENTS"
new entry 'SORTIE-AGENTS' added
FGT-CLV (SORTIE-AGENTS) # set type overload
FGT-CLV (SORTIE-AGENTS) # set startip 192.0.2.10
FGT-CLV (SORTIE-AGENTS) # set endip 192.0.2.11
FGT-CLV (SORTIE-AGENTS) # next
FGT-CLV (ippool) # end
FGT-CLV # config firewall policy
FGT-CLV (policy) # edit 1
FGT-CLV (1) # set ippool enable
FGT-CLV (1) # set poolname "SORTIE-AGENTS"
FGT-CLV (1) # next
FGT-CLV (policy) # end
FGT-CLV # show firewall ippool
config firewall ippool
    edit "SORTIE-AGENTS"
        set type overload
        set startip 192.0.2.10
        set endip 192.0.2.11
    next
end
```

On crée une réserve de deux adresses, puis on dit à la politique 1, celle des agents, de s'en servir (`ippool enable` et `poolname`). La politique 2, celle des visiteurs, ne change pas.

```console
root@pc-guichet:~# curl -sS -m 5 http://actualites.example.com/
<html><body><h1>Le Journal du Port</h1></body></html>
```

```console
root@sites:~# tail -n 1 /var/log/nginx/access.log
192.0.2.10 - - [23/Dec/2026:00:36:18 +0000] "GET / HTTP/1.1" 200 54 "-" "curl/8.5.0"
```

Les agents sortent en `192.0.2.10`. Le partenaire peut autoriser la réserve des agents sans ouvrir sa porte à la salle d'attente.

::: question
La réserve contient deux adresses. Pourquoi `192.0.2.10`, et pas `.11` ?
:::

Ce n'est pas un tirage au sort. En mode `overload`, FortiOS convertit l'adresse du poste en nombre, la divise par le nombre d'adresses de la réserve, et prend le **reste**. `10.60.10.10` donne un nombre pair, le reste de la division par 2 est 0 : ce sera la première adresse. Un poste en `.11` aurait la seconde. Un même poste garde ainsi toujours la même adresse de sortie, ce que les sites à identification apprécient.

Il existe d'autres types de réserves :

| Type | Principe | Usage |
|------|----------|-------|
| `overload` | tous partagent les adresses, les ports distinguent les conversations | le cas général |
| `one-to-one` | une adresse publique par poste, ports inchangés | une application qui supporte mal la traduction de port |
| `fixed-port-range` | chaque poste a sa plage de ports, calculable à l'avance | retrouver qui était derrière une adresse **sans** journal |
| `port-block-allocation` | un bloc de ports est prêté à chaque poste | les opérateurs, pour réduire les journaux |

### Deux serveurs, une adresse

Passons à la publication. `SRV-RDV` propose la prise de rendez-vous, `SRV-DOC` un espace documentaire. Tous deux écoutent sur le port 80. Nous pourrions leur donner une adresse publique chacun, mais les adresses IPv4 sont rares et chères ; partageons-en une, en distinguant les services par leur **port** :

```fortios
FGT-CLV # config firewall vip
FGT-CLV (vip) # edit "VIP-RDV"
new entry 'VIP-RDV' added
FGT-CLV (VIP-RDV) # set extip 192.0.2.9
FGT-CLV (VIP-RDV) # set mappedip "172.16.60.10"
FGT-CLV (VIP-RDV) # set extintf "any"
FGT-CLV (VIP-RDV) # set portforward enable
FGT-CLV (VIP-RDV) # set protocol tcp
FGT-CLV (VIP-RDV) # set extport 80
FGT-CLV (VIP-RDV) # set mappedport 80
FGT-CLV (VIP-RDV) # next
FGT-CLV (vip) # edit "VIP-DOC"
new entry 'VIP-DOC' added
FGT-CLV (VIP-DOC) # set extip 192.0.2.9
FGT-CLV (VIP-DOC) # set mappedip "172.16.60.20"
FGT-CLV (VIP-DOC) # set extintf "any"
FGT-CLV (VIP-DOC) # set portforward enable
FGT-CLV (VIP-DOC) # set protocol tcp
FGT-CLV (VIP-DOC) # set extport 8080
FGT-CLV (VIP-DOC) # set mappedport 80
FGT-CLV (VIP-DOC) # next
FGT-CLV (vip) # end
FGT-CLV # config firewall vipgrp
FGT-CLV (vipgrp) # edit "SERVICES-PUBLIES"
new entry 'SERVICES-PUBLIES' added
FGT-CLV (SERVICES-PUBLIES) # set interface "any"
FGT-CLV (SERVICES-PUBLIES) # set member "VIP-RDV" "VIP-DOC"
FGT-CLV (SERVICES-PUBLIES) # next
FGT-CLV (vipgrp) # end
FGT-CLV # show firewall vipgrp
config firewall vipgrp
    edit "SERVICES-PUBLIES"
        set uuid 99bdd984-c1af-8759-efe2-0ae8e893e166
        set interface "any"
        set member "VIP-RDV" "VIP-DOC"
    next
end
```

`192.0.2.9:80` mène au serveur de rendez-vous, `192.0.2.9:8080` au serveur documentaire. Notez que `mappedport` vaut 80 dans les deux cas : le visiteur frappe au port 8080, le serveur, lui, n'en sait rien.

Un **groupe de VIP** les réunit ensuite, pour n'écrire qu'une politique :

```fortios
FGT-CLV # config firewall policy
FGT-CLV (policy) # edit 10
new entry '10' added
FGT-CLV (10) # set name "Internet-vers-DMZ"
FGT-CLV (10) # set srcintf "wan1"
FGT-CLV (10) # set dstintf "port2"
FGT-CLV (10) # set srcaddr "all"
FGT-CLV (10) # set dstaddr "SERVICES-PUBLIES"
FGT-CLV (10) # set service "HTTP"
FGT-CLV (10) # set schedule "always"
FGT-CLV (10) # set action accept
FGT-CLV (10) # set logtraffic all
FGT-CLV (10) # next
FGT-CLV (policy) # end
```

::: question
La politique n'autorise que `HTTP`, donc le port 80. Comment le service du port 8080 peut-il passer ?
:::

Souvenez-vous de l'ordre des opérations du chapitre 8 : la traduction de destination a lieu **avant** la recherche de politique. Quand la politique est consultée, le port 8080 est déjà devenu 80. C'est déroutant la première fois, et cela explique bien des « ma règle est pourtant bonne ! ».

```console
root@sites:~# curl -sS -m 5 http://192.0.2.9/
<html><body><h1>Agence de Clairval - prise de rendez-vous</h1></body></html>
root@sites:~# curl -sS -m 5 http://192.0.2.9:8080/
<html><body><h1>Agence de Clairval - espace documentaire</h1></body></html>
```

Les deux sites répondent.

### L'épingle à cheveux

Un conseiller veut montrer à une cliente comment prendre rendez-vous. Il tape, depuis son bureau, l'adresse publique du site, celle qui est imprimée sur la brochure :

```console
root@pc-guichet:~# curl -sS -m 5 http://192.0.2.9/; echo "[code=$?]"
curl: (28) Failed to connect to 192.0.2.9 port 80 after 5000 ms: Timeout was reached
[code=28]
```

Rien. Pourtant le site fonctionne : toute la ville y accède… sauf l'agence. Ce scénario est si courant qu'il a un nom, le **hairpin NAT**, ou « NAT en épingle à cheveux », parce que le trafic fait demi-tour dans le pare-feu, comme une voiture dans un virage de montagne.

Que s'est-il passé ? La politique 10 dit : « ce qui vient de `wan1` à destination de la VIP est autorisé ». Notre conseiller ne vient pas de `wan1`, il vient de la zone `AGENTS`. Aucune politique ne le concerne : refus implicite. La VIP, elle, a fait son travail, car elle écoute sur toutes les interfaces (`extintf "any"`). Il manque donc seulement l'autorisation :

```fortios
FGT-CLV # config firewall policy
FGT-CLV (policy) # edit 11
new entry '11' added
FGT-CLV (11) # set name "Agents-vers-site-public"
FGT-CLV (11) # set srcintf "AGENTS"
FGT-CLV (11) # set dstintf "port2"
FGT-CLV (11) # set srcaddr "all"
FGT-CLV (11) # set dstaddr "VIP-RDV"
FGT-CLV (11) # set service "HTTP"
FGT-CLV (11) # set schedule "always"
FGT-CLV (11) # set action accept
FGT-CLV (11) # set logtraffic all
FGT-CLV (11) # next
FGT-CLV (policy) # end
```

```console
root@pc-guichet:~# curl -sS -m 5 http://192.0.2.9/
<html><body><h1>Agence de Clairval - prise de rendez-vous</h1></body></html>
```

La session montre le demi-tour :

```fortios
FGT-CLV # diagnose sys session filter clear
FGT-CLV # diagnose sys session filter src 10.60.10.10
FGT-CLV # diagnose sys session filter dst 192.0.2.9
FGT-CLV # diagnose sys session list
session info: proto=6 proto_state=05 duration=0 expire=0 timeout=1
flags=00000000 sockflag=00000000 sockport=0 av_idx=0 use=3
origin-shaper=
reply-shaper=
per_ip_shaper=
class_id=0 ha_id=0 policy_dir=0 tunnel=/ vlan_cos=0/255
state=may_dirty
statistic(bytes/packets/allow_err): org=392/6/1 reply=581/5/1 tuples=2
tx speed(Bps/kbps): 0/0 rx speed(Bps/kbps): 0/0
orgin->sink: org pre->post, reply pre->post dev=13->4/4->13
gwy=172.16.60.1/10.60.10.10
hook=pre dir=org act=dnat 10.60.10.10:59182->192.0.2.9:80(172.16.60.10:80)
hook=post dir=reply act=dnat 172.16.60.10:80->10.60.10.10:59182(10.60.10.10:59182)
misc=0 policy_id=11 auth_info=0 chk_client_info=0 vd=0
serial=0000000a tos=ff/ff app_list=0 app=0 url_cat=0
total session 1
```

`act=dnat` : le poste s'adresse à `192.0.2.9`, le pare-feu renvoie vers `172.16.60.10`, sans que rien ne soit jamais sorti sur Internet.

::: warning
Deux pièges guettent l'épingle à cheveux. Le premier : une VIP dont `extintf` vaut `wan1` n'écoute **que** sur `wan1` ; depuis l'intérieur, elle n'existe pas. Le second survient quand le serveur est dans le **même réseau** que le client : le serveur répond alors directement à son voisin, sans repasser par le pare-feu, et le client reçoit une réponse d'une adresse qu'il n'a jamais contactée. Dans ce cas, il faut aussi `set nat enable` dans la politique, pour forcer la réponse à revenir par le même chemin. C'est une raison de plus de mettre les serveurs dans une DMZ.
:::

::: audit
Chaque VIP est une porte sur Internet. Le contrôle tient en trois questions : quel service sert-elle, qui en est responsable, et la politique associée est-elle limitée au strict nécessaire ? Une VIP **sans** redirection de port expose **tous** les ports du serveur, sous réserve de la politique : à regarder de près.
:::

À ce stade, le laboratoire est dans l'état du point de contrôle `14-clairval-identites.json`.

### Exercices

1. Calculez l'adresse de sortie de `PC-CONSEIL` (`10.60.40.10`) avec notre réserve de deux adresses.
2. On veut publier le serveur documentaire sur `https://192.0.2.12`, sans changer de port. Écrivez la VIP.
3. Un visiteur de la borne se plaint : le site de l'agence ne s'affiche pas. Est-ce une panne ? Que proposez-vous ?

::: summary
- Une **réserve d'adresses** (`config firewall ippool`) choisit l'adresse de sortie d'une politique ; en `overload`, un poste garde toujours la même adresse.
- Plusieurs serveurs peuvent partager **une adresse publique** : les VIP avec redirection de **port** les distinguent, un **groupe de VIP** les réunit dans une politique.
- La politique est cherchée **après** la traduction de destination : elle voit le port réel du serveur.
- L'**épingle à cheveux** permet d'utiliser l'adresse publique depuis l'intérieur : il faut une VIP qui écoute à l'intérieur (`extintf "any"`) **et** une politique depuis la zone interne.
:::
