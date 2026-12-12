import { matchPath, useLocation } from'react-router-dom';
import PageGuidance from'./PageGuidance';
import { getGuidanceContent, type GuidanceKey } from'./guidanceContent';
import { guidanceRoutes } from'./guidanceRoutes';

const getGuidanceKeyForPath = (pathname: string): GuidanceKey => {
  const cleanPathname = pathname.length > 1 && pathname.endsWith('/')
    ? pathname.slice(0, -1)
    : pathname;

  const matchedRoute = guidanceRoutes.find((route) =>
    matchPath({ path: route.pattern, end: true }, cleanPathname)
  );

  return matchedRoute?.key ?? 'notFound';
};

const PageGuidanceRoute = () => {
 const { pathname } = useLocation();
 const content = getGuidanceContent(getGuidanceKeyForPath(pathname));

 return <PageGuidance key={pathname} autoOpen={false} content={content} className="page-guidance-route" />;
};

export default PageGuidanceRoute;
