## Version 17.12.0 — Règlements clients et achats / fournisseurs

- Ajout d'une vue **Règlements clients** dans Comptabilité : factures réelles non soldées, accès direct à la gestion des paiements partiels ou complets.
- Ajout de **Achats & fournisseurs** : fiches fournisseurs, factures d'achat, catégorie comptable, HT/TVA/TTC, règlement initial ou paiements ultérieurs, reste dû et export CSV.
- Génération des écritures provisoires AC (achats) et CA/BQ (règlements fournisseurs), équilibrées et soumises à validation manuelle.
- Les écritures déjà validées ne sont pas modifiées ni supprimées automatiquement ; la modification/suppression des achats concernés est bloquée.
- Données stockées dans le magasin `settings` déjà synchronisé et sauvegardé : **aucune migration SQL requise**. Aide intégrée mise à jour.
- Contrôle statique : `node --check` sur tous les modules JavaScript. Les tests navigateur et de synchronisation réelle restent à effectuer après déploiement.


## Version 17.8.4 — Mentions légales et conservation des factures

- Ajout des champs **Registre de commerce (RC)** et **Taxe professionnelle (TP / Patente)** dans les fiches entreprises et les modèles CSV.
- Les nouvelles factures commerciales affichent ICE, IF, RC et TP de l'émetteur ; l'adresse et l'ICE du client sont affichés dans le bloc « Facturé à ».
- Les nouvelles pièces enregistrent une date/heure d'émission et une première entrée d'historique. Les paiements, avoirs et changements de statut d'envoi sont ajoutés à l'historique consultable depuis le détail du document.
- Une facture ou un avoir émis ne peut plus être modifié ou supprimé depuis l'historique. Pour corriger une facture, créez un avoir (partiel ou total), puis une nouvelle facture correcte. Les numéros attribués ne sont pas réutilisés : les compteurs restent conservés.
- Les factures existantes gardent volontairement les coordonnées qui figuraient au moment de leur création ; les nouvelles mentions RC/TP s'appliquent aux nouvelles factures.

**Limite à connaître :** la numérotation séquentielle existante protège contre la réutilisation locale d'un numéro après suppression. Elle ne constitue pas encore une réservation atomique centralisée si deux appareils créent simultanément une facture hors ligne. Évitez les créations simultanées hors ligne sur plusieurs appareils ; une réservation serveur atomique sera une étape technique distincte.


## v17.7 — correction du stock et cohérence de version
- Suppression d’un article autorisée lorsque son stock net est nul (même si des mouvements historiques existent).
- Numéro de version de l’application et cache du service worker alignés sur v17.7 pour forcer le chargement des fichiers mis à jour.
- Tarifs par défaut alignés sur les tarifs décidés : 99 DH/mois et 999 DH/an. Les migrations SQL de configuration reprennent ces valeurs.
- Contrôle statique effectué : 38 modules JavaScript vérifiés sans erreur de syntaxe. Les tests réels Supabase, e-mail, paiement, synchronisation multi-appareils et navigateurs doivent encore être exécutés sur le projet déployé.

# Facturation en masse — entreprises

Application web (PWA) 100 % locale : HTML/CSS/JavaScript, IndexedDB, service worker. Aucune base de données externe, aucun serveur personnel, aucune dépendance (générateur PDF et lecteur CSV intégrés).
Elle fonctionne hors ligne après le premier chargement et sauvegarde automatiquement ses données dans un dépôt GitHub **privé**.

## Fonctions
Entreprises, clients, groupes de facturation · génération individuelle et en masse (récapitulatif, anti-doublons) · numérotation `F-AAAA-MM-001` par entrepreneur et par mois (jamais réutilisée) · PDF au modèle fourni (logo, montant en lettres, signature) · historique filtrable, export CSV, suppression journalisée · tableau de bord · sauvegarde GitHub automatique, restauration automatique, conflits, annulation · export/import JSON · installation sur Android, iPhone, Windows, macOS.

