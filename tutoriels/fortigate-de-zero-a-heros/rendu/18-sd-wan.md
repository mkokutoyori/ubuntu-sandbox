## SD-WAN : deux liens Internet valent mieux qu'un

Une agence dont l'unique lien Internet tombe, c'est une agence qui ferme : plus de virement, plus de consultation de compte. La parade est simple en principe : **deux liens**, chez deux opérateurs différents. Mais cela soulève des questions. Par lequel faire sortir le trafic ? Comment savoir qu'un lien est *mauvais* (pas seulement coupé) ? Comment basculer sans que personne ne s'en aperçoive ?

C'est le rôle du **SD-WAN** (*Software-Defined Wide Area Network*) : traiter plusieurs liens comme **un seul réseau virtuel**, mesurer en permanence leur qualité, et choisir pour chaque type de trafic le meilleur chemin.

### Un second laboratoire

Pour ne pas bouleverser l'agence de Brumevent (dont l'interface `wan1` est déjà utilisée par des routes, des politiques et des tunnels), nous construisons ce chapitre dans un **laboratoire à part** : l'agence de Sombreval, à ouvrir avec le fichier `06-sdwan-depart.json`. Il comporte un FortiGate `FGT-SD` relié à **deux opérateurs** (`R-OPA` et `R-OPB`), qui mènent tous deux, par une dorsale commune, au même serveur `CIBLE`. Un poste, `PC-SD`, sert de client.

::: info
Ce choix a une raison de fond, que vous rencontrerez dans la vraie vie. Une interface ne peut rejoindre un SD-WAN que si **plus rien ne la référence** : ni politique, ni route, ni objet. FortiOS la refuse tant qu'il reste des références (`diagnose sys cmdb refcnt show` les liste). Migrer un pare-feu en production vers le SD-WAN, c'est d'abord remplacer, partout, l'interface par la **zone** SD-WAN. Mieux vaut y penser dès la conception.
:::

On commence par adresser les interfaces, comme au chapitre 4 :

```fortios
FGT-SD # config system global
FGT-SD (global) # set hostname FGT-SD
FGT-SD (global) # end
FGT-SD # config system interface
FGT-SD (interface) # edit "port1"
FGT-SD (port1) # set alias "LIEN-A"
FGT-SD (port1) # set mode static
FGT-SD (port1) # set ip 198.18.1.2 255.255.255.252
FGT-SD (port1) # set allowaccess ping
FGT-SD (port1) # next
FGT-SD (interface) # edit "port4"
FGT-SD (port4) # set alias "LIEN-B"
FGT-SD (port4) # set mode static
FGT-SD (port4) # set ip 198.18.2.2 255.255.255.252
FGT-SD (port4) # set allowaccess ping
FGT-SD (port4) # next
FGT-SD (interface) # edit "port2"
FGT-SD (port2) # set alias "LAN"
FGT-SD (port2) # set mode static
FGT-SD (port2) # set ip 192.168.40.1 255.255.255.0
FGT-SD (port2) # set allowaccess ping
FGT-SD (port2) # next
FGT-SD (interface) # end
FGT-SD # config firewall address
FGT-SD (address) # edit "NET-LAN"
new entry 'NET-LAN' added
FGT-SD (NET-LAN) # set subnet 192.168.40.0 255.255.255.0
FGT-SD (NET-LAN) # next
FGT-SD (address) # end
```

### Les membres et la zone

Un SD-WAN FortiOS se compose de trois éléments :

- des **membres** : les interfaces physiques (ici deux liens) ;
- une **zone** qui les regroupe : c'est elle qu'on utilisera dans les politiques et les routes, à la place des interfaces individuelles ;
- des **règles** qui disent quel membre utiliser pour quel trafic.

