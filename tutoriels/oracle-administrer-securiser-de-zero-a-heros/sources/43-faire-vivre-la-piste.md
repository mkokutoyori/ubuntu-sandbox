## Faire vivre la piste d'audit

Un cambrioleur prévoyant entre, prend les bijoux, puis monte à l'étage et emporte aussi le magnétoscope. Plus d'images, plus d'histoire.

Notre piste d'audit a exactement ce défaut : elle est rangée dans la base qu'elle surveille. Elle a aussi un défaut plus banal. Elle grossit, tous les jours, sans jamais maigrir.

Trois questions, donc, pour ce chapitre : où la ranger, où en garder un double, et quand jeter ?

### Lui donner sa propre étagère

{{step:ch43-etat}}

La piste habite dans `SYSAUX`, avec les relevés AWR et bien d'autres choses. Si elle remplit la pièce, elle gêne tout le monde. Offrons-lui son tablespace :

{{step:ch43-tablespace}}

Le paquet `DBMS_AUDIT_MGMT` est l'outil officiel pour tout ce qui touche à la piste. Retenez son nom, c'est le seul qui ait le droit d'y toucher.

::: info
La table est découpée en **partitions**, une par mois. Le changement vaut pour les prochaines : les mois déjà écrits restent dans `SYSAUX`. Faites-le donc tôt.

Notez aussi le `MAXSIZE 2G`. Une étagère finie se remarque quand elle est pleine, une étagère infinie remplit le disque.
:::

### Un double, dans une autre pièce

Voici le geste le plus important du chapitre. Chaque ligne d'audit va partir, au moment où elle est écrite, vers une autre machine : `SRV-COFFRE`. Un intrus devenu maître de `SRV-ORA` pourra casser ce qu'il veut, les lignes déjà parties ne reviendront pas.

Nous n'allons rien inventer. Tout serveur Linux a un service de journaux, **rsyslog**, qui sait recevoir et transmettre des messages. Chaque message porte une étiquette, par exemple `local5`, l'une des huit laissées libres pour nos usages.

Sur `SRV-COFFRE`, en `root`, on ouvre la boîte aux lettres :

{{step:ch43-coffre}}

On écoute sur le port 514, et ce qui porte l'étiquette `local5` va dans son propre fichier. Sur `SRV-ORA`, on expédie tout ce qui porte cette étiquette :

{{step:ch43-envoi}}

Le `@` veut dire « vers cette machine ». La lettre d'essai est-elle arrivée ?

{{step:ch43-liaison}}

Le tuyau est posé. Reste à y brancher Oracle. Un seul paramètre, mais il ne se lit qu'au démarrage, d'où le redémarrage (à faire à une heure calme, vous connaissez la chanson) :

{{step:ch43-parametre}}

Le dernier `SELECT` n'est pas là pour décorer : après chaque redémarrage, on vérifie que le coffre des clés s'est bien rouvert et que les cartes se lisent.

### Le magnétoscope est à l'abri

Jouons le mauvais rôle. L'intrus est devenu `SYS`. Il est malin : il éteint la caméra, lit, puis la rallume.

{{step:ch43-intrus}}

Et sur `SRV-COFFRE` ?

{{step:ch43-lire}}

Lisez les trois premières lignes de haut en bas. La caméra éteinte, la lecture, la caméra rallumée : tout y est. La lecture aussi, car notre politique `GESTES_SYS` veillait toujours. L'intrus ne connaissait pas toutes les caméras.

Les actions sont des numéros. La vue `AUDIT_ACTIONS` les traduit :

{{step:ch43-numeros}}

Et le fichier appartient au compte `syslog` de `SRV-COFFRE`, une machine où ni `oracle` ni les administrateurs de la base n'ont d'accès. C'est cette séparation qui fait la solidité du dispositif, bien plus que le logiciel.

::: warning
Le message envoyé est court : qui, quoi, sur quel objet, quel résultat. Le texte de la requête n'y est pas.

