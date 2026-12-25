Sauvegarde provisoire du livre Cisco, a supprimer quand les parties 3 et 4 sont integrees.

- cisco-parties-3-4-agent.patch : travail en cours des parties 3 et 4 ; `git checkout 46ecefdc92112d531b2dea92a03b81a8bcd25922 && git apply sauvegarde/cisco-parties-3-4-agent.patch`
- cisco-conclusion-et-annexes/ : chapitres 38 a 41, prets a rejoindre tutoriels/cisco-de-zero-a-heros/sources/

## Reprise

- Fait : parties 1 et 2 (chapitres 0 a 17), labs 00, 01, 02, tests, e2e, PDF.
- Partie 3 (18 a 26) et partie 4 (27 a 37) : les etapes sont dans le patch (steps/partThree.ts, partFour.ts) avec les correctifs du simulateur ; restent les chapitres, les figures, les sondes et les controles des labs 03 et 04.
- Plan : 18 SSH, 19 comptes et privileges, 20 AAA RADIUS, 21 NTP, 22 syslog, 23 SNMPv3, 24 sauvegardes et reload in, 25 depannage, 26 TP ; 27 l'intrus, 28 port-security, 29 DHCP snooping et DAI, 30 STP et trunks, 31 ACL (« SERRURE GALERIE »), 32 pare-feu a zones, 33 proteger le routeur, 34 OSPF et HSRP authentifies, 35 VPN des Reserves, 36 audit, 37 grand TP.
- Ensuite : chapitres 38 a 41 (dossier voisin), rejeu complet (UPDATE_LABS=1 UPDATE_TUTORIAL=1), PDF, e2e, suppression de ce dossier.
