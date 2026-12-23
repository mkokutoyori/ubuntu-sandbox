## TP final : le dossier d'audit de la Caisse locale

Vous voici au bout du parcours. Le directeur de la Caisse locale vous convoque une dernière fois : « L'inspection générale passe dans trois semaines. Je veux savoir **avant elle** ce qu'elle va trouver. Faites-moi l'audit de notre pare-feu, le vrai, comme si vous veniez du dehors. »

Au chapitre précédent, vous avez parcouru la grille en lisant des écrans. C'est ainsi que l'on découvre un équipement. Mais un écran lu n'est pas une **preuve** : il disparaît quand on ferme la fenêtre, et personne ne peut vérifier ce que vous dites y avoir vu. Un dossier d'audit, lui, doit pouvoir être relu dans deux ans par quelqu'un qui ne vous connaît pas.

Il contient quatre pièces, que nous allons produire l'une après l'autre :

1. les **preuves**, collectées, datées et scellées ;
2. les **constats**, chacun rattaché à une preuve ;
3. le **plan d'action**, avec des responsables et des échéances ;
4. la **synthèse**, une page, pour celui qui décide.

### Les consignes

Ouvrez le point de contrôle `11-audit.json`. Avant de lire la suite, essayez :

- collectez les preuves des dix contrôles de la grille **sans jamais ouvrir de session d'administration**, avec le compte `auditeur` ;
- rédigez au moins **cinq constats** complets (observation, preuve, critère, risque, recommandation) ;
- classez-les par gravité, et écrivez une synthèse de **dix lignes au plus**.

Comptez deux bonnes heures. La correction qui suit n'est pas la seule possible : comparez-y votre travail, constat par constat.

### Pièce n° 1 : collecter les preuves

Première règle de l'auditeur : **ne rien pouvoir modifier**. Si le pare-feu tombe en panne pendant l'audit, il faut que personne ne puisse vous soupçonner. Vérifions que le compte `auditeur` tient cette promesse. `sshpass -e` prend le mot de passe dans une variable d'environnement, ce qui évite de l'écrire dans chaque commande et dans notre script :

```console
root@pc-admin:~# export SSHPASS='AuditeurBrumevent#2026'
root@pc-admin:~# sshpass -e ssh -p 2222 -o StrictHostKeyChecking=accept-new auditeur@192.168.10.1 "get system status" | grep ^Version
ACCES RESERVE AUX PERSONNES AUTORISEES. TOUTE ACTION EST JOURNALISEE.
Version: FortiGate-VM64-KVM v7.6.2,build3462,250127 (GA.F)
root@pc-admin:~# sshpass -e ssh -p 2222 -o StrictHostKeyChecking=accept-new auditeur@192.168.10.1 "config system global"
ACCES RESERVE AUX PERSONNES AUTORISEES. TOUTE ACTION EST JOURNALISEE.
Command fail. Return code -61
NOTE: you do not have permission to change `system global`; this access profile grants read access only to that group of settings.
```

La première commande lit, la seconde tente de modifier : elle est refusée. Vous pourrez l'écrire dans votre rapport, preuve à l'appui.

Deuxième règle : **ne pas recopier à la main**. Un script passe les commandes et range chaque réponse dans un fichier, précédée de la date et de la commande exacte :

