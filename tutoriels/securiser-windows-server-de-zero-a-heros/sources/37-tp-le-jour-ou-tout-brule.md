## TP : le jour où tout brûle

Le téléphone sonne avant votre café. C'est Marie : « Tous mes fichiers ont changé de nom. Et il y a une lettre. »

Vous savez ce que c'est. Un **rançongiciel** entre comme n'importe quel intrus, attend, détruit les copies qu'il trouve, chiffre les fichiers, puis réclame de l'argent. Le chiffrement n'est que le dernier acte, et le seul qui se voie.

::: warning
Rien de malveillant ici, et rien à télécharger. Nous **simulons les dégâts** dans le laboratoire : des fichiers d'essai écrasés et renommés avec les commandes de tous les jours. Une donnée écrasée est aussi perdue qu'une donnée chiffrée sans la clé, et l'exercice de restauration est le même. Ne jouez jamais cette scène sur une machine qui sert à quelqu'un.
:::

### La scène

Quelqu'un a laissé une session d'administrateur ouverte sur le serveur. C'est vous qui jouez le mauvais rôle, une dernière fois :

{{step:ch37-degats}}

Trois gestes, dans l'esprit de ces attaques : les fichiers, puis les clichés, puis les copies du disque `D:`. Rien de tout cela n'a demandé un outil spécial.

::: question
Pourquoi avoir commencé par les fichiers et fini par les copies ? N'est-ce pas l'inverse de ce qu'on vient de dire ?
:::

Si, et un vrai attaquant aurait fait l'inverse, la nuit, sans bruit. Le résultat est le même pour nous : au moment où quelqu'un s'en aperçoit, les trois gestes sont faits. C'est ce qu'il faut retenir. On ne sera pas prévenu pendant, on sera prévenu **après**.

### Le cahier des charges

Vous êtes le technicien. Le patron est derrière vous. Dans l'ordre :

1. **Constater**, sans rien toucher. Que reste-t-il sur le serveur ?
2. **Isoler** le serveur, sans l'éteindre.
3. **Contrôler le coffre.** Les copies sont-elles là, intactes ?
4. **Comprendre** : quand, avec quel compte, avec quels programmes ? Le serveur est suspect ; où lisez-vous ?
5. **Choisir** la copie à restaurer, et justifier la date.
6. **Restaurer** sans exposer le coffre ni les postes.
7. **Vérifier** les données, les droits, le partage. Refaire une copie tout de suite.
8. **Rouvrir**, puis dire au patron combien de travail est perdu.

### Indices

- le commutateur `SW-SERVEURS` coupe une prise avec `shutdown` ; le serveur est sur `Fa0/2`, la montée vers le routeur sur `Fa0/1` ;
- les empreintes du chapitre 35 se vérifient avec `sha256sum -c` ;
- `/var/log/distants/192.168.20.10.log` ne dépend pas du serveur touché ;
- 4688 dit quel programme a démarré, 4663 quel fichier a été ouvert ;
- la marche à suivre est celle de la fin du chapitre 36. Elle est sur votre feuille, n'est-ce pas ?

### Correction

#### 1. Constater

{{step:ch37-constat}}

Fichiers illisibles, plus de copie sur `D:`, plus de cliché. Si le cabinet s'était arrêté à la sauvegarde sur le second disque, l'histoire finirait ici.

On photographie l'écran, on note l'heure, et on ne touche à rien d'autre. Pas de redémarrage, pas de nettoyage, et surtout pas de réponse à la lettre.

::: question
Et si on payait ?
:::

Payer ne garantit rien : ni la clé, ni qu'elle marche, ni que les données volées ne seront pas vendues, ni qu'ils ne reviendront pas. L'ANSSI et la police déconseillent de payer. Et nous n'en avons pas besoin.

#### 2. Isoler

On ne l'éteint pas : la mémoire contient des traces. On débranche le réseau, par le commutateur :

{{step:ch37-isoler}}

{{step:ch37-isole}}

Le serveur n'atteint plus personne, personne ne l'atteint. Le coffre, lui, répond toujours. Le pire est contenu, on peut respirer et réfléchir.

#### 3. Le coffre

La question dont tout dépend :

{{step:ch37-coffre}}

Intact. L'attaquant était administrateur du serveur, il a effacé tout ce qu'il pouvait voir, et il n'a **rien pu faire** ici. Il n'avait ni compte, ni partage, ni clé. C'est la décision de « tirer » plutôt que « pousser », prise au chapitre 35, qui vient de sauver le cabinet.

#### 4. Comprendre

On n'interroge pas le serveur : on lit la copie de ses journaux, partie avant la coupure.

{{step:ch37-journal}}

{{step:ch37-premier}}

Une heure, un compte, une ligne de commande. Il ne s'agit pas d'accuser une personne, vous connaissez la règle depuis le chapitre 26 : le journal nomme un **compte**. La session restée ouverte, voilà la vraie cause.

Reste à savoir si l'intrus a laissé de quoi revenir. Sur la console du serveur, toujours débranché :

{{step:ch37-nettoyer}}

Pas de service ajouté, pas de règle ouverte, pas de démarrage automatique, pas d'administrateur inconnu, pas de tâche étrangère. Au moindre doute, dans la vraie vie, on ne nettoie pas : on réinstalle Windows, puis on restaure les données. Un système dont on n'est pas sûr ne se répare pas, il se remplace. Et l'on change les mots de passe de tous les comptes qui ont ouvert une session sur la machine.