## Facture commerciale (articles, TVA, HT / TTC)
Menu **Facture commerciale** : émetteur (un entrepreneur), client, date, puis autant d'articles que nécessaire (désignation, quantité, prix unitaire HT, taux de TVA 20 / 14 / 10 / 7 / 0 %). Les totaux se calculent en direct : total HT, TVA **par taux**, total TTC et montant en lettres. Choix « Exonéré de TVA (auto-entrepreneur) » : pas de colonne TVA, TTC = HT.
- Calcul : montant HT de la ligne = quantité × prix HT (arrondi à 2 décimales) ; TVA = base HT de chaque taux × taux ; TTC = HT + TVA. Vérifiez que les taux correspondent à votre situation fiscale.
- Numérotation séparée : `FC-AAAA-MM-001` (compteur par entrepreneur et par mois de la date de facture, jamais réutilisé). Les factures commerciales apparaissent dans l'historique, le tableau de bord (montant = TTC), les sauvegardes et la restauration.
- PDF : plusieurs pages automatiquement si beaucoup d'articles (en-tête de suite, totaux sur la dernière page). Conditions de paiement facultatives.
- Limites : pas de remise ni de catalogue d'articles dans cette version ; une facture créée n'est pas modifiable (supprimez-la dans l'historique et recréez-la : son numéro ne sera pas réattribué).

## Historique : sélection, assemblage par entreprise, suppression en masse
- **Sélection** : case à cocher par document, case d'en-tête (tout le résultat filtré), « Tout sélectionner (N) », « Tout désélectionner ». La sélection est conservée quand vous changez les filtres.
- **Assembler en un PDF** : réunit les documents (la **sélection**, ou à défaut les résultats filtrés) dans un seul PDF, classés par entreprise, date puis numéro, une page par document. **Exporter CSV** suit la même règle.
- **PDF par entreprise…** : regroupe la sélection (ou les résultats filtrés) par **émetteur** et propose, pour chacun, un **PDF assemblé** ou un **ZIP** (un PDF par facture) ; plus deux ZIP globaux : *un PDF assemblé par entreprise* ou *un dossier par entreprise* (un PDF par facture). Les ZIP sont générés dans le navigateur, hors ligne.
- **Supprimer la sélection** : suppression groupée journalisée (une seule opération, rapide même pour des centaines de documents). Au-delà de 9 documents, il faut taper **SUPPRIMER** pour confirmer. Les compteurs ne sont pas touchés : un numéro supprimé n'est jamais réattribué. Une facture dont les avoirs ne sont pas dans la sélection est ignorée (et signalée) ; si facture et avoirs sont sélectionnés ensemble, ils sont supprimés ensemble. Pour les factures qui avaient sorti du stock, l'application propose une seule fois de **remettre les articles en stock** (non proposé si la facture a des avoirs, pour éviter un double retour).
- Pour **vider l'historique d'un émetteur** : filtrez par entreprise, « Tout sélectionner », puis « Supprimer la sélection ». Pensez à télécharger d'abord le ZIP par entreprise et une sauvegarde (page Sauvegarde).

## Paiements, échéances et statuts
**Historique** : chaque facture a un statut calculé : *À payer*, *Partielle*, *En retard* (échéance dépassée), *Payée*, *Avoir* ou *Annulée (avoir)*, et un **reste à payer** (montant − avoirs − paiements). Bouton **Paiements** : ajouter un paiement (date, montant, mode : espèces / virement / chèque / effet, référence), « Solder », supprimer un paiement, modifier l'échéance. Un paiement supérieur au reste est refusé. L'échéance par défaut = date de facture + **délai de paiement** réglé dans Paramètres (0 = aucune échéance). Le tableau de bord affiche le **total à encaisser** et les **factures en retard**.

## Avoirs
**Historique > Plus > Créer un avoir** : le numéro est `AV-AAAA-MM-001` (série séparée, jamais réutilisée). Facture commerciale : avoir par article et par quantité (total ou partiel, plusieurs avoirs possibles tant qu'il reste de la quantité), avec remise en stock facultative. Facture simple : avoir d'un montant. Un avoir est un document PDF (« AVOIR », référence à la facture, motif), compté en **négatif** dans le tableau de bord, l'historique et les rapports, et il réduit le reste à payer de la facture. Une facture ayant des avoirs ne peut plus être modifiée ni supprimée (supprimez d'abord les avoirs).

## Modification d'une facture
**Historique > Plus > Modifier la facture** : le **numéro reste inchangé**, les paiements sont conservés et l'ancien montant/date sont gardés dans l'historique des modifications de la facture. Facture commerciale : on rouvre le formulaire pré-rempli (articles, TVA, logo, échéance…) ; le stock est corrigé de la **différence**. Facture simple : date, client, description, jours, montant, échéance. Attention : modifier un document déjà remis au client peut avoir des conséquences comptables ; en cas de doute, préférez un avoir et une nouvelle facture (à valider avec votre comptable).

## Partage
Dans l'aperçu d'un document : **Partager…** (téléphone : envoie le fichier PDF directement vers WhatsApp, e-mail, etc., selon le navigateur), **WhatsApp** (ouvre la conversation avec le numéro du client, converti en +212, message pré-rempli) et **E-mail** (adresse du client, objet et message pré-remplis). WhatsApp et e-mail n'attachent pas le PDF automatiquement : téléchargez-le puis joignez-le.

## Bons de livraison
Menu **Bons de livraison** : `BL-AAAA-MM-001`, articles et quantités **sans prix**, observations, logo au choix, cadres « Livré par » / « Reçu par (nom, date, cachet, signature) ». Sortie de stock automatique (décochable). **Facturer** : crée une facture commerciale pré-remplie (articles, quantités, prix du catalogue) **sans ressortir le stock** (déjà sorti à la livraison) ; le BL est marqué « Facturé : FC-… ». La suppression d'un BL propose de remettre les articles en stock.

## Rapports
Menu **Rapports** (période Du mois / Au mois) : chiffre d'affaires HT, TVA collectée, TTC, encaissé, reste à encaisser (nets d'avoirs), par mois, **TVA par taux**, par client, **impayés** avec jours de retard. Exports CSV : **journal des factures** (pour le comptable) et **TVA**. « Encaissé » = paiements enregistrés sur les factures de la période (pas la date du paiement).

