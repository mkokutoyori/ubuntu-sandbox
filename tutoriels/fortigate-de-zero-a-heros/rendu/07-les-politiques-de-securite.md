## Les politiques de sécurité

Nous y voilà : le chapitre le plus important du cours. Tout ce que nous avons fait jusqu'ici (adresses, routes, objets) prépare ce moment. La **politique de sécurité** (*firewall policy*) est la règle qui répond à la question : « ce paquet a-t-il le droit de passer ? ».

### Anatomie d'une politique

Une politique est une phrase en sept morceaux. Elle dit : « les paquets **venant de** telle interface, **à destination de** telle interface, **émis par** telle adresse, **vers** telle adresse, **pour** tel service, **à** tel moment, sont **autorisés ou refusés** ».

| Champ | Question | Exemple |
|-------|----------|---------|
| `srcintf` | par quelle interface le paquet **entre** ? | `port1` |
| `dstintf` | par quelle interface le paquet **sort** ? | `wan1` |
| `srcaddr` | qui l'a émis ? | `LAN-Postes` |
| `dstaddr` | à qui s'adresse-t-il ? | `all` |
| `service` | quelle conversation ? | `HTTPS` |
| `schedule` | quand ? | `always` |
| `action` | que faire ? | `accept` ou `deny` |

Pour qu'une politique s'applique, **les six premiers champs, ses critères, doivent correspondre** en même temps ; le septième, l'action, dit alors quoi faire. Notez bien que c'est le *sens* qui compte : une politique `port1 → wan1` n'autorise pas la conversation inverse initiée depuis Internet ; c'est précisément ce qu'on veut.

### Notre première politique

Donnons enfin à nos postes l'accès à Internet. Le LAN (`port1`) doit pouvoir sortir par `wan1`, pour tous les services, avec traduction d'adresse (nous reviendrons sur `nat` au prochain chapitre) et en journalisant tout (`logtraffic all`) :

```fortios
FGT-01 # config firewall policy
FGT-01 (policy) # edit 1
new entry '1' added
FGT-01 (1) # set name "LAN-vers-Internet"
FGT-01 (1) # set srcintf "port1"
FGT-01 (1) # set dstintf "wan1"
FGT-01 (1) # set srcaddr "LAN-Postes"
FGT-01 (1) # set dstaddr "all"
FGT-01 (1) # set service "ALL"
FGT-01 (1) # set action accept
FGT-01 (1) # set schedule "always"
FGT-01 (1) # set nat enable
FGT-01 (1) # set logtraffic all
FGT-01 (1) # next
FGT-01 (policy) # end
```

Quelques paramètres à connaître :

- `edit 1` : une politique est identifiée par un **numéro**, comme une route ;
- `set name` : le nom, qui apparaîtra dans les journaux : donnez-en toujours un ;
- `set nat enable` : traduit l'adresse source (nous y venons) ;
- `set logtraffic all` : enregistre chaque session dans les journaux ; `utm` n'enregistre que ce que détectent les profils de sécurité ; `disable` n'enregistre rien.

Relisons le résultat tel que FortiOS l'a retenu :

```fortios
FGT-01 # show firewall policy
config firewall policy
    edit 1
        set name "LAN-vers-Internet"
        set uuid 425951d8-8f9d-7513-924b-f97c3c22a186
        set srcintf "port1"
        set dstintf "wan1"
        set action accept
        set srcaddr "LAN-Postes"
        set dstaddr "all"
        set schedule "always"
        set service "ALL"
        set logtraffic all
        set nat enable
    next
end
```

FortiOS a ajouté de lui-même un `uuid` : l'identifiant universel de la politique, indispensable pour la retrouver dans les journaux même si on la renomme.

Et maintenant, l'instant de vérité. Reprenons le test qui échouait à la fin du chapitre 4 :

```console
root@pc-admin:~# ping -c 2 198.51.100.10
PING 198.51.100.10 (198.51.100.10) 56(84) bytes of data.
64 bytes from 198.51.100.10: icmp_seq=1 ttl=62 time=0.011 ms
64 bytes from 198.51.100.10: icmp_seq=2 ttl=62 time=0.007 ms

--- 198.51.100.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.007/0.009/0.011/0.002 ms
```

Ça passe ! Et le web ?

```console
root@pc-admin:~# curl -s http://198.51.100.10/
<html><body><h1>Bienvenue sur Internet</h1></body></html>
```

