# استرجاع نسخة الويب والخادم

كل إصدار محلي يحتوي على كود المصدر وملفات القفل وبصمة لكل ملف. أنشئ إصدارًا باسم جديد من جذر المشروع باستخدام Python 3.9 أو أحدث.

```sh
python3 scripts/release_snapshot.py output/releases/release.tar.gz
```

تحقّق من بصمة الأرشيف أولًا، ثم فكّه داخل مجلد جديد. استخدم اسم الأرشيف المطلوب مكان اسم المثال.

```sh
cd output/releases
shasum -a 256 -c release.tar.sha256
mkdir restored
tar -xzf release.tar.gz -C restored
cd restored
shasum -a 256 -c MANIFEST.sha256
```

استخدم Node 22.23.3 وnpm 10.9.9 و.NET SDK 9.0.319 لإعادة الاختبار. عيّن متغيرات بناء الواجهات حسب بيئة التشغيل قبل البناء، ومنها VITE_API_BASE_URL وNEXT_PUBLIC_API_BASE_URL وNEXT_PUBLIC_DASHBOARD_URL.

```sh
npm ci --include=dev --include=optional
CI=1 npm test
npm run lint
npm run build
dotnet restore mohamy-smart-backend/Lawyer.sln --locked-mode
dotnet test mohamy-smart-backend/Lawyer.Tests --no-restore -c Release
dotnet publish mohamy-smart-backend/Lawyer/Lawyer.csproj --no-restore -c Release -o ./publish
```

أرشيف الرجوع السابق لهذه الدفعة يحتوي على مصادر الإصدار السابق وملف قفل npm السابق. لم يكن الإصدار السابق يستخدم ملفات قفل NuGet أو يحتوي على اختبارات الخادم في حزمة النشر. لاسترجاعه استخدم أمر النشر بدون خيار منع الاستعادة.

خزّن الأسرار وإعدادات التشغيل في بيئة الخادم بشكل منفصل. راجع قيم الاتصال وقيم JWT والبريد والدفع وإعدادات إنشاء أول مدير عند تجهيز بيئة جديدة. لا تضع ملفات التشغيل السرية داخل الأرشيف. النسختان لا تحتويان على قاعدة البيانات أو ملفات المستخدمين. هذه تحفظها خدمة `backup`، وتفاصيلها في `ops/server-usage-guide.md`. عند الرجوع لإصدار سابق احتفظ ببيانات المكتب والمجلدات الدائمة، واستبدل خدمات التطبيق فقط بعد فحصها في بيئة منفصلة.
