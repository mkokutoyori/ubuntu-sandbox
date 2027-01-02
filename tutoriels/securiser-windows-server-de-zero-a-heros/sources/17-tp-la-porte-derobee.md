## TP : la porte dérobée

Voici le TP qui ferme la troisième partie. Vous savez dresser la liste des ports, retrouver un programme, lire une règle de pare-feu et suivre une trace dans un journal. Il est temps de le faire sans que je vous tienne la main. Même règle qu'aux chapitres 4 et 10 : l'énoncé, les indices, puis la correction. Essayez d'abord seul !

### Le cahier des charges

Jeudi après-midi. Un prestataire est passé au cabinet « mettre à jour les pilotes ». Le patron, pressé, lui a ouvert la session `Administrator` du serveur et l'a laissé travailler seul. Il est reparti au bout d'une demi-heure, très aimable.

Pour le TP, c'est vous qui jouez aussi le prestataire. Tapez ces deux commandes sur `SRV-ARPEGE`, puis oubliez que vous les avez vues :

{{step:ch17-visite}}

Votre mission :

1. **Trouver ce qui a changé.** Comparez le serveur à l'état de référence du chapitre 16 : ports ouverts et règles de pare-feu.
2. **Comprendre.** Quel programme tient le nouveau port ? Où mène-t-il ?
3. **Mesurer.** Depuis `PC-PIRATE`, prouvez ce que cette porte permet. Que dit le journal de sécurité du visiteur ?
4. **Enquêter.** Qui a ouvert cette porte, et quand ?
5. **Refermer**, et prouver que le serveur est revenu à son état de référence.
6. **Un service pour la sauvegarde.** `SRV-SAUVEGARDE` voudrait vérifier par un ping que le serveur est en vie. Accordez-le-lui, et à lui seul en plus des bureaux.
7. **La contre-visite.** Depuis chaque machine du cabinet et depuis celle du pirate, vérifiez qui peut entrer par où.

### Indices

- `Compare-Object` compare deux listes ; `=>` marque ce qui n'est que dans la seconde ;
- les deux commandes qui ont fabriqué l'état de référence peuvent resservir telles quelles ;
- `tasklist /svc /fi "PID eq …"` ouvre un `svchost` ;
- `netsh interface portproxy show all` liste les **relais** de port ;
- `smbclient` accepte un port avec `-p` ;
- l'événement **4624** est une ouverture de session réussie ;
- le pare-feu a son propre journal : `Microsoft-Windows-Windows Firewall With Advanced Security/Firewall`. L'événement **2004** y signale une règle ajoutée ;
- `Set-NetFirewallRule -RemoteAddress` **remplace** la liste des adresses, il ne la complète pas.

### Correction

#### 1. Ce qui a changé

On refait la liste des ports, et on la compare à la photographie :

{{step:ch17-comparer-ports}}

Un port de plus : le **8445**. Une seule commande, une seule ligne de réponse. Imaginez la même recherche sans état de référence : il faudrait regarder chaque port en se demandant s'il était déjà là. Aux règles, maintenant :

{{step:ch17-comparer-regles}}

Une règle `MajPilotes`, « Mise a jour des pilotes », ouverte à **toutes** les adresses. Le nom est rassurant, et c'est voulu : un intrus donne à ses affaires le nom de quelque chose d'ennuyeux. Mais depuis quand des pilotes attendent-ils des visites ?

#### 2. Où mène cette porte ?

{{step:ch17-qui-ecoute}}

Pas de programme inconnu, pas de fichier suspect à montrer à un antivirus : c'est un `svchost` de Windows, et parmi ses services se trouve `iphlpsvc`, l'assistant IP. L'une de ses fonctions est de **relayer** un port vers un autre. Demandons-lui ses relais :

{{step:ch17-portproxy}}

Tout ce qui arrive sur le port 8445 est renvoyé vers `127.0.0.1`, port 445 : le partage de fichiers, par l'entrée de service. Le réglage est inscrit dans le registre, il survivra donc au redémarrage.

::: info
Se servir des outils déjà présents plutôt que d'apporter les siens est une technique si répandue qu'elle a un nom : *living off the land*, « vivre sur le terrain ». C'est pourquoi l'antivirus ne suffit pas, et pourquoi un état de référence vaut de l'or.
:::

#### 3. Ce que voit le pirate

Rappelez-vous : sans option, `nmap` n'essaie que les mille ports les plus courants, et le 8445 n'en fait pas partie. Un pirate patient élargit :

{{step:ch17-pirate-scan}}

Le 445 est toujours fermé pour lui, comme au chapitre 16. Mais il y a le 8445. Admettons que Sophie se soit fait voler son mot de passe :

{{step:ch17-pirate-vole}}

Le fichier des clients est parti sur Internet. Notre règle `Arpege-SMB`, limitée au cabinet, n'a servi à rien : le relais l'a contournée. Et que dit le journal de sécurité ?

{{step:ch17-trace}}

