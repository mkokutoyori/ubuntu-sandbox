# Partie 4 : Faire confiance {.part}

::: part-intro
Le placard est plein, trié, étiqueté. Mais un journal n'a de valeur que si l'on peut s'y fier. Les machines sont-elles d'accord sur l'heure ? Un message envoyé est-il vraiment arrivé ? Quelqu'un peut-il le lire en chemin, ou en glisser un faux ? Et que se passera-t-il le jour où le disque sera plein ? Cette partie répond à ces quatre questions, l'une après l'autre.
:::

## Mettre les horloges d'accord

Dans l'atelier de la Brûlerie, il y a une pendule au-dessus du torréfacteur et une autre dans la boutique. Depuis toujours, celle de la boutique avance. Tout le monde le sait, tout le monde corrige de tête, et cela ne gêne personne… jusqu'au jour où l'on cherche à savoir si la livraison est arrivée avant ou après la coupure de courant.

Nos huit machines ont chacune leur pendule. Et nous, nous passons notre temps à mettre leurs journaux bout à bout.

### Sept minutes d'avance

Déréglons `SRV-WEB` pour voir. Nous arrêtons d'abord `chrony`, le programme chargé de l'horloge, dont nous reparlerons très vite, puis nous avançons l'heure de sept minutes :

{{step:ch18-avance}}

Racontons maintenant une histoire toute simple, à deux voix. Une minute s'écoule entre chaque message.

{{step:ch18-sonne}}

{{step:ch18-ouverte}}

{{step:ch18-refermee}}

On sonne, la porte s'ouvre, la porte se referme. Demandons à `SRV-LOGS` de nous raconter la scène, dans l'ordre de l'heure écrite :

{{step:ch18-histoire}}

On sonne, la porte se referme… puis elle s'ouvre, six minutes plus tard. L'histoire n'a plus aucun sens, et pourtant aucune ligne ne ment sur ce qui s'est passé : c'est seulement l'heure qui est fausse. Imaginez la même confusion au milieu d'une vraie enquête, avec un intrus à la place du visiteur.

Heureusement, nous avions pris une précaution au chapitre 15 : noter **deux** heures dans les alertes.

{{step:ch18-deux-heures}}

La ligne du milieu se trahit : écrite à **{{var:DOORSAID}}**, reçue à **{{var:DOORGOT}}**. Un message arrivé avant d'avoir été écrit, voilà qui n'existe pas. Quand l'heure d'écriture est en avance sur l'heure de réception, l'horloge de l'expéditeur avance, il n'y a pas d'autre explication.

::: remember
Un retard à l'arrivée peut venir d'une file d'attente. Une **avance**, elle, vient toujours d'une horloge.
:::

### À qui demander l'heure ?

Remettre `SRV-WEB` à l'heure à la main serait facile. Mais une horloge d'ordinateur dérive : quelques secondes par semaine, parfois plus. Il faudrait recommencer sans cesse, sur huit machines.

La solution est la même que dans la vie : on ne règle pas sa montre au hasard, on la règle sur une horloge de confiance. Les machines le font toutes seules, grâce au protocole **NTP** (*Network Time Protocol*). Chacune interroge régulièrement un **serveur de temps**, mesure l'écart, et corrige.

Mais ce serveur, d'où tient-il son heure ? D'un autre serveur, qui la tient lui-même d'un autre, jusqu'à une horloge atomique ou un récepteur GPS. La distance à cette horloge s'appelle la **strate** (*stratum*) :

| Strate | Qui |
| --- | --- |
| 0 | l'horloge atomique elle-même |
| 1 | le serveur branché dessus |
| 2 | celui qui interroge un serveur de strate 1 |
| … | et ainsi de suite, un de plus à chaque étape |
| 16 | « je ne suis pas à l'heure », tout simplement |

Où en est notre collecteur ?

{{step:ch18-etat}}

`System clock synchronized: no`. Le service fonctionne, `active`, mais il ne règle rien du tout. Pourquoi ? Regardons sa configuration, puis demandons-lui des nouvelles avec `chronyc`, la commande qui parle à `chrony` :

{{step:ch18-source}}

