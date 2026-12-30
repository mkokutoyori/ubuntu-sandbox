# Partie 4 : Ce qui s'use avec le temps {.part}

::: part-intro
Les comptes sont rangés, les fichiers protégés, les portes fermées. Un serveur bien réglé reste-t-il bien réglé ? Non. On découvre chaque mois des failles dans des programmes que tout le monde croyait solides, un antivirus vieillit en quelques heures, et des services dont personne ne se sert continuent de tourner parce que personne ne les a regardés. Cette partie est celle de l'entretien : les mises à jour, l'antivirus, les services inutiles. Le laboratoire de départ de cette partie est `labs/17-fin-de-la-partie-3.json`.
:::

## Les mises à jour

Quand un chercheur découvre une faille dans Windows, il la signale à Microsoft, qui publie un correctif. Ce jour-là, tout le monde est prévenu : les administrateurs **et** les pirates. Ces derniers comparent le programme d'avant et le programme d'après, trouvent ce qui a changé, et savent donc où frapper. Il leur faut parfois moins d'une journée.

Un correctif publié et non installé est donc pire qu'une faille inconnue : c'est une faille avec son mode d'emploi. En 2017, le rançongiciel WannaCry a paralysé des hôpitaux entiers en passant par une faille de SMB, notre fameux port 445. Le correctif existait depuis **deux mois**.

### De quand date notre serveur ?

Trois commandes suffisent pour le savoir :

{{step:ch18-etat}}

La première ligne donne la version complète de Windows. Découpons-la :

| Morceau | Signification |
|---------|---------------|
| `10.0` | la famille : Windows 10, 11, Server 2016 et suivants |
| `20348` | le **build** : ici, Windows Server 2022 |
| `587` | la **révision**, qui augmente à chaque mise à jour mensuelle |

`Get-HotFix` liste les correctifs installés. Chacun porte un numéro **KB** (*Knowledge Base*), qui est aussi celui de la page de Microsoft qui le décrit. Le nôtre date du 8 mars 2022, et nous sommes fin 2026 : ce serveur n'a pas été mis à jour depuis plus de **quatre ans**. Son dernier entretien remonte sans doute au prestataire qui l'a installé.

::: question
Un seul correctif en liste ? Il devrait y en avoir des dizaines !
:::

Les mises à jour de Windows sont **cumulatives** : celle du mois contient toutes les précédentes. On ne voit donc que la dernière, et c'est une bonne nouvelle pour nous : il ne faudra pas rattraper quatre ans un mois après l'autre, une seule installation suffira.

Et les postes ?

{{step:ch18-etat-poste}}

Le poste de la comptabilité se porte bien mieux : son dernier correctif est de février 2026, le plus récent que connaisse notre laboratoire. Windows 11 s'en occupe tout seul, et Marie éteint son poste le soir. Le serveur, lui, ne s'éteint jamais, et personne n'ose le redémarrer. C'est presque toujours ainsi : dans une entreprise, la machine la plus importante est la moins à jour.

### Qui fait le travail

Trois services se partagent la tâche :

{{step:ch18-services}}

- `wuauserv`, *Windows Update*, cherche ce qui manque ;
- `BITS` télécharge, doucement, pour ne pas étouffer le réseau ;
- `TrustedInstaller` installe. Il est le seul à avoir le droit de toucher aux fichiers de Windows : même `Administrator` ne peut pas les remplacer.

Ils sont en démarrage manuel et arrêtés : Windows les réveille quand il en a besoin. Un service arrêté n'est donc pas un défaut ici. Un service **désactivé**, si : c'est souvent la trace d'un logiciel malveillant, ou d'un administrateur excédé par les redémarrages.

Demandons-lui de chercher. Windows Server n'a pas de commande toute faite pour cela, mais il expose un objet, que PowerShell sait piloter :

{{step:ch18-sans-serveur}}

Raté. Le code `0x8024402C` veut dire : « je n'arrive pas à trouver l'adresse du serveur de mises à jour ». Notre serveur cherche celui de Microsoft, or il n'a pas accès à Internet.

::: question
On lui ouvre Internet, alors ?
:::

On pourrait. Mais un serveur de fichiers qui navigue sur Internet, c'est aussi un serveur d'où l'on peut faire **sortir** des données. Mieux vaut que les mises à jour viennent à lui.

### Un guichet unique : WSUS

**WSUS** (*Windows Server Update Services*) est un rôle de Windows Server. Une seule machine récupère les mises à jour auprès de Microsoft, et toutes les autres se servent chez elle. On y gagne deux choses :

- on **choisit** ce qui est installé, et quand ;
- on **sait** qui est à jour et qui ne l'est pas.

{{step:ch18-role}}

WSUS répond sur le port **8530**. Voyons son catalogue :

{{step:ch18-catalogue}}

::: info
Dans la vraie vie, WSUS se synchronise d'abord avec Microsoft, ce qui prend plusieurs heures et beaucoup de place sur le disque. Dans le laboratoire, un petit catalogue est déjà là. Il ne contient que quelques mois, mais ce sont de vrais numéros de KB.
:::

