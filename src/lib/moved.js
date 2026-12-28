// The app moved from OLD to NEW. Photos and edits stay with the address they
// were made at, so the old one keeps working for a while and says so.
const OLD = 'pandora.frandika.com';
export const NEW = 'pandora.spelvia.com';
export const atOldAddress = (host = location.hostname) => host === OLD;