La ligne `pool` donne le nom d'un groupe de serveurs publics, sur Internet, prêts à donner l'heure à qui la demande. `iburst` signifie : « au démarrage, pose plusieurs questions à la suite, pour être à l'heure en quelques secondes ». Seulement voilà, notre laboratoire n'a pas d'accès à Internet, et ce nom ne mène nulle part : `sources with unknown address`, « sources dont l'adresse est inconnue ».

### SRV-LOGS donne l'heure

Sans Internet, qui aura l'heure juste ? Personne. Mais relisez ce qui nous gênait tout à l'heure : ce n'était pas que l'heure fût fausse, c'était que les machines ne fussent **pas d'accord**. Pour mettre des journaux bout à bout, il suffit qu'elles aient toutes la même.

Désignons donc une pendule officielle. `SRV-LOGS` est tout trouvé, puisque toutes les machines lui parlent déjà :

{{step:ch18-serveur}}

- le `#` devant `pool` transforme la ligne en commentaire : inutile d'interroger ce qui ne répond pas ;
- `local stratum 8` veut dire : « si tu n'as personne à qui demander l'heure, donne la tienne, et annonce la strate 8 » ;
- `allow 192.168.0.0/16` autorise les machines de l'entreprise à poser la question. Sans elle, `chrony` ne répond à personne.

::: question
Pourquoi 8, et pas 1 ? Autant se donner de l'importance !
:::

Justement non. Le jour où quelqu'un branchera un vrai serveur de temps sur le réseau, il annoncera une strate plus petite, 2 ou 3, et les machines le préféreront d'elles-mêmes. Un chiffre élevé est une forme de modestie : « prenez mon heure faute de mieux ».

{{step:ch18-serveur-vu}}

Strate 8, et la porte **123**, celle de NTP, est ouverte en UDP. `7F7F0101` est la façon qu'a `chrony` de dire « ma référence, c'est moi ».

::: info
Dans une entreprise reliée à Internet, on garde la ligne `pool` et l'on ajoute quand même `local stratum 8` : le jour où la liaison tombe, les machines restent d'accord entre elles.
:::

### Les machines Linux

Chez les clients, une seule ligne à changer : à la place du groupe de serveurs publics, le nom de notre collecteur. Commençons par le mauvais élève.

{{step:ch18-client}}

Laissons-lui quelques secondes, et demandons-lui qui il écoute :

{{step:ch18-client-vu}}

Le `^*` en début de ligne est tout ce qui compte. `^` désigne un serveur, `*` celui que la machine a **choisi**. Un `?` à la place de l'étoile voudrait dire « il ne répond pas, ou pas encore ». Suit la strate du serveur, 8, et à la fin de la ligne l'écart mesuré : quelques **milliardièmes** de seconde (`ns`).

::: warning
Un réseau de laboratoire est parfait. Sur un vrai réseau local, attendez-vous plutôt à quelques dizaines ou centaines de **microsecondes** (`us`). C'est encore mille fois mieux que ce dont nous avons besoin.
:::

Et les sept minutes d'avance ?

{{step:ch18-saut}}

Lisez bien ces trois lignes : elles sont dans l'ordre du fichier, et pourtant l'heure **recule** de sept minutes entre la première et la deuxième. `chrony` a trouvé 420 secondes d'écart, et il a sauté (*stepped*) à la bonne heure. Un `sort` sur ce fichier mélangerait tout.

::: question
Une horloge qui recule, c'est dangereux ! Et si cela arrivait en pleine journée ?
:::

`chrony` y a pensé. Tout tient dans une ligne de son fichier de configuration :

{{step:ch18-makestep}}

Il n'a le droit de sauter que lors de ses **trois premières** mesures après le démarrage, et seulement si l'écart dépasse **une** seconde. Ensuite, il ne saute plus jamais : il accélère ou ralentit très légèrement l'horloge jusqu'à rattraper l'écart, et l'heure ne recule pas.

Voyons si `SRV-WEB` raconte maintenant les choses au bon moment :

{{step:ch18-grince}}

{{step:ch18-grince-vu}}

Écrite et reçue à la même seconde. Il reste une vieille dette à régler. Au chapitre 6, un message au format RFC 5424 avouait `isSynced="0"`, « mon horloge n'est réglée sur personne ». Et aujourd'hui ?

{{step:ch18-aveu}}

