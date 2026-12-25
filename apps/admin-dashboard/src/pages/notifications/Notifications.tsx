import { LoadingState } from '@mohamy/shared-ui';
import { CustomButton, Container } from'@mohamy/shared-ui';
import { useEffect, useState } from'react';
import { Card, CardBody, Chip } from'@heroui/react';

import HeadTitle from'../../components/public/headTitle/HeadTitle';
import { useAppDispatch, useAppSelector } from'../../hooks/reduxHooks';
import { fetchNotifications } from'../../redux/notifications/thunk/fetchNotifications';
import { markNotificationRead } from'../../redux/notifications/thunk/markNotificationRead';
import { markAllNotificationsRead } from'../../redux/notifications/thunk/markAllNotificationsRead';
import { deleteNotification } from'../../redux/notifications/thunk/deleteNotification';

import { showSuccessToast } from'../../utils/toastHelpers';
import AdminFilterToolbar from'../../components/adminFilters/AdminFilterToolbar';
import { recordMatchesAdminSearch } from'../../components/adminFilters/adminFilterUtils';

import { FaBell, FaCheckDouble, FaTrash, FaEnvelopeOpen } from'react-icons/fa';

const typeColorMap: Record<string,'primary' |'success' |'warning' |'danger' |'default'> = {
 info:'primary',
 success:'success',
 warning:'warning',
 error:'danger',
};

const typeLabelMap: Record<string, string> = {
 info:'معلومات',
 success:'نجاح',
 warning:'تحذير',
 error:'خطأ',
};

