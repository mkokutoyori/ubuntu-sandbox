## L'audit

« Maintenant, prouvez-le. »

Adèle ne met pas votre parole en doute. L'assureur, si. Il envoie quelqu'un vendredi, avec un questionnaire et un stylo rouge. Devançons-le.

### Auditer, c'est comparer

Un audit ne cherche pas à savoir si le réseau « va bien ». Il compare **ce qui est** à **ce qui devrait être**, et il garde la trace. Pour chaque point, quatre colonnes :

| Ce que l'on attend | Comment on le vérifie | Ce que l'on constate | Que fait-on ? |
|---|---|---|---|

La deuxième colonne est la plus importante. Une affirmation sans commande pour la vérifier est une opinion.

### Du dehors : quelles portes ?

{{step:ch36-portes}}

SSH, et rien d'autre. `23/tcp closed` : Telnet est bien mort, sur les trois.

### Du dedans : quels comptes ?

{{step:ch36-comptes}}

Les fantômes `alice`, `bob`, `carl` et `dave` ne sont pas revenus. Mais regardez les chiffres après `secret` :

- `9` : scrypt, conçu pour être lent à deviner ;
- `5` : MD5, qu'une bonne carte graphique essaie des milliards de fois par seconde.

Le compte de Firmin est resté en arrière. **Un écart.** Petit, mais c'est ainsi que commence un rapport honnête. On corrige :

{{step:ch36-scrypt}}

{{step:ch36-scrypt-vu}}

::: info
Les commutateurs du musée, eux, ne connaissent pas scrypt : leur système est trop ancien. L'écart reste donc ouvert, avec un responsable et une date. *Accepté*, *documenté*, *daté* : c'est ce qui distingue un risque d'un oubli.
:::

### Qui peut entrer, et comment ?

{{step:ch36-vty}}

{{step:ch36-snmp}}

SSH seulement, depuis le VLAN d'administration, avec déconnexion au bout de dix minutes. La supervision est authentifiée **et** chiffrée.

### Les prises de la galerie

{{step:ch36-accueil-l2}}

### L'essai qui doit échouer

Un audit contient toujours une épreuve négative. Reprenons la chaise pliante :

{{step:ch36-ssh-intrus}}

### Les traces

{{step:ch36-journaux}}

Les journaux partent ailleurs. Si quelqu'un efface ceux du routeur, il reste ceux du serveur.

{{step:ch36-sauver}}

### La grille

Voici la grille complète, à recopier et à dérouler deux fois par an :

| Ce que l'on attend | La commande | Chapitre |
|---|---|---|
| des secrets, et pas des mots de passe lisibles | `show running-config`, les lignes `secret` et `password` | 4, 36 |
| aucun compte inconnu | `show running-config`, les lignes `username` | 19 |
| SSH version 2, pas de Telnet | `show ip ssh`, `nmap -p 22,23` | 18 |
| un accès réservé à l'administration | `show running-config`, le bloc `line vty` | 18 |
| l'heure, authentifiée | `show ntp status` | 21 |
| des journaux envoyés ailleurs | `show logging` | 22 |
| SNMPv3 chiffré, et rien d'autre | `show snmp user` | 23 |
| une copie de la configuration, essayée | `show archive` | 24 |
| les prises vides éteintes | `show interfaces status` | 30 |
| les prises de postes protégées | `show port-security`, `show ip dhcp snooping` | 28, 29 |
| des filtres dont les compteurs montent | `show access-lists` | 31 |
| des voisins authentifiés | `show ip ospf interface` | 34 |

### Exercice

L'auditeur demande : « Comment savez-vous que votre sauvegarde fonctionne ? » Que répondez-vous ?

::: info
**Correction.** Surtout pas « elle se lance tous les soirs ». Une sauvegarde fonctionne quand on l'a **restaurée**. Montrez la date du dernier essai, et ce que vous avez comparé ensuite (chapitre 24). Si vous n'avez pas de date, vous avez un écart de plus, et c'est très bien : vous venez de le trouver avant lui.
:::

### En résumé

- Auditer, c'est comparer l'attendu au constaté, commande à l'appui.
- On vérifie du dehors, du dedans, et l'on essaie ce qui doit échouer.
- Un écart que l'on ne peut pas corriger s'accepte par écrit, avec un nom et une date.
- Trouver ses propres écarts n'est pas une honte ; les laisser trouver par un autre, un peu plus.