`isSynced="1"` ! La machine annonce même la précision qu'elle garantit, `syncAccuracy`, en microsecondes. Faisons-en profiter `PC-ADMIN` :

{{step:ch18-admin}}

### Les équipements Cisco

Chez Cisco, une ligne suffit aussi, suivie de `write memory` : sans elle, le réglage disparaîtrait à la première coupure de courant. Sur le commutateur du bureau :

{{step:ch18-cisco}}

L'astérisque est toujours là, et `Time source is No time source` le confirme. C'est normal : un équipement Cisco prend son temps. Il pose plusieurs questions, une par minute environ, avant d'accorder sa confiance. Profitons-en pour régler les deux autres :

{{step:ch18-cisco-serveurs}}

{{step:ch18-cisco-routeur}}

Un café, sept minutes de patience, et on revient :

{{step:ch18-cisco-vu}}

L'astérisque a disparu de l'horloge. (Celui de la seconde commande n'a rien à voir : `*~` signifie « c'est lui que j'ai choisi, et c'est vous qui me l'avez indiqué ».) Même effet dans les journaux :

{{step:ch18-cisco-ligne}}

Toutes les anciennes lignes portent l'astérisque, la dernière ne l'a plus. Désormais, son absence est une **garantie** : l'heure de cette ligne vaut celle du collecteur. Et le jour où il reviendra, vous saurez que l'équipement a perdu son serveur de temps.

### Les machines Windows

Windows a lui aussi un service de temps, `W32Time`. C'est lui qui se plaignait, au chapitre 5, de ne pas joindre `time.windows.com`. Sur `SRV-FICHIERS` :

{{step:ch18-windows-avant}}

*Local CMOS Clock*, l'horloge de sa propre carte mère. Donnons-lui mieux :

{{step:ch18-windows}}

`/manualpeerlist` est la liste des serveurs à interroger, `/syncfromflags:manual` lui demande de s'en tenir à cette liste, et `/update` prévient le service. La même chose sur `PC-COMPTA`, dans une fenêtre ouverte en administrateur :

{{step:ch18-windows-compta}}

Une minute plus tard, sur `SRV-FICHIERS` :

{{step:ch18-windows-vu}}

Strate 9 : une de plus que `SRV-LOGS`. Le compte est bon.

::: info
Dans une entreprise dotée d'un domaine Windows, on ne touche pas aux postes un par un : ils prennent l'heure de leur contrôleur de domaine, et c'est lui seul que l'on règle.
:::

### Le dernier regard

Qui demande l'heure à `SRV-LOGS` ? Il tient la liste :

{{step:ch18-clients}}

Sept clients, sept lignes : les trois équipements Cisco, les deux Linux et les deux Windows. La colonne `Last` donne le nombre de secondes écoulées depuis leur dernière question. Une machine absente de cette liste est une machine dont il ne faut pas croire l'heure.

::: warning
Une heure commune ne suffit pas si chacun l'écrit dans son **fuseau**. Toutes les machines de la Brûlerie sont réglées en temps universel, `UTC`, et nous n'y toucherons pas : pas d'heure d'été, donc pas d'heure qui existe deux fois à l'automne. Si vous devez garder l'heure locale, écrivez toujours le décalage à côté, comme le fait notre modèle `Ligne` avec son `+00:00`.
:::

::: summary
- Une horloge fausse mélange l'**ordre** des événements, sans qu'aucune ligne ne mente.
- Un message reçu **avant** d'avoir été écrit trahit une horloge en avance.
- **NTP** règle les horloges sur un serveur de temps ; la **strate** dit à quelle distance il est de l'horloge de référence.
- Sur le serveur : `local stratum 8` et `allow`. Sur un client Linux : `server srv-logs iburst`. Chez Cisco : `ntp server`. Sous Windows : `w32tm /config`.
- `^*` dans `chronyc sources`, l'astérisque qui disparaît chez Cisco, `isSynced="1"` : trois façons de dire « je suis à l'heure ».
- Tout le monde en **UTC**, et le décalage toujours écrit.
:::

Nos machines sont enfin d'accord sur l'heure. Mais sont-elles sûres d'être **entendues** ? Au chapitre 12, nous avons laissé une question en suspens : TCP nous dit que l'autre machine est là, pas que rsyslog a rangé le message. Il est temps de demander un accusé de réception.
