## Repousser les attaques, reconnaître les applications

Deux questions restent ouvertes à Clairval. Notre serveur de rendez-vous est publié sur Internet, où des robots essaient jour et nuit toutes les failles connues : la politique laisse passer le port 80, donc l'attaque aussi. Et du côté des agents, comment empêcher un petit malin de contourner nos règles en faisant passer un tunnel par un port autorisé ?

Deux profils répondent à ces questions : l'**IPS** et le **contrôle des applications**.

### L'IPS : reconnaître un geste d'attaque

L'**IPS** (*Intrusion Prevention System*, prévention d'intrusion) compare le trafic à un catalogue de **signatures**. Une signature décrit un geste suspect, comme un portrait-robot décrit un malfaiteur.

Prenons un grand classique, la **traversée de répertoires**. Un site qui affiche des documents reçoit une demande comme `lire?fichier=brochure.pdf`. Un attaquant essaie alors `lire?fichier=../../etc/passwd`, en espérant que le serveur, mal programmé, remonte l'arborescence et lui livre la liste de ses comptes. Aucun visiteur honnête n'écrit `/etc/passwd` dans une adresse. Voilà un excellent signe distinctif !

Un vrai boîtier reçoit de FortiGuard des milliers de signatures. Notre laboratoire n'a pas d'abonnement, et c'est tant mieux : nous allons **écrire la nôtre**.

```fortios
FGT-CLV # config ips custom
FGT-CLV (custom) # edit "Clairval.Lecture.Passwd"
new entry 'Clairval.Lecture.Passwd' added
FGT-CLV (Clairval.Lecture~swd) # set signature 'F-SBID( --name "Clairval.Lecture.Passwd"; --protocol tcp; --service HTTP; --flow from_client; --pattern "/etc/passwd"; --context uri; --no_case; --severity high; )'
FGT-CLV (Clairval.Lecture~swd) # set action block
FGT-CLV (Clairval.Lecture~swd) # next
FGT-CLV (custom) # end
```

Décortiquons ce charabia, qui se lit très bien une fois découpé :

- `--name` : le nom qui apparaîtra dans les journaux ;
- `--protocol tcp`, `--service HTTP` : où chercher ;
- `--flow from_client` : seulement dans ce qu'envoie le client ;
- `--pattern "/etc/passwd"` et `--context uri` : le motif, et l'endroit où il doit se trouver, l'adresse demandée ;
- `--no_case` : sans tenir compte des majuscules ;
- `--severity high` : la gravité.

Ces signatures sont rassemblées dans un **capteur** (*sensor*), qui dit lesquelles surveiller et quoi faire :

```fortios
FGT-CLV # config ips sensor
FGT-CLV (sensor) # edit "IPS-Publication"
new entry 'IPS-Publication' added
FGT-CLV (IPS-Publication) # set comment "Protege les serveurs publies"
FGT-CLV (IPS-Publication) # config entries
FGT-CLV (entries) # edit 1
new entry '1' added
FGT-CLV (1) # set severity high critical
FGT-CLV (1) # set status enable
FGT-CLV (1) # set action block
FGT-CLV (1) # next
FGT-CLV (entries) # end
FGT-CLV (IPS-Publication) # next
FGT-CLV (sensor) # end
FGT-CLV # show ips sensor IPS-Publication
config ips sensor
    edit "IPS-Publication"
        set comment "Protege les serveurs publies"
        config entries
            edit 1
                set severity high critical
                set status enable
                set action block
            next
        end
    next
end
```

Plutôt que de nommer les signatures une à une, le capteur en désigne une famille : toutes celles de gravité haute ou critique. Notre signature en fait partie ; celles que FortiGuard ajouterait demain en feraient partie aussi. On attache le capteur à la politique qui publie les serveurs :

```fortios
FGT-CLV # config firewall policy
FGT-CLV (policy) # edit 10
FGT-CLV (10) # set utm-status enable
FGT-CLV (10) # set inspection-mode flow
FGT-CLV (10) # set ips-sensor "IPS-Publication"
FGT-CLV (10) # next
This policy has the following warnings:
The non-inspection profile doesn't perform SSL inspection.
FGT-CLV (policy) # end
```

Passons du côté obscur, et attaquons depuis Internet :

```console
root@sites:~# curl -sS -m 5 "http://192.0.2.9/lire?fichier=../../etc/passwd"; echo "[code=$?]"
curl: (28) Operation timed out after 5000 milliseconds with 0 bytes received
[code=28]
```

Le silence complet : la requête a été jetée au milieu de la conversation. Aucune page d'explication, cette fois : on n'en doit pas à un attaquant. Le site répond-il toujours aux gens bien élevés ?

```console
root@sites:~# curl -sS -m 5 http://192.0.2.9/
<html><body><h1>Agence de Clairval - prise de rendez-vous</h1></body></html>
```

Oui. Et le journal garde la trace de la tentative :

