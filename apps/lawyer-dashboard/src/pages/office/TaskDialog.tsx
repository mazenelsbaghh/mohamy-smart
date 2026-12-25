import { useOfficeAccess } from './useOfficeAccess';
import { AccessNotice } from './OfficeAccessProvider';
import { useState } from 'react';
import { sileo } from 'sileo';
import api from '../../APIs/api';
import { OfficeButton } from '../../components/office/OfficeUI';
import { OfficeRecordPicker, type OfficeOption } from '../../components/forms/OfficeRecordPicker';
import FormModal from '../../components/ui/form/FormModal';
import { cairoDay } from './officeQueue';

export type TaskSeed = { title?: string; file?: OfficeOption };

export default function TaskDialog({ seed, onClose, onSaved }: { seed: TaskSeed; onClose: () => void; onSaved: () => void }) {
  const { canWrite } = useOfficeAccess();
  const [title, setTitle] = useState(seed.title ?? '');
  const [file, setFile] = useState(seed.file ?? null);
  const [date, setDate] = useState(() => cairoDay(new Date()));
  const [isDeadline, mark] = useState(false);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  return <FormModal isOpen appearance="office" title="إضافة مهمة" isDismissable={false} onClose={() => !saving && onClose()}>
    <form className="office-task-form" onSubmit={async event => {
      event.preventDefault();
        if (!canWrite) return;
      if (!title.trim() || !date || saving) return;
      setError(false);
      setSaving(true);
      try {
        await api.post('/office/tasks', { title: title.trim(), date, notes, isDeadline, caseId: file?.id ?? null });
        sileo.success({ title: 'تمت إضافة المهمة لمتابعة المكتب' });
        onSaved();
      } catch { setError(true); }
      finally { setSaving(false); }
    }}>
      <label className="office-field">المطلوب
        <input required maxLength={180} value={title} onChange={e => setTitle(e.target.value)} placeholder="مثال، استلام أصل العقد من الموكل"/>
      </label>
      <label><input type="checkbox" checked={isDeadline} onChange={e => mark(e.target.checked)}/> ميعاد قانوني راجعت تاريخه بنفسي</label>
      <label className="office-field">{isDeadline ? 'آخر يوم للإجراء' : 'يوم المتابعة'}
        <input required type="date" value={date} onChange={e => setDate(e.target.value)}/>
      </label>
      {seed.file ? <p><strong>القضية</strong> · {seed.file.label}</p> :
        <OfficeRecordPicker label="القضية (اختياري)" value={file} onChange={setFile} resource="Case"/>}
      <label className="office-field">ملاحظات (اختياري)
        <textarea rows={2} maxLength={1000} value={notes} onChange={e => setNotes(e.target.value)}/>
      </label>
      {error && <p role="alert">تعذّر حفظ المهمة. راجع الاتصال والقضية المختارة وحاول تاني.</p>}
      <div className="flex gap-3">
        <AccessNotice/>
        <OfficeButton type="submit" disabled={!canWrite || saving || !title.trim() || !date}>{saving ? 'جارٍ الحفظ…' : 'حفظ المهمة'}</OfficeButton>
        <OfficeButton secondary disabled={saving} onClick={onClose}>إلغاء</OfficeButton>
      </div>
    </form>
  </FormModal>;
}
