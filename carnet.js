/* Transcription du carnet manuscrit (4 pages photographiées), proposée en option
 * depuis l'écran d'accueil ou les Réglages. L'écriture étant parfois difficile à
 * lire, les bouteilles douteuses portent la mention « à vérifier » dans leurs notes.
 *
 * Format d'une bouteille : [nom, millésime|null, couleur, étoiles, { domaine, cepage, pairing, notes, format }]
 * null dans une rangée = place vide. Une bouteille préfixée par « x: » est barrée
 * dans le carnet : elle va dans l'historique (bue).
 */
(function () {
  const V = 'à vérifier';
  const G = 'Grillades';

  const UNITS = [
    { name: 'Grille haut gauche', kind: 'grille', cols: 6, rows: [
      [['Ventoux', 2014, 'rouge', 2, { pairing: G }], ['Ventoux', 2014, 'rouge', 2, { pairing: G }],
       ['Pic Saint-Loup', 2011, 'rouge', 2, { pairing: G }], ['Pic Saint-Loup', 2021, 'rouge', 1, { domaine: 'Généreuse ?', pairing: G, notes: V }],
       ['Luberon', 2018, 'rouge', 1, { pairing: G }], ['Pays d\'Oc Merlot', 2016, 'rouge', 0, { cepage: 'Merlot' }]],
      [['Pic Saint-Loup', 2016, 'rouge', 2, { domaine: 'Lambrusques ?', notes: V }], ['Pauillac', 1988, 'rouge', 3],
       ['Haut-Médoc', 1997, 'rouge', 2], ['Pessac-Léognan', 2002, 'rouge', 3],
       ['Beaumes-de-Venise', 2013, 'rouge', 2, { notes: 'Côtes du Rhône Sud' }], ['Haut-Médoc', 1996, 'rouge', 2]],
    ]},
    { name: 'Grille haut droit', kind: 'grille', cols: 2, rows: [
      [['Listel Gris de Gris', null, 'rose', 1, { format: 'magnum' }], null],
    ]},
    { name: 'Grille sur casier', kind: 'grille', cols: 7, rows: [
      [['Margaux', 2009, 'rouge', 3], ['Chiroubles', 2013, 'rouge', 3], ['Corbières', 2016, 'rouge', 0, { domaine: 'Castelmaure' }],
       ['Crozes-Hermitage', 2014, 'rouge', 3], ['Bourgueil', 1998, 'rouge', 0, { notes: 'Qualité ? ' + V }], ['Moulin-à-Vent', 2000, 'rouge', 0],
       ['Anjou', null, 'rouge', 0, { notes: V }]],
      [['Languedoc', 2012, 'rouge', 0, { domaine: 'M. d\'Isnard ?', notes: V }], ['Languedoc', 2012, 'rouge', 0, { domaine: 'M. d\'Isnard ?', notes: V }],
       ['Sobio ?', 2018, 'rouge', 2, { notes: V }], ['Morgon', 2015, 'rouge', 1],
       ['Pinot Noir', 2005, 'rouge', 1, { cepage: 'Pinot noir', notes: 'Millésime ' + V }], ['Pinot Noir', 2005, 'rouge', 1, { cepage: 'Pinot noir', notes: 'Millésime ' + V }], null],
    ]},
    { name: 'Grille milieu', kind: 'grille', cols: 6, rows: [
      [['Viognier vendanges tardives', 2024, 'liquoreux', 3, { cepage: 'Viognier', pairing: 'Foie gras', notes: 'Moelleux' }],
       ['Côtes du Rhône ?', null, 'rouge', 0, { notes: V }], ['Bourgogne Chardonnay', 2024, 'blanc', 0, { cepage: 'Chardonnay', notes: 'Ordinaire' }],
       ['Riesling vieilles vignes', 2005, 'blanc', 2, { cepage: 'Riesling', notes: 'Note ' + V }],
       ['Muralhas Vinho Verde', 2020, 'blanc', 2, { notes: 'Portugal' }], null],
      [['Gewurztraminer AOP', null, 'blanc', 2, { cepage: 'Gewurztraminer' }], ['Gewurztraminer AOP', null, 'blanc', 2, { cepage: 'Gewurztraminer' }],
       ['Gewurztraminer AOP', null, 'blanc', 2, { cepage: 'Gewurztraminer' }], 'x:' + JSON.stringify(['Gewurztraminer AOP', null, 'blanc', 2, { cepage: 'Gewurztraminer' }]), null, null],
      [['Gewurztraminer Domaine', 2004, 'blanc', 3, { cepage: 'Gewurztraminer', notes: 'À boire' }], ['Gewurztraminer Domaine', 2004, 'blanc', 3, { cepage: 'Gewurztraminer', notes: 'À boire' }],
       ['Gewurztraminer Domaine', 2004, 'blanc', 3, { cepage: 'Gewurztraminer', notes: 'À boire' }], ['Gewurztraminer Domaine', 2004, 'blanc', 3, { cepage: 'Gewurztraminer', notes: 'À boire' }], null, null],
      [['Madiran', 2004, 'rouge', 2, { pairing: 'Confits ou magrets' }], ['Madiran', 2004, 'rouge', 2, { pairing: 'Confits ou magrets' }],
       ['Corbières', 2022, 'rouge', 1, { domaine: 'Castelmaure', pairing: G }], ['JdH ?', 2006, 'rouge', 0, { pairing: G, notes: V }],
       'x:' + JSON.stringify(['Montpeyroux', 2021, 'rouge', 1, { pairing: G }]), ['Montpeyroux Or', 2004, 'rouge', 1, { pairing: G }]],
      [['Terrasses du Larzac', 2015, 'rouge', 2, { domaine: 'Mas Brusses ?', pairing: G, notes: 'Millésime ' + V }],
       ['Terrasses du Larzac', 2005, 'rouge', 2, { domaine: 'Mas Brusses ?', pairing: G, notes: 'Millésime ' + V }], null,
       ['Château Gardiés', 2022, 'rouge', 2, { pairing: G }], ['Saint-Chinian', 1996, 'rouge', 1, { domaine: 'Villepassans', pairing: G }], null],
    ]},
    { name: 'Grille bas', kind: 'grille', cols: 6, rows: [
      [['Bourgogne', null, 'rouge', 0, { notes: 'S.E. — ' + V }], ['Gaillac', 2001, 'rouge', 0, { notes: 'Ordinaire' }],
       ['Graves', 2007, 'rouge', 3, { notes: 'Bordeaux' }], ['Cabernet Sauvignon', 1999, 'rouge', 0, { cepage: 'Cabernet Sauvignon' }], null, null],
      [['Muscadet', 2022, 'blanc', 0, { pairing: 'Poisson, fruits de mer' }], ['Muscadet', 2023, 'blanc', 0, { pairing: 'Poisson, fruits de mer', notes: 'S.E.' }],
       ['Muscadet', 2023, 'blanc', 0, { pairing: 'Poisson, fruits de mer' }], ['Muscadet', 2023, 'blanc', 0, { pairing: 'Poisson, fruits de mer' }], null, null],
      [['Jus de pomme', 2013, 'autre', 0], ['Jus de pomme', 2013, 'autre', 0], ['Cidre brut', null, 'autre', 0], ['Cidre', null, 'autre', 0],
       ['Cidre', null, 'autre', 0], ['Leffe', null, 'autre', 0, { notes: 'Bière' }]],
      [['Floc de Gascogne', null, 'liquoreux', 0, { notes: 'Apéritif' }], ['Crémant d\'Alsace', null, 'effervescent', 0], ['Crémant', null, 'effervescent', 0],
       ['Crémant de Bourgogne', null, 'effervescent', 0, { notes: V }], ['Mousseux brut', null, 'effervescent', 0], null],
      [['Crémant de Loire vieille cuvée', null, 'effervescent', 0], ['Clairette de Die', null, 'effervescent', 0], ['Pétillant framboise', null, 'effervescent', 0],
       ['Crémant de Loire', null, 'effervescent', 0], ['Pétillant sans alcool cassis', null, 'autre', 0], ['Crémant de Loire', null, 'effervescent', 0]],
    ]},
    { name: 'Casier Viognier / blancs', kind: 'casier', cols: 5, rows: [
      [['Viognier Ardèche', 2016, 'blanc', 0, { cepage: 'Viognier', notes: 'Sec, apéritif' }], ['Roussanne-Marsanne ?', 2023, 'blanc', 0, { notes: V }],
       ['Chitry ?', 2022, 'blanc', 0, { notes: V }], 'x:' + JSON.stringify(['Saint-Aubin ?', 2023, 'blanc', 0, { notes: V }]), null],
    ]},
    { name: 'Casier Chablis / Loire', kind: 'casier', cols: 6, rows: [
      [['Chablis vieilles vignes', 2006, 'blanc', 0], ['Sancerre', 2014, 'blanc', 0], ['Petit Chablis ?', 2020, 'blanc', 0, { notes: V }],
       ['Coteaux du Layon ?', 2010, 'liquoreux', 0, { notes: V }], ['Chablis', 2003, 'blanc', 0], ['Blanc ?', 1997, 'blanc', 0, { notes: V }]],
    ]},
    { name: 'Casier Viognier du Gard', kind: 'casier', cols: 5, rows: [
      ['x:' + JSON.stringify(['Viognier du Gard', null, 'blanc', 0, { cepage: 'Viognier', notes: 'Vin sec' }]), null, null, null, null],
      [['Viognier du Gard', 2022, 'blanc', 0, { cepage: 'Viognier', notes: 'Vin sec' }], ['Viognier du Gard', null, 'blanc', 0, { cepage: 'Viognier', notes: 'Vin sec' }],
       'x:' + JSON.stringify(['Viognier du Gard', null, 'blanc', 0, { cepage: 'Viognier' }]), 'x:' + JSON.stringify(['Viognier du Gard', null, 'blanc', 0, { cepage: 'Viognier' }]),
       'x:' + JSON.stringify(['Viognier du Gard', null, 'blanc', 0, { cepage: 'Viognier' }])],
    ]},
    { name: 'Casier Bourgogne', kind: 'casier', cols: 4, rows: [
      ['x:' + JSON.stringify(['Bourgogne', 2023, 'rouge', 0]), ['Bourgogne', null, 'rouge', 0], ['Bourgogne', null, 'rouge', 0], ['Bourgogne', null, 'rouge', 0]],
    ]},
    { name: 'Casier Champagnes', kind: 'casier', cols: 5, rows: [
      [['Champagne', null, 'effervescent', 0, { format: 'demi' }], ['Champagne', null, 'effervescent', 0, { format: 'demi' }],
       ['Champagne', null, 'effervescent', 0, { format: 'demi' }], ['Champagne demi-sec', null, 'effervescent', 0, { format: 'demi' }], null],
      [['Champagne', null, 'effervescent', 0], ['Champagne', null, 'effervescent', 0], ['Champagne', null, 'effervescent', 0],
       ['Champagne', null, 'effervescent', 0], ['Champagne', null, 'effervescent', 0]],
    ]},
    { name: 'Casier Rosés', kind: 'casier', cols: 4, rows: [
      [['Rosé', 2025, 'rose', 0, { notes: 'Nom ' + V }], ['Rosé', null, 'rose', 0, { notes: V }], ['Rosé Pinot Noir', 2011, 'rose', 0, { cepage: 'Pinot noir', notes: 'Millésime ' + V }],
       'x:' + JSON.stringify(['Rosé', null, 'rose', 0, { notes: V }])],
    ]},
    { name: 'Casier Pinot Alsace', kind: 'casier', cols: 4, rows: [
      [['Pinot d\'Alsace', 2018, 'blanc', 0], ['Pinot d\'Alsace', null, 'blanc', 0], null, null],
      [['Pinot d\'Alsace', null, 'blanc', 0], ['Pinot d\'Alsace', null, 'blanc', 0], ['Pinot d\'Alsace', null, 'blanc', 0], ['Pinot d\'Alsace', null, 'blanc', 0]],
    ]},
    { name: 'Casier Tariquet', kind: 'casier', cols: 4, rows: [
      [['Tariquet', 2019, 'blanc', 0, { notes: 'Millésime ' + V }], ['Tariquet', null, 'blanc', 0], ['Tariquet', null, 'blanc', 0], ['Tariquet', null, 'blanc', 0]],
    ]},
    { name: 'Casier Muscats', kind: 'casier', cols: 4, rows: [
      [null, ['Muscat', null, 'liquoreux', 0], null, null],
      [['Muscat', null, 'liquoreux', 0], ['Muscat', null, 'liquoreux', 0], ['Muscat', null, 'liquoreux', 0], ['Muscat', null, 'liquoreux', 0]],
    ]},
    { name: 'Casier libre', kind: 'casier', cols: 5, rows: [[null, null, null, null, null], [null, null, null, null, null]] },
  ];

  window.CARNET = function () {
    const uid = window.__uid;
    const now = new Date().toISOString();
    const cellar = { id: uid(), name: 'Ma cave', units: [] };
    const bottles = [], history = [];
    UNITS.forEach((def) => {
      const unit = { id: uid(), name: def.name, kind: def.kind, rows: def.rows.length, cols: def.cols };
      cellar.units.push(unit);
      def.rows.forEach((row, r) => row.forEach((cell, c) => {
        if (!cell) return;
        const gone = typeof cell === 'string';
        const [name, vintage, color, rating, extra] = gone ? JSON.parse(cell.slice(2)) : cell;
        const b = Object.assign({ id: uid(), unitId: unit.id, r, c, name, vintage, color, rating, format: 'bouteille',
          domaine: '', cepage: '', pairing: '', notes: '', addedAt: now }, extra || {});
        if (gone) history.push(Object.assign(b, { removedAt: now, reason: 'bue', removeNote: 'Barrée dans le carnet',
          fromCellar: cellar.name, fromUnit: unit.name, fromCellarId: cellar.id }));
        else bottles.push(b);
      }));
    });
    return { cellar, bottles, history };
  };
})();
