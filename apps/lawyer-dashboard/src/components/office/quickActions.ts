import { FolderPlus, UserPlus, CalendarPlus, FileSignature } from 'lucide-react';

export const quickActions = [
  { name: 'فتح قضية', icon: FolderPlus, url: '/documents' },
  { name: 'إضافة موكل', icon: UserPlus, url: '/clients?add=1' },
  { name: 'إضافة موعد', icon: CalendarPlus, url: '/agenda?add=1' },
  { name: 'صياغة عقد', icon: FileSignature, url: '/legal-contracts/new' },
];
