import { BrowserRouter, Outlet, Route, Routes, useLocation, useSearchParams } from"react-router-dom";
import React, { Suspense } from"react";
import { FullPageLoading, OfficeOpening, RouteLoading } from '../components/loading/RouteLoading';
import ProtectedRoute from"./ProtectedRoute";
import PublicOnlyRoute from"./PublicOnlyRoute";
import AuthLayout from '../pages/auth/AuthLayout';

const CaseDetails = React.lazy(() => import("../pages/cases/CaseDetails"));

const Layout = React.lazy(() => import("../layout/Layout"));
const SignUp = React.lazy(() => import("../pages/auth/SignUp"));
const Login = React.lazy(() => import("../pages/auth/Login"));
const ForgotPassword = React.lazy(() => import("../pages/auth/ForgotPassword"));
const VerifyPhone = React.lazy(() => import("../pages/auth/VerifyPhone"));
const PrivacyPolicy = React.lazy(() => import("../pages/auth/PrivacyPolicy"));
const TermsConditions = React.lazy(() => import("../pages/auth/TermsConditions"));
const Home = React.lazy(() => import("../pages/home/Home"));
const Cases = React.lazy(() => import("../pages/cases/Cases"));
const Clients = React.lazy(() => import("../pages/clients/Clients"));
const ClientDetails = React.lazy(() => import("../pages/clients/ClientDetails"));
const Documents = React.lazy(() => import("../pages/Documents/Documents"));
const LegalContractsList = React.lazy(() => import("../pages/legalContracts/LegalContractsList"));
const AddNewContractsForm = React.lazy(() => import("../pages/legalContracts/AddNewContractsForm"));
const ContractDetails = React.lazy(() => import("../pages/legalContracts/ContractDetails"));
const Chat = React.lazy(() => import("../pages/chat/Chat"));
const Settings = React.lazy(() => import("../pages/settings/Settings"));
const DocumentSelection = React.lazy(() => import("../pages/cases/subPagesCases/analysis/DocumentSelection"));
const WorkflowSnapshotPreview = React.lazy(() => import("../pages/cases/subPagesCases/analysis/WorkflowSnapshotPreview"));
const DefenseMemoPage = React.lazy(() => import("../pages/cases/subPagesCases/analysis/defenseMemoPage/DefenseMemoPage"));
const PreparingStatementOfClaims = React.lazy(() => import("../pages/cases/subPagesCases/analysis/preparingStatementOfClaims/PreparingStatementOfClaims"));
const AgendaPage = React.lazy(() => import("../pages/agenda/AgendaPage"));
const Subscription = React.lazy(() => import("../pages/subscription/Subscription"));
const AppealBriefPage = React.lazy(() => import("../pages/cases/subPagesCases/analysis/appealBrief/AppealBriefPage"));
const AdminComplaintPage = React.lazy(() => import("../pages/cases/subPagesCases/analysis/adminComplaint/AdminComplaintPage"));
const RulingAnalysisPage = React.lazy(() => import("../pages/cases/subPagesCases/analysis/rulingAnalysis/RulingAnalysisPage"));
const LegalWarningPage = React.lazy(() => import("../pages/cases/subPagesCases/analysis/legalWarning/LegalWarningPage"));
const ExecRequestPage = React.lazy(() => import("../pages/cases/subPagesCases/analysis/execRequest/ExecRequestPage"));
const LegalLibrary = React.lazy(() => import("../pages/legalLibrary/LegalLibrary"));
const InheritanceCalculator = React.lazy(() => import("../pages/legalLibrary/InheritanceCalculator"));
const CourtFeesCalculator = React.lazy(() => import("../pages/legalLibrary/CourtFeesCalculator"));
const PowerOfAttorneysPage = React.lazy(() => import("../pages/legalLibrary/PowerOfAttorneysPage"));
const InternalRegulationsPage = React.lazy(() => import("../pages/legalLibrary/InternalRegulationsPage"));
const ProcessServerPapersPage = React.lazy(() => import("../pages/processServerPapers/ProcessServerPapersPage"));
const NotFoundPage = React.lazy(() => import("../components/notFound/NotFoundPage"));

const SkeletonPreview = React.lazy(() => import("../pages/dev/SkeletonPreview"));

function WorkflowDocumentOutlet() {
 const { pathname } = useLocation();
 const [searchParams] = useSearchParams();
 const snapshotId = searchParams.get('snapshot');
 if (snapshotId === null) return <Outlet />;
 if (searchParams.get('editable') === '1') return <Outlet key={pathname + '?snapshot=' + snapshotId} />;
 return <WorkflowSnapshotPreview key={pathname + '?' + snapshotId} snapshotId={snapshotId} />;
}

