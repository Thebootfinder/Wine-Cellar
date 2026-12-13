# Ma Cave 🍷

Application web, pensée pour le téléphone, pour suivre les bouteilles d'une cave rangées dans des grilles et des casiers.

## Fonctionnalités

- **Caves** : créer plusieurs caves, chacune composée de rangements (grilles ou casiers) de taille libre (rangées × bouteilles par rangée), réordonnables.
- **Vue visuelle** : chaque rangement est une matrice de pastilles, une par bouteille, colorée selon le type (rouge, blanc, rosé, effervescent, moelleux, autre) avec le millésime (ou « ? ») et les étoiles. Demi-bouteilles et magnums sont signalés.
- **Ajouter** : toucher une place libre. Possibilité d'ajouter plusieurs bouteilles identiques d'un coup, et pré-remplissage à partir d'un vin déjà connu.
- **Fiche bouteille** : appellation, millésime, domaine, cépage, couleur, format, note (1 à 3 ★), accords mets, notes libres.
- **Déplacer** (échange si la place est occupée), **dupliquer**, **modifier**.
- **Retirer** une bouteille (bue, offerte, cassée…) avec un commentaire de dégustation : elle part dans l'**historique**, d'où elle peut être remise en cave.
- **Stock** : recherche plein texte (nom, millésime, accord, rangement…), filtres par couleur, tri par nom / millésime / note / quantité.
- **Sauvegarde** : export / import JSON depuis les Réglages.
- **Carnet** : un bouton charge en option la cave transcrite depuis le carnet manuscrit (`carnet.js`). Les millésimes peu lisibles sont marqués « à vérifier ».

## Technique

HTML / CSS / JavaScript sans dépendance ni étape de build. Les données sont stockées dans le navigateur (`localStorage`) du téléphone. L'app est installable sur l'écran d'accueil (PWA) et fonctionne hors connexion.

Lancer en local :

```sh
python3 -m http.server 8000
# puis ouvrir http://localhost:8000
```

Pour l'utiliser sur le téléphone, il suffit d'héberger ces fichiers statiques (Vercel, Netlify, GitHub Pages…).
