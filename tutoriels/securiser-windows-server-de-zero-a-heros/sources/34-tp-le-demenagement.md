## TP : le déménagement

Les disques sont chiffrés, l'agenda est en HTTPS. Le cabinet, lui, change d'adresse : trois rues plus loin, des bureaux plus grands. Un serveur qui déménage, c'est un serveur que quelqu'un débranche, porte, repose, et « remet en route ». Vous connaissez la règle : l'énoncé, les indices, la correction, dans cet ordre.

### Le cahier des charges

Le déménageur informatique a travaillé tout le week-end. Il est efficace, il est aimable, il a laissé un mot : « *Tout marche, j'ai simplifié deux ou trois choses.* »

C'est vous qui jouez son rôle. Sur `SRV-ARPEGE` :

{{step:ch34-demenageur}}

Oubliez tout. C'est le premier matin dans les nouveaux bureaux, et Marie est déjà au téléphone. Votre mission :

1. **L'appel de Marie.** L'agenda affiche une page rouge. Le déménageur, au téléphone, lui conseille d'enlever le `s` de `https` : « chez moi, ça marche très bien ». Qu'en pensez-vous ?
2. **Les archives.** Le patron ne trouve plus les dossiers clos. Où sont-ils ? Et dans quel état sont les disques ?
3. **Réparez les disques**, et prouvez que les archives sont là.
4. **La fuite.** Le déménageur a eu besoin de la clé de secours. Qu'en a-t-il fait ? Est-elle encore secrète ?
5. **Le site.** Rendez à l'agenda sa vraie carte d'identité, et rien qu'une porte.
6. **Le poste oublié.** Nous avons chiffré le serveur. Et l'ordinateur de la comptabilité, posé sur un bureau, près de la fenêtre ?
7. **Le contrôle du matin.** Écrivez un script qui aurait vu tout cela, et prouvez-le.
8. **La contre-visite.** Que voit Marie ? Que voit le pirate ?

### Indices

- `curl.exe` sans option vérifie le certificat ; c'est lui qui a raison, pas le déménageur ;
- `Get-BitLockerVolume` a deux colonnes à lire ensemble, `VolumeStatus` et `ProtectionStatus` ;
- une clé de secours a une forme très reconnaissable : huit groupes de six chiffres. `Select-String` sait chercher une **forme** ;
- on n'efface pas un secret qui a fui : on le **remplace** ;
- `(Get-WebBinding …).certificateHash` donne l'empreinte servie par le site ; `Cert:\LocalMachine\My` dit à qui elle appartient ;
- le TPM existe aussi sur les postes ;
- `Where-Object NotAfter -lt (Get-Date).AddDays(30)` trouve les certificats proches de la fin.

### Correction

#### 1. L'appel de Marie

Nous sommes sur `PC-COMPTA` :

{{step:ch34-marie}}

`self-signed certificate` : le serveur présente un certificat que ce poste ne connaît pas. Au chapitre 33, nous lui avons pourtant donné le bon. Ce n'est donc **plus le même**, et le poste fait exactement son travail en refusant.

La seconde commande suit le conseil du déménageur. Cherchez le code de réponse : `000`, il n'y en a pas. C'est le routeur qui nous a sauvés : depuis le chapitre 33, la comptabilité n'a le droit de parler à l'agenda que par le port 443. Depuis `PC-ADMIN`, que le routeur laisse passer, « ça marche », en effet, et le mot de passe part en clair.

#### 2. Les archives

{{step:ch34-etat}}

Deux pannes différentes, avec deux gravités différentes :

- `D:` affiche `0.00` et `Unknown`, comme au chapitre 32 : il est **verrouillé**. Il ne s'est pas ouvert au démarrage. C'est gênant, et c'est **sûr** : personne ne peut le lire, nous compris ;
- `C:` est `FullyEncrypted`, avec `ProtectionStatus` à `Off`. Il fonctionne, personne ne s'est plaint, et c'est **grave** : la clé est posée à côté de la serrure, sans limite de durée. Le serveur a attendu sur un trottoir, dans cet état, pendant que le camion se garait.

Retenez-le : la panne qui fait du bruit n'est pas toujours la plus dangereuse.

#### 3. Réparer les disques

La protection de `C:` d'abord. Puis `D:`, avec son mot de passe, et la clé qui va de nouveau se ranger sur `C:` :

{{step:ch34-disques}}

::: question
**Pourquoi dans cet ordre ?**

Parce que l'ouverture automatique range la clé de `D:` sur `C:`. Autant refermer le tiroir avant d'y remettre quelque chose.
:::

#### 4. La fuite

Une clé de secours, c'est huit groupes de six chiffres séparés par des tirets. Cela s'écrit `(\d{6}-){7}\d{6}` : sept fois « six chiffres et un tiret », puis six chiffres. Cherchons cette forme dans les fichiers du serveur :

{{step:ch34-fuite}}

Elle est là. Dans `C:\Compta`, un dossier **partagé**, que toute la comptabilité peut ouvrir, et que la sauvegarde recopie chaque nuit sur une autre machine. Le déménageur l'a posée là « pour la retrouver ».

