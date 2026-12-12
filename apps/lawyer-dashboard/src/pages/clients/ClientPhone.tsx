import { Phone } from 'lucide-react';
import { clientSearchDirection, compactClientPhone } from './clientSearch';
import './ClientPhone.css';

export function ClientPhone({ phone }: { phone?: string | null }) {
 if (!phone || !clientSearchDirection(phone)) return <bdi>{phone || '—'}</bdi>;
 return <a className="client-phone" href={'tel:' + compactClientPhone(phone)}>
   <Phone size={15} aria-hidden/><bdi className="office-phone-number" dir="ltr">{phone}</bdi>
 </a>;
}
