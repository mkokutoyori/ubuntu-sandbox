## Les journaux d'un équipement Cisco

Changeons de monde. Après le serveur Linux, place au routeur et aux commutateurs Cisco, ces boîtes sans écran ni clavier qui font circuler les données de la Brûlerie. Eux aussi ont beaucoup à raconter : un câble débranché, une interface qui tombe, un voisin de routage qui disparaît, une configuration modifiée… Et ce sont souvent les premiers à savoir que quelque chose ne va pas.

Mais un routeur n'est pas un serveur. Il n'a pas de dossier `/var/log`, et il ne range pas ses journaux dans des fichiers. Où vont donc ses messages ? C'est ce que nous allons découvrir : nous allons lire la mémoire du routeur, provoquer quelques événements, décortiquer un message Cisco morceau par morceau, puis régler qui voit quoi, et avec quelle heure.

Toutes les commandes de ce chapitre se tapent sur la console de `R-MIRABELLE`, sauf mention contraire. Double-cliquez dessus pour l'ouvrir.

### La mémoire du routeur : show logging

La commande qui montre les journaux d'un équipement Cisco s'appelle `show logging`. Comme toutes les commandes `show`, elle se tape en mode privilégié, d'où le `enable` (s'il vous répond par une simple nouvelle invite, c'est que vous y étiez déjà) :

```ios
R-MIRABELLE#enable
R-MIRABELLE#show logging
Syslog logging: enabled (0 messages dropped, 0 messages rate-limited, 0 flushes, 0 overruns, xml disabled, filtering disabled)

No Active Message Discriminator.

No Inactive Message Discriminator.

    Console logging: level debugging, 6 messages logged, xml disabled,
                     filtering disabled
    Monitor logging: level debugging, 0 messages logged, xml disabled,
                     filtering disabled
    Buffer logging:  level debugging, 6 messages logged, xml disabled,
                    filtering disabled
    Exception Logging: size (4096 bytes)
    Count and timestamp logging messages: disabled
    Persistent logging: disabled

No active filter modules.

    Trap logging: level informational, 6 message lines logged
        Logging Source-Interface:       VRF Name:

Log Buffer (4096 bytes):

*Dec 18 21:05:25.602: %SYS-5-CONFIG_I: Configured from memory by console
*Dec 18 21:05:25.602: %SYS-5-RESTART: System restarted --
Cisco IOS Software, C2900 Software (C2900-UNIVERSALK9-M), Version 15.7(3)M5, RELEASE SOFTWARE (fc1)
Technical Support: http://www.cisco.com/techsupport
Copyright (c) 1986-2025 by Cisco Systems, Inc.
*Dec 18 21:05:25.602: %LINK-3-UPDOWN: Interface GigabitEthernet0/0, changed state to up
*Dec 18 21:05:25.602: %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/0, changed state to up
*Dec 18 21:05:25.602: %LINK-3-UPDOWN: Interface GigabitEthernet0/1, changed state to up
*Dec 18 21:05:25.602: %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/1, changed state to up
```

Ne vous laissez pas impressionner par la longueur. Cette sortie se lit en deux parties : un **en-tête**, qui décrit comment le routeur journalise, et, sous la ligne `Log Buffer (4096 bytes):`, les **messages** eux-mêmes. Commençons par la fin, c'est le plus parlant.

Le *log buffer*, ou **tampon de journalisation**, est une petite zone de la mémoire vive du routeur (ici 4096 octets) dans laquelle il garde ses derniers messages, du plus ancien au plus récent. Lisons-les :

- `%SYS-5-CONFIG_I: Configured from memory by console` : au démarrage, le routeur a chargé sa configuration, celle qui était enregistrée dans sa mémoire ;
- `%SYS-5-RESTART: System restarted --`, suivi de trois lignes : le routeur annonce qu'il vient de (re)démarrer, et rappelle au passage quel logiciel il fait tourner, Cisco IOS 15.7(3)M5, pour un routeur de la gamme 2900 ;
- `%LINK-3-UPDOWN: Interface GigabitEthernet0/0, changed state to up` puis `%LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/0, changed state to up` : l'interface s'est allumée, puis a commencé à échanger des trames avec le commutateur d'en face. Et la même chose pour `GigabitEthernet0/1`.

C'est le récit du démarrage du routeur, en six messages.

::: question
4096 octets, ça ne fait pas beaucoup ! Que se passe-t-il quand le tampon est plein ?
:::

