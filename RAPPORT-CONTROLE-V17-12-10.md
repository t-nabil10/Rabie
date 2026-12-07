# Rapport de contrôle — Facturation v17.12.10

## Modifications

- Import CSV des entreprises : normalisation des en-têtes (accents, BOM, espaces et tirets), reconnaissance de « Statut juridique » et de variantes usuelles, conversion des valeurs Entreprise / Auto-entrepreneur. Lorsqu'un ICE correspond à une fiche existante, la fiche est mise à jour au lieu de créer un doublon. Les colonnes absentes ou vides conservent les valeurs déjà enregistrées.
- Suppression multiple dans Clients et Entreprises : cases à cocher, sélection de toutes les lignes affichées et confirmation avant suppression. Une fiche liée à une facture, un avoir, un BL, un groupe ou (pour une entreprise) un achat/une charge est protégée.
- Fiche Entreprise : ajout du numéro d'affiliation CNSS facultatif. RC et Taxe professionnelle étaient déjà disponibles.
- Fiche Client : ajout de l'IF et du RC facultatif.
- PDF Facture, Avoir et BL : impression des mentions vendeur disponibles (ICE, IF, RC, Taxe professionnelle, CNSS si renseignée) et des mentions client disponibles (ICE, IF, RC). Les valeurs absentes ne génèrent pas de ligne vide.
- Aide mise à jour pour expliquer l'import, la suppression multiple et les nouveaux champs.

## Contrôles effectués

- `node --check` exécuté sur tous les fichiers JavaScript du dossier `js/` et sur `service-worker.js` : réussite.
- Génération de PDF de contrôle pour facture commerciale, avoir, BL et facture classique.
- Extraction du texte des PDF de contrôle : RC, Taxe professionnelle, CNSS vendeur, IF et RC client retrouvés dans les documents.
- Aucun script SQL ou changement de schéma Supabase requis.

## Limites des vérifications

- Pas de test complet dans un navigateur connecté à Supabase ni de test multi-utilisateur en direct.
- Les documents déjà émis conservent leur photographie des coordonnées au moment de leur création ; les nouveaux champs ajoutés ultérieurement à une fiche ne réécrivent pas rétroactivement les anciennes factures/avoirs/BL.
- La suppression en lot ignore les fiches protégées et affiche le nombre conservé ; elle ne supprime pas les documents liés.