## Import du stock (Excel / CSV)
Page **Stock > Importer Excel / CSV** : fichiers **.xlsx** (1re feuille) ou CSV. En-têtes reconnus (souplesse sur les accents et majuscules) : Référence, Désignation, Unité, Prix de vente HT, TVA, Prix d'achat, Seuil d'alerte, Quantité. Un article existant (même référence, sinon même désignation) est **mis à jour**, sinon créé. Pour la colonne Quantité : *ajouter au stock* (entrée au prix d'achat), *définir comme stock compté* (inventaire, corrige l'écart) ou *ne pas toucher*. Les lignes invalides (désignation vide, TVA autre que 20/14/10/7/0, nombre négatif) sont signalées et ignorées. Bouton **Modèle d'import** (ou `modeles/modele-import-stock.csv`).

## Stock
Menu **Stock** : catalogue d'articles (référence, désignation, unité, prix de vente HT, TVA, prix d'achat, seuil d'alerte), **entrées** (avec coût d'achat), **sorties**, **inventaire** (quantités comptées → écarts enregistrés), **historique par article**, export CSV.
- **Valorisation au coût moyen pondéré (CMP)** : chaque entrée recalcule le coût moyen ; sorties, inventaires et retours se font au CMP courant. Le tableau affiche la valeur au coût et la valeur de vente HT.
- **Alertes** : « Stock bas » (≤ seuil) et « Rupture » (≤ 0), aussi sur le tableau de bord.
- **Lien avec les factures commerciales** : dans une ligne, choisissez un article du catalogue (désignation, prix et TVA se remplissent). Case **« Sortir automatiquement du stock »** cochée par défaut, décochable pour une facture. Stock insuffisant : avertissement (le stock peut devenir négatif après confirmation). À la suppression d'une facture, l'application propose de **remettre les articles en stock**.
- Un article qui a des mouvements ne peut pas être supprimé (historique conservé). Les articles et mouvements sont inclus dans les sauvegardes GitHub/JSON ; les anciennes sauvegardes restent restaurables.
- Les factures d'auto-entrepreneur (modèles Classique/Pro) ne touchent pas au stock.

## Logos des sociétés
**Paramètres > Logos des sociétés** : ajoutez autant de logos que de sociétés (PNG, JPG ou WebP, convertis automatiquement). Dans **Facture commerciale**, la liste « Logo » propose vos logos, le logo auto-entrepreneur ou aucun logo ; le choix est mémorisé avec la facture. Les logos sont inclus dans les sauvegardes GitHub et JSON. Pour une société, saisissez la raison sociale dans « Nom ou raison sociale » et laissez « Prénom » vide.

