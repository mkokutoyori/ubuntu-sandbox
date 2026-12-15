## TP : dépanner le tunnel de Valmont

Trois pannes vont frapper le tunnel de Valmont, et le directeur vous appelle à chaque fois : « Valmont ne répond plus ! ». Votre travail n'est pas de **réparer au hasard**, mais de **diagnostiquer** : repérer, dans l'ordre, *à quelle couche* se trouve le problème.

### La méthode

Face à un VPN qui ne marche pas, on remonte toujours la même chaîne, du plus bas au plus haut :

1. **La passerelle distante est-elle joignable ?** (`execute ping`)
2. **La phase 1 est-elle montée ?** (authentification, secret, algorithmes)
3. **La phase 2 est-elle montée ?** (sélecteurs) : `get vpn ipsec tunnel summary`
4. **Le trafic arrive-t-il dans le tunnel ?** (route, politique)
5. **La politique de l'autre côté laisse-t-elle passer ?**

Une panne se trouve toujours à un seul de ces niveaux. Trouver lequel, c'est déjà la moitié du travail.

### Panne n° 1 : le secret ne correspond plus

Quelqu'un a changé le secret partagé sur `FGT-01`, sans prévenir Valmont :

```fortios
FGT-01 # config vpn ipsec phase1-interface
FGT-01 (phase1-interface) # edit "VPN-Valmont"
FGT-01 (VPN-Valmont) # set psksecret "UneAutreCle0000!"
FGT-01 (VPN-Valmont) # next
FGT-01 (phase1-interface) # end
FGT-01 # diagnose vpn ike gateway clear name VPN-Valmont
```

Résultat côté utilisateur :

```console
[root@pc-admin ~]# ping -c 2 -W 1 10.50.0.10
PING 10.50.0.10 (10.50.0.10) 56(84) bytes of data.

--- 10.50.0.10 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

Que dit l'état du tunnel ?

```fortios
FGT-01 # get vpn ipsec tunnel summary
'VPN-Valmont' 203.0.113.6:0  selectors(total,up): 1/0  rx(pkt,err): 3/0  tx(pkt,err): 3/0
```

`selectors(total,up): 1/0` : le sélecteur est déclaré, mais **aucun n'est actif**. Les deux FortiGate se joignent (on l'a vérifié) donc la panne est plus haut : l'authentification. On rétablit le secret :

```fortios
FGT-01 # config vpn ipsec phase1-interface
FGT-01 (phase1-interface) # edit "VPN-Valmont"
FGT-01 (VPN-Valmont) # set psksecret "CleDeLaCaisse2026!"
FGT-01 (VPN-Valmont) # next
FGT-01 (phase1-interface) # end
FGT-01 # diagnose vpn ike gateway clear name VPN-Valmont
```

```console
[root@pc-admin ~]# ping -c 2 -W 1 10.50.0.10
PING 10.50.0.10 (10.50.0.10) 56(84) bytes of data.
64 bytes from 10.50.0.10: icmp_seq=1 ttl=62 time=0.010 ms
64 bytes from 10.50.0.10: icmp_seq=2 ttl=62 time=0.010 ms

--- 10.50.0.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.010/0.010/0.010/0.000 ms
```

### Panne n° 2 : les sélecteurs ne sont plus miroirs

Un administrateur de Valmont a « corrigé » le réseau distant dans la phase 2 de `FGT-02` avec une mauvaise adresse :

```fortios
FGT-02 # config vpn ipsec phase2-interface
FGT-02 (phase2-interface) # edit "VPN-Valmont-P2"
FGT-02 (VPN-Valmont-P2) # set dst-subnet 192.168.99.0 255.255.255.0
FGT-02 (VPN-Valmont-P2) # next
FGT-02 (phase2-interface) # end
FGT-02 # diagnose vpn ike gateway clear name VPN-Valmont
```

```fortios
FGT-01 # get vpn ipsec tunnel summary
'VPN-Valmont' 203.0.113.6:0  selectors(total,up): 1/0  rx(pkt,err): 5/0  tx(pkt,err): 5/0
```

Même symptôme (`1/0`), mais cause différente : cette fois, la phase 1 est bonne, c'est la **phase 2** qui n'aboutit pas, parce que les deux côtés ne s'accordent pas sur le trafic à protéger. Pour les départager, on relit la phase 2 de chaque côté et on les compare. Réparation :

```fortios
FGT-02 # config vpn ipsec phase2-interface
FGT-02 (phase2-interface) # edit "VPN-Valmont-P2"
FGT-02 (VPN-Valmont-P2) # set dst-subnet 192.168.10.0 255.255.255.0
FGT-02 (VPN-Valmont-P2) # next
FGT-02 (phase2-interface) # end
FGT-02 # diagnose vpn ike gateway clear name VPN-Valmont
```

```console
[root@pc-admin ~]# ping -c 2 -W 1 10.50.0.10
PING 10.50.0.10 (10.50.0.10) 56(84) bytes of data.
64 bytes from 10.50.0.10: icmp_seq=1 ttl=62 time=0.010 ms
64 bytes from 10.50.0.10: icmp_seq=2 ttl=62 time=0.010 ms