```console
root@pc-admin:~# mkdir -p /root/audit/preuves
root@pc-admin:~# cd /root/audit/preuves
root@pc-admin:~/audit/preuves# cat > ../collecte.sh <<'FIN'
while read -r numero commande; do
  fichier="$numero-$(echo "$commande" | tr ' ' '-').txt"
  echo "# $(date '+%F %T') - $commande" > "$fichier"
  sshpass -e ssh -p 2222 -o StrictHostKeyChecking=accept-new auditeur@192.168.10.1 "$commande" < /dev/null >> "$fichier"
done <<'LISTE'
01 get system status
02 show system admin
03 show system interface
04 show system password-policy
05 show firewall policy
07 diagnose sys ntp status
08 show log syslogd setting
09 show vpn ipsec phase1-interface
LISTE
FIN
root@pc-admin:~/audit/preuves# bash ../collecte.sh
ACCES RESERVE AUX PERSONNES AUTORISEES. TOUTE ACTION EST JOURNALISEE.
ACCES RESERVE AUX PERSONNES AUTORISEES. TOUTE ACTION EST JOURNALISEE.
ACCES RESERVE AUX PERSONNES AUTORISEES. TOUTE ACTION EST JOURNALISEE.
ACCES RESERVE AUX PERSONNES AUTORISEES. TOUTE ACTION EST JOURNALISEE.
ACCES RESERVE AUX PERSONNES AUTORISEES. TOUTE ACTION EST JOURNALISEE.
ACCES RESERVE AUX PERSONNES AUTORISEES. TOUTE ACTION EST JOURNALISEE.
ACCES RESERVE AUX PERSONNES AUTORISEES. TOUTE ACTION EST JOURNALISEE.
ACCES RESERVE AUX PERSONNES AUTORISEES. TOUTE ACTION EST JOURNALISEE.
root@pc-admin:~/audit/preuves# ls
01-get-system-status.txt	    05-show-firewall-policy.txt
02-show-system-admin.txt	    07-diagnose-sys-ntp-status.txt
03-show-system-interface.txt	    08-show-log-syslogd-setting.txt
04-show-system-password-policy.txt  09-show-vpn-ipsec-phase1-interface.txt
```

Huit commandes, huit fichiers, numérotés comme les contrôles de la grille. La bannière légale s'affiche huit fois à l'écran, car chaque commande ouvre une session SSH ; mais elle n'est pas dans les fichiers, parce que `ssh` l'écrit sur la sortie d'erreur.

::: question
Pourquoi un script, pour huit commandes ?
:::

Parce que l'année prochaine, votre successeur relancera **le même**, et comparera deux dossiers identiques dans leur forme. Un audit qui se rejoue à l'identique vaut bien plus qu'un audit brillant qu'on ne sait pas refaire. Regardons une pièce :

```console
root@pc-admin:~/audit/preuves# cd /root/audit/preuves
root@pc-admin:~/audit/preuves# head -n 4 05-show-firewall-policy.txt
# 2026-12-23 00:55:43 - show firewall policy
config firewall policy
    edit 2
        set name "Compta-bloquee"
root@pc-admin:~/audit/preuves# grep -c "set name" 05-show-firewall-policy.txt
9
```

La date, la commande, le contenu brut. Neuf politiques.

### Sceller les preuves

Troisième règle : pouvoir démontrer que rien n'a été retouché **après** la collecte. On calcule pour chaque fichier son **empreinte** SHA-256, une suite de 64 caractères qui change du tout au tout si l'on modifie un seul octet :

```console
root@pc-admin:~/audit/preuves# cd /root/audit
root@pc-admin:~/audit# sha256sum preuves/*.txt > empreintes.sha256
root@pc-admin:~/audit# head -n 2 empreintes.sha256
3722a99171b8b671676cc12663057e402759f38152035f51d6d38accd5fb75f7  preuves/01-get-system-status.txt
fd4d6bec3ee68daf38c205d06258851de65a6f9314e8e1be01e01d4922949a25  preuves/02-show-system-admin.txt
root@pc-admin:~/audit# sha256sum -c empreintes.sha256
preuves/01-get-system-status.txt: OK
preuves/02-show-system-admin.txt: OK
preuves/03-show-system-interface.txt: OK
preuves/04-show-system-password-policy.txt: OK
preuves/05-show-firewall-policy.txt: OK
preuves/07-diagnose-sys-ntp-status.txt: OK
preuves/08-show-log-syslogd-setting.txt: OK
preuves/09-show-vpn-ipsec-phase1-interface.txt: OK
```

Est-ce bien vrai ? Jouons les fraudeurs. Quelqu'un voudrait faire disparaître un constat gênant, et remplace `ALL` par `HTTPS` dans la preuve :