## Règles de facturation
- Montant et nombre de jours d'un groupe = valeurs **par facture**. « Mi-mois et fin de mois » = 2 factures par mois (1–15 et 16–fin).
- Date de facture : mi-mois = le **14 ou le 15** ; fin de mois = dernier jour du mois, ou le **14 / 15 du mois suivant**. Valeurs par défaut dans **Paramètres**, modifiables à chaque génération. Le numéro suit le mois de la **date** de facture (ex. facture du 15/01 → `F-AAAA-01-001`). La ville (« Fait à … ») et la mention légale se règlent aussi dans **Paramètres**.
- La génération en masse utilise le **client par défaut** défini sur chaque groupe.
- **Deux modèles de PDF** : « Classique » (calqué sur votre modèle) et « Pro » (en-tête marine, accent doré, panneau de total), mêmes données. Modèle par défaut dans **Paramètres**, modifiable à chaque génération ; chaque facture garde le modèle choisi à sa création.
- Les factures conservent une copie des informations entrepreneur/client au moment de la création.
- Numéros : un compteur par entrepreneur et par mois ; un numéro supprimé n'est jamais réattribué.

## Import CSV
Boutons **Modèle CSV**, **Importer CSV** et **Exporter CSV** sur les pages Entreprises et Clients. Séparateur `;` (ou `,`), encodage UTF-8. La première ligne contient les en-têtes (libellés du modèle). Obligatoires : Nom, Prénom, ICE (entrepreneurs) ; Nom (clients). L'ICE doit avoir 15 chiffres ; les doublons (même ICE) et les lignes invalides sont ignorés et comptés dans le bilan. Excel supprime les 0 du début : l'import les rétablit pour l'ICE et le téléphone (ex. 648403812 → 0648403812). Supprimez la ligne d'exemple du modèle avant d'importer vos données.

## 1. Déploiement sur GitHub Pages (code public)
1. Créez un dépôt **public** `facturation-app` sur GitHub.
2. Envoyez-y **le contenu** du dossier (index.html, manifest.json, service-worker.js, css/, js/, icons/ à la racine du dépôt) : *Add file > Upload files*.
3. *Settings > Pages* : Source « Deploy from a branch », branche `main`, dossier `/ (root)`. L'adresse sera `https://VOTRE-COMPTE.github.io/facturation-app/` (HTTPS, nécessaire pour la PWA).
4. Ce dépôt ne contient **aucune donnée** : uniquement le code.

## 2. Dépôt privé pour les sauvegardes
1. Créez un dépôt **privé** `facturation-backups` (cochez « Add a README » pour créer la branche `main`).
2. GitHub > *Settings > Developer settings > Personal access tokens > Fine-grained tokens > Generate new token* :
   - *Repository access* : **Only select repositories** → `facturation-backups` uniquement ;
   - *Permissions > Repository permissions > Contents* : **Read and write** ;
   - expiration : 90 jours (à renouveler).
3. Dans l'application : page **Sauvegarde et restauration** → saisissez votre compte, `facturation-backups`, `main`, le token → *Enregistrer et tester*. Un dépôt public est refusé.
4. Cliquez sur *Sauvegarder maintenant* : le dossier `backups/` apparaît dans le dépôt privé.

### Sécurité — à lire
- Le token est stocké **en clair dans la base locale du navigateur** de chaque appareil (jamais dans le code, jamais dans les sauvegardes). Toute personne ayant accès à l'appareil déverrouillé, ou une faille d'injection de script, pourrait le lire. Aucun navigateur sans serveur ne peut garantir mieux.
- Le périmètre limité du token (un seul dépôt, Contents seulement) réduit les dégâts. Révoquez-le sur GitHub en cas de perte d'appareil.
- Les sauvegardes contiennent des données clients : gardez le dépôt privé.
- Limites GitHub : l'API a des limites de débit (largement suffisantes ici) ; l'API « Contents » convient à des fichiers de quelques Mo ; pas de synchronisation en arrière-plan sur iPhone (la sauvegarde se fait application ouverte).

