import { AccountDocument, type AccountDocumentProps } from '@mohamy/shared-ui/office';
import { Link, useLocation } from 'react-router-dom';

export default function AuthLegalPage(props: AccountDocumentProps) {
  const { hash } = useLocation();
  return <AccountDocument {...props} hash={hash} Link={Link} support={import.meta.env.VITE_SUPPORT_WHATSAPP || '201289221056'} />;
}
