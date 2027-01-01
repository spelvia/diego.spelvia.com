// The address for support. It is in no file of this repo: the build takes it from the environment
// variable SUPPORT_EMAIL. It ends up in HTML, so it has to be a plain address and nothing else.
export const PLACEHOLDER = 'support@example.com';

const PART = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
const ADDRESS = new RegExp(`^[a-z0-9]+(?:[._+-][a-z0-9]+)*@(?:${PART}\\.)+[a-z]{2,63}$`, 'i');

/** Production (SUPPORT_EMAIL_REQUIRED=1, see deploy.yml) needs the real one. Tests, forks and local work get a placeholder. */
export function supportEmail(env = process.env) {
  const given = env.SUPPORT_EMAIL ?? '', required = env.SUPPORT_EMAIL_REQUIRED === '1', where = 'On GitHub it is a repository variable: Settings, Secrets and variables, Actions, Variables.';
  if (!given && !required) return PLACEHOLDER;
  if (!given) throw new Error(`SUPPORT_EMAIL is not set, so the manual would have no address for support. ${where}`);
  if (given.length > 254 || !ADDRESS.test(given)) throw new Error(`SUPPORT_EMAIL is not a plain mail address like ${PLACEHOLDER}. ${where}`);
  if (required && /[@.]example\.(com|net|org)$/i.test(given)) throw new Error(`SUPPORT_EMAIL is still the placeholder. ${where}`);
  return given;
}