## 3. Sauvegarde et restauration
- **Automatique** : 10 s après une modification, à la fermeture de l'onglet, toutes les 5 min. Hors ligne : « En attente de connexion », reprise automatique au retour d'Internet.
- **Écriture sûre** : fichier daté → relecture + vérification (SHA-256) → `backup-latest.json` → vérification. 30 sauvegardes datées conservées.
- **Au démarrage** : stockage vide → restauration automatique ; sauvegarde distante plus récente et rien de non sauvegardé → mise à jour ; sauvegarde plus ancienne → jamais appliquée ; modifications des deux côtés → **fenêtre de conflit**, rien n'est écrasé sans votre choix.
- Avant toute restauration, une sauvegarde de sécurité locale est faite : **Annuler la dernière restauration** la récupère.
- Manuel : export/import JSON (format, version et intégrité vérifiés), « Restaurer maintenant », « Choisir une sauvegarde ».
- **Nouvel appareil ou stockage effacé** : ouvrez l'application, saisissez le token dans la page Sauvegarde : les données sont restaurées automatiquement. (Effacer les données du navigateur supprime aussi le token : il faut le ressaisir.)
- Ce n'est pas une synchronisation temps réel multi-appareils : utilisez un appareil à la fois, ou résolvez les conflits proposés.

## 4. Installation (PWA)
- **Android (Chrome)** : ouvrez l'adresse GitHub Pages → menu ⋮ → *Installer l'application*.
- **iPhone / iPad (Safari uniquement)** : bouton Partager → *Sur l'écran d'accueil*. Safari peut purger les données de sites non installés après quelques jours d'inactivité : installez l'application et gardez la sauvegarde GitHub active.
- **Windows / macOS (Chrome ou Edge)** : icône d'installation dans la barre d'adresse → *Installer*.

## 5. Mises à jour
Remplacez les fichiers du dépôt public et **changez `VERSION` dans `service-worker.js`** (`v1` → `v2`). À la visite suivante, un bandeau « Nouvelle version disponible » propose la mise à jour. Les données (IndexedDB) ne sont pas touchées.

## 5 bis. « Je ne vois pas les nouveautés » (cache hors ligne)
Après avoir remplacé les fichiers, l'ancienne version reste affichée jusqu'à ce que la mise à jour soit acceptée.
1. Vérifiez que `service-worker.js` a bien été remplacé **et** que `VERSION` a changé ; la même valeur doit figurer dans `js/version.js`.
2. Ouvrez l'application : un bandeau « Nouvelle version disponible » apparaît en bas → **Mettre à jour**.
3. Sinon : **Paramètres > Application > Rechercher une mise à jour**, puis, si besoin, **Réinitialiser le cache de l'application** (vos données sont conservées).
4. Si votre version est trop ancienne pour avoir ces boutons : Chrome, F12 > Application > **Service Workers > Unregister**, puis **Cache Storage** > supprimer `facturation-…`, puis recharger. **N'utilisez pas « Clear site data »** : cela effacerait aussi vos données locales (et le token GitHub).

## 6. Test en local
`python -m http.server 8000` dans le dossier, puis `http://localhost:8000`. Ne pas ouvrir `index.html` en double-clic (`file://` bloque les modules JavaScript). Le logo se remplace en remplaçant `icons/logo-ae.jpg` (JPEG).

## 7. État des tests (réalisés dans Chromium, API GitHub simulée)
Testés : CRUD, import/export CSV, génération individuelle et en masse, doublons, numérotation, PDF, historique, hors ligne (rechargement, données, création de facture et PDF), sauvegarde auto/hors ligne/reprise, restauration automatique, conflit, annulation, sauvegardes corrompues, import JSON corrompu.
**Non testés** : API GitHub réelle, installation sur Android/iPhone/Windows/macOS, rendu sur mobile réel, notification de mise à jour entre deux versions. Vérifiez ces points avec votre propre dépôt et vos appareils.

