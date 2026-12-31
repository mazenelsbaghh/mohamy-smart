import { createBrowserRouter, Outlet, Route, RouterProvider, Routes, useLocation, useRouteError, useSearchParams } from"react-router-dom";
import React, { Suspense } from"react";
import { AccountOpening, FullPageLoading, OfficeOpening, RouteLoading } from '../components/loading/RouteLoading';
import { useAppDispatch, useAppSelector } from '../hooks/reduxHooks';
import thunkLogout from '../redux/auth/thunk/thunkLogout';
import ProtectedRoute from"./ProtectedRoute";
import PublicOnlyRoute from"./PublicOnlyRoute";
import AuthLayout from '../pages/auth/AuthLayout';

const CaseDetails = React.lazy(() => import("../pages/cases/CaseDetails"));

const Layout = React.lazy(() => import("../layout/Layout"));
// Fetch just the requested public page while /auth/me is being checked.
function accountPage<T extends React.ComponentType>(path: string, load: () => Promise<{ default: T }>) {
  const current = window.location.pathname.toLowerCase().replace(/\/+$/, '');
  if (current === '/auth/' + path || (current === '/auth' && path === 'sign-up')) {
    void load().catch(() => { /* React.lazy handles chunk errors on render. */ });
  }
  return React.lazy(load);
}

const SignUp = accountPage('sign-up', () => import('../pages/auth/SignUp'));
const Login = accountPage('login', () => import('../pages/auth/Login'));
const ForgotPassword = accountPage('forgot-password', () => import('../pages/auth/ForgotPassword'));
const VerifyPhone = accountPage('verify-phone', () => import('../pages/auth/VerifyPhone'));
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
const OfficeBoardPage = React.lazy(() => import("../pages/office/OfficeBoardPage"));
const AgendaPage = React.lazy(() => import("../pages/agenda/AgendaPage"));
const Subscription = React.lazy(() => import("../pages/subscription/Subscription"));
const AppealBriefPage = React.lazy(() => import("../pages/cases/subPagesCases/analysis/appealBrief/AppealBriefPage"));
const AdminComplaintPage = React.lazy(() => import("../pages/cases/subPagesCases/analysis/adminComplaint/AdminComplaintPage"));
const RulingAnalysisPage = React.lazy(() => import("../pages/cases/subPagesCases/analysis/rulingAnalysis/RulingAnalysisPage"));
const LegalWarningPage = React.lazy(() => import("../pages/cases/subPagesCases/analysis/legalWarning/LegalWarningPage"));
const ExecRequestPage = React.lazy(() => import("../pages/cases/subPagesCases/analysis/execRequest/ExecRequestPage"));
const LegalLibrary = React.lazy(() => import("../pages/legalLibrary/LegalLibrary"));
const LawPage = React.lazy(() => import("../pages/legalLibrary/LawPage"));
const LibraryIndex = React.lazy(() => import("../pages/legalLibrary/LibraryIndex"));
const RulingPage = React.lazy(() => import("../pages/legalLibrary/RulingPage"));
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

const AppRoutes = () => {
 const logoutState = useAppSelector(state => state.auth.logoutState);
 const dispatch = useAppDispatch();
 return logoutState !== 'idle' ? (
   <AuthLayout variant="login">
     {logoutState === 'pending' ? <p role="status">جارٍ تسجيل الخروج…</p> : <>
       <p role="alert">تعذّر تأكيد تسجيل الخروج. تحقق من الاتصال وأعد المحاولة.</p>
       <button type="button" className="cta" onClick={() => dispatch(thunkLogout())}>إعادة محاولة تسجيل الخروج</button>
     </>}
   </AuthLayout>
 ) : <Suspense fallback={<FullPageLoading />}>
 <Routes>
 <Route element={<PublicOnlyRoute />}>
 <Route path="/auth" element={<Suspense fallback={<AccountOpening />}><Outlet /></Suspense>}>
  <Route element={<AuthLayout variant="signup" />}>
   <Route index element={<SignUp />} />
   <Route path="sign-up" element={<SignUp />} />
  </Route>
  <Route element={<AuthLayout variant="login" />}>
   <Route path="login" element={<Login />} />
  </Route>
  <Route element={<AuthLayout variant="recovery" />}>
   <Route path="verify-phone" element={<VerifyPhone />} />
   <Route path="forgot-password" element={<ForgotPassword />} />
  </Route>
 </Route>
 </Route>
 <Route path="/privacy-policy" element={<Suspense fallback={<FullPageLoading />}><PrivacyPolicy /></Suspense>} />
 <Route path="/terms-conditions" element={<Suspense fallback={<FullPageLoading />}><TermsConditions /></Suspense>} />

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
 <Route path="/legal-library/ask" element={<Suspense fallback={<RouteLoading />}><Chat library /></Suspense>} />
 <Route path="/legal-library/laws" element={<Suspense fallback={<RouteLoading />}><LibraryIndex /></Suspense>} />
 <Route path="/legal-library/rulings" element={<Suspense fallback={<RouteLoading />}><LibraryIndex rulings /></Suspense>} />
 <Route path="/legal-library/laws/:id" element={<Suspense fallback={<RouteLoading />}><LawPage /></Suspense>} />
 <Route path="/legal-library/rulings/:id" element={<Suspense fallback={<RouteLoading />}><RulingPage /></Suspense>} />
 <Route path="/legal-library/inheritance" element={<Suspense fallback={<RouteLoading />}><InheritanceCalculator /></Suspense>} />
 <Route path="/legal-library/court-fees" element={<Suspense fallback={<RouteLoading />}><CourtFeesCalculator /></Suspense>} />
 <Route path="/legal-library/power-of-attorneys" element={<Suspense fallback={<RouteLoading />}><PowerOfAttorneysPage /></Suspense>} />
 <Route path="/legal-library/internal-regulations" element={<Suspense fallback={<RouteLoading />}><InternalRegulationsPage /></Suspense>} />
 <Route path="/process-server-papers" element={<Suspense fallback={<RouteLoading />}><ProcessServerPapersPage /></Suspense>} />

 <Route path="/office" element={<Suspense fallback={<RouteLoading />}><OfficeBoardPage /></Suspense>} />
 <Route path="/agenda" element={<Suspense fallback={<RouteLoading />}><AgendaPage /></Suspense>} />
 <Route path="/agenda/:id" element={<Suspense fallback={<RouteLoading />}><AgendaPage /></Suspense>} />

 <Route path="/chat" element={<Suspense fallback={<RouteLoading />}><Chat /></Suspense>} />

 <Route path="/settings" element={<Suspense fallback={<RouteLoading />}><Settings /></Suspense>} />

 <Route path="/subscription" element={<Suspense fallback={<RouteLoading />}><Subscription /></Suspense>} />

 <Route path="*" element={<Suspense fallback={<RouteLoading />}><NotFoundPage /></Suspense>} />
 </Route>
 </Route>

 </Routes>
 </Suspense>;
};

// Hand render errors to the app's own error screen instead of the router's default one.
function RouteFailure(): never {
 throw useRouteError();
}

// A data router is what lets LeaveGuard hold back links and the back button while work is unsaved.
const router = createBrowserRouter([{ path: '*', element: <AppRoutes />, errorElement: <RouteFailure /> }]);

const AppRouter = () => <RouterProvider router={router} />;

export default AppRouter;
