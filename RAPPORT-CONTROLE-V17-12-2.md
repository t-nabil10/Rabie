# Rapport de contrôle — v17.12.2 Charges de l’entreprise

Base : v17.12.1 Achats liés au stock.

## Modifications
- Ajout d’un bouton « Nouvelle charge » séparé de la saisie des achats.
- Saisie d’une charge sans obligation de créer une fiche fournisseur : entreprise, bénéficiaire, date, pièce, description, compte, HT, TVA, TTC et règlement initial.
- Les charges sont stockées dans le même registre comptable existant `accounting_purchases`, avec `docType: 'charge'`, pour réutiliser la synchronisation et la génération d’écritures existantes.
- Les charges n’effectuent aucun mouvement de stock.
- Les règlements ultérieurs réutilisent le suivi existant et génèrent leurs brouillons comptables.
- Ajout du compte 61455 — Frais de téléphone dans les catégories et l’extrait du plan comptable.
- Export CSV inclut les bénéficiaires des charges.
- Aide mise à jour.

## Compatibilité
- Aucun changement SQL ou de structure IndexedDB.
- Les achats, fournisseurs, mouvements de stock, écritures et règlements existants sont conservés.
- Version et cache service worker mis à jour vers `17.12.2-charges-entreprise`.

## Contrôles effectués
- Vérification syntaxique Node.js de tous les fichiers `js/*.js`.
- Vérification de l’archive ZIP.
- Pas de test navigateur / Supabase de bout en bout effectué : tests fonctionnels manuels requis.

## Limites à ce stade
- Les charges sont encore traitées dans le journal AC comme pièce fournisseur/bénéficiaire, avec compte tiers 4411. Les comptes de tiers spécifiques (ex. bailleur, opérateur) et les sous-comptes détaillés seront à configurer dans une étape ultérieure.
- Les comptes proposés et le traitement TVA doivent être validés selon le PCGE, le régime fiscal et la nature de chaque justificatif.
- Pas encore de grand livre complet, balance générale ou bilan automatique.
