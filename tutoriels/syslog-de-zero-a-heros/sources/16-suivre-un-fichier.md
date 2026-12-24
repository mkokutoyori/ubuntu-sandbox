## Suivre un fichier

Au chapitre 3, nous avions laissé une question de côté. Certains programmes n'envoient rien à syslog : ils tiennent leurs propres journaux, dans leurs propres fichiers. C'est le cas de **nginx**, le serveur web de la boutique en ligne. Aujourd'hui, nous allons chercher ces fichiers là où ils sont.

### Un bavard qui parle tout seul

Rendons deux visites à la boutique, depuis `PC-ADMIN` : la page d'accueil, puis une page `admin.php` qui n'existe pas. C'est la première porte que poussent les robots malveillants, partout sur Internet.

{{step:ch16-visites}}

Les options de `curl` lui demandent d'être silencieux (`-s`) et de jeter la page reçue (`-o /dev/null`) : seule la visite nous intéresse. Que sait `SRV-WEB` ?

{{step:ch16-nginx}}

Tout y est ! nginx tient deux carnets : `access.log`, une ligne par visite, et `error.log`, pour ce qui se passe mal. Une ligne de visite se lit ainsi :

| Morceau | Sens |
| --- | --- |
| `192.168.10.20` | l'adresse du visiteur |
| `{{var:VISITSTAMP}}` | la date et l'heure |
| `"GET /admin.php HTTP/1.1"` | ce qu'il a demandé |
| `404` | la réponse : 200 pour « voici », 404 pour « cette page n'existe pas » |
| `153` | la taille de la réponse, en octets |
| `"curl/8.5.0"` | le navigateur utilisé |

Et du côté de `SRV-LOGS` ?

{{step:ch16-rien}}

Rien. Pour notre collecteur, la boutique n'a pas de visiteurs. nginx n'a jamais parlé à syslog, donc syslog n'a rien transmis.

### Lire par-dessus l'épaule

La solution s'appelle `imfile`. Vous connaissez les modules dont le nom commence par `im` (*input module*) : `imudp` et `imtcp` écoutent le réseau. `imfile`, lui, surveille un **fichier**. Dès qu'une ligne s'y ajoute, il la lit et en fait un message syslog, comme si le programme l'avait envoyé lui-même.

Installons-le sur `SRV-WEB` :

{{step:ch16-regle}}

Une ligne ordinaire, dans un fichier ordinaire, n'a ni étiquette, ni gravité, ni catégorie. C'est donc à nous de les fournir :

- `Tag` est l'étiquette, celle qui apparaîtra à la place du nom du programme. N'oubliez pas les deux-points à la fin ;
- `Severity` est la gravité. Une visite est une simple information ;
- `Facility` est la catégorie. `local0` à `local7` sont à la disposition des administrateurs : nous réservons `local6` à nginx.

::: question
Pourquoi `warning` pour les erreurs, et pas `error` ?
:::

À cause du chapitre 14 ! Avec `error`, chaque page introuvable finirait dans `alertes.log`. Or un visiteur qui se trompe d'adresse, ou un robot qui essaie `admin.php`, ce n'est pas une panne. Nous avons le choix de la gravité : choisissons-la en pensant à qui sera réveillé.

Allons voir sur `SRV-LOGS` :

{{step:ch16-rattrapage}}

Les visites sont arrivées, **y compris celles d'avant** ! La première fois qu'`imfile` découvre un fichier, il le lit depuis le début.

Mais comparez les deux dates de chaque ligne. La première, à gauche, est celle du message : l'instant où `imfile` a **lu** la ligne. La vraie date de la visite est à l'intérieur, écrite par nginx. Pour ces lignes rattrapées, elles n'ont rien à voir.

::: warning
Sur un vrai serveur, `access.log` peut contenir des millions de lignes. Les envoyer toutes d'un coup au collecteur, avec une fausse date, n'est pas un cadeau. Le paramètre `freshStartTail="on"` demande à `imfile` de commencer par la fin du fichier, et de ne s'occuper que des lignes à venir.
:::

