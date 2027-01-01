// The address for support, as a link. It comes from the environment of the build: see support-email.mjs.
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';

export default function SupportEmail() {
  const { supportEmail } = useDocusaurusContext().siteConfig.customFields;
  return <a href={`mailto:${supportEmail}`}>{supportEmail}</a>;
}
