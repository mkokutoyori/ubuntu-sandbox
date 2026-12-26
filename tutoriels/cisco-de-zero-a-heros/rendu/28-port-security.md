## Une prise, un visage : port-security

La prise de la galerie ne devrait accueillir qu'une machine à la fois : celle du visiteur. Pas dix mille visages par minute. Pas deux, même. Disons-le au commutateur.

### La consigne du gardien

```ios
SW-ACCUEIL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ACCUEIL(config)#interface FastEthernet0/1
SW-ACCUEIL(config-if)#switchport port-security
SW-ACCUEIL(config-if)#switchport port-security maximum 2
SW-ACCUEIL(config-if)#switchport port-security mac-address sticky
SW-ACCUEIL(config-if)#switchport port-security violation restrict
SW-ACCUEIL(config-if)#interface range FastEthernet0/2 - 3
SW-ACCUEIL(config-if-range)#switchport port-security
SW-ACCUEIL(config-if-range)#switchport port-security maximum 1
SW-ACCUEIL(config-if-range)#switchport port-security mac-address sticky
SW-ACCUEIL(config-if-range)#switchport port-security violation shutdown
SW-ACCUEIL(config-if-range)#exit
SW-ACCUEIL(config)#errdisable recovery cause psecure-violation
SW-ACCUEIL(config)#errdisable recovery interval 300
SW-ACCUEIL(config)#end
```

Lisons :

- `switchport port-security` : la surveillance est active. Sans cette ligne, **les suivantes ne font rien**, et le commutateur ne vous préviendra pas ;
- `maximum 1` : un seul visage. À la billetterie, deux : le poste de Nour, et le petit terminal qu'on y branche le samedi ;
- `mac-address sticky` : *retiens le premier que tu vois*. Personne n'aura à recopier d'adresses ;
- `violation` : que faire du visage de trop.

| Le mot | Ce qui arrive à l'inconnu | Ce que vous savez | Où l'employer |
|---|---|---|---|
| `protect` | ses trames sont jetées | rien | presque jamais |
| `restrict` | ses trames sont jetées | un compteur et une ligne de journal | un poste de travail : Nour continue de vendre |
| `shutdown` | **la prise s'éteint** | un compteur, une ligne, et une prise noire | un lieu public |

```ios
SW-ACCUEIL#show port-security
Secure Port  MaxSecureAddr  CurrentAddr  SecurityViolation  Security Action
                (Count)       (Count)          (Count)
---------------------------------------------------------------------------
      Fa0/1              2            0                  0         Restrict
      Fa0/2              1            0                  0         Shutdown
      Fa0/3              1            0                  0         Shutdown
---------------------------------------------------------------------------

Total Addresses in System: 0
```

### Le gardien mémorise

```console
root@pc-visiteur:~# dhclient eth0 2>/dev/null; ping -c 1 10.1.40.1
PING 10.1.40.1 (10.1.40.1) 56(84) bytes of data.
64 bytes from 10.1.40.1: icmp_seq=1 ttl=255 time=0.041 ms

--- 10.1.40.1 ping statistics ---
1 packets transmitted, 1 received, 0% packet loss, time 0ms
rtt min/avg/max/mdev = 0.041/0.041/0.041/0.000 ms
```

```console
root@pc-intrus:~# dhclient eth0 2>/dev/null; ping -c 1 10.1.40.1
PING 10.1.40.1 (10.1.40.1) 56(84) bytes of data.
64 bytes from 10.1.40.1: icmp_seq=1 ttl=255 time=0.041 ms

--- 10.1.40.1 ping statistics ---
1 packets transmitted, 1 received, 0% packet loss, time 0ms
rtt min/avg/max/mdev = 0.041/0.041/0.041/0.000 ms
```

```ios
SW-ACCUEIL#show port-security address | include Sticky
  40    0200.0000.0078    SecureSticky    Fa0/2    -
  40    0200.0000.0128    SecureSticky    Fa0/3    -
```

`SecureSticky` : les deux premiers visages sont notés, avec leur pièce. Ces lignes entrent dans la configuration en cours ; il faudra donc **enregistrer** pour qu'elles survivent à un redémarrage.

### L'intrus change de visage

Reprenons la chaise pliante :

```console
root@pc-intrus:~# ip link set eth0 down; macchanger -m 02:22:22:22:22:02 eth0; ip link set eth0 up
Current MAC:   02:00:00:00:01:28 (unknown)
Permanent MAC: 02:00:00:00:01:28 (unknown)
New MAC:       02:22:22:22:22:02 (unknown)
root@pc-intrus:~# arping -c 3 -I eth0 10.1.40.1
ARPING 10.1.40.1 from 10.1.40.13 eth0
Sent 3 probes (3 broadcast(s))
Received 0 response(s)
```