À partir de maintenant, tout arrive en direct. Une visite :

{{step:ch16-visite-prix}}

{{step:ch16-direct}}

Une seule visite, deux lignes : celle d'`access.log` et celle d'`error.log`, qui explique pourquoi. Et cette fois, les dates concordent.

### Le marque-page

Une question devrait vous inquiéter. Si rsyslog s'arrête, puis redémarre, relit-il tout le fichier depuis le début ? Ou oublie-t-il ce qui s'est écrit pendant son absence ?

Arrêtons-le, et regardons dans son dossier de travail :

{{step:ch16-arret}}

`imfile` a laissé un **marque-page** pour chaque fichier. `curr_offs` (*current offset*, « position actuelle ») dit à combien d'octets du début il s'était arrêté.

Pendant qu'il dort, un visiteur passe :

{{step:ch16-visite-manquee}}

{{step:ch16-relance}}

{{step:ch16-reprise}}

La visite n'est pas perdue, et les précédentes n'ont pas été relues : `imfile` a rouvert son livre à la bonne page. Au passage, voyez l'écart entre les deux dates de la dernière ligne. C'est le temps pendant lequel rsyslog a dormi.

### Une copie de trop

Il reste un détail. Les messages d'`imfile` sont des messages comme les autres, et ils suivent **toutes** les règles de `SRV-WEB`. Y compris celle qui remplit `/var/log/syslog` :

{{step:ch16-copie}}

Chaque visite est donc écrite deux fois sur le disque de `SRV-WEB`, une fois par nginx, une fois par rsyslog. Avec quelques visiteurs, qui s'en soucie ? Un jour de promotion, ce sera une autre histoire.

Souvenez-vous de la règle du chapitre 3 : `*.*;auth,authpriv.none` veut dire « tout, sauf `auth` et `authpriv` ». Ces deux catégories ont déjà leur propre fichier. `local6` aussi :

{{step:ch16-copie-fin}}

Voilà pourquoi nous avons donné à nginx une catégorie rien qu'à lui : on peut désigner ses messages d'un seul mot.

La règle qui envoie les messages à `SRV-LOGS`, dans `90-centralisation.conf`, n'a pas changé. Elle commence par `*.*`, sans exception : les visites partent toujours.

### Que visite-t-on ?

Terminons en lisant ces lignes comme le ferait un commerçant. Quelles pages sont demandées, et combien de fois ?

{{step:ch16-bilan}}

`awk '{print $11, $13}'` affiche le onzième et le treizième mot de chaque ligne : la page et la réponse. Le reste, `sort | uniq -c | sort -rn`, est notre vieille recette du chapitre 12 : on trie, on compte, on classe.

Voyez les deux dernières pages, `/prix.html` et `/moulin.html`. Des visiteurs cherchent les prix et les moulins, et repartent avec un 404. Voilà une information que le patron n'aurait jamais cherchée dans un journal.

::: info
`imfile` fonctionne avec n'importe quel fichier de texte où l'on ajoute des lignes à la fin : le journal d'un logiciel de comptabilité, d'une base de données, d'un script maison. `File` accepte même les étoiles : `File="/var/log/boutique/*.log"`.
:::

::: summary
- Certains programmes écrivent leurs journaux dans leurs propres fichiers, sans passer par syslog.
- Le module `imfile` surveille un fichier, et fait un message syslog de chaque nouvelle ligne.
- C'est à nous de donner l'étiquette (`Tag`), la gravité (`Severity`) et la catégorie (`Facility`). `local0` à `local7` sont libres.
- La date du message est celle de la **lecture** ; la vraie date est souvent dans la ligne.
- À la première lecture, `imfile` part du début du fichier, sauf avec `freshStartTail="on"`. Ensuite, un marque-page lui permet de reprendre où il en était.
- Une catégorie réservée permet d'exclure ces messages d'un fichier, avec `local6.none`.
:::

Nous savons ranger par machine, trier par gravité et par contenu, choisir la forme des lignes, et suivre un fichier. Il est temps de mettre tout cela ensemble : c'est l'heure du TP.