Bien vu. 4096 octets, c'est quelques dizaines de messages seulement. Quand le tampon est plein, le routeur efface le plus ancien message pour faire de la place au nouveau : le tampon tourne en rond, comme une cassette qu'on réenregistrerait sans fin. Nous allons l'agrandir dans un instant.

::: warning
Le tampon est en **mémoire vive**. Si le routeur redémarre, ou si on lui coupe le courant, tout ce qu'il contenait est perdu. Or c'est justement après une panne qu'on a le plus besoin de savoir ce qui s'est passé juste avant… C'est l'une des meilleures raisons d'envoyer les journaux des équipements réseau sur un serveur, ce que nous ferons dans la partie 2.
:::

### Provoquer un événement

Lire de vieux messages, c'est bien ; en voir naître, c'est mieux. Passons sur le commutateur `SW-SERVEURS` et éteignons puis rallumons son port `FastEthernet0/4`, celui où est branché `SRV-FICHIERS`. Rassurez-vous, la coupure ne dure qu'un instant.

Pour cela, il faut entrer en mode de **configuration** (`configure terminal`), choisir l'interface à modifier (`interface FastEthernet0/4`), l'éteindre (`shutdown`), la rallumer (`no shutdown` : sur un équipement Cisco, on annule presque toujours une commande en la répétant précédée de `no`), puis quitter le mode de configuration (`end`) :

```ios
SW-SERVEURS>enable
SW-SERVEURS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-SERVEURS(config)#interface FastEthernet0/4
SW-SERVEURS(config-if)#shutdown
*Dec 18 21:07:27.609: %LINK-5-CHANGED: Interface FastEthernet0/4, changed state to administratively down
*Dec 18 21:07:27.609: %LINEPROTO-5-UPDOWN: Line protocol on Interface FastEthernet0/4, changed state to down
SW-SERVEURS(config-if)#no shutdown
*Dec 18 21:07:27.609: %LINK-3-UPDOWN: Interface FastEthernet0/4, changed state to up
*Dec 18 21:07:27.609: %LINEPROTO-5-UPDOWN: Line protocol on Interface FastEthernet0/4, changed state to up
SW-SERVEURS(config-if)#end
*Dec 18 21:07:27.609: %SYS-5-CONFIG_I: Configured from console by console
```

Vous n'avez rien demandé, et pourtant les messages pleuvent ! La **console** d'un équipement Cisco affiche chaque message au moment même où il naît, au milieu de vos commandes. Après `shutdown`, le commutateur annonce que le port a été éteint par l'administrateur (`administratively down`) et que plus aucune trame n'y passe. Après `no shutdown`, qu'il s'est rallumé. Et en quittant le mode de configuration avec `end`, il note que sa configuration vient d'être modifiée depuis la console (`Configured from console by console`).

Ces messages ne sont pas seulement affichés : ils sont aussi gardés dans le tampon. Pour les retrouver sans relire tout le tampon, on peut filtrer la sortie de `show logging` avec `| include`, qui ne garde que les lignes contenant un mot donné, un peu comme `grep` sous Linux :

```ios
SW-SERVEURS#show logging | include FastEthernet0/4
*Dec 18 21:05:25.602: %LINK-3-UPDOWN: Interface FastEthernet0/4, changed state to up
*Dec 18 21:05:25.602: %LINEPROTO-5-UPDOWN: Line protocol on Interface FastEthernet0/4, changed state to up
*Dec 18 21:07:27.609: %LINK-5-CHANGED: Interface FastEthernet0/4, changed state to administratively down
*Dec 18 21:07:27.609: %LINEPROTO-5-UPDOWN: Line protocol on Interface FastEthernet0/4, changed state to down
*Dec 18 21:07:27.609: %LINK-3-UPDOWN: Interface FastEthernet0/4, changed state to up
*Dec 18 21:07:27.609: %LINEPROTO-5-UPDOWN: Line protocol on Interface FastEthernet0/4, changed state to up
```

On y retrouve les deux messages du démarrage, quand le port s'est allumé pour la première fois, puis nos quatre messages, un peu plus tard.

### Anatomie d'un message Cisco

Prenons l'un de ces messages et coupons-le en morceaux, comme nous l'avions fait pour une ligne de `/var/log/syslog` :

```text
*Dec 18 21:07:27.609: %LINK-5-CHANGED: Interface FastEthernet0/4, changed state to administratively down
```

