import { OfficeHeader } from '../office/OfficeUI';
import { useLocation } from 'react-router-dom';

const trails:Record<string,string>={cases:'القضايا والمستندات',documents:'المكتب　 /　المستندات',clients:'الموكلون والمتابعة',agenda:'المكتب　 /　المواعيد','process-server-papers':'الموكلون والمتابعة','legal-library':'أدوات المكتب',settings:'الحساب والدخول',subscription:'الحساب والدخول',chat:'المكتب　 /　المساعد القانوني'};

export default function HeadTitle({title}:{title:string}) {
  const page=useLocation().pathname.split('/')[1];
  return <OfficeHeader title={title} trail={trails[page]}/>;
}