```fortios
FGT-CLV # execute log filter reset
FGT-CLV # execute log filter category 4
FGT-CLV # execute log display
1 logs found.
1 logs returned.
100.0% of logs has been searched.

1: date=2026-12-22 time=08:42:22 eventtime=1797925342623968500 logid="0419016384" type="utm" subtype="ips" level="alert" vd="root" devname="FGT-CLV" devid="FGVMEV0025209356" eventtype="signature" policyid=10 sessionid=10 srcip=198.51.100.20 srcport=32958 srcintf="wan1" dstip=192.0.2.9 dstport=80 dstintf="port2" proto=6 service="HTTP" profile="IPS-Publication" action="dropped" direction="outgoing" attack="Clairval.Lecture.Passwd" severity="high" msg="Clairval.Lecture.Passwd"
```

L'adresse de l'attaquant, la cible, le nom de l'attaque, sa gravité, et surtout `action="dropped"` : elle a été **arrêtée**. Avec `detected`, elle aurait seulement été remarquée.

::: warning
Une signature trop large est pire que l'absence de signature. Si nous avions cherché seulement `passwd`, un formulaire de changement de mot de passe aurait pu être bloqué. La méthode sage : on installe un nouveau capteur avec `set action pass`, on lit les journaux pendant quelques jours, on corrige les **faux positifs**, et alors seulement on passe à `block`.
:::

### Le port ne dit pas tout

Du côté des agents, la politique 1 laisse sortir **tous** les services. Un collègue bricoleur a chez lui un serveur SSH. Il sait qu'une entreprise surveille le port 22 ; il a donc mis son serveur à l'écoute sur le port **8443**, qui ressemble à du web :

```console
root@sites:~# printf "Port 22\nPort 8443\n" >> /etc/ssh/sshd_config
root@sites:~# systemctl restart ssh
root@sites:~# ss -ltn | grep -E ":(22|8443) "
LISTEN 0      128          0.0.0.0:22        0.0.0.0:*
LISTEN 0      128          0.0.0.0:8443      0.0.0.0:*
LISTEN 0      128             [::]:22           [::]:*
LISTEN 0      128             [::]:8443         [::]:*
```

Depuis le guichet :

```console
root@pc-guichet:~# nc -w 2 198.51.100.20 8443 | head -n 1; echo "[fin]"
SSH-2.0-OpenSSH_8.9p1 Ubuntu-3ubuntu0.6
[fin]
```

`SSH-2.0-OpenSSH` : le serveur se présente. À partir de là, il suffit d'un tunnel SSH pour faire sortir n'importe quoi de l'agence, bien à l'abri dans un canal chiffré.

::: question
Un filtre par port ne verra jamais cela. Mais alors, comment faire ?
:::

En regardant non plus le port, mais la **manière de parler**. Une conversation SSH commence toujours par cette petite phrase, quel que soit le port. Le contrôle des applications la reconnaît, comme on reconnaît un accent. Chaque application a un numéro dans le catalogue de Fortinet ; SSH porte le `16060`.

```fortios
FGT-CLV # config application list
FGT-CLV (list) # edit "APPLIS-Agents"
new entry 'APPLIS-Agents' added
FGT-CLV (APPLIS-Agents) # set comment "Pas de SSH depuis les postes"
FGT-CLV (APPLIS-Agents) # config entries
FGT-CLV (entries) # edit 1
new entry '1' added
FGT-CLV (1) # set application 16060
FGT-CLV (1) # set action block
FGT-CLV (1) # next
FGT-CLV (entries) # end
FGT-CLV (APPLIS-Agents) # next
FGT-CLV (list) # end
FGT-CLV # config firewall policy
FGT-CLV (policy) # edit 1
FGT-CLV (1) # set application-list "APPLIS-Agents"
FGT-CLV (1) # next
FGT-CLV (policy) # end
FGT-CLV # show application list APPLIS-Agents
config application list
    edit "APPLIS-Agents"
        set comment "Pas de SSH depuis les postes"
        config entries
            edit 1
                set application 16060
            next
        end
    next
end
```

Essayons les deux portes :

```console
root@pc-guichet:~# nc -w 2 198.51.100.20 22 | head -n 1; echo "[fin]"
[fin]
root@pc-guichet:~# nc -w 2 198.51.100.20 8443 | head -n 1; echo "[fin]"
[fin]
```

Plus de présentation, ni sur le port 22, ni sur le port 8443. Le web fonctionne-t-il toujours ?

```console
root@pc-guichet:~# curl -sS -m 5 https://actualites.example.com/
<html><body><h1>Le Journal du Port</h1></body></html>
```

Bien sûr. Voyons ce que disent les journaux :