| Morceau | Exemple | Signification |
|---------|---------|---------------|
| astérisque | `*` | l'heure du routeur n'est pas garantie (nous y revenons plus bas) |
| horodatage | `Dec 18 21:07:27.609` | le moment de l'événement, à la milliseconde près (chez vous, ce sera la date du jour) |
| *facility* | `LINK` | la partie du logiciel qui parle : ici, la gestion des liens physiques |
| gravité | `5` | à quel point c'est grave, de 0 (le plus grave) à 7 |
| mnémonique | `CHANGED` | un nom court qui désigne l'événement |
| texte | `Interface FastEthernet0/4, …` | ce qui s'est passé, en clair |

Le cœur du message, c'est le code `%LINK-5-CHANGED`, toujours bâti sur le même modèle, `%FACILITY-GRAVITÉ-MNÉMONIQUE`. Il est fait pour être reconnu par un humain comme par un programme : `LINK-5-CHANGED` désigne toujours le même événement, sur tous les équipements Cisco du monde, quelle que soit l'interface concernée. C'est le genre de code que l'on cherche dans la documentation de Cisco, ou que l'on surveille pour déclencher une alerte.

::: warning
Attention au mot *facility* ! Chez Cisco, `LINK`, `LINEPROTO` ou `SYS` désignent un **morceau du logiciel IOS**. Cela n'a rien à voir avec la *facility* de syslog que nous avons rencontrée sous Linux (`auth`, `kern`, `local0`…). Les deux existent pourtant bien dans un message Cisco envoyé à un serveur syslog. Ne les confondez pas ; nous démêlerons tout cela au chapitre 6.
:::

La gravité, en revanche, est exactement la même que sous Linux : huit niveaux, de 0 à 7, seuls les noms changent un peu. Les voici, tels que la documentation de Cisco les décrit :

| Niveau | Nom chez Cisco | Nom sous Linux | Description |
|--------|----------------|----------------|-------------|
| 0 | `emergencies` | `emerg` | le système est inutilisable |
| 1 | `alerts` | `alert` | il faut agir immédiatement |
| 2 | `critical` | `crit` | situation critique |
| 3 | `errors` | `err` | une erreur |
| 4 | `warnings` | `warning` | un avertissement |
| 5 | `notifications` | `notice` | normal, mais notable |
| 6 | `informational` | `info` | pour information |
| 7 | `debugging` | `debug` | messages de débogage |

Regardez nos messages : le port éteint par l'administrateur, c'est du niveau 5 (`notifications`) : normal, puisque c'est voulu. Le lien qui remonte, c'est du niveau 3 (`errors`) : un changement d'état physique d'un lien est pris au sérieux par IOS, qu'il monte ou qu'il descende.

::: remember
Un message Cisco s'écrit `%FACILITY-GRAVITÉ-MNÉMONIQUE: texte`. La gravité va de 0 (`emergencies`) à 7 (`debugging`), comme sous Linux.
:::

### Quatre destinations, quatre niveaux

Revenons à l'en-tête de `show logging`. Un équipement Cisco peut envoyer chacun de ses messages vers quatre destinations, et chacune a son propre réglage. Affichons-les d'un coup, en ne gardant que les lignes qui contiennent le mot `level` :

```ios
R-MIRABELLE#show logging | include level
    Console logging: level debugging, 6 messages logged, xml disabled,
    Monitor logging: level debugging, 0 messages logged, xml disabled,
    Buffer logging:  level debugging, 6 messages logged, xml disabled,
    Trap logging: level informational, 6 message lines logged
```

| Destination | Où vont les messages | Commande de réglage |
|-------------|----------------------|---------------------|
| `Console` | sur l'écran de la console, celle où vous tapez en ce moment | `logging console` |
| `Monitor` | sur l'écran des sessions à distance (Telnet, SSH), si elles le demandent avec `terminal monitor` | `logging monitor` |
| `Buffer` | dans le tampon de mémoire que lit `show logging` | `logging buffered` |
| `Trap` | vers un serveur syslog, sur le réseau | `logging trap` |

