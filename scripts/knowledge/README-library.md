# المكتبة الكاملة (كل الجلسات وكل المواد)

البيانات في `output/legal-library` وهي خارج Git. القارئ `retrieve_all.py` بنفس مدخلات ومخرجات `retrieve.py`.

الترتيب، ببيئة `output/legal-knowledge/reader-env/bin/python -B`:

1. `build_rulings.py output/cassation-rag output/legal-library` يبني `rulings.db`، ولكل جلسة مقطع واحد على الأقل ونوع سنده.
2. `drive_laws.py` ثم `drive_text.py` ثم `drive_ocr.py` لملفات الدرايف.
3. `web_laws.py output/legal-library` يحمّل الصفحات المذكورة في `web-list.json`.
4. `full_articles.py output/legal-knowledge output/legal-library` يحمّل النص الكامل للمواد التي ظهرت مقطوعة في صفحات فهرس ميزان.
5. مصادر القوانين الإضافية، كلها صفحات عامة وتكمل من حيث وقفت: `web_pages.py output/legal-library alhasswa` ثم `lawyeregypt` ثم `extra` (القوائم في `*-list.json`). المكتبة للتشريع المصري وحده: يُستبعد القانون الأجنبي، وقوانين الوحدة (1958–1961) التي ينص متنها على سريانها في الإقليم السوري وحده.
   أرشيف «منشورات قانونية» (الجامعة الأمريكية بالقاهرة): `manshurat.py output/legal-library index` ثم `files <قائمة>`، بفاصل 10 ثوانٍ كما يطلب الموقع. ملفاته صور تحتاج قراءة آلية. موقع محكمة النقض cc.gov.eg تمنع شروطه السحب الآلي فلا يُستخدم.
6. مصادر الأحكام الإضافية: `web_pages.py output/legal-library administrative`، و`laweg_rulings.py output/legal-library constitutional administrative`، و`constitutional.py output/legal-library 1979` (لو البحث رجّع الحد الأقصى 25 حكمًا يعيده على فترات أقصر)، و`blog_index.py` ثم `blog_texts.py`.
   `courts.py` يدمجها بلا تكرار ويستخرج المبادئ، و`build_rulings.py` يضيفها إلى `rulings.db`. أعد الخطوة 1 بعد أي تنزيل جديد.
7. `build_statutes.py output/legal-knowledge output/legal-library output/legal-library/model` يبني `statutes.db` و`statutes.csv`. من غير المسار الأخير يعمل تجربة بلا فهرس دلالي.
8. `test_library.py` يتأكد من التغطية ومن سلوك القارئ.

`law_status.json` مراجعة يدوية لحالة السريان وتواريخ البدء والإلغاء. حدّثه مع كل قانون جديد.

كل حكم له محكمته (`court`): النقض أو الدستورية العليا أو الإدارية العليا، ولا يُنسب حكم لغير محكمته. القارئ ينبه لو مادة مختارة قُضي بعدم دستورية حكم فيها.

القوانين المعدِّلة: موادها هي 1 و2 و3 فقط، والمواد التي تنقلها من القانون الأصلي اسمها «53 من النص المعدَّل».

نوع نص المادة (`article.whole`): 1 مادة كاملة سارية النص، 0 مقطع غير مقسم أو مذكرة إيضاحية، 2 مقطوعة عند المصدر، 3 جدول ملحق، 4 مادة ملغاة، 5 نص سابق قبل التعديل. النوعان 4 و5 لا يُقترحان تلقائيًا، ويظهر معهما تنبيه. لو المصدر طبع النص القديم والنهائي معًا، فالنهائي وحده يأخذ رقم المادة.

`law_status.json` لا يغطي كل القوانين. ما لم تتأكد حالته يبقى «غير محدد» ويظهر معه تنبيه.

أنواع سند الأحكام: `quote` اقتباس مقابل بالأسباب، `reasons` أسباب منشورة لم تكتمل مراجعتها، `official` ملخص أو قاعدة منشورة، `book` كتاب أو مجموعة أحكام. النوع الأول فقط يظهر بين علامتي تنصيص.

التشغيل في الباك إند (مغلق افتراضيًا): `LegalKnowledge:Enabled` و`Python` و`Reader` (مسار `retrieve_all.py`) و`Data` (مسار `output/legal-library`)، وكلها مسارات كاملة.
