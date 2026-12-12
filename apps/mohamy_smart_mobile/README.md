# محامي سمارت للمحامين

يستخدم فحص المشروع Flutter 3.41.0. نفّذ الأوامر التالية من مجلد التطبيق.

```sh
flutter pub get --enforce-lockfile
flutter analyze --no-pub
flutter test --no-pub
```

## الجلسة والاتصال

في نسخة الإصدار يتصل التطبيق افتراضيًا بـ `https://api.mohamy-smart.com`. لتغيير الخادم مرّر `--dart-define=MOHAMY_SERVER_URL=https://api.example.com` مع استبدال النطاق بخادم الاختبار، دون إضافة مسار. يتطلب الإصدار HTTPS. أثناء التطوير يستخدم محاكي Android العنوان `http://10.0.2.2:8976` ويستخدم محاكي iOS العنوان `http://localhost:8976` افتراضيًا.

يتم تسجيل الدخول في التطبيق. يفتح التسجيل والتحقق من الهاتف واسترجاع كلمة المرور صفحات لوحة المحامي في متصفح النظام. لتجربة هذه الصفحات في بيئة اختبار اضبط `MOHAMY_DASHBOARD_URL` أيضًا عبر `--dart-define` إلى عنوان HTTPS الموثوق لتلك البيئة. القيمة الافتراضية هي `https://lawyer.mohamy-smart.com`.

يحفظ التطبيق رمز تجديد الجلسة في التخزين الآمن لكل خادم على حدة. عند الخروج يمسح بيانات الحساب المحلية ويطلب إلغاء الرمز من الخادم.

## بناء الإصدار

لإنشاء إصدار Android، وفّر ملفًا محليًا باسم `android/key.properties` يحتوي على `storeFile` بمسار مطلق لمفتاح الرفع وحقول `storePassword` و`keyAlias` و`keyPassword`. احفظ نسخة احتياطية آمنة من المفتاح وبياناته خارج المستودع. استخدم مفتاح الرفع المسجّل عند تحديث تطبيق منشور.

```sh
bash tool/build-android.sh
```

يتطلب بناء iOS جهاز Mac مع Xcode وCocoaPods ويستهدف iOS 15 فأحدث. يفحص الأمر التالي البناء فقط. يحتاج التثبيت على جهاز أو التوزيع إلى توقيع Apple من مشروع `ios/Runner.xcworkspace`.

```sh
flutter build ios --release --no-codesign --no-pub
```
