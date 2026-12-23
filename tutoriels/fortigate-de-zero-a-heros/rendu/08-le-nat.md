## La traduction d'adresses : le NAT

Notre poste `PC-ADMIN` a l'adresse `192.168.10.10`. Or cette adresse est **privée** : elle est réservée aux réseaux internes, et aucun routeur d'Internet ne la transmet. Alors comment la page du serveur « Internet » a-t-elle pu revenir jusqu'à nous ?

Réponse : le FortiGate a menti. Il a remplacé, sur les paquets sortants, l'adresse du poste par la sienne, et fait l'inverse au retour. Ce mensonge organisé s'appelle le **NAT** (*Network Address Translation*, traduction d'adresses réseau).

### Une histoire de courrier

Imaginez une grande entreprise où les employés n'ont pas d'adresse postale personnelle : tout le courrier sort sous l'adresse de l'entreprise, « 12 rue du Port ». Quand un fournisseur répond, il écrit à cette adresse ; le service courrier lit la référence de la commande et remet le pli au bon employé. Le FortiGate est ce service courrier : il garde un carnet (la table des sessions) qui lui dit pour qui est chaque réponse.

### Deux familles de NAT

On distingue deux sens, selon ce qu'on traduit :

| Type | On traduit… | Pour… | FortiOS l'appelle |
|------|-------------|-------|-------------------|
| **SNAT** (*source NAT*) | l'adresse **source** | faire sortir des machines privées sur Internet | `nat enable` dans la politique, éventuellement un **IP pool** |
| **DNAT** (*destination NAT*) | l'adresse **destination** | publier un serveur interne vers l'extérieur | un objet **VIP** (*virtual IP*) |

### SNAT : sortir sur Internet

Nous l'avons déjà utilisé : c'est le `set nat enable` de notre première politique. Dans ce cas, le FortiGate remplace l'adresse source par **l'adresse de l'interface de sortie** (ici `203.0.113.2`) et choisit un port source libre. Plusieurs postes peuvent ainsi partager *une seule* adresse publique : c'est ce qu'on appelle aussi le **PAT** (*Port Address Translation*) ou la surcharge, parce que ce sont les ports qui distinguent les conversations.

Vous avez vu la ligne dans la session, au chapitre précédent :

```text
hook=post dir=org act=snat 192.168.10.10:34294->198.51.100.10:80(203.0.113.2:34294)
```

Lisez-la de gauche à droite : à la sortie (`post`), pour le sens aller (`org`), on fait une traduction de source (`snat`) : `192.168.10.10:34294` devient `203.0.113.2:34294`. Chez vous, le port sera un autre, puisque Linux le tire à chaque connexion ; ce qui compte, c'est l'adresse qui change.

::: info
Il est possible de choisir une autre adresse de sortie avec un **IP pool** (`config firewall ippool`), un objet qui regroupe une ou plusieurs adresses publiques. C'est utile quand l'entreprise possède un bloc d'adresses et veut, par exemple, faire sortir le service comptable avec une adresse dédiée, que les partenaires peuvent autoriser chez eux.
:::

### DNAT : publier un serveur

Notre serveur web est dans la DMZ, en `192.168.20.10`, une adresse privée. Pour qu'un client d'Internet puisse le joindre, il faut un point d'entrée **public** : l'adresse du FortiGate, `203.0.113.2`. Le FortiGate doit alors dire : « tout ce qui arrive sur `203.0.113.2`, port 80, c'est pour le serveur web, retraduis l'adresse de destination ».

On décrit cette correspondance avec un objet **VIP** (*virtual IP*) :

```fortios
FGT-01 # config firewall vip
FGT-01 (vip) # edit "VIP-WEB"
new entry 'VIP-WEB' added
FGT-01 (VIP-WEB) # set extintf "wan1"
FGT-01 (VIP-WEB) # set extip 203.0.113.2
FGT-01 (VIP-WEB) # set mappedip "192.168.20.10"
FGT-01 (VIP-WEB) # set portforward enable
FGT-01 (VIP-WEB) # set protocol tcp
FGT-01 (VIP-WEB) # set extport 80
FGT-01 (VIP-WEB) # set mappedport 80
FGT-01 (VIP-WEB) # next
FGT-01 (vip) # end
FGT-01 # show firewall vip
config firewall vip
    edit "VIP-WEB"
        set uuid 6587004c-72ef-5a81-0874-f3e69f53a387
        set extip 203.0.113.2
        set mappedip "192.168.20.10"
        set extintf "wan1"
        set portforward enable
        set protocol tcp
        set extport 80
        set mappedport 80
    next
end
```

Lisons-le :

- `extintf "wan1"` : la VIP est visible sur l'interface `wan1` ;
- `extip 203.0.113.2` : l'adresse **externe**, celle que les clients connaissent ;
- `mappedip "192.168.20.10"` : l'adresse **réelle** du serveur ;
- `portforward enable`, `extport 80`, `mappedport 80` : on ne redirige que le port 80 (une redirection de port), et non toute l'adresse.

::: info
L'ordre des `set` compte : `protocol` n'est accepté qu'*après* `portforward enable`, car le protocole n'a de sens qu'avec une redirection de port. Dans le cas contraire, FortiOS répond par une erreur (`Command fail. Return code -61`), et le simulateur ajoute une ligne `NOTE:` qui en donne la raison. Ces lignes `NOTE:` sont une aide du simulateur : un vrai boîtier ne les affiche pas.
:::