```fortios
FGT-SD # config system sdwan
FGT-SD (sdwan) # set status enable
FGT-SD (sdwan) # config zone
FGT-SD (zone) # edit "SDWAN-INTERNET"
new entry 'SDWAN-INTERNET' added
FGT-SD (SDWAN-INTERNET) # next
FGT-SD (zone) # end
FGT-SD (sdwan) # config members
FGT-SD (members) # edit 1
new entry '1' added
FGT-SD (1) # set interface "port1"
FGT-SD (1) # set zone "SDWAN-INTERNET"
FGT-SD (1) # set gateway 198.18.1.1
FGT-SD (1) # set priority 1
FGT-SD (1) # next
FGT-SD (members) # edit 2
new entry '2' added
FGT-SD (2) # set interface "port4"
FGT-SD (2) # set zone "SDWAN-INTERNET"
FGT-SD (2) # set gateway 198.18.2.1
FGT-SD (2) # set priority 2
FGT-SD (2) # next
FGT-SD (members) # end
FGT-SD (sdwan) # end
FGT-SD # show system sdwan
config system sdwan
    set status enable
    config zone
        edit "virtual-wan-link"
        next
        edit "SDWAN-INTERNET"
        next
    end
    config members
        edit 1
            set interface "port1"
            set zone "SDWAN-INTERNET"
            set gateway 198.18.1.1
        next
        edit 2
            set interface "port4"
            set zone "SDWAN-INTERNET"
            set gateway 198.18.2.1
            set priority 2
        next
    end
    config health-check
[... 68 lignes omises ...]
    end
end
```