const AppRouter = () => {
 React.useLayoutEffect(() => {
   document.documentElement.removeAttribute('data-office-starting');
   document.documentElement.removeAttribute('data-account-starting');
 }, []);

 return (
 <BrowserRouter>
 <Suspense fallback={<FullPageLoading />}>
 <Routes>
 <Route element={<PublicOnlyRoute />}>
 <Route path="/auth">
  <Route element={<AuthLayout variant="signup" />}>
   <Route index element={<Suspense fallback={<RouteLoading />}><SignUp /></Suspense>} />
   <Route path="sign-up" element={<Suspense fallback={<RouteLoading />}><SignUp /></Suspense>} />
  </Route>
  <Route element={<AuthLayout variant="login" />}>
   <Route path="login" element={<Suspense fallback={<RouteLoading />}><Login /></Suspense>} />
  </Route>
  <Route element={<AuthLayout variant="recovery" />}>
   <Route path="verify-phone" element={<Suspense fallback={<RouteLoading />}><VerifyPhone /></Suspense>} />
   <Route path="forgot-password" element={<Suspense fallback={<RouteLoading />}><ForgotPassword /></Suspense>} />
  </Route>
 </Route>
 <Route path="/privacy-policy" element={<Suspense fallback={<FullPageLoading />}><PrivacyPolicy /></Suspense>} />
 <Route path="/terms-conditions" element={<Suspense fallback={<FullPageLoading />}><TermsConditions /></Suspense>} />
 </Route>

 {/* Dev-only skeleton preview for Boneyard CLI */}
 {import.meta.env.DEV && (
 <Route path="/dev/skeletons" element={<Suspense fallback={<FullPageLoading />}><SkeletonPreview /></Suspense>} />
 )}

 <Route element={<ProtectedRoute />}>
 <Route element={<Suspense fallback={<OfficeOpening />}><Layout /></Suspense>}>
 <Route path="/" element={<Suspense fallback={<RouteLoading />}><Home /></Suspense>} />
 <Route path="/cases" element={<Suspense fallback={<RouteLoading />}><Cases /></Suspense>} />
 <Route path="/cases/:id" element={<Suspense fallback={<RouteLoading />}><CaseDetails /></Suspense>} />
 <Route path="/cases/:id/document-selection" element={<Suspense fallback={<RouteLoading />}><DocumentSelection /></Suspense>} />
 <Route element={<WorkflowDocumentOutlet />}>
 <Route path="/cases/:id/document-selection/defense-memo" element={<Suspense fallback={<RouteLoading />}><DefenseMemoPage /></Suspense>} />
 <Route path="/cases/:id/document-selection/preparing-statement-of-claims" element={<Suspense fallback={<RouteLoading />}><PreparingStatementOfClaims /></Suspense>} />
 <Route path="/cases/:id/document-selection/appeal-brief" element={<Suspense fallback={<RouteLoading />}><AppealBriefPage /></Suspense>} />
 <Route path="/cases/:id/document-selection/admin-complaint" element={<Suspense fallback={<RouteLoading />}><AdminComplaintPage /></Suspense>} />
 <Route path="/cases/:id/document-selection/ruling-analysis" element={<Suspense fallback={<RouteLoading />}><RulingAnalysisPage /></Suspense>} />
 <Route path="/cases/:id/document-selection/legal-warning" element={<Suspense fallback={<RouteLoading />}><LegalWarningPage /></Suspense>} />
 <Route path="/cases/:id/document-selection/exec-request" element={<Suspense fallback={<RouteLoading />}><ExecRequestPage /></Suspense>} />
 </Route>

 <Route path="/clients" element={<Suspense fallback={<RouteLoading />}><Clients /></Suspense>} />
 <Route path="/clients/:id" element={<Suspense fallback={<RouteLoading />}><ClientDetails /></Suspense>} />

 <Route path="/documents" element={<Suspense fallback={<RouteLoading />}><Documents /></Suspense>} />

 <Route path="/legal-contracts" element={<Suspense fallback={<RouteLoading />}><LegalContractsList /></Suspense>} />
 <Route path="/legal-contracts/new" element={<Suspense fallback={<RouteLoading />}><AddNewContractsForm /></Suspense>} />
 <Route path="/legal-contracts/:id" element={<Suspense fallback={<RouteLoading />}><ContractDetails /></Suspense>} />

 <Route path="/legal-library" element={<Suspense fallback={<RouteLoading />}><LegalLibrary /></Suspense>} />
 <Route path="/legal-library/inheritance" element={<Suspense fallback={<RouteLoading />}><InheritanceCalculator /></Suspense>} />
 <Route path="/legal-library/court-fees" element={<Suspense fallback={<RouteLoading />}><CourtFeesCalculator /></Suspense>} />
 <Route path="/legal-library/power-of-attorneys" element={<Suspense fallback={<RouteLoading />}><PowerOfAttorneysPage /></Suspense>} />
 <Route path="/legal-library/internal-regulations" element={<Suspense fallback={<RouteLoading />}><InternalRegulationsPage /></Suspense>} />
 <Route path="/process-server-papers" element={<Suspense fallback={<RouteLoading />}><ProcessServerPapersPage /></Suspense>} />

 <Route path="/agenda" element={<Suspense fallback={<RouteLoading />}><AgendaPage /></Suspense>} />
 <Route path="/agenda/:id" element={<Suspense fallback={<RouteLoading />}><AgendaPage /></Suspense>} />

 <Route path="/chat" element={<Suspense fallback={<RouteLoading />}><Chat /></Suspense>} />

 <Route path="/settings" element={<Suspense fallback={<RouteLoading />}><Settings /></Suspense>} />

 <Route path="/subscription" element={<Suspense fallback={<RouteLoading />}><Subscription /></Suspense>} />

 <Route path="*" element={<Suspense fallback={<RouteLoading />}><NotFoundPage /></Suspense>} />
 </Route>
 </Route>

 </Routes>
 </Suspense>
 </BrowserRouter>
 );
};

export default AppRouter;
