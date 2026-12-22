## TP final : l'audit de la Caisse locale

Vous voici au bout du parcours. Pour conclure, un exercice qui réunit tout : le directeur vous demande de **rendre un rapport d'audit** sur le pare-feu de la Caisse locale de Brumevent, tel que vous l'avez construit tout au long de ce livre.

### Les consignes

Appliquez la grille du chapitre précédent au laboratoire (point de contrôle `10-durcissement.json` ou celui que vous avez construit). Pour **chaque** contrôle, notez :

- la **commande** passée et ce qu'elle a montré ;
- votre **réponse** : conforme, non conforme ou non vérifiable ;
- le **risque** si c'est non conforme, et votre **recommandation**.

Concentrez-vous sur les contrôles 5 à 9, qui sont ceux où ce laboratoire cache le plus de constats. Rédigez ensuite une **synthèse** de cinq lignes pour le directeur : l'état général, les trois points les plus graves, les trois recommandations prioritaires.

Faites-le **avant** de lire la correction : c'est la meilleure façon de mesurer ce que vous avez appris.

### Éléments de correction

Voici les constats que l'on peut raisonnablement attendre, à partir de ce que le livre vous a fait observer.

**Contrôle 5 — Politiques trop larges.** La politique 1 (`LAN-vers-Internet`) autorise tous les services vers Internet pour tous les postes du LAN : `service "ALL"`. C'est le cas le plus fréquent et il est **non conforme** à une politique de moindre privilège : un poste infecté peut communiquer sur n'importe quel port. *Recommandation* : restreindre aux services nécessaires (`HTTP`, `HTTPS`, `DNS`) et ouvrir par exception.

**Contrôle 6 — Protections attachées.** Seule la politique 1 porte un profil web et un filtre de fichiers. Les politiques 4 (LAN → DMZ) et 5 (DMZ → Internet) n'inspectent rien. En particulier, le serveur web de la DMZ, **exposé à Internet**, sort sans aucune inspection : s'il est compromis, rien ne détecte l'exfiltration. *Recommandation* : attacher au minimum un profil de filtrage web à la politique de sortie de la DMZ.

**Contrôle 7 — Heure.** L'horloge n'est pas synchronisée. Dans le laboratoire, c'est un fait du simulateur ; sur un vrai boîtier, c'est **non conforme** : *recommandation*, pointer vers au moins deux serveurs de temps internes ou de confiance.

**Contrôle 8 — Journalisation.** Les journaux de trafic sont activés sur les politiques et envoyés à un collecteur : **conforme**, avec une réserve : le collecteur du laboratoire est le poste de l'administrateur, qui n'est pas un serveur dédié. Un attaquant qui compromet ce poste contrôle aussi les journaux. *Recommandation* : un serveur de journaux dédié, avec des droits séparés.

**Contrôle 9 — VPN.** Les algorithmes sont solides partout (`aes256-sha256`, groupe 14). Mais l'accès de Marie utilise IKEv1 en **mode agressif** avec une clé partagée par tout le groupe : **à corriger**. Celui de Paul (IKEv2, certificat, EAP) montre la voie. *Recommandation* : migrer Marie sur le second tunnel, puis supprimer le premier. Deuxième constat, plus grave : la clé privée de l'autorité de certification (`/root/pki/brumevent-ca.key`) est restée sur le poste d'administration, connecté au réseau. *Recommandation* : la déplacer hors ligne.

**Un ajout oublié.** Au chapitre 16, nous avons ajouté `SSH` à la politique 4 pour publier un certificat. Elle l'autorise à **tout** le LAN, et elle est restée en place. C'est ainsi que naissent les pare-feu poreux : une ouverture « temporaire » que personne ne referme. *Recommandation* : retirer `SSH` de la politique 4, ou le réserver à `PC-ADMIN` dans une politique à part.

**Contrôles 1 et 2 — Signatures et comptes.** Les bases de signatures sont à leur version d'origine : **non conforme**. Le compte `admin` d'usine n'a ni profil restreint ni hôte de confiance : **non conforme**. L'auditeur lui-même est correctement configuré (lecture seule, hôte restreint).

### Rédiger la synthèse

Un exemple de synthèse :

> *Le pare-feu de la Caisse de Brumevent est correctement segmenté (LAN, DMZ, Internet, un tunnel vers Valmont et deux accès distants) et son administration est limitée au réseau interne, avec une politique de mots de passe appliquée et testée. Trois écarts sont jugés prioritaires : (1) la politique de sortie du LAN autorise tous les services ; (2) les bases de signatures ne sont pas à jour, ce qui prive les profils de sécurité de leur efficacité ; (3) le serveur web exposé de la DMZ sort sur Internet sans inspection de contenu. Les recommandations sont de restreindre les services, d'automatiser les mises à jour de signatures et d'attacher un profil d'inspection à la politique de la DMZ.*

### Et maintenant ?

Vous savez construire un réseau protégé avec un FortiGate, relier des sites, assurer sa continuité, le dépanner avec méthode, le durcir et en juger la configuration. Les prochaines étapes naturelles :

- **FortiAnalyzer** et **FortiManager** pour centraliser journaux et configurations ;
- le **SD-WAN avancé** (règles de service, répartition de charge) ;
- les **certificats** et l'**inspection SSL** en profondeur ;
- les **VDOM** pour découper un pare-feu en plusieurs pare-feu virtuels ;
- les certifications Fortinet (NSE 4) et les référentiels d'audit de votre secteur (norme ISO 27001, exigences de la profession bancaire).

Le simulateur vous attend : cassez des choses, réparez-les, recommencez. C'est ainsi qu'on devient un héros.

::: summary
- Un audit se prépare avec une **grille**, se mène avec des **preuves** et se conclut par une **synthèse** claire et priorisée.
- Les écarts les plus fréquents : politiques trop larges, protections non attachées, signatures périmées, horloge non synchronisée, comptes d'usine non durcis.
- On reste **auditeur** de ses propres réalisations : la meilleure configuration est celle qu'on sait défendre devant quelqu'un d'autre.
:::