const Notifications = () => {
 const dispatch = useAppDispatch();
 const { items, unreadCount, isLoading, error } = useAppSelector((state) => state.notifications);
 const [searchQuery, setSearchQuery] = useState('');
 const [readFilter, setReadFilter] = useState('');
 const [typeFilter, setTypeFilter] = useState('');

 useEffect(() => {
 dispatch(fetchNotifications());
 }, [dispatch]);

 const handleMarkRead = async (id: string) => {
 const result = await dispatch(markNotificationRead(id));
 if (markNotificationRead.fulfilled.match(result)) {
 showSuccessToast('تم تحديث الإشعار');
 }
 };

 const handleMarkAllRead = async () => {
 const result = await dispatch(markAllNotificationsRead());
 if (markAllNotificationsRead.fulfilled.match(result)) {
 showSuccessToast('تم تحديث جميع الإشعارات');
 }
 };

 const handleDelete = async (id: string) => {
 const result = await dispatch(deleteNotification(id));
 if (deleteNotification.fulfilled.match(result)) {
 showSuccessToast('تم حذف الإشعار');
 }
 };

 const formatDate = (dateStr: string) => {
 return new Date(dateStr).toLocaleDateString('ar-EG', {
 year:'numeric',
 month:'long',
 day:'numeric',
 hour:'2-digit',
 minute:'2-digit',
 });
 };

 const filteredItems = items.filter((notification) => {
 const matchesRead = readFilter ==='read'
 ? notification.isRead
 : readFilter ==='unread'
 ? !notification.isRead
 : true;
 const matchesType = typeFilter ? notification.type === typeFilter : true;
 const matchesSearch = recordMatchesAdminSearch(searchQuery, [
 notification.title,
 notification.message,
 typeLabelMap[notification.type] || notification.type,
 notification.isRead ?'مقروء' :'غير مقروء',
 formatDate(notification.createdAt),
 ]);
 return matchesRead && matchesType && matchesSearch;
 });

 const notificationTypes = Array.from(new Set(items.map((item) => item.type).filter(Boolean)));
 const isFiltering = Boolean(searchQuery.trim() || readFilter || typeFilter);

 return (
 <section className='notifications'>
 <Container>
 <HeadTitle title='الإشعارات' />
 {error && <p role="alert">تعذّر تحميل الإشعارات. <button onClick={() => dispatch(fetchNotifications())}>إعادة المحاولة</button></p>}

 {!error && !isLoading && <>
 <div className="flex flex-wrap gap-3 justify-between items-center mb-6">
 <div className="flex items-center gap-2">
 <FaBell className="text-primary-500" />
 <p className="app-text-muted">
 {unreadCount > 0
 ? `${unreadCount} إشعار غير مقروء`
 :'لا توجد إشعارات غير مقروءة'}
 </p>
 </div>
 {unreadCount > 0 && (
 <CustomButton
 type='button'
 text='تحديد الكل كمقروء'
 radius='md'
 size='sm'
 color="primary"
 startContent={<FaCheckDouble />}
 onClick={handleMarkAllRead}
 />
 )}
 </div>

 <AdminFilterToolbar
 searchValue={searchQuery}
 onSearchChange={setSearchQuery}
 searchPlaceholder="ابحث في العنوان أو الرسالة..."
 totalCount={items.length}
 filteredCount={filteredItems.length}
 isFiltering={isFiltering}
 onReset={() => {
 setSearchQuery('');
 setReadFilter('');
 setTypeFilter('');
 }}
 filters={[
 {
 key:'read',
 label:'حالة القراءة',
 value: readFilter,
 onChange: setReadFilter,
 options: [
 { value:'', label:'الكل' },
 { value:'unread', label:'غير مقروء' },
 { value:'read', label:'مقروء' },
 ],
 },
 {
 key:'type',
 label:'النوع',
 value: typeFilter,
 onChange: setTypeFilter,
 options: [
 { value:'', label:'الكل' },
 ...notificationTypes.map((type) => ({ value: type, label: typeLabelMap[type] || type })),
 ],
 },
 ]}
 />

 </>}
 {isLoading && (
 <div className="flex flex-col items-center justify-center py-20 gap-4">
 <LoadingState variant="table" />
 </div>
 )}

 {!error && !isLoading && items.length === 0 && (
 <div className="flex flex-col items-center justify-center py-20 gap-4">
 <FaBell className="text-[var(--office-muted)] text-3xl" />
 <p className="app-text-subtle text-lg">لا توجد إشعارات حالياً</p>
 </div>
 )}

 {!error && !isLoading && items.length > 0 && filteredItems.length === 0 && (
 <div className="flex flex-col items-center justify-center py-20 gap-4">
 <FaBell className="text-[var(--office-muted)] text-3xl" />
 <p className="app-text-subtle text-lg">لا توجد إشعارات مطابقة للفلاتر الحالية</p>
 </div>
 )}

 <div className="flex flex-col gap-4">
 {!error && !isLoading && filteredItems.map((notification) => (
 <Card
 key={notification.notificationId}
 className="admin-notice"
 data-read={notification.isRead}
 >
 <CardBody className="p-4">
 <div className="flex flex-wrap justify-between items-start gap-4">
 <div className="flex-1 min-w-40 break-words">
 <div className="flex items-center gap-2 mb-2">
 <h3 className="font-bold text-[var(--title-color)]">
 {notification.title}
 </h3>
 <Chip
 size="sm"
 variant="flat"
 color={typeColorMap[notification.type] ||'default'}
 >
 {typeLabelMap[notification.type] || notification.type}
 </Chip>
 {!notification.isRead && (
 <span className="w-2 h-2 rounded-full bg-[var(--office-accent)] inline-block" />
 )}
 </div>
 <p className="app-text-muted text-sm mb-2">
 {notification.message}
 </p>
 <p className="app-text-subtle text-xs">
 {formatDate(notification.createdAt)}
 </p>
 </div>
 <div className="flex flex-col gap-2">
 {!notification.isRead && (
 <button
 className="flex items-center gap-1 text-[var(--office-text)] text-sm hover:underline"
 onClick={() => handleMarkRead(notification.notificationId)}
 >
 <FaEnvelopeOpen />
 تحديد كمقروء
 </button>
 )}
 <button
 className="flex items-center gap-1 text-[var(--danger-text)] text-sm hover:underline"
 onClick={() => handleDelete(notification.notificationId)}
 >
 <FaTrash />
 حذف
 </button>
 </div>
 </div>
 </CardBody>
 </Card>
 ))}
 </div>
 </Container>
 </section>
 );
};

export default Notifications;
