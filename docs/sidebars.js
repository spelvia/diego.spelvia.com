export default {
  docs: [
    'intro', 'start',
    { type: 'category', label: 'Editing', collapsed: false, items: ['edit/light-and-colour', 'edit/curves-mixer-grading', 'edit/presets', 'edit/masks', 'edit/heal', 'edit/crop-and-lens'] },
    { type: 'category', label: 'Many photos', collapsed: false, items: ['library/sorting', 'library/many-at-once'] },
    'export',
    { type: 'category', label: 'IDE mode', collapsed: false, items: ['ide/tour', 'ide/first-preset', 'ide/pipelines', 'ide/recipes', 'ide/reference'] },
    'settings', 'privacy', 'shortcuts', 'help',
  ],
};