Le poste d'administration lit bien la page du « serveur Internet ». Pour la première fois, notre pare-feu **fait son travail** : il a reçu un paquet du LAN, trouvé la politique 1, créé une session, et laissé passer la conversation dans les deux sens.

### La table des sessions

Souvenez-vous du chapitre 1 : le pare-feu à états tient un carnet. Voici le nôtre :

```fortios
FGT-01 # diagnose sys session list
session info: proto=1 proto_state=00 duration=1 expire=59 timeout=60
flags=00000000 sockflag=00000000 sockport=0 av_idx=0 use=3
origin-shaper=
reply-shaper=
per_ip_shaper=
class_id=0 ha_id=0 policy_dir=0 tunnel=/ vlan_cos=0/255
state=may_dirty
statistic(bytes/packets/allow_err): org=168/2/1 reply=168/2/1 tuples=2
tx speed(Bps/kbps): 0/0 rx speed(Bps/kbps): 0/0
orgin->sink: org pre->post, reply pre->post dev=3->10/10->3
gwy=203.0.113.1/192.168.10.10
hook=post dir=org act=snat 192.168.10.10:1->198.51.100.10:1(203.0.113.2:1)
hook=pre dir=reply act=snat 198.51.100.10:1->203.0.113.2:1(192.168.10.10:1)
misc=0 policy_id=1 auth_info=0 chk_client_info=0 vd=0
serial=00000001 tos=ff/ff app_list=0 app=0 url_cat=0
session info: proto=6 proto_state=05 duration=0 expire=0 timeout=1
flags=00000000 sockflag=00000000 sockport=0 av_idx=0 use=3
origin-shaper=
reply-shaper=
per_ip_shaper=
class_id=0 ha_id=0 policy_dir=0 tunnel=/ vlan_cos=0/255
state=may_dirty
statistic(bytes/packets/allow_err): org=396/6/1 reply=562/5/1 tuples=2
tx speed(Bps/kbps): 0/0 rx speed(Bps/kbps): 0/0
orgin->sink: org pre->post, reply pre->post dev=3->10/10->3
gwy=203.0.113.1/192.168.10.10
hook=post dir=org act=snat 192.168.10.10:42192->198.51.100.10:80(203.0.113.2:42192)
hook=pre dir=reply act=snat 198.51.100.10:80->203.0.113.2:42192(192.168.10.10:42192)
misc=0 policy_id=1 auth_info=0 chk_client_info=0 vd=0
serial=00000002 tos=ff/ff app_list=0 app=0 url_cat=0
total session 2
```

Chaque bloc `session info` est une conversation. Les lignes à regarder :

- `proto=1` (ICMP, c'est notre ping) et `proto=6` (TCP, c'est notre `curl`) ;
- `policy_id=1` : la politique qui a autorisé la conversation ;
- `hook=post dir=org act=snat 192.168.10.10:42192->198.51.100.10:80(203.0.113.2:42192)` : le paquet sortant a eu son adresse source **traduite** de `192.168.10.10` en `203.0.113.2`, l'adresse publique du FortiGate (le port `42192` est celui de notre capture : Linux tire le port source de chaque connexion, le vôtre sera différent) ;
- `hook=pre dir=reply act=snat …` : la réponse sera retraduite à l'envers.

C'est précisément la **traduction d'adresse** du prochain chapitre.

### L'ordre compte : première correspondance gagnante

Les politiques sont lues **de haut en bas**, et la **première qui correspond** décide. Les suivantes ne sont même pas regardées. L'ordre est donc aussi important que le contenu.

Mettons-le en évidence. Le responsable de la comptabilité nous demande de couper Internet à son poste. Nous ajoutons une politique de refus pour `PC-COMPTA`, et nous la plaçons **avant** la politique générale :

```fortios
FGT-01 # config firewall policy
FGT-01 (policy) # edit 2
new entry '2' added
FGT-01 (2) # set name "Compta-bloquee"
FGT-01 (2) # set srcintf "port1"
FGT-01 (2) # set dstintf "wan1"
FGT-01 (2) # set srcaddr "PC-COMPTA"
FGT-01 (2) # set dstaddr "all"
FGT-01 (2) # set service "ALL"
FGT-01 (2) # set action deny
FGT-01 (2) # set schedule "always"
FGT-01 (2) # set logtraffic all
FGT-01 (2) # next
FGT-01 (policy) # move 2 before 1
FGT-01 (policy) # end
FGT-01 # show firewall policy
config firewall policy
    edit 2
        set name "Compta-bloquee"
        set uuid 45595691-89ee-97dd-1dc5-4ed4f70ef0b3
        set srcintf "port1"
        set dstintf "wan1"
        set srcaddr "PC-COMPTA"
        set dstaddr "all"
        set schedule "always"
        set service "ALL"
        set logtraffic all
    next
    edit 1
        set name "LAN-vers-Internet"
        set uuid 425951d8-8f9d-7513-924b-f97c3c22a186
        set srcintf "port1"
        set dstintf "wan1"
        set action accept
        set srcaddr "LAN-Postes"
        set dstaddr "all"
        set schedule "always"
        set service "ALL"
        set logtraffic all
        set nat enable
    next
end
```