```console
root@pc-admin:~/audit# cd /root/audit
root@pc-admin:~/audit# cp preuves/05-show-firewall-policy.txt /tmp/original.txt
root@pc-admin:~/audit# sed -i 's/"ALL"/"HTTPS"/' preuves/05-show-firewall-policy.txt
root@pc-admin:~/audit# sha256sum -c empreintes.sha256 | grep -v ": OK"
sha256sum: WARNING: 1 computed checksum did NOT match
preuves/05-show-firewall-policy.txt: FAILED
root@pc-admin:~/audit# cp /tmp/original.txt preuves/05-show-firewall-policy.txt
root@pc-admin:~/audit# sha256sum -c --quiet empreintes.sha256 && echo "dossier intact"
dossier intact
```

La fraude est vue immédiatement, et le fichier est désigné. Nous remettons l'original, et le dossier est de nouveau intact.

::: warning
Celui qui peut modifier une preuve peut aussi recalculer son empreinte ! Le fichier `empreintes.sha256` n'a de valeur que s'il est conservé **ailleurs** : envoyé par courriel au responsable de l'audit le jour même, ou imprimé et signé.
:::

::: warning
Un dossier de preuves contient les adresses, les politiques et les comptes du pare-feu : c'est exactement ce qu'un attaquant rêve de lire. On le **chiffre**, on en limite l'accès, et on fixe la date de sa destruction. Oubliez aussi la variable `SSHPASS` dès que la collecte est finie : `unset SSHPASS`.
:::

### Pièce n° 2 : les constats

Les preuves collectées se laissent interroger. Quelles politiques acceptent ou refusent **tous** les services ?

```console
root@pc-admin:~/audit# cd /root/audit/preuves
root@pc-admin:~/audit/preuves# awk '/^    edit/ {p=$2} /set service "ALL"/ {print "politique " p ": tous les services"}' 05-show-firewall-policy.txt
politique 2: tous les services
politique 1: tous les services
politique 20: tous les services
politique 21: tous les services
politique 30: tous les services
politique 31: tous les services
```

Six politiques. La politique 2 est un refus : y mettre `ALL` est précisément ce qu'il faut. Restent cinq autorisations à examiner. Un bon outil trouve les lignes ; c'est **vous** qui jugez.

Chaque constat tient dans une fiche. Voici l'échelle de cotation que nous emploierons :

| Cotation | Signification | Délai de correction |
|----------|---------------|---------------------|
| **Critique** | exploitable aujourd'hui, avec un effet grave | quelques jours |
| **Élevé** | affaiblit nettement la protection | un mois |
| **Moyen** | écart réel, atténué par une autre mesure | trois mois |
| **Faible** | amélioration souhaitable | à planifier |

#### Constat n° 1 : le compte d'usine administre le pare-feu

| | |
|----|----------------|
| **Observation** | Le compte `admin`, livré avec le boîtier, porte le profil `super_admin`. Aucun mot de passe n'est défini et aucun hôte de confiance ne le limite. |
| **Preuve** | `02-show-system-admin.txt` |
| **Critère** | Tout compte d'administration est nominatif, protégé par un mot de passe conforme et limité à des postes désignés. |
| **Risque** | N'importe quel poste du réseau interne peut prendre le contrôle complet du pare-feu, et le journal n'attribuera les changements à personne. |
| **Recommandation** | Créer un compte nominatif par administrateur, avec `trusthost`. Donner à `admin` un mot de passe long, gardé sous enveloppe, et réservé à l'urgence. |
| **Cotation** | **Critique** |

#### Constat n° 2 : la clé de l'autorité de certification est en ligne

| | |
|----|----------------|
| **Observation** | La clé privée de l'autorité de la Caisse, `/root/pki/brumevent-ca.key`, est stockée sur `PC-ADMIN`, relié au réseau en permanence. |
| **Preuve** | Constatation sur le poste, en présence de l'administrateur (chapitre 16). |
| **Critère** | La clé d'une autorité racine est conservée hors ligne, et son usage est tracé. |
| **Risque** | Celui qui vole ce fichier fabrique des certificats que tous nos postes accepteront : il peut se faire passer pour le pare-feu auprès des télétravailleurs. |
| **Recommandation** | Déplacer la clé sur un support chiffré, rangé au coffre ; effacer la copie du poste ; envisager une autorité intermédiaire. |
| **Cotation** | **Élevé** |