Le `level` de chaque ligne est un **seuil** : la destination reçoit les messages de ce niveau **et de tous les niveaux plus graves**. `level debugging` (7) laisse donc tout passer, alors que `level informational` (6) laisse tout passer sauf le débogage. Chaque ligne compte aussi les messages qu'elle a reçus : la console et le tampon ont tout reçu, le moniteur n'a rien reçu, puisque personne n'est connecté à distance. Quant à la destination `Trap`, elle compte les messages qu'elle aurait envoyés, mais elle n'a encore aucun serveur à qui les envoyer : ce sera pour la partie 2.

::: question
Pourquoi faudrait-il des réglages différents ? Autant tout envoyer partout !
:::

Parce que les destinations n'ont pas le même coût. Un message affiché sur la console interrompt l'administrateur qui tape, et la console est un port lent : sur un équipement très bavard, l'afficher peut même ralentir le routeur. Le tampon, lui, ne gêne personne, mais il est petit. Le serveur syslog garde tout, mais chaque message envoyé est un paquet de plus sur le réseau. On règle donc chaque destination selon l'usage qu'on en fait.

### Calmer la console

Mettons cela en pratique. Nous allons demander à la console de `R-MIRABELLE` de ne plus afficher que les avertissements et ce qui est plus grave (`logging console warnings`, soit le niveau 4), puis allumer et éteindre la troisième interface du routeur, `GigabitEthernet0/2`, celle qui n'est reliée à rien :

```ios
R-MIRABELLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-MIRABELLE(config)#logging console warnings
R-MIRABELLE(config)#interface GigabitEthernet0/2
R-MIRABELLE(config-if)#no shutdown
*Dec 18 21:08:47.611: %LINK-3-UPDOWN: Interface GigabitEthernet0/2, changed state to down
R-MIRABELLE(config-if)#shutdown
R-MIRABELLE(config-if)#end
```

Un seul message s'est affiché : au `no shutdown`, IOS a tenté d'allumer l'interface, mais faute de câble, son lien est resté `down`, ce qui est une erreur de niveau 3, assez grave pour passer le seuil. Au `shutdown` puis au `end`, plus rien : les messages de niveau 5 (`notifications`) restent désormais sous le seuil de la console.

::: question
Ils sont perdus, alors ?
:::

Pas du tout ! Le seuil de la console ne concerne que la console. Le tampon, lui, est toujours réglé sur `debugging` :

```ios
R-MIRABELLE#show logging | include GigabitEthernet0/2|CONFIG_I
*Dec 18 21:05:25.602: %SYS-5-CONFIG_I: Configured from memory by console
*Dec 18 21:08:47.611: %LINK-3-UPDOWN: Interface GigabitEthernet0/2, changed state to down
*Dec 18 21:08:47.611: %LINK-5-CHANGED: Interface GigabitEthernet0/2, changed state to administratively down
*Dec 18 21:08:47.611: %SYS-5-CONFIG_I: Configured from console by console
```

Tout y est, y compris le `LINK-5-CHANGED` et le `CONFIG_I` que la console ne nous a pas montrés. C'est une organisation classique : une console calme pour travailler tranquillement, un tampon complet pour enquêter.

### Agrandir le tampon

Tant que nous sommes dans les réglages, donnons un peu d'air au tampon. La commande `logging buffered` prend deux arguments facultatifs : la taille du tampon, en octets, et son seuil. Passons-le à 16384 octets (quatre fois plus), et profitons-en pour en écarter les messages de débogage, qui peuvent le remplir en quelques secondes quand on les active :

```ios
R-MIRABELLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-MIRABELLE(config)#logging buffered 16384 informational
R-MIRABELLE(config)#end
R-MIRABELLE#show logging | include Buffer logging|Log Buffer
    Buffer logging:  level informational, 10 messages logged, xml disabled,
Log Buffer (16384 bytes):
```

L'en-tête confirme les deux réglages : le tampon accepte maintenant les messages jusqu'au niveau `informational`, et il mesure 16384 octets.

### L'heure des messages

Il nous reste un détail à éclaircir : cet astérisque au début de chaque message. Demandons l'heure au routeur avec `show clock` :

```ios
R-MIRABELLE#show clock
*21:09:27.612 UTC Fri Dec 18 2026
```

Le même astérisque ! Il signifie que l'heure du routeur **n'est pas fiable** : personne ne la lui a donnée, il l'a simplement tirée de son horloge interne au démarrage, et rien ne garantit qu'elle soit juste. Quand un routeur règle son horloge sur un serveur de temps (avec le protocole NTP), l'astérisque disparaît. Retenez-le : un message qui commence par `*` porte une heure qu'il ne faut pas croire sur parole. C'est un sujet sérieux dès que l'on compare les journaux de plusieurs machines, et nous lui consacrerons un chapitre dans la partie 4.

