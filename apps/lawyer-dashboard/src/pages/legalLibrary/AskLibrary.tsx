import { Send } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { OfficeButton } from '../../components/office/OfficeUI';
import './AskLibrary.css';

/** The question goes to the answer page, which sends it and keeps the conversation. */
export default function AskLibrary() {
  const [question, setQuestion] = useState('');
  const navigate = useNavigate();
  const ask = question.trim();
  return <form className="ask-library" onSubmit={event => {
    event.preventDefault();
    if (ask) navigate('/legal-library/ask', { state: { ask } });
  }}>
    <label htmlFor="ask-library-question">اسأل المكتبة</label>
    <textarea id="ask-library-question" rows={2} maxLength={1000} value={question} placeholder="اكتب سؤالك بأسلوبك، مثل: المستأجر رافض يسلم الشقة بعد انتهاء العقد"
      onChange={event => setQuestion(event.target.value)}
      onKeyDown={event => {
        if (!event.nativeEvent.isComposing && event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); }
      }} />
    <div>
      <p>الجواب من نصوص القوانين والأحكام في المكتبة، ومعه مصادره. أول ٥ ردود مجانًا مع المحادثة، ثم نقطة لكل رد.</p>
      <OfficeButton type="submit" icon={Send} disabled={!ask}>اسأل</OfficeButton>
    </div>
  </form>;
}
