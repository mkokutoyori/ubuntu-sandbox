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
hook=post dir=org act=snat 192.168.10.10:{{var:PORT_SNAT}}->198.51.100.10:80(203.0.113.2:{{var:PORT_SNAT}})
```

Lisez-la de gauche à droite : à la sortie (`post`), pour le sens aller (`org`), on fait une traduction de source (`snat`) : `192.168.10.10:{{var:PORT_SNAT}}` devient `203.0.113.2:{{var:PORT_SNAT}}`. Chez vous, le port sera un autre, puisque Linux le tire à chaque connexion ; ce qui compte, c'est l'adresse qui change.

::: info
Il est possible de choisir une autre adresse de sortie avec un **IP pool** (`config firewall ippool`), un objet qui regroupe une ou plusieurs adresses publiques. C'est utile quand l'entreprise possède un bloc d'adresses et veut, par exemple, faire sortir le service comptable avec une adresse dédiée, que les partenaires peuvent autoriser chez eux.
:::

### DNAT : publier un serveur

Notre serveur web est dans la DMZ, en `192.168.20.10`, une adresse privée. Pour qu'un client d'Internet puisse le joindre, il faut un point d'entrée **public** : l'adresse du FortiGate, `203.0.113.2`. Le FortiGate doit alors dire : « tout ce qui arrive sur `203.0.113.2`, port 80, c'est pour le serveur web, retraduis l'adresse de destination ».

On décrit cette correspondance avec un objet **VIP** (*virtual IP*) :

{{step:ch8-vip}}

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

{{step:ch8-politique-web}}

Dans la politique, `dstaddr "VIP-WEB"`, `srcintf wan1` et `dstintf port2` : « ce qui arrive de `wan1` à destination de la VIP, sort par `port2` ». Le FortiGate sait vers quelle interface partir parce que, **après** la traduction, l'adresse `192.168.20.10` est dans le réseau de `port2`.

Testons depuis « Internet » :

{{step:ch8-curl-vip}}

Le serveur de la DMZ répond. Regardons la session telle que la voit le FortiGate (on filtre d'abord pour ne garder que celle de notre test) :

{{step:ch8-session-vip}}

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
