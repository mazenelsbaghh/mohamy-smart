import { Link } from 'react-router-dom';
import { AiPointCostBadge } from '../../components/aiPoints';
import { insufficientContractPoints } from '../../redux/legalContracts/legalContractsSlice';

export function ContractCost() {
  return <AiPointCostBadge pointCost={1} />;
}

export function ContractDraftError({ message }: { message: string }) {
  return <p className="office-contract-submit-error" role="alert">
    {message}
    {message === insufficientContractPoints && <> <Link className="office-link" to="/subscription">عرض الباقات والرصيد</Link></>}
  </p>;
}
