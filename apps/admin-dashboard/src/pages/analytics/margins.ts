export type PlanSales = {id:number;name:string;product:string;revenue:number;buyers:number;points:number};
export function margins(plans:PlanSales[], usd:number, input:string) {
  const value = input.trim().replace(/[٠-٩]/g, d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[٫,]/,'.');
  const rate = /^\d{1,7}(\.\d{1,6})?$/.test(value) ? Number(value) : 0;
  const cost = usd === 0 ? 0 : rate > 0 ? Math.round(usd*rate*100) : null;
  const total = plans.reduce((n,p)=>n+Math.round(p.revenue*100),0);
  const points = plans.reduce((n,p)=>n+p.points,0);
  let used=0, previous=0;
  // Round cumulative shares so the displayed costs add up to the cent.
  const rows=plans.map(plan=>{
    used+=plan.points;
    const cumulative=cost!=null && points ? Math.round(cost*used/points) : 0;
    const allocated=plan.product==='Office'||usd===0 ? 0 : cost==null || !points ? null : (cumulative-previous)/100;
    previous=cumulative;
    return {...plan,allocated,margin:allocated==null ? null : Math.round((plan.revenue-allocated)*100)/100};
  });
  return {rows,total:total/100,margin:cost==null ? null : (total-cost)/100,unallocated:!points && usd>0};
}
