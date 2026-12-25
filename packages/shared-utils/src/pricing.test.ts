import { it, expect } from 'vitest';
import { benefits, estimate } from './pricing';

it('counts only unanalysed selected defenses on resume and excludes optional fact checks', () => {
  expect(estimate('defense-memo', 4)).toEqual({generation:4, defenses:4, review:1, total:9});
  expect(estimate('defense-memo', 4, {outputs:{1:{},2:{}},pendingDefenses:1}).total).toBe(4);
  expect(estimate('defense-memo', 4, {outputs:{5:'saved'},reviewed:true}).total).toBe(0);
});
it('does not charge for party confirmation or local assembly', () => {
  expect(estimate('preparing-statement-of-claims',0,{outputs:{1:{},2:{},3:{},5:{},6:{}}}).total).toBe(1);
});
it('removes legacy generated quotas without losing negotiated benefits', () => {
  expect(benefits('٣ دعاوى (٥ نقاط لكل مرة),2 مذكرة (نقطتان لكل مرة), 10 ملفات, دعم')).toEqual(['10 ملفات','دعم']);
});
it('never quotes a post-completion review for an existing draft', () => {
  expect(estimate('appeal-brief', 0, { outputs: { 6: 'saved' } }).total).toBe(0);
  expect(estimate('preparing-statement-of-claims', 0, { outputs: { 7: 'saved' } }).total).toBe(0);
});
