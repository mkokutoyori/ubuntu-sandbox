Sauvegarde provisoire du livre Cisco, a supprimer quand les parties 3 et 4 sont integrees.

- cisco-parties-3-4-agent.patch : travail en cours des parties 3 et 4 ; `git checkout 46ecefdc92112d531b2dea92a03b81a8bcd25922 && git apply sauvegarde/cisco-parties-3-4-agent.patch`
- cisco-conclusion-et-annexes/ : chapitres 38 a 41, prets a rejoindre tutoriels/cisco-de-zero-a-heros/sources/

## Reprise

- Fait : parties 1 et 2 (chapitres 0 a 17), labs 00, 01, 02, tests, e2e, PDF.
- Partie 3 (18 a 26) et partie 4 (27 a 37) : les etapes sont dans le patch (steps/partThree.ts, partFour.ts) avec les correctifs du simulateur ; restent les chapitres, les figures, les sondes et les controles des labs 03 et 04.
- Plan : 18 SSH, 19 comptes et privileges, 20 AAA RADIUS, 21 NTP, 22 syslog, 23 SNMPv3, 24 sauvegardes et reload in, 25 depannage, 26 TP ; 27 l'intrus, 28 port-security, 29 DHCP snooping et DAI, 30 STP et trunks, 31 ACL (« SERRURE GALERIE »), 32 pare-feu a zones, 33 proteger le routeur, 34 OSPF et HSRP authentifies, 35 VPN des Reserves, 36 audit, 37 grand TP.
- Ensuite : chapitres 38 a 41 (dossier voisin), rejeu complet (UPDATE_LABS=1 UPDATE_TUTORIAL=1), PDF, e2e, suppression de ce dossier.

## Notes de l'agent a l'arret (etat du patch)

- Partie 3 : les etapes passaient toutes sur le lab de fin de partie 2 avant le dernier correctif ; lab 03 et BOOK_PARTS branches. Aucun chapitre 18 a 37 n'est ecrit.
- Partie 4 : etapes en brouillon ; 27 a 30 passaient sur un ancien lab, 31 a 37 a reverifier.
- NON VERIFIE : `reload` oublie ce qui n'a pas ete enregistre, `no access-list N …` efface toute la liste, `replaceCommands`. Lancer `probe-a-cisco-reload-forgets-what-was-never-saved`, mesurer sa discrimination, corriger son en-tete, puis rejouer la partie 3.
- Reste aussi : figures, book.json, labHealthSecurity.ts et LAB_HEALTH, lab 04, autres sondes, regressions, typecheck (base 244).
- Pieges : `expects: []` est refuse par le test du livre ; ecart d'horloge du chapitre 21 sous 1000 s ; au chapitre 24 `ip scp server enable` doit avoir disparu apres le `reload` ; PC-VISITEUR perdait le reseau apres 27 a 30 (export des baux DHCP snooping ajoute, non teste) ; le chapitre 27 reste defensif ; le chapitre 35 chiffre la fibre.
- Livres encore a rejouer avec les correctifs deja pousses : securite Linux, securite Windows Server.

## Mise à jour
`cisco-partie-3/tout-le-travail-local.patch` s'applique sur 074ddf1fb : simulateur de la partie 3, chapitres 18 à 26, figures, vérifications du lab 03. Il remplace `cisco-parties-3-4-agent.patch`.