Aucune réponse. Que s'est-il passé ?

```ios
SW-ACCUEIL#show port-security interface FastEthernet0/3
Port Security              : Enabled
Port Status                : Secure-shutdown
Violation Mode             : Shutdown
Aging Time                 : 0 mins
Aging Type                 : Absolute
SecureStatic Address Aging : Disabled
Maximum MAC Addresses      : 1
Total MAC Addresses        : 1
Configured MAC Addresses   : 0
Sticky MAC Addresses       : 1
Last Source Address:Vlan   : 0222.2222.2202:40
Security Violation Count   : 1
```

`Secure-shutdown`. Au tout premier mot prononcé avec un autre visage, la prise s'est éteinte. L'inondation MAC de tout à l'heure se serait arrêtée à la deuxième trame.

```ios
SW-ACCUEIL#show logging | include PSECURE|ERR_DISABLE
*Jan  4 10:04:40.898 CET: %PM-4-ERR_DISABLE: psecure-violation error detected on Fa0/3, putting Fa0/3 in err-disable state
*Jan  4 10:04:40.898 CET: %PORT_SECURITY-2-PSECURE_VIOLATION: Security violation occurred, caused by MAC address 0222.2222.2202 on port FastEthernet0/3.
```

Et le journal, parti vers le serveur au même instant (chapitre 22), donne le lieu, l'heure et le faux visage.

::: remember
Une prise **err-disabled** n'est pas en panne : elle est punie. On va d'abord voir *qui* était dessus, ensuite seulement on la rallume.
:::

### Lever la punition

```console
root@pc-intrus:~# ip link set eth0 down; macchanger -p eth0; ip link set eth0 up
Current MAC:   02:22:22:22:22:02 (unknown)
Permanent MAC: 02:00:00:00:01:28 (unknown)
New MAC:       02:00:00:00:01:28 (unknown)
```

```ios
SW-ACCUEIL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ACCUEIL(config)#interface FastEthernet0/3
SW-ACCUEIL(config-if)#shutdown
SW-ACCUEIL(config-if)#no shutdown
*Jan  4 10:04:49.899 CET: %LINK-3-UPDOWN: Interface FastEthernet0/3, changed state to up
SW-ACCUEIL(config-if)#end
```

```console
root@pc-intrus:~# dhclient eth0 2>/dev/null; ping -c 1 10.1.40.1
PING 10.1.40.1 (10.1.40.1) 56(84) bytes of data.
64 bytes from 10.1.40.1: icmp_seq=1 ttl=255 time=0.036 ms

--- 10.1.40.1 ping statistics ---
1 packets transmitted, 1 received, 0% packet loss, time 0ms
rtt min/avg/max/mdev = 0.036/0.036/0.036/0.000 ms
```

`shutdown` puis `no shutdown` : il faut éteindre une prise déjà éteinte pour pouvoir la rallumer. Et si personne ne vient, les deux lignes `errdisable recovery` posées plus haut la rallumeront seules, au bout de cinq minutes. Dans une galerie, c'est raisonnable : le visiteur maladroit se réconcilie tout seul, l'attaquant perd cinq minutes à chaque essai.

### Ce que port-security ne fait pas

::: question
Et si l'intrus copie **le visage de Nour** et se branche à sa place ?
:::

Alors il passe. Port-security compte des visages, il ne vérifie pas des identités : souvenez-vous, une adresse MAC s'écrit au crayon. Cette protection arrête l'inondation, les petits commutateurs clandestins sous les bureaux et les curieux. Pour demander **qui** l'on est avant d'ouvrir une prise, il existe **802.1X**, qui interroge le registre RADIUS du chapitre 20. Nous en reparlerons en conclusion.

### Exercice

Firmin remplace l'ordinateur du visiteur par un neuf, sur la **même** prise. Que va-t-il se passer, et quelles commandes taperez-vous ?

::: info
**Correction.** Nouvelle machine, nouveau visage : violation, prise éteinte. L'ancien visage est « collé », rallumer ne suffit donc pas. Il faut l'oublier d'abord :

`clear port-security sticky interface FastEthernet0/2`, puis `shutdown` et `no shutdown` sur la prise. Le premier visage vu sera celui de la nouvelle machine. Et `write memory`.
:::

### En résumé

- `switchport port-security` active la surveillance ; `maximum`, `sticky` et `violation` la règlent.
- `restrict` pour un collègue, `shutdown` pour un lieu public.
- Une prise err-disabled se relève après enquête, par `shutdown` puis `no shutdown`, ou toute seule avec `errdisable recovery`.
- Compter les visages n'est pas vérifier les identités.
