## Se souvenir : les journaux

« Et si je ne l'avais pas dit ? » avait demandé Basile. Aujourd'hui, nous lui répondons.

### Une mémoire de poisson rouge

{{step:ch22-memoire}}

Tout y est, et c'est bien le problème : dans **4096 octets**. Quand la mémoire est pleine, les lignes les plus anciennes disparaissent. Au redémarrage, tout disparaît. Et quelqu'un qui a les pleins pouvoirs l'efface d'une commande. Un journal qui vit dans l'appareil qu'il surveille, c'est un témoin logé chez le suspect.

Apprenons à lire une ligne, avant de l'envoyer ailleurs :

```ios
Jan  4 09:36:31.739 CET: %LINK-3-UPDOWN: Interface FastEthernet0/1, changed state to down
```

La date, le **sujet** (`LINK`), la **gravité** (`3`), l'événement (`UPDOWN`), le texte. La gravité est à l'envers de l'intuition : plus le chiffre est petit, plus c'est sérieux.

| | Niveau | En clair |
|---|---|---|
| 0, 1, 2 | `emergencies`, `alerts`, `critical` | on se lève la nuit |
| 3 | `errors` | quelque chose est cassé |
| 4 | `warnings` | quelque chose va l'être |
| 5 | `notifications` | un événement normal, mais notable |
| 6 | `informational` | pour information |
| 7 | `debugging` | tout, y compris ce que personne ne veut lire |

### Un greffier, ailleurs

Sur `SRV-MUSEE`, le service `rsyslog` peut recevoir les journaux des autres. On lui demande un fichier par équipement :

{{step:ch22-serveur}}

`rsyslogd -N1` relit la configuration avant de la mettre en service. (Même réflexe que `freeradius -C` : on relit, puis on redémarre.)

Côté équipements :

{{step:ch22-routeur}}

{{step:ch22-commutateur}}

- `logging buffered 16384 informational` : une mémoire locale plus grande, quand même ;
- `logging trap informational` : j'envoie tout ce qui est de gravité 6 ou plus sérieux ;
- `logging host` : à qui ;
- `logging source-interface` : sous quelle adresse, toujours la même. Sinon, le même équipement signerait tantôt d'un nom, tantôt d'un autre.

Provoquons un événement :

{{step:ch22-panne}}

{{step:ch22-recu}}

Deux heures sur chaque ligne : celle du serveur, à la réception (en temps universel), et celle de l'équipement (avec son fuseau, `CET`). Le nombre au milieu numérote les messages. S'il en manque un, vous le verrez.

::: warning
Syslog voyage par UDP, sans accusé de réception et **en clair**. Un message peut se perdre, ou se lire en chemin. Faites-le passer par le réseau d'administration, et gardez la copie locale.
:::

### « Qui a fait ça ? »

Voici la réponse à Basile. Les équipements savent noter **chaque commande de configuration**, avec le nom de son auteur :

{{step:ch22-journal-config}}

`hidekeys` est indispensable : sans lui, les mots de passe que vous tapez partiraient dans le journal avec le reste.

Changez quelque chose, sous votre nom :

{{step:ch22-basile}}

{{step:ch22-qui-a-fait}}

{{step:ch22-qui-a-fait-serveur}}

`User:adminreseau logged command: …` : qui, quoi, quand, sur quelle machine, et **conservé ailleurs**. Ce n'est plus « configuré depuis la console, par la console ».

« Donc, si je recommence… », dit Basile, qui lit par-dessus votre épaule.

« Je le saurai avant que tu aies fini ta phrase. »

::: info
Une liste à parcourir sur chaque machine rend service, mais le vrai pouvoir vient d'un outil qui lit **tous** les journaux ensemble et réagit. C'est le métier d'un SIEM. Le livre *Syslog, de zéro à héros* de cette collection vous y emmène.
:::

### Les bavards

Les messages qui surgissent au milieu de vos phrases ? Laissez la console tranquille, sauf pour les choses sérieuses :

{{step:ch22-console}}

### L'opérateur a écrit

Souvenez-vous du chapitre 15 : « votre adresse a attaqué quelqu'un ». Derrière le NAT, tout le musée a la même adresse. Demandons au routeur de noter chaque traduction :

{{step:ch22-nat}}

{{step:ch22-nour-sort}}

{{step:ch22-nat-qui}}

`10.1.10.11` est sorti sous `203.0.113.2`, port `49152`, à cette heure-là. Avec le registre des baux DHCP, on remonte jusqu'à la carte réseau. Cette ligne vaut de l'or le jour où elle manque.

::: warning
Un journal de ce genre dit qui est allé où : ce sont des **données personnelles**. On en fixe la durée de conservation, on limite qui peut le lire, et on prévient les gens. Voyez votre responsable de la protection des données avant de l'activer.
:::

{{step:ch22-etat}}

### Exercice

Appliquez la même configuration (envoi, mémoire, journal des commandes) à `SW-COEUR`, `SW-ATELIER`, `R-SECOURS`, et complétez `SW-ACCUEIL`. Prouvez que cinq équipements écrivent.

::: info
**Correction.**

{{step:ch22-ex-coeur}}

{{step:ch22-ex-atelier}}

{{step:ch22-ex-secours}}

{{step:ch22-ex-accueil}}

{{step:ch22-ex-verif}}
:::

### En résumé

- Un journal gardé dans l'appareil disparaît avec lui : on l'envoie ailleurs.
- `%SUJET-GRAVITÉ-ÉVÉNEMENT` : plus le chiffre est petit, plus c'est grave.
- `logging host`, `logging trap`, `logging source-interface`, et des horloges d'accord.
- `archive` / `log config` note qui a tapé quoi ; `hidekeys` protège les secrets.
- Un journal parle de personnes : on en fixe les règles.
