## TP : dépanner avec méthode

Trois appels du directeur, trois pannes. Vous ne devinez pas : vous appliquez une méthode.

### La méthode en cinq questions

Face à un « ça ne marche plus », posez toujours, dans l'ordre :

1. **Qu'est-ce qui ne marche pas, précisément ?** De quelle machine vers quelle machine, sur quel service ? Un « Internet est en panne » n'est jamais un diagnostic.
2. **Qu'est-ce qui a changé ?** Le journal d'événements du chapitre précédent répond. Une panne a presque toujours une cause récente.
3. **Le trafic arrive-t-il au pare-feu ?** (le sniffer)
4. **Que décide le pare-feu ?** (`debug flow` : route, politique, traduction)
5. **Le trafic repart-il, et est-il compris de l'autre côté ?** (le sniffer en sortie, les sessions)

Chaque panne ci-dessous se règle avec les outils du chapitre 9. Notez que, pour chaque panne, nous suivons le même rituel : **symptôme, diagnostic, réparation, vérification**. Cette dernière étape est essentielle : on ne déclare jamais une panne résolue sans l'avoir **testée**.

### Panne n° 1 : le site web n'est plus joignable depuis Internet

Quelqu'un a « mis de côté » une politique. Le directeur : « Les clients n'arrivent plus sur le site de rendez-vous. »

```fortios
FGT-01 # config firewall policy
FGT-01 (policy) # edit 3
FGT-01 (3) # set status disable
FGT-01 (3) # next
FGT-01 (policy) # end
```

D'abord, le symptôme, depuis « Internet » (le code 28 signifie que la connexion a expiré) :

```console
root@internet:~# curl -sS -m 5 http://203.0.113.2/; echo "[code=$?]"
curl: (28) Failed to connect to 203.0.113.2 port 80 after 5000 ms: Timeout was reached
[code=28]
```

Question 3 : le trafic arrive-t-il ? Armons la trace (nous avions déjà vu la méthode) puis rejouons la requête :

```fortios
FGT-01 # diagnose debug reset
FGT-01 # diagnose debug flow filter clear
FGT-01 # diagnose debug flow filter daddr 203.0.113.2
FGT-01 # diagnose debug flow show function-name disable
do not show function name
FGT-01 # diagnose debug flow trace start 20
FGT-01 # diagnose debug enable
```

```console
root@internet:~# curl -sS -m 5 http://203.0.113.2/; echo "[code=$?]"
curl: (28) Failed to connect to 203.0.113.2 port 80 after 5000 ms: Timeout was reached
[code=28]
```

Que décide le pare-feu ?

```fortios
FGT-01 # diagnose debug enable
id=20085 trace_id=2 msg="vd-root:0 received a packet(proto=6, 198.51.100.10:34186->203.0.113.2:80) tun_id=0.0.0.0 from wan1."
id=20085 trace_id=2 msg="find a route: flag=04000000 gw-203.0.113.2 via port2"
id=20085 trace_id=2 msg="Denied by forward policy check (policy 0)"
[... 14 lignes omises ...]
id=20085 trace_id=7 msg="Denied by forward policy check (policy 0)"
```

Le trafic **arrive** (`from wan1`), est **correctement dirigé** (`via port2`, donc la VIP traduit bien) mais est **refusé par la politique 0**, le refus implicite : aucune politique ne le laisse passer. La politique qui devait le faire, la numéro 3, a un problème :

```fortios
FGT-01 # show firewall policy 3
config firewall policy
    edit 3
        set status disable
        set name "Internet-vers-Web"
        set uuid 445954fe-8098-1ee7-98d2-03852fe84117
        set srcintf "wan1"
        set dstintf "port2"
        set action accept
        set srcaddr "all"
        set dstaddr "VIP-WEB"
        set schedule "always"
        set service "HTTP"
        set logtraffic all
    next
end
```

`set status disable` : elle est désactivée. On la réactive, et on vérifie :

```fortios
FGT-01 # config firewall policy
FGT-01 (policy) # edit 3
FGT-01 (3) # set status enable
FGT-01 (3) # next
FGT-01 (policy) # end
FGT-01 # diagnose debug reset
```

```console
root@internet:~# curl -sS -m 5 http://203.0.113.2/
<html><body><h1>Caisse locale de Brumevent - prise de rendez-vous</h1></body></html>
```

### Panne n° 2 : les postes n'accèdent plus à Internet

Plus aucun poste du LAN ne sort. Le directeur est catégorique : « Rien n'a changé ! »

```fortios
FGT-01 # config firewall policy
FGT-01 (policy) # edit 1
FGT-01 (1) # set dstintf "port3"
FGT-01 (1) # next
FGT-01 (policy) # end
```

(Rien n'a changé… sauf que quelqu'un vient de modifier la politique 1.) Armons la trace, reproduisons le symptôme :

```fortios
FGT-01 # diagnose debug reset
FGT-01 # diagnose debug flow filter clear
FGT-01 # diagnose debug flow filter saddr 192.168.10.10
FGT-01 # diagnose debug flow show function-name disable
do not show function name
FGT-01 # diagnose debug flow trace start 20
FGT-01 # diagnose debug enable
```

