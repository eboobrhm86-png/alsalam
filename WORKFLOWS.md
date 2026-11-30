# الورك فلو

بهذا المشروع ٢٨٣ وكيل (من مكتبة agency-agents) موجودين بمجلد `.claude/agents/`. الورك فلو يرتّبهم بسلسلة: كل وكيل يسلّم شغله للوكيل اللي بعده.

## طريقة التشغيل
افتح جلسة Claude Code جديدة على هذا المشروع، واكتب الأمر وبعده طلبك.

| الأمر | الاستخدام | مثال |
|---|---|---|
| `/bot-dev` | أي تعديل أو ميزة ببوت المرضى | `/bot-dev خلي البيانات تنحفظ وما تنمسح لما يطفي البوت` |
| `/medical-content` | محتوى إنستغرام لطبيب أو عيادة | `/medical-content د. أحمد، باطنية، ريلز عن السكري` |

## ١. تطوير البوت — `/bot-dev`
```
Senior Project Manager  ← يقسّم الطلب لمهام
        ↓
Backend Architect       ← تصميم التخزين والبنية (عند الحاجة)
        ↓
Senior Developer        ← التنفيذ
        ↓
Code Reviewer + Senior SecOps Engineer + Privacy Engineer  (بالتوازي)
        ↓   (الملاحظات ترجع للتنفيذ)
API Tester → Evidence Collector   ← اختبارات حقيقية مع النتائج
        ↓
Reality Checker         ← جاهز / يحتاج شغل
```

## ٢. المحتوى الطبي — `/medical-content`
```
Trend Researcher        ← أسئلة الجمهور والترندات، مع المصادر
        ↓
Instagram Curator       ← الأفكار والزوايا
        ↓
Content Creator         ← السكربتات والكابشن
        ↓
Clinical Evidence Agent + Legal Compliance Checker  (بالتوازي)
        ↓   (المرفوض يرجع للكتابة)
Visual Storyteller      ← بريف التصوير
        ↓
Reality Checker         ← جاهز للتصوير / يحتاج تعديل
```

## تشغيل وكيل واحد بدون ورك فلو
اطلب الوكيل باسمه، مثلاً:
> خلي الـ Code Reviewer يراجع `patient_bot_FINAL.py`

## إضافة ورك فلو جديد
انسخ أي ملف من `.claude/commands/`، وغيّر المراحل وأسماء الوكلاء. أسماء كل الوكلاء موجودة بسطر `name:` داخل ملفات `.claude/agents/`.