`Source Network Address: 127.0.0.1`. Pour Windows, Sophie s'est connectée **depuis le serveur lui-même**, puisque c'est le relais qui a appelé le 445. L'adresse du pirate n'apparaît nulle part dans cet événement. Voilà un détail à retenir : une ouverture de session **réseau** (type 3) d'un simple utilisateur, venue de `127.0.0.1`, mérite toujours une explication.

#### 4. Qui, et quand ?

Le pare-feu tient un journal de ses propres réglages :

{{step:ch17-evenement}}

Tout y est : l'heure, le nom de la règle, et surtout `Modifying User`, le SID de celui qui l'a créée. Il se termine par **500** : c'est le compte `Administrator` (chapitre 5). L'heure est celle de la visite du prestataire. Le journal ne dit pas **qui était au clavier**, et c'est bien la raison pour laquelle on ne prête jamais un compte partagé : avec un compte à son nom, limité dans le temps, la question ne se poserait pas.

#### 5. Refermer

Il y a deux choses à retirer, le relais **et** la règle. Oublier la seconde laisserait un trou prêt à resservir :

{{step:ch17-retirer}}

Les deux `Compare-Object` ne répondent rien : aucune différence. Le serveur est revenu à son état de référence, et ce n'est pas une impression, c'est une preuve.

::: warning
Dans la vraie vie, on ne s'arrête pas là. Celui qui a posé une porte dérobée a pu en poser d'autres : un compte, une tâche planifiée, un service. Le mot de passe de Sophie est connu, celui de l'administrateur aussi : on les change tous les deux. Et l'on conserve les journaux **avant** de nettoyer, car ils sont la seule preuve.
:::

#### 6. Le ping de la sauvegarde

{{step:ch17-ping-sauvegarde}}

Il fallait bien redonner les **deux** adresses : `-RemoteAddress` remplace la liste. En n'écrivant que `192.168.20.20`, on aurait rendu le serveur muet pour les bureaux.

#### 7. La contre-visite

Le serveur de sauvegarde :

{{step:ch17-sauvegarde}}

Le ping et les fichiers, rien d'autre. Le poste d'administration :

{{step:ch17-admin}}

Le poste de la comptabilité, à qui WinRM reste fermé :

{{step:ch17-compta}}

Et le pirate, qui balaie de nouveau dix mille ports :

{{step:ch17-pirate-fin}}

Résumons dans un tableau, qui vaut toutes les explications du monde le jour où l'on vous demande « qui peut entrer sur ce serveur ? » :

| Depuis | ping | SSH 22 | SMB 445 | RDP 3389 | WinRM 5986 |
|--------|------|--------|---------|----------|------------|
| `PC-ADMIN` | oui | oui | oui | oui | oui |
| `PC-COMPTA` | oui | oui | oui | oui | non |
| `SRV-SAUVEGARDE` | oui | non | oui | non | non |
| Internet | non | non | non | non | non |

Et reprenons notre liste des défauts :

| N° | Défaut | Gravité | État |
|----|--------|---------|------|
| 1 | Un compte oublié (`stagiaire`) est encore actif | élevée | **fermé** (chapitre 5) |
| 2 | Trop de comptes administrateurs | critique | **fermé** (chapitres 5 et 9) |
| 3 | Aucune exigence sur les mots de passe, aucun verrouillage | critique | **fermé** (chapitre 6) |
| 4 | Le partage `Compta` est ouvert à tous en contrôle total | critique | **fermé** (chapitres 7 et 8) |
| 5 | Onze ports ouverts à tout le réseau | élevée | **fermé** (chapitres 15 et 16) |
| 6 | Pare-feu qui laisse tout entrer par défaut | critique | **fermé** (chapitre 16) |
| 7 | Échanges SMB non signés | moyenne | **fermé** (chapitre 8) |
| 8 | Bureau à distance ouvert à tous | élevée | **fermé** (chapitres 11 et 12) |
| 9 | Audit incomplet | moyenne | ouvert : chapitre 24 |
| 10 | Journaux ni surveillés ni exportés | moyenne | ouvert : chapitre 25 |

Huit défauts sur dix sont fermés, dont **tous** les critiques. Nous tenons les comptes, les fichiers et les portes. Mais un serveur bien fermé le jour de Noël peut être troué à Pâques, sans que personne y ait touché : il suffit qu'on découvre une faille dans un programme que nous avons gardé. La prochaine partie parle de ce qui s'use avec le temps, à commencer par les mises à jour.

::: summary
- Un **état de référence** et `Compare-Object` trouvent en une ligne ce qui a changé sur un serveur.
- `netsh interface portproxy` relaie un port vers un autre avec un service de Windows : pas de programme étranger, et une règle étroite contournée. `show all` liste les relais.
- Une connexion relayée est journalisée avec l'adresse **`127.0.0.1`** : une session réseau d'un utilisateur venue du serveur lui-même est suspecte.
- L'événement **2004** du journal du pare-feu dit quelle règle a été ajoutée, quand, et sous quel compte.
- On retire le relais **et** la règle, puis on compare de nouveau à l'état de référence.
- On ne prête jamais `Administrator` : un prestataire reçoit un compte à son nom, pour la durée de son intervention.
- Un tableau « depuis où, vers quel port » est la meilleure documentation d'un pare-feu.
:::
