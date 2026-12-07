# Rapport de contrôle — v17.12.11

## Correctif
- Ajout de `typeEntreprise` dans les instantanés `entrepreneur` créés par `makeDrafts` et `parties`.
- Le générateur PDF lit ce statut pour afficher « Auto-entrepreneur » ou « Entreprise ».
- Le statut est maintenant affiché aussi sur les bons de livraison (BL).
- Aide mise à jour.
- Version et cache service worker mis à jour.

## Contrôles effectués
- `node --check` sur tous les fichiers JavaScript et le service worker.
- Génération de PDF de test pour facture commerciale, devis et BL avec `typeEntreprise: auto-entrepreneur`.
- Vérification du texte PDF avec `pdftotext` : « Auto-entrepreneur » apparaît dans les trois documents.
- Aucune migration SQL.

## Limite
Les documents déjà créés avant ce correctif conservent leur instantané historique. Le statut sera correct sur les nouveaux documents créés après mise à jour. Pour les anciens documents, il faut les rééditer/mettre à jour selon les règles de l'application, sans modifier une pièce officielle déjà émise.