### Une VIP ne suffit pas : il faut une politique

C'est l'erreur la plus fréquente : on crée la VIP et on s'étonne que rien ne marche. **La VIP ne fait que traduire ; c'est la politique qui autorise.** Elle s'écrit de façon un peu particulière : la **destination** est l'objet VIP lui-même (et non l'adresse réelle du serveur) :

```fortios
FGT-01 # config firewall policy
FGT-01 (policy) # edit 3
new entry '3' added
FGT-01 (3) # set name "Internet-vers-Web"
FGT-01 (3) # set srcintf "wan1"
FGT-01 (3) # set dstintf "port2"
FGT-01 (3) # set srcaddr "all"
FGT-01 (3) # set dstaddr "VIP-WEB"
FGT-01 (3) # set service "HTTP"
FGT-01 (3) # set action accept
FGT-01 (3) # set schedule "always"
FGT-01 (3) # set logtraffic all
FGT-01 (3) # next
FGT-01 (policy) # end
```

Dans la politique, `dstaddr "VIP-WEB"`, `srcintf wan1` et `dstintf port2` : « ce qui arrive de `wan1` à destination de la VIP, sort par `port2` ». Le FortiGate sait vers quelle interface partir parce que, **après** la traduction, l'adresse `192.168.20.10` est dans le réseau de `port2`.

Testons depuis « Internet » :

```console
root@internet:~# curl -s http://203.0.113.2/
<html><body><h1>Caisse locale de Brumevent - prise de rendez-vous</h1></body></html>
```

Le serveur de la DMZ répond. Regardons la session telle que la voit le FortiGate (on filtre d'abord pour ne garder que celle de notre test) :

```fortios
FGT-01 # diagnose sys session filter clear
FGT-01 # diagnose sys session filter src 198.51.100.10
FGT-01 # diagnose sys session list
session info: proto=6 proto_state=05 duration=0 expire=0 timeout=1
flags=00000000 sockflag=00000000 sockport=0 av_idx=0 use=3
origin-shaper=
reply-shaper=
per_ip_shaper=
class_id=0 ha_id=0 policy_dir=0 tunnel=/ vlan_cos=0/255
state=may_dirty
statistic(bytes/packets/allow_err): org=394/6/1 reply=589/5/1 tuples=2
tx speed(Bps/kbps): 0/0 rx speed(Bps/kbps): 0/0
orgin->sink: org pre->post, reply pre->post dev=10->4/4->10
gwy=192.168.20.1/203.0.113.1
hook=pre dir=org act=dnat 198.51.100.10:50298->203.0.113.2:80(192.168.20.10:80)
hook=post dir=reply act=dnat 192.168.20.10:80->198.51.100.10:50298(198.51.100.10:50298)
misc=0 policy_id=3 auth_info=0 chk_client_info=0 vd=0
serial=00000005 tos=ff/ff app_list=0 app=0 url_cat=0
total session 1
FGT-01 # diagnose sys session filter clear
```

Cherchez la ligne `hook=pre dir=org act=dnat` : le paquet entrant a été traduit en DNAT, de `203.0.113.2:80` vers `192.168.20.10:80`.

::: warning
N'oubliez pas : la politique ne mentionne que `HTTP`. Un client d'Internet qui tenterait un autre port sur la même adresse (SSH, par exemple) serait **refusé**, parce qu'aucune politique ne l'autorise. C'est exactement ce que l'on veut : on n'expose que ce qui est publié, rien de plus.
:::

### Ordre des opérations

Ce que le pare-feu fait d'un paquet suit un ordre précis, que l'on retrouvera dans le chapitre suivant :

1. le paquet arrive sur une interface ;
2. le **DNAT** (les VIP) est appliqué en premier : l'adresse de destination devient l'adresse réelle ;
3. le **routage** décide de l'interface de sortie ;
4. la **politique** est cherchée avec les adresses *déjà traduites* (mais on écrit la VIP dans `dstaddr`) ;
5. le **SNAT** est appliqué en dernier, à la sortie.

Cet ordre explique la plupart des mystères de NAT : « pourquoi ma règle ne correspond pas ? » Parce que le paquet a déjà changé d'adresse avant d'arriver à elle.

### Exercices

1. Le serveur web doit maintenant répondre aussi en HTTPS, sur la même adresse publique. Que faut-il ajouter ? Écrivez-le.
2. `PC-ADMIN` et un second poste sortent au même instant vers le même serveur, avec le même port source `50000`. Comment le FortiGate distingue-t-il les réponses ?
3. Dans la politique qui publie le serveur, un collègue remplace la destination `VIP-WEB` par l'adresse privée `192.168.20.10`. Que se passe-t-il ?

::: summary
- Le **NAT** remplace des adresses dans les paquets. **SNAT** traduit la source (sortir sur Internet), **DNAT** traduit la destination (publier un serveur).
- Le SNAT s'active par `set nat enable` dans la politique ; plusieurs machines partagent une adresse grâce aux ports (**PAT**). Un **IP pool** permet de choisir d'autres adresses de sortie.
- Un serveur se publie avec un objet **VIP**, puis une **politique** qui prend la VIP comme destination.
- Une VIP traduit, la politique autorise : sans politique, rien ne passe.
- La table des sessions affiche les traductions : `act=snat`, `act=dnat`.
:::