```fortios
FGT-CLV # execute log filter reset
FGT-CLV # execute log filter category 10
FGT-CLV # execute log display
2 logs found.
2 logs returned.
100.0% of logs has been searched.

1: date=2026-12-22 time=08:42:27 eventtime=1797925347624403000 logid="1059028705" type="utm" subtype="app-ctrl" level="warning" vd="root" devname="FGT-CLV" devid="FGVMEV0025209356" eventtype="signature" policyid=1 sessionid=13 srcip=10.60.10.10 srcport=46488 srcintf="VLAN-GUICHET" dstip=198.51.100.20 dstport=22 dstintf="wan1" proto=6 service="SSH" applist="APPLIS-Agents" action="block" direction="outgoing" app="SSH" msg="SSH"
2: date=2026-12-22 time=08:42:27 eventtime=1797925347624474600 logid="1059028705" type="utm" subtype="app-ctrl" level="warning" vd="root" devname="FGT-CLV" devid="FGVMEV0025209356" eventtype="signature" policyid=1 sessionid=14 srcip=10.60.10.10 srcport=55668 srcintf="VLAN-GUICHET" dstip=198.51.100.20 dstport=8443 dstintf="wan1" proto=6 service="tcp/8443" applist="APPLIS-Agents" action="block" direction="outgoing" app="SSH" msg="SSH"
```

La seconde ligne est la plus parlante : `dstport=8443`, `service="tcp/8443"`, un port sans nom… et pourtant `app="SSH"`. Le port avait menti, l'application a été reconnue.

::: info
Le contrôle des applications sert aussi à **observer** avant d'interdire. Avec `set action pass`, il se contente de noter ce qui passe : on découvre souvent, dans les premiers jours, des usages que personne ne soupçonnait.
:::

### Fermer la porte, aussi

Un bon profil n'excuse pas une politique trop large. Nos agents ont-ils vraiment besoin de *tous* les services vers Internet ? Non : du web. Resserrons :

```fortios
FGT-CLV # config firewall policy
FGT-CLV (policy) # edit 1
FGT-CLV (1) # set service "HTTP" "HTTPS"
FGT-CLV (1) # next
FGT-CLV (policy) # end
FGT-CLV # show firewall policy 1
config firewall policy
    edit 1
        set name "Agents-vers-Internet"
        set uuid 425951d8-8f9d-7513-924b-f97c3c22a186
        set srcintf "AGENTS"
        set dstintf "wan1"
        set action accept
        set srcaddr "all"
        set dstaddr "all"
        set schedule "always"
        set service "HTTP" "HTTPS"
        set utm-status enable
        set inspection-mode proxy
        set ssl-ssh-profile "INSPECTION-Clairval"
        set av-profile "AV-Clairval"
        set application-list "APPLIS-Agents"
        set logtraffic all
        set nat enable
        set ippool enable
        set poolname "SORTIE-AGENTS"
        set groups "GRP-Guichet" "GRP-Conseil" "GRP-Stagiaires"
    next
end
```

Désormais, le port 8443 est refusé avant même d'être inspecté, et le contrôle des applications surveille ce qui se cacherait dans les ports 80 et 443. Deux barrières valent mieux qu'une : c'est la **défense en profondeur**.

Prenez un instant pour relire cette politique. Elle dit : les membres des trois groupes, depuis la zone des agents, vers Internet, en web seulement, avec une adresse de sortie dédiée, déchiffrés sauf exemption, passés à l'antivirus et au contrôle des applications, le tout journalisé. Au chapitre 7, elle tenait en quatre mots.

### Quel profil pour quelle politique ?

On ne met pas tous les profils partout : chacun coûte du temps de calcul, et certains n'ont aucun sens dans un sens donné.

| Politique | IPS | Antivirus | Applications | Filtrage web | Inspection SSL |
|-----------|-----|-----------|--------------|--------------|----------------|
| Internet vers un serveur publié | **oui**, signatures serveur | si le site reçoit des fichiers | non | non | avec le certificat **du serveur** |
| Agents vers Internet | signatures client | **oui** | **oui** | **oui** | profonde, avec exemptions |
| Visiteurs vers Internet | signatures client | oui, en HTTP | oui | oui | certificat seulement |
| Entre VLAN internes | **oui** | selon le cas | non | non | non |

::: audit
Pour chaque politique ouverte depuis ou vers Internet, l'auditeur se pose trois questions : quels profils sont attachés ? **Bloquent**-ils ou se contentent-ils d'observer ? Leurs signatures sont-elles à jour ? Un capteur en `pass` depuis deux ans n'est pas une protection, c'est un oubli.
:::

À ce stade, le laboratoire est dans l'état du point de contrôle `15-clairval-inspection.json`.

### Exercices

1. Écrivez une signature qui bloque les requêtes contenant `/wp-admin` : nos serveurs n'utilisent pas WordPress, seuls des robots demandent cette adresse.
2. Le capteur IPS est attaché à la politique 10. Si l'attaque arrivait en HTTPS, serait-elle vue ? Que faudrait-il ?
3. La direction veut *savoir* si des agents utilisent FTP, sans l'interdire. Que configurez-vous ?

::: summary
- L'**IPS** compare le trafic à des **signatures** ; un **capteur** choisit lesquelles et décide de l'action. On observe d'abord, on bloque ensuite.
- On peut écrire ses propres signatures (`config ips custom`) : utile pour une application maison, ou sans abonnement.
- Le **contrôle des applications** reconnaît un protocole à sa manière de parler, même sur un port inattendu.
- Un profil complète une politique, il ne remplace pas une politique **étroite** : c'est la défense en profondeur.
:::
