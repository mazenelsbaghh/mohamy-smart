'use client';

import { Card, CardBody, Divider } from '@heroui/react';
import { AnalyticsConsentReset } from '@/components/analyticsConsent/AnalyticsConsent';

const PrivacyPolicyPage = () => {
    return (
        <div className="bg-[#0A0A0A] [direction:rtl] min-h-screen py-20 px-4">
            <div className="max-w-5xl mx-auto space-y-12">

                {/* Hero Section */}
                <div className="text-center space-y-4">
                    <h1 className="text-4xl md:text-5xl font-bold text-[#FBFAE8]">
                        سياسة الخصوصية
                    </h1>
                    <p className="text-[#FBFAE8A6]">
                        منصة محامي سمارت – EGY Legal for Smart Technology
                    </p>
                </div>

                <PolicyCard title="مقدمة">
                    توضح هذه السياسة البيانات التي تجمعها منصة محامي سمارت، وكيف نستخدمها،
                    والجهات الخارجية التي تعالجها.
                </PolicyCard>

                <PolicyCard title="نطاق التطبيق">
                    تنطبق هذه السياسة على جميع زوار الموقع والمستخدمين والعملاء وكل وسائل التواصل المرتبطة بالمنصة.
                </PolicyCard>

                <PolicyCard title="البيانات التي نجمعها">
                    <ul className="list-disc pe-6 space-y-2">
                        <li>الاسم والبريد الإلكتروني ورقم الهاتف</li>
                        <li>تفاصيل الطلبات والرسائل</li>
                        <li>المستندات والملفات المرفوعة</li>
                        <li>بيانات الدفع (بدون تخزين بيانات البطاقة)</li>
                        <li>البيانات التقنية وملفات Cookies</li>
                    </ul>
                </PolicyCard>

                <PolicyCard title="كيفية استخدام البيانات">
                    <ul className="list-disc pe-6 space-y-2">
                        <li>تنفيذ الخدمات وإدارة الحسابات</li>
                        <li>التواصل والدعم الفني</li>
                        <li>تحسين الأداء وتجربة المستخدم</li>
                        <li>حماية الحسابات والخدمة</li>
                    </ul>
                </PolicyCard>

                <PolicyCard title="المعالجة بالذكاء الاصطناعي واستخراج النص">
                    <div className="space-y-3">
                        <p>
                            عندما تستخدم أدوات الذكاء الاصطناعي أو استخراج النص، ترسل المنصة ما يلزم من نص القضية
                            والمستندات إلى مزودي خدمة خارجيين. قد يشمل ذلك أسماء الأطراف والوقائع الواردة فيها.
                        </p>
                        <ul className="list-disc pe-6 space-y-2">
                            <li>Google Gemini: تحليل النصوص وصياغة المسودات والرد في المحادثة</li>
                            <li>Google Cloud Vision: استخراج النص من صور المستندات والملفات الممسوحة ضوئيًا</li>
                            <li>OpenAI: تحليل النصوص وصياغة المسودات عند تفعيله بدلًا من Google Gemini</li>
                        </ul>
                        <p>
                            تخضع المعالجة لدى هذه الجهات لشروطها وسياساتها، وقد تجري على خوادم خارج مصر.
                            لا ترفع مستندًا لا يحق لك مشاركته مع هذه الجهات.
                        </p>
                    </div>
                </PolicyCard>

                <PolicyCard title="مشاركة البيانات">
                    <div className="space-y-3">
                        <p>لا نبيع البيانات الشخصية. نشاركها مع الجهات التالية:</p>
                        <ul className="list-disc pe-6 space-y-2">
                            <li>مزودو الذكاء الاصطناعي واستخراج النص المذكورون أعلاه</li>
                            <li>Paymob: معالجة المدفوعات، وتُدخل بيانات البطاقة في صفحة الدفع التابعة لها</li>
                            <li>مزودو الاستضافة وأدوات رصد الأعطال</li>
                            <li>الجهات القانونية عند وجود طلب ملزم</li>
                        </ul>
                    </div>
                </PolicyCard>

                <PolicyCard title="قياس زيارات الموقع">
                    <div className="space-y-3">
                        <p>
                            نستخدم Google Analytics وGoogle Tag Manager وMicrosoft Clarity في هذا الموقع التعريفي
                            لقياس الزيارات وطريقة التصفح، ولا تعمل إلا بعد موافقتك.
                        </p>
                        <AnalyticsConsentReset />
                    </div>
                </PolicyCard>

                <PolicyCard title="أمن المعلومات">
                    تنتقل البيانات بين جهازك والمنصة عبر اتصال مشفر (HTTPS)، ويتطلب الوصول إليها تسجيل الدخول.
                    ولا يوجد أمان رقمي مطلق.
                </PolicyCard>

                <PolicyCard title="طلبات المستخدم">
                    يمكنك طلب الاطلاع على بياناتك أو تصحيحها أو حذفها بمراسلتنا على info@mohamy-smart.com.
                </PolicyCard>

                <Divider />

                <PolicyCard title="بيان عن المنصة">
                    محامي سمارت منصة قانونية عربية تساعد المحامين في إدارة القضايا والمستندات.
                </PolicyCard>

            </div>
        </div>
    )
};

export default PrivacyPolicyPage;


function PolicyCard({
    title,
    children,
}: {
    title: string;
    children: React.ReactNode;
}) {
    return (
        <Card className="shadow-md hover:shadow-xl transition-shadow duration-300 rounded-2xl bg-[#1b1b1b]">
            <CardBody className="space-y-4 p-6 md:p-8 text-start">
                <h2 className="text-xl md:text-2xl font-semibold text-[#FBFAE8]">
                    {title}
                </h2>
                <div className="text-[#FBFAE8A6] leading-relaxed text-sm md:text-base">
                    {children}
                </div>
            </CardBody>
        </Card>
    );
}