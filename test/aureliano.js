/** A whole Aureliano file around what goes in its spec. */
export const file = (spec = '', name = 'test', kind = 'Preset') => `apiVersion: aureliano/v1\nkind: ${kind}\nmetadata:\n  name: ${name}\nspec:\n${spec.replace(/^(?=.)/gm, '  ')}`;