#### Constat n° 3 : des politiques autorisent tous les services

| | |
|----|----------------|
| **Observation** | Cinq politiques acceptent `service "ALL"` : 1 (LAN vers Internet), 20 et 21 (tunnel de Valmont), 30 et 31 (accès distants). |
| **Preuve** | `05-show-firewall-policy.txt` |
| **Critère** | Principe de moindre privilège : seuls les services nécessaires et justifiés sont ouverts. |
| **Risque** | Un poste infecté communique vers l'extérieur sur le port de son choix. Par les politiques 30 et 31, un portable compromis chez un employé atteint **tous** les services de tous les postes du LAN. |
| **Recommandation** | Relever pendant trente jours les services réellement utilisés (les journaux le permettent, `logtraffic all` est actif), puis restreindre, en commençant par 30 et 31. |
| **Cotation** | **Élevé** |

#### Constat n° 4 : le serveur publié n'est pas inspecté, et parle en clair

| | |
|----|----------------|
| **Observation** | La politique 3 publie le serveur web sur Internet, en `HTTP` seulement, sans aucun profil de sécurité. La politique 5, par laquelle ce serveur sort, n'en a pas non plus. |
| **Preuve** | `05-show-firewall-policy.txt` (seule la politique 1 porte `utm-status enable`) |
| **Critère** | Un service exposé est chiffré et protégé par une prévention d'intrusion. |
| **Risque** | Les données saisies par les clients qui prennent rendez-vous circulent en clair. Une attaque contre le serveur ne serait ni vue, ni bloquée, et l'exfiltration qui suivrait non plus. |
| **Recommandation** | Publier le site en HTTPS (certificat, VIP sur le port 443, redirection du port 80) et attacher un capteur IPS à la politique 3, un filtrage à la politique 5. |
| **Cotation** | **Élevé** |

#### Constat n° 5 : les bases de signatures n'ont jamais été mises à jour

| | |
|----|----------------|
| **Observation** | `Virus-DB`, `IPS-DB` et `APP-DB` sont en version `1.00000`, datée du 1er janvier 2020. |
| **Preuve** | `01-get-system-status.txt` |
| **Critère** | Les signatures datent de moins de vingt-quatre heures. |
| **Risque** | Les profils qui s'appuient sur elles ne détectent aucune menace récente, tout en donnant l'impression de protéger. |
| **Recommandation** | Vérifier l'abonnement et l'accès à FortiGuard ; planifier la mise à jour ; créer une alerte quand une base a plus de deux jours. |
| **Cotation** | **Élevé** |

#### Constat n° 6 : un accès distant utilise un mode d'authentification faible

| | |
|----|----------------|
| **Observation** | Le tunnel `VPN-Teletravail` fonctionne en IKEv1, mode agressif, avec une clé partagée par tout le groupe. |
| **Preuve** | `09-show-vpn-ipsec-phase1-interface.txt` |
| **Critère** | Accès distants en IKEv2, serveur authentifié par certificat. |
| **Risque** | Le mode agressif livre une empreinte de la clé partagée à qui la demande : elle peut être attaquée hors ligne. Le départ d'un seul employé oblige à changer la clé de tous. |
| **Recommandation** | Déplacer les utilisateurs vers `VPN-Nomades`, déjà en place et conforme, puis supprimer `VPN-Teletravail`. |
| **Cotation** | **Moyen** (le mot de passe individuel, XAuth, reste exigé) |

#### Constat n° 7 : une ouverture temporaire est restée en place

| | |
|----|----------------|
| **Observation** | La politique 4 autorise `SSH` de tout le LAN vers le serveur web. |
| **Preuve** | `05-show-firewall-policy.txt` |
| **Critère** | Toute ouverture temporaire porte une date de fin et une référence de demande. |
| **Risque** | Chaque poste de l'agence peut tenter des mots de passe contre le serveur. |
| **Recommandation** | Retirer `SSH` de la politique 4 ; si le besoin existe, une politique séparée, réservée à `PC-ADMIN`. |
| **Cotation** | **Moyen** |

