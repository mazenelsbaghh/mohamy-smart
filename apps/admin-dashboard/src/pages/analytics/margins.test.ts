import {it,expect} from 'vitest';
import {margins} from './margins';
const plans=[1,2,3].map(id=>({id,name:'باقة',product:'AI',revenue:100,points:1,buyers:1}));
it('does not subtract dollars directly from Egyptian pounds or fabricate missing costs',()=>{
  expect(margins(plans,5,'').margin).toBeNull();
  expect(margins(plans,5,'-2').margin).toBeNull();
  expect(margins([{...plans[0],points:0}],1,'50').rows[0].margin).toBeNull();
});
it('allocates fractions once across AI plans while keeping office revenue separate',()=>{
  const result=margins([...plans,{...plans[0],id:4,points:0,product:'Office'}],1,'٥٠٫٥');
  expect(result.margin).toBe(349.5);
  expect(result.rows.map(r=>r.allocated)).toEqual([16.83,16.84,16.83,0]);
});
