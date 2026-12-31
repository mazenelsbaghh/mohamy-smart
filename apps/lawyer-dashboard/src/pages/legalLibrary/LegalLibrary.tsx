import { ArrowLeft, BadgeCheck, BookOpen, Calculator, Files, Gavel, Landmark, LibraryBig, ScrollText } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { OfficeHeader, OfficeSearch } from '../../components/office/OfficeUI';
import { useOfficeData } from '../../hooks/useOfficeData';
import usePageTitle from '../../hooks/usePageTitle';
import { normalizeCaseSearchText } from '../cases/caseSearch';
import AskLibrary from './AskLibrary';
import BookShelf from './BookShelf';
import type { Book, LibraryList } from './lawLibrary';
import './LegalLibrary.css';

const everything = [
  { title: 'كل القوانين', icon: LibraryBig, description: 'القوانين والقرارات واللوائح السارية، كل قانون بمواده', route: '/legal-library/laws' },
  { title: 'كل الأحكام', icon: Gavel, description: 'أحكام النقض والدستورية العليا والإدارية العليا', route: '/legal-library/rulings' },
];

const officeTools = [
  {
    title: 'التوكيلات', icon: BadgeCheck,
    description: 'ابحث عن توكيل موكل',
    route: '/legal-library/power-of-attorneys',
  },
  {
    title: 'اللوائح الداخلية', icon: BookOpen,
    description: 'افتح لائحة المكتب',
    route: '/legal-library/internal-regulations',
  },
  {
    title: 'أوراق المحضرين', icon: Files,
    description: 'تابع الإعلان والتنفيذ',
    route: '/process-server-papers',
  },
  {
    title: 'حاسبة المواريث', icon: ScrollText,
    description: 'احسب توزيع التركة',
    route: '/legal-library/inheritance',
  },
];

const courtFees = {
  title: 'حاسبة الرسوم القضائية', icon: Landmark,
  description: 'قدّر الرسوم حسب نوع الدعوى',
  route: '/legal-library/court-fees',
};

const searchableTools = [...officeTools, courtFees].map(tool => ({
  ...tool,
  searchText: normalizeCaseSearchText(`${tool.title} ${tool.description}`),
}));

export default function LegalLibrary() {
  usePageTitle('المكتبة القانونية');
  const navigate = useNavigate();
  // Empty where the library is not installed.
  const books = useOfficeData<LibraryList<Book>>('library/shelf', 0)?.data?.items ?? [];
  const [query, setQuery] = useState('');

  const search = normalizeCaseSearchText(query);
  const terms = search.split(' ');
  const tools = search
    ? searchableTools.filter(tool => terms.every(term => tool.searchText.includes(term)))
    : searchableTools;

  return (
    <section className="legal-library office-reference-frame">
      <OfficeHeader title="المكتبة القانونية" trail="أدوات المكتب" />
      {books.length > 0 && <><AskLibrary />
        <section className="office-library-section library-all"><div className="office-library-grid">
          {everything.map(item => <Link to={item.route} key={item.route} className="office-library-tool">
            <item.icon size={27} strokeWidth={1.6} aria-hidden/>
            <div><h3>{item.title}</h3><p>{item.description}</p></div>
            <ArrowLeft size={18} aria-hidden/>
          </Link>)}
        </div></section>
        <BookShelf books={books} /></>}
      <form role="search" onSubmit={event => {
        event.preventDefault();
        if (search && tools.length === 1) void navigate(tools[0].route);
      }}>
        <OfficeSearch label="ابحث عن أداة في المكتبة" value={query} onChange={setQuery} />
      </form>
      <section className="office-library">
        {tools.length ? ['إدارة الملفات والمتابعة', 'الحاسبات'].map((group, index) => {
          const matching = tools.filter(tool => tool.title.startsWith('حاسبة') === (index === 1));
          return matching.length > 0 && <section className="office-library-section" data-calculators={index === 1} key={group}>
          <h2>{index === 1 && <Calculator aria-hidden size={23}/>}{group}</h2>
          <div className="office-library-grid">
            {matching.map(tool => (
              <Link to={tool.route} key={tool.route} className="office-library-tool">
                <tool.icon size={27} strokeWidth={1.6} aria-hidden/>
                <div><h3>{tool.title}</h3><p>{tool.description}</p></div>
                <ArrowLeft size={18} aria-hidden/>
              </Link>
            ))}
          </div>
          </section>;
        }) : <p className="office-library-empty" role="status">لا توجد أداة مطابقة.</p>}
      </section>
    </section>
  );
}