Vous vous souvenez d'où vient cette ouverture ? C'est **nous**, au chapitre 16, pour publier un certificat. Personne ne nous a demandé de la refermer. Les pare-feu ne deviennent pas poreux par malveillance ; ils le deviennent un vendredi à dix-huit heures.

#### Constat n° 8 : l'heure n'est pas synchronisée

| | |
|----|----------------|
| **Observation** | `synchronized: no` : la synchronisation est activée, mais le seul serveur de temps déclaré est injoignable. |
| **Preuve** | `07-diagnose-sys-ntp-status.txt` |
| **Critère** | Deux sources de temps au moins, avec une alerte en cas de perte. |
| **Risque** | Les journaux du pare-feu ne peuvent pas être rapprochés avec certitude de ceux des serveurs. |
| **Recommandation** | Déclarer deux serveurs joignables et contrôler l'état après le changement. |
| **Cotation** | **Moyen** |

#### Constat n° 9 : les journaux aboutissent sur un poste de travail

| | |
|----|----------------|
| **Observation** | Les journaux sont envoyés à `192.168.10.10`, le poste de l'administrateur. Le serveur de sauvegarde est le même poste. |
| **Preuve** | `08-show-log-syslogd-setting.txt` |
| **Critère** | Les traces sont conservées par un tiers à l'activité tracée. |
| **Risque** | L'administrateur, ou l'attaquant qui prend son poste, peut effacer les traces de ses propres actions. |
| **Recommandation** | Un collecteur dédié, auquel l'administrateur du pare-feu n'a pas accès en écriture. |
| **Cotation** | **Moyen** |

::: question
Et ce qui va bien, on n'en parle pas ?
:::

Si, toujours. Un rapport qui n'aligne que des reproches est injuste, et il est mal reçu. Notez donc les **points conformes**, avec la même exigence de preuve : aucune administration n'est ouverte sur `wan1` (`03`), la politique de mots de passe est active et complète (`04`), toutes les politiques journalisent (`05`), tous les tunnels emploient AES-256, SHA-256 et le groupe 14 (`09`).

Et dites ce que vous n'avez **pas** pu vérifier. Le pare-feu est seul (`Current HA mode: standalone`) : est-ce un risque accepté par la direction ? Une sauvegarde existe, mais a-t-elle déjà été restaurée ? Ces questions vont dans une liste à part, avec le nom de celui qui doit y répondre.

::: remember
Un constat décrit un **fait**, jamais une personne. On n'écrit pas « l'administrateur a négligé les signatures », mais « les bases sont en version d'origine ». Avant de publier le rapport, on relit chaque constat **avec** l'audité : il corrigera vos erreurs, et il y en a toujours.
:::

### Pièce n° 3 : le plan d'action

Un constat sans responsable ni échéance est un vœu. Le plan d'action se négocie avec ceux qui devront l'exécuter :

| N° | Action | Responsable | Échéance | Preuve de clôture attendue |
|----|--------|-------------|----------|----------------------------|
| 1 | Comptes nominatifs, `admin` sous enveloppe | Administrateur réseau | J + 5 | `show system admin`, procès-verbal de mise sous enveloppe |
| 7 | Retirer `SSH` de la politique 4 | Administrateur réseau | J + 5 | `show firewall policy 4` |
| 2 | Clé de l'autorité hors ligne | Responsable sécurité | J + 15 | procès-verbal de dépôt au coffre |
| 5 | Mises à jour de signatures et alerte | Administrateur réseau | J + 30 | `get system status`, test de l'alerte |
| 4 | Site en HTTPS, capteur IPS | Responsable du site web | J + 30 | test externe, `show firewall policy 3` |
| 3 | Restreindre les services | Administrateur réseau, avec les métiers | J + 60 | liste des services justifiés, `show firewall policy` |
| 6 | Migrer le télétravail vers IKEv2 | Administrateur réseau | J + 60 | suppression de `VPN-Teletravail` |
| 8 | Deux serveurs de temps | Administrateur réseau | J + 60 | `diagnose sys ntp status` |
| 9 | Collecteur de journaux dédié | Responsable sécurité | J + 90 | `show log syslogd setting`, droits du collecteur |