--- 10.50.0.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.010/0.010/0.010/0.000 ms
```

### Panne n° 3 : le tunnel est monté, mais rien ne passe

Dernier cas, le plus vicieux : quelqu'un a supprimé la politique d'entrée de `FGT-02`.

```fortios
FGT-02 # config firewall policy
FGT-02 (policy) # delete 21
FGT-02 (policy) # end
```

```console
[root@pc-admin ~]# ping -c 2 -W 1 10.50.0.10
PING 10.50.0.10 (10.50.0.10) 56(84) bytes of data.

--- 10.50.0.10 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

Plus rien ne passe. Pourtant :

```fortios
FGT-01 # get vpn ipsec tunnel summary
'VPN-Valmont' 203.0.113.6:0  selectors(total,up): 1/1  rx(pkt,err): 7/0  tx(pkt,err): 9/0
```

`selectors(total,up): 1/1` : **le tunnel est parfaitement monté**. Voilà pourquoi il ne faut jamais s'arrêter à « le VPN est up ». Le tunnel n'est qu'une interface ; c'est la politique qui autorise le trafic à la traverser, et ici la politique d'arrivée de Valmont manque : le refus implicite jette les paquets à la sortie du tunnel. On la recrée :

```fortios
FGT-02 # config firewall policy
FGT-02 (policy) # edit 21
new entry '21' added
FGT-02 (21) # set name "Brumevent-vers-Valmont"
FGT-02 (21) # set srcintf "VPN-Valmont"
FGT-02 (21) # set dstintf "port1"
FGT-02 (21) # set srcaddr "NET-BRUMEVENT"
FGT-02 (21) # set dstaddr "NET-VALMONT"
FGT-02 (21) # set action accept
FGT-02 (21) # set schedule "always"
FGT-02 (21) # set service "ALL"
FGT-02 (21) # set logtraffic all
FGT-02 (21) # next
FGT-02 (policy) # end
```

```console
[root@pc-admin ~]# ping -c 2 -W 1 10.50.0.10
PING 10.50.0.10 (10.50.0.10) 56(84) bytes of data.
64 bytes from 10.50.0.10: icmp_seq=1 ttl=62 time=0.010 ms
64 bytes from 10.50.0.10: icmp_seq=2 ttl=62 time=0.010 ms

--- 10.50.0.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.010/0.010/0.010/0.000 ms
```

::: remember
Un VPN « up » ne veut pas dire un VPN « qui marche ». Trois couches distinctes, trois pannes distinctes : **authentification** (phase 1), **sélecteurs** (phase 2), **autorisation** (politiques). On vérifie chacune dans l'ordre.
:::

### Pour aller plus loin

- Que se passerait-il si la route `10.50.0.0/24` via le tunnel était supprimée sur `FGT-01` ? Quel message recevrait `PC-ADMIN` ?
- Les deux FortiGate sont chacun joignables en ping depuis l'autre. Quel réglage de `allowaccess` faudrait-il retirer pour qu'un attaquant d'Internet ne puisse pas sonder `wan1` ?

À ce stade, le laboratoire est dans l'état du point de contrôle `04-vpn-ipsec.json`.

::: summary
- On dépanne un VPN **par couches** : joignabilité, phase 1, phase 2, route, politiques.
- `selectors(total,up): 1/0` : le tunnel n'est pas monté (secret ou sélecteurs) ; `1/1` : il est monté, le problème est ailleurs.
- Un tunnel est une interface : sans politique dans les deux sens, rien ne le traverse.
:::