Supprimer le fichier ne suffit pas. Qui l'a lu ? Qui l'a copié ? La sauvegarde, au moins. Nous ne pouvons pas le savoir, donc nous n'essayons pas : cette clé est **brûlée**, on la remplace.

{{step:ch34-nouvelle-cle}}

On ajoute la nouvelle **avant** de retirer l'ancienne : le disque n'est jamais sans secours. Le disque n'a pas besoin d'être chiffré à nouveau, d'ailleurs. On a changé la clé du coffre-fort où dort la vraie clé, pas la vraie clé.

La preuve, avec l'ancienne puis avec la nouvelle :

{{step:ch34-essai}}

L'ancienne feuille est bonne pour la corbeille, et la nouvelle part dans le coffre du patron. **Avant** la pause café.

#### 5. Le site

{{step:ch34-liaisons}}

Tout y est. Une liaison `http` revenue sur le port 80, et le pare-feu rouvert pour elle. Une liaison `https` qui sert l'empreinte du certificat `CN=agenda`, fabriqué pendant le week-end. Et notre bon certificat, `CN=srv-arpege.arpege.lan`, toujours dans le magasin, que plus personne n'utilise.

La tentation serait de distribuer le nouveau aux postes. Mais `agenda` n'est pas le nom que les gens tapent : même approuvé, il serait refusé. On remet l'ancien, et on fait le ménage, sans oublier le pare-feu :

{{step:ch34-reparer-site}}

Une liaison, un certificat pour le site, un autre pour l'administration à distance du chapitre 14. Un magasin de certificats bien tenu se lit d'un coup d'œil.

#### 6. Le poste oublié

{{step:ch34-poste}}

En clair, évidemment, `C:` comme le second disque, qui est vide. C'est la première machine qu'un cambrioleur emporterait : elle est légère, elle est près de la fenêtre, et elle contient les copies que Marie se fait « pour aller plus vite ». Sa clé de secours rejoint les autres, avec le **nom du poste** dessus. Une heure et demie plus tard :

{{step:ch34-poste-fini}}

::: info
Pour vingt postes, personne ne recopie vingt feuilles. Dans un domaine, une GPO peut exiger que chaque clé de secours soit rangée dans l'annuaire, à côté du compte de l'ordinateur, comme LAPS l'a fait au chapitre 30 avec les mots de passe.
:::

#### 7. Le contrôle du matin

Le contrôle du chapitre 21 n'a rien dit de tout cela : la règle de pare-feu porte toujours le même nom, et le port 80 est retombé avec la liaison. Il lui manque trois questions, une par bêtise du week-end : un disque sans protection ? un site en clair ? un certificat qui va mourir ?

{{step:ch34-controle}}

Trois lignes vides. Un contrôle qui ne dit rien peut être content, ou cassé : provoquons une anomalie pour savoir. Nous le confions à une tâche de 6 heures, et nous suspendons `C:`, comme l'a fait le déménageur. Inutile d'attendre demain : `Start-ScheduledTask` lance la tâche tout de suite, exactement comme elle partira la nuit.

{{step:ch34-planifier}}

Une minute plus tard, le rapport :

{{step:ch34-rapport}}

`Disques non proteges : C:`. Il l'a vu. Nous réactivons la protection, la ligne redevient vide, et le contrôle général du chapitre 21 est satisfait lui aussi : mêmes ports, mêmes règles que sur la photographie.

#### 8. La contre-visite

Marie, depuis la comptabilité :

{{step:ch34-marie-retour}}

`401 0` : le serveur demande qui elle est, et son certificat est bon. Quant à l'adresse sans le `s`, elle ne mène plus nulle part. Et l'adversaire, depuis la rue :

{{step:ch34-pirate}}

### Bilan de la partie

| Ce qu'on nous prend | Avant | Maintenant |
|---------------------|-------|------------|
| le disque des archives | dix ans de dossiers | du bruit |
| le disque du système | les comptes, les fichiers | du bruit, la puce est restée sur la carte |
| l'ordinateur de la comptabilité | les copies de Marie | un écran de connexion |
| une conversation avec l'agenda | le mot de passe de Julien | des octets, et le nom du site |

Le chiffrement ne rend personne plus prudent. Il déplace le problème : hier, il fallait protéger des disques et des câbles ; aujourd'hui, il faut protéger **quelques clés**. C'est beaucoup plus petit. C'est aussi beaucoup plus facile à oublier dans un dossier partagé.

La fin du laboratoire est enregistrée dans `labs/34-fin-de-la-partie-8.json`.

::: summary
- Une page rouge ne se contourne pas : on cherche **pourquoi** le certificat a changé.
- `FullyEncrypted` avec `ProtectionStatus : Off`, c'est un disque **suspendu** : la clé est à côté de la serrure.
- Un disque verrouillé fait du bruit et reste sûr. Un disque suspendu se tait et ne l'est plus.
- `Select-String` avec une **forme** retrouve les secrets oubliés dans les fichiers.
- Un secret qui a fui se **remplace** : on ajoute le nouveau, on retire l'ancien, on essaie les deux.
- Les postes se volent plus facilement que les serveurs : ils se chiffrent aussi.
- Un contrôle se teste en provoquant ce qu'il doit voir.
:::