Neuf mises à jour, toutes `NotApproved`. WSUS ne distribue **rien** tant qu'un humain n'a pas dit oui. Pour ne pas dire oui à tout le monde en même temps, on range les machines dans des groupes :

{{step:ch18-groupes}}

Les deux premiers existent toujours : toutes les machines, et celles qu'on n'a pas encore rangées.

### Approuver, mais laquelle ?

Il arrive qu'une mise à jour casse quelque chose : une imprimante muette, un logiciel de comptabilité qui refuse de démarrer. D'où une règle de prudence :

- les **postes** reçoivent la mise à jour dès sa sortie ; si l'un d'eux tombe en panne, on perd une matinée ;
- les **serveurs** la reçoivent une à deux semaines après, si les postes se portent bien.

Une à deux semaines, pas quatre ans. Et si la faille est déjà exploitée par des pirates, on n'attend pas.

Commençons par celle de novembre 2025, l'avant-dernière :

{{step:ch18-approuver}}

`Approve-WsusUpdate` reçoit la mise à jour par le tube et demande deux choses : quoi faire (`Install`) et pour qui (`Serveurs`).

### Dire au serveur où se servir

Il reste à indiquer à Windows Update l'adresse du guichet. Cela s'écrit dans le registre, sous la branche `Policies`, celle des réglages imposés par l'administrateur :

{{step:ch18-client}}

`WUServer` est l'endroit où l'on se sert, `WUStatusServer` celui où l'on rend compte : les deux doivent être **identiques**, sinon Windows ignore le tout. `UseWUServer` est l'interrupteur, et `TargetGroup` annonce le groupe. Ici le serveur se sert chez lui-même, d'où `localhost`.

Cherchons de nouveau :

{{step:ch18-chercher}}

Une seule réponse, celle que nous avons approuvée. Celle de janvier existe, mais le serveur n'en sait rien.

### Télécharger, installer

{{step:ch18-installer}}

Un `ResultCode` de 2 signifie « réussi » ; 3, « réussi avec des erreurs » ; 4, « échoué ». Et `RebootRequired` vaut `True` : il faut redémarrer. Vérifions ce qui a changé en attendant :

{{step:ch18-rien-change}}

**Rien.** Même révision, même KB. Windows ne peut pas remplacer un fichier dont il est en train de se servir : les nouveaux attendent à côté, et prendront leur place au démarrage.

::: warning
Une mise à jour installée mais pas redémarrée ne protège **de rien**. C'est le piège le plus courant : tout le monde croit le serveur à jour, il est toujours troué. La question à poser n'est pas « a-t-on installé ? » mais « a-t-on redémarré ? ».
:::

### Redémarrer sans se fâcher avec tout le monde

La commande `shutdown` sait prévenir et patienter :

{{step:ch18-prevenir}}

- `/r` redémarre, là où `/s` éteindrait ;
- `/t 600` laisse dix minutes à Marie pour enregistrer son travail ;
- `/d p:2:18` donne la raison : *planned*, système d'exploitation, correctif de sécurité ;
- `/c` ajoute un commentaire.

Et `/a`, *abort*, annule tant que le délai court : Marie vient d'appeler, elle termine une déclaration. À midi, elle part déjeuner :

{{step:ch18-redemarrer}}

`Restart-Computer` fait la même chose en PowerShell, sans raison ni délai. Une minute plus tard :

{{step:ch18-apres}}

De `587` à `4405`, et plus rien en attente. Le correctif de 2022 a disparu de la liste : le nouveau le contient. Le journal raconte toute l'histoire, avec notre raison et nos commentaires, y compris le redémarrage que nous avions annulé :

{{step:ch18-evenements}}

L'événement **1074** dit qui a redémarré la machine et pourquoi, le **19** qu'une mise à jour est réellement en place. Un arrêt sans 1074 n'a été demandé par personne : une coupure de courant, ou une panne.

Et pour WSUS, y a-t-il encore quelque chose à faire ?

{{step:ch18-plus-rien}}

Rien d'approuvé, en tout cas.

### Vérifier qu'on n'a rien cassé

Après chaque mise à jour, on contrôle. Notre inventaire du chapitre 16 est fait pour cela :

{{step:ch18-tout-marche}}

Les règles du pare-feu n'ont pas bougé, et il y a un port de plus, `8530`. C'est normal, nous venons d'installer un rôle, mais notez que la comparaison l'a vu tout de suite.

### Servir aussi les postes

Le poste de la comptabilité va se servir au même guichet. Même réglage, avec cette fois l'adresse du serveur et le groupe `Postes`. Attention, il faut une console **administrateur** :

{{step:ch18-poste-bloque}}

Le code a changé : `0x80072EE2`, « le serveur n'a pas répondu à temps ». Il est bien trouvé, mais il reste muet. Vous devinez pourquoi : le pare-feu est fermé par défaut, et personne n'a autorisé le 8530. Il a fait son travail.

On ouvre donc, pour les bureaux seulement, et l'on **met à jour l'inventaire** :

{{step:ch18-ouvrir}}

{{step:ch18-poste}}