::: info
Notez ce que vous trouvez au fur et à mesure, avec l'heure : ce que vous avez vu, ce que vous avez fait. Dans deux heures, vous ne saurez plus dans quel ordre. Et l'assurance, la police et le patron vous poseront tous la même question.
:::

#### 5. Choisir la date

La dernière copie du coffre est de la nuit, les dégâts sont du matin : elle est saine. Mais méfiez-vous : souvent, l'intrus était là depuis trois semaines. Ses fichiers à lui sont alors aussi dans les copies. On restaure donc les **données** de la dernière nuit, et le **système** d'une date antérieure à son arrivée. C'est pour cela qu'on garde plusieurs copies, et des journaux qui disent quand il est entré.

#### 6. Restaurer sur un îlot

Il faut que le serveur parle au coffre, mais ni aux postes, ni à Internet. On coupe la montée vers le routeur et on rallume la prise du serveur : les deux machines se retrouvent sur une île. Le contrôleur de domaine, sur `Fa0/4`, y reste avec elles : sans lui, le serveur ne saurait plus mettre un nom sur les comptes `ARPEGE\…`. Si vous aviez un doute sur lui aussi, il faudrait couper sa prise.

{{step:ch37-ilot}}

Puis la manœuvre du chapitre 36, à la lettre, avec son compte jetable :

{{step:ch37-sortir}}

{{step:ch37-ramener}}

{{step:ch37-restaurer}}

#### 7. Vérifier

{{step:ch37-verifier}}

Les clients sont là, les droits sont ceux d'avant (la comparaison est muette), les partages pointent au bon endroit. Aucun `.perdu`, aucune lettre.

::: question
Et si la restauration avait échoué, là, maintenant ?
:::

Nous aurions recommencé avec la nuit d'avant. L'exemplaire resté dans le coffre n'a pas bougé : nous n'avons travaillé que sur une copie de la copie. Tant qu'on ne touche pas à l'original, on a droit à l'erreur.

Avant toute autre chose, on se refait un filet, et l'on supprime le compte jetable :

{{step:ch37-nouvelle-copie}}

{{step:ch37-coffre-ferme}}

#### 8. Rouvrir

{{step:ch37-rouvrir}}

{{step:ch37-bureaux}}

Et la question rituelle, depuis Internet :

{{step:ch37-pirate}}

Le rapport au patron tient en quatre lignes :

> Ce matin, les fichiers de la comptabilité ont été détruits depuis une session d'administrateur restée ouverte. Le serveur a été isolé aussitôt. Les données ont été restaurées depuis la copie de la nuit : le travail de ce matin est à refaire, rien d'autre n'est perdu. Aucune rançon n'a été payée. À partir d'aujourd'hui, les sessions d'administrateur se ferment toutes seules.

Si des données personnelles ont pu être lues ou emportées, il reste un devoir : prévenir la CNIL dans les soixante-douze heures, et porter plainte. Un cabinet comptable y est presque toujours obligé. Mieux vaut avoir écrit le numéro sur la feuille.

### Le lendemain

Une fois tout le monde au travail, on se remet à table, sans chercher de coupable, avec trois questions.

**Qu'est-ce qui a marché ?** Le coffre, les journaux partis à temps, la feuille en papier. On garde.

**Qu'est-ce qui a permis l'attaque ?** Une session ouverte sur le serveur. On ne travaille pas sur un serveur, on l'administre depuis son poste, puis on ferme. Un écran qui se verrouille tout seul après cinq minutes coûte un réglage.

**Qu'est-ce qui nous a ralentis ?** Le mot de passe introuvable, le commutateur dont personne ne connaissait la prise. Une étiquette, une ligne de plus sur la feuille, et la prochaine fois ira plus vite.

### Et maintenant ?

Rappelez-vous le premier chapitre. Un administrateur dont le mot de passe était `Arpege2020`, un pirate qui voyait cinq portes béantes, un compte oublié qui commandait tout. Et personne n'y touchait, puisqu'il marchait.

Vous savez aujourd'hui :

- faire l'état des lieux d'une machine que vous n'avez pas installée ;
- donner à chacun son compte, et à chaque compte le strict nécessaire ;
- fermer ce qui ne sert pas, et surveiller ce qui reste ouvert ;
- tenir à jour, au même endroit, des machines et des gens ;
- lire ce qui s'est passé, dans un journal que l'intrus ne peut pas effacer ;
- et tout perdre un matin sans que ce soit grave.

Le dernier point est celui qui permet de dormir. La sécurité n'est pas l'art de ne jamais tomber. C'est celui de tomber de moins haut, de l'entendre, et de se relever avant le déjeuner.

Marie vous a apporté un café. Avec trois sucres, cette fois : elle a changé de mot de passe.

::: summary
- Constater, **isoler sans éteindre**, contrôler le coffre, comprendre, restaurer, vérifier, rouvrir : dans cet ordre.
- Un rançongiciel détruit d'abord les copies qu'il peut atteindre. Celle qui sauve est celle qu'il **ne peut pas** atteindre.
- On enquête sur les journaux distants, jamais sur ceux de la machine touchée.
- On restaure les données récentes et un système **antérieur à l'intrusion** ; au moindre doute, on réinstalle.
- On restaure sur un îlot : le serveur et le coffre, loin des postes et d'Internet.
- On ne paie pas. On prévient, on porte plainte, on écrit ce qui s'est passé.
- La sécurité ne promet pas qu'il n'arrivera rien. Elle promet qu'on s'en relèvera.
:::