Et notre envoi est en UDP, comme une carte postale : si `SRV-COFFRE` est éteint, elle est perdue, et n'importe qui peut la lire en route. En production, on utilise TCP (`@@` au lieu de `@`) avec TLS.
:::

### Archiver, puis jeter

Combien de temps garder ? Ce n'est pas à vous d'en décider seul. La loi, votre contrat d'assurance ou les règles des cartes bancaires fixent souvent une durée. Posez la question avant de jeter.

La méthode tient en trois temps, toujours dans cet ordre : **copier, dater, purger**.

On copie d'abord :

{{step:ch43-archiver}}

Puis on indique jusqu'où l'archive est sûre, et on purge jusque-là, pas plus loin :

{{step:ch43-purger}}

`SET_LAST_ARCHIVE_TIMESTAMP` pose un marque-page : « tout ce qui précède est archivé ». `CLEAN_AUDIT_TRAIL` ne supprime que ce qui est avant le marque-page.

Remarquez la dernière réponse : la purge a laissé sa propre trace. Pas moyen de faire le ménage en cachette ! Oracle note d'office tout usage de ce paquet, sans la moindre politique.

::: question
**Et si j'oublie le marque-page ?**

Avec `use_last_arch_timestamp => TRUE`, rien n'est supprimé. Avec `FALSE`, **tout** l'est, archivé ou non. Vous devinez lequel écrire.
:::

### Le ménage automatique

La purge peut être confiée à un job, comme au chapitre 19. `DBMS_AUDIT_MGMT` le crée lui-même :

{{step:ch43-menage}}

Toutes les vingt-quatre heures, il purge ce qui précède le marque-page. Mais il ne déplace **pas** le marque-page ! C'est à votre script d'archivage de le faire, une fois la copie vérifiée. Si l'archivage tombe en panne, le ménage n'a plus rien à jeter : la piste grossit, mais rien n'est perdu. C'est la bonne façon de tomber en panne.

### À vous de jouer

La piste de l'audit fin (chapitre 42) contient un numéro de carte en clair. Archivez-en l'essentiel, sans les valeurs, puis videz-la. Son petit nom est `AUDIT_TRAIL_FGA_STD`. Attention, elle vous opposera une petite résistance.

::: question
**Correction**

Foncer ne marche pas :

{{step:ch43-exo-refus}}

Les pistes de l'ancienne génération doivent être *préparées* une fois au nettoyage, avec `INIT_CLEANUP`. Le nombre est l'intervalle prévu entre deux ménages, en heures.

{{step:ch43-exo}}

Le numéro a disparu de la piste, et l'archive sait toujours qui a regardé, et quand. Nous n'avions gardé ni `SQL_TEXT` ni `SQL_BIND`.
:::

::: remember
**Une piste d'audit vit ailleurs que dans ce qu'elle surveille.** Un double part aussitôt vers une machine que l'administrateur de la base ne maîtrise pas. Et l'on ne purge que ce qui est archivé.
:::

### En résumé

| Vous cherchez… | Regardez… |
|----------------|-----------|
| où est rangée la piste, et ses réglages | `DBA_AUDIT_MGMT_CONFIG_PARAMS` |
| jusqu'où l'archive est sûre | `DBA_AUDIT_MGMT_LAST_ARCH_TS` |
| les jobs de ménage | `DBA_AUDIT_MGMT_CLEANUP_JOBS` |
| les ménages déjà faits (anciennes pistes) | `DBA_AUDIT_MGMT_CLEAN_EVENTS` |
| ce que veut dire un numéro d'action | `AUDIT_ACTIONS` |
| l'envoi vers rsyslog | paramètre `UNIFIED_AUDIT_SYSTEMLOG` |

Nous savons qui entre et ce qu'il fait. Mais une serrure connue pour être défectueuse reste une serrure défectueuse, même filmée. Il est temps de parler des correctifs.
