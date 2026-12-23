# Partie 8 : Exploiter, durcir, auditer {.part}

::: part-intro
Un pare-feu en production, ce n'est plus un projet : c'est un équipement qui doit être surveillé, compris quand il se comporte mal, et prouvé conforme quand on vous le demande. Dans cette dernière partie, nous allons voir comment les **journaux** racontent l'histoire du pare-feu, comment **dépanner** avec méthode, comment le **durcir**, et enfin comment un auditeur en juge la configuration.
:::

## Journaux : la mémoire du pare-feu

Au chapitre 9, nous avons lu quelques journaux sur le pare-feu. C'était suffisant pour comprendre. Pour un usage en production, il faut aller plus loin : où stocker les journaux, comment les envoyer ailleurs, et comment retrouver **qui a changé quoi**.

### Trois familles de journaux

Les derniers chapitres se déroulaient dans d'autres laboratoires. Revenons à l'agence de Brumevent : importez `05-routage-dynamique.json`, l'état dans lequel nous l'avions laissée.

Un FortiGate produit trois grandes familles de journaux :

| Famille | Catégorie | Contenu | Exemple |
|---------|-----------|---------|---------|
| **Trafic** | `0` | une ligne par session qui traverse | « 192.168.10.10 a joint 198.51.100.10:80, politique 1 » |
| **Événements** | `1` | ce qui se passe sur le pare-feu lui-même | connexion d'un administrateur, changement de configuration, VPN monté |
| **UTM** | une par profil : `2` virus, `3` web, `4` intrusions, `10` applications… | ce qui est détecté par les profils de sécurité | une URL bloquée, un fichier refusé |

Les journaux de **trafic** et **UTM** se règlent au niveau de la politique (`logtraffic`) ; les journaux d'**événements** sont ceux que l'auditeur lit en premier, parce qu'ils répondent à « qui a modifié la configuration, quand, et quoi ? ».

### Où stocker ?

Un FortiGate peut garder ses journaux en mémoire (très limité, perdus au redémarrage) ou sur son **disque**. Sur notre modèle, le disque est actif d'origine ; vérifions-le, puis réglons une rétention d'un an :

```fortios
FGT-01 # get log disk setting | grep status
status              : enable
FGT-01 # config log disk setting
FGT-01 (setting) # set maximum-log-age 365
FGT-01 (setting) # end
FGT-01 # show log disk setting
config log disk setting
    set maximum-log-age 365
end
```

`maximum-log-age 365` : les journaux de plus d'un an sont supprimés automatiquement. Cette valeur n'est pas anodine : elle doit **correspondre à votre obligation de conservation** (réglementaire, contractuelle).

### Envoyer ailleurs : syslog

Les journaux gardés *uniquement* sur le pare-feu ont un défaut majeur : qui prend le contrôle du pare-feu peut les effacer. La bonne pratique est d'en envoyer une copie en temps réel à un serveur distinct : un serveur **syslog**. C'est un protocole simple (UDP 514) pour transporter des messages de journal.

Dans notre laboratoire, le poste d'administration fait office de collecteur. On active la réception sur le poste (`rsyslog`, le service standard de Linux) :

```console
root@pc-admin:~# sudo sed -i 's/^#module(load="imudp")/module(load="imudp")/' /etc/rsyslog.conf
root@pc-admin:~# sudo sed -i 's/^#input(type="imudp" port="514")/input(type="imudp" port="514")/' /etc/rsyslog.conf
root@pc-admin:~# sudo systemctl restart rsyslog
root@pc-admin:~# sudo systemctl is-active rsyslog
active
```

Puis on indique au FortiGate où envoyer :

```fortios
FGT-01 # config log syslogd setting
FGT-01 (setting) # set status enable
FGT-01 (setting) # set server "192.168.10.10"
FGT-01 (setting) # set facility local7
FGT-01 (setting) # set format default
FGT-01 (setting) # end
FGT-01 # config log syslogd filter
FGT-01 (filter) # set severity information
FGT-01 (filter) # set forward-traffic enable
FGT-01 (filter) # end
FGT-01 # show log syslogd setting
config log syslogd setting
    set status enable
    set server "192.168.10.10"
end
```

- `server` : l'adresse du collecteur ;
- `facility local7` : une étiquette qui permet au collecteur de trier ;
- `format default` : le format texte `clé=valeur` que nous avons déjà vu ;
- `severity information` (dans le filtre) : on envoie tout ce qui est de niveau information ou plus grave ;
- `forward-traffic enable` : on envoie aussi les journaux de trafic, pas seulement les événements.

Générons du trafic, puis cherchons-le **sur le collecteur**, pas sur le pare-feu :

```console
root@pc-admin:~# curl -s -m 5 http://198.51.100.10/
<html><body><h1>Bienvenue sur Internet</h1></body></html>
```

```console
root@pc-admin:~# sudo grep -a "type=\"traffic\"" /var/log/syslog | tail -n 1
Dec 23 11:54:28 192.168.10.1 date=2026-12-23 time=12:54:28 eventtime=1798026868428576800 logid="0000000013" type="traffic" subtype="forward" level="notice" vd="root" devname="FGT-01" devid="FGVMEV0084683554" sessionid=1 srcip=192.168.10.10 srcport=47364 srcintf="port1" dstip=198.51.100.10 dstport=80 dstintf="wan1" proto=6 policyid=1 policyname="LAN-vers-Internet" service="HTTP" trandisp="snat" transip=203.0.113.2 transport=47364 action="close" duration=1 sentbyte=396 rcvdbyte=562 sentpkt=6 rcvdpkt=5
```