Zéro, et sans erreur : le poste a parlé au serveur, et rien ne lui manque.

::: warning
Ne laissez jamais le port 8530 visible d'Internet. En octobre 2025, une faille de WSUS lui-même permettait de prendre le contrôle du serveur à distance, sans mot de passe, et elle a été exploitée en quelques jours. Un distributeur de correctifs est une cible de choix : qui le tient, tient toutes les machines.
:::

### Qui est en retard ?

{{step:ch18-suivi}}

Deux machines ont donné de leurs nouvelles, et une mise à jour manque encore quelque part : celle de janvier 2026. C'est la page à regarder chaque mois. Une machine **absente** de la première liste est plus inquiétante qu'une machine en retard : elle ne se met plus à jour, et personne ne le sait.

### Ne plus y penser

Faire tout cela à la main chaque mois, on le fait une fois, deux fois, puis on oublie. Le serveur sait se débrouiller seul si on lui fixe un rendez-vous :

{{step:ch18-planifier}}

`AUOptions` à 4 veut dire « télécharge et installe à heure fixe ». Les jours vont de 1, **dimanche**, à 7, samedi ; 0 signifie tous les jours. Ce sera donc le dimanche à 3 heures du matin, quand le cabinet dort.

Il ne reste qu'à approuver la mise à jour de janvier, et à partir en week-end :

{{step:ch18-approuver-janvier}}

Une semaine passe.

{{step:ch18-lundi}}

Révision `4648`. Le serveur a installé la mise à jour dans la nuit du dimanche 27 décembre, a attendu un quart d'heure, puis a redémarré. L'événement 1074 désigne cette fois `NT AUTHORITY\SYSTEM` : c'est Windows, pas un humain.

{{step:ch18-bilan}}

Plus rien ne manque. Vous gardez la seule décision qui compte, **approuver**, et la machine fait le reste.

::: info
WSUS est ancien : Microsoft a annoncé en 2024 qu'il ne recevrait plus de nouveautés, tout en continuant de le maintenir. Il reste l'outil le plus simple pour un petit réseau sans accès à Internet. Pour des postes nomades, on se tourne aujourd'hui vers des services en ligne comme Intune.
:::

### Et le reste ?

Windows Update s'occupe de Windows. Il ne connaît ni le logiciel de comptabilité, ni le lecteur de PDF, ni le navigateur s'il n'est pas de Microsoft, ni le serveur Linux de sauvegarde, ni le routeur. Tenez une liste : une ligne par logiciel, sa version, et l'endroit où son éditeur publie ses correctifs. Un quart d'heure par mois suffit, le deuxième mercredi par exemple : Microsoft publie ses correctifs le deuxième **mardi** de chaque mois, le fameux *Patch Tuesday*.

### À vous de jouer

**Deux chiffres à l'envers.** Sur `PC-COMPTA`, quelqu'un a retapé à la main l'adresse du serveur WSUS. Depuis, la recherche échoue :

{{step:ch18-exo-panne}}

Le code est `0x80072EE2`. Avant de le chercher sur Internet, posez-vous deux questions : **à qui** ce poste demande-t-il ses mises à jour, et ce port-là répond-il ? Trouvez la faute et corrigez-la.

### Correction

**Deux chiffres à l'envers.** Le code veut dire « délai dépassé » : le poste a frappé, personne n'a ouvert. Relisons donc l'adresse, et frappons nous-mêmes à la bonne porte :

{{step:ch18-exo-chercher}}

Le serveur répond très bien sur le **8530**. Mais `WUServer` et `WUStatusServer` disent **8350**. Deux chiffres inversés, comme sur un numéro de téléphone. Corrigeons les deux valeurs, car Windows exige qu'elles soient identiques :

{{step:ch18-exo-reparer}}

Plus d'erreur, et zéro mise à jour manquante.

Le mauvais réflexe serait d'effacer la stratégie pour que le poste retourne chez Microsoft. La recherche marcherait, et vous n'auriez plus aucune nouvelle de ce poste dans le tableau de WSUS. Un poste muet ne se plaint pas ; c'est bien le problème.

::: summary
- `ver` donne la révision de Windows, `Get-HotFix` les correctifs installés. Une mise à jour **cumulative** contient toutes les précédentes.
- **WSUS** distribue sur le port 8530 ce qu'un administrateur a **approuvé**, groupe par groupe : `Get-WsusUpdate`, `Approve-WsusUpdate`.
- Les clients trouvent le guichet dans le registre : `WUServer`, `WUStatusServer` et `UseWUServer`, sous `Policies`.
- Tant qu'on n'a pas **redémarré**, rien n'est corrigé.
- `shutdown /r /t … /d p:2:18 /c "…"` prévient et justifie, `shutdown /a` annule. L'événement **1074** garde la trace.
- `0x8024402C` : serveur introuvable. `0x80072EE2` : serveur muet, pensez au pare-feu.
- `AUOptions` à 4 installe à heure fixe. Les postes d'abord, les serveurs une à deux semaines après.
- Une machine absente de `Get-WsusComputer` est plus inquiétante qu'une machine en retard.
:::
