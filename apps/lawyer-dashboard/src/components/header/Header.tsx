import { useWorkflowCenter } from './useWorkflowCenter';
import { setAiPointBalance } from '../../redux/subscription/subscriptionSlice';
import { pointEvent } from '../../APIs/pointChanges';
import './Header.css';
import { useCallback, useEffect, useRef } from 'react';
import { HiSparkles } from 'react-icons/hi';
import { OfficeHeader, type OfficeHeaderProps } from '@mohamy/shared-ui/navigation';
import OfficeFinder from '../office/OfficeFinder';
import { Link, useLocation } from 'react-router-dom';
import { AiPointBalancePill } from '../aiPoints';
import { useAppDispatch, useAppSelector } from '../../hooks/reduxHooks';
import thunkGetAiPointBalance from '../../redux/subscription/thunk/thunkGetAiPointBalance';
import PageGuidanceRoute from '../guidance/PageGuidanceRoute';

const AI_POINT_BALANCE_REFRESH_INTERVAL_MS = 15 * 60 * 1000;

const Header = (props: OfficeHeaderProps) => {
    const home = useLocation().pathname === "/";
    const dispatch = useAppDispatch();
    const user = useAppSelector((state) => state.auth.user);
    const { aiPointBalance, aiPointBalanceLoading } = useAppSelector((state) => state.subscription);
    const suppressBalancePollingRef = useRef(false);

    useEffect(() => {
        suppressBalancePollingRef.current = false;
    }, [user?.userId]);

    const refreshAiPointBalance = useCallback(() => {
        if (!user || document.visibilityState === 'hidden' || suppressBalancePollingRef.current) return;

        void dispatch(thunkGetAiPointBalance({ silent: true }))
            .unwrap()
            .then(() => {
                suppressBalancePollingRef.current = false;
            })
            .catch(() => {
                suppressBalancePollingRef.current = true;
            });
    }, [dispatch, user]);

    useEffect(() => {
        if (!user || aiPointBalance || aiPointBalanceLoading === 'pending' || suppressBalancePollingRef.current) return;

        void dispatch(thunkGetAiPointBalance())
            .unwrap()
            .then(() => {
                suppressBalancePollingRef.current = false;
            })
            .catch(() => {
                suppressBalancePollingRef.current = true;
            });
    }, [dispatch, user, aiPointBalance, aiPointBalanceLoading]);

    useEffect(() => {
        if (!user) return;

        let disposed = false;
        let timer: number;
        const scheduleRefresh = () => {
            window.clearTimeout(timer);
            timer = window.setTimeout(() => {
                suppressBalancePollingRef.current = false;
                void dispatch(thunkGetAiPointBalance({ silent: true })).unwrap()
                    .then(balance => { if (!disposed) channel?.postMessage(balance); })
                    .catch(() => { /* The next focus event refreshes the balance. */ });
            }, 900);
        };
        // One tab fetches the new balance. Share only with other tabs for this user.
        const channel = user.userId && typeof BroadcastChannel !== 'undefined'
            ? new BroadcastChannel(pointEvent + ':' + user.userId) : null;
        if (channel) channel.onmessage = event => {
            if (typeof event.data?.available === 'number') dispatch(setAiPointBalance(event.data));
        };
        const onStorage = (event: StorageEvent) => { if (!channel && event.key === pointEvent) scheduleRefresh(); };
        window.addEventListener(pointEvent, scheduleRefresh);
        window.addEventListener('storage', onStorage);
        const intervalId = window.setInterval(refreshAiPointBalance, AI_POINT_BALANCE_REFRESH_INTERVAL_MS);
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible') refreshAiPointBalance();
        };

        window.addEventListener('focus', refreshAiPointBalance);
        document.addEventListener('visibilitychange', handleVisibilityChange);

        return () => {
            disposed = true;
            channel?.close();
            window.clearInterval(intervalId);
            window.clearTimeout(timer);
            window.removeEventListener(pointEvent, scheduleRefresh);
            window.removeEventListener('storage', onStorage);
            window.removeEventListener('focus', refreshAiPointBalance);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
    }, [dispatch, refreshAiPointBalance, user]);

    const center = useWorkflowCenter(user?.userId);
    const balance = <AiPointBalancePill balance={aiPointBalance} status={aiPointBalanceLoading} compact />;
    const packages = <><HiSparkles size={14} /><span>الباقات</span></>;

    return (
        <>{center.panel}<OfficeHeader {...props} home={home} Link={Link} greeting="مرحبًا سيادة المستشار:" name={user?.fullName || 'المستخدم'}
            finder={<OfficeFinder />} compactFinder={!home && <OfficeFinder compact />} actions={<>{center.trigger}<PageGuidanceRoute /></>}
            desktopStatus={<Link to="/subscription" className="header-ai-points-link">{balance}</Link>}
            desktopShortcut={
                <Link to="/subscription" className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--main-color)]/10 text-[var(--main-color)] hover:bg-[var(--main-color)] hover:text-white transition-colors font-semibold text-sm">
                    {packages}
                </Link>
            }
            mobileRow={<>
                <Link to="/subscription" className="header-ai-points-link flex-1">{balance}</Link>
                <Link to="/subscription" className="flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--main-color)]/10 text-[var(--main-color)] hover:bg-[var(--main-color)] hover:text-white transition-colors font-semibold text-xs min-h-[36px]">
                    {packages}
                </Link>
            </>}
        /></>
    );
};

export default Header;