La commande `move 2 before 1` a placé la politique 2 devant la 1 (remarquez l'ordre d'affichage : 2 puis 1). Remarquez aussi que la politique 2 ne montre **aucune** ligne `set action` : `deny` est l'action par défaut, et `show` n'écrit pas les valeurs par défaut. Retenez-le pour un audit : une politique sans `set action` est un **refus**. Vérifions :

```console
root@pc-compta:~# ping -c 2 198.51.100.10
PING 198.51.100.10 (198.51.100.10) 56(84) bytes of data.

--- 198.51.100.10 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

```console
root@pc-admin:~# ping -c 2 198.51.100.10
PING 198.51.100.10 (198.51.100.10) 56(84) bytes of data.
64 bytes from 198.51.100.10: icmp_seq=1 ttl=62 time=0.007 ms
64 bytes from 198.51.100.10: icmp_seq=2 ttl=62 time=0.007 ms

--- 198.51.100.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.007/0.007/0.007/0.000 ms
```

La comptabilité est bloquée, l'administrateur passe toujours. Si nous avions laissé la politique de refus **après** l'autorisation générale, elle ne se serait jamais appliquée : le poste de la compta aurait été accepté par la politique 1, et la lecture se serait arrêtée là.

::: warning
Le piège classique : ajouter une règle de refus à la fin de la liste en pensant qu'elle sera appliquée. Une règle spécifique va toujours **avant** une règle générale. En audit, la première chose que l'on vérifie, c'est qu'aucune règle large ne rend une règle précise inopérante.
:::

### Le refus implicite : la politique 0

Que se passe-t-il quand *aucune* politique ne correspond ? Le paquet est refusé, par une règle invisible, tout en bas, qu'on appelle parfois la **politique 0** : le **refus implicite**. Vous l'avez vue à l'œuvre : c'est elle qui bloquait notre ping vers Internet avant la politique 1.

Cette règle invisible ne journalise rien par défaut : un refus implicite passe inaperçu. Si vous voulez le voir dans les journaux, on peut l'activer (nous le ferons dans le chapitre sur les journaux, en partie 8). Dans l'immédiat, retenons : **on n'écrit pas de règle « tout refuser » à la fin, elle existe déjà**.

### Accepter ou refuser ?

Deux actions font tout le travail : `accept` et `deny`. Il en existe une troisième, `ipsec`, réservée à d'anciens types de VPN ; en partie 4, nos tunnels seront de simples interfaces, et `accept` suffira. Un refus explicite (`deny`) sert à *interdire une exception* à une règle plus large, ou à *journaliser* un refus précis.

### Exercices

1. La comptabilité doit joindre le site des impôts (`198.51.100.10` dans notre laboratoire) en HTTP, et toujours rien d'autre sur Internet. Écrivez la politique et placez-la au bon endroit.
2. Une politique existe, elle est juste, mais son compteur reste à zéro depuis un an. Citez deux explications, et ce que vous faites dans chaque cas.
3. Vous supprimez la politique qui autorisait un poste à sortir. Le téléchargement qu'il avait commencé continue. Est-ce un défaut du pare-feu ?

::: summary
- Une **politique** est composée de six critères (interface source et destination, adresse source et destination, service, planning) et d'une action. Tous doivent correspondre.
- Les politiques sont lues **de haut en bas** ; la **première qui correspond** décide, les suivantes sont ignorées.
- `move X before Y` réordonne ; une règle précise va avant une règle générale.
- Si aucune politique ne correspond, le paquet est refusé par la **politique implicite** (numéro 0).
- La politique autorise une **conversation** : à la création, une **session** est enregistrée, visible avec `diagnose sys session list`, et les paquets suivants dans les deux sens la suivent.
- `logtraffic all` garde la trace de chaque session : la matière première de l'audit.
:::