Chaque membre a une **passerelle** (le routeur de l'opérateur) et une **priorité** (1 = préféré ; c'est la valeur par défaut, que `show` n'écrit pas). La configuration affichée contient aussi des éléments d'usine que nous n'avons pas créés : une zone `virtual-wan-link`, où tombe tout membre auquel on n'indique pas de zone, et cinq sondes toutes prêtes (`Default_DNS`, `Default_Gmail`…) qui ne surveillent rien tant qu'on ne leur donne pas de membre. Ensuite, la route par défaut ne désigne plus une interface (`device`), mais la **zone** (`sdwan-zone`). Elle n'a pas de passerelle : chaque membre apporte la sienne.

```fortios
FGT-SD # config router static
FGT-SD (static) # edit 1
new entry '1' added
FGT-SD (1) # set dst 0.0.0.0 0.0.0.0
FGT-SD (1) # set sdwan-zone "SDWAN-INTERNET"
FGT-SD (1) # next
The destination is set to 0.0.0.0/0 which means all IP addresses.
FGT-SD (static) # end
FGT-SD # get router info routing-table all
[... 18 lignes omises ...]
C       192.168.40.0/24 is directly connected, port2

C       198.18.2.0/30 is directly connected, port4

S*      0.0.0.0/0 [1/0] via 198.18.1.1, port1, [1/0]

                  [1/0] via 198.18.2.1, port4, [2/0]
```

Deux lignes pour une seule destination : chaque membre de la zone a apporté son chemin. Les deux premiers nombres, `[1/0]`, sont la distance et la métrique que vous connaissez : une route qui passe par une zone SD-WAN a une distance de **1** par défaut, au lieu de 10. Les deux derniers sont la **priorité** et le poids. À distance égale, la plus petite priorité l'emporte : le trafic part donc par `port1` (`[1/0]`), et `port4` (`[2/0]`) attend son tour.

Et la politique de sortie vise, elle aussi, la zone :

```fortios
FGT-SD # config firewall policy
FGT-SD (policy) # edit 1
new entry '1' added
FGT-SD (1) # set name "LAN-vers-Internet"
FGT-SD (1) # set srcintf "port2"
FGT-SD (1) # set dstintf "SDWAN-INTERNET"
FGT-SD (1) # set srcaddr "NET-LAN"
FGT-SD (1) # set dstaddr "all"
FGT-SD (1) # set service "ALL"
FGT-SD (1) # set action accept
FGT-SD (1) # set schedule "always"
FGT-SD (1) # set nat enable
FGT-SD (1) # set logtraffic all
FGT-SD (1) # next
FGT-SD (policy) # end
```

Vérifions que le trafic sort bien :

```console
root@pc-sd:~# ping -c 2 100.64.0.10
PING 100.64.0.10 (100.64.0.10) 56(84) bytes of data.
64 bytes from 100.64.0.10: icmp_seq=1 ttl=62 time=0.011 ms
64 bytes from 100.64.0.10: icmp_seq=2 ttl=62 time=0.007 ms

--- 100.64.0.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.007/0.009/0.011/0.002 ms
```

### Mesurer la qualité d'un lien

Un lien « allumé » n'est pas forcément un lien « bon ». Il peut perdre des paquets, avoir une latence énorme ou une gigue (variation de latence) qui rend une communication vocale inaudible. Le SD-WAN s'appuie donc sur des **sondes de santé** (*health checks*) : en permanence, le FortiGate envoie de petits paquets vers des serveurs de référence, par chaque lien, et mesure.

On définit aussi un **contrat de qualité** (SLA, *service level agreement*) : au-delà de certains seuils de latence, de gigue ou de perte, le lien est considéré comme dégradé :

```fortios
FGT-SD # config system sdwan
FGT-SD (sdwan) # config health-check
FGT-SD (health-check) # edit "Qualite"
new entry 'Qualite' added
FGT-SD (Qualite) # set server "100.64.0.10" "100.64.0.11"
FGT-SD (Qualite) # set protocol ping
FGT-SD (Qualite) # set interval 500
FGT-SD (Qualite) # set failtime 5
FGT-SD (Qualite) # set recoverytime 5
FGT-SD (Qualite) # set members 1 2
FGT-SD (Qualite) # config sla
FGT-SD (sla) # edit 1
new entry '1' added
FGT-SD (1) # set latency-threshold 150
FGT-SD (1) # set jitter-threshold 30
FGT-SD (1) # set packetloss-threshold 2
FGT-SD (1) # next
FGT-SD (sla) # end
FGT-SD (Qualite) # next
FGT-SD (health-check) # end
FGT-SD (sdwan) # end
```

La sonde envoie un ping toutes les 500 ms ; elle déclare un lien mort après 5 échecs consécutifs (`failtime`), vivant après 5 réussites (`recoverytime`). Le contrat exige moins de 150 ms de latence, moins de 30 ms de gigue, moins de 2 % de perte. Laissons passer un peu de temps, puis lisons les mesures :

```fortios
FGT-SD # diagnose sys sdwan health-check
Health Check(Qualite):
Seq(1 port1): state(alive), packet-loss(0.000%), latency(0.005), jitter(0.000), mos(4.404), bandwidth-up(999947), bandwidth-dw(999947), bandwidth-bi(1999894), sla_map=0x1
Seq(2 port4): state(alive), packet-loss(0.000%), latency(0.005), jitter(0.000), mos(4.404), bandwidth-up(999951), bandwidth-dw(999951), bandwidth-bi(1999902), sla_map=0x1
```

`state(alive)` : le lien répond. Les mesures (`packet-loss`, `latency`, `jitter`, en millisecondes) sont celles de la sonde ; dans notre laboratoire les câbles sont courts, la latence se compte en millièmes de milliseconde. `mos` (*mean opinion score*) les résume en une note de 1 à 4,4, celle qu'un auditeur humain donnerait à une conversation téléphonique passée sur ce lien. Les trois `bandwidth` donnent le débit encore disponible en envoi, en réception et au total, en kbit/s. Enfin, `sla_map=0x1` signifie que le contrat est tenu : le bit de la règle SLA 1 est levé. Un lien dont le `sla_map` tombe à `0x0` est vivant mais **hors contrat**.

::: info
Dans un vrai boîtier, la sonde fonctionne en continu et la vue affiche l'état courant. Dans le simulateur, qui n'a pas de tâche de fond, les sondes dues depuis la configuration sont rejouées au moment où vous lisez la vue (jusqu'à douze tours). Le résultat est le même : il faut simplement avoir laissé s'écouler un peu de temps depuis la configuration.
:::

### Une règle : choisir selon le contrat

Nous savons mesurer ; il reste à **décider**. Une règle SD-WAN (`config service`) dit, pour un trafic donné, comment choisir le membre. Avec `mode sla`, c'est le premier membre de la liste **qui tient son contrat** :

```fortios
FGT-SD # config system sdwan
FGT-SD (sdwan) # config service
FGT-SD (service) # edit 1
new entry '1' added
FGT-SD (1) # set name "Internet-au-meilleur"
FGT-SD (1) # set mode sla
FGT-SD (1) # set src "NET-LAN"
FGT-SD (1) # set dst "all"
FGT-SD (1) # config sla
FGT-SD (sla) # edit "Qualite"
new entry 'Qualite' added
FGT-SD (Qualite) # set id 1
FGT-SD (Qualite) # next
FGT-SD (sla) # end
FGT-SD (1) # set priority-members 1 2
FGT-SD (1) # next
FGT-SD (service) # end
FGT-SD (sdwan) # end
```

Tant que le lien A respecte ses seuils, il sert ; dès qu'il les dépasse, le lien B prend la suite.

### Le jour où l'opérateur A tombe

Vérifions. Le cas intéressant n'est pas le câble arraché : c'est la panne **chez l'opérateur**, plus loin, quand notre interface `port1` reste allumée. Coupons donc, sur `R-OPA`, l'interface qui mène à la dorsale :

```ios
R-OPA>enable
R-OPA#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-OPA(config)#interface GigabitEthernet0/1
R-OPA(config-if)#shutdown
*Dec 22 07:33:02.102: %LINK-5-CHANGED: Interface GigabitEthernet0/1, changed state to administratively down
*Dec 22 07:33:02.102: %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/1, changed state to down
R-OPA(config-if)#end
*Dec 22 07:33:02.102: %SYS-5-CONFIG_I: Configured from console by console
```

Laissons passer quelques secondes, puis regardons ce que le FortiGate en a compris :

```fortios
FGT-SD # diagnose sys sdwan health-check
Health Check(Qualite):
Seq(1 port1): state(dead), packet-loss(100.000%), sla_map=0x0
Seq(2 port4): state(alive), packet-loss(0.000%), latency(0.005), jitter(0.000), mos(4.404), bandwidth-up(999952), bandwidth-dw(999951), bandwidth-bi(1999903), sla_map=0x1
FGT-SD # get router info routing-table static
Routing table for VRF=0

S*      0.0.0.0/0 [1/0] via 198.18.2.1, port4, [2/0]
```

`state(dead)` pour le membre 1 : les sondes n'ont plus de réponse. Le FortiGate a **retiré** ce lien de la table de routage, et la route par défaut sort maintenant par `port4`. Pour l'utilisateur, il ne s'est rien passé :

```console
root@pc-sd:~# ping -c 2 100.64.0.10
PING 100.64.0.10 (100.64.0.10) 56(84) bytes of data.
64 bytes from 100.64.0.10: icmp_seq=1 ttl=62 time=0.007 ms
64 bytes from 100.64.0.10: icmp_seq=2 ttl=62 time=0.007 ms

--- 100.64.0.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.007/0.007/0.007/0.000 ms
```

::: remember
Une route statique ordinaire n'aurait rien vu : `port1` était toujours « up », et le trafic serait parti dans le vide. C'est la **sonde** qui fait la différence entre un lien allumé et un lien qui fonctionne.
:::

L'opérateur répare :

```ios
R-OPA#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-OPA(config)#interface GigabitEthernet0/1
R-OPA(config-if)#no shutdown
*Dec 22 07:33:33.102: %LINK-3-UPDOWN: Interface GigabitEthernet0/1, changed state to up
*Dec 22 07:33:33.102: %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/1, changed state to up
R-OPA(config-if)#end
*Dec 22 07:33:33.102: %SYS-5-CONFIG_I: Configured from console by console
```

Après quelques sondes réussies (`recoverytime`), le lien A reprend sa place :

```fortios
FGT-SD # diagnose sys sdwan health-check
Health Check(Qualite):
Seq(1 port1): state(alive), packet-loss(0.000%), latency(0.005), jitter(0.000), mos(4.404), bandwidth-up(999854), bandwidth-dw(999950), bandwidth-bi(1999804), sla_map=0x1
Seq(2 port4): state(alive), packet-loss(0.000%), latency(0.005), jitter(0.000), mos(4.404), bandwidth-up(999901), bandwidth-dw(999900), bandwidth-bi(1999801), sla_map=0x1
FGT-SD # get router info routing-table static
Routing table for VRF=0

S*      0.0.0.0/0 [1/0] via 198.18.1.1, port1, [1/0]

                  [1/0] via 198.18.2.1, port4, [2/0]
```

À ce stade, le laboratoire est dans l'état du point de contrôle `06-sdwan.json`.

### Exercices

1. Le lien A répond, mais sa latence passe de 10 à 400 millisecondes. Une simple route statique de secours aurait-elle basculé ? Et notre règle ?
2. Votre sonde interroge l'adresse du routeur de l'opérateur, juste au bout du câble. En quoi est-ce insuffisant ?
3. Pendant la bascule, les téléchargements en cours sont coupés, alors que les nouvelles pages s'affichent. Pourquoi ?

::: summary
- Le **SD-WAN** réunit plusieurs liens en une **zone** et choisit le meilleur chemin selon la qualité mesurée.
- Une interface ne rejoint un SD-WAN que si plus rien ne la référence ; on remplace partout l'interface par la zone.
- Les **membres** portent la passerelle et une priorité ; la route par défaut et les politiques désignent la **zone**.
- Une **sonde de santé** mesure en continu latence, gigue et perte ; un **SLA** fixe les seuils d'un lien acceptable.
- Une **règle** (`config service`) choisit le membre ; quand une sonde déclare un lien mort, sa route est retirée et le trafic passe par l'autre.
- `diagnose sys sdwan health-check` montre `state(alive|dead)`, les mesures et `sla_map`.
:::
