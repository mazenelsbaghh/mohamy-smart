import { OfficeButton, OfficePlaceholder } from '@mohamy/shared-ui/office';
import { useEffect, useState } from 'react';
import { useAppDispatch, useAppSelector } from '../../hooks/reduxHooks';
import { fetchAiModelConfig } from '../../redux/aiModelConfig/thunk/fetchAiModelConfig';
import { updateAiModelConfig } from '../../redux/aiModelConfig/thunk/updateAiModelConfig';
import { clearAiModelConfigError } from '../../redux/aiModelConfig/aiModelConfigSlice';
import { showSuccessToast, showErrorToast } from '../../utils/toastHelpers';
import type { AiStageModelConfig } from '../../types';
import { OpenAiConnection, type OpenAiStatus } from './OpenAiConnection';
import './AiModelSettings.css';

const gemini = [
  ['gemini-3.5-flash', 'Gemini 3.5 Flash'],
  ['gemini-3-flash-preview', 'Gemini 3 Flash'],
  ['gemini-3.1-flash-lite-preview', 'Gemini 3.1 Flash Lite'],
  ['gemini-3.1-pro-preview', 'Gemini 3.1 Pro'],
];

export default function AiModelSettings() {
  const dispatch = useAppDispatch();
  const { configs, isLoading, error } = useAppSelector(state => state.aiModelConfig);
  const [changes, setChanges] = useState<Record<number, string>>({});
  const [status, setStatus] = useState<OpenAiStatus>();

  useEffect(() => { void dispatch(fetchAiModelConfig()); }, [dispatch]);
  useEffect(() => {
    if (error) {
      showErrorToast(error);
      dispatch(clearAiModelConfigError());
    }
  }, [error, dispatch]);

  const groups = new Map<string, AiStageModelConfig[]>();
  const available = new Set([...gemini.map(([id]) => id), ...(status?.models ?? [])]);
  for (const config of configs) {
    if (config.stepType === 13) continue; // Merged into step 12.
    if (!groups.has(config.category)) groups.set(config.category, []);
    groups.get(config.category)!.push(config);
  }
  const updates = configs.filter(c => changes[c.stepType] && changes[c.stepType] !== c.modelIdentifier)
    .map(({ stepType }) => ({ stepType, modelIdentifier: changes[stepType] }));
  const invalid = updates.some(item => !available.has(item.modelIdentifier));

  async function save() {
    if (invalid || !updates.length || isLoading) return;
    const result = await dispatch(updateAiModelConfig({ configs: updates }));
    if (updateAiModelConfig.fulfilled.match(result)) {
      setChanges({});
      showSuccessToast('تم حفظ نماذج المراحل');
    }
  }

  return <div className="ai-model-settings" dir="rtl">
    <OpenAiConnection status={status} onUpdate={setStatus} disabled={isLoading} />
    <div className="model-title-row stage-model-heading">
      <h2>نماذج المراحل والخطوات</h2>
      <OfficeButton disabled={!updates.length || invalid || isLoading} onClick={save}>
        {isLoading && configs.length ? 'جارٍ الحفظ…' : 'حفظ إعدادات المراحل'}
      </OfficeButton>
    </div>
    <p>اختر نموذجًا لكل خطوة. تحديث القائمة لا يغيّر اختياراتك. عند اختيار OpenAI تُرسل بيانات الخطوة إليه للتنفيذ.</p>
    {invalid && <p role="alert">اختر بديلًا للنماذج غير المتاحة أو أعد الاختيار المحفوظ قبل الحفظ.</p>}
    {isLoading && !configs.length && <OfficePlaceholder label="تحميل إعدادات النماذج" />}
    {!isLoading && !configs.length && <OfficeButton secondary onClick={() => void dispatch(fetchAiModelConfig())}>
      إعادة تحميل المراحل
    </OfficeButton>}
    {[...groups].map(([category, stages]) => <section key={category} className="model-group">
      <h3>{category}</h3>
      {stages.map(({ stepType, displayName, modelIdentifier }) => {
        const selected = changes[stepType] || modelIdentifier;
        const missing = !available.has(selected);
        return <div className="stage-model-row" key={stepType}>
          <label htmlFor={'stage-' + stepType}>{displayName}
            {selected !== modelIdentifier && <small>تغيير غير محفوظ</small>}
          </label>
          <div>
            <select id={'stage-' + stepType} dir="ltr" value={selected} disabled={isLoading}
              onChange={event => {
                const value = event.target.value;
                setChanges(previous => ({ ...previous, [stepType]: value }));
              }}>
              {!available.has(modelIdentifier) && <option value={modelIdentifier}>{modelIdentifier}</option>}
              {missing && selected !== modelIdentifier && <option disabled value={selected}>{selected}</option>}
              <optgroup label="Google Gemini">
                {gemini.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </optgroup>
              {!!status?.models.length && <optgroup label="OpenAI">
                {status.models.map(id => <option key={id} value={id}>{id}</option>)}
              </optgroup>}
            </select>
            {status && missing && <small>النموذج غير متاح في القائمة الحالية</small>}
          </div>
        </div>;
      })}
    </section>)}
  </div>;
}