La ligne est arrivée sur le poste : l'adresse du FortiGate (`192.168.10.1`) la précède, suivie du journal complet. Même si le pare-feu était détruit demain, cette trace subsisterait.

::: remember
Un journal qui n'existe qu'à un seul endroit n'est pas une preuve. Envoyer les journaux à un serveur distinct, protégé par d'autres droits, est un des premiers contrôles d'un audit.
:::

### Entendre les refus

Au chapitre 7, je vous avais prévenu : le **refus implicite** ne laisse aucune trace. C'est aussi pour cela qu'au TP du chapitre 10, la tentative du serveur web vers le LAN était introuvable dans les journaux. Or un serveur de la DMZ qui frappe à la porte du LAN, c'est exactement ce qu'on voudrait savoir. Activons la journalisation du refus implicite :

```fortios
FGT-01 # config log setting
FGT-01 (setting) # set fwpolicy-implicit-log enable
FGT-01 (setting) # end
FGT-01 # show log setting
config log setting
    set fwpolicy-implicit-log enable
end
```

Rejouons la tentative depuis le serveur web, puis cherchons les lignes de la politique `0` émises par lui :

```console
root@srv-web:~# curl -s --connect-timeout 3 http://192.168.10.10/; echo "code=$?"
code=28
```

```fortios
FGT-01 # execute log filter reset
FGT-01 # execute log filter category 0
FGT-01 # execute log filter field policyid 0
FGT-01 # execute log filter field srcip 192.168.20.10
FGT-01 # execute log display
3 logs found.
3 logs returned.
[... 4 lignes omises ...]
3: date=2026-12-23 time=12:54:45 eventtime=1798026885428611800 logid="0000000015" type="traffic" subtype="forward" level="warning" vd="root" devname="FGT-01" devid="FGVMEV0084683554" srcip=192.168.20.10 srcport=38270 srcintf="port2" dstip=192.168.10.10 dstport=80 dstintf="port1" proto=6 action="deny" policyid=0 service="HTTP" sentbyte=0 rcvdbyte=0
```

Cette fois, tout y est : `srcip` (le serveur web), `dstip` (le poste d'administration), `action="deny"` et `policyid=0`.

::: warning
Sur une interface exposée à Internet, cette option peut produire un volume énorme : chaque robot qui passe laisse une ligne. On l'active en connaissance de cause, avec un collecteur dimensionné pour.
:::

### Qui a changé quoi ?

Le journal d'événements garde la trace de **chaque modification de configuration**. Modifions un paramètre, puis lisons ce qu'il a noté :

```fortios
FGT-01 # config system global
FGT-01 (global) # set admintimeout 10
FGT-01 (global) # end
FGT-01 # execute log filter reset
FGT-01 # execute log filter category 1
FGT-01 # execute log display
[... 76 lignes omises ...]
73: date=2026-12-23 time=12:54:42 eventtime=1798026882428588000 logid="0100044547" type="event" subtype="system" level="information" vd="root" devname="FGT-01" devid="FGVMEV0084683554" logdesc="Object attribute configured" user="admin" ui="jsconsole" action="Edit" cfgtid=69 cfgpath="log.setting" cfgattr="fwpolicy-implicit-log" msg="Edit log.setting"
74: date=2026-12-23 time=12:54:45 eventtime=1798026885428618500 logid="0100044547" type="event" subtype="system" level="information" vd="root" devname="FGT-01" devid="FGVMEV0084683554" logdesc="Object attribute configured" user="admin" ui="jsconsole" action="Edit" cfgtid=70 cfgpath="system.global" cfgattr="admintimeout" msg="Edit system.global"
```

Chaque modification produit une ligne qui dit : **quand** (`date`, `time`), **qui** (`user="admin"`), **par quel moyen** (`ui="jsconsole"` : la console), **quoi** (`cfgpath="system.global"`, `cfgattr="admintimeout"`) et **quelle action** (`action="Edit"`). C'est la piste d'audit de la configuration.

::: info
Notez que cette trace nomme le **chemin** de la configuration modifiée et l'**attribut**, mais pas son ancienne et sa nouvelle valeur. Pour reconstituer ce qui a changé, on compare des **sauvegardes** successives de la configuration, ce que nous verrons au chapitre 34. Ce couple (journal d'événements + sauvegardes datées) permet de répondre à « qui a changé quoi, quand ».
:::

### Exercices

1. Quelle commande tapez-vous pour savoir qui a modifié une politique, et par quel canal ?
2. Votre obligation de conservation est d'un an ; le disque du pare-feu est plein au bout de six semaines. Que se passe-t-il pour les journaux les plus anciens ? Que proposez-vous ?
3. Pourquoi journaliser les refus, alors que rien n'est passé ?

::: summary
- Trois familles de journaux : **trafic** (catégorie 0), **événements** (1) et **UTM** (une catégorie par profil : 2 virus, 3 web, 4 intrusions, 10 applications).
- Les journaux se stockent sur **disque** avec une rétention qui répond à l'obligation de conservation, et s'envoient en temps réel à un serveur **syslog** distinct.
- `config log syslogd setting` et `config log syslogd filter` règlent la destination et ce qu'on envoie.
- Le **journal d'événements** garde la piste d'audit des changements de configuration : qui, quand, par quel canal, quel chemin et quel attribut.
:::
