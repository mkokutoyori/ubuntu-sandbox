## Annexe C : le glossaire

**ACL** (*access control list*) : liste de permissions. Sur un dossier, elle dit qui peut lire ou écrire ; sur un routeur, quels paquets passent. Chaque ligne est une **ACE** (*access control entry*).

**Active Directory** : l'annuaire de Microsoft. Une base de comptes, de groupes et de machines, communs à l'entreprise.

**auto-signé** : se dit d'un certificat que son propriétaire a tamponné lui-même.

**base64** : une façon d'écrire des octets avec des lettres. Ce n'est pas un chiffrement.

**BitLocker** : le chiffrement de disque de Windows. Il protège un disque éteint ou emporté.

**certificat** : la carte d'identité d'un serveur. Un nom, une clé publique, une date de fin et une signature.

**CID** : confidentialité, intégrité, disponibilité. Les trois piliers de la sécurité.

**clé publique, clé privée** : deux clés qui vont ensemble. On distribue la première, on ne montre jamais la seconde.

**cliché instantané** (*shadow copy*) : une photo du disque à un instant donné. Pratique, mais ce n'est pas une sauvegarde.

**cmdlet** : une commande de PowerShell. Son nom s'écrit toujours Verbe-Nom.

**compte de service** : le compte sous lequel tourne un service. `LocalSystem` peut tout, `LocalService` presque rien.

**contrôleur de domaine** : le serveur qui héberge l'annuaire et vérifie les identités.

**défense en profondeur** : plusieurs protections indépendantes, pour que la chute de l'une ne suffise pas.

**DNS** (*Domain Name System*) : l'annuaire des noms du réseau. On lui donne un nom de machine, il rend une adresse.

**domaine** : l'ensemble des machines et des comptes décrits par un même annuaire.

**empreinte** (*hash*) : le résumé d'une donnée. On ne remonte pas de l'empreinte à la donnée, mais un rien la change toute.

**état de référence** : la photographie d'une machine saine, à laquelle on compare la machine d'aujourd'hui.

**état du système** (*system state*) : le registre, les comptes, les services. Tout ce qu'on ne saurait pas refaire de mémoire.

**événement** : une ligne du journal de Windows, reconnaissable à son numéro.

**force brute** : essayer tous les mots de passe jusqu'au bon.

**forêt** : un ensemble de domaines qui se font confiance.

**GPO** (*Group Policy Object*), ou stratégie de groupe : des réglages rangés dans l'annuaire et appliqués à un tiroir.

**hameçonnage** (*phishing*) : un faux message qui pousse sa victime à donner elle-même son mot de passe.

**héritage** : un dossier reçoit les droits de celui qui le contient, sauf si on l'en empêche.

**IIS** (*Internet Information Services*) : le serveur web de Windows.

**jeton d'accès** : le badge que Windows fabrique à l'ouverture de session. Il porte le SID, les groupes et les privilèges.

**Kerberos** : le système de tickets d'un domaine. Le mot de passe ne sert qu'au premier guichet.

**LAPS** (*Local Administrator Password Solution*) : un mot de passe d'administrateur par poste, rangé dans l'annuaire.

**LDAP** (*Lightweight Directory Access Protocol*) : la langue dans laquelle on pose une question à l'annuaire.

**liaison** (*binding*) : l'entrée d'un site web. Un protocole, une adresse, un port.

**LLMNR**, **mDNS** : deux manières de demander un nom à la cantonade. N'importe qui peut répondre.

**moindre privilège** : chacun reçoit exactement ce dont il a besoin, rien de plus.

**mouvement latéral** : passer d'une machine à sa voisine, en général avec le même mot de passe.

**NetBIOS** : l'ancêtre des noms de machines sous Windows. On le coupe.

**NLA** (*Network Level Authentication*) : montrer patte blanche avant que le Bureau à distance ouvre une session.

**NTFS** : le système de fichiers de Windows, qui porte les droits.

**NTLM** : l'ancienne façon de prouver un mot de passe par le réseau, sans l'envoyer. Kerberos le remplace.

**OU** (*organizational unit*), ou unité d'organisation : un tiroir de l'annuaire.

**password spraying** : un seul mot de passe, essayé sur tous les comptes. Aucun compte ne se verrouille.

**pipeline** : la barre `|`, qui passe le résultat d'une commande à la suivante.

**port** : le numéro de porte d'un service sur une machine.

**privilège** : le droit de faire une action sur le système, comme éteindre. À ne pas confondre avec un droit sur un fichier.

**processus** : un programme en train de tourner.

**promotion** : l'opération qui fait d'un serveur un contrôleur de domaine.

**protecteur** : ce qui ouvre la clé d'un disque BitLocker. Un mot de passe, la puce TPM ou les 48 chiffres de secours.

**rançongiciel** (*ransomware*) : un programme qui chiffre vos fichiers et réclame de l'argent.

**RDP** (*Remote Desktop Protocol*) : le protocole du Bureau à distance, port 3389.

**registre** : l'armoire où Windows range ses réglages. Des ruches, des clés, des valeurs.

**RPC** (*Remote Procedure Call*) : un programme demande à un autre de faire un travail pour lui. Le port 135 est le standard ; il donne le numéro du poste, au-dessus de 49152.

**RPO**, **RTO** : combien de travail on accepte de perdre, combien de temps on accepte d'attendre.

**SACL** : la partie d'une ACL qui ne donne aucun droit, mais dit ce qu'il faut noter au journal.

**SAM** (*Security Account Manager*) : la base des comptes locaux d'une machine.

**schéma** : la définition de ce que l'annuaire sait ranger. On ne le modifie pas un vendredi soir.

**service** : un programme qui tourne sans que personne soit connecté.

**SID** (*security identifier*) : le vrai nom d'un compte pour Windows. Le nom affiché n'est qu'une étiquette. Son dernier nombre est le **RID**.

**SMB** : le protocole des partages de fichiers, port 445.

**stratégie d'audit** : la liste de ce que Windows doit noter dans le journal de sécurité.

**surface d'attaque** : tout ce par quoi quelqu'un pourrait entrer.

**syslog** : le protocole des journaux sous Linux et sur les équipements réseau.

**tâche planifiée** : un programme que Windows lance tout seul, à heure fixe ou à un signal donné.

**TLS** : le tuyau chiffré de HTTPS. Il cache la conversation et prouve l'identité du serveur.

**TPM** (*Trusted Platform Module*) : la puce qui garde la clé du disque et ne la donne qu'à sa machine.

**UAC** (*User Account Control*) : la question « voulez-vous vraiment ? ». Un administrateur travaille sans ses pouvoirs jusqu'à ce qu'il réponde oui.

**verrouillage** : un compte bloqué quelques minutes après trop d'erreurs.

**VPN** : un tunnel chiffré qui fait entrer un poste éloigné dans le réseau du cabinet.

**WinRM** : la porte de PowerShell à distance. Port 5985 en HTTP, 5986 en HTTPS.

**WSUS** (*Windows Server Update Services*) : le guichet de l'entreprise pour les mises à jour. On approuve, puis les machines se servent.
