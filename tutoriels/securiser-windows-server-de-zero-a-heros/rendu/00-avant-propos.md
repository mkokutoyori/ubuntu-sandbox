# Avant-propos {.frontmatter}

Lundi, huit heures dix. Le Cabinet Arpège, cinq personnes, quelques centaines de clients à qui l'on tient la comptabilité depuis vingt ans, ouvre ses portes. Marie, la comptable, allume son poste, ouvre le dossier partagé `Compta` sur le serveur de l'entreprise, et trouve… un seul fichier, qui s'appelle `LISEZ-MOI.txt`. Tous les autres sont devenus illisibles. Le fichier explique, dans un français approximatif, comment verser une somme d'argent « pour récupérer les clés ».

Comment en est-on arrivé là ? Personne n'a « piraté » le cabinet au sens où on l'imagine dans les films, avec des lignes de code vertes qui défilent sur un écran noir. Il a suffi de trois fois rien :

- le serveur laissait la porte du **bureau à distance** ouverte à tout Internet, et un robot, quelque part dans le monde, l'a trouvée en quelques minutes ;
- le compte de l'administrateur avait pour mot de passe `Arpege2020`, c'est-à-dire le nom de l'entreprise suivi de l'année de sa création ;
- la comptable, le stagiaire de l'été dernier et tous les autres avaient, sans le savoir, **les pleins pouvoirs** sur la machine.

Trois petites négligences, que l'on retrouve chaque jour sur des milliers de serveurs Windows. Trois portes laissées entrouvertes.

**Ce cours a un seul objectif : faire en sorte que cette histoire n'arrive jamais à votre serveur.**

### À qui s'adresse ce cours ?

À vous, si vous avez (ou allez avoir) la responsabilité d'un serveur Windows : technicien d'une PME, étudiant en informatique, administrateur système junior, développeur à qui l'on a dit « tu t'occuperas aussi du serveur, c'est facile », ou simple curieux qui se demande ce que font vraiment ces fameux pirates. Peu importe. Comme son nom l'indique, ce cours part de **zéro**.

Voici ce que je suppose que vous savez déjà :

- vous servir d'un ordinateur sous Windows, de son clavier et de sa souris ;
- avoir une vague idée de ce qu'est une adresse IP, comme `192.168.1.10`.

Et c'est tout ! Vous n'avez **pas** besoin d'avoir déjà administré un serveur, ni de savoir écrire une ligne de PowerShell, ni de connaître le mot « pare-feu ». Tout ce dont nous aurons besoin sera expliqué au moment où il devient utile, ni avant, ni après.

::: question
Et « héros », alors, ça veut dire quoi ? Je vais devenir pirate ?
:::

Pas tout à fait ! Ça veut dire qu'à la fin de ce cours, vous saurez :

- regarder un serveur Windows et dresser la liste de ses faiblesses, comme le ferait un attaquant ;
- gérer proprement les comptes, les mots de passe, les groupes et les privilèges ;
- régler finement les **droits sur les fichiers** (NTFS) et les **partages réseau** (SMB) ;
- sécuriser l'accès à distance : Bureau à distance, SSH, PowerShell à distance ;
- monter le **pare-feu Windows**, et un second rempart sur le routeur Cisco qui protège le serveur ;
- éteindre ce qui ne sert à rien, appliquer les correctifs, activer l'antivirus ;
- configurer l'**audit** et les **journaux**, pour savoir qui a fait quoi, et envoyer ces journaux sur un serveur Linux ;
- passer à l'échelle avec un **domaine Active Directory** et des **stratégies de groupe** ;
- chiffrer les échanges et sauvegarder, pour qu'un rançongiciel devienne un mauvais souvenir plutôt qu'une catastrophe.

### Comment lire ce cours ?

Ce cours est un livre pratique : chaque commande que vous y voyez a été **tapée dans un simulateur réseau** (l'*Ubuntu Sandbox* du projet), et chaque sortie imprimée dans ces pages est celle que le simulateur a réellement produite. Vous pouvez donc tout refaire, chez vous, sans risquer d'abîmer quoi que ce soit : le pire qui puisse arriver, c'est de recharger le laboratoire.

Voici les petits encadrés que vous allez croiser :

::: info
**Information.** Un complément utile, une astuce, un détail qui facilite la vie. Vous pouvez le sauter à la première lecture.
:::

::: warning
**Attention.** Un piège classique, une commande dangereuse, une erreur que tout le monde fait une fois. À lire, vraiment.
:::

::: question
Une question que vous vous posez sûrement, et sa réponse.
:::

::: remember
Ce qu'il faut absolument retenir du passage qui précède.
:::

Chaque chapitre se termine par un **En résumé**, et chaque grande partie par un **TP** (travaux pratiques) où vous appliquez, seul, tout ce qui a été vu. Les corrigés sont fournis, mais essayez d'abord sans.

### Le laboratoire

Tous les exercices se font sur des fichiers de laboratoire, rangés dans le dossier `labs/` du livre. Chaque fichier se charge dans le simulateur avec le bouton **Importer** de la barre d'outils. Le chapitre 2 explique pas à pas comment faire. Vous retrouverez dans ces fichiers exactement les machines, les câbles et la configuration dont parle le texte à l'endroit où vous en êtes.

Pour vous échauffer, voici la toute première commande du cours. Elle se tape dans PowerShell, sur le serveur du cabinet, et lui demande simplement son nom :

```powershell
PS C:\Users\Administrator> hostname
SRV-ARPEGE
```

Prêt ? Dans le prochain chapitre, nous allons voir à quoi ressemble une attaque, vue de l'intérieur.