```console
root@pc-admin:~# curl -sS -m 5 http://198.51.100.10/; echo "[code=$?]"
curl: (28) Failed to connect to 198.51.100.10 port 80 after 5000 ms: Timeout was reached
[code=28]
```

```fortios
FGT-01 # diagnose debug enable
id=20085 trace_id=9 msg="vd-root:0 received a packet(proto=6, 192.168.10.10:34872->198.51.100.10:80) tun_id=0.0.0.0 from port1."
id=20085 trace_id=9 msg="find a route: flag=04000000 gw-198.51.100.10 via wan1"
id=20085 trace_id=9 msg="Denied by forward policy check (policy 0)"
[... 5 lignes omises ...]
id=20085 trace_id=11 msg="Denied by forward policy check (policy 0)"
```

Remarquez la différence avec la panne précédente : le routage dit `via wan1` (le chemin de sortie réel), mais la politique 1 est configurée pour sortir par `port3`. La politique et le routage sont **en désaccord** : le paquet sort par `wan1`, mais aucune politique ne couvre `port1 → wan1`. Résultat : politique 0. La leçon : l'interface de sortie d'une politique **doit correspondre** à l'interface choisie par le routage. Réparation :

```fortios
FGT-01 # config firewall policy
FGT-01 (policy) # edit 1
FGT-01 (1) # set dstintf "wan1"
FGT-01 (1) # next
FGT-01 (policy) # end
FGT-01 # diagnose debug reset
```

```console
root@pc-admin:~# curl -sS -m 5 http://198.51.100.10/
<html><body><h1>Bienvenue sur Internet</h1></body></html>
```

### Panne n° 3 : le site répond… dans le vide

Troisième appel : le site web est « tombé », alors que la politique est en place et active. Après un changement sur le serveur, quelqu'un a mis à jour l'objet VIP.

```fortios
FGT-01 # config firewall vip
FGT-01 (vip) # edit "VIP-WEB"
FGT-01 (VIP-WEB) # set mappedip "192.168.20.99"
FGT-01 (VIP-WEB) # next
FGT-01 (vip) # end
```

```console
root@internet:~# curl -sS -m 5 http://203.0.113.2/; echo "[code=$?]"
curl: (28) Failed to connect to 203.0.113.2 port 80 after 5000 ms: Timeout was reached
[code=28]
```

Cette fois, le pare-feu laisse passer (la politique est bonne). Regardons la **table des sessions**, qui montre ce que le pare-feu a réellement fait de la connexion :

```fortios
FGT-01 # diagnose sys session filter clear
FGT-01 # diagnose sys session filter src 198.51.100.10
FGT-01 # diagnose sys session list
session info: proto=6 proto_state=02 duration=5 expire=7 timeout=10
flags=00000000 sockflag=00000000 sockport=0 av_idx=0 use=3
origin-shaper=
reply-shaper=
per_ip_shaper=
class_id=0 ha_id=0 policy_dir=0 tunnel=/ vlan_cos=0/255
state=may_dirty
statistic(bytes/packets/allow_err): org=180/3/1 reply=0/0/1 tuples=2
tx speed(Bps/kbps): 0/0 rx speed(Bps/kbps): 0/0
[... 2 lignes omises ...]
hook=pre dir=org act=dnat 198.51.100.10:55988->203.0.113.2:80(192.168.20.99:80)
hook=post dir=reply act=dnat 192.168.20.99:80->198.51.100.10:55988(198.51.100.10:55988)
misc=0 policy_id=3 auth_info=0 chk_client_info=0 vd=0
serial=0000000a tos=ff/ff app_list=0 app=0 url_cat=0
total session 1
FGT-01 # diagnose sys session filter clear
```

La ligne `act=dnat 198.51.100.10:…->203.0.113.2:80(192.168.20.99:80)` est le coupable : le FortiGate traduit l'adresse vers `192.168.20.99`, une adresse où **aucun serveur ne répond**. Les paquets partent, personne ne répond (`reply=0/0/1`). La VIP pointe vers la mauvaise adresse. Réparation (en pensant à vider les sessions mortes) :

```fortios
FGT-01 # config firewall vip
FGT-01 (vip) # edit "VIP-WEB"
FGT-01 (VIP-WEB) # set mappedip "192.168.20.10"
FGT-01 (VIP-WEB) # next
FGT-01 (vip) # end
FGT-01 # diagnose sys session clear
1 sessions cleared (no filter set: the whole table)
```

```console
root@internet:~# curl -sS -m 5 http://203.0.113.2/
<html><body><h1>Caisse locale de Brumevent - prise de rendez-vous</h1></body></html>
```

::: remember
Trois pannes, trois outils : la **trace** (`debug flow`) quand le pare-feu **refuse**, la **table des sessions** quand il **accepte mais que rien ne revient**, et le **sniffer** pour confirmer ce qui entre et ce qui sort. Commencez toujours par préciser le symptôme.
:::

::: summary
- Une méthode en cinq questions : quel symptôme précis, qu'est-ce qui a changé, le trafic arrive-t-il, que décide le pare-feu, repart-il et est-il compris.
- Refus : `debug flow` (politique 0 = refus implicite). Acceptation sans retour : la table des sessions et la traduction appliquée.
- L'interface de sortie d'une politique doit correspondre à celle du routage.
- On ne déclare une panne résolue qu'après l'avoir **testée**.
:::
