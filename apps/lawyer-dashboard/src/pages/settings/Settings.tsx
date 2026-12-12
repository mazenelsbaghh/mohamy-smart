import { UserRound, ShieldCheck, Wallet } from 'lucide-react';
import { OfficeHeader } from '../../components/office/OfficeUI';
import usePageTitle from '../../hooks/usePageTitle';
import { Container } from'@mohamy/shared-ui';
import { useEffect } from'react';
import './subPagesSettings/Settings.css';

import ChangePassword from'./subPagesSettings/ChangePassword';
import Subscription from'./subPagesSettings/Subscription';
import ProfileComponent from'./subPagesSettings/ProfileComponent';
import { Tab, Tabs } from'@heroui/react';
import { useAppSelector, useAppDispatch } from'../../hooks/reduxHooks';
import { useSearchParams } from'react-router-dom';
import thunkGetProfile from'../../redux/settings/thunk/thunkGetProfile';
import { AsyncState } from'../../components/ui/states/AsyncState';

const Settings = () => {
 const dispatch = useAppDispatch();
  usePageTitle('الإعدادات');
 const { user } = useAppSelector(state => state.auth);
 const { profile, loading, error } = useAppSelector(state => state.settings);

 const [searchParams, setSearchParams] = useSearchParams();

 const requestedTab = searchParams.get('tab');
 const currentTab = requestedTab === '2' || requestedTab === '3' ? requestedTab : '1';

 const handleTabChange = (key: React.Key) => {
 setSearchParams(params => {
   params.set('tab', String(key));
   return params;
 });
 };

 useEffect(() => {
 dispatch(thunkGetProfile());
 }, [dispatch]);

 return (
 <section className="settings office-reference-frame">
 <Container>
 <OfficeHeader title="إعدادات الحساب" trail="الحساب والدخول"/>
 <AsyncState 
 isLoading={loading ==='pending' || loading ==='idle'} 
 isError={loading ==='failed'} 
 errorMessage={error || undefined}
 >
 <div className="office-panel settings-panel">
 {user && profile && (
 <Tabs disableAnimation aria-label="إعدادات الحساب" variant="underlined" fullWidth
 classNames={{ tabList: 'settings-tabs', tab: 'settings-tab', panel: 'settings-tab-panel', cursor: 'settings-tab-cursor' }}
 selectedKey={currentTab}
 onSelectionChange={handleTabChange}
 >
 <Tab key="1" title={<span className="settings-tab-label"><UserRound size={19} aria-hidden/>الملف الشخصي</span>}>
 <ProfileComponent profile={profile} />
 </Tab>
 <Tab key="2" title={<span className="settings-tab-label"><ShieldCheck size={19} aria-hidden/>الأمان</span>}>
 <ChangePassword />
 </Tab>
 <Tab key="3" title={<span className="settings-tab-label"><Wallet size={19} aria-hidden/>الاشتراك</span>}>
 <Subscription user={user} />
 </Tab>
 </Tabs>
 )}
 </div>
 </AsyncState>
 </Container>
 </section>
 );
};

export default Settings;