## Version téléphone + synchronisation multi-comptes (v11)
- **Téléphone (≤ 800 px)** : barre de navigation en bas (Accueil, Facture, Historique, Stock, **Plus**) ; « Plus » ouvre une feuille avec toutes les autres pages. La barre se masque pendant la saisie au clavier, respecte les zones sûres iPhone/Android, et la pastille d'état (synchro / hors ligne) est dans l'en-tête. Sur ordinateur le menu latéral reste inchangé.
- **Synchronisation Supabase (temps réel)** : page **Sauvegarde > Synchronisation temps réel**. Chaque personne se connecte avec son propre e-mail + mot de passe. Les appareils d’une même personne utilisent le même compte ; les comptes différents ne partagent pas leurs données. Une modification apparaît sur les autres appareils du même compte en quelques secondes (WebSocket Supabase).
- **Comptes séparés** : créez chaque compte depuis Supabase > Authentication > Users > Add user (désactivez les inscriptions publiques si elles ne sont pas souhaitées). Les données locales IndexedDB sont séparées par identifiant utilisateur ; un changement de compte ouvre sa propre base locale. L’ancienne base est migrée uniquement lorsque l’adresse e-mail déjà mémorisée correspond au compte qui se connecte.
- **Table dédiée `sync_facturation`** (distincte de `sync_state` utilisée par l'application Suivi Heures) : exécuter une fois `supabase-facturation.sql` dans Supabase > SQL Editor.
- **Fusion** : enregistrement par enregistrement (le plus récent gagne), suppressions propagées (pierres tombales conservées 90 jours), compteurs de numéros = le plus grand (un numéro n'est jamais réutilisé). Fonctionne hors ligne : l'envoi se fait au retour d'internet.
- **Restauration** (GitHub / JSON / annulation) : la version restaurée devient la référence et les autres appareils s'alignent dessus (une copie de sécurité locale est gardée, annulable).
- **GitHub** : quand la synchro Supabase est active, la sauvegarde GitHub reste une **copie de sécurité** seulement (plus de restauration automatique ni de faux conflits).
- Rafraîchissement automatique de la page après une fusion, jamais pendant une saisie ou une fenêtre ouverte.


## 8. Comptes clients et abonnements (v13)

- Chaque nouveau compte bénéficie automatiquement d'une **période d'essai gratuite de 24 heures**, démarrée à la création du compte. Le déclencheur Supabase crée l'essai et empêche de le réinitialiser lors d'une nouvelle connexion.
- Tarifs après l'essai : **99 DH / 30 jours** et **999 DH / 365 jours**. Paiement par **virement bancaire uniquement** ; le client téléverse un reçu (JPG, PNG ou PDF, 5 Mo max).
- L'administrateur consulte les demandes dans **Abonnement**, ouvre le justificatif privé, puis valide ou refuse. La validation démarre la durée d'abonnement à la date d'approbation.
- Les coordonnées bancaires restent vides au départ. Pour les renseigner plus tard : Supabase > **Table Editor** > table `app_payment_settings` > modifier la ligne dont `id` vaut `true` > remplir `account_holder`, `bank_name`, `rib`, `iban` (facultatif) et `instructions` > **Save**. Elles s'afficheront automatiquement dans la page Abonnement des clients.
- Exécuter d'abord `supabase-facturation.sql`, puis `subscriptions-facturation.sql` dans Supabase > SQL Editor. Après création du compte administrateur, exécuter la commande d'ajout à `app_admins` indiquée à la fin du SQL.
- Le SQL remplace aussi les policies RLS de `sync_facturation` : la synchronisation distante est refusée côté serveur si l'essai ou l'abonnement est expiré (sauf administrateur). L'application reste une PWA locale : les données déjà stockées localement dans un navigateur ne peuvent pas être protégées absolument contre une modification du code côté client.

## Version 14 — forfait gratuit et paramètres administrateur

- L'essai gratuit est paramétrable en heures depuis la page Abonnement du compte administrateur.
- Après l'essai, le compte reste utilisable avec le forfait gratuit et ses quotas : 5 factures, 5 bons de livraison, 5 avoirs, 2 articles de stock, 2 clients et 2 entreprises (valeurs modifiables).
- Les tarifs mensuel et annuel ainsi que les quotas sont modifiables depuis Administration > Paramètres des forfaits.
- Les limites sont contrôlées lors des créations dans l'application. Comme les données métier sont stockées dans IndexedDB côté navigateur, cette limitation côté application n'est pas une protection anti-contournement absolue.
- Migration requise : exécuter `subscriptions-facturation-v14.sql` dans Supabase après la migration v13.

## Nouveautés v16
- **Génération en masse** : récapitulatif par entreprise avant de valider (à créer / doublons ignorés / sans client / total), puis **Tout télécharger (PDF par entreprise)**, **ZIP : un PDF par entreprise**, Aperçu, Marquer envoyées. Fichiers nommés `Facturation_2026-12_par-entreprise.pdf` (aussi dans l'historique).
- **Partage direct** (téléphone) : bouton **Partager** dans l'historique → feuille de partage du système (WhatsApp…) avec le PDF, sans aperçu.
- **Statut « envoyée »** : colonne Envoi, filtre, marquage manuel ou groupé, marquage automatique après partage / WhatsApp / e-mail.
- **Relances d'impayés** : un message par client (WhatsApp, e-mail ou copie) avec toutes ses factures en retard, modèle modifiable, date de dernière relance mémorisée. Depuis le tableau de bord, l'historique et les rapports.
- **Tableau de bord par entreprise** : documents, CA TTC, encaissé, reste, en retard (mois / année / tout).
- **Export comptable mensuel** (Rapports) : ZIP avec journal, TVA, impayés (CSV) et PDF par entreprise ; rappel sur le tableau de bord pour le mois précédent.
- **Verrouillage PIN** (Paramètres) : code 4 à 6 chiffres propre à l'appareil, verrouillage automatique au retour dans l'app, réinitialisation par le mot de passe Supabase. Protège l'accès à l'écran, ne chiffre pas les données.
- Nouveaux fichiers : `js/pdf-assemble.js`, `js/relances.js`, `js/lock.js`.

## Nouveautés v17 (préparation à la vente)
- **Paywall renforcé côté serveur** : `v17-1-securite-facturation.sql` (règles d'accès strictes : impossible de s'attribuer un abonnement, prolonger l'essai, devenir admin ou valider son paiement ; justificatifs privés) et `v17-2-limites-serveur-facturation.sql` (le serveur refuse une copie synchronisée qui dépasse le forfait). Le contrôle du navigateur reste pour les messages clairs.
- **Hors ligne fiable** : l'accès n'est plus bloqué quand le serveur est injoignable (dernier état connu conservé 14 jours) ; la création de documents hors ligne fonctionne et applique les limites connues. Les vérifications sont mises en cache (1 minute) au lieu de 4 requêtes à chaque page.
- **Session unique** (`js/sb-auth.js`) : un seul renouvellement de jeton à la fois, fin des déconnexions aléatoires.
- **Mot de passe oublié** (e-mail + écran « nouveau mot de passe ») et **suppression des données du cloud**.
- **Page Aide** (`js/aide.js`) : démarrage guidé, FAQ avec recherche, diagnostic, contact du support (WhatsApp / e-mail configurables dans Supabase).
- `GUIDE-LANCEMENT.md` : réglages Supabase, tests de sécurité à lancer, check-list avant de vendre.



## Correctif Trial / lecture seule (V17.1)

Ce correctif remplace les anciennes règles « forfait gratuit après essai » décrites dans les notes historiques des versions antérieures.

Après les scripts `v17-1-securite-facturation.sql` et `v17-2-limites-serveur-facturation.sql`, exécuter `v17-3-trial-readonly.sql` dans Supabase SQL Editor.

- Pendant les 24 heures d’essai : quotas limités appliqués dans l’application et sur le serveur.
- Après expiration : consultation et export autorisés ; création, modification, suppression et restauration bloquées.
- Abonnement actif ou administrateur : écriture autorisée.
- Si la vérification serveur est indisponible : lecture seule par sécurité jusqu’au rétablissement de la connexion.
- Tarifs configurés : 99 DH/mois et 999 DH/an.

Important : ce correctif protège les écritures via l’application et la synchronisation Supabase. Il ne peut pas empêcher une personne ayant un accès physique au navigateur ou aux outils développeur de modifier ses propres données locales ; les modifications ne seront toutefois pas acceptées par le serveur après expiration.


## V17.4 — paramètres administrables et suppression du compte

La page **Abonnement** de l'administrateur permet maintenant de modifier depuis l'application :
- prix mensuel et annuel ;
- durée d'essai ;
- quotas de l'essai (factures, avoirs, BL, articles, clients, entreprises) ;
- durée des abonnements mensuel et annuel ;
- nombre maximal de demandes de paiement en attente ;
- coordonnées bancaires et instructions affichées aux utilisateurs.

Les valeurs sont enregistrées dans `app_billing_config` et `app_payment_settings` sur Supabase. Les contrôles RLS limitent leur modification à l'administrateur.

### Mise à jour Supabase V17.4

1. Ouvrez **Supabase → SQL Editor**.
2. Exécutez le fichier `v17-4-parametres-et-suppression-compte.sql`.
3. Déployez la fonction Edge `delete-account` avec Supabase CLI :

```bash
supabase functions deploy delete-account
```

La fonction utilise les variables serveur Supabase `SUPABASE_URL`, `SUPABASE_ANON_KEY` et `SUPABASE_SERVICE_ROLE_KEY`. La clé `SERVICE_ROLE` reste exclusivement côté serveur et ne doit jamais être ajoutée au JavaScript du site.

### Suppression du compte utilisateur

Dans **Abonnement → Zone dangereuse**, l'utilisateur tape `SUPPRIMER`, puis confirme. La fonction serveur vérifie sa session, supprime ses justificatifs du bucket privé `payment-proofs`, puis supprime son utilisateur Auth. Les enregistrements ayant une clé étrangère `ON DELETE CASCADE` sont supprimés par PostgreSQL. La base IndexedDB du compte est ensuite supprimée sur l'appareil courant.

**Limites à connaître :** la suppression ne peut pas effacer automatiquement les bases locales des autres appareils ni les sauvegardes déjà envoyées vers un dépôt GitHub privé. L'utilisateur doit supprimer ces sauvegardes externes séparément. Les données soumises à une obligation légale de conservation doivent être traitées selon cette obligation.

## Nouveautés v17.5 — nouveaux modèles de facture
- **Quatre modèles réellement différents** (Paramètres, génération, facture commerciale, avoirs) :
  - **Classique** : inchangé.
  - **Pro** : bandeau marine et accent doré.
  - **Simple (épuré)** : noir et blanc, filets fins, sans aucune couleur de fond — idéal pour l'impression.
  - **Moderne** : bandeau fin, cartes arrondies teintées, pastille du numéro et accent turquoise.
- **Cachet et signature en bas de page** : deux cadres côte à côte « CACHET » et « SIGNATURE » (Simple et Moderne), cadre « Signature et cachet » (Pro, Classique), toujours juste au-dessus du pied de page, même sur les factures de plusieurs pages.
- **Facture commerciale** : choix du modèle dans le formulaire (modifiable ensuite) ; les avoirs reprennent le modèle de la facture d'origine.

## v17.6 — aperçu sur téléphone
- Sur **Android, iPhone et iPad**, l'aperçu des factures est désormais **dessiné par l'application** (toutes les pages, boutons − / + pour zoomer) : les navigateurs de téléphone n'affichent pas un PDF dans une page. Le PDF téléchargé ou partagé est identique. Sur ordinateur, l'aperçu PDF habituel est conservé.


## v17.7.1 — gestion des abonnements clients
- Ajout dans Administration d'une liste des abonnements enregistrés.
- L'administrateur peut suspendre un abonnement actif ou réactiver un abonnement suspendu non expiré.
- La suspension conserve le compte, les données et la date de fin ; le client passe en lecture seule.
- Contrôle côté serveur : une suspension bloque également la synchronisation, y compris si l'essai initial serait encore valide.
- Migration SQL à appliquer manuellement : `v17-5-gestion-suspension-abonnements.sql` (après v17-1 à v17-4).

## v17.8 — version de lancement
- **Hors ligne** : modifications autorisées jusqu'à 72 h après la dernière vérification serveur (au lieu d'une lecture seule immédiate).
- **CSP et en-têtes de sécurité** (`index.html` + `_headers`).
- Bouton « Supprimer mes données du cloud » retiré (droit DELETE retiré par v17-3) : suppression via « Supprimer mon compte ».
- `GUIDE-LANCEMENT.md` réécrit et `RAPPORT-DE-CONTROLE-V17-8.md` (ce qui a été testé, ce qui reste à tester).



### v17.8.5 — Devis et acomptes
- Nouveau menu « Devis & acomptes » : création et PDF des devis, factures d'acompte et conversion en facture commerciale.
- Séries centralisées DV et AC ; migration Supabase dédiée : `v17-8-5-devis-acomptes.sql`.
- La conversion reprend les acomptes comme paiements et calcule le net restant à encaisser.
- Guide détaillé dans Aide > Devis et acomptes.
