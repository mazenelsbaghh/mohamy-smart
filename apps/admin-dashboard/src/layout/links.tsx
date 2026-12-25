import { IoGrid, IoBarChart } from 'react-icons/io5';
import { FaUsers, FaEnvelope, FaRegAddressBook } from 'react-icons/fa';
import { FaSackDollar } from 'react-icons/fa6';
import { ImStatsDots } from 'react-icons/im';
import { VscSettings } from 'react-icons/vsc';

export const links = [
  { to: '/', label: 'الصفحة الرئيسية', icon: <IoGrid /> },
  { to: '/lawyers', label: 'المحامون', icon: <FaUsers /> },
  { to: '/subscriptions', label: 'إدارة الاشتراكات', icon: <FaSackDollar /> },
  { to: '/ai-usage', label: 'تكاليف الذكاء الاصطناعي', icon: <ImStatsDots /> },
  { to: '/subscriptions/account-messaging', label: 'المراسلات والأمان', icon: <FaEnvelope /> },
  { to: '/plans-and-review', label: 'الباقات والتقييمات', icon: <VscSettings /> },
  { to: '/contact-requests', label: 'طلبات التواصل', icon: <FaRegAddressBook /> },
  { to: '/analytics', label: 'تحليل الأداء', icon: <IoBarChart /> },
];
