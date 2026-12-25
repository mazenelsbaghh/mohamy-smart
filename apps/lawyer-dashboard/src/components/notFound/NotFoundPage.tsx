import usePageTitle from '../../hooks/usePageTitle';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';

export default function NotFoundPage() {
  usePageTitle('الصفحة غير موجودة');
  return (
    <section className="mx-auto flex min-h-[55vh] max-w-xl flex-col items-center justify-center gap-4 text-center">
      <h1 className="text-3xl font-extrabold text-[var(--office-text)]">الصفحة غير موجودة</h1>
      <p className="text-lg text-[var(--office-muted)]">راجع الرابط أو افتح الملف من القضايا أو الموكلين أو العقود.</p>
      <nav aria-label="الوصول للملفات" className="flex flex-wrap justify-center gap-x-6">
        <Link className="office-link min-h-11" to="/cases">القضايا</Link>
        <Link className="office-link min-h-11" to="/clients">الموكلون</Link>
        <Link className="office-link min-h-11" to="/legal-contracts">العقود</Link>
      </nav>
      <Link to="/" className="office-primary"><ArrowRight size={18} aria-hidden />العودة للرئيسية</Link>
    </section>
  );
}