Remarquez l'ordre : le constat n° 7 n'est que « moyen », mais il se corrige en une minute. On le traite tout de suite. La dernière colonne est la plus importante : dites **dès maintenant** ce que vous demanderez pour fermer le point. Une action est close quand on a **revu la preuve**, pas quand quelqu'un répond « c'est fait ».

### Pièce n° 4 : la synthèse

Le directeur lira cette page, et peut-être seulement celle-là. Pas de commande, pas de sigle, pas plus de trois messages :

> *Le pare-feu de la Caisse locale est bien construit : le réseau est cloisonné, l'accès depuis Internet est limité à un seul service, et tous les échanges sont tracés. Nous avons relevé neuf écarts, dont un critique et quatre élevés.*
>
> *Le plus urgent : le compte principal du pare-feu n'a pas de mot de passe. N'importe qui dans l'agence peut en prendre le contrôle. La correction prend une heure ; nous demandons qu'elle soit faite cette semaine.*
>
> *Ensuite, le site de prise de rendez-vous échange les données de nos clients sans les chiffrer, et les protections contre les virus et les attaques ne sont plus à jour. Ces points peuvent être corrigés en un mois, pour un coût limité à l'abonnement du constructeur.*
>
> *Enfin, plusieurs autorisations sont plus larges que nécessaire. Les réduire demandera l'aide des services, sur deux mois. Nous proposons un contrôle de clôture dans quatre-vingt-dix jours.*

Relisez-la en vous mettant à la place du lecteur : sait-il ce qui est grave, ce qu'on attend de lui, et pour quand ? Si oui, votre audit servira à quelque chose.

::: audit
Un cadre reconnu donne du poids à vos critères. Rattachez chaque constat à la politique de sécurité de l'établissement d'abord, puis à une norme (l'annexe A de l'ISO 27001 couvre la sécurité des réseaux, la journalisation et la gestion des accès) et aux textes de votre autorité de contrôle. Citez toujours l'article exact, et seulement si vous l'avez lu.
:::

Votre dossier est complet ; le laboratoire est dans l'état du point de contrôle `26-dossier-audit.json`, preuves comprises, dans `/root/audit` sur `PC-ADMIN`.

### Et maintenant ?

Vous savez construire un réseau protégé, relier des sites, assurer sa continuité, connaître les personnes, inspecter le trafic chiffré, parler BGP avec un opérateur, découper un pare-feu en plusieurs, le superviser, le dépanner et en juger la configuration. Peu de gens savent faire tout cela. Pour aller plus loin :

- refaites **ce même audit** sur le pare-feu de Clairval (`16-clairval-tp.json`) et sur celui du siège (`25-siege-tp.json`), sans correction cette fois ;
- découvrez **FortiAnalyzer** et **FortiManager**, qui centralisent journaux et configurations quand les pare-feu se comptent par dizaines ;
- préparez une certification Fortinet, dont vous maîtrisez déjà une bonne partie du programme ;
- lisez les référentiels de votre secteur : ils vous paraîtront soudain très concrets.

Le chapitre suivant contient les corrigés des exercices. Et le simulateur vous attend : cassez des choses, réparez-les, recommencez. C'est ainsi qu'on devient un héros.

::: summary
- Un dossier d'audit réunit des **preuves**, des **constats**, un **plan d'action** et une **synthèse**.
- Les preuves se collectent avec un compte en **lecture seule**, par un **script** rejouable, et se scellent avec des **empreintes** conservées ailleurs.
- Un constat : observation, preuve, critère, risque, recommandation, cotation. Des faits, jamais des personnes.
- Une action a un **responsable**, une **échéance** et une **preuve de clôture** définie d'avance.
- La synthèse s'adresse à celui qui décide : trois messages, dans sa langue.
:::
