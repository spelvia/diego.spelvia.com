/** A whole Pandora file around what goes in its spec. */
export const file = (spec = '', name = 'test') => `apiVersion: pandora/v1\nkind: Preset\nmetadata:\n  name: ${name}\nspec:\n${spec.replace(/^(?=.)/gm, '  ')}`;