La forme de l'horodatage, elle, se règle avec la commande `service timestamps log`. Par défaut, le routeur de la Brûlerie écrit la date et l'heure à la milliseconde (`datetime msec`), mais sans l'année ni le fuseau horaire : le même défaut que les fichiers d'Ubuntu ! Ajoutons-les (`year`, et `show-timezone` pour afficher le fuseau, `localtime` pour utiliser celui du routeur), et demandons au passage au routeur de **numéroter** ses messages avec `service sequence-numbers` :

```ios
R-MIRABELLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-MIRABELLE(config)#service timestamps log datetime msec localtime show-timezone year
R-MIRABELLE(config)#service sequence-numbers
R-MIRABELLE(config)#end
R-MIRABELLE#show logging | include CONFIG_I
*Dec 18 21:05:25.602: %SYS-5-CONFIG_I: Configured from memory by console
*Dec 18 21:08:47.611: %SYS-5-CONFIG_I: Configured from console by console
*Dec 18 21:09:17.612: %SYS-5-CONFIG_I: Configured from console by console
000001: *Dec 18 2026 21:09:57.613 UTC: %SYS-5-CONFIG_I: Configured from console by console
```

Les anciens messages gardent leur forme : un message n'est mis en forme qu'une fois, à sa naissance. Le dernier, en revanche, celui de notre `end`, porte désormais :

- un **numéro de séquence**, `000001`, que le routeur incrémente à chaque message : un trou dans la numérotation trahit un message perdu en route, ce qui nous sera bien utile quand les messages voyageront sur le réseau ;
- une date **complète**, avec l'année, et le **fuseau horaire**, `UTC`.

::: info
Il existe une autre forme d'horodatage, `service timestamps log uptime`, qui remplace la date par le temps écoulé depuis le démarrage du routeur. Elle a son intérêt sur un équipement dont l'horloge n'est jamais réglée, mais elle rend la comparaison avec les autres machines impossible. Nous garderons la date complète.
:::

### Faire le bilan, et enregistrer

Récapitulons ce que nous avons changé, en filtrant la configuration du routeur sur les lignes qui commencent (`^`) par `logging` ou par `service` :

```ios
R-MIRABELLE#show running-config | include ^logging|^service
service timestamps debug datetime msec
service timestamps log datetime msec localtime show-timezone year
service sequence-numbers
logging buffered 16384 informational
logging console warnings
```

Nos quatre réglages sont là, plus une ligne que nous n'avons pas tapée : `service timestamps debug datetime msec` est le réglage d'usine de l'horodatage des messages de débogage, que nous n'avons pas touché. Mais attention : sur un équipement Cisco, la configuration que l'on modifie (la *running-config*) vit en mémoire vive, comme le tampon. Si le routeur redémarrait maintenant, il reprendrait la configuration enregistrée (la *startup-config*), et nos réglages seraient perdus. Enregistrons-les :

```ios
R-MIRABELLE#write memory
Building configuration...
[OK]
```

Le `[OK]` confirme que la configuration est enregistrée : elle survivra au prochain redémarrage.

::: summary
- Un équipement Cisco ne range pas ses journaux dans des fichiers : il les garde dans un **tampon** en mémoire vive, que l'on lit avec `show logging`, et qui est perdu au redémarrage.
- La **console** affiche chaque message au moment où il naît ; `| include` filtre la sortie d'une commande `show`.
- Un message Cisco s'écrit `%FACILITY-GRAVITÉ-MNÉMONIQUE: texte`. La *facility* Cisco (`LINK`, `SYS`…) n'est pas la *facility* syslog. La gravité va de 0 (`emergencies`) à 7 (`debugging`), comme sous Linux.
- Quatre destinations, chacune avec son seuil : `logging console`, `logging monitor` (sessions à distance, avec `terminal monitor`), `logging buffered` (le tampon, dont on peut aussi régler la taille) et `logging trap` (le serveur syslog).
- L'astérisque devant l'heure signale une horloge non fiable. `service timestamps log datetime msec localtime show-timezone year` donne une date complète, `service sequence-numbers` numérote les messages.
- `write memory` enregistre la configuration, qui sinon disparaîtrait au redémarrage.
:::
