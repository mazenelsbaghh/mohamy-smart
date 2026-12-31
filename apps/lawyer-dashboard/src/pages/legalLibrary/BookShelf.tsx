import { ArrowLeft } from 'lucide-react';
import { useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { lawPath, type Book } from './lawLibrary';
import './BookShelf.css';

const spines = ['#213c32', '#6e2f28', '#2d3a4d', '#54451f', '#3d5a45', '#7a4a1c', '#46324a', '#284b52', '#5a2f45'];
const heights = [232, 206, 222, 214, 226, 198, 204, 190, 210];

/** The codes a lawyer opens daily. A thicker spine has more articles. */
export default function BookShelf({ books }: { books: Book[] }) {
  const [open, setOpen] = useState(0);
  const book = books[open] ?? books[0];
  if (!book) return null;
  return <section className="law-shelf" aria-labelledby="law-shelf-title">
    <h2 id="law-shelf-title">القوانين</h2>
    <div className="law-books">
      {books.map((item, index) => <button type="button" key={item.id} aria-pressed={item === book} onClick={() => setOpen(index)}
        aria-label={`${item.name}، ${item.size.toLocaleString('ar-EG')} مادة`}
        style={{ '--spine': spines[index % spines.length], '--tall': heights[index % heights.length] + 'px', '--thick': Math.round(44 + item.size / 22) + 'px' } as CSSProperties}>
        <span>{item.name}</span>
      </button>)}
    </div>
    <div className="law-cover" aria-live="polite">
      <div><h3>{book.title}</h3><p>{book.size.toLocaleString('ar-EG')} مادة في المكتبة</p></div>
      <Link className="office-primary" to={lawPath(book.id)}>افتح القانون <ArrowLeft size={18} aria-hidden /></Link>
    </div>
  </section>;
}
